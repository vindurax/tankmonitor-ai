/** Public entry points for the Apps Script editor. One bound project per installation. */

function setup() {
  locked_(() => initialize_(SpreadsheetApp.getActiveSpreadsheet()));
}

function enableCollector() {
  locked_(() => {
    config_(sheet_());
    const own = ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === 'collect');
    if (!own.length) ScriptApp.newTrigger('collect').timeBased().everyMinutes(5).create();
    for (const t of own.slice(1)) ScriptApp.deleteTrigger(t);
  });
}

function disableCollector() {
  locked_(() => ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === 'collect').forEach(t => ScriptApp.deleteTrigger(t)));
}

function setupFeedback() {
  locked_(() => installFeedback_(sheet_(), properties_()));
}

function startHistory() {
  locked_(() => {
    const ss = sheet_(),
      p = properties_(),
      c = config_(ss),
      ctl = context_(ss, c, p);
    const existing = cells_(ss.getSheetByName('History')).filter(r => r[1] === c.generation).map(r => r[2]);
    const pool = [...readStations_(ss.getSheetByName('Stations')).values()].filter(s => s.generation === c.generation && s.tp_id && included_(s, c) && Date.now() - s.seen <= TM.maxAge);
    if (!pool.length) fail_('NEED_TANKPULS_SNAPSHOT');
    ctl.queue = pool
      .sort((a, b) => Number(confirmed_(b, c)) - Number(confirmed_(a, c)) || (a.distance_m ?? 1e9) - (b.distance_m ?? 1e9))
      .slice(0, 12)
      .filter(s => !existing.includes(s.id))
      .map(s => [s.id, s.tp_id]);
    ctl.skipped = 0;
    ctl.importError = null;
    ctl.historyStatus = {
      remaining: ctl.queue.length,
      skipped: 0
    };
    saveControl_(ss, ctl);
  });
}

function exportStateNow() {
  locked_(() => {
    const ss = sheet_(),
      p = properties_(),
      c = config_(ss),
      ctl = context_(ss, c, p);
    const s = json_(ss.getSheetByName('State').getRange('A1').getValue(), {});
    if (s.revision !== ctl.sheetRev || !s.revision) fail_('COLLECT_FIRST');
    ctl.driveRev = null;
    publish_(ss, c, s, ctl, p);
    saveControl_(ss, ctl);
  });
}

function collect() {
  return locked_(() => runCollector_(Date.now()), true);
}

function locked_(work, skip = false) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(4000)) {
    if (skip) return;
    fail_('BUSY');
  }
  try {
    return work();
  } catch (e) {
    // Provider exceptions may contain a request URL with credentials. Never forward them.
    throw new Error(code_(e));
  } finally {
    try {
      SpreadsheetApp.flush();
    } finally {
      lock.releaseLock();
    }
  }
}

function providerData_(c, p, ctl, started, stations, retryTK = false) {
  ctl.tk_ready = !!(c.allow_tk && p.getProperty('TANKERKOENIG_KEY'));
  ctl.received = null;
  const data = chooseProvider_(c, ctl, Date.now(), (name, report) => {
    const requestAt = Date.now();
    if (requestAt - started > 45000) fail_('HTTP_BUDGET');
    if (name === 'tankerkoenig' && requestAt - (ctl.tk_last || 0) < TM.tkSpacing) fail_('TK_SPACING');
    try {
      return canonicalize_(stations, live_(name, c, p, ctl, requestAt, report));
    } finally {
      ctl.received = Date.now();
    }
  }, ctl.tk_ready, retryTK);
  ctl.received = ctl.received || Date.now();
  ctl.errors = data.errors;
  // Preserve the last feed's quality gates while it is the only evidence.
  if (!data.name) return data;
  ctl.truncated = data.stations.length > 80;
  data.stations = data.stations.sort((a, b) =>
    Number(included_(b, c)) - Number(included_(a, c)) || Number(confirmed_(b, c)) - Number(confirmed_(a, c)) || (a.distance_m ?? 1e9) - (b.distance_m ?? 1e9)).slice(0, 80);
  const known = [...new Set(data.stations.map(s => s.region).filter(x => /^DE[A-Z0-9]{3}$/.test(x)))];
  ctl.regionConflict = !!(c.region && known.length && !known.includes(c.region));
  if (!c.region && known.length === 1 && data.stations.every(s => s.region === known[0])) c.region = known[0];
  return data;
}

function readPopulation_(ss, c) {
  const stations = readStations_(ss.getSheetByName('Stations'));
  return new Map([...stations].filter(([id, s]) => s.generation === c.generation));
}

function measure_(ss, p, c, ctl, started, stations, retryTK) {
  const feed = providerData_(c, p, ctl, started, stations, retryTK);
  const now = ctl.received,
    live = feed.stations;
  updateStations_(stations, live, now);
  for (const s of stations.values()) s.generation = c.generation;
  const row = row_(now, feed.name, live, feed.errors, c);
  packSnapshot_(row, ctl);
  ctl.phase = 'snapshot';
  ctl.load_ms = now - started;
  writeStations_(ss.getSheetByName('Stations'), stations);
  saveControl_(ss, ctl);
  SpreadsheetApp.flush();
  append_(ss.getSheetByName('Snapshots'), row);
  SpreadsheetApp.flush();
  // A committed row is the recovery marker, even if the next Control write fails.
  return row;
}

function runCollector_(started) {
  const ss = sheet_(),
    p = properties_();
  let c, ctl;
  try {
    c = config_(ss);
    ctl = context_(ss, c, p);
  } catch (e) {
    // Control may be unreadable. Never replace its station dictionary on startup failure.
    ss.getSheetByName('Dashboard').getRange(2, 1, 1, 2).setValues([
      ['SAMMLER GESTOPPT', code_(e) + ' · Urteil darunter ist veraltet']
    ]);
    throw e;
  }
  const snaps = ss.getSheetByName('Snapshots');
  let row = latestRow_(snaps);
  if (row && row[10] !== c.generation) row = null;
  const same = row && row[0] === Math.floor(started / TM.step);
  const revision = () => String(c.generation) + '-' + row[1];
  const needsRedaction = ctl.distancesRedacted === undefined || (!c.distanceClasses && !ctl.distancesRedacted);
  const pending = row && (needsRedaction || ctl.sheetRev !== revision() ||
    ctl.exportEnabled !== c.export_json || (c.export_json && ctl.driveRev !== revision()));
  // A local spacing skip is the only retryable row. Keep its original timestamp
  // and record a new revision on retry, even if the request crosses a boundary.
  const retry = same && !row[4] && row[5] === 'tankerkoenig:TK_SPACING' &&
    c.provider !== 'tankpuls' && c.allow_tk && !!p.getProperty('TANKERKOENIG_KEY') &&
    ready_(ctl, 'tankerkoenig', Date.now()) && Date.now() - (ctl.tk_last || 0) >= TM.tkSpacing;
  let m;
  try {
    if (same && !pending && !retry) {
      const inboxEnabled = !!p.getProperty('TM_INBOX_ID');
      if (inboxEnabled) ingest_(ss, c, p, ctl, logs_(ss, c), started);
      if (ctl.queue?.length) historyStep_(ss, c, p, ctl, started);
      else if (ctl.tk_ready && c.allow_tk && row[4] && started % TM.step < TM.step - TM.tkSpacing) {
        m = readPopulation_(ss, c);
        const prior = ctl.tk_last;
        const now = Date.now();
        if (row[0] === Math.floor(now / TM.step)) refreshDetail_(m, c, p, ctl, now);
        if (ctl.tk_last !== prior) writeStations_(ss.getSheetByName('Stations'), m);
      } else if (!inboxEnabled && !ctl.feedback) return;
      saveControl_(ss, ctl);
      return;
    }
    m = readPopulation_(ss, c);
    if (!same || retry) {
      ctl.phase = 'fetch';
      row = measure_(ss, p, c, ctl, started, m, retry);
      const expiry = started - 28 * TM.day;
      prune_(snaps, 2, expiry);
      for (const name of ['Forecasts', 'Feedback', 'History']) prune_(ss.getSheetByName(name), 1, expiry);
      trimHistory_(ss.getSheetByName('History'), expiry);
      if (Date.now() - started < 45000 && row[4]) ctl.regional = regional_(c, p, ctl, Date.now());
      else if (!c.regional_history || !row[4]) ctl.regional = null;
    }
    ctl.phase = 'analysis';
    const rows = loadRows_(ss, c, m, Date.now(), ctl);
    const reviewDay = local_(Date.now()).day;
    const inbox = p.getProperty('TM_INBOX_ID');
    const onDuty = c.tasks.some(t => Math.abs(t - local_(Date.now()).minute) <= 50);
    const logs = inbox || onDuty || ctl.reviewDay !== reviewDay ? logs_(ss, c) : [];
    ingest_(ss, c, p, ctl, logs, Date.now());
    let state;
    if (same && !retry && ctl.sheetRev === revision()) {
      state = json_(ss.getSheetByName('State').getRange('A1').getValue(), {});
      if (state.revision !== revision()) fail_('STATE_MISMATCH');
    } else {
      const current = [...m.values()].filter(s => s.seen === row[1]);
      const feedback = ctl.reviewDay === reviewDay ? [] : readFeedback_(ss, c);
      const now = Date.now();
      const result = build_(c, rows, current, now, nextDelivery_(now, c), ctl, logs, feedback, m.values());
      state = result.state;
      if (ctl.feedbackError) state.quality.flags.push(ctl.feedbackError);
      if (ctl.mail === 'DELIVERY_UNCERTAIN' || ctl.mail === 'ADDRESS_INVALID' || ctl.mail === 'NO_QUOTA') state.quality.flags.push('MAIL_' + ctl.mail);
      validateState_(state);
      saveForecast_(ss, c, result.forecast, logs);
    }
    ctl.phase = 'publish';
    publish_(ss, c, state, ctl, p);
    ctl.phase = 'mail';
    notify_(ss, p, c, state, rows, ctl, Date.now());
    ctl.phase = 'complete';
    ctl.error = null;
    ctl.total_ms = Date.now() - started;
    saveControl_(ss, ctl);
  } catch (e) {
    ctl.error = code_(e);
    ctl.total_ms = Date.now() - started;
    saveControl_(ss, ctl);
    throw e;
  }
}

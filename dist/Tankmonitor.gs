// Tankmonitor · GENERATED from src/ · npm run build

// ----- AiPayloadBuilder.gs -----
/** No service calls. Only information available at cutoff may affect the decision. */

function warnings_(good, latest, stations, days, c, now) {
  const flags = [];
  if (stations.some(s => s.price_issue)) flags.push('PRICE_ANOMALIES');
  if (stations.some(s => s.tp_id && !s.seen_ts)) flags.push('SOURCE_TIME_UNKNOWN');
  const day = local_(now).day;
  const current = good.filter(r => r.day === day);
  // Compare within stations before aggregation. Changes in the composition
  // of the cross-sectional 10th percentile are not evidence of instability.
  if(current.length>=POLICY.residualSlots && days.length>=POLICY.minDays) {
    const residual=new Map();
    for(const [id,ds] of stationDays_(days)) {
      if(ds.length<POLICY.minDays) continue;
      const shape=profile_(ds,day,c.area);
      const points=[];
      for(const r of current) if(shape.effects.has(r.slot) && validPrice_(r.prices[id]))
        points.push([r.slot,r.prices[id]-shape.effects.get(r.slot).mid]);
      if(points.length<POLICY.residualSlots) continue;
      const center=med_(points.map(x=>x[1]));
      for(const [t,p] of points) {
        if(!residual.has(t)) residual.set(t,[]);
        residual.get(t).push(p-center);
      }
    }
    const shifts=[...residual.values()].filter(a=>a.length>=POLICY.commonStations).map(a=>Math.abs(med_(a)));
    if(shifts.length>=POLICY.residualSlots && q_(shifts,.75)>=POLICY.unstable) flags.push('PROFILE_UNSTABLE');
  }
  if (latest?.provider && ['OK', 'THIN'].includes(latest.status)) {
    const typical = med_(days.filter(d => d.slots.has(latest.slot)).map(d => d.slots.get(latest.slot).open));
    if (typical !== null && latest.open < POLICY.countRatio * typical) flags.push('STATION_COUNT_DROP');
  }
  const recent = good.filter(r => r.ms > now - TM.day && r.slot >= c.tank_from * 60 && r.slot < c.tank_to * 60);
  if (recent.length >= 40 && last_(recent).ms - recent[0].ms >= 12 * 3600000) {
    const ids = Object.keys(last_(recent).prices);
    if (ids.length >= 5 && ids.every(id => recent.every(r => r.prices[id] === last_(recent).prices[id]))) flags.push('FEED_STATIC');
  }
  return flags;
}

// Count the current and previous 95 UTC buckets, including missing calls.
// A Berlin day can change length. Both tank windows start after the DST switch.
function coverage_(live, c, now) {
  const end = Math.floor(now / TM.step) + 1, start = end - 96;
  const today = local_(now).day, expected = new Set();
  for (const date of [addDay_(today, -1), today]) {
    const first = timeOn_(date, c.tank_from * 60) / TM.step;
    const after = first + 4 * (c.tank_to - c.tank_from);
    for (let b = Math.max(start, first); b < Math.min(end, after); b++) expected.add(b);
  }
  const fetched = new Set(), dense = new Set();
  for (const r of live) {
    if (!r.provider || r.bucket < start || r.bucket >= end || r.ms > now) continue;
    fetched.add(r.bucket);
    if (expected.has(r.bucket) && r.status === 'OK') dense.add(r.bucket);
  }
  return {fetch: 100 * fetched.size / 96, prices: 100 * dense.size / expected.size};
}

// Reapply today's exclusions for training. Keep raw prices for frozen decisions.
function modelRows_(rs, c, population) {
  const excluded = new Set([...(c.excluded_station_ids || []),
    ...(c.fuel === 'super_plus' ? c.unavailable_98_ids || [] : [])]);
  if (!excluded.size) return rs;
  for (const s of population) if (!included_(s,c)) excluded.add(s.id);
  return rs.map(r => {
    if (!r.provider) return r;
    const prices = Object.fromEntries(Object.entries(r.prices).filter(([id]) => !excluded.has(id)));
    const values = Object.values(prices);
    return {...r, prices, open: values.length, p10: q_(values, .1),
      status: values.length >= 3 ? 'OK' : 'THIN'};
  });
}

function analysis_(rows, stations, c, now, ctl, delivery = now, population = stations) {
  const today = local_(now).day,
    live = rows.filter(r => !r.imported);
  const latest = last_(live),
    fetched = last_(live.filter(r => r.provider));
  const usable = live.filter(r => r.provider && r.status === 'OK'),
    good = last_(usable);
  const coverage = coverage_(live, c, now);
  const minimum = Math.min(coverage.fetch, coverage.prices);
  const flags = [];
  // Only the most recent actual feed can be reused. A later THIN response
  // (including closures) supersedes every older OK response.
  let reused = false;
  if (latest && !latest.provider && fetched?.status === 'OK' && delivery - fetched.ms < TM.maxAge) {
    const matches = population.filter(s => s.seen === fetched.ms && s.name && s.address &&
      included_(s, c) && s.open && validPrice_(s.price) && fetched.prices[s.id] === s.price);
    if (matches.length >= 3) {
      stations = matches;
      reused = true;
    }
  }
  if (!fetched || now - fetched.ms > TM.maxAge ||
      (!latest?.provider && delivery - fetched.ms >= TM.maxAge)) flags.push('STALE');
  if (!latest?.provider) flags.push('NO_FEED');
  else if (latest.status !== 'OK') flags.push('THIN');
  if (coverage.fetch < POLICY.fullCoverage) flags.push('LOW_COVERAGE');
  if (coverage.prices < POLICY.fullCoverage) flags.push('LOW_PRICE_DENSITY');
  if (ctl.key_warning) flags.push(ctl.key_warning);
  if (ctl.truncated) flags.push('NEAREST_ONLY');
  if (ctl.regionConflict) flags.push('REGION_CONFLICT');
  if (good && sourceDiff_(usable[usable.length - 2], good)) ctl.mismatch = good.ms;
  const separate = ctl.mismatch && now - ctl.mismatch < POLICY.comparisonDays * TM.day;
  if (separate) flags.push(now - ctl.mismatch < TM.day ? 'SOURCE_MISMATCH' : 'SOURCE_SEPARATED');
  const inputs = separate ? rows.filter(r => r.provider === fetched?.provider) : rows;
  const days = dayProfiles_(inputs,c,today);
  const adapt = adaptive_(days,null,today);
  ctl.profile_since = null;
  if (adapt.signal.status==='CONFIRMED' && (!ctl.comparisonSince ||
      dayNum_(adapt.signal.from)-dayNum_(ctl.comparisonSince)>=POLICY.reference+POLICY.confirm))
    ctl.comparisonSince=adapt.signal.from;
  if (['SUSPECT','CONFIRMED'].includes(adapt.signal.status)) flags.push('SHAPE_'+adapt.signal.status);
  const extended = windowDays_(days,today,POLICY.comparisonDays);
  if (adapt.train.length < POLICY.minDays) flags.push('WARMUP');
  const imported = adapt.train.some(d => [...d.slots.values()].some(r => r.imported));
  if (imported) flags.push('RECONSTRUCTED');
  if (ctl.historyStatus?.last_error) flags.push('HISTORY_PARTIAL');
  const warnings = warnings_(usable, reused ? fetched : latest, stations, adapt.train, c, now);
  // A real drop in the retained observation remains a veto, never a new drop.
  for (const w of warnings) flags.push(reused && w === 'STATION_COUNT_DROP' ? 'PRIOR_COUNT_DROP' : w);
  if (reused) flags.push('LAST_OBSERVATION');
  const shadow = shadowHistory_(days, today, c.area, ctl.shadow_since);
  ctl.shadow_since = shadow.since;
  // Rebuild expensive day-level diagnostics only for a new completed sample.
  const key=JSON.stringify([TM.version,today,c.tank_from,c.tank_to,c.fuel,c.excluded_station_ids,
    c.unavailable_98_ids,separate && fetched?.provider,days.map(d=>[d.day,d.slots.size,
      Math.max(...[...d.slots.values()].map(r=>r.available??r.ms))])]);
  if(ctl.diagnostics?.key!==key) ctl.diagnostics={key,
    value:diagnostic_(days,c.area,modelSpec_('primary'),today)};
  const diag=ctl.diagnostics.value;
  if (diag.days >= POLICY.errorDays && diag.n >= POLICY.errorPairs && (diag.mae_ct > POLICY.highError || diag.mae_ct > POLICY.relativeFloor && diag.mae_ct > POLICY.relativeFactor * diag.naive_mae_ct)) flags.push('MODEL_ERROR_HIGH');
  const observed = (!!latest?.provider || reused) && !flags.includes('STALE');
  const blocked = ['PRIOR_COUNT_DROP','THIN','SOURCE_MISMATCH','FEED_STATIC','STATION_COUNT_DROP','WARMUP','REGION_CONFLICT'];
  const uncertain = flags.includes('MODEL_ERROR_HIGH') || flags.includes('PROFILE_UNSTABLE');
  const canCompare = observed && !flags.some(x => x!=='WARMUP' && blocked.includes(x)) && (minimum>=POLICY.minCoverage || imported);
  const allow = canCompare && !flags.includes('WARMUP');
  const grade = !allow ? 'INSUFFICIENT' : uncertain || reused || imported || minimum < POLICY.fullCoverage ? 'LIMITED' : 'READY';
  return {
    adapt,
    inputs,
    extended,
    shadow,
    diag,
    observed,
    stations,
    reused,
    allow,
    canCompare,
    latest,
    fetched,
    good,
    quality: {
      grade,
      flags,
      coverage24_pct: Math.round(coverage.fetch),
      price_coverage24_pct: Math.round(coverage.prices),
      days: adapt.train.length
    }
  };
}

function build_(c, rows, live, cutoff, delivery, ctl, logs, feedback, population = live) {
  if (delivery < cutoff) fail_('EARLY_DELIVERY');
  const raw = knownAt_(rows, cutoff).sort((a, b) => a.ms - b.ms);
  const members = Array.from(population);
  const rs = modelRows_(raw, c, members);
  const current = live.filter(s => included_(s, c) && s.name && s.address && (!s.seen || s.seen <= cutoff));
  const a = analysis_(rs, current, c, cutoff, ctl, delivery, members);
  const {
    adapt,
    inputs,
    extended,
    shadow,
    latest,
    stations,
    quality
  } = a;
  // Outcomes are closed on the next local day. Never recompute historical choices from current stations.
  const reviewDay = local_(cutoff).day;
  if (ctl.reviewDay !== reviewDay || !ctl.review) {
    const lower=addDay_(reviewDay,-POLICY.evaluationDays);
    const complete=logs.filter(f=>f.day<reviewDay && f.day>=lower && f.available<=cutoff);
    ctl.review = evaluate_(complete,raw,cutoff,feedback.filter(v=>v.ms<=cutoff));
    // Keep historical performance visible but never calibrate the new model on old picks.
    const currentLogs=latestIssues_(complete.filter(f=>f.version===TM.version),cutoff);
    const outcomes=indexOutcomes_(raw);
    const scores=[];
    for(const f of currentLogs) {
      const o=result_(f.primary,'D0A',outcomes,f);
      if(o?.confirmed) scores.push({...o,day:f.day,best:oracle_(outcomes.get(f.day),f,0,true)});
    }
    ctl.review.current_d0=slotSummary_(scores);
    ctl.reviewDay = reviewDay;
  }
  const evaluation = ctl.review;
  const hist = windowDays_(dayProfiles_(rs.filter(r => !r.imported),c,reviewDay),reviewDay,POLICY.scheduleDays);
  const cacheKey = JSON.stringify([reviewDay, hist.length, c.task_times, c.wait_ct,
    c.tank_from, c.tank_to, c.excluded_station_ids, c.fuel === 'super_plus' && c.unavailable_98_ids]);
  if (ctl.scheduleKey !== cacheKey) {
    ctl.schedule = scheduleAdvice_(hist, c);
    ctl.scheduleKey = cacheKey;
  }
  const due = local_(delivery);
  const scheduled = c.tasks.find(t => t === due.minute || t < due.minute && due.minute <= t + 20);
  const task = scheduled !== undefined;
  const nominal = task ? timeOn_(due.day, scheduled) : null;
  const eligible = [];
  const basis = a.reused ? a.fetched : latest;
  const nowLive = a.observed && delivery - basis.ms <= TM.maxAge ? stations : [];
  const base = plan_(inputs, adapt.train, nowLive, c, cutoff, a.allow, delivery, 'primary', task ? eligible : null, !a.reused, null, extended);
  const d = evaluation.current_d0 || {days:0};
  const noise = d.days >= POLICY.calibrationDays ? d.mae_ct : a.diag.mae_ct;
  if (d.days >= POLICY.calibrationDays && (d.regret_ct > POLICY.highError || d.missing_pct > POLICY.highMissing)) {
    quality.flags.push('DECISION_ERROR_HIGH');
    if (quality.grade === 'READY') quality.grade = 'LIMITED';
  }
  const decision = choose_(base.days_ahead, c, quality.grade, noise);
  const options=flatten_(base);
  const currentPrice=base.current.find(o=>o.confirmed);
  const delta=key=>{
    const option=options.find(o=>o.key===key);
    return currentPrice && option?.confirmed ? ct_(Math.round(currentPrice.observed_base_eur*1000)-option.score_milli) : null;
  };
  decision.next=base.next||null;
  decision.vs_now_ct=delta(decision.pick);
  decision.next_vs_now_ct=delta(decision.next);
  delete base.next;
  if (!decision.pick && base.current.length) decision.reason = 'OBSERVATIONS_ONLY';
  const revision = String(ctl.generation || 1) + '-' + (latest?.ms || cutoff);
  const source = rs.some(r => r.provider === 'tankerkoenig') ? TM.sourceTK + (rs.some(r => r.provider === 'tankpuls') ? ' · zusätzlich TankPuls https://tankpuls.de/' : '') : TM.sourceTP;
  const state = {
    schema: TM.schema,
    model: TM.version,
    revision,
    asof: iso_(cutoff),
    delivery: iso_(delivery),
    valid_until: iso_(a.fetched ? a.fetched.ms + TM.maxAge : null),
    last_fetch: iso_(a.fetched?.ms),
    last_ok: iso_(a.good?.ms),
    provider: {
      active: latest?.provider || null,
      ...(a.reused ? {observation: {
        source: basis.provider, at: iso_(basis.ms), age_seconds: Math.floor((cutoff - basis.ms) / 1000)
      }} : {}),
      errors: ctl.errors || [],
      tk_ready: !!ctl.tk_ready,
      backoff: Object.fromEntries(Object.entries(ctl.fail).map(([k, v]) => [k, iso_(v.until)]))
    },
    source,
    settings: {
      fuel: c.fuel,
      base: c.base,
      offset_eur: c.fuel === 'super_plus' ? c.offset_eur : null,
      wait_ct: c.wait_ct,
      hours: [slotStr_(c.tank_from * 60), slotStr_(c.tank_to * 60)],
      deadline: c.deadline || null,
      task_times: c.tasks.map(slotStr_)
    },
    quality,
    decision,
    station_plan: base,
    profile_since: adapt.since,
    shape:adapt.signal,
    profile_from: adapt.train[0]?.day || null,
    stats: {
      open: basis?.open ?? 0,
      p10_base_eur: euro_(basis?.p10),
      drift_ct: ct_(adapt.drift)
    },
    evaluation: {
      ...evaluation,
      slot_diagnostic: a.diag,
      shadow_days: shadow.train.length,
      shadow_since: shadow.since,
      comparison_since:ctl.comparisonSince||null
    },
    schedule_advice: ctl.schedule,
    regional: ctl.regional || null,
    history_status: ctl.historyStatus || null,
    special_dates: Array.from({
      length: 7
    }, (_, i) => addDay_(due.day, i)).filter(x => specialDate_(x, c.area) || c.extra_closed_dates?.includes(x)),
    feedback_enabled: !!ctl.feedback,
    issue: task ? due.day + '@' + slotStr_(scheduled) : null
  };
  let forecast = null;
  if (task && latest) {
    const alt = plan_(inputs, shadow.train, nowLive, c, cutoff, a.allow, delivery, 'shadow', null, false, eligible);
    const naive = plan_(inputs, adapt.train, nowLive, c, cutoff, a.canCompare, delivery, 'yesterday', null, false, eligible);
    const shadowChoice = choose_(alt.days_ahead, c, quality.grade, noise);
    const yesterdayChoice = choose_(naive.days_ahead, c, quality.grade, noise);
    forecast = {
      issue: state.issue,
      day: due.day,
      due: nominal,
      available: cutoff,
      received: basis.ms,
      revision,
      version: TM.version,
      base: c.base,
      wait_ct: c.wait_ct,
      grade: quality.grade,
      meta: stations.map(s => [s.id, confirmed_(s, c), s.distance_m ?? null]),
      eligible,
      spot: a.reused ? null : spotBook_(eligible,stations,c,earliest_(delivery,c)),
      contenders: cutoff<=nominal ? comparisonBooks_(extended,inputs,nowLive,c,cutoff,delivery,eligible,
        quality,noise,ctl.comparisonSince,a.canCompare) : {},
      primary: compactPlan_(base, stations, decision),
      shadow: compactPlan_(alt, stations, shadowChoice),
      naive: compactPlan_(naive, stations, yesterdayChoice)
    };
  }
  return {
    state,
    forecast
  };
}

// ----- ApiClient.gs -----
function headers_(res) {
  const h = res.getAllHeaders();
  return Object.fromEntries(Object.entries(h).map(([k, v]) => [k.toLowerCase(), String(v)]));
}

function request_(url, key, kind) {
  let r;
  try {
    r = UrlFetchApp.fetch(url, {
      timeoutSeconds: 12,
      muteHttpExceptions: true,
      followRedirects: false,
      headers: key && kind === 'tp' ? {
        Accept: 'application/json',
        Authorization: 'Bearer ' + key
      } : {
        Accept: 'application/json'
      }
    });
  } catch (e) {
    fail_('FETCH_ERROR');
  }
  const h = headers_(r),
    status = r.getResponseCode();
  if (status !== 200) {
    const e = new Error('HTTP_' + status);
    e.retry = h['retry-after'];
    throw e;
  }
  let d;
  try {
    d = JSON.parse(r.getContentText());
  } catch (e) {
    fail_('BAD_JSON');
  }
  return {
    d,
    h
  };
}

function delay_(error, n, now) {
  const code = code_(error);
  let retry = Number(error.retry);
  if (!Number.isFinite(retry) && error.retry) retry = (Date.parse(error.retry) - now) / 1000;
  const auth=['HTTP_401','HTTP_403','TK_REJECTED'].includes(code);
  const mins=auth ? 360 : 15 * Math.pow(2,Math.min(n-1,4));
  return now + Math.max(mins * 60000, Number.isFinite(retry) ? retry * 1000 : 0);
}

function ready_(ctl, name, now) {
  return !ctl.fail[name] || ctl.fail[name].until <= now;
}

function markFail_(ctl, name, e, now) {
  const n = (ctl.fail[name]?.n || 0) + 1;
  ctl.fail[name] = {
    n,
    code: code_(e),
    until: delay_(e, n, now)
  };
}

function live_(name, c, p, ctl, now, report = {}) {
  const common = 'lat=' + c.lat + '&lng=' + c.lng + '&rad=' + c.radius_km;
  if (name === 'tankpuls') {
    const r = request_('https://api.tankpuls.de/api/stations/search?' + common + '&fuel=' + c.base + '&limit=500', p.getProperty('TANKPULS_KEY'), 'tp');
    ctl.key_warning = r.h['x-api-key-status']?.startsWith('invalid_credentials') ? 'TANKPULS_KEY_INVALID' : null;
    const rows = tpParse_(r.d);
    report.total = r.d.items.filter(s => s?.isActive !== false).length;
    return rows;
  }
  const key = p.getProperty('TANKERKOENIG_KEY');
  ctl.tk_last = now;
  const data = request_('https://creativecommons.tankerkoenig.de/json/list.php?' + common + '&sort=dist&type=' + c.base + '&apikey=' + encodeURIComponent(key), null, 'tk').d;
  const rows = tkParse_(data);
  report.total = data.stations.length;
  return rows;
}
function screenPrices_(a, now) {
  const p = a.filter(s => s.open && validPrice_(s.price)).map(s => s.price),
    median = med_(p);
  return a.map(s => {
    let reason = s.price_issue || null;
    const ts = sourceTime_(s.price_ts), seen = sourceTime_(s.seen_ts);
    if (s.price_ts && !Number.isFinite(ts)) reason = 'BAD_PRICE_TIMESTAMP';
    if (ts > now + 300000) reason = 'FUTURE_PRICE_TIMESTAMP';
    if (s.seen_ts && (!Number.isFinite(seen) || seen > now + 300000)) reason = 'BAD_LAST_SEEN';
    if (Number.isFinite(seen) && now - seen > 36 * 3600000 && !(ts >= now - 36 * 3600000))
      reason = 'SOURCE_UNCONFIRMED';
    if (p.length >= 5 && validPrice_(s.price) && Math.abs(s.price - median) > 400 && Math.abs(s.price - median) / median > .25) reason = 'CROSS_SECTION_OUTLIER';
    return reason ? {
      ...s,
      price: null,
      price_issue: reason
    } : s;
  });
}

function chooseProvider_(c, ctl, now, fetcher, tkReady, retryTK = false) {
  const order = c.provider === 'tankerkoenig' ? ['tankerkoenig', 'tankpuls'] : c.provider === 'tankpuls' ? ['tankpuls'] : ['tankpuls', 'tankerkoenig'];
  const errors = [];
  for (const name of order) {
    if (retryTK && name !== 'tankerkoenig') continue;
    if (name === 'tankerkoenig' && !tkReady) continue;
    if (!ready_(ctl, name, now)) {
      errors.push(name + ':BACKOFF_' + ctl.fail[name].code);
      continue;
    }
    try {
      const report = {};
      const rows = fetcher(name, report);
      const a = screenPrices_(rows, ctl.received || now);
      if (!a.length) fail_('NO_STATIONS');
      const open = a.filter(s => s.open && validPrice_(s.price)).length;
      // A price-free response needs at least half explicit closures and no open station.
      if (!open && (a.some(s => s.open) || 2 * a.filter(s => s.closed === true).length < a.length))
        fail_('NO_OPEN_PRICES');
      if (report.total > a.length) errors.push(name + ':PARTIAL_FEED');
      delete ctl.fail[name];
      return {
        name,
        stations: a,
        errors
      };
    } catch (e) {
      // Local scheduling limits say nothing about provider health.
      if (!['TK_SPACING', 'HTTP_BUDGET'].includes(code_(e))) markFail_(ctl, name, e, ctl.received || now);
      errors.push(name + ':' + code_(e));
    }
  }
  return {
    name: null,
    stations: [],
    errors
  };
}

// ----- Availability.gs -----
function minute_(v) {
  const m = /^(\d{1,2}):(\d{2})(?::(?:00|59))?$/.exec(String(v || '').trim());
  if (!m) return null;
  const h = +m[1],
    n = +m[2];
  return h <= 24 && n < 60 && (h !== 24 || n === 0) ? h * 60 + n : null;
}

function dayIndex_(x) {
  const k = String(x || '').toLowerCase().trim().replace(/\.$/, '');
  const names = [['mon', 'monday', 'mo', 'montag'],
    ['tue', 'tues', 'tuesday', 'di', 'dienstag'],
    ['wed', 'wednesday', 'mi', 'mittwoch'],
    ['thu', 'thur', 'thurs', 'thursday', 'do', 'donnerstag'],
    ['fri', 'friday', 'fr', 'freitag'],
    ['sat', 'saturday', 'sa', 'samstag', 'sonnabend'],
    ['sun', 'sunday', 'so', 'sonntag']];
  return names.findIndex(a => a.includes(k));
}

function textDays_(v) {
  const t = String(v || '').toLowerCase().trim().replace(/[–—]/g, '-');
  if (['täglich', 'taeglich', 'daily', 'jeden tag', 'mo-so', 'mon-sun'].includes(t)) return [0, 1, 2, 3, 4, 5, 6];
  const r = t.split(/\s*-\s*/);
  if (r.length === 2) {
    const a = dayIndex_(r[0]),
      b = dayIndex_(r[1]);
    if (a < 0 || b < 0) return null;
    const z = [];
    for (let i = 0; i < 7; i++) {
      const j = (a + i) % 7;
      z.push(j);
      if (j === b) break;
    }
    return z;
  }
  const parts = t.split(/\s*[,;/]\s*/),
    d = parts.map(dayIndex_);
  return d.length && d.every(i => i >= 0) ? d : null;
}

function hours_(s) {
  if (s.isOpen24h === true) return {
    days: Array.from({
      length: 7
    }, () => [[0, 1440]]),
    unknown: false
  };
  const days = Array.from({
    length: 7
  }, () => []);
  let unknown = false;
  if (!Array.isArray(s.openingHours) || !s.openingHours.length) return {
    days,
    unknown: true
  };
  for (const row of s.openingHours) {
    if (!row || typeof row !== 'object') {
      unknown = true;
      continue;
    }
    const ds = Array.isArray(row.days) ? row.days.map(dayIndex_) : textDays_(row.text),
      ts = Array.isArray(row.times) ? row.times : [{
        open: row.start,
        close: row.end
      }];
    if (!ds || !ds.length || ds.some(d => d < 0) || !ts.length) {
      unknown = true;
      continue;
    }
    for (const t of ts) {
      const a = minute_(t && t.open),
        b = minute_(t && t.close);
      if (a === null || b === null || a === 1440 || a === b) {
        unknown = true;
        continue;
      }
      for (const d of ds) {
        if (b > a) days[d].push([a, b]);
        else {
          days[d].push([a, 1440]);
          if (b > 0) days[(d + 1) % 7].push([0, b]);
        }
      }
    }
  }
  for (let d = 0; d < 7; d++) {
    const merged = [];
    for (const x of days[d].sort((a, b) => a[0] - b[0])) {
      const last = merged[merged.length - 1];
      if (last && x[0] <= last[1]) last[1] = Math.max(last[1], x[1]);
      else merged.push(x.slice());
    }
    days[d] = merged;
  }
  return {
    days,
    unknown
  };
}

function closeFor_(h, d, a, b) {
  if (h.unknown) return null;
  const x = h.days[weekDay_(d)].find(r => a >= r[0] && b <= r[1]);
  return x ? x[1] : null;
}

function easter_(y) {
  const a = y % 19,
    b = Math.floor(y / 100),
    c = y % 100,
    d = Math.floor(b / 4),
    e = b % 4,
    f = Math.floor((b + 8) / 25),
    g = Math.floor((b - f + 1) / 3),
    h = (19 * a + b - d - g + 15) % 30,
    i = Math.floor(c / 4),
    k = c % 4,
    l = (32 + 2 * e + 2 * i - h - k) % 7,
    m = Math.floor((a + 11 * h + 22 * l) / 451),
    mo = Math.floor((h + l - 7 * m + 114) / 31),
    da = (h + l - 7 * m + 114) % 31 + 1;
  return `${y}-${String(mo).padStart(2, '0')}-${String(da).padStart(2, '0')}`;
}
// Conservative calendar for opening-hour verification, including local exceptions.
function holiday_(d,area) {
  const y=Number(d.slice(0,4)), e=easter_(y), md=d.slice(5);
  if (['01-01','05-01','10-03','12-25','12-26'].includes(md) ||
      [-2,1,39,50].some(x=>d===addDay_(e,x))) return true;
  const extras={
    '01-06':['BW','BY','ST'], '03-08':['BE','MV'], '08-15':['BY','SL'],
    '09-20':['TH'], '10-31':['BB','HB','HH','MV','NI','SH','SN','ST','TH'],
    '11-01':['BW','BY','NW','RP','SL']
  };
  if (extras[md]?.includes(area)) return true;
  if (area==='BB' && (d===e || d===addDay_(e,49))) return true;
  if (d===addDay_(e,60) && ['BW','BY','HE','NW','RP','SL','SN','TH'].includes(area)) return true;
  return area==='SN' && md>='11-16' && md<='11-22' && weekDay_(d)===2;
}

function specialDate_(d,area) {
  return holiday_(d,area) || ['12-24','12-31'].includes(d.slice(5));
}

function usableHours_(s,d,a,b,now,c={}) {
  if (!s.hours_checked || s.hours_checked>now || now-s.hours_checked>7*TM.day || s.special_unknown) return null;
  if (!s.full24 && (specialDate_(d,s.area || c.area) || c.extra_closed_dates?.includes(d))) return null;
  let close=closeFor_(s.hours,d,a,b);
  if (close===null) return null;
  const start=d+'T'+slotStr_(a);
  for (const o of s.overrides || []) {
    if (!o.closed || o.to<=start || o.from>=d+'T'+slotStr_(close)) continue;
    if (o.from<=start) return null;
    close=Math.min(close,minute_(o.from.slice(11)));
  }
  return close>=b ? close : null;
}

function endOfDay_(c,day) {
  if (c.lastDay && day>c.lastDay) return 0;
  return Math.min(c.tank_to*60,c.lastDay===day ? c.lastMinute : 1440);
}

// ----- Common.gs -----
function fail_(code) {
  throw new Error(code);
}

function code_(e) {
  const s = String(e && e.message || '');
  return /^[A-Z][A-Z_0-9]{2,70}$/.test(s) ? s : 'INTERNAL_ERROR';
}
function json_(v, def) {
  if (v === '' || v === null || v === undefined) return def;
  try {
    return JSON.parse(v);
  } catch (e) {
    fail_('STORAGE_JSON');
  }
}

function safe_(v) {
  return typeof v === 'string' && /^[=+\-@]/.test(v) ? "'" + v : v;
}
function local_(ms) {
  const d = new Date(ms),
    f = p => Utilities.formatDate(d, TM.tz, p);
  const minute = 60 * Number(f('H')) + Number(f('m'));
  return {
    day: f('yyyy-MM-dd'),
    minute,
    slot: 15 * Math.floor(minute / 15)
  };
}

function iso_(ms) {
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
}

function q_(a, p) {
  if (!a.length) return null;
  const b = a.slice().sort((x, y) => x - y),
    i = (b.length - 1) * p,
    k = Math.floor(i);
  return b[k] + (b[Math.min(k + 1, b.length - 1)] - b[k]) * (i - k);
}

function med_(a) {
  return q_(a, .5);
}

function euro_(n) {
  return Number.isFinite(n) ? Math.round(n) / 1000 : null;
}

function ct_(n) {
  return Number.isFinite(n) ? Math.round(n) / 10 : null;
}

function dayNum_(d) {
  return Date.parse(d + 'T00:00:00Z') / 86400000;
}

function addDay_(d, i) {
  return new Date((dayNum_(d) + i) * 86400000).toISOString().slice(0, 10);
}

function slotStr_(s) {
  return String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0');
}

function validPrice_(p) {
  return Number.isInteger(p) && p >= 500 && p <= 10000;
}

function id_(x) {
  return typeof x === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x);
}

function text_(x) {
  return String(x ?? '').replace(/[\x00-\x1f\x7f]/g, ' ').slice(0, 180).trim();
}

function weekDay_(d) {
  return (new Date(d + 'T00:00:00Z').getUTCDay() + 6) % 7;
}
function sourceTime_(ts) {
  if (typeof ts!=='string') return NaN;
  const s = ts.trim().replace(' ','T').replace(/(\.\d{3})\d+/, '$1').replace(/([+-]\d\d)$/, '$1:00');
  return /T\d\d:\d\d:\d\d(\.\d+)?(Z|[+-]\d\d:\d\d)$/.test(s) ? Date.parse(s) : NaN;
}

function knownAt_(rows,cutoff) {
  return rows.filter(r=>r.ms<=cutoff && (r.available ?? r.ms)<=cutoff);
}

function mean_(values) {
  return values.length ? values.reduce((a,b)=>a+b,0)/values.length : null;
}

// Tasks and user windows start after 05:00, outside the repeated / missing DST hour.
function timeOn_(day,minute) {
  const guess = Date.parse(day+'T'+slotStr_(minute)+':00Z');
  // The UTC guess may already be tomorrow in Berlin.
  const l = local_(guess);
  return guess+((dayNum_(day)-dayNum_(l.day))*1440+minute-l.minute)*60000;
}

function nextDelivery_(now,c) {
  const l = local_(now);
  const target = c.tasks.map(t=>timeOn_(l.day,t)).find(t=>t>=now && t-now<=TM.maxAge);
  return target || now;
}

function earliest_(ms,c) {
  const l = local_(ms);
  return Math.max(c.tank_from*60, 15*Math.ceil((l.minute+30+(ms%60000)/60000)/15));
}

function last_(items) {
  return items.length ? items[items.length-1] : null;
}

function sizeCheck_(s) {
  if (s.length>45000) fail_('CELL_TOO_LARGE');
  return s;
}

// ----- Config.gs -----
/** Schema 5. All settings that identify a location or account stay in Script Properties. */
const TM = {
  version: '2.4.1', dataFormat: 1, schema: 5, tz: 'Europe/Berlin', retention: 57,
  minute: 60000, step: 900000, tkSpacing: 300000, day: 86400000, maxAge: 2700000,
  file: 'tankmonitor_state.json',
  sourceTP: 'Markttransparenzstelle für Kraftstoffe (MTS-K) über Tankerkönig · CC BY 4.0 · TankPuls https://tankpuls.de/',
  sourceTK: 'Markttransparenzstelle für Kraftstoffe (MTS-K) über Tankerkönig https://creativecommons.tankerkoenig.de/'
};

const DEFAULTS = [
  ['fuel','super_plus','super_plus (ROZ 98 geschätzt) | e5 | e10 | diesel'],
  ['radius_km',8,'1 bis 25 km Luftlinie'],
  ['offset_eur',0.08,'Nur super_plus. Zuschlag in €/l auf E5'],
  ['wait_ct',2,'Mindestvorteil für Abwarten in ct/l'],
  ['tank_from',7,'Erste volle Stunde (ab 5)'],
  ['tank_to',22,'Ende des Zeitfensters (bis 23)'],
  ['deadline','','Optional. Letztes vollständiges Fenster bis JJJJ-MM-TT HH:MM'],
  ['task_times','09:00,15:00','Lokale Zustellungen. Zwei Uhrzeiten, durch Komma getrennt'],
  ['export_json',true,'Private Datei für den Lesetask'],
  ['allow_tk',false,'Direktzugriff nur nach Prüfung der Nutzungsbedingungen und mit Key'],
  ['provider','auto','auto | tankpuls | tankerkoenig (bevorzugt)'],
  ['regional_history',true,'Bei eindeutiger NUTS-3-Zuordnung zusätzliche Orientierung'],
  ['excluded_station_ids','','IDs durch Kommas trennen, alle Kraftstoffe'],
  ['confirmed_super_plus_ids','','ROZ 98 an diesen Stationen selbst geprüft'],
  ['unavailable_98_ids','','Kein ROZ 98, z. B. nur ROZ 100/102'],
  ['alert_drop_ct',2,'Mindestabstand zum Median der vergangenen Stunde für E-Mail'],
  ['extra_closed_dates','','JJJJ-MM-TT, durch Komma getrennt. Sondertage wie lokale Feiertage behandeln']
];

const HEAD = {
  Config: ['key','value','meaning'],
  Snapshots: ['bucket_utc','received_ms','day','slot_min','provider','status','reported','usable','p10_milli','prices_json','generation'],
  Stations: ['id','name','address','received_ms','hours_checked_ms','metadata_json'],
  History: ['import_ms','generation','id','intervals_json'],
  Forecasts: ['available_ms','generation','issue','revision','forecast_json'],
  Feedback: ['received_ms','generation','revision','client','pick','reason'],
  Control: ['control_json'], State: ['{}']
};

function config_(ss) {
  const values = properties_().getProperties();
  return parseConfig_(Object.fromEntries(cells_(ss.getSheetByName('Config')).map(r=>[r[0],r[1]])), values);
}

function parseConfig_(settings, privateValues) {
  const c = Object.fromEntries(DEFAULTS.map(([k,d])=>[k, settings[k] ?? d]));
  for (const k of ['radius_km','offset_eur','wait_ct','alert_drop_ct','tank_from','tank_to']) {
    if (!String(c[k]).trim()) fail_('CONFIG_NUMBER');
    c[k] = Number(String(c[k]).replace(',', '.'));
    if (!Number.isFinite(c[k])) fail_('CONFIG_NUMBER');
  }
  if (c.radius_km<1 || c.radius_km>25 || c.offset_eur<0 || c.offset_eur>.5 ||
      c.wait_ct<0 || c.wait_ct>50 || c.alert_drop_ct<=0 || c.alert_drop_ct>50 ||
      !Number.isInteger(c.tank_from) || !Number.isInteger(c.tank_to) ||
      c.tank_from<5 || c.tank_to>23 || c.tank_to-c.tank_from<2) fail_('CONFIG_RANGE');
  if (!['auto','tankpuls','tankerkoenig'].includes(c.provider)) fail_('CONFIG_PROVIDER');
  if (!['super_plus','diesel','e5','e10'].includes(c.fuel)) fail_('CONFIG_FUEL');
  c.base = c.fuel==='super_plus' ? 'e5' : c.fuel;
  for (const k of ['export_json','regional_history','allow_tk']) {
    if (!/^(true|false)$/i.test(String(c[k]))) fail_('CONFIG_BOOLEAN');
    c[k] = String(c[k]).toLowerCase()==='true';
  }
  c.extra_closed_dates = configDates_(c.extra_closed_dates);
  for (const k of ['excluded_station_ids','confirmed_super_plus_ids','unavailable_98_ids','extra_closed_dates']) {
    c[k] = String(c[k]).toLowerCase().split(/[;,\s]+/).filter(Boolean);
    for (const v of c[k]) {
      if (k==='extra_closed_dates' ? !dateValid_(v) : !id_(v.replace(/^tp:/,''))) fail_('CONFIG_LIST');
    }
  }
  if (c.confirmed_super_plus_ids.some(id=>c.unavailable_98_ids.includes(id))) fail_('CONFIG_CONFLICT');
  if (c.deadline) {
    const [day,hm] = String(c.deadline).split(' ');
    if (!dateValid_(day) || minute_(hm)===null || minute_(hm)>=1440 ||
        c.deadline!==day+' '+slotStr_(minute_(hm))) fail_('CONFIG_DEADLINE');
    c.lastDay=day;
    c.lastMinute=minute_(hm);
  }
  c.tasks = String(c.task_times).split(',').map(minute_);
  if (c.tasks.length!==2 || c.tasks.some(x=>x===null || x<300 || x>1320 || x%15) ||
      c.tasks[1]-c.tasks[0]<60) fail_('CONFIG_TASKS');
  const p = privateValues;
  c.distanceClasses = String(p.TM_DISTANCE_CLASSES || '').toLowerCase() === 'true';
  c.lat=Number(p.TM_LAT); c.lng=Number(p.TM_LNG);
  c.area=String(p.TM_STATE || '').toUpperCase();
  if (!p.TM_LAT || !p.TM_LNG || !(c.lat>=47 && c.lat<=56 && c.lng>=5 && c.lng<=16) ||
      !'BE BB BW BY HB HE HH MV NI NW RP SH SL SN ST TH'.split(' ').includes(c.area)) fail_('SET_LOCATION');
  c.region = String(p.TM_NUTS3||'').trim().toUpperCase();
  if (c.region && !/^DE[A-Z0-9]{3}$/.test(c.region)) fail_('CONFIG_NUTS');
  return c;
}

// Sheets may return a Date for an existing single, auto-formatted value.
function configDates_(value) {
  if (Object.prototype.toString.call(value) !== '[object Date]') return value;
  if (!Number.isFinite(value.getTime())) fail_('CONFIG_LIST');
  return Utilities.formatDate(value, TM.tz, 'yyyy-MM-dd');
}

function included_(s,c) {
  return !matches_(s,c.excluded_station_ids) && !(c.fuel==='super_plus' && matches_(s,c.unavailable_98_ids));
}

function matches_(s,ids) {
  return !!ids && (ids.includes(s.id) || ids.includes(s.tp_id) || ids.includes('tp:'+s.tp_id));
}

function confirmed_(s,c) {
  return c.fuel!=='super_plus' || matches_(s,c.confirmed_super_plus_ids);
}

function dateValid_(d) {
  return /^\d{4}-\d\d-\d\d$/.test(d) && Number.isFinite(dayNum_(d)) && addDay_(d,0)===d;
}

// ----- Dashboard.gs -----
function styleBoard_(sh) {
  sh.setHiddenGridlines(true);
  sh.setColumnWidth(1,208);
  sh.setColumnWidth(2,670);
  sh.setFrozenRows(2);
  sh.setRowHeights(1,17,40);
  sh.getRange(1,1,17,2).setFontFamily('Arial').setVerticalAlignment('middle').setWrap(true)
    .setBackground('#f3f6f7').setFontColor('#102e3b');
  sh.getRange(1,1,1,2).setBackground('#103544').setFontColor('#ffffff').setFontSize(15).setFontWeight('bold');
  sh.getRange(2,1,1,2).setBackground('#d1efe5').setFontSize(12).setFontWeight('bold');
  sh.getRange(3,1,15,1).setFontWeight('bold');
  sh.getRange(8,1,1,2).setBackground('#dbe6ec');
  sh.getRange(14,1,1,2).setBackground('#dbe6ec');
  sh.setRowHeights(3,3,58);
}

function fmtPrice_(p) {
  return Number.isFinite(p) ? p.toFixed(3).replace('.',',')+' €/l' : '–';
}

function fmtCt_(v) {
  return Number.isFinite(v) ? v.toFixed(1).replace('.',',')+' ct/l' : '–';
}

function describe_(s,o) {
  if (!o) return '–';
  const station=s.station_plan.directory[o.ref];
  const time=o.window ? o.date+' · '+o.window.join('–') : 'Beobachtung';
  const flag=s.settings.fuel==='super_plus' ? (o.confirmed ? ' · ROZ 98 bestätigt' : ' · ROZ 98 prüfen') : '';
  return time+' · '+station.name+', '+station.address+' · '+
    (flag ? 'ca. ' : '')+fmtPrice_(o.target_eur)+flag;
}

function scheduleText_(state) {
  return state.schedule_advice.map(x=>x.from+' → '+x.to+' Uhr prüfen. An '+x.material_days+'/'+x.days+
    ' Tagen früher günstiger, Ø '+fmtCt_(x.mean_opportunity_ct)+' über alle Tage.').join(' ') ||
    'Kein belastbarer Verschiebungsvorschlag';
}

function board_(ss,s) {
  const options=flatten_(s.station_plan), chosen=options.find(o=>o.key===s.decision.pick);
  const alt=chosen && options.find(o=>o.date===chosen.date && o.ref!==chosen.ref && !o.key.endsWith('N'));
  const next=options.find(o=>o.key===s.decision.next);
  const repl=options.find(o=>o.key==='D0R');
  const ev=s.evaluation, stats=ev.economics?.verified||ev.decisions;
  const stamp=iso=>iso ? Utilities.formatDate(new Date(iso),TM.tz,'dd.MM.yyyy HH:mm')+' Uhr' : '–';
  const model=s.settings.fuel==='super_plus' ? 'ROZ 98 geschätzt aus E5 + '+fmtCt_(s.settings.offset_eur*100)
    : s.settings.base.toUpperCase();
  const reasons={
    NO_WINDOW:'Kein belastbares Fenster',OBSERVATIONS_ONLY:'Nur aktuelle Beobachtungen',
    NO_TODAY:'Heute kein erreichbares Fenster',VERIFY_98:'Angebot vor der Fahrt prüfen',
    LIMITED_EVIDENCE:'Datenbasis eingeschränkt',FUTURE_UNCONFIRMED:'Späteres Angebot ungeprüft',
    NO_COMPARISON:'Kein Vergleichsfenster',DEADLINE:'Letzter möglicher Tag',
    NO_ERROR_ESTIMATE:'Fehlerschätzung fehlt noch',
    PRICE_ADVANTAGE:'Warten lohnt sich laut Modell',WITHIN_ERROR:'Vorteil innerhalb des Modellfehlers',
    WEAK_ANCHOR:'Preisniveau unsicher',NO_MATERIAL_GAIN:'Kein ausreichender Wartevorteil'
  };
  const previous=s.provider.observation;
  const basis=previous ? (previous.source==='tankerkoenig' ? 'Tankerkönig' : 'TankPuls')+
    ' · '+Math.floor(previous.age_seconds/60)+' Min. alt bei Berechnung · ' : '';
  const lines=[
    ['TANKMONITOR',model],
    ['Lokales Urteil',s.decision.action.replace(/_/g,' ')+'   ·   '+(reasons[s.decision.reason] || s.decision.reason)],
    ['Planfenster',describe_(s,chosen)],
    ['Andere Station',describe_(s,alt)],
    next && next!==chosen ? ['Früher günstig',describe_(s,next)] : ['Später heute',describe_(s,repl)],
    ['Beobachtet',previous ? 'Abruf ausgefallen · eingeschränkte Datenbasis · vor der Fahrt neu prüfen' : describe_(s,s.station_plan.current[0])],
    ['Preisvergleich','Jetzt minus Plan '+fmtCt_(s.decision.vs_now_ct)+' · Heute minus später '+fmtCt_(s.decision.advantage_ct)],
    [previous ? 'LETZTER PREISSTAND' : 'DATENSTAND',basis+stamp(s.last_fetch)+'   ·   neu prüfen ab '+stamp(s.valid_until)],
    ['Abdeckung','Abrufe 24 h '+s.quality.coverage24_pct+' %   ·   Preisfenster '+(s.quality.price_coverage24_pct ?? '–')+' %   ·   '+s.quality.days+' Profiltage   ·   '+s.stats.open+' nutzbare Preise'],
    ['Datenqualität',[s.quality.grade,...s.quality.flags,...s.provider.errors].join(' · ')],
    ['Aufgabenzeiten',scheduleText_(s)],
    ['Aufwärmphase',s.history_status ? 'Import offen '+s.history_status.remaining+' · übersprungen '+s.history_status.skipped : 'Lokale Messreihe'],
    ['Quelle',s.source],
    ['AUSWERTUNG',stats.n+' Entscheidungen aus '+stats.days+' Tagen   ·   '+stats.missing+' nicht prüfbar'],
    ['Mehrpreis im Rückblick',fmtCt_(stats.regret_ct)+' · 50 l '+(stats.euro ? stats.euro[1].toFixed(2).replace('.',',')+' €' : '–')+' · Verfügbarkeit '+(ev.availability_pct??'–')+' %'],
    ['Vergleichsmodell C',fmtCt_(ev.shadow_vs_primary.delta_ct)+' zum Basismodell   ·   '+ev.shadow_vs_primary.days+' Zieltage'],
    ['Hinweis','Positiver Preisvergleich bedeutet einen Vorteil für die spätere Option. Vor Abfahrt neu prüfen.']
  ];
  ss.getSheetByName('Dashboard').getRange(1,1,lines.length,2).setValues(lines.map(r=>r.map(safe_)));
}

// ----- DecisionPolicy.gs -----
/** Confirmed assortment takes priority. A cheaper unknown option stays visible. */

function rankOptions_(a) {
  return a.sort((x, y) => Number(y.confirmed) - Number(x.confirmed) || x.score - y.score || (x.distance ?? 1e9) - (y.distance ?? 1e9) || x.id.localeCompare(y.id));
}

function shortlist_(candidates) {
  const ranked = rankOptions_(candidates);
  if (!ranked.length) return [];
  const first = ranked[0];
  const other = ranked.find(x => x.confirmed !== first.confirmed && x.score < first.score) || ranked[1];
  return other ? [first, other] : [first];
}

function choose_(days, c, quality, noiseCt = null) {
  const choices = days.map(d => d.options[0] || null);
  const today = choices[0];
  const future = choices.slice(1).filter(Boolean);
  future.sort((x, y) => Number(y.confirmed) - Number(x.confirmed) || x.score_milli - y.score_milli || x.date.localeCompare(y.date));
  const later = future[0] || null;
  const gain = today && later ? ct_(today.score_milli - later.score_milli) : null;
  let pick = today || later;
  let reason = 'NO_WINDOW',
    action = 'DATENLAGE_UNZUREICHEND';
  if (pick) {
    action = 'OPTIONAL_TANKEN';
    if (!today) reason = 'NO_TODAY';
    else if (!today.confirmed) reason = 'VERIFY_98';
    else if (quality !== 'READY') reason = 'LIMITED_EVIDENCE';
    else if (later && !later.confirmed) reason = 'FUTURE_UNCONFIRMED';
    else if (!later) {
      reason = c.lastDay === today.date ? 'DEADLINE' : 'NO_COMPARISON';
      if (reason === 'DEADLINE') action = 'TANKEN';
    } else if (gain > 0 && gain >= c.wait_ct && noiseCt === null) {
      reason = 'NO_ERROR_ESTIMATE';
    } else if (gain > 0 && gain >= c.wait_ct && gain > noiseCt && later.anchor_recent && today.anchor_recent) {
      reason = 'PRICE_ADVANTAGE';
      action = 'ABWARTEN';
      pick = later;
    } else {
      action = 'TANKEN';
      reason = gain > 0 && gain <= noiseCt ? 'WITHIN_ERROR' : gain > 0 && gain >= c.wait_ct ? 'WEAK_ANCHOR' : 'NO_MATERIAL_GAIN';
    }
  }
  return {
    action,
    reason,
    pick: pick?.key || null,
    today: today?.key || null,
    later: later?.key || null,
    advantage_ct: gain,
    noise_ct: noiseCt
  };
}

function targetPrice_(milli, c) {
  return euro_(milli + (c.fuel === 'super_plus' ? Math.round(1000 * c.offset_eur) : 0));
}

function distanceClass_(meters) {
  if (!Number.isFinite(meters) || meters < 0) return null;
  return meters < 5000 ? 'lt_5_km' : 'ge_5_km';
}

function directory_(plan, s, c) {
  if (!plan.refs.has(s.id)) {
    const key = 's' + (plan.refs.size + 1);
    plan.refs.set(s.id, key);
    plan.directory[key] = {
      id: s.id,
      name: s.name,
      address: s.address,
      ...(c.distanceClasses ? {distance_class: distanceClass_(s.distance_m)} : {}),
      roz98: c.fuel !== 'super_plus' ? null : confirmed_(s, c) ? 'confirmed' : 'unknown'
    };
  }
  return plan.refs.get(s.id);
}

function observed_(plan, stations, c, now, delivery) {
  const day = local_(delivery).day,
    start = earliest_(delivery, c),
    end = endOfDay_(c, day);
  const verified = [],
    unknown = [];
  if (start >= end || start + 15 > 1440 || local_(now).day !== day) return;
  for (const s of stations) {
    if (!s.open || !validPrice_(s.price)) continue;
    const uncertain = !s.hours_checked || now - s.hours_checked > 7 * TM.day || s.hours?.unknown || s.special_unknown || !s.full24 && (specialDate_(day, s.area || c.area) || c.extra_closed_dates?.includes(day));
    const close = usableHours_(s, day, local_(now).minute, start + 15, now, c);
    if (close === null && !uncertain) continue;
    (close === null ? unknown : verified).push({
      s,
      id: s.id,
      score: s.price,
      confirmed: confirmed_(s, c),
      distance: s.distance_m,
      close
    });
  }
  const format = x => ({
    ref: directory_(plan, x.s, c),
    observed_base_eur: euro_(x.score),
    target_eur: targetPrice_(x.score, c),
    observed_at: iso_(x.s.seen ?? now),
    price_since: iso_(sourceTime_(x.s.price_ts)),
    source_seen: iso_(sourceTime_(x.s.seen_ts)),
    confirmed: x.confirmed,
    not_after: x.close === null ? null : slotStr_(Math.min(end, x.close - 15))
  });
  plan.current = shortlist_(verified).map(format);
  plan.unverified = shortlist_(unknown).map(format);
}

// The exact set of possible starts is frozen with the forecast, before any outcome is known.

function feasible_(s, c, day, from, end, now, isToday) {
  const intervals = [];
  if (!s.hours_checked || !s.hours || s.hours.unknown || s.special_unknown || now - s.hours_checked > 7 * TM.day || s.hours_checked > now) return intervals;
  if (isToday && !s.open && usableHours_(s, day, local_(now).minute, local_(now).minute + 1, now, c) !== null) return intervals;
  if (!s.full24 && (specialDate_(day, s.area || c.area) || c.extra_closed_dates?.includes(day))) return intervals;
  for (const [a, b] of s.hours.days[weekDay_(day)]) {
    let periods = [[a, b]];
    for (const o of s.overrides || []) {
      if (!o.closed || o.to <= day + 'T00:00' || o.from >= day + 'T24:00') continue;
      const lo = o.from.slice(0, 10) === day ? minute_(o.from.slice(11)) : 0;
      const hi = o.to.slice(0, 10) === day ? minute_(o.to.slice(11)) : 1440;
      periods = periods.flatMap(([l, r]) => [[l, Math.min(r, lo)], [Math.max(l, hi), r]]).filter(([l, r]) => l < r);
    }
    for (const [l, r] of periods) {
      const first = 15 * Math.ceil(Math.max(from, l) / 15);
      const final = 15 * Math.floor(Math.min(end - 60, r - 75) / 15);
      if (first <= final) intervals.push([first, final, r]);
    }
  }
  return intervals;
}

function modelFor_(ds, rs, s, day, area, variant) {
  const spec = modelSpec_(variant);
  const recent = windowDays_(ds, day, spec.days);
  const minPool = spec.legacy ? windowDays_(recent, day, 7) : recent;
  if (variant === 'yesterday') {
    const prev = last_(ds);
    if (!prev || prev.day !== addDay_(day, -1)) return null;
    const effects = new Map([...prev.slots].map(([t, p]) => [t, {
      mid: p,
      upper: p,
      n: 1
    }]));
    return {
      level: 0,
      recent: true,
      shape: () => ({
        effects,
        day_specific: false
      })
    };
  }
  if (minPool.length < POLICY.minDays) return null;
  const shapes = {};
  const shape = date => {
    const k = !spec.calendar ? 'all' : weekDay_(date) >= 5 ? 'weekend' : 'weekday';
    if (!shapes[k]) shapes[k] = profile_(recent, date, area, spec);
    return shapes[k];
  };
  const anchor = anchor_(recent, rs, s.id, day, shape(day));
  return anchor ? {
    ...anchor,
    shape
  } : null;
}

function option_(plan, x, c, date, key) {
  const w = x.w;
  return {
    key,
    date,
    ref: directory_(plan, x.s, c),
    window: [slotStr_(w.t), slotStr_(w.t + 60)],
    score_milli: Math.round(w.score),
    target_eur: targetPrice_(w.score, c),
    typical_base_eur: [euro_(w.low), euro_(w.high)],
    close: slotStr_(w.close),
    samples: w.n,
    ...(w.effective!==w.n ? {effective_samples:Math.round(w.effective*100)/100} : {}),
    confirmed: x.confirmed,
    anchor_recent: x.anchor_recent,
    profile: x.day_specific ? weekDay_(date) >= 5 ? 'weekend' : 'weekday' : 'neutral'
  };
}

function plan_(rs, train, live, c, now, allow, delivery = now, variant = 'primary', frozen = null, showCurrent = true, limits = null, trendDays = train) {
  const day = local_(delivery).day,
    start = earliest_(delivery, c);
  const stations = live.filter(s => included_(s, c) && s.name && s.address && (!s.seen || s.seen <= now));
  const plan = {
    directory: {},
    refs: new Map(),
    current: [],
    unverified: [],
    days_ahead: []
  };
  if (variant === 'primary' && showCurrent) observed_(plan, stations, c, now, delivery);
  const spec = modelSpec_(variant);
  const ready = allow && train.length >= (variant === 'yesterday' ? 1 : POLICY.minDays);
  if (ready || frozen) {
    const sd = ready ? stationDays_(train) : new Map(),
      slope = !ready || variant === 'yesterday' ? 0 : trend_(spec.legacy ? train.slice(-7) : windowDays_(trendDays, day, POLICY.trendDays));
    const anchors = knownAt_(rs, now).filter(r => r.day === day && !r.imported && r.ms >= now - POLICY.anchorMinutes * TM.minute && r.status === 'OK');
    const models = ready && stations.map(s => modelFor_(sd.get(s.id) || [], anchors, s, day, s.area || c.area, variant));
    if (ready) plan.slope_ct_day = ct_(slope);
    for (let i = 0; i < 7; i++) {
      const date = addDay_(day, i),
        end = endOfDay_(c, date),
        from = i === 0 ? start : c.tank_from * 60;
      const candidates = [],
        possible = [];
      if (end > 0) stations.forEach((s, j) => {
        const m = ready && models[j];
        const intervals = limits ? fixedIntervals_(limits[i], j, from, end) : feasible_(s, c, date, from, end, now, i === 0);
        if (!intervals.length) return;
        possible.push([j, ...intervals.flatMap(r => r.slice(0, 2))]);
        if (!m) return;
        const p = m.shape(date);
        const level = m.level + Math.max(-POLICY.maxTrend, Math.min(POLICY.maxTrend, slope ?? 0)) * POLICY.damping * Math.min(i, POLICY.trendHorizon);
        const find = (lower, ceiling = null) => bestWindow_(p.effects, level, lower, end, t => intervals.find(([lo, hi]) => lo <= t && t <= hi)?.[2] ?? null, ceiling);
        const w = find(from);
        if (w) candidates.push({
          id: s.id,
          s,
          w,
          find,
          score: w.score,
          distance: s.distance_m,
          confirmed: confirmed_(s, c),
          anchor_recent: m.recent,
          day_specific: p.day_specific
        });
      });
      if (frozen) frozen.push(possible);
      if (!ready) continue;
      const best = shortlist_(candidates);
      const options = best.map((x, j) => option_(plan, x, c, date, 'D' + i + (j ? 'B' : 'A')));
      if (i === 0 && best.length && variant === 'primary') {
        const w = best[0].find(best[0].w.t + 60);
        if (w) options.push(option_(plan, {
          ...best[0],
          w
        }, c, date, 'D0R'));
      }
      // Compare all stations, including ones outside the cheapest two. Keep
      // at most one extra option on the first day with a complete window.
      if (variant === 'primary' && best.length && !plan.next) {
        const cap = Math.round(best[0].score) + POLICY.nearMilli;
        let early = null;
        for (const x of candidates) {
          if (x.confirmed !== best[0].confirmed || Math.round(x.score) > cap) continue;
          const w = x.find(from, cap);
          if (w && (!early || w.t < early.w.t || w.t === early.w.t && w.score < early.w.score))
            early = {...x,w};
        }
        if (early) {
          let o = options.find(o => plan.directory[o.ref].id === early.id && o.window[0] === slotStr_(early.w.t));
          if (!o) {
            o = option_(plan, early, c, date, 'D' + i + 'N');
            options.push(o);
          }
          plan.next = o.key;
        }
      }
      plan.days_ahead.push({
        date,
        options
      });
    }
  }
  delete plan.refs;
  return plan;
}

function flatten_(plan) {
  return plan.days_ahead.flatMap(d => d.options);
}

// Only the forecast-time metadata required to reproduce eligibility and the comparison is retained.

function compactPlan_(plan, stations, choice) {
  const picks = {};
  for (const o of flatten_(plan)) {
    const id = plan.directory[o.ref].id;
    picks[o.key] = [stations.findIndex(s => s.id === id), minute_(o.window[0]), o.score_milli];
  }
  return {
    pick: choice.pick,
    action: choice.action,
    picks
  };
}

// ----- Economics.gs -----
/** Freeze the feasible set once per issue. Compare identical stations and
 * complete hours, separately for verified and conditional choices. */
function frontier_(f, outcomes, confirmed) {
  const limits=f.eligible;
  const byTime=new Map(), daily=[], dates=[];
  let opportunities=0, measured=0;
  for (let i=0;i<limits.length;i++) {
    const date=addDay_(f.day,i), slots=outcomes.get(date);
    let best=null, allowed=false;
    for(const [j,...ranges] of limits[i]) {
      if(confirmed && !f.meta[j][1]) continue;
      for(let k=0;k<ranges.length;k+=2) for(let t=ranges[k];t<=ranges[k+1];t+=15) {
        allowed=true;
        opportunities++;
        const p=realized_(slots,f.meta[j][0],t);
        if(p===null) continue;
        measured++;
        best=best===null?p:Math.min(p,best);
        const key=i*1440+t;
        if(!byTime.has(key)||byTime.get(key)>p) byTime.set(key,p);
      }
    }
    if(allowed) { daily[i]=best; dates.push(date); }
  }
  const visible=daily.filter(x=>x!==undefined);
  return {daily,byTime,dates,opportunities,measured,
    best:visible.length && visible.every(Number.isFinite)?Math.min(...visible):null};
}

function economicCase_(f, book, outcomes, frontier, today, sameDay=false) {
  const key=sameDay?'D0A':book?.pick;
  const pick=result_(book,key,outcomes,f);
  if(!pick) return null;
  const end=sameDay?f.day:last_(frontier.dates);
  if(!end || end>=today) return null;
  const t=book.picks[key][1];
  const now=result_(book,'D0A',outcomes,f);
  const later=frontier.daily.slice(1).filter(Number.isFinite);
  const best=sameDay?frontier.daily[0]:frontier.best;
  const sameTime=frontier.byTime.get(1440*pick.i+t);
  const comparable=now?.confirmed===pick.confirmed && now.actual!=null && pick.actual!=null;
  return {...pick,day:f.day,best, action:book.action, t,
    station:book.picks[key][0],at_time:sameTime,
    wrong_wait: !sameDay && book.action==='ABWARTEN' && comparable ? pick.actual>now.actual : null,
    wrong_today: !sameDay && book.action==='TANKEN' && pick.i===0 && later.length &&
      pick.actual!==null && best!=null ? pick.actual>Math.min(...later) : null};
}

function decisionStats_(cases) {
  const valid=cases.filter(x=>x.actual!=null && x.best!=null);
  const fraction=(values,pred)=>values.length?Math.round(100*values.filter(pred).length/values.length):null;
  const count=key=>({wrong:valid.filter(x=>x[key]===true).length,n:valid.filter(x=>x[key]!=null).length});
  return {...slotSummary_(cases),
    cheap_pct:fraction(valid,x=>x.actual-x.best<=POLICY.nearMilli),
    time_hit_pct:fraction(valid,x=>x.at_time===x.best),
    station_hit_pct:fraction(valid,x=>x.actual===x.at_time),
    wrong_wait:count('wrong_wait'), wrong_today:count('wrong_today')};
}

function economicReview_(selected, outcomes, today) {
  const cases=[], conditional=[], candidates={}, observed=[], waitSpot=[];
  let changed=0, paired=0, measured=0, opportunities=0;
  for(const f of selected) {
    const frontiers=new Map();
    const score=(book,d0=false)=>{
      const key=d0?'D0A':book?.pick;
      if(!book?.picks?.[key]) return null;
      const verified=f.meta[book.picks[key][0]][1];
      if(!frontiers.has(verified)) frontiers.set(verified,frontier_(f,outcomes,verified));
      const frontier=frontiers.get(verified);
      const item=economicCase_(f,book,outcomes,frontier,today,d0);
      if(item && !d0 && book===f.primary && verified) {
        measured+=frontier.measured; opportunities+=frontier.opportunities;
      }
      return item;
    };
    const main=score(f.primary), first=f.contenders ? score(f.primary,true) : null;
    if(main) (main.confirmed?cases:conditional).push(main);
    if(main?.confirmed && main.actual!=null && main.best!=null && f.spot) {
      const ref=score(f.spot);
      if(ref?.confirmed && ref.actual!=null) {
        observed.push({day:f.day,a:main.actual,b:ref.actual});
        if(main.action==='ABWARTEN') waitSpot.push(main.actual>ref.actual);
      }
    }
    const alternatives={...f.contenders};
    if(f.contenders && f.naive) alternatives.yesterday=f.naive;
    for (const [k,v] of Object.entries(alternatives)) {
      const row=candidates[k]||(candidates[k]={issues:0,choices:0,d0:[],paired:[],changed:0,settled:[]});
      row.issues++;
      if(v.pick && f.meta[v.picks[v.pick][0]][1]) row.choices++;
      const x=score(v,true), y=score(v);
      if(x?.confirmed) row.d0.push(x);
      if(y?.confirmed) row.settled.push(y);
      if(first?.confirmed && x?.confirmed && first.actual!=null && x.actual!=null) {
        row.paired.push({day:f.day,a:x.actual,b:first.actual});
        if(x.t!==first.t || x.station!==first.station) row.changed++;
      }
    }
    if(f.primary?.pick && f.shadow?.pick) {
      paired++;
      if(f.primary.action!==f.shadow.action) changed++;
    }
  }
  return {verified:decisionStats_(cases),conditional:conditional.length?decisionStats_(conditional):null,
    observed_windows:measured,eligible_windows:opportunities,vs_spot:paired_(observed),
    wrong_wait_vs_spot:{wrong:waitSpot.filter(Boolean).length,n:waitSpot.length},
    shadow_action_changes:changed,shadow_action_pairs:paired,
    contenders:Object.fromEntries(Object.entries(candidates).map(([k,r])=>[k,{
      issues:r.issues,choices:r.choices,changed:r.changed,vs_primary:paired_(r.paired),
      today:slotSummary_(r.d0),decisions:slotSummary_(r.settled)
    }]))};
}

// Earliest feasible *hour*, ranked by the latest price then distance.
// This is an observable comparator, not a promise to buy at the spot price.
function spotBook_(eligible, stations, c, firstStart) {
  const a=[];
  for(const [j,start] of eligible[0]||[]) {
    const s=stations[j];
    if(start!==firstStart || !s.open || !validPrice_(s.price) || !confirmed_(s,c)) continue;
    a.push({j,start,p:s.price,d:s.distance_m??1e9});
  }
  a.sort((a,b)=>a.start-b.start||a.p-b.p||a.d-b.d);
  const x=a[0];
  return x?{pick:'D0A',action:'SPOT',picks:{D0A:[x.j,x.start,x.p]}}:null;
}

// ----- Evaluation.gs -----
/** A supplementary station/slot diagnostic, independent of the frozen decision scores. */

// An origin at the beginning of each target day. Use only inputs already
// received at that origin. Imported prices are never diagnostic outcomes.
function diagnostic_(days, area, spec = modelSpec_('primary'), today = null) {
  const err=[], naive=[];
  let evaluated=0;
  if (!days.length) return {days:0,n:0,mae_ct:null,naive_mae_ct:null};
  const reference=today || addDay_(last_(days).day,1);
  const stations=stationDays_(days);
  const available=new Map(days.map(d=>[d.day,Math.max(...[...d.slots.values()].map(r=>r.available??r.ms??0))]));
  for (const target of windowDays_(days,reference,POLICY.diagnosticDays)) {
    if ([...target.slots.values()].every(r=>r.imported)) continue;
    const before=err.length, origin=timeOn_(target.day,0);
    for(const [id,series] of stations) {
      const ds=windowDays_(series,target.day,spec.days).filter(x=>available.get(x.day)<=origin);
      const prev=last_(ds);
      if(ds.length<POLICY.minDays || prev.day!==addDay_(target.day,-1)) continue;
      const p=profile_(ds,target.day,area,spec);
      for(const [t,r] of target.slots) {
        const actual=r.prices[id];
        if (r.imported || !validPrice_(actual) || !p.effects.has(t) || !prev.slots.has(t)) continue;
        err.push(Math.abs(actual-prev.level-p.effects.get(t).mid));
        naive.push(Math.abs(actual-prev.slots.get(t)));
      }
    }
    if(err.length>before) evaluated++;
  }
  return {days:evaluated,n:err.length,mae_ct:ct_(mean_(err)),naive_mae_ct:ct_(mean_(naive))};
}

function indexOutcomes_(rs) {
  const out = new Map();
  for (const r of rs) {
    if (r.imported || !r.provider) continue;
    if (!out.has(r.day)) out.set(r.day, new Map());
    out.get(r.day).set(r.slot, r.prices);
  }
  // These day maps are immutable for this evaluation. Never share cached
  // outcomes across forecasts made at different information cutoffs.
  for(const slots of out.values()) slots.hours=new Map();
  return out;
}

function realized_(slots, id, t) {
  if(!slots) return null;
  if(!slots.hours) return observedHour_(slots,id,t);
  let values=slots.hours.get(id);
  if(!values) { values=[]; slots.hours.set(id,values); }
  const i=t/15;
  if(values[i]===undefined) values[i]=observedHour_(slots,id,t);
  return values[i];
}

function observedHour_(slots, id, t) {
  let worst = 0;
  for (let j = 0; j < 60; j += 15) {
    const p = slots?.get(t + j)?.[id];
    if (!validPrice_(p)) return null;
    worst = Math.max(worst, p);
  }
  return worst;
}

function oracle_(slots, forecast, i, confirmedOnly) {
  if (!slots) return null;
  let best = Infinity;
  for (const [j, ...ranges] of forecast.eligible[i] || []) {
    if (confirmedOnly && !forecast.meta[j][1]) continue;
    for (let k = 0; k < ranges.length; k += 2) {
      for (let t = ranges[k]; t <= ranges[k + 1]; t += 15) {
        const actual = realized_(slots, forecast.meta[j][0], t);
        if (actual !== null) best = Math.min(best, actual);
      }
    }
  }
  return Number.isFinite(best) ? best : null;
}

function result_(book, key, days, f) {
  const pick = book?.picks[key];
  if (!pick) return null;
  const [j, t, score] = pick,
    i = Number(key[1]);
  const actual = realized_(days.get(addDay_(f.day, i)), f.meta[j][0], t);
  return {
    actual,
    score,
    i,
    confirmed: f.meta[j][1]
  };
}

// At most one observation per nominal task. Late recalculations are never backdated.

function latestIssues_(logs, now) {
  const byIssue = new Map();
  for (const f of logs) {
    if (f.due > now || f.available > f.due || f.received > f.due || f.due - f.received > TM.maxAge || f.available < f.received) continue;
    const old = byIssue.get(f.issue);
    if (!old || old.available < f.available) byIssue.set(f.issue, f);
  }
  return [...byIssue.values()];
}

function slotSummary_(values) {
  const ok = values.filter(x => x.actual !== null && x.best !== null);
  const losses=ok.map(x=>x.actual-x.best);
  const mean=mean_(losses);
  return {
    due: values.length,
    n: ok.length,
    days: new Set(ok.map(x => x.day)).size,
    missing: values.length - ok.length,
    missing_pct: values.length ? Math.round(100 * (1 - ok.length / values.length)) : null,
    mae_ct: ct_(mean_(ok.map(x => Math.abs(x.score - x.actual)))),
    regret_ct: ct_(mean),
    median_ct: ct_(med_(losses)), p90_ct:ct_(q_(losses,.9)), p95_ct:ct_(q_(losses,.95)),
    euro: mean===null ? null : [30,50,60].map(l=>Math.round(mean*l/10)/100)
  };
}

function paired_(pairs) {
  const both = pairs.filter(p => p.a != null && p.b != null);
  return {
    n: both.length,
    days: new Set(both.map(p => p.day)).size,
    missing: pairs.length - both.length,
    delta_ct: ct_(mean_(both.map(p => p.a - p.b)))
  };
}

function evaluate_(logs, rs, now, feedback = []) {
  const days = indexOutcomes_(knownAt_(rs, now)),
    today = local_(now).day;
  const horizon = Array.from({
    length: 7
  }, () => []);
  const vsToday = [],
    vsNaive = [],
    shadow = [],
    settled = [],
    ai = {},
    recent = [];
  const selected = latestIssues_(logs, now);
  const deadlines = new Set(logs.filter(f=>f.due<=now && f.available<=now).map(f=>f.issue));
  const verified=selected.filter(f=>f.primary?.pick && f.meta[f.primary.picks[f.primary.pick][0]][1]).length;
  let different = 0;
  const shadowPicks = [];
  let unscored = 0;
  for (const f of selected) {
    const main = f.primary;
    if (!main?.pick) {
      unscored++;
      continue;
    }
    const pick = result_(main, main.pick, days, f);
    const first = result_(main, 'D0A', days, f);
    const cache = {};
    const best = (i, confirmed) => {
      const key = i + ':' + confirmed;
      if (!(key in cache)) cache[key] = oracle_(days.get(addDay_(f.day, i)), f, i, confirmed);
      return cache[key];
    };
    for (let i = 0; i < 7; i++) {
      const date = addDay_(f.day, i);
      if (date >= today) break;
      const key = 'D' + i + 'A',
        a = result_(main, key, days, f),
        b = result_(f.shadow, key, days, f);
      if (!a) continue;
      horizon[i].push({
        ...a,
        day: date,
        best: best(i, a.confirmed)
      });
      shadow.push({
        a: b?.actual,
        b: a.actual,
        day: date
      });
      if (b && b.actual !== null && a.actual !== null && (f.shadow.picks[key][0] !== main.picks[key][0] || f.shadow.picks[key][1] !== main.picks[key][1])) different++;
    }
    const lastIndex = f.eligible.reduce((k, r, i) => r.length ? i : k, 0);
    if (addDay_(f.day, lastIndex) >= today) continue;
    const all = f.eligible.map((r, i) => r.some(([j]) => !pick.confirmed || f.meta[j][1]) ? best(i, pick.confirmed) : undefined).filter(x => x !== undefined);
    // Missing an entire eligible day invalidates the seven-day oracle.
    const min = all.length && !all.includes(null) ? Math.min(...all) : null;
    settled.push({
      ...pick,
      best: min,
      day: f.day
    });
    const alt = result_(f.shadow, f.shadow?.pick, days, f);
    shadowPicks.push({
      a: alt?.actual,
      b: pick.actual,
      day: f.day
    });
    const naive = result_(f.naive, f.naive?.pick, days, f);
    vsToday.push({
      a: pick.actual,
      b: first?.actual,
      day: f.day
    });
    vsNaive.push({
      a: pick.actual,
      b: naive?.actual,
      day: f.day
    });
  }
  // Score AI against precisely the public revision that it actually read.
  for (const v of feedback) {
    const f = logs.find(x => x.revision === v.revision);
    if (!f?.primary?.pick) continue;
    const a = result_(f.primary, v.pick, days, f),
      b = result_(f.primary, f.primary.pick, days, f);
    if (!a || !b || addDay_(f.day, Math.max(a.i, b.i)) >= today) continue;
    const by = ai[v.client] || (ai[v.client] = []);
    by.push({
      a: a.actual,
      b: b.actual,
      day: f.day
    });
    recent.push({
      date: f.day,
      client: v.client,
      reason: v.reason,
      choice: v.pick,
      local: f.primary.pick,
      delta_ct: a.actual !== null && b.actual !== null ? ct_(a.actual - b.actual) : null
    });
  }
  return {
    issues: selected.length,
    recorded:deadlines.size,
    late_or_stale:deadlines.size-selected.length,
    availability_pct: deadlines.size ? Math.round(100*verified/deadlines.size) : null,
    plan_pct: deadlines.size ? Math.round(100*(selected.length-unscored)/deadlines.size) : null,
    economics: economicReview_(selected,days,today),
    abstained: unscored,
    horizon: horizon.map(slotSummary_),
    decisions: slotSummary_(settled),
    vs_today: paired_(vsToday),
    vs_yesterday: paired_(vsNaive),
    shadow_vs_primary: {
      ...paired_(shadow),
      different
    },
    shadow_decisions: paired_(shadowPicks),
    ai_vs_local: Object.fromEntries(Object.entries(ai).map(([k, v]) => [k, paired_(v)])),
    ai_recent: recent.slice(-6)
  };
}

// This measures opportunity, not a causal saving. Compare identical days and price units.

function scheduleAdvice_(days, c) {
  const comparable = days.slice(-POLICY.scheduleDays).map(d => {
    const slots = new Map([...d.slots].map(([t, r]) => [t, r.prices]));
    const minima = [];
    for (let t = c.tank_from * 60; t + 60 <= c.tank_to * 60; t += 15) {
      const prices = Object.keys(slots.get(t) || {}).map(id => realized_(slots, id, t)).filter(Number.isFinite);
      if (prices.length >= 3) minima.push([t, Math.min(...prices)]);
    }
    return minima;
  });
  const advice = [];
  for (const [i, task] of c.tasks.entries()) {
    for (const shift of [30, 60, 90, 120]) {
      const proposed = task - shift;
      if (proposed < 300 || i && proposed < c.tasks[i - 1] + 60) continue;
      const start = Math.max(c.tank_from * 60, proposed + 30);
      const old = task + 30,
        gains = [];
      for (const minima of comparable) {
        const early = minima.filter(([t]) => t >= start && t < old);
        const later = minima.filter(([t]) => t >= old);
        if (!early.length || early.length < (old - start) / 15 * .8 || !later.length || later.length < .8 * ((c.tank_to * 60 - 60 - old) / 15 + 1)) continue;
        gains.push(Math.max(0, Math.min(...later.map(x => x[1])) - Math.min(...early.map(x => x[1]))));
      }
      const wins = gains.filter(v => v >= Math.max(10, c.wait_ct * 10)).length;
      if (gains.length >= 10 && wins / gains.length >= .4 && mean_(gains) >= 10) {
        advice.push({
          from: slotStr_(task),
          to: slotStr_(proposed),
          days: gains.length,
          material_days: wins,
          mean_opportunity_ct: ct_(mean_(gains)),
          basis: 'live_base_prices'
        });
        break;
      }
    }
  }
  return advice;
}

// ----- Feedback.gs -----
/** Optional, separate spreadsheet. No code, URLs, prices or timestamps are accepted as input. */

function installFeedback_(ss, p) {
  let inbox;
  if (p.getProperty('TM_INBOX_ID')) inbox = SpreadsheetApp.openById(p.getProperty('TM_INBOX_ID'));
  else {
    inbox = SpreadsheetApp.create('Tankmonitor · KI-Rückmeldungen');
    p.setProperty('TM_INBOX_ID', inbox.getId());
    const tab = inbox.getSheets()[0];
    tab.setName('Inbox');
    tab.getRange(1, 1, 1, 4).setValues([['revision', 'client', 'pick', 'reason']]);
    tab.getRange('A:D').setNumberFormat('@');
    tab.setFrozenRows(1);
  }
  ss.getSheetByName('State').getRange('A4').setValue(inbox.getUrl());
}

function feedbackValid_(row, f, accepted, now) {
  const [revision, client, pick, reason] = row;
  if (!f ||
      revision !== f.revision ||
      !['chatgpt', 'gemini', 'claude', 'other'].includes(client) ||
      !['same', 'market', 'hours', 'fuel', 'weather', 'policy', 'other'].includes(reason) ||
      !/^D[0-6][ABRN]$/.test(pick) ||
      !f.primary.pick ||
      !f.primary.picks[pick] ||
      f.available > now ||
      now > f.due + 25 * 60000 ||
      now - f.received > TM.maxAge) return false;
  const start = k => timeOn_(addDay_(f.day, Number(k[1])), f.primary.picks[k][1]);
  if (now >= Math.min(start(pick), start(f.primary.pick))) return false;
  return !accepted.some(v => v.client === client && v.issue === f.issue);
}

function ingest_(ss, c, p, ctl, logs, now) {
  const id = p.getProperty('TM_INBOX_ID');
  ctl.feedback = !!id;
  if (!id) return;
  try {
    const sh = SpreadsheetApp.openById(id).getSheetByName('Inbox');
    const end = sh.getLastRow();
    if (end <= 1) return;
    const start = Math.max(2, end - 99);
    const rows = sh.getRange(start, 1, end - start + 1, 4).getValues();
    const accepted = readFeedback_(ss, c).map(v => ({
      ...v,
      issue: logs.find(f => f.revision === v.revision)?.issue
    }));
    for (const row of rows) {
      const f = logs.find(x => x.revision === row[0]);
      const received = Math.max(now, Date.now());
      if (!feedbackValid_(row, f, accepted, received)) continue;
      append_(ss.getSheetByName('Feedback'), [received, c.generation, ...row]);
      accepted.push({
        issue: f.issue,
        client: row[1]
      });
    }
    ctl.feedbackError = null;
  } catch (e) {
    ctl.feedbackError = 'INBOX_UNAVAILABLE';
  }
}

// ----- History.gs -----
/** Only half-open validity intervals are evidence. No backfill before the first change. */

function intervals_(d, fuel, received) {
  if (!d || !Array.isArray(d.items) || d.items.length !== d.count || !Number.isFinite(sourceTime_(d.since))) fail_('HISTORY_SCHEMA');
  const start = Math.max(sourceTime_(d.since), received - 28 * TM.day);
  const items = [];
  for (const x of d.items) {
    if (x.fuel !== fuel || !validPrice_(x.priceCents) || x.validFrom === null) continue;
    const a = sourceTime_(x.validFrom),
      b = x.validTo === null ? received : sourceTime_(x.validTo);
    if (!Number.isFinite(a) || !Number.isFinite(b) || a >= b || a > received) fail_('HISTORY_TIME');
    if (b > start) items.push([Math.max(a, start), Math.min(received, b), x.priceCents]);
  }
  items.sort((a, b) => a[0] - b[0]);
  if (items.some((v, i) => i > 0 && v[0] < items[i - 1][1])) fail_('HISTORY_OVERLAP');
  return items;
}

function readHistory_(history, c, until) {
  const sources = history.filter(h => h[0] <= until && h[1] === c.generation).map(h => ({
    id: h[2],
    available: h[0],
    items: json_(h[3], []),
    i: 0
  }));
  if (sources.length < 3) return [];
  const out = [],
    first = local_(until).day;
  for (let d = -TM.retention; d < 0; d++) {
    const day = addDay_(first, d),
      start = c.tank_from * 60;
    const base = timeOn_(day, start);
    for (let t = start; t < c.tank_to * 60; t += 15) {
      const ms = base + (t - start) * 60000;
      if (ms < until - TM.retention * TM.day) continue;
      const prices = {};
      let available = 0;
      for (const h of sources) {
        while (h.i < h.items.length && h.items[h.i][1] <= ms) h.i++;
        const x = h.items[h.i];
        if (!x || x[0] > ms) continue;
        prices[h.id] = x[2];
        available = Math.max(available, h.available);
      }
      const p = Object.values(prices);
      if (p.length >= 3) out.push({
        ms,
        available,
        imported: true,
        day,
        slot: t,
        provider: 'tankpuls',
        prices,
        status: 'OK',
        p10: q_(p, .1),
        open: p.length
      });
    }
  }
  return out;
}

function historyStep_(ss, c, p, ctl, now) {
  if (!ctl.queue?.length) return;
  const key = p.getProperty('TANKPULS_KEY'),
    group = key ? 'tankpuls' : 'details';
  if (!ready_(ctl, group, now)) return;
  const sh = ss.getSheetByName('History');
  const [id, tp] = ctl.queue[0];
  try {
    if (!cells_(sh).some(row => row[1] === c.generation && row[2] === id)) {
      const path = 'https://api.tankpuls.de/api/history/' + tp + '?fuel=' + c.base + '&days=28';
      const result = request_(path, key, 'tp');
      const ms = Date.now(),
        items = intervals_(result.d, c.base, ms);
      if (!items.length) fail_('HISTORY_EMPTY');
      append_(sh, [ms, c.generation, id, sizeCheck_(JSON.stringify(items))]);
    }
    ctl.queue.shift();
    delete ctl.fail[group];
  } catch (e) {
    const code = code_(e);
    ctl.importError = code;
    if (code === 'HTTP_429') markFail_(ctl, group, e, Date.now());
    else {
      ctl.skipped++;
      ctl.queue.shift();
    }
  }
  ctl.historyStatus = {
    remaining: ctl.queue.length,
    skipped: ctl.skipped,
    last_error: ctl.importError || null
  };
}

// ----- Main.gs -----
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
      // Append-only observations and forecasts. Bound reads, never prune raw history.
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

// ----- ModelPolicy.gs -----
/** Units: calendar days, minutes and integer thousandths of EUR/l. */
const POLICY = Object.freeze({
  profileDays: 7, trendDays: 7, anchorMinutes: 60, fallbackDays: 2,
  diagnosticDays: 28, scheduleDays: 56, comparisonDays: 42, evaluationDays: 28,
  dayCoverage: .8, stationSlots: 8, minDays: 4, minSamples: 3, slotCoverage: .6, upper: .75,
  reference: 4, suspect: 3, confirm: 4, overlap: .75, minimumSlots: 24,
  share: .25, magnitude: 15, individual: 12, commonStations: 3, oldWeight: .25,
  nearMilli: 5, maxTrend: 25, damping: .5, trendHorizon: 2,
  residualSlots:12, errorDays:2, errorPairs:100, highError:5, relativeFloor:3, relativeFactor:1.5,
  calibrationDays:5, highMissing:40, unstable: 18, countRatio: .65, minCoverage: 80, fullCoverage: 85
});

function modelSpec_(variant) {
  if (typeof variant === 'object') return variant;
  if (variant === 'shadow') return {days:28,calendar:true,legacy:true};
  return {days:POLICY.profileDays};
}

function windowDays_(ds, day, n) {
  const lower = addDay_(day,-n);
  return ds.filter(d => d.day >= lower && d.day < day);
}

function effectiveN_(pairs) {
  let sum = 0, squares = 0;
  for (const [,w] of pairs) { sum += w; squares += w*w; }
  return squares ? sum*sum/squares : 0;
}

// Interpolate between cumulative weight midpoints, rescaled to [0,1].
// Equal weights reduce exactly to q_. All weights are strictly positive.
function weightedQ_(pairs, p) {
  const a = pairs.slice().sort((x,y)=>x[0]-y[0]);
  if (!a.length) return null;
  if (p < 0 || p > 1 || a.some(([v,w])=>!(w>0) || !Number.isFinite(w) || !Number.isFinite(v))) fail_('BAD_WEIGHTS');
  const target = p * (a.reduce((s,v)=>s+v[1],0) - (a[0][1]+last_(a)[1])/2);
  let pos = 0;
  for (let i=1;i<a.length;i++) {
    const span = (a[i-1][1]+a[i][1])/2;
    if (pos+span >= target) return a[i-1][0]+(a[i][0]-a[i-1][0])*(target-pos)/span;
    pos += span;
  }
  return last_(a)[0];
}

// Reuse the exact eligible start sets of the frozen issue for counterfactuals.
// Synthetic close is only a planning bound. Never show it as opening hours.
function fixedIntervals_(day,j,from,end) {
  const r = day?.find(row=>row[0]===j), out=[];
  if (r) for(let k=1;k<r.length;k+=2) {
    const low=Math.max(from,r[k]), high=Math.min(end-60,r[k+1]);
    if (low<=high) out.push([low,high,high+75]);
  }
  return out;
}

// Compare the same stations at the same slots. Re-centre each station on
// the common slots, so neither a new cheap station nor a level shift is a break.
function shapeSignal_(days, confirm, reference = POLICY.reference, rule = POLICY) {
  const need=reference+confirm;
  if (days.length<need) return {status:'SHORT'};
  const block=days.slice(-need);
  if (dayNum_(last_(block).day)-dayNum_(block[0].day)!==need-1) return {status:'GAP'};
  const feeds=new Set(), origins=new Set();
  for (const d of block) for (const r of d.slots.values()) {
    feeds.add(r.provider); origins.add(!!r.imported);
  }
  if (feeds.size>1 || origins.size>1) return {status:'SOURCE'};
  const stations=stationDays_(block);
  const shared=[...stations.values()].filter(ds=>ds.length===need);
  if (shared.length<rule.commonStations || shared.length<stations.size*.5) return {status:'POPULATION'};
  const bySlot=new Map();
  for (const ds of shared) {
    const slots=[...ds[0].slots.keys()].filter(t=>ds.every(d=>d.slots.has(t)));
    if (slots.length<rule.minimumSlots) continue;
    const levels=ds.map(d=>med_(slots.map(t=>d.slots.get(t))));
    for (const t of slots) {
      const a=ds.map((d,i)=>d.slots.get(t)-levels[i]);
      const old=med_(a.slice(0,reference));
      if (!bySlot.has(t)) bySlot.set(t,[]);
      bySlot.get(t).push(a.slice(reference).map(x=>x-old));
    }
  }
  let aligned=0;
  const magnitudes=[];
  for (const rows of bySlot.values()) {
    if (rows.length<Math.max(rule.commonStations,Math.ceil(shared.length*rule.overlap))) continue;
    const changes=rows[0].map((_,i)=>med_(rows.map(x=>x[i])));
    magnitudes.push(Math.abs(med_(changes)));
    if (changes.every(x=>x>=rule.individual) || changes.every(x=>x<=-rule.individual)) aligned++;
  }
  const n=magnitudes.length;
  if(n<rule.minimumSlots) return {status:'GAP',matched:n};
  const magnitude=q_(magnitudes,.75);
  const signal=magnitude>=rule.magnitude && aligned>=rule.share*n;
  return {status:signal ? (confirm>=rule.confirm?'CONFIRMED':'SUSPECT') : 'NORMAL',
    matched:n,aligned,magnitude,from:signal?block[reference].day:null};
}

function adaptive_(days, previous, today) {
  const train=windowDays_(days,today,POLICY.profileDays);
  const evidence=windowDays_(days,today,POLICY.reference+POLICY.confirm);
  let signal={status:'SHORT'};
  if (last_(evidence)?.day===addDay_(today,-1)) {
    signal=shapeSignal_(evidence,POLICY.confirm);
    if(signal.status!=='CONFIRMED') {
      const short=shapeSignal_(evidence,POLICY.suspect);
      if(short.status==='SUSPECT'||signal.status==='SHORT') signal=short;
    }
  }
  return {since:null,reset:false,train,signal,drift:signal.magnitude??null};
}

// Same eligible hours and risk policy, only profile history varies.
// Compact books keep only the chosen hour and today's choice for paired scoring.
function comparisonBooks_(days,rows,stations,c,now,delivery,limits,quality,noise,since,canCompare) {
  const day=local_(delivery).day, out={};
  const recent=rows.filter(r=>r.ms>=now-POLICY.anchorMinutes*TM.minute);
  const specs=[7,14,21,28,42].filter(n=>n!==POLICY.profileDays)
    .map(n=>['n'+n,{days:n}]);
  specs.push(['calendar28',{days:28,calendar:true}],['weighted28',{days:28,halfLife:14}]);
  specs.push(['delayed28',{days:28,since}],['adaptive28',{days:28,halfLife:14,downBefore:since}]);
  for(const [key,spec] of specs) {
    const sample=windowDays_(days,day,spec.days).filter(d=>!spec.since||d.day>=spec.since);
    const p=plan_(recent,sample,stations,c,now,canCompare,delivery,spec,null,false,limits,days);
    const restricted=quality.grade!=='READY'||sample.some(d=>d.slots.values().next().value?.imported);
    const choice=choose_(p.days_ahead,c,restricted?'LIMITED':'READY',noise);
    const b=compactPlan_(p,stations,choice);
    for(const k of Object.keys(b.picks)) if(k!==b.pick && k!=='D0A') delete b.picks[k];
    out[key]=b;
  }
  return out;
}

// ----- Notifications.gs -----
/** One alert on entering a cheap period. Re-arm only after recovery or a new day. */

function opportunity_(s, rows, now, ctl, c) {
  const day = local_(now).day;
  const good = rows.filter(r => !r.imported && r.status === 'OK' && r.day === day && r.ms < Date.parse(s.last_fetch) && r.ms >= now - 75 * 60000).slice(-4);
  const o = s.station_plan.current[0];
  if (!o ||
      !o.confirmed ||
      good.length < 3 ||
      !s.provider.active ||
      now > Date.parse(s.valid_until) ||
      local_(now).minute < c.tank_from * 60 - 30 ||
      earliest_(now, c) > minute_(o.not_after) ||
      s.quality.flags.some(x => ['SOURCE_MISMATCH', 'FEED_STATIC', 'THIN', 'STATION_COUNT_DROP', 'REGION_CONFLICT'].includes(x))) return null;
  const st = s.station_plan.directory[o.ref];
  const history = good.map(r => r.prices[st.id]).filter(validPrice_);
  if (history.length < 3) return null;
  const drop = ct_(med_(history) - 1000 * o.observed_base_eur);
  if (drop < c.alert_drop_ct / 2 || ctl.alertDay !== day) ctl.inDip = false;
  if (drop < c.alert_drop_ct || ctl.inDip || now - (ctl.lastAlert || 0) < 3 * 3600000) return null;
  return {
    day,
    body: describe_(s, o) + '\n' + s.settings.base.toUpperCase() + ' beobachtet bei ' + fmtPrice_(o.observed_base_eur) +
      ', ' + fmtCt_(drop) + ' unter dem vorherigen Stundenmedian dieser Station.' +
      '\nStand ' + Utilities.formatDate(new Date(s.last_fetch), TM.tz, 'dd.MM.yyyy HH:mm') + ' Uhr. Vor Abfahrt neu prüfen. Keine Preisgarantie.\n' + s.source
  };
}

function notify_(ss, p, c, s, rows, ctl, now) {
  const to = String(p.getProperty('TM_ALERT_TO') || '').trim();
  if (!to) return;
  if (!/^[^@\s,;<>]+@[^@\s,;<>]+\.[^@\s,;<>]+$/.test(to)) {
    ctl.mail = 'ADDRESS_INVALID';
    return;
  }
  const item = opportunity_(s, rows, now, ctl, c);
  const weekly = s.schedule_advice.length && now - (ctl.adviceSent || 0) >= 7 * TM.day && local_(now).minute >= 540 && local_(now).minute < 1200;
  if (!item && !weekly) return;
  try {
    if (MailApp.getRemainingDailyQuota() < 1) {
      ctl.mail = 'NO_QUOTA';
      return;
    }
    // Reserve BEFORE delivery. A crash may lose a message but will not send it twice.
    if (item) {
      ctl.lastAlert = now;
      ctl.alertDay = item.day;
      ctl.inDip = true;
    }
    if (weekly) ctl.adviceSent = now;
    ctl.mail = 'RESERVED';
    saveControl_(ss, ctl);
    SpreadsheetApp.flush();
    const body = [item?.body, weekly ? scheduleText_(s) + '\n' + s.source : null].filter(Boolean).join('\n\n');
    MailApp.sendEmail(to, 'Tankmonitor · ' + (item ? 'Günstige Gelegenheit' : 'Aufgabenzeiten prüfen'), body);
    ctl.mail = 'SENT';
  } catch (e) {
    ctl.mail = 'DELIVERY_UNCERTAIN';
  }
}

// ----- PriceAnalyzer.gs -----
function dayProfiles_(rs, c, today) {
  const start = c.tank_from * 60,
    end = c.tank_to * 60,
    expected = (end - start) / 15,
    days = new Map();
  for (const r of rs) {
    if (r.status !== 'OK' || r.day >= today || r.slot < start || r.slot >= end || r.p10 === null) continue;
    if (!days.has(r.day)) days.set(r.day, new Map());
    days.get(r.day).set(r.slot, r);
  }
  return [...days].filter(([d, m]) => m.size >= Math.ceil(POLICY.dayCoverage * expected)).sort((a, b) => a[0].localeCompare(b[0])).map(([d, m]) => ({
    day: d,
    slots: m,
    level: med_([...m.values()].map(x => x.p10))
  }));
}

function drift_(old, recent) {
  const vals = [];
  for (const [s] of old[0]?.slots || []) {
    const a = old.filter(d => d.slots.has(s)).map(d => d.slots.get(s).p10 - d.level),
      b = recent.filter(d => d.slots.has(s)).map(d => d.slots.get(s).p10 - d.level);
    if (a.length >= Math.ceil(old.length * .75) && b.length >= Math.ceil(recent.length * .75)) vals.push(Math.abs(med_(a) - med_(b)));
  }
  return vals.length >= 24 ? q_(vals, .75) : null;
}

function legacyAdaptive_(days, previous, today, area) {
  let since = previous || null;
  const eligible = days.filter(d => (!since || d.day >= since) && !specialDate_(d.day, area));
  let drift = null,
    reset = false;
  for (let i = 4; i <= eligible.length - 2; i++) {
    const old = eligible.slice(i - 4, i),
      recent = eligible.slice(i, i + 2);
    if (dayNum_(recent[1].day) - dayNum_(old[0].day) > 8) continue;
    const d = drift_(old, recent);
    if (d !== null) drift = d;
    if (d !== null && d >= 15 && recent.every(x => (drift_(old, [x]) ?? 0) >= 12)) {
      since = recent[0].day;
      reset = true;
      i += 3; // Require four post-break days before another break can be inferred.
    }
  }
  const cutoff = addDay_(today, -7),
    from = since && since > cutoff ? since : cutoff;
  return {
    since,
    from,
    reset,
    drift,
    train: days.filter(d => d.day >= from)
  };
}

function sourceDiff_(a, b) {
  if (!a || !b || a.provider === b.provider) return false;
  if (b.ms - a.ms > 45 * 60000) return true;
  const x = Object.keys(a.prices),
    y = Object.keys(b.prices),
    common = x.filter(k => Object.prototype.hasOwnProperty.call(b.prices, k));
  return common.length / Math.max(1, x.length, y.length) < .65 || common.length >= 3 && med_(common.map(k => Math.abs(a.prices[k] - b.prices[k]))) >= 30;
}

function trend_(days) {
  const slopes = [];
  for (let i = 0; i < days.length; i++) for (let j = i + 1; j < days.length; j++) {
    const a = days[i],
      b = days[j],
      v = [];
    for (const [s, r] of a.slots) {
      const z = b.slots.get(s);
      if (!z) continue;
      for (const [id, p] of Object.entries(r.prices)) if (validPrice_(z.prices[id])) v.push(z.prices[id] - p);
    }
    if (v.length >= 20) slopes.push(med_(v) / (dayNum_(b.day) - dayNum_(a.day)));
  }
  return slopes.length >= 3 ? med_(slopes) : null;
}

function stationDays_(days) {
  const out = new Map();
  for (const d of days) {
    const m = new Map();
    for (const [slot, r] of d.slots) for (const [id, p] of Object.entries(r.prices)) {
      if (!validPrice_(p)) continue;
      if (!m.has(id)) m.set(id, new Map());
      m.get(id).set(slot, p);
    }
    for (const [id, slots] of m) {
      if (slots.size < POLICY.stationSlots) continue;
      if (!out.has(id)) out.set(id, []);
      out.get(id).push({
        day: d.day,
        slots,
        level: med_([...slots.values()])
      });
    }
  }
  return out;
}

function profile_(ds, date, area, spec = {}) {
  let pool = ds, specific = false;
  if (spec.calendar || spec.noSpecial) {
    pool = ds.filter(d => !specialDate_(d.day, area));
    if (spec.calendar) {
      const weekend = weekDay_(date) >= 5;
      const similar = pool.filter(d => (weekDay_(d.day) >= 5) === weekend);
      if (similar.length >= POLICY.minSamples) { pool = similar; specific = true; }
    }
  }
  const slots = new Map(), effects = new Map();
  const weighted = spec.halfLife || spec.downBefore;
  for (const d of pool) {
    const age = spec.halfLife ? dayNum_(date) - dayNum_(d.day) : 0;
    const w = (spec.halfLife ? 2 ** (-age / spec.halfLife) : 1) *
      (spec.downBefore && d.day < spec.downBefore ? POLICY.oldWeight : 1);
    for (const [t,p] of d.slots) {
      if (!slots.has(t)) slots.set(t, []);
      slots.get(t).push(weighted ? [p - d.level, w] : p - d.level);
    }
  }
  for (const [s,v] of slots) {
    if (v.length < Math.max(POLICY.minSamples, Math.ceil(pool.length * POLICY.slotCoverage))) continue;
    if (weighted) {
      const nEff = effectiveN_(v);
      if (nEff < POLICY.minSamples - 1e-9) continue;
      effects.set(s,{mid:weightedQ_(v,.5),upper:weightedQ_(v,POLICY.upper),n:v.length,nEff});
    } else effects.set(s,{mid:med_(v),upper:q_(v,POLICY.upper),n:v.length,nEff:v.length});
  }
  return {effects,days:pool.length,day_specific:specific};
}

function anchor_(ds, rs, id, day, p) {
  const last = rs[rs.length - 1]?.ms || 0;
  const a = rs.filter(r => r.day === day && r.ms >= last - POLICY.anchorMinutes * TM.minute && validPrice_(r.prices[id]) && p.effects.has(r.slot)).slice(-4).map(r => r.prices[id] - p.effects.get(r.slot).mid);
  if (a.length) return {
    level: med_(a),
    recent: true
  };
  const prev = ds[ds.length - 1];
  return prev && dayNum_(day) - dayNum_(prev.day) <= POLICY.fallbackDays ? {
    level: prev.level,
    recent: false
  } : null;
}

function bestWindow_(effects, level, from, end, check, ceiling = null) {
  let best = null;
  for (let t = from; t + 60 <= end; t += 15) {
    const close = check(t, t + 75);
    if (close === null) continue;
    const a = [0, 15, 30, 45].map(n => effects.get(t + n));
    if (a.some(x => !x)) continue;
    const low = level + Math.min(...a.map(x => x.mid)),
      high = level + Math.max(...a.map(x => x.mid)),
      score = level + Math.max(...a.map(x => x.upper));
    if (low < 500 || score > 10000) continue;
    const v = {
      t,
      close,
      low,
      high,
      score,
      n: Math.min(...a.map(x => x.n)),
      effective: Math.min(...a.map(x => x.nEff ?? x.n))
    };
    if (ceiling !== null && Math.round(score) <= ceiling) return v;
    if (!best || v.score < best.score - .001) best = v;
  }
  return best;
}
/** Shadow only. A transient change or two opposite shifts do not erase the longer profile.
 * Require three successive comparable days with the same shift in at least 1/4 of matched slots.
 */
function shadowHistory_(days,today,area,previous) {
  const cutoff=addDay_(today,-28);
  const pool=days.filter(d=>d.day>=cutoff && (!previous || d.day>=previous) && !specialDate_(d.day,area));
  let since=previous||null;
  for (let i=4;i<=pool.length-3;i++) {
    const old=pool.slice(i-4,i),recent=pool.slice(i,i+3);
    if (dayNum_(recent[2].day)-dayNum_(old[0].day)>9 || (drift_(old,recent)??0)<15) continue;
    let matched=0,consistent=0;
    for (const [t] of old[0].slots) {
      const prior=old.filter(d=>d.slots.has(t)).map(d=>d.slots.get(t).p10-d.level);
      if (prior.length<3 || !recent.every(d=>d.slots.has(t))) continue;
      const center=med_(prior);
      const offsets=recent.map(d=>d.slots.get(t).p10-d.level-center);
      matched++;
      if (offsets.every(x=>x>=12) || offsets.every(x=>x<=-12)) consistent++;
    }
    if (matched>=24 && consistent>=matched/4) {
      since=recent[0].day;
      i+=3;
    }
  }
  return {since,train:pool.filter(d=>!since || d.day>=since)};
}

// ----- SelfTest.gs -----
function selfTest() {
  const results = [];
  const eq = (a, b) => {
    if (JSON.stringify(a) !== JSON.stringify(b)) throw Error('expected ' + JSON.stringify(b) + ' got ' + JSON.stringify(a));
  };
  const ok = x => {
    if (!x) throw Error('assertion failed');
  };
  const throws = (f, msg) => {
    let hit = false;
    try {
      f();
    } catch (e) {
      hit = e.message === msg;
    }
    ok(hit);
  };
  const test = (name, f) => {
    try {
      f();
      results.push({
        name,
        pass: true
      });
    } catch (e) {
      results.push({
        name,
        pass: false,
        error: e.message
      });
    }
  };
  const id = '00000000-0000-4000-8000-000000000101',
    tp = '00000000-0000-4000-8000-000000000001',
    ms = Date.parse('2026-12-12T14:00:00Z'),
    c = {
      ...Object.fromEntries(DEFAULTS.map(x => [x[0], x[1]])),
      excluded_station_ids: [],
      confirmed_super_plus_ids: [], unavailable_98_ids: [], base: 'e5', area: 'BE', tasks: [540,900]
    };
  const tpRow = {
    id: tp,
    externalId: id,
    status: 'open',
    brandName: 'Test',
    street: 'Teststraße 1',
    postcode: '00000',
    city: 'Teststadt',
    priceCents: 1749,
    isOpen24h: true
  };
  const tkRow = {
    id,
    isOpen: true,
    brand: 'Test',
    street: 'Teststraße',
    houseNumber: '1',
    postCode: '00000',
    place: 'Teststadt',
    price: 1.749
  };
  test('TP price units and canonical identity', () => {
    const a = tpParse_({
      count: 1,
      items: [tpRow]
    })[0];
    eq(a.id, id);
    eq(a.price, 1749);
    eq(euro_(a.price), 1.749);
  });
  test('TK units match TP', () => {
    const a = tkParse_({
      ok: true,
      stations: [tkRow]
    })[0];
    eq(a.id, id);
    eq(a.price, 1749);
  });
  test('TP without externalId namespaced', () => eq(tpParse_({
    count: 1,
    items: [{
      ...tpRow,
      externalId: null
    }]
  })[0].id, 'tp:' + tp));
  test('TP closed price not used', () => eq(tpParse_({
    count: 1,
    items: [{
      ...tpRow,
      status: 'closed'
    }]
  })[0].price, null));
  test('TK closed price not used', () => eq(tkParse_({
    ok: true,
    stations: [{
      ...tkRow,
      isOpen: false,
      price: false
    }]
  })[0].price, null));
  test('TP rejects truncation', () => throws(() => tpParse_({
    count: 2,
    items: [tpRow]
  }), 'TP_SCHEMA_OR_TRUNCATED'));
  test('TP ignores isolated wrong price unit', () => {
    const r = tpParse_({
      count: 1,
      items: [{
        ...tpRow,
        priceCents: 1.749
      }]
    })[0];
    eq(r.price, null);
    eq(r.price_issue, 'INVALID_PRICE');
  });
  test('TK rejects invalid response', () => throws(() => tkParse_({
    ok: false
  }), 'TK_REJECTED'));
  test('Duplicate canonical ID rejected', () => throws(() => tpParse_({
    count: 2,
    items: [tpRow, {
      ...tpRow,
      id: id
    }]
  }), 'DUPLICATE_STATION'));
  test('24h, weekend and holiday', () => {
    const s = {
      hours: hours_({
        isOpen24h: true
      }),
      hours_checked: ms,
      full24: true
    };
    eq(usableHours_(s, '2026-12-25', 1260, 1335, ms), 1440);
  });
  test('weekday split and closing buffer', () => {
    const h = hours_({
      openingHours: [{
        text: 'Mo-Fr',
        start: '06:00:00',
        end: '20:00:00'
      }, {
        text: 'Sa, So',
        start: '08:00:00',
        end: '18:00:00'
      }]
    });
    eq(closeFor_(h, '2026-12-14', 1140, 1215), null);
    eq(closeFor_(h, '2026-12-14', 1125, 1200), 1200);
    eq(closeFor_(h, '2026-12-12', 1140, 1155), null);
  });
  test('overnight opening carries into next day', () => {
    const h = hours_({
      openingHours: [{
        days: ['fri'],
        times: [{
          open: '22:00',
          close: '02:00'
        }]
      }]
    });
    eq(closeFor_(h, '2026-12-12', 60, 120), 120);
    eq(closeFor_(h, '2026-12-12', 120, 135), null);
  });
  test('split shifts do not bridge closure', () => {
    const h = hours_({
      openingHours: [{
        days: ['sat'],
        times: [{
          open: '08:00',
          close: '12:00'
        }, {
          open: '13:00',
          close: '20:00'
        }]
      }]
    });
    eq(closeFor_(h, '2026-12-12', 690, 810), null);
  });
  test('unknown hours never confirmed', () => eq(closeFor_(hours_({
    openingHours: {}
  }), '2026-12-12', 900, 975), null));
  test('stale hours excluded', () => eq(usableHours_({
    hours: hours_({
      isOpen24h: true
    }),
    hours_checked: ms - 8 * 86400000,
    full24: true
  }, '2026-12-12', 900, 975, ms), null));
  test('temporary closure override', () => {
    const o = parseOverride_('12.12.2026, 14:00:00 - 12.12.2026, 18:00:00: geschlossen');
    ok(o.closed);
    eq(usableHours_({
      hours: hours_({
        isOpen24h: true
      }),
      hours_checked: ms,
      full24: true,
      overrides: [o]
    }, '2026-12-12', 900, 975, ms), null);
  });
  test('TK detail schema and regular hours', () => {
    const s = tkDetail_({
      ok: true,
      station: {
        id,
        wholeDay: false,
        openingTimes: [{
          text: 'Mo-So',
          start: '06:00:00',
          end: '22:00:00'
        }],
        overrides: []
      }
    }, id);
    eq(closeFor_(s.hours, '2026-12-12', 1200, 1275), 1320);
  });
  test('unknown special hours fail closed', () => {
    const s = tkDetail_({
      ok: true,
      station: {
        id,
        wholeDay: true,
        overrides: ['unknown holiday']
      }
    }, id);
    eq(usableHours_({
      ...s,
      hours_checked: ms
    }, '2026-12-12', 900, 975, ms), null);
  });
  test('Saxony holiday calendar and moveable dates', () => {
    eq(easter_(2027), '2027-03-28');
    ok(holiday_('2027-03-26'));
    ok(holiday_('2023-11-22','SN'));
    ok(holiday_('2026-11-18','SN'));
    ok(!holiday_('2026-12-24'));
  });
  test('Berlin summer/winter and DST repeated hour', () => {
    eq(local_(Date.parse('2026-07-12T15:00:00Z')).minute, 1020);
    eq(local_(ms).minute, 900);
    const a = Date.parse('2026-10-25T00:15:00Z'),
      b = a + 3600000;
    eq(local_(a).minute, local_(b).minute);
    ok(Math.floor(a / TM.step) !== Math.floor(b / TM.step));
  });
  test('15 minute backoff on normal 429', () => {
    const e = new Error('HTTP_429');
    e.retry = '60';
    eq(delay_(e, 1, ms) - ms, 900000);
  });
  test('Retry-After HTTP date respected', () => {
    const e = new Error('HTTP_429');
    e.retry = new Date(ms + 7200000).toUTCString();
    eq(delay_(e, 1, ms), ms + 7200000);
  });
  test('failover, cooldown and recovery', () => {
    const ctl = {
        fail: {}
      },
      calls = [],
      fetch = n => {
        calls.push(n);
        if (n === 'tankpuls') fail_('HTTP_429');
        return [{
          id,
          open: true,
          price: 1749
        }];
      };
    eq(chooseProvider_(c, ctl, ms, fetch, true).name, 'tankerkoenig');
    eq(calls, ['tankpuls', 'tankerkoenig']);
    calls.length = 0;
    eq(chooseProvider_(c, ctl, ms + 1000, fetch, true).name, 'tankerkoenig');
    eq(calls, ['tankerkoenig']);
    eq(chooseProvider_(c, ctl, ms + 900000, n => [{
      id,
      open: true,
      price: 1749
    }], true).name, 'tankpuls');
  });
  test('no fallback without permission/key', () => {
    const ctl = {
      fail: {}
    };
    eq(chooseProvider_(c, ctl, ms, () => fail_('HTTP_429'), false).name, null);
  });
  test('all providers fail safely', () => {
    const r = chooseProvider_(c, {
      fail: {}
    }, ms, () => fail_('FETCH_ERROR'), true);
    eq(r.name, null);
    eq(r.stations, []);
  });
  test('station metadata persisted across provider change', () => {
    const m = updateStations_(new Map(), tpParse_({
      count: 1,
      items: [tpRow]
    }), ms);
    updateStations_(m, tkParse_({
      ok: true,
      stations: [tkRow]
    }), ms + 1000);
    eq(m.size, 1);
    eq(m.get(id).hours_checked, ms);
    ok(m.get(id).full24);
  });
  test('source mismatch checks common prices and identity', () => {
    const a = {
        provider: 'tankpuls',
        ms,
        prices: {
          a: 1700,
          b: 1710,
          c: 1720
        }
      },
      b = {
        provider: 'tankerkoenig',
        ms: ms + 900000,
        prices: {
          a: 1700,
          b: 1710,
          c: 1720
        }
      };
    ok(!sourceDiff_(a, b));
    ok(sourceDiff_(a, {
      ...b,
      prices: {
        a: 1740,
        b: 1750,
        c: 1760
      }
    }));
    ok(sourceDiff_(a, {
      ...b,
      prices: {
        d: 1700
      }
    }));
  });
  test('future window excludes short cheap spike', () => {
    const m = new Map();
    for (let t = 900; t < 1020; t += 15) m.set(t, {
      mid: t === 945 ? 1900 : 1700,
      upper: t === 945 ? 1900 : 1700,
      n: 4
    });
    const w = bestWindow_(m, 0, 900, 1020, () => 1320);
    eq(w.t, 960);
  });
  test('closing before projected minimum excludes station', () => {
    const m = new Map();
    for (let t = 1140; t < 1320; t += 15) m.set(t, {
      mid: t < 1200 ? 1750 : 1700,
      upper: t < 1200 ? 1750 : 1700,
      n: 4
    });
    const w = bestWindow_(m, 0, 1140, 1320, (a, b) => b <= 1215 ? 1215 : null);
    eq(w.t, 1140);
  });
  test('no forecasts on incomplete data', () => {
    const r = build_(c, [], [], ms, ms, {fail:{}}, [], []).state;
    eq(r.station_plan.days_ahead, []);
    ok(r.quality.flags.includes('STALE'));
  });
  test('configuration offset is not part of E5 price', () => {
    const r = row_(ms, 'tankpuls', [{
      id,
      open: true,
      price: 1749
    }], [], c);
    eq(JSON.parse(r[9])[id], 1749);
  });
  function daysFixture(change = false) {
    const out = [];
    for (let i = 0; i < 8; i++) {
      const day = addDay_('2026-12-12', i - 8),
        slots = new Map();
      for (let s = 420; s < 1320; s += 15) {
        const level = 1750 + i * 2,
          p = level + (change && i >= 6 ? s < 720 ? -30 : 30 : s < 720 ? 30 : -30);
        slots.set(s, {
          p10: p,
          open: 3,
          prices: {
            [id]: p,
            a: p + 10,
            b: p + 20
          }
        });
      }
      out.push({
        day,
        slots,
        level: med_([...slots.values()].map(x => x.p10))
      });
    }
    return out;
  }
  test('pure level trend does not trigger profile reset', () => {
    const r = adaptive_(daysFixture(), null, '2026-12-12');
    ok(!r.reset);
    eq(r.train.length, 7);
  });
  test('two deviations retain the full training sample', () => {
    const r = adaptive_(daysFixture(true), null, '2026-12-12');
    ok(!r.reset);
    eq(r.since, null);
    eq(r.train.length, 7);
  });
  test('matched station trend ignores population shifts', () => {
    const d = daysFixture();
    eq(trend_(d), 2);
  });
  test('chronological evaluation returns observed error', () => {
    const r = diagnostic_(daysFixture());
    ok(r.n > 0);
    ok(r.mae_ct !== null);
    ok(r.naive_mae_ct !== null);
  });
  test('full station forecast selects actual eligible station', () => {
    const ds = daysFixture(),
      s = {
        id,
        name: 'A',
        address: 'Teststraße 1, Teststadt',
        open: true,
        price: 1700,
        hours: hours_({
          isOpen24h: true
        }),
        hours_checked: ms,
        full24: true
      };
    const p = plan_([{
      day: '2026-12-12',
      ms,
      slot: 900,
      prices: {
        [id]: 1700
      }
    }], ds.slice(-7), [s], c, ms, true);
    eq(p.days_ahead.length, 7);
    ok(p.days_ahead[0].options.length);
    const opt = p.days_ahead[0].options[0];
    eq(p.directory[opt.ref].address, s.address);
    ok(opt.window[0] >= '15:30');
  });
  test('excluded station never recommended', () => {
    const s = {
      id,
      name: 'A',
      address: 'Test',
      open: true,
      price: 1700,
      hours: hours_({
        isOpen24h: true
      }),
      hours_checked: ms,
      full24: true
    };
    const p = plan_([], daysFixture(), [s], {
      ...c,
      excluded_station_ids: [id]
    }, ms, true);
    eq(p.current, []);
    ok(p.days_ahead.every(x => !x.options.length));
  });
  test('spreadsheet formula injection guard', () => eq(safe_('=IMPORTXML("x")'), "'=IMPORTXML(\"x\")"));
  test('late externalId resolves alias without duplicate history', () => {
    const old = tpParse_({
      count: 1,
      items: [{
        ...tpRow,
        externalId: null
      }]
    });
    const m = updateStations_(new Map(), old, ms);
    updateStations_(m, tpParse_({
      count: 1,
      items: [tpRow]
    }), ms + 1);
    eq(m.size, 1);
    eq(canonicalize_(m, old)[0].id, id);
    eq(mapHistorical_([{
      prices: {
        ['tp:' + tp]: 1749
      }
    }], m)[0].prices, {
      [id]: 1749
    });
  });
  test('holiday and Christmas Eve non-24h require verification', () => {
    const s = {
      hours: hours_({
        openingHours: [{
          text: 'Mo-So',
          start: '06:00:00',
          end: '22:00:00'
        }]
      }),
      hours_checked: ms,
      full24: false
    };
    eq(usableHours_(s, '2026-12-24', 900, 975, ms), null);
    eq(usableHours_(s, '2026-12-25', 900, 975, ms), null);
  });
  test('repeat throttling increases cooldown', () => eq(delay_(new Error('HTTP_429'), 3, ms) - ms, 3600000));
  test('cross-sectional outlier ignored, uniform jump kept', () => {
    const a = [1740, 1750, 1760, 1770, 1780, 850].map(price => ({
      open: true,
      price
    }));
    eq(screenPrices_(a, ms)[5].price, null);
    ok(screenPrices_(a.slice(0, 5).map(x => ({
      ...x,
      price: x.price + 500
    })), ms).every(x => x.price !== null));
  });
  test('future price timestamp excluded', () => eq(screenPrices_([{
    open: true,
    price: 1749,
    price_ts: iso_(ms + 600000)
  }], ms)[0].price, null));
  test('confirmed fuel option preferred at near-equal price', () => eq(rankOptions_([{
    id: 'a',
    score: 1749,
    confirmed: false
  }, {
    id: 'b',
    score: 1752,
    confirmed: true
  }])[0].id, 'b'));
  test('window holdout uses only observations before decision', () => {
    const rows = [{ms,day: '2026-12-12'}, {ms: ms + 840000,day: '2026-12-12'}];
    eq(knownAt_(rows, ms).length,1);
    eq(knownAt_(rows, ms)[0].ms,ms);
  });
  const failures = results.filter(x => !x.pass);
  console.log(JSON.stringify({
    passed: results.length - failures.length,
    total: results.length,
    failures
  }));
  if (failures.length) throw Error('SELF_TEST_FAILED');
  return results;
}

// ----- SheetRepository.gs -----
function properties_() {
  return PropertiesService.getScriptProperties();
}

function sheet_() {
  return SpreadsheetApp.openById(properties_().getProperty('TM_SHEET_ID'));
}

function cells_(s) {
  return s.getLastRow() > 1 ? s.getRange(2, 1, s.getLastRow() - 1, s.getLastColumn()).getValues() : [];
}

function ensure_(s, n) {
  if (n > s.getMaxRows()) s.insertRowsAfter(s.getMaxRows(), Math.max(96, n - s.getMaxRows()));
}

function append_(s, row) {
  const n = s.getLastRow() + 1;
  ensure_(s, n);
  s.getRange(n, 1, 1, row.length).setValues([row]);
}
function readStations_(s) {
  const m = new Map();
  for (const r of cells_(s)) {
    const x = json_(r[5], null);
    if (!x || x.id !== r[0]) fail_('STORAGE_STATIONS');
    m.set(x.id, x);
  }
  return m;
}
function writeStations_(sh, m) {
  const a = [...m.values()].map(x => [x.id, safe_(x.name), safe_(x.address), x.seen, x.hours_checked || '', JSON.stringify(x)]);
  ensure_(sh, a.length + 1);
  if (a.length) sh.getRange(2, 1, a.length, 6).setValues(a);
  const old = sh.getLastRow() - 1;
  if (old > a.length) sh.getRange(a.length + 2, 1, old - a.length, 6).clearContent();
}
function row_(ms, name, stations, errors, c) {
  const l = local_(ms),
    a = stations.filter(s => s.open && validPrice_(s.price));
  const prices = Object.fromEntries(a.map(s => [s.id, s.price]));
  // The persisted skip doubles as the retry marker. Keep all diagnostics in Control.
  const failure = errors.includes('tankerkoenig:TK_SPACING') ? 'tankerkoenig:TK_SPACING' : errors[0] || 'NO_PROVIDER';
  return [Math.floor(ms / TM.step), ms, l.day, l.slot, name || '',
    name ? a.length >= 3 ? 'OK' : 'THIN' : failure,
    stations.length, a.length, q_(a.map(s => s.price), .1) ?? '', JSON.stringify(prices), c.generation];
}

// A snapshot stores sparse pairs (index, price). The dictionary is committed before the row.
// Beyond the dictionary ceiling, store an explicit id in the pair instead.
function packSnapshot_(row,ctl) {
  const keys=ctl.keys || (ctl.keys=[]);
  const pairs=[];
  for (const [id,p] of Object.entries(json_(row[9],{}))) {
    let k=keys.indexOf(id);
    if (k<0 && keys.length<480) k=keys.push(id)-1;
    pairs.push(k<0 ? id : k,p);
  }
  row[9]=JSON.stringify(pairs);
}

function pricesFrom_(value,keys) {
  const data=json_(value,{});
  if (!Array.isArray(data)) return data;
  if (data.length%2) fail_('PRICE_VECTOR');
  const prices={};
  for (let i=0;i<data.length;i+=2) {
    const id=typeof data[i]==='string' ? data[i] : keys[data[i]];
    if (!id || !validPrice_(data[i+1])) fail_('PRICE_VECTOR');
    prices[id]=data[i+1];
  }
  return prices;
}

function records_(rows,keys=[]) {
  return rows.map(r => ({
    bucket: Number(r[0]),
    ms: Number(r[1]),
    day: String(r[2]),
    slot: Number(r[3]),
    provider: r[4],
    status: r[5],
    reported: Number(r[6]),
    open: Number(r[7]),
    p10: typeof r[8] === 'number' ? r[8] : null,
    prices: pricesFrom_(r[9],keys)
  })).sort((a, b) => a.ms - b.ms);
}
function initialize_(ss) {
  const p=properties_(), old=p.getProperty('TM_SHEET_ID');
  if (!ss || old && old!==ss.getId()) fail_('BOUND_SHEET_REQUIRED');
  if (!old && [...Object.keys(HEAD),'Dashboard'].some(name=>ss.getSheetByName(name))) fail_('NEW_SHEET_REQUIRED');
  ss.setSpreadsheetTimeZone(TM.tz);
  p.setProperty('TM_SHEET_ID',ss.getId());
  for (const [name,head] of Object.entries(HEAD)) {
    const sh=ss.getSheetByName(name) || ss.insertSheet(name);
    if (!sh.getLastRow()) {
      sh.getRange(1,1,1,head.length).setValues([head]);
      if (name!=='State') sh.setFrozenRows(1);
    } else if (name!=='State' && JSON.stringify(sh.getRange(1,1,1,head.length).getValues()[0])!==JSON.stringify(head))
      fail_('WRONG_SHEET_SCHEMA');
  }
  const cfg=ss.getSheetByName('Config');
  const fresh=cfg.getLastRow()===1;
  const settings=fresh ? DEFAULTS : cells_(cfg);
  settings.forEach(([key,value],i)=>{
    if (!['deadline','task_times','extra_closed_dates'].includes(key)) return;
    const cell=cfg.getRange(i+2,2);
    // Read before changing the format, or a date may turn into a serial number.
    const normalized=key==='extra_closed_dates' ? configDates_(value) : value;
    cell.setNumberFormat('@');
    if (!fresh && normalized!==value) cell.setValue(normalized);
  });
  if (fresh) cfg.getRange(2,1,DEFAULTS.length,3).setValues(DEFAULTS);
  cfg.setColumnWidth(1,225);
  cfg.setColumnWidth(2,205);
  cfg.setColumnWidth(3,515);
  ss.getSheetByName('Snapshots').getRange('C:C').setNumberFormat('@');
  ss.getSheetByName('Stations').setColumnWidth(3,300);
  const board=ss.getSheetByName('Dashboard') || ss.insertSheet('Dashboard',0);
  styleBoard_(board);
  if (!board.getLastRow()) board.getRange(1,1,2,2).setValues([
    ['TANKMONITOR','Start'],['Einrichtung','TM_LAT, TM_LNG und TM_STATE setzen. Dann collect ausführen.']]);
  ss.setActiveSheet(board);
}

function context_(ss,c,p) {
  // The signature remains private. Recognize only the exact 2.1.0 layout.
  const signature=JSON.stringify([TM.dataFormat,c.lat,c.lng,c.radius_km,c.fuel]);
  const prev=json_(p.getProperty('TM_CONTEXT'),{});
  const old=json_(prev.signature,null);
  const legacy=Array.isArray(old) && old.length===13 && old[0]==='2.1.0' && TM.dataFormat===1;
  const compatible=legacy && JSON.stringify([1,old[1],old[2],old[5],old[6]])===signature;
  const ctl=json_(ss.getSheetByName('Control').getRange('A2').getValue(),{});
  if (legacy) {
    // 2.1 could have backed off on ordinary night closures. Keep all HTTP limits.
    for (const [name, fault] of Object.entries(ctl.fail || {}))
      if (fault.code==='NO_OPEN_PRICES') delete ctl.fail[name];
  }
  if (signature!==prev.signature) {
    c.generation=compatible ? prev.generation : Math.max(prev.generation||0,ctl.generation||0)+1;
    p.setProperty('TM_CONTEXT',JSON.stringify({signature,generation:c.generation}));
  } else c.generation=prev.generation;
  const key=JSON.stringify([c.area,c.region,c.tank_from,c.tank_to,c.regional_history]);
  if (ctl.generation===c.generation) {
    if (ctl.policyVersion!==TM.version) {
      // Only derived caches are versioned. Never reset dictionary or throttle clocks.
      for (const k of ['profile_since','shadow_since','comparisonSince','review','reviewDay','diagnostics',
        'schedule','scheduleKey','regional']) delete ctl[k];
      ctl.policyVersion=TM.version;
    }
    // Invalidate derived caches independently of the observations and frozen logs.
    if (ctl.regionKey!==key) {
      ctl.regional=null;
      ctl.regionKey=key;
    }
    return ctl;
  }
  if (ctl.keys?.length && ctl.generation!==c.generation) {
    // Preserve the dictionary for older compressed observations on future changes.
    const archive=ss.getSheetByName('Dictionaries') || ss.insertSheet('Dictionaries');
    if (!archive.getLastRow()) archive.getRange(1,1,1,2).setValues([['generation','keys_json']]);
    if (archive.getRange(archive.getLastRow(),1).getValue()!==ctl.generation) append_(archive,[ctl.generation,JSON.stringify(ctl.keys)]);
  }
  return {generation:c.generation,regionKey:key,fail:ctl.fail||{},tk_last:ctl.tk_last||0,policyVersion:TM.version};
}

function saveControl_(ss,ctl) {
  ss.getSheetByName('Control').getRange('A2').setValue(sizeCheck_(JSON.stringify(ctl)));
}

// Ordered system sheets. Grow the read block only if its edge still
// touches the requested horizon (including missed/retried slots).
function recentCells_(sh, col, cutoff, estimate) {
  const end=sh.getLastRow();
  if (end<2) return [];
  let n=Math.min(estimate,end-1);
  while (true) {
    const rows=sh.getRange(end-n+1,1,n,sh.getLastColumn()).getValues();
    if (n===end-1 || rows[0][col]<cutoff) return rows.filter(r=>r[col]>=cutoff);
    n=Math.min(n*2,end-1);
  }
}

function loadRows_(ss,c,m,now,ctl) {
  const raw=recentCells_(ss.getSheetByName('Snapshots'),1,now-TM.retention*TM.day,(TM.retention+1)*96).filter(r=>r[10]===c.generation);
  const live=records_(raw,ctl.keys);
  const firstDay=live[0]?.day;
  const before=readHistory_(cells_(ss.getSheetByName('History')),c,now).filter(r=>r.day<firstDay);
  return mapHistorical_([...before,...live],m);
}

function logs_(ss,c) {
  return recentCells_(ss.getSheetByName('Forecasts'),0,Date.now()-(POLICY.evaluationDays+1)*TM.day,320).filter(r=>r[1]===c.generation).map(r=>json_(r[4],null));
}

function saveForecast_(ss,c,f,logs) {
  if (!f || logs.some(a=>a.revision===f.revision)) return;
  f.available=Date.now();
  append_(ss.getSheetByName('Forecasts'),[f.available,c.generation,f.issue,f.revision,sizeCheck_(JSON.stringify(f))]);
}

function latestRow_(sh) {
  const n=sh.getLastRow();
  return n>1 ? sh.getRange(n,1,1,11).getValues()[0] : null;
}

function readFeedback_(ss,c) {
  return recentCells_(ss.getSheetByName('Feedback'),0,Date.now()-(POLICY.evaluationDays+1)*TM.day,256).filter(r=>r[1]===c.generation)
    .map(r=>({ms:r[0],revision:r[2],client:r[3],pick:r[4],reason:r[5]}));
}

// ----- StatePublisher.gs -----
function validateState_(s) {
  if (s.schema !== 5 || !s.revision || !s.asof || !s.decision) fail_('STATE_INVALID');
  const plan = s.station_plan,
    options = flatten_(plan);
  for (const o of [...options, ...plan.current, ...plan.unverified]) {
    if (!plan.directory[o.ref] || !Number.isFinite(o.target_eur)) fail_('STATE_REFERENCE');
  }
  if (s.decision.next && !options.some(o => o.key === s.decision.next)) fail_('STATE_NEXT');
  if (s.decision.pick && !options.some(o => o.key === s.decision.pick)) fail_('STATE_PICK');
  return sizeCheck_(JSON.stringify(s));
}

function publish_(ss, c, s, ctl, p) {
  // A retry or manual export can still be carrying an unmodified 2.1.0 State.
  let redact = false;
  for (const station of Object.values(s.station_plan.directory)) {
    if ('distance_m' in station || (!c.distanceClasses && 'distance_class' in station)) {
      delete station.distance_m;
      delete station.distance_class;
      redact = true;
    }
  }
  if (redact) ctl.driveRev = null;
  const data = validateState_(s);
  const sh = ss.getSheetByName('State');
  if (redact || ctl.sheetRev !== s.revision || ctl.exportEnabled !== c.export_json) {
    sh.getRange('A1').setValue(data);
    sh.getRange('A2').setValue(s.source);
    board_(ss, s);
    SpreadsheetApp.flush();
    ctl.sheetRev = s.revision;
  }
  ctl.distancesRedacted = !c.distanceClasses;
  ctl.exportEnabled = c.export_json;
  if (!c.export_json) {
    sh.getRange('A3').setValue('INAKTIV · vorherige Datei nicht mehr verwenden');
    ctl.driveRev = null;
    return;
  }
  if (ctl.driveRev === s.revision) return;
  const id = p.getProperty('TM_JSON_ID');
  let file;
  if (id) {
    file = DriveApp.getFileById(id);
    if (file.isTrashed()) fail_('STATE_FILE_TRASHED');
    if (file.getSharingAccess() !== DriveApp.Access.PRIVATE) fail_('DRIVE_NOT_PRIVATE');
    file.setContent(data);
  } else {
    file = DriveApp.createFile(TM.file, data, MimeType.PLAIN_TEXT);
    p.setProperty('TM_JSON_ID', file.getId());
  }
  sh.getRange('A3').setValue(file.getUrl());
  SpreadsheetApp.flush();
  ctl.driveRev = s.revision;
}

// ----- Stations.gs -----
// Reject every participant in an ambiguous mapping, regardless of feed order.
function unique_(a) {
  const ids = new Set(), tp = new Set(), duplicate = new Set(), duplicateTp = new Set();
  for (const s of a) {
    if (ids.has(s.id)) duplicate.add(s.id);
    ids.add(s.id);
    if (!s.tp_id) continue;
    if (tp.has(s.tp_id)) duplicateTp.add(s.tp_id);
    tp.add(s.tp_id);
  }
  const clean = a.filter(s => !duplicate.has(s.id) && !duplicateTp.has(s.tp_id));
  if (a.length && !clean.length) fail_('DUPLICATE_STATION');
  return clean;
}
function canonicalize_(m, live) {
  const aliases = new Map([...m.values()].filter(s => s.tp_id && !s.id.startsWith('tp:')).map(s => [s.tp_id, s.id]));
  return unique_(live.map(s => s.id.startsWith('tp:') && aliases.has(s.tp_id) ? {
    ...s,
    id: aliases.get(s.tp_id)
  } : s));
}

function mapHistorical_(rs, m) {
  const aliases = new Map([...m.values()].filter(s => s.tp_id && !s.id.startsWith('tp:')).map(s => ['tp:' + s.tp_id, s.id]));
  if (!aliases.size) return rs;
  return rs.map(r => {
    const prices = {
      ...r.prices
    };
    for (const [id, p] of Object.entries(prices)) {
      const canonical = aliases.get(id);
      if (canonical) {
        if (!(canonical in prices)) prices[canonical] = p;
        delete prices[id];
      }
    }
    return {
      ...r,
      prices
    };
  });
}

function updateStations_(m, live, now) {
  for (const x of live) {
    const alias = x.tp_id ? 'tp:' + x.tp_id : null;
    const old = m.get(x.id) || m.get(alias) || {};
    if (alias && alias !== x.id) m.delete(alias);
    const h = x.hours && !x.hours.unknown;
    const v = {
      ...old,
      price_ts: null,
      seen_ts: null,
      ...x,
      seen: now
    };
    if (h) {
      v.hours_checked = now;
    } else if (old.hours && !old.hours.unknown && (!x.hours || x.hours.unknown && !x.hours_reported)) {
      v.hours = old.hours;
      v.hours_checked = old.hours_checked;
      v.full24 = old.full24;
    } else {
      v.hours = x.hours || {
        unknown: true,
        days: []
      };
      v.hours_checked = null;
    }
    // List responses describe regular hours only, even when those hours change.
    v.special_unknown = !!(old.special_unknown || x.special_unknown);
    if (old.overrides?.length) v.overrides = old.overrides.filter(o => o.to >= local_(now).day + 'T00:00');
    m.set(x.id, v);
  }
  for (const [id, x] of m) if (now - x.seen > 28 * 86400000) m.delete(id);
  return m;
}

// ----- TankPuls.gs -----
function tpParse_(d) {
  if (!d || !Array.isArray(d.items) || !Number.isInteger(d.count) || d.count !== d.items.length || d.count >= 500 || !d.count) fail_('TP_SCHEMA_OR_TRUNCATED');
  const out = [];
  for (const s of d.items) {
    if (!s || !id_(s.id) || !['open', 'closed', 'no_prices'].includes(s.status)) continue;
    const invalid = s.priceCents != null && !validPrice_(s.priceCents);
    const id = id_(s.externalId) ? s.externalId.toLowerCase() : 'tp:' + s.id.toLowerCase();
    if (s.isActive === false) continue;
    const name = text_(s.brandName || s.name || 'Tankstelle'),
      address = [text_(s.street), [text_(s.postcode), text_(s.city)].filter(Boolean).join(' ')].filter(Boolean).join(', ');
    out.push({
      id,
      tp_id: s.id.toLowerCase(),
      name,
      address,
      distance_m: Number.isFinite(s.distanceM) ? s.distanceM : null,
      open: s.status === 'open',
      closed: s.status === 'closed',
      price: s.status === 'open' && validPrice_(s.priceCents) ? s.priceCents : null,
      price_ts: s.priceTs || null,
      seen_ts: s.lastSeenAt || null,
      region: text_(s.nuts3),
      area: text_(s.state).toUpperCase(),
      price_issue: invalid ? 'INVALID_PRICE' : null,
      hours: hours_(s),
      hours_reported: s.openingHours != null || s.isOpen24h === true,
      overrides: [],
      special_unknown: false,
      full24: s.isOpen24h === true
    });
  }
  if (!out.length) fail_('TP_SCHEMA');
  return unique_(out);
}

function regional_(c, p, ctl, now) {
  const l = local_(now);
  if (!c.regional_history || !c.region || ctl.regionConflict) return null;
  const group = p.getProperty('TANKPULS_KEY') ? 'tankpuls' : 'region';
  if (ctl.regional?.checked_day === l.day && ctl.regional.code === c.region) return ctl.regional;
  const base = {
    checked_day: l.day,
    code: c.region,
    metric: 'regional_'+c.base+'_median',
    status: 'UNAVAILABLE'
  };
  if (!ready_(ctl, group, now)) return base;
  try {
    const {
      d
    } = request_('https://api.tankpuls.de/api/history/nuts/' + c.region + '?fuel=' + c.base + '&days=28&granularity=hour', p.getProperty('TANKPULS_KEY'), 'tp');
    if (!d || d.code !== c.region || d.granularity !== 'hour' || !Array.isArray(d.items)) fail_('REGION_SCHEMA');
    const bins = new Map();
    for (const r of d.items) {
      const ms = Date.parse(r.ts);
      if (r.fuel !== c.base || !validPrice_(r.medianCents) || r.nStations < 3 || !Number.isFinite(ms)) continue;
      const x = local_(ms);
      if (x.day >= l.day || x.slot < c.tank_from * 60 || x.slot >= c.tank_to * 60) continue;
      if (!bins.has(x.day)) bins.set(x.day, new Map());
      bins.get(x.day).set(Math.floor(x.slot / 60) * 60, r.medianCents);
    }
    const days = [...bins].filter(([d, m]) => m.size >= Math.ceil(.8 * (c.tank_to - c.tank_from))).sort((a, b) => a[0].localeCompare(b[0])).slice(-7);
    const effects = [];
    for (let h = c.tank_from * 60; h < c.tank_to * 60; h += 60) {
      const a = days.filter(([d, m]) => m.has(h)).map(([d, m]) => m.get(h) - med_([...m.values()]));
      if (a.length >= 3) effects.push([h, med_(a)]);
    }
    effects.sort((a, b) => a[1] - b[1]);
    const last = last_(days)?.[0] || null;
    return ctl.regional = {
      ...base,
      status: days.length >= 4 && last && dayNum_(l.day) - dayNum_(last) <= 2 && effects.length ? 'OK' : 'INSUFFICIENT',
      days: days.length,
      from: days[0]?.[0] || null,
      last_day: last,
      window: effects.length ? [slotStr_(effects[0][0]), slotStr_(effects[0][0] + 60)] : null
    };
  } catch (e) {
    if (code_(e) === 'HTTP_429') markFail_(ctl, group, e, Date.now());
    return ctl.regional = {
      ...base,
      error: code_(e)
    };
  }
}

// ----- Tankerkoenig.gs -----
function tkParse_(d) {
  if (!d || d.ok !== true) fail_('TK_REJECTED');
  if (!Array.isArray(d.stations) || !d.stations.length) fail_('TK_SCHEMA');
  const valid = d.stations.filter(s => s && id_(s.id) && typeof s.isOpen === 'boolean');
  if (!valid.length) fail_('TK_SCHEMA');
  return unique_(valid.map(s => {
    const p = typeof s.price === 'number' ? Math.round(s.price * 1000) : null;
    const invalid = p !== null && !validPrice_(p);
    return {
      id: s.id.toLowerCase(),
      name: text_(s.brand || s.name || 'Tankstelle'),
      address: [text_(s.street), text_(s.houseNumber)].filter(Boolean).join(' ') + ', ' + [text_(s.postCode), text_(s.place)].filter(Boolean).join(' '),
      distance_m: Number.isFinite(s.dist) ? Math.round(s.dist * 1000) : null,
      open: s.isOpen,
      closed: !s.isOpen,
      price: s.isOpen && validPrice_(p) ? p : null,
      price_issue: invalid ? 'INVALID_PRICE' : null
    };
  }));
}
function parseOverride_(s) {
  const m = /^(\d{2})\.(\d{2})\.(\d{4}), (\d{2}):(\d{2}):\d{2} - (\d{2})\.(\d{2})\.(\d{4}), (\d{2}):(\d{2}):\d{2}: (geschlossen|geöffnet)$/i.exec(String(s));
  if (!m) return null;
  return {
    from: `${m[3]}-${m[2]}-${m[1]}T${m[4]}:${m[5]}`,
    to: `${m[8]}-${m[7]}-${m[6]}T${m[9]}:${m[10]}`,
    closed: m[11].toLowerCase() === 'geschlossen'
  };
}

function tkDetail_(d, id) {
  if (!d || d.ok !== true || d.station?.id?.toLowerCase() !== id) fail_('TK_DETAIL_SCHEMA');
  const s = d.station,
    h = hours_({
      isOpen24h: s.wholeDay === true,
      openingHours: s.openingTimes
    });
  const raw = Array.isArray(s.overrides) ? s.overrides : [],
    parsed = raw.map(parseOverride_);
  return {
    hours: h,
    full24: s.wholeDay === true,
    overrides: parsed.filter(Boolean),
    special_unknown: (s.overrides != null && !Array.isArray(s.overrides)) || parsed.some(x => !x)
  };
}

function detailDue_(m, now) {
  return [...m.values()].filter(s =>
    !s.id.startsWith('tp:') && now-s.seen<3600000 &&
    (s.special_unknown || !s.hours_checked || now-s.hours_checked>7*TM.day) &&
    (!s.detail_attempt || now-s.detail_attempt>=TM.day))
    .sort((a,b)=>Number(b.open)-Number(a.open) ||
      (a.price??9999)-(b.price??9999) || (a.hours_checked||0)-(b.hours_checked||0))[0];
}

function refreshDetail_(m, c, p, ctl, now) {
  // Leave the next UTC boundary free for the list request, including in auto mode.
  if (now % TM.step >= TM.step - TM.tkSpacing) return;
  if (c.provider === 'tankpuls' || !c.allow_tk || !p.getProperty('TANKERKOENIG_KEY') || !ready_(ctl, 'tankerkoenig', now) || now - (ctl.tk_last || 0) < TM.tkSpacing) return;
  const s = detailDue_(m, now);
  if (!s) return;
  s.detail_attempt = now;
  ctl.tk_last = now;
  try {
    const d = request_('https://creativecommons.tankerkoenig.de/json/detail.php?id=' + encodeURIComponent(s.id) + '&apikey=' + encodeURIComponent(p.getProperty('TANKERKOENIG_KEY')), null, 'tk').d;
    const h = tkDetail_(d, s.id);
    // Only the detail feed can resolve an ambiguous special schedule.
    delete s.detail_error;
    Object.assign(s, h, {hours_checked: now});
  } catch (e) {
    s.detail_error = code_(e);
    if (['HTTP_429', 'HTTP_401', 'HTTP_403', 'FETCH_ERROR'].includes(code_(e))) markFail_(ctl, 'tankerkoenig', e, now);
  }
}

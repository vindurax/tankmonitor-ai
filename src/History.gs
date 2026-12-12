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
  for (let d = -28; d < 0; d++) {
    const day = addDay_(first, d),
      start = c.tank_from * 60;
    const base = timeOn_(day, start);
    for (let t = start; t < c.tank_to * 60; t += 15) {
      const ms = base + (t - start) * 60000;
      if (ms < until - 28 * TM.day) continue;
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
// The retention limit also applies to the intervals inside an imported row.

function trimHistory_(sh, expiry) {
  const values = cells_(sh);
  for (const [i, row] of values.entries()) {
    const intervals = json_(row[3], []);
    if (!intervals.length || intervals[0][0] >= expiry) continue;
    const kept = intervals.filter(x => x[1] > expiry);
    if (kept.length) kept[0][0] = Math.max(kept[0][0], expiry);
    sh.getRange(i + 2, 4).setValue(JSON.stringify(kept));
  }
}

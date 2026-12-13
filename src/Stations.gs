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

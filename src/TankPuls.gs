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
      if (x.day >= l.day || x.slot < c.tank_from * 60 || x.slot >= c.tank_to * 60 || ctl.profile_since && x.day < ctl.profile_since) continue;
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

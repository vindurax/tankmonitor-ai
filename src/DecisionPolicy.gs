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

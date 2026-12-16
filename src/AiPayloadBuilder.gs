/** No service calls. Only information available at cutoff may affect the decision. */

function warnings_(good, latest, stations, days, c, now) {
  const flags = [];
  if (stations.some(s => s.price_issue)) flags.push('PRICE_ANOMALIES');
  if (stations.some(s => s.tp_id && !s.seen_ts)) flags.push('SOURCE_TIME_UNKNOWN');
  const day = local_(now).day;
  const current = good.filter(r => r.day === day);
  const residual = [];
  for (const r of current) {
    const past = days.filter(d => d.slots.has(r.slot)).map(d => d.slots.get(r.slot).p10 - d.level);
    if (past.length >= 3) residual.push(r.p10 - med_(past));
  }
  if (residual.length >= 12) {
    const level = med_(residual);
    if (q_(residual.map(x => Math.abs(x - level)), .75) >= 18) flags.push('PROFILE_UNSTABLE');
  }
  if (latest?.provider && ['OK', 'THIN'].includes(latest.status)) {
    const typical = med_(days.filter(d => d.slots.has(latest.slot)).map(d => d.slots.get(latest.slot).open));
    if (typical !== null && latest.open < .65 * typical) flags.push('STATION_COUNT_DROP');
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
  if (coverage.fetch < 85) flags.push('LOW_COVERAGE');
  if (coverage.prices < 85) flags.push('LOW_PRICE_DENSITY');
  if (ctl.key_warning) flags.push(ctl.key_warning);
  if (ctl.truncated) flags.push('NEAREST_ONLY');
  if (ctl.regionConflict) flags.push('REGION_CONFLICT');
  if (good && sourceDiff_(usable[usable.length - 2], good)) ctl.mismatch = good.ms;
  const separate = ctl.mismatch && now - ctl.mismatch < 28 * TM.day;
  if (separate) flags.push(now - ctl.mismatch < TM.day ? 'SOURCE_MISMATCH' : 'SOURCE_SEPARATED');
  const inputs = separate ? rows.filter(r => r.provider === fetched?.provider) : rows;
  const days = dayProfiles_(inputs, c, today).filter(d => !c.extra_closed_dates?.includes(d.day));
  const adapt = adaptive_(days, ctl.profile_since, today, c.area);
  ctl.profile_since = adapt.since;
  if (adapt.reset) {
    flags.push('PROFILE_RESET');
    ctl.regional = null;
  }
  const extended = days.filter(d => d.day >= addDay_(today, -28) && (!adapt.since || d.day >= adapt.since));
  if (adapt.train.length < 4) flags.push('WARMUP');
  const imported = adapt.train.some(d => [...d.slots.values()].some(r => r.imported));
  if (imported) flags.push('RECONSTRUCTED');
  if (ctl.historyStatus?.last_error) flags.push('HISTORY_PARTIAL');
  const warnings = warnings_(usable, reused ? fetched : latest, stations, adapt.train, c, now);
  // A real drop in the retained observation remains a veto, never a new drop.
  for (const w of warnings) flags.push(reused && w === 'STATION_COUNT_DROP' ? 'PRIOR_COUNT_DROP' : w);
  if (reused) flags.push('LAST_OBSERVATION');
  const shadow = shadowHistory_(days, today, c.area, ctl.shadow_since);
  ctl.shadow_since = shadow.since;
  const diag = diagnostic_(extended, c.area);
  if (diag.days >= 2 && diag.n >= 100 && (diag.mae_ct > 5 || diag.mae_ct > 3 && diag.mae_ct > 1.5 * diag.naive_mae_ct)) flags.push('MODEL_ERROR_HIGH');
  const observed = (!!latest?.provider || reused) && !flags.includes('STALE');
  const blocked = ['PRIOR_COUNT_DROP', 'THIN', 'PROFILE_UNSTABLE', 'SOURCE_MISMATCH', 'FEED_STATIC', 'STATION_COUNT_DROP', 'MODEL_ERROR_HIGH', 'WARMUP', 'REGION_CONFLICT'];
  const allow = observed && !flags.some(x => blocked.includes(x)) && (minimum >= 80 || imported);
  const grade = !allow ? 'INSUFFICIENT' : reused || imported || minimum < 85 ? 'LIMITED' : 'READY';
  return {
    adapt,
    inputs,
    shadow,
    diag,
    observed,
    stations,
    reused,
    allow,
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
    shadow,
    latest,
    stations,
    quality
  } = a;
  // Outcomes are closed on the next local day. Never recompute historical choices from current stations.
  const reviewDay = local_(cutoff).day;
  if (ctl.reviewDay !== reviewDay || !ctl.review) {
    ctl.review = evaluate_(logs.filter(f => f.day < reviewDay), raw, cutoff, feedback);
    ctl.reviewDay = reviewDay;
  }
  const evaluation = ctl.review;
  const hist = dayProfiles_(rs.filter(r => !r.imported && (!adapt.since || r.day >= adapt.since)), c, local_(cutoff).day);
  const cacheKey = JSON.stringify([reviewDay, adapt.since, hist.length, c.task_times, c.wait_ct,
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
  const base = plan_(inputs, adapt.train, nowLive, c, cutoff, a.allow, delivery, 'primary', eligible, !a.reused);
  const d = evaluation.horizon[0];
  const noise = d.days >= 5 ? d.mae_ct : a.diag.mae_ct;
  if (d.days >= 5 && (d.regret_ct > 5 || d.missing_pct > 40)) {
    quality.flags.push('DECISION_ERROR_HIGH');
    if (quality.grade === 'READY') quality.grade = 'LIMITED';
  }
  const decision = choose_(base.days_ahead, c, quality.grade, noise);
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
      shadow_since: shadow.since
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
    const alt = plan_(inputs, shadow.train, nowLive, c, cutoff, a.allow, delivery, 'shadow');
    const naive = plan_(inputs, adapt.train, nowLive, c, cutoff, a.allow, delivery, 'yesterday');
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

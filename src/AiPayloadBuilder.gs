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

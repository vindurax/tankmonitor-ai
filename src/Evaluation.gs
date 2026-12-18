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

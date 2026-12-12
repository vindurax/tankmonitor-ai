'use strict';

// On demand only. Reads the five nearest stations at a public landmark, never persists raw prices.
const {
  makeEnv,
  id
} = require('../tests/harness');

function benchmark(matrix, dates) {
  const {
    ctx: g,
    config
  } = makeEnv();
  const c = config({
      fuel: 'e5'
    }),
    stations = matrix.map((_, j) => ({
      id: id(j + 1),
      name: 'S' + (j + 1),
      address: 'Berlin',
      open: true,
      full24: true,
      distance_m: j + 1,
      area: 'BE',
      hours: g.hours_({
        isOpen24h: true
      })
    }));
  const rows = [];
  for (const [d, day] of dates.entries()) {
    const start = g.timeOn_(day, 420);
    for (let i = 0; i < 60; i++) {
      const values = matrix.map(m => m[d][i]);
      if (!values.every(g.validPrice_)) throw Error('Missing prices. No interpolation.');
      const prices = Object.fromEntries(stations.map((s, j) => [s.id, values[j]]));
      rows.push({
        day,
        slot: 420 + i * 15,
        provider: 'tankpuls',
        status: 'OK',
        prices,
        open: values.length,
        p10: g.q_(values, .1),
        ms: start + i * 900000
      });
    }
  }
  const end = g.addDay_(dates.at(-1), 1),
    days = g.dayProfiles_(rows, c, end),
    all = g.indexOutcomes_(rows);
  const best = (day, from) => {
    let min = Infinity;
    for (const s of stations) for (let t = from; t <= 1260; t += 15) {
      const p = g.realized_(all.get(day), s.id, t);
      if (p != null) min = Math.min(p, min);
    }
    return min;
  };
  const lost = dates.map(day => best(day, 930) - best(day, 570));
  const logs = [],
    detail = [];
  let since = null,
    shadowSince = null,
    resets = 0;
  for (let d = 0; d < days.length; d++) {
    const day = dates[d];
    const past = days.slice(0, d),
      split = g.adaptive_(past, since, day, c.area);
    since = split.since;
    if (split.reset) resets++;
    const shadow = g.shadowHistory_(past, day, c.area, shadowSince);
    shadowSince = shadow.since;
    if (split.train.length < 4) continue;
    const extended = past.filter(x => !since || x.day >= since);
    const noise = g.diagnostic_(extended, c.area).mae_ct || 0;
    for (const time of c.tasks) {
      const due = g.timeOn_(day, time),
        at = due - 900000;
      const rs = g.knownAt_(rows, at);
      const live = stations.map(s => ({
        ...s,
        seen: at,
        hours_checked: at,
        price: rs.at(-1).prices[s.id]
      }));
      const f = {
        day,
        issue: day + '@' + time,
        received: at,
        available: at,
        due,
        eligible: [],
        meta: live.map(s => [s.id, true, s.distance_m])
      };
      const entry = {
        day,
        time
      };
      for (const variant of ['primary', 'shadow', 'yesterday']) {
        // A controlled profile comparison. Historical reporting delays and status are not observable.
        const plan = g.plan_(rs, variant === 'shadow' ? shadow.train : split.train, live, c, at, true, due, variant, variant === 'primary' ? f.eligible : null);
        const decision = g.choose_(plan.days_ahead, c, 'READY', noise);
        const book = g.compactPlan_(plan, live, decision);
        f[variant === 'yesterday' ? 'naive' : variant] = book;
        const actual = g.result_(book, 'D0A', all, f)?.actual;
        entry[variant] = actual != null ? actual - best(day, time + 30) : null;
      }
      detail.push(entry);
      logs.push(f);
    }
  }
  const score = g.evaluate_(logs, rows, g.timeOn_(end, 540));
  const maturedWaits = logs.filter(f => g.addDay_(f.day,6)<end && f.primary.action==='ABWARTEN');
  const waitDeltas = maturedWaits.map(f => {
    const chosen=g.result_(f.primary,f.primary.pick,all,f);
    const buyToday=g.result_(f.primary,'D0A',all,f);
    return chosen?.actual!=null && buyToday?.actual!=null ? (chosen.actual-buyToday.actual)/10 : null;
  });
  const comparison = {};
  for (const time of c.tasks) {
    const paired = detail.filter(x => x.time === time && [x.primary, x.shadow, x.yesterday].every(Number.isFinite));
    comparison[g.slotStr_(time)] = {
      n: paired.length,
      ...Object.fromEntries(['primary', 'shadow', 'yesterday'].map(k => [k, g.ct_(g.mean_(paired.map(x => x[k])))]))
    };
  }
  return {
    from: dates[0],
    to: dates.at(-1),
    stations: matrix.length,
    observations: rows.length * matrix.length,
    loss_if_only_afternoon: {
      n: lost.length,
      positive: lost.filter(x => x > 0).length,
      mean_ct: g.mean_(lost) / 10,
      median_ct: g.med_(lost) / 10,
      max_ct: Math.max(...lost) / 10
    },
    earlier_morning_improvements: dates.filter(day => best(day, 420) < best(day, 570)).length,
    task_proposals: g.scheduleAdvice_(days, c),
    paired_same_day_regret_ct: comparison,
    resets,
    profile_comparison: score.shadow_vs_primary,
    shadow_choices: score.shadow_decisions,
    issues: score.issues,
    abstained: score.abstained,
    full_horizon: score.decisions,
    mature_wait_deltas_ct: waitDeltas,
    vs_today: score.vs_today,
    vs_yesterday: score.vs_yesterday
  };
}
async function get(path) {
  const res = await fetch('https://api.tankpuls.de/api/' + path, {
    redirect: 'error',
    signal: AbortSignal.timeout(12000)
  });
  if (!res.ok) throw Error('HTTP ' + res.status + ' … retry-after ' + (res.headers.get('retry-after') ?? 'unknown'));
  return res.json();
}
async function berlin() {
  const {
    ctx: g
  } = makeEnv();
  const lookup = await get('stations/search?lat=52.5186&lng=13.374&rad=5&fuel=e5&limit=5');
  const stations = g.tpParse_(lookup);
  if (stations.length !== 5) throw Error('Expected five stations');
  const now = Date.now(),
    local = g.local_(now);
  const end = local.minute >= 1320 ? local.day : g.addDay_(local.day, -1);
  const dates = Array.from({
    length: 27
  }, (_, i) => g.addDay_(end, i - 26));
  const matrix = [];
  let changes = 0;
  for (const station of stations) {
    const response = await get('history/' + station.tp_id + '?fuel=e5&days=28');
    changes += response.count;
    const intervals = g.intervals_(response, 'e5', Date.now());
    matrix.push(dates.map(day => {
      const start = g.timeOn_(day, 420);
      return Array.from({
        length: 60
      }, (_, i) => {
        const ms = start + i * 900000;
        return intervals.find(([a, b]) => a <= ms && ms < b)?.[2];
      });
    }));
  }
  console.log('Markttransparenzstelle für Kraftstoffe über Tankerkönig · CC BY 4.0 · TankPuls https://tankpuls.de/');
  console.log(JSON.stringify({
    changes,
    ...benchmark(matrix, dates)
  }, null, 2));
}
if (require.main === module) berlin().catch(e => {
  console.error(e.message);
  process.exitCode = 1;
});
module.exports = {
  benchmark
};

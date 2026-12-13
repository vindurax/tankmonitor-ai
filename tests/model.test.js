'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  makeEnv,
  series,
  id,
  iso
} = require('./harness');
const {
  benchmark
} = require('../scripts/berlin');

function simulation(e, s, when = s.now, delivery = s.delivery, rows = s.rows) {
  return e.ctx.build_(s.c, rows, s.live, when, delivery, {
    generation: 1,
    fail: {}
  }, [], []);
}

function fixture(e, options = {}) {
  return series(e, 5, 14, null, {
    confirmed_super_plus_ids: id(101),
    ...options
  });
}
test('counterfactual: 15:14 in the same slot cannot change 15:00, even if future price varies by 50 ct', () => {
  const e = makeEnv(),
    s = fixture(e);
  const a = simulation(e, s, s.delivery);
  const future = {
    ...s.rows.at(-1),
    slot: 900,
    ms: s.delivery + 14 * 60000,
    prices: {
      [id(101)]: 2200
    }
  };
  const late = {
    ...future,
    ms: s.now - 60000,
    available: s.delivery + 1
  };
  for (const p of [1700, 2200]) {
    future.prices[id(101)] = p;
    const b = simulation(e, s, s.delivery, s.delivery, [...s.rows, future, late]);
    assert.deepEqual(a.forecast, b.forecast);
    assert.deepEqual(a.state.decision, b.state.decision);
  }
  assert.equal(e.ctx.latestIssues_([{
    ...a.forecast,
    available: s.delivery + 1
  }], s.delivery + 10).length, 0);
});
test('delivery lead, secondary non-overlap option, deadline and known closure of 24h station', () => {
  const e = makeEnv(),
    s = fixture(e);
  for (const station of s.live) station.overrides = [{
    closed: true,
    from: '2026-12-10T16:00',
    to: '2026-12-10T23:30'
  }];
  let out = simulation(e, s).state;
  assert.equal(out.station_plan.current[0].not_after, '15:45');
  assert.equal(out.station_plan.days_ahead[0].options.length, 0);
  for (const station of s.live) station.overrides = [];
  s.c.lastDay = '2026-12-10';
  s.c.lastMinute = 1305;
  out = simulation(e, s).state;
  assert.equal(out.decision.action, 'TANKEN');
  assert.equal(out.decision.reason, 'DEADLINE');
  const [first, other, next] = out.station_plan.days_ahead[0].options;
  assert.ok(first.window[0] >= '15:30' && next.window[0] >= first.window[1]);
  assert.equal(first.ref, next.ref);
  assert.notEqual(first.ref, other.ref);
  assert.ok(out.station_plan.days_ahead.slice(1).every(d => !d.options.length));
  assert.equal(e.ctx.earliest_(s.delivery + 1, s.c), 945);
});
test('ROZ 98 option survives two cheaper unverified prices, 100/102-only excluded, offset stays separate', () => {
  const e = makeEnv(),
    s = fixture(e, {
      confirmed_super_plus_ids: id(104),
      unavailable_98_ids: id(101)
    });
  const out = simulation(e, s).state,
    p = out.station_plan;
  const [a, b] = p.current;
  assert.equal(p.directory[a.ref].id, id(104));
  assert.equal(p.directory[b.ref].id, id(102));
  assert.equal(a.target_eur, 1.888);
  assert.equal(a.observed_base_eur, 1.808);
  for (const day of p.days_ahead) {
    assert.equal(p.directory[day.options[0].ref].roz98, 'confirmed');
    assert.equal(p.directory[day.options[1].ref].roz98, 'unknown');
  }
  s.c.confirmed_super_plus_ids = [];
  assert.equal(simulation(e, s).state.decision.reason, 'VERIFY_98');
});
test('wait threshold inclusive, guard against uncertainty, earlier wins ties, deadline cannot slip', () => {
  const e = makeEnv();
  const days = [1750, 1730, 1730].map((score_milli, i) => ({
    options: [{
      score_milli,
      confirmed: true,
      anchor_recent: true,
      key: 'D' + i + 'A',
      date: '2026-12-1' + i
    }]
  }));
  const choose = (wait = 2, noise = 0, grade = 'READY') => e.ctx.choose_(days, {
    wait_ct: wait
  }, grade, noise);
  assert.equal(choose().action, 'ABWARTEN');
  assert.equal(choose().pick, 'D1A');
  assert.equal(choose(2, 2).reason, 'WITHIN_ERROR');
  assert.equal(choose(2, 0, 'LIMITED').action, 'OPTIONAL_TANKEN');
  assert.equal(choose(2.1).action, 'TANKEN');
  days[0].options[0].score_milli = 1730;
  assert.equal(choose(0).pick, 'D0A');
});
test('first valid source timestamp and latest price change are distinct', () => {
  const e = makeEnv(),
    g = e.ctx,
    now = Date.parse('2026-12-12T20:00:00Z');
  assert.equal(g.sourceTime_('2026-12-12 03:30:13.357255+00'), Date.parse('2026-12-12T03:30:13.357Z'));
  const check = (price_ts, seen_ts) => g.screenPrices_([{
    price_ts,
    seen_ts,
    price: 1759,
    open: true
  }], now)[0];
  const old = iso(now - 4 * 86400000);
  assert.equal(check(old, iso(now - 5000)).price, 1759);
  assert.equal(check(old, old).price_issue, 'SOURCE_UNCONFIRMED');
  assert.equal(check('wrong', iso(now)).price_issue, 'BAD_PRICE_TIMESTAMP');
  assert.equal(check(old, 'bad').price_issue, 'BAD_LAST_SEEN');
});
test('history half-open boundaries, unknown starts, empty space and overlapping intervals', () => {
  const e = makeEnv(),
    g = e.ctx;
  const at = Date.parse('2026-12-12T16:00:00Z'),
    start = at - 86400000;
  const item = (a, b, p) => ({
    validFrom: a === null ? null : iso(a),
    validTo: b ? iso(b) : null,
    fuel: 'e5',
    priceCents: p
  });
  const data = [item(start + 1800000, null, 1800), item(start, start + 900000, 1700), item(null, start, 1600)];
  const read = items => g.intervals_({
    items,
    count: items.length,
    since: iso(start - 60000)
  }, 'e5', at);
  const list = read(data);
  assert.equal(list.length, 2);
  assert.equal(list[1][1], at);
  assert.throws(() => read([...data, item(start + 500000, start + 1200000, 1500)]), /OVERLAP/);
  const c = e.config();
  c.generation = 1;
  const source = [1, 2, 3].map(i => [at, 1, id(i), JSON.stringify(list)]);
  assert.equal(g.readHistory_(source, c, at - 1).length, 0);
  const rs = g.readHistory_(source, c, at);
  assert.ok(rs.every(r => r.ms !== start + 900000 && r.ms >= start));
  assert.equal(rs[0].prices[id(1)], 1700);
  assert.equal(rs[1].prices[id(1)], 1800);
  assert.equal(g.indexOutcomes_(rs).size, 0);
});
test('two confirmations of same slot are one decision. Only four samples required. Missing data is explicit', () => {
  const e = makeEnv(),
    s = fixture(e),
    g = e.ctx;
  const f = simulation(e, s).forecast;
  const [j, t] = f.primary.picks.D0A,
    station = f.meta[j][0];
  const observations = [0, 15, 30, 45].map((offset, i) => ({
    day: f.day,
    slot: t + offset,
    ms: g.timeOn_(f.day, t + offset),
    provider: 'tankpuls',
    prices: {
      [station]: 1700 + i * 10
    }
  }));
  const score = rows => g.evaluate_([{
    ...f,
    available: f.available - 1,
    received: f.received - 2
  }, f], rows, s.now + 86400000);
  assert.equal(score(observations).issues, 1);
  assert.equal(score(observations).horizon[0].n, 1);
  assert.equal(score(observations).horizon[0].regret_ct, 0);
  assert.equal(score(observations.slice(1)).horizon[0].missing, 1);
  assert.equal(score(observations.slice(1)).horizon[0].regret_ct, null);
  assert.equal(score(observations).decisions.due, 0);
});
test('both fixed issue times and all horizons: metrics, paired choices, missed opportunity, independent AI', () => {
  const e = makeEnv(),
    s = fixture(e),
    g = e.ctx;
  const f = simulation(e, s).forecast;
  const ms = g.timeOn_(f.day, 540);
  const morning = {
    ...f,
    due: ms,
    issue: f.day + '@09:00',
    available: ms,
    received: ms,
    revision: 'earlier'
  };
  const observations = [];
  for (let i = 0; i < 7; i++) for (let t = 420; t < 1320; t += 15) {
    const day = g.addDay_(f.day, i);
    observations.push({
      day,
      slot: t,
      ms: g.timeOn_(day, t),
      provider: 'tankpuls',
      prices: {
        [id(101)]: 1770 - i * 10
      }
    });
  }
  const score = g.evaluate_([morning, f], observations, s.now + 7 * 86400000, [{
    client: 'chatgpt',
    revision: f.revision,
    pick: 'D0A',
    reason: 'market'
  }]);
  assert.equal(score.decisions.n, 2);
  assert.equal(score.decisions.days, 1);
  assert.equal(score.decisions.regret_ct, 5);
  assert.equal(score.vs_today.delta_ct, -1);
  assert.ok(score.horizon.every(x => x.n === 2));
  assert.equal(score.ai_vs_local.chatgpt.delta_ct, 1);
  assert.equal(score.ai_recent[0].reason, 'market');
  assert.equal(score.shadow_vs_primary.n, 14);
});
test('no hindsight feedback, unknown choices and duplicates rejected', () => {
  const e = makeEnv(),
    s = fixture(e),
    g = e.ctx;
  const f = simulation(e, s).forecast;
  const row = [f.revision, 'gemini', 'D0A', 'hours'];
  assert.equal(g.feedbackValid_(row, f, [], f.due), true);
  assert.equal(g.feedbackValid_(row, f, [], f.due + 26 * 60000), false);
  assert.equal(g.feedbackValid_(row, f, [{
    client: 'gemini',
    issue: f.issue
  }], f.due), false);
  assert.equal(g.feedbackValid_([...row.slice(0, 2), 'D7A', 'hours'], f, [], f.due), false);
});
test('only C obtains weekend-specific shape after 14 days. C never decides production prices', () => {
  const e = makeEnv(),
    s = fixture(e),
    g = e.ctx;
  const train = g.dayProfiles_(s.rows, s.c, '2026-12-10');
  const long = g.plan_(s.rows, train, s.live, s.c, s.now, true, s.delivery, 'shadow');
  const base = simulation(e, s).state.station_plan;
  assert.equal(long.days_ahead[2].options[0].profile, 'weekend');
  assert.equal(base.days_ahead[2].options[0].profile, 'mixed');
  assert.equal(simulation(e, s).state.decision.pick, 'D1A');
});
test('shadow reset demands persistent shape changes, not alternating disruptions', () => {
  const e = makeEnv(),
    g = e.ctx;
  const data = Array.from({
    length: 7
  }, (_, i) => ({
    day: g.addDay_('2026-11-02', i),
    level: 1750,
    slots: new Map(Array.from({
      length: 60
    }, (_, j) => [420 + 15 * j, {
      p10: 1750 + (j < 30 ? 1 : -1) * (i < 4 ? 30 : -30)
    }]))
  }));
  assert.equal(g.shadowHistory_(data.slice(0, 6), '2026-11-08', 'BE').since, null);
  assert.equal(g.shadowHistory_(data, '2026-11-09', 'BE').since, '2026-11-06');
  data[5].slots = data[0].slots;
  assert.equal(g.shadowHistory_(data, '2026-11-09', 'BE').since, null);
});
test('schedule change only on recurrent additional opportunities, no automatic task mutation', () => {
  const e = makeEnv(),
    g = e.ctx;
  const s = series(e, 3, 14, (d, t, i) => 1750 + i * 10 - (t >= 540 && t < 600 ? 50 : 0), {
    fuel: 'e10'
  });
  const dates = g.dayProfiles_(s.rows, s.c, g.local_(s.now).day);
  assert.equal(g.scheduleAdvice_(dates.slice(0, 9), s.c).length, 0);
  const [proposal] = g.scheduleAdvice_(dates, s.c);
  assert.equal(proposal.from, '09:00');
  assert.equal(proposal.to, '08:30');
  assert.equal(proposal.mean_opportunity_ct, 5);
  assert.equal(s.c.tasks[0], 540);
});
test('replay CLI math runs offline with independent synthetic fixture', () => {
  const data = Array.from({
    length: 5
  }, (_, i) => Array.from({
    length: 12
  }, () => Array.from({
    length: 60
  }, (_, t) => 1750 + i * 10 + (t >= 22 ? 30 : 0))));
  const dates = data[0].map((_, i) => iso(Date.parse('2026-11-01T00:00:00Z') + i * 86400000).slice(0, 10));
  const report = benchmark(data, dates);
  assert.equal(report.loss_if_only_afternoon.mean_ct, 3);
  assert.equal(report.paired_same_day_regret_ct['09:00'].primary, 0);
  // Four settled issues. On day 5 there is no error estimate yet, so the
  // afternoon pick costs 3 ct/l more. On day 6 a measured zero permits waiting.
  assert.equal(report.full_horizon.n, 4);
  assert.equal(report.full_horizon.missing, 0);
  assert.deepEqual(report.mature_wait_deltas_ct, [-3]);
  assert.equal(report.full_horizon.regret_ct, 0.8); // 3 / 4 = 0.75, rounded to 0.1 ct/l
});
test('calendar, territory, decimal input and explicit deadline validation', () => {
  const e = makeEnv(),
    g = e.ctx;
  assert.ok(g.holiday_('2026-03-08', 'BE'));
  assert.ok(!g.holiday_('2026-03-08', 'SN'));
  assert.ok(g.holiday_('2026-11-18', 'SN'));
  assert.ok(!g.holiday_('2026-11-18', 'BE'));
  assert.equal(e.config({
    offset_eur: '0,08'
  }).offset_eur, .08);
  assert.throws(() => e.config({
    deadline: '2026-02-31 16:00'
  }), /DEADLINE/);
  assert.throws(() => e.config({
    task_times: '09:10,15:00'
  }), /TASKS/);
  assert.throws(() => e.config({
    confirmed_super_plus_ids: id(1),
    unavailable_98_ids: id(1)
  }), /CONFLICT/);
  assert.throws(() => e.config({
    export_json: 'maybe'
  }), /BOOLEAN/);
});

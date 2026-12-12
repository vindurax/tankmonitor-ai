'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const {
  examples
} = require('../scripts/examples');
const {
  makeEnv,
  prepared,
  id,
  series
} = require('./harness');
const {
  combined,
  files
} = require('../scripts/build');
const path = require('node:path');
const vm = require('node:vm');
test('each generated example matches its fixture, keys and references and contains no private settings', () => {
  const ex = examples();
  for (const [name, state] of Object.entries(ex)) {
    const saved = fs.readFileSync(path.join(__dirname, '..', 'examples', name + '.json'), 'utf8');
    assert.equal(JSON.stringify(state, null, 2) + '\n', saved, name);
    assert.ok(!/52\.5186|13\.374|TM_|@example|apikey=|Bearer |private_key|prices_json/i.test(saved));
    assert.equal(state.schema, 5);
    assert.equal(state.model, require('../package.json').version);
    assert.equal(state.evaluation.horizon.length, 7);
    const plan = state.station_plan;
    const seen = new Set();
    for (const o of plan.days_ahead.flatMap(d => d.options)) {
      assert.ok(plan.directory[o.ref]);
      assert.ok(!seen.has(o.key));
      seen.add(o.key);
      assert.ok(o.score_milli > 500 && o.score_milli < 10000);
      assert.equal(o.target_eur, (o.score_milli + 80) / 1000);
    }
    for (const o of plan.current) assert.ok(plan.directory[o.ref] && o.observed_base_eur);
    if (state.decision.pick) assert.ok(seen.has(state.decision.pick));
  }
  assert.equal(ex.normal.decision.action, 'ABWARTEN');
  assert.equal(ex.unknown.decision.reason, 'VERIFY_98');
  assert.equal(ex.outage.station_plan.current.length, 0);
  assert.ok(Date.parse(ex.stale_drive.valid_until) < Date.parse(ex.normal.delivery));
});
test('dictionary packing preserves station identity across changing row order and is smaller', () => {
  const e = makeEnv(),
    g = e.ctx,
    ctl = {};
  const {
    rows
  } = series(e, 50, 1);
  const row = rows[0],
    prices = JSON.stringify(row.prices);
  const pack = s => {
    const r = [];
    r[9] = JSON.stringify(s);
    g.packSnapshot_(r, ctl);
    return r[9];
  };
  const one = pack(row.prices),
    two = pack(Object.fromEntries(Object.entries(row.prices).reverse()));
  assert.ok(one.length < prices.length / 4);
  assert.equal(ctl.keys.length, 50);
  assert.deepEqual(g.pricesFrom_(one, ctl.keys), g.pricesFrom_(two, ctl.keys));
  assert.equal(JSON.stringify(g.pricesFrom_(one, ctl.keys)), prices);
  assert.throws(() => g.pricesFrom_(one, []), /PRICE_VECTOR/);
});
test('separate src files work in reverse order, no duplicated public or private declarations', () => {
  const ctx = vm.createContext({});
  for (const f of files.slice().reverse()) vm.runInContext(fs.readFileSync(path.join(__dirname, '../src', f), 'utf8'), ctx);
  const names = [...combined.matchAll(/^function (\w+)\(/gm)].map(x => x[1]);
  assert.equal(names.length, new Set(names).size);
  assert.deepEqual(names.filter(n => !n.endsWith('_')).sort(), ['collect', 'disableCollector', 'enableCollector', 'exportStateNow', 'selfTest', 'setup', 'setupFeedback', 'startHistory']);
  assert.ok(!combined.includes('52.5186') && !combined.includes('13.374'));
});
test('coordinate-free setup succeeds and selfTest needs no authorization data', () => {
  const e = makeEnv(true);
  e.f.props = {};
  e.ctx.setup();
  e.ctx.selfTest();
  assert.deepEqual(Object.keys(e.f.props), ['TM_SHEET_ID']);
  assert.throws(() => e.ctx.enableCollector(), /SET_LOCATION/);
  assert.equal(e.f.triggers.length, 0);
});
test('fallback to shared data constrained to agreed fuel, counterparty and labels', () => {
  const e = prepared();
  e.f.mutate = i => ({
    brandName: i === 0 ? '=1+1' : 'Test'
  });
  e.set('confirmed_super_plus_ids', id(101));
  e.tick(0);
  assert.equal(e.sheet('Stations').rows[1][1], "'=1+1");
  assert.ok(e.state().source.includes('Markttransparenzstelle'));
  assert.ok(!e.state().feedback_enabled);
});
test('retention trims the leading imported interval even when the import itself is new', () => {
  const e = prepared(),
    h = e.sheet('History');
  h.rows.push([e.f.now, 1, id(1), JSON.stringify([[0, 15, 1700], [15, 30, 1800], [30, 45, 1900]])]);
  e.ctx.trimHistory_(h, 23);
  assert.deepEqual(JSON.parse(h.rows[1][3]), [[23, 30, 1800], [30, 45, 1900]]);
});
test('schedule suggestion generates one weekly mail without altering task times', () => {
  const e = prepared(),
    g = e.ctx;
  e.f.props.TM_ALERT_TO = 'test@example.invalid';
  const s = {
    source: 'MTS-K',
    schedule_advice: [{
      from: '09:00',
      to: '08:30',
      days: 14,
      material_days: 9,
      mean_opportunity_ct: 2
    }],
    station_plan: {
      current: []
    }
  };
  const ctl = {};
  for (let i = 0; i < 2; i++) g.notify_(e.f.books[0], g.properties_(), e.config(), s, [], ctl, e.f.now + i * 900000);
  assert.equal(e.f.messages.length, 1);
  assert.match(e.f.messages[0][2], /08:30/);
  assert.equal(e.config().task_times, '09:00,15:00');
});

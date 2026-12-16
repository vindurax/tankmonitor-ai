'use strict';

const fs = require('node:fs');
const path = require('node:path');
const {
  makeEnv,
  series,
  id
} = require('../tests/harness');

function examples() {
  const e = makeEnv(),
    g = e.ctx;
  const {
    c,
    rows,
    live,
    now,
    delivery
  } = series(e, 6, 14, null, {
    confirmed_super_plus_ids: id(101)
  });
  const run = (inputs, stations = live, cfg = c, ctl = {}) => {
    const {
      state
    } = g.build_(cfg, inputs, stations, now, delivery, {
      generation: 1,
      fail: {},
      ...ctl
    }, [], []);
    g.validateState_(state);
    return state;
  };
  const last = rows.at(-1),
    past = rows.slice(0, -1);
  const old = rows.slice(0, -4),
    cut = old.at(-1).ms;
  const stale = g.build_(c, old, live.map(s => ({
    ...s,
    price: old.at(-1).prices[s.id],
    seen: cut,
    hours_checked: cut,
    price_ts: new Date(cut - 60000).toISOString(),
    seen_ts: new Date(cut).toISOString()
  })), cut, cut, {
    generation: 1,
    fail: {}
  }, [], []).state;
  const failure = {
    ...last,
    prices: {},
    p10: null,
    open: 0,
    status: 'HTTP_503',
    provider: ''
  };
  return {
    normal: run(rows),
    warmup: run([last]),
    outage: run([...past, failure], [], c, {
      errors: ['tankpuls:HTTP_503']
    }),
    last_observation: run([...past, failure], live.map(s => ({
      ...s, seen:past.at(-1).ms, price:past.at(-1).prices[s.id],
      hours_checked:past.at(-1).ms, seen_ts:null, price_ts:null
    })), c, {errors:['tankpuls:HTTP_503']}),
    thin: run([{
      ...last,
      open: 2,
      prices: Object.fromEntries(Object.entries(last.prices).slice(0, 2)),
      status: 'THIN',
      p10: 1799.3
    }], live.slice(0, 2)),
    unknown: run(rows, live, {
      ...c,
      confirmed_super_plus_ids: []
    }),
    stale_drive: stale
  };
}
if (require.main === module) {
  for (const [name, value] of Object.entries(examples())) {
    fs.writeFileSync(path.join(__dirname, '..', 'examples', name + '.json'), JSON.stringify(value, null, 2) + '\n');
  }
}
module.exports = {
  examples
};

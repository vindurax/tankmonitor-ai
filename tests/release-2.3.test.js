'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { prepared, makeEnv, series } = require('./harness');

function night(closed, rest = 'no_prices', reserve = false) {
  const e = prepared();
  e.f.now = Date.parse('2026-12-10T21:00:00Z');
  e.f.props.TANKERKOENIG_KEY = 'dummy';
  e.set('allow_tk', reserve);
  e.f.mutate = i => ({status: i < closed ? 'closed' : rest, priceCents: null});
  e.tick(0);
  return e;
}

for (const n of [5, 3, 6]) test('night: ' + n + ' closed, ' + (6-n) + ' no_prices, no reserve or backoff', () => {
  const e = night(n, 'no_prices', true);
  assert.equal(e.state().provider.active, 'tankpuls');
  assert.equal(e.f.requests.length, 1);
  assert.deepEqual(e.ctl().fail, {});
  assert.equal(e.sheet('Snapshots').rows[1][5], 'THIN');
  assert.equal(e.state().last_ok, null);
  assert.equal(e.state().stats.open, 0);
});

test('night: an entire mixed night does not delay the first morning poll', () => {
  const e = night(5);
  for (let i=1; i<32; i++) e.tick();
  e.f.mutate = i => i === 0 ? {status:'no_prices', priceCents:null} : {};
  e.tick();
  assert.equal(e.state().last_ok, '2026-12-11T05:00:00.000Z');
  assert.equal(e.state().stats.open, 5);
  assert.equal(e.f.requests.length, 33);
});

test('night: minority closed or open without price remains a failure', () => {
  for (const e of [night(1), night(5,'open')]) {
    assert.equal(e.state().provider.active, null);
    assert.equal(e.ctl().fail.tankpuls.code, 'NO_OPEN_PRICES');
    assert.equal(e.sheet('Snapshots').rows[1][5], 'tankpuls:NO_OPEN_PRICES');
    assert.ok(e.ctl().fail.tankpuls.until > e.f.now);
  }
  const fallback = night(1, 'no_prices', true);
  assert.equal(fallback.state().provider.active, 'tankerkoenig');
  assert.equal(fallback.ctl().fail.tankpuls.code, 'NO_OPEN_PRICES');
});

test('Berlin hours stay on the same day in winter, summer and both DST transitions', () => {
  const g = makeEnv().ctx;
  for (const [day, offset] of [['2026-03-29',2], ['2026-07-10',2], ['2026-10-25',1], ['2026-12-31',1]]) {
    for (const minute of [300,540,1320,1380]) {
      const ms = g.timeOn_(day,minute);
      assert.equal(ms,Date.parse(day+'T00:00:00Z')+(minute-60*offset)*60000,day+' minute '+minute);
      const local = g.local_(ms);
      assert.equal(local.day,day);
      assert.equal(local.minute,minute);
    }
  }
});

test('summer 22:00 task freezes the right issue and scores a real next-day window', () => {
  const e = prepared(), g = e.ctx;
  e.f.now = Date.parse('2026-07-10T19:45:00Z');
  e.set('task_times','09:00,22:00');
  e.set('fuel','e5');
  const {rows} = series(e,6,8);
  const snapshots = e.sheet('Snapshots');
  for (const r of rows.slice(0,-1)) snapshots.rows.push([
    r.bucket,r.ms,r.day,r.slot,r.provider,r.status,6,6,r.p10,JSON.stringify(r.prices),1
  ]);
  e.tick(0);
  assert.equal(e.state().issue,'2026-07-10@22:00');
  const f = JSON.parse(e.sheet('Forecasts').rows[1][4]);
  assert.equal(f.due,Date.parse('2026-07-10T20:00:00Z'));
  assert.ok(f.available <= f.due);
  assert.equal(f.primary.pick,'D1A');
  const [j,start,score] = f.primary.picks.D1A;
  const outcomes = [0,15,30,45].map(delta => ({
    day:'2026-07-11', slot:start+delta, provider:'tankpuls',
    ms:g.timeOn_('2026-07-11',start+delta), prices:{[f.meta[j][0]]:score+10}
  }));
  const review = g.evaluate_([f],outcomes,Date.parse('2026-07-12T10:00:00Z'));
  assert.equal(review.issues,1);
  assert.equal(review.horizon[1].n,1);
  assert.equal(review.horizon[1].mae_ct,1);
});

test('four training days: missing error stays null, dashboard explains optional purchase', () => {
  const e = prepared(), g = e.ctx;
  const {c,rows,live,now,delivery} = series(e,6,5,
    (day,slot,i,k) => 1750 + i*3 + Math.floor(k/96)*25 + (slot<720 ? 0 : slot<1080 ? 15 : 5),
    {fuel:'e5'});
  const {state:s,forecast} = g.build_(c,rows,live,now,delivery,{generation:1,fail:{}},[],[]);
  assert.equal(s.quality.days,4);
  assert.equal(s.quality.grade,'READY');
  assert.ok(s.decision.advantage_ct >= c.wait_ct);
  assert.equal(s.decision.noise_ct,null);
  assert.equal(s.decision.action,'OPTIONAL_TANKEN');
  assert.equal(s.decision.reason,'NO_ERROR_ESTIMATE');
  assert.equal(s.decision.pick,s.decision.today);
  assert.equal(forecast.primary.action,s.decision.action);
  g.board_(e.f.books[0],s);
  assert.match(e.sheet('Dashboard').rows[1][1],/Fehlerschätzung fehlt noch/);
});

test('missing error differs from measured zero without weakening other gates', () => {
  const g = makeEnv().ctx;
  const days = [1750,1730].map((score_milli,i) => ({options:[{
    key:'D'+i+'A',score_milli,confirmed:true,anchor_recent:true
  }]}));
  const choose = (noise,wait_ct=2,grade='READY') => g.choose_(days,{wait_ct},grade,noise);
  assert.equal(choose(null).reason,'NO_ERROR_ESTIMATE');
  assert.equal(choose(undefined).reason,'NO_ERROR_ESTIMATE');
  assert.equal(choose(0).action,'ABWARTEN');
  assert.equal(choose(2).reason,'WITHIN_ERROR');
  assert.equal(choose(null,3).reason,'NO_MATERIAL_GAIN');
  assert.equal(choose(null,2,'LIMITED').reason,'LIMITED_EVIDENCE');
});

test('task: exact market rule insert precedes self-review and retains the output budget', () => {
  const read = f => fs.readFileSync(path.join(__dirname,'..',f),'utf8').replace(/\r\n/g,'\n');
  const task = read('Task-Instruktionen.txt');
  const insert = read('docs/audit-2.2.0/Task-Zusatz-Regelbruch.txt').trimEnd();
  assert.equal(task.split(insert).length,2);
  assert.ok(task.includes(insert+'\n\nNutze evaluation.ai_vs_local'));
  assert.match(task,/^Tankmonitor 2\.3 /);
  assert.ok(task.includes('Normalerweise bis 100 Wörter, bei erheblichen Risiken oder Wartung bis 150.'));
});

for (const [field,code] of [['radius_km','CONFIG_NUMBER'],['TM_CONTEXT','STORAGE_JSON']]) {
  test('collector: '+field+' error preserves Control, next measurement restores dashboard', () => {
    const e = prepared();
    e.tick(0);
    const control = e.sheet('Control').rows[1][0], context = e.f.props.TM_CONTEXT;
    const before = e.state().revision;
    if (field==='TM_CONTEXT') e.f.props.TM_CONTEXT = 'malformed';
    else e.set(field,'abc');
    assert.throws(()=>e.tick(),new RegExp(code));
    const board = e.sheet('Dashboard');
    assert.equal(board.rows[1][0],'SAMMLER GESTOPPT');
    assert.equal(board.rows[1][1],code+' · Urteil darunter ist veraltet');
    assert.equal(e.sheet('Control').rows[1][0],control);
    assert.equal(e.state().revision,before);
    assert.equal(e.f.requests.length,1);
    e.f.props.TM_CONTEXT = context;
    e.set('radius_km',8);
    e.tick();
    assert.equal(board.rows[1][0],'Lokales Urteil');
    assert.doesNotMatch(board.rows[1][1],/veraltet/);
    assert.notEqual(e.state().revision,before);
    assert.deepEqual(e.ctl().keys,JSON.parse(control).keys);
  });
}

test('collector: unexpected context errors expose only a sanitized code', () => {
  const e = prepared();
  e.tick(0);
  const control = e.sheet('Control').rows[1][0];
  e.ctx.context_ = () => { throw Error('private details not for display'); };
  assert.throws(()=>e.tick(),/^Error: INTERNAL_ERROR$/);
  assert.equal(e.sheet('Dashboard').rows[1][1],'INTERNAL_ERROR · Urteil darunter ist veraltet');
  assert.equal(e.sheet('Control').rows[1][0],control);
});

test('mail uses the Berlin measurement time in both seasons, State remains UTC', () => {
  for (const [day,stamp] of [['2026-12-10','10.12.2026 11:15'],['2026-07-10','10.07.2026 12:15']]) {
    const e = prepared();
    e.f.now = Date.parse(day+'T09:00:00Z');
    e.f.props.TM_ALERT_TO = 'test@example.invalid';
    e.set('fuel','e5');
    e.tick(0);
    for (let k=0;k<4;k++) e.tick();
    e.f.price -= 50;
    e.tick();
    assert.equal(e.f.messages.length,1);
    assert.ok(e.f.messages[0][2].includes('Stand '+stamp+' Uhr.'));
    assert.equal(e.state().last_fetch,day+'T10:15:00.000Z');
  }
});

test('2.2.0 to current release preserves schema, format, active generation and packed snapshots', () => {
  const e = prepared();
  const version = e.run('TM.version');
  e.run("TM.version='2.2.0'");
  e.tick(0);
  const context = e.f.props.TM_CONTEXT, old = e.ctl();
  const first = e.sheet('Snapshots').rows[1].slice();
  e.run('TM.version='+JSON.stringify(version));
  e.tick();
  assert.equal(e.state().model,require('../package.json').version);
  assert.equal(e.state().schema,5);
  assert.equal(e.run('TM.dataFormat'),1);
  assert.equal(e.f.props.TM_CONTEXT,context);
  assert.equal(e.ctl().generation,old.generation);
  assert.deepEqual(e.ctl().keys,old.keys);
  assert.deepEqual(e.sheet('Snapshots').rows[1],first);
  assert.equal(e.state().quality.coverage24_pct,2);
});

test('offline replay: no mature wait with four training days and no diagnostic error', () => {
  const { benchmark } = require('../scripts/berlin');
  // Day 5 is the only issue day with four training days and a complete 7-day horizon.
  // Its early discount has expired at both task times. Later days offer it again.
  const dates = Array.from({length:11}, (_,i) => '2026-07-'+String(i+1).padStart(2,'0'));
  const matrix = Array.from({length:5}, (_,i) => dates.map(() =>
    Array.from({length:60}, (_,t) => 1750 + i*10 + (t >= 8 ? 30 : 0))));
  const report = benchmark(matrix,dates);
  assert.equal(report.full_horizon.n,2);
  assert.deepEqual(report.mature_wait_deltas_ct,[]);
});

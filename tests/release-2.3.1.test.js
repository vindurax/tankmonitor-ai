'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { prepared, makeEnv, series, iso } = require('./harness');
const step = 900000, gap = 300000;
const fail = r => ({...r, provider:'', status:'tankpuls:HTTP_503', open:0, prices:{}, p10:null});

function scenario() {
  const e = makeEnv(true);
  const x = series(e, 6, 9, null, {fuel:'e5'});
  const {rows, live, c, now, delivery} = x;
  const last = rows.at(-2);
  rows[rows.length-1] = fail(rows.at(-1));
  for (const s of live) Object.assign(s, {seen:last.ms, price:last.prices[s.id], hours_checked:last.ms});
  const build = (due=delivery, members=live, ctl={}) => e.ctx.build_(c, rows, [], now, due,
    {generation:1,fail:{},...ctl}, [], [], members.values());
  return {...x,e,last,build};
}

test('NO_FEED: last real observation supports a limited plan, never a new current price or outcome', () => {
  const {build, e, last, rows, now, delivery, c} = scenario();
  rows.forEach(r=>{ if(r.provider) r.provider='tankerkoenig'; });
  const {state:s,forecast:f} = build();
  assert.equal(s.provider.active,null);
  assert.deepEqual({...s.provider.observation}, {source:'tankerkoenig',at:iso(last.ms),age_seconds:900});
  assert.equal(s.quality.grade,'LIMITED');
  assert.equal(s.decision.action,'OPTIONAL_TANKEN');
  assert.ok(s.decision.pick);
  assert.ok(s.quality.flags.includes('LAST_OBSERVATION') && s.quality.flags.includes('NO_FEED'));
  assert.ok(!s.quality.flags.includes('STATION_COUNT_DROP'));
  assert.equal(s.stats.open,6);
  assert.equal(s.quality.coverage24_pct,99);
  assert.equal(s.quality.price_coverage24_pct,98);
  assert.equal(s.last_ok,s.last_fetch);
  assert.equal(s.last_fetch,iso(last.ms));
  assert.equal(s.valid_until,iso(last.ms + 3*step));
  assert.equal(s.revision,'1-'+now);
  assert.equal(f.received,last.ms);
  assert.equal(f.available,now);
  assert.equal(f.revision,s.revision);
  assert.equal(f.primary.pick,s.decision.pick);
  assert.ok(f.eligible[0].length);
  assert.equal(s.station_plan.current.length+s.station_plan.unverified.length,0);
  assert.equal(e.ctx.opportunity_(s,rows,now,{},c),null);
  assert.ok(!e.ctx.indexOutcomes_(rows).get(last.day).has(rows.at(-1).slot));
  const reply=[f.revision,'chatgpt',f.primary.pick,'same'];
  assert.equal(e.ctx.feedbackValid_(reply,f,[],delivery),true);
  assert.equal(e.ctx.feedbackValid_(reply,f,[],delivery+step+1),false);
  assert.equal(e.ctx.latestIssues_([f],delivery).length,1);
});

test('second miss ages the same observation, strictly under 45 min including delivery', () => {
  const {build,last,rows,live,now,delivery} = scenario();
  const prior=rows.at(-3);
  rows[rows.length-2]=fail(last);
  live.forEach(s=>{s.seen=prior.ms;s.price=prior.prices[s.id];});
  const s=build(delivery-1).state;
  assert.equal(s.provider.observation.age_seconds,1800);
  assert.equal(s.valid_until,iso(delivery));
  assert.equal(s.quality.grade,'LIMITED');
  assert.equal(s.quality.coverage24_pct,98);
  for (const t of [delivery,delivery+1,now+3*step]) {
    const stale=build(t).state;
    assert.equal(stale.quality.grade,'INSUFFICIENT');
    assert.ok(stale.quality.flags.includes('STALE'));
    assert.equal(stale.provider.observation,undefined);
    assert.equal(stale.decision.pick,null);
  }
});

test('closed, THIN and excluded prices cannot be bypassed via an older OK feed', () => {
  for (const count of [0,2]) {
    const {last,build} = scenario();
    Object.assign(last,{status:'THIN',open:count,prices:Object.fromEntries(Object.entries(last.prices).slice(0,count))});
    const s=build().state;
    assert.equal(s.decision.pick,null);
    assert.equal(s.provider.observation,undefined);
    assert.equal(s.last_fetch,iso(last.ms));
    assert.notEqual(s.last_fetch,s.last_ok);
  }
  const {c,live,build}=scenario();
  c.excluded_station_ids=live.slice(2).map(s=>s.id);
  assert.equal(build().state.decision.pick,null);
});

test('no mixing older stations, mismatched prices, unseen or imported measurements', () => {
  const {build,live,rows,now,delivery}=scenario();
  live[0].seen-=step;
  live[1].price++;
  live[2].seen=now+1;
  live[3].seen=null;
  rows.push({...rows.at(-2),ms:now-1,imported:true,available:now});
  rows.push({...rows.at(-2),ms:now,available:now+1});
  assert.equal(build().state.decision.pick,null);
  assert.equal(build(delivery,[]).state.provider.observation,undefined);
  assert.equal(build().state.last_fetch,iso(now-step));
});

test('prior measured drop remains a veto without blaming a failed request', () => {
  const {last,build,rows,live,e,c,now} = scenario();
  last.open=3;
  last.prices=Object.fromEntries(Object.entries(last.prices).slice(0,3));
  const normal=e.ctx.build_(c,rows.slice(0,-1),live.slice(0,3),now,now,{fail:{}},[],[]).state;
  assert.ok(normal.quality.flags.includes('STATION_COUNT_DROP'));
  const s=build().state;
  assert.ok(s.quality.flags.includes('PRIOR_COUNT_DROP'));
  assert.ok(!s.quality.flags.includes('STATION_COUNT_DROP'));
  assert.equal(s.decision.pick,null);
});

test('source isolation, region conflict and insufficient coverage still gate reuse', () => {
  const {build,now,live,rows}=scenario();
  assert.equal(build(now,live,{mismatch:now-step}).state.decision.pick,null);
  assert.equal(build(now,live,{regionConflict:true}).state.decision.pick,null);
  const s=build(now,live,{mismatch:now-2*86400000}).state;
  assert.ok(s.quality.flags.includes('SOURCE_SEPARATED') && s.decision.pick);
  rows.splice(-45,25);
  assert.equal(build().state.decision.pick,null);
});

function reserve() {
  const e=prepared();
  e.set('allow_tk',true);
  e.f.props.TANKERKOENIG_KEY='dummy';
  e.f.status=403;
  e.tick(0);
  return e;
}
function collision(e,remaining=457) {
  e.f.now+=step;
  const ctl=e.ctl();
  ctl.tk_last=e.f.now-gap+remaining;
  e.sheet('Control').getRange('A2').setValue(JSON.stringify(ctl));
  e.tick(0);
}

test('actual request time after setup or slow primary can already satisfy spacing', () => {
  const e=prepared();
  e.f.props.TANKERKOENIG_KEY='dummy';
  e.f.status=403;
  e.f.latency=500;
  const ctl={fail:{},tk_last:e.f.now-gap+457};
  const data=e.ctx.providerData_(e.config({allow_tk:true}),e.ctx.properties_(),ctl,e.f.now,new Map());
  assert.equal(data.name,'tankerkoenig');
  assert.equal(e.f.requests.length,2);
  assert.equal(ctl.tk_last,e.f.now-500);
});

test('late detail is deferred in auto and preferred TK mode, early detail still runs', () => {
  for (const provider of ['auto','tankerkoenig']) {
    const e=reserve();
    e.set('provider',provider);
    e.tick(5);
    assert.match(e.f.requests.at(-1).url,/detail.php/);
    const count=e.f.requests.length;
    e.tick(5);
    e.tick(4);
    assert.equal(e.f.requests.length,count);
    e.tick(1);
    assert.equal(e.f.requests.length,count+1);
    assert.match(e.f.requests.at(-1).url,/list.php/);
    assert.equal(e.state().provider.active,'tankerkoenig');
  }
});

test('blocked by 457 ms: log skip and retry once without a new provider failure or duplicate coverage', () => {
  const e=reserve(), before=e.ctl().fail, count=e.f.requests.length;
  collision(e);
  const s=e.state(), tab=e.sheet('Snapshots');
  assert.equal(s.provider.active,null);
  assert.deepEqual(s.provider.errors,['tankpuls:BACKOFF_HTTP_403','tankerkoenig:TK_SPACING']);
  assert.equal(tab.rows.at(-1)[5],'tankerkoenig:TK_SPACING');
  assert.equal(tab.rows.at(-1)[9],'[]');
  assert.deepEqual(e.ctl().fail,before);
  assert.equal(s.provider.observation.source,'tankerkoenig');
  assert.equal(s.quality.coverage24_pct,1);
  assert.match(e.sheet('Dashboard').rows[7][1],/Tankerkönig.*15 Min/);
  e.tick(0);
  assert.equal(e.f.requests.length,count);
  e.tick(5);
  assert.equal(e.f.requests.length,count+1);
  assert.match(e.f.requests.at(-1).url,/list.php/);
  assert.equal(e.state().provider.active,'tankerkoenig');
  assert.equal(e.state().provider.observation,undefined);
  assert.equal(e.state().quality.coverage24_pct,2);
  assert.notEqual(e.state().revision,s.revision);
  assert.equal(tab.rows.at(-1)[0],tab.rows.at(-2)[0]);
  assert.equal(tab.rows.at(-1)[1],e.f.now);
  assert.equal(tab.rows.at(-2)[5],'tankerkoenig:TK_SPACING');
  assert.equal(e.f.files[0].value,JSON.stringify(e.state()));
  e.tick(5);
  assert.equal(e.f.requests.length,count+1);
});

test('spacing exception never bypasses consent, key, provider mode or provider backoff', () => {
  for(const mode of ['consent','key','mode','backoff']) {
    const e=reserve();
    collision(e);
    const n=e.f.requests.length;
    if(mode==='consent') e.set('allow_tk',false);
    if(mode==='key') delete e.f.props.TANKERKOENIG_KEY;
    if(mode==='mode') e.set('provider','tankpuls');
    if(mode==='backoff'){
      const ctl=e.ctl();
      ctl.fail.tankerkoenig={code:'HTTP_429',n:1,until:e.f.now+step};
      e.sheet('Control').getRange('A2').setValue(JSON.stringify(ctl));
    }
    e.tick(5);
    assert.equal(e.f.requests.length,n);
  }
});

test('failed retry respects TK cooldown and normal quarter-hour recovery', () => {
  const e=reserve();
  collision(e);
  const n=e.f.requests.length;
  e.f.tk=503;
  e.tick(5);
  assert.equal(e.ctl().fail.tankerkoenig.n,1);
  e.tick(5);
  e.tick(5);
  assert.equal(e.f.requests.length,n+1);
  assert.ok(e.state().provider.errors.includes('tankerkoenig:BACKOFF_HTTP_503'));
  e.f.tk=200;
  e.tick();
  assert.equal(e.state().provider.active,'tankerkoenig');
});

test('retry publication recovery does not repeat HTTP or edit a frozen forecast', () => {
  const e=reserve();
  collision(e);
  const frozen=JSON.stringify(e.sheet('Forecasts').rows);
  e.f.driveError=true;
  assert.throws(()=>e.tick(5),/INTERNAL_ERROR/);
  const count=e.f.requests.length;
  e.f.driveError=false;
  e.tick(5);
  assert.equal(e.f.requests.length,count);
  assert.equal(e.f.files[0].value,e.sheet('State').rows[0][0]);
  assert.equal(JSON.stringify(e.sheet('Forecasts').rows.slice(0,JSON.parse(frozen).length)),frozen);
});

test('HTTP_BUDGET is local and does not create an artificial provider cooldown', () => {
  const e=prepared();
  const ctl={fail:{}};
  const data=e.ctx.providerData_(e.config(),e.ctx.properties_(),ctl,e.f.now-46000,new Map());
  assert.equal(data.name,null);
  assert.deepEqual(Array.from(data.errors),['tankpuls:HTTP_BUDGET']);
  assert.deepEqual(ctl.fail,{});
  assert.equal(e.f.requests.length,0);
});

test('successful alternate feed after TK spacing is final, even in preferred TK mode', () => {
  const e=prepared();
  e.set('provider','tankerkoenig');
  e.set('allow_tk',true);
  e.f.props.TANKERKOENIG_KEY='dummy';
  e.tick(0);
  collision(e);
  assert.equal(e.state().provider.active,'tankpuls');
  assert.deepEqual(e.state().provider.errors,['tankerkoenig:TK_SPACING']);
  assert.equal(e.sheet('Snapshots').rows.at(-1)[5],'OK');
  const n=e.f.requests.length;
  e.tick(5);
  assert.equal(e.f.requests.length,n);
  assert.equal(e.state().provider.active,'tankpuls');
});

test('same-bucket retry only asks the skipped provider, even if primary cooldown just expired', () => {
  const e=reserve();
  const ctl=e.ctl();
  ctl.fail.tankpuls.until=e.f.now+step+1000;
  e.sheet('Control').getRange('A2').setValue(JSON.stringify(ctl));
  e.f.status=200;
  collision(e);
  e.tick(5);
  assert.equal(e.state().provider.active,'tankerkoenig');
  assert.match(e.f.requests.at(-1).url,/list.php/);
  e.tick(10);
  assert.equal(e.state().provider.active,'tankpuls');
});

test('collector with profiles: carried plan and Drive recover to a fresh feed in the same slot', () => {
  const e=prepared(), g=e.ctx;
  e.set('fuel','e5');
  e.set('allow_tk',true);
  e.f.props.TANKERKOENIG_KEY='dummy';
  const {rows}=series(e,6,8,()=>1749,{fuel:'e5'});
  const snapshots=e.sheet('Snapshots').rows;
  for (const r of rows.slice(0,-1)) snapshots.push([r.bucket,r.ms,r.day,r.slot,r.provider,r.status,6,6,r.p10,JSON.stringify(r.prices),1]);
  e.tick(0);
  assert.equal(e.state().quality.grade,'READY');
  e.f.status=403;
  collision(e);
  const old=e.state();
  assert.equal(old.quality.grade,'LIMITED');
  assert.equal(old.provider.active,null);
  assert.equal(old.provider.observation.source,'tankpuls');
  assert.equal(old.decision.action,'OPTIONAL_TANKEN');
  assert.ok(old.decision.pick);
  assert.equal(e.f.files[0].value,JSON.stringify(old));
  assert.equal(e.ctl().fail.tankpuls.n,1);
  assert.equal(snapshots.at(-1)[7],0);
  e.tick(5);
  const fresh=e.state();
  assert.equal(fresh.provider.active,'tankerkoenig');
  assert.equal(fresh.quality.coverage24_pct,100);
  assert.equal(fresh.quality.price_coverage24_pct,100);
  assert.equal(fresh.quality.grade,'READY');
  assert.equal(fresh.last_ok,iso(e.f.now));
  const logs=g.logs_(e.f.books[0],{generation:1});
  assert.equal(logs.find(f=>f.revision===old.revision).received,Date.parse(old.last_fetch));
  assert.equal(g.latestIssues_(logs,e.f.now).at(-1).revision,old.revision);
  assert.equal(e.f.files[0].value,JSON.stringify(fresh));
});

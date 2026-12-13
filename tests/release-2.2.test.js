'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { prepared, makeEnv, series, id } = require('./harness');
const day = 86400000;

function trained(e) {
  return series(e, 6, 8, null, {confirmed_super_plus_ids: id(101)});
}

function decision(e, s, rows) {
  return e.ctx.build_(s.c, rows, s.live, s.now, s.delivery, {fail: {}}, [], []).state;
}

function thin(r, n) {
  const values = Object.entries(r.prices).slice(0, n);
  return {...r, status: 'THIN', prices: Object.fromEntries(values), open: n, p10: values[0]?.[1] ?? null};
}

for (const n of [0, 2]) test('23–06 with ' + n + ' usable prices preserves daytime READY and waiting', () => {
  const e = makeEnv(), s = trained(e);
  const rows = s.rows.map(r => r.slot < 360 || r.slot >= 1380 ? thin(r, n) : r);
  const state = decision(e, s, rows);
  assert.equal(state.quality.grade, 'READY');
  assert.equal(state.quality.coverage24_pct, 100);
  assert.equal(state.quality.price_coverage24_pct, 100);
  assert.equal(state.decision.action, 'ABWARTEN');
});

test('missing night calls reduce fetch coverage only, duplicate buckets and imports cannot fill gaps', () => {
  const e = makeEnv(), s = trained(e);
  for (const [missing, grade] of [[14,'READY'],[15,'LIMITED'],[19,'LIMITED'],[20,'INSUFFICIENT']]) {
    const rows = s.rows.map(r => r.ms > s.now - day && r.slot < missing * 15 ?
      {...thin(r,0), provider:'', status:'HTTP_503'} : r);
    rows.push(rows.at(-1), {...s.rows.find(r => r.ms > s.now - day && r.slot === 0), imported:true});
    const state = decision(e,s,rows);
    assert.equal(state.quality.grade, grade);
    assert.equal(state.quality.coverage24_pct, Math.round(100*(96-missing)/96));
    assert.equal(state.quality.price_coverage24_pct, 100);
    assert.equal(state.quality.flags.includes('LOW_COVERAGE'), missing > 14);
    if (missing > 14) assert.notEqual(state.decision.action,'ABWARTEN');
  }
});

test('in-window price density gates independently at 85% and 80% even with perfect fetches', () => {
  const e = makeEnv(), s = trained(e);
  for (const [missing,grade] of [[9,'READY'],[10,'LIMITED'],[12,'LIMITED'],[13,'INSUFFICIENT']]) {
    const rows = s.rows.map(r => r.ms > s.now-day && r.slot >= 420 && r.slot < 420+missing*15 ? thin(r,2) : r);
    const state = decision(e,s,rows);
    assert.equal(state.quality.grade,grade);
    assert.equal(state.quality.coverage24_pct,100);
    assert.equal(state.quality.price_coverage24_pct,Math.round(100*(60-missing)/60));
    assert.equal(state.quality.flags.includes('LOW_PRICE_DENSITY'),missing>9);
    if (missing>12) assert.equal(state.decision.pick,null);
  }
});

test('rolling UTC window counts actual Berlin slots on both DST switches', () => {
  const e = makeEnv();
  for (const [date,total] of [['2026-03-29',64],['2026-10-25',56]]) {
    e.f.now=Date.parse(date+'T12:00Z');
    const s=series(e,3,1);
    const rows=s.rows.slice(-96);
    assert.equal(rows.filter(r=>r.slot>=420 && r.slot<1320).length,total);
    const coverage=e.ctx.coverage_(rows.slice(0,-1),s.c,s.now);
    assert.equal(coverage.prices,100*(total-1)/total);
  }
});

test('all closed 22–06 is successful, no fallback, no backoff, next poll at 06:00', () => {
  const e=prepared();
  e.f.props.TANKERKOENIG_KEY='dummy';
  e.set('allow_tk',true);
  e.f.now=Date.parse('2026-12-10T21:00Z');
  e.f.mutate=()=>({status:'closed', priceCents:null});
  for (let i=0;i<32;i++) {
    e.tick(i ? 15 : 0);
    const s=e.state();
    assert.equal(s.provider.active,'tankpuls');
    assert.deepEqual(s.provider.backoff,{});
    assert.equal(s.stats.open,0);
    assert.equal(s.last_ok,null);
    assert.equal(s.last_fetch,new Date(e.f.now).toISOString());
    assert.equal(s.decision.pick,null);
  }
  e.f.mutate=null;
  e.tick();
  assert.equal(e.f.requests.length,33);
  assert.equal(e.state().last_ok,'2026-12-11T05:00:00.000Z');
  assert.equal(e.state().stats.open,6);
});

test('Tankerkönig closures are valid too, reset expired failure and suppress fallback', () => {
  const e=prepared();
  e.set('provider','tankerkoenig');
  e.set('allow_tk',true);
  e.f.props.TANKERKOENIG_KEY='dummy';
  e.f.tk=503;
  e.tick(0);
  assert.ok(e.ctl().fail.tankerkoenig);
  e.f.tk=200;
  e.f.mutate=()=>({status:'closed'});
  e.tick();
  assert.equal(e.f.requests.length,3);
  assert.equal(e.state().provider.active,'tankerkoenig');
  assert.equal(e.ctl().fail.tankerkoenig,undefined);
});

test('missing prices, malformed feeds and rejected open prices still trigger backoff', () => {
  for (const status of ['open','no_prices','unexpected']) {
    const e=prepared();
    e.f.mutate=()=>({status,priceCents:null});
    e.tick(0);
    assert.equal(e.state().provider.active,null);
    assert.equal(e.ctl().fail.tankpuls.until,e.f.now+900000);
    e.tick();
    assert.equal(e.ctl().fail.tankpuls.until,e.f.now+1800000);
  }
});

test('mixed TP feed drops unknown status and both duplicate external IDs, independent of order', () => {
  const e=prepared();
  e.f.mutate=i=>i<2 ? {externalId:id(101)} : i===2 ? {status:'new_status'} : {};
  e.tick(0);
  assert.equal(e.state().stats.open,3);
  assert.deepEqual(e.state().provider.errors,['tankpuls:PARTIAL_FEED']);
  assert.deepEqual(e.ctl().fail,{});
  assert.deepEqual(e.ctl().keys,[id(104),id(105),id(106)]);
  const items=e.stations().reverse();
  items.push({...items[0],externalId:id(901)});
  const parsed=e.ctx.tpParse_({count:items.length,items});
  assert.deepEqual(Array.from(parsed,s=>s.id),[id(105),id(104)]);
});

test('ambiguous alias after canonicalization is isolated before writing snapshots', () => {
  const e=prepared();
  e.tick(0);
  e.f.mutate=i=>i===0 ? {externalId:null} : i===1 ? {externalId:id(101)} : {};
  e.tick();
  assert.equal(e.state().stats.open,4);
  assert.equal(e.state().provider.errors[0],'tankpuls:PARTIAL_FEED');
  assert.ok(!e.sheet('Snapshots').rows.at(-1)[9].includes('tp:'));
});

test('TK mixed duplicates and malformed rows leave a valid subset, broken envelope rejected', () => {
  const g=makeEnv().ctx;
  const row=i=>({id:id(i),isOpen:true,price:1.75});
  const stations=[row(1),null,row(2),{...row(3),isOpen:'yes'},row(1)];
  assert.deepEqual(Array.from(g.tkParse_({ok:true,stations}),s=>s.id),[id(2)]);
  assert.throws(()=>g.tkParse_({ok:true,stations:[null]}),/TK_SCHEMA/);
  assert.throws(()=>g.tpParse_({items:[],count:1}),/TP_SCHEMA_OR_TRUNCATED/);
});

test('unresolved overrides survive new TP hours, retry after one day, clear only on valid detail', () => {
  const e=prepared(), g=e.ctx;
  e.f.props.TANKERKOENIG_KEY='dummy';
  const c=e.config({allow_tk:true}), ctl={fail:{}}, m=new Map();
  const live=()=>g.tpParse_({items:e.stations().slice(0,1),count:1});
  const refresh=()=>g.refreshDetail_(m,c,g.properties_(),ctl,e.f.now);
  const s=()=>m.get(id(101));
  g.updateStations_(m,live(),e.f.now);
  s().hours_checked=null;
  e.f.detail={overrides:['unreadable']};
  refresh();
  assert.equal(s().special_unknown,true);
  e.f.now+=day-1;
  g.updateStations_(m,live(),e.f.now);
  assert.equal(g.detailDue_(m,e.f.now),undefined);
  e.f.now++;
  g.updateStations_(m,live(),e.f.now);
  assert.equal(g.detailDue_(m,e.f.now).id,s().id);
  e.f.tk=503;
  refresh();
  assert.equal(s().special_unknown,true);
  assert.equal(g.usableHours_(s(),'2026-12-11',900,975,e.f.now,c),null);
  e.f.now+=day;
  g.updateStations_(m,live(),e.f.now);
  e.f.tk=200;
  e.f.detail={overrides:[]};
  refresh();
  assert.equal(s().special_unknown,false);
  assert.equal(s().detail_error,undefined);
  assert.equal(g.usableHours_(s(),'2026-12-12',900,975,e.f.now,c),1440);
});

function legacy(e) {
  const c=e.ctx.config_(e.f.books[0]);
  const signature=JSON.stringify(['2.1.0',c.lat,c.lng,c.area,c.region,c.radius_km,c.fuel,
    c.tank_from,c.tank_to,c.excluded_station_ids,c.unavailable_98_ids,c.confirmed_super_plus_ids,c.extra_closed_dates]);
  const ctl=e.ctl();
  delete ctl.distancesRedacted;
  delete ctl.regionKey;
  e.f.props.TM_CONTEXT=JSON.stringify({generation:ctl.generation,signature});
  e.sheet('Control').rows[1][0]=JSON.stringify(ctl);
  const state=e.state();
  state.model='2.1.0';
  delete state.quality.price_coverage24_pct;
  for (const v of Object.values(state.station_plan.directory)) v.distance_m=1234;
  e.f.files[0].value=e.sheet('State').rows[0][0]=JSON.stringify(state);
}

test('migrate a 2.1 signature with packed 7-day data, keep dictionary, logs, import and READY', () => {
  const e=prepared(), s=trained(e), ctl={};
  e.ctx.context_(e.f.books[0],s.c,e.ctx.properties_());
  const sh=e.sheet('Snapshots');
  for (const r of s.rows.slice(0,-1)) {
    const row=[r.bucket,r.ms,r.day,r.slot,r.provider,'OK',6,6,r.p10,JSON.stringify(r.prices),1];
    e.ctx.packSnapshot_(row,ctl);
    sh.rows.push(row);
  }
  e.sheet('Control').rows.push([JSON.stringify({generation:1,fail:{},keys:ctl.keys})]);
  e.f.mutate=i=>({priceCents:1799+3*i});
  e.tick(0);
  assert.equal(e.state().quality.grade,'READY');
  assert.equal(e.state().decision.reason,'VERIFY_98');
  e.ctx.startHistory();
  e.tick(5);
  legacy(e);
  const past=sh.rows[1].slice(), log=e.sheet('Forecasts').rows[1].slice();
  const imported=e.sheet('History').rows[1].slice();
  e.set('confirmed_super_plus_ids',id(101));
  e.ctx.setup();
  e.tick(10);
  assert.equal(e.ctl().generation,1);
  assert.deepEqual(e.ctl().keys,Array.from(ctl.keys));
  assert.deepEqual(sh.rows[1],past);
  assert.deepEqual(e.sheet('Forecasts').rows[1],log);
  assert.deepEqual(e.sheet('History').rows[1],imported);
  assert.equal(e.state().quality.days,7);
  assert.equal(e.state().quality.grade,'READY');
  assert.equal(e.state().quality.coverage24_pct,100);
  assert.equal(e.state().station_plan.directory.s1.roz98,'confirmed');
  assert.equal(e.f.files.length,1);
  assert.ok(!e.f.props.TM_CONTEXT.includes('2.1.0'));
});

test('legacy migration clears only NO_OPEN_PRICES, keeping HTTP backoff and revision on same-bucket retry', () => {
  const e=prepared();
  e.tick(0);
  legacy(e);
  const ctl=e.ctl(), until=e.f.now+day;
  ctl.fail={tankpuls:{code:'NO_OPEN_PRICES',until,n:4},tankerkoenig:{code:'HTTP_429',until,n:2}};
  e.sheet('Control').rows[1][0]=JSON.stringify(ctl);
  e.tick(5);
  assert.equal(e.f.requests.length,1);
  assert.equal(e.ctl().fail.tankpuls,undefined);
  assert.equal(e.ctl().fail.tankerkoenig.until,until);
  assert.equal(e.state().revision,ctl.sheetRev);
  assert.doesNotMatch(e.f.files[0].value,/distance_m/);
  assert.equal(e.f.files[0].value,e.sheet('State').rows[0][0]);
});

test('configuration and app releases preserve generation, actual data boundaries isolate prices', () => {
  const e=prepared();
  e.tick(0);
  const old=e.f.props.TM_CONTEXT;
  e.run("TM.version='2.2.1'");
  e.set('extra_closed_dates','2026-12-11');
  e.set('tank_from',6);
  e.set('tank_to',21);
  e.set('task_times','08:00,14:00');
  e.set('offset_eur',0.10);
  e.set('confirmed_super_plus_ids',id(102));
  e.set('unavailable_98_ids',id(103));
  e.set('excluded_station_ids',id(101));
  e.f.props.TM_STATE='BB';
  e.f.props.TM_NUTS3='DE300';
  e.tick();
  assert.equal(e.f.props.TM_CONTEXT,old);
  assert.equal(e.state().stats.open,4);
  assert.equal(e.state().station_plan.directory.s1.id,id(102));
  assert.ok(e.state().special_dates.includes('2026-12-11'));
  assert.equal(e.state().regional.code,'DE300');
  e.f.props.TM_NUTS3='DE401';
  e.tick();
  assert.equal(e.state().regional.code,'DE401');
  assert.equal(e.ctl().generation,1);
  for (const set of [()=>e.set('radius_km',7),()=>e.f.props.TM_LNG='13.375',
    ()=>e.f.props.TM_LAT='52.52',()=>e.set('fuel','e5'),()=>e.run('TM.dataFormat++')]) {
    const prev=e.ctl().generation;
    set();
    e.tick();
    assert.equal(e.ctl().generation,prev+1);
    assert.equal(e.state().quality.coverage24_pct,1);
  }
});

test('a different radius on first 2.1.0 upgrade cannot adopt old measurements', () => {
  const e=prepared();
  e.tick(0);
  legacy(e);
  e.set('radius_km',10);
  e.tick();
  assert.equal(e.ctl().generation,2);
  assert.equal(e.state().quality.coverage24_pct,1);
});

test('current exclusions apply to past model inputs while original prices remain for frozen outcomes', () => {
  const e=prepared();
  e.set('excluded_station_ids','tp:'+id(1));
  e.set('unavailable_98_ids',id(102));
  e.tick(0);
  assert.equal(e.state().stats.open,4);
  const m=e.ctx.readStations_(e.sheet('Stations')), c=e.config({excluded_station_ids:'tp:'+id(1),unavailable_98_ids:id(102)});
  const raw=e.ctx.records_(e.sheet('Snapshots').rows.slice(1),e.ctl().keys);
  const filtered=e.ctx.modelRows_(raw,c,m.values());
  assert.equal(filtered[0].prices[id(101)],undefined);
  assert.equal(filtered[0].prices[id(102)],undefined);
  assert.equal(filtered[0].p10,1772);
  assert.equal(e.ctx.indexOutcomes_(raw).get(raw[0].day).get(raw[0].slot)[id(101)],1749);
  e.set('excluded_station_ids','');
  e.set('unavailable_98_ids','');
  e.tick();
  assert.equal(e.state().stats.open,6);
  assert.equal(e.ctl().generation,1);
});

test('80-station limit keeps a distant newly confirmed station without a new generation', () => {
  const e=prepared();
  e.f.count=81;
  e.tick(0);
  e.set('confirmed_super_plus_ids',id(181));
  e.tick();
  assert.equal(e.ctl().generation,1);
  assert.equal(e.state().stats.open,80);
  assert.equal(e.state().station_plan.directory.s1.id,id(181));
  assert.ok(e.state().quality.flags.includes('NEAREST_ONLY'));
});

test('private State and Drive omit distances, optional classes use fixed broad bins and can be revoked', () => {
  const e=prepared();
  e.f.mutate=i=>({distanceM:4999+i});
  e.tick(0);
  assert.doesNotMatch(e.f.files[0].value,/distance|4999/);
  assert.equal(JSON.parse(e.sheet('Stations').rows[1][5]).distance_m,4999);
  e.f.props.TM_DISTANCE_CLASSES='true';
  e.tick();
  const d=e.state().station_plan.directory;
  assert.equal(d.s1.distance_class,'lt_5_km');
  assert.equal(d.s2.distance_class,'ge_5_km');
  assert.equal(e.ctx.distanceClass_(null),null);
  assert.equal(e.ctx.distanceClass_(-1),null);
  assert.doesNotMatch(e.f.files[0].value,/distance_m|4999/);
  assert.equal(e.f.files[0].value,e.sheet('State').rows[0][0]);
  delete e.f.props.TM_DISTANCE_CLASSES;
  e.tick(5);
  assert.doesNotMatch(e.f.files[0].value,/distance/);
  assert.equal(e.f.files[0].value,e.sheet('State').rows[0][0]);
});

test('explicit re-export of old State redacts even without a new measurement', () => {
  const e=prepared();
  e.tick(0);
  legacy(e);
  e.ctx.exportStateNow();
  assert.doesNotMatch(e.f.files[0].value,/distance_m/);
  assert.equal(e.f.files[0].value,e.sheet('State').rows[0][0]);
  assert.equal(e.f.requests.length,1);
});

test('Config setup protects all text cells and accepts one or several ISO dates', () => {
  const e=prepared(), cfg=e.sheet('Config');
  for (const row of [8,9,18]) assert.equal(cfg.formats.get(row+',2'),'@');
  cfg.enter(18,2,'2026-12-24');
  assert.equal(cfg.rows[17][1],'2026-12-24');
  e.tick(0);
  e.set('extra_closed_dates','2026-12-24, 2026-12-31');
  assert.deepEqual(Array.from(e.ctx.config_(e.f.books[0]).extra_closed_dates),['2026-12-24','2026-12-31']);
  assert.throws(()=>e.config({extra_closed_dates:'2026-02-29'}),/CONFIG_LIST/);
  assert.throws(()=>e.config({extra_closed_dates:new Date(NaN)}),/CONFIG_LIST/);
});

test('legacy Sheets Date is read as Berlin day before and after repeated setup, winter and summer', () => {
  for (const date of ['2026-12-24','2026-07-14']) {
    const e=prepared(), cfg=e.sheet('Config');
    cfg.formats.delete('18,2');
    cfg.enter(18,2,date);
    assert.ok(cfg.rows[17][1] instanceof Date);
    assert.notEqual(cfg.rows[17][1].toISOString().slice(0,10),date);
    e.tick(0);
    assert.equal(e.ctx.config_(e.f.books[0]).extra_closed_dates[0],date);
    e.ctx.setup();
    e.ctx.setup();
    assert.equal(cfg.rows[17][1],date);
    assert.equal(cfg.formats.get('18,2'),'@');
  }
});

'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {prepared,makeEnv,series}=require('./harness');
const {synthetic,origins,predict,compare}=require('../scripts/compare');
const e=makeEnv(true), g=e.ctx;
const next='2026-11-10';
function days(shape=()=>0,level=()=>0,n=8){
  return Array.from({length:n},(_,i)=>{
    const day=g.addDay_('2026-11-02',i),slots=new Map();
    for(let k=0;k<60;k++){
      const p=1700+level(i)+shape(i,k);
      slots.set(420+k*15,{prices:{a:p,b:p+6,c:p+9,d:p+12},p10:p,open:4,provider:'tankpuls',status:'OK',day,slot:420+k*15});
    }
    return {day,slots,level:g.med_([...slots.values()].map(s=>s.p10))};
  });
}
const adaptation=ds=>g.adaptive_(ds,'2026-11-08',next);
const step=(i,k)=>i>=4&&k<20?30:0;
for(const [what,level] of Object.entries({shift:i=>i>=4?90:0,rise:i=>i*4,fall:i=>-i*4})){
  test('matched profiles ignore level '+what,()=>{
    const a=days((i,k)=>k<20?-35:5,level);
    assert.equal(adaptation(a).signal.status,'NORMAL');
    if(what!=='shift')assert.equal(g.trend_(a),level(1));
  });
}
for(const [what,fn] of Object.entries({
  isolated:(i,k)=>i===7&&k<20?50:0,
  unrelated:(i,k)=>i===6&&k<20||i===7&&k>=40?45:0,
  opposing:(i,k)=>i>=4&&k<20?i%2?40:-40:0,
  weekends:(i,k)=>(i===5||i===6)&&k<20?-50:0,
  reverted:(i,k)=>i===7?0:step(i,k)
})) test('no persistent reset for '+what,()=>{
  const a=adaptation(days(fn));
  assert.equal(a.signal.status,'NORMAL');
  assert.equal(a.train.length,7);
  assert.equal(a.since,null);
});
test('persistent change has two stages and never erases training or diagnostics',()=>{
  const ds=days(step);
  assert.equal(g.adaptive_(ds.slice(0,7),null,'2026-11-09').signal.status,'SUSPECT');
  const a=adaptation(ds);
  assert.equal(a.signal.status,'CONFIRMED');
  assert.equal(a.signal.aligned,20);
  assert.equal(a.reset,false);
  assert.equal(a.train.length,7);
  assert.equal(g.diagnostic_(ds).days,4);
});
test('gradual change on the same slots detected once consistently large',()=>{
  const a=days((i,k)=>k<20?i*6:0);
  assert.equal(adaptation(a).signal.status,'CONFIRMED');
  assert.equal(adaptation(days((i,k)=>k<20?i:0)).signal.status,'NORMAL');
});
test('population and provider changes are not price evidence',()=>{
  const ds=days(step);
  for(const s of ds[6].slots.values())s.prices={x:1700,y:1700,z:1700};
  assert.equal(adaptation(ds).signal.status,'POPULATION');
  for(const s of ds[7].slots.values())s.imported=true;
  assert.equal(adaptation(ds).signal.status,'SOURCE');
  const other=days(step);
  other[7].slots.get(420).provider='tankerkoenig';
  assert.equal(adaptation(other).signal.status,'SOURCE');
});
test('single station outage retains matched evidence and isolated missing slots',()=>{
  const ds=days(step);
  for(const s of ds[6].slots.values())delete s.prices.a;
  ds[7].slots.delete(420);
  assert.equal(adaptation(ds).signal.matched,59);
  assert.equal(adaptation(ds).signal.status,'CONFIRMED');
  assert.equal(g.shapeSignal_(ds.filter((_,i)=>i!==3),3).status,'GAP');
  assert.equal(adaptation(ds.slice(-3)).signal.status,'SHORT');
});
test('Christmas, New Year and weekends stay in the price sample only for neutral models',()=>{
  const ds=g.stationDays_(days((i,k)=>k<20&&i%7>=5?60:0,undefined,21)).get('a');
  ds.forEach((v,i)=>v.day=g.addDay_('2026-12-14',i));
  const neutral=g.profile_(ds,'2027-01-09','BE');
  const split=g.profile_(ds,'2027-01-09','BE',{calendar:true});
  assert.equal(neutral.days,21);
  assert.equal(neutral.effects.get(420).mid,0);
  assert.equal(split.effects.get(420).mid,60);
  assert.ok(g.profile_(ds,next,'BE',{noSpecial:true}).days<21);
  assert.equal(g.profile_(ds.slice(0,7),next,'BE').day_specific,false);
});
test('weighted quantiles: endpoints, interpolation, Kish N and uniform type 7',()=>{
  const p=[[20,3],[10,1],[30,2]];
  assert.equal(g.weightedQ_(p,0),10);
  assert.equal(g.weightedQ_(p,.5),21);
  assert.equal(g.weightedQ_(p,1),30);
  assert.equal(g.effectiveN_(p),36/14);
  for(const q of [.25,.5,.75,.9])assert.equal(g.weightedQ_(p.map(([v])=>[v,1]),q),g.q_([20,10,30],q));
  assert.throws(()=>g.weightedQ_([[10,0]],.5),/BAD_WEIGHTS/);
});
test('7–42 day windows use the current level and never fall back more than two days',()=>{
  const ds=g.stationDays_(days(undefined,undefined,42)).get('a');
  const day=g.addDay_(ds.at(-1).day,1);
  const recent=[{ms:7000000,prices:{a:1980},slot:420,day}];
  for(const n of [7,14,21,28,42]){
    const m=g.modelFor_(ds,recent,{id:'a'},day,'BE',{days:n});
    assert.equal(m.shape(day).effects.get(420).n,n);
    assert.equal(m.level,1980);
    assert.equal(m.recent,true);
    assert.equal(g.modelFor_(ds,[],{id:'a'},g.addDay_(day,2),'BE',{days:n}),null);
  }
  assert.equal(g.modelFor_(ds.slice(-3),recent,{id:'a'},day,'BE',{days:28}),null);
});
test('no smuggling late reconstructions into target diagnostic',()=>{
  const ds=days();
  for(const d of ds.slice(0,4))for(const r of d.slots.values()){r.available=g.timeOn_(next,0);r.imported=true;}
  assert.equal(g.diagnostic_(ds).n,0);
  assert.equal(g.indexOutcomes_(ds.flatMap(d=>[...d.slots.values()])).size,4);
});
test('incomplete hours, unverified stations and opportunities outside frozen bounds cannot win',()=>{
  const f={day:next,meta:[['a',true],['b',true],['c',false]],eligible:[[[0,420,420],[1,420,420],[2,420,420]]]};
  const slots=new Map([420,435,450,465,480,495,510,525].map(t=>[t,{a:t>465?1450:1710,b:t===420?1400:1700,c:1550}]));
  const outcomes=new Map([[next,slots]]);
  assert.equal(g.frontier_(f,outcomes,true).best,1700);
  assert.equal(g.frontier_(f,outcomes,false).best,1550);
  delete slots.get(435).b;
  assert.equal(g.frontier_(f,outcomes,true).best,1710);
  assert.equal(g.realized_(slots,'b',420),null);
});
test('regret, euros, directional errors and conditional denominators',()=>{
  const f={day:next,meta:[['a',true],['b',true]],eligible:Array.from({length:2},()=>[[0,420,420],[1,420,420]])};
  const slots=(a,b)=>new Map([420,435,450,465].map(t=>[t,{a,b}]));
  const o=new Map([[next,slots(1710,1700)],[g.addDay_(next,1),slots(1750,1700)]]);
  const check=(pick,action)=>g.economicCase_(f,{pick,action,picks:{D0A:[0,420,1710],D1A:[0,420,1710]}},o,g.frontier_(f,o,true),'2026-11-12');
  const today=check('D0A','TANKEN'),wait=check('D1A','ABWARTEN');
  assert.equal(today.wrong_today,true);
  assert.equal(wait.wrong_wait,true);
  const s=g.decisionStats_([today,{...today,actual:null}]);
  assert.deepEqual([...s.euro],[.3,.5,.6]);
  assert.equal(s.station_hit_pct,0);
  assert.equal(s.time_hit_pct,100);
  assert.equal(s.missing,1);
  assert.equal(s.regret_ct,1);
  assert.equal(s.p95_ct,1);
});
for (const previous of ['2.3.1','2.4.0']) test('upgrading control from '+previous+' keeps observations and invalidates derived caches',()=>{
  const a=prepared();a.tick(0);
  const ctl=a.ctl(), stored=a.sheet('Control').rows[1], raw=JSON.stringify(a.sheet('Snapshots').rows);
  Object.assign(ctl,{profile_since:next,shadow_since:next,review:{legacy:true},policyVersion:previous});
  stored[0]=JSON.stringify(ctl);
  a.tick();
  assert.equal(a.ctl().policyVersion,require('../package.json').version);
  assert.equal(a.ctl().profile_since,null);
  assert.equal(a.ctl().review.legacy,undefined);
  assert.equal(a.ctl().generation,ctl.generation);
  assert.deepEqual(a.ctl().keys,ctl.keys);
  assert.equal(JSON.stringify(a.sheet('Snapshots').rows.slice(0,2)),raw);
});
test('primary, frozen contenders, next near-optimum and current price use the same station index',()=>{
  const {rows,c,now,live,delivery}=series(e,4,9,(d,t,j)=>1700+j*8+(t>=1140?0:4),{fuel:'e5'});
  const {state:s,forecast:f}=g.build_(c,rows,live,now,delivery,{generation:1,fail:{}},[],[]);
  const o=g.flatten_(s.station_plan).find(x=>x.key===s.decision.next);
  assert.equal(o.window[0],'15:30');
  assert.equal(s.decision.vs_now_ct,.4);
  assert.equal(s.decision.next_vs_now_ct,0);
  assert.equal(f.contenders.n28.picks.D0A[0],f.primary.picks.D0A[0]);
  assert.ok(f.contenders.adaptive28 && f.contenders.delayed28);
  assert.equal(f.spot.picks.D0A[1],930);
});
test('weak forecasts preserve verified observations and freeze eligibility during warm-up',()=>{
  const {rows,c,now,live,delivery}=series(e,4,2,null,{fuel:'e5'});
  const {state:s,forecast:f}=g.build_(c,rows,live,now,delivery,{generation:1,fail:{}},[],[]);
  assert.equal(s.quality.grade,'INSUFFICIENT');
  assert.ok(s.station_plan.current[0]?.confirmed);
  assert.equal(s.decision.vs_now_ct,null);
  assert.ok(f.eligible[0].length);
  assert.equal(f.primary.pick,null);
});
test('changing future prices cannot change the prior selection',()=>{
  const data=synthetic(6);
  const replay=()=>predict(origins(data).out.at(-2),'n7',{since:null,errors:[]}).book;
  const before=replay();assert.ok(before.pick);
  const cutoff=data.logs.at(-2).due;
  for(const row of data.rows) if(row[1]>=cutoff)row[9]='{}';
  assert.deepEqual(replay(),before);
});
test('comparison retains missing eligibility as unknown, distinguishes warm-up and maturity',()=>{
  const data=synthetic(6);
  data.logs[0].eligible=[];
  const r=compare(data,false,['n7','spot']);
  assert.equal(r.issues,12);assert.equal(r.eligible,11);
  assert.equal(r.summary.n7.warmup_days,4);
  assert.equal(r.summary.n7.full.n,0);
  assert.equal(r.summary.n7.d0.due,4);
  assert.equal(r.summary.n7.d0.n,3);
  assert.equal(r.summary.n7.d0.missing,1); // day 6 lacks 16:30
  assert.ok(r.summary.n7.availability_pct<r.summary.spot.availability_pct);
});
test('observed hour caches are isolated by information time',()=>{
  const obs=Array.from({length:4},(_,i)=>({provider:'tankpuls',day:next,slot:420+i*15,prices:{a:1700}}));
  const short=g.indexOutcomes_(obs.slice(0,3)),full=g.indexOutcomes_(obs);
  assert.equal(g.realized_(short.get(next),'a',420),null);
  assert.equal(g.realized_(full.get(next),'a',420),1700);
  assert.equal(g.realized_(short.get(next),'a',420),null);
});
test('failed wait also compared against the earliest feasible hour, across versions',()=>{
  const obs=Array.from({length:8},(_,i)=>({provider:'tankpuls',day:g.addDay_(next,i>>2),slot:420+(i%4)*15,prices:{a:i<4?1710:1750}}));
  const spot={pick:'D0A',picks:{D0A:[0,420,1710]}};
  const f={day:next,meta:[['a',true]],eligible:[[[0,420,420]],[[0,420,420]]],primary:{pick:'D1A',picks:{...spot.picks,D1A:[0,420,1680]},action:'ABWARTEN'},spot,naive:spot,contenders:{}};
  const r=g.economicReview_([f],g.indexOutcomes_(obs),'2026-11-12');
  assert.equal(r.wrong_wait_vs_spot.wrong,1);
  assert.equal(r.vs_spot.delta_ct,4);
  assert.equal(r.contenders.yesterday.decisions.n,1);
  assert.equal(r.verified.regret_ct,4);
});
test('daily diagnostic agrees with the primary shape at an unobserved morning anchor',()=>{
  const ds=days(step).slice(0,5),train=ds.slice(0,4),target=ds.at(-1);
  const a=g.stationDays_(train).get('a');
  const model=g.modelFor_(a,[],{id:'a'},target.day,'BE','primary');
  const errors=[...target.slots].map(([t,r])=>Math.abs(r.prices.a-model.level-model.shape(target.day).effects.get(t).mid));
  assert.equal(g.diagnostic_(ds).mae_ct,g.ct_(g.mean_(errors)));
});

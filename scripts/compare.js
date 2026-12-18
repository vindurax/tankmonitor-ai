'use strict';
// Offline rolling-origin experiment. Training never reads evaluation prices.
// No network, station names, raw series or coordinates in the output.
const {makeEnv,id}=require('../tests/harness');
const fs=require('node:fs'), path=require('node:path'), vm=require('node:vm');
const e=makeEnv(), g=e.ctx;
const legacy=makeEnv();
vm.runInContext(fs.readFileSync(path.join(__dirname,'reference/2.3.1.txt'),'utf8'),legacy.ctx);
legacy.run("TM.version='2.3.1'");
const policy=e.run('POLICY'), retention=e.run('TM.retention');
const variants={
  v231:{}, v240:{}, yesterday:{}, spot:{},
  n7:{days:7},n14:{days:14},n21:{days:21},n28:{days:28},n42:{days:42},
  w7:{days:28,halfLife:7},w14:{days:28,halfLife:14},w21:{days:28,halfLife:21},
  calendar:{days:28,calendar:true},noSpecial:{days:28,noSpecial:true},
  oldShadow:{days:28,calendar:true,legacy:true,rule:'B'}
};
for(const days of [7,28]) for(const rule of 'ABCDEF') variants[rule+days]={days,rule};
for(const ref of [7,14]) variants['C28r'+ref]={days:28,rule:'C',ref};
for(const threshold of [10,20]) variants['C28t'+threshold]={days:28,rule:'C',threshold};
const distinct=(a)=>new Set(a).size;
const avg=a=>a.length?Math.round(g.mean_(a)*100)/100:null;

function synthetic(n=88) {
  const first='2026-10-10', rows=[], logs=[], keys=[1,2,3,4].map(id);
  const c=e.config({fuel:'e5'}); c.generation=1;
  let seed=8731;
  const rand=()=>((seed=seed*16807%2147483647)/2147483647);
  for(let i=0;i<n;i++) {
    const day=g.addDay_(first,i), zero=g.timeOn_(day,0);
    const level=1710+Math.round(22*Math.sin(i/8))+Math.round(12*rand())+(i>=33?45:0);
    const next=g.timeOn_(g.addDay_(day,1),0);
    for(let ms=zero;ms<next;ms+=900000) {
      const {slot}=g.local_(ms);
      const prices={};
      const missing=i%11===5 && slot===990;
      if(!missing) keys.forEach((key,j)=>{
        if(i%13===8 && j===3) return;
        const weekend=g.weekDay_(day)>=5;
        const special=g.specialDate_(day,c.area);
        const shift=i>=55 && i<72 ? 240 : i>=72?(i-72)*10:0;
        const trough=(i===25||i===43||special?780:1020)+shift+(weekend?60:0)-30*j;
        const shape=Math.abs(slot-trough)<70?-42:slot<620?-18:0;
        prices[key]=level+shape+4*j+Math.round(8*Math.sin(slot/39+i*.24+j)+rand()*8);
      });
      const p=Object.values(prices);
      rows.push([Math.floor(ms/900000),ms,day,slot,missing?'':'tankpuls',missing?'NO_PROVIDER':'OK',p.length,p.length,g.q_(p,.1)??'',JSON.stringify(prices),1]);
    }
    for(const t of c.tasks) {
      const due=g.timeOn_(day,t), received=due-900000;
      const meta=keys.filter((k,j)=>!(i%13===8 && j===3)).map((k,j)=>[k,true,j]);
      logs.push({day,due,received,available:received+1,issue:day+'@'+g.slotStr_(t),revision:'1-'+received,meta,
        eligible:Array.from({length:7},(_,h)=>meta.map((_,j)=>[j,h?420:t+30,1260]))});
    }
  }
  return {cut:g.timeOn_(g.addDay_(first,n),1),config:{fuel:'e5'},area:'BE',ctl:{generation:1},rows,keys,logs,history:[],synthetic:true};
}

// No present-day station directory: the frozen issue is the only source of
// identity, assortment and eligibility at the historical origin.
function origins(data, assumed=false) {
  const generation=data.ctl.generation;
  const rs=g.records_(data.rows.filter(r=>r[10]===generation && r[1]<=data.cut),data.keys);
  const logs=g.latestIssues_(data.logs.filter(f=>f.revision.startsWith(generation+'-')),data.cut)
    .sort((a,b)=>a.due-b.due);
  const out=[];
  for(const f of logs) {
    const at=Math.min(f.available,Number(f.revision.split('-')[1]));
    if(!Number.isFinite(at)||at>f.due||at>data.cut) continue;
    const c=e.config({fuel:data.config.fuel,tank_from:data.config.tank_from,tank_to:data.config.tank_to,
      task_times:data.config.task_times,wait_ct:f.wait_ct??data.config.wait_ct,confirmed_super_plus_ids:f.meta.filter(a=>a[1]).map(a=>a[0]).join(',')});
    c.area=data.area||'BE'; c.generation=generation;
    if(f.base && f.base!==c.base) throw Error('Fuel mismatch');
    const before=g.knownAt_(rs,at).filter(r=>r.ms>=at-retention*86400000);
    const hist=g.readHistory_(data.history,c,at).filter(r=>r.day<before[0]?.day);
    const allowed=new Set(f.meta.map(x=>x[0]));
    const all=data.synthetic?before:[...hist,...before].map(r=>{
      if(!r.provider)return r;
      const prices=Object.fromEntries(Object.entries(r.prices).filter(([id])=>allowed.has(id)));
      const v=Object.values(prices);
      return {...r,prices,p10:g.q_(v,.1),open:v.length,status:v.length>=3?'OK':'THIN'};
    });
    const latest=all.filter(r=>!r.imported && r.provider).at(-1);
    const live=f.meta.map(([id,ok,d])=>({id,name:'Station',address:'Test',distance_m:d,
      price:latest?.prices[id]??null,open:!!latest?.prices[id],seen:latest?.ms,full24:true,
      hours:g.hours_({isOpen24h:true}),hours_checked:at}));
    const limits=assumed ? Array.from({length:7},(_,i)=>f.meta.flatMap(([id],j)=>
      latest?.prices[id] ? [[j,i?c.tank_from*60:g.earliest_(f.due,c),c.tank_to*60-60]] : [])) : f.eligible;
    out.push({f:{...f,eligible:limits},at,c,all,live,
      liveNow:live.filter(s=>s.seen===at),days:g.dayProfiles_(all,c,f.day),
      possible:!!limits?.some(r=>r.length),fresh:latest?.status==='OK' && f.due-latest.ms<gMaxAge});
  }
  return {out,rs};
}
const gMaxAge=e.run('TM.maxAge');
function product(engine,o,mem) {
  const {f,at,c,all,live,liveNow}=o;
  const isLegacy=engine===legacy.ctx;
  const inputs=all.filter(r=>r.ms>=at-(isLegacy?28:retention)*86400000);
  const original=engine.feasible_;
  const ids=new Map(live.map((s,i)=>[s.id,i]));
  engine.feasible_=(s,config,date,from,end)=>g.fixedIntervals_(f.eligible[g.dayNum_(date)-g.dayNum_(f.day)],ids.get(s.id),from,end);
  let result;
  try {
    result=engine.build_(c,inputs,liveNow,at,f.due,mem.control,
      mem.logs.filter(x=>x.available>=at-28*86400000),[],live);
  } finally {engine.feasible_=original;}
  const forecast=result.forecast;
  if(forecast) mem.logs.push(forecast);
  const s=result.state;
  const changed=!!s.profile_since && s.profile_since!==mem.since;
  mem.since=s.profile_since;
  return {book:forecast?.primary, reset:changed, warm:s.quality.flags.includes('WARMUP'),
    grade:s.quality.grade,signal:s.shape?.status,flags:s.quality.flags,
    sample:g.flatten_(s.station_plan).find(x=>x.key==='D0A')?.samples};
}

function predict(o, name, mem) {
  const {f,at,c,days,all,live}=o;
  if(name==='v231'||name==='v240') return product(name==='v231'?legacy.ctx:g,o,mem);
  if(name==='spot') return {book:all.at(-1)?.provider?g.spotBook_(f.eligible,live,c,g.earliest_(f.due,c)):null};
  const spec={...variants[name]}, rule=spec.rule||'E';
  let signal=null;
  const prev=mem.since;
  if(rule==='A') mem.since=g.legacyAdaptive_(g.windowDays_(days,f.day,28),prev,f.day,c.area).since;
  if(rule==='B') mem.since=g.shadowHistory_(days,f.day,c.area,prev).since;
  if(['C','D','F'].includes(rule)) {
    const p=spec.threshold?{...policy,magnitude:spec.threshold,individual:spec.threshold*.8}:policy;
    const count=spec.ref||policy.reference;
    const pool=g.windowDays_(days,f.day,count+policy.confirm);
    if((rule==='C'||rule==='F') && prev && pool[0]?.day<prev) signal={status:'SHORT'};
    else signal=g.shapeSignal_(pool,policy.confirm,count,p);
    if(signal.status==='CONFIRMED' && rule!=='D') mem.since=signal.from;
    if(signal.status!=='CONFIRMED' && g.shapeSignal_(pool,policy.suspect,count,p).status==='SUSPECT')
      signal={status:'SUSPECT'};
  }
  if(rule==='F') {spec.downBefore=mem.since;spec.halfLife=14;}
  const sampleDays=g.windowDays_(days,f.day,spec.days||7).filter(d=>rule==='F'||!mem.since||d.day>=mem.since);
  const train=name==='oldShadow'?sampleDays.filter(d=>!g.specialDate_(d.day,c.area)):sampleDays;
  const variant=name==='yesterday'?'yesterday':spec;
  const plan=g.plan_(all.slice(-12),train,live,c,at,o.fresh,f.due,variant,null,false,f.eligible,days);
  const restricted=train.some(d=>[...d.slots.values()].some(r=>r.imported))||!all.at(-1)?.provider;
  const noise=mem.errors.length>=4?g.ct_(g.mean_(mem.errors.slice(-56))):null;
  const decision=g.choose_(plan.days_ahead,c,restricted?'LIMITED':'READY',noise);
  const first=plan.days_ahead[0]?.options[0];
  return {book:g.compactPlan_(plan,live,decision),sample:first?.samples,
    eff:first?.effective_samples??first?.samples, signal:signal?.status,
    warm:name!=='yesterday'&&train.length<policy.minDays,reset:rule!=='F'&&mem.since!==prev};
}

function splitDate(data,out) {
  return data.synthetic && out.length ? g.addDay_(out[0].f.day,55) : null;
}

function compare(data, assumed=false, names=Object.keys(variants)) {
  const {out,rs}=origins(data,assumed), outcomes=g.indexOutcomes_(rs);
  const local=g.local_(data.cut);
  // After the configured tank window the entire day is observable; no
  // assumption is made about today's later slots before this point.
  const cutDay=local.minute >= (data.config.tank_to??22)*60 ? g.addDay_(local.day,1) : local.day;
  const memory=Object.fromEntries(names.map(k=>[k,{control:{fail:{}},since:null,logs:[],errors:[],pending:[]}]));
  const results=[];
  for(const o of out) {
    const {f,at,c}=o;
    const knownOutcomes=g.indexOutcomes_(g.knownAt_(rs,at));
    const result={day:f.day,issue:f.issue,known:o.possible,weekday:g.weekDay_(f.day),special:g.specialDate_(f.day,c.area)};
    const fronts=new Map();
    for(const name of names) {
      const mem=memory[name];
      // Calibrate solely on D0 outcomes that were already complete at this origin.
      while(mem.pending.length && mem.pending[0].day<f.day) {
        const past=mem.pending.shift();
        const value=g.result_(past.book,'D0A',knownOutcomes,past.f);
        if(value?.actual!=null && value.confirmed) mem.errors.push(Math.abs(value.score-value.actual));
      }
      const pred=predict(o,name,mem);
      const {book,...info}=pred;
      if(book?.picks?.D0A) mem.pending.push({book,f,day:f.day});
      const score=d0=>{
        const pick=book?.picks?.[d0?'D0A':book?.pick];
        if(!o.possible||!pick||!f.meta[pick[0]][1]) return null;
        if(!fronts.has(true)) fronts.set(true,g.frontier_(f,outcomes,true));
        return g.economicCase_(f,book,outcomes,fronts.get(true),cutDay,d0);
      };
      result[name]={...info,choice:!!book?.pick,verified:!!(book?.pick&&f.meta[book.picks[book.pick][0]][1]),
        action:book?.action,d0:score(true),full:score(false)};
    }
    results.push(result);
  }
  const eligible=results.filter(x=>x.known);
  const summarize=(list,name)=>{
    const entries=list.map(r=>r[name]);
    const d0=entries.flatMap(x=>x.d0?[x.d0]:[]), full=entries.flatMap(x=>x.full?[x.full]:[]);
    const stats=k=>g.decisionStats_(k);
    const pair=(key,ref)=>g.paired_(list.filter(r=>r[ref]).map(r=>({day:r.day,a:r[name][key]?.actual,b:r[ref][key]?.actual})));
    const dates=distinct(list.map(r=>r.day));
    // Switch to the earliest feasible hour only on an ex ante abstention.
    // An unobserved outcome cannot retrospectively trigger this replacement.
    const rescued=list.filter(r=>!r[name].verified && r.spot?.verified);
    const inclusive=list.flatMap(r=>{
      const x=r[name].verified?r[name]:r.spot;
      return x?.full?[x.full]:[];
    });
    const event=splitDate(data,out);
    const after=event?list.filter(x=>x.day>=event && x.day<g.addDay_(event,17)):[];
    const stable=after.find((r,i)=>r[name].d0?.actual!=null && r[name].d0.best!=null &&
      r[name].d0.actual-r[name].d0.best<=policy.nearMilli && after[i+1]?.[name].d0?.actual!=null &&
      after[i+1][name].d0.best!=null && after[i+1][name].d0.actual-after[i+1][name].d0.best<=policy.nearMilli);
    const detection=after.find(r=>r[name].signal==='CONFIRMED'||r[name].reset);
    return {issues:list.length,days:dates,choices:entries.filter(x=>x.choice).length,
      availability_pct:list.length?Math.round(100*entries.filter(x=>x.verified).length/list.length):null,
      sample:avg(entries.map(r=>r.sample).filter(Number.isFinite)),effective:avg(entries.map(r=>r.eff).filter(Number.isFinite)),
      adaptation_days:stable?g.dayNum_(stable.day)-g.dayNum_(event):null,
      detection_days:detection?g.dayNum_(detection.day)-g.dayNum_(event):null,
      reset_warmup_days:distinct(list.filter(r=>r[name].warm && r.day>=g.addDay_(out[0].f.day,4)).map(r=>r.day)),
      resets:entries.filter(r=>r.reset).length,warmup_days:distinct(list.filter(r=>r[name].warm).map(r=>r.day)),
      first_confirmed:list.find(r=>r[name].signal==='CONFIRMED')?.day||null,
      fallbacks:rescued.length,with_spot:stats(inclusive),vs231_full:pair('full','v231'),
      d0:stats(d0),full:stats(full),vs231_d0:pair('d0','v231'),vs7:pair('full','n7'),vs_spot:pair('full','spot')};
  };
  const summary=sample=>Object.fromEntries(names.map(k=>[k,summarize(sample,k)]));
  const groups={weekdays:r=>r.weekday<5,saturday:r=>r.weekday===5,sunday:r=>r.weekday===6,special:r=>r.special};
  for(let i=0;i<7;i++) groups['day'+i]=r=>r.weekday===i;
  const split=splitDate(data,out);
  const groupsByDay=Object.fromEntries(Object.entries(groups).map(([k,p])=>[k,summary(eligible.filter(p))]));
  return {issues:out.length,eligible:eligible.length,summary:summary(eligible),groups:groupsByDay,
    development:split?summary(eligible.filter(r=>g.addDay_(r.day,6)<split)):null,
    holdout:split?summary(eligible.filter(r=>r.day>=split)):null,
    results:results.map(r=>Object.fromEntries(Object.entries(r).map(([k,v])=>[k,names.includes(k)?
      {choice:v.choice,verified:v.verified,action:v.action,flags:v.flags,signal:v.signal,warm:v.warm,reset:v.reset,
       d0_ct:v.d0?.actual!=null&&v.d0.best!=null?(v.d0.actual-v.d0.best)/10:null,
       regret_ct:v.full?.actual!=null&&v.full.best!=null?(v.full.actual-v.full.best)/10:null}:v])))};
}
if(require.main===module) {
  const arg=process.argv[2];
  const input=arg?JSON.parse(fs.readFileSync(arg,'utf8')):synthetic();
  const report={mode:arg?'archive':'synthetic',frozen:compare(input)};
  if(arg) report.scenario=compare(input,true);
  console.log(JSON.stringify(report));
}
module.exports={compare,synthetic,origins,predict,variants};

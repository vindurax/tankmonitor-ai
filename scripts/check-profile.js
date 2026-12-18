'use strict';
// Descriptive end-of-sample sensitivity analysis only. Never imported by the forecaster.
const fs=require('node:fs');
const {makeEnv}=require('../tests/harness');
const d=JSON.parse(fs.readFileSync(process.argv[2],'utf8'));
const e=makeEnv(),g=e.ctx,c=e.config(d.config);
c.generation=d.ctl.generation;
c.area=d.area;
const now=g.local_(d.cut);
const live=g.records_(d.rows.filter(r=>r[1]<=d.cut && r[10]===c.generation),d.keys);
const past=g.readHistory_(d.history,c,d.cut).filter(r=>r.day<live[0]?.day);
const latest=g.latestIssues_(d.logs,d.cut).sort((a,b)=>a.due-b.due).at(-1);
if(!latest) throw Error('No recorded issue');
const group=latest.meta.map(m=>m[0]);
const imported=d.history.filter(r=>r[0]<=d.cut && r[1]===c.generation && group.includes(r[2])).map(r=>r[2]);
const end=now.minute>=c.tank_to*60?g.addDay_(now.day,1):now.day;
function subset(ids) {
  const rows=[...past,...live].map(r=>{
    const prices=Object.fromEntries(ids.filter(k=>r.prices[k]).map(k=>[k,r.prices[k]]));
    const a=Object.values(prices);
    return {...r,prices,open:a.length,p10:g.q_(a,.1),status:a.length>=3?'OK':'THIN'};
  });
  const all=g.dayProfiles_(rows,c,end);
  const completed=all.filter(day=>day.day<now.day);
  const old=completed.slice(-6,-2),recent=completed.slice(-2);
  // Deliberately suppress the source gate on a COPY to test population drift.
  const comparable=all.map(d=>({...d,slots:new Map([...d.slots].map(([t,r])=>
    [t,{...r,provider:'fixed',imported:false}]))}));
  const signal=(date,n)=>g.shapeSignal_(comparable.filter(d=>d.day<date),n);
  return {stations:ids.length,qualified:completed.length,first:completed[0]?.day,
    recent:all.slice(-9).map(d=>({day:d.day,slots:d.slots.size,medianOpen:g.med_([...d.slots.values()].map(s=>s.open))})),
    q75_ct:g.ct_(g.drift_(old,recent)),single_ct:recent.map(d=>g.ct_(g.drift_(old,[d]))),
    prior:g.legacyAdaptive_(completed,null,now.day,d.area).since,
    production:g.adaptive_(completed,null,now.day).signal,
    sensitivity_only:{two:signal(now.day,2),three:signal(now.day,3),four:signal(now.day,4),
      through_close:end===now.day?null:signal(end,3)}};
}
console.log(JSON.stringify({latest:subset(group),imported_cohort:subset(imported)},null,2));

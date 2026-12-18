/** Units: calendar days, minutes and integer thousandths of EUR/l. */
const POLICY = Object.freeze({
  profileDays: 7, trendDays: 7, anchorMinutes: 60, fallbackDays: 2,
  diagnosticDays: 28, scheduleDays: 56, comparisonDays: 42, evaluationDays: 28,
  dayCoverage: .8, stationSlots: 8, minDays: 4, minSamples: 3, slotCoverage: .6, upper: .75,
  reference: 4, suspect: 3, confirm: 4, overlap: .75, minimumSlots: 24,
  share: .25, magnitude: 15, individual: 12, commonStations: 3, oldWeight: .25,
  nearMilli: 5, maxTrend: 25, damping: .5, trendHorizon: 2,
  residualSlots:12, errorDays:2, errorPairs:100, highError:5, relativeFloor:3, relativeFactor:1.5,
  calibrationDays:5, highMissing:40, unstable: 18, countRatio: .65, minCoverage: 80, fullCoverage: 85
});

function modelSpec_(variant) {
  if (typeof variant === 'object') return variant;
  if (variant === 'shadow') return {days:28,calendar:true,legacy:true};
  return {days:POLICY.profileDays};
}

function windowDays_(ds, day, n) {
  const lower = addDay_(day,-n);
  return ds.filter(d => d.day >= lower && d.day < day);
}

function effectiveN_(pairs) {
  let sum = 0, squares = 0;
  for (const [,w] of pairs) { sum += w; squares += w*w; }
  return squares ? sum*sum/squares : 0;
}

// Interpolate between cumulative weight midpoints, rescaled to [0,1].
// Equal weights reduce exactly to q_. All weights are strictly positive.
function weightedQ_(pairs, p) {
  const a = pairs.slice().sort((x,y)=>x[0]-y[0]);
  if (!a.length) return null;
  if (p < 0 || p > 1 || a.some(([v,w])=>!(w>0) || !Number.isFinite(w) || !Number.isFinite(v))) fail_('BAD_WEIGHTS');
  const target = p * (a.reduce((s,v)=>s+v[1],0) - (a[0][1]+last_(a)[1])/2);
  let pos = 0;
  for (let i=1;i<a.length;i++) {
    const span = (a[i-1][1]+a[i][1])/2;
    if (pos+span >= target) return a[i-1][0]+(a[i][0]-a[i-1][0])*(target-pos)/span;
    pos += span;
  }
  return last_(a)[0];
}

// Reuse the exact eligible start sets of the frozen issue for counterfactuals.
// Synthetic close is only a planning bound. Never show it as opening hours.
function fixedIntervals_(day,j,from,end) {
  const r = day?.find(row=>row[0]===j), out=[];
  if (r) for(let k=1;k<r.length;k+=2) {
    const low=Math.max(from,r[k]), high=Math.min(end-60,r[k+1]);
    if (low<=high) out.push([low,high,high+75]);
  }
  return out;
}

// Compare the same stations at the same slots. Re-centre each station on
// the common slots, so neither a new cheap station nor a level shift is a break.
function shapeSignal_(days, confirm, reference = POLICY.reference, rule = POLICY) {
  const need=reference+confirm;
  if (days.length<need) return {status:'SHORT'};
  const block=days.slice(-need);
  if (dayNum_(last_(block).day)-dayNum_(block[0].day)!==need-1) return {status:'GAP'};
  const feeds=new Set(), origins=new Set();
  for (const d of block) for (const r of d.slots.values()) {
    feeds.add(r.provider); origins.add(!!r.imported);
  }
  if (feeds.size>1 || origins.size>1) return {status:'SOURCE'};
  const stations=stationDays_(block);
  const shared=[...stations.values()].filter(ds=>ds.length===need);
  if (shared.length<rule.commonStations || shared.length<stations.size*.5) return {status:'POPULATION'};
  const bySlot=new Map();
  for (const ds of shared) {
    const slots=[...ds[0].slots.keys()].filter(t=>ds.every(d=>d.slots.has(t)));
    if (slots.length<rule.minimumSlots) continue;
    const levels=ds.map(d=>med_(slots.map(t=>d.slots.get(t))));
    for (const t of slots) {
      const a=ds.map((d,i)=>d.slots.get(t)-levels[i]);
      const old=med_(a.slice(0,reference));
      if (!bySlot.has(t)) bySlot.set(t,[]);
      bySlot.get(t).push(a.slice(reference).map(x=>x-old));
    }
  }
  let aligned=0;
  const magnitudes=[];
  for (const rows of bySlot.values()) {
    if (rows.length<Math.max(rule.commonStations,Math.ceil(shared.length*rule.overlap))) continue;
    const changes=rows[0].map((_,i)=>med_(rows.map(x=>x[i])));
    magnitudes.push(Math.abs(med_(changes)));
    if (changes.every(x=>x>=rule.individual) || changes.every(x=>x<=-rule.individual)) aligned++;
  }
  const n=magnitudes.length;
  if(n<rule.minimumSlots) return {status:'GAP',matched:n};
  const magnitude=q_(magnitudes,.75);
  const signal=magnitude>=rule.magnitude && aligned>=rule.share*n;
  return {status:signal ? (confirm>=rule.confirm?'CONFIRMED':'SUSPECT') : 'NORMAL',
    matched:n,aligned,magnitude,from:signal?block[reference].day:null};
}

function adaptive_(days, previous, today) {
  const train=windowDays_(days,today,POLICY.profileDays);
  const evidence=windowDays_(days,today,POLICY.reference+POLICY.confirm);
  let signal={status:'SHORT'};
  if (last_(evidence)?.day===addDay_(today,-1)) {
    signal=shapeSignal_(evidence,POLICY.confirm);
    if(signal.status!=='CONFIRMED') {
      const short=shapeSignal_(evidence,POLICY.suspect);
      if(short.status==='SUSPECT'||signal.status==='SHORT') signal=short;
    }
  }
  return {since:null,reset:false,train,signal,drift:signal.magnitude??null};
}

// Same eligible hours and risk policy, only profile history varies.
// Compact books keep only the chosen hour and today's choice for paired scoring.
function comparisonBooks_(days,rows,stations,c,now,delivery,limits,quality,noise,since,canCompare) {
  const day=local_(delivery).day, out={};
  const recent=rows.filter(r=>r.ms>=now-POLICY.anchorMinutes*TM.minute);
  const specs=[7,14,21,28,42].filter(n=>n!==POLICY.profileDays)
    .map(n=>['n'+n,{days:n}]);
  specs.push(['calendar28',{days:28,calendar:true}],['weighted28',{days:28,halfLife:14}]);
  specs.push(['delayed28',{days:28,since}],['adaptive28',{days:28,halfLife:14,downBefore:since}]);
  for(const [key,spec] of specs) {
    const sample=windowDays_(days,day,spec.days).filter(d=>!spec.since||d.day>=spec.since);
    const p=plan_(recent,sample,stations,c,now,canCompare,delivery,spec,null,false,limits,days);
    const restricted=quality.grade!=='READY'||sample.some(d=>d.slots.values().next().value?.imported);
    const choice=choose_(p.days_ahead,c,restricted?'LIMITED':'READY',noise);
    const b=compactPlan_(p,stations,choice);
    for(const k of Object.keys(b.picks)) if(k!==b.pick && k!=='D0A') delete b.picks[k];
    out[key]=b;
  }
  return out;
}

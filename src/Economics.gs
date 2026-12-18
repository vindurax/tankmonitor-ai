/** Freeze the feasible set once per issue. Compare identical stations and
 * complete hours, separately for verified and conditional choices. */
function frontier_(f, outcomes, confirmed) {
  const limits=f.eligible;
  const byTime=new Map(), daily=[], dates=[];
  let opportunities=0, measured=0;
  for (let i=0;i<limits.length;i++) {
    const date=addDay_(f.day,i), slots=outcomes.get(date);
    let best=null, allowed=false;
    for(const [j,...ranges] of limits[i]) {
      if(confirmed && !f.meta[j][1]) continue;
      for(let k=0;k<ranges.length;k+=2) for(let t=ranges[k];t<=ranges[k+1];t+=15) {
        allowed=true;
        opportunities++;
        const p=realized_(slots,f.meta[j][0],t);
        if(p===null) continue;
        measured++;
        best=best===null?p:Math.min(p,best);
        const key=i*1440+t;
        if(!byTime.has(key)||byTime.get(key)>p) byTime.set(key,p);
      }
    }
    if(allowed) { daily[i]=best; dates.push(date); }
  }
  const visible=daily.filter(x=>x!==undefined);
  return {daily,byTime,dates,opportunities,measured,
    best:visible.length && visible.every(Number.isFinite)?Math.min(...visible):null};
}

function economicCase_(f, book, outcomes, frontier, today, sameDay=false) {
  const key=sameDay?'D0A':book?.pick;
  const pick=result_(book,key,outcomes,f);
  if(!pick) return null;
  const end=sameDay?f.day:last_(frontier.dates);
  if(!end || end>=today) return null;
  const t=book.picks[key][1];
  const now=result_(book,'D0A',outcomes,f);
  const later=frontier.daily.slice(1).filter(Number.isFinite);
  const best=sameDay?frontier.daily[0]:frontier.best;
  const sameTime=frontier.byTime.get(1440*pick.i+t);
  const comparable=now?.confirmed===pick.confirmed && now.actual!=null && pick.actual!=null;
  return {...pick,day:f.day,best, action:book.action, t,
    station:book.picks[key][0],at_time:sameTime,
    wrong_wait: !sameDay && book.action==='ABWARTEN' && comparable ? pick.actual>now.actual : null,
    wrong_today: !sameDay && book.action==='TANKEN' && pick.i===0 && later.length &&
      pick.actual!==null && best!=null ? pick.actual>Math.min(...later) : null};
}

function decisionStats_(cases) {
  const valid=cases.filter(x=>x.actual!=null && x.best!=null);
  const fraction=(values,pred)=>values.length?Math.round(100*values.filter(pred).length/values.length):null;
  const count=key=>({wrong:valid.filter(x=>x[key]===true).length,n:valid.filter(x=>x[key]!=null).length});
  return {...slotSummary_(cases),
    cheap_pct:fraction(valid,x=>x.actual-x.best<=POLICY.nearMilli),
    time_hit_pct:fraction(valid,x=>x.at_time===x.best),
    station_hit_pct:fraction(valid,x=>x.actual===x.at_time),
    wrong_wait:count('wrong_wait'), wrong_today:count('wrong_today')};
}

function economicReview_(selected, outcomes, today) {
  const cases=[], conditional=[], candidates={}, observed=[], waitSpot=[];
  let changed=0, paired=0, measured=0, opportunities=0;
  for(const f of selected) {
    const frontiers=new Map();
    const score=(book,d0=false)=>{
      const key=d0?'D0A':book?.pick;
      if(!book?.picks?.[key]) return null;
      const verified=f.meta[book.picks[key][0]][1];
      if(!frontiers.has(verified)) frontiers.set(verified,frontier_(f,outcomes,verified));
      const frontier=frontiers.get(verified);
      const item=economicCase_(f,book,outcomes,frontier,today,d0);
      if(item && !d0 && book===f.primary && verified) {
        measured+=frontier.measured; opportunities+=frontier.opportunities;
      }
      return item;
    };
    const main=score(f.primary), first=f.contenders ? score(f.primary,true) : null;
    if(main) (main.confirmed?cases:conditional).push(main);
    if(main?.confirmed && main.actual!=null && main.best!=null && f.spot) {
      const ref=score(f.spot);
      if(ref?.confirmed && ref.actual!=null) {
        observed.push({day:f.day,a:main.actual,b:ref.actual});
        if(main.action==='ABWARTEN') waitSpot.push(main.actual>ref.actual);
      }
    }
    const alternatives={...f.contenders};
    if(f.contenders && f.naive) alternatives.yesterday=f.naive;
    for (const [k,v] of Object.entries(alternatives)) {
      const row=candidates[k]||(candidates[k]={issues:0,choices:0,d0:[],paired:[],changed:0,settled:[]});
      row.issues++;
      if(v.pick && f.meta[v.picks[v.pick][0]][1]) row.choices++;
      const x=score(v,true), y=score(v);
      if(x?.confirmed) row.d0.push(x);
      if(y?.confirmed) row.settled.push(y);
      if(first?.confirmed && x?.confirmed && first.actual!=null && x.actual!=null) {
        row.paired.push({day:f.day,a:x.actual,b:first.actual});
        if(x.t!==first.t || x.station!==first.station) row.changed++;
      }
    }
    if(f.primary?.pick && f.shadow?.pick) {
      paired++;
      if(f.primary.action!==f.shadow.action) changed++;
    }
  }
  return {verified:decisionStats_(cases),conditional:conditional.length?decisionStats_(conditional):null,
    observed_windows:measured,eligible_windows:opportunities,vs_spot:paired_(observed),
    wrong_wait_vs_spot:{wrong:waitSpot.filter(Boolean).length,n:waitSpot.length},
    shadow_action_changes:changed,shadow_action_pairs:paired,
    contenders:Object.fromEntries(Object.entries(candidates).map(([k,r])=>[k,{
      issues:r.issues,choices:r.choices,changed:r.changed,vs_primary:paired_(r.paired),
      today:slotSummary_(r.d0),decisions:slotSummary_(r.settled)
    }]))};
}

// Earliest feasible *hour*, ranked by the latest price then distance.
// This is an observable comparator, not a promise to buy at the spot price.
function spotBook_(eligible, stations, c, firstStart) {
  const a=[];
  for(const [j,start] of eligible[0]||[]) {
    const s=stations[j];
    if(start!==firstStart || !s.open || !validPrice_(s.price) || !confirmed_(s,c)) continue;
    a.push({j,start,p:s.price,d:s.distance_m??1e9});
  }
  a.sort((a,b)=>a.start-b.start||a.p-b.p||a.d-b.d);
  const x=a[0];
  return x?{pick:'D0A',action:'SPOT',picks:{D0A:[x.j,x.start,x.p]}}:null;
}

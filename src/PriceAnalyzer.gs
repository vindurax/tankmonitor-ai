function dayProfiles_(rs, c, today) {
  const start = c.tank_from * 60,
    end = c.tank_to * 60,
    expected = (end - start) / 15,
    days = new Map();
  for (const r of rs) {
    if (r.status !== 'OK' || r.day >= today || r.slot < start || r.slot >= end || r.p10 === null) continue;
    if (!days.has(r.day)) days.set(r.day, new Map());
    days.get(r.day).set(r.slot, r);
  }
  return [...days].filter(([d, m]) => m.size >= Math.ceil(POLICY.dayCoverage * expected)).sort((a, b) => a[0].localeCompare(b[0])).map(([d, m]) => ({
    day: d,
    slots: m,
    level: med_([...m.values()].map(x => x.p10))
  }));
}

function drift_(old, recent) {
  const vals = [];
  for (const [s] of old[0]?.slots || []) {
    const a = old.filter(d => d.slots.has(s)).map(d => d.slots.get(s).p10 - d.level),
      b = recent.filter(d => d.slots.has(s)).map(d => d.slots.get(s).p10 - d.level);
    if (a.length >= Math.ceil(old.length * .75) && b.length >= Math.ceil(recent.length * .75)) vals.push(Math.abs(med_(a) - med_(b)));
  }
  return vals.length >= 24 ? q_(vals, .75) : null;
}

function legacyAdaptive_(days, previous, today, area) {
  let since = previous || null;
  const eligible = days.filter(d => (!since || d.day >= since) && !specialDate_(d.day, area));
  let drift = null,
    reset = false;
  for (let i = 4; i <= eligible.length - 2; i++) {
    const old = eligible.slice(i - 4, i),
      recent = eligible.slice(i, i + 2);
    if (dayNum_(recent[1].day) - dayNum_(old[0].day) > 8) continue;
    const d = drift_(old, recent);
    if (d !== null) drift = d;
    if (d !== null && d >= 15 && recent.every(x => (drift_(old, [x]) ?? 0) >= 12)) {
      since = recent[0].day;
      reset = true;
      i += 3; // Require four post-break days before another break can be inferred.
    }
  }
  const cutoff = addDay_(today, -7),
    from = since && since > cutoff ? since : cutoff;
  return {
    since,
    from,
    reset,
    drift,
    train: days.filter(d => d.day >= from)
  };
}

function sourceDiff_(a, b) {
  if (!a || !b || a.provider === b.provider) return false;
  if (b.ms - a.ms > 45 * 60000) return true;
  const x = Object.keys(a.prices),
    y = Object.keys(b.prices),
    common = x.filter(k => Object.prototype.hasOwnProperty.call(b.prices, k));
  return common.length / Math.max(1, x.length, y.length) < .65 || common.length >= 3 && med_(common.map(k => Math.abs(a.prices[k] - b.prices[k]))) >= 30;
}

function trend_(days) {
  const slopes = [];
  for (let i = 0; i < days.length; i++) for (let j = i + 1; j < days.length; j++) {
    const a = days[i],
      b = days[j],
      v = [];
    for (const [s, r] of a.slots) {
      const z = b.slots.get(s);
      if (!z) continue;
      for (const [id, p] of Object.entries(r.prices)) if (validPrice_(z.prices[id])) v.push(z.prices[id] - p);
    }
    if (v.length >= 20) slopes.push(med_(v) / (dayNum_(b.day) - dayNum_(a.day)));
  }
  return slopes.length >= 3 ? med_(slopes) : null;
}

function stationDays_(days) {
  const out = new Map();
  for (const d of days) {
    const m = new Map();
    for (const [slot, r] of d.slots) for (const [id, p] of Object.entries(r.prices)) {
      if (!validPrice_(p)) continue;
      if (!m.has(id)) m.set(id, new Map());
      m.get(id).set(slot, p);
    }
    for (const [id, slots] of m) {
      if (slots.size < POLICY.stationSlots) continue;
      if (!out.has(id)) out.set(id, []);
      out.get(id).push({
        day: d.day,
        slots,
        level: med_([...slots.values()])
      });
    }
  }
  return out;
}

function profile_(ds, date, area, spec = {}) {
  let pool = ds, specific = false;
  if (spec.calendar || spec.noSpecial) {
    pool = ds.filter(d => !specialDate_(d.day, area));
    if (spec.calendar) {
      const weekend = weekDay_(date) >= 5;
      const similar = pool.filter(d => (weekDay_(d.day) >= 5) === weekend);
      if (similar.length >= POLICY.minSamples) { pool = similar; specific = true; }
    }
  }
  const slots = new Map(), effects = new Map();
  const weighted = spec.halfLife || spec.downBefore;
  for (const d of pool) {
    const age = spec.halfLife ? dayNum_(date) - dayNum_(d.day) : 0;
    const w = (spec.halfLife ? 2 ** (-age / spec.halfLife) : 1) *
      (spec.downBefore && d.day < spec.downBefore ? POLICY.oldWeight : 1);
    for (const [t,p] of d.slots) {
      if (!slots.has(t)) slots.set(t, []);
      slots.get(t).push(weighted ? [p - d.level, w] : p - d.level);
    }
  }
  for (const [s,v] of slots) {
    if (v.length < Math.max(POLICY.minSamples, Math.ceil(pool.length * POLICY.slotCoverage))) continue;
    if (weighted) {
      const nEff = effectiveN_(v);
      if (nEff < POLICY.minSamples - 1e-9) continue;
      effects.set(s,{mid:weightedQ_(v,.5),upper:weightedQ_(v,POLICY.upper),n:v.length,nEff});
    } else effects.set(s,{mid:med_(v),upper:q_(v,POLICY.upper),n:v.length,nEff:v.length});
  }
  return {effects,days:pool.length,day_specific:specific};
}

function anchor_(ds, rs, id, day, p) {
  const last = rs[rs.length - 1]?.ms || 0;
  const a = rs.filter(r => r.day === day && r.ms >= last - POLICY.anchorMinutes * TM.minute && validPrice_(r.prices[id]) && p.effects.has(r.slot)).slice(-4).map(r => r.prices[id] - p.effects.get(r.slot).mid);
  if (a.length) return {
    level: med_(a),
    recent: true
  };
  const prev = ds[ds.length - 1];
  return prev && dayNum_(day) - dayNum_(prev.day) <= POLICY.fallbackDays ? {
    level: prev.level,
    recent: false
  } : null;
}

function bestWindow_(effects, level, from, end, check, ceiling = null) {
  let best = null;
  for (let t = from; t + 60 <= end; t += 15) {
    const close = check(t, t + 75);
    if (close === null) continue;
    const a = [0, 15, 30, 45].map(n => effects.get(t + n));
    if (a.some(x => !x)) continue;
    const low = level + Math.min(...a.map(x => x.mid)),
      high = level + Math.max(...a.map(x => x.mid)),
      score = level + Math.max(...a.map(x => x.upper));
    if (low < 500 || score > 10000) continue;
    const v = {
      t,
      close,
      low,
      high,
      score,
      n: Math.min(...a.map(x => x.n)),
      effective: Math.min(...a.map(x => x.nEff ?? x.n))
    };
    if (ceiling !== null && Math.round(score) <= ceiling) return v;
    if (!best || v.score < best.score - .001) best = v;
  }
  return best;
}
/** Shadow only. A transient change or two opposite shifts do not erase the longer profile.
 * Require three successive comparable days with the same shift in at least 1/4 of matched slots.
 */
function shadowHistory_(days,today,area,previous) {
  const cutoff=addDay_(today,-28);
  const pool=days.filter(d=>d.day>=cutoff && (!previous || d.day>=previous) && !specialDate_(d.day,area));
  let since=previous||null;
  for (let i=4;i<=pool.length-3;i++) {
    const old=pool.slice(i-4,i),recent=pool.slice(i,i+3);
    if (dayNum_(recent[2].day)-dayNum_(old[0].day)>9 || (drift_(old,recent)??0)<15) continue;
    let matched=0,consistent=0;
    for (const [t] of old[0].slots) {
      const prior=old.filter(d=>d.slots.has(t)).map(d=>d.slots.get(t).p10-d.level);
      if (prior.length<3 || !recent.every(d=>d.slots.has(t))) continue;
      const center=med_(prior);
      const offsets=recent.map(d=>d.slots.get(t).p10-d.level-center);
      matched++;
      if (offsets.every(x=>x>=12) || offsets.every(x=>x<=-12)) consistent++;
    }
    if (matched>=24 && consistent>=matched/4) {
      since=recent[0].day;
      i+=3;
    }
  }
  return {since,train:pool.filter(d=>!since || d.day>=since)};
}

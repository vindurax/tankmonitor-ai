function minute_(v) {
  const m = /^(\d{1,2}):(\d{2})(?::(?:00|59))?$/.exec(String(v || '').trim());
  if (!m) return null;
  const h = +m[1],
    n = +m[2];
  return h <= 24 && n < 60 && (h !== 24 || n === 0) ? h * 60 + n : null;
}

function dayIndex_(x) {
  const k = String(x || '').toLowerCase().trim().replace(/\.$/, '');
  const names = [['mon', 'monday', 'mo', 'montag'],
    ['tue', 'tues', 'tuesday', 'di', 'dienstag'],
    ['wed', 'wednesday', 'mi', 'mittwoch'],
    ['thu', 'thur', 'thurs', 'thursday', 'do', 'donnerstag'],
    ['fri', 'friday', 'fr', 'freitag'],
    ['sat', 'saturday', 'sa', 'samstag', 'sonnabend'],
    ['sun', 'sunday', 'so', 'sonntag']];
  return names.findIndex(a => a.includes(k));
}

function textDays_(v) {
  const t = String(v || '').toLowerCase().trim().replace(/[–—]/g, '-');
  if (['täglich', 'taeglich', 'daily', 'jeden tag', 'mo-so', 'mon-sun'].includes(t)) return [0, 1, 2, 3, 4, 5, 6];
  const r = t.split(/\s*-\s*/);
  if (r.length === 2) {
    const a = dayIndex_(r[0]),
      b = dayIndex_(r[1]);
    if (a < 0 || b < 0) return null;
    const z = [];
    for (let i = 0; i < 7; i++) {
      const j = (a + i) % 7;
      z.push(j);
      if (j === b) break;
    }
    return z;
  }
  const parts = t.split(/\s*[,;/]\s*/),
    d = parts.map(dayIndex_);
  return d.length && d.every(i => i >= 0) ? d : null;
}

function hours_(s) {
  if (s.isOpen24h === true) return {
    days: Array.from({
      length: 7
    }, () => [[0, 1440]]),
    unknown: false
  };
  const days = Array.from({
    length: 7
  }, () => []);
  let unknown = false;
  if (!Array.isArray(s.openingHours) || !s.openingHours.length) return {
    days,
    unknown: true
  };
  for (const row of s.openingHours) {
    if (!row || typeof row !== 'object') {
      unknown = true;
      continue;
    }
    const ds = Array.isArray(row.days) ? row.days.map(dayIndex_) : textDays_(row.text),
      ts = Array.isArray(row.times) ? row.times : [{
        open: row.start,
        close: row.end
      }];
    if (!ds || !ds.length || ds.some(d => d < 0) || !ts.length) {
      unknown = true;
      continue;
    }
    for (const t of ts) {
      const a = minute_(t && t.open),
        b = minute_(t && t.close);
      if (a === null || b === null || a === 1440 || a === b) {
        unknown = true;
        continue;
      }
      for (const d of ds) {
        if (b > a) days[d].push([a, b]);
        else {
          days[d].push([a, 1440]);
          if (b > 0) days[(d + 1) % 7].push([0, b]);
        }
      }
    }
  }
  for (let d = 0; d < 7; d++) {
    const merged = [];
    for (const x of days[d].sort((a, b) => a[0] - b[0])) {
      const last = merged[merged.length - 1];
      if (last && x[0] <= last[1]) last[1] = Math.max(last[1], x[1]);
      else merged.push(x.slice());
    }
    days[d] = merged;
  }
  return {
    days,
    unknown
  };
}

function closeFor_(h, d, a, b) {
  if (h.unknown) return null;
  const x = h.days[weekDay_(d)].find(r => a >= r[0] && b <= r[1]);
  return x ? x[1] : null;
}

function easter_(y) {
  const a = y % 19,
    b = Math.floor(y / 100),
    c = y % 100,
    d = Math.floor(b / 4),
    e = b % 4,
    f = Math.floor((b + 8) / 25),
    g = Math.floor((b - f + 1) / 3),
    h = (19 * a + b - d - g + 15) % 30,
    i = Math.floor(c / 4),
    k = c % 4,
    l = (32 + 2 * e + 2 * i - h - k) % 7,
    m = Math.floor((a + 11 * h + 22 * l) / 451),
    mo = Math.floor((h + l - 7 * m + 114) / 31),
    da = (h + l - 7 * m + 114) % 31 + 1;
  return `${y}-${String(mo).padStart(2, '0')}-${String(da).padStart(2, '0')}`;
}
// Conservative calendar for opening-hour verification, including local exceptions.
function holiday_(d,area) {
  const y=Number(d.slice(0,4)), e=easter_(y), md=d.slice(5);
  if (['01-01','05-01','10-03','12-25','12-26'].includes(md) ||
      [-2,1,39,50].some(x=>d===addDay_(e,x))) return true;
  const extras={
    '01-06':['BW','BY','ST'], '03-08':['BE','MV'], '08-15':['BY','SL'],
    '09-20':['TH'], '10-31':['BB','HB','HH','MV','NI','SH','SN','ST','TH'],
    '11-01':['BW','BY','NW','RP','SL']
  };
  if (extras[md]?.includes(area)) return true;
  if (area==='BB' && (d===e || d===addDay_(e,49))) return true;
  if (d===addDay_(e,60) && ['BW','BY','HE','NW','RP','SL','SN','TH'].includes(area)) return true;
  return area==='SN' && md>='11-16' && md<='11-22' && weekDay_(d)===2;
}

function specialDate_(d,area) {
  return holiday_(d,area) || ['12-24','12-31'].includes(d.slice(5));
}

function usableHours_(s,d,a,b,now,c={}) {
  if (!s.hours_checked || s.hours_checked>now || now-s.hours_checked>7*TM.day || s.special_unknown) return null;
  if (!s.full24 && (specialDate_(d,s.area || c.area) || c.extra_closed_dates?.includes(d))) return null;
  let close=closeFor_(s.hours,d,a,b);
  if (close===null) return null;
  const start=d+'T'+slotStr_(a);
  for (const o of s.overrides || []) {
    if (!o.closed || o.to<=start || o.from>=d+'T'+slotStr_(close)) continue;
    if (o.from<=start) return null;
    close=Math.min(close,minute_(o.from.slice(11)));
  }
  return close>=b ? close : null;
}

function endOfDay_(c,day) {
  if (c.lastDay && day>c.lastDay) return 0;
  return Math.min(c.tank_to*60,c.lastDay===day ? c.lastMinute : 1440);
}

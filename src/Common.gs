function fail_(code) {
  throw new Error(code);
}

function code_(e) {
  const s = String(e && e.message || '');
  return /^[A-Z][A-Z_0-9]{2,70}$/.test(s) ? s : 'INTERNAL_ERROR';
}
function json_(v, def) {
  if (v === '' || v === null || v === undefined) return def;
  try {
    return JSON.parse(v);
  } catch (e) {
    fail_('STORAGE_JSON');
  }
}

function safe_(v) {
  return typeof v === 'string' && /^[=+\-@]/.test(v) ? "'" + v : v;
}
function local_(ms) {
  const d = new Date(ms),
    f = p => Utilities.formatDate(d, TM.tz, p);
  const minute = 60 * Number(f('H')) + Number(f('m'));
  return {
    day: f('yyyy-MM-dd'),
    minute,
    slot: 15 * Math.floor(minute / 15)
  };
}

function iso_(ms) {
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
}

function q_(a, p) {
  if (!a.length) return null;
  const b = a.slice().sort((x, y) => x - y),
    i = (b.length - 1) * p,
    k = Math.floor(i);
  return b[k] + (b[Math.min(k + 1, b.length - 1)] - b[k]) * (i - k);
}

function med_(a) {
  return q_(a, .5);
}

function euro_(n) {
  return Number.isFinite(n) ? Math.round(n) / 1000 : null;
}

function ct_(n) {
  return Number.isFinite(n) ? Math.round(n) / 10 : null;
}

function dayNum_(d) {
  return Date.parse(d + 'T00:00:00Z') / 86400000;
}

function addDay_(d, i) {
  return new Date((dayNum_(d) + i) * 86400000).toISOString().slice(0, 10);
}

function slotStr_(s) {
  return String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0');
}

function validPrice_(p) {
  return Number.isInteger(p) && p >= 500 && p <= 10000;
}

function id_(x) {
  return typeof x === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x);
}

function text_(x) {
  return String(x ?? '').replace(/[\x00-\x1f\x7f]/g, ' ').slice(0, 180).trim();
}

function weekDay_(d) {
  return (new Date(d + 'T00:00:00Z').getUTCDay() + 6) % 7;
}
function sourceTime_(ts) {
  if (typeof ts!=='string') return NaN;
  const s = ts.trim().replace(' ','T').replace(/(\.\d{3})\d+/, '$1').replace(/([+-]\d\d)$/, '$1:00');
  return /T\d\d:\d\d:\d\d(\.\d+)?(Z|[+-]\d\d:\d\d)$/.test(s) ? Date.parse(s) : NaN;
}

function knownAt_(rows,cutoff) {
  return rows.filter(r=>r.ms<=cutoff && (r.available ?? r.ms)<=cutoff);
}

function mean_(values) {
  return values.length ? values.reduce((a,b)=>a+b,0)/values.length : null;
}

// Tasks and user windows start after 05:00, outside the repeated / missing DST hour.
function timeOn_(day,minute) {
  const guess = Date.parse(day+'T'+slotStr_(minute)+':00Z');
  // The UTC guess may already be tomorrow in Berlin.
  const l = local_(guess);
  return guess+((dayNum_(day)-dayNum_(l.day))*1440+minute-l.minute)*60000;
}

function nextDelivery_(now,c) {
  const l = local_(now);
  const target = c.tasks.map(t=>timeOn_(l.day,t)).find(t=>t>=now && t-now<=TM.maxAge);
  return target || now;
}

function earliest_(ms,c) {
  const l = local_(ms);
  return Math.max(c.tank_from*60, 15*Math.ceil((l.minute+30+(ms%60000)/60000)/15));
}

function last_(items) {
  return items.length ? items[items.length-1] : null;
}

function sizeCheck_(s) {
  if (s.length>45000) fail_('CELL_TOO_LARGE');
  return s;
}

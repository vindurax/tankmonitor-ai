function headers_(res) {
  const h = res.getAllHeaders();
  return Object.fromEntries(Object.entries(h).map(([k, v]) => [k.toLowerCase(), String(v)]));
}

function request_(url, key, kind) {
  let r;
  try {
    r = UrlFetchApp.fetch(url, {
      timeoutSeconds: 12,
      muteHttpExceptions: true,
      followRedirects: false,
      headers: key && kind === 'tp' ? {
        Accept: 'application/json',
        Authorization: 'Bearer ' + key
      } : {
        Accept: 'application/json'
      }
    });
  } catch (e) {
    fail_('FETCH_ERROR');
  }
  const h = headers_(r),
    status = r.getResponseCode();
  if (status !== 200) {
    const e = new Error('HTTP_' + status);
    e.retry = h['retry-after'];
    throw e;
  }
  let d;
  try {
    d = JSON.parse(r.getContentText());
  } catch (e) {
    fail_('BAD_JSON');
  }
  return {
    d,
    h
  };
}

function delay_(error, n, now) {
  const code = code_(error);
  let retry = Number(error.retry);
  if (!Number.isFinite(retry) && error.retry) retry = (Date.parse(error.retry) - now) / 1000;
  const auth=['HTTP_401','HTTP_403','TK_REJECTED'].includes(code);
  const mins=auth ? 360 : 15 * Math.pow(2,Math.min(n-1,4));
  return now + Math.max(mins * 60000, Number.isFinite(retry) ? retry * 1000 : 0);
}

function ready_(ctl, name, now) {
  return !ctl.fail[name] || ctl.fail[name].until <= now;
}

function markFail_(ctl, name, e, now) {
  const n = (ctl.fail[name]?.n || 0) + 1;
  ctl.fail[name] = {
    n,
    code: code_(e),
    until: delay_(e, n, now)
  };
}

function live_(name, c, p, ctl, now, report = {}) {
  const common = 'lat=' + c.lat + '&lng=' + c.lng + '&rad=' + c.radius_km;
  if (name === 'tankpuls') {
    const r = request_('https://api.tankpuls.de/api/stations/search?' + common + '&fuel=' + c.base + '&limit=500', p.getProperty('TANKPULS_KEY'), 'tp');
    ctl.key_warning = r.h['x-api-key-status']?.startsWith('invalid_credentials') ? 'TANKPULS_KEY_INVALID' : null;
    const rows = tpParse_(r.d);
    report.total = r.d.items.filter(s => s?.isActive !== false).length;
    return rows;
  }
  const key = p.getProperty('TANKERKOENIG_KEY');
  ctl.tk_last = now;
  const data = request_('https://creativecommons.tankerkoenig.de/json/list.php?' + common + '&sort=dist&type=' + c.base + '&apikey=' + encodeURIComponent(key), null, 'tk').d;
  const rows = tkParse_(data);
  report.total = data.stations.length;
  return rows;
}
function screenPrices_(a, now) {
  const p = a.filter(s => s.open && validPrice_(s.price)).map(s => s.price),
    median = med_(p);
  return a.map(s => {
    let reason = s.price_issue || null;
    const ts = sourceTime_(s.price_ts), seen = sourceTime_(s.seen_ts);
    if (s.price_ts && !Number.isFinite(ts)) reason = 'BAD_PRICE_TIMESTAMP';
    if (ts > now + 300000) reason = 'FUTURE_PRICE_TIMESTAMP';
    if (s.seen_ts && (!Number.isFinite(seen) || seen > now + 300000)) reason = 'BAD_LAST_SEEN';
    if (Number.isFinite(seen) && now - seen > 36 * 3600000 && !(ts >= now - 36 * 3600000))
      reason = 'SOURCE_UNCONFIRMED';
    if (p.length >= 5 && validPrice_(s.price) && Math.abs(s.price - median) > 400 && Math.abs(s.price - median) / median > .25) reason = 'CROSS_SECTION_OUTLIER';
    return reason ? {
      ...s,
      price: null,
      price_issue: reason
    } : s;
  });
}

function chooseProvider_(c, ctl, now, fetcher, tkReady, retryTK = false) {
  const order = c.provider === 'tankerkoenig' ? ['tankerkoenig', 'tankpuls'] : c.provider === 'tankpuls' ? ['tankpuls'] : ['tankpuls', 'tankerkoenig'];
  const errors = [];
  for (const name of order) {
    if (retryTK && name !== 'tankerkoenig') continue;
    if (name === 'tankerkoenig' && !tkReady) continue;
    if (!ready_(ctl, name, now)) {
      errors.push(name + ':BACKOFF_' + ctl.fail[name].code);
      continue;
    }
    try {
      const report = {};
      const rows = fetcher(name, report);
      const a = screenPrices_(rows, ctl.received || now);
      if (!a.length) fail_('NO_STATIONS');
      const open = a.filter(s => s.open && validPrice_(s.price)).length;
      // A price-free response needs at least half explicit closures and no open station.
      if (!open && (a.some(s => s.open) || 2 * a.filter(s => s.closed === true).length < a.length))
        fail_('NO_OPEN_PRICES');
      if (report.total > a.length) errors.push(name + ':PARTIAL_FEED');
      delete ctl.fail[name];
      return {
        name,
        stations: a,
        errors
      };
    } catch (e) {
      // Local scheduling limits say nothing about provider health.
      if (!['TK_SPACING', 'HTTP_BUDGET'].includes(code_(e))) markFail_(ctl, name, e, ctl.received || now);
      errors.push(name + ':' + code_(e));
    }
  }
  return {
    name: null,
    stations: [],
    errors
  };
}

function tkParse_(d) {
  if (!d || d.ok !== true) fail_('TK_REJECTED');
  if (!Array.isArray(d.stations) || !d.stations.length) fail_('TK_SCHEMA');
  const valid = d.stations.filter(s => s && id_(s.id) && typeof s.isOpen === 'boolean');
  if (!valid.length) fail_('TK_SCHEMA');
  return unique_(valid.map(s => {
    const p = typeof s.price === 'number' ? Math.round(s.price * 1000) : null;
    const invalid = p !== null && !validPrice_(p);
    return {
      id: s.id.toLowerCase(),
      name: text_(s.brand || s.name || 'Tankstelle'),
      address: [text_(s.street), text_(s.houseNumber)].filter(Boolean).join(' ') + ', ' + [text_(s.postCode), text_(s.place)].filter(Boolean).join(' '),
      distance_m: Number.isFinite(s.dist) ? Math.round(s.dist * 1000) : null,
      open: s.isOpen,
      closed: !s.isOpen,
      price: s.isOpen && validPrice_(p) ? p : null,
      price_issue: invalid ? 'INVALID_PRICE' : null
    };
  }));
}
function parseOverride_(s) {
  const m = /^(\d{2})\.(\d{2})\.(\d{4}), (\d{2}):(\d{2}):\d{2} - (\d{2})\.(\d{2})\.(\d{4}), (\d{2}):(\d{2}):\d{2}: (geschlossen|geöffnet)$/i.exec(String(s));
  if (!m) return null;
  return {
    from: `${m[3]}-${m[2]}-${m[1]}T${m[4]}:${m[5]}`,
    to: `${m[8]}-${m[7]}-${m[6]}T${m[9]}:${m[10]}`,
    closed: m[11].toLowerCase() === 'geschlossen'
  };
}

function tkDetail_(d, id) {
  if (!d || d.ok !== true || d.station?.id?.toLowerCase() !== id) fail_('TK_DETAIL_SCHEMA');
  const s = d.station,
    h = hours_({
      isOpen24h: s.wholeDay === true,
      openingHours: s.openingTimes
    });
  const raw = Array.isArray(s.overrides) ? s.overrides : [],
    parsed = raw.map(parseOverride_);
  return {
    hours: h,
    full24: s.wholeDay === true,
    overrides: parsed.filter(Boolean),
    special_unknown: (s.overrides != null && !Array.isArray(s.overrides)) || parsed.some(x => !x)
  };
}

function detailDue_(m, now) {
  return [...m.values()].filter(s =>
    !s.id.startsWith('tp:') && now-s.seen<3600000 &&
    (s.special_unknown || !s.hours_checked || now-s.hours_checked>7*TM.day) &&
    (!s.detail_attempt || now-s.detail_attempt>=TM.day))
    .sort((a,b)=>Number(b.open)-Number(a.open) ||
      (a.price??9999)-(b.price??9999) || (a.hours_checked||0)-(b.hours_checked||0))[0];
}

function refreshDetail_(m, c, p, ctl, now) {
  // Leave the next UTC boundary free for the list request, including in auto mode.
  if (now % TM.step >= TM.step - TM.tkSpacing) return;
  if (c.provider === 'tankpuls' || !c.allow_tk || !p.getProperty('TANKERKOENIG_KEY') || !ready_(ctl, 'tankerkoenig', now) || now - (ctl.tk_last || 0) < TM.tkSpacing) return;
  const s = detailDue_(m, now);
  if (!s) return;
  s.detail_attempt = now;
  ctl.tk_last = now;
  try {
    const d = request_('https://creativecommons.tankerkoenig.de/json/detail.php?id=' + encodeURIComponent(s.id) + '&apikey=' + encodeURIComponent(p.getProperty('TANKERKOENIG_KEY')), null, 'tk').d;
    const h = tkDetail_(d, s.id);
    // Only the detail feed can resolve an ambiguous special schedule.
    delete s.detail_error;
    Object.assign(s, h, {hours_checked: now});
  } catch (e) {
    s.detail_error = code_(e);
    if (['HTTP_429', 'HTTP_401', 'HTTP_403', 'FETCH_ERROR'].includes(code_(e))) markFail_(ctl, 'tankerkoenig', e, now);
  }
}

/** One alert on entering a cheap period. Re-arm only after recovery or a new day. */

function opportunity_(s, rows, now, ctl, c) {
  const day = local_(now).day;
  const good = rows.filter(r => !r.imported && r.status === 'OK' && r.day === day && r.ms < Date.parse(s.last_fetch) && r.ms >= now - 75 * 60000).slice(-4);
  const o = s.station_plan.current[0];
  if (!o ||
      !o.confirmed ||
      good.length < 3 ||
      !s.provider.active ||
      now > Date.parse(s.valid_until) ||
      local_(now).minute < c.tank_from * 60 - 30 ||
      earliest_(now, c) > minute_(o.not_after) ||
      s.quality.flags.some(x => ['SOURCE_MISMATCH', 'FEED_STATIC', 'THIN', 'STATION_COUNT_DROP', 'REGION_CONFLICT'].includes(x))) return null;
  const st = s.station_plan.directory[o.ref];
  const history = good.map(r => r.prices[st.id]).filter(validPrice_);
  if (history.length < 3) return null;
  const drop = ct_(med_(history) - 1000 * o.observed_base_eur);
  if (drop < c.alert_drop_ct / 2 || ctl.alertDay !== day) ctl.inDip = false;
  if (drop < c.alert_drop_ct || ctl.inDip || now - (ctl.lastAlert || 0) < 3 * 3600000) return null;
  return {
    day,
    body: describe_(s, o) + '\n' + s.settings.base.toUpperCase() + ' beobachtet bei ' + fmtPrice_(o.observed_base_eur) +
      ', ' + fmtCt_(drop) + ' unter dem vorherigen Stundenmedian dieser Station.' +
      '\nStand ' + Utilities.formatDate(new Date(s.last_fetch), TM.tz, 'dd.MM.yyyy HH:mm') + ' Uhr. Vor Abfahrt neu prüfen. Keine Preisgarantie.\n' + s.source
  };
}

function notify_(ss, p, c, s, rows, ctl, now) {
  const to = String(p.getProperty('TM_ALERT_TO') || '').trim();
  if (!to) return;
  if (!/^[^@\s,;<>]+@[^@\s,;<>]+\.[^@\s,;<>]+$/.test(to)) {
    ctl.mail = 'ADDRESS_INVALID';
    return;
  }
  const item = opportunity_(s, rows, now, ctl, c);
  const weekly = s.schedule_advice.length && now - (ctl.adviceSent || 0) >= 7 * TM.day && local_(now).minute >= 540 && local_(now).minute < 1200;
  if (!item && !weekly) return;
  try {
    if (MailApp.getRemainingDailyQuota() < 1) {
      ctl.mail = 'NO_QUOTA';
      return;
    }
    // Reserve BEFORE delivery. A crash may lose a message but will not send it twice.
    if (item) {
      ctl.lastAlert = now;
      ctl.alertDay = item.day;
      ctl.inDip = true;
    }
    if (weekly) ctl.adviceSent = now;
    ctl.mail = 'RESERVED';
    saveControl_(ss, ctl);
    SpreadsheetApp.flush();
    const body = [item?.body, weekly ? scheduleText_(s) + '\n' + s.source : null].filter(Boolean).join('\n\n');
    MailApp.sendEmail(to, 'Tankmonitor · ' + (item ? 'Günstige Gelegenheit' : 'Aufgabenzeiten prüfen'), body);
    ctl.mail = 'SENT';
  } catch (e) {
    ctl.mail = 'DELIVERY_UNCERTAIN';
  }
}

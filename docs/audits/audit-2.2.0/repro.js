'use strict';
// Reproduktion der Befunde aus docs/AUDIT-2.2.0.md. Offline, nur synthetische Daten.
// Aufruf im Repository-Wurzelverzeichnis: node docs/audit-2.2.0/repro.js
const { makeEnv, prepared, series } = require('../../tests/harness');

const berlin = ms => new Date(ms).toLocaleString('de-DE', { timeZone: 'Europe/Berlin' });
let open = 0;
function report(key, fixed, detail, inScope = true) {
  if (!fixed && inScope) open++;
  console.log((fixed ? 'BEHOBEN ' : inScope ? 'OFFEN   ' : 'INFO    ') + key + ' · ' + detail);
}

// A: nachts 5 Stationen geschlossen, 1 Station dauerhaft ohne Preise
{
  const e = prepared();
  e.set('fuel', 'e5');
  e.f.now = Date.parse('2026-12-10T20:45:00Z');
  e.tick(0);
  e.f.mutate = i => {
    const h = Number(new Date(e.f.now).toLocaleString('en-GB', { timeZone: 'Europe/Berlin', hour: '2-digit', hourCycle: 'h23' }));
    if (i === 0) return { status: 'no_prices', priceCents: null };
    return h >= 22 || h < 6 ? { status: 'closed', priceCents: null } : {};
  };
  let first = null;
  for (let k = 0; k < 52; k++) {
    e.tick(15);
    if (!first && e.f.now >= Date.parse('2026-12-11T05:00:00Z') && e.state().provider.active) first = e.f.now;
  }
  report('A', first !== null && first <= Date.parse('2026-12-11T05:15:00Z'),
    'erste Daten ab 06:00: ' + (first ? berlin(first) : 'keine'));
}

// B: timeOn_ am spaeten Abend
{
  const g = makeEnv().ctx;
  const bad = [];
  for (const day of ['2026-03-29', '2026-07-10', '2026-10-25', '2026-12-31'])
    for (const minute of [300, 540, 1320, 1380]) {
      const l = g.local_(g.timeOn_(day, minute));
      if (l.day !== day || l.minute !== minute) bad.push(day + ' ' + g.slotStr_(minute) + ' -> ' + l.day);
    }
  report('B', !bad.length, bad.length ? bad.join(' | ') : 'alle Stichproben korrekt');
}

// C: vier Profiltage, keine Fehlerschaetzung
{
  const e = makeEnv();
  const { c, rows, live, now, delivery } = series(e, 6, 5,
    (day, slot, i, k) => 1750 + i * 3 + Math.floor(k / 96) * 25 + (slot < 720 ? 0 : slot < 1080 ? 15 : 5),
    { fuel: 'e5' });
  const s = e.ctx.build_(c, rows, live, now, delivery, { generation: 1, fail: {} }, [], []).state;
  report('C', s.decision.action !== 'ABWARTEN' && s.decision.noise_ct === null,
    s.quality.days + ' Profiltage, ' + s.quality.grade + ', ' + s.decision.action + ', noise_ct=' + s.decision.noise_ct);
}

// D: Konfigurationsfehler bleibt im Dashboard unsichtbar
{
  const e = prepared();
  e.tick(0);
  e.set('radius_km', 'abc');
  const control = e.sheet('Control').rows[1][0];
  try { e.tick(); } catch (x) { /* erwartet */ }
  const board = JSON.stringify(e.sheet('Dashboard').rows);
  report('D', board.includes('CONFIG_NUMBER') && e.sheet('Control').rows[1][0] === control,
    board.includes('CONFIG_NUMBER') ? 'Fehlercode sichtbar' : 'Dashboard zeigt weiter das alte Urteil');
}

// E: Zeitstempel in der Alarm-Mail
{
  const e = prepared();
  e.set('fuel', 'e5');
  e.f.props.TM_ALERT_TO = 'a@example.invalid';
  e.f.now = Date.parse('2026-12-10T09:00:00Z');
  for (let k = 0; k < 5; k++) e.tick(k ? 15 : 0);
  e.f.price = 1699;
  e.tick();
  const line = (e.f.messages[0]?.[2] || '').split('\n').find(x => x.startsWith('Stand ')) || 'keine Mail';
  report('E', line.startsWith('Stand 10.12.2026 11:15 Uhr'), line);
}

// F (nicht Teil von 2.3.0): geschlossene Nacht entfernt den Plan fuer Folgetage
{
  const e = makeEnv();
  const { c, rows, live, now, delivery } = series(e, 6, 8, null, { fuel: 'e5' });
  Object.assign(rows.at(-1), { prices: {}, open: 0, p10: null, status: 'THIN' });
  const s = e.ctx.build_(c, rows, live, now, delivery, { generation: 1, fail: {} }, [], []).state;
  report('F', s.station_plan.days_ahead.length > 0,
    'Flags ' + s.quality.flags.join(',') + ', Plantage: ' + s.station_plan.days_ahead.length, false);
}

console.log(open ? open + ' Befund(e) offen' : 'Alle Befunde fuer 2.3.0 behoben');
process.exitCode = open ? 1 : 0;

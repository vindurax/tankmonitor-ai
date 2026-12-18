'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  prepared,
  makeEnv,
  series,
  id
} = require('./harness');
test('bundle: selfTest runs all 45 checks offline and without setting up a sheet', () => {
  const e = makeEnv(true);
  assert.equal(e.ctx.selfTest().length, 45);
  assert.equal(e.f.requests.length, 0);
  assert.equal(e.f.books[0].getSheets().length, 1);
});
test('fresh browser install, rerun setup without overwriting user options', () => {
  const e = prepared();
  e.set('radius_km', 5);
  e.ctx.setup();
  assert.equal(e.f.books[0].getSheets().length, 10);
  assert.equal(e.ctx.config_(e.f.books[0]).radius_km, 5);
  assert.equal(e.f.props.TM_SHEET_ID, 'sheet-0');
  assert.equal(e.f.requests.length, 0);
  delete e.f.props.TM_LAT;
  assert.throws(() => e.ctx.collect(), /SET_LOCATION/);
  assert.equal(e.f.requests.length, 0);
});
test('one trigger, idempotent and safe to disable', () => {
  const e = prepared();
  e.ctx.enableCollector();
  e.ctx.enableCollector();
  assert.equal(e.f.triggers.length, 1);
  assert.equal(e.f.triggers[0].n, 5);
  e.f.triggers.push({
    getHandlerFunction: () => 'other'
  });
  e.ctx.disableCollector();
  assert.equal(e.f.triggers.length, 1);
  assert.equal(e.f.triggers[0].getHandlerFunction(), 'other');
});
test('first commit writes snapshot, dashboard, private JSON, station directory, no coordinates or keys', () => {
  const e = prepared();
  e.f.props.TANKPULS_KEY = 'dummy-tp';
  e.f.props.TM_ALERT_TO = 'test@example.invalid';
  e.tick(0);
  assert.equal(e.sheet('Snapshots').getLastRow(), 2);
  assert.equal(e.sheet('Stations').getLastRow(), 7);
  assert.equal(e.sheet('Dashboard').getLastRow(), 17);
  assert.equal(e.f.files[0].value, e.sheet('State').rows[0][0]);
  assert.equal(e.state().schema, 5);
  assert.equal(e.ctl().driveRev, e.ctl().sheetRev);
  const all = JSON.stringify(e.f.books[0].getSheets().map(s => s.rows));
  for (const key of ['TM_LAT', 'TM_LNG', 'TM_ALERT_TO', 'TANKPULS_KEY']) assert.ok(!all.includes(e.f.props[key]));
  assert.equal(e.f.requests[0].opt.timeoutSeconds, 12);
  assert.equal(e.f.requests[0].opt.headers.Authorization, 'Bearer dummy-tp');
  assert.equal(e.f.requests[0].opt.followRedirects, false);
  assert.deepEqual(e.f.calls.slice(-2), ['flush', 'unlock']);
});
test('wake within quarter-hour and concurrent job never re-fetch', () => {
  const e = prepared();
  e.tick(0);
  e.tick(5);
  e.f.locked = true;
  e.tick(15);
  assert.equal(e.f.requests.length, 1);
  assert.equal(e.sheet('Snapshots').getLastRow(), 2);
});
test('429 failover requires key AND consent and common station identity survives recovery', () => {
  const e = prepared();
  e.tick(0);
  e.f.status = 429;
  e.f.props.TANKERKOENIG_KEY = 'dummy-tk';
  e.tick();
  assert.equal(e.state().provider.active, null);
  e.set('allow_tk', true);
  e.tick();
  assert.equal(e.state().provider.active, 'tankerkoenig');
  assert.equal(e.state().station_plan.current[0].observed_base_eur, 1.749);
  assert.equal(e.sheet('Stations').getLastRow(), 7);
  assert.ok(!e.f.files[0].value.includes('dummy-tk'));
  const count = e.f.requests.length;
  e.tick(5);
  assert.equal(e.f.requests.length, count);
  e.f.status = 200;
  e.tick(25);
  assert.equal(e.state().provider.active, 'tankpuls');
  assert.equal(e.f.files.length, 1);
  assert.equal(e.ctl().fail.tankpuls, undefined);
});
test('dual outage carries diagnostics but never old station offers', () => {
  const e = prepared();
  e.tick(0);
  e.f.props.TANKERKOENIG_KEY = 'dummy';
  e.set('allow_tk', true);
  e.f.status = 503;
  e.f.tk = 503;
  e.tick();
  assert.equal(e.state().provider.active, null);
  assert.equal(e.state().provider.errors.length, 2);
  assert.equal(e.state().station_plan.current.length, 0);
  assert.equal(e.state().decision.pick, null);
});
test('Drive error recovers same revision from sheet without extra HTTP or duplicate forecast', () => {
  const e = prepared();
  e.tick(0);
  e.f.driveError = true;
  assert.throws(() => e.tick(), /INTERNAL_ERROR/);
  assert.notEqual(e.ctl().driveRev, e.ctl().sheetRev);
  e.f.driveError = false;
  const n = e.sheet('Forecasts').getLastRow();
  e.tick(5);
  assert.equal(e.f.files[0].value, e.sheet('State').rows[0][0]);
  assert.equal(e.sheet('Forecasts').getLastRow(), n);
  assert.equal(e.f.requests.length, 2);
});
for (const stage of ['State:1', 'Forecasts:2', 'Dashboard:1']) {
  test(stage + ' failure AFTER committed snapshot recovers before the next price fetch', () => {
    const e = prepared();
    e.f.fail = stage;
    assert.throws(() => e.tick(0), /SIMULATED/);
    assert.equal(e.sheet('Snapshots').getLastRow(), 2);
    e.tick(5);
    assert.equal(e.f.requests.length, 1);
    assert.equal(e.state().revision, e.ctl().driveRev);
    assert.equal(e.sheet('Forecasts').getLastRow(), 2);
  });
}
test('oversized state fails before the first publication write', () => {
  const e = prepared();
  e.tick(0);
  const s = e.state(),
    prev = e.f.files[0].value;
  s.source = 'X'.repeat(46000);
  assert.throws(() => e.ctx.publish_(e.f.books[0], e.config(), s, {}, null), /CELL_TOO_LARGE/);
  assert.equal(e.sheet('State').rows[0][0], prev);
  assert.equal(e.f.files[0].value, prev);
});
test('disabling export immediately marks URL inactive and prevents further Drive writes', () => {
  const e = prepared();
  e.tick(0);
  const initial = e.f.files[0].value;
  e.set('export_json', false);
  e.tick(5);
  assert.match(e.sheet('State').rows[2][0], /INAKTIV/);
  e.tick(10);
  assert.equal(e.f.files[0].value, initial);
  assert.equal(e.ctl().driveRev, null);
  e.set('export_json', true);
  e.tick(5);
  assert.equal(e.f.files[0].value, e.sheet('State').rows[0][0]);
});
test('stale or public Drive target is not recreated or updated', () => {
  const e = prepared();
  e.tick(0);
  e.f.trashed = true;
  assert.throws(() => e.tick(), /STATE_FILE_TRASHED/);
  e.f.trashed = false;
  e.f.sharing = 'ANYONE';
  assert.throws(() => e.tick(5), /DRIVE_NOT_PRIVATE/);
  assert.equal(e.f.files.length, 1);
});
test('retain raw snapshots beyond the former 28-day boundary', () => {
  const e = prepared();
  e.tick(0);
  const sh = e.sheet('Snapshots');
  const old = sh.rows[1].slice();
  old[1] -= 29 * 86400000;
  sh.rows.splice(1, 0, old);
  e.tick();
  assert.equal(sh.getLastRow(), 4);
  assert.deepEqual(sh.rows[1],old);
});
test('new region + failing request clears ALL old metrics including hours and NUTS', () => {
  const e = prepared();
  e.f.props.TM_NUTS3 = 'DE300';
  e.tick(0);
  assert.equal(e.state().regional.code, 'DE300');
  e.f.props.TM_LAT = '53.55';
  e.f.props.TM_STATE = 'HH';
  delete e.f.props.TM_NUTS3;
  e.f.status = 503;
  e.tick();
  const s = e.state();
  assert.equal(s.stats.open, 0);
  assert.equal(s.last_ok, null);
  assert.equal(s.last_fetch, null);
  assert.equal(s.stats.p10_base_eur, null);
  assert.equal(s.quality.coverage24_pct, 0);
  assert.equal(s.regional, null);
  assert.equal(e.sheet('Stations').getLastRow(), 1);
});
test('no station-specific properties, no forgotten trigger', () => {
  const e = prepared();
  e.ctx.enableCollector();
  e.tick(0);
  e.tick();
  e.ctx.enableCollector();
  assert.deepEqual(Object.keys(e.f.props).sort(), ['TM_CONTEXT', 'TM_JSON_ID', 'TM_LAT', 'TM_LNG', 'TM_SHEET_ID', 'TM_STATE']);
  assert.equal(e.f.triggers.length, 1);
});
test('TK detail request respects 5 minutes, opening hours available next quarter', () => {
  const e = prepared();
  e.set('provider', 'tankerkoenig');
  e.set('allow_tk', true);
  e.f.props.TANKERKOENIG_KEY = 'dummy';
  e.tick(0);
  e.tick(4);
  assert.equal(e.f.requests.length, 1);
  e.tick(1);
  assert.match(e.f.requests[1].url, /detail.php/);
  e.tick(10);
  assert.ok(e.state().station_plan.current.length);
});
for (const keyed of [false, true]) test('region 429, keyed=' + keyed + ' uses correct rate group', () => {
  const e = prepared();
  e.f.props.TM_NUTS3 = 'DE300';
  e.f.region = 429;
  if (keyed) e.f.props.TANKPULS_KEY = 'dummy';
  e.tick(0);
  e.tick();
  assert.equal(e.f.requests.filter(x => x.url.includes('/search')).length, keyed ? 1 : 2);
  assert.equal(e.ctl().fail[keyed ? 'tankpuls' : 'region'].until, e.f.now + 105 * 60000);
});
test('response arrival is not backdated even across quarter-hour', () => {
  const e = prepared();
  e.f.now += 14 * 60000;
  e.f.latency = 75000;
  e.tick(0);
  assert.equal(Date.parse(e.state().last_fetch), e.f.now);
  assert.equal(e.sheet('Snapshots').rows[1][3], 900);
  assert.equal(e.ctl().load_ms, 75000);
  e.tick(5);
  assert.equal(e.f.requests.length, 1);
});
test('THIN is not STALE, observed prices do not imply a forecast', () => {
  const e = prepared();
  e.f.count = 2;
  e.tick(0);
  const s = e.state();
  assert.ok(s.last_fetch);
  assert.equal(s.last_ok, null);
  assert.ok(!s.quality.flags.includes('STALE'));
  assert.ok(s.quality.flags.includes('THIN'));
  assert.ok(s.station_plan.current.length);
  assert.equal(s.decision.pick, null);
});
test('separate fuel instance uses direct units and invalidates the previous cohort', () => {
  const e = prepared();
  e.tick(0);
  e.set('fuel', 'diesel');
  e.tick();
  const s = e.state();
  assert.match(e.f.requests.at(-1).url, /fuel=diesel/);
  assert.equal(s.settings.offset_eur, null);
  assert.equal(s.station_plan.current[0].target_eur, 1.749);
  assert.equal(s.quality.coverage24_pct, 1);
});
test('history uses internal ID and stays out of coverage and empirical scores', () => {
  const e = prepared();
  e.f.count = 3;
  e.tick(0);
  e.ctx.startHistory();
  for (const n of [5, 5, 5, 5, 10]) e.tick(n);
  assert.ok(e.f.requests.some(x => x.url.includes('/history/' + id(1) + '?fuel=e5&days=28')));
  assert.equal(e.sheet('History').getLastRow(), 4);
  const s = e.state();
  assert.ok(s.quality.flags.includes('RECONSTRUCTED'));
  assert.equal(s.quality.grade, 'LIMITED');
  assert.equal(s.quality.coverage24_pct, 3);
  assert.equal(s.evaluation.decisions.n, 0);
  assert.notEqual(s.decision.action, 'ABWARTEN');
});
test('one e-mail per dip, private recipient, quota and no double send', () => {
  const e = prepared();
  e.set('fuel', 'e5');
  e.f.props.TM_ALERT_TO = 'me@example.invalid';
  e.tick(0);
  e.tick();
  e.tick();
  e.f.price -= 40;
  e.f.quota = 0;
  e.tick();
  assert.equal(e.f.messages.length, 0);
  assert.equal(e.ctl().mail, 'NO_QUOTA');
  e.f.quota = 3;
  e.tick();
  e.tick(5);
  e.tick(10);
  assert.equal(e.f.messages.length, 1);
  assert.equal(e.f.messages[0][0], 'me@example.invalid');
  assert.match(e.f.messages[0][2], /1,709/);
});
test('unverified ROZ 98 alone never triggers an immediate e-mail', () => {
  const e = prepared();
  e.f.props.TM_ALERT_TO = 'me@example.invalid';
  e.tick(0);
  e.tick();
  e.tick();
  e.f.price -= 50;
  e.tick();
  assert.equal(e.f.messages.length, 0);
});
test('28 days × 50 stations, 2,689 snapshots, actual install path and feedback ingestion', () => {
  const e = prepared();
  e.ctx.setupFeedback();
  e.set('confirmed_super_plus_ids', id(101));
  const {
    rows
  } = series(e, 50);
  const sh = e.sheet('Snapshots');
  for (const r of rows.slice(0, -1)) sh.rows.push([r.bucket, r.ms, r.day, r.slot, r.provider, 'OK', 50, 50, r.p10, JSON.stringify(r.prices), 1]);
  e.f.mutate = i => ({
    priceCents: 1799 + i * 3
  });
  e.tick(0);
  const s = e.state();
  assert.equal(sh.getLastRow(), 2690);
  assert.equal(s.station_plan.days_ahead.length, 7);
  assert.equal(s.decision.action, 'ABWARTEN');
  assert.ok(s.feedback_enabled);
  assert.ok(e.f.files[0].value.length < 15000);
  const tab = e.f.books[1].getSheetByName('Inbox');
  tab.rows.push([s.revision, 'chatgpt', 'D0A', 'market'], [s.revision, 'chatgpt', 'D1A', 'same'], [s.revision, 'bad', 'D0R', 'same']);
  e.tick(5);
  e.tick(5);
  assert.equal(e.sheet('Feedback').getLastRow(), 2);
  assert.equal(e.sheet('Feedback').rows[1][4], 'D0A');
});

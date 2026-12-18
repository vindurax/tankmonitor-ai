/** Schema 5. All settings that identify a location or account stay in Script Properties. */
const TM = {
  version: '2.4.1', dataFormat: 1, schema: 5, tz: 'Europe/Berlin', retention: 57,
  minute: 60000, step: 900000, tkSpacing: 300000, day: 86400000, maxAge: 2700000,
  file: 'tankmonitor_state.json',
  sourceTP: 'Markttransparenzstelle für Kraftstoffe (MTS-K) über Tankerkönig · CC BY 4.0 · TankPuls https://tankpuls.de/',
  sourceTK: 'Markttransparenzstelle für Kraftstoffe (MTS-K) über Tankerkönig https://creativecommons.tankerkoenig.de/'
};

const DEFAULTS = [
  ['fuel','super_plus','super_plus (ROZ 98 geschätzt) | e5 | e10 | diesel'],
  ['radius_km',8,'1 bis 25 km Luftlinie'],
  ['offset_eur',0.08,'Nur super_plus. Zuschlag in €/l auf E5'],
  ['wait_ct',2,'Mindestvorteil für Abwarten in ct/l'],
  ['tank_from',7,'Erste volle Stunde (ab 5)'],
  ['tank_to',22,'Ende des Zeitfensters (bis 23)'],
  ['deadline','','Optional. Letztes vollständiges Fenster bis JJJJ-MM-TT HH:MM'],
  ['task_times','09:00,15:00','Lokale Zustellungen. Zwei Uhrzeiten, durch Komma getrennt'],
  ['export_json',true,'Private Datei für den Lesetask'],
  ['allow_tk',false,'Direktzugriff nur nach Prüfung der Nutzungsbedingungen und mit Key'],
  ['provider','auto','auto | tankpuls | tankerkoenig (bevorzugt)'],
  ['regional_history',true,'Bei eindeutiger NUTS-3-Zuordnung zusätzliche Orientierung'],
  ['excluded_station_ids','','IDs durch Kommas trennen, alle Kraftstoffe'],
  ['confirmed_super_plus_ids','','ROZ 98 an diesen Stationen selbst geprüft'],
  ['unavailable_98_ids','','Kein ROZ 98, z. B. nur ROZ 100/102'],
  ['alert_drop_ct',2,'Mindestabstand zum Median der vergangenen Stunde für E-Mail'],
  ['extra_closed_dates','','JJJJ-MM-TT, durch Komma getrennt. Sondertage wie lokale Feiertage behandeln']
];

const HEAD = {
  Config: ['key','value','meaning'],
  Snapshots: ['bucket_utc','received_ms','day','slot_min','provider','status','reported','usable','p10_milli','prices_json','generation'],
  Stations: ['id','name','address','received_ms','hours_checked_ms','metadata_json'],
  History: ['import_ms','generation','id','intervals_json'],
  Forecasts: ['available_ms','generation','issue','revision','forecast_json'],
  Feedback: ['received_ms','generation','revision','client','pick','reason'],
  Control: ['control_json'], State: ['{}']
};

function config_(ss) {
  const values = properties_().getProperties();
  return parseConfig_(Object.fromEntries(cells_(ss.getSheetByName('Config')).map(r=>[r[0],r[1]])), values);
}

function parseConfig_(settings, privateValues) {
  const c = Object.fromEntries(DEFAULTS.map(([k,d])=>[k, settings[k] ?? d]));
  for (const k of ['radius_km','offset_eur','wait_ct','alert_drop_ct','tank_from','tank_to']) {
    if (!String(c[k]).trim()) fail_('CONFIG_NUMBER');
    c[k] = Number(String(c[k]).replace(',', '.'));
    if (!Number.isFinite(c[k])) fail_('CONFIG_NUMBER');
  }
  if (c.radius_km<1 || c.radius_km>25 || c.offset_eur<0 || c.offset_eur>.5 ||
      c.wait_ct<0 || c.wait_ct>50 || c.alert_drop_ct<=0 || c.alert_drop_ct>50 ||
      !Number.isInteger(c.tank_from) || !Number.isInteger(c.tank_to) ||
      c.tank_from<5 || c.tank_to>23 || c.tank_to-c.tank_from<2) fail_('CONFIG_RANGE');
  if (!['auto','tankpuls','tankerkoenig'].includes(c.provider)) fail_('CONFIG_PROVIDER');
  if (!['super_plus','diesel','e5','e10'].includes(c.fuel)) fail_('CONFIG_FUEL');
  c.base = c.fuel==='super_plus' ? 'e5' : c.fuel;
  for (const k of ['export_json','regional_history','allow_tk']) {
    if (!/^(true|false)$/i.test(String(c[k]))) fail_('CONFIG_BOOLEAN');
    c[k] = String(c[k]).toLowerCase()==='true';
  }
  c.extra_closed_dates = configDates_(c.extra_closed_dates);
  for (const k of ['excluded_station_ids','confirmed_super_plus_ids','unavailable_98_ids','extra_closed_dates']) {
    c[k] = String(c[k]).toLowerCase().split(/[;,\s]+/).filter(Boolean);
    for (const v of c[k]) {
      if (k==='extra_closed_dates' ? !dateValid_(v) : !id_(v.replace(/^tp:/,''))) fail_('CONFIG_LIST');
    }
  }
  if (c.confirmed_super_plus_ids.some(id=>c.unavailable_98_ids.includes(id))) fail_('CONFIG_CONFLICT');
  if (c.deadline) {
    const [day,hm] = String(c.deadline).split(' ');
    if (!dateValid_(day) || minute_(hm)===null || minute_(hm)>=1440 ||
        c.deadline!==day+' '+slotStr_(minute_(hm))) fail_('CONFIG_DEADLINE');
    c.lastDay=day;
    c.lastMinute=minute_(hm);
  }
  c.tasks = String(c.task_times).split(',').map(minute_);
  if (c.tasks.length!==2 || c.tasks.some(x=>x===null || x<300 || x>1320 || x%15) ||
      c.tasks[1]-c.tasks[0]<60) fail_('CONFIG_TASKS');
  const p = privateValues;
  c.distanceClasses = String(p.TM_DISTANCE_CLASSES || '').toLowerCase() === 'true';
  c.lat=Number(p.TM_LAT); c.lng=Number(p.TM_LNG);
  c.area=String(p.TM_STATE || '').toUpperCase();
  if (!p.TM_LAT || !p.TM_LNG || !(c.lat>=47 && c.lat<=56 && c.lng>=5 && c.lng<=16) ||
      !'BE BB BW BY HB HE HH MV NI NW RP SH SL SN ST TH'.split(' ').includes(c.area)) fail_('SET_LOCATION');
  c.region = String(p.TM_NUTS3||'').trim().toUpperCase();
  if (c.region && !/^DE[A-Z0-9]{3}$/.test(c.region)) fail_('CONFIG_NUTS');
  return c;
}

// Sheets may return a Date for an existing single, auto-formatted value.
function configDates_(value) {
  if (Object.prototype.toString.call(value) !== '[object Date]') return value;
  if (!Number.isFinite(value.getTime())) fail_('CONFIG_LIST');
  return Utilities.formatDate(value, TM.tz, 'yyyy-MM-dd');
}

function included_(s,c) {
  return !matches_(s,c.excluded_station_ids) && !(c.fuel==='super_plus' && matches_(s,c.unavailable_98_ids));
}

function matches_(s,ids) {
  return !!ids && (ids.includes(s.id) || ids.includes(s.tp_id) || ids.includes('tp:'+s.tp_id));
}

function confirmed_(s,c) {
  return c.fuel!=='super_plus' || matches_(s,c.confirmed_super_plus_ids);
}

function dateValid_(d) {
  return /^\d{4}-\d\d-\d\d$/.test(d) && Number.isFinite(dayNum_(d)) && addDay_(d,0)===d;
}

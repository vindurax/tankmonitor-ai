function properties_() {
  return PropertiesService.getScriptProperties();
}

function sheet_() {
  return SpreadsheetApp.openById(properties_().getProperty('TM_SHEET_ID'));
}

function cells_(s) {
  return s.getLastRow() > 1 ? s.getRange(2, 1, s.getLastRow() - 1, s.getLastColumn()).getValues() : [];
}

function ensure_(s, n) {
  if (n > s.getMaxRows()) s.insertRowsAfter(s.getMaxRows(), Math.max(96, n - s.getMaxRows()));
}

function append_(s, row) {
  const n = s.getLastRow() + 1;
  ensure_(s, n);
  s.getRange(n, 1, 1, row.length).setValues([row]);
}
function readStations_(s) {
  const m = new Map();
  for (const r of cells_(s)) {
    const x = json_(r[5], null);
    if (!x || x.id !== r[0]) fail_('STORAGE_STATIONS');
    m.set(x.id, x);
  }
  return m;
}
function writeStations_(sh, m) {
  const a = [...m.values()].map(x => [x.id, safe_(x.name), safe_(x.address), x.seen, x.hours_checked || '', JSON.stringify(x)]);
  ensure_(sh, a.length + 1);
  if (a.length) sh.getRange(2, 1, a.length, 6).setValues(a);
  const old = sh.getLastRow() - 1;
  if (old > a.length) sh.getRange(a.length + 2, 1, old - a.length, 6).clearContent();
}
function row_(ms, name, stations, errors, c) {
  const l = local_(ms),
    a = stations.filter(s => s.open && validPrice_(s.price) && included_(s,c));
  const prices = Object.fromEntries(a.map(s => [s.id, s.price]));
  return [Math.floor(ms / TM.step), ms, l.day, l.slot, name || '',
    name ? a.length >= 3 ? 'OK' : 'THIN' : errors[0] || 'NO_PROVIDER',
    stations.length, a.length, q_(a.map(s => s.price), .1) ?? '', JSON.stringify(prices), c.generation];
}

// A snapshot stores sparse pairs (index, price). The dictionary is committed before the row.
// Beyond the dictionary ceiling, store an explicit id in the pair instead.
function packSnapshot_(row,ctl) {
  const keys=ctl.keys || (ctl.keys=[]);
  const pairs=[];
  for (const [id,p] of Object.entries(json_(row[9],{}))) {
    let k=keys.indexOf(id);
    if (k<0 && keys.length<480) k=keys.push(id)-1;
    pairs.push(k<0 ? id : k,p);
  }
  row[9]=JSON.stringify(pairs);
}

function pricesFrom_(value,keys) {
  const data=json_(value,{});
  if (!Array.isArray(data)) return data;
  if (data.length%2) fail_('PRICE_VECTOR');
  const prices={};
  for (let i=0;i<data.length;i+=2) {
    const id=typeof data[i]==='string' ? data[i] : keys[data[i]];
    if (!id || !validPrice_(data[i+1])) fail_('PRICE_VECTOR');
    prices[id]=data[i+1];
  }
  return prices;
}

function records_(rows,keys=[]) {
  return rows.map(r => ({
    bucket: Number(r[0]),
    ms: Number(r[1]),
    day: String(r[2]),
    slot: Number(r[3]),
    provider: r[4],
    status: r[5],
    reported: Number(r[6]),
    open: Number(r[7]),
    p10: typeof r[8] === 'number' ? r[8] : null,
    prices: pricesFrom_(r[9],keys)
  })).sort((a, b) => a.ms - b.ms);
}
function initialize_(ss) {
  const p=properties_(), old=p.getProperty('TM_SHEET_ID');
  if (!ss || old && old!==ss.getId()) fail_('BOUND_SHEET_REQUIRED');
  if (!old && [...Object.keys(HEAD),'Dashboard'].some(name=>ss.getSheetByName(name))) fail_('NEW_SHEET_REQUIRED');
  ss.setSpreadsheetTimeZone(TM.tz);
  p.setProperty('TM_SHEET_ID',ss.getId());
  for (const [name,head] of Object.entries(HEAD)) {
    const sh=ss.getSheetByName(name) || ss.insertSheet(name);
    if (!sh.getLastRow()) {
      sh.getRange(1,1,1,head.length).setValues([head]);
      if (name!=='State') sh.setFrozenRows(1);
    } else if (name!=='State' && JSON.stringify(sh.getRange(1,1,1,head.length).getValues()[0])!==JSON.stringify(head))
      fail_('WRONG_SHEET_SCHEMA');
  }
  const cfg=ss.getSheetByName('Config');
  cfg.getRange('B8:B9').setNumberFormat('@');
  if (cfg.getLastRow()===1) cfg.getRange(2,1,DEFAULTS.length,3).setValues(DEFAULTS);
  cfg.setColumnWidth(1,225);
  cfg.setColumnWidth(2,205);
  cfg.setColumnWidth(3,515);
  ss.getSheetByName('Snapshots').getRange('C:C').setNumberFormat('@');
  ss.getSheetByName('Stations').setColumnWidth(3,300);
  const board=ss.getSheetByName('Dashboard') || ss.insertSheet('Dashboard',0);
  styleBoard_(board);
  if (!board.getLastRow()) board.getRange(1,1,2,2).setValues([
    ['TANKMONITOR','Start'],['Einrichtung','TM_LAT, TM_LNG und TM_STATE setzen. Dann collect ausführen.']]);
  ss.setActiveSheet(board);
}

function context_(ss,c,p) {
  // The actual comparison, including geographic inputs, never goes into Control or JSON.
  const signature=JSON.stringify([TM.version,c.lat,c.lng,c.area,c.region,c.radius_km,c.fuel,c.tank_from,
    c.tank_to,c.excluded_station_ids,c.unavailable_98_ids,c.confirmed_super_plus_ids,c.extra_closed_dates]);
  const prev=json_(p.getProperty('TM_CONTEXT'),{});
  if (signature!==prev.signature) {
    c.generation=(prev.generation||0)+1;
    const value=JSON.stringify({signature,generation:c.generation});
    if (value.length>7800) fail_('CONFIG_TOO_LARGE');
    p.setProperty('TM_CONTEXT',value);
  } else c.generation=prev.generation;
  const ctl=json_(ss.getSheetByName('Control').getRange('A2').getValue(),{});
  if (ctl.generation===c.generation) return ctl;
  return {generation:c.generation,fail:ctl.fail||{},tk_last:ctl.tk_last||0};
}

function saveControl_(ss,ctl) {
  ss.getSheetByName('Control').getRange('A2').setValue(sizeCheck_(JSON.stringify(ctl)));
}

function prune_(sh,col,threshold) {
  const n=sh.getLastRow()-1;
  if (n<1) return;
  const times=sh.getRange(2,col,n,1).getValues();
  let count=0;
  while (count<n && Number(times[count][0])<threshold) count++;
  if (count) sh.deleteRows(2,count);
}

function loadRows_(ss,c,m,now,ctl) {
  const raw=cells_(ss.getSheetByName('Snapshots')).filter(r=>r[10]===c.generation && r[1]>=now-TM.retention*TM.day);
  const live=records_(raw,ctl.keys);
  const firstDay=live[0]?.day;
  const before=readHistory_(cells_(ss.getSheetByName('History')),c,now).filter(r=>r.day<firstDay);
  return mapHistorical_([...before,...live],m);
}

function logs_(ss,c) {
  return cells_(ss.getSheetByName('Forecasts')).filter(r=>r[1]===c.generation).map(r=>json_(r[4],null));
}

function saveForecast_(ss,c,f,logs) {
  if (!f || logs.some(a=>a.revision===f.revision)) return;
  f.available=Date.now();
  append_(ss.getSheetByName('Forecasts'),[f.available,c.generation,f.issue,f.revision,sizeCheck_(JSON.stringify(f))]);
}

function latestRow_(sh) {
  const n=sh.getLastRow();
  return n>1 ? sh.getRange(n,1,1,11).getValues()[0] : null;
}

function readFeedback_(ss,c) {
  return cells_(ss.getSheetByName('Feedback')).filter(r=>r[1]===c.generation)
    .map(r=>({ms:r[0],revision:r[2],client:r[3],pick:r[4],reason:r[5]}));
}

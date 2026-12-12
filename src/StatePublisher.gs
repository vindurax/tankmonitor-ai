function validateState_(s) {
  if (s.schema !== 5 || !s.revision || !s.asof || !s.decision) fail_('STATE_INVALID');
  const plan = s.station_plan,
    options = flatten_(plan);
  for (const o of [...options, ...plan.current, ...plan.unverified]) {
    if (!plan.directory[o.ref] || !Number.isFinite(o.target_eur)) fail_('STATE_REFERENCE');
  }
  if (s.decision.pick && !options.some(o => o.key === s.decision.pick)) fail_('STATE_PICK');
  return sizeCheck_(JSON.stringify(s));
}

function publish_(ss, c, s, ctl, p) {
  const data = validateState_(s);
  const sh = ss.getSheetByName('State');
  if (ctl.sheetRev !== s.revision || ctl.exportEnabled !== c.export_json) {
    sh.getRange('A1').setValue(data);
    sh.getRange('A2').setValue(s.source);
    board_(ss, s);
    SpreadsheetApp.flush();
    ctl.sheetRev = s.revision;
  }
  ctl.exportEnabled = c.export_json;
  if (!c.export_json) {
    sh.getRange('A3').setValue('INAKTIV · vorherige Datei nicht mehr verwenden');
    ctl.driveRev = null;
    return;
  }
  if (ctl.driveRev === s.revision) return;
  const id = p.getProperty('TM_JSON_ID');
  let file;
  if (id) {
    file = DriveApp.getFileById(id);
    if (file.isTrashed()) fail_('STATE_FILE_TRASHED');
    if (file.getSharingAccess() !== DriveApp.Access.PRIVATE) fail_('DRIVE_NOT_PRIVATE');
    file.setContent(data);
  } else {
    file = DriveApp.createFile(TM.file, data, MimeType.PLAIN_TEXT);
    p.setProperty('TM_JSON_ID', file.getId());
  }
  sh.getRange('A3').setValue(file.getUrl());
  SpreadsheetApp.flush();
  ctl.driveRev = s.revision;
}

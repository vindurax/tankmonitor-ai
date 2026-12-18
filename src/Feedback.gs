/** Optional, separate spreadsheet. No code, URLs, prices or timestamps are accepted as input. */

function installFeedback_(ss, p) {
  let inbox;
  if (p.getProperty('TM_INBOX_ID')) inbox = SpreadsheetApp.openById(p.getProperty('TM_INBOX_ID'));
  else {
    inbox = SpreadsheetApp.create('Tankmonitor · KI-Rückmeldungen');
    p.setProperty('TM_INBOX_ID', inbox.getId());
    const tab = inbox.getSheets()[0];
    tab.setName('Inbox');
    tab.getRange(1, 1, 1, 4).setValues([['revision', 'client', 'pick', 'reason']]);
    tab.getRange('A:D').setNumberFormat('@');
    tab.setFrozenRows(1);
  }
  ss.getSheetByName('State').getRange('A4').setValue(inbox.getUrl());
}

function feedbackValid_(row, f, accepted, now) {
  const [revision, client, pick, reason] = row;
  if (!f ||
      revision !== f.revision ||
      !['chatgpt', 'gemini', 'claude', 'other'].includes(client) ||
      !['same', 'market', 'hours', 'fuel', 'weather', 'policy', 'other'].includes(reason) ||
      !/^D[0-6][ABRN]$/.test(pick) ||
      !f.primary.pick ||
      !f.primary.picks[pick] ||
      f.available > now ||
      now > f.due + 25 * 60000 ||
      now - f.received > TM.maxAge) return false;
  const start = k => timeOn_(addDay_(f.day, Number(k[1])), f.primary.picks[k][1]);
  if (now >= Math.min(start(pick), start(f.primary.pick))) return false;
  return !accepted.some(v => v.client === client && v.issue === f.issue);
}

function ingest_(ss, c, p, ctl, logs, now) {
  const id = p.getProperty('TM_INBOX_ID');
  ctl.feedback = !!id;
  if (!id) return;
  try {
    const sh = SpreadsheetApp.openById(id).getSheetByName('Inbox');
    const end = sh.getLastRow();
    if (end <= 1) return;
    const start = Math.max(2, end - 99);
    const rows = sh.getRange(start, 1, end - start + 1, 4).getValues();
    const accepted = readFeedback_(ss, c).map(v => ({
      ...v,
      issue: logs.find(f => f.revision === v.revision)?.issue
    }));
    for (const row of rows) {
      const f = logs.find(x => x.revision === row[0]);
      const received = Math.max(now, Date.now());
      if (!feedbackValid_(row, f, accepted, received)) continue;
      append_(ss.getSheetByName('Feedback'), [received, c.generation, ...row]);
      accepted.push({
        issue: f.issue,
        client: row[1]
      });
    }
    ctl.feedbackError = null;
  } catch (e) {
    ctl.feedbackError = 'INBOX_UNAVAILABLE';
  }
}

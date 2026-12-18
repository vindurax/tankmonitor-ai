function styleBoard_(sh) {
  sh.setHiddenGridlines(true);
  sh.setColumnWidth(1,208);
  sh.setColumnWidth(2,670);
  sh.setFrozenRows(2);
  sh.setRowHeights(1,17,40);
  sh.getRange(1,1,17,2).setFontFamily('Arial').setVerticalAlignment('middle').setWrap(true)
    .setBackground('#f3f6f7').setFontColor('#102e3b');
  sh.getRange(1,1,1,2).setBackground('#103544').setFontColor('#ffffff').setFontSize(15).setFontWeight('bold');
  sh.getRange(2,1,1,2).setBackground('#d1efe5').setFontSize(12).setFontWeight('bold');
  sh.getRange(3,1,15,1).setFontWeight('bold');
  sh.getRange(8,1,1,2).setBackground('#dbe6ec');
  sh.getRange(14,1,1,2).setBackground('#dbe6ec');
  sh.setRowHeights(3,3,58);
}

function fmtPrice_(p) {
  return Number.isFinite(p) ? p.toFixed(3).replace('.',',')+' €/l' : '–';
}

function fmtCt_(v) {
  return Number.isFinite(v) ? v.toFixed(1).replace('.',',')+' ct/l' : '–';
}

function describe_(s,o) {
  if (!o) return '–';
  const station=s.station_plan.directory[o.ref];
  const time=o.window ? o.date+' · '+o.window.join('–') : 'Beobachtung';
  const flag=s.settings.fuel==='super_plus' ? (o.confirmed ? ' · ROZ 98 bestätigt' : ' · ROZ 98 prüfen') : '';
  return time+' · '+station.name+', '+station.address+' · '+
    (flag ? 'ca. ' : '')+fmtPrice_(o.target_eur)+flag;
}

function scheduleText_(state) {
  return state.schedule_advice.map(x=>x.from+' → '+x.to+' Uhr prüfen. An '+x.material_days+'/'+x.days+
    ' Tagen früher günstiger, Ø '+fmtCt_(x.mean_opportunity_ct)+' über alle Tage.').join(' ') ||
    'Kein belastbarer Verschiebungsvorschlag';
}

function board_(ss,s) {
  const options=flatten_(s.station_plan), chosen=options.find(o=>o.key===s.decision.pick);
  const alt=chosen && options.find(o=>o.date===chosen.date && o.ref!==chosen.ref && !o.key.endsWith('N'));
  const next=options.find(o=>o.key===s.decision.next);
  const repl=options.find(o=>o.key==='D0R');
  const ev=s.evaluation, stats=ev.economics?.verified||ev.decisions;
  const stamp=iso=>iso ? Utilities.formatDate(new Date(iso),TM.tz,'dd.MM.yyyy HH:mm')+' Uhr' : '–';
  const model=s.settings.fuel==='super_plus' ? 'ROZ 98 geschätzt aus E5 + '+fmtCt_(s.settings.offset_eur*100)
    : s.settings.base.toUpperCase();
  const reasons={
    NO_WINDOW:'Kein belastbares Fenster',OBSERVATIONS_ONLY:'Nur aktuelle Beobachtungen',
    NO_TODAY:'Heute kein erreichbares Fenster',VERIFY_98:'Angebot vor der Fahrt prüfen',
    LIMITED_EVIDENCE:'Datenbasis eingeschränkt',FUTURE_UNCONFIRMED:'Späteres Angebot ungeprüft',
    NO_COMPARISON:'Kein Vergleichsfenster',DEADLINE:'Letzter möglicher Tag',
    NO_ERROR_ESTIMATE:'Fehlerschätzung fehlt noch',
    PRICE_ADVANTAGE:'Warten lohnt sich laut Modell',WITHIN_ERROR:'Vorteil innerhalb des Modellfehlers',
    WEAK_ANCHOR:'Preisniveau unsicher',NO_MATERIAL_GAIN:'Kein ausreichender Wartevorteil'
  };
  const previous=s.provider.observation;
  const basis=previous ? (previous.source==='tankerkoenig' ? 'Tankerkönig' : 'TankPuls')+
    ' · '+Math.floor(previous.age_seconds/60)+' Min. alt bei Berechnung · ' : '';
  const lines=[
    ['TANKMONITOR',model],
    ['Lokales Urteil',s.decision.action.replace(/_/g,' ')+'   ·   '+(reasons[s.decision.reason] || s.decision.reason)],
    ['Planfenster',describe_(s,chosen)],
    ['Andere Station',describe_(s,alt)],
    next && next!==chosen ? ['Früher günstig',describe_(s,next)] : ['Später heute',describe_(s,repl)],
    ['Beobachtet',previous ? 'Abruf ausgefallen · eingeschränkte Datenbasis · vor der Fahrt neu prüfen' : describe_(s,s.station_plan.current[0])],
    ['Preisvergleich','Jetzt minus Plan '+fmtCt_(s.decision.vs_now_ct)+' · Heute minus später '+fmtCt_(s.decision.advantage_ct)],
    [previous ? 'LETZTER PREISSTAND' : 'DATENSTAND',basis+stamp(s.last_fetch)+'   ·   neu prüfen ab '+stamp(s.valid_until)],
    ['Abdeckung','Abrufe 24 h '+s.quality.coverage24_pct+' %   ·   Preisfenster '+(s.quality.price_coverage24_pct ?? '–')+' %   ·   '+s.quality.days+' Profiltage   ·   '+s.stats.open+' nutzbare Preise'],
    ['Datenqualität',[s.quality.grade,...s.quality.flags,...s.provider.errors].join(' · ')],
    ['Aufgabenzeiten',scheduleText_(s)],
    ['Aufwärmphase',s.history_status ? 'Import offen '+s.history_status.remaining+' · übersprungen '+s.history_status.skipped : 'Lokale Messreihe'],
    ['Quelle',s.source],
    ['AUSWERTUNG',stats.n+' Entscheidungen aus '+stats.days+' Tagen   ·   '+stats.missing+' nicht prüfbar'],
    ['Mehrpreis im Rückblick',fmtCt_(stats.regret_ct)+' · 50 l '+(stats.euro ? stats.euro[1].toFixed(2).replace('.',',')+' €' : '–')+' · Verfügbarkeit '+(ev.availability_pct??'–')+' %'],
    ['Vergleichsmodell C',fmtCt_(ev.shadow_vs_primary.delta_ct)+' zum Basismodell   ·   '+ev.shadow_vs_primary.days+' Zieltage'],
    ['Hinweis','Positiver Preisvergleich bedeutet einen Vorteil für die spätere Option. Vor Abfahrt neu prüfen.']
  ];
  ss.getSheetByName('Dashboard').getRange(1,1,lines.length,2).setValues(lines.map(r=>r.map(safe_)));
}

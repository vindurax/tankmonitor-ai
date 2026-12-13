# Auftrag: Tankmonitor 2.3.0

Du entwickelst dieses Repository von 2.2.0 auf 2.3.0 weiter. Antworte auf Deutsch.

## 1. Vor dem Ändern

1. Lies `AGENTS.md` und alle dort genannten Dateien, danach `docs/AUDIT-2.2.0.md`. `AGENTS.md` hat Vorrang. Widerspricht dieser Auftrag einer Invariante, frage nach.
2. Führe `npm test` und `node docs/audit-2.2.0/repro.js` aus (Node.js ab 22). Erwartet: 70/70 und A bis E `OFFEN`. F ist nur eine Information.
3. Kannst Du keinen Code ausführen oder fehlt Node 22, sage das zuerst. Melde nie Tests als bestanden, die Du nicht ausgeführt hast.

## 2. Arbeitspakete

Die Referenzlösungen wurden am 13.12.2026 in einer Kopie erprobt: 70/70 Tests, A bis E behoben. Neue Regressionstests, Dashboard-Text für den neuen Grund und Doku sind noch zu schreiben. Ergänze je Paket Tests in `tests/release-2.3.test.js`, die ohne den Fix fehlschlagen.

### P1-A · Geschlossene Nacht mit Stationen ohne Preis

`src/ApiClient.gs`, `chooseProvider_`. Ohne offenen Preis gilt der Abruf nur als Erfolg, wenn keine Station offen ist und mindestens die Hälfte `closed` meldet.

```js
if (!open && (a.some(s => s.open) || 2 * a.filter(s => s.closed === true).length < a.length)) fail_('NO_OPEN_PRICES');
```

Die Hälfte ist eine bewusste Heuristik: Ein überwiegend leerer Feed soll weiter Backoff und Reserve auslösen.
Tests: 5 zu + 1 `no_prices` = Erfolg. 3 + 3 = Erfolg. 1 zu + 5 `no_prices` = Fehler. Offene Station ohne gültigen Preis + Rest zu = Fehler. Alle zu = Erfolg.

### P1-B · `timeOn_`

`src/Common.gs`:

```js
function timeOn_(day,minute) {
  const guess = Date.parse(day+'T'+slotStr_(minute)+':00Z');
  const l = local_(guess);
  return guess+((dayNum_(day)-dayNum_(l.day))*1440+minute-l.minute)*60000;
}
```

Tests: Sommer, Winter und beide Umstellungstage, Minuten 300, 540, 1320, 1380. Zusätzlich ein Lauf mit `task_times = 09:00,22:00` im Sommer, dessen Prognose bewertet wird.

### P1-C · Kein `ABWARTEN` ohne Fehlerschätzung

- `src/AiPayloadBuilder.gs`: `const noise = d.days >= 5 ? d.mae_ct : a.diag.mae_ct;` (ohne `|| 0`).
- `src/DecisionPolicy.gs`, `choose_`, vor dem `PRICE_ADVANTAGE`-Zweig:

```js
} else if (gain > 0 && gain >= c.wait_ct && noiseCt === null) {
  reason = 'NO_ERROR_ESTIMATE';
```

- `action` bleibt dabei `OPTIONAL_TANKEN`. Vorsicht: `gain > null` ist in JavaScript wahr, der Zweig muss davor stehen.
- `src/Dashboard.gs`: Text „Fehlerschätzung fehlt noch“. `docs/STATE.md`: neues Paar und `noise_ct = null`. `ARCHITECTURE.md`, Schritt 6, anpassen.
- In `examples/thin.json` und `examples/warmup.json` wird `noise_ct` zu `null`.

### P1-D · Regelbrüche in den KI-Tasks, nicht im Code

Vorgabe des Projektinhabers: Der JavaScript-Code bleibt frei von gesetzes- und datumsbezogener Logik. Kein Stichtag, kein neues Config-Feld, keine Konstante.

- Füge den Text aus `docs/audit-2.2.0/Task-Zusatz-Regelbruch.txt` in `Task-Instruktionen.txt` ein, vor dem Absatz zur Selbstprüfung. Kopfzeile auf 2.3 setzen. Wortlimit der Task-Ausgabe beibehalten.
- README und `ARCHITECTURE.md`: kurz festhalten, dass das lokale Urteil Regelbrüche nicht kennt, die KI-Tasks sie prüfen und ohne KI `deadline` als manuelle Begrenzung dient. `deadline` muss danach wieder geleert werden.
- Keine aktuellen Gesetzesdaten in Code, Task-Text oder README schreiben.

### P2-E · Stillstand sichtbar machen

`src/Main.gs`, `runCollector_`:

```js
const ss = sheet_(),
  p = properties_();
let c, ctl;
try {
  c = config_(ss);
  ctl = context_(ss, c, p);
} catch (e) {
  ss.getSheetByName('Dashboard').getRange(2, 1, 1, 2).setValues([['SAMMLER GESTOPPT', code_(e) + ' · Urteil darunter ist veraltet']]);
  throw e;
}
```

Nur bereinigte Codes ausgeben. `Control!A2` in diesem Fehlerfall nicht schreiben, es enthält das Stationsverzeichnis. Teste auch, dass die nächste erfolgreiche Messung den Hinweis ersetzt.

### P2-F · Mail in Berliner Zeit

`src/Notifications.gs`, `opportunity_`: `Utilities.formatDate(new Date(s.last_fetch), TM.tz, 'dd.MM.yyyy HH:mm') + ' Uhr'`.

### P3 · Dokumentation

- `docs/DATENMODELL.md`: Format von `Snapshots.status` an den Code angleichen.
- `docs/INSTALLATION.md`: Statuswerte `open`, `closed`, `no_prices` und die neue Nachtregel beschreiben. Den Abschnitt zum Update um 2.2.0 → 2.3.0 ergänzen, einschließlich Erneuern des privaten Task-Textes.
- `AGENTS.md`: Audit 2.2.0 verlinken, als historisches Dokument.
- `CHANGELOG.md`: Befunde mit Namen statt nur Buchstaben, Wirkung für Nutzer, Kompatibilität.
- `ROADMAP.md`: Übergabe nach `AGENTS.md`, mit ausgeführten Befehlen und offenen Punkten.
- `docs/VALIDATION.md`: neuer Prüfstand. Ältere Ergebnisse als historisch belassen.

## 3. Version und Kompatibilität

- `TM.version` und `package.json` auf `2.3.0`, README-Kopf anpassen.
- `TM.dataFormat = 1` und Schema 5 bleiben. Neu sind nur der Grund `NO_ERROR_ESTIMATE` und `noise_ct = null`, beides im Changelog nennen. Ein Update darf keine neue Generation auslösen (Test).
- Danach `npm run build`, `npm run examples`, JSON-Diff prüfen, `npm test`. `dist/` nie von Hand ändern.

## 4. Nicht Teil von 2.3.0

Audit-Befund F (Plan in geschlossenen Nächten), Wochenendprofil, Warteschwelle, Modell C, Importwiederholung, Alias-Bewertung, CI-Umbau, Refactoring. Offene Punkte nur in die Roadmap. Die Audit-Dateien und `repro.js` nicht ändern. Nicht veröffentlichen oder deployen.

## 5. Fertig, wenn

- `npm test` vollständig grün ist, inklusive neuer Tests,
- `node docs/audit-2.2.0/repro.js` mit Exit-Code 0 endet,
- `selfTest` weiter 45 Prüfungen meldet (bei Änderung alle Doku-Stellen anpassen),
- Build und Beispiele reproduzierbar sind.

## 6. Abgabe

Liefere das vollständige Repository als ZIP, dazu: geänderte Dateien mit je einem Satz, ausgeführte Befehle mit echtem Ergebnis, Abweichungen von diesem Auftrag und was nur im Google-Konto geprüft werden kann.

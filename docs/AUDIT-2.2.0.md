# Audit Tankmonitor 2.2.0

Stand 13.12.2026 · externes KI-Audit (Claude). Historisches Dokument, unverändert aufbewahren. Den Bearbeitungsstand führen `CHANGELOG.md` und `ROADMAP.md`.

## Prüfumfang

Ausgangsstand: Archiv 2.2.0, Node.js 22, `npm test` 70/70, `dist/` synchron. Nicht geprüft: echtes Google-Konto, Live-APIs, Laufzeiten, Limits von TankPuls. Das Audit zu 2.1.0 war dem Prüfer bekannt.

## Reproduktion

```sh
npm test
node docs/audit-2.2.0/repro.js
```

Das Skript nutzt `tests/harness.js`, läuft offline und endet mit Exit-Code 1, solange A bis E offen sind. Das Harness bildet Apps Script nur simuliert nach.

## Befunde

### A · Hoch · Eine Station ohne Preise macht die Nacht zum Anbieterfehler

- **Ort:** `src/ApiClient.gs`, `chooseProvider_`.
- **Schritte:** 20:45 UTC starten. Von 22 bis 06 Uhr melden 5 Stationen `closed`, eine meldet dauerhaft `no_prices`. Alle 15 Minuten `collect`.
- **Ist:** `NO_OPEN_PRICES` mit Backoff, erste Daten erst 09:45 Uhr.
- **Soll:** erste Daten ab 06:00 Uhr.
- **Ursache:** Erfolg ohne Preis verlangt `every(closed)`.

### B · Hoch · `timeOn_` liefert am Abend den Folgetag

- **Ort:** `src/Common.gs`.
- **Schritte:** `timeOn_('2026-07-10', 1320)` und zurück mit `local_`.
- **Ist:** 11.07. 22:00 Uhr. Im Winter ab 23:00 Uhr.
- **Soll:** derselbe Kalendertag.
- **Ursache:** Korrektur nur über die Tagesminute, ohne Datumswechsel.
- **Wirkung:** `task_times` bis 22:00 ist zulässig. Solche Läufe werden falsch terminiert und nicht bewertet. Bei `tank_to = 23` ist auch die Prüfung von Rückmeldungen betroffen.

### C · Hoch · `ABWARTEN` ohne Fehlerschätzung

- **Ort:** `src/AiPayloadBuilder.gs`, `build_`, und `choose_`.
- **Schritte:** fünf Tage synthetische Historie (vier Profiltage), Preise fallen täglich um 25 Tausendstel.
- **Ist:** `READY`, `ABWARTEN`, `noise_ct = 0`. Mit einem Tag mehr und gleichem Vorteil `TANKEN` (`WITHIN_ERROR`).
- **Soll:** kein `ABWARTEN`, `noise_ct = null`.

### D · Mittel · Stiller Ausfall

- **Ort:** `src/Main.gs`, `runCollector_`. `config_` und `context_` liegen vor dem `try`.
- **Schritte:** einmal erfolgreich sammeln, `radius_km = abc` setzen, erneut `collect`.
- **Ist:** Dashboard zeigt unverändert das alte Urteil.
- **Soll:** Dashboard nennt Stillstand und Fehlercode, `Control!A2` bleibt unbeschädigt.

### E · Niedrig · UTC-Zeitstempel in der Alarm-Mail

- **Ort:** `src/Notifications.gs`, `opportunity_`.
- **Ist:** `Stand 2026-12-10T10:15:00.000Z`.
- **Soll:** `Stand 10.12.2026 11:15 Uhr`.

### F · Mittel · Geschlossene Nacht entfernt den Plan für Folgetage

- **Ort:** `src/AiPayloadBuilder.gs`, `analysis_`: `THIN` steht in `blocked`.
- **Ist:** Ist die letzte Messung `THIN`, enthält `days_ahead` keine Tage.
- **Offen:** Braucht eine Entwurfsentscheidung zu Preisankern. Nicht Teil von 2.3.0.

### G · Fachlich · Regelbrüche im Markt

Das Modell schreibt vergangene Muster bis zu sechs Tage fort. Gesetzes- oder Steueränderungen kennt es nicht. Stand 13.12.2026: Der Bundestag hat am 11.12. das Ende der 12-Uhr-Regel zum 01.01.2027 und einen Preisdeckel beschlossen, die Zustimmung des Bundesrats stand aus ([dpa-AFX bei onvista](https://www.onvista.de/news/2026/12-11-roundup-bundestag-beschliesst-spritpreisdeckel-0-10-26590758)). Zum Jahresende läuft außerdem der Tankrabatt aus ([aktiencheck](https://aktiencheck.de/artikel/bundestag-beschliesst-spritpreisdeckel-11-dezember-2026-bericht)).

**Entscheidung des Projektinhabers:** keine gesetzes- oder datumsbezogene Logik im Code. Die KI-Tasks behandeln Regelbrüche. Restrisiko: Das lokale Urteil in Dashboard und JSON und die Vorschläge zu Taskzeiten bleiben dafür blind. Der sofortige Preisalarm vergleicht aktuelle Messungen und hängt nicht von der Prognose ab. Als manuelle Begrenzung dient `deadline`.

### Kleinere Punkte (aus dem Code abgeleitet)

- `noise_ct = 0` widerspricht `docs/STATE.md` (`null` = unbekannt).
- `Snapshots.status` enthält bei Fehlern das Anbieterpräfix (`tankpuls:HTTP_503`), `docs/DATENMODELL.md` nennt nur den Code.
- Ein spät bekannter Alias `tp:` kann eingefrorene Prognosen unbewertbar machen.
- Schema 5 blieb trotz entferntem `distance_m` und geänderter Abrufquote.
- Die Buchstaben A–D bedeuten in README/Roadmap anderes als A–E in Changelog und Prüfbericht.
- Kein Beispiel der TankPuls-Antwort, `status: no_prices` ist nicht beschrieben.
- Weiter offen: Wochenendprofil, Wiederholung bei Importfehlern, SHA-Fixierung der CI-Actions, Laufzeitmessung.

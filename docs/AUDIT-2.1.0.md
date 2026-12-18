Ich entpacke das Repository und lese zuerst die Dokumentation, danach Code, Tests und CI, ohne etwas zu ändern.

Alle 48 Tests laufen lokal durch. Jetzt lese ich den Quellcode vollständig.

Die Doku und der Code sind gelesen. Grüne Tests beweisen die verdächtigen Stellen noch nicht, deshalb stelle ich sie jetzt mit dem vorhandenen Testharness nach, außerhalb des Repositories.

`timeoutSeconds` steht in der offiziellen Referenz, das ist also kein Fund. Jetzt noch die Kontingente und die CI-Actions.

# Audit Tankmonitor 2.1.0

Der Code ist sorgfältig gebaut, vor allem bei Kausalität, Wiederanlauf und Umgang mit Schlüsseln. Zwei Fehler können das Produkt aber für reale Nutzer weitgehend lahmlegen. `npm test` läuft mit 48/48 durch (Node 22), und `dist/` entspricht `src/`. Geändert habe ich nichts, und in einem echten Google-Konto oder gegen die Live-APIs habe ich nicht getestet.

## 1. Verständnis-Check

Tankmonitor ist ein an ein Google Sheet gebundenes Apps-Script, das alle 15 Minuten Spritpreise im Umkreis sammelt (TankPuls, optional Tankerkönig) und entscheidet, ob man heute tanken oder auf ein günstigeres Stundenfenster in den nächsten sechs Tagen warten sollte. Die Ergebnisse gehen in Dashboard, private JSON-Datei für KI-Tasks und optional E-Mail; Prognosen werden eingefroren und später gegen echte Preise bewertet. Die Module in `src/` trennen Ablauf, Anbieter, Modell, Speicherung und Ausgabe und werden zu einer Datei in `dist/` gebündelt. Laut `AGENTS.md` gilt: nie rückdatieren, Preise in ganzen Tausendstel Euro, ROZ 98 nie erraten, Modell C nur im Schattenbetrieb, keine Seiteneffekte beim Laden, keine privaten Daten ins Repo, keine npm-Abhängigkeiten, Nutzerdoku auf Deutsch.

## 2. Lücken in der Dokumentation

Zweck und Regeln waren ohne Rückfragen verständlich. Gefehlt hat mir:

- **Internes Datenmodell:** Die Felder in `Control!A2`, die Tabellenspalten und das JSON in `Forecasts` sind nirgends zusammenhängend beschrieben. Für Wartung ist das die größte Lücke.
- **Abdeckungsschwellen:** Unter 85 % wird die Qualität eingeschränkt, unter 80 % gibt es keine Prognose (außer mit Import). Beides fehlt in `ARCHITECTURE.md`, ebenso dass die Nacht mitzählt.
- **`docs/STATE.md`:** Die Werte von `decision.action` und `decision.reason` fehlen, das Flag `TANKPULS_KEY_INVALID` auch. Unbeschrieben sind unter anderem `source`, `special_dates`, `profile_since` und `history_status`.
- **Versionseinträge:** `AGENTS.md` verlangt sie und Übergabenotizen, nennt aber keinen Ort dafür. Ein Changelog gibt es nicht.
- **Unklare Formulierungen:** „Ein erreichtes Wochenendprofil ist bei sieben Tagen unmöglich“ meint wohl „ein eigenes“. „Vorschläge zu den Taskzeiten“ (README) kann Tankempfehlungen oder Zeitverschiebungen meinen.
- **Orientierung:** `AGENTS.md` verlinkt `INSTALLATION.md`, `VALIDATION.md` und `DATA-NOTICE.md` nicht. Dass `Task-Instruktionen.txt` ein Prompt für externe KIs ist und keine Entwickleranweisung, merkt man erst beim Lesen.

## 3. Funde

### Kritisch

**A. Nächtliche Schließungen blockieren Prognosen** (`AiPayloadBuilder.gs`, `analysis_`)
Die 24-h-Abdeckung zählt nur Messungen mit mindestens 3 offenen Stationen, teilt aber durch alle 96 Viertelstunden. In der Simulation:

| Nachts weniger als 3 Stationen offen | Abdeckung | Ergebnis |
|---|---|---|
| nie | 100 % | `ABWARTEN` möglich |
| 0–4 Uhr | 83 % | eingeschränkt, nie `ABWARTEN` |
| 0–5 Uhr | 79 % | `DATENLAGE_UNZUREICHEND` |
| 23–6 Uhr | 71 % | `DATENLAGE_UNZUREICHEND` |

In ländlichen Gegenden bliebe das dauerhaft so, sobald importierte Tage aus dem Trainingsfenster gefallen sind.

**B. „Alles geschlossen“ gilt als Anbieterfehler** (`ApiClient.gs`, `chooseProvider_`)
`NO_OPEN_PRICES` löst exponentiellen Backoff bis 4 Stunden aus. Bei Schließung von 22 bis 6 Uhr kam die nächste erfolgreiche Abfrage in der Simulation erst um **09:45**. Der 09:00-Task hätte keine aktuellen Daten. Das betrifft Suchgebiete, in denen nachts gar keine Station offen ist.

### Hoch

**C. Eine ROZ-98-Bestätigung löscht faktisch die Historie** (`SheetRepository.gs`, `context_`)
`confirmed_super_plus_ids` steckt in der Generationssignatur. Nach Eintragen einer ID sprang der Stand von 7 Profiltagen, 99 %, `READY` auf 0 Tage, 1 %, `WARMUP`. `INSTALLATION.md` erwähnt die Trennung bei „Stationslisten“, die README fordert aber ohne Warnung zum Eintragen auf. Die Bestätigung ändert die gesammelten Preise in der Regel nicht (nur bei über 80 Stationen die Auswahl). Auch `extra_closed_dates`, die Tankzeiten und jedes Versionsupdate setzen zurück.

**D. Der Standort lässt sich aus dem Export berechnen**
State und JSON enthalten Stationsadressen und `distance_m` zum privaten Mittelpunkt. Aus drei synthetischen Distanzen habe ich den Punkt auf 0,3 m genau rekonstruiert. Die Stationskoordinaten ergeben sich aus den Adressen. Mit nur zwei Stationen bleiben zwei Kandidaten. Die Datei geht an ChatGPT oder Gemini, während die Doku nur von Rückschlüssen auf die „Region“ spricht.

**E. Ein einzelnes Datum in `extra_closed_dates` stoppt den Sammler**
Die Zelle ist nicht als Text formatiert (anders als `deadline` und `task_times`). Google Sheets dürfte `2026-12-24` in ein Datum umwandeln, worauf `CONFIG_LIST` folgt. Mit einem `Date`-Objekt habe ich den Fehler nachgestellt; die Umwandlung im echten Sheet solltest Du kurz prüfen. Vor den Feiertagen ist das akut.

### Mittel

- **`special_unknown` bleibt hängen** (`Stations.gs`): Ein von Tankerkönig gesetztes `true` wird per ODER weitergereicht. TankPuls erneuert zugleich `hours_checked`, sodass kein Detailabruf mehr fällig wird. Die Station fehlt dann im Plan (auf Funktionsebene über 20 Tage nachgestellt).
- **Ein Datensatz verwirft den ganzen Feed:** Zwei Stationen mit gleicher `externalId` ergaben null nutzbare Preise plus Backoff. Ein unbekannter `status` führt laut Code ebenfalls zur Ablehnung.
- **Kein eigenes Wochenendprofil im Produktivmodell:** 7 Tage enthalten nur 2 Wochenendtage, nötig sind 3. Wochenendprognosen beruhen daher vor allem auf Werktagen.
- **Laufzeitrisiko (nicht gemessen):** Privatkonten haben 90 Minuten Trigger-Laufzeit pro Tag. Bei 96 Vollläufen, die bis zu 28 Tage Daten verarbeiten, sind das im Schnitt unter 56 Sekunden je Lauf, die leichten Aufrufe noch nicht abgezogen.
- **Verzerrte Warteentscheidung (Hypothese):** `later` ist das Minimum über sechs Tage und viele Stationen. Das begünstigt zufällig niedrige Schätzungen gegenüber der Schwelle von 2 ct.

### Niedrig und Testlücken

- Beim Historienimport wird eine Station schon nach einem vorübergehenden Fehler (außer 429) übersprungen.
- Der Code akzeptiert `claude` als Feedback-Client, Task-Prompt und Anleitung nennen nur ChatGPT und Gemini.
- Die CI-Actions sind nicht per SHA fixiert.
- Das Sheet-Mock im Testharness bildet keine Typumwandlung ab, und für nächtliche Schließungen habe ich keinen Test gefunden. So bleiben A, B und E trotz grüner Tests unentdeckt.

Keine Zugangsdaten im Repo gefunden. Der 12-Sekunden-Timeout ist in Ordnung, `timeoutSeconds` steht in der offiziellen Referenz.

## 4. Was ich als Nächstes angehen würde

1. **Nachtbetrieb reparieren (A, B):** „Alle geschlossen“ als gültige Messung behandeln. Die Abdeckung danach messen, ob erfolgreich abgefragt wurde, und die Preisdichte nur im Tankzeitfenster bewerten. Dazu Regressionstests.
2. **Generation entkoppeln (C):** Nur Änderungen, die die Datenbasis verändern (Ort, Radius, Sorte), sollten trennen. Bestätigungen und Kalender wirken erst bei der Auswertung. Auch `TM.version` durch eine eigene Datenformat-Version ersetzen.
3. **Export datensparsam machen (D):** `distance_m` entfernen oder durch grobe Klassen ersetzen. Grob gerundete Werte können bei vielen Stationen immer noch viel verraten.
4. **Eingaben und Feeds robuster machen (E, `special_unknown`, Duplikate):** Zelle als Text formatieren, `Date` annehmen und einzelne fehlerhafte Stationen aussortieren statt alle.
5. **Abnahme im echten Konto mit Messwerten:** Laufzeit pro Lauf bei gefüllten 28 Tagen erfassen. Erst danach lohnt sich Arbeit an Wochenendprofil und Warteschwelle.

A bis C würde ich vor dem ersten Dauerbetrieb beheben. Wenn Du möchtest, fasse ich das Audit als Datei zum Ablegen im Repository zusammen.

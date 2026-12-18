# Roadmap

## Übergabe 2.4.1

- Keine neue Preisregel. Schema 5 und Datenformat 1 bleiben erhalten. Die vollständigen Regressionstests gehören wieder zum Release.
- Lokal unter Node.js 24.24.0 bestanden auf der Basis 128 Tests und nach `npm run build`, `npm run examples` und `npm test` alle 129 Tests. Die Migration von 2.4.0 ist zusätzlich abgedeckt.
- Die Simulation ersetzt keine Abnahme im Google-Konto. Beim nächsten regulären Lauf Modellversion und Generation prüfen. Die wirtschaftliche Bewertung der Kandidaten bleibt offen.

## Übergabe 2.4.0

- Ausgehend vom Release 2.3.1. Die vorläufige Referenz ist ein neutrales Sieben-Tage-Profil ohne harten Neustart. Tageszeiten und Stationswahl stehen im Mittelpunkt. [Modellvergleich und Reproduktion](docs/MODELLVERGLEICH.md).
- Ausgeführt mit Node.js 24.24.0 und Python 3. Basistests, `npm run build`, `npm run examples`, `npm test`, `node docs/audit-2.2.0/repro.js`, VM-Upgrade, synthetischer Lastfall, `node scripts/compare.js` mit und ohne privates Archiv, `python3 scripts/archive.py` auf einer Testarbeitsmappe, `node scripts/check-profile.js` und erneute Prüfung im entpackten ZIP. [Prüfbericht](docs/VALIDATION.md).
- Im Betrieb zuerst zwei aufeinanderfolgende Tasktermine prüfen. Vor einem Modellwechsel neue zeitlich getrennte Fälle einschließlich Enthaltungen, Warten, Wochenenden und fehlender Ergebnisse bewerten. Die wirtschaftliche Überlegenheit bleibt unbelegt. Die produktive Entscheidung ändert sich durch keinen automatischen Modellwechsel.
- Offen bleiben Apps-Script-Laufzeit und Kontingente im tatsächlichen Konto, langfristiges Tabellenwachstum, Wechsel zwischen Quellen, wiederholbare Sondertagseffekte und Nutzen der Vortagsregel bei abrupt veränderten Preiswellen. Veröffentlichung, Uhrzeiten und Installation bleiben unter Nutzerkontrolle.

## Frühere Planung

**Historischer Stand 16.12.2026 · 2.3.1 · Schema 5 · Datenformat 1.** Der Browser-Build und die Offline-Prüfungen sind fertig. Die historische Gegenprobe umfasst 27 Berliner Tagesfenster. Die [Ergebnisse](docs/VALIDATION.md) sind eine Entwicklungsstichprobe. Die Abnahme in einem echten Google-Konto steht aus.

| Bereich | Aktueller Stand | Nächster Nachweis |
| --- | --- | --- |
| A · Warteentscheidung | Produktivpfad mit Schwelle, Qualitätsgründen und Endtermin | Dokumentierte Entscheidung und nachträglicher Ist-Preis derselben Station |
| B · Validierung | Zeitgerechte Protokolle, sieben Horizonte, heutiger Kauf und Vortagsregel | Getrennte Berichte nach Aufgabenzeit und Horizont über neue Zeiträume |
| C · Adaptive Profile | Parallelbetrieb mit längerem Profil und konservativerem Neustart | Gemeinsame Tage mit tatsächlichen Abweichungen, Ausfällen und wechselnden Tagesformen |
| D · Nutzbarkeit | Bestätigtes Sortiment, Ersatzfenster, Dashboard, Mail und Zeitvorschläge | Zwei geplante Ausführungen pro aktiviertem Client und Prüfung der ersten echten Gelegenheit |

## Übergabe 2.3.1

- Annahmen und Kompatibilität stehen im [Änderungsprotokoll](CHANGELOG.md). Die Freigabe greift ausschließlich bei einer fehlenden Antwort. Die offene THIN-Frage aus dem Audit bleibt separat.
- Mit Node.js 24.24.0 ausgeführt: `npm test` vor und nach der Änderung, `npm run build`, `npm run examples`, `node --test tests/release-2.3.1.test.js`, `node docs/audit-2.2.0/repro.js`, Vergleich beider Browser-Builds in simulierten Diensten und erneute Prüfung im entpackten Release. [Prüfbericht](docs/VALIDATION.md).
- Nächste Prüfung nach dem manuellen Update im Konto: aktive Generation, Modellversion und identische Revision in State und Drive kontrollieren. Bei einer Lücke die tatsächlichen Zeitabstände, Fehlercodes, Alter und nächste erfolgreiche Messung vergleichen. Für beide Clients die aktualisierte Task-Vorlage prüfen. Offen bleiben Auslöser externer Ablehnungen, realer Triggertakt, Durchsatz der Detailabfragen und Zustellung.

## Übergabe 2.3.0

- **Grundlage und Regeln.** [Audit 2.2.0](docs/AUDIT-2.2.0.md) und [Änderungen](CHANGELOG.md). Bei fehlenden Preisen genügt die Hälfte explizit geschlossener Stationen, sofern keine offen ist. Die Fehlerschätzung kann fehlen. Eine gemessene Null bleibt gültig. KI-Tasks übernehmen die Prüfung von Regelbrüchen. Datenformat 1 und Schema 5 bleiben bestehen.
- **Ausgeführt mit Node.js 24.24.0.** Vorher `npm test` mit 70/70 und `node docs/audit-2.2.0/repro.js` mit fünf offenen Befunden (Exit 1). Nach der Umsetzung `npm run build`, `npm run examples`, Vergleich der sechs JSON-Dateien, `node --test tests/release-2.3.test.js` mit 16/16, `npm test` mit 86/86 und derselbe Audit-Aufruf mit Exit 0. Der separate Aufruf von `selfTest()` im gebündelten Skript bestand 45 Prüfungen in der Node-VM. Der [Prüfbericht](docs/VALIDATION.md) erklärt die Korrektur des Rücktests und dessen geänderten Erwartungswert.
- **Noch offen.** Audit-Fund F bleibt eine Entwurfsfrage. Ein letzter `THIN`-Abruf sperrt weiterhin den Plan für Folgetage. Vor einer Änderung die zulässige Herkunft und das Höchstalter der Preisanker festlegen. Wochenendprofil, Warteschwelle, Modell C, Importwiederholung, Bewertung später aufgelöster Stationsaliase, CI-Umbau und Refactoring bleiben außerhalb dieser Version.
- **Nachweisgrenze.** Keine Veröffentlichung oder Bereitstellung im Google-Konto. Die Offline-Prüfung umfasst weder Live-Anbieter und deren Limits noch tatsächliche KI-Recherche, Triggerlaufzeiten oder Mailzustellung.

## Historische Übergabe 2.2.0

- Grundlage war das Archiv 2.1.0 mit 48 bestandenen Tests. [Änderungen](CHANGELOG.md) und [Audit](docs/AUDIT-2.1.0.md) sind getrennt dokumentiert. Die Abrufquote umfasst Schließungen, die Preisdichte nur das Tankfenster. Eine Änderung der Auswahl behält die Rohmessungen. Entfernungsklassen sind standardmäßig aus.
- Ausgeführt mit Node.js 24.24.0 wurden `npm test` vor der Änderung, `npm run build`, `npm run examples`, `node --test tests/release-2.2.test.js`, `npm test` nach der Änderung und `git diff --check`. Die Auslieferung umfasst die sechs geprüften Beispiele und den synchronen Build. Ergebnis 70/70, dazu [simulierter Versionswechsel](docs/VALIDATION.md).
- Offen sind der reale Datumsimport im Sheet, die erste Messung nach Wiederöffnung, Freigaben, Zustellung und die Laufzeiten bei voller Historie. Kein Deployment, keine Ausführung von `npm run berlin` für dieses Release.
- Eine eigene Wochenendform im Basismodell und eine andere Warteentscheidung erst mit unabhängigen Beobachtungen prüfen. Insbesondere das Minimum vieler späterer Kandidaten gegen die tatsächlich erzielten Preise auswerten. Bis dahin bleiben sieben Tage und die voreingestellten 2 ct/l bestehen. Laufzeitoptimierung folgt auf Messungen. Für spätere Wartung bleiben Wiederholversuche bei temporären Importfehlern und die SHA-Fixierung der CI-Actions offen.

## Task-Vorlage nach 2.3.0 · Vergleich im Alltag

Die Drei-Zonen-Vorlage trennt die günstigste Planoption, eine heutige Alternative und eine frische Momentaufnahme für knappe Reichweite. VERGLEICHSLITER ist eine private Rechengröße im Prompt (Standard 50 l). Das Script erhält keine neuen Einstellungen. Geprüft mit `npm test` und einer Strukturprüfung der Vorlage. Nächster Test in beiden Clients mit einem kleinen Preisvorteil über mehrere Tage, ohne heutiges Fenster und im Warmup.

Für weitere Entwicklungszyklen vorgemerkt, noch nicht implementiert

- **Reichweite und Dringlichkeit.** Optional einen aktuell bestätigten spätesten Tankzeitpunkt oder Restreichweite mit Fahrbedarf und Reserve berücksichtigen. Veraltete Angaben verwerfen. Einmalige Angaben von der festen Konfiguration trennen.
- **Heute, bald oder später.** Neben dem günstigsten Fenster das früheste erreichbare und ein nahezu gleich günstiges früheres Fenster aus allen Kandidaten exportieren. Zeitgewinn und Mehrpreis für die persönliche Tankmenge gegenüberstellen. Teilbetankung und Umwegkosten nur mit ausreichenden Eingaben berechnen.
- **Historischer Preisvergleich.** Für 7 und 14 Tage je Station den aktuellen Preis mit beobachtetem Tief, typischem Preis und wiederkehrenden günstigen Stunden vergleichen. Datenabdeckung, unabhängige Tage, Ausnahmen und Herkunft aus Live-Daten oder Import ausweisen. Einzeltief und stabiles Muster getrennt halten.

## Nächster Schritt

Beim [Update von 2.3.0](docs/INSTALLATION.md#update-von-230-auf-231) zuerst Generation und nächste neue Revision vergleichen. In einer isolierten Testinstallation eine ungültige Radiuseingabe und die Wiederherstellung der Dashboard-Zeile bei der nächsten Messung prüfen. Bei realen Schließungen den ersten Morgenabruf beobachten, bei der nächsten Alarm-Mail die Berliner Uhrzeit abgleichen und die aktualisierte Task-Vorlage je Client testen. Dann das [Abnahmeprotokoll](docs/INSTALLATION.md#abnahme-im-google-konto) in einem neu gebundenen Projekt ohne `clasp` durchlaufen. Festhalten, ob Rechteanforderungen, Dashboard, Trigger, Import, Drive und beide Clients wie beschrieben funktionieren. Nur bereinigte Befunde übernehmen. Den Betrieb nach einer Woche und bei gefüllten 28 Tagen auf reale Ausführungszeit und Tageskontingente prüfen.

## Anschließende Modellprüfung

- Die jetzige Variante von C für die erste Vorwärtsprüfung unverändert lassen. Ergebnisse über mehrere getrennte Wochen erfassen. Wegen der 28-Tage-Aufbewahrung dafür regelmäßig nur aggregierte Kennzahlen sichern.
- Vergleich je Uhrzeit, Wochentyp und Horizont mit identischem Kandidatenbestand. Zuerst getrennt beurteilen, wie häufig C anders entscheidet, wie groß der gepaarte Vorteil ist und wie viele Ausgaben entfallen. Für eine Aktivierung müssen Vorteile auf unabhängigen Zeiträumen wiederkehren, ohne höhere Ausfallquote oder praktisch relevante Verschlechterung einer Teilgruppe.
- Die fünf Profilneustarts der kleinen Berliner Stichprobe auf breiterer Basis untersuchen. Eine zusätzliche separate Auswertung kann zeigen, an welchen vom Basismodell gesperrten Tagen C überhaupt entscheidungsfähig wäre.
- Für echte Warteentscheidungen die beiden Seiten paarweise aufbewahren. Kleine Vorteile nicht aus dicht korrelierten Einzelpreisen hochrechnen. Die feste Zielwahl später mit einer begrenzten, täglich neu entscheidenden Strategie vergleichen.
- Den Rückkanal erst nach nachweislich erfolgreichem Eingang als aktive KI-Auswertung einordnen. Gründe und Effekte getrennt nach Client betrachten. Fehlende Einträge sind kein Beleg für Übereinstimmung.
- Termine zunächst nur vorschlagen. Später auch den Informationsgewinn späterer Taskläufe untersuchen. Er ist mit dem gegenwärtigen reinen Erreichbarkeitsvergleich nicht messbar.

## Veröffentlichung

Vor einem ersten Push `npm test` und die private Datenprüfung wiederholen. Die MIT-Angabe ist neutral gehalten. Kontoverknüpfungen, produktive Tabellen und echte Standortdaten gehören nicht in die Versionsverwaltung. Synthetische Screenshots können nach dem ersten erfolgreich geprüften Browserlauf die Platzhalter in der README ersetzen.

# Prüfbericht für 2.4.1

Unter Node.js 24.24.0 bestanden lokal 129 von 129 Tests. Die [Migrationstests](../tests/release-2.4.test.js) simulieren jetzt beide Ausgangsversionen 2.3.1 und 2.4.0. Sie prüfen den Erhalt der Generation, des Schlüsselverzeichnisses und vorhandener Messwerte beim Verwerfen abgeleiteter Zwischenergebnisse. Im erzeugten Apps-Script-Build änderte sich gegenüber 2.4.0 ausschließlich die Versionsangabe.

# Prüfbericht für 2.4.0

Basis 2.3.1 · Schema 5 · Datenformat 1 · Node.js 24.24.0

**128 von 128 Offline-Tests bestanden.** Die unveränderte Basis bestand 102 Tests. Zwei bisherige Erwartungen zur Löschung alter Messungen und Importintervalle prüfen jetzt deren Erhalt. Versions- und Profilwerte sowie die interne Reset-Prüfung folgen der neuen Semantik. Die ursprünglichen Auditdateien blieben unverändert.

| Prüfung | Beobachtung |
| --- | --- |
| [26 neue Tests](../tests/release-2.4.test.js) | Niveau, steigende und fallende Reihen, isolierte, ungleiche und gegenläufige Abweichungen, persistente und graduelle Änderungen, Rückkehr, Wochenende und Sondertage, Lücken, Bestandswechsel, Quellwechsel und Ausfall einer Station |
| Statistik und Entscheidungen | Fenster 7 bis 42, effektive Stichprobe, Quantile, Ankeralter, Migration, Schutz historischer Fehler, früheste Stunde, Alternativen, aktuelle Beobachtungen, Verfügbarkeit, fehlende Messpunkte und Kosten |
| Zeitschnitt | Spätere Preise ändern die frühere Wahl nicht. Zu spät importierte Tage und rekonstruierte Zielwerte bleiben bei der Fehlerprüfung ausgeschlossen. Isolierte Zwischenspeicher je Bewertungszeitpunkt. |
| Update in simulierten Diensten | 2.3.1 erzeugte Generation 2. Nach Ausführung des 2.4.0-Builds blieben Kontext, Schlüsselverzeichnis, eine History-Zeile, zwei Forecasts, zwei Snapshots und die Drive-Datei erhalten. |
| Auslieferung | Sieben aktualisierte synthetische Beispiele, 45 Editorprüfungen in der Node-VM ohne HTTP. Audit-Gegenprobe A bis E bestanden. THIN bleibt eine Plansperre. |
| Historischer Rücktest | 31 Varianten. Zweimal identische Simulation. Rückkonvertierung einer lokal erzeugten Arbeitsmappe mit den benötigten Tabellenspalten lieferte dasselbe Vergleichsergebnis wie die direkte Eingabe. Kein Test sämtlicher Google-Exportformate. |
| Belastung | In einer separaten VM-Prüfung mit 80 Stationen, 57 Tagen, 480 Verzeichniseinträgen und 56 synthetischen Protokollen lagen State, Control und Forecast mit rund 11.400, 26.600 und 14.000 Zeichen unter der internen Grenze von 45.000. Die Tagesauswertung mit vorbereitetem Diagnosecache dauerte in diesem Lauf rund sieben Sekunden. |

Die lokalen Zeiten enthalten keine Google-Netzwerk-, Tabellen- oder Triggerkosten. Lange Adressen, zahlreiche Unterbrechungen der Öffnungszeiten und große externe Antwortdaten können den Speicherbedarf erhöhen. Die aktive Sicht ist zeitlich begrenzt, die Tabellen wachsen. [Modellvergleich](MODELLVERGLEICH.md) und [Abnahme nach Installation](INSTALLATION.md#abnahme-im-google-konto) getrennt prüfen. Realbetrieb, Zustellung und wirtschaftlicher Nutzen sind nicht durch die Tests belegt.

## Historischer Prüfstand 2.3.1

16. Dezember 2026 · Schema 5 · Datenformat 1 · Node.js 24.24.0

**102 von 102 Offline-Tests bestanden.** Die 86 Tests der Ausgangsversion bestanden vor dem Umbau. Die Versionsprüfung im bisherigen Updatetest verwendet jetzt die Paketversion. Von den [16 zusätzlichen Tests](../tests/release-2.3.1.test.js) schlugen auf dem unveränderten Stand 13 fehl, drei Kontrollfälle bestanden bereits.

| Prüfung | Ergebnis |
| --- | --- |
| Ausfall nach OK | Echter Messzeitpunkt in State, Forecast und Rückkanal. Eingeschränkte Fenster, leere Sofortangebote, keine zusätzliche Abdeckung. |
| Zweite Lücke | Eine Millisekunde vor der Altersgrenze noch zulässig, ab 45 Minuten gesperrt. Der Zustellzeitpunkt zählt mit. |
| Gegenproben | Schließung, THIN, Ausschlüsse, falsche Stationszeit, abweichender Preis, Quellkonflikt, echte Stationsabnahme und unzureichende Abdeckung umgehen keine Sperren. |
| Abstand und Wiederanlauf | Mindestabstand vor der Anfrage geprüft. Detailabruf früh zugelassen und spät verschoben. Fehlerzeile bleibt erhalten, kein zweiter Preis bei bereits erfolgreicher Reserve, kein wiederholter Abruf nach Drive-Fehler. |
| Zeitliche Bewertung | Der nach dem Tasktermin eingegangene Erfolg ersetzt keine rechtzeitig eingefrorene Entscheidung. |
| Update von 2.3.0 | In der Simulation bleiben Generation, Kontext, ID-Verzeichnis, ein Import, zwei Prognosen, zwei Messungen und die Drive-Datei erhalten. |
| Build und Beispiele | 45 Editorprüfungen in der Node-VM. Sechs bestehende Beispiele mit aktueller Version, im Ausfall entfällt der Fehlalarm. Neues Beispiel für den letzten Preisstand. Historische Audit-Gegenprobe A–E weiter bestanden. |

Die Tests simulieren Google-Dienste und beide Anbieter. Sie belegen weder ein Deployment noch den Triggertakt, Antwortstatus externer Dienste oder die erreichbare Zahl von Detailabfragen im Betrieb. Im Repository liegen ausschließlich synthetische Testdaten.

## Historischer Prüfstand 2.3.0

13. Dezember 2026 · Schema 5 · Datenformat 1 · Node.js 24.24.0

**86 von 86 Offline-Tests bestanden.** Alle 70 bisherigen Testfälle und [16 neue Prüfungen](../tests/release-2.3.test.js) liefen durch. Ein bisheriger Test hat einen geänderten Erwartungswert für die Warteentscheidung. Die 45 Prüfungen aus `selfTest()` sind in der Suite enthalten und wurden zusätzlich direkt im gebündelten Script in einer Node-VM ausgeführt.

| Gegenprobe | Vorher | Mit 2.3.0 |
| --- | --- | --- |
| `npm test` | 70/70 | 86/86, keine übersprungenen Tests |
| `node docs/audit-2.2.0/repro.js` | A bis E offen, Exit 1 | A bis E behoben, Exit 0 |
| Neue Tests gegen beide Stände | 14 Fehler, 2 bereits bestandene Kontrollfälle | 16/16 |
| Nacht mit fünf geschlossenen Stationen und einer ohne Preise | Erste Morgenpreise um 09:45 Uhr | Erste Morgenpreise um 06:00 Uhr. Auch 3 zu 3 genügt. Bei 1 zu 5 oder offener Station ohne gültigen Preis bleibt es beim Fehler. |
| Späte Termine | Sechs falsche Datumszuordnungen in 16 Stichproben | Alle 16 Ortszeiten stimmen. Ein um 21:45 Uhr erzeugter Sommerlauf für 22 Uhr geht mit einem vollständig beobachteten Folgetagsfenster in die Auswertung ein. |
| Vier Profiltage und ausreichender Preisvorteil | `READY`, `ABWARTEN`, Fehlerwert 0 | `READY`, `OPTIONAL_TANKEN`, `NO_ERROR_ESTIMATE`, Fehlerwert null |
| Fehler beim Laden von Konfiguration oder Kontext | Altes Dashboard-Urteil | Bereinigter Hinweis, unverändertes Stationsverzeichnis und normales Urteil nach erfolgreicher neuer Messung |
| Alarm im Winter | UTC-Zeit im Mailtext | 10.12.2026 11:15 Uhr. Der Sommertest prüft zusätzlich 12:15 Uhr für dieselbe UTC-Uhrzeit. |

**Historischer Rücktest.** Die gleiche Nullersetzung wie im Live-Pfad steckte im Berliner Vergleichsskript. Die synthetische Zwölf-Tage-Reihe liefert vier abgeschlossene Entscheidungen. Am ersten Nachmittag fehlen Vergleichsfehler. Die heutige Wahl kostet dort 3 ct/l mehr als die beste spätere Stunde. Beim nächsten Nachmittag liegt eine berechnete Null vor und Warten ist zulässig. Der mittlere Mehrpreis beträgt somit 3 / 4 = 0,75 ct/l, angezeigt als 0,8 ct/l. Der aktualisierte Test prüft zusätzlich die Fallzahl, fehlende Ergebnisse und den einzigen verbleibenden Wartefall. Die historischen Berliner Messdaten wurden nicht erneut abgerufen.

**Kompatibilität.** Ein zusätzlicher Versuch außerhalb der Testsuite führte die beiden gebündelten Versionen nacheinander mit denselben simulierten Diensten aus. Generation 2, Kontext, ID-Verzeichnis, zwei Messungen, ein Import, zwei Prognosen und dieselbe Drive-Datei blieben erhalten. Die sechs Beispiele unterscheiden sich von 2.2.0 allein in der Modellversion sowie bei `thin.json` und `warmup.json` im Wert von `noise_ct` (jetzt null statt 0).

**Grenzen.** Der Test der Task-Vorlage prüft den Wortlaut, die Reihenfolge und das Wortlimit. Ob die Clients die Recherche durchführen und deren Ergebnisse richtig einordnen, erfordert geplante Testläufe. Das [Abnahmeprotokoll](INSTALLATION.md#abnahme-im-google-konto) deckt Berechtigungen, reale Ausführungen und die tatsächliche Zustellung ab.

## Historischer Prüfstand 2.2.0

Stand 13. Dezember 2026 · Schema 5 · Datenformat 1 · Node.js 24.24.0

**70 von 70 Offline-Tests bestanden.** Die 48 vorhandenen Tests laufen unverändert weiter. Einer enthält die 45 Editorprüfungen. Die [22 neuen Regressionstests](../tests/release-2.2.test.js) verwenden synthetische Eingaben. Build und sechs Beispielzustände wurden neu erzeugt und geprüft.

| Prüfung | Beobachtung |
| --- | --- |
| A · Nacht und Qualität | 23–06 Uhr mit null oder zwei nutzbaren Preisen, tagsüber volle Dichte. Beide Quoten erreichen 100 %, das Beispiel bleibt bei `READY` und `ABWARTEN`. Gesonderte Ausfälle prüfen beide Grenzen, doppelte Slots, Importe und beide Zeitumstellungen. |
| B · Schließung und Fehler | 32 geschlossene Viertelstunden ab 22 Uhr, erster nutzbarer Abruf um 06:00. Keine Reserveabfrage. Unbrauchbare offene Preise und defekte Feeds lösen weiterhin Backoff aus. |
| C · Generation | Tests für Signaturwechsel, Preisvektoren, Sortimentslisten, Kalender, Stunden, Regionen, App- und Formatversion, Stationsbegrenzung und echte Änderungen der Datenbasis. |
| D · Export | Keine Meterangaben in State und Drive, auch nach erneutem Export eines alten Stands. Klassen an der Grenze 4.999/5.000 m und Widerruf geprüft. |
| E · Datum | Der Sheet-Adapter simuliert die ISO-Einzeldateingabe mit und ohne Textformat. Sommer- und Winterdatum bleiben nach wiederholtem Setup korrekt. |
| Sonderzeiten und Stationsdaten | Frische TankPuls-Zeiten, fehlerhafter und erfolgreicher Detailversuch. Doppelte externe und interne IDs, Aliaskollision, unbekannter Status und ungültige Zeilen beider Anbieter. |

**Zusätzlicher Updateversuch außerhalb der Testsuite.** Der gebündelte Code aus 2.1.0 erzeugte in einer Node-VM eine aktive zweite Generation mit synthetischen Daten. Anschließend lief der neue Build mit denselben simulierten Diensten. Im selben Zeitintervall blieben 770 Messzeilen, ein Import, zwei Prognosen und das ID-Verzeichnis unverändert. Die erneute Veröffentlichung entfernte Distanzen. Nach der nächsten Messung mit neuer ROZ-98-Bestätigung blieben Generation 2, sieben Profiltage, 100 % Abrufabdeckung und `READY` erhalten.

**Grenze der Prüfung.** Die Tests enthalten keine Live-Abfragen, keine Schreibvorgänge in einem Google-Konto und keine Laufzeitmessungen unter Apps Script. Die [Abnahme](INSTALLATION.md#abnahme-im-google-konto) steht aus. Die folgenden Resultate stammen aus 2.1.0 und sind keine erneute Prognosevalidierung von 2.2.0.

## Historischer Prüfstand 2.1.0

Stand 12. Dezember 2026 · Schema 5 · lokale Prüfumgebung Node.js 24.24.0

**Das Warten hat in zwei historischen Vergleichsfällen jeweils weniger gekostet als der Kauf im ausgewählten heutigen Fenster.** Insgesamt gab es 18 abgeschlossene Entscheidungen aus neun Tagen. 16 davon wählten ohnehin den heutigen Tag. Aus den zwei Abweichungen lässt sich keine belastbare Trefferquote ableiten.

### Was unter 2.1.0 überprüft wurde

| Ebene | Ergebnis | Grenze |
| --- | --- | --- |
| Vorgänger 2.0.0 | 45 Funktionstests und 14 simulierte Integrationsfälle erneut bestanden | Geprüft in einer separaten Kopie. |
| Editor-Build 2.1.0 | 45 übernommene bzw. angepasste Prüfungen in `selfTest` | In einer Node-VM mit Zeitzonenadapter ausgeführt. |
| Repository | 48 Node-Tests bestanden. Einer davon ruft die 45 Editorprüfungen auf. | Keine doppelte Zählung. Keine echten Kontoschreibzugriffe. |
| Lastfall | 28 Tage, 50 Stationen, 2.689 Messzeitpunkte inklusive Grenzwert. Sieben Plantage und JSON unter 15.000 Zeichen. | Kein Laufzeitnachweis für Google Sheets. |
| Berliner Stichprobe | Fünf öffentliche TankPuls-Stationen, 1.683 E5-Intervalle, 8.100 daraus abgeleitete Preiswerte | Retrospektiver Profilvergleich mit Annahmen zur Verfügbarkeit. |

Die sechs Zustände in [examples](../examples) sind vollständig synthetisch. Der [Vertragstest](../tests/contract.test.js) vergleicht jeden neu berechneten Zustand mit den gespeicherten Beispielen. Das absichtlich veraltete Beispiel wird relativ zum Zustelltermin von `normal.json` geprüft.

## Historische Gegenprobe in Berlin

**Quelle** ist die Markttransparenzstelle für Kraftstoffe über [Tankerkönig](https://www.tankerkoenig.de), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/deed.de), bereitgestellt von [TankPuls](https://api.tankpuls.de/docs). Eigene Umrechnung und Auswertung. Abfrage am 12.12.2026 nach dem letzten ausgewerteten Tagesfenster. Suchmittelpunkt am Platz der Republik, fünf nächstgelegene Stationen im Umkreis von fünf Kilometern. Keine privaten Standortdaten. Abgerufen wurden 355, 306, 283, 375 und 364 Preisintervalle.

Die [Umkreissuche](https://api.tankpuls.de/api/stations/search?lat=52.5186&lng=13.374&rad=5&fuel=e5&limit=5) liefert `id` und `externalId`. Der [Preisverlauf je Station](https://api.tankpuls.de/docs/openapi.json) benötigt `id`. Für den gewählten Zeitraum begann die erste verfügbare Meldung einer Station erst im Verlauf des ersten Tages. Diesen Randtag haben wir für alle verworfen. Der letzte Tag war im definierten Zeitfenster schon vollständig.

- **16.11. bis 12.12.2026** · 27 vollständig abgedeckte Zeiträume von 07:00 bis vor 22:00 Uhr. Pro Station und Tag 60 Viertelstundenwerte aus den gemeldeten Gültigkeitsintervallen, gültig ab `validFrom` bis ausschließlich `validTo`. Ein offenes Ende reicht bis zum Abrufzeitpunkt.
- Ein Stundenfenster kostet im Vergleich den höchsten der vier Werte. Das beste Fenster minimiert diesen Wert über Station und Startzeit. Der letzte zulässige Start ist 21:00 Uhr. Die historische Rechnung behandelt alle fünf Stationen als durchgehend nutzbar. Die aktuelle Umkreissuche führte alle fünf als 24-Stunden-Stationen. Historische Sonderöffnungen, Störungen und tatsächliche Meldeverzögerungen sind unbekannt.
- Die Modellsimulation verwendet E5 direkt, einen letzten Preisstand um 08:45 bzw. 14:45 Uhr und früheste Starts um 09:30 bzw. 15:30 Uhr. Eingeflossen sind nur Preise mit simuliertem Zeitpunkt bis zum jeweiligen Stichtag. Die Berechnung verwendet die produktiven Funktionen für Profilauswahl, Stationsplanung, Warteentscheidung und Auswertung. Sie unterstellt nach Erreichen der Mindesthistorie `READY`. Live-Freigaben wie eine 24-Stunden-Abdeckung, tatsächliche Zustellung und Marktinformationen sind nicht rekonstruierbar.
- Die 8.100 Werte sind voneinander abhängige Stichproben aus Intervallen. Die Prüfung verwendete die fünf auf Viertelstunden abgebildeten Reihen mit separater Prüfsumme je Reihe. Der vollständige CLI-Abruf und ein echter Google-Trigger wurden hier nicht im Netz ausgeführt. Die öffentlichen Endpunkte wurden separat abgerufen und der Vergleichskern lokal mit den abgeleiteten Reihen ausgeführt.

### Welche Informationen bringen die beiden Zeiten?

Das beste ab 09:30 Uhr erreichbare Fenster war an **17 von 27 Tagen** günstiger als jedes noch ab 15:30 Uhr erreichbare Fenster. Der Unterschied über alle Tage betrug im Mittel **2,56 ct/l**, im Median **2 ct/l**, maximal **13 ct/l**. Ein Start schon ab 07:00 Uhr verbesserte das nachträgliche Optimum gegenüber 09:30 Uhr an keinem dieser Tage. Der Algorithmus gab keinen Verschiebungsvorschlag aus.

Damit hat ein Morgenlauf in dieser Stichprobe einen erkennbaren zeitlichen Nutzen. Der Vorteil des früher verfügbaren Fensters sagt für sich genommen noch nichts darüber aus, ob der Task es morgens verlässlich identifiziert hätte. Auch der Wert einer aktualisierten Nachmittagsprognose ist eine eigene Frage.

### Wie gut war die gewählte Stunde?

Nach fünf erkannten Profilbrüchen und den jeweiligen Anlaufphasen verblieben 26 Modellzeitpunkte an 13 Tagen. Für den direkten Dreiervergleich sind je Uhrzeit elf Tage gemeinsam auswertbar. Die Tabelle zeigt den mittleren Mehrpreis in ct/l gegenüber der jeweils besten im Nachhinein sichtbaren Stunde desselben Tages.

| Zustellung | Basismodell | C | Vortagsregel | Gemeinsame Tage |
| --- | ---: | ---: | ---: | ---: |
| 09:00 | 3,5 | 3,3 | 6,3 | 11 |
| 15:00 | 3,5 | 3,6 | 4,2 | 11 |

Die erste Variante von C teilte die Brucherkennung mit dem Basismodell. Dadurch blieb der verfügbare Zeitraum oft zu kurz für einen eigenständigen Vergleich. Die jetzt enthaltene Variante verlangt eine länger anhaltende, gleichgerichtete Veränderung. **Die Regel entstand nach Sichtung dieser Stichprobe.** Ihre Zahlen dienen der Entwicklung. Eine unabhängige Bestätigung steht aus.

Über alle Tageshorizonte standen 132 paarweise beobachtbare Fenster auf 23 Zieltagen zur Verfügung. 26 weitere Basisauswahlen hatten keinen bewertbaren Gegenpart. In 52 der 132 Paare wählte C eine andere Station oder Uhrzeit. Der mittlere Unterschied lag bei −0,1 ct/l für C. Die vollständig abgeschlossenen Endentscheidungen von C und Basis unterschieden sich um −0,2 ct/l in 16 Paaren aus acht Tagen. C bleibt im Parallelbetrieb.

### Hat Abwarten etwas gebracht?

Für 18 Entscheidungen aus neun Tagen war der gesamte Siebentageshorizont abgelaufen. Acht spätere Ausgaben waren dafür noch zu jung. Die vorab festgelegte Wahl wurde nachträglich weder gewechselt noch verlängert.

| Kennzahl | Ergebnis |
| --- | ---: |
| Absoluter Fehler des ausgewählten Stundenmaximums | 5,3 ct/l |
| Mehrpreis zum nachträglichen Optimum über den gesamten Horizont | 6,9 ct/l |
| Gegenüber der ausgewählten heutigen Stunde | −0,7 ct/l |
| Gegenüber der Auswahl mit Vortagspreisen | −2,7 ct/l |

In den zwei tatsächlichen Wartefällen waren es **−11 und −2 ct/l**. Der größere Fall prägt das Mittel. Der Vergleich mit dem theoretischen Optimum beantwortet eine andere Frage als der Vergleich mit einer vorab handelbaren Regel. Kein Ergebnis belegt eine dauerhafte Ersparnis. Untersucht wurden weder reale Super-Plus-Preise noch Fahrtkosten oder selbständige KI-Korrekturen.

## Reproduktion

```sh
npm test
npm run berlin
```

Der erste Befehl läuft offline. Der zweite stellt eine öffentliche Umkreissuche und fünf Stationsabfragen. Er schreibt keine Rohdaten. Die letzten 27 vollständig abgedeckten Tagesfenster verschieben sich mit dem Abruf. Bei fehlenden Werten bricht der Vergleich ab. Die Methode ist reproduzierbar, die konkrete historische Serie wird nicht mitgeliefert.

## Regressionen gegenüber 2.0.0

| Risiko | Gegenprobe |
| --- | --- |
| Blick in die Zukunft | Der 15:14-Preis variiert um 50 ct/l. Die 15:00-Entscheidung und die gespeicherten Alternativen bleiben identisch. |
| Falsches Ziel beim Rücktest | Vier Messungen genügen. Ein fehlender Wert wird als fehlend gezählt. Gemessen wird die eingefrorene Wahl. |
| Unerreichbares Wochenendprofil | Nach 14 synthetischen Tagen bildet C ein Wochenende, die Basis meldet gemischte Daten. |
| Verdrängung einer bestätigten Station | Zwei billigere ungeprüfte Angebote, eine Station ohne 98er und eine bestätigte Option. |
| Fehlender Vorlauf und Schließung | 14:45-Berechnung für 15:00 Uhr, verspätete Lieferung, bekannte Schließung ab 16:00 Uhr und Ersatzfenster. |
| Veraltete Werte bei Ortswechsel | Nach Ortswechsel und HTTP-Fehler sind frühere Abdeckung, Regionaldaten und Angebote ausgeschlossen. |
| Ausfälle | Fehler beim Forecast, beim ersten Schreiben des States, beim Dashboard und bei Drive. Wiederanlauf ohne weitere Preisabfrage im laufenden Intervall. |
| Drosselung und Datenalter | Anonyme und gemeinsame Gruppen, Antwortverzögerung von 75 Sekunden, unplausible Zeitstempel und dünne Abdeckung. |
| Rückmeldung und Mail | Veraltete, doppelte und unbekannte Rückmeldungen, Versandkontingent, Einmaligkeit und wöchentliche Vorschläge. |

Die restliche Abnahme betrifft [das tatsächliche Google-Konto](INSTALLATION.md#abnahme-im-google-konto), die geplanten Clients und einen vom Entwicklungszeitraum getrennten Live-Vergleich.

## Vollständigkeit der Regressionstests

Die Versionsnummer im Namen einer Testdatei bezeichnet die Version, mit der die Tests hinzukamen. Die Tests gelten auch für spätere Versionen, solange die geprüften Regeln bestehen.

Vor dem Testlauf prüft [check-inventory.js](../scripts/check-inventory.js), ob die aufgeführten Testdateien und historischen Auditunterlagen vorhanden und nicht leer sind. Bei einer Umbenennung oder einer neuen dauerhaften Testsuite die Liste mitpflegen. Weitere Dateien mit dem Muster `tests/*.test.js` laufen automatisch mit.

Der Stand von `main` bei `fe5e280` enthielt nur 74 der 128 Tests aus dem geprüften Paket für 2.4.0. Alle 74 bestanden. Nach Wiederherstellung der drei fehlenden Testsuiten laufen wieder 128 Tests. Die Dateiprüfung erkennt keine entfernten Einzelfälle innerhalb einer weiterhin vorhandenen Datei.

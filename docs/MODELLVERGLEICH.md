# Modellvergleich 2.4.0

## Entscheidung

Sieben Kalendertage ohne Tagesgruppen und ohne automatischen Neustart sind die **vorläufige** Basis. Längerfristige Tagesprofile und Gewichte bringen im Versuch mehr Beobachtungen, reagieren auf die simulierte Verschiebung aber langsamer. Die Vortagsregel bleibt ein ernsthafter Kandidat. Die Simulation und die knappe Zahl realer Entscheidungen erlauben keine Aussage, dass 2.4.0 im Alltag günstiger tankt. Die konfigurierte Warteschwelle bleibt unverändert. Ein Gewinn bei der mittleren Preisgenauigkeit allein begründet keinen Modellwechsel.

## Was an 2.3.1 gekoppelt war

| Pfad | Wirkung in 2.3.1 | Entscheidung in 2.4.0 |
| --- | --- | --- |
| dayProfiles_, stationDays_ | Regionale Mindestdichte, dann Teilstichproben je Station. Ein vollständiger regionaler Tag garantiert kein vollständiges Stationsprofil. | 80 % des Tankzeitraums, danach acht Stationswerte. Pro Station und Slot höchstens ein Beitrag je lokalem Tag. |
| profile_, modelFor_ | Mindestens drei ähnliche Tage nach Ausschluss von Sondertagen. Bei sieben Tagen sind maximal zwei Wochenendtage verfügbar. Zusätzlich eigener Kurzfilter im Stationsmodell. | Gemeinsame Stichprobe einschließlich Sondertagen. Vier geeignete Tage im jeweiligen Fenster, mindestens drei und 60 % je Slot. |
| anchor_, trend_, plan_ | Das Profilfenster beeinflusste auch Steigung und zulässige Anker. | Bis vier echte Werte aus 60 Minuten, sonst Stationsmedian vor höchstens zwei Tagen. Trend aus sieben Kalendertagen, gedämpft und gedeckelt. Ein Ersatzanker gestattet kein ABWARTEN. |
| adaptive_, drift_ | Vier gegen zwei Tage im regionalen zehnten Preisperzentil, zwei Einzelabstände ohne gemeinsame Richtungsprüfung. Ein Schnitt konnte nur zwei Trainingstage übrig lassen. | Vier gegen drei bzw. vier Tage auf vergleichbaren Stationsreihen. Getrennte Statusmeldungen, kein produktiver Schnitt. |
| analysis_, warnings_, regional_ | Profilgrenze, regionaler Cache, Instabilität, Stationszahl und Training wirkten zusammen. | Getrennte Warnungen für Quelle, Bestand und Form. Kein Zurücksetzen regionaler Daten aufgrund des Profils. |
| diagnostic_, evaluate_ | Slotfehler und alter Profilbeginn konnten die Sicht auf schlechte Vergangenheit verkürzen. | 28 abgeschlossene Tage der aktiven Generation. Nur originäre Ergebnisse. Kalibrierung auf bestätigten Entscheidungen derselben Version, sonst zeitlich getrennter Slotvergleich. |
| shadowHistory_, scheduleAdvice_ | Längeres Schattenmodell mit eigener Bruchregel. Zeitoptimierung durch verfügbare und abgeschnittene Historie begrenzt. | Altes Schattenmodell getrennt erhalten. Bis 56 vollständige Live-Tage für frühere Zustellzeiten, unveränderte Vorschlagsregel. |
| Speicherung und Ausgabe | Alte Messungen und Importintervalle wurden gekürzt. Teilweise fehlte im Warm-up der historische Handlungsspielraum. | Rohreihen bleiben erhalten. Reichweite der Abfragen begrenzt. Zulässige Startbereiche werden bei ausreichenden Stationsinformationen auch ohne Wahl festgehalten. |

[Architektur](../ARCHITECTURE.md), [Parameter](../src/ModelPolicy.gs), [State](STATE.md) und [Speicherung](DATENMODELL.md) beschreiben die genauen Freigaben.

## Reproduktion

Node.js ab 22, keine Netzverbindung. Aus dem Projektverzeichnis ausführen. Die Umleitung überschreibt das lokale Ziel.

```sh
node scripts/compare.js > simulation.local.json
```

Für den eigenen Verlauf eine private XLSX-Kopie des gesamten Sheets außerhalb des Repositorys sichern. Python ab 3.10 mit Standardbibliothek genügt zur Umwandlung. BE im Beispiel durch das konfigurierte Bundesland ersetzen. Optional begrenzt `--cut` den Export auf Unix-Millisekunden.

```sh
python3 scripts/archive.py ../privat.xlsx --area BE > eingabe.local.json
node scripts/compare.js eingabe.local.json > vergleich.local.json
node scripts/check-profile.js eingabe.local.json > profil.local.json
```

Die Umwandlung liest Control, Config, State, History, Snapshots und Forecasts der aktiven Generation. Nur eine konsistente Kopie verwenden. Stationskennungen werden durch lokale Nummern ersetzt. Die Reihenfolge in meta dient als Distanzrang. Identische Preise können bei abweichender Reihenfolge anders aufgelöst werden. Ein XLSX-Export kann Datentypen ändern. Import und Zeilenzahlen prüfen. Die resultierenden Dateien bleiben privat. Das gesonderte Profilskript betrachtet die letzte protokollierte Population und die importierte Teilgruppe deskriptiv. Es unterdrückt nur in der Sensitivitätsrechnung die Quellenprüfung. Diese Rechnung geht in keine Prognose ein.

## Versuchsaufbau

[compare.js](../scripts/compare.js) betrachtet je geplantem Termin die letzte rechtzeitige, hinreichend frische Revision. Für jeden Ursprung zählen maximal die bereits eingetroffenen Preise bis zum Messzeitpunkt der Revision. Importintervalle gelten erst ab Import und nur vor dem ersten lokalen Messtag. Der laufende Tag liefert keinen fertigen Tagesmedian. Fehler früherer Termine stehen erst nach deren Beobachtung zur Verfügung. Jede Variante führt einen eigenen Zustand. Es gibt keine Rückdatierung von Schnitten. Die Auswertung nutzt spätere Preise nur zur Bewertung der vorher gewählten Stunde. Für den Export gilt der letzte Tag erst nach Ende des konfigurierten Tankzeitraums als abgeschlossen. Der laufende Sammler schließt Tage um Mitternacht.

**frozen** verwendet die gespeicherten Stationen, Bestätigungen und erlaubten Startintervalle. Ein Termin ohne Startbereiche ist für die kontrafaktische Auswahl unbekannt und wird aus dem gemeinsamen Vergleich ausgeschlossen. Das kann zugunsten der alten Freigaberegel selektieren. **scenario** setzt stattdessen für zuletzt offen beobachtete Kandidaten durchgehend reguläre Tankzeiten an. Die günstigste Station umgehend anzufahren wird durch die erste volle Stunde nach Vorlauf mit dem niedrigsten beobachteten Preis unter den dafür zulässigen Stationen angenähert. Ein sofortiger garantierter Kauf ist unbeobachtbar.

Die Produktvarianten führen die jeweiligen Entscheidungsfunktionen über dieselben eingefrorenen Startbereiche aus. Die [Referenz](../scripts/reference/2.3.1.txt) enthält AiPayloadBuilder, DecisionPolicy, PriceAnalyzer und Evaluation aus 2.3.1. Die übrigen Hilfsfunktionen, Zeitkonvertierung und Testdienste werden geteilt. Das ist eine Nachrechnung an Taskterminen. Unprotokollierte Zwischenzustände, frühere manuelle Änderungen, genaue Öffnungsgründe, Zustellverzögerungen oder nicht gespeicherte Zuordnungen lassen sich nicht rekonstruieren. Bei veränderlichen Tankzeiten, Basisdaten oder nachträglich gekürzten Archiven nur homogene Zeitabschnitte auswerten. Keinen heutigen Stationskatalog auf alte Termine anwenden.

**Isolierte Vergleiche.** n7 bis n42 ändern die Fensterlänge. w7, w14 und w21 nutzen 28 Tage und die bezeichnete Halbwertszeit. Die Gewichte sind zwei hoch minus Alter geteilt durch Halbwertszeit. Quantile interpolieren zwischen normierten kumulativen Gewichtsmitten. Gleiche Gewichte ergeben die bisherige lineare Interpolation. Die effektive Stichprobe ist das Quadrat der Gewichtssumme geteilt durch die Summe der Gewichtsquadrate. Unter drei entfällt der Slot. calendar trennt Tagesgruppen wie bisher. noSpecial schließt bei neutralem Profil Feiertage sowie den 24. und 31. Dezember aus. oldShadow bildet die frühere längere Profilvariante nach. yesterday überträgt die Preise des Vortags. spot ist die frühe Vergleichsstunde. Für diese Modellvergleiche gelten gemeinsame vereinfachte Freigaben, Preisfrische, Einschränkung bei Rekonstruktion und ab vier vorherigen Tagesergebnissen der mittlere absolute Fehler der letzten maximal 56 verfügbaren Fälle. Die vollständigen Produktfreigaben gelten nur für v231 und v240.

| Regel | Eingriff bei 7 bzw. 28 Tagen |
| --- | --- |
| A | Bisheriger Schnitt nach zwei Tagen. Die vollständige Altversion ist separat v231. |
| B | Bisherige Schattenregel mit drei gemeinsamen Bestätigungstagen. |
| C | Verdacht nach drei, Schnitt nach vier konsistenten Tagen auf derselben Stationsbasis. |
| D | Gleiche Prüfung wie C, rein diagnostisch. |
| E | Keine Prüfung. Identische Auswahl zu D ist als Kontrollbefund zu erwarten. |
| F | Halbwertszeit 14 Tage. Nach Bestätigung erhalten ältere Tage zusätzlich nur ein Viertel ihres Gewichts. |

Die Zusatzläufe r7 und r14 variieren die Referenzlänge. t10 und t20 prüfen 1,0 bzw. 2,0 ct/l mit 80 % als Einzelschwelle. Die Regeln variieren die Profilhistorie, ohne die wirtschaftliche Ergebnisgeschichte abzuschneiden. Die frühere Bezeichnung „Modell C“ im Dashboard meint oldShadow. Ein Modell kann sich allein durch einen guten Rücktest weder aktivieren noch neue Grenzwerte setzen.

## Messung

Der realisierte Preis ist das Maximum von vier vollständigen Viertelstunden derselben Station. Der Decision Regret ist der Mehrpreis zur günstigsten so beobachtbaren zulässigen Stunde mit demselben Vorlauf, Sortiment und Suchraum. Ein einzelner Tiefpreis genügt nicht. Fehlende eigene Messungen und ganze unbeobachtete zulässige Tage verhindern die Auswertung. Bei verstreuten Lücken kann das beobachtbare Optimum zu teuer sein. Die Referenz vergütet keine Fahrkosten. D0 vergleicht nur heutige Möglichkeiten, der Gesamthorizont die tatsächlich gewählte Option mit allen erreichbaren Stunden bis Tag sechs. Rohwerte in Tausendstel €/l, Berichte in ct/l. Euroangaben verwenden ungerundete Mittelwerte. Für Super Plus bildet der konstante Aufschlag keinen beobachteten ROZ-98-Preis ab.

Die Ergebnisse enthalten Termine, Tage, Ausfälle, Verteilungen und Paarvergleiche. Verfügbarkeit ist der Anteil bestätigter Hauptwahlen unter vergleichbaren Terminen vor Prüfung der späteren Messwerte. Als Sensitivität ersetzt `with_spot` eine schon im Entscheidungszeitpunkt fehlende bestätigte Wahl durch die frühe Alternative, soweit möglich. Eine spätere Datenlücke löst keinen Ersatz aus. Quotienten beziehen sich nur auf jeweils beobachtbare Fälle. Keine Null für fehlende Werte.

## Synthetischer Stresstest

88 Tage ab 10.10.2026 mit vier Stationen, Zufallsstartwert 8731, zwei Terminen pro Tag, Lücken, Stationsausfällen, Niveauwechsel, Wochenend- und Feiertagseffekten, lokaler Zeitumstellung sowie verschobenem und anschließend wanderndem Preistief. 98 Entwicklungstermine liegen einschließlich ihres Horizonts vor dem Wechsel. Zwölf Grenztermine werden für die getrennte Auswertung ausgelassen. 66 Termine ab 04.12. bilden den Prüfabschnitt mit 54 vollständig abgelaufenen Horizonten. Dieser Abschnitt wurde zur Beurteilung der Konstruktion eingesehen und ist kein unabhängiger Feldtest.

Entw. bezeichnet den mittleren Entscheidungsfehler der Entwicklung. Alle weiteren Spalten betreffen den Prüfabschnitt. Δ 231 ist die gepaarte Differenz zur Referenz. Negative Werte begünstigen den Kandidaten. Der Ersatzvergleich zählt nur messbare Fälle.

| Variante | Entw, | Verf, % | n | Mittel | Median | P90 | P95 | MAE | mit Ersatz | Δ 231 | Resets | Anlauf-Tage |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| v231 | 1,4 | 77 | 45 | 3,3 | 2,2 | 6,7 | 6,8 | 2,2 | 3,6 | 0 | 3 | 6 |
| v240 | 1,7 | 100 | 54 | 3,8 | 3,8 | 6,9 | 7,6 | 1,7 | 3,8 | 0 | 0 | 0 |
| yesterday | 1,8 | 100 | 54 | 2,9 | 2,2 | 6 | 6,7 | 1,9 | 2,9 | -0,7 | 0 | 0 |
| spot | 3,7 | 100 | 54 | 5,1 | 5,1 | 6,7 | 6,8 | 1,1 | 5,1 | 1,8 | 0 | 0 |
| n7 | 1,7 | 100 | 54 | 3,8 | 3,8 | 6,9 | 7,6 | 1,7 | 3,8 | 0 | 0 | 0 |
| n14 | 1,9 | 100 | 54 | 5,1 | 5,5 | 7,5 | 8 | 2,5 | 5,1 | 1,4 | 0 | 0 |
| n21 | 1,8 | 100 | 54 | 5,8 | 5,5 | 7,6 | 8,1 | 2,6 | 5,8 | 2,3 | 0 | 0 |
| n28 | 1,7 | 100 | 52 | 5,3 | 5,2 | 6,3 | 6,9 | 1,8 | 5,3 | 1,8 | 0 | 0 |
| n42 | 1,8 | 100 | 52 | 5,3 | 5,4 | 6,7 | 7 | 2,3 | 5,3 | 1,9 | 0 | 0 |
| w7 | 1,8 | 100 | 54 | 4,8 | 4,8 | 7 | 8,3 | 1,8 | 4,8 | 1,1 | 0 | 0 |
| w14 | 1,8 | 100 | 53 | 5,3 | 5,3 | 6,7 | 6,9 | 1,7 | 5,3 | 1,9 | 0 | 0 |
| w21 | 1,8 | 100 | 53 | 5,3 | 5,3 | 6,6 | 6,9 | 1,7 | 5,3 | 1,9 | 0 | 0 |
| calendar | 1,8 | 100 | 52 | 5,7 | 5,5 | 7,1 | 7,3 | 2,7 | 5,7 | 2,3 | 0 | 0 |
| noSpecial | 1,7 | 100 | 52 | 5,1 | 5,2 | 6,2 | 6,9 | 1,8 | 5,1 | 1,6 | 0 | 0 |
| oldShadow | 1,8 | 85 | 44 | 3,4 | 2,5 | 6,9 | 8 | 2,1 | 3,8 | 0,2 | 2 | 5 |
| A7 | 1,7 | 82 | 46 | 3,3 | 2,4 | 6,4 | 6,9 | 1,6 | 3,6 | -0,1 | 3 | 6 |
| B7 | 1,7 | 94 | 50 | 3,5 | 2,6 | 6,9 | 8 | 1,8 | 3,7 | -0,1 | 2 | 2 |
| C7 | 1,7 | 100 | 54 | 3,6 | 3 | 6,9 | 7,6 | 1,7 | 3,6 | -0,2 | 2 | 0 |
| D7 | 1,7 | 100 | 54 | 3,8 | 3,8 | 6,9 | 7,6 | 1,7 | 3,8 | 0 | 0 | 0 |
| E7 | 1,7 | 100 | 54 | 3,8 | 3,8 | 6,9 | 7,6 | 1,7 | 3,8 | 0 | 0 | 0 |
| F7 | 1,8 | 100 | 54 | 3,6 | 3,2 | 6,9 | 7,6 | 1,6 | 3,6 | -0,2 | 0 | 0 |
| A28 | 1,7 | 82 | 46 | 3,4 | 2,7 | 6,4 | 7 | 1,7 | 3,7 | 0 | 3 | 6 |
| B28 | 1,7 | 94 | 50 | 3,7 | 3,2 | 6,9 | 7,9 | 2 | 3,8 | 0 | 2 | 2 |
| C28 | 1,7 | 100 | 54 | 4,2 | 4,1 | 7,5 | 8,2 | 2,5 | 4,2 | 0,3 | 2 | 0 |
| D28 | 1,7 | 100 | 52 | 5,3 | 5,2 | 6,3 | 6,9 | 1,8 | 5,3 | 1,8 | 0 | 0 |
| E28 | 1,7 | 100 | 52 | 5,3 | 5,2 | 6,3 | 6,9 | 1,8 | 5,3 | 1,8 | 0 | 0 |
| F28 | 1,8 | 100 | 54 | 4,3 | 4,8 | 7,1 | 8 | 2,2 | 4,3 | 0,5 | 0 | 0 |
| C28r7 | 1,7 | 100 | 54 | 4,2 | 4,1 | 7,5 | 8,2 | 2,5 | 4,2 | 0,3 | 1 | 0 |
| C28r14 | 1,7 | 100 | 53 | 4,5 | 5,1 | 7,3 | 8 | 2,7 | 4,5 | 0,7 | 1 | 0 |
| C28t10 | 1,7 | 100 | 54 | 4,2 | 4,1 | 7,5 | 8,2 | 2,5 | 4,2 | 0,3 | 2 | 0 |
| C28t20 | 1,7 | 100 | 54 | 4,2 | 4,1 | 7,5 | 8,2 | 2,5 | 4,2 | 0,3 | 2 | 0 |

Die Basis erreichte 66 von 66 Terminen, die Referenz 51. Über 45 gemeinsame reife Entscheidungen an 23 Ausgangstagen betrug der gerundete Unterschied 0,0 ct/l. Mit frühem Ersatz für Enthaltungen lag die Referenz bei 3,6 gegenüber 3,8 ct/l. Die Vortagsregel erreichte 2,9 ct/l, im Entwicklungsabschnitt dagegen 1,8 gegenüber 1,7 ct/l der neutralen Basis. Dies zeigt, wie stark die Rangfolge vom erzeugten Verlauf abhängt.

## Reaktion und Auswahl

Die Stichprobe ist das Mittel der jeweils schwächsten Viertelstundenbesetzung im empfohlenen D0-Fenster. Anpassung zählt Tage bis zur ersten von zwei aufeinanderfolgenden D0-Wahlen mit höchstens 0,5 ct/l Mehrpreis in der 17-tägigen Wechselphase. Das kann durch Zufall gelingen. Signal bezeichnet Tage bis zum ersten bestätigten Befund oder Schnitt. Ein Strich bedeutet fehlende Messung bzw. keinen Treffer in dieser Phase. Zeit bedeutet einen Start mit erreichbarem Gesamttief, Station die günstigste Station zum gewählten Start. Günstig bedeutet höchstens 0,5 ct/l über dem Gesamttief. Die letzten beiden Spalten zeigen Fehler je auswertbarer Aktion.

| Modell | Slots n | eff, n | D0 | Anpassung | Signal | günstig % | Zeit % | Station % | Warten | Heute |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| v231 | 4,7 | – | 2,4 | 4 | 2 | 0 | 0 | 60 | – | 45/45 |
| v240 | 6,8 | – | 2,5 | 5 | 4 | 2 | 0 | 57 | 0/3 | 50/50 |
| yesterday | 1,0 | 1,0 | 1,6 | 2 | – | 11 | 4 | 76 | 2/3 | 49/51 |
| spot | – | – | 3,8 | – | – | 0 | 0 | 50 | – | – |
| n7 | 6,8 | 6,8 | 2,5 | 5 | – | 2 | 0 | 57 | 0/3 | 51/51 |
| n14 | 13,7 | 13,7 | 3,5 | – | – | 2 | 0 | 35 | – | 54/54 |
| n21 | 20,6 | 20,6 | 4,2 | – | – | 0 | 0 | 41 | – | 54/54 |
| n28 | 27,5 | 27,5 | 3,8 | – | – | 0 | 0 | 44 | – | 52/52 |
| n42 | 41,0 | 41,0 | 3,9 | – | – | 0 | 0 | 42 | – | 52/52 |
| w7 | 27,5 | 17,5 | 3,3 | – | – | 2 | 0 | 46 | 0/4 | 50/50 |
| w14 | 27,4 | 23,8 | 3,7 | – | – | 0 | 0 | 45 | 0/1 | 52/52 |
| w21 | 27,6 | 25,8 | 3,9 | – | – | 0 | 0 | 45 | – | 53/53 |
| calendar | 15,4 | 15,4 | 4 | – | – | 0 | 0 | 44 | 9/11 | 41/41 |
| noSpecial | 26,3 | 26,3 | 3,7 | – | – | 0 | 0 | 40 | – | 52/52 |
| oldShadow | 7,0 | 7,0 | 2,6 | 4 | 3 | 2 | 0 | 43 | – | 43/44 |
| A7 | 6,4 | 6,4 | 2,2 | 4 | 2 | 2 | 0 | 65 | 0/3 | 43/43 |
| B7 | 6,5 | 6,5 | 2,4 | 4 | 3 | 2 | 0 | 62 | 0/3 | 47/47 |
| C7 | 6,5 | 6,5 | 2,4 | 4 | 4 | 2 | 0 | 63 | 0/3 | 51/51 |
| D7 | 6,8 | 6,8 | 2,5 | 5 | 4 | 2 | 0 | 57 | 0/3 | 51/51 |
| E7 | 6,8 | 6,8 | 2,5 | 5 | – | 2 | 0 | 57 | 0/3 | 51/51 |
| F7 | 6,8 | 6,6 | 2,4 | 4 | 4 | 2 | 0 | 63 | 0/4 | 50/50 |
| A28 | 10,9 | 10,9 | 2,4 | 4 | 2 | 2 | 0 | 63 | 0/4 | 42/42 |
| B28 | 11,9 | 11,9 | 2,5 | 4 | 3 | 2 | 0 | 60 | 0/4 | 46/46 |
| C28 | 14,7 | 14,7 | 2,8 | 4 | 4 | 2 | 0 | 57 | – | 54/54 |
| D28 | 27,5 | 27,5 | 3,8 | – | 4 | 0 | 0 | 44 | – | 52/52 |
| E28 | 27,5 | 27,5 | 3,8 | – | – | 0 | 0 | 44 | – | 52/52 |
| F28 | 27,6 | 16,9 | 2,8 | 8 | 4 | 2 | 0 | 46 | – | 54/54 |
| C28r7 | 18,6 | 18,6 | 2,9 | 4 | 4 | 2 | 0 | 57 | – | 54/54 |
| C28r14 | 18,4 | 18,4 | 3,2 | 7 | 7 | 2 | 0 | 47 | – | 53/53 |
| C28t10 | 14,7 | 14,7 | 2,8 | 4 | 4 | 2 | 0 | 57 | – | 54/54 |
| C28t20 | 14,7 | 14,7 | 2,8 | 4 | 4 | 2 | 0 | 57 | – | 54/54 |

Warten wird gegen die festgehaltene heutige Wahl gemessen. Bei TANKEN gilt jede rückblickend günstigere spätere zulässige Stunde als verpasste Gelegenheit. Dieser strenge Vergleich gegen vollständiges Zukunftswissen zählt auch wenige Zehntel und ist asymmetrisch. So gab es bei v240 in 50 von 50 TANKEN-Fällen eine günstigere Folgestunde. Das ist keine Aussage darüber, dass ein realer Alternativplan alle 50 getroffen hätte. Nur drei auswertbare Warteentscheidungen erlauben keine belastbare Trefferquote.

C und F reagieren im Stressversuch teils früher als ein langes starres Profil. Die Sensitivitätsläufe der Schwellen belegen kein scharfes Optimum. Ein bestätigter Verdacht kann daher noch keinen produktiven Neustart rechtfertigen. D und E liefern die gleiche Wahl. D bleibt zur Beobachtung der Evidenz erhalten.

## Kalendereffekte

Gesamte synthetische Reihe, je Zelle Anzahl messbarer D0-Wahlen und mittlerer Mehrpreis. Sondertage überschneiden sich mit Wochentagen. Die Einteilung folgt dem Entscheidungsdatum.

| Gruppe | Tage | 2,3,1 | 2,4,0 | 28 | Kalender | ohne Sondertage | Vortag |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Mo–Fr | 62 | 101 / 1,2 | 117 / 1,5 | 115 / 2 | 116 / 1,9 | 115 / 1,9 | 122 / 1,1 |
| Sa | 13 | 24 / 1,4 | 24 / 1,2 | 23 / 2 | 24 / 2,4 | 23 / 2 | 22 / 2,7 |
| So | 13 | 21 / 1,5 | 24 / 1,5 | 23 / 2,3 | 23 / 2,6 | 23 / 2,2 | 26 / 0,8 |
| Sondertag | 5 | 5 / 4 | 10 / 2 | 10 / 2,4 | 10 / 2,5 | 10 / 2,2 | 10 / 1,3 |
| Montag | 13 | 19 / 1,5 | 23 / 1,6 | 23 / 2 | 23 / 1,9 | 23 / 1,9 | 26 / 2,9 |
| Dienstag | 13 | 21 / 1 | 23 / 1,9 | 23 / 2,3 | 24 / 2 | 23 / 2,1 | 26 / 0,7 |
| Mittwoch | 12 | 21 / 1,5 | 24 / 1,9 | 23 / 1,9 | 23 / 1,9 | 23 / 1,9 | 24 / 0,3 |
| Donnerstag | 12 | 20 / 0,6 | 23 / 1,1 | 23 / 1,7 | 23 / 1,7 | 23 / 1,7 | 24 / 0,8 |
| Freitag | 12 | 20 / 1,2 | 24 / 1,2 | 23 / 1,9 | 23 / 2,1 | 23 / 1,9 | 22 / 0,6 |

Die künstlich eingebaute Wochenendverschiebung garantiert keinen wirtschaftlichen Gewinn der Trennung. Kalender und Ausschluss von Sondertagen bleiben Vergleichsannahmen. Erst bei einem auf neuen realen Wochen wiederkehrenden gepaarten Vorteil wäre eine teilweise Zusammenführung der Gruppen mit dem Gesamtprofil zu prüfen.

## Nächster Entscheidungspunkt

Über mindestens sechs volle Wochen zunächst die langen Profile füllen. Danach auf neuen Wochen getrennt prüfen, wie oft eine Methode die Wahl tatsächlich ändert. Vergleiche auf gemeinsamen Tagen und mit Ersatzstrategie ausweisen, unsichere Sortimente separat halten, D0 und Gesamtentscheidung getrennt betrachten. Zusätzliche Wochen sind vor allem für Sondertage und seltene Wartefälle nötig. Zeitlich überlappende Horizonte und Stationen sind keine unabhängigen Wiederholungen. Bei unklarer Rangfolge bleibt die einfachere Variante erhalten.

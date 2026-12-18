# Architektur und fachliche Entscheidungen

Der Sammler läuft als gebundenes Google Apps Script. Tabellen und Drive sind seine persistenten Ziele. Jede Installation beobachtet einen Suchraum und eine Basisreihe. Eine KI ist für den Betrieb des lokalen Modells optional. Die öffentliche Oberfläche besteht aus acht Editorfunktionen. Interne Funktionen enden mit `_`. [Apps Script V8](https://developers.google.com/apps-script/guides/v8-runtime) führt die Quelldateien im selben Geltungsbereich aus. Die Dateien haben keine Seiteneffekte beim Laden.

| Modul unter `src/` | Verantwortung |
| --- | --- |
| `Main.gs` | Ablauf, Sperre, Trigger, Importauftrag, kontrollierte Fehler |
| `Config.gs`, `Common.gs` | Prüfung der Einstellungen, Zeitumrechnung, Preiseinheiten und Statistik |
| `ApiClient.gs` | HTTP, Fehlerklassen, Wartezeiten, Quellenwahl |
| `TankPuls.gs`, `Tankerkoenig.gs`, `Stations.gs` | Formate, Stammdaten, Zuordnung der Stations-IDs |
| `History.gs` | Preisintervalle, Kaltstart, eigene Verfügbarkeitszeit |
| `Availability.gs`, `DecisionPolicy.gs` | Öffnungszeiten, Zulässigkeit, Stationsauswahl und Urteil |
| `ModelPolicy.gs`, `PriceAnalyzer.gs` | Niveau, Tagesform, Trend und Brucherkennung |
| `Economics.gs`, `Evaluation.gs` | Festgeschriebene Entscheidungen, Vergleichsverfahren und Zeitvorschläge |
| `AiPayloadBuilder.gs` | Qualität, Optionen, separates Vergleichsmodell und Exportvertrag |
| `SheetRepository.gs`, `StatePublisher.gs` | Generation, Aufbewahrung, persistente Zeilen, Sheet- und Drive-Version |
| `Dashboard.gs`, `Notifications.gs`, `Feedback.gs` | Darstellung, Meldungen, optionaler Rückkanal |
| `SelfTest.gs` | Offline-Prüfungen im Editor |

## Zeit und Kausalität

Vier Zeitpunkte haben unterschiedliche Bedeutung. `priceTs` bezeichnet den Beginn der Gültigkeit eines gemeldeten Preises. `lastSeenAt` kennzeichnet die letzte Bestätigung durch die Quelle. `received_ms` ist der Zeitpunkt nach Eingang und Normalisierung. `available` im Prognoseprotokoll bezeichnet die Erstellung des lokalen Vorschlags. Die tatsächliche Zustellung beim Empfänger kann später liegen.

Der Sammler ordnet jede Messung nach absoluter UTC-Viertelstunde ein. Die zweite Stunde im Herbst erzeugt eigene Buckets. Kalender, Profiltage, Fenster und Termine folgen `Europe/Berlin`. Der Zeitvergleich erfolgt **vor** der Gruppierung. Ein um 15:14 Uhr eingegangener Preis kann eine Entscheidung für 15:00 Uhr niemals ändern. Ein importierter Wert muss auch schon eingelesen worden sein. Das Script bestimmt die nächste geplante Zustellung innerhalb von 45 Minuten, andernfalls verwendet es die aktuelle Zeit. Der früheste Start ist die nächste Viertelstunde ab Bezugspunkt plus 30 Minuten, inklusive Sekundenrest.

`Forecasts` hält im Umfeld beider Zustellungen mehrere Revisionen vor. Die Bewertung nimmt je Tag und Uhrzeit die jüngste rechtzeitig erstellte Revision mit maximal 45 Minuten alten Eingangsdaten. Spätere Revisionen bis etwa 20 Minuten nach dem Termin sind nur für die Bewertung einer tatsächlich darauf beruhenden KI-Wahl relevant. Fehlt vor dem Stichtag jede Revision, gibt es keine rekonstruierte Entscheidung. Die Zahl der protokollierten Termine ist daher separat gegen die geplante Laufzahl zu prüfen. Das Protokoll erfasst, was lokal ausgewählt wurde. Ob ein Client es wirklich zugestellt hat, bleibt eine eigene Frage.

## Datenpfad und Wiederanlauf

```mermaid
flowchart TD
  L["Sperre und Konfiguration"] --> B{"Messung dieses Intervalls vorhanden?"}
  B -->|Nein oder TK_SPACING fällig| H["Quelle mit begrenzter Wartezeit"]
  H --> S["Stammdaten und ID-Verzeichnis sichern"]
  S --> J["Snapshot schreiben und flush"]
  B -->|Ja, kein Preisabruf offen| R{"Veröffentlichung offen?"}
  R -->|Nein| I["Import, Metadaten oder Rückmeldungen"]
  R -->|Ja| P["Fehlende Ausgabe nachholen"]
  J --> P
  P --> F["Prognose und State prüfen"]
  F --> A["Sheet und Dashboard"]
  A --> D["Optional privates Drive-JSON"]
  D --> M["Alarm prüfen und Fortschritt sichern"]
```

Ein [Script Lock](https://developers.google.com/apps-script/reference/lock/lock) verhindert konkurrierende Arbeit im selben Projekt. Vor Freigabe werden ausstehende Tabellenänderungen abgeschlossen. Die Zuordnung von Stations-ID zu kompaktem Index steht in `Control.keys`. Das Verzeichnis wird vor dem Snapshot geschrieben. Die Preisspalte enthält wechselnde Index-Preis-Paare. Über 480 Einträgen können einzelne IDs direkt als Strings erscheinen. Die Kombination aus Generation und Antwortzeit ergibt eine Revision.

Die zuletzt geschriebene Versuchszeile und die Marker `sheetRev` und `driveRev` zeigen, welcher Schritt fehlt. Ein Fehler nach dem Snapshot wird im selben Intervall ohne neuen Preisabruf repariert. Bei neuer Viertelstunde hat die neuere Messung Vorrang. Wiederholte Drive-Schreibvorgänge verwenden dieselbe ID und denselben Inhalt. Ein fehlerhafter oder zu großer State wird vor der ersten Ausgabe abgewiesen. Zwischen den Google-Diensten existiert keine verteilte Transaktion. Ein Abbruch vor dem ersten dauerhaften Snapshot kann einen erneuten Abruf erfordern. Ein Abbruch direkt zwischen Dateianlage und Speicherung der Drive-ID kann eine verwaiste Datei hinterlassen. Die Mailreservierung bevorzugt Schutz vor Duplikaten gegenüber garantierter Zustellung.

Die private Signatur und ihre Generation stehen in `TM_CONTEXT`. Die Signatur verwendet `TM.dataFormat`, Mittelpunkt, Radius und Zielsorte. Die Struktur von 2.1.0 wird einmalig bei übereinstimmender Datenbasis umgeschrieben. Kalender, Bestätigungen, Ausschlüsse, Tankzeiten und Programmversion lösen keinen Wechsel aus. Die [Speicherreferenz](docs/DATENMODELL.md) dokumentiert Spalten, Indizes und Wiederanlaufmarker. Alte Populationen fließen weder in Abdeckung noch Preisstatistik, Bewertung, Import oder Stationsverzeichnis der aktuellen Generation ein. Ab 2.4 bleiben die Systemprotokolle erhalten. Eingelesen werden bis zu 57 Tage Messungen und 29 Tage Prognosen und Feedback, einschließlich Zeitpuffer für lokale Tagesgrenzen. Die Importtabelle wird nach Generation und Eingangszeit gefiltert. Tagesauswertungen werden einmal pro lokalem Tag erneuert. Systemtabellen dürfen nicht manuell umsortiert werden. Google-Versionshistorie, Inbox, KI-Verlauf und versandte E-Mails unterliegen eigenen Aufbewahrungsregeln.

## Quellen und Plausibilität

Die TankPuls-Umkreissuche liefert ganzzahlige Tausendstel Euro. Bei Tankerkönig werden Eurobeträge einmal gerundet. `externalId` verbindet eine TankPuls-ID mit der Tankerkönig-ID. Ohne eindeutige Verbindung bleibt die ID im Namensraum `tp:`. Ein später verfügbarer Alias kann alte Messungen zusammenführen. Bereits eingefrorene Entscheidungen bleiben unverändert. Namens- und Adressähnlichkeit reicht für eine Identität nicht aus.

Offene Stationen mit gültigem Preis zwischen 500 und 10.000 Tausendstel Euro gehen in die Messreihe ein. Bei mindestens fünf Preisen wird ein isolierter Wert verworfen, wenn er zugleich um über 40 ct/l und mehr als 25 % vom Median abweicht. Ein stabiler Preis kann seit Tagen gelten. Unplausible Zeitstempel, deutlich zukünftige Angaben und mehr als 36 Stunden unbestätigte Stationen ohne jüngeren Preis werden getrennt geprüft. Fehlende Quellzeitpunkte und ein gleichförmiger Feed bleiben diagnostische Unsicherheiten.

Ein Quellenwechsel bei zu geringer gemeinsamer Stationsmenge, zu langer Lücke oder starkem Preissprung führt zu einer zeitweisen Sperre und getrennten Trainingsreihen. [HTTP-Aufrufe](https://developers.google.com/apps-script/reference/url-fetch/url-fetch-app) verwenden zwölf Sekunden je Anfrage, keine Weiterleitungen und bei Bedarf `Retry-After` mit Backoff. Neue Live- oder Regionalaufrufe werden nur im anfänglichen 45-Sekunden-Budget begonnen. Eine eigene Gebühren- oder Laufzeitgarantie folgt daraus nicht. Die Reserve nutzt eine eigene Freigabe und mindestens fünf Minuten Abstand zum vorigen direkten Tankerkönig-Aufruf.

Unbekannte Statuswerte und ungültige Zeilen werden übersprungen. Doppelte Stations- oder TankPuls-IDs führen zum Ausschluss aller kollidierenden Zeilen, auch bei einer Namensraumauflösung. Verwertbare Restdaten bleiben mit `PARTIAL_FEED` sichtbar. Eine defekte Antworthülle oder eine leere Restmenge bleibt ein Fehler. Fehlt im bereinigten Feed jeder nutzbare offene Preis, ist der Abruf nur dann erfolgreich, wenn keine Station offen ist und mindestens die Hälfte ausdrücklich geschlossen meldet. Bei Gleichstand genügt also die Hälfte. Dieser Abruf zählt als `THIN`, beendet eine abgelaufene Fehlerserie und aktiviert keine Reserve. Andernfalls löst `NO_OPEN_PRICES` die Wiederholsperre und ggf. den Wechsel zur freigegebenen Reserve aus.

Ein unlesbarer Tankerkönig-Sonderzeiteneintrag sperrt die Planung dieser Station. Reguläre TankPuls-Zeiten ersetzen diese Sonderauskunft nicht. Ein neuer Detailversuch ist trotz frischer Standardzeiten nach 24 Stunden möglich, sofern direkter Zugriff freigegeben ist, die Station kürzlich gesehen wurde und die Wartezeiten eingehalten sind. Bis zur Klärung bleibt die Unsicherheit sichtbar.

## Kurzer Ausfall und Wiederholung ab 2.3.1

Der Sammler prüft den Abstand zu Tankerkönig direkt vor der Listenanfrage. Ein Detailabruf unterbleibt in den letzten fünf Minuten einer UTC-Viertelstunde. Mindestabstand, Zustimmung, Schlüssel und echte Sperrzeiten bleiben maßgeblich. Eine lokale Zeitgrenze (`TK_SPACING` oder `HTTP_BUDGET`) erhöht keinen Anbieterfehlerzähler. Während einer Anbietersperre weist `BACKOFF_` vor dem gespeicherten Grund auf den ausgelassenen Aufruf hin.

Bleibt die Messung wegen `tankerkoenig:TK_SPACING` ohne Anbieter, markiert ihr Status den offenen Versuch. Der nächste geeignete Lauf im selben Intervall versucht ausschließlich die ausgelassene Liste vor Hintergrundarbeiten erneut. Der Sammler behält den Fehlversuch und schreibt eine weitere Zeile mit der tatsächlichen Eingangszeit. Pro Viertelstunde zählt weiterhin höchstens ein erfolgreicher Abruf. Bei einem Überlauf zählt die Antwort im neuen Intervall. Ein Fehler der Veröffentlichung nach erfolgreicher Messung löst weiterhin nur deren Wiederherstellung aus.

Bei `NO_FEED` prüft das Modell den jüngsten erfolgreichen Live-Abruf der aktiven Generation. Nur ein nach aktuellen Ausschlüssen weiterhin ausreichendes `OK` kommt infrage. Mindestens drei offene Stationsdatensätze müssen mit ID, Messzeit und Preis zum Vektor passen. Eine neuere dünne oder geschlossene Meldung sperrt jeden Rückgriff. Die Daten müssen bei Berechnung und geplanter Zustellung jünger als 45 Minuten sein. Bei getrennter Quellenhistorie bestimmt die Quelle der Messung Profil und Preisanker. Ein echter Einbruch bei der alten Messung sperrt die Planung weiterhin. Für eine fehlende Antwort gibt es keine neue Stationszahl.

Die Planung verwendet die aktuelle Uhrzeit und prüft Öffnungszeiten, Vorlauf und alle übrigen Sperren erneut. Höchstens `LIMITED`, keine Sofortangebote, kein Preisalarm und keine modellgestützte Warteempfehlung. Die Fehlerzeile bleibt ohne Preise. Der Messzeitpunkt bleibt in `Forecasts.received`, `last_fetch` und der Altersprüfung des Rückkanals erhalten. Die Revision identifiziert weiterhin den konkreten Lauf.

## Abdeckung und Freigabe

Beide Quoten verwenden das laufende und die 95 vorherigen UTC-Viertelstundenintervalle. Die Messung muss vor dem Auswertungszeitpunkt vorliegen. Pro Intervall zählt höchstens ein Treffer. Importe zählen für keine Quote. Die Schwellen verwenden die ungerundeten Werte.

| Kennzahl | Zähler | Nenner |
| --- | --- | --- |
| `coverage24_pct` | Erfolgreiche Anbieterabrufe, auch `THIN` und gemeldete Schließungen | Alle 96 Intervalle einschließlich Nacht und ausgefallener Aufrufe |
| `price_coverage24_pct` | Intervalle mit mindestens drei nutzbaren Preisen nach aktuellen Ausschlüssen | Alle Intervalle innerhalb von `[tank_from, tank_to)` im selben Zeitraum, normalerweise 60 bei 07–22 Uhr. Bei Zeitumstellung gilt die tatsächliche Überschneidung in Berlin. |

Die niedrigere Quote entscheidet. Ab 85 % ist `READY` möglich. Von 80 % bis unter 85 % gilt höchstens `LIMITED` ohne `ABWARTEN`. Unter 80 % gibt es keine Prognose, außer wenn tatsächlich rekonstruierte Tage im aktiven Training vorkommen. Dann bleibt das Ergebnis höchstens `LIMITED`. Ein aktivierter Import allein genügt nicht. Fehlende aktuelle Preise, weniger als drei nutzbare Preise im letzten erfolgreichen Abruf, fehlende Profiltage und die übrigen Sperrgründe gelten weiterhin. Eine geschlossene Nacht erhöht also die Abrufquote, während der Schließung entsteht kein Kaufangebot.

Beispiel mit 96 erfolgreichen Abrufen, davon 28 nachts mit weniger als drei Preisen, und 60 voll belegten Tankintervallen ergibt zweimal 100 %. Fehlen hingegen 20 Nachtabrufe, bleiben 76/96 = 79,17 % Abrufabdeckung bei 100 % Preisdichte. Ohne Import reicht das für keine Prognose.

Für die Modellbildung werden ausgeschlossene Stationen aus den Preisvektoren herausgefiltert und Anzahl sowie Preisquantil neu ermittelt. Die nachträgliche Erfolgskontrolle verwendet die ursprünglichen Messungen mit den damaligen Kandidaten. Bei mehr als 80 Stationen haben zugelassene und dann bestätigte Stationen vor der Entfernung Vorrang. Neue Bestätigungen können daher die künftig erfasste Auswahl verändern. Für frühere nicht erfasste Preise bleibt die Lücke bestehen.

## Prognose und Warteentscheidung

1. **Datenbasis.** Bei mindestens drei nutzbaren Preisen gilt ein Slot als ausreichend besetzt. Pro Tag müssen mindestens 80 % des konfigurierten Zeitbereichs belegt sein. Eine Stationsreihe benötigt mindestens acht Slots pro Tag und vier jüngere Profiltage. Für ein beobachtbares Stundenfenster genügen vier Viertelstundenwerte.
2. **Niveau.** Für jede Station wird der Tagesmedian abgezogen. Der Median der letzten bis zu vier geeigneten Live-Messungen der vergangenen 60 Minuten nach Abzug des typischen Zeiteffekts verankert die aktuelle Prognose. Das ersatzweise herangezogene Tagesniveau ist höchstens zwei Tage alt.
3. **Form.** Die Basis nutzt sieben vorangegangene Kalendertage. Jede Station liefert je Slot höchstens einen um ihren Tagesmedian bereinigten Wert pro Tag. Erforderlich sind drei Werte und mindestens 60 % der geeigneten Stationstage. Alle Wochentage, Feiertage, Heiligabend und Silvester werden einbezogen. Kalender und Sonderzeiten gelten unabhängig davon für die Zulässigkeit.
4. **Trend.** Über sieben zurückliegende Kalendertage werden zeitgleiche Preisunterschiede derselben Stationen je Tagespaar zusammengefasst. Der Median der Tagessteigungen wird auf ±2,5 ct/l je Tag begrenzt, halbiert und für höchstens zwei Tage fortgeschrieben. Damit ist der siebte Tag keine lineare Langfristextrapolation.
5. **Fenster.** Der Score ist der größte der vier modellierten oberen Quartile im Intervall [Beginn, Beginn + 60 Minuten). Vier Messpunkte bilden keine durchgehende Preisgarantie. Öffnungszeiten müssen zusätzlich einen 15-Minuten-Puffer abdecken. Eine bekannte Sonderschließung begrenzt auch `not_after`. Die beste bestätigte Wahl bleibt erhalten. Bei geringerem Preis erscheint daneben ein ungeprüftes Angebot. Für die heute zuerst gewählte Station wird, soweit möglich, ein späteres nicht überlappendes Fenster berechnet.
6. **Entscheidung.** Der Vergleich nutzt den gerundeten Basisscore. Bei ROZ 98 werden für ein festes Urteil bestätigte Angebote verlangt. `ABWARTEN` benötigt bei ausreichender Datenqualität eine positive Differenz mindestens in Höhe von `wait_ct`, oberhalb der Fehlerschätzung und mit jüngeren Preisankern. Die Fehlerschätzung nutzt zunächst einen zeitlich getrennten Stations- und Slotvergleich, später ab fünf auswertbaren Zieltagen den Fehler der für heute gewählten Stunde. Fehlt der Schätzwert (`noise_ct = null`), bleibt bei sonst ausreichender Evidenz und erreichtem positivem Mindestvorteil die heutige Wahl mit `OPTIONAL_TANKEN` und `NO_ERROR_ESTIMATE` bestehen. Eine berechnete Null ist dagegen ein gültiger Messwert. Das ist eine Heuristik. Für einzelne Fernhorizonte ist die Unsicherheit nicht kalibriert. Eine harte Frist beschränkt alle Kandidaten.

### Regelbrüche im Markt

Das lokale Urteil in Dashboard und JSON sowie die Vorschläge zu Taskzeiten extrapolieren frühere Beobachtungen. Eine Änderung der Preisregeln ist dem Modell unbekannt. Die [KI-Tasks](Task-Instruktionen.txt) prüfen den Zeitraum von `profile_from` bis zum letzten betrachteten Fenster und berücksichtigen Richtung und Zeitpunkt eines möglichen Preissprungs. Nach dem Wechsel gelten gemischte Profile als unsicher, bis mindestens vier Profiltage aus der neuen Phase vorliegen. Ohne KI begrenzt `deadline` die Auswahl manuell auf die Zeit vor dem Wechsel. Danach `deadline` wieder leeren. Die Frist entfernt keine alten Trainingstage.

### Modell C

Das bisherige Schattenmodell mit 28 Tagen, Tagesgruppen und Dreitagesprüfung bleibt als Vergleich erhalten. Es verwendet die Freigabe der Basis. Die Variantenbuchstaben A bis F im [Experiment](docs/MODELLVERGLEICH.md) bezeichnen separat die Bruchstrategien. Die neuen Vergleichsmodelle dürfen bei zu kurzer Basishistorie ihre eigene Historie nutzen. Gemeinsame Sicherheitsgrenzen bleiben wirksam. Kein Schattenmodell ändert die produktive Wahl.

### Struktur und Unsicherheit

Die zentrale [Modellrichtlinie](src/ModelPolicy.gs) trennt Niveau, Profil, Trend, Formänderung, Fehler und Taskzeiten. Vier lückenlose Referenztage werden mit drei Verdachts- oder vier Bestätigungstagen verglichen. Pro Station zählen nur gemeinsame Slots, zentriert auf deren jeweiligen Tagesmedian. Mindestens drei und mindestens die Hälfte der Stationen müssen durchgängig vertreten sein. Ein Slot verlangt mindestens drei und 75 % dieser Stationen. Über mindestens 24 Slots muss das obere Quartil der absoluten medianen Änderung 1,5 ct/l erreichen. In mindestens einem Viertel der Slots muss die mediane Änderung je Bestätigungstag im selben Slot mit gleichem Vorzeichen mindestens 1,2 ct/l betragen. Die Richtung darf sich zwischen Slots unterscheiden.

Fehlende Tage, Quellenmischung, Wechsel zwischen Import und Live-Daten sowie unzureichende Stationsüberschneidung schränken die Prüfung ein. Ein Wechsel innerhalb einer stabilen Teilpopulation kann sichtbar bleiben. Die Kennung bezieht sich nur auf das aktuelle Fenster. Ein späteres NORMAL ist kein Beweis der Rückkehr zur alten Form. Eine Bestätigung wird allein für zwei Vergleichsmodelle gespeichert. Für die Basis bleiben Training, Region, Fehler und Zeitvorschläge erhalten.

`PROFILE_UNSTABLE` prüft die heutigen stationsweise zentrierten Residuen nach mindestens zwölf verwertbaren Slots und drei Stationen. Ein oberes Quartil von mindestens 1,8 ct/l begrenzt die Freigabe. Der tägliche Slotvergleich nutzt dieselbe Profilfunktion mit dem Vorabendniveau als Prognose am Tagesbeginn. Ab zwei Tagen und 100 Paaren gilt ein MAE über 5 ct/l oder über 3 ct/l und dem 1,5-Fachen der Vortagsregel als auffällig. Beide Warnungen begrenzen auf LIMITED. Dasselbe gilt ab fünf bewerteten D0-Tagen dieser Version bei mehr als 5 ct/l Mehrpreis oder über 40 % fehlenden Ergebnissen. Fehlende Fehlerdaten erlauben kein modellgestütztes Warten. Quellenkonflikt im ersten Tag, echter Stationsrückgang, Regionskonflikt, statischer Feed und THIN bleiben Plansperren. Nach kritischem Quellenwechsel bleiben Trainingsquellen bis zu 42 Tage getrennt. Das kann trotz voller Rohhistorie vorübergehend Daten kosten.

## Bewertung

`plan_` und `choose_` erzeugen die tatsächlichen Vorschläge. Der Sammler speichert Modellversion, Bewertungszeit, Stationsidentitäten, Sortimentsstand, Entfernung, erlaubte Startintervalle und ausgewählte Scores. Die spätere Prüfung verwendet diese Intervalle. Neu gemeldete Öffnungszeiten und heutige Ausschlüsse ersetzen sie nicht. Für die Regel `ABWARTEN` zählt das damals fest gewählte spätere Fenster, selbst wenn ein neuer Task am Folgetag anders entscheidet.

Der realisierte Preis einer Stunde ist das Maximum der vier abgerufenen Basispreise. Der Mehrpreis entspricht der Differenz zur besten vollständig beobachtbaren zulässigen Stunde. Fehlt ein eigener Messpunkt, zählt die Wahl als nicht überprüfbar. Bei einem vollständig unbeobachteten zulässigen Tag fehlt die siebentägige Referenz. Ausfälle innerhalb eines teilweise beobachtbaren Tages können das scheinbare Optimum verzerren. Für bestätigte Entscheidungen werden auch rückblickend nur damals bestätigte Stationen als Referenz betrachtet. Der Aufschlag für ROZ 98 ist nicht Gegenstand der Erfolgsmessung.

Die Vergleiche nutzen den Kauf im ursprünglich gewählten heutigen Fenster, die Wiederholung der gestrigen Viertelstundenpreise und Modell C. Die Differenzen beziehen sich auf jeweils gemeinsam beobachtbare Paare. Zahl der Entscheidungen, Zahl der Kalendertage und fehlende Ergebnisse werden getrennt berichtet. Überlappende Horizonte hängen statistisch zusammen.

## Vorschläge für Taskzeiten

Die Auswertung nutzt bis zu 56 abgeschlossene lokale Tage unabhängig von Profilgrenzen und prüft für jeden Lauf, ob 30, 60, 90 oder 120 Minuten frühere Zustellung zusätzliche günstige Stunden eröffnet hätte. Sie nimmt nur Live-Tage mit ausreichender zeitlicher Abdeckung und mindestens drei vollständig bepreisten Stationen je verglichenem Start. Mindestens zehn Tage, ein materieller Vorteil an mindestens 40 % dieser Tage und im Mittel mindestens 1 ct/l sind erforderlich. Die erste passende Verschiebung wird vorgeschlagen. Das ist ein Rückblick auf zusätzliche Preisgelegenheiten. Er misst weder Reisezeit noch den tatsächlichen Nutzen zweier kombinierter Tasks. Ein späterer Lauf verkleinert die verbleibende Zeitmenge. Sein möglicher Informationsgewinn wird derzeit nicht geschätzt.

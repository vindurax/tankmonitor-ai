# Tankmonitor 2.3.1 · Befund und Abnahme

**Privater Betriebsvergleich vom 16.12.2026 · Europe/Berlin**  
Das produktive Sheet wurde ausschließlich gelesen. Die neue Version lief lokal mit simulierten Google-Diensten. Keine Änderung an Script, Tasks, Triggern, Providern, Einstellungen oder Messreihen.

## Was die Messungen belegen

| Stand | Messzeilen gesamt | TankPuls | Tankerkönig | Ohne Anbieter | Abrufe / Preisdichte 24 h |
| --- | ---: | ---: | ---: | ---: | ---: |
| 18:30 Uhr | 360 | 136 | 208 | 16 | 95 % / 95 % |
| 18:45 Uhr | 361 | 136 | 208 | 17 | 94 % / 93 % |

Um 18:45 gehörten 346 Zeilen zur aktiven Generation 7, davon 123 TankPuls, 208 Tankerkönig und 15 ohne Anbieter. Die Gesamtzählung umfasst ältere Generationen. Die Modellrechnung verwendet nur die aktive. Die Statuswerte der 17 fehlenden Abrufe waren viermal HTTP_BUDGET, viermal HTTP_400 und neunmal HTTP_403. Aus den Zeilen lässt sich in 2.3.0 die Anzahl wirklich gesendeter HTTP-Anfragen nicht ablesen.

| Spur | Befund |
| --- | --- |
| Snapshots!A360:K360 | Tankerkönig um 18:15:06,652 Uhr. 39 gemeldete Stationen und 38 Rohpreise. Nach den aktuellen Ausschlüssen bleiben 25 nutzbare Preise. |
| Snapshots!A361:K362 | Um 18:30:07,467 und 18:45:06,326 Uhr kein Anbieter und kein Preisvektor. Zweimal tankpuls:HTTP_403. |
| Stations, Spalte F | Detailversuche um 18:25:04,347 und 18:40:05,317 Uhr. Die zugehörigen Öffnungszeiten wurden aktualisiert. Der zweite Zeitstempel entspricht tk_last in Control!A2. |
| Control!A2 | TankPuls-Fehlerzähler 14, gesperrt bis 17.12.2026, 00:15:06 Uhr. Für 18:45 ergibt received − load_ms den Sammlerstart um 18:45:04,860 Uhr. |
| State!A1 und Dashboard | Modell 2.3.0, fünf Profiltage. Um 18:45 ist last_fetch weiterhin die Messung von 18:15. NO_FEED, RECONSTRUCTED und STATION_COUNT_DROP, kein Plan. |

**Entscheidender Zeitvergleich**  
18:45:04,860 − 18:40:05,317 = 299,543 Sekunden. 2.3.0 prüft bereits beim Sammlerstart, ob 300 Sekunden vergangen sind. Damit fällt die Reserve 457 Millisekunden zu früh aus der Auswahl. Beim Schreiben der Fehlerzeile wäre die Wartezeit bereits abgelaufen. TankPuls befindet sich im Backoff. Die Funktion chooseProvider_ gibt dabei den früheren Code erneut aus. Für diese beiden Anbieter war im 18:45-Lauf nach der 2.3.0-Logik kein neuer Listenaufruf möglich.

Auch für 18:30 ist der vorherige Detailabruf belegt. Der damalige Sammlerstart ist im aktuellen Control überschrieben. Der genaue Abstand lässt sich deshalb nur für 18:45 nachrechnen. Die Ursache der ursprünglichen TankPuls-Ablehnung bleibt offen. Ein Wechsel der Anbieterreihenfolge hätte die gemeinsame Tankerkönig-Sperrzeit nicht aufgehoben.

## Vergleich der Modellrechnung

Beide Builds erhielten dieselben zeitlich begrenzten Eingaben. Stationskennungen und Adressen wurden für den lokalen Vergleich ersetzt. Die Rechnung nutzte die Preisvektoren der aktiven Generation, die verfügbaren Importintervalle und die Filter der Installation. Für 18:30 wurde der Rechenzeitpunkt rund drei Sekunden nach der Fehlerzeile angesetzt. Später aktualisierte Öffnungszeiten wurden für diesen Vergleich gesperrt. Der frühere Metadatenstand ist nicht vollständig rekonstruierbar. Der Vergleich prüft die Freigabe und liefert keine historische Kaufempfehlung.

| Zeitpunkt | Version 2.3.0 | Version 2.3.1 bei identischer Abruflücke |
| --- | --- | --- |
| 18:30 | INSUFFICIENT · NO_WINDOW | LIMITED · OPTIONAL_TANKEN · Messalter rund 15 Minuten |
| 18:45 | INSUFFICIENT · NO_WINDOW | LIMITED · OPTIONAL_TANKEN · Messalter rund 30 Minuten |

Die Zahl der Profiltage und beide Quoten blieben unverändert. Der Ausfall bleibt sichtbar. Die Rechnung unterstellt absichtlich dieselbe Lücke, um die Prognoselogik isoliert zu prüfen. Ob eine echte Anfrage mit dem neuen Zeitablauf erfolgreich gewesen wäre, ist offen.

## Änderungen und Grenzen

- Der Sammler schützt die letzten fünf Minuten einer Viertelstunde vor Tankerkönig-Detailanfragen. Das kann die Ergänzung von Öffnungszeiten verzögern. Er prüft die Wartezeit direkt vor dem Listenabruf. Ein lokales HTTP-Budget oder ein Abstandskonflikt erzeugt keine neue Anbietersperre.
- Bei bestehender Sperre erscheint etwa tankpuls:BACKOFF_HTTP_403. Bleibt die Abfrage wegen tankerkoenig:TK_SPACING ohne Anbieter, darf der nächste geeignete Trigger im selben Intervall die Liste nachholen. Die Fehlerzeile bleibt erhalten. Die Antwort erhält ihre tatsächliche Eingangszeit und eine eigene Revision. Die Abdeckung zählt je Intervall höchstens einen Erfolg.
- Ohne aktuelle Antwort entsteht keine neue Stationszahl. Ein echter Einbruch der letzten verwendeten Antwort bleibt als PRIOR_COUNT_DROP ein Sperrgrund.
- Nur die jüngste erfolgreiche Live-Antwort mit Status OK kommt infrage. Sie muss bei Berechnung und geplanter Zustellung jünger als 45 Minuten sein. Spätere THIN- oder Schließmeldungen werden respektiert. Erforderlich sind mindestens drei zur Messung passende offene Stationen nach Filterung und alle üblichen Qualitätsprüfungen.
- Bei NO_FEED und LAST_OBSERVATION bleibt provider.active leer. provider.observation liefert Quelle, Originalzeit und Alter bei Berechnung. Ein Plan ist höchstens LIMITED. Keine Sofortangebote, keine modellgestützte Warteempfehlung, kein Preisalarm. Für die spätere Bewertung und den Rückkanal gilt die ursprüngliche Messzeit.

## Einspielen und prüfen

1. Im bisherigen Apps-Script-Projekt den gesamten Inhalt von Code.gs durch den neuen Browser-Build ersetzen und speichern. Nur eine Installationsmethode verwenden. Kein neues setup, kein Import, kein Triggerwechsel. provider kann auf auto bleiben.
2. selfTest ausführen. Erwartet werden 45 bestandene Prüfungen. Nach dem nächsten regulären Abruf in State!A1 Modell 2.3.1, Schema 5 und unveränderte Generation prüfen. Bei aktivem Export die Revision in Drive vergleichen.
3. Den Codeblock der neuen Task-Vorlage je Client mit den bisherigen privaten Links, CLIENT, VERGLEICHSLITER und der eigenen Inbox-Einstellung übernehmen. Ältere Vorlagen verwerfen jeden State ohne aktiven Anbieter.
4. Bei einer echten Lücke die Zeiten und Codes in Control, Snapshots, Dashboard und State vergleichen. Bei erfolgreicher neuer Messung muss LAST_OBSERVATION verschwinden. Den aktuellen Anbieter und den neuen Messzeitpunkt kontrollieren.

**Prüfstand**  
102/102 Offline-Tests auch aus dem erneut entpackten Archiv. Von 16 zusätzlichen Tests scheiterten 13 auf 2.3.0. Die 45 Prüfungen des Editor-Selbsttests sind enthalten. Sie liefen zusätzlich separat im gebündelten Code ohne HTTP. Der simulierte Versionswechsel erhielt Generation, Kontext, Verzeichnis, vorhandene Messungen, Prognosen, Import und Drive-Datei. Der Neubau reproduzierte Code und sieben Beispiele bytegenau. Keine Live-Ausführung von 2.3.1, kein Versand und keine Veröffentlichung.

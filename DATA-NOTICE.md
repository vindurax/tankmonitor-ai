# Datenquellen und Nutzungszweck

Seit 2.4 bleiben die historischen Messungen, Importe, Prognosen und angenommenen Rückmeldungen in der privaten Tabelle erhalten. Bei einem Generationswechsel wird das bisherige Schlüsselverzeichnis gesichert. Prüfe Speicherverbrauch und Freigaben regelmäßig. Auch lokal pseudonymisierte Vergleichsdateien können durch Preise und Zeitpunkte Rückschlüsse auf den Standort erlauben.

Tankmonitor dient der privaten Verbraucherinformation über Kraftstoffpreise. Die Software verarbeitet Stationsdaten, bildet eigene Kennzahlen und schätzt mögliche spätere Preise. Die an der Tankstelle ausgewiesenen Preise sind entscheidend.

**Markttransparenzstelle für Kraftstoffe (MTS-K) über [Tankerkönig](https://www.tankerkoenig.de) · [Creative Commons Namensnennung 4.0](https://creativecommons.org/licenses/by/4.0/deed.de) · [TankPuls](https://tankpuls.de/)**. Eigene Auswahl, Zeitrasterung, statistische Auswertung und Schätzung von ROZ 98. Die zugehörigen Lizenz- und Vertragsbedingungen sind je Bezugsweg zu beachten.

- Die über TankPuls bezogenen Daten dienen ausschließlich der Verbraucherinformation über aktuelle Kraftstoffpreise. Ausgeschlossen sind die Nutzung durch die Mineralölwirtschaft und die in § 5 genannten Tätigkeiten zur Marktbeobachtung sowie der Verkauf oder die entgeltliche Weitergabe von Rohdaten. Quellenangabe beibehalten, dokumentierte Limits beachten und bei eigener Bereitstellung die Zweckbindung weitergeben. Siehe [TankPuls §§ 5 und 11](https://www.tankpuls.de/agb.html) und [OpenAPI](https://api.tankpuls.de/docs/openapi.json).
- Beim optionalen Direktbezug schränken die [Geschäftsbedingungen von Tankerkönig](https://onboarding.tankerkoenig.de/geschaeftsbedingungen) die Weitergabe der Datensätze ein. Deshalb ist die Reserve standardmäßig deaktiviert. Externen Einsatz einschließlich KI-Verarbeitung vor Aktivierung klären. Der Schalter aktiviert die Schnittstelle, er erteilt keine Nutzungsrechte.
- [§ 4 Abs. 2 MTS-Kraftstoff-Verordnung](https://www.gesetze-im-internet.de/mtskraftv/__4.html) regelt die Meldung von Preisänderungen für Super E5, Super E10 und Diesel durch Meldepflichtige. Super Plus ist keine direkt beobachtete Sorte dieses Projekts.
- Die [MIT-Lizenz](LICENSE) erfasst den Programmcode. Die Testdateien unter `examples/` enthalten ausschließlich synthetische Eingaben. Die ausgewiesenen historischen Kennzahlen sind eigene Berechnungen. Historische Rohdaten sind kein Bestandteil des Repositories.

## Private Daten

Mittelpunkt, Schlüssel und Mailadresse werden in [Script Properties](https://developers.google.com/apps-script/guides/properties) gehalten. Die räumliche Abfrage übermittelt dem Anbieter den Mittelpunkt und Radius. Google verarbeitet Tabellen, Skript, optional den Drive-Export und E-Mail. Freigegebene KI-Dienste sehen den bereitgestellten Ausschnitt. Mehrere bekannte Stationsorte und genaue Luftlinien können gemeinsam den privaten Suchmittelpunkt nahezu punktgenau verraten. Verwende möglichst einen öffentlichen Referenzpunkt.

Seit 2.2.0 enthalten State und Drive-JSON keine Meterangaben mehr. Auch die optionalen groben Klassen ab oder unter 5 km sind standardmäßig aus. Selbst grobe Klassen, Stationsauswahl, Adressen, Preisreihenfolge bei Gleichstand und Uhrzeiten können das Suchgebiet und Gewohnheiten eingrenzen. Die internen Daten in `Stations` und `Forecasts` enthalten weiterhin genaue Entfernungen. Ein Zugriff auf die gesamte Arbeitsmappe kann diese offenlegen.

Prüfe beim Wechsel den neuen Dateistand, bisherige Freigaben, alte Exporte und KI-Verläufe. Ein Update entfernt keine Kopien und Versionsstände. Bei ausgeschaltetem Export bleibt auch der letzte Drive-Inhalt unverändert. Wer nur das JSON teilen will, sollte der KI ausschließlich diese Datei zugänglich machen und den Sheet-Fallback im privaten Task entfernen.

Nur vertrauenswürdige Personen dürfen das gebundene Projekt bearbeiten. Der Sammler legt keine öffentliche Freigabe an. Das [allgemeine Zugriffsrecht PRIVATE](https://developers.google.com/apps-script/reference/drive/access) schließt einzeln erteilte Rechte nicht aus. Eine Beschränkung in einer Taskanweisung ersetzt keine Zugriffskontrolle.

Keine echten Konfigurationsdateien, Rohdaten, Drive-URLs, Kontoadressen, Bildschirmfotos produktiver Tabellen oder Schlüssel in Issues, Commits, Prompts für Dritte oder Testprotokolle übernehmen. Ein versehentlich veröffentlichter Schlüssel sollte beim Anbieter erneuert werden. Das spätere Löschen aus dem aktuellen Dateistand entfernt ihn nicht aus älteren Git-Versionen.

# Tankmonitor

**Heute tanken oder warten?** Tankmonitor vergleicht erreichbare Stundenfenster bei Tankstellen in Deiner Umgebung. Er speichert die Entscheidung und prüft später an den tatsächlich abgerufenen Preisen, wie teuer die gewählte Stunde im Vergleich zu den Alternativen war.

Google Apps Script V8 · Google Sheets · Deutschland · Version 2.4.1 · State-Schema 5 · [MIT](LICENSE)

> **ABWARTEN** · Freitag, 11.12., 07:00–08:00 Uhr
>
> Station 1, Musterweg 1, Beispielstadt · ROZ 98 bestätigt · geschätzt **1,829 €/l**
>
> Heute 18:00–19:00 Uhr läge die Schätzung bei 1,849 €/l. Modellvorteil morgen **2,0 ct/l**, etwa 1 € bei 50 Litern. Vor der Fahrt neu prüfen.

Dieses [synthetische Beispiel](examples/normal.json) verwendet E5 als Indikator. Es rechnet mit einem konstanten Aufschlag von 8 ct/l. Der Aufschlag ändert den Stationsvergleich rechnerisch um 0 ct/l. Die echte Preisdifferenz kann je Station und Zeitpunkt variieren.

## In wenigen Schritten zum ersten Lauf

1. Erstelle ein **neues**, privates [Google Sheet](https://sheets.new). Öffne *Erweiterungen → Apps Script*. Kopiere den vollständigen Inhalt von [dist/Tankmonitor.gs](dist/Tankmonitor.gs) in `Code.gs` und ersetze den Beispielcode. Bei GitHub dazu die Rohansicht öffnen. Speichern. Diese eine Datei enthält alle Module.
2. Stelle die Projektzeitzone auf `Europe/Berlin` und verwende die V8-Laufzeit. Führe `selfTest` aus. Erwartet werden **45 von 45** im Ausführungsprotokoll. Die Tests brauchen keine Zugangsdaten und lösen keine Netzwerkzugriffe aus. Google kann bereits für das Gesamtprojekt Berechtigungen abfragen.
3. Lege in *Projekteinstellungen → Skripteigenschaften* die drei folgenden Werte als Text an. Der Berlin-Test nutzt den Platz der Republik als öffentlichen Bezugspunkt. Für Deine Region ersetzt Du alle drei Werte. Dezimalpunkt verwenden.

| Eigenschaft | Berlin-Test | Bedeutung |
| --- | --- | --- |
| `TM_LAT` | `52.5186` | Breitengrad eines frei gewählten Suchmittelpunkts |
| `TM_LNG` | `13.374` | Längengrad |
| `TM_STATE` | `BE` | Zweistelliger Bundeslandcode für den Kalender, etwa `NW` oder `SN` |

4. Führe `setup` aus. Kontrolliere im Tab **Config** den Kraftstoff und den Radius. Für einen direkten E5-Test genügt `fuel = e5`. Die Voreinstellung `super_plus` erfordert einen Sortimentsnachweis für eine verbindlich formulierte Stationsauswahl.
5. Führe `collect` einmal aus. **Dashboard** zeigt den Datenstand. **Stations** listet IDs. **Snapshots** enthält die erste Messung oder einen Fehlerstatus. In **State** stehen JSON in A1 und der private Drive-Link in A3. `WARMUP` und geringe Abdeckung sind anfangs normal.
6. Optional nach erfolgreichem TankPuls-Abruf `startHistory` ausführen. Anschließend `enableCollector` starten, auch ohne Import. Prüfe nach 15–30 Minuten die nächste Messung und eine geänderte `revision`. Ein Trigger wacht alle fünf Minuten auf. Regulär erfolgt eine Preisabfrage je UTC-Viertelstunde.

Für den Browserweg brauchst Du weder Node.js noch `clasp`, eine öffentliche Freigabe oder eine Web-App. Die Anwendung funktioniert auch ohne KI. Die Kontodienste und den Empfang einer echten Mail prüfst Du einmalig mit dem [Abnahmeprotokoll](docs/INSTALLATION.md#abnahme-im-google-konto).

**[Update von 2.4.0](docs/INSTALLATION.md#update-von-240-auf-241)** · Die Entscheidungsregeln bleiben gleich. Für bestehende Installationen ist das Update optional.

**[Update von 2.3.1](docs/INSTALLATION.md#update-von-231-auf-240)** im selben Projekt. Ersetze den Code und die private Task-Vorlage. Kein neues Setup. Bei einem kurzen Ausfall zeigt das Dashboard ggf. noch eingeschränkte Planfenster mit Quelle und Alter der letzten Messung. Der Abruffehler bleibt sichtbar. Ein Preisalarm erfordert eine neue Messung.

**[Update von 2.2.0](docs/INSTALLATION.md#update-von-220-auf-230)** im bestehenden Projekt durchführen und die private Task-Beschreibung erneuern. Messreihe, Schema 5 und Datenformat 1 bleiben erhalten. Bei einer fehlenden Fehlerschätzung zeigt das Dashboard trotz rechnerischen Wartevorteils „Fehlerschätzung fehlt noch“.

**Update von 2.1.0** im selben gebundenen Projekt durchführen. Die aktive Messreihe bleibt bei unverändertem Mittelpunkt, Radius und Kraftstoff erhalten. Die [Update-Anleitung](docs/INSTALLATION.md#update-von-210) beschreibt die Übernahme der Einstellungen, das Datumsformat und die Kontrolle des Exports. Der Wechsel von 2.0 mit Schema 4 erfordert weiterhin ein neues Sheet.

## Was als Preis gilt

| `Config → fuel` | Preisreihe | Zusätzliche Annahme |
| --- | --- | --- |
| `e5` | Super E5 | keine |
| `e10` | Super E10 | keine |
| `diesel` | Diesel | keine |
| `super_plus` | E5 + `offset_eur` | Aufschlag und Verfügbarkeit von Super Plus ROZ 98 getrennt prüfen |

Pro Installation wird eine Sorte beobachtet. Für parallele Reihen können mehrere private Kopien verwendet werden. Bei einem Sortenwechsel beginnt eine getrennte Auswertung. Die Meldepflicht für Preisänderungen umfasst bei meldepflichtigen Anbietern [E5, E10 und Diesel](https://www.gesetze-im-internet.de/mtskraftv/__4.html). Ein ROZ-100- oder ROZ-102-Angebot belegt kein ROZ 98.

- Trage geprüfte Stations-IDs aus **Stations** in `confirmed_super_plus_ids` ein. Die Bestätigung gilt ab der nächsten neuen Messung und erhält die Historie. Für Stationen ohne 98er gibt es `unavailable_98_ids`. Preiswerte ungeprüfte Alternativen bleiben erkennbar. Ohne Bestätigung gibt es eine bedingte Empfehlung und keinen unmittelbaren 98er-Preisalarm.
- Für **E-Mail** genügt die Skripteigenschaft `TM_ALERT_TO` mit Deiner eigenen Adresse. Dann meldet der Sammler neu auftretende Preisrückgänge sowie begründete Vorschläge, die Zustellung eines KI-Tasks auf eine frühere Uhrzeit zu verschieben. Ohne Adresse bleibt der Versand aus.
- Für **ChatGPT oder Gemini** hinterlege in einer privaten Kopie von [Task-Instruktionen.txt](Task-Instruktionen.txt) die beiden neuen Links. Richte den Task täglich um 09:00 und 15:00 Uhr ein. Der [optionale Rückkanal](docs/INSTALLATION.md#ki-rückmeldungen) macht auch KI-Korrekturen messbar.

**Abdeckung im Dashboard.** Die Abrufquote zählt auch nachts jede erfolgreiche Antwort, einschließlich gemeldeter Schließungen. Die Preisdichte zählt nur Viertelstunden im eingestellten Tankzeitraum mit mindestens drei verwendbaren Preisen. [Schwellen und Ausnahmen](ARCHITECTURE.md#abdeckung-und-freigabe) erklären, wann der Sammler eine Prognose oder eine Warteempfehlung zurückhält.

**Standortschutz.** State und Drive-JSON enthalten weiterhin Stationsadressen. Entfernungen fehlen standardmäßig. Im Hauptsheet sind genaue Distanzen gespeichert. Für den Zugriff nur auf die JSON-Datei den Sheet-Fallback entfernen und die tatsächlichen [Zugriffsrechte](DATA-NOTICE.md#private-daten) entsprechend begrenzen.

## Wie eine Empfehlung entsteht

```mermaid
flowchart TD
  P["TankPuls"] --> C["Sammler und Datenprüfung"]
  T["Tankerkönig optional"] --> C
  C --> S["Zeitgestempelte Messungen"]
  H["Importierte Preisintervalle"] --> M["Stationsprofile"]
  S --> M
  M --> D["Fenster und Warteentscheidung"]
  M --> V["Vergleichsmodelle"]
  D --> A["Dashboard und private JSON-Datei"]
  D --> F["Gespeicherte Prognosen"]
  V --> F
  A --> K["KI-Task mit Marktrecherche"]
  K --> R["Optionale Rückmeldung"]
  F --> E["Spätere Bewertung"]
  S --> E
  R --> E
  E --> A
```

**A · Entscheidung.** Heute plus sechs Folgetage, standardmäßig 30 Minuten Vorlauf und 15 Minuten Schließpuffer. Abwarten setzt eine vorhandene Fehlerschätzung voraus. Der Vorteil muss die eingestellte Schwelle erreichen (standardmäßig 2 ct/l) und größer als die Fehlerschätzung sein. Ein optionaler Endtermin begrenzt die Auswahl.

**B · Überprüfung.** Zu jeder geplanten Zustellung zählt die letzte rechtzeitig erstellte Modellentscheidung. Spätere Messungen bewerten die Auswahl gegenüber einem Kauf heute, der Vortagsregel und dem rückblickend besten beobachtbaren Fenster. Fehlende Ergebnisse werden gezählt.

**C · Parallelvergleich.** Die vorläufige Basis lernt aus sieben Kalendertagen, einschließlich Wochenenden und Sondertagen. Vorgaben zur Öffnung gelten weiterhin. Eine auffällige Tagesform löst keinen Neustart mehr aus. Längere, gewichtete und kalendarische Varianten laufen zur Kontrolle mit. Der [Modellvergleich](docs/MODELLVERGLEICH.md) beschreibt die Grenzen der Aussagekraft.

**D · Nutzbarkeit.** Die Ausgabe trennt Messung, Prognose, Sortiment und Öffnung. Soweit vorhanden enthält sie eine zweite Station und ein zeitversetztes Ersatzfenster. Eine KI kann externe Erkenntnisse einbeziehen und eine abweichende Wahl begründen.

**Wenn Du bald tanken musst.** Lies zuerst „Beobachtet“ samt Messzeit. Die Zeile „Früher günstig“ zeigt gegebenenfalls das früheste volle Fenster bis 0,5 ct/l über der besten vergleichbaren Stunde des ersten verfügbaren Tages. „Jetzt minus Plan“ vergleicht den gemessenen Preis mit der Prognose. „Heute minus später“ vergleicht zwei Prognosen. Positive Werte begünstigen jeweils die zweite Option. Bei 50 Litern entspricht 1 ct/l genau 0,50 €. Fahrkosten und Reichweite kennt das Modell nicht.

**Regelbrüche im Markt.** Das lokale Urteil und die Vorschläge für Taskzeiten kennen bevorstehende Änderungen von Preisregeln, Steuern oder Rabatten nicht. Die aktualisierten KI-Tasks prüfen solche Änderungen bei jedem Lauf. Ohne KI kannst Du die Auswahl mit `deadline` auf Fenster vor dem Wechsel begrenzen. Leere `deadline` danach wieder, sonst blockiert der abgelaufene Termin weitere Vorschläge.

## Entwicklung und Nachweise

| Einstieg | Inhalt |
| --- | --- |
| [Installation und Betrieb](docs/INSTALLATION.md) | Konfiguration, Mail, Trigger, Import, Fehlerbehebung, `clasp` |
| [Architektur](ARCHITECTURE.md) | Modell, Zeitgrenzen, Speicherung, Fehlerpfade |
| [Datenvertrag](docs/STATE.md) | JSON, Einheiten, Qualitätsflags, KI-Rückmeldungen |
| [Internes Datenmodell](docs/DATENMODELL.md) | Tabellen, Preisvektoren, Control, Forecasts und Generation |
| [Änderungen](CHANGELOG.md) und Audits [2.1.0](docs/AUDIT-2.1.0.md), [2.2.0](docs/AUDIT-2.2.0.md) | Versionswechsel und ursprüngliche Befunde |
| [Modellvergleich](docs/MODELLVERGLEICH.md) | Rücktest, Messgrößen, Szenarien und Auswahlgrenzen |
| [Prüfbericht](docs/VALIDATION.md) | Gegenproben, Lasttest, Grenzen des historischen Vergleichs |
| [Arbeitsregeln](AGENTS.md) und [Roadmap](ROADMAP.md) | Einstieg in den Code, nächste überprüfbare Schritte |
| [Datennutzung](DATA-NOTICE.md) | Quellen, Zweckbindung und private Daten |

Für die lokale Entwicklung reicht Node.js ab Version 22. Das Projekt hat keine npm-Abhängigkeiten.

```sh
npm test
npm run build
npm run examples
```

Nach Änderungen an `src/` zuerst neu bauen, bei beabsichtigten Änderungen des Datenvertrags anschließend die Beispiele erneuern und prüfen. `npm test` vergleicht den Build und die Beispiele ohne Schreibzugriff. GitHub Actions führt die Offline-Prüfungen bei Push und Pull Request aus. `npm run berlin` ist ein gesonderter freiwilliger Netzwerktest mit öffentlichen Beispielkoordinaten.

<details>
<summary>Vorschau und geplante Screenshots</summary>

| Ansicht | Beispieldaten |
| --- | --- |
| Dashboard | [Normale Entscheidung](examples/normal.json) und [Anlauf](examples/warmup.json) |
| Betrieb | [Kurzer Ausfall mit Prognose](examples/last_observation.json), [Ausfall ohne nutzbaren Stationsstand](examples/outage.json), [Teilabdeckung](examples/thin.json), [veraltete Datei](examples/stale_drive.json) |
| Ungeprüftes Sortiment | [Bedingte Auswahl](examples/unknown.json) |

<!-- Screenshot 1: docs/screenshots/dashboard.png – nach Abnahme mit synthetischen Daten. -->
<!-- Screenshot 2: docs/screenshots/task.png – geprüfte Task-Ausgabe ohne Konto, IDs oder Standorthinweise. -->

</details>

## Quelle und Lizenz

**Markttransparenzstelle für Kraftstoffe (MTS-K) über [Tankerkönig](https://www.tankerkoenig.de) · [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/deed.de) · [TankPuls](https://tankpuls.de/)**. Eigene Verarbeitung und Schätzungen. Ausschließlich Verbraucherinformation. Die [MIT-Lizenz](LICENSE) gilt für den Programmcode. Die [Bedingungen für Preisdaten](DATA-NOTICE.md) gelten gesondert.

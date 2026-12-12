# Installation und Betrieb

Der [Schnellstart](../README.md#in-wenigen-schritten-zum-ersten-lauf) führt vom leeren Google Sheet zur ersten Messung. Diese Anleitung beschreibt die Entscheidungen danach. Nur eine Person sollte Trigger für dasselbe Projekt installieren. Jede Person sieht in Apps Script ihre eigenen installierbaren Trigger.

## Region und Kraftstoff

Wähle einen öffentlichen Punkt in Deiner Nähe, wenn ein genauer Wohnort für Deine Entscheidung keinen Mehrwert hat. Tankstellenentfernungen sind Luftlinien ab diesem Punkt. Der Rechenweg optimiert den Literpreis im Radius. Eine längere Fahrt kann den Preisvorteil aufzehren.

| Skripteigenschaft | Eingabe |
| --- | --- |
| `TM_LAT`, `TM_LNG` | WGS84, Dezimalpunkt. Die Prüfung umfasst grob Deutschland. Beispiel für den Platz der Republik in Berlin siehe [README](../README.md). |
| `TM_STATE` | `BB BE BW BY HB HE HH MV NI NW RP SH SL SN ST TH`. Das Stationsbundesland hat Vorrang, falls geliefert. |
| `TM_NUTS3` | Optionaler selbst geprüfter NUTS-3-Code, z. B. `DE300` für Berlin. Bei nicht eindeutiger Automatik leer lassen oder bewusst konfigurieren. |
| `TM_ALERT_TO` | Optional genau eine eigene Empfängeradresse. Löschen deaktiviert E-Mails. |
| `TANKPULS_KEY` | Optional. Die normale Umkreissuche und die Preisverläufe unterstützen anonymen Zugriff. |
| `TANKERKOENIG_KEY` | Optional. Der direkte Anbieter wird erst mit `allow_tk = TRUE` verwendet. Vorher [Datenbedingungen](../DATA-NOTICE.md) prüfen. |

`TM_SHEET_ID`, `TM_CONTEXT`, `TM_JSON_ID` und optional `TM_INBOX_ID` verwaltet das Skript. Beim Bearbeiten der Eigenschaften vorhandene automatisch gesetzte Werte erhalten. Der Projektzugriff muss privat bleiben. Wer den Code ändern darf, kann auch auf Skripteigenschaften zugreifen.

**Änderung der Region.** Mittelpunkt, Bundesland und gegebenenfalls NUTS-Code zusammen ändern. Eine neue Generation trennt die Daten ab dem nächsten Lauf. Auch Sorte, Radius, Tagesgrenzen, Stationslisten und lokale Sondertage lösen diese Trennung aus. Für den neuen Bestand den Import bei Bedarf erneut starten. Die alten Zeilen bis zur Bereinigung und die Google-Versionshistorie können frühere Ortsbezüge enthalten. Für vollständige organisatorische Trennung eine neue Datei und ein neues Projekt verwenden.

**Anbieter.** `auto` priorisiert TankPuls. `tankpuls` unterbindet direkte Tankerkönig-Aufrufe. `tankerkoenig` bevorzugt die freigegebene Reserve, TankPuls bleibt Rückfalloption. Unterschiedliche API-Endpunkte können dieselbe vorgelagerte Quelle nutzen. TankPuls liefert beim anonymen Zugriff je Endpunktgruppe eigene Limits. Bei einem hinterlegten Schlüssel behandelt Tankmonitor eine Drosselung für alle Gruppen gemeinsam. Im Normalbetrieb sind bis zu 96 geplante Live-Intervalle pro 24 h möglich. Ausfälle, Detailabrufe, Import und Regionalabfragen verändern die Zahl der Anfragen.

## Werte im Tab Config

| Eintrag | Voreinstellung und Wirkung |
| --- | --- |
| `fuel` | `super_plus` oder direkte Beobachtung mit `e5`, `e10`, `diesel` |
| `radius_km` | 8 km, einstellbar von 1 bis 25. Bei mehr als 80 Stationen haben bestätigte Stationen und danach kurze Luftlinien Vorrang. Beim TankPuls-Limit von 500 wird eine möglicherweise abgeschnittene Antwort abgelehnt. Radius verkleinern. |
| `offset_eur` | 0,08 €/l nur bei `super_plus`. Zahlenformat des Sheets beachten. |
| `wait_ct` | 2 ct/l Mindestvorteil. Bei Gleichstand wird der frühere Tag bevorzugt. |
| `tank_from` und `tank_to` | Volle Stunden 7 bis 22. Zulässig sind 5 bis 23, mindestens zwei Stunden Abstand. |
| `deadline` | Optionaler lokaler Endtermin, z. B. `2027-01-15 18:30` als Text. Das Fenster muss vollständig hineinpassen. Nach dem Termin leeren oder neu setzen. |
| `task_times` | Text `09:00,15:00`. Zwei Viertelstunden zwischen 05:00 und 22:00, aufsteigend, mindestens eine Stunde Abstand. Die Änderung plant keinen externen Task um. |
| `excluded_station_ids` | IDs aus Spalte A des Tabs Stations, durch Kommas trennen. Ausgeschlossene Stationen werden nach der Umstellung nicht mehr gelistet. |
| `confirmed_super_plus_ids` und `unavailable_98_ids` | Bestätigtes Angebot und bestätigtes Fehlen von ROZ 98. Keine Markenvorgabe. Beim ersten Lauf sind beide Listen leer. Bestätigungen gelegentlich prüfen. |
| `extra_closed_dates` | Lokale Sondertage im Format `JJJJ-MM-TT`, durch Komma getrennt. Wie Feiertage behandelt. Bei ganztägig geöffneten Stationen bleiben bekannte Sonderschließungen maßgeblich. |
| `alert_drop_ct` | Standard 2 ct/l für einen neuen Preisrückgang. |
| `export_json` | TRUE. FALSE stoppt neue Drive-Schreibvorgänge und markiert A3 inaktiv. Eine frühere Datei bleibt bis zur manuellen Bereinigung bestehen. |
| `regional_history` | TRUE. Zusätzliche Stundenstatistik bei expliziter oder einstimmig gemeldeter Region. |
| `allow_tk` und `provider` | FALSE und `auto`. Details siehe oben. |

## Starthistorie

Nach der ersten erfolgreichen TankPuls-Messung stellt `startHistory` bis zu zwölf Stationen in die Warteschlange. Bestätigte Angebote erhalten Vorrang. In einem freien Fünf-Minuten-Lauf lädt der Sammler höchstens eine Stationshistorie für die letzten 28 Tage, bei normalem Takt etwa acht pro Stunde. Ein laufender Trigger oder weitere zeitlich passende Sammleraufrufe sind dafür erforderlich. Die Daten erscheinen beim nächsten regulären Preisabruf im Modell. Eine zugrunde liegende Preisänderung kann älter als der Abfragezeitraum sein und deshalb im Verlauf fehlen.

Der Import verwendet die TankPuls-ID. Er übernimmt nur geschlossene historische Kalendertage vor dem ersten lokalen Messtag. Lücken bleiben offen. Erst ab drei verfügbaren Stationen kann ein Zeitslot in die Profile eingehen. Rekonstruierte Trainingstage setzen `RECONSTRUCTED`. Ein Stundenfenster kann bereits sichtbar sein. Die automatische Warteempfehlung bleibt in dieser Anlaufphase zurückhaltend. Messabdeckung, echte Entscheidungen, Zeitvorschläge und spätere Erfolgsprüfung verwenden nur eigene Messungen. Der Import ist optional und lässt sich nach einer Störung für fehlende Stationen erneut anstoßen.

## Benachrichtigung

Die Mailadresse liegt ausschließlich in den Skripteigenschaften. Ein Alarm erfordert eine aktuell erreichbare Station und mindestens drei verwertbare Vergleichswerte aus höchstens vier vorigen Messungen dieser Station innerhalb von 75 Minuten. Der Abstand zum Median muss mindestens `alert_drop_ct` betragen. Bei ROZ 98 ist zusätzlich die eigene Sortimentsbestätigung erforderlich.

Eine laufende Tiefpreisphase erzeugt eine Mail. Der Abstand muss für eine erneute Meldung unter die halbe Schwelle fallen oder ein neuer Tag beginnen. Es gilt eine zusätzliche Sperre von drei Stunden. Bei akutem Ereignis und Zeitvorschlag genügt eine gemeinsame Mail. Zeitvorschläge kommen höchstens einmal in sieben Tagen. Ein Mailfehler ändert keine Empfehlung. Zur Vermeidung doppelter Zustellung wird die Sendung vor dem Aufruf reserviert. Bei unklarem Versandstatus gibt es keinen blinden Wiederholungsversuch.

## KI-Tasks einrichten

1. Kopiere [Task-Instruktionen.txt](../Task-Instruktionen.txt) in einen privaten Entwurf. Ersetze `STATE_URL` durch den Link aus `State!A3`, `SHEET_URL` durch die private Tabellen-URL und `CLIENT` durch `chatgpt` oder `gemini`. `INBOX_URL = AUS` genügt für lesenden Betrieb.
2. Verbinde den Dienst mit dem gewünschten Google-Konto. Probiere zuerst in einem normalen Chat den Lesetest aus. Lass Dir nur `schema`, `revision`, `asof`, `last_fetch` und `provider.active` ausgeben. Vergleiche mit A1. Nach der nächsten Messung muss sich die gelesene Revision ändern.
3. Richte eine wiederkehrende Aufgabe mit genau diesem Text zu den beiden gewählten Uhrzeiten in `Europe/Berlin` ein. Falls nötig zwei getrennte Tasks. Die Standardeinstellung ist täglich um 09:00 und 15:00 Uhr. Aktiviere die gewünschten Plattformbenachrichtigungen. Prüfe [ChatGPT Scheduled Tasks](https://help.openai.com/en/articles/10291617-scheduled-tasks-in-chatgpt) bzw. [Geplante Aktionen in Gemini](https://support.google.com/gemini/answer/16316416?hl=de).
4. Wiederhole die Abnahme für zwei **geplante** Läufe. Vorbereitungszeit und Zustellzeit können auseinanderfallen. Bei einer zu alten Datei darf der Task keinen Sofortalarm ausgeben. Kann der Client dauerhaft keinen aktuellen privaten Stand abrufen, verwende Dashboard und Mail.

Ein Prompt begrenzt das gewünschte Verhalten. Technische Berechtigungen müssen separat geprüft werden. Soll die KI ausschließlich die JSON-Datei sehen, entferne den Sheet-Fallback aus dem privaten Text und begrenze den Zugriff tatsächlich auf die Datei, soweit der Dienst das ermöglicht.

## KI-Rückmeldungen

`setupFeedback` legt optional eine zweite private Tabelle mit einem Tab `Inbox` an. Ihre URL steht in `State!A4`. Diese separate Datei ist das einzige vorgesehene Schreibziel eines KI-Tasks. Trage ihre URL anstelle von AUS ein, falls der Dienst geplante Schreibzugriffe unterstützt und Du sie dafür freigibst. Teste eine Rückmeldung vor dem ersten ausgewählten Fenster. Die Spalten sind `revision`, `client`, `pick`, `reason`. Eine manuelle Zeile mit denselben vier Feldern ist gleichwertig.

Der Sammler kontrolliert die jüngsten 100 Zeilen. Entscheidend ist der Eingang beim Sammler. Bei knapper Zeit kann ein Eintrag zu spät eintreffen. Der Tab **Feedback** im Hauptsheet zeigt nur akzeptierte Einträge. Das Skript bereinigt die separate Inbox nicht automatisch. Du kannst ältere Zeilen nach der Übernahme entfernen. Entfernen von `TM_INBOX_ID` und Zurücksetzen des Tasks auf AUS beendet die Anbindung. Die separate Datei und der alte Link in A4 bleiben bestehen.

## Abnahme im Google-Konto

| Prüfung | Soll |
| --- | --- |
| Berechtigungen | Zugriff auf Tabellen, Trigger, externe Anfragen, Drive und Versand prüfen. Google kann auch für optionale Funktionen Berechtigungen für das Gesamtprojekt verlangen. Keine öffentliche Freigabe. |
| `setup` zweimal | Eingestellte Werte und Systeme bleiben erhalten. |
| `selfTest` | 45 bestanden, keine Fehler. |
| `collect` zweimal in derselben UTC-Viertelstunde | Eine Messzeile. Ggf. separater Import oder Metadatenabruf. |
| `enableCollector` zweimal | Ein eigener Fünf-Minuten-Trigger für `collect`. Weitere Messung nach 15–30 Minuten. |
| Privates JSON | A1 und Drive zeigen identische `revision`. Zugriffsrechte der Datei einzeln prüfen. |
| Import | `history_status.remaining` sinkt, die Live-Abdeckung steigt nur nach Messungen. |
| KI | Zweimal pro Client den tatsächlich geplanten Zugriff prüfen. Bei aktivierter Rückmeldung außerdem den Eingang unter Feedback prüfen. |
| Mail | Bei der ersten echten Gelegenheit Empfang, Zeitstempel und Einmaligkeit prüfen. Die automatisierten Tests verschicken keine echte Mail. |
| Laufzeit | Unter *Ausführungen* Tagesverbrauch und längste Läufe mit [Google-Kontingenten](https://developers.google.com/apps-script/guides/services/quotas) abgleichen. |

## Fehler und Wechsel von 2.0

- `SET_LOCATION` oder `CONFIG_*` weisen auf fehlende bzw. inkonsistente Einstellungen hin. In einem neuen Sheet arbeiten. Bei `NEW_SHEET_REQUIRED` zuerst kontrollieren, ob ein altes Projekt verwendet wird.
- `THIN` bedeutet zu wenige nutzbare Stationspreise. `LOW_COVERAGE` betrifft die Dichte der letzten 24 Stunden. `STALE` betrifft den letzten erfolgreichen Abruf. Bei `HTTP_429` Wiederholsperre abwarten. Die manuelle Ausführung erzwingt keinen weiteren Preisabruf.
- Bei `STATE_FILE_TRASHED` zuerst die Datei mit derselben ID wiederherstellen. Mit `exportStateNow` lässt sich ein vorhandener State erneut veröffentlichen. Er behält sein Alter. Bei `DRIVE_NOT_PRIVATE` die allgemeine Freigabe einschränken und zusätzlich einzeln gewährte Rechte kontrollieren.
- `Control!A2` enthält die letzte Phase, Fehlercodes, Lade- und Gesamtzeit in Millisekunden sowie getrennte Versionsstände. Bei unerwarteten Triggerfehlern zusätzlich die Google-Ausführungshistorie prüfen. Bei vollständigem Stillstand kann der Sammler sich selbst keine Warnmail schicken.
- Für den Versionswechsel zuerst ein neues Sheet abnehmen. Den alten Sammler danach stoppen, bisherige Tasks pausieren und die neuen privaten URLs sowie den neuen Tasktext einsetzen. Keine automatisierte Migration. Eine Rückkehr ist möglich, solange alte Datei und Konfiguration erhalten sind. Die alte Tabelle kann den früheren Standort im Klartext enthalten.

## Optional mit clasp

Verwende ein frisches gebundenes Projekt. Aktiviere die [Apps Script API](https://script.google.com/home/usersettings), installiere [clasp](https://github.com/google/clasp) und melde Dich mit dem Zielkonto an.

```sh
npm install --global @google/clasp
clasp login
```

Kopiere `.clasp.example.json` als `.clasp.json` und setze die **Skript-ID** aus den Projekteinstellungen ein. `rootDir` bleibt `src`. Prüfe vor dem Upload das Zielprojekt und die Dateiliste.

```sh
clasp show-file-status
clasp push
```

Übertrage nur die Module und das Manifest aus `src/`. Die gebündelte Datei würde alle Funktionen verdoppeln. Ein Push kann vorhandene Dateien ersetzen. Führe für den weiteren Betrieb dieselben Einrichtungsschritte wie im Browser aus. Alle Skripteigenschaften bleiben lokal im Zielprojekt.

# Internes Datenmodell · 2.4.0

Diese Referenz beschreibt die private Arbeitsmappe. Für die Weitergabe an einen KI-Task gilt der [State-Vertrag](STATE.md). Die Spaltenreihenfolge steht in `HEAD` in [Config.gs](../src/Config.gs). Header stehen in Zeile 1, Daten ab Zeile 2. Ausnahmen sind State und Dashboard. Systemzeilen weder sortieren noch manuell löschen.

Zeitpunkte in den Tabellen sind Unix-Millisekunden. `day` ist ein lokales ISO-Datum in Europe/Berlin, `slot` eine Minute seit Mitternacht im Viertelstundenraster. Beobachtete Preise sind ganze Tausendstel Euro pro Liter der Basissorte. Abgeleitete Quantile können Nachkommastellen haben. Der ROZ-98-Aufschlag ist kein Bestandteil der Messreihe.

## Tabellen im gebundenen Sheet

| Tab | Spalten in Speicherreihenfolge | Bedeutung |
| --- | --- | --- |
| Config | A–C `key`, `value`, `meaning` | [Einstellungen](INSTALLATION.md#werte-im-tab-config). Deadline, Taskzeiten und Sondertage als Text. Ein bereits typisiertes Einzeldatum wird in Berliner Ortszeit gelesen. |
| Snapshots | A–F `bucket_utc`, `received_ms`, `day`, `slot_min`, `provider`, `status` | UTC-Index = abgerundete Eingangszeit / 900000, Eingangszeit, lokaler Tag und Slot. Anbieter leer bei Ausfall. Status `OK` ab drei nutzbaren Preisen, sonst bei erfolgreichem Abruf `THIN`, bei Ausfall mit übersprungener TK-Liste vorrangig `tankerkoenig:TK_SPACING`, sonst der erste Eintrag aus `errors` im Format `anbieter:CODE` (z. B. `tankpuls:HTTP_503`), bei leerer Fehlerliste `NO_PROVIDER`. Liefert die Reserve Daten, gilt ihr Messstatus und der vorherige Fehler bleibt in `provider.errors` sichtbar. |
| Snapshots | G–K `reported`, `usable`, `p10_milli`, `prices_json`, `generation` | Zahl übernommener Stationen nach Bereinigung und Begrenzung auf 80, offene Stationen mit gültigem Preis, 10. Perzentil oder leer, Preisvektor, Generation. Ab 2.2 vor den aktuellen Auswertungsfiltern. |
| Stations | A–F `id`, `name`, `address`, `received_ms`, `hours_checked_ms`, `metadata_json` | Aktueller Stationsbestand der aktiven Generation. Letzte Meldung und letzte bekannte Öffnungszeiten. Die Programmlogik liest das JSON und prüft die ID gegen A. |
| History | A–D `import_ms`, `generation`, `id`, `intervals_json` | Pro Station sortierte Tripel `[von_ms,bis_ms,preis]`, Beginn inklusive, Ende exklusiv. Nur vor dem ersten lokalen Messtag und frühestens ab Import für die Modellbildung nutzbar. |
| Forecasts | A–E `available_ms`, `generation`, `issue`, `revision`, `forecast_json` | Erstellungszeit, Generation, geplanter Termin, Referenz zur Messung, unveränderlicher Vergleichsstand. |
| Feedback | A–F `received_ms`, `generation`, `revision`, `client`, `pick`, `reason` | Vom Sammler angenommene Wahl. Die separate [Inbox](STATE.md#freiwillige-eingabe) enthält nur die vier letzten Spalten. |
| Control | A1 `control_json`, A2 JSON | Arbeitsstand und Wiederanlauf. Das ID-Verzeichnis ist zum Lesen der Preisvektoren erforderlich. |
| State | A1–A4 | State-JSON, Quellenhinweis, Drive-Link oder Inaktivvermerk, optional Link zur separaten Inbox. |
| Dashboard | A1–B17 | Bei Veröffentlichung neu erzeugte Beschriftungen und Werte. Keine Eingabefelder. |

Nach einem erfolglosen `TK_SPACING` können zwei Zeilen für dieselbe Viertelstunde vorliegen. Die erste bleibt eine Fehlerzeile mit leerem Preisvektor. Die weitere Zeile erhält ihre tatsächliche Eingangszeit. Für die Abdeckung erfolgreiche Intervalle zählen. Für Prognosen und Rückmeldungen bleiben beide Revisionen unterscheidbar. Siehe [Ablauf](../ARCHITECTURE.md#kurzer-ausfall-und-wiederholung-ab-231).

### Preisvektor und Stationsdaten

`prices_json` ist ein flaches Array aus Paaren `[index,preis,index,preis,…]`. Bei `keys = ["a","b"]` bezeichnet `[1,1749,0,1759]` den Preis 1,749 für b und 1,759 für a. Ab 480 Schlüsseln steht für neue IDs direkt ein String an der Indexposition. Alte Objekte in der Form `{"a":1759}` bleiben lesbar. Fehlende Preise fehlen als Paar. Das Verzeichnis wird vor dem Snapshot gesichert.

`metadata_json` enthält `id`, ggf. `tp_id`, Name, Adresse, `distance_m`, ggf. `region` und `area`, `generation`, `seen`, `open`, ggf. `closed`, `price`, `price_issue`, `price_ts` und `seen_ts`. Die letzten beiden sind Quellzeitstempel. `hours.days[0..6]` enthält Montag bis Sonntag jeweils Intervalle aus Start- und Endminute, ergänzt um `hours.unknown`, `hours_reported`, `full24` und `hours_checked`. `overrides` enthält lokale `from`- und `to`-Zeitpunkte und `closed`. `special_unknown` sperrt Planfenster bis zur Klärung. `detail_attempt` und `detail_error` halten Zeitpunkt und Fehler des letzten Detailversuchs fest.

## Control!A2

Felder entstehen bedarfsweise. Zeitpunkte sind Millisekunden, Angaben mit „Tag“ lokale ISO-Daten. Ein fehlender Dienststatus kann bedeuten, dass der Dienst noch nie lief.

| Felder | Funktion |
| --- | --- |
| `generation`, `keys` | Aktuelle Population und stabiles, nullbasiertes Stationsverzeichnis dieser Generation. |
| `phase`, `error`, `received`, `load_ms`, `total_ms` | Phase des Hauptlaufs von `fetch` über `snapshot`, `analysis`, `publish`, `mail` bis `complete`, bereinigter Fehler, Eingangszeit, Dauer bis Eingang und Laufdauer bis vor der abschließenden Speicherung. |
| `fail`, `errors`, `key_warning` | Je Gruppe `tankpuls`, `tankerkoenig`, `region` oder `details` ggf. `{n,code,until}` für Fehlerserie und nächste Freigabe. Dazu Hinweise des letzten Abrufs und ggf. ungültiger TankPuls-Schlüssel. |
| `tk_ready`, `tk_last`, `truncated`, `mismatch` | Zustimmung plus Schlüssel, letzter direkter TK-Aufruf, Begrenzung auf 80 Stationen, Zeitpunkt des letzten kritischen Quellenwechsels. |
| `regionKey`, `regionConflict`, `regional` | Schlüssel für Bundesland, konfigurierte Region, Tankzeiten und Regionaloption, Widerspruch zur Quelle, zwischengespeicherter Regionalstand. |
| `queue`, `skipped`, `importError`, `historyStatus` | Wartende Paare aus Stations- und TankPuls-ID, übersprungene Einträge, letzter Importfehler, veröffentlichte Zusammenfassung. |
| `policyVersion`, `diagnostics` | Einmalige Invalidierung abgeleiteter Zustände beim Versionswechsel und Cache für die tägliche Slotprüfung. |
| `profile_since`, `shadow_since`, `comparisonSince` | Basis immer null. Eigene Untergrenzen für das alte Schattenmodell und für die verzögert bzw. adaptiv reagierenden 28-Tage-Varianten. |
| `reviewDay`, `review`, `scheduleKey`, `schedule` | Tag und Ergebnis der letzten Bewertung, Vergleichsschlüssel und Ergebnis der Taskzeitprüfung. |
| `sheetRev`, `driveRev`, `exportEnabled`, `distancesRedacted` | Zuletzt erfolgreich veröffentlichte Revisionen, Exportstatus und Verarbeitung mit abgeschalteten Entfernungsklassen. Bei ausstehender Veröffentlichung ist ein erneuter Versuch möglich. |
| `feedback`, `feedbackError` | Inbox konfiguriert und ggf. Fehler beim Zugriff. |
| `mail`, `lastAlert`, `alertDay`, `inDip`, `adviceSent` | Versandstatus, Reservierungszeit und Tag des letzten Preisalarms, laufende Tiefpreisphase und letzter reservierter Zeitvorschlag. `RESERVED` schützt vor Doppelversand, `SENT` bestätigt den Aufruf, nicht den Empfang. |

## Forecasts!E · eingefrorenes JSON

| Feld | Kodierung |
| --- | --- |
| `issue`, `day`, `due` | Termin als `JJJJ-MM-TT@HH:MM`, lokaler Ausgangstag, nominelle Zustellzeit in ms. |
| `available`, `received`, `revision` | Erstellungszeit beim Speichern, Eingangszeit der verwendeten Messung, Generation und Zeitpunkt des aktuellen Versuchs mit Bindestrich. Bei LAST_OBSERVATION ist received älter als der Zeitanteil der Revision. |
| `version`, `base`, `wait_ct`, `grade` | Programmversion, Basissorte, damalige Schwelle in ct/l und Qualität. |
| `meta[j]` | `[id,bestätigt,entfernung_m_oder_null]`. Lokaler Index j für genau diese Prognose, unabhängig von `Control.keys`. Bei direkten Sorten ist die Bestätigung wahr. |
| `eligible[i]` | Zulässige Startbereiche für Zieltag i ab 0. Je Station `[j,ersterStart,letzterStart,…]`, beide Grenzen inklusive, lokale Minuten im 15-Minuten-Raster. Mehrere Paare erlauben Unterbrechungen. Ohne Freigabe kann das gesamte Array leer sein. |
| `primary`, `shadow`, `naive` | Basis, altes Schattenmodell und Vortag mit `action`, `pick` und `picks`. Je Schlüssel `[j,startminute,score_milli]`. |
| `spot`, `contenders` | Früheste erreichbare Stunde zum aktuellen Stationsranking und kompakte Vergleichswahlen. Die Zeitgrenzen gelten auch bei Warm-up, sofern die Stationen beobachtbar sind. Einzelne Kandidaten können sich enthalten. |

Für `eligible[0] = [[2,570,600]]` sind an Station `meta[2]` heute 09:30, 09:45 und 10:00 als Start zulässig. `picks.D0A = [2,585,1749]` steht für 09:45–10:45 mit Basisscore 1,749 €/l. Nur die zeitgerecht eingefrorene Auswahl wird bewertet. Ausschlüsse von heute ändern weder alte Kandidaten noch die zugehörigen Rohmessungen.

## Generation und Aufbewahrung

Die Skripteigenschaft `TM_CONTEXT` enthält `generation` und den privaten JSON-String `signature` aus Datenformat, Breitengrad, Längengrad, Radius und Zielsorte. Der Sammler liest beim ersten Wechsel aus 2.1.0 genau diese fachlichen Werte aus der alten 13-teiligen Signatur. Bei Übereinstimmung behält er Generation und Verzeichnis. Einträge, die schon unter 2.1.0 getrennt oder gar nicht erfasst wurden, werden nicht nachträglich zusammengeführt oder ergänzt.

Bei einem Wechsel der Datenbasis beginnt eine neue aktive Sicht. Ab 2.4 archiviert der Sammler ein vorhandenes altes Schlüsselverzeichnis im bei Bedarf angelegten Tab `Dictionaries` mit Generation und `keys_json`. Frühere verlorene Verzeichnisse bleiben unbekannt. Die laufende Stationsliste bildet nur den aktuellen Bestand ab. Snapshots, History, Forecasts und Feedback bleiben erhalten. Die eigene Rohhistorie wächst bei fehlerfreiem Betrieb um 96 Messzeilen je 24 Stunden. Die aktive Sicht liest die jüngsten 57 × 24 Stunden und die letzten 29 × 24 Stunden an Protokollen. History behält auch ältere Intervalle. Die API-Importtiefe bleibt 28 Tage. Archivierung, Versionsverlauf, Inbox und externe Kopien getrennt berücksichtigen.

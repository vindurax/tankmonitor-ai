# State-Schema 5

Die maschinenlesbaren Referenzen sind die [sieben Beispieldateien](../examples) und die [Vertragsprüfungen](../tests/contract.test.js). Seit 2.2.0 gilt Schema 5 mit geänderter Abrufquote, zusätzlicher Preisdichte und ohne `distance_m`. Eigene Leser müssen fehlende Entfernungen akzeptieren. Ein kompletter State passt in eine Zelle. `null` bedeutet fehlende Information. Alle Basispreise sind Literpreise. Zeitstempel sind UTC, Kalendertage und Nutzungsfenster folgen Europe/Berlin.

| Feld | Interpretation |
| --- | --- |
| `schema`, `model`, `revision` | Vertrag, Implementierung, Generation plus Eingangszeit. Die Revision identifiziert genau den gelesenen Vorschlag. |
| `asof`, `delivery` | Berechnungsstand und für den Vorlauf angenommener Bezugspunkt. Eine verspätete Zustellung erfordert eine erneute Vorlaufprüfung. |
| `last_fetch`, `last_ok`, `valid_until` | Letzter erfolgreicher Anbieterabruf einschließlich gemeldeter Schließungen, letzte Messung mit mindestens drei verwendbaren Preisen und Aktualitätsgrenze. Ein fehlgeschlagener aktueller Abruf kann einen früheren Zeitstempel stehen lassen. Daher zusätzlich `provider.active` und ggf. `provider.observation` kontrollieren. |
| `provider` | `active` ist `tankpuls`, `tankerkoenig` oder null. `errors` enthält bereinigte Fehler oder Hinweise wie `tankpuls:PARTIAL_FEED` bei verwertbaren Restdaten. `backoff` nennt Zeitpunkte je Gruppe. `tk_ready` bedeutet Zustimmung und Schlüssel, keine garantierte Verfügbarkeit. |
| `source` | Quellenhinweis mit MTS-K, Tankerkönig und ggf. TankPuls. Berücksichtigt die verwendete Messreihe. Für die aktuelle Antwort gilt `provider.active`. Bei Rückgriff nennt `provider.observation.source` die tatsächlich verwendete Quelle. Bei der Wiedergabe beibehalten. |
| `special_dates` | Lokale Feiertage, 24. und 31. Dezember sowie zusätzliche Sondertage innerhalb der sieben Tage ab Zustellung. Stationsspezifische Ausnahmen werden gesondert geprüft. |
| `profile_since`, `profile_from` | Seit 2.4 immer null bzw. erster tatsächlich verwendeter Trainingstag oder null. |
| `shape` | Status NORMAL, SUSPECT, CONFIRMED, SHORT, GAP, SOURCE oder POPULATION. Ggf. `from`, `matched`, `aligned` und `magnitude` in Tausendstel €/l. Nur Diagnose. |
| `decision.next`, `vs_now_ct`, `next_vs_now_ct` | Früheste Stunde höchstens 0,5 ct/l über der besten gleichen Bestätigungsstufe am ersten möglichen Tag. Differenzen in ct/l aus bestätigter aktueller Messung minus Score von pick bzw. next. Ohne direkten Vergleich null. |
| `history_status` | null ohne Importauftrag. Sonst `remaining` für wartende und `skipped` für übersprungene Stationen, optional `last_error` als letzter Fehler des Auftrags. Null Restaufträge belegen keine vollständige Preisreihe. |
| `settings` | Ziel- und Basissorte, Aufschlag in €/l, Mindestvorteil in ct/l, Tagesgrenzen, Endtermin, Uhrzeiten. |
| `decision` | `action`, `reason`, gewählter Schlüssel `pick`, Vergleich `today` und `later`. `advantage_ct` ist heute minus später. Bei positivem Wert ist die spätere Option modelliert günstiger. `noise_ct` ist die empirische Fehlerschätzung in ct/l. Ab 2.3.0 bedeutet `noise_ct = null`, dass diese Schätzung fehlt. Eine berechnete `0` ist ein gültiger Wert. Leser dürfen null nicht durch 0 ersetzen. |
| `station_plan.directory` | Lokale Referenz zu ID, Name, Adresse und `roz98` mit `confirmed`, `unknown` oder null bei Direktsorten. Nur bei aktiviertem Klassenexport enthält `distance_class` die Werte `lt_5_km` (unter 5 km), `ge_5_km` (ab 5 km) oder null bei fehlender Distanz. `s1` usw. gelten nur in dieser Revision. |
| `current` und `unverified` unter `station_plan` | Momentaufnahme `observed_base_eur`, Zielwert `target_eur`, Abruf `observed_at`, gemeldete Preisänderung und Quellenbestätigung. Bei unbekannten Öffnungszeiten ist `not_after` null. `confirmed` betrifft das Sortiment. Eine offene Station mit ungeklärten Sonderzeiten kann unter `unverified` erscheinen. |
| `station_plan.days_ahead[].options[]` | `key` D0A bis D6A für erste Wahl, B für andere Station, D0R für spätere Stunde, N für eine zusätzliche frühe Option. `window` enthält Start und Ende. `score_milli` liegt in Tausendstel €/l. `target_eur` ist die Modellschätzung für die Zielsorte, `typical_base_eur` die Spanne typischer Slotwerte. `close` ist das Ende des verfügbaren Öffnungsintervalls. `station_plan.slope_ct_day` ist der geschätzte Trend vor Dämpfung. |
| `profile`, `samples`, `anchor_recent` je Option | Basis ab 2.4 `neutral`, kleinste Slot-Stichprobe und Aktualität des Ankers. |
| `stats` | `open` zählt nutzbare offene Stationen nach Filterung. `p10_base_eur` bezeichnet das 10. Preisperzentil, `drift_ct` die zuletzt berechenbare Profilabweichung in ct/l. |
| `regional` | null oder Regionalvergleich mit `code`, `checked_day`, `metric`, `status` (`OK`, `INSUFFICIENT`, `UNAVAILABLE`), ggf. `error`, `days`, `from`, `last_day` und `window`. Ein regionales Stundenfenster ist keine Stationsprognose. |
| `quality` | `READY`, `LIMITED` oder `INSUFFICIENT` in `grade`, Gründe in `flags` und Zahl der Profiltage in `days`. `coverage24_pct` misst erfolgreiche Abrufe einschließlich Nacht. `price_coverage24_pct` misst dreifach belegte Slots im Tankzeitraum. Beide Prozentangaben sind gerundet. Für die [Freigabe](../ARCHITECTURE.md#abdeckung-und-freigabe) gilt die niedrigere ungerundete Quote. |
| `issue`, `feedback_enabled` | Zugeordneter Tasktermin oder null sowie technisch konfigurierter Rückkanal. Kein Nachweis einer erfolgreichen Zustellung oder eines Schreibrechts. |
| `schedule_advice` | Zeitvorschläge mit betrachteten Tagen, Tagen mit materiellem Vorteil und mittlerer zusätzlicher Gelegenheit in ct/l. |

## Eingeschränkte Prognose mit letzter Messung

Seit 2.3.1 kann `provider.active = null` bei `NO_FEED` mit [einem eingeschränkten Plan](../examples/last_observation.json) zusammenfallen. Verwende ihn nur bei `LAST_OBSERVATION`, `quality.grade = LIMITED` und vollständigem `provider.observation`. Das optionale Objekt nennt `source` (tankpuls oder tankerkoenig), `at` (UTC, identisch mit `last_fetch` und `last_ok`) und `age_seconds` (abgerundete Sekunden bei `asof`). Bei Zustellung das Alter aus `at` neu bestimmen. Nur unter 45 Minuten und vor `valid_until` zulässig. Ausfall und Datenbasis kenntlich machen. Bei `INSUFFICIENT` kann das Objekt allein zur Diagnose vorhanden sein.

`stats.open` und `stats.p10_base_eur` beziehen sich dann auf die ursprüngliche Messung nach aktuellen Filtern. `current` und `unverified` bleiben leer. `PRIOR_COUNT_DROP` sperrt den Plan, wenn die zugrunde liegende Messung selbst einen Einbruch aufwies. Ohne verwendbare Messung gilt [Ausfall ohne Plan](../examples/outage.json). In `provider.errors` kennzeichnet `BACKOFF_` einen früheren Fehler als aktuellen Sperrgrund. `tankerkoenig:TK_SPACING` ist eine lokale Wartezeit.

## Entscheidungswerte

`decision.action` und `decision.reason` bilden folgende Paare. `pick`, `today` und `later` verweisen auf Optionsschlüssel derselben Revision oder sind null. Eine Momentaufnahme allein hat keinen Fensterschlüssel.

| action | reason | Aussage |
| --- | --- | --- |
| `DATENLAGE_UNZUREICHEND` | `NO_WINDOW` | Keine wählbare Stunde, ggf. nur ungeprüfte Beobachtungen. |
| `DATENLAGE_UNZUREICHEND` | `OBSERVATIONS_ONLY` | Aktuelle Beobachtungen liegen vor, aber keine wählbare Stunde. |
| `OPTIONAL_TANKEN` | `NO_TODAY` | Nur eine spätere Option vorhanden. Ein Vergleich mit heute fehlt. |
| `OPTIONAL_TANKEN` | `VERIFY_98` | Heutiges ROZ-98-Angebot ungeprüft. |
| `OPTIONAL_TANKEN` | `LIMITED_EVIDENCE` | Eingeschränkte Qualität bei vorhandenem Fenster. |
| `OPTIONAL_TANKEN` | `NO_ERROR_ESTIMATE` | Der positive Wartevorteil erreicht die Schwelle, aber die Fehlerschätzung fehlt. Trotz `READY` bleibt die heutige Option ausgewählt. |
| `OPTIONAL_TANKEN` | `FUTURE_UNCONFIRMED` | Das spätere Angebot ist ungeprüft. |
| `OPTIONAL_TANKEN` | `NO_COMPARISON` | Heute ist möglich, spätere Vergleichsstunde fehlt. |
| `TANKEN` | `DEADLINE` | Der Endtermin liegt heute und es gibt eine zulässige Stunde. |
| `TANKEN` | `WITHIN_ERROR` | Positiver Wartevorteil höchstens so groß wie die Fehlerschätzung. |
| `TANKEN` | `WEAK_ANCHOR` | Die Preisdifferenz genügt, mindestens ein aktueller Preisanker fehlt. |
| `TANKEN` | `NO_MATERIAL_GAIN` | Kein positiver Vorteil oder Mindestvorteil verfehlt. |
| `ABWARTEN` | `PRICE_ADVANTAGE` | Spätere bestätigte Wahl mit ausreichendem Vorteil, frischen Ankern und voller Freigabe. |

## Zentrale Einschränkungen

| Flag | Konsequenz |
| --- | --- |
| `WARMUP`, `LOW_COVERAGE`, `RECONSTRUCTED` | Profiltage, Live-Abdeckung oder Herkunft prüfen. Ein rekonstruierter Verlauf erlaubt nur eine eingeschränkte Einordnung. |
| `LOW_PRICE_DENSITY` | Unter 85 % der Viertelstunden im Tankzeitraum haben mindestens drei verwendbare Preise. |
| `TANKPULS_KEY_INVALID` | Der Antwortheader meldet ungültige Zugangsdaten. Schlüssel prüfen. Eine verwertbare Antwort kann trotzdem vorliegen. |
| `NO_FEED`, `STALE`, `THIN` | Aktueller Ausfall, Altersgrenze oder geringe Stationszahl. Für NO_FEED gilt ausschließlich die oben beschriebene Ausnahme. |
| `SHAPE_SUSPECT`, `SHAPE_CONFIRMED`, `PROFILE_UNSTABLE` | Die ersten beiden informieren. Instabilität begrenzt die Freigabe auf LIMITED. |
| `SOURCE_MISMATCH`, `SOURCE_SEPARATED` | Abweichende Quellen. Zunächst Sperre, danach getrennte Reihen. |
| `STATION_COUNT_DROP`, `FEED_STATIC`, `PRICE_ANOMALIES` | Ungewöhnliche Menge, gleichförmige Preisvektoren oder ausgeschlossene Preise. |
| `SOURCE_TIME_UNKNOWN`, `REGION_CONFLICT`, `NEAREST_ONLY` | Fehlende Bestätigung, unvereinbare Regionalzuordnung oder begrenzte Stationsauswahl. |
| `MODEL_ERROR_HIGH`, `DECISION_ERROR_HIGH` | Schlechter Stationsvergleich oder erhöhter beobachteter Mehrpreis bzw. viele verpasste Fenster. |
| `HISTORY_PARTIAL`, `INBOX_UNAVAILABLE`, `MAIL_NO_QUOTA`, `MAIL_ADDRESS_INVALID`, `MAIL_DELIVERY_UNCERTAIN` | Optionaler Dienst nur eingeschränkt verfügbar. `Control!A2` prüfen. |

## Ergebnisdaten

`evaluation.issues` zählt zeitgerecht dokumentierte Termine, `abstained` davon die Termine ohne Wahl. `shadow_days` und `shadow_since` geben Trainingstage und letzte Profilgrenze des Vergleichsmodells an. `evaluation.horizon[0..6]` bewertet die erste Option je Zieltag. `decisions` erfasst erst abgeschlossene Horizonte. `n` zählt auswertbare Fälle, `days` eindeutige Tage, `missing` und `missing_pct` fehlende Ergebnisse. `mae_ct` ist der mittlere absolute Fehler zum beobachteten Stundenmaximum. `regret_ct` ist der mittlere Mehrpreis zum besten beobachtbaren Fenster. `slot_diagnostic` betrachtet einzelne Stationszeiten und ist separat ausgewiesen.

Bei `vs_today` und `vs_yesterday` bedeutet eine negative Differenz einen Vorteil der lokalen Strategie. Bei `shadow_vs_primary` und `shadow_decisions` ist C die erste Seite der Differenz. `different` zählt abweichende Stations- oder Zeitwahlen der paarweise beobachtbaren Tagesfenster. `ai_vs_local` und `ai_recent` enthalten je Client die Abweichung vom lokalen Vorschlag derselben Revision. Positive Werte bedeuten einen Mehrpreis der KI. Lokale Entscheidungen und externe Wertungen bleiben getrennt.

Ab 2.4 beziehen sich die Ergebnisse auf 28 abgeschlossene Ausgangstage. `recorded` zählt protokollierte Termine, `late_or_stale` davon die ohne rechtzeitigen frischen Stand. `availability_pct` zählt bestätigte Wahlen bezogen auf alle protokollierten Termine. `plan_pct` umfasst auch bedingte Wahlen. Komplett ausgefallene Trigger ohne Protokoll bleiben unbekannt. Die Gesamtsicht kann mehrere Programmversionen enthalten. `current_d0` dient der Kalibrierung und beschränkt sich auf bestätigte Tageswahlen der laufenden Version.

`economics.verified` und `conditional` trennen bestätigte und bedingte Entscheidungen. `median_ct`, `p90_ct`, `p95_ct` und `euro` ergänzen den mittleren Mehrpreis für 30, 50 und 60 Liter. `cheap_pct` bedeutet höchstens 0,5 ct/l Mehrpreis. `time_hit_pct` bewertet die Startzeit über alle Stationen, `station_hit_pct` die Stationswahl zur gewählten Zeit. `wrong_wait` misst den Nachteil gegenüber dem eigenen heutigen Plan, `wrong_today` einen rückblickend günstigeren späteren Tag bei TANKEN. `wrong_wait_vs_spot` vergleicht Warten mit der frühesten umsetzbaren Stunde der aktuell günstigsten dafür geeigneten Station. Jeweils Fehlerzahl und Nenner beachten.

`observed_windows` und `eligible_windows` zählen Fenster je abgeschlossener bestätigter Entscheidung einschließlich Überschneidungen. `vs_spot` misst den Mehrpreis gegen die frühe Alternative. `contenders` enthält je Kandidat protokollierte Termine, bestätigte Hauptwahlen, Änderungen und gepaarte heutige Differenzen gegen die Basis sowie Tages- und Gesamtwerte. `comparison_since` betrifft nur die verzögerten Varianten.

## Freiwillige Eingabe

Der separate Tab `Inbox` erwartet vier Textspalten in dieser Reihenfolge.

| revision | client | pick | reason |
| --- | --- | --- | --- |
| Wert des gelesenen States | `chatgpt`, `gemini`, `claude` oder `other` | verfügbarer Schlüssel, z. B. `D0A` | `same`, `market`, `hours`, `fuel`, `weather`, `policy` oder `other` |

Nur die erste gültige Rückmeldung je Client und Termin wird übernommen. Die Eingangszeit vergibt der Sammler. Sie muss vor beiden Vergleichsfenstern liegen, höchstens 25 Minuten nach dem Termin und innerhalb der 45-minütigen Frischegrenze. Fehlt ein Vergleichsschlüssel, findet keine Bewertung statt. Eine KI kann außerhalb der enthaltenen Alternativen urteilen. Solche Entscheidungen sind nicht automatisch messbar. Die Clientkennung ist eine Selbstauskunft. Der Rückkanal nimmt weder Code noch Modellgewichte entgegen und trainiert kein Sprachmodell.

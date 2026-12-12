# State-Schema 5

Die maschinenlesbaren Referenzen sind die [sechs Beispieldateien](../examples) und die [Vertragsprüfungen](../tests/contract.test.js). Ein kompletter State passt in eine Zelle. `null` bedeutet fehlende Information. Alle Basispreise sind Literpreise. Zeitstempel sind UTC, Kalendertage und Nutzungsfenster folgen Europe/Berlin.

| Feld | Interpretation |
| --- | --- |
| `schema`, `model`, `revision` | Vertrag, Implementierung, Generation plus Eingangszeit. Die Revision identifiziert genau den gelesenen Vorschlag. |
| `asof`, `delivery` | Berechnungsstand und für den Vorlauf angenommener Bezugspunkt. Eine verspätete Zustellung erfordert eine erneute Vorlaufprüfung. |
| `last_fetch`, `last_ok`, `valid_until` | Letzter nutzbarer Anbieterabruf, letzte Messung mit mindestens drei verwendbaren Preisen und Aktualitätsgrenze. Ein fehlgeschlagener aktueller Abruf kann einen früheren Zeitstempel stehen lassen. Daher zusätzlich `provider.active` kontrollieren. |
| `provider` | Aktive Quelle, bereinigte Fehler, Wiederholsperren, Bereitschaft der optionalen Reserve. |
| `settings` | Ziel- und Basissorte, Aufschlag in €/l, Mindestvorteil in ct/l, Tagesgrenzen, Endtermin, Uhrzeiten. |
| `decision` | `action`, `reason`, gewählter Schlüssel `pick`, Vergleich `today` und `later`. `advantage_ct` ist heute minus später. Bei positivem Wert ist die spätere Option modelliert günstiger. `noise_ct` ist eine empirische Orientierungsgröße. |
| `station_plan.directory` | Lokale Referenz zu ID, Name, Adresse, Entfernung und ROZ-98-Status. `s1` usw. gelten nur in dieser Revision. |
| `current` und `unverified` unter `station_plan` | Momentaufnahme `observed_base_eur`, Zielwert `target_eur`, Abruf `observed_at`, gemeldete Preisänderung und Quellenbestätigung. Bei unbekannten Öffnungszeiten ist `not_after` leer. |
| `station_plan.days_ahead[].options[]` | `key` D0A bis D6A für erste Wahl, B für andere Station, D0R für spätere Stunde. `window` enthält Start und Ende. `score_milli` liegt in Tausendstel €/l. `target_eur` ist die Modellschätzung für die Zielsorte, `typical_base_eur` die Spanne typischer Slotwerte. |
| `profile`, `samples`, `anchor_recent` je Option | Werktag, Wochenende oder gemischte Vergleichstage, kleinste Slot-Stichprobe und Aktualität des Ankers. |
| `stats`, `regional` | Günstiges lokales Preisquantil und davon getrennte regionale Medianinformation. Optional, keine Garantie für einen Stationspreis. |
| `quality` | `READY`, `LIMITED` oder `INSUFFICIENT` sowie Gründe, Profiltage und Live-Abdeckung der letzten 24 h. |
| `issue`, `feedback_enabled` | Zugeordneter Tasktermin oder null sowie technisch konfigurierter Rückkanal. Kein Nachweis einer erfolgreichen Zustellung oder eines Schreibrechts. |
| `schedule_advice` | Zeitvorschläge mit betrachteten Tagen, Tagen mit materiellem Vorteil und mittlerer zusätzlicher Gelegenheit in ct/l. |

## Zentrale Einschränkungen

| Flag | Konsequenz |
| --- | --- |
| `WARMUP`, `LOW_COVERAGE`, `RECONSTRUCTED` | Profiltage, Live-Abdeckung oder Herkunft prüfen. Ein rekonstruierter Verlauf erlaubt nur eine eingeschränkte Einordnung. |
| `NO_FEED`, `STALE`, `THIN` | Aktueller Ausfall, Alter oder geringe Stationszahl. Kein belastbarer Stationsplan. |
| `PROFILE_RESET`, `PROFILE_UNSTABLE` | Strukturbruch oder instabiles Tagesprofil. |
| `SOURCE_MISMATCH`, `SOURCE_SEPARATED` | Abweichende Quellen. Zunächst Sperre, danach getrennte Reihen. |
| `STATION_COUNT_DROP`, `FEED_STATIC`, `PRICE_ANOMALIES` | Ungewöhnliche Menge, gleichförmige Preisvektoren oder ausgeschlossene Preise. |
| `SOURCE_TIME_UNKNOWN`, `REGION_CONFLICT`, `NEAREST_ONLY` | Fehlende Bestätigung, unvereinbare Regionalzuordnung oder begrenzte Stationsauswahl. |
| `MODEL_ERROR_HIGH`, `DECISION_ERROR_HIGH` | Schlechter Stationsvergleich oder erhöhter beobachteter Mehrpreis bzw. viele verpasste Fenster. |
| `HISTORY_PARTIAL`, `INBOX_UNAVAILABLE`, `MAIL_*` | Optionaler Dienst nur eingeschränkt verfügbar. `Control!A2` prüfen. |

## Ergebnisdaten

`evaluation.horizon[0..6]` bewertet die erste Option je Zieltag. `decisions` erfasst erst abgeschlossene Horizonte. `n` zählt auswertbare Fälle, `days` eindeutige Tage, `missing` und `missing_pct` fehlende Ergebnisse. `mae_ct` ist der mittlere absolute Fehler zum beobachteten Stundenmaximum. `regret_ct` ist der mittlere Mehrpreis zum besten beobachtbaren Fenster. `slot_diagnostic` betrachtet einzelne Stationszeiten und ist separat ausgewiesen.

Bei `vs_today` und `vs_yesterday` bedeutet eine negative Differenz einen Vorteil der lokalen Strategie. Bei `shadow_vs_primary` und `shadow_decisions` ist C die erste Seite der Differenz. `different` zählt abweichende Stations- oder Zeitwahlen der paarweise beobachtbaren Tagesfenster. `ai_vs_local` und `ai_recent` enthalten je Client die Abweichung vom lokalen Vorschlag derselben Revision. Positive Werte bedeuten einen Mehrpreis der KI. Lokale Entscheidungen und externe Wertungen bleiben getrennt.

## Freiwillige Eingabe

Der separate Tab `Inbox` erwartet vier Textspalten in dieser Reihenfolge.

| revision | client | pick | reason |
| --- | --- | --- | --- |
| Wert des gelesenen States | `chatgpt`, `gemini`, `claude` oder `other` | verfügbarer Schlüssel, z. B. `D0A` | `same`, `market`, `hours`, `fuel`, `weather`, `policy` oder `other` |

Nur die erste gültige Rückmeldung je Client und Termin wird übernommen. Die Eingangszeit vergibt der Sammler. Sie muss vor beiden Vergleichsfenstern liegen, höchstens 25 Minuten nach dem Termin und innerhalb der 45-minütigen Frischegrenze. Fehlt ein Vergleichsschlüssel, findet keine Bewertung statt. Eine KI kann außerhalb der enthaltenen Alternativen urteilen. Solche Entscheidungen sind nicht automatisch messbar. Die Clientkennung ist eine Selbstauskunft. Der Rückkanal nimmt weder Code noch Modellgewichte entgegen und trainiert kein Sprachmodell.

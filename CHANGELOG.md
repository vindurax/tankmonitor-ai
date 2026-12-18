# Änderungen

## 2.4.1 · Vollständige Regressionstests

- Drei Testsuiten mit 54 Fällen und vier Auditdateien aus dem geprüften Paket sind wieder im Repository. Vor dem Testlauf prüft `npm test` die erforderlichen Dateien.
- [Update von 2.4.0](docs/INSTALLATION.md#update-von-240-auf-241) optional. Preislogik, Schema 5 und Datenformat 1 bleiben gleich. Beim Versionswechsel werden abgeleitete Zwischenergebnisse neu aufgebaut.

## 2.4.0 · Modell und Tankentscheidung

[Update von 2.3.1](docs/INSTALLATION.md#update-von-231-auf-240) · [Vergleich](docs/MODELLVERGLEICH.md) · [Prüfung](docs/VALIDATION.md)

- Die Tagesform nutzt sieben Kalendertage ohne Tagesgruppen. Öffnungszeiten, Vorlauf, Schließpuffer, Sondertage und Fristen gelten weiter. Historische Profile, Preisniveau, Trend, Bewertung und Taskzeiten haben eigene Zeitgrenzen.
- Gleichgerichtete Änderungen werden stationsweise geprüft. Die Basis meldet einen Verdacht oder eine Bestätigung ohne Löschung von Trainingstagen. Instabilität und erhöhte Fehler begrenzen die Aussagekraft. Sie sperren das modellgestützte Warten.
- Das Dashboard zeigt die aktuelle Beobachtung, eine gegebenenfalls frühere günstige Stunde, den Vergleich zum aktuellen Preis und rückblickende Entscheidungskosten. Die KI-Vorlage behält drei Abschnitte bei.
- Entscheidungskosten, Quantile, Treffer, Verfügbarkeit, Vergleich mit der frühesten Stunde und parallele Kandidaten sind prüfbar. Die Grenzen der verfügbaren Evidenz bleiben erheblich.
- Schema 5 und Datenformat 1 bleiben erhalten. Neue optionale Felder, Profilwert neutral und Optionsschlüssel N berücksichtigen. Frühere Profilgrenzen werden automatisch verworfen. Die aktive Generation bleibt bestehen. Bisherige Rohdaten bleiben erhalten und belegen fortlaufend Speicher.

## 2.3.1 · 16.12.2026

[Update von 2.3.0](docs/INSTALLATION.md#update-von-230-auf-231) · [Prüfbericht](docs/VALIDATION.md)

- Bei fehlender Antwort entfällt der falsche Stationsrückgang. Ein vorhandener Einbruch in der letzten verwendeten Messung bleibt als `PRIOR_COUNT_DROP` wirksam.
- Bei `NO_FEED` sind eingeschränkte Fenster auf dem letzten passenden OK-Stand unter 45 Minuten möglich. Der Bericht weist Ausfall, Quelle, Alter und Messzeit aus. Kein Preisalarm, kein ABWARTEN und keine zusätzliche Preisbeobachtung. Die Quellentrennung gilt auch für kurzfristige Preisanker.
- Detailaufrufe geben die letzten fünf Minuten vor der nächsten Liste frei. Lokale Abrufgrenzen erzeugen keine Anbietersperre. Ein reiner Abstandskonflikt der Reserve kann im selben Intervall nachgeholt werden. `BACKOFF_` grenzt bestehende Sperren von neuen Fehlern ab.
- Schema 5, Datenformat 1 und Generation bleiben erhalten. Optionales `provider.observation`, neue Qualitätsflags und mögliche zweite Versuchszeile beachten. Die Task-Vorlage separat erneuern.

## 2.3.0 · 13.12.2026

[Update von 2.2.0](docs/INSTALLATION.md#update-von-220-auf-230) · [Prüfstand](docs/VALIDATION.md) · [Historisches Audit](docs/AUDIT-2.2.0.md)

- **Nachtbetrieb mit fehlenden Preisen.** Wenn keine Station offen ist und mindestens die Hälfte geschlossen meldet, lösen einzelne fehlende Preisangaben keine Wartezeit aus. Der Sammler kann die erste reguläre Messung nach Wiederöffnung nutzen.
- **Späte Berliner Uhrzeiten.** Abendtermine bleiben auch bei einem Datumswechsel der UTC-Hilfsrechnung am vorgesehenen lokalen Tag. Dadurch können 22-Uhr-Prognosen im Sommer in die Bewertung eingehen.
- **Warteentscheidung ohne Fehlerschätzung.** Bei ausreichendem positivem Preisvorteil und fehlendem Fehlerwert bleibt die heutige Wahl optional. Dashboard und State erklären den Grund. Auch der historische Rücktest unterscheidet fehlende Werte von gemessener Null.
- **Regelbrüche im Markt.** Aktualisierte KI-Tasks prüfen Preisregeln und Abgaben. Bestehende private Beschreibungen müssen separat erneuert werden. Ohne KI lässt sich der Zeitraum per `deadline` begrenzen. Danach das Feld wieder leeren.
- **Sichtbarer Sammlerstopp.** Bei fehlerhafter Konfiguration oder unlesbarem Kontext ersetzt ein bereinigter Fehlerhinweis das Dashboard-Urteil. Das Stationsverzeichnis bleibt unberührt.
- **Alarmzeit.** Preisalarme nennen den Messzeitpunkt in Berliner Ortszeit. Die Zeitstempel im JSON bleiben in UTC.

**Kompatibilität.** Schema 5 und Datenformat 1 bleiben erhalten. Der reine Versionswechsel startet keine neue Generation. Der State-Vertrag erhält ausschließlich den neuen Grund `NO_ERROR_ESTIMATE` zu `OPTIONAL_TANKEN` und den möglichen Wert `noise_ct = null`.

## 2.2.0 · 13.12.2026

[Externes Audit zu 2.1.0 im Original](docs/AUDIT-2.1.0.md) · [Update im selben Sheet](docs/INSTALLATION.md#update-von-210) · [Prüfstand](docs/VALIDATION.md)

- **A und B · Nachtbetrieb.** Die Abrufquote zählt gemeldete Schließungen. Die Preisdichte bewertet nur das eingestellte Tankzeitfenster. Beide Quoten steuern die 80- und 85-Prozent-Schwelle. Eine gemeldete Schließung löst weder Backoff noch Reserveabruf aus. Fehlende Preise ohne eindeutige Schließung bleiben ein Fehler.
- **C · Datenbestand.** Die Signatur verwendet Datenformat 1, Mittelpunkt, Radius und Zielsorte. 2.1.0 wird bei gleicher Datenbasis ohne erneute Anlaufphase übernommen. Änderungen der Auswertung lassen die aktive Generation bestehen. Neue Ausschlüsse gelten für Training und aktuelle Auswahl. Alte Prognosen werden weiterhin anhand ihrer damaligen Kandidaten und der unveränderten Messungen bewertet.
- **D · Export.** Schema 5 bleibt bestehen. Die Semantik von `coverage24_pct` ändert sich, `price_coverage24_pct` kommt hinzu. `distance_m` entfällt in State und Drive auch bei Wiederveröffentlichung. Zwei grobe Klassen sind optional über `TM_DISTANCE_CLASSES` aktivierbar. [Hinweise zum Standortschutz](DATA-NOTICE.md#private-daten) beachten.
- **E · Eingaben.** Das Setup schützt Sondertage als Text. Ein bereits vorliegendes Datumsobjekt wird nach Berliner Zeit ausgewertet.
- **Stationsdaten.** Ungeklärte Sonderzeiten erlauben nach einem Tag einen weiteren freigegebenen Detailversuch. Ungültige Zeilen und mehrdeutige IDs werden isoliert. `PARTIAL_FEED` kennzeichnet verwertbare Restdaten.
- **Wartung.** Neue [Speicherreferenz](docs/DATENMODELL.md), vollständige Entscheidungswerte im [State-Vertrag](docs/STATE.md), erweiterte Installations- und Abnahmehinweise und Regressionstests.

Das Sieben-Tage-Profil, die voreingestellte Warteschwelle von 2 ct/l und der Schattenbetrieb von Modell C bleiben bestehen. Die Laufzeit im Google-Konto ist offen.

## 2.1.0 · 12.12.2026

Ausgangsstand des Audits mit Schema 5, gebündeltem Browser-Build, eingefrorenen Prognosen, Modellvergleich, optionalem KI-Rückkanal und 48 Repository-Tests.

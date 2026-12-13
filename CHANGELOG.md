# Änderungen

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

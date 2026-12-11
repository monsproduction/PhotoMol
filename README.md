# PhotoMol – Prototyp

Browser-Prototyp zum Testen des Workflows: Planung → Einwaage → Glovebox → Messdaten → Auswertung → Publikation → Chemotion.
Alles wird lokal berechnet, keine KI, nichts wird gesendet. Daten liegen im Browser (localStorage), Sicherung über „Exportieren“.

## Download
Windows-Testversion: [Releases](https://github.com/monsproduction/PhotoMol/releases) → `PhotoMol-Test-Setup-<version>.exe` (nicht signiert, Checkliste: `WINDOWS-TEST-v1.md`).

Hinweis: Echte Messdaten, Python-Skripte und Referenzwerte (`Real-Data/`, `Python/`, `app/scripts/reference-values.local.json`)
sind nicht im Repo; die zugehörigen Tests werden ohne sie übersprungen.

## Starten
Doppelklick auf `Starten.command` (öffnet http://localhost:5190). Beim ersten Start werden die Pakete installiert.

## Testen
1. Experimente → „Demo-Daten laden“ (Beispielstoffe, Pipetten, V6 gemessen, V7 geplant).
2. V7 öffnen und die Schritte oben durchklicken.
3. Messdaten: Dateien aus `Demo-Messdaten/` hineinziehen (oder „Demo: Messdaten simulieren“).

## Desktop-App (Testversion)
- `npm --prefix app run app` – startet die Desktop-App auf dem Mac
- `npm --prefix app run app:test` – Prüfreihen: Ordner-Speicherung, Chemotion (nachgebauter Server), ganze App
- `npm --prefix app run app:build:win` – baut `app/release/PhotoMol-Test-Setup-<version>.exe`

## Für Entwickler
- `app/src/model/` – Rechnungen ohne Oberfläche (später auch in der Desktop-App)
- `npm --prefix app test` – prüft die Rechnungen gegen Excel-/CSV-Werte
- `npm --prefix app run demo-files` – erzeugt `Demo-Messdaten/` neu

## Todo
- [ ] **Export als Origin-Datei** (.opju) – bis dahin: „Alle Daten“ → CSV oder Kopieren und in Origin einfügen
- [~] Desktop-App (Electron): Testversion 0.1.0 für Windows (`app/release/`, Checkliste `WINDOWS-TEST-v1.md`) – Datenordner mit einem Ordner pro Experiment, Nextcloud-sicher, Chemotion-Upload. Offen: Original-.sp-Dateien in den Experiment-Ordner, Programmsymbol, Mac-Version, Updates
- [x] Binäre .sp-Dateien (PerkinElmer LS55) direkt einlesen – geprüft mit `Real-Data/` (V3, 28 Dateien) gegen `sp_converter.py` und die Referenz-CSV
- [ ] Restliche Python-Skripte (Mittelwert, Plots) gegen PhotoMol prüfen – Kalibrierung und Intensität bei 457 nm stimmen bereits mit `ton_berechnen-v2.py` überein
- [ ] PDF-Export der Abbildungen
- [~] Upload nach Chemotion (Research Plan) aus der Desktop-App – gegen nachgebauten Server geprüft, echter Server noch offen
- [ ] **Nextcloud / zwei Geräte:** Alle Daten liegen in einem Nextcloud-Ordner, PhotoMol läuft auf zwei Geräten mit demselben Datensatz. Später prüfen: Sync-Konflikte (gleiche Datei auf beiden Geräten geändert → Nextcloud legt „conflicted copy“ an), halb synchronisierte Dateien beim Öffnen, Sperre/Warnung wenn ein Experiment schon auf dem anderen Gerät offen ist, Neu-Einlesen wenn sich Dateien von außen ändern. In der Desktop-App umgesetzt (Konfliktprüfung, Konfliktkopien, Sitzungshinweis) – Test mit echtem Nextcloud steht aus.

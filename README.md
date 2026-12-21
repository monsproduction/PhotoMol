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
4. CV: „AT-Demo-CV-V1“ (simulierte Daten) öffnen → Ferrocen picken → Peaks picken → Abbildungen.
5. DPV: „AT-Demo-DPV-V1“ (simulierte Daten) genauso; auf „Peaks“ die E½-Umrechnung ein- und ausschalten.

## Experimenttypen
- **Photokatalyse** – wie bisher.
- **Cyclovoltammetrie (CV)** – Angaben (Lösungsmittel, Leitsalz/Verbindung mit Konzentration, Soll- und Ist-Einwaage, Scan rate, Step),
  Messdaten (Textexport des Potentiostaten, z. B. NOVA: Semikolon, Dezimalkomma, Spalte „Scan“), Ferrocen picken (E½, ΔEp),
  Peaks picken (Klick in Peaknähe → Maximum/Minimum auf dem richtigen Ast, Paare → E½ vs. Fc/Fc⁺, Tabelle kopieren),
  Abbildungen (Maßstabsbalken oder y-Achse, E½-Linien, Pfeil, gestapelter Vergleich auch mit anderen CV-Experimenten, SVG/PNG).
  Eigene CV-Messdaten (`CV Messdaten/`) und Beispielabbildungen sind nicht im Repo.
- **Differenzpulsvoltammetrie (DPV)** – Lösungsmittel, Leitsalz und Verbindung wie CV; statt Scan rate Step, Modulation amplitude,
  Modulation time und Interval time (Step und Intervall werden aus der Datei erkannt). Import nimmt den Differenzstrom (NOVA „δ.Current“).
  Ferrocen: ein Peak genügt. Peaks einzeln (Ep vs. Fc/Fc⁺, ip), optional auf E½ umgerechnet (oxidativ + ΔE/2, reduktiv − ΔE/2).
  Eigene DPV-Messdaten (`DPV Messdaten/`) sind nicht im Repo.
- **Chemotion (alle Typen)** – Schritt „Chemotion“ legt einen Research Plan an (Angaben, Ergebnistabelle, Abbildungen; Desktop-App).
  Jeder Upload wird im Experiment vermerkt: Hinweis auf der Chemotion-Seite, „In Chemotion“ im Kopf und in der Liste
  („geändert“, wenn das Experiment danach bearbeitet wurde). Ein neuer Typ braucht nur seine Bausteine (`model/report.ts`, `model/cvReport.ts`)
  und `ui/ChemotionPanel.tsx`.
- UV-Vis und Fluoreszenz – folgen.

## Desktop-App (Testversion)
- `npm --prefix app run app` – startet die Desktop-App auf dem Mac
- `npm --prefix app run app:test` – Prüfreihen: Ordner-Speicherung, Chemotion (nachgebauter Server), ganze App
- `npm --prefix app run app:build:win` – baut `app/release/PhotoMol-Test-Setup-<version>.exe` (dazu `latest.yml` und `.blockmap`)
- **Updates:** Die installierte Windows-App sucht einmal am Tag unter den GitHub-Releases nach einer neueren Version
  (abschaltbar unter Einstellungen → Updates), lädt sie im Hintergrund und installiert sie beim Beenden.
  Gesendet wird nur die Abfrage. Dafür müssen an jedem Release **drei Dateien** hängen:
  `PhotoMol-Test-Setup-<version>.exe`, `PhotoMol-Test-Setup-<version>.exe.blockmap` und `latest.yml`
  (Version in `app/package.json` vorher erhöhen). Ab 0.2.1; ältere Versionen einmal von Hand aktualisieren.

## Für Entwickler
- `app/src/model/` – Rechnungen ohne Oberfläche (später auch in der Desktop-App)
- `npm --prefix app test` – prüft die Rechnungen gegen Excel-/CSV-Werte
- `npm --prefix app run demo-files` – erzeugt `Demo-Messdaten/` neu

## Todo
- [ ] UV-Vis- und Fluoreszenz-Experimente (Gerüst wie CV: eigener Typ in `types.ts`, Prüfung in `validate.ts`, Seiten unter `app/src/ui/`)
- [ ] CV: Basislinie für Peakströme (ipc/ipa derzeit ohne Korrektur), CV-Experimente in „Vergleiche“, Desktop-App mit CV-Daten testen
- [ ] **Export als Origin-Datei** (.opju) – bis dahin: „Alle Daten“ → CSV oder Kopieren und in Origin einfügen
- [~] Desktop-App (Electron): Testversion 0.1.0 für Windows (`app/release/`, Checkliste `WINDOWS-TEST-v1.md`) – Datenordner mit einem Ordner pro Experiment, Nextcloud-sicher, Chemotion-Upload. Offen: Original-.sp-Dateien in den Experiment-Ordner, Programmsymbol, Mac-Version (tägliche Updates unter Windows ab 0.2.1)
- [x] Binäre .sp-Dateien (PerkinElmer LS55) direkt einlesen – geprüft mit `Real-Data/` (V3, 28 Dateien) gegen `sp_converter.py` und die Referenz-CSV
- [ ] Restliche Python-Skripte (Mittelwert, Plots) gegen PhotoMol prüfen – Kalibrierung und Intensität bei 457 nm stimmen bereits mit `ton_berechnen-v2.py` überein
- [ ] PDF-Export der Abbildungen
- [~] Upload nach Chemotion (Research Plan) aus der Desktop-App – gegen nachgebauten Server geprüft, echter Server noch offen
- [ ] **Nextcloud / zwei Geräte:** Alle Daten liegen in einem Nextcloud-Ordner, PhotoMol läuft auf zwei Geräten mit demselben Datensatz. Später prüfen: Sync-Konflikte (gleiche Datei auf beiden Geräten geändert → Nextcloud legt „conflicted copy“ an), halb synchronisierte Dateien beim Öffnen, Sperre/Warnung wenn ein Experiment schon auf dem anderen Gerät offen ist, Neu-Einlesen wenn sich Dateien von außen ändern. In der Desktop-App umgesetzt (Konfliktprüfung, Konfliktkopien, Sitzungshinweis) – Test mit echtem Nextcloud steht aus.

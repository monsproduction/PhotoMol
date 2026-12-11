# PhotoMol – Windows-Test v1 (Testversion 0.1.0, Stand 11.12.2026)

Installer: `app/release/PhotoMol-Test-Setup-0.1.0.exe` (ca. 112 MB, auf dem Mac gebaut).

**Wichtig vorab**
- Der Installer ist **nicht signiert**. Windows SmartScreen zeigt deshalb „Der Computer wurde durch Windows geschützt“ → „Weitere Informationen“ → „Trotzdem ausführen“.
- Installation nur für den eigenen Benutzer, keine Administratorrechte nötig.
- Zum Testen am besten zuerst einen **Test-Ordner** in Nextcloud nehmen (z. B. `Nextcloud\PhotoMol-Test`), nicht gleich die echten Daten.
- Daten aus dem Browser-Prototyp kommen nicht automatisch mit: im Browser „Einstellungen → Daten → Alles exportieren“, in der App „Importieren …“.
  Übernommen werden Experimente, Vergleiche, Stoffe und Pipetten. **Nicht** übernommen werden die übrigen Einstellungen
  (Kalibrierung in den Einstellungen, Standardwerte, Textvorlage, Publikations-Angaben, Abbildungsbreite) – diese einmal von Hand
  eintragen. Die Experimente selbst behalten ihre eigene Kalibrierung.
- **Nextcloud unter Windows, „virtuelle Dateien“:** Der Nextcloud-Client legt Dateien oft nur als Platzhalter ab, die erst beim
  Öffnen geladen werden. Für den PhotoMol-Ordner im Explorer per Rechtsklick **„Immer auf diesem Gerät verfügbar“** einstellen.
  Bitte trotzdem einmal ohne diese Einstellung testen (online und offline) und notieren, was passiert.

Bitte zu jedem Punkt notieren: ok / Fehler (mit Bildschirmfoto oder genauer Meldung).

## 1. Installation und Start
1. Installer ausführen, Installationsordner bestätigen. Verknüpfung auf dem Desktop und im Startmenü vorhanden?
2. PhotoMol starten → Bildschirm „Wo sollen die Daten liegen?“.
3. „Datenordner wählen …“ → im Nextcloud-Ordner einen neuen Ordner „PhotoMol-Test“ anlegen und wählen.
   - Wird ein Ordner gewählt, der schon andere Dateien enthält, muss eine Warnung kommen.
4. Die App öffnet sich. Unten links steht „Testversion – Daten im gewählten Datenordner“.
5. Menü: Datei / Bearbeiten / Ansicht / Fenster auf Deutsch? Strg+C/Strg+V in Eingabefeldern?

## 2. Speichern als Dateien
1. Einstellungen → Daten → „Demo-Daten laden“.
2. Im Explorer (Knopf „Im Explorer/Finder öffnen“) prüfen: `einstellungen.json`, `vergleiche.json`, `Experimente\AT-PhenRhCp-3Cz+-V6__…\experiment.json` (und V7).
3. Ein Experiment umbenennen → der **Ordnername bleibt** gleich (gewollt).
4. Ein Experiment löschen → Ordner landet in `Papierkorb\` (nichts wird endgültig gelöscht).
5. PhotoMol schließen und neu öffnen → alles wieder da.
6. Export: „Alles exportieren“ und bei einem Experiment „Exportieren“ → Speichern-Dialog von Windows, Datei landet am gewählten Ort.
7. Messdaten: echte .sp-Dateien (z. B. aus `Real-Data\`) in ein Experiment ziehen. Ziehen **neben** die Ablagefläche darf die App nicht „verschwinden lassen“.

## 3. Nextcloud mit zwei Geräten (Mac + Windows oder zwei Windows-Rechner)
Auf dem zweiten Gerät PhotoMol mit **demselben** synchronisierten Ordner starten.
- **Mac als zweites Gerät:** Es gibt noch keine fertige Mac-App, aber die Desktop-App läuft aus dem Projektordner:
  Terminal → `npm --prefix "<Pfad>/PhotoMol/app" run app` → „Datenordner wählen …“ → denselben Ordner im Nextcloud-Ordner des Macs wählen.
1. Hinweis „PhotoMol ist gerade auch auf ‚<anderer Rechner>‘ geöffnet“ erscheint (kann bis zu 2–3 min dauern, abhängig vom Nextcloud-Sync).
2. Auf Gerät A ein Experiment ändern (z. B. Notiz), warten bis Nextcloud synchronisiert hat, dann auf Gerät B ins PhotoMol-Fenster klicken
   → Meldung „Vom anderen Gerät übernommen: …“ und die Änderung ist da (sonst spätestens nach 1 min).
3. **Konflikt provozieren:** Nextcloud auf Gerät B kurz pausieren. Dasselbe Experiment auf A und B unterschiedlich ändern. Sync wieder an.
   - Erwartet: PhotoMol zeigt „… wurde hier und auf einem anderen Gerät geändert“ mit zwei Knöpfen.
   - „Meine Fassung behalten“ → im Experiment-Ordner liegt zusätzlich `experiment.anderes-Geraet-<Zeit>.json`.
   - Falls Nextcloud selbst eine „(conflicted copy …)“-Datei anlegt: PhotoMol zeigt einen gelben Hinweis und lädt die Kopie nicht.
4. Neues Experiment auf A anlegen → erscheint auf B (nach Sync + Klick ins Fenster).
5. Nextcloud-Ordner vorübergehend umbenennen/abmelden und PhotoMol starten → Meldung „Datenordner wurde nicht gefunden“, es wird nichts gespeichert.

## 4. Chemotion
1. Experiment V6 → Schritt „Chemotion“ → Server-Adresse (https://…), Benutzername, Passwort → „Bei Chemotion anmelden“.
   - Beim ersten Mal fragt ein Windows-Fenster, ob mit diesem Server verbunden werden soll.
   - Falls „Anmeldung abgelehnt“: bei Uni-Login (Shibboleth) braucht es ein lokales Chemotion-Passwort.
2. Collection wählen (am besten eine eigene Test-Collection) → „Research Plan … hochladen“ → Windows-Rückfrage mit Server, Collection, Inhalt → Senden.
3. „In Chemotion öffnen“ → im Browser prüfen:
   - [ ] Research Plan mit Namen `AT-PhenRhCp-3Cz+-V6` vorhanden
   - [ ] Text (Allgemeine Angaben, Stammlösungen, Küvetten) lesbar, Überschriften fett
   - [ ] Ergebnistabelle mit allen Spalten (mehr als 6 Spalten – **noch nie gegen einen echten Server geprüft**)
   - [ ] Abbildungen werden angezeigt (**noch nie gegen einen echten Server geprüft**)
   - [ ] Lässt sich der Plan in Chemotion normal weiterbearbeiten?
4. Chemotion-Version des Servers notieren (steht meist unten auf der Chemotion-Seite).

## 5. Was bekannt ist / noch nicht geht
- Original-.sp-Dateien werden noch **nicht** in den Experiment-Ordner kopiert (die Spektren selbst stecken vollständig in `experiment.json`).
- Kein eigenes Programmsymbol (Standard-Electron-Symbol), keine automatischen Updates.
- Getestet wurde auf dem Mac mit nachgestellten Fällen (Änderung von außen, Konflikt, beschädigte/halb synchronisierte Datei, Konfliktkopie, zweites Gerät) und mit einem nachgebauten Chemotion-Server. **Nicht getestet:** Windows selbst, echter Nextcloud-Sync, echter Chemotion-Server.

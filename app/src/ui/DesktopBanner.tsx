// Desktop-App: Hinweise zum Datenordner (Nextcloud) – Konflikte, nicht lesbare Dateien, anderes Gerät, Ordner fehlt.
import { useEffect, useState } from 'react'
import { chooseDataDir, desk, resolveConflict, setAsideUnreadable, useDesktopStatus } from '../desktopStore.ts'
import { toast } from './common.tsx'

export function DesktopBanner() {
  const st = useDesktopStatus()
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (st.updated.length) toast(`Vom anderen Gerät übernommen: ${st.updated.join(', ')}`)
  }, [st.updated])

  const run = async (f: () => Promise<string>) => {
    setBusy(true)
    try {
      const m = await f()
      if (m) toast(m)
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      {st.folderMissing && (
        <div className="msg err">
          <b>Der Datenordner wurde nicht gefunden:</b> {st.dataDir}
          <br />
          Ist der Nextcloud-Ordner vorhanden (Laufwerk/Konto verbunden)? Solange er fehlt, speichert PhotoMol nichts.
          <div className="row" style={{ gap: 8, marginTop: 8 }}>
            <button className="btn primary" onClick={() => location.reload()}>
              Erneut versuchen
            </button>
            <button className="btn" onClick={() => void chooseDataDir()}>
              Anderen Ordner wählen …
            </button>
          </div>
        </div>
      )}
      {st.conflicts.map((c) => (
        <div key={c.key} className="msg err">
          <b>{c.label}</b> wurde hier und {c.theirs === null ? 'auf einem anderen Gerät gelöscht' : 'auf einem anderen Gerät geändert'}. Bis du entscheidest, wird diese Datei nicht gespeichert.
          <div className="row" style={{ gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
            <button className="btn" disabled={busy} onClick={() => run(() => resolveConflict(c.key, 'theirs'))}>
              {c.theirs === null ? 'Löschen übernehmen' : 'Fassung vom anderen Gerät übernehmen'} (meine Änderungen verwerfen)
            </button>
            <button className="btn" disabled={busy} onClick={() => run(() => resolveConflict(c.key, 'mine'))}>
              Meine Fassung behalten{c.theirs === null ? ' (wiederherstellen)' : ' (die andere bleibt als Kopie im Ordner)'}
            </button>
          </div>
        </div>
      ))}
      {st.unreadable.length > 0 && (
        <div className="msg err">
          <b>Einige Dateien im Datenordner konnten nicht gelesen werden und wurden nicht geladen:</b>
          <ul>
            {st.unreadable.map((u, i) => (
              <li key={i}>
                {u.file} <span className="small muted">– {u.error}</span>
              </li>
            ))}
          </ul>
          Sie werden nicht überschrieben. Synchronisiert Nextcloud gerade? Dann kurz warten und neu laden.
          <div className="row" style={{ gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
            <button className="btn primary" onClick={() => location.reload()}>
              Neu laden
            </button>
            <button className="btn" onClick={() => void desk?.storage.open()}>
              Datenordner öffnen
            </button>
            <button
              className="btn"
              disabled={busy}
              onClick={() =>
                window.confirm('Die Dateien werden umbenannt (Endung „.beschaedigt-…json“), nicht gelöscht. Danach lädt PhotoMol sie nicht mehr und schreibt Einstellungen/Vergleiche neu. Fortfahren?') &&
                run(setAsideUnreadable)
              }
            >
              Beiseitelegen und weiterarbeiten
            </button>
          </div>
        </div>
      )}
      {st.conflictCopies.length > 0 && (
        <div className="msg warn">
          <b>Nextcloud hat Konfliktkopien angelegt</b> (dieselbe Datei wurde auf zwei Geräten gleichzeitig geändert). PhotoMol lädt sie nicht:
          <ul>
            {st.conflictCopies.slice(0, 8).map((c) => (
              <li key={c} className="small">
                {c}
              </li>
            ))}
          </ul>
          Bitte im Datenordner vergleichen und die überflüssige Kopie löschen oder wegschieben.{' '}
          <button className="btn small" onClick={() => void desk?.storage.open()}>
            Datenordner öffnen
          </button>
        </div>
      )}
      {st.others.length > 0 && (
        <div className="msg warn small">
          PhotoMol ist gerade auch auf {st.others.map((o) => `„${o.device}“ (zuletzt aktiv vor ${o.minutesAgo} min)`).join(', ')} geöffnet. Dasselbe Experiment nicht gleichzeitig auf beiden Geräten
          bearbeiten – sonst fragt PhotoMol, welche Fassung gilt.
        </div>
      )}
    </>
  )
}

/** Erster Start der Desktop-App: Datenordner wählen */
export function ChooseFolder() {
  return (
    <div className="choose-folder">
      <h1>🔆 PhotoMol</h1>
      <p>
        <b>Wo sollen die Daten liegen?</b>
      </p>
      <p>
        Wähle einen Ordner oder lege einen neuen an, z. B. <b>„PhotoMol-Daten“ in deinem Nextcloud-Ordner</b>. Auf dem zweiten Gerät wählst du denselben (synchronisierten) Ordner – dann arbeiten beide mit
        denselben Daten.
      </p>
      <p className="small muted">
        Darin entstehen: einstellungen.json, vergleiche.json und je Experiment ein Ordner unter „Experimente“. Daten aus dem Browser-Prototyp kommen so nicht mit: dort „Exportieren“, hier „Importieren“.
      </p>
      <button className="btn primary" onClick={() => void chooseDataDir()}>
        Datenordner wählen …
      </button>
    </div>
  )
}

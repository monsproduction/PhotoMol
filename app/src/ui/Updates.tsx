// Desktop-App: Updates – Hinweis, wenn eine neue Version bereitliegt, und Bereich in den Einstellungen.
import { useEffect, useState } from 'react'
import { desk, saveNow, type UpdateState } from '../desktopStore.ts'
import { Panel, toast } from './common.tsx'

let current: UpdateState | null = null
const listeners = new Set<(s: UpdateState) => void>()
let subscribed = false
function subscribe() {
  if (subscribed || !desk?.updater) return
  subscribed = true
  desk.updater.onChange((s) => {
    current = s
    for (const l of listeners) l(s)
  })
  void desk.updater.state().then((s) => {
    current = s
    for (const l of listeners) l(s)
  })
}

export function useUpdateState(): UpdateState | null {
  const [s, set] = useState(current)
  useEffect(() => {
    subscribe()
    listeners.add(set)
    if (current) set(current)
    return () => void listeners.delete(set)
  }, [])
  return s
}

/** erst alles speichern, dann installieren und neu starten */
async function installNow() {
  if (!desk?.updater) return
  const ok = await saveNow()
  if (!ok && !confirm('Nicht alle Änderungen konnten gespeichert werden. Trotzdem jetzt neu starten?')) return
  if (!(await desk.updater.install())) toast('Das Update ist nicht mehr bereit – bitte später erneut versuchen.')
}

export function UpdateBanner() {
  const s = useUpdateState()
  const [later, setLater] = useState(false)
  if (!s?.downloaded || later) return null
  return (
    <div className="msg info update-banner">
      <b>PhotoMol {s.downloaded} ist bereit.</b> Das Update wird beim Beenden installiert – oder jetzt (deine Daten werden vorher gespeichert).
      <span className="row" style={{ gap: 8 }}>
        <button className="btn primary small" onClick={() => void installNow()}>
          Jetzt neu starten
        </button>
        <button className="btn small" onClick={() => setLater(true)}>
          Später
        </button>
      </span>
    </div>
  )
}

const when = (t: number | null) => (t ? new Date(t).toLocaleString('de-DE', { dateStyle: 'medium', timeStyle: 'short' }) : 'noch nie')

export function UpdatesPanel() {
  const s = useUpdateState()
  if (!desk?.updater || !s) return null
  return (
    <Panel title="Updates" hint="einmal am Tag bei GitHub nachsehen, ob es eine neue Version gibt – gesendet wird nur die Abfrage, keine Daten">
      <p>
        Installierte Version: <b>{s.version}</b>
      </p>
      {!s.supported ? (
        <p className="small muted">Automatische Updates gibt es nur in der installierten Windows-Version.</p>
      ) : (
        <>
          <label className="check">
            <input type="checkbox" checked={s.enabled} onChange={(e) => void desk!.updater!.setEnabled(e.target.checked)} /> Täglich automatisch nach Updates suchen und im Hintergrund laden
          </label>
          <p className="small muted" style={{ marginTop: 8 }}>
            Zuletzt gesucht: {when(s.lastCheck)}
            {s.checking && ' – suche gerade …'}
            {s.available && ` – lade Version ${s.available}${s.progress !== null ? ` (${s.progress} %)` : ''} …`}
            {!s.checking && !s.available && !s.downloaded && s.lastCheck && !s.error && ' – PhotoMol ist aktuell.'}
          </p>
          {s.error && <div className="msg warn">Letzte Suche fehlgeschlagen: {s.error}</div>}
          {s.downloaded ? (
            <div className="row" style={{ gap: 8 }}>
              <span>
                Version <b>{s.downloaded}</b> ist geladen und wird beim Beenden installiert.
              </span>
              <button className="btn primary" onClick={() => void installNow()}>
                Jetzt neu starten
              </button>
            </div>
          ) : (
            <button
              className="btn"
              disabled={s.checking || !!s.available}
              onClick={async () => {
                const r = await desk!.updater!.check()
                if (!r.error && !r.available && !r.downloaded) toast('PhotoMol ist aktuell.')
              }}
            >
              Jetzt nach Updates suchen
            </button>
          )}
        </>
      )}
    </Panel>
  )
}

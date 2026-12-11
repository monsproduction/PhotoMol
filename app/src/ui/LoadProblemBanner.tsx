// Hinweis, wenn der gespeicherte Zustand beim Start nicht (vollständig) gelesen werden konnte.
// Solange er steht, speichert PhotoMol nichts – die Originaldaten bleiben unverändert im Browser.
import { acceptLoadProblem, downloadRawStore, getLoadProblem } from '../store.ts'

export function LoadProblemBanner() {
  const p = getLoadProblem()
  if (!p) return null
  return (
    <div className="msg err load-problem">
      {p.kind === 'corrupt' ? (
        <>
          <b>Die gespeicherten Daten sind beschädigt und konnten nicht gelesen werden.</b>
          <br />
          PhotoMol startet deshalb leer. Die Originaldaten sind <b>noch nicht verloren</b>: Bis du hier entscheidest, wird nichts gespeichert und nichts überschrieben.
          <div className="small muted">Grund: {p.detail}</div>
        </>
      ) : (
        <>
          <b>Einige gespeicherte Daten sind beschädigt und wurden nicht geladen:</b>
          <ul>
            {p.broken.map((b, i) => (
              <li key={i}>
                Experiment <b>{b.name}</b>
                <span className="small muted"> – {b.errors.slice(0, 3).join('; ')}{b.errors.length > 3 ? ` … (${b.errors.length - 3} weitere)` : ''}</span>
              </li>
            ))}
            {p.droppedOther > 0 && <li>{p.droppedOther} unbrauchbare Einträge (Stoffe, Pipetten oder Vergleiche)</li>}
          </ul>
          Alles andere ist geladen. Bis du hier entscheidest, wird nichts gespeichert – die vollständigen Originaldaten bleiben im Browser erhalten.
        </>
      )}
      <div className="row" style={{ gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
        <button className="btn primary" onClick={downloadRawStore}>
          1. Originaldaten als Datei sichern
        </button>
        <button
          className="btn"
          onClick={() => {
            const what = p.kind === 'corrupt' ? 'Die beschädigten Daten werden beim nächsten Speichern überschrieben.' : 'Die beschädigten Experimente werden beim nächsten Speichern entfernt.'
            if (window.confirm(`${what} Eine Kopie bleibt zusätzlich im Browser, wenn genug Platz ist – verlass dich aber auf die Datei.\n\nHast du die Originaldaten als Datei gesichert? Dann „OK“.`)) acceptLoadProblem()
          }}
        >
          2. Ohne die beschädigten Daten weiterarbeiten
        </button>
      </div>
    </div>
  )
}

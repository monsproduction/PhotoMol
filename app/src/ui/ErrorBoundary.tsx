// Auffangnetz: Ein Programmfehler beim Anzeigen führt nicht mehr zur weißen Seite, sondern zu einer Meldung mit Auswegen.
import { Component, type ReactNode } from 'react'
import { download, getState } from '../store.ts'

interface Props {
  children: ReactNode
  /** wo der Fehler auftrat (für die Meldung) */
  where?: string
}

export class ErrorBoundary extends Component<Props, { error: Error | null }> {
  state = { error: null as Error | null }

  static getDerivedStateFromError(error: unknown) {
    return { error: error instanceof Error ? error : new Error(String(error)) }
  }

  componentDidCatch(error: unknown) {
    console.error('PhotoMol: Fehler beim Anzeigen', error)
  }

  render() {
    const err = this.state.error
    if (!err) return this.props.children
    const backup = () => {
      try {
        download(`PhotoMol-Sicherung-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify({ photomol: 1, state: getState() }, null, 1))
      } catch (e) {
        alert('Sicherung fehlgeschlagen: ' + (e instanceof Error ? e.message : String(e)))
      }
    }
    return (
      <div className="panel crash">
        <h2>Hier ist ein Fehler aufgetreten{this.props.where ? ` (${this.props.where})` : ''}</h2>
        <p>
          Diese Seite konnte nicht angezeigt werden. Deine Daten sind nicht verloren – der Fehler betrifft nur die Anzeige. Du kannst zu einer anderen Seite wechseln oder zur
          Sicherheit erst alle Daten als Datei sichern.
        </p>
        <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
          <button className="btn primary" onClick={backup}>
            Alle Daten sichern (Datei)
          </button>
          <button
            className="btn"
            onClick={() => {
              location.hash = '#/'
              this.setState({ error: null })
            }}
          >
            Zur Experimentliste
          </button>
          <button className="btn" onClick={() => location.reload()}>
            Neu laden
          </button>
        </div>
        <details style={{ marginTop: 12 }}>
          <summary>Technische Details (für die Fehlersuche)</summary>
          <pre className="crash-detail">{`${err.name}: ${err.message}\n\n${err.stack ?? ''}`}</pre>
        </details>
      </div>
    )
  }
}

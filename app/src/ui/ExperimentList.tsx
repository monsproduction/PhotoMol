import { useApp } from '../store.ts'
import { fullName } from '../model/util.ts'
import { go } from '../App.tsx'
import { confirmDelete, Panel, toast } from './common.tsx'
import { createExperiment, createVersion, deleteExperiment, duplicateExperiment, experimentStatus, exportExperiment, importFile, loadDemo } from './actions.ts'

export function ExperimentList() {
  const app = useApp()
  const list = [...app.experiments].sort((a, b) => (a.prefix + a.name).localeCompare(b.prefix + b.name) || b.version - a.version)
  const empty = !list.length

  return (
    <div className="col">
      <div className="row">
        <h1>Experimente</h1>
        <span className="spacer" />
        <label className="btn">
          Importieren …
          <input
            type="file"
            accept=".json"
            hidden
            onChange={async (e) => {
              const f = e.target.files?.[0]
              e.target.value = ''
              if (!f) return
              try {
                toast(await importFile(f))
              } catch (err) {
                toast(err instanceof Error ? err.message : String(err))
              }
            }}
          />
        </label>
        <button className="btn primary" onClick={() => go({ page: 'exp', id: createExperiment(), step: 'frage' })}>
          + Neues Experiment
        </button>
      </div>

      {empty ? (
        <Panel>
          <div className="empty">
            <h2>Noch keine Experimente</h2>
            <p>
              Lege ein neues Experiment an – oder lade die Demo-Daten zum Ausprobieren
              <br />
              (Beispielstoffe, Pipetten, ein gemessenes Experiment V6 und ein geplantes V7).
            </p>
            <div className="row" style={{ justifyContent: 'center', marginTop: 14 }}>
              <button className="btn" onClick={loadDemo}>
                Demo-Daten laden
              </button>
              <button className="btn primary" onClick={() => go({ page: 'exp', id: createExperiment(), step: 'frage' })}>
                + Neues Experiment
              </button>
            </div>
            {!app.settings.substances.length && (
              <p className="small" style={{ marginTop: 18 }}>
                Tipp: Stoffe und Pipetten pflegst du unter <a href="#/einstellungen">Einstellungen</a>.
              </p>
            )}
          </div>
        </Panel>
      ) : (
        <Panel>
          <div className="tbl-wrap">
            <table className="tbl">
              <thead>
                <tr>
                  <th>Experiment</th>
                  <th>Fragestellung</th>
                  <th className="num">Küvetten</th>
                  <th>Stand</th>
                  <th>Geändert</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {list.map((e) => {
                  const st = experimentStatus(e)
                  return (
                    <tr key={e.id}>
                      <td>
                        <a href={`#/exp/${e.id}/frage`}>
                          <b>{fullName(e)}</b>
                        </a>
                      </td>
                      <td className="muted" style={{ maxWidth: 380 }}>
                        {e.question || '–'}
                      </td>
                      <td className="num">{e.cuvettes.length}</td>
                      <td>
                        <span className={`badge ${st.cls}`}>{st.text}</span>
                      </td>
                      <td className="muted nowrap">{new Date(e.updated).toLocaleDateString('de-DE')}</td>
                      <td className="nowrap right">
                        <button className="btn small" title="Plan übernehmen, Einwaagen und Messdaten leer" onClick={() => go({ page: 'exp', id: createVersion(e), step: 'frage' })}>
                          Neue Version
                        </button>{' '}
                        <button className="btn small ghost" title="Als neues Experiment (V1) kopieren" onClick={() => go({ page: 'exp', id: duplicateExperiment(e), step: 'frage' })}>
                          Kopieren
                        </button>
                        <button className="btn small ghost" title="Als Datei speichern" onClick={() => exportExperiment(e)}>
                          Export
                        </button>
                        <button className="btn small ghost danger" onClick={() => confirmDelete(fullName(e)) && deleteExperiment(e.id)}>
                          Löschen
                        </button>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </Panel>
      )}
    </div>
  )
}

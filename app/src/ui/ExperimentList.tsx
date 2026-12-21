import { useState } from 'react'
import { useApp } from '../store.ts'
import { fullName } from '../model/util.ts'
import { EXP_KINDS, isCv, type AnyExperiment, type ExpKind } from '../model/types.ts'
import { go } from '../App.tsx'
import { confirmDelete, Panel, toast } from './common.tsx'
import { createExperiment, createVersion, deleteExperiment, duplicateExperiment, experimentStatus, exportExperiment, importFile, loadDemo } from './actions.ts'
import { ChemotionBadge } from './ChemotionPanel.tsx'

const kindOf = (e: AnyExperiment): ExpKind => (isCv(e) ? e.kind : 'photo')

/** Kurzbeschreibung in der Liste: Küvetten bzw. Messungen */
function sizeText(e: AnyExperiment): string {
  if (isCv(e)) return e.measurements.length ? `${e.measurements.length} Messung${e.measurements.length === 1 ? '' : 'en'}` : '–'
  return `${e.cuvettes.length} Küvette${e.cuvettes.length === 1 ? '' : 'n'}`
}

/** „+ Neues Experiment“ mit Auswahl des Typs */
export function NewExperimentButton({ primary = true }: { primary?: boolean }) {
  const [open, setOpen] = useState(false)
  const create = (k: ExpKind) => {
    setOpen(false)
    go({ page: 'exp', id: createExperiment(k), step: '' })
  }
  return (
    <span className="menu-wrap">
      <button className={`btn ${primary ? 'primary' : ''}`} onClick={() => setOpen(!open)} aria-expanded={open}>
        + Neues Experiment ▾
      </button>
      {open && (
        <>
          <div className="menu-bg" onClick={() => setOpen(false)} />
          <div className="menu">
            {EXP_KINDS.map((k) => (
              <button key={k.kind} disabled={!k.ready} title={k.ready ? '' : 'kommt später'} onClick={() => k.ready && create(k.kind as ExpKind)}>
                {k.name}
                {!k.ready && <span className="small muted"> – kommt später</span>}
              </button>
            ))}
          </div>
        </>
      )}
    </span>
  )
}

export function ExperimentList() {
  const app = useApp()
  const [filter, setFilter] = useState<ExpKind | 'all'>('all')
  const all = [...app.experiments].sort((a, b) => (a.prefix + a.name).localeCompare(b.prefix + b.name) || b.version - a.version)
  const list = filter === 'all' ? all : all.filter((e) => kindOf(e) === filter)
  const empty = !all.length
  const kinds = new Set(all.map(kindOf))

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
        <NewExperimentButton />
      </div>

      {empty ? (
        <Panel>
          <div className="empty">
            <h2>Noch keine Experimente</h2>
            <p>
              Lege ein neues Experiment an (Photokatalyse, CV oder DPV) – oder lade die Demo-Daten zum Ausprobieren
              <br />
              (Beispielstoffe, Pipetten, Photokatalyse V6/V7, eine CV und eine DPV mit Ferrocen).
            </p>
            <div className="row" style={{ justifyContent: 'center', marginTop: 14 }}>
              <button className="btn" onClick={loadDemo}>
                Demo-Daten laden
              </button>
              <NewExperimentButton />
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
          {kinds.size > 1 && (
            <div className="seg" style={{ marginBottom: 10 }}>
              <button className={filter === 'all' ? 'active' : ''} onClick={() => setFilter('all')}>
                Alle ({all.length})
              </button>
              {EXP_KINDS.filter((k) => kinds.has(k.kind as ExpKind)).map((k) => (
                <button key={k.kind} className={filter === k.kind ? 'active' : ''} onClick={() => setFilter(k.kind as ExpKind)}>
                  {k.short} ({all.filter((e) => kindOf(e) === k.kind).length})
                </button>
              ))}
            </div>
          )}
          <div className="tbl-wrap">
            <table className="tbl">
              <thead>
                <tr>
                  <th>Experiment</th>
                  <th>Typ</th>
                  <th>Fragestellung</th>
                  <th className="num">Umfang</th>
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
                        <a href={`#/exp/${e.id}`}>
                          <b>{fullName(e)}</b>
                        </a>
                      </td>
                      <td>
                        <span className={`kind-tag ${kindOf(e)}`}>{EXP_KINDS.find((k) => k.kind === kindOf(e))!.short}</span>
                      </td>
                      <td className="muted" style={{ maxWidth: 380 }}>
                        {e.question || (isCv(e) && e.params.compound) || '–'}
                      </td>
                      <td className="num nowrap">{sizeText(e)}</td>
                      <td>
                        <span className={`badge ${st.cls}`}>{st.text}</span> <ChemotionBadge exp={e} />
                      </td>
                      <td className="muted nowrap">{new Date(e.updated).toLocaleDateString('de-DE')}</td>
                      <td className="nowrap right">
                        <button className="btn small" title={isCv(e) ? 'Angaben übernehmen, Messdaten und Peaks leer' : 'Plan übernehmen, Einwaagen und Messdaten leer'} onClick={() => go({ page: 'exp', id: createVersion(e), step: '' })}>
                          Neue Version
                        </button>{' '}
                        <button className="btn small ghost" title="Als neues Experiment (V1) kopieren" onClick={() => go({ page: 'exp', id: duplicateExperiment(e), step: '' })}>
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

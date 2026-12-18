import { useMemo } from 'react'
import { isPhoto, type Comparison, type Experiment } from '../model/types.ts'
import { computePlan } from '../model/calc.ts'
import { evaluateAll, type CuvetteEval, type GroupEval } from '../model/evaluate.ts'
import { fullName, uid } from '../model/util.ts'
import { update, useApp } from '../store.ts'
import { go } from '../App.tsx'
import { confirmDelete, Panel } from './common.tsx'
import { PlotBox } from './PlotBox.tsx'
import { comparisonQuantities, timeFigure } from './figures.ts'
import { QuantityPicker } from './QuantityPicker.tsx'


function singleGroup(c: CuvetteEval): GroupEval {
  return {
    key: `k:${c.cuvette.no}`,
    title: c.title,
    cuvetteNos: [c.cuvette.no],
    irradiated: c.cuvette.irradiated,
    rows: c.rows.map((r) => ({ t: r.t, n: 1, c: { m: r.c, s: 0 }, TONn: { m: r.TONn, s: 0 }, TOFn: r.TOFn === null ? null : { m: r.TOFn, s: 0 }, convN: { m: r.convN, s: 0 } })),
  }
}

export function ComparePage({ id }: { id?: string }) {
  const app = useApp()
  const cmp = app.comparisons.find((c) => c.id === id) ?? (id ? undefined : app.comparisons[0])
  const create = () => {
    const c: Comparison = { id: uid(), title: 'Neuer Vergleich', quantity: 'TON', showTOF: false, series: [] }
    update((s) => void s.comparisons.push(c))
    go({ page: 'compare', id: c.id })
  }
  return (
    <div className="col">
      <div className="row">
        <h1>Vergleiche</h1>
        <span className="muted">Küvetten und Gruppen aus beliebigen Experimenten in einem Diagramm</span>
        <span className="spacer" />
        <button className="btn primary" onClick={create}>
          + Neuer Vergleich
        </button>
      </div>
      {app.comparisons.length > 0 && (
        <div className="row">
          {app.comparisons.map((c) => (
            <button key={c.id} className={`btn small ${c.id === cmp?.id ? 'primary' : ''}`} onClick={() => go({ page: 'compare', id: c.id })}>
              {c.title}
            </button>
          ))}
        </div>
      )}
      {cmp ? <CompareEditor cmp={cmp} /> : <Panel><div className="empty">Noch kein Vergleich angelegt.</div></Panel>}
    </div>
  )
}

function CompareEditor({ cmp }: { cmp: Comparison }) {
  const app = useApp()
  const setC = (fn: (c: Comparison) => void) => update((s) => fn(s.comparisons.find((c) => c.id === cmp.id)!))
  const photo = app.experiments.filter(isPhoto)
  const exps = [...photo].sort((a, b) => fullName(a).localeCompare(fullName(b)))
  const evals = useMemo(() => {
    const m = new Map<string, ReturnType<typeof evaluateAll>>()
    for (const e of photo) if (e.spectra.length && cmp.series.some((s) => s.expId === e.id)) m.set(e.id, evaluateAll(e, computePlan(e, app.settings.pipettes), app.settings.sdSample, app.settings.concBasis))
    return m
  }, [app.experiments, app.settings, cmp.series])

  const resolve = (expId: string, key: string): GroupEval | undefined => {
    const ev = evals.get(expId)
    if (!ev) return undefined
    if (key.startsWith('k:')) {
      const c = ev.cuvettes.find((x) => `k:${x.cuvette.no}` === key)
      return c ? singleGroup(c) : undefined
    }
    return ev.groups.find((g) => g.key === key)
  }
  const items = cmp.series.map((s) => ({ s, g: resolve(s.expId, s.key) }))
  const qs = comparisonQuantities(cmp)
  const fig = timeFigure(
    items.filter((x) => x.g).map((x) => ({ name: x.s.label, group: x.g!, key: `${x.s.expId}:${x.s.key}` })),
    qs,
  )

  const options = (e: Experiment) => {
    const groupKeys = [...new Set(e.cuvettes.map((c) => (c.group.trim() ? c.group.trim() : `K${c.no}`)))]
    return [
      ...groupKeys.map((k) => ({ key: k, label: k.startsWith('K') && /^K\d+$/.test(k) ? `${k} (einzeln)` : `Gruppe ${k}` })),
      ...[...e.cuvettes]
        .filter((c) => c.group.trim())
        .sort((a, b) => a.no - b.no)
        .map((c) => ({ key: `k:${c.no}`, label: `nur K${c.no}` })),
    ]
  }

  return (
    <div className="grid2" style={{ alignItems: 'start' }}>
      <Panel
        title="Inhalt"
        right={
          <button
            className="btn small danger"
            onClick={() => {
              if (!confirmDelete(cmp.title)) return
              update((s) => void (s.comparisons = s.comparisons.filter((c) => c.id !== cmp.id)))
              go({ page: 'compare' })
            }}
          >
            Löschen
          </button>
        }
      >
        <div className="form" style={{ gridTemplateColumns: '1fr' }}>
          <label className="field">
            Titel
            <input value={cmp.title} onChange={(e) => setC((c) => void (c.title = e.target.value))} />
          </label>
        </div>
        <div className="row" style={{ marginTop: 8, gap: 10 }}>
          <span className="small">Größen (je eigene y-Achse, höchstens 3):</span>
          <QuantityPicker
            value={qs}
            onChange={(q) =>
              setC((c) => {
                c.quantities = q
                // älteres Format mitführen
                c.quantity = q[0]
                c.showTOF = q.includes('TOF')
              })
            }
          />
        </div>
        <table className="tbl" style={{ marginTop: 12 }}>
          <thead>
            <tr>
              <th>Experiment</th>
              <th>Gruppe / Küvette</th>
              <th>Beschriftung</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {cmp.series.map((s, i) => {
              const e = photo.find((x) => x.id === s.expId)
              const ok = !!resolve(s.expId, s.key)
              return (
                <tr key={i}>
                  <td>
                    <select
                      value={s.expId}
                      onChange={(ev) =>
                        setC((c) => {
                          const ne = photo.find((x) => x.id === ev.target.value)
                          c.series[i].expId = ev.target.value
                          c.series[i].key = ne ? (options(ne)[0]?.key ?? '') : ''
                        })
                      }
                    >
                      {exps.map((x) => (
                        <option key={x.id} value={x.id}>
                          {fullName(x)}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td>
                    <select value={s.key} onChange={(ev) => setC((c) => void (c.series[i].key = ev.target.value))}>
                      {e && options(e).map((o) => (
                        <option key={o.key} value={o.key}>
                          {o.label}
                        </option>
                      ))}
                    </select>
                    {!ok && <div className="small" style={{ color: 'var(--warn)' }}>keine Messdaten</div>}
                  </td>
                  <td>
                    <input value={s.label} style={{ width: 150 }} onChange={(ev) => setC((c) => void (c.series[i].label = ev.target.value))} />
                  </td>
                  <td>
                    <button className="icon" onClick={() => setC((c) => void c.series.splice(i, 1))}>
                      ✕
                    </button>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
        <button
          className="btn small"
          style={{ marginTop: 8 }}
          disabled={!exps.length}
          onClick={() =>
            setC((c) => {
              const e = exps.find((x) => x.spectra.length) ?? exps[0]
              const key = options(e)[0]?.key ?? ''
              c.series.push({ expId: e.id, key, label: `V${e.version}: ${key}` })
            })
          }
        >
          + Kurve hinzufügen
        </button>
      </Panel>
      <PlotBox
        title={cmp.title}
        fileName={cmp.title}
        options={fig}
        figStyle={cmp.style}
        onStyle={(st) =>
          setC((c) => {
            if (st) c.style = st
            else delete c.style
          })
        }
        // bei einer Größe ändert Umbenennen die Beschriftung der Kurve; bei mehreren („TON …“, „TOF …“) nur den Legendentext
        onRename={
          qs.length === 1
            ? (key, name) =>
                setC((c) => {
                  const s = c.series.find((x) => key === `ton:${x.expId}:${x.key}`)
                  if (s) s.label = name
                })
            : undefined
        }
      />
    </div>
  )
}

// CV-Abbildungen: Vorlagen, Editor mit Vorschau, Export (SVG/PNG in Druckgröße)
import { useRef, useState } from 'react'
import { isCv, type CvExperiment, type CvFigure, type CvTrace } from '../../model/types.ts'
import { coupleRows, fcOf, fmtNum, peakRows } from '../../model/cv.ts'
import { newCvFigure } from '../../model/factory.ts'
import { fullName, uid } from '../../model/util.ts'
import { download, updateSettings, useApp } from '../../store.ts'
import { confirmDelete, Num, Panel } from '../common.tsx'
import { svgSizeCm, svgToPng, WIDTH_CHOICES, UNIT_CM } from '../plot.ts'
import { cvXLabel, renderCvPlot, resolveTraces, traceKey, type CvPlotResult } from '../cvPlot.ts'
import { setCv, type CvStepProps } from './CvView.tsx'

const safeName = (s: string) => s.replace(/[^\w+\-.]+/g, '_')
const LEGEND_NAMES: Record<CvFigure['legend'], string> = { tl: 'oben links', tc: 'oben Mitte', tr: 'oben rechts', bl: 'unten links', br: 'unten rechts', free: 'frei (verschoben)', none: 'keine' }

function toHex(c: string): string {
  if (/^#[0-9a-f]{6}$/i.test(c)) return c
  if (/^#[0-9a-f]{3}$/i.test(c)) return '#' + [...c.slice(1)].map((x) => x + x).join('')
  return '#000000'
}

/** SVG mit Größe in cm (Word, Inkscape … fügen es richtig groß ein) */
function cmSvg(svg: string): string {
  const { w, h } = svgSizeCm(svg)
  return svg.replace(/<svg[^>]*>/, (tag) => tag.replace(/ width="[^"]*"/, ` width="${+w.toFixed(3)}cm"`).replace(/ height="[^"]*"/, ` height="${+h.toFixed(3)}cm"`))
}

/** mögliche Linien aus den gepickten Peaks: CV = E½ der Paare, DPV = Peakpotentiale (Lage im Bild) */
function markerChoices(exp: CvExperiment): { key: string; measId: string; scan: number; E: number; what: string; title: string }[] {
  const ref = fcOf(exp)?.half ?? 0
  if (exp.kind === 'dpv')
    return peakRows(exp, ref).map((r) => ({ key: r.id, measId: r.measId, scan: r.scan, E: r.Eplot, what: 'Ep', title: `${r.kind === 'ox' ? 'Oxidation' : 'Reduktion'}` }))
  return coupleRows(exp, ref)
    .filter((r) => r.half !== undefined)
    .map((r) => ({ key: `${r.measId}|${r.scan}|${r.couple}`, measId: r.measId, scan: r.scan, E: r.half!, what: 'E½', title: `Paar ${r.couple}` }))
}

export function CvFiguresStep({ exp }: CvStepProps) {
  const [sel, setSel] = useState<string | null>(null)
  const [presetMeas, setPresetMeas] = useState<string>('')
  const fig = exp.figures.find((f) => f.id === sel) ?? exp.figures[0]
  const meas = exp.measurements.find((m) => m.id === presetMeas) ?? exp.measurements[0]
  const dpv = exp.kind === 'dpv'

  const add = (kind: 'all' | 'one' | 'stack' | 'empty') => {
    const f = newCvFigure()
    if (meas && kind === 'all') {
      f.title = `${meas.label} – alle Scans`
      f.traces = meas.scans.map((s) => ({ measId: meas.id, scan: s.no }))
      f.legend = meas.scans.length > 1 ? 'tc' : 'none'
    } else if (meas && kind === 'one') {
      const sc = meas.scans.some((s) => s.no === 2) ? 2 : meas.scans[0].no
      f.title = `${meas.label} – ${meas.scans.length > 1 ? `${sc}. Scan ` : ''}mit ${dpv ? 'Peak' : 'E½'}-Linien`
      f.traces = [{ measId: meas.id, scan: sc }]
      f.legend = 'none'
      f.markers = markerChoices(exp)
        .filter((r) => r.measId === meas.id && r.scan === sc)
        .map((r) => ({ E: Math.round(r.E * 100) / 100 }))
    } else if (kind === 'stack') {
      f.title = 'Vergleich (gestapelt)'
      f.layout = 'stacked'
      f.ownScale = true
      f.legend = 'tl'
      f.traces = exp.measurements.map((m) => ({ measId: m.id, scan: m.scans.some((s) => s.no === 2) ? 2 : m.scans[0].no, name: m.label }))
    }
    setCv(exp, (x) => void x.figures.push(f))
    setSel(f.id)
  }

  return (
    <div className="col">
      <Panel title="Neue Abbildung">
        {exp.measurements.length ? (
          <div className="row">
            {exp.measurements.length > 1 && (
              <label className="row small" style={{ gap: 6 }}>
                Messung
                <select value={meas?.id} onChange={(e) => setPresetMeas(e.target.value)}>
                  {exp.measurements.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.label}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <button className="btn" onClick={() => add('all')} title="wie „1. Cycle, 2. Cycle, 3. Cycle“">
              Alle Scans
            </button>
            <button className="btn" onClick={() => add('one')} title={`ein Scan, gepunktete ${dpv ? 'Linien an den gepickten Peaks' : 'E½-Linien aus den gepickten Peaks'}, Pfeil für die Scanrichtung`}>
              {dpv ? 'Mit Peak-Linien' : 'Ein Scan mit E½-Linien'}
            </button>
            <button className="btn" onClick={() => add('stack')} title="Messungen übereinander, jede mit eigenem Maßstab; Kurven anderer CV-/DPV-Experimente lassen sich hinzufügen">
              Vergleich gestapelt
            </button>
            <button className="btn ghost" onClick={() => add('empty')}>
              Leer
            </button>
          </div>
        ) : (
          <div className="msg info">Zuerst Messdaten einlesen.</div>
        )}
        {exp.figures.length > 0 && (
          <div className="seg" style={{ marginTop: 12, flexWrap: 'wrap' }}>
            {exp.figures.map((f) => (
              <button key={f.id} className={f.id === fig?.id ? 'active' : ''} onClick={() => setSel(f.id)}>
                {f.title || 'Abbildung'}
              </button>
            ))}
          </div>
        )}
      </Panel>
      {fig && <FigureEditor key={fig.id} exp={exp} fig={fig} onDeleted={() => setSel(null)} />}
    </div>
  )
}

function FigureEditor({ exp, fig, onDeleted }: { exp: CvExperiment; fig: CvFigure; onDeleted: () => void }) {
  const app = useApp()
  const widthCm = app.settings.figureWidthCm
  const others = app.experiments.filter((e) => isCv(e) && e.id !== exp.id) as CvExperiment[]
  const upd = (fn: (f: CvFigure) => void) => setCv(exp, (x) => fn(x.figures.find((f) => f.id === fig.id)!))
  const traces = resolveTraces(fig, exp, app.experiments)
  const anyFc = traces.some((t) => !t.hidden && !t.noFc)
  const mixedFc = anyFc && traces.some((t) => !t.hidden && !t.missing && t.noFc)
  const [drag, setDrag] = useState<LiveDrag | null>(null)
  const eff: CvFigure = !drag
    ? fig
    : drag.key === 'legend'
      ? { ...fig, legend: 'free', legendX: drag.x, legendY: drag.y }
      : { ...fig, offsets: { ...fig.offsets, [drag.key]: { dx: drag.x, dy: drag.y } } }
  const moved = !!fig.offsets && Object.keys(fig.offsets).length > 0
  const res = renderCvPlot(eff, traces, widthCm, cvXLabel(anyFc))
  const size = svgSizeCm(res.svg)
  const fileBase = safeName(`${fullName(exp)}-${fig.title || 'CV'}`)
  const rows = markerChoices(exp).filter((r) => fig.traces.some((t) => !t.expId && t.measId === r.measId))
  const dpv = exp.kind === 'dpv'
  const src = (t: CvTrace) => (t.expId ? others.find((e) => e.id === t.expId) : exp)

  return (
    <div className="cv-fig-grid">
      <div className="plot-box cv-fig-preview">
        <div className="plot-bar">
          <h3>{fig.title || 'Abbildung'}</h3>
          <span className="small muted">
            {(Math.round(size.w * 10) / 10).toFixed(1)} × {(Math.round(size.h * 10) / 10).toFixed(1)} cm
          </span>
          <button className="btn small" title="Vektorgrafik (Illustrator, Inkscape, Word, Origin)" onClick={() => download(`${fileBase}.svg`, cmSvg(renderCvPlot(fig, traces, widthCm, cvXLabel(anyFc)).svg), 'image/svg+xml')}>
            SVG
          </button>
          <button className="btn small" title={`PNG, ${widthCm} cm breit, 600 dpi`} onClick={async () => download(`${fileBase}.png`, await svgToPng(renderCvPlot(fig, traces, widthCm, cvXLabel(anyFc)).svg, widthCm, 600))}>
            PNG
          </button>
        </div>
        {fig.traces.length ? <DragView
            res={res}
            widthCm={widthCm}
            offsets={fig.offsets}
            onDrag={setDrag}
            onDrop={(d) =>
              upd((f) => {
                if (d.key === 'legend') Object.assign(f, { legend: 'free', legendX: d.x, legendY: d.y })
                else f.offsets = { ...f.offsets, [d.key]: { dx: d.x, dy: d.y } }
              })
            }
            onReset={(key) =>
              upd((f) => {
                if (!f.offsets) return
                delete f.offsets[key]
                if (!Object.keys(f.offsets).length) delete f.offsets
              })
            }
          /> : <div className="empty small">Noch keine Kurven – rechts unter „Kurven“ hinzufügen.</div>}
        {mixedFc && <div className="msg warn">Nicht alle Kurven haben einen Ferrocen-Bezug – deren Potentiale sind wie gemessen.</div>}
        {traces.some((t) => t.missing) && <div className="msg warn">Eine Kurve verweist auf eine Messung, die es nicht mehr gibt.</div>}
        <p className="small muted">
          Legende, Linienbeschriftungen, Maßstabsbalken, Pfeil und Achsentitel mit der Maus verschieben; Doppelklick setzt ein Element zurück. Breite im Druck gilt für alle Abbildungen.
          {moved && (
            <>
              {' '}
              <button className="btn small" onClick={() => upd((f) => void delete f.offsets)}>
                Alle verschobenen Elemente zurücksetzen
              </button>
            </>
          )}
        </p>
      </div>

      <div className="cv-fig-form">
        <div className="row">
          <label className="field grow">
            Name der Abbildung
            <input value={fig.title} onChange={(e) => upd((f) => void (f.title = e.target.value))} />
          </label>
          <button
            className="btn small"
            title="Kopie dieser Abbildung"
            onClick={() =>
              setCv(exp, (x) => {
                const c = structuredClone(fig)
                c.id = uid()
                c.title = `${fig.title} (Kopie)`
                x.figures.push(c)
              })
            }
          >
            Kopieren
          </button>
          <button
            className="btn small danger"
            onClick={() => {
              if (!confirmDelete(`Abbildung „${fig.title}“`)) return
              setCv(exp, (x) => void (x.figures = x.figures.filter((f) => f.id !== fig.id)))
              onDeleted()
            }}
          >
            Löschen
          </button>
        </div>

        <h3>Kurven</h3>
        <table className="tbl compact">
          <thead>
            <tr>
              <th title="sichtbar">👁</th>
              <th>Legende</th>
              <th>Farbe</th>
              <th title="Linienstärke">Stärke</th>
              <th>Messung</th>
              <th>Scan</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {fig.traces.map((t, i) => {
              const r = traces[i]
              const e = src(t)
              const m = e?.measurements.find((x) => x.id === t.measId)
              return (
                <tr key={`${traceKey(t)}-${i}`} className={t.hidden ? 'muted' : ''}>
                  <td>
                    <input type="checkbox" checked={!t.hidden} onChange={(ev) => upd((f) => void (f.traces[i].hidden = ev.target.checked ? undefined : true))} />
                  </td>
                  <td>
                    <input value={t.name ?? ''} placeholder={r.name} style={{ width: 130 }} onChange={(ev) => upd((f) => void (f.traces[i].name = ev.target.value === '' ? undefined : ev.target.value))} />
                  </td>
                  <td>
                    <input type="color" value={toHex(r.color)} onChange={(ev) => upd((f) => void (f.traces[i].color = ev.target.value))} />
                  </td>
                  <td>
                    <Num className="lw" value={t.width} placeholder={String(fig.lineWidth ?? 2)} onChange={(v) => upd((f) => void (f.traces[i].width = v && v > 0 ? v : undefined))} />
                  </td>
                  <td>
                    <select
                      value={`${t.expId ?? ''}|${t.measId}`}
                      onChange={(ev) =>
                        upd((f) => {
                          const [eid, mid] = ev.target.value.split('|')
                          const ne = eid ? others.find((x) => x.id === eid) : exp
                          const nm = ne?.measurements.find((x) => x.id === mid)
                          f.traces[i] = { ...f.traces[i], expId: eid || undefined, measId: mid, scan: nm?.scans.some((s) => s.no === t.scan) ? t.scan : (nm?.scans[0]?.no ?? 1) }
                        })
                      }
                    >
                      <optgroup label="dieses Experiment">
                        {exp.measurements.map((x) => (
                          <option key={x.id} value={`|${x.id}`}>
                            {x.label}
                          </option>
                        ))}
                      </optgroup>
                      {others.map((o) => (
                        <optgroup key={o.id} label={fullName(o)}>
                          {o.measurements.map((x) => (
                            <option key={x.id} value={`${o.id}|${x.id}`}>
                              {fullName(o)}: {x.label}
                            </option>
                          ))}
                        </optgroup>
                      ))}
                    </select>
                  </td>
                  <td>
                    <select value={t.scan} onChange={(ev) => upd((f) => void (f.traces[i].scan = Number(ev.target.value)))}>
                      {(m?.scans ?? []).map((s) => (
                        <option key={s.no} value={s.no}>
                          {s.no}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="nowrap">
                    <button className="icon" title="nach oben" disabled={i === 0} onClick={() => upd((f) => void f.traces.splice(i - 1, 0, f.traces.splice(i, 1)[0]))}>
                      ↑
                    </button>
                    <button className="icon" title="entfernen" onClick={() => upd((f) => void f.traces.splice(i, 1))}>
                      ✕
                    </button>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
        <div className="row" style={{ marginTop: 6 }}>
          <button
            className="btn small"
            disabled={!exp.measurements.length}
            onClick={() =>
              upd((f) => {
                const last = f.traces[f.traces.length - 1]
                const m = exp.measurements.find((x) => x.id === last?.measId && !last?.expId) ?? exp.measurements[0]
                const next = m.scans.find((s) => !f.traces.some((t) => !t.expId && t.measId === m.id && t.scan === s.no)) ?? m.scans[0]
                f.traces.push({ measId: m.id, scan: next.no })
              })
            }
          >
            + Kurve
          </button>
          {others.some((o) => o.measurements.length) && <span className="small muted">Messungen anderer CV-/DPV-Experimente: unter „Messung“ auswählen.</span>}
        </div>

        <h3>Strom</h3>
        <div className="row" style={{ flexWrap: 'wrap' }}>
          <span className="seg">
            <button className={fig.layout === 'overlay' ? 'active' : ''} onClick={() => upd((f) => void (f.layout = 'overlay'))}>
              übereinander
            </button>
            <button className={fig.layout === 'stacked' ? 'active' : ''} onClick={() => upd((f) => void (f.layout = 'stacked'))}>
              gestapelt
            </button>
          </span>
          {fig.layout === 'stacked' && (
            <label className="check small">
              <input type="checkbox" checked={!!fig.ownScale} onChange={(e) => upd((f) => void (f.ownScale = e.target.checked || undefined))} /> jede Kurve eigener Maßstab
            </label>
          )}
          <span className="seg">
            <button className={fig.yMode === 'scalebar' ? 'active' : ''} onClick={() => upd((f) => void (f.yMode = 'scalebar'))}>
              Maßstabsbalken
            </button>
            <button className={fig.yMode === 'axis' ? 'active' : ''} onClick={() => upd((f) => void (f.yMode = 'axis'))}>
              y-Achse
            </button>
          </span>
        </div>
        <div className="row" style={{ flexWrap: 'wrap', marginTop: 8 }}>
          <label className="field">
            Einheit
            <select value={fig.unit} onChange={(e) => upd((f) => void (f.unit = e.target.value as CvFigure['unit']))}>
              <option>nA</option>
              <option>µA</option>
              <option>mA</option>
            </select>
          </label>
          {fig.yMode === 'scalebar' && (
            <>
              <label className="field">
                Balkenlänge / {fig.unit}
                <Num value={fig.scaleBar} placeholder={String(res.autoScale)} onChange={(v) => upd((f) => void (f.scaleBar = v && v > 0 ? v : undefined))} />
              </label>
              <label className="field">
                Balken
                <select value={fig.scaleBarPos} onChange={(e) => upd((f) => void (f.scaleBarPos = e.target.value as 'left' | 'right'))}>
                  <option value="left">links</option>
                  <option value="right">rechts</option>
                </select>
              </label>
            </>
          )}
          <label className="check small" title="US-Konvention: kathodischer Strom nach oben">
            <input type="checkbox" checked={fig.invert} onChange={(e) => upd((f) => void (f.invert = e.target.checked))} /> Vorzeichen umkehren
          </label>
          <label className="check small">
            <input type="checkbox" checked={fig.arrow} onChange={(e) => upd((f) => void (f.arrow = e.target.checked))} /> Pfeil Scanrichtung
          </label>
        </div>

        <h3>Potential-Achse</h3>
        <table className="tbl compact">
          <thead>
            <tr>
              <th>Beschriftung</th>
              <th className="num">Min</th>
              <th className="num">Max</th>
              <th className="num">Schritt</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>
                <input value={fig.xLabel ?? ''} placeholder={cvXLabel(anyFc)} style={{ width: '100%' }} onChange={(e) => upd((f) => void (f.xLabel = e.target.value || undefined))} />
              </td>
              <td>
                <Num value={fig.xMin} placeholder={String(+res.x.min.toFixed(3))} onChange={(v) => upd((f) => void (f.xMin = v))} />
              </td>
              <td>
                <Num value={fig.xMax} placeholder={String(+res.x.max.toFixed(3))} onChange={(v) => upd((f) => void (f.xMax = v))} />
              </td>
              <td>
                <Num value={fig.xStep} placeholder={String(+res.x.step.toPrecision(3))} onChange={(v) => upd((f) => void (f.xStep = v))} />
              </td>
            </tr>
          </tbody>
        </table>
        <p className="small muted">„vs.“ wird kursiv, „Fc⁺“ bzw. „Fc+“ hochgestellt gesetzt. Leere Felder = automatisch.</p>

        <h3>{dpv ? 'Linien (Peaks)' : 'E½-Linien'}</h3>
        {fig.markers.map((m, i) => (
          <div key={i} className="row" style={{ marginBottom: 4 }}>
            <Num value={m.E} onChange={(v) => upd((f) => void (v !== undefined && (f.markers[i].E = v)))} />
            <span className="small muted">V</span>
            <input value={m.text ?? ''} placeholder={`Beschriftung (leer = ${fmtNum(m.E, 2, fig.decimalComma)})`} style={{ width: 190 }} onChange={(e) => upd((f) => void (f.markers[i].text = e.target.value || undefined))} />
            <button className="icon" onClick={() => upd((f) => void f.markers.splice(i, 1))}>
              ✕
            </button>
          </div>
        ))}
        <div className="row small">
          {rows.map((r) => {
            const E = Math.round(r.E * 100) / 100
            const has = fig.markers.some((m) => Math.abs(m.E - E) < 1e-6)
            return (
              <button key={r.key} className="btn small" disabled={has} title={`aus Peaks: ${exp.measurements.find((m) => m.id === r.measId)?.label}, Scan ${r.scan}, ${r.title}`} onClick={() => upd((f) => void f.markers.push({ E }))}>
                + {r.what} {fmtNum(r.E, 2)} V
              </button>
            )
          })}
          <button className="btn small ghost" onClick={() => upd((f) => void f.markers.push({ E: 0 }))}>
            + Linie von Hand
          </button>
        </div>

        <h3>Legende, Schrift, Größe</h3>
        <div className="row" style={{ flexWrap: 'wrap' }}>
          <label className="field">
            Legende
            <select value={fig.legend} onChange={(e) => upd((f) => void (f.legend = e.target.value as CvFigure['legend']))}>
              {(Object.keys(LEGEND_NAMES) as CvFigure['legend'][])
                .filter((k) => k !== 'free' || fig.legendX !== undefined)
                .map((k) => (
                  <option key={k} value={k}>
                    {LEGEND_NAMES[k]}
                  </option>
                ))}
            </select>
          </label>
          <label className="field">
            Schrift Legende
            <Num value={fig.fontLegend} placeholder="21" onChange={(v) => upd((f) => void (f.fontLegend = v))} />
          </label>
          <label className="field">
            Schrift Zahlen
            <Num value={fig.fontTicks} placeholder="21" onChange={(v) => upd((f) => void (f.fontTicks = v))} />
          </label>
          <label className="field">
            Schrift Achsentitel
            <Num value={fig.fontLabels} placeholder="25" onChange={(v) => upd((f) => void (f.fontLabels = v))} />
          </label>
        </div>
        <div className="row" style={{ flexWrap: 'wrap', marginTop: 8 }}>
          <label className="field">
            Linienstärke Kurven
            <Num value={fig.lineWidth} placeholder="2" onChange={(v) => upd((f) => void (f.lineWidth = v && v > 0 ? v : undefined))} />
          </label>
          <label className="field">
            Linienstärke Achse
            <Num value={fig.axisWidth} placeholder="2" onChange={(v) => upd((f) => void (f.axisWidth = v && v > 0 ? v : undefined))} />
          </label>
          <label className="field" title="gilt für alle Abbildungen">
            Breite im Druck
            <select value={widthCm} onChange={(e) => updateSettings((s) => void (s.figureWidthCm = Number(e.target.value)))}>
              {WIDTH_CHOICES.map((c) => (
                <option key={c.cm} value={c.cm}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            Höhe / cm
            <Num value={fig.height !== undefined ? +(fig.height * UNIT_CM).toFixed(2) : undefined} placeholder={(480 * UNIT_CM).toFixed(1)} onChange={(v) => upd((f) => void (f.height = v && v >= 2 ? v / UNIT_CM : undefined))} />
          </label>
        </div>
        <label className="check" style={{ marginTop: 8 }}>
          <input type="checkbox" checked={fig.decimalComma} onChange={(e) => upd((f) => void (f.decimalComma = e.target.checked))} /> Dezimalkomma (−2,5 statt −2.5)
        </label>
      </div>
    </div>
  )
}

type LiveDrag = { key: string; x: number; y: number }

/** SVG-Vorschau; Legende und alle `.pm-drag`-Elemente lassen sich mit der Maus verschieben (gespeichert beim Loslassen).
 *  Legende: Lage relativ zur Plotfläche; andere Elemente: Verschiebung in Diagramm-Einheiten. */
function DragView({
  res,
  widthCm,
  offsets,
  onDrag,
  onDrop,
  onReset,
}: {
  res: CvPlotResult
  widthCm: number
  offsets: CvFigure['offsets']
  onDrag: (d: LiveDrag | null) => void
  onDrop: (d: LiveDrag) => void
  onReset: (key: string) => void
}) {
  const box = useRef<HTMLDivElement>(null)
  const info = useRef<{ key: string; offX: number; offY: number; last: LiveDrag | null } | null>(null)
  // Doppelklick selbst erkennen: wegen setPointerCapture landet das dblclick-Ereignis sonst am Rahmen, nicht am Element
  const lastDown = useRef<{ key: string; t: number } | null>(null)
  const toSvg = (e: { clientX: number; clientY: number }) => {
    const svg = box.current?.querySelector('svg')
    const m = svg?.getScreenCTM()
    if (!m) return null
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse())
    return { x: p.x, y: p.y }
  }
  const r2 = (v: number) => Math.round(v * 100) / 100
  return (
    <div
      ref={box}
      className="plot cv-plot"
      style={{ '--k': widthCm / 8.5 } as React.CSSProperties}
      dangerouslySetInnerHTML={{ __html: res.svg }}
      onPointerDown={(e) => {
        const t = e.target as Element
        const p = toSvg(e)
        if (!p) return
        const el = t.closest?.('.pm-drag') as SVGGElement | null
        const lg = el ? null : (t.closest?.('.pm-legend') as SVGGElement | null)
        if (el) {
          const key = el.dataset.key!
          const now = performance.now()
          if (lastDown.current?.key === key && now - lastDown.current.t < 450) {
            lastDown.current = null
            if (offsets?.[key]) onReset(key)
            e.preventDefault()
            return
          }
          lastDown.current = { key, t: now }
          const o = offsets?.[key] ?? { dx: 0, dy: 0 }
          info.current = { key, offX: p.x - o.dx, offY: p.y - o.dy, last: null }
        } else if (lg) {
          const bb = lg.getBBox()
          info.current = { key: 'legend', offX: p.x - (bb.x + 6), offY: p.y - (bb.y + 2), last: null }
        } else return
        ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
        e.preventDefault()
      }}
      onPointerMove={(e) => {
        const d = info.current
        const p = d && toSvg(e)
        if (!d || !p) return
        if (d.key === 'legend') {
          const { L, T, pw, ph } = res.area
          const cl = (v: number) => Math.min(1.05, Math.max(-0.15, v))
          d.last = { key: 'legend', x: cl((p.x - d.offX - L) / pw), y: cl((p.y - d.offY - T) / ph) }
        } else d.last = { key: d.key, x: p.x - d.offX, y: p.y - d.offY }
        onDrag(d.last)
      }}
      onPointerUp={() => {
        const last = info.current?.last
        info.current = null
        onDrag(null)
        if (!last) return
        onDrop(last.key === 'legend' ? { key: 'legend', x: Math.round(last.x * 1000) / 1000, y: Math.round(last.y * 1000) / 1000 } : { key: last.key, x: r2(last.x), y: r2(last.y) })
      }}
    />
  )
}

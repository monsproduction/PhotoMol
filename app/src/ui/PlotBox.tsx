// Diagramm-Kasten: Anzeige, Export (SVG/PNG) und Editor für alle Anpassungen.
// Der Stil wird beim Experiment bzw. Vergleich gespeichert, damit Auswertung, Publikation, Export und Chemotion gleich aussehen.
import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { FigureStyle, LegendPos, LineStyle, MarkerName, SeriesStyle } from '../model/types.ts'
import { download, updateSettings, useApp } from '../store.ts'
import { Num } from './common.tsx'
import { LEGEND_NAMES, printStyle, printSvg, renderPlot, resolveSeries, svgSizeCm, svgToPng, UNIT_CM, UNIT_PT, WIDTH_CHOICES, type PlotOptions, type PlotResult } from './plot.ts'

const safeName = (s: string) => s.replace(/[^\w+\-.]+/g, '_')

const MARKER_NAMES: Record<MarkerName, string> = { square: '■ Quadrat', circle: '● Kreis', triangle: '▲ Dreieck', diamond: '◆ Raute', none: 'ohne' }
const LINE_NAMES: Record<LineStyle, string> = { solid: 'durchgezogen', dot: 'gepunktet', dash: 'gestrichelt', none: 'keine' }

/** leere Felder und Objekte entfernen, damit „automatisch“ wirklich automatisch bleibt */
function clean<T>(v: T): T | undefined {
  if (v === undefined || v === null || v === '') return undefined
  if (typeof v !== 'object' || Array.isArray(v)) return v
  const out: Record<string, unknown> = {}
  for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
    const c = clean(x)
    if (c !== undefined) out[k] = c
  }
  return Object.keys(out).length ? (out as T) : undefined
}

/** Farbe für <input type="color"> (nur #rrggbb) */
function toHex(c: string): string {
  if (/^#[0-9a-f]{6}$/i.test(c)) return c
  if (/^#[0-9a-f]{3}$/i.test(c)) return '#' + [...c.slice(1)].map((x) => x + x).join('')
  const m = /rgb\((\d+),\s*(\d+),\s*(\d+)\)/.exec(c)
  if (m) return '#' + [m[1], m[2], m[3]].map((x) => Number(x).toString(16).padStart(2, '0')).join('')
  return '#000000'
}

interface Props {
  title: string
  fileName: string
  options: PlotOptions
  /** gespeicherter Stil; ohne onStyle nur für diese Sitzung */
  figStyle?: FigureStyle
  onStyle?: (st: FigureStyle | undefined) => void
  /** Legendentext an anderer Stelle speichern (Vergleich) */
  onRename?: (key: string, name: string) => void
  /** Hinweis im Editor, z. B. „gilt für alle Küvetten“ */
  note?: string
  extra?: ReactNode
}

export function PlotBox(props: Props) {
  const [local, setLocal] = useState<FigureStyle | undefined>(undefined)
  const st: FigureStyle = (props.onStyle ? props.figStyle : local) ?? {}
  const setSt = (s: FigureStyle | undefined) => {
    const c = clean(s)
    if (props.onStyle) props.onStyle(c)
    else setLocal(c)
  }
  const [edit, setEdit] = useState(false)
  const widthCm = useApp().settings.figureWidthCm
  const empty = !props.options.series.some((s) => s.points.length)
  const customized = !!clean(st)
  const exportSvg = () => printSvg(props.options, st, widthCm)
  const res = renderPlot(props.options, printStyle(st, widthCm))
  const size = svgSizeCm(res.svg)

  return (
    <div className="plot-box">
      <div className="plot-bar">
        <h3>{props.title}</h3>
        {!empty && (
          <span className="small muted" title="Größe im Druck (Breite unter „Anpassen“ oder „Publikation“ wählbar)">
            {fmtCm(size.w)} × {fmtCm(size.h)} cm
          </span>
        )}
        {props.extra}
        {!empty && (
          <>
            <button className={`btn small ${customized ? 'on-soft' : ''}`} onClick={() => setEdit(true)} title="Achsen, Texte, Farben, Legende …">
              ✎ Anpassen{customized ? ' •' : ''}
            </button>
            <button className="btn small" title="Vektorgrafik (für Illustrator, Inkscape, Word)" onClick={() => download(`${safeName(props.fileName)}.svg`, exportSvg(), 'image/svg+xml')}>
              SVG
            </button>
            <button className="btn small" title={`PNG, ${widthCm} cm breit, 600 dpi`} onClick={async () => download(`${safeName(props.fileName)}.png`, await svgToPng(exportSvg(), widthCm, 600))}>
              PNG
            </button>
          </>
        )}
      </div>
      {empty ? <div className="empty small">Noch keine Daten.</div> : <PlotView options={props.options} st={st} setSt={setSt} widthCm={widthCm} />}
      {edit && (
        <div className="modal-bg" onMouseDown={(e) => e.target === e.currentTarget && setEdit(false)}>
          <div className="modal fig-modal">
            <div className="fig-preview">
              <div className="row" style={{ marginBottom: 8 }}>
                <h2 style={{ margin: 0 }}>{props.title}</h2>
                <span className="spacer" />
                <span className="small muted">Legende im Bild mit der Maus verschieben</span>
              </div>
              <PlotView options={props.options} st={st} setSt={setSt} widthCm={widthCm} large />
              {props.note && <p className="small muted">{props.note}</p>}
            </div>
            <div className="fig-form">
              <FigureEditor options={props.options} st={st} res={res} setSt={setSt} onRename={props.onRename} widthCm={widthCm} />
              <div className="row" style={{ marginTop: 14, position: 'sticky', bottom: 0, background: '#fff', padding: '10px 0' }}>
                <button className="btn danger" disabled={!customized} onClick={() => window.confirm('Alle Anpassungen dieser Abbildung verwerfen?') && setSt(undefined)}>
                  Alles zurücksetzen
                </button>
                <span className="spacer" />
                <button className="btn primary" onClick={() => setEdit(false)}>
                  Fertig
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

/** SVG-Anzeige; Legende lässt sich ziehen (Speichern erst beim Loslassen) */
function PlotView({ options, st, setSt, widthCm, large }: { options: PlotOptions; st: FigureStyle; setSt: (s: FigureStyle) => void; widthCm: number; large?: boolean }) {
  const box = useRef<HTMLDivElement>(null)
  const [drag, setDrag] = useState<{ x: number; y: number } | null>(null)
  const dragInfo = useRef<{ offX: number; offY: number; res: PlotResult } | null>(null)
  const eff: FigureStyle = drag ? { ...st, legend: 'free', legendX: drag.x, legendY: drag.y } : st
  // Vorschau in der gewählten Druckbreite: breitere Abbildung = breiterer Kasten, Schrift relativ kleiner – wie im Export
  const res = renderPlot(options, printStyle(eff, widthCm))

  const toSvg = (e: { clientX: number; clientY: number }) => {
    const svg = box.current?.querySelector('svg')
    const m = svg?.getScreenCTM()
    if (!svg || !m) return null
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse())
    return { x: p.x, y: p.y }
  }
  useEffect(() => () => void (dragInfo.current = null), [])

  return (
    <div
      ref={box}
      className={`plot ${large ? 'large' : ''} ${drag ? 'dragging' : ''}`}
      style={{ '--k': widthCm / 8.5 } as React.CSSProperties}
      dangerouslySetInnerHTML={{ __html: res.svg }}
      onPointerDown={(e) => {
        const g = (e.target as Element).closest?.('.pm-legend') as SVGGElement | null
        const p = toSvg(e)
        if (!g || !p) return
        const bb = g.getBBox()
        // linke obere Ecke der Legende = Rahmen + 6 / + 2 (siehe plot.ts)
        dragInfo.current = { offX: p.x - (bb.x + 6), offY: p.y - (bb.y + 2), res }
        ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
        e.preventDefault()
      }}
      onPointerMove={(e) => {
        const d = dragInfo.current
        const p = d && toSvg(e)
        if (!d || !p) return
        const { L, T, pw, ph } = d.res.area
        const cl = (v: number) => Math.min(1.05, Math.max(-0.15, v))
        setDrag({ x: cl((p.x - d.offX - L) / pw), y: cl((p.y - d.offY - T) / ph) })
      }}
      onPointerUp={() => {
        if (dragInfo.current && drag) setSt({ ...st, legend: 'free', legendX: Math.round(drag.x * 1000) / 1000, legendY: Math.round(drag.y * 1000) / 1000 })
        dragInfo.current = null
        setDrag(null)
      }}
    />
  )
}

function FigureEditor({ options, st, res, setSt, onRename, widthCm }: { options: PlotOptions; st: FigureStyle; res: PlotResult; setSt: (s: FigureStyle) => void; onRename?: (key: string, name: string) => void; widthCm: number }) {
  const upd = (fn: (s: FigureStyle) => void) => {
    const c = structuredClone(st)
    fn(c)
    setSt(c)
  }
  const setSeries = (key: string, patch: Partial<SeriesStyle>) =>
    upd((s) => {
      s.series ??= {}
      s.series[key] = { ...(s.series[key] ?? {}), ...patch }
    })
  const series = resolveSeries(options, st)
  const hasRight = options.series.some((s) => s.axis === 'right' && s.points.length)
  const hasRight2 = options.series.some((s) => s.axis === 'right2' && s.points.length)

  const axisRow = (id: 'x' | 'y' | 'y2' | 'y3', label: string, def: string | undefined, auto: { min: number; max: number; step: number } | null) => (
    <tr key={id}>
      <th>{label}</th>
      <td>
        <input value={st[id]?.label ?? ''} placeholder={def} onChange={(e) => upd((s) => void (s[id] = { ...(s[id] ?? {}), label: e.target.value || undefined }))} />
      </td>
      {(['min', 'max', 'step'] as const).map((k) => (
        <td key={k}>
          <Num value={st[id]?.[k]} placeholder={auto ? String(+auto[k].toPrecision(6)) : 'auto'} onChange={(v) => upd((s) => void (s[id] = { ...(s[id] ?? {}), [k]: v }))} />
        </td>
      ))}
    </tr>
  )

  return (
    <div className="fig-editor">
      <h3>Texte und Achsen</h3>
      <label className="field">
        Titel über dem Diagramm (optional)
        <input value={st.title ?? ''} placeholder="kein Titel" onChange={(e) => upd((s) => void (s.title = e.target.value || undefined))} />
      </label>
      <table className="tbl compact fig-axes">
        <thead>
          <tr>
            <th />
            <th>Beschriftung</th>
            <th className="num">Min</th>
            <th className="num">Max</th>
            <th className="num">Schritt</th>
          </tr>
        </thead>
        <tbody>
          {axisRow('x', 'X-Achse', options.xLabel, res.x)}
          {axisRow('y', hasRight ? 'Y links' : 'Y-Achse', options.yLabel, res.y)}
          {hasRight && axisRow('y2', 'Y rechts', options.y2Label, res.y2)}
          {hasRight2 && axisRow('y3', 'Y rechts außen', options.y3Label, res.y3)}
        </tbody>
      </table>
      <p className="small muted" style={{ marginTop: 4 }}>
        Leere Felder = automatisch (grau = aktueller Wert). Hochgestellt: ⁻¹ ² ³ einfach mit einfügen.
      </p>

      <h3>Legende</h3>
      <div className="row">
        <label className="field">
          Position
          <select value={st.legend ?? 'auto'} onChange={(e) => upd((s) => void (s.legend = e.target.value as LegendPos))}>
            {(Object.keys(LEGEND_NAMES) as LegendPos[])
              .filter((k) => k !== 'free' || st.legendX !== undefined)
              .map((k) => (
                <option key={k} value={k}>
                  {LEGEND_NAMES[k]}
                </option>
              ))}
          </select>
        </label>
        <label className="field">
          Schriftgröße
          <Num value={st.fontLegend} placeholder="19" onChange={(v) => upd((s) => void (s.fontLegend = v))} />
        </label>
      </div>
      {(st.legend ?? 'auto') === 'auto' && res.legendPos === 'below' && <p className="small muted">Im Diagramm war kein freier Platz – Legende steht darunter. Ziehe sie ins Bild oder vergrößere die Y-Achse.</p>}

      <h3>Kurven</h3>
      <table className="tbl compact fig-series">
        <thead>
          <tr>
            <th title="sichtbar">👁</th>
            <th>Legendentext</th>
            <th>Farbe</th>
            <th>Symbol</th>
            <th>Linie</th>
            <th title="Symbol gefüllt">gef.</th>
            <th title="Linienstärke">Stärke</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {series.map((s) => {
            const own = st.series?.[s.key] ?? {}
            return (
              <tr key={s.key} className={s.hidden ? 'muted' : ''}>
                <td>
                  <input type="checkbox" checked={!s.hidden} onChange={(e) => setSeries(s.key, { hidden: e.target.checked ? undefined : true })} />
                </td>
                <td>
                  {s.noLegend ? (
                    <span className="small muted" title="erscheint nicht in der Legende">
                      {s.name}
                    </span>
                  ) : (
                    <input value={s.name} onChange={(e) => (onRename ? onRename(s.key, e.target.value) : setSeries(s.key, { name: e.target.value }))} />
                  )}
                </td>
                <td>
                  <input type="color" value={toHex(s.color)} onChange={(e) => setSeries(s.key, { color: e.target.value })} title={s.linkKey && !own.color ? 'folgt der TON-Kurve' : ''} />
                </td>
                <td>
                  <select value={s.marker} onChange={(e) => setSeries(s.key, { marker: e.target.value as MarkerName })}>
                    {(Object.keys(MARKER_NAMES) as MarkerName[]).map((m) => (
                      <option key={m} value={m}>
                        {MARKER_NAMES[m]}
                      </option>
                    ))}
                  </select>
                </td>
                <td>
                  <select value={s.line} onChange={(e) => setSeries(s.key, { line: e.target.value as LineStyle })}>
                    {(Object.keys(LINE_NAMES) as LineStyle[]).map((m) => (
                      <option key={m} value={m}>
                        {LINE_NAMES[m]}
                      </option>
                    ))}
                  </select>
                </td>
                <td>
                  <input type="checkbox" checked={s.filled} disabled={s.marker === 'none'} onChange={(e) => setSeries(s.key, { filled: e.target.checked })} />
                </td>
                <td>
                  <Num className="lw" value={own.width} placeholder={String(s.width)} disabled={s.line === 'none'} title="Linienstärke dieser Kurve (leer = wie alle Kurven)" onChange={(v) => setSeries(s.key, { width: v && v > 0 ? v : undefined })} />
                </td>
                <td>
                  {Object.keys(own).length > 0 && (
                    <button className="icon" title="Diese Kurve zurücksetzen" onClick={() => upd((x) => void delete x.series![s.key])}>
                      ↺
                    </button>
                  )}
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
      {series.some((s) => s.linkKey) && <p className="small muted">Zusätzliche Größen (TOF, Umsatz …) übernehmen Farbe, Symbol, Linienstärke und Sichtbarkeit der ersten Kurve derselben Gruppe, solange sie nicht eigens geändert werden.</p>}

      <h3>Linien, Schrift, Größe, Fehlerbalken</h3>
      <div className="row" style={{ flexWrap: 'wrap' }}>
        <label className="field" title="gilt für alle Kurven; einzelne Kurven oben unter „Stärke“">
          Linienstärke Kurven
          <Num value={st.lineWidth} placeholder={String(options.series[0]?.width ?? 2.6)} onChange={(v) => upd((s) => void (s.lineWidth = v && v > 0 ? v : undefined))} />
        </label>
        <label className="field">
          Linienstärke Achsen
          <Num value={st.axisWidth} placeholder="2.2" onChange={(v) => upd((s) => void (s.axisWidth = v && v > 0 ? v : undefined))} />
        </label>
      </div>
      <div className="row" style={{ flexWrap: 'wrap', marginTop: 8 }}>
        <label className="field">
          Zahlen an den Achsen
          <Num value={st.fontTicks} placeholder="21" onChange={(v) => upd((s) => void (s.fontTicks = v))} />
        </label>
        <label className="field">
          Achsentitel
          <Num value={st.fontLabels} placeholder="25" onChange={(v) => upd((s) => void (s.fontLabels = v))} />
        </label>
        <label className="field" title="gilt für alle Abbildungen (auch unter „Publikation“ wählbar)">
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
          <Num
            value={st.height !== undefined ? +(st.height * UNIT_CM).toFixed(2) : undefined}
            placeholder={fmtCm((options.height ?? 480) * UNIT_CM)}
            onChange={(v) => upd((s) => void (s.height = v && v >= 2 ? v / UNIT_CM : undefined))}
          />
        </label>
      </div>
      <label className="check" style={{ marginTop: 8 }}>
        <input type="checkbox" checked={st.errorBars ?? true} onChange={(e) => upd((s) => void (s.errorBars = e.target.checked ? undefined : false))} /> Fehlerbalken zeigen
      </label>
      <p className="small muted">
        Schrift- und Linienstärken in Diagramm-Punkten: 1 Punkt ≈ {UNIT_PT.toFixed(2)} pt im Druck (Achsenzahlen 21 ≈ {(21 * UNIT_PT).toFixed(1)} pt, Achsentitel 25 ≈ {(25 * UNIT_PT).toFixed(1)} pt) – bei
        jeder Breite gleich. Eine breitere Abbildung bekommt mehr Diagrammfläche, die Schrift bleibt gleich groß.
      </p>
    </div>
  )
}

const fmtCm = (v: number) => (Math.round(v * 10) / 10).toFixed(1)

// Diagramme als SVG (Stil wie die bisherigen Abbildungen: kräftige Achsen, Ticks außen, Legende ohne Rahmen).
// Eine Funktion erzeugt den SVG-Text – derselbe Text wird angezeigt, exportiert und in Chemotion verwendet.
// Anpassungen des Nutzers (FigureStyle) werden hier angewendet; leere Felder = automatisch.
import type { FigureStyle, LegendPos, LineStyle, MarkerName } from '../model/types.ts'
import { SAFE_COLOR } from '../model/validate.ts'
import { setPngDpi } from '../model/png.ts'

export type Marker = MarkerName
export type { LegendPos }

export interface PlotSeries {
  /** stabiler Schlüssel für Anpassungen (z. B. „ton:Standard“, „t:30“) */
  key: string
  /** Farbe/Symbol/Sichtbarkeit von dieser Kurve übernehmen, wenn nicht eigens gesetzt (TOF ← TON) */
  linkKey?: string
  name: string
  color: string
  points: { x: number; y: number; e?: number }[]
  line?: LineStyle
  marker?: Marker
  filled?: boolean
  /** y-Achse: links, rechts oder rechts außen (dritte Größe) */
  axis?: 'left' | 'right' | 'right2'
  width?: number
  /** nicht in der Legende */
  noLegend?: boolean
}

export interface PlotOptions {
  series: PlotSeries[]
  xLabel: string
  yLabel: string
  y2Label?: string
  y3Label?: string
  /** zusätzliche Legendeneinträge (schwarz), z. B. Linienart je Größe bei TON + TOF + Umsatz */
  legendKey?: { name: string; line: LineStyle; marker: Marker; filled: boolean }[]
  legend?: LegendPos
  /** y-Achsen bei 0 beginnen */
  yZero?: boolean
  xMin?: number
  xMax?: number
  width?: number
  height?: number
}

export const LEGEND_NAMES: Record<LegendPos, string> = {
  auto: 'automatisch (im Diagramm, ohne Überlappung)',
  tl: 'oben links',
  tc: 'oben Mitte',
  tr: 'oben rechts',
  bl: 'unten links',
  br: 'unten rechts',
  below: 'unter dem Diagramm',
  free: 'frei (mit der Maus verschoben)',
  none: 'keine Legende',
}

export const PALETTE = ['#000000', '#e41a1c', '#1f3fd6', '#1a8a2a', '#c0179b', '#ff7f00', '#0b7f86', '#7a4b0f', '#6a3d9a', '#999999']
export const MARKERS: Marker[] = ['square', 'circle', 'triangle', 'diamond']

/** Blau → Rot über Violett (wie die bisherigen Spektren-Abbildungen) */
export function spectrumColor(i: number, n: number): string {
  const t = n <= 1 ? 0 : i / (n - 1)
  const a = [16, 16, 255]
  const b = [255, 26, 10]
  const c = a.map((v, k) => Math.round(v + (b[k] - v) * t))
  return `rgb(${c[0]},${c[1]},${c[2]})`
}

function niceStep(range: number, target = 5): number {
  if (!(range > 0)) return 1
  const raw = range / target
  const mag = 10 ** Math.floor(Math.log10(raw))
  const f = raw / mag
  const nice = f < 1.5 ? 1 : f < 3 ? 2 : f < 7 ? 5 : 10
  return nice * mag
}

export interface Axis {
  min: number
  max: number
  step: number
}

/** Achse aus Daten; manuelle Werte nur, wenn sinnvoll (min < max, höchstens 50 Teilstriche) */
function axisFor(vals: number[], zero: boolean, man: { min?: number; max?: number; step?: number } = {}): Axis {
  const finite = vals.filter(Number.isFinite)
  // Schleife statt Math.min(...): bei sehr langen Spektren würde der Stack überlaufen
  let lo = finite.length ? finite.reduce((a, b) => (b < a ? b : a)) : 0
  let hi = finite.length ? finite.reduce((a, b) => (b > a ? b : a)) : 1
  if (zero) lo = Math.min(0, lo)
  // kleines Rauschen unter null (z. B. Dunkelkontrolle) nicht als eigene Achsenstufe zeigen
  if (zero && lo < 0 && hi > 0 && -lo < 0.04 * hi) lo = 0
  let fMin = man.min
  let fMax = man.max
  if (fMin !== undefined && fMax !== undefined && !(fMin < fMax)) fMin = fMax = undefined
  if (fMin !== undefined) lo = fMin
  if (fMax !== undefined) hi = fMax
  if (fMin !== undefined && fMax === undefined && hi <= lo) hi = lo + 1
  if (fMax !== undefined && fMin === undefined && lo >= hi) lo = hi - 1
  if (hi - lo < 1e-12) hi = lo + 1
  let step = niceStep(hi - lo)
  if (man.step !== undefined && man.step > 0 && (hi - lo) / man.step <= 50) step = man.step
  const min = fMin !== undefined ? fMin : Math.floor(lo / step + 1e-9) * step
  const max = fMax !== undefined ? fMax : Math.ceil(hi / step - 1e-9) * step
  return { min, max, step }
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

function fmtTick(v: number, step: number): string {
  const d = Math.max(0, -Math.floor(Math.log10(step) + 1e-9))
  return (Math.abs(v) < step * 1e-6 ? 0 : v).toFixed(d)
}

function markerSvg(m: Marker, x: number, y: number, color: string, filled: boolean, size = 7): string {
  const fill = filled ? color : '#fff'
  const sw = 2.2
  switch (m) {
    case 'square':
      return `<rect x="${x - size}" y="${y - size}" width="${2 * size}" height="${2 * size}" fill="${fill}" stroke="${color}" stroke-width="${sw}"/>`
    case 'circle':
      return `<circle cx="${x}" cy="${y}" r="${size}" fill="${fill}" stroke="${color}" stroke-width="${sw}"/>`
    case 'triangle':
      return `<polygon points="${x},${y - size * 1.15} ${x + size * 1.1},${y + size * 0.85} ${x - size * 1.1},${y + size * 0.85}" fill="${fill}" stroke="${color}" stroke-width="${sw}"/>`
    case 'diamond':
      return `<polygon points="${x},${y - size * 1.25} ${x + size},${y} ${x},${y + size * 1.25} ${x - size},${y}" fill="${fill}" stroke="${color}" stroke-width="${sw}"/>`
    default:
      return ''
  }
}

let clipCounter = 0

/** Strichmuster; wächst bei dicken Linien mit, damit Punkte und Striche erkennbar bleiben */
function dash(line: LineStyle, w: number): string {
  const k = Math.max(1, w / 2.6)
  const f = (v: number) => +(v * k).toFixed(2)
  if (line === 'dot') return ` stroke-dasharray="${f(2)} ${f(4.5)}" stroke-linecap="round"`
  if (line === 'dash') return ` stroke-dasharray="${f(10)} ${f(6)}"`
  if (line === 'solid') return ' stroke-linejoin="round"'
  return ''
}

/** gültige Linienstärke oder undefined */
const validWidth = (v: number | undefined) => (v !== undefined && v > 0 && v <= 30 ? v : undefined)

/** Kurve mit angewendetem Stil */
export interface ResolvedSeries extends PlotSeries {
  line: LineStyle
  marker: Marker
  filled: boolean
  hidden: boolean
  width: number
}

/** nur harmlose Farbangaben ins SVG übernehmen */
const safeColor = (c: string | undefined) => (c && SAFE_COLOR.test(c) ? c : undefined)

export function resolveSeries(o: PlotOptions, st: FigureStyle = {}): ResolvedSeries[] {
  return o.series.map((s) => {
    const own = st.series?.[s.key] ?? {}
    const link = s.linkKey ? (st.series?.[s.linkKey] ?? {}) : {}
    return {
      ...s,
      name: own.name ?? s.name,
      color: safeColor(own.color) ?? safeColor(link.color) ?? s.color,
      marker: own.marker ?? link.marker ?? s.marker ?? 'none',
      line: own.line ?? s.line ?? 'solid',
      filled: own.filled ?? s.filled ?? true,
      hidden: own.hidden ?? link.hidden ?? false,
      width: validWidth(own.width) ?? validWidth(link.width) ?? validWidth(st.lineWidth) ?? s.width ?? 2.6,
    }
  })
}

export interface PlotResult {
  svg: string
  x: Axis
  y: Axis
  y2: Axis | null
  y3: Axis | null
  /** Diagrammfläche im SVG (für das Verschieben der Legende) */
  area: { L: number; T: number; pw: number; ph: number }
  legendPos: LegendPos
}

export function plotSvg(o: PlotOptions, st: FigureStyle = {}): string {
  return renderPlot(o, st).svg
}

// ---------- Druckgröße ----------
// Feste Umrechnung: 640 Diagramm-Einheiten = 8.5 cm (eine Spalte). Dadurch sind Schriften und Linien bei jeder
// Abbildungsbreite gleich groß im Druck (Standardschrift 21 ≈ 8 pt); eine breitere Abbildung bekommt mehr Diagrammfläche.
export const UNIT_CM = 8.5 / 640

/** Auswahl der Abbildungsbreite (gilt für alle Abbildungen) */
export const WIDTH_CHOICES = [
  { cm: 8.5, name: '8.5 cm (1 Spalte)' },
  { cm: 12, name: '12 cm' },
  { cm: 17, name: '17 cm (2 Spalten)' },
]
/** 1 Diagramm-Einheit in pt */
export const UNIT_PT = UNIT_CM / (2.54 / 72)

/** Stil für eine Druckbreite: Breite aus cm, Höhe wie eingestellt (Einheiten) */
export function printStyle(st: FigureStyle | undefined, widthCm: number): FigureStyle {
  return { ...(st ?? {}), width: widthCm / UNIT_CM }
}

/** Größe eines fertigen SVG in cm (aus der viewBox) */
export function svgSizeCm(svg: string): { w: number; h: number } {
  const m = /viewBox="0 0 ([\d.]+) ([\d.]+)"/.exec(svg)
  return m ? { w: Number(m[1]) * UNIT_CM, h: Number(m[2]) * UNIT_CM } : { w: 8.5, h: 6.375 }
}

/** SVG für den Export: in der gewählten Breite und mit Größe in cm (Word, Inkscape … fügen es dann richtig groß ein) */
export function printSvg(o: PlotOptions, st: FigureStyle | undefined, widthCm: number): string {
  const svg = renderPlot(o, printStyle(st, widthCm)).svg
  const { w, h } = svgSizeCm(svg)
  return svg.replace(/<svg[^>]*>/, (tag) => tag.replace(/ width="[^"]*"/, ` width="${+w.toFixed(3)}cm"`).replace(/ height="[^"]*"/, ` height="${+h.toFixed(3)}cm"`))
}

export function renderPlot(o: PlotOptions, st: FigureStyle = {}): PlotResult {
  const clip = `pc${++clipCounter}`
  const W = st.width ?? o.width ?? 640
  const H0 = st.height ?? o.height ?? 480
  const all = resolveSeries(o, st)
  const series = all.filter((s) => !s.hidden && s.points.length)
  const hasRight = series.some((s) => s.axis === 'right')
  const hasRight2 = series.some((s) => s.axis === 'right2')
  const tickFont = st.fontTicks ?? 21
  const labelFont = st.fontLabels ?? 25
  const lf = st.fontLegend ?? 19
  const errorBars = st.errorBars ?? true
  const font = 'Arial, Helvetica, sans-serif'
  const xLabel = st.x?.label ?? o.xLabel
  const yLabel = st.y?.label ?? o.yLabel
  const y2Label = st.y2?.label ?? o.y2Label
  const y3Label = st.y3?.label ?? o.y3Label
  const title = st.title?.trim() ?? ''

  const left = series.filter((s) => s.axis !== 'right' && s.axis !== 'right2')
  const right = series.filter((s) => s.axis === 'right')
  const right2 = series.filter((s) => s.axis === 'right2')
  const ext = (ss: ResolvedSeries[]) => ss.flatMap((s) => s.points.flatMap((p) => (errorBars ? [p.y + (p.e ?? 0), p.y - (p.e ?? 0)] : [p.y])))
  const ax = axisFor(
    series.flatMap((s) => s.points.map((p) => p.x)),
    false,
    { min: st.x?.min ?? o.xMin, max: st.x?.max ?? o.xMax, step: st.x?.step },
  )
  const ay = axisFor(ext(left), o.yZero ?? true, st.y ?? {})
  const ay2 = axisFor(ext(right), o.yZero ?? true, st.y2 ?? {})
  const ay3 = axisFor(ext(right2), o.yZero ?? true, st.y3 ?? {})
  const axisOf = (s: ResolvedSeries) => (s.axis === 'right' ? ay2 : s.axis === 'right2' ? ay3 : ay)

  // Ränder nach Schrift und Länge der Zahlen
  const tickChars = (a: Axis) => {
    let n = 1
    for (let v = a.min; v <= a.max + a.step * 1e-6; v += a.step) n = Math.max(n, fmtTick(v, a.step).length)
    return n
  }
  const L = Math.round(16 + labelFont * 1.2 + tickChars(ay) * tickFont * 0.58 + 18)
  // rechte Achsen: Breite je Achse (Zahlen + Titel); die dritte Achse sitzt außen neben der zweiten
  const block = (a: Axis) => Math.round(16 + labelFont * 1.2 + tickChars(a) * tickFont * 0.58 + 18)
  const R1 = hasRight ? block(ay2) : 0
  const R2 = hasRight2 ? block(ay3) : 0
  const R = hasRight || hasRight2 ? R1 + R2 : Math.round(Math.max(24, tickChars(ax) * tickFont * 0.3 + 8))
  const T = title ? Math.round(labelFont * 1.25 + 22) : 18
  const B = Math.round(tickFont * 1.6 + labelFont * 1.3 + 22)
  const pw = W - L - R
  const ph = H0 - T - B
  const sx = (x: number) => L + ((x - ax.min) / (ax.max - ax.min)) * pw
  const sy = (y: number, a: Axis) => T + ph - ((y - a.min) / (a.max - a.min)) * ph

  // ---- Legende: Größe und Platz ----
  const keyEntries: ResolvedSeries[] = (o.legendKey ?? []).map((k, i) => ({ key: `__key${i}`, name: k.name, color: '#000', points: [], line: k.line, marker: k.marker, filled: k.filled, hidden: false, width: validWidth(st.lineWidth) ?? 2.6 }))
  const leg = [...series.filter((s) => !s.noLegend), ...keyEntries]
  const lh = lf * 1.45
  const sample = 44
  const lw = leg.length ? sample + 14 + Math.max(...leg.map((s) => s.name.length)) * lf * 0.56 : 0
  const lhTot = leg.length * lh
  type Corner = 'tl' | 'tc' | 'tr' | 'bl' | 'br'
  const corner = (p: Corner) => ({
    x0: p === 'tl' || p === 'bl' ? L + 22 : p === 'tc' ? L + (pw - lw) / 2 : L + pw - lw - 12,
    y0: p.startsWith('t') ? T + 10 : T + ph - lhTot - 10,
  })
  // belegte Punkte (Messpunkte mit Symbolgröße, Fehlerbalken, Linien dazwischen)
  const occupied = () => {
    const pix: [number, number][] = []
    for (const s of series) {
      const a = axisOf(s)
      const pts = s.points.filter((p) => Number.isFinite(p.y) && Number.isFinite(p.x))
      pts.forEach((p, i) => {
        const X = sx(p.x)
        const Y = sy(p.y, a)
        for (const [dx, dy] of [[0, 0], [-9, -9], [9, -9], [-9, 9], [9, 9]]) pix.push([X + dx, Y + dy])
        if (errorBars && p.e) for (let k = -4; k <= 4; k++) pix.push([X, sy(p.y + (p.e * k) / 4, a)])
        if (i && s.line !== 'none') {
          const X0 = sx(pts[i - 1].x)
          const Y0 = sy(pts[i - 1].y, a)
          const n = Math.max(2, Math.ceil(Math.hypot(X - X0, Y - Y0) / 6))
          for (let k = 1; k < n; k++) pix.push([X0 + ((X - X0) * k) / n, Y0 + ((Y - Y0) * k) / n])
        }
      })
    }
    return pix
  }
  const hits = (p: Corner, pix: [number, number][]) => {
    const { x0, y0 } = corner(p)
    return pix.filter(([x, y]) => x > x0 - 8 && x < x0 + lw + 8 && y > y0 - 6 && y < y0 + lhTot + 6).length
  }
  let pos: LegendPos = leg.length ? (st.legend ?? o.legend ?? 'auto') : 'none'
  if (pos === 'free' && (st.legendX === undefined || st.legendY === undefined)) pos = 'auto'
  if (pos === 'auto') {
    pos = 'below'
    if (lw < pw - 30 && lhTot < ph - 20) {
      const order: Corner[] = ['tl', 'tr', 'tc', 'br', 'bl']
      const free = (pix: [number, number][]) => order.find((p) => hits(p, pix) === 0)
      let found = free(occupied())
      // kein Platz: oben Luft schaffen (y-Achsen um 1–3 Teilstriche verlängern), wenn nicht von Hand festgelegt
      const yFixed = st.y?.max !== undefined
      const y2Fixed = st.y2?.max !== undefined
      const y3Fixed = st.y3?.max !== undefined
      for (let k = 1; !found && k <= 3 && !yFixed && (!hasRight || !y2Fixed) && (!hasRight2 || !y3Fixed); k++) {
        ay.max += ay.step
        if (hasRight) ay2.max += ay2.step
        if (hasRight2) ay3.max += ay3.step
        const pix = occupied()
        found = (['tl', 'tr', 'tc'] as Corner[]).find((p) => hits(p, pix) === 0)
        if (!found && k === 3) {
          ay.max -= 3 * ay.step
          if (hasRight) ay2.max -= 3 * ay2.step
          if (hasRight2) ay3.max -= 3 * ay3.step
        }
      }
      if (found) pos = found
    }
  }
  const H = pos === 'below' ? H0 + lhTot + 12 : H0

  const out: string[] = []
  out.push(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" font-family="${font}">`)
  out.push(`<rect width="${W}" height="${H}" fill="#fff"/>`)
  out.push(`<defs><clipPath id="${clip}"><rect x="${L}" y="${T - 4}" width="${pw}" height="${ph + 8}"/></clipPath></defs>`)
  if (title) out.push(`<text x="${L + pw / 2}" y="${labelFont + 6}" text-anchor="middle" font-size="${labelFont}" font-weight="bold" fill="#000">${esc(title)}</text>`)

  // Achsen
  const axisColor = '#1d1d1f'
  const aw = validWidth(st.axisWidth) ?? 2.2
  out.push(`<g stroke="${axisColor}" stroke-width="${aw}" fill="none" stroke-linecap="square">`)
  out.push(`<line x1="${L}" y1="${T + ph}" x2="${L + pw}" y2="${T + ph}"/>`)
  out.push(`<line x1="${L}" y1="${T}" x2="${L}" y2="${T + ph}"/>`)
  if (hasRight) out.push(`<line x1="${L + pw}" y1="${T}" x2="${L + pw}" y2="${T + ph}"/>`)
  const X3 = L + pw + R1 // Lage der dritten Achse
  if (hasRight2) out.push(`<line x1="${X3}" y1="${T}" x2="${X3}" y2="${T + ph}"/>`)
  out.push('</g>')

  const ticks = (a: Axis) => {
    const res: { v: number; major: boolean }[] = []
    const n = Math.min(60, Math.floor((a.max - a.min) / a.step + 1e-9))
    for (let i = 0; i <= n; i++) {
      res.push({ v: a.min + i * a.step, major: true })
      if (a.min + (i + 0.5) * a.step <= a.max + 1e-9) res.push({ v: a.min + (i + 0.5) * a.step, major: false })
    }
    return res
  }
  out.push(`<g stroke="${axisColor}" stroke-width="${+((aw * 1.8) / 2.2).toFixed(2)}">`)
  for (const t of ticks(ax)) {
    const x = sx(t.v)
    out.push(`<line x1="${x}" y1="${T + ph}" x2="${x}" y2="${T + ph + (t.major ? 9 : 5)}"/>`)
  }
  for (const t of ticks(ay)) {
    const y = sy(t.v, ay)
    out.push(`<line x1="${L}" y1="${y}" x2="${L - (t.major ? 9 : 5)}" y2="${y}"/>`)
  }
  if (hasRight)
    for (const t of ticks(ay2)) {
      const y = sy(t.v, ay2)
      out.push(`<line x1="${L + pw}" y1="${y}" x2="${L + pw + (t.major ? 9 : 5)}" y2="${y}"/>`)
    }
  if (hasRight2)
    for (const t of ticks(ay3)) {
      const y = sy(t.v, ay3)
      out.push(`<line x1="${X3}" y1="${y}" x2="${X3 + (t.major ? 9 : 5)}" y2="${y}"/>`)
    }
  out.push('</g>')
  out.push(`<g fill="${axisColor}" font-size="${tickFont}">`)
  for (const t of ticks(ax).filter((t) => t.major)) out.push(`<text x="${sx(t.v)}" y="${T + ph + 12 + tickFont}" text-anchor="middle">${fmtTick(t.v, ax.step)}</text>`)
  for (const t of ticks(ay).filter((t) => t.major)) out.push(`<text x="${L - 14}" y="${sy(t.v, ay) + tickFont * 0.35}" text-anchor="end">${fmtTick(t.v, ay.step)}</text>`)
  if (hasRight) for (const t of ticks(ay2).filter((t) => t.major)) out.push(`<text x="${L + pw + 14}" y="${sy(t.v, ay2) + tickFont * 0.35}" text-anchor="start">${fmtTick(t.v, ay2.step)}</text>`)
  if (hasRight2) for (const t of ticks(ay3).filter((t) => t.major)) out.push(`<text x="${X3 + 14}" y="${sy(t.v, ay3) + tickFont * 0.35}" text-anchor="start">${fmtTick(t.v, ay3.step)}</text>`)
  out.push('</g>')
  out.push(`<text x="${L + pw / 2}" y="${H0 - 12}" text-anchor="middle" font-size="${labelFont}" fill="#000">${esc(xLabel)}</text>`)
  out.push(`<text transform="translate(${labelFont + 4},${T + ph / 2}) rotate(-90)" text-anchor="middle" font-size="${labelFont}" fill="#000">${esc(yLabel)}</text>`)
  if (hasRight && y2Label) out.push(`<text transform="translate(${L + pw + R1 - 10},${T + ph / 2}) rotate(-90)" text-anchor="middle" font-size="${labelFont}" fill="#000">${esc(y2Label)}</text>`)
  if (hasRight2 && y3Label) out.push(`<text transform="translate(${X3 + R2 - 10},${T + ph / 2}) rotate(-90)" text-anchor="middle" font-size="${labelFont}" fill="#000">${esc(y3Label)}</text>`)

  // Daten
  out.push(`<g clip-path="url(#${clip})">`)
  for (const s of series) {
    const a = axisOf(s)
    const pts = s.points.filter((p) => Number.isFinite(p.y) && Number.isFinite(p.x))
    const w = s.width
    if (s.line !== 'none' && pts.length > 1) {
      const d = pts.map((p, i) => `${i ? 'L' : 'M'}${sx(p.x).toFixed(2)},${sy(p.y, a).toFixed(2)}`).join('')
      out.push(`<path d="${d}" fill="none" stroke="${s.color}" stroke-width="${w}"${dash(s.line, w)}/>`)
    }
    if (errorBars)
      for (const p of pts) {
        if (p.e && p.e > 0) {
          const x = sx(p.x)
          const y1 = sy(p.y - p.e, a)
          const y2 = sy(p.y + p.e, a)
          out.push(`<g stroke="${s.color}" stroke-width="1.8"><line x1="${x}" y1="${y1}" x2="${x}" y2="${y2}"/><line x1="${x - 8}" y1="${y1}" x2="${x + 8}" y2="${y1}"/><line x1="${x - 8}" y1="${y2}" x2="${x + 8}" y2="${y2}"/></g>`)
        }
      }
    if (s.marker !== 'none') for (const p of pts) out.push(markerSvg(s.marker, sx(p.x), sy(p.y, a), s.color, s.filled))
  }
  out.push('</g>')

  // Legende (eigene Gruppe, damit sie sich in der Vorschau verschieben lässt)
  if (pos !== 'none' && leg.length) {
    const { x0, y0 } =
      pos === 'below' ? { x0: L, y0: H0 + 2 } : pos === 'free' ? { x0: L + st.legendX! * pw, y0: T + st.legendY! * ph } : corner(pos as Corner)
    out.push(`<g class="pm-legend">`)
    out.push(`<rect x="${x0 - 6}" y="${y0 - 2}" width="${lw + 12}" height="${lhTot + 4}" fill="#ffffff" fill-opacity="0"/>`)
    leg.forEach((s, i) => {
      const y = y0 + i * lh + lh / 2
      if (s.line !== 'none') out.push(`<line x1="${x0}" y1="${y}" x2="${x0 + sample}" y2="${y}" stroke="${s.color}" stroke-width="${s.width}"${dash(s.line, s.width)}/>`)
      if (s.marker !== 'none') out.push(markerSvg(s.marker, x0 + sample / 2, y, s.color, s.filled, 6))
      out.push(`<text x="${x0 + sample + 12}" y="${y + lf * 0.36}" font-size="${lf}" fill="#000">${esc(s.name)}</text>`)
    })
    out.push('</g>')
  }
  out.push('</svg>')
  return { svg: out.join(''), x: ax, y: ay, y2: hasRight ? ay2 : null, y3: hasRight2 ? ay3 : null, area: { L, T, pw, ph }, legendPos: pos }
}

/** SVG-Text → PNG (Breite in cm bei dpi) */
export async function svgToPng(svg: string, widthCm: number, dpi = 600): Promise<Blob> {
  const m = /viewBox="0 0 (\d+(?:\.\d+)?) (\d+(?:\.\d+)?)"/.exec(svg)
  const w = m ? Number(m[1]) : 640
  const h = m ? Number(m[2]) : 480
  const px = Math.round((widthCm / 2.54) * dpi)
  const scale = px / w
  const img = new Image()
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }))
  await new Promise<void>((res, rej) => {
    img.onload = () => res()
    img.onerror = () => rej(new Error('SVG konnte nicht gezeichnet werden'))
    img.src = url
  })
  const canvas = document.createElement('canvas')
  canvas.width = px
  canvas.height = Math.round(h * scale)
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
  URL.revokeObjectURL(url)
  const blob = await new Promise<Blob>((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error('PNG fehlgeschlagen'))), 'image/png'))
  // dpi in die Datei schreiben, damit Word & Co. das Bild in der richtigen Größe einfügen
  return new Blob([setPngDpi(new Uint8Array(await blob.arrayBuffer()), dpi) as Uint8Array<ArrayBuffer>], { type: 'image/png' })
}

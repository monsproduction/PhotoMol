// CV-Abbildungen als SVG im Stil der Origin-Vorlagen: nur x-Achse unten (mit Zwischenstrichen), Strom als Maßstabsbalken
// (oder wahlweise y-Achse), gepunktete E½-Linien mit Wert, Pfeil für die Scanrichtung, Kurven übereinander oder gestapelt.
// Derselbe SVG-Text wird angezeigt und exportiert (Größe in cm wie bei den anderen Abbildungen, UNIT_CM).
import type { AnyExperiment, CvExperiment, CvFigure, CvTrace } from '../model/types.ts'
import { isCv } from '../model/types.ts'
import { CURRENT_FACTOR, fcOf, fmtNum } from '../model/cv.ts'
import { fullName } from '../model/util.ts'
import { SAFE_COLOR } from '../model/validate.ts'
import { UNIT_CM } from './plot.ts'

/** Farben der Zyklen wie in den Vorlagen: rot, schwarz, blau, dann weitere */
export const CV_PALETTE = ['#ff0000', '#000000', '#0000ff', '#008000', '#a020f0', '#ff8000', '#00a0a0', '#8b4513', '#808000', '#ff1493']

export interface ResolvedTrace {
  key: string
  name: string
  color: string
  width: number
  hidden: boolean
  /** Potential (gegen Fc/Fc⁺, falls vorhanden) / V */
  E: number[]
  /** Strom / A (Vorzeichen wie gemessen) */
  I: number[]
  /** Experiment hat keinen Fc-Bezug → Potential wie gemessen */
  noFc: boolean
  missing: boolean
}

export const traceKey = (t: Pick<CvTrace, 'expId' | 'measId' | 'scan'>) => `${t.expId ?? ''}|${t.measId}|${t.scan}`

/** Standardname einer Kurve: „2. Scan“ (bei nur einem Scan der Name der Messung), bei mehreren Messungen „ox – 2. Scan“, aus anderem Experiment mit dessen Namen */
export function defaultTraceName(fig: CvFigure, t: CvTrace, own: CvExperiment, all: AnyExperiment[]): string {
  const exp = t.expId ? all.find((e) => e.id === t.expId) : own
  const m = exp && isCv(exp) ? exp.measurements.find((x) => x.id === t.measId) : undefined
  const multiMeas = new Set(fig.traces.map((x) => `${x.expId ?? ''}|${x.measId}`)).size > 1
  const scan = `${t.scan}. Scan`
  if (!m) return scan
  if (t.expId && exp) return `${fullName(exp)} ${m.label}`
  // nur ein Scan in der Messung (z. B. DPV): Name der Messung
  if (m.scans.length === 1) return m.label
  return multiMeas ? `${m.label} – ${scan}` : scan
}

export function resolveTraces(fig: CvFigure, own: CvExperiment, all: AnyExperiment[]): ResolvedTrace[] {
  const visible = fig.traces.filter((t) => !t.hidden).length
  let colorIdx = 0
  return fig.traces.map((t) => {
    const exp = t.expId ? all.find((e) => e.id === t.expId) : own
    const cv = exp && isCv(exp) ? exp : undefined
    const sc = cv?.measurements.find((m) => m.id === t.measId)?.scans.find((s) => s.no === t.scan)
    const fc = cv ? fcOf(cv) : null
    const ref = fc?.half ?? 0
    const auto = visible === 1 ? '#000000' : CV_PALETTE[colorIdx % CV_PALETTE.length]
    if (!t.hidden) colorIdx++
    return {
      key: traceKey(t),
      name: t.name ?? defaultTraceName(fig, t, own, all),
      color: t.color && SAFE_COLOR.test(t.color) ? t.color : auto,
      width: t.width ?? fig.lineWidth ?? 2,
      hidden: !!t.hidden,
      E: sc ? sc.E.map((e) => e - ref) : [],
      I: sc ? sc.I : [],
      noFc: !fc,
      missing: !sc,
    }
  })
}

export interface CvPlotResult {
  svg: string
  area: { L: number; T: number; pw: number; ph: number }
  x: { min: number; max: number; step: number }
  /** automatischer Maßstab (in fig.unit) – für den Platzhalter im Editor */
  autoScale: number
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

/** Achsentitel mit kursivem „vs.“ und hochgestelltem „+“ in „Fc/Fc⁺“ bzw. „Fc+“ */
export function richLabel(text: string): string {
  return esc(text)
    .replace(/\bvs\./g, '<tspan font-style="italic">vs.</tspan>')
    .replace(/Fc(?:⁺|\^\+|\+)/g, 'Fc<tspan baseline-shift="super" font-size="70%">+</tspan>')
}

function niceStep(range: number, target = 6): number {
  if (!(range > 0)) return 1
  const raw = range / target
  const mag = 10 ** Math.floor(Math.log10(raw))
  const f = raw / mag
  return (f < 1.5 ? 1 : f < 3 ? 2 : f < 7 ? 5 : 10) * mag
}

/** runder Wert für den Maßstabsbalken: 1, 2, 5 · 10^k, höchstens `max` */
export function niceBar(max: number): number {
  if (!(max > 0)) return 1
  const mag = 10 ** Math.floor(Math.log10(max))
  for (const f of [5, 2, 1]) if (f * mag <= max) return f * mag
  return mag
}

const digitsFor = (step: number) => Math.max(0, -Math.floor(Math.log10(step) + 1e-9))
/** Zahl für Maßstab: ohne überflüssige Nullen, z. B. 9,6 oder 50 */
const fmtBar = (v: number, comma: boolean) => {
  const s = String(Number(v.toPrecision(3)))
  return (comma ? s.replace('.', ',') : s).replace(/^-/, '−')
}

export function renderCvPlot(fig: CvFigure, traces: ResolvedTrace[], widthCm: number, defaultXLabel: string): CvPlotResult {
  const W = widthCm / UNIT_CM
  const H = fig.height ?? 480
  const vis = traces.filter((t) => !t.hidden && t.E.length > 1)
  const tickFont = fig.fontTicks ?? 21
  const labelFont = fig.fontLabels ?? 25
  const lf = fig.fontLegend ?? 21
  const aw = fig.axisWidth ?? 2
  const comma = fig.decimalComma
  const uf = CURRENT_FACTOR[fig.unit]
  const sign = fig.invert ? -1 : 1
  const font = 'Arial, Helvetica, sans-serif'
  const xLabel = fig.xLabel?.trim() || defaultXLabel

  // x-Bereich
  let lo = Infinity
  let hi = -Infinity
  for (const t of vis)
    for (const e of t.E) {
      if (e < lo) lo = e
      if (e > hi) hi = e
    }
  if (!Number.isFinite(lo)) {
    lo = -1
    hi = 1
  }
  let xMin = fig.xMin
  let xMax = fig.xMax
  if (xMin !== undefined && xMax !== undefined && !(xMin < xMax)) xMin = xMax = undefined
  const step = fig.xStep && fig.xStep > 0 && ((xMax ?? hi) - (xMin ?? lo)) / fig.xStep <= 60 ? fig.xStep : niceStep((xMax ?? hi) - (xMin ?? lo))
  const ax = {
    min: xMin ?? Math.floor(lo / step + 1e-9) * step,
    max: xMax ?? Math.ceil(hi / step - 1e-9) * step,
    step,
  }
  if (ax.max - ax.min < 1e-9) ax.max = ax.min + step

  // Strombereiche (in Anzeigeeinheit, mit Vorzeichen)
  const yr = (t: ResolvedTrace) => {
    let a = Infinity
    let b = -Infinity
    for (let i = 0; i < t.E.length; i++) {
      if (t.E[i] < ax.min || t.E[i] > ax.max) continue
      const v = sign * t.I[i] * uf
      if (v < a) a = v
      if (v > b) b = v
    }
    return Number.isFinite(a) ? { a, b } : { a: -1, b: 1 }
  }
  const ranges = vis.map(yr)
  const stacked = fig.layout === 'stacked' && vis.length > 1
  const allR = ranges.length ? { a: Math.min(...ranges.map((r) => r.a)), b: Math.max(...ranges.map((r) => r.b)) } : { a: -1, b: 1 }
  const span = (r: { a: number; b: number }) => Math.max(r.b - r.a, 1e-12)
  const autoScale = niceBar(0.4 * (stacked && !fig.ownScale ? Math.max(...ranges.map(span)) : span(allR)))

  // Ränder
  const tickChars = (() => {
    let n = 1
    const d = digitsFor(ax.step)
    for (let v = ax.min; v <= ax.max + ax.step * 1e-6; v += ax.step) n = Math.max(n, fmtNum(v, d).length)
    return n
  })()
  const barLabel = (v: number) => `${fmtBar(v, comma)} ${fig.unit}`
  const barW = (v: number) => barLabel(v).length * tickFont * 0.56 + 26
  const scaleVals = stacked && fig.ownScale ? ranges.map((r) => fig.scaleBar ?? niceBar(0.4 * span(r))) : [fig.scaleBar ?? autoScale]
  const maxBarW = Math.max(...scaleVals.map(barW))
  const axisMode = fig.yMode === 'axis'
  const yAxisW = axisMode ? Math.round(16 + labelFont * 1.2 + 6 * tickFont * 0.58 + 18) : 0
  const L = axisMode ? yAxisW : fig.scaleBarPos === 'left' ? Math.round(maxBarW + 14) : Math.round(Math.max(20, tickChars * tickFont * 0.3 + 8))
  const R = !axisMode && fig.scaleBarPos === 'right' ? Math.round(maxBarW + 14) : Math.round(Math.max(20, tickChars * tickFont * 0.3 + 8))
  const B = Math.round(tickFont * 1.6 + labelFont * 1.4 + 22)
  const pw = W - L - R
  const sx = (x: number) => L + ((x - ax.min) / (ax.max - ax.min)) * pw

  // Beschriftungen der E½-/Peak-Linien: dürfen sich nie überlagern → bei Bedarf in weitere Zeilen nach oben
  const mf = tickFont * 1.05
  const rowH = Math.round(mf * 1.25)
  const marks = layoutMarkers(
    fig.markers.filter((m) => m.E >= ax.min && m.E <= ax.max).map((m) => ({ x: sx(m.E), key: markerKey(m.E), text: m.text?.trim() || fmtNum(m.E, 2, comma) })),
    mf,
  )
  const rows = marks.reduce((n, m) => Math.max(n, m.row + 1), 0)
  const T = rows ? Math.round(tickFont * 1.5 + 12 + (rows - 1) * rowH) : 16
  const ph = H - T - B

  // Bänder: übereinander (ein Band) oder gestapelt (ein Band je Kurve, erste Kurve oben)
  const nb = stacked ? vis.length : 1
  const gap = stacked ? 0.06 * ph : 0
  const bandH = (ph - gap * (nb - 1)) / nb
  const pad = 0.06
  const bands = Array.from({ length: nb }, (_, k) => {
    const r = stacked ? ranges[k] : allR
    const common = stacked && !fig.ownScale ? Math.max(...ranges.map(span)) : span(r)
    const mid = (r.a + r.b) / 2
    const half = (common * (1 + 2 * pad)) / 2
    const top = T + k * (bandH + gap)
    return { top, h: bandH, a: mid - half, b: mid + half }
  })
  const bandOf = (i: number) => bands[stacked ? i : 0]
  const sy = (v: number, i: number) => {
    const b = bandOf(i)
    return b.top + b.h - ((v - b.a) / (b.b - b.a)) * b.h
  }

  const out: string[] = []
  /** von Hand verschiebbares Element (Vorschau: ziehen; Doppelklick = zurück) */
  const drag = (key: string, inner: string) => {
    const o = fig.offsets?.[key]
    const tr = o && (o.dx || o.dy) ? ` transform="translate(${+o.dx.toFixed(2)},${+o.dy.toFixed(2)})"` : ''
    return `<g class="pm-drag" data-key="${key}"${tr}>${inner}</g>`
  }
  const clip = `cvc${Math.random().toString(36).slice(2, 8)}`
  out.push(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${+W.toFixed(2)} ${H}" width="${+W.toFixed(2)}" height="${H}" font-family="${font}">`)
  out.push(`<rect width="${+W.toFixed(2)}" height="${H}" fill="#fff"/>`)
  out.push(`<defs><clipPath id="${clip}"><rect x="${L}" y="${T - 6}" width="${pw}" height="${ph + 12}"/></clipPath></defs>`)

  // x-Achse unten mit Haupt- und Zwischenstrichen
  const axisColor = '#000'
  const y0 = T + ph + 10
  out.push(`<g stroke="${axisColor}" stroke-width="${aw}" fill="none" stroke-linecap="square"><line x1="${L}" y1="${y0}" x2="${L + pw}" y2="${y0}"/></g>`)
  out.push(`<g stroke="${axisColor}" stroke-width="${aw}">`)
  const nT = Math.min(120, Math.round((ax.max - ax.min) / ax.step))
  for (let k = 0; k <= nT; k++) {
    const v = ax.min + k * ax.step
    out.push(`<line x1="${sx(v).toFixed(2)}" y1="${y0}" x2="${sx(v).toFixed(2)}" y2="${y0 + 10}"/>`)
    const mv = v + ax.step / 2
    if (mv < ax.max - 1e-9) out.push(`<line x1="${sx(mv).toFixed(2)}" y1="${y0}" x2="${sx(mv).toFixed(2)}" y2="${y0 + 6}"/>`)
  }
  out.push('</g>')
  out.push(`<g fill="${axisColor}" font-size="${tickFont}" text-anchor="middle">`)
  for (let k = 0; k <= nT; k++) {
    const v = ax.min + k * ax.step
    out.push(`<text x="${sx(v).toFixed(2)}" y="${y0 + 14 + tickFont}">${fmtNum(v, digitsFor(ax.step), comma)}</text>`)
  }
  out.push('</g>')
  out.push(drag('xlabel', `<text x="${L + pw / 2}" y="${H - 14}" text-anchor="middle" font-size="${labelFont}" fill="#000">${richLabel(xLabel)}</text>`))

  // Strom: y-Achse oder Maßstabsbalken
  if (axisMode) {
    const b = bands[0]
    const ys = niceStep(b.b - b.a, 5)
    const d = digitsFor(ys)
    out.push(`<g stroke="${axisColor}" stroke-width="${aw}"><line x1="${L - 10}" y1="${T}" x2="${L - 10}" y2="${T + ph}"/>`)
    const ticks: number[] = []
    for (let v = Math.ceil(b.a / ys) * ys; v <= b.b + 1e-9; v += ys) ticks.push(v)
    for (const v of ticks) out.push(`<line x1="${L - 10}" y1="${sy(v, 0).toFixed(2)}" x2="${L - 19}" y2="${sy(v, 0).toFixed(2)}"/>`)
    out.push('</g>')
    out.push(`<g fill="#000" font-size="${tickFont}" text-anchor="end">`)
    for (const v of ticks) out.push(`<text x="${L - 24}" y="${(sy(v, 0) + tickFont * 0.35).toFixed(2)}">${fmtNum(v, d, comma)}</text>`)
    out.push('</g>')
    out.push(drag('ylabel', `<text transform="translate(${labelFont + 2},${T + ph / 2}) rotate(-90)" text-anchor="middle" font-size="${labelFont}" fill="#000">${richLabel(`Current / ${fig.unit}`)}</text>`))
  } else {
    const bars = stacked && fig.ownScale ? bands.map((b, k) => ({ b, v: scaleVals[k] })) : stacked ? bands.map((b) => ({ b, v: scaleVals[0] })) : [{ b: bands[0], v: scaleVals[0] }]
    bars.forEach(({ b, v }, k) => {
      const len = (v / (b.b - b.a)) * b.h
      const cy = b.top + b.h / 2
      const x = fig.scaleBarPos === 'left' ? L - 12 : L + pw + R - 14
      const y1 = cy - len / 2
      const y2 = cy + len / 2
      out.push(
        drag(
          `bar${k}`,
          `<g stroke="#000" stroke-width="${aw * 0.8}"><line x1="${x}" y1="${y1.toFixed(2)}" x2="${x}" y2="${y2.toFixed(2)}"/><line x1="${x - 7}" y1="${y1.toFixed(2)}" x2="${x + 7}" y2="${y1.toFixed(2)}"/><line x1="${x - 7}" y1="${y2.toFixed(2)}" x2="${x + 7}" y2="${y2.toFixed(2)}"/></g>` +
            `<text x="${x - 12}" y="${(cy + tickFont * 0.35).toFixed(2)}" text-anchor="end" font-size="${tickFont}" fill="#000">${esc(barLabel(v))}</text>`,
        ),
      )
    })
  }

  // E½-Linien
  for (const m of marks) {
    const top = T - m.row * rowH // Linie reicht bis zu ihrer Beschriftung
    out.push(`<line x1="${m.x.toFixed(2)}" y1="${top}" x2="${m.x.toFixed(2)}" y2="${T + ph}" stroke="#000" stroke-width="${aw * 0.75}" stroke-dasharray="${aw * 0.8} ${aw * 2.6}" stroke-linecap="round"/>`)
    out.push(drag(m.key, `<text x="${(m.right ? m.x + 6 : m.x - 6).toFixed(2)}" y="${top - 6}" text-anchor="${m.right ? 'start' : 'end'}" font-size="${mf}" fill="#000">${esc(m.text)}</text>`))
  }

  // Kurven
  out.push(`<g clip-path="url(#${clip})" fill="none" stroke-linejoin="round">`)
  vis.forEach((t, i) => {
    const d: string[] = []
    let pen = false
    for (let k = 0; k < t.E.length; k++) {
      const v = sign * t.I[k] * uf
      if (!Number.isFinite(v)) {
        pen = false
        continue
      }
      d.push(`${pen ? 'L' : 'M'}${sx(t.E[k]).toFixed(1)},${sy(v, i).toFixed(1)}`)
      pen = true
    }
    out.push(`<path d="${d.join('')}" stroke="${t.color}" stroke-width="${t.width}"/>`)
  })
  out.push('</g>')

  // Pfeil für die Scanrichtung (erste Kurve, am Startpunkt, unterhalb)
  if (fig.arrow && vis.length) {
    const t = vis[0]
    let k = 1
    while (k < t.E.length && t.E[k] === t.E[0]) k++
    const dir = Math.sign((t.E[k] ?? t.E[0]) - t.E[0]) || -1
    const x0 = sx(t.E[0])
    const yS = sy(sign * t.I[0] * uf, 0)
    const y = Math.min(T + (stacked ? bandH : ph) - 6, yS + 32)
    const len = 60
    const x1 = x0 + dir * len
    out.push(drag('arrow', `<g stroke="#000" stroke-width="${aw * 0.75}" fill="#000"><line x1="${x0.toFixed(2)}" y1="${y.toFixed(2)}" x2="${(x1 - dir * 12).toFixed(2)}" y2="${y.toFixed(2)}"/><polygon stroke="none" points="${x1.toFixed(2)},${y.toFixed(2)} ${(x1 - dir * 18).toFixed(2)},${(y - 6).toFixed(2)} ${(x1 - dir * 18).toFixed(2)},${(y + 6).toFixed(2)}"/></g>`))
  }

  // Legende
  const named = vis.filter((t) => t.name.trim())
  if (fig.legend !== 'none' && named.length) {
    const lh = lf * 1.45
    const sample = 56
    const lw = sample + 12 + Math.max(...named.map((t) => t.name.length)) * lf * 0.56
    const entry = (t: ResolvedTrace, x0: number, y: number) =>
      `<line x1="${x0.toFixed(2)}" y1="${y.toFixed(2)}" x2="${(x0 + sample).toFixed(2)}" y2="${y.toFixed(2)}" stroke="${t.color}" stroke-width="${t.width}"/><text x="${(x0 + sample + 12).toFixed(2)}" y="${(y + lf * 0.36).toFixed(2)}" font-size="${lf}" fill="#000">${esc(t.name)}</text>`
    out.push('<g class="pm-legend">')
    if (stacked && fig.legend !== 'free') {
      // gestapelt: Name je Band oben links (wie in der Vorlage)
      vis.forEach((t, i) => {
        if (!t.name.trim()) return
        out.push(entry(t, L + 12, bands[i].top + lh / 2))
      })
    } else {
      const H0 = named.length * lh
      const pos = fig.legend === 'free' && fig.legendX !== undefined && fig.legendY !== undefined ? { x: L + fig.legendX * pw, y: T + fig.legendY * ph } : null
      const x0 = pos ? pos.x : fig.legend === 'tl' || fig.legend === 'bl' ? L + 12 : fig.legend === 'tr' || fig.legend === 'br' ? L + pw - lw - 8 : L + (pw - lw) / 2
      const yTop = pos ? pos.y : fig.legend.startsWith('b') ? T + ph - H0 - 6 : T + 4
      out.push(`<rect x="${(x0 - 6).toFixed(2)}" y="${(yTop - 2).toFixed(2)}" width="${(lw + 12).toFixed(2)}" height="${(H0 + 4).toFixed(2)}" fill="#fff" fill-opacity="0"/>`)
      named.forEach((t, i) => out.push(entry(t, x0, yTop + i * lh + lh / 2)))
    }
    out.push('</g>')
  }
  out.push('</svg>')
  return { svg: out.join(''), area: { L, T, pw, ph }, x: ax, autoScale }
}

/** Schlüssel einer Linienbeschriftung in `offsets` (am Potential, damit Löschen anderer Linien nichts verschiebt) */
export const markerKey = (E: number) => `m:${E.toFixed(4)}`

/** Standard-Beschriftung der x-Achse */
export const cvXLabel = (anyFc: boolean) => (anyFc ? 'Potential vs. Fc/Fc⁺ / V' : 'Potential / V')

/** Ordnet Linienbeschriftungen kollisionsfrei an. Standard: links neben der Linie (Zeile 0, direkt über dem Plot).
 *  Stößt eine Beschriftung an eine andere oder an eine Linie, die höher hinaufreicht, kommt sie eine Zeile höher.
 *  Breite geschätzt (Arial/Helvetica ≈ 0,58 em je Zeichen). */
export function layoutMarkers<M extends { x: number; text: string }>(items: M[], fontSize: number) {
  const gap = fontSize * 0.4
  const placed: (M & { row: number; right: boolean; a: number; b: number })[] = []
  for (const it of [...items].sort((p, q) => p.x - q.x)) {
    const w = it.text.length * fontSize * 0.58
    const right = it.x - 6 - w < 0 // ganz links: rechts neben die Linie
    const a = right ? it.x + 6 : it.x - 6 - w
    const b = right ? it.x + 6 + w : it.x - 6
    let row = 0
    for (;; row++) {
      const hitsLabel = placed.some((p) => p.row === row && a < p.b + gap && p.a < b + gap)
      const hitsLine = placed.some((p) => p.row > row && p.x > a - gap && p.x < b + gap)
      if (!hitsLabel && !hitsLine) break
    }
    placed.push({ ...it, row, right, a, b })
  }
  return placed
}

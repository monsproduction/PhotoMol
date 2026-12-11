// Abbildungen eines Experiments (für Auswertung, Publikation, Chemotion und Vergleich).
// Jede Kurve hat einen stabilen Schlüssel, damit Anpassungen (Farbe, Legendentext …) erhalten bleiben.
import type { CuvetteEval, GroupEval } from '../model/evaluate.ts'
import type { Comparison, Experiment, FigureStyle, LineStyle, Quantity } from '../model/types.ts'
import { updateExp } from '../store.ts'
import { MARKERS, PALETTE, spectrumColor, type PlotOptions, type PlotSeries } from './plot.ts'

export function spectraFigure(ev: CuvetteEval, xMin?: number, xMax?: number): PlotOptions {
  const n = ev.spectra.length
  const series: PlotSeries[] = ev.spectra.map((sp, i) => ({
    key: `t:${sp.time}`,
    name: `${sp.time} min`,
    color: spectrumColor(i, n),
    points: sp.x.map((x, k) => ({ x, y: sp.y[k] })).filter((p) => (xMin === undefined || p.x >= xMin) && (xMax === undefined || p.x <= xMax)),
    line: 'solid',
    marker: 'none',
    width: 3,
  }))
  // Legende wie bisher: längste Zeit oben
  return { series: [...series].reverse(), xLabel: 'Wavelength / nm', yLabel: 'Intensity', legend: 'auto', yZero: true }
}

export interface GroupSeriesInput {
  name: string
  group: GroupEval
  /** Schlüssel für Anpassungen; Standard: Gruppenschlüssel */
  key?: string
}

/** Gruppen eines Experiments als Kurven – überall gleich benannt (Auswertung, Publikation, Chemotion) */
export const groupItems = (groups: GroupEval[]): GroupSeriesInput[] => groups.filter((g) => g.rows.length).map((g) => ({ name: g.title, group: g, key: g.key }))

// ---------- Zeitverlauf: TON, TOF, Umsatz, c(NADH) frei kombinierbar ----------

/** feste Reihenfolge = Achsenreihenfolge (erste Größe links, zweite rechts, dritte rechts außen) */
export const Q_ORDER: Quantity[] = ['TON', 'TOF', 'Conversion', 'Konzentration']
export const Q_NAMES: Record<Quantity, string> = { TON: 'TON', TOF: 'TOF', Conversion: 'Umsatz', Konzentration: 'c(NADH)' }
const Q_LABEL: Record<Quantity, string> = { TON: 'TON', TOF: 'TOF / h⁻¹', Conversion: 'Conversion / %', Konzentration: 'c(NADH) / µM' }
const Q_SHORT: Record<Quantity, string> = { TON: 'TON', TOF: 'TOF', Conversion: 'Conversion', Konzentration: 'c(NADH)' }
const Q_KEY: Record<Quantity, string> = { TON: 'ton', TOF: 'tof', Conversion: 'conv', Konzentration: 'conc' }
export const MAX_QUANTITIES = 3
const AXES = ['left', 'right', 'right2'] as const
const AXIS_EN = ['left axis', 'right axis', 'outer right axis']

/** Auswahl bereinigen: bekannte Größen, ohne Doppelte, feste Reihenfolge, höchstens 3; leer → Standard */
export function normQuantities(q: Quantity[] | undefined, fallback: Quantity[]): Quantity[] {
  const v = Q_ORDER.filter((x) => q?.includes(x)).slice(0, MAX_QUANTITIES)
  return v.length ? v : fallback
}

/** Linienart je Größe. Allein: wie bisher (TOF gepunktet/offen, sonst durchgezogen/gefüllt). */
function qStyle(q: Quantity, alone: boolean): { line: LineStyle; filled: boolean } {
  if (q === 'TOF') return { line: 'dot', filled: false }
  if (alone || q === 'TON') return { line: 'solid', filled: true }
  return q === 'Conversion' ? { line: 'dash', filled: true } : { line: 'dash', filled: false }
}

function qPoints(g: GroupEval, q: Quantity) {
  return g.rows
    .map((r) => {
      if (q === 'TON') return { x: r.t, y: r.TONn.m, e: r.TONn.s }
      if (q === 'TOF') return r.TOFn ? { x: r.t, y: r.TOFn.m, e: r.TOFn.s } : null
      if (q === 'Conversion') return { x: r.t, y: r.convN.m, e: r.convN.s }
      return { x: r.t, y: r.c.m, e: r.c.s }
    })
    .filter((p): p is { x: number; y: number; e: number } => !!p)
}

/**
 * Zeitverlauf mit 1–3 Größen. Eine Farbe/ein Symbol je Gruppe; die Größen unterscheiden sich durch Linienart und
 * Füllung und haben je eine eigene y-Achse. Schlüssel: erste Größe „ton:<Gruppe>“ (wie bisher), weitere „tof:…“, „conv:…“.
 */
export function timeFigure(items: GroupSeriesInput[], quantities: Quantity[]): PlotOptions {
  const qs = normQuantities(quantities, ['TON'])
  const alone = qs.length === 1
  const series: PlotSeries[] = []
  // nach Größe sortiert (erst alle TON-Kurven, dann alle TOF-Kurven …), damit die Legende geordnet ist.
  // Bei mehreren Größen bekommt jede Kurve einen eigenen Legendeneintrag „Größe Gruppe“, z. B. „TON 250 µM NAD+“.
  qs.forEach((q, j) => {
    items.forEach((it, i) => {
      const k = it.key ?? it.group.key
      series.push({
        key: j === 0 ? `ton:${k}` : `${Q_KEY[q]}:${k}`,
        linkKey: j === 0 ? undefined : `ton:${k}`,
        name: alone ? it.name : `${Q_SHORT[q]} ${it.name}`,
        color: PALETTE[i % PALETTE.length],
        marker: MARKERS[Math.floor(i / PALETTE.length) % MARKERS.length],
        ...qStyle(q, alone),
        axis: AXES[j],
        points: qPoints(it.group, q),
      })
    })
  })
  return {
    series,
    xLabel: 'Time / min',
    yLabel: Q_LABEL[qs[0]],
    y2Label: qs[1] ? Q_LABEL[qs[1]] : undefined,
    y3Label: qs[2] ? Q_LABEL[qs[2]] : undefined,
    legend: 'auto',
    yZero: true,
  }
}

/** Titel für die Anzeige, z. B. „TON, TOF und Umsatz“ */
export function quantitiesTitle(qs: Quantity[]): string {
  const n = qs.map((q) => Q_NAMES[q])
  return n.length > 1 ? `${n.slice(0, -1).join(', ')} und ${n[n.length - 1]}` : n[0]
}

/** Dateiname-Teil, z. B. „TON_TOF_Conversion“ */
export const quantitiesFile = (qs: Quantity[]) => qs.map((q) => Q_SHORT[q].replace(/[()]/g, '')).join('_')

/** Bildunterschrift (englisch) für das Datenpaket */
export function quantitiesCaption(qs: Quantity[]): string {
  if (qs.length === 1) return `${Q_SHORT[qs[0]]} vs. time`
  const desc = (q: Quantity) => {
    const st = qStyle(q, false)
    return `${st.line === 'solid' ? 'solid' : st.line === 'dot' ? 'dotted' : 'dashed'} lines, ${st.filled ? 'filled' : 'open'} symbols`
  }
  return qs.map((q, j) => `${Q_SHORT[q]} (${AXIS_EN[j]}; ${desc(q)})`).join(', ') + ' vs. time'
}

/** gewählte Größen einer Experiment-Abbildung */
export const expQuantities = (exp: Experiment, id: 'tonTof' | 'conversion'): Quantity[] =>
  normQuantities(exp.figureQuantities?.[id], id === 'tonTof' ? ['TON', 'TOF'] : ['Conversion'])

/** gewählte Größen eines Vergleichs (älteres Format: quantity + showTOF) */
export const comparisonQuantities = (c: Comparison): Quantity[] =>
  normQuantities(c.quantities, c.quantity === 'TON' && c.showTOF ? ['TON', 'TOF'] : [c.quantity])

/** Auswahl einer Experiment-Abbildung speichern */
export function setExpQuantities(exp: Experiment, id: 'tonTof' | 'conversion', qs: Quantity[]) {
  updateExp(exp.id, (e) => void (e.figureQuantities = { ...(e.figureQuantities ?? {}), [id]: qs }))
}

/** Gespeicherter Stil einer Abbildung eines Experiments + Speichern (leer = löschen) */
export function expFigure(exp: Experiment, id: 'tonTof' | 'conversion' | 'spectra') {
  return {
    figStyle: exp.figures?.[id],
    onStyle: (st: FigureStyle | undefined) =>
      updateExp(exp.id, (e) => {
        e.figures ??= {}
        if (st && Object.keys(st).length) e.figures[id] = st
        else delete e.figures[id]
      }),
  }
}

import type { ConcUnit, Experiment } from './types.ts'

export const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4)

const FACTOR: Record<ConcUnit, number> = { 'µM': 1, mM: 1e3, M: 1e6 }
/** Wert in Einheit → µM */
export const toUM = (v: number, u: ConcUnit) => v * FACTOR[u]
/** µM → Wert in Einheit */
export const fromUM = (v: number, u: ConcUnit) => v / FACTOR[u]

/** Zahl mit fester Nachkommazahl, Dezimalpunkt wie im Laborjournal */
export function fmt(v: number | undefined | null, digits = 3): string {
  if (v === undefined || v === null || !Number.isFinite(v)) return '–'
  return v.toFixed(digits)
}

/** Zahl mit sinnvollen Stellen (signifikant), ohne überflüssige Nullen */
export function fmtSig(v: number | undefined | null, sig = 4): string {
  if (v === undefined || v === null || !Number.isFinite(v)) return '–'
  if (v === 0) return '0'
  const s = Number(v.toPrecision(sig))
  return String(s)
}

export function fmtConc(um: number, unit: ConcUnit): string {
  return `${fmtSig(fromUM(um, unit), 4)} ${unit}`
}

export const fullName = (e: Pick<Experiment, 'prefix' | 'name' | 'version'>) => `${e.prefix}-${e.name}-V${e.version}`

/** „1:1“ aus Anteil 0.5 */
export function ratioText(orgFraction: number): string {
  const o = orgFraction
  const a = 1 - o
  if (o <= 0) return '0:1'
  if (a <= 0) return '1:0'
  const r = o / a
  if (Math.abs(r - Math.round(r)) < 1e-6) return `${Math.round(r)}:1`
  const r2 = a / o
  if (Math.abs(r2 - Math.round(r2)) < 1e-6) return `1:${Math.round(r2)}`
  return `${fmtSig(o * 100, 3)} : ${fmtSig(a * 100, 3)}`
}

/** Zahl aus Eingabefeld (Komma oder Punkt) */
export function parseNum(s: string): number | undefined {
  const t = s.trim().replace(',', '.')
  if (t === '') return undefined
  const v = Number(t)
  return Number.isFinite(v) ? v : undefined
}

export function mean(xs: number[]): number {
  return xs.reduce((a, b) => a + b, 0) / xs.length
}

/** Standardabweichung; sample = true: n−1 (Stichprobe) */
export function sd(xs: number[], sample = true): number {
  if (xs.length < 2) return 0
  const m = mean(xs)
  const ss = xs.reduce((a, b) => a + (b - m) ** 2, 0)
  return Math.sqrt(ss / (sample ? xs.length - 1 : xs.length))
}

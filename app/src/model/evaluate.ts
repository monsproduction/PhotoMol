// Auswertung: Intensität bei λ → c(NADH) (Kalibrierung, Polynom 2. Grades) → TON, TOF, Umsatz; Mittelwerte über Replikate.
import type { Calibration, Cuvette, Experiment, Spectrum } from './types.ts'
import { componentRole, concUM, cuvetteTitle, groups, type Plan } from './calc.ts'
import { fullName, mean, sd } from './util.ts'

// ---------- Dateinamen ----------

export interface ParsedName {
  /** z. B. „AT-3CzIPN+-PhenRhCp-pH6“ */
  base: string
  version: number
  cuvette: number
  time: number
}

/** „AT-3CzIPN+-PhenRhCp-pH6-V3-K1-0min.sp“ → Teile. Von hinten gelesen, weil der Name selbst „-“ und „+“ enthält. */
export function parseFileName(file: string): ParsedName | null {
  const name = file.split(/[\\/]/).pop() ?? file
  const m = /^(.+)-V(\d+)-K(\d+)-(\d+(?:[.,]\d+)?)\s*min(?:\.[A-Za-z0-9]+)?$/i.exec(name.trim())
  if (!m) return null
  return { base: m[1], version: Number(m[2]), cuvette: Number(m[3]), time: Number(m[4].replace(',', '.')) }
}

/** Experiment-Teil eines Dateinamens: „AT-3Cz+-MeBiPyRh-V3“ */
export const fileStem = (p: ParsedName) => `${p.base}-V${p.version}`

/** Gehört die Datei laut Name zu diesem Experiment (eigener Name oder vom Nutzer akzeptierte Schreibweise)? */
export function fileBelongs(exp: Experiment, p: ParsedName): boolean {
  const stem = fileStem(p)
  return stem === fullName(exp) || (exp.acceptedFileNames ?? []).includes(stem)
}

/** Kürzel, Name und Version aus einem Dateinamen-Stamm – zum Umbenennen des Experiments. null, wenn nicht eindeutig. */
export function nameFromStem(stem: string, currentPrefix: string): { prefix: string; name: string; version: number } | null {
  const m = /^(.+)-V(\d+)$/i.exec(stem)
  if (!m) return null
  const base = m[1]
  const version = Number(m[2])
  if (currentPrefix && base.startsWith(currentPrefix + '-') && base.length > currentPrefix.length + 1) return { prefix: currentPrefix, name: base.slice(currentPrefix.length + 1), version }
  const i = base.indexOf('-')
  if (i <= 0 || i === base.length - 1) return null
  return { prefix: base.slice(0, i), name: base.slice(i + 1), version }
}

// ---------- ASCII-Spektren ----------

/**
 * Zwei Spalten (Wellenlänge, Intensität); Trenner Tab/Semikolon/Komma/Leerzeichen; Kopfzeilen werden übersprungen.
 * Genommen wird der längste zusammenhängende Block aus Zahlenzeilen – so werden Kopfzeilen, die zufällig aus zwei Zahlen
 * bestehen (im PerkinElmer-ASCII z. B. „435 365“ oder „1 0 0“), nicht als Messpunkte gelesen.
 */
export function parseAsciiSpectrum(text: string): { x: number[]; y: number[] } | null {
  let best: { x: number[]; y: number[] } = { x: [], y: [] }
  let cur: { x: number[]; y: number[] } = { x: [], y: [] }
  const close = () => {
    if (cur.x.length > best.x.length) best = cur
    cur = { x: [], y: [] }
  }
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim()
    if (!line) continue
    let parts: string[]
    if (line.includes('\t')) parts = line.split('\t')
    else if (line.includes(';')) parts = line.split(';')
    else {
      parts = line.split(/\s+/)
      if (parts.length === 1 && line.includes(',')) parts = line.split(',')
    }
    const a = parts.length >= 2 ? Number(parts[0].trim().replace(',', '.')) : NaN
    const b = parts.length >= 2 ? Number(parts[1].trim().replace(',', '.')) : NaN
    if (!Number.isFinite(a) || !Number.isFinite(b)) {
      close()
      continue
    }
    cur.x.push(a)
    cur.y.push(b)
  }
  close()
  const { x, y } = best
  if (x.length < 5) return null
  // aufsteigend sortieren
  const idx = x.map((_, i) => i).sort((i, j) => x[i] - x[j])
  return { x: idx.map((i) => x[i]), y: idx.map((i) => y[i]) }
}

/** Binärdatei (z. B. Original-.sp)? */
export function looksBinary(bytes: Uint8Array): boolean {
  const n = Math.min(bytes.length, 2000)
  let zero = 0
  for (let i = 0; i < n; i++) if (bytes[i] === 0) zero++
  return zero > 5
}

// ---------- Rechnen ----------

/** Intensität bei nm – exakter Messpunkt, sonst linear interpoliert */
export function intensityAt(x: number[], y: number[], nm: number): number {
  if (!x.length) return NaN
  for (let i = 0; i < x.length; i++) {
    if (Math.abs(x[i] - nm) < 1e-9) return y[i]
    if (x[i] > nm) {
      if (i === 0) return NaN
      const t = (nm - x[i - 1]) / (x[i] - x[i - 1])
      return y[i - 1] + t * (y[i] - y[i - 1])
    }
  }
  return NaN
}

export const concFromIntensity = (cal: Calibration, I: number) => cal.a * I * I + cal.b * I + cal.c

/** Intensität aus Konzentration (Umkehrung der Kalibrierung, für Demo-Daten) */
export function intensityFromConc(cal: Calibration, c: number): number {
  if (Math.abs(cal.a) < 1e-15) return (c - cal.c) / cal.b
  const d = cal.b * cal.b - 4 * cal.a * (cal.c - c)
  return (-cal.b + Math.sqrt(Math.max(0, d))) / (2 * cal.a)
}

export interface EvalRow {
  t: number
  I: number
  /** c(NADH) / µM */
  c: number
  TON: number
  TONn: number
  /** h⁻¹, bei t = 0 leer */
  TOFn: number | null
  /** Umsatz / % (bezogen auf NAD+) */
  conv: number
  convN: number
}

export interface CuvetteEval {
  cuvette: Cuvette
  title: string
  catUM: number
  substrateUM: number
  spectra: Spectrum[]
  rows: EvalRow[]
  warnings: string[]
}

export function evaluateCuvette(exp: Experiment, plan: Plan, cv: Cuvette, basis: 'nominal' | 'actual' = 'nominal'): CuvetteEval {
  const cp = plan.cuvettes.find((p) => p.cuvette.id === cv.id)
  const warnings: string[] = []
  const pick = (role: string) => {
    const c = exp.components.find((x) => componentRole(exp, x) === role)
    if (!c) return NaN
    return basis === 'nominal' ? concUM(c, cv) : (cp?.actualUM[c.id] ?? NaN)
  }
  const catUM = pick('CAT')
  const substrateUM = pick('Substrat')
  if (!(catUM > 0)) warnings.push('Keine Katalysator-Konzentration (Rolle CAT) – TON/TOF nicht berechenbar.')
  if (!(substrateUM > 0)) warnings.push('Keine Substrat-Konzentration (Rolle Substrat) – Umsatz nicht berechenbar.')
  const spectra = exp.spectra.filter((s) => s.cuvetteNo === cv.no).sort((a, b) => a.time - b.time)
  const nm = exp.conditions.evalNm
  const base = spectra.map((s) => {
    const I = intensityAt(s.x, s.y, nm)
    const c = concFromIntensity(exp.calibration, I)
    return { t: s.time, I, c, TON: c / catUM, conv: (c / substrateUM) * 100 }
  })
  const zero = base.find((r) => r.t === 0)
  if (base.length && !zero) warnings.push('Keine 0-min-Messung – normierte Werte nicht berechenbar.')
  const rows: EvalRow[] = base.map((r) => {
    const TONn = zero ? r.TON - zero.TON : NaN
    return {
      ...r,
      TONn,
      TOFn: r.t > 0 ? TONn / (r.t / 60) : null,
      convN: zero ? r.conv - zero.conv : NaN,
    }
  })
  if (spectra.some((s) => Number.isNaN(intensityAt(s.x, s.y, nm)))) warnings.push(`${nm} nm liegt außerhalb des gemessenen Bereichs.`)
  return { cuvette: cv, title: cuvetteTitle(exp, cv), catUM, substrateUM, spectra, rows, warnings }
}

export interface Stat {
  m: number
  s: number
}

export interface GroupRow {
  t: number
  n: number
  c: Stat
  TONn: Stat
  TOFn: Stat | null
  convN: Stat
}

export interface GroupEval {
  key: string
  title: string
  cuvetteNos: number[]
  irradiated: boolean
  rows: GroupRow[]
}

export function evaluateGroups(exp: Experiment, cuvEvals: CuvetteEval[], sample = true): GroupEval[] {
  return groups(exp).map((g) => {
    const evs = g.cuvettes.map((cv) => cuvEvals.find((e) => e.cuvette.id === cv.id)!).filter((e) => e && e.rows.length)
    const times = [...new Set(evs.flatMap((e) => e.rows.map((r) => r.t)))].sort((a, b) => a - b)
    const rows: GroupRow[] = times
      .map((t) => {
        const rs = evs.map((e) => e.rows.find((r) => r.t === t)).filter((r): r is EvalRow => !!r)
        const st = (xs: number[]): Stat => ({ m: mean(xs), s: sd(xs, sample) })
        return {
          t,
          n: rs.length,
          c: st(rs.map((r) => r.c)),
          TONn: st(rs.map((r) => r.TONn)),
          TOFn: t > 0 ? st(rs.map((r) => r.TOFn ?? NaN)) : null,
          convN: st(rs.map((r) => r.convN)),
        }
      })
      .filter((r) => r.n > 0)
    const title = g.cuvettes.length > 1 ? cuvetteTitle(exp, g.cuvettes[0]) : cuvetteTitle(exp, g.cuvettes[0])
    return { key: g.key, title, cuvetteNos: g.cuvettes.map((c) => c.no), irradiated: g.cuvettes.every((c) => c.irradiated), rows }
  })
}

export function evaluateAll(exp: Experiment, plan: Plan, sample = true, basis: 'nominal' | 'actual' = 'nominal') {
  const cuvs = [...exp.cuvettes].sort((a, b) => a.no - b.no).map((cv) => evaluateCuvette(exp, plan, cv, basis))
  return { cuvettes: cuvs, groups: evaluateGroups(exp, cuvs, sample) }
}

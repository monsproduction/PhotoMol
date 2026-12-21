// Cyclovoltammetrie und DPV: Dateien einlesen, Peaks finden, auf Ferrocen beziehen. Ohne Oberfläche (auch für Tests).
import type { CvExperiment, CvFerrocene, CvMeasurement, CvParams, CvPeak, CvScan } from './types.ts'

// ---------- Einlesen ----------

export interface CvParsed {
  scans: CvScan[]
  /** erkannte Vorschubgeschwindigkeit / mV/s (aus Zeitspalte) */
  scanRate?: number
  /** erkannte Schrittweite / mV */
  stepMV?: number
  /** erkannter Zeitabstand zweier Punkte / s (bei DPV = Intervallzeit) */
  intervalS?: number
  /** welche Spalten genommen wurden (für die Meldung) */
  columns: string
}

const UNIT_V: Record<string, number> = { v: 1, mv: 1e-3 }
const UNIT_A: Record<string, number> = { a: 1, ma: 1e-3, 'µa': 1e-6, ua: 1e-6, μa: 1e-6, na: 1e-9, pa: 1e-12 }

/** Einheit aus „Name (mV)“ */
function unitOf(h: string): string {
  const m = /\(([^)]*)\)\s*$/.exec(h)
  return m ? m[1].trim().toLowerCase() : ''
}

/** auf 6 Nachkommastellen (µV) bzw. 5 signifikante Stellen runden – spart Platz, ohne die Auswertung zu ändern */
export const roundE = (v: number) => Math.round(v * 1e6) / 1e6
export const roundI = (v: number) => (v === 0 ? 0 : Number(v.toPrecision(5)))

function median(xs: number[]): number | undefined {
  if (!xs.length) return undefined
  const s = [...xs].sort((a, b) => a - b)
  const m = s.length >> 1
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
}

/**
 * Textdatei eines Potentiostaten lesen. Erkannt werden:
 *  – Metrohm Autolab / NOVA-Export: „Potential applied (V);Time (s);WE(1).Current (A);WE(1).Potential (V);Scan;…“
 *    (Semikolon, Dezimalkomma). WE(1).Potential wird genommen, wenn gefüllt, sonst Potential applied.
 *  – DPV/SWV: gibt es neben dem Strom eine Differenzstrom-Spalte (δ, delta, diff, „ΔI“), wird diese genommen.
 *  – allgemein: Spalten mit Kopfzeile (Potential/E, Strom/Current/I, optional Scan/Cycle, Time) oder ohne Kopfzeile
 *    (1. Spalte Potential in V, 2. Spalte Strom in A). Trennzeichen ; Tab oder Komma.
 * Wirft einen Fehler mit verständlicher Meldung, wenn nichts Brauchbares darin steht.
 */
export function parseCvText(text: string): CvParsed {
  const lines = text.replace(/^﻿/, '').split(/\r?\n/).filter((l) => l.trim() !== '')
  if (!lines.length) throw new Error('Datei ist leer.')
  const first = lines[0]
  const delim = first.includes(';') ? ';' : first.includes('\t') ? '\t' : ','
  const decComma = delim !== ','
  const num = (s: string | undefined) => {
    if (s === undefined) return NaN
    const t = s.trim()
    if (t === '') return NaN
    return Number(decComma ? t.replace(',', '.') : t)
  }
  const split = (l: string) => l.split(delim)
  const head = split(first)
  const hasHeader = head.some((h) => /[a-df-z]/i.test(h.replace(/e[+-]?\d/gi, '')))
  const rows = (hasHeader ? lines.slice(1) : lines).map(split)

  let eCol = 0
  let iCol = 1
  let sCol = -1
  let tCol = -1
  let eF = 1
  let iF = 1
  let columns = 'Spalte 1 = Potential / V, Spalte 2 = Strom / A'
  if (hasHeader) {
    const H = head.map((h) => h.trim())
    const find = (re: RegExp) => H.findIndex((h) => re.test(h))
    const filled = (c: number) => c >= 0 && rows.slice(0, 50).some((r) => Number.isFinite(num(r[c])))
    const we = find(/^WE\(\d+\)\.Potential/i)
    const applied = find(/potential applied/i)
    const anyE = find(/potential|^E\s*\(|^E$|^U\s*\(|voltage|^Ewe/i)
    eCol = filled(we) ? we : filled(applied) ? applied : anyE
    const diff = H.findIndex((h, k) => /δ|delta|diff|Δ\s*I|dI\b/i.test(h) && /current|strom|^Δ\s*I|^dI|\(\s*[mµunp]?A\s*\)/i.test(h) && filled(k))
    iCol = diff >= 0 ? diff : find(/current|^I\s*\(|^I$|^<I>/i)
    sCol = find(/^(scan|cycle|cycle number|zyklus)\b/i)
    // „Time (s)“, NOVA-DPV „Base.Time (s)“
    tCol = find(/^time|\.time\b|^t\s*\(|zeit/i)
    if (eCol < 0 || iCol < 0)
      throw new Error(`Keine Spalten für Potential und Strom gefunden (Kopfzeile: ${H.slice(0, 6).join(' | ').slice(0, 120)}).`)
    eF = UNIT_V[unitOf(H[eCol])] ?? 1
    iF = UNIT_A[unitOf(H[iCol])] ?? 1
    columns = `${H[eCol]} / ${H[iCol]}${sCol >= 0 ? ` / ${H[sCol]}` : ''}`
  }

  const byScan = new Map<number, CvScan>()
  const dEdt: number[] = []
  const dE: number[] = []
  const dt: number[] = []
  let prev: { e: number; t: number; s: number } | null = null
  for (const r of rows) {
    const e = num(r[eCol]) * eF
    const i = num(r[iCol]) * iF
    if (!Number.isFinite(e) || !Number.isFinite(i)) continue
    const s = sCol >= 0 && Number.isFinite(num(r[sCol])) ? Math.round(num(r[sCol])) : 1
    let sc = byScan.get(s)
    if (!sc) byScan.set(s, (sc = { no: s, E: [], I: [] }))
    sc.E.push(roundE(e))
    sc.I.push(roundI(i))
    const t = tCol >= 0 ? num(r[tCol]) : NaN
    if (prev && prev.s === s) {
      const de = Math.abs(e - prev.e)
      if (de > 0) dE.push(de)
      if (Number.isFinite(t) && t > prev.t) {
        dEdt.push(de / (t - prev.t))
        dt.push(t - prev.t)
      }
    }
    prev = { e, t, s }
  }
  const scans = [...byScan.values()].filter((s) => s.E.length >= 3).sort((a, b) => a.no - b.no)
  if (!scans.length) throw new Error('Keine Messwerte gefunden (erwartet: Potential und Strom als Zahlen).')
  const rate = median(dEdt)
  const step = median(dE)
  const interval = median(dt)
  return {
    scans,
    scanRate: rate !== undefined ? Number((rate * 1000).toPrecision(3)) : undefined,
    stepMV: step !== undefined ? Number((step * 1000).toPrecision(3)) : undefined,
    intervalS: interval !== undefined ? Number(interval.toPrecision(3)) : undefined,
    columns,
  }
}

/** Anzeigename aus dem Dateinamen: „AT-109-CV-ox-2.txt“ → „ox-2“ (Teil nach „CV-“ bzw. „DPV-“), sonst Name ohne Endung */
export function labelFromFile(file: string): string {
  const stem = file.replace(/\.[^.]+$/, '')
  const m = /(?:^|[-_ ])(?:CV|DPV|SWV)[-_ ]+(.+)$/i.exec(stem)
  return (m ? m[1] : stem).trim() || stem
}

// ---------- Äste und Peaks ----------

export interface Branch {
  start: number
  /** letzter Index (einschließlich) */
  end: number
  /** +1 = zu positiven Potentialen (anodisch), −1 = zu negativen */
  dir: 1 | -1
}

/** Scan in Äste gleicher Laufrichtung zerlegen (Umkehrpunkte gehören zu beiden Ästen) */
export function branches(E: number[]): Branch[] {
  const out: Branch[] = []
  if (E.length < 2) return E.length ? [{ start: 0, end: E.length - 1, dir: 1 }] : []
  let start = 0
  let dir: 0 | 1 | -1 = 0
  for (let k = 1; k < E.length; k++) {
    const d = Math.sign(E[k] - E[k - 1]) as 0 | 1 | -1
    if (d === 0) continue
    if (dir === 0) dir = d
    else if (d !== dir) {
      out.push({ start, end: k - 1, dir })
      start = k - 1
      dir = d
    }
  }
  out.push({ start, end: E.length - 1, dir: dir === 0 ? 1 : dir })
  return out
}

export function branchOf(E: number[], idx: number): Branch {
  const bs = branches(E)
  return bs.find((b) => idx >= b.start && idx <= b.end && (idx !== b.end || b === bs[bs.length - 1])) ?? bs[bs.length - 1]
}

/** gleitender Mittelwert innerhalb eines Astes (Breite k, ungerade) – glättet Sprünge beim Messbereichswechsel */
function smoothBranch(I: number[], b: Branch, k = 5): Map<number, number> {
  const h = k >> 1
  const m = new Map<number, number>()
  for (let i = b.start; i <= b.end; i++) {
    let s = 0
    let n = 0
    for (let j = Math.max(b.start, i - h); j <= Math.min(b.end, i + h); j++) {
      s += I[j]
      n++
    }
    m.set(i, s / n)
  }
  return m
}

/** Art des Peaks aus der Laufrichtung: Hinlauf zu positiven Potentialen → Oxidation (Maximum) */
export const kindForDir = (dir: 1 | -1): 'ox' | 'red' => (dir > 0 ? 'ox' : 'red')

/**
 * Peak in der Nähe eines Datenpunkts suchen: auf dem Ast des Punkts das Maximum (ox) bzw. Minimum (red) des
 * leicht geglätteten Stroms im Fenster ±win (V); liegt es am Fensterrand, wird bergauf weitergesucht (bis ±maxV).
 * Gibt den Index des Datenpunkts zurück.
 */
export function findPeak(scan: CvScan, nearIdx: number, kind?: 'ox' | 'red', win = 0.05, maxV = 0.25): { idx: number; kind: 'ox' | 'red' } {
  const { E, I } = scan
  const n = Math.max(0, Math.min(E.length - 1, Math.round(nearIdx)))
  const b = branchOf(E, n)
  const k = kind ?? kindForDir(b.dir)
  const sign = k === 'ox' ? 1 : -1
  const sm = smoothBranch(I, b)
  const val = (i: number) => sign * sm.get(i)!
  // Fenster um den Klick (auf dem Ast)
  const w: number[] = []
  for (let i = b.start; i <= b.end; i++) if (Math.abs(E[i] - E[n]) <= win) w.push(i)
  if (!w.length) w.push(n)
  // 1. Wahl: deutlicher lokaler Peak im Fenster (sonst gewinnt bei dicht liegenden Peaks die Flanke des größeren
  //    Nachbarn am Fensterrand). Deutlich = Prominenz ≥ 10 % der Spannweite im Fenster oder ≥ 1,5 × Rauschen
  //    (mittlere Abweichung der Messwerte von der geglätteten Kurve auf dem Ast) – so zählen auch flache Schultern.
  const vals = w.map(val)
  const range = Math.max(...vals) - Math.min(...vals)
  const dev: number[] = []
  for (let i = b.start; i <= b.end; i++) dev.push(Math.abs(I[i] - sm.get(i)!))
  dev.sort((x, y) => x - y)
  const noise = dev.length ? dev[dev.length >> 1] : 0
  let local = -1
  for (let k = 1; k < w.length - 1; k++) {
    if (!(vals[k] >= vals[k - 1] && vals[k] >= vals[k + 1])) continue
    const prom = vals[k] - Math.max(Math.min(...vals.slice(0, k)), Math.min(...vals.slice(k + 1)))
    if (prom > 0 && (prom >= 0.1 * range || prom >= 1.5 * noise) && (local < 0 || vals[k] > vals[local])) local = k
  }
  if (local >= 0) return { idx: w[local], kind: k }
  let best = n
  for (const i of w) if (val(i) > val(best)) best = i
  // bergauf weiter, solange der Strom steigt (Peak liegt außerhalb des Fensters)
  for (const step of [1, -1]) {
    let i = best
    while (i + step >= b.start && i + step <= b.end && Math.abs(E[i + step] - E[n]) <= maxV && val(i + step) >= val(i)) i += step
    if (val(i) > val(best)) best = i
  }
  return { idx: best, kind: k }
}

/** Peak um einen Datenpunkt verschieben (Pfeiltasten), innerhalb des Scans */
export const nudge = (scan: CvScan, idx: number, d: number) => Math.max(0, Math.min(scan.E.length - 1, idx + d))

/** nächstes Paar für einen neuen Peak: gegenläufiger Peak im selben Scan ohne Partner, höchstens maxDV entfernt; sonst neue Nummer */
export function coupleFor(peaks: CvPeak[], meas: CvMeasurement, scan: number, kind: 'ox' | 'red', E: number, maxDV = 0.35): number {
  const same = peaks.filter((p) => p.measId === meas.id && p.scan === scan)
  const sc = meas.scans.find((s) => s.no === scan)
  let best: { c: number; d: number } | null = null
  for (const p of same) {
    if (p.kind === kind || !sc) continue
    const partners = same.filter((q) => q.couple === p.couple)
    if (partners.some((q) => q.kind === kind)) continue
    const d = Math.abs(sc.E[p.idx] - E)
    if (d <= maxDV && (!best || d < best.d)) best = { c: p.couple, d }
  }
  if (best) return best.c
  return Math.max(0, ...same.map((p) => p.couple)) + 1
}

// ---------- Ferrocen ----------

export interface FcResult {
  /** E½(Fc) auf der gemessenen Skala / V */
  half: number
  /** Peakabstand / V (nur bei gepicktem Paar) */
  dEp?: number
  Epa?: number
  Epc?: number
  manual: boolean
}

/**
 * Bezugspotential Ferrocen. CV: Mittel aus Ox.- und Red.-Peak (beide nötig).
 * DPV (single = true): ein Peak genügt (Peakpotential); sind beide gepickt (Hin- und Rückscan), ihr Mittel.
 */
export function fcHalf(fc: CvFerrocene, meas: CvMeasurement[], single = false): FcResult | null {
  if (fc.useManual) return fc.manualV !== undefined && Number.isFinite(fc.manualV) ? { half: fc.manualV, manual: true } : null
  const m = meas.find((x) => x.id === fc.measId)
  const sc = m?.scans.find((s) => s.no === fc.scan)
  if (!sc) return null
  const Epa = fc.oxIdx !== undefined ? sc.E[fc.oxIdx] : undefined
  const Epc = fc.redIdx !== undefined ? sc.E[fc.redIdx] : undefined
  const okA = Epa !== undefined && Number.isFinite(Epa)
  const okC = Epc !== undefined && Number.isFinite(Epc)
  if (okA && okC) return { half: (Epa + Epc) / 2, dEp: Math.abs(Epa - Epc), Epa, Epc, manual: false }
  if (single && okA) return { half: Epa, Epa, manual: false }
  if (single && okC) return { half: Epc, Epc, manual: false }
  return null
}

/** DPV: Verschiebung Peak → E½ (+ΔE/2 bei Oxidation, −ΔE/2 bei Reduktion) / V, wenn eingeschaltet; sonst 0 */
export function dpvShift(e: CvExperiment, kind: 'ox' | 'red'): number {
  if (e.kind !== 'dpv' || !e.params.halfCorr || !e.params.modAmpMV) return 0
  return ((kind === 'ox' ? 1 : -1) * e.params.modAmpMV) / 2000
}

/** Ferrocen-Bezug des Experiments (CV: E½; DPV: Peakpotential, ggf. auf E½ umgerechnet) oder null */
export function fcOf(e: CvExperiment): FcResult | null {
  const r = fcHalf(e.ferrocene, e.measurements, e.kind === 'dpv')
  if (!r || r.manual || e.kind !== 'dpv') return r
  const a = r.Epa !== undefined ? r.Epa + dpvShift(e, 'ox') : undefined
  const c = r.Epc !== undefined ? r.Epc + dpvShift(e, 'red') : undefined
  return { ...r, half: a !== undefined && c !== undefined ? (a + c) / 2 : (a ?? c)! }
}

// ---------- DPV: einzelne Peaks ----------

export interface PeakRow {
  id: string
  measId: string
  scan: number
  kind: 'ox' | 'red'
  /** Peakpotential gegen Fc/Fc⁺ (bzw. gemessen) / V – bei eingeschalteter Umrechnung E½ */
  E: number
  /** Lage des Peaks in der Abbildung (Ep − Bezug) / V */
  Eplot: number
  /** Peakstrom / A */
  I: number
}

/** alle Peaks einzeln (DPV), Potentiale um den Fc-Bezug verschoben; sortiert nach Messung, Scan, Potential */
export function peakRows(e: CvExperiment, ref: number): PeakRow[] {
  const out: PeakRow[] = []
  for (const p of e.peaks) {
    const sc = e.measurements.find((x) => x.id === p.measId)?.scans.find((s) => s.no === p.scan)
    if (!sc || p.idx < 0 || p.idx >= sc.E.length) continue
    out.push({ id: p.id, measId: p.measId, scan: p.scan, kind: p.kind, E: sc.E[p.idx] + dpvShift(e, p.kind) - ref, Eplot: sc.E[p.idx] - ref, I: sc.I[p.idx] })
  }
  const order = new Map(e.measurements.map((m, i) => [m.id, i]))
  return out.sort((a, b) => order.get(a.measId)! - order.get(b.measId)! || a.scan - b.scan || a.E - b.E)
}

// ---------- Ergebnistabelle ----------

export interface CoupleRow {
  measId: string
  scan: number
  couple: number
  /** Potentiale gegen Fc/Fc⁺ (bzw. gemessen ohne Fc) / V */
  Epa?: number
  Epc?: number
  half?: number
  dEp?: number
  /** Ströme / A */
  ipa?: number
  ipc?: number
  oxId?: string
  redId?: string
}

/** Peaks zu Redoxpaaren zusammenfassen; Potentiale um E½(Fc) verschoben (ref = 0: gemessene Skala) */
export function coupleRows(e: CvExperiment, ref: number): CoupleRow[] {
  const rows = new Map<string, CoupleRow>()
  for (const p of e.peaks) {
    const m = e.measurements.find((x) => x.id === p.measId)
    const sc = m?.scans.find((s) => s.no === p.scan)
    if (!sc || p.idx < 0 || p.idx >= sc.E.length) continue
    const key = `${p.measId}|${p.scan}|${p.couple}`
    const r = rows.get(key) ?? { measId: p.measId, scan: p.scan, couple: p.couple }
    if (p.kind === 'ox' && r.oxId === undefined) {
      r.Epa = sc.E[p.idx] - ref
      r.ipa = sc.I[p.idx]
      r.oxId = p.id
    } else if (p.kind === 'red' && r.redId === undefined) {
      r.Epc = sc.E[p.idx] - ref
      r.ipc = sc.I[p.idx]
      r.redId = p.id
    }
    rows.set(key, r)
  }
  const out = [...rows.values()]
  for (const r of out)
    if (r.Epa !== undefined && r.Epc !== undefined) {
      r.half = (r.Epa + r.Epc) / 2
      r.dEp = Math.abs(r.Epa - r.Epc)
    }
  const order = new Map(e.measurements.map((m, i) => [m.id, i]))
  return out.sort((a, b) => (order.get(a.measId)! - order.get(b.measId)!) || a.scan - b.scan || (a.half ?? a.Epa ?? a.Epc ?? 0) - (b.half ?? b.Epa ?? b.Epc ?? 0))
}

// ---------- Ansatz ----------

/** Soll-Einwaage / mg = c · V · M (c in mol/L, V in mL, M in g/mol) */
export function targetMassMg(concM: number | undefined, volMl: number | undefined, mw: number | undefined): number | undefined {
  if (!concM || !volMl || !mw) return undefined
  return concM * (volMl / 1000) * mw * 1000
}

/** tatsächliche Konzentration / M aus Einwaage */
export function actualConcM(massMg: number | undefined, volMl: number | undefined, mw: number | undefined): number | undefined {
  if (!massMg || !volMl || !mw) return undefined
  return massMg / 1000 / mw / (volMl / 1000)
}

/** Hinweise zu den Angaben (Vorschub/Schrittweite/Intervall passen nicht zur Datei …) */
export function paramWarnings(p: CvParams, meas: CvMeasurement[], dpv = false): string[] {
  const w: string[] = []
  if (dpv && p.modTimeS && p.intervalS && p.modTimeS >= p.intervalS) w.push('Die Modulationszeit muss kürzer sein als die Intervallzeit.')
  for (const m of meas) {
    if (dpv && p.intervalS && m.detectedIntervalS && Math.abs(m.detectedIntervalS - p.intervalS) > 0.1 * p.intervalS)
      w.push(`„${m.label}“: Intervallzeit laut Datei ${m.detectedIntervalS} s, eingetragen sind ${p.intervalS} s.`)
    if (!dpv && p.scanRate && m.detectedScanRate && Math.abs(m.detectedScanRate - p.scanRate) > 0.05 * p.scanRate)
      w.push(`„${m.label}“: laut Datei ${m.detectedScanRate} mV/s, eingetragen sind ${p.scanRate} mV/s.`)
    if (p.stepMV && m.detectedStepMV && Math.abs(m.detectedStepMV - p.stepMV) > 0.1 * p.stepMV)
      w.push(`„${m.label}“: Schrittweite laut Datei ${m.detectedStepMV} mV, eingetragen sind ${p.stepMV} mV.`)
  }
  return w
}

/** Zahl mit festen Nachkommastellen, optional mit Dezimalkomma; −0 → 0, Minus als echtes Minuszeichen */
export function fmtNum(v: number, digits: number, comma = false): string {
  let s = (Math.abs(v) < 0.5 * 10 ** -digits ? 0 : v).toFixed(digits)
  if (comma) s = s.replace('.', ',')
  return s.replace(/^-/, '−')
}

/** Strom in einer Einheit */
export const CURRENT_FACTOR: Record<'nA' | 'µA' | 'mA', number> = { nA: 1e9, µA: 1e6, mA: 1e3 }

/** sinnvolle Einheit für einen Strombereich / A */
export function currentUnit(maxAbs: number): 'nA' | 'µA' | 'mA' {
  if (maxAbs >= 1e-3) return 'mA'
  if (maxAbs >= 1e-6) return 'µA'
  return 'nA'
}

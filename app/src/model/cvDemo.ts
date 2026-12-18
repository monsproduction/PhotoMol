// Erfundene Cyclovoltammogramme für Demo und Tests: einfache Diffusions-Simulation (explizite finite Differenzen,
// Nernst-Gleichgewicht an der Elektrode, gleiche Diffusionskoeffizienten). Reversible Paare haben daher
// E½ = E⁰ und ΔEp ≈ 59 mV. Ergebnis im gleichen Format wie eingelesene Dateien (V, A).
import type { CvExperiment, CvScan } from './types.ts'
import { roundE, roundI } from './cv.ts'

export interface SimCouple {
  /** Formalpotential auf der gemessenen Skala / V */
  E0: number
  /** Konzentration / mM */
  concMM: number
}

export interface SimOptions {
  couples: SimCouple[]
  /** Start, erster Umkehrpunkt, zweiter Umkehrpunkt / V (danach zurück zum Start) */
  start: number
  vertex1: number
  vertex2: number
  scans: number
  /** Vorschub / V/s */
  rate?: number
  /** Schrittweite / V */
  step?: number
  /** Rauschen / A (Standardabweichung, reproduzierbar) */
  noise?: number
}

const F_RT = 96485.33 / (8.314462 * 298.15)

/** Potentialverlauf: start → vertex1 → vertex2 → start, je Scan */
function waveform(o: SimOptions): number[][] {
  const step = o.step ?? 0.00244140625
  const seg = (a: number, b: number) => {
    const n = Math.max(1, Math.round(Math.abs(b - a) / step))
    return Array.from({ length: n }, (_, k) => a + ((b - a) * (k + 1)) / n)
  }
  const one = [...seg(o.start, o.vertex1), ...seg(o.vertex1, o.vertex2), ...seg(o.vertex2, o.start)]
  return Array.from({ length: o.scans }, (_, s) => (s === 0 ? [o.start, ...one] : one))
}

export function simulateCv(o: SimOptions): CvScan[] {
  const rate = o.rate ?? 0.1
  const step = o.step ?? 0.00244140625
  const D = 1e-5 // cm²/s
  const A = 0.07 // cm²
  const F = 96485.33
  const sub = 4
  const dt = step / rate / sub
  const lam = 0.45
  const dx = Math.sqrt((D * dt) / lam)
  const wf = waveform(o)
  const total = wf.reduce((a, s) => a + s.length, 0) * sub * dt
  const N = Math.ceil((6 * Math.sqrt(D * total)) / dx) + 3
  // je Paar: Konzentration der oxidierten Form (mol/cm³); reduzierte Form = Gesamt − ox
  const cs = o.couples.map((c) => {
    const bulk = c.concMM * 1e-6
    const oxStart = c.E0 < o.start ? bulk : 0 // liegt E⁰ unter dem Start, liegt die Verbindung oxidiert vor
    return { E0: c.E0, bulk, ox: new Float64Array(N).fill(oxStart), next: new Float64Array(N) }
  })
  let seed = 12345
  const rnd = () => {
    seed = (seed * 1103515245 + 12345) % 2147483648
    return seed / 2147483648
  }
  const gauss = () => Math.sqrt(-2 * Math.log(rnd() + 1e-12)) * Math.cos(2 * Math.PI * rnd())
  const Cdl = 20e-6 * A // F
  const out: CvScan[] = []
  let prevE = o.start
  wf.forEach((Es, si) => {
    const E: number[] = []
    const I: number[] = []
    for (const e of Es) {
      let iF = 0
      for (let k = 0; k < sub; k++) {
        const ek = prevE + ((e - prevE) * (k + 1)) / sub
        iF = 0
        for (const c of cs) {
          // Oberfläche: ox/red im Nernst-Gleichgewicht, Gesamtmenge aus dem ersten Gitterpunkt
          const theta = Math.exp(F_RT * (ek - c.E0))
          const ox0 = (c.bulk * theta) / (1 + theta)
          c.ox[0] = ox0
          for (let j = 1; j < N - 1; j++) c.next[j] = c.ox[j] + lam * (c.ox[j - 1] - 2 * c.ox[j] + c.ox[j + 1])
          c.next[0] = ox0
          c.next[N - 1] = c.ox[N - 1]
          ;[c.ox, c.next] = [c.next, c.ox]
          iF += F * A * D * ((ox0 - c.ox[1]) / dx)
        }
      }
      const dir = Math.sign(e - prevE) || 1
      const iC = Cdl * rate * dir
      const window = 3e-7 * (Math.exp((e - 2.0) / 0.07) - Math.exp((-2.3 - e) / 0.07))
      E.push(roundE(e))
      I.push(roundI(iF + iC + window + (o.noise ?? 0) * gauss()))
      prevE = e
    }
    out.push({ no: si + 1, E, I })
  })
  return out
}

/** Demo: Ferrocen allein und eine Verbindung mit einer Reduktion und einer Oxidation (Werte frei erfunden) */
export const DEMO_FC_E0 = 0.4
export const DEMO_RED_E0 = -1.1
export const DEMO_OX_E0 = 1.35

export function demoCvScans() {
  const fc = simulateCv({ couples: [{ E0: DEMO_FC_E0, concMM: 1 }], start: 0, vertex1: 0.9, vertex2: -0.1, scans: 2, noise: 4e-8 })
  const compound = simulateCv({
    couples: [
      { E0: DEMO_RED_E0, concMM: 1 },
      { E0: DEMO_OX_E0, concMM: 1 },
    ],
    start: 0.1,
    vertex1: -1.6,
    vertex2: 1.75,
    scans: 3,
    noise: 4e-8,
  })
  return { fc, compound }
}

/** Demo-CV-Experiment (ohne gepickte Peaks – zum Ausprobieren) */
export function demoCvExperiment(prefix = 'AT'): CvExperiment {
  const { fc, compound } = demoCvScans()
  const now = new Date().toISOString()
  return {
    kind: 'cv',
    id: 'demo-cv',
    prefix,
    name: 'Demo-CV',
    version: 1,
    created: now,
    updated: now,
    question: 'Redoxpotentiale der Demo-Verbindung gegen Fc/Fc⁺ (erfundene, simulierte Daten)',
    notes: '',
    results: '',
    params: { solvent: 'MeCN', electrolyte: 'TBAPF6', electrolyteConcM: 0.1, electrolyteMw: 387.43, electrolyteMassMg: 193.7, compound: 'Demo-Verbindung', compoundConcMM: 1, compoundMw: 788.9, compoundMassMg: 3.9, volumeMl: 5, scanRate: 100, stepMV: 2.44, setup: 'GC-Arbeitselektrode, Pt-Draht, Ag-Draht (Pseudoreferenz)' },
    measurements: [
      { id: 'demo-cv-m1', file: 'AT-Demo-CV-All.txt', label: 'All', scans: compound, detectedScanRate: 100, detectedStepMV: 2.44, note: '' },
      { id: 'demo-cv-fc', file: 'AT-Demo-CV-Fc.txt', label: 'Fc', scans: fc, detectedScanRate: 100, detectedStepMV: 2.44, note: '' },
    ],
    peaks: [],
    ferrocene: {},
    figures: [],
  }
}

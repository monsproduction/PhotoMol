// Demo-Daten zum Ausprobieren: Stoffe, Pipetten, zwei Experimente und simulierte Spektren.
// Alles hier ist erfunden bzw. aus den Beispieldateien abgeleitet – nicht für echte Auswertungen.
import type { Calibration, Experiment, Pipette, Settings, Spectrum, Substance } from './types.ts'
import { computePlan, sortedCuvettes } from './calc.ts'
import { intensityFromConc } from './evaluate.ts'
import { newCuvette, newExperiment } from './factory.ts'

export const DEMO_SUBSTANCES: Substance[] = [
  { id: 'demo-3cz', name: '3Cz+', mw: 853.87, role: 'PS', state: 'fest', note: '3CzImMeIPN+ OTf− (Molmasse aus Konzentrationsrechner)' },
  { id: 'demo-4czipn', name: '4CzIPN', mw: 788.89, role: 'PS', state: 'fest' },
  { id: 'demo-phenrh', name: 'PhenRhCp*', mw: 489.24, role: 'CAT', state: 'fest' },
  { id: 'demo-mebipyrh', name: 'Me-BiPyRhCp*Cl', mw: 493.28, role: 'CAT', state: 'fest' },
  { id: 'demo-aa', name: 'AA', mw: 176.12, role: 'SED', state: 'fest', pKa: 4.17, note: 'Ascorbinsäure' },
  { id: 'demo-naa', name: 'NaA', mw: 198.11, role: 'SED', state: 'fest', note: 'Natriumascorbat' },
  { id: 'demo-tea', name: 'TEA', mw: 101.19, role: 'SED', state: 'flüssig', density: 0.73, note: 'Triethylamin' },
  { id: 'demo-nah2po4', name: 'NaH2PO4', mw: 156, role: 'Additiv', state: 'fest', note: 'Molmasse wie in der Excel-Tabelle (Dihydrat)' },
  { id: 'demo-nad', name: 'NAD+', mw: 663.43, role: 'Substrat', state: 'fest' },
]

export const DEMO_PIPETTES: Pipette[] = [
  { id: 'demo-p10', name: 'P10', type: 'Pipette', minUL: 0.5, maxUL: 10 },
  { id: 'demo-p100', name: 'P100', type: 'Pipette', minUL: 10, maxUL: 100 },
  { id: 'demo-p1000', name: 'P1000', type: 'Pipette', minUL: 100, maxUL: 1000 },
  { id: 'demo-h50', name: 'Hamilton 50 µL', type: 'Hamilton', minUL: 1, maxUL: 50 },
  { id: 'demo-h500', name: 'Hamilton 500 µL', type: 'Hamilton', minUL: 20, maxUL: 500 },
]

const sub = (id: string) => structuredClone(DEMO_SUBSTANCES.find((s) => s.id === id)!)

/** Standard-Ansatz wie im Chemotion-Beispiel: PS+CAT eindampfen, Ascorbat-Puffer, NAD+-Stammlösung */
function baseDemo(s: Settings, name: string, version: number, psId: string, catId: string): Experiment {
  const e = newExperiment(s, name)
  e.id = `demo-${name}-${version}`
  e.version = version
  e.substances = [sub(psId), sub(catId), sub('demo-aa'), sub('demo-naa'), sub('demo-nad')]
  e.solutions = [
    {
      id: 'sol-evap',
      kind: 'evap',
      label: '',
      name: 'PS + CAT (eingedampft)',
      phase: 'org',
      members: [
        { componentId: 'c-ps', massMg: 0.7, flaskMl: 20 },
        { componentId: 'c-cat', massMg: 0.28, flaskMl: 50 },
      ],
      redissolveMl: 1.5,
    },
    { id: 'sol-buf', kind: 'buffer', label: 'A', name: 'Ascorbat-Puffer', phase: 'aq', pairVolume: 1.2 },
    { id: 'sol-nad', kind: 'stock', label: '', name: 'NAD+ Lösung', phase: 'aq', leadId: 'c-nad', volPerCuvette: 0.3, coActualMg: {} },
  ]
  e.components = [
    { id: 'c-ps', kind: 'substance', substanceId: psId, conc: 10, unit: 'µM', solutionId: 'sol-evap' },
    { id: 'c-cat', kind: 'substance', substanceId: catId, conc: 1, unit: 'µM', solutionId: 'sol-evap' },
    { id: 'c-asc', kind: 'buffer', name: 'Ascorbat', acidId: 'demo-aa', baseId: 'demo-naa', conc: 0.1, unit: 'M', pH: 6, solutionId: 'sol-buf' },
    { id: 'c-nad', kind: 'substance', substanceId: 'demo-nad', conc: 0.25, unit: 'mM', solutionId: 'sol-nad' },
  ]
  return e
}

export function demoExperiments(s: Settings): Experiment[] {
  // V6: bereits gemessen (mit simulierten Daten) – zum Vergleichen
  const v6 = baseDemo(s, 'PhenRhCp-3Cz+', 6, 'demo-3cz', 'demo-phenrh')
  v6.question = 'Wie aktiv ist PhenRhCp* mit 3Cz+ unter Standardbedingungen?'
  v6.goal = 'Standardbedingung als Triplikat, dazu eine Dunkelkontrolle.'
  v6.cuvettes = [1, 2, 3, 4].map((no) => ({ ...newCuvette(no), id: `v6-k${no}`, group: no <= 3 ? 'Standard' : '' }))
  v6.cuvettes[3].irradiated = false
  v6.solutions.forEach((sol) => {
    if (sol.kind === 'buffer') {
      sol.actualAcidMg = 4.1
      sol.actualBaseMg = 251.6
    }
    if (sol.kind === 'stock') sol.actualMg = 2.13
  })
  v6.results = 'TON ca. 45 nach 60 min, Dunkelkontrolle ohne NADH-Bildung.'
  v6.created = v6.updated = '2026-11-28T10:00:00.000Z'
  v6.spectra = simulateSpectra(v6, s, 6)

  // V7: geplant, noch nicht gemessen
  const v7 = baseDemo(s, 'PhenRhCp-3Cz+', 7, 'demo-3cz', 'demo-phenrh')
  v7.question = 'Was passiert bei unterschiedlichen PS-Konzentrationen?'
  v7.goal = '2.5, 15 und 25 µM 3Cz+ als Duplikate, mit V6 vergleichen. Eine Dunkelkontrolle.'
  const plan: [number, string, boolean][] = [
    [2.5, '2.5 µM', true],
    [2.5, '2.5 µM', true],
    [15, '15 µM', true],
    [15, '15 µM', true],
    [25, '25 µM', true],
    [25, '25 µM', true],
    [15, '', false],
  ]
  v7.cuvettes = plan.map(([c, g, irr], i) => ({ ...newCuvette(i + 1), id: `v7-k${i + 1}`, group: g, irradiated: irr, conc: { 'c-ps': c } }))
  v7.created = v7.updated = '2026-12-09T09:00:00.000Z'
  return [v6, v7]
}

// ---------- simulierte Spektren ----------

function rng(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Hintergrund (Streulicht/PS-Emission) ohne NADH */
const background = (x: number) => 30 * Math.exp(-(x - 360) / 25) + 22 * Math.exp(-(((x - 445) / 70) ** 2))
/** NADH-Bande, Maximum 1 bei 457 nm, rechts breiter */
const band = (x: number) => {
  const s = x < 457 ? 30 : 48
  return Math.exp(-0.5 * ((x - 457) / s) ** 2)
}

/** Spektren für alle Küvetten und Zeitpunkte – TON wächst sättigend, abhängig von der PS-Konzentration. */
export function simulateSpectra(exp: Experiment, s: Settings, seed = 1): Spectrum[] {
  const plan = computePlan(exp, s.pipettes)
  const cal: Calibration = exp.calibration
  const r = rng(seed)
  const out: Spectrum[] = []
  const ps = exp.components.find((c) => c.id === 'c-ps' || exp.substances.find((x) => x.id === c.substanceId)?.role === 'PS')
  const cat = exp.components.find((c) => exp.substances.find((x) => x.id === c.substanceId)?.role === 'CAT')
  const xs: number[] = []
  for (let x = 360; x <= 625; x += 1) xs.push(x)
  for (const cv of sortedCuvettes(exp)) {
    const cp = plan.cuvettes.find((p) => p.cuvette.id === cv.id)
    const psUM = ps ? (cp?.actualUM[ps.id] ?? 10) : 10
    const catUM = cat ? (cp?.actualUM[cat.id] ?? 1) : 1
    const tonMax = cv.irradiated ? 55 * (psUM / (psUM + 4)) * (0.94 + 0.12 * r()) : 0
    const tau = 14 + 6 * r()
    const c0 = 1.8 + 0.4 * r()
    for (const t of exp.conditions.times) {
      const ton = tonMax * (1 - Math.exp(-t / tau)) * (t > 0 ? 1 - 0.0004 * t : 1)
      const c = c0 + ton * catUM + (cv.irradiated ? 0 : 0.05 * r())
      const I = intensityFromConc(cal, c)
      const amp = I - background(457)
      const y = xs.map((x) => {
        const v = background(x) + amp * band(x)
        return Math.round(v * (1 + (r() - 0.5) * 0.006) * 1000) / 1000
      })
      // Auswertepunkt exakt auf den Sollwert setzen (Rauschen nur daneben), damit Demo-Werte nachvollziehbar sind
      const i457 = xs.indexOf(457)
      if (i457 >= 0) y[i457] = Math.round(I * 1000) / 1000
      out.push({ cuvetteNo: cv.no, time: t, file: `${exp.prefix}-${exp.name}-V${exp.version}-K${cv.no}-${t}min (simuliert)`, x: xs, y })
    }
  }
  return out
}

/** Demo-Spektrum als ASCII-Text (zwei Spalten, Tab) */
export const spectrumToAscii = (sp: Spectrum) => sp.x.map((x, i) => `${x}\t${sp.y[i]}`).join('\n') + '\n'

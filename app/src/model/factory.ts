// Standardwerte, neue Experimente, neue Versionen.
import type { AnyExperiment, AppState, Calibration, Cuvette, CvExperiment, CvFigure, Experiment, PublicationMeta, Settings } from './types.ts'
import { uid } from './util.ts'

/** Aktuelle Kalibrierung (vom Nutzer bestätigt am 11.12.2026): c(NADH) / µM = 0.0001·I² + 0.0427·I */
export const DEFAULT_CALIBRATION: Calibration = {
  a: 1e-4,
  b: 0.0427,
  c: 0,
  note: 'Stand 11.12.2026: c = 0.0001·I² + 0.0427·I',
}

/** Früherer Platzhalter (aus der Beispiel-CSV zurückgerechnet) – wird in gespeicherten Einstellungen ersetzt, falls unverändert. */
export const OLD_PLACEHOLDER_CALIBRATION: Calibration = {
  a: 1e-4,
  b: 0.0471,
  c: 0,
  note: 'Platzhalter: aus der Beispiel-CSV zurückgerechnet – bitte echte Koeffizienten eintragen.',
}

export const DEFAULT_TEMPLATE = `In a nitrogen-filled glovebox, {PS} ({c:PS}), {CAT} ({c:CAT}), {SED} ({c:SED}, pH {pH}) and {Substrat} ({c:Substrat}) were combined in a screw-cap cuvette to a total volume of {V} mL ({org}/{aq} {ratio}, v/v). The sealed cuvettes were irradiated at {light} nm. Fluorescence spectra were recorded after {times} min of irradiation, and the NADH concentration was determined from the emission intensity at {evalNm} nm using a calibration curve. Turnover numbers (TON) refer to the catalyst concentration; values were corrected for the 0 min measurement.`

export function defaultPublicationMeta(): PublicationMeta {
  return { authors: '', license: 'CC-BY-4.0', keywords: '', atmosphere: '', cuvetteType: '', solvents: '', evaporation: '', lightSource: '', spectrometer: '', measurement: '', temperature: '' }
}

export function defaultSettings(): Settings {
  return {
    substances: [],
    pipettes: [],
    calibration: { ...DEFAULT_CALIBRATION },
    defaults: {
      prefix: 'AT',
      cuvetteVolume: 3,
      orgSolvent: 'MeCN',
      aqSolvent: 'H2O',
      orgFraction: 0.5,
      lightNm: 460,
      times: [0, 10, 20, 30, 60, 90, 120],
      evalNm: 457,
      reserveCuvettes: 1,
      minMassMg: 1,
    },
    experimentalTemplate: DEFAULT_TEMPLATE,
    figureWidthCm: 8.5,
    sdSample: true,
    concBasis: 'nominal',
    publication: defaultPublicationMeta(),
  }
}

export function emptyState(): AppState {
  return { settings: defaultSettings(), experiments: [], comparisons: [] }
}

export function newCuvette(no: number): Cuvette {
  return { id: uid(), no, title: '', group: '', irradiated: true, conc: {}, pH: {}, note: '' }
}

export function newExperiment(s: Settings, name = 'Neues-Experiment'): Experiment {
  const d = s.defaults
  const now = new Date().toISOString()
  return {
    id: uid(),
    prefix: d.prefix,
    name,
    version: 1,
    created: now,
    updated: now,
    question: '',
    goal: '',
    notes: '',
    conditions: {
      cuvetteVolume: d.cuvetteVolume,
      orgSolvent: d.orgSolvent,
      aqSolvent: d.aqSolvent,
      orgFraction: d.orgFraction,
      lightNm: d.lightNm,
      times: [...d.times],
      evalNm: d.evalNm,
      reserveCuvettes: d.reserveCuvettes,
      minMassMg: d.minMassMg,
    },
    substances: [],
    components: [],
    solutions: [],
    cuvettes: [newCuvette(1)],
    checks: {},
    spectra: [],
    calibration: { ...s.calibration },
    showConversion: false,
    results: '',
  }
}

export function newCvExperiment(s: Settings, name?: string, kind: 'cv' | 'dpv' = 'cv'): CvExperiment {
  const now = new Date().toISOString()
  return {
    kind,
    id: uid(),
    prefix: s.defaults.prefix,
    name: name ?? (kind === 'dpv' ? 'Neue-DPV' : 'Neue-CV'),
    version: 1,
    created: now,
    updated: now,
    question: '',
    notes: '',
    results: '',
    params: { solvent: 'MeCN', electrolyte: 'TBAPF6', electrolyteConcM: 0.1, electrolyteMw: 387.43, compound: '', compoundConcMM: 1, ...(kind === 'cv' ? { scanRate: 100 } : {}), setup: '' },
    measurements: [],
    peaks: [],
    ferrocene: {},
    figures: [],
  }
}

export function newCvFigure(title = 'Abbildung'): CvFigure {
  return { id: uid(), title, traces: [], layout: 'overlay', yMode: 'scalebar', unit: 'µA', scaleBarPos: 'left', markers: [], arrow: true, legend: 'tc', decimalComma: false, invert: false }
}

/** Neue CV-Version: Angaben bleiben, Einwaagen, Messdaten, Peaks und Abbildungen werden geleert. */
export function newCvVersion(exp: CvExperiment, all: AnyExperiment[]): CvExperiment {
  const copy: CvExperiment = structuredClone(exp)
  const same = all.filter((e) => e.prefix === exp.prefix && e.name === exp.name)
  copy.id = uid()
  copy.version = Math.max(...same.map((e) => e.version), exp.version) + 1
  copy.created = copy.updated = new Date().toISOString()
  copy.notes = ''
  copy.results = ''
  delete copy.params.electrolyteMassMg
  delete copy.params.compoundMassMg
  copy.measurements = []
  copy.peaks = []
  copy.ferrocene = {}
  copy.figures = []
  delete copy.acceptedFileNames
  delete copy.chemotion
  return copy
}

/** Neue Version: Plan wird übernommen, Einwaagen, Haken, Messdaten und Ergebnisse werden geleert. */
export function newVersion(exp: Experiment, all: AnyExperiment[], s: Settings): Experiment {
  const copy: Experiment = structuredClone(exp)
  const same = all.filter((e) => e.prefix === exp.prefix && e.name === exp.name)
  copy.id = uid()
  copy.version = Math.max(...same.map((e) => e.version), exp.version) + 1
  copy.created = copy.updated = new Date().toISOString()
  copy.checks = {}
  copy.spectra = []
  delete copy.chemotion
  copy.results = ''
  copy.calibration = { ...s.calibration }
  copy.question = exp.question
  copy.goal = ''
  copy.notes = ''
  delete copy.acceptedFileNames // gilt nur für die eine Version
  for (const sol of copy.solutions) {
    if (sol.kind === 'stock') {
      delete sol.actualMg
      sol.coActualMg = {}
    } else if (sol.kind === 'buffer') {
      delete sol.actualAcidMg
      delete sol.actualBaseMg
    }
  }
  return copy
}

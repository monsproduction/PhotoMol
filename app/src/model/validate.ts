// Prüft Daten, die von außen kommen (Import-Datei, Browser-Speicher), bevor sie in die App gelangen.
// Fehlende Nebensachen (Notizen, Haken …) werden still ergänzt; fehlt etwas Wesentliches oder hat einen falschen Typ,
// wird das Experiment abgelehnt – mit einer Liste, was nicht stimmt.

import type {
  AnyExperiment,
  AppState,
  Calibration,
  Comparison,
  CvExperiment,
  CvFigure,
  CvMarker,
  CvTrace,
  Experiment,
  FigureStyle,
  Pipette,
  Quantity,
  Settings,
  Substance,
} from './types.ts'
import { ROLES } from './types.ts'
import { defaultSettings } from './factory.ts'
import { computePlan } from './calc.ts'
import { evaluateAll } from './evaluate.ts'

type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj =>
  typeof v === 'object' && v !== null && !Array.isArray(v)
const isNum = (v: unknown): v is number =>
  typeof v === 'number' && Number.isFinite(v)
const isStr = (v: unknown): v is string => typeof v === 'string'
const UNITS = ['µM', 'mM', 'M']
const PHASES = ['org', 'aq']
const SOL_KINDS = ['stock', 'evap', 'buffer', 'neat']
/** Farbangaben, die gefahrlos ins SVG dürfen */
export const SAFE_COLOR =
  /^(#[0-9a-fA-F]{3,8}|[a-zA-Z]{3,20}|rgba?\(\s*[\d.]+%?\s*,\s*[\d.]+%?\s*,\s*[\d.]+%?\s*(,\s*[\d.]+\s*)?\))$/

class Check {
  errors: string[] = []
  err(path: string, msg: string) {
    if (this.errors.length < 40) this.errors.push(`${path}: ${msg}`)
  }
  num(o: Obj, k: string, path: string) {
    if (!isNum(o[k]))
      this.err(`${path}.${k}`, o[k] === undefined ? 'fehlt' : 'keine Zahl')
  }
  str(o: Obj, k: string, path: string, nonEmpty = false) {
    if (!isStr(o[k]))
      this.err(`${path}.${k}`, o[k] === undefined ? 'fehlt' : 'kein Text')
    else if (nonEmpty && !(o[k] as string).trim())
      this.err(`${path}.${k}`, 'leer')
  }
  optNum(o: Obj, k: string, path: string) {
    if (o[k] !== undefined && o[k] !== null && !isNum(o[k]))
      this.err(`${path}.${k}`, 'keine Zahl')
    if (o[k] === null) delete o[k]
  }
  optStr(o: Obj, k: string, path: string) {
    if (o[k] !== undefined && !isStr(o[k]))
      this.err(`${path}.${k}`, 'kein Text')
  }
  oneOf(o: Obj, k: string, allowed: string[], path: string) {
    if (!allowed.includes(o[k] as string))
      this.err(
        `${path}.${k}`,
        `ungültig (${JSON.stringify(o[k])?.slice(0, 30)})`,
      )
  }
  arr(o: Obj, k: string, path: string): unknown[] | null {
    if (!Array.isArray(o[k])) {
      this.err(`${path}.${k}`, o[k] === undefined ? 'fehlt' : 'keine Liste')
      return null
    }
    return o[k] as unknown[]
  }
  /** Objekt mit Zahlenwerten (z. B. abweichende Konzentrationen) */
  numMap(o: Obj, k: string, path: string) {
    if (o[k] === undefined) o[k] = {}
    if (!isObj(o[k])) return this.err(`${path}.${k}`, 'kein Objekt')
    for (const [kk, v] of Object.entries(o[k] as Obj))
      if (!isNum(v)) this.err(`${path}.${k}.${kk}`, 'keine Zahl')
  }
}

const QUANTITIES = ['TON', 'TOF', 'Conversion', 'Konzentration']
/** Auswahl der Größen eines Diagramms: nur bekannte, ohne Doppelte, höchstens 3 */
function cleanQuantities(v: unknown): Quantity[] | undefined {
  if (!Array.isArray(v)) return undefined
  const q = [
    ...new Set(
      v.filter((x): x is Quantity => QUANTITIES.includes(x as string)),
    ),
  ].slice(0, 3)
  return q.length ? q : undefined
}

/** Abbildungs-Stil: nur bekannte Felder mit passendem Typ behalten (verhindert Code im SVG). */
export function cleanFigureStyle(v: unknown): FigureStyle | undefined {
  if (!isObj(v)) return undefined
  const out: Obj = {}
  for (const k of [
    'legendX',
    'legendY',
    'fontTicks',
    'fontLabels',
    'fontLegend',
    'width',
    'height',
    'lineWidth',
    'axisWidth',
  ])
    if (isNum(v[k])) out[k] = v[k]
  if (isStr(v.title)) out.title = v.title
  if (typeof v.errorBars === 'boolean') out.errorBars = v.errorBars
  if (
    ['auto', 'tl', 'tc', 'tr', 'bl', 'br', 'below', 'free', 'none'].includes(
      v.legend as string,
    )
  )
    out.legend = v.legend
  for (const ax of ['x', 'y', 'y2', 'y3']) {
    const a = v[ax]
    if (!isObj(a)) continue
    const o: Obj = {}
    for (const k of ['min', 'max', 'step']) if (isNum(a[k])) o[k] = a[k]
    if (isStr(a.label)) o.label = a.label
    out[ax] = o
  }
  if (isObj(v.series)) {
    const ser: Obj = {}
    for (const [key, s] of Object.entries(v.series)) {
      if (!isObj(s)) continue
      const o: Obj = {}
      if (isStr(s.name)) o.name = s.name
      if (isStr(s.color) && SAFE_COLOR.test(s.color)) o.color = s.color
      if (
        ['square', 'circle', 'triangle', 'diamond', 'none'].includes(
          s.marker as string,
        )
      )
        o.marker = s.marker
      if (['solid', 'dot', 'dash', 'none'].includes(s.line as string))
        o.line = s.line
      for (const b of ['filled', 'hidden'])
        if (typeof s[b] === 'boolean') o[b] = s[b]
      if (isNum(s.width)) o.width = s.width
      ser[key] = o
    }
    out.series = ser
  }
  return out as FigureStyle
}

function checkSubstance(c: Check, s: unknown, path: string) {
  if (!isObj(s)) return c.err(path, 'kein Objekt')
  c.str(s, 'id', path, true)
  c.str(s, 'name', path)
  c.num(s, 'mw', path)
  if (s.role === undefined) s.role = 'Additiv'
  c.oneOf(s, 'role', ROLES, path)
  if (s.state === undefined) s.state = 'fest'
  c.oneOf(s, 'state', ['fest', 'flüssig'], path)
  c.optNum(s, 'density', path)
  c.optNum(s, 'pKa', path)
  for (const k of ['note', 'cas', 'supplier', 'purity']) c.optStr(s, k, path)
}

function checkCalibration(v: unknown): Calibration | null {
  if (!isObj(v) || !isNum(v.a) || !isNum(v.b) || !isNum(v.c)) return null
  return { a: v.a, b: v.b, c: v.c, note: isStr(v.note) ? v.note : '' }
}

/** Chemotion-Uploads: nur vollständige Einträge mit https-Link behalten */
function cleanChemotion(e: Obj) {
  const out: { at: string; id: number; url: string; collection: string }[] = []
  for (const r of Array.isArray(e.chemotion) ? e.chemotion : [])
    if (isObj(r) && isStr(r.at) && Number.isInteger(r.id) && isStr(r.url) && /^https?:\/\//.test(r.url) && isStr(r.collection))
      out.push({ at: r.at, id: r.id as number, url: r.url, collection: r.collection })
  if (out.length) e.chemotion = out.slice(-50)
  else delete e.chemotion
}


/**
 * Prüft ein Experiment aus einer Datei. Gibt eine bereinigte Kopie zurück oder die Liste der Fehler.
 * Am Ende wird einmal Planung und Auswertung durchgerechnet – stürzt das ab, wird das Experiment ebenfalls abgelehnt.
 */
export function checkExperiment(
  raw: unknown,
  settings: Settings = defaultSettings(),
): { exp?: Experiment; errors: string[] } {
  const c = new Check()
  if (!isObj(raw)) return { errors: ['Experiment: kein Objekt'] }
  const e = structuredClone(raw) as Obj
  const P = 'Experiment'
  c.str(e, 'id', P, true)
  c.str(e, 'prefix', P)
  c.str(e, 'name', P, true)
  c.num(e, 'version', P)
  const now = new Date().toISOString()
  if (!isStr(e.created)) e.created = now
  if (!isStr(e.updated)) e.updated = e.created
  for (const k of ['question', 'goal', 'notes', 'results'])
    if (!isStr(e[k])) e[k] = ''
  cleanChemotion(e)
  e.showConversion = e.showConversion === true

  // Bedingungen
  if (!isObj(e.conditions)) c.err(`${P}.conditions`, 'fehlt')
  else {
    const co = e.conditions
    const p = `${P}.conditions`
    for (const k of [
      'cuvetteVolume',
      'orgFraction',
      'lightNm',
      'evalNm',
      'reserveCuvettes',
      'minMassMg',
    ])
      c.num(co, k, p)
    c.str(co, 'orgSolvent', p)
    c.str(co, 'aqSolvent', p)
    const t = c.arr(co, 'times', p)
    if (t && !t.every(isNum))
      c.err(`${p}.times`, 'enthält Werte, die keine Zahlen sind')
  }

  // Stoffe
  const subs = c.arr(e, 'substances', P) ?? []
  subs.forEach((s, i) => checkSubstance(c, s, `${P}.substances[${i}]`))
  const subIds = new Set(subs.filter(isObj).map((s) => s.id))

  // Zugabewege
  const sols = c.arr(e, 'solutions', P) ?? []
  sols.forEach((s, i) => {
    const p = `${P}.solutions[${i}]`
    if (!isObj(s)) return c.err(p, 'kein Objekt')
    c.str(s, 'id', p, true)
    c.oneOf(s, 'kind', SOL_KINDS, p)
    if (!isStr(s.label)) s.label = ''
    if (!isStr(s.name)) s.name = ''
    c.oneOf(s, 'phase', PHASES, p)
    if (s.kind === 'stock') {
      c.num(s, 'volPerCuvette', p)
      c.optNum(s, 'actualMg', p)
      c.optStr(s, 'leadId', p)
      c.numMap(s, 'coActualMg', p)
    } else if (s.kind === 'evap') {
      c.num(s, 'redissolveMl', p)
      c.optStr(s, 'flaskSolvent', p)
      ;(c.arr(s, 'members', p) ?? []).forEach((m, j) => {
        const pm = `${p}.members[${j}]`
        if (!isObj(m)) return c.err(pm, 'kein Objekt')
        c.str(m, 'componentId', pm, true)
        c.num(m, 'massMg', pm)
        c.num(m, 'flaskMl', pm)
      })
    } else if (s.kind === 'buffer') {
      c.num(s, 'pairVolume', p)
      c.optNum(s, 'actualAcidMg', p)
      c.optNum(s, 'actualBaseMg', p)
    }
  })
  const solIds = new Set(sols.filter(isObj).map((s) => s.id))

  // Komponenten
  const comps = c.arr(e, 'components', P) ?? []
  comps.forEach((k, i) => {
    const p = `${P}.components[${i}]`
    if (!isObj(k)) return c.err(p, 'kein Objekt')
    c.str(k, 'id', p, true)
    c.oneOf(k, 'kind', ['substance', 'buffer'], p)
    c.num(k, 'conc', p)
    c.oneOf(k, 'unit', UNITS, p)
    if (k.solutionId === undefined || k.solutionId === null) k.solutionId = ''
    c.str(k, 'solutionId', p)
    if (k.solutionId && !solIds.has(k.solutionId))
      c.err(
        `${p}.solutionId`,
        'verweist auf einen Zugabeweg, den es nicht gibt',
      )
    c.optNum(k, 'pH', p)
    c.optNum(k, 'pKa', p)
    c.optStr(k, 'name', p)
    const refs = k.kind === 'buffer' ? ['acidId', 'baseId'] : ['substanceId']
    for (const r of refs)
      if (!subIds.has(k[r]))
        c.err(
          `${p}.${r}`,
          'verweist auf einen Stoff, den es im Experiment nicht gibt',
        )
  })
  const compIds = new Set(comps.filter(isObj).map((k) => k.id))
  for (const [i, s] of sols.entries())
    if (isObj(s) && s.kind === 'evap' && Array.isArray(s.members))
      s.members.forEach((m, j) => {
        if (isObj(m) && !compIds.has(m.componentId))
          c.err(
            `${P}.solutions[${i}].members[${j}].componentId`,
            'verweist auf eine Komponente, die es nicht gibt',
          )
      })

  // Küvetten
  const cuvs = c.arr(e, 'cuvettes', P) ?? []
  cuvs.forEach((v, i) => {
    const p = `${P}.cuvettes[${i}]`
    if (!isObj(v)) return c.err(p, 'kein Objekt')
    c.str(v, 'id', p, true)
    c.num(v, 'no', p)
    for (const k of ['title', 'group', 'note']) if (!isStr(v[k])) v[k] = ''
    if (typeof v.irradiated !== 'boolean') v.irradiated = true
    c.numMap(v, 'conc', p)
    c.numMap(v, 'pH', p)
  })

  // Spektren
  const specs = c.arr(e, 'spectra', P) ?? []
  specs.forEach((s, i) => {
    const p = `${P}.spectra[${i}]`
    if (!isObj(s)) return c.err(p, 'kein Objekt')
    c.num(s, 'cuvetteNo', p)
    c.num(s, 'time', p)
    if (!isStr(s.file)) s.file = ''
    const x = c.arr(s, 'x', p)
    const y = c.arr(s, 'y', p)
    if (x && y) {
      if (x.length !== y.length)
        c.err(p, `x und y unterschiedlich lang (${x.length} / ${y.length})`)
      else if (!x.every(isNum) || !y.every(isNum))
        c.err(p, 'enthält Werte, die keine Zahlen sind')
    }
  })

  // Nebensachen
  if (!isObj(e.checks)) e.checks = {}
  else
    for (const [k, v] of Object.entries(e.checks))
      if (typeof v !== 'boolean') delete (e.checks as Obj)[k]
  e.calibration = checkCalibration(e.calibration) ?? {
    ...settings.calibration,
  }
  if (e.figures !== undefined) {
    const f: Obj = {}
    if (isObj(e.figures))
      for (const [k, v] of Object.entries(e.figures)) {
        const s = cleanFigureStyle(v)
        if (s) f[k] = s
      }
    e.figures = f
  }
  if (e.figureQuantities !== undefined) {
    const fq: Obj = {}
    if (isObj(e.figureQuantities))
      for (const k of ['tonTof', 'conversion']) {
        const q = cleanQuantities(e.figureQuantities[k])
        if (q) fq[k] = q
      }
    e.figureQuantities = fq
  }
  if (e.acceptedFileNames !== undefined)
    e.acceptedFileNames = Array.isArray(e.acceptedFileNames)
      ? e.acceptedFileNames.filter(isStr)
      : undefined
  if (e.dataset !== undefined)
    e.dataset = isObj(e.dataset)
      ? {
          title: isStr(e.dataset.title) ? e.dataset.title : undefined,
          description: isStr(e.dataset.description)
            ? e.dataset.description
            : undefined,
        }
      : undefined

  if (c.errors.length) return { errors: c.errors }

  // Probe-Rechnung: darf nicht abstürzen
  const exp = e as unknown as Experiment
  try {
    const plan = computePlan(exp, settings.pipettes)
    evaluateAll(exp, plan, settings.sdSample, settings.concBasis)
  } catch (err) {
    return {
      errors: [
        `Berechnung nicht möglich: ${err instanceof Error ? err.message : String(err)}`,
      ],
    }
  }
  return { exp, errors: [] }
}

const optNumField = (o: Obj, k: string) => {
  if (o[k] === null || (o[k] !== undefined && !isNum(o[k]))) delete o[k]
}

/** CV-Abbildung: nur bekannte Felder mit passendem Typ (Farben geprüft, damit kein Code ins SVG gelangt) */
export function cleanCvFigure(v: unknown): CvFigure | null {
  if (!isObj(v) || !isStr(v.id) || !v.id) return null
  const traces: CvTrace[] = []
  for (const t of Array.isArray(v.traces) ? v.traces : []) {
    if (!isObj(t) || !isStr(t.measId) || !isNum(t.scan)) continue
    const o: CvTrace = { measId: t.measId, scan: t.scan }
    if (isStr(t.expId) && t.expId) o.expId = t.expId
    if (isStr(t.name)) o.name = t.name
    if (isStr(t.color) && SAFE_COLOR.test(t.color)) o.color = t.color
    if (isNum(t.width) && t.width > 0 && t.width <= 30) o.width = t.width
    if (t.hidden === true) o.hidden = true
    traces.push(o)
  }
  const markers: CvMarker[] = []
  for (const m of Array.isArray(v.markers) ? v.markers : [])
    if (isObj(m) && isNum(m.E)) markers.push(isStr(m.text) && m.text ? { E: m.E, text: m.text } : { E: m.E })
  const f: CvFigure = {
    id: v.id,
    title: isStr(v.title) ? v.title : 'Abbildung',
    traces,
    layout: v.layout === 'stacked' ? 'stacked' : 'overlay',
    yMode: v.yMode === 'axis' ? 'axis' : 'scalebar',
    unit: v.unit === 'nA' || v.unit === 'mA' ? v.unit : 'µA',
    scaleBarPos: v.scaleBarPos === 'right' ? 'right' : 'left',
    markers,
    arrow: v.arrow !== false,
    legend: (['tl', 'tc', 'tr', 'bl', 'br', 'free', 'none'].includes(v.legend as string) ? v.legend : 'tc') as CvFigure['legend'],
    decimalComma: v.decimalComma === true,
    invert: v.invert === true,
  }
  if (v.ownScale === true) f.ownScale = true
  if (isObj(v.offsets)) {
    const o: Record<string, { dx: number; dy: number }> = {}
    for (const [k, d] of Object.entries(v.offsets))
      if (/^[\w:.\-]{1,40}$/.test(k) && isObj(d) && isNum(d.dx) && isNum(d.dy) && Math.abs(d.dx) <= 5000 && Math.abs(d.dy) <= 5000) o[k] = { dx: d.dx, dy: d.dy }
    if (Object.keys(o).length) f.offsets = o
  }
  if (isStr(v.xLabel)) f.xLabel = v.xLabel
  for (const k of ['scaleBar', 'xMin', 'xMax', 'xStep', 'legendX', 'legendY', 'fontTicks', 'fontLabels', 'fontLegend', 'lineWidth', 'axisWidth', 'height'] as const)
    if (isNum(v[k])) (f as unknown as Obj)[k] = v[k]
  return f
}

/** Prüft ein CV-Experiment; Messdaten müssen vollständig und zahlig sein, Peaks auf vorhandene Punkte zeigen. */
export function checkCvExperiment(raw: unknown): { exp?: CvExperiment; errors: string[] } {
  const c = new Check()
  if (!isObj(raw)) return { errors: ['Experiment: kein Objekt'] }
  const e = structuredClone(raw) as Obj
  const dpv = isObj(raw) && raw.kind === 'dpv'
  const P = dpv ? 'DPV-Experiment' : 'CV-Experiment'
  c.str(e, 'id', P, true)
  c.str(e, 'prefix', P)
  c.str(e, 'name', P, true)
  c.num(e, 'version', P)
  const now = new Date().toISOString()
  if (!isStr(e.created)) e.created = now
  if (!isStr(e.updated)) e.updated = e.created
  for (const k of ['question', 'notes', 'results']) if (!isStr(e[k])) e[k] = ''
  cleanChemotion(e)

  if (!isObj(e.params)) e.params = {}
  const p = e.params as Obj
  for (const k of ['solvent', 'electrolyte', 'compound', 'setup']) if (!isStr(p[k])) p[k] = ''
  if (p.halfCorr !== true) delete p.halfCorr
  for (const k of ['electrolyteConcM', 'electrolyteMassMg', 'electrolyteMw', 'compoundConcMM', 'compoundMassMg', 'compoundMw', 'volumeMl', 'scanRate', 'stepMV', 'modAmpMV', 'modTimeS', 'intervalS']) optNumField(p, k)

  const meas = c.arr(e, 'measurements', P) ?? []
  meas.forEach((m, i) => {
    const pm = `${P}.measurements[${i}]`
    if (!isObj(m)) return c.err(pm, 'kein Objekt')
    c.str(m, 'id', pm, true)
    if (!isStr(m.file)) m.file = ''
    if (!isStr(m.label)) m.label = isStr(m.file) ? m.file : ''
    if (!isStr(m.note)) m.note = ''
    optNumField(m, 'detectedScanRate')
    optNumField(m, 'detectedStepMV')
    optNumField(m, 'detectedIntervalS')
    ;(c.arr(m, 'scans', pm) ?? []).forEach((s, j) => {
      const ps = `${pm}.scans[${j}]`
      if (!isObj(s)) return c.err(ps, 'kein Objekt')
      c.num(s, 'no', ps)
      const E = c.arr(s, 'E', ps)
      const I = c.arr(s, 'I', ps)
      if (E && I) {
        if (E.length !== I.length) c.err(ps, `E und I unterschiedlich lang (${E.length} / ${I.length})`)
        else if (!E.every(isNum) || !I.every(isNum)) c.err(ps, 'enthält Werte, die keine Zahlen sind')
      }
    })
  })
  const scanLen = (measId: unknown, scan: unknown): number => {
    const m = meas.find((x) => isObj(x) && x.id === measId) as Obj | undefined
    const s = Array.isArray(m?.scans) ? (m.scans as unknown[]).find((x) => isObj(x) && x.no === scan) : undefined
    return isObj(s) && Array.isArray(s.E) ? s.E.length : -1
  }

  // Peaks auf nicht (mehr) vorhandene Datenpunkte werden still entfernt – sie lassen sich neu picken
  e.peaks = (Array.isArray(e.peaks) ? e.peaks : []).filter(
    (pk): pk is Obj =>
      isObj(pk) && isStr(pk.id) && isStr(pk.measId) && isNum(pk.scan) && isNum(pk.idx) && (pk.kind === 'ox' || pk.kind === 'red') && isNum(pk.couple) && pk.idx >= 0 && pk.idx < scanLen(pk.measId, pk.scan),
  )

  const fc = isObj(e.ferrocene) ? e.ferrocene : {}
  const f: Obj = {}
  if (isStr(fc.measId)) f.measId = fc.measId
  for (const k of ['scan', 'oxIdx', 'redIdx', 'manualV']) if (isNum(fc[k])) f[k] = fc[k]
  if (fc.useManual === true) f.useManual = true
  const len = scanLen(f.measId, f.scan)
  for (const k of ['oxIdx', 'redIdx']) if (f[k] !== undefined && !((f[k] as number) >= 0 && (f[k] as number) < len)) delete f[k]
  e.ferrocene = f

  e.figures = (Array.isArray(e.figures) ? e.figures : []).map(cleanCvFigure).filter(Boolean)
  if (e.acceptedFileNames !== undefined) e.acceptedFileNames = Array.isArray(e.acceptedFileNames) ? e.acceptedFileNames.filter(isStr) : undefined
  e.kind = dpv ? 'dpv' : 'cv'
  if (c.errors.length) return { errors: c.errors }
  return { exp: e as unknown as CvExperiment, errors: [] }
}

/** Experiment beliebigen Typs prüfen */
export function checkAnyExperiment(raw: unknown, settings: Settings = defaultSettings()): { exp?: AnyExperiment; errors: string[] } {
  if (isObj(raw) && (raw.kind === 'cv' || raw.kind === 'dpv')) return checkCvExperiment(raw)
  if (isObj(raw) && raw.kind !== undefined && raw.kind !== 'photo') return { errors: [`Unbekannter Experimenttyp „${String(raw.kind).slice(0, 20)}“ (neuere PhotoMol-Version?)`] }
  return checkExperiment(raw, settings)
}

export function checkComparison(raw: unknown): Comparison | null {
  if (!isObj(raw) || !isStr(raw.id) || !raw.id) return null
  const series = Array.isArray(raw.series)
    ? raw.series.filter(
        (s): s is Obj => isObj(s) && isStr(s.expId) && isStr(s.key),
      )
    : []
  return {
    id: raw.id,
    title: isStr(raw.title) ? raw.title : '',
    quantity: (['TON', 'TOF', 'Conversion', 'Konzentration'].includes(
      raw.quantity as string,
    )
      ? raw.quantity
      : 'TON') as Comparison['quantity'],
    showTOF: raw.showTOF === true,
    quantities: cleanQuantities(raw.quantities),
    series: series.map((s) => ({
      expId: s.expId as string,
      key: s.key as string,
      label: isStr(s.label) ? s.label : '',
    })),
    style: cleanFigureStyle(raw.style),
  }
}

export function checkSubstanceEntry(raw: unknown): Substance | null {
  const c = new Check()
  const s = structuredClone(raw)
  checkSubstance(c, s, 'Stoff')
  return c.errors.length ? null : (s as Substance)
}

export function checkPipette(raw: unknown): Pipette | null {
  if (
    !isObj(raw) ||
    !isStr(raw.id) ||
    !isStr(raw.name) ||
    !isNum(raw.minUL) ||
    !isNum(raw.maxUL)
  )
    return null
  return {
    id: raw.id,
    name: raw.name,
    type: raw.type === 'Hamilton' ? 'Hamilton' : 'Pipette',
    minUL: raw.minUL,
    maxUL: raw.maxUL,
  }
}

/** Einstellungen: Unbrauchbares wird durch Standardwerte ersetzt (Einstellungen sind keine Messdaten). */
export function checkSettings(raw: unknown): {
  settings: Settings
  dropped: number
} {
  const d = defaultSettings()
  if (!isObj(raw)) return { settings: d, dropped: 0 }
  let dropped = 0
  const keep = <T>(list: unknown, fn: (v: unknown) => T | null): T[] => {
    if (!Array.isArray(list)) return []
    const out: T[] = []
    for (const v of list) {
      const r = fn(v)
      if (r) out.push(r)
      else dropped++
    }
    return out
  }
  const defs: Obj = { ...d.defaults }
  if (isObj(raw.defaults))
    for (const [k, v] of Object.entries(d.defaults)) {
      const r = raw.defaults[k]
      if (k === 'times')
        defs.times = Array.isArray(r) && r.every(isNum) ? r : v
      else if (typeof r === typeof v && (typeof r !== 'number' || isNum(r)))
        defs[k] = r
    }
  const pub: Obj = { ...d.publication }
  if (isObj(raw.publication))
    for (const [k, v] of Object.entries(raw.publication))
      if (k in d.publication || k === 'excitationNm')
        if (isStr(v) || (k === 'excitationNm' && isNum(v))) pub[k] = v
  const settings: Settings = {
    substances: keep(raw.substances, checkSubstanceEntry),
    pipettes: keep(raw.pipettes, checkPipette),
    calibration: checkCalibration(raw.calibration) ?? d.calibration,
    defaults: defs as unknown as Settings['defaults'],
    experimentalTemplate: isStr(raw.experimentalTemplate)
      ? raw.experimentalTemplate
      : d.experimentalTemplate,
    figureWidthCm:
      isNum(raw.figureWidthCm) && raw.figureWidthCm > 0
        ? raw.figureWidthCm
        : d.figureWidthCm,
    sdSample: typeof raw.sdSample === 'boolean' ? raw.sdSample : d.sdSample,
    concBasis: raw.concBasis === 'actual' ? 'actual' : 'nominal',
    publication: pub as unknown as Settings['publication'],
  }
  return { settings, dropped }
}

export interface StateCheck {
  state: AppState
  /** Experimente, die nicht übernommen werden konnten (Rohdaten bleiben erhalten) */
  broken: { name: string; errors: string[]; raw: unknown }[]
  droppedOther: number
}

/** Ganzen Zustand prüfen (Browser-Speicher oder Gesamtsicherung). */
export function checkState(raw: unknown): StateCheck {
  if (!isObj(raw)) throw new Error('Kein gültiger PhotoMol-Zustand.')
  const { settings, dropped } = checkSettings(raw.settings)
  let droppedOther = dropped
  const experiments: AnyExperiment[] = []
  const broken: StateCheck['broken'] = []
  for (const r of Array.isArray(raw.experiments) ? raw.experiments : []) {
    const { exp, errors } = checkAnyExperiment(r, settings)
    if (exp) experiments.push(exp)
    else broken.push({ name: expLabel(r), errors, raw: r })
  }
  const comparisons: Comparison[] = []
  for (const r of Array.isArray(raw.comparisons) ? raw.comparisons : []) {
    const cmp = checkComparison(r)
    if (cmp) comparisons.push(cmp)
    else droppedOther++
  }
  return {
    state: { settings, experiments, comparisons },
    broken,
    droppedOther,
  }
}

export function expLabel(r: unknown): string {
  if (!isObj(r)) return '(unbekannt)'
  const name =
    [r.prefix, r.name].filter(isStr).join('-') ||
    (isStr(r.id) ? r.id : '(ohne Namen)')
  return isNum(r.version) ? `${name}-V${r.version}` : name
}

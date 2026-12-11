// Publikation nach FAIR: vollständige Datentabellen, ausführlicher Experimentalteil (Markdown, Englisch)
// und Datenpaket für ein Repository (z. B. Zenodo). Fehlende Angaben werden nie erfunden, sondern als
// „[fill in: …]“ markiert und in `missing` gesammelt.
import type { Experiment, PublicationMeta, Settings, Substance } from './types.ts'
import { componentRole, concUM, fractionAcid, bufferPKa, pHof, sortedCuvettes, substanceOf, variedComponents, type Addition, type Plan } from './calc.ts'
import type { CuvetteEval, GroupEval } from './evaluate.ts'
import { fmt, fmtSig, fromUM, fullName, ratioText } from './util.ts'
import type { ZipEntry } from './zip.ts'

export const SOFTWARE = 'PhotoMol 0.1.0 (browser prototype)'

// ---------- Tabellen mit Spaltenbeschreibung ----------

export type Cell = number | string | boolean | null

export interface Col {
  /** Spaltenname in CSV (ASCII, ohne Leerzeichen) */
  key: string
  /** Anzeige in Tabellen */
  label: string
  unit: string
  desc: string
  /** Nachkommastellen in der Anzeige (Markdown/Bildschirm); CSV hat volle Genauigkeit */
  digits?: number
}

export interface DataTable {
  file: string
  title: string
  desc: string
  cols: Col[]
  rows: Cell[][]
}

export interface Evaluation {
  cuvettes: CuvetteEval[]
  groups: GroupEval[]
}

/** Name einer Komponente für englische Texte: Puffer als „Säure/Base“ (der frei vergebene Name ist oft deutsch) */
function componentName(exp: Experiment, c: Experiment['components'][number]): string {
  if (c.kind === 'buffer') return `${substanceOf(exp, c.acidId)?.name ?? '?'}/${substanceOf(exp, c.baseId)?.name ?? '?'}`
  return substanceOf(exp, c.substanceId)?.name ?? '?'
}

const ROLE_EN: Record<string, string> = { PS: 'photosensitizer', CAT: 'catalyst', SED: 'sacrificial electron donor', Substrat: 'substrate', Additiv: 'additive' }
const unitAscii = (u: string) => u.replace('µ', 'u')
const slug = (s: string) => s.replace(/[^A-Za-z0-9+]+/g, '_').replace(/^_|_$/g, '')
const num = (v: number | null | undefined): number | null => (v === null || v === undefined || !Number.isFinite(v) ? null : v)

/** Konzentration mit passender Einheit */
export function concStr(um: number): string {
  if (!(um > 0)) return '–'
  if (um >= 1e5) return `${fmtSig(um / 1e6, 4)} M`
  if (um >= 100) return `${fmtSig(um / 1e3, 4)} mM`
  return `${fmtSig(um, 4)} µM`
}

/** CSV nach RFC 4180: Komma, Punkt als Dezimalzeichen, UTF-8, volle Genauigkeit */
export function tableCsv(t: DataTable): string {
  const cell = (c: Cell): string => {
    if (c === null) return ''
    if (typeof c === 'number') return Number.isFinite(c) ? String(+c.toPrecision(10)) : ''
    if (typeof c === 'boolean') return c ? 'true' : 'false'
    return /[",\n\r]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c
  }
  return [t.cols.map((c) => c.key).join(','), ...t.rows.map((r) => r.map(cell).join(','))].join('\n') + '\n'
}

/** Anzeige einer Zelle (gerundet) */
export function cellText(c: Cell, col: Col): string {
  if (c === null) return '–'
  if (typeof c === 'number') return Number.isFinite(c) ? (col.digits !== undefined ? fmt(c, col.digits) : fmtSig(c, 4)) : '–'
  if (typeof c === 'boolean') return c ? 'yes' : 'no'
  return c
}

export const colHeader = (c: Col) => (c.unit ? `${c.label} / ${c.unit}` : c.label)

/** Tab-getrennt zum Einfügen in Excel/Origin (Punkt als Dezimalzeichen, gerundet wie angezeigt) */
export function tableTsv(t: DataTable): string {
  return [t.cols.map(colHeader).join('\t'), ...t.rows.map((r) => r.map((c, i) => cellText(c, t.cols[i])).join('\t'))].join('\n')
}

export function tableMarkdown(t: DataTable): string {
  const esc = (s: string) => s.replace(/\|/g, '\\|').replace(/\*/g, '\\*')
  const head = `| ${t.cols.map((c) => esc(colHeader(c))).join(' | ')} |`
  const sep = `| ${t.cols.map((c) => (c.digits !== undefined ? '---:' : '---')).join(' | ')} |`
  const rows = t.rows.map((r) => `| ${r.map((c, i) => esc(cellText(c, t.cols[i]))).join(' | ')} |`)
  return [head, sep, ...rows].join('\n')
}

// ---------- Kontext: Platzhalter sammeln ----------

class Ctx {
  missing: string[] = []
  exp: Experiment
  plan: Plan
  meta: PublicationMeta
  library: Substance[]
  /** Stoffe ohne CAS/Hersteller/Reinheit */
  substMissing: string[] = []
  constructor(exp: Experiment, plan: Plan, meta: PublicationMeta, library: Substance[]) {
    this.exp = exp
    this.plan = plan
    this.meta = meta
    this.library = library
  }
  /** Wert oder Platzhalter; `de` beschreibt die Lücke für die Liste in der Oberfläche */
  fill(v: string | number | undefined, en: string, de: string): string {
    const s = v === undefined ? '' : String(v).trim()
    if (s) return s
    if (!this.missing.includes(de)) this.missing.push(de)
    return `[fill in: ${en}]`
  }
}

// ---------- Datentabellen ----------

/** Komponenten, die sich zwischen Küvetten unterscheiden – als Spalten in den Datentabellen */
function variedCols(exp: Experiment): { col: Col; value: (cvNo: number) => Cell }[] {
  return variedComponents(exp).map((v) => {
    const c = exp.components.find((x) => x.id === v.id)!
    const name = componentName(exp, c)
    const cv = (no: number) => exp.cuvettes.find((x) => x.no === no)
    if (v.pH) return { col: { key: `pH_${slug(name)}`, label: `pH (${name})`, unit: '', desc: `planned pH of ${name}`, digits: 2 }, value: (no) => pHof(c, cv(no)) }
    return {
      col: { key: `c_${slug(name)}_${unitAscii(c.unit)}`, label: `c(${name})`, unit: c.unit, desc: `planned concentration of ${name} in the cuvette` },
      value: (no) => fromUM(concUM(c, cv(no)), c.unit),
    }
  })
}

export function cuvetteDataTable(exp: Experiment, ev: Evaluation): DataTable {
  const nm = exp.conditions.evalNm
  const varied = variedCols(exp)
  const cols: Col[] = [
    { key: 'cuvette', label: 'Cuvette', unit: '', desc: 'cuvette number (K = Küvette)' },
    { key: 'replicate_group', label: 'Group', unit: '', desc: 'replicate group; cuvettes with the same group are averaged' },
    { key: 'irradiated', label: 'Irradiated', unit: '', desc: 'true = irradiated, false = dark control' },
    ...varied.map((v) => v.col),
    { key: 'time_min', label: 'Time', unit: 'min', desc: 'irradiation time', digits: 0 },
    { key: 'spectrum_file', label: 'Spectrum file', unit: '', desc: 'name of the imported spectrum file' },
    { key: `I_${nm}nm_au`, label: `I(${nm} nm)`, unit: 'a.u.', desc: `emission intensity at ${nm} nm (linear interpolation between data points if ${nm} nm is not a data point)`, digits: 2 },
    { key: 'c_NADH_uM', label: 'c(NADH)', unit: 'µM', desc: 'NADH concentration from the calibration polynomial', digits: 3 },
    { key: 'c_cat_used_uM', label: 'c(cat) used', unit: 'µM', desc: 'catalyst concentration used as TON denominator (planned or actual, see README)', digits: 4 },
    { key: 'c_substrate_used_uM', label: 'c(substrate) used', unit: 'µM', desc: 'substrate (NAD+) concentration used for the conversion', digits: 2 },
    { key: 'TON', label: 'TON', unit: '', desc: 'turnover number = c(NADH) / c(cat)', digits: 2 },
    { key: 'TON_norm', label: 'TON norm.', unit: '', desc: 'TON minus TON at 0 min of the same cuvette', digits: 2 },
    { key: 'TOF_norm_per_h', label: 'TOF norm.', unit: 'h⁻¹', desc: 'TON_norm / (time / 60); mean turnover frequency between 0 min and time', digits: 2 },
    { key: 'conversion_pct', label: 'Conversion', unit: '%', desc: 'c(NADH) / c(substrate) × 100', digits: 2 },
    { key: 'conversion_norm_pct', label: 'Conversion norm.', unit: '%', desc: 'conversion minus conversion at 0 min of the same cuvette', digits: 2 },
  ]
  const rows: Cell[][] = []
  for (const ce of ev.cuvettes) {
    const cv = ce.cuvette
    for (const r of ce.rows) {
      const sp = ce.spectra.find((s) => s.time === r.t)
      rows.push([
        `K${cv.no}`,
        cv.group.trim() || `K${cv.no}`,
        cv.irradiated,
        ...varied.map((v) => v.value(cv.no)),
        r.t,
        sp?.file ?? null,
        num(r.I),
        num(r.c),
        num(ce.catUM),
        num(ce.substrateUM),
        num(r.TON),
        num(r.TONn),
        num(r.TOFn),
        num(r.conv),
        num(r.convN),
      ])
    }
  }
  return { file: 'processed/data_per_cuvette.csv', title: 'Data per cuvette and time point', desc: 'All evaluated values for every cuvette and measurement time (long format: one row per spectrum).', cols, rows }
}

export function groupDataTable(exp: Experiment, ev: Evaluation, sdSample: boolean): DataTable {
  const varied = variedCols(exp)
  const sdTxt = sdSample ? 'sample standard deviation (n − 1)' : 'population standard deviation (n)'
  const pair = (key: string, label: string, unit: string, what: string, d: number): Col[] => [
    { key: `${key}_mean${unit ? `_${unit === 'h⁻¹' ? 'per_h' : unit === '%' ? 'pct' : unitAscii(unit)}` : ''}`, label: `${label} mean`, unit, desc: `mean of ${what} over the replicates`, digits: d },
    { key: `${key}_sd${unit ? `_${unit === 'h⁻¹' ? 'per_h' : unit === '%' ? 'pct' : unitAscii(unit)}` : ''}`, label: `${label} SD`, unit, desc: `${sdTxt} of ${what}; 0 if n = 1`, digits: d },
  ]
  const cols: Col[] = [
    { key: 'replicate_group', label: 'Group', unit: '', desc: 'replicate group' },
    { key: 'cuvettes', label: 'Cuvettes', unit: '', desc: 'cuvettes in this group (space separated)' },
    { key: 'irradiated', label: 'Irradiated', unit: '', desc: 'true = irradiated, false = dark control' },
    ...varied.map((v) => v.col),
    { key: 'time_min', label: 'Time', unit: 'min', desc: 'irradiation time', digits: 0 },
    { key: 'n', label: 'n', unit: '', desc: 'number of cuvettes measured at this time', digits: 0 },
    ...pair('c_NADH', 'c(NADH)', 'µM', 'c(NADH)', 3),
    ...pair('TON_norm', 'TON norm.', '', 'TON_norm', 2),
    ...pair('TOF_norm', 'TOF norm.', 'h⁻¹', 'TOF_norm', 2),
    ...pair('conversion_norm', 'Conv. norm.', '%', 'conversion_norm', 2),
  ]
  const rows: Cell[][] = []
  for (const g of ev.groups) {
    const first = g.cuvetteNos[0]
    for (const r of g.rows) {
      rows.push([
        g.key,
        g.cuvetteNos.map((n) => `K${n}`).join(' '),
        g.irradiated,
        ...varied.map((v) => v.value(first)),
        r.t,
        r.n,
        num(r.c.m),
        num(r.c.s),
        num(r.TONn.m),
        num(r.TONn.s),
        num(r.TOFn?.m),
        num(r.TOFn?.s),
        num(r.convN.m),
        num(r.convN.s),
      ])
    }
  }
  return { file: 'processed/data_per_group.csv', title: 'Mean values per replicate group and time point', desc: `Means and ${sdTxt} over the cuvettes of each replicate group.`, cols, rows }
}

/** Geplante und tatsächliche Konzentrationen je Küvette */
export function compositionTable(exp: Experiment, plan: Plan): DataTable {
  const cols: Col[] = [
    { key: 'cuvette', label: 'Cuvette', unit: '', desc: 'cuvette number' },
    { key: 'replicate_group', label: 'Group', unit: '', desc: 'replicate group' },
    { key: 'irradiated', label: 'Irradiated', unit: '', desc: 'true = irradiated, false = dark control' },
  ]
  const getters: ((cp: Plan['cuvettes'][number]) => Cell)[] = []
  for (const c of exp.components) {
    const name = componentName(exp, c)
    const u = c.unit
    cols.push({ key: `c_${slug(name)}_planned_${unitAscii(u)}`, label: `c(${name}) planned`, unit: u, desc: `planned concentration of ${name} (${ROLE_EN[componentRole(exp, c)] ?? 'component'})` })
    getters.push((cp) => fromUM(concUM(c, cp.cuvette), u))
    cols.push({ key: `c_${slug(name)}_actual_${unitAscii(u)}`, label: `c(${name}) actual`, unit: u, desc: `concentration of ${name} calculated from the stock concentrations and the pipetted volumes (evaporated aliquots rounded to 1 µL); equals the planned value where the stock solution was made up to its target concentration` })
    getters.push((cp) => num(cp.actualUM[c.id] !== undefined ? fromUM(cp.actualUM[c.id], u) : undefined))
    if (c.kind === 'buffer') {
      cols.push({ key: `pH_${slug(name)}`, label: `pH (${name})`, unit: '', desc: `planned pH, calculated (Henderson–Hasselbalch, pKa = ${fmtSig(bufferPKa(exp, c), 3)}), not measured`, digits: 2 })
      getters.push((cp) => pHof(c, cp.cuvette))
    }
  }
  const cond = exp.conditions
  cols.push(
    { key: `V_${slug(cond.orgSolvent)}_mL`, label: `V(${cond.orgSolvent})`, unit: 'mL', desc: `total volume of the organic phase (${cond.orgSolvent})`, digits: 3 },
    { key: `V_${slug(cond.aqSolvent)}_mL`, label: `V(${cond.aqSolvent})`, unit: 'mL', desc: `total volume of the aqueous phase (${cond.aqSolvent})`, digits: 3 },
    { key: 'V_total_mL', label: 'V total', unit: 'mL', desc: 'total volume in the cuvette', digits: 3 },
  )
  const rows = plan.cuvettes.map((cp) => {
    const org = cp.orgMl + Math.max(0, cp.fillOrg)
    const aq = cp.aqMl + Math.max(0, cp.fillAq)
    return [`K${cp.cuvette.no}`, cp.cuvette.group.trim() || `K${cp.cuvette.no}`, cp.cuvette.irradiated, ...getters.map((g) => g(cp)), org, aq, org + aq]
  })
  return { file: 'processed/composition_per_cuvette.csv', title: 'Composition of each cuvette', desc: 'Planned and actual concentrations of all components and the solvent volumes.', cols, rows }
}

/** Englische Bezeichnung eines Pipettierschritts */
function additionLabel(exp: Experiment, plan: Plan, a: Addition): string {
  const cond = exp.conditions
  const solv = a.phase === 'org' ? cond.orgSolvent : cond.aqSolvent
  if (a.kind === 'filler') return `${solv} (to volume)`
  if (a.kind === 'evap') return `${solv} with redissolved ${(a.evap ?? []).map((i) => i.name).join(' + ')}`
  if (a.kind === 'buffer') {
    const v = plan.vessels.find((x) => x.key === a.key)
    return `${v?.substance.name ?? a.text} stock`
  }
  if (a.kind === 'neat') {
    const c = exp.components.find((x) => x.solutionId === a.solutionId)
    return `${c ? componentName(exp, c) : a.text} (neat)`
  }
  const v = plan.vessels.find((x) => x.solutionId === a.solutionId)
  return v ? `${v.substance.name} stock${v.extras.length ? ` (+ ${v.extras.map((e) => e.name).join(', ')})` : ''}` : a.text
}

/** Pipettiervolumen je Küvette (Reihenfolge wie beim Befüllen) */
export function pipettingTable(exp: Experiment, plan: Plan): DataTable {
  const keys: { key: string; label: string }[] = []
  const evapCols: { id: string; name: string }[] = []
  for (const cp of plan.cuvettes)
    for (const a of cp.additions) {
      if (!keys.some((k) => k.key === a.key)) keys.push({ key: a.key, label: additionLabel(exp, plan, a) })
      for (const it of a.evap ?? []) if (!evapCols.some((e) => e.id === it.componentId)) evapCols.push({ id: it.componentId, name: it.name })
    }
  const cols: Col[] = [
    { key: 'cuvette', label: 'Cuvette', unit: '', desc: 'cuvette number' },
    ...evapCols.map((e) => ({ key: `aliquot_${slug(e.name)}_uL`, label: `${e.name} aliquot`, unit: 'µL', desc: `volume of the ${e.name} stock solution evaporated in the vial for this cuvette (rounded to 1 µL)`, digits: 0 })),
    ...keys.map((k, i) => ({ key: `step${i + 1}_${slug(k.label)}_mL`, label: `${i + 1}. ${k.label}`, unit: 'mL', desc: `step ${i + 1}: volume of ${k.label} added to the cuvette`, digits: 3 })),
  ]
  const rows = plan.cuvettes.map((cp) => {
    const evap = cp.additions.flatMap((a) => a.evap ?? [])
    return [
      `K${cp.cuvette.no}`,
      ...evapCols.map((e) => num(evap.find((x) => x.componentId === e.id)?.ul)),
      ...keys.map((k) => {
        const a = cp.additions.find((x) => x.key === k.key)
        return a ? a.volMl : 0
      }),
    ]
  })
  return { file: 'processed/pipetting_per_cuvette.csv', title: 'Pipetting scheme', desc: 'Volumes added to each cuvette, in the order of addition (columns from left to right).', cols, rows }
}

export function stockTable(exp: Experiment, plan: Plan): DataTable {
  const cols: Col[] = [
    { key: 'solution', label: 'Solution', unit: '', desc: 'name of the stock solution' },
    { key: 'substance', label: 'Substance', unit: '', desc: 'weighed substance' },
    { key: 'MW_g_per_mol', label: 'M', unit: 'g/mol', desc: 'molar mass used for the calculation', digits: 2 },
    { key: 'mass_planned_mg', label: 'm planned', unit: 'mg', desc: 'suggested mass (planning value)', digits: 3 },
    { key: 'mass_weighed_mg', label: 'm weighed', unit: 'mg', desc: 'actually weighed mass; empty if not weighed', digits: 3 },
    { key: 'solvent', label: 'Solvent', unit: '', desc: 'solvent' },
    { key: 'solvent_volume_mL', label: 'V solvent', unit: 'mL', desc: 'solvent added (calculated from the weighed mass, or from the planned mass if not weighed); for evaporation stocks: volume of the volumetric flask', digits: 3 },
    { key: 'c_stock_uM', label: 'c(stock)', unit: 'µM', desc: 'concentration of the stock solution' },
    { key: 'volume_used_mL', label: 'V used', unit: 'mL', desc: 'volume taken for all cuvettes together', digits: 3 },
    { key: 'type', label: 'Type', unit: '', desc: 'stock = weighed and dissolved in the glovebox; buffer = acid/base pair; evaporation = volumetric flask, aliquots evaporated' },
  ]
  const rows: Cell[][] = []
  for (const v of plan.vessels) {
    const sol = exp.solutions.find((s) => s.id === v.solutionId)
    rows.push([sol?.name ?? v.label, v.substance.name, v.substance.mw, v.suggestedMg, num(v.actualMg), v.solventName, v.solventMl, v.stockUM, v.usedMl, sol?.kind === 'buffer' ? 'buffer' : 'stock'])
    for (const e of v.extras)
      rows.push([sol?.name ?? v.label, e.name, substanceOf(exp, exp.components.find((c) => c.id === e.componentId)?.substanceId)?.mw ?? null, e.liquid ? null : num(e.suggestedMg), e.liquid ? null : num(e.actualMg), e.liquid ? `${fmtSig(e.ul ?? 0, 4)} µL neat` : '(same solution)', null, e.actualStockUM, v.usedMl, 'stock'])
  }
  for (const s of plan.evapStocks) {
    const sol = exp.solutions.find((x) => x.id === s.solutionId)
    rows.push([sol?.name ?? '', s.substance.name, s.substance.mw, null, s.massMg, sol?.kind === 'evap' ? (sol.flaskSolvent ?? null) : null, s.flaskMl, s.stockUM, s.totalUL / 1000, 'evaporation'])
  }
  return { file: 'processed/stock_solutions.csv', title: 'Stock solutions', desc: 'Weighed masses, solvent volumes and concentrations of all stock solutions.', cols, rows }
}

// ---------- Ausführlicher Experimentalteil ----------

function materialLine(ctx: Ctx, own: Substance, roles: string[]): string {
  // CAS, Hersteller, Reinheit ändern keine Rechnung – fehlen sie in der Kopie im Experiment, gilt die Bibliothek
  const lib = ctx.library.find((x) => x.id === own.id) ?? ctx.library.find((x) => x.name === own.name)
  const s: Substance = { ...own, cas: own.cas || lib?.cas, supplier: own.supplier || lib?.supplier, purity: own.purity || lib?.purity }
  const extra = [s.cas ? `CAS ${s.cas}` : '', s.supplier ?? '', s.purity ?? ''].filter((x) => x.trim())
  if (!s.cas || !s.supplier || !s.purity) ctx.substMissing.push(s.name)
  const info = extra.length ? extra.join(', ') : '[fill in: CAS, supplier, purity]'
  return `- \u0001${s.name}\u0001 – ${roles.join(', ')}; M = ${fmtSig(s.mw, 6)} g/mol; ${info}`
}

function massText(ctx: Ctx, label: string, actual: number | undefined, suggested: number): string {
  if (actual !== undefined) return `${fmt(actual, 2)} mg`
  ctx.missing.push(`${label}: tatsächliche Einwaage fehlt (Einwaage & Vorbereitung)`)
  return `[not weighed – planned ≥ ${fmt(suggested, 2)} mg]`
}

const listJoin = (xs: string[]) => (xs.length <= 1 ? (xs[0] ?? '') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`)

function experimentalBody(ctx: Ctx, settings: Settings, ev: Evaluation | null): string {
  const { exp, plan, meta } = ctx
  const c = exp.conditions
  const out: string[] = []
  const cuvs = sortedCuvettes(exp)

  // Materialien
  out.push('### Materials')
  const used = new Map<string, string[]>()
  for (const comp of exp.components) {
    const ids = comp.kind === 'buffer' ? [comp.acidId, comp.baseId] : [comp.substanceId]
    for (const id of ids) {
      if (!id) continue
      const role = comp.kind === 'buffer' ? `${ROLE_EN.SED} (${componentName(exp, comp)} buffer)` : (ROLE_EN[componentRole(exp, comp)] ?? 'component')
      used.set(id, [...(used.get(id) ?? []), role])
    }
  }
  for (const [id, roles] of used) {
    const s = substanceOf(exp, id)
    if (s) out.push(materialLine(ctx, s, [...new Set(roles)]))
  }
  if (ctx.substMissing.length) ctx.missing.push(`CAS, Hersteller oder Reinheit fehlt bei: ${ctx.substMissing.join(', ')} (Stoffbibliothek)`)
  out.push(`- Solvents: ${c.orgSolvent}, ${c.aqSolvent} – ${ctx.fill(meta.solvents, 'grade, supplier, degassing/drying', 'Lösungsmittel: Qualität, Hersteller, Entgasen')}`)
  out.push('')

  // Stammlösungen
  out.push('### Preparation of stock solutions')
  out.push(`All solutions that were made up inside the glovebox were prepared under ${ctx.fill(meta.atmosphere, 'glovebox atmosphere', 'Glovebox-Atmosphäre')}. Masses are the weighed values; solvent volumes were calculated from them to obtain the target concentration.`)
  out.push('')
  for (const sol of exp.solutions) {
    if (sol.kind === 'stock') {
      const v = plan.vessels.find((x) => x.solutionId === sol.id)
      if (!v) continue
      const n = (v.actualMg ?? v.suggestedMg) / v.substance.mw * 1000
      const extras = v.extras.map((e) => (e.liquid ? `${e.name} (${fmtSig(e.ul ?? 0, 4)} µL)` : `${e.name} (${massText(ctx, `${sol.name}: ${e.name}`, e.actualMg, e.suggestedMg ?? 0)})`))
      const extrasConc = v.extras.map((e) => `${concStr(e.actualStockUM)} ${e.name}`)
      out.push(
        `\u0001Stock solution of ${[v.substance.name, ...v.extras.map((e) => e.name)].join(' and ')}.\u0001 ${v.substance.name} (${massText(ctx, `${sol.name}: ${v.substance.name}`, v.actualMg, v.suggestedMg)}, ${fmtSig(n, 4)} µmol)${extras.length ? ` and ${listJoin(extras)}` : ''} ${extras.length ? 'were' : 'was'} dissolved in ${fmt(v.solventMl, 3)} mL ${v.solventName} inside the glovebox to give a ${concStr(v.stockUM)} solution of ${v.substance.name}${extrasConc.length ? ` (${extrasConc.join(', ')})` : ''}. Of this solution, ${fmt(sol.volPerCuvette, 3)} mL per cuvette was used at the standard concentration (${fmt(v.usedMl, 3)} mL in total).`,
      )
      out.push('')
    } else if (sol.kind === 'buffer') {
      const va = plan.vessels.find((x) => x.key === `${sol.id}:acid`)
      const vb = plan.vessels.find((x) => x.key === `${sol.id}:base`)
      const b = exp.components.find((x) => x.solutionId === sol.id && x.kind === 'buffer')
      if (!va || !vb || !b) continue
      const pKa = bufferPKa(exp, b)
      const pHs = [...new Set(cuvs.map((cv) => pHof(b, cv)))].sort((x, y) => x - y)
      const concs = [...new Set(cuvs.map((cv) => concUM(b, cv)))]
      const fa = fractionAcid(pHs[0], pKa)
      const pair = sol.pairVolume
      const mixText =
        pHs.length === 1 && concs.length === 1
          ? `For each cuvette, ${fmt(pair * fa, 3)} mL of the ${va.substance.name} stock and ${fmt(pair * (1 - fa), 3)} mL of the ${vb.substance.name} stock (${fmt(pair, 3)} mL in total) were added, giving ${concStr(concs[0])} ${componentName(exp, b)} in the cuvette at a calculated pH of ${fmtSig(pHs[0], 3)}.`
          : `For each cuvette, the volumes of both stocks listed in the pipetting table (${fmt(pair, 3)} mL in total at the standard concentration) were added for calculated pH values of ${pHs.map((p) => fmtSig(p, 3)).join(', ')}.`
      out.push(
        `\u0001${va.substance.name} and ${vb.substance.name} stock solutions.\u0001 ${va.substance.name} (${massText(ctx, `${sol.name}: ${va.substance.name}`, va.actualMg, va.suggestedMg)}) and ${vb.substance.name} (${massText(ctx, `${sol.name}: ${vb.substance.name}`, vb.actualMg, vb.suggestedMg)}) were weighed into separate vials and dissolved inside the glovebox in ${fmt(va.solventMl, 3)} mL and ${fmt(vb.solventMl, 3)} mL ${va.solventName}, respectively, giving two stock solutions of equal concentration (${concStr(va.stockUM)}). ${mixText} The acid/base ratio was calculated with the Henderson–Hasselbalch equation, V(acid)/V(total) = 1/(1 + 10^(pH − pKa)), with pKa = ${fmtSig(pKa, 3)}; the stated pH is this calculated value.`,
      )
      out.push('')
    } else if (sol.kind === 'evap') {
      const stocks = plan.evapStocks.filter((s) => s.solutionId === sol.id)
      if (!stocks.length) continue
      const solv = sol.phase === 'org' ? c.orgSolvent : c.aqSolvent
      const parts = stocks.map((s) => `${s.substance.name} (${fmt(s.massMg, 2)} mg in ${fmtSig(s.flaskMl, 4)} mL, ${concStr(s.stockUM)})`)
      out.push(
        `\u0001Evaporated aliquots of ${listJoin(stocks.map((x) => x.substance.name))}.\u0001 Stock solutions of ${listJoin(parts)} were prepared in volumetric flasks (solvent: ${ctx.fill(sol.flaskSolvent, 'solvent of the volumetric-flask stock solutions', `${sol.name}: Lösungsmittel der Messkolben (Planung → Zugabewege)`)}). For each cuvette, the aliquots given in the pipetting table (Hamilton syringe, rounded to 1 µL) were combined in a separate vial and the solvent was evaporated (${ctx.fill(meta.evaporation, 'evaporation conditions', 'Eindampfen: Bedingungen')}). Inside the glovebox, the residue was dissolved in ${fmt(sol.redissolveMl, 3)} mL ${solv} and transferred completely into the cuvette.`,
      )
      out.push('')
    } else if (sol.kind === 'neat') {
      const comp = exp.components.find((x) => x.solutionId === sol.id)
      const s = comp && substanceOf(exp, comp.substanceId)
      if (!comp || !s) continue
      out.push(`\u0001${s.name}\u0001 was added neat (ρ = ${s.density ? `${fmtSig(s.density, 4)} g/mL` : '[fill in: density]'}); volumes see pipetting table.`)
      out.push('')
    }
  }

  // Küvetten
  out.push('### Sample preparation')
  const first = plan.cuvettes[0]
  const order = first ? first.additions.filter((a) => a.volMl > 5e-7).map((a) => additionLabel(exp, plan, a)) : []
  out.push(
    `${cuvs.length} cuvette${cuvs.length === 1 ? '' : 's'} (${ctx.fill(meta.cuvetteType, 'cuvette type, path length, screw cap/septum', 'Küvettentyp und Verschluss')}) were filled inside the glovebox with a total volume of ${fmtSig(c.cuvetteVolume, 4)} mL ${c.orgSolvent}/${c.aqSolvent} ${ratioText(c.orgFraction)} (v/v)${order.length ? `, in the following order: ${order.map((o, i) => `(${i + 1}) ${o}`).join(', ')}` : ''}. The cuvettes were sealed with screw caps before they were taken out of the glovebox. Volumes and the resulting concentrations of every cuvette are given in Tables 1 and 2${exp.cuvettes.some((cv) => cv.group.trim()) ? '; cuvettes with the same group name are replicates' : ''}.`,
  )
  const std = exp.components.map((comp) => `${componentName(exp, comp)} ${fmtSig(comp.conc, 4)} ${comp.unit}${comp.kind === 'buffer' ? ` (pH ${fmtSig(comp.pH ?? 7, 3)})` : ''}`)
  out.push('')
  out.push(`Standard concentrations in the cuvette: ${std.join(', ')}.`)
  out.push('')

  // Bestrahlung und Messung
  out.push('### Irradiation and fluorescence measurements')
  const irr = cuvs.filter((cv) => cv.irradiated).map((cv) => `K${cv.no}`)
  const dark = cuvs.filter((cv) => !cv.irradiated).map((cv) => `K${cv.no}`)
  const exc = meta.excitationNm ? `λex = ${meta.excitationNm} nm` : ctx.fill(undefined, 'excitation wavelength', 'Anregungswellenlänge')
  out.push(
    `${irr.length ? `Cuvette${irr.length === 1 ? '' : 's'} ${listJoin(irr)} ${irr.length === 1 ? 'was' : 'were'} irradiated at ${c.lightNm} nm (${ctx.fill(meta.lightSource, 'light source, power, distance', 'Lichtquelle')}).` : ''}${dark.length ? ` Cuvette${dark.length === 1 ? '' : 's'} ${listJoin(dark)} ${dark.length === 1 ? 'was' : 'were'} not irradiated (dark control${dark.length === 1 ? '' : 's'}).` : ''} Emission spectra were recorded after ${c.times.join(', ')} min of irradiation on ${ctx.fill(meta.spectrometer, 'fluorescence spectrometer', 'Fluoreszenzspektrometer')} (${exc}; ${ctx.fill(meta.measurement, 'slit widths, scan range, integration time', 'Messparameter (Spalt, Bereich …)')}) at ${ctx.fill(meta.temperature, 'temperature', 'Temperatur')}.`,
  )
  out.push('')

  // Auswertung
  out.push('### Data evaluation')
  const cal = exp.calibration
  const basis = settings.concBasis === 'actual' ? 'actual catalyst and substrate concentrations calculated from the weighed masses and the pipetted (rounded) volumes' : 'planned (nominal) catalyst and substrate concentrations'
  out.push(
    [
      `The emission intensity I at ${c.evalNm} nm was read from every spectrum (linear interpolation between neighbouring data points where necessary). The NADH concentration was calculated with the calibration polynomial c(NADH) / µM = a·I² + b·I + c with a = ${cal.a}, b = ${cal.b}, c = ${cal.c}.`,
      `Turnover numbers were calculated as TON = c(NADH) / c(catalyst) and the conversion as c(NADH) / c(NAD⁺) × 100 %, both with the ${basis}.`,
      `Normalised values were obtained by subtracting the value of the 0 min spectrum of the same cuvette (TON_norm(0 min) = 0). The turnover frequency is the mean value between 0 min and t: TOF_norm = TON_norm / (t / 60 min) in h⁻¹.`,
      `For replicate groups, the mean and the ${settings.sdSample ? 'sample standard deviation (n − 1)' : 'population standard deviation (n)'} are reported; n is given in the tables.`,
      `All calculations were done with ${SOFTWARE}.`,
    ].join(' '),
  )
  out.push('')
  if (ev && !ev.cuvettes.some((x) => x.rows.length)) ctx.missing.push('Noch keine Messdaten ausgewertet')
  // Sternchen in Namen (z. B. PhenRhCp*) für Markdown maskieren, dann Fettschrift-Marker einsetzen
  return out.join('\n').replace(/\*/g, '\\*').replace(/\u0001/g, '**')
}

// ---------- Markdown-Dokument (Experimentalteil + alle Tabellen) ----------

export interface Report {
  markdown: string
  /** nur der Experimentalteil (ohne Tabellen) */
  experimental: string
  tables: DataTable[]
  missing: string[]
}

export function buildReport(exp: Experiment, plan: Plan, ev: Evaluation, settings: Settings): Report {
  const ctx = new Ctx(exp, plan, settings.publication, settings.substances)
  const body = experimentalBody(ctx, settings, ev)
  const tables = [pipettingTable(exp, plan), compositionTable(exp, plan), stockTable(exp, plan), groupDataTable(exp, ev, settings.sdSample), cuvetteDataTable(exp, ev)]
  const md: string[] = []
  md.push(`# ${fullName(exp)} – Experimental section and data`)
  md.push('')
  md.push(`Generated with ${SOFTWARE} on ${new Date().toISOString().slice(0, 10)}. Text in [fill in: …] still has to be completed.`)
  md.push('')
  md.push('## Experimental section')
  md.push('')
  md.push(body)
  md.push('## Tables')
  md.push('')
  tables.forEach((t, i) => {
    md.push(`### Table ${i + 1}. ${t.title}`)
    md.push('')
    md.push(t.desc)
    md.push('')
    md.push(t.rows.length ? tableMarkdown(t) : '_no data_')
    md.push('')
  })
  return { markdown: md.join('\n'), experimental: body, tables, missing: ctx.missing }
}

// ---------- Datenpaket (Repository, FAIR) ----------

export interface Author {
  name: string
  affiliation: string
  orcid: string
}

export function parseAuthors(text: string): Author[] {
  return text
    .split(/\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => {
      const [name = '', affiliation = '', orcid = ''] = l.split(';').map((x) => x.trim())
      return { name, affiliation, orcid }
    })
}

export interface DatasetFigure {
  /** Dateiname ohne Ordner, z. B. „TON_TOF.svg“ */
  file: string
  title: string
  data: string | Uint8Array
}

export interface DatasetInput {
  exp: Experiment
  plan: Plan
  ev: Evaluation
  settings: Settings
  figures: DatasetFigure[]
  /** vom Nutzer beim Export hinzugefügte Originaldateien des Messgeräts */
  originals: { name: string; data: Uint8Array }[]
  title: string
  description: string
  now?: Date
}

export interface Dataset {
  root: string
  entries: ZipEntry[]
  missing: string[]
}

async function sha256(data: string | Uint8Array): Promise<string> {
  const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : data
  const h = await crypto.subtle.digest('SHA-256', bytes as BufferSource)
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

const spectrumBase = (exp: Experiment, file: string | undefined, no: number, t: number) => (file ? file.replace(/\.[A-Za-z0-9]+$/, '') : `${fullName(exp)}-K${no}-${t}min`)

export function defaultDatasetTitle(exp: Experiment): string {
  return `Photocatalytic NAD+ reduction to NADH – ${fullName(exp)}: raw and processed data`
}

/** Beschreibung aus den Daten des Experiments (nur Fakten aus dem Plan) */
export function defaultDatasetDescription(exp: Experiment): string {
  const c = exp.conditions
  const comps = exp.components.map((x) => `${componentName(exp, x)} (${ROLE_EN[componentRole(exp, x)] ?? 'component'})`)
  const n = exp.cuvettes.length
  const dark = exp.cuvettes.filter((cv) => !cv.irradiated).length
  return [
    `Emission spectra and evaluated data of the photocatalytic reduction of NAD+ to NADH, experiment ${fullName(exp)}.`,
    `${n} cuvette${n === 1 ? '' : 's'}${dark ? ` (${dark} dark control${dark === 1 ? '' : 's'})` : ''} in ${c.orgSolvent}/${c.aqSolvent} ${ratioText(c.orgFraction)} (v/v), ${fmtSig(c.cuvetteVolume, 4)} mL each; irradiation at ${c.lightNm} nm; spectra after ${c.times.join(', ')} min.`,
    `Components: ${comps.join(', ')}.`,
    'The dataset contains the spectra, the evaluated data per cuvette and per replicate group (NADH concentration, TON, TOF, conversion), the composition and pipetting scheme, the stock solutions, the calibration, figures and a detailed experimental section.',
  ].join(' ')
}

export async function buildDataset(inp: DatasetInput): Promise<Dataset> {
  const { exp, plan, ev, settings } = inp
  const meta = settings.publication
  const now = inp.now ?? new Date()
  const root = `${fullName(exp)}_dataset`
  const report = buildReport(exp, plan, ev, settings)
  const missing = [...report.missing]
  const authors = parseAuthors(meta.authors)
  if (!authors.length) missing.unshift('Autor:innen (Einstellungen → Publikation & Daten)')
  if (!meta.license.trim()) missing.push('Lizenz')
  if (!inp.originals.length) missing.push('Original-Messdateien nicht hinzugefügt (nur eingelesene Spektren im Paket)')

  const files: { path: string; data: string | Uint8Array; desc: string }[] = []
  const add = (path: string, data: string | Uint8Array, desc: string) => files.push({ path, data, desc })

  add('experimental.md', report.markdown, 'Detailed experimental section (materials, stock solutions, sample preparation, measurement, evaluation) with all tables.')
  for (const t of report.tables) add(t.file, tableCsv(t), t.desc)
  add(
    'processed/calibration.csv',
    `quantity,value,unit,description\na,${exp.calibration.a},µM/a.u.²,coefficient of I² in c(NADH) = a·I² + b·I + c\nb,${exp.calibration.b},µM/a.u.,coefficient of I\nc,${exp.calibration.c},µM,constant\nlambda_eval,${exp.conditions.evalNm},nm,wavelength at which I was read\n`,
    'Calibration polynomial used to convert intensity into NADH concentration.',
  )

  // Spektren (aus dem Import, neu geschrieben)
  const spectra = [...exp.spectra].sort((a, b) => a.cuvetteNo - b.cuvetteNo || a.time - b.time)
  for (const sp of spectra) {
    const base = spectrumBase(exp, sp.file, sp.cuvetteNo, sp.time)
    add(`spectra/${base}.csv`, 'wavelength_nm,intensity_au\n' + sp.x.map((x, i) => `${x},${sp.y[i]}`).join('\n') + '\n', `Emission spectrum of cuvette K${sp.cuvetteNo} after ${sp.time} min (wavelength / nm, intensity / a.u.).`)
  }
  // Originaldateien
  const seen = new Set<string>()
  for (const o of inp.originals) {
    if (seen.has(o.name)) continue
    seen.add(o.name)
    add(`raw/${o.name}`, o.data, 'Original file as provided by the user (unchanged).')
  }
  for (const f of inp.figures) add(`figures/${f.file}`, f.data, f.title)

  // maschinenlesbares Experiment (ohne Spektren-Rohwerte, die liegen in spectra/)
  const expJson = {
    format: 'PhotoMol experiment',
    formatVersion: 1,
    software: SOFTWARE,
    exported: now.toISOString(),
    evaluation: { concBasis: settings.concBasis, sdSample: settings.sdSample },
    experiment: { ...exp, checks: undefined, spectra: exp.spectra.map((s) => ({ cuvetteNo: s.cuvetteNo, time: s.time, file: s.file, points: s.x.length, csv: `spectra/${spectrumBase(exp, s.file, s.cuvetteNo, s.time)}.csv` })) },
  }
  add('experiment.json', JSON.stringify(expJson, null, 2), 'Complete machine-readable record of the experiment (plan, substances, conditions, weighed masses, calibration) as used by PhotoMol.')

  const keywords = meta.keywords
    .split(/[,;]/)
    .map((k) => k.trim())
    .filter(Boolean)
  const metadata = {
    title: inp.title,
    resource_type: 'dataset',
    creators: authors.map((a) => ({ name: a.name, affiliation: a.affiliation || undefined, orcid: a.orcid || undefined })),
    description: inp.description,
    keywords,
    license: meta.license,
    version: `V${exp.version}`,
    experiment_id: fullName(exp),
    date_created: exp.created,
    date_exported: now.toISOString(),
    software: SOFTWARE,
  }
  add('metadata.json', JSON.stringify(metadata, null, 2), 'Dataset metadata (title, creators, description, keywords, licence) in machine-readable form.')

  const readme = datasetReadme(inp, report.tables, files, authors, keywords, missing, now)
  const all: { path: string; data: string | Uint8Array }[] = [{ path: 'README.md', data: readme }, ...files]
  const sums: string[] = []
  for (const f of all) sums.push(`${await sha256(f.data)}  ${f.path}`)
  all.push({ path: 'MANIFEST-sha256.txt', data: sums.join('\n') + '\n' })
  return { root, entries: all.map((f) => ({ path: `${root}/${f.path}`, data: f.data })), missing }
}

function datasetReadme(inp: DatasetInput, tables: DataTable[], files: { path: string; desc: string }[], authors: Author[], keywords: string[], missing: string[], now: Date): string {
  const { exp, settings } = inp
  const meta = settings.publication
  const r: string[] = []
  r.push(`# ${inp.title}`)
  r.push('')
  r.push(`**Experiment:** ${fullName(exp)}  `)
  r.push(`**Creators:** ${authors.length ? authors.map((a) => `${a.name}${a.affiliation ? ` (${a.affiliation})` : ''}${a.orcid ? `, ORCID ${a.orcid}` : ''}`).join('; ') : '[fill in]'}  `)
  r.push(`**Licence:** ${meta.license || '[fill in]'}  `)
  r.push(`**Keywords:** ${keywords.length ? keywords.join(', ') : '[fill in]'}  `)
  r.push(`**Created:** ${exp.created.slice(0, 10)} · **Exported:** ${now.toISOString().slice(0, 10)} with ${SOFTWARE}`)
  r.push('')
  r.push('## Description')
  r.push('')
  r.push(inp.description || '[fill in]')
  r.push('')
  r.push('## Contents')
  r.push('')
  r.push('| Path | Content |')
  r.push('| --- | --- |')
  r.push('| README.md | This file: overview, file list, column descriptions. |')
  const folders: Record<string, string> = {
    'spectra/': 'Emission spectra as imported into PhotoMol, one CSV per cuvette and time point (columns wavelength_nm, intensity_au). These files were re-written from the imported data; headers of the instrument files are not contained.',
    'raw/': 'Original files (instrument files, conversions, script outputs), unchanged, as added by the user.',
    'figures/': 'Figures (SVG = vector, PNG = 600 dpi) as shown in the publication.',
  }
  const shown = new Set<string>()
  for (const f of files) {
    const folder = Object.keys(folders).find((k) => f.path.startsWith(k))
    if (folder) {
      if (shown.has(folder)) continue
      shown.add(folder)
      const n = files.filter((x) => x.path.startsWith(folder)).length
      r.push(`| ${folder} (${n} files) | ${folders[folder]} |`)
    } else r.push(`| ${f.path} | ${f.desc} |`)
  }
  r.push('| MANIFEST-sha256.txt | SHA-256 checksums of all files for integrity checks. |')
  r.push('')
  if (!inp.originals.length) {
    r.push('> Note: the original instrument files (.sp) are not part of this package. The spectra in `spectra/` contain the same wavelength/intensity values as imported into PhotoMol.')
    r.push('')
  }
  r.push('## File naming')
  r.push('')
  r.push(`Spectra are named \`<prefix>-<experiment>-V<version>-K<cuvette>-<time>min\`, e.g. \`${fullName(exp)}-K1-0min\`: K = cuvette (Küvette) number, time = irradiation time in minutes.`)
  r.push('')
  r.push('## Methods')
  r.push('')
  r.push('The full experimental procedure (stock solutions, sample preparation, irradiation, measurement and evaluation) is given in `experimental.md`. In short:')
  r.push('')
  r.push(`- c(NADH) / µM = a·I² + b·I + c, with I = emission intensity at ${exp.conditions.evalNm} nm (coefficients in \`processed/calibration.csv\`).`)
  r.push(`- TON = c(NADH) / c(catalyst); conversion = c(NADH) / c(NAD⁺) × 100 % (${settings.concBasis === 'actual' ? 'actual' : 'planned'} concentrations).`)
  r.push('- "norm" = value minus the value at 0 min of the same cuvette; TOF_norm = TON_norm / (t / 60 min).')
  r.push(`- Replicates: mean ± ${settings.sdSample ? 'sample SD (n − 1)' : 'population SD (n)'}.`)
  r.push('')
  r.push('## Column descriptions')
  r.push('')
  r.push('All CSV files: comma separated, decimal point, UTF-8, first row = column names, empty cell = no value.')
  r.push('')
  for (const t of tables) {
    r.push(`### ${t.file}`)
    r.push('')
    r.push(t.desc)
    r.push('')
    r.push('| Column | Unit | Description |')
    r.push('| --- | --- | --- |')
    for (const c of t.cols) r.push(`| ${c.key} | ${c.unit || '–'} | ${c.desc.replace(/\|/g, '\\|')} |`)
    r.push('')
  }
  if (missing.length) {
    r.push('> Note: some information was not available at export and is marked with [fill in: …] in `experimental.md`. Please complete it before publishing.')
    r.push('')
  }
  return r.join('\n')
}

/** Markdown → einfacher Text (zum Einfügen in Word): Fettschrift-Marker und Maskierungen entfernen */
export function markdownToPlain(md: string): string {
  return md
    .replace(/\\\*/g, '\u0002')
    .replace(/\*\*/g, '')
    .replace(/\u0002/g, '*')
    .replace(/^#{1,4}\s+/gm, '')
    .replace(/\\\|/g, '|')
}

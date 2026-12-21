// Research Plan (Chemotion) für CV- und DPV-Experimente: dieselben Bausteine wie bei der Photokatalyse
// (Text, Tabelle, Abbildung), damit Vorschau und Upload gleich sind.
import { actualConcM, coupleRows, CURRENT_FACTOR, currentUnit, fcOf, fmtNum, peakRows } from './cv.ts'
import type { RpBlock, RpSeg, Table } from './report.ts'
import type { CvExperiment } from './types.ts'
import { fmtSig } from './util.ts'

export interface CvRpParts {
  /** Angaben: Lösung, Messparameter, Ferrocen-Bezug, Messungen */
  setup: boolean
  figures: boolean
  tables: boolean
}

const V = (v: number | undefined) => (v === undefined ? '' : fmtNum(v, 3))
const n = (v: number | undefined) => (v === undefined ? undefined : fmtSig(v, 4))

/** Ergebnistabelle: CV Redoxpaare (Epa, Epc, E½, ΔEp, ip), DPV einzelne Peaks (Ep bzw. E½, ip) */
export function cvResultTable(e: CvExperiment): Table | null {
  const fc = fcOf(e)
  const ref = fc?.half ?? 0
  const vs = fc ? ' vs. Fc/Fc⁺' : ' (gemessen)'
  const label = (id: string) => e.measurements.find((m) => m.id === id)?.label ?? ''
  if (e.kind === 'dpv') {
    const rows = peakRows(e, ref)
    if (!rows.length) return null
    const unit = currentUnit(Math.max(...rows.map((r) => Math.abs(r.I))))
    const sym = e.params.halfCorr && e.params.modAmpMV ? 'E½' : 'Ep'
    return {
      header: ['Messung', 'Scan', 'Art', `${sym} / V${vs}`, `ip / ${unit}`],
      rows: rows.map((r) => [label(r.measId), String(r.scan), r.kind === 'ox' ? 'Oxidation' : 'Reduktion', V(r.E), fmtNum(r.I * CURRENT_FACTOR[unit], 3)]),
    }
  }
  const rows = coupleRows(e, ref)
  if (!rows.length) return null
  const unit = currentUnit(Math.max(...rows.flatMap((r) => [Math.abs(r.ipa ?? 0), Math.abs(r.ipc ?? 0)])))
  const I = (v: number | undefined) => (v === undefined ? '' : fmtNum(v * CURRENT_FACTOR[unit], 3))
  return {
    header: ['Messung', 'Scan', 'Paar', `Epa / V${vs}`, `Epc / V${vs}`, `E½ / V${vs}`, 'ΔEp / mV', `ipa / ${unit}`, `ipc / ${unit}`],
    rows: rows.map((r) => [label(r.measId), String(r.scan), String(r.couple), V(r.Epa), V(r.Epc), V(r.half), r.dEp !== undefined ? String(Math.round(r.dEp * 1000)) : '', I(r.ipa), I(r.ipc)]),
  }
}

/** Bausteine des Research Plans für ein CV-/DPV-Experiment */
export function cvResearchPlanBlocks(e: CvExperiment, parts: CvRpParts, figures: { title: string; svg: string }[]): RpBlock[] {
  const out: RpBlock[] = []
  const dpv = e.kind === 'dpv'
  const p = e.params
  if (parts.setup) {
    const g: RpSeg[] = []
    const line = (text: string) => g.push({ text: text + '\n' })
    const head = (text: string) => g.push({ text, bold: true }, { text: '\n' })
    head('Allgemeine Angaben:')
    if (e.question) line(`Fragestellung: ${e.question}`)
    if (e.notes) line(e.notes)
    line(`Methode: ${dpv ? 'Differenzpulsvoltammetrie (DPV)' : 'Cyclovoltammetrie (CV)'}`)
    if (p.solvent) line(`Lösungsmittel: ${p.solvent}${p.volumeMl ? `, ${n(p.volumeMl)} mL Messlösung` : ''}`)
    const subst = (what: string, name: string, concText: string | undefined, mass: number | undefined, actual: string | undefined) => {
      if (!name && !concText && mass === undefined) return
      const bits = [concText, mass !== undefined ? `Einwaage ${n(mass)} mg` : undefined, actual ? `Ist ${actual}` : undefined].filter(Boolean)
      line(`${what}: ${name || '–'}${bits.length ? ` (${bits.join(', ')})` : ''}`)
    }
    const eAct = actualConcM(p.electrolyteMassMg, p.volumeMl, p.electrolyteMw)
    subst('Leitsalz', p.electrolyte, p.electrolyteConcM !== undefined ? `${n(p.electrolyteConcM)} M` : undefined, p.electrolyteMassMg, eAct !== undefined ? `${n(eAct)} M` : undefined)
    const cAct = actualConcM(p.compoundMassMg, p.volumeMl, p.compoundMw)
    subst('Verbindung', p.compound, p.compoundConcMM !== undefined ? `${n(p.compoundConcMM)} mM` : undefined, p.compoundMassMg, cAct !== undefined ? `${n(cAct * 1000)} mM` : undefined)
    const det = <K extends 'detectedScanRate' | 'detectedStepMV' | 'detectedIntervalS'>(k: K) => e.measurements.find((m) => m[k])?.[k]
    const step = p.stepMV ?? det('detectedStepMV')
    if (dpv) {
      const interval = p.intervalS ?? det('detectedIntervalS')
      const bits = [
        step !== undefined ? `Step ${n(step)} mV` : undefined,
        p.modAmpMV !== undefined ? `Modulation amplitude ${n(p.modAmpMV)} mV` : undefined,
        p.modTimeS !== undefined ? `Modulation time ${n(p.modTimeS)} s` : undefined,
        interval !== undefined ? `Interval time ${n(interval)} s` : undefined,
        step !== undefined && interval ? `effektiver Vorschub ${n(step / interval)} mV/s` : undefined,
      ].filter(Boolean)
      if (bits.length) line(`Messparameter: ${bits.join(', ')}`)
    } else {
      const rate = p.scanRate ?? det('detectedScanRate')
      const bits = [rate !== undefined ? `Scan rate ${n(rate)} mV/s` : undefined, step !== undefined ? `Step ${n(step)} mV` : undefined].filter(Boolean)
      if (bits.length) line(`Messparameter: ${bits.join(', ')}`)
    }
    if (p.setup.trim()) line(`Aufbau: ${p.setup.trim()}`)
    const fc = fcOf(e)
    if (!fc) line('Referenz: kein Ferrocen-Bezug – Potentiale wie gemessen')
    else if (fc.manual) line(`Referenz: E½(Fc/Fc⁺) = ${V(fc.half)} V (von Hand eingetragen); alle Potentiale vs. Fc/Fc⁺`)
    else {
      const fm = e.measurements.find((m) => m.id === e.ferrocene.measId)
      const sym = dpv ? (p.halfCorr && p.modAmpMV ? 'E½(Fc/Fc⁺), aus Ep umgerechnet' : 'Ep(Fc/Fc⁺)') : 'E½(Fc/Fc⁺)'
      const dEp = !dpv && fc.dEp !== undefined ? `, ΔEp = ${Math.round(fc.dEp * 1000)} mV` : ''
      line(`Referenz: ${sym} = ${V(fc.half)} V gemessen${dEp}${fm ? ` (Messung „${fm.label}“)` : ''}; alle Potentiale vs. Fc/Fc⁺`)
    }
    if (dpv && p.halfCorr && p.modAmpMV) line(`Peakpotentiale auf E½ umgerechnet: oxidativ Ep + ΔE/2, reduktiv Ep − ΔE/2 (ΔE = ${n(p.modAmpMV)} mV)`)
    if (e.measurements.length) line(`Messungen: ${e.measurements.map((m) => `${m.label} (${m.file})`).join(', ')}`)
    out.push({ t: 'text', segs: g })
  }
  const table = parts.tables ? cvResultTable(e) : null
  if (parts.tables && (table || e.results.trim())) {
    out.push({ t: 'text', segs: [{ text: 'Ergebnisse:', bold: true }, { text: '\n' }] })
    if (table) out.push({ t: 'table', table })
    if (e.results.trim()) out.push({ t: 'text', segs: [{ text: e.results.trim() + '\n' }] })
  }
  if (parts.figures) for (const f of figures) out.push({ t: 'figure', title: f.title, svg: f.svg })
  return out
}

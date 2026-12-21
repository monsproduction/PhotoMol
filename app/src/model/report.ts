// Texte aus dem Plan: Anleitung (Vorbereitung, Glovebox), Research Plan, SI-Tabelle, Experimentalteil.
import type { Experiment, Pipette } from './types.ts'
import { componentName, componentRole, concUM, pHof, sortedCuvettes, volText, type Addition, type CuvettePlan, type Plan } from './calc.ts'
import type { GroupEval } from './evaluate.ts'
import { fmt, fmtSig, fromUM, fullName, ratioText } from './util.ts'

export interface Line {
  key: string
  /** große Mengenangabe, z. B. „1.183 mL“ */
  amount: string
  /** Aufteilung, z. B. „2 × 0.592 mL“ */
  split: string
  pipette: string
  text: string
  detail?: string
  warn?: string
}

/** Vor der Glovebox: Einwiegen und Eindampf-Schnappis */
export function prepLines(plan: Plan, pipettes: Pipette[]): { weigh: Line[]; evap: Line[] } {
  const weigh: Line[] = plan.vessels.map((v) => ({
    key: `prep:weigh:${v.key}`,
    amount: v.actualMg !== undefined ? `${fmt(v.actualMg, 2)} mg` : `≥ ${fmt(v.suggestedMg, 2)} mg`,
    split: '',
    pipette: '',
    text: `${v.substance.name} in ein Schnappi einwiegen (${v.label})`,
    detail: v.actualMg !== undefined ? 'eingewogen' : `Vorschlag: ${fmt(v.suggestedMg, 2)} mg – tatsächliche Einwaage danach eintragen`,
    warn: v.actualMg === undefined ? 'Einwaage noch nicht eingetragen' : !v.enough ? 'Einwaage reicht nicht für alle Küvetten' : undefined,
  }))
  const evap: Line[] = []
  for (const cp of plan.cuvettes) {
    for (const a of cp.additions.filter((x) => x.kind === 'evap')) {
      const parts = (a.evap ?? []).map((it) => {
        const t = volText(it.ul / 1000, pipettes, 'Hamilton')
        return `${t.main} ${it.name}-Stamm${t.split ? ` (${t.split})` : ''}${t.pipette ? ` [${t.pipette}]` : ''}`
      })
      evap.push({
        key: `prep:evap:${cp.cuvette.no}:${a.key}`,
        amount: `K${cp.cuvette.no}`,
        split: '',
        pipette: '',
        text: `Schnappi K${cp.cuvette.no}: ${parts.join(' + ')}`,
        detail: 'eindampfen lassen',
      })
    }
  }
  return { weigh, evap }
}

/** In der Glovebox: Stammlösungen ansetzen */
export function stockLines(plan: Plan, pipettes: Pipette[]): Line[] {
  return plan.vessels.map((v) => {
    const t = volText(v.solventMl, pipettes)
    const extras = v.extras.map((e) => {
      if (e.liquid) {
        const tt = volText((e.ul ?? 0) / 1000, pipettes)
        return `+ ${fmtSig(e.ul ?? 0, 4)} µL ${e.name}${tt.pipette ? ` [${tt.pipette}]` : ''}`
      }
      return `(enthält ${e.actualMg !== undefined ? fmt(e.actualMg, 2) : `≥ ${fmt(e.suggestedMg, 2)}`} mg ${e.name})`
    })
    return {
      key: `gb:stock:${v.key}`,
      amount: t.main,
      split: t.split,
      pipette: t.pipette,
      text: `${v.solventName} zu ${v.actualMg !== undefined ? fmt(v.actualMg, 2) : fmt(v.suggestedMg, 2)} mg ${v.substance.name} → ${v.label}`,
      detail: extras.length ? extras.join(' ') : `ergibt ${fmtSig(fromUM(v.stockUM, v.stockUM >= 1e5 ? 'M' : 'mM'), 4)} ${v.stockUM >= 1e5 ? 'M' : 'mM'}`,
      warn: v.usesSuggested ? 'Tatsächliche Einwaage fehlt – Volumen ist nur ein Vorschlag!' : !v.enough ? 'Reicht nicht für alle Küvetten' : undefined,
    }
  })
}

function additionLine(exp: Experiment, cp: CuvettePlan, a: Addition, pipettes: Pipette[]): Line {
  const t = volText(a.volMl, pipettes)
  let detail: string | undefined
  let text = a.text
  if (a.kind === 'evap') {
    const solv = a.phase === 'org' ? exp.conditions.orgSolvent : exp.conditions.aqSolvent
    text = `${solv} in Schnappi K${cp.cuvette.no}, komplett in die Küvette`
    detail = `Schnappi enthält: ${(a.evap ?? []).map((it) => `${fmtSig(it.ul, 4)} µL ${it.name}-Stamm (${fmtSig(it.actualUM, 3)} µM)`).join(', ')}`
  }
  return { key: `gb:cuv:${cp.cuvette.no}:${a.key}`, amount: t.main, split: t.split, pipette: t.pipette, text, detail, warn: t.warn }
}

export function cuvetteLines(exp: Experiment, cp: CuvettePlan, pipettes: Pipette[]): Line[] {
  return cp.additions.filter((a) => a.volMl > 0.0000005).map((a) => additionLine(exp, cp, a, pipettes))
}

// ---------- Konzentrationstexte ----------

/** Konzentrations-Text einer Rolle über alle Küvetten, z. B. „2.5–25 µM“ */
function roleConc(exp: Experiment, role: string): { names: string; conc: string } {
  const comps = exp.components.filter((c) => componentRole(exp, c) === role)
  const names = comps.map((c) => componentName(exp, c)).join(', ')
  const conc = comps
    .map((c) => {
      const vals = [...new Set(exp.cuvettes.map((cv) => fromUM(concUM(c, cv), c.unit)))].sort((a, b) => a - b)
      if (!vals.length) return ''
      return vals.length === 1 ? `${fmtSig(vals[0], 4)} ${c.unit}` : `${fmtSig(vals[0], 4)}–${fmtSig(vals[vals.length - 1], 4)} ${c.unit}`
    })
    .join(', ')
  return { names, conc }
}

export function experimentalText(template: string, exp: Experiment): string {
  const c = exp.conditions
  const ph = exp.components
    .filter((x) => x.kind === 'buffer')
    .map((x) => [...new Set(exp.cuvettes.map((cv) => pHof(x, cv)))].sort((a, b) => a - b))
    .map((v) => (v.length === 1 ? fmtSig(v[0], 3) : `${fmtSig(v[0], 3)}–${fmtSig(v[v.length - 1], 3)}`))
    .join(', ')
  const vars: Record<string, string> = {
    V: fmtSig(c.cuvetteVolume, 4),
    org: c.orgSolvent,
    aq: c.aqSolvent,
    ratio: ratioText(c.orgFraction),
    light: String(c.lightNm),
    times: c.times.join(', '),
    evalNm: String(c.evalNm),
    n: String(exp.cuvettes.length),
    pH: ph || '–',
    name: fullName(exp),
  }
  for (const r of ['PS', 'CAT', 'SED', 'Substrat', 'Additiv']) {
    const rc = roleConc(exp, r)
    vars[r] = rc.names || `[${r}]`
    vars[`c:${r}`] = rc.conc || '–'
  }
  return template.replace(/\{([\w:]+)\}/g, (m, k: string) => vars[k] ?? m)
}

// ---------- SI-Tabelle ----------

export interface Table {
  header: string[]
  rows: string[][]
}

const pm = (m: number, s: number, d = 1, n = 1) => (n > 1 ? `${fmt(m, d)} ± ${fmt(s, d)}` : fmt(m, d))

export function siTable(exp: Experiment, groups: GroupEval[], tonTime: number, tofTime: number): Table {
  const varied = exp.components.filter((c) => c.kind === 'substance')
  const header = [
    'Entry',
    'Cuvettes',
    ...varied.map((c) => `c(${componentName(exp, c)}) / ${c.unit}`),
    ...exp.components.filter((c) => c.kind === 'buffer').map(() => 'pH'),
    'Light',
    `TON (${tonTime} min)`,
    `TOF (${tofTime} min) / h⁻¹`,
    `Conversion (${tonTime} min) / %`,
  ]
  const rows = groups.map((g, i) => {
    const cv = exp.cuvettes.find((x) => x.no === g.cuvetteNos[0])!
    const r1 = g.rows.find((r) => r.t === tonTime)
    const r2 = g.rows.find((r) => r.t === tofTime)
    return [
      String(i + 1),
      g.cuvetteNos.map((n) => `K${n}`).join(', '),
      ...varied.map((c) => fmtSig(fromUM(concUM(c, cv), c.unit), 4)),
      ...exp.components.filter((c) => c.kind === 'buffer').map((c) => fmtSig(pHof(c, cv), 3)),
      g.irradiated ? `${exp.conditions.lightNm} nm` : 'dark',
      r1 ? pm(r1.TONn.m, r1.TONn.s, 1, r1.n) : '–',
      r2?.TOFn ? pm(r2.TOFn.m, r2.TOFn.s, 1, r2.n) : '–',
      r1 ? pm(r1.convN.m, r1.convN.s, 1, r1.n) : '–',
    ]
  })
  return { header, rows }
}

export const tableToTsv = (t: Table) => [t.header, ...t.rows].map((r) => r.join('\t')).join('\n')
export const tableToCsv = (t: Table) => '﻿' + [t.header, ...t.rows].map((r) => r.map((c) => (/[;"\n]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)).join(';')).join('\n')

// ---------- Research Plan (Chemotion) ----------

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

export interface ResearchPlanParts {
  plan: boolean
  figures: boolean
  tables: boolean
}

/** HTML wie der bisherige Chemotion-Research-Plan (Allgemeine Angaben, Stammlösungen, Küvetten) + Ergebnisse */
/** Baustein eines Research Plans: Text (mit fetten/kursiven Stellen), Tabelle oder Abbildung */
export type RpSeg = { text: string; bold?: boolean; italic?: boolean }
export type RpBlock = { t: 'text'; segs: RpSeg[] } | { t: 'table'; table: Table } | { t: 'figure'; title: string; svg: string }

/**
 * Inhalt des Research Plans als Bausteine – daraus entstehen die Vorschau (HTML) und der Upload nach Chemotion
 * (Textfeld, Tabellenfeld, Bildfelder), damit beide genau gleich sind.
 */
export function researchPlanBlocks(
  exp: Experiment,
  plan: Plan,
  pipettes: Pipette[],
  parts: ResearchPlanParts,
  groupTable: Table | null,
  figures: { title: string; svg: string }[],
): RpBlock[] {
  const out: RpBlock[] = []
  if (parts.plan) {
    const g: RpSeg[] = []
    const line = (text: string, o: Omit<RpSeg, 'text'> = {}) => g.push({ text: text + '\n', ...o })
    const head = (text: string) => g.push({ text, bold: true }, { text: '\n' })
    head('Allgemeine Angaben:')
    if (exp.question) line(`Fragestellung: ${exp.question}`)
    if (exp.goal) line(`Ziel: ${exp.goal}`)
    if (exp.notes) line(exp.notes)
    const c = exp.conditions
    line(`${fmtSig(c.cuvetteVolume, 4)} mL ${c.orgSolvent}/${c.aqSolvent} ${ratioText(c.orgFraction)}, Bestrahlung ${c.lightNm} nm, Messung nach ${c.times.join(', ')} min`)
    g.push({ text: '\n' })
    head('Stammlösungen:')
    for (const v of plan.vessels) {
      const t = volText(v.solventMl, pipettes)
      const extras = v.extras.map((e) => (e.liquid ? ` + ${fmtSig(e.ul ?? 0, 4)} µL ${e.name}` : ` + ${e.actualMg !== undefined ? fmt(e.actualMg, 2) : fmt(e.suggestedMg, 2)} mg ${e.name}`)).join('')
      line(`${v.label}: ${v.actualMg !== undefined ? fmt(v.actualMg, 2) : `[Vorschlag ${fmt(v.suggestedMg, 2)}]`} mg ${v.substance.name}${extras} in ${t.main}${t.split ? ` (${t.split})` : ''} ${v.solventName}`)
    }
    for (const s of plan.evapStocks) line(`${s.substance.name} (Eindampf-Stamm): ${fmt(s.massMg, 2)} mg in ${fmtSig(s.flaskMl, 4)} mL (${fmtSig(s.stockUM, 4)} µM)`)
    for (const cp of plan.cuvettes) {
      g.push({ text: '\n' })
      head(`Küvette ${cp.cuvette.no}: ${cp.title}${cp.cuvette.group ? ` (${cp.cuvette.group})` : ''}`)
      for (const a of cp.additions.filter((x) => x.volMl > 0.0000005)) {
        const t = volText(a.volMl, pipettes)
        if (a.kind === 'evap') {
          const solv = a.phase === 'org' ? exp.conditions.orgSolvent : exp.conditions.aqSolvent
          line(`${t.main} ${solv} + ${(a.evap ?? []).map((it) => `${fmtSig(it.actualUM, 3)} µM ${it.name}`).join(' + ')}`)
        } else line(`${t.main}${t.split ? ` (${t.split})` : ''} ${a.text}`)
      }
      if (!cp.cuvette.irradiated) line('Dunkelkontrolle (nicht bestrahlt)', { italic: true })
    }
    out.push({ t: 'text', segs: g })
  }
  if (parts.tables && groupTable) {
    out.push({ t: 'text', segs: [{ text: 'Ergebnisse:', bold: true }, { text: '\n' }] })
    out.push({ t: 'table', table: groupTable })
    if (exp.results) out.push({ t: 'text', segs: [{ text: exp.results + '\n' }] })
  }
  if (parts.figures) for (const f of figures) out.push({ t: 'figure', title: f.title, svg: f.svg })
  return out
}

/** Vorschau des Research Plans (HTML) */
export function researchPlanHtml(
  exp: Experiment,
  plan: Plan,
  pipettes: Pipette[],
  parts: ResearchPlanParts,
  groupTable: Table | null,
  figures: { title: string; svg: string }[],
): string {
  return blocksHtml(fullName(exp), researchPlanBlocks(exp, plan, pipettes, parts, groupTable, figures))
}

/** Bausteine eines Research Plans als HTML (Vorschau, HTML-Datei) – gilt für alle Experimenttypen */
export function blocksHtml(title: string, blocks: RpBlock[]): string {
  const h: string[] = [`<h1>${esc(title)}</h1>`]
  for (const b of blocks) {
    if (b.t === 'text') {
      const inner = b.segs
        .map((sg) => {
          let x = esc(sg.text).replace(/\n/g, '<br/>')
          if (sg.bold) x = `<b>${x}</b>`
          if (sg.italic) x = `<i>${x}</i>`
          return x
        })
        .join('')
      h.push(`<p>${inner}</p>`)
    } else if (b.t === 'table') {
      h.push('<table border="1" cellpadding="4" style="border-collapse:collapse">')
      h.push('<tr>' + b.table.header.map((x) => `<th>${esc(x)}</th>`).join('') + '</tr>')
      for (const r of b.table.rows) h.push('<tr>' + r.map((x) => `<td>${esc(x)}</td>`).join('') + '</tr>')
      h.push('</table>')
    } else h.push(`<p><b>${esc(b.title)}</b></p><div style="max-width:520px">${b.svg}</div>`)
  }
  return h.join('\n')
}

export const cuvetteCount = (exp: Experiment) => sortedCuvettes(exp).length

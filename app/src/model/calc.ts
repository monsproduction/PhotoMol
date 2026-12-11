// Planungsrechnungen: Stammlösungen, Puffer, Eindampf-Aliquote, Lösungsmittelbilanz, Pipettierschritte.
// Einheiten: Volumen in mL (µL wo angegeben), Konzentrationen intern in µM, Massen in mg, molare Masse in g/mol.
import type { Component, Cuvette, Experiment, Phase, Pipette, Solution, Substance } from './types.ts'
import { fmt, fmtSig, fromUM, ratioText, toUM } from './util.ts'

// ---------- Pipettieren ----------

export interface Split {
  n: number
  eachUL: number
  pipette?: Pipette
}

/** Volumen auf möglichst wenige gleich große Pipettierschritte aufteilen (kleinste passende Pipette). */
export function splitVolume(ul: number, pipettes: Pipette[], type: Pipette['type'] = 'Pipette'): Split {
  if (!(ul > 0)) return { n: 0, eachUL: 0 }
  let list = pipettes.filter((p) => p.type === type && p.maxUL > 0)
  if (!list.length) list = pipettes.filter((p) => p.maxUL > 0)
  if (!list.length) return { n: 1, eachUL: ul }
  list = [...list].sort((a, b) => a.maxUL - b.maxUL)
  const eps = 1e-9
  const one = list.find((p) => ul >= p.minUL - eps && ul <= p.maxUL + eps)
  if (one) return { n: 1, eachUL: ul, pipette: one }
  const largest = list[list.length - 1]
  if (ul > largest.maxUL) {
    const n = Math.ceil(ul / largest.maxUL - eps)
    const each = ul / n
    const p = list.find((q) => each >= q.minUL - eps && each <= q.maxUL + eps) ?? largest
    return { n, eachUL: each, pipette: p }
  }
  // kleiner als jede Pipette erlaubt
  return { n: 1, eachUL: ul, pipette: undefined }
}

/** „1.183 mL (2 × 0.592 mL)“ – Volumen in mL */
export function volText(ml: number, pipettes: Pipette[], type: Pipette['type'] = 'Pipette'): { main: string; split: string; pipette: string; warn?: string } {
  const s = splitVolume(ml * 1000, pipettes, type)
  const hamilton = type === 'Hamilton'
  const main = hamilton ? `${fmtSig(ml * 1000, 4)} µL` : `${fmt(ml, 3)} mL`
  const split = s.n > 1 ? (hamilton ? `${s.n} × ${fmtSig(s.eachUL, 4)} µL` : `${s.n} × ${fmt(s.eachUL / 1000, 3)} mL`) : ''
  const pipette = s.pipette?.name ?? ''
  const warn = ml > 0 && pipettes.length && !s.pipette ? 'kleiner als jede hinterlegte Pipette' : undefined
  return { main, split, pipette, warn }
}

// ---------- Hilfen ----------

export function substanceOf(exp: Experiment, id: string | undefined): Substance | undefined {
  return exp.substances.find((s) => s.id === id)
}

export function componentName(exp: Experiment, c: Component): string {
  if (c.kind === 'buffer') {
    if (c.name) return c.name
    const a = substanceOf(exp, c.acidId)?.name ?? '?'
    const b = substanceOf(exp, c.baseId)?.name ?? '?'
    return `${a}/${b}`
  }
  return substanceOf(exp, c.substanceId)?.name ?? '?'
}

export function componentRole(exp: Experiment, c: Component) {
  return c.kind === 'buffer' ? 'SED' : (substanceOf(exp, c.substanceId)?.role ?? 'Additiv')
}

/** Konzentration der Komponente in dieser Küvette / µM (Planwert) */
export function concUM(c: Component, cuv: Cuvette | undefined): number {
  const v = cuv?.conc[c.id] ?? c.conc
  return toUM(v, c.unit)
}

export function pHof(c: Component, cuv: Cuvette | undefined): number {
  return cuv?.pH[c.id] ?? c.pH ?? 7
}

export function bufferPKa(exp: Experiment, c: Component): number {
  return c.pKa ?? substanceOf(exp, c.acidId)?.pKa ?? 4.17
}

/** Anteil Säure (HA) bei pH (Henderson-Hasselbalch) */
export const fractionAcid = (pH: number, pKa: number) => 1 / (1 + 10 ** (pH - pKa))

export const sortedCuvettes = (exp: Experiment) => [...exp.cuvettes].sort((a, b) => a.no - b.no)

/** Leitkomponente einer Stammlösung: gewählte, sonst erster Feststoff, sonst erste */
export function stockLead(exp: Experiment, sol: Solution, members = exp.components.filter((c) => c.solutionId === sol.id)): Component | undefined {
  const subs = members.filter((c) => c.kind === 'substance')
  if (sol.kind === 'stock' && sol.leadId) {
    const l = subs.find((c) => c.id === sol.leadId)
    if (l) return l
  }
  return subs.find((c) => substanceOf(exp, c.substanceId)?.state === 'fest') ?? subs[0]
}

// ---------- Ergebnis-Typen ----------

/** Ein Schnappi mit eingewogenem Feststoff, das in der GB zur Stammlösung aufgefüllt wird */
export interface Vessel {
  key: string
  solutionId: string
  /** Anzeige, z. B. „AA Stamm A“ */
  label: string
  substance: Substance
  /** Ziel-Konzentration der Stammlösung / µM */
  stockUM: number
  /** benötigtes Volumen inkl. Reserve / mL */
  requiredMl: number
  /** benötigtes Volumen ohne Reserve / mL */
  usedMl: number
  suggestedMg: number
  actualMg?: number
  /** Gesamtvolumen der Stammlösung (aus tatsächlicher oder – falls fehlt – vorgeschlagener Einwaage) / mL */
  volumeMl: number
  /** zuzugebendes Lösungsmittel / mL (Gesamtvolumen minus flüssige Zusätze) */
  solventMl: number
  solventName: string
  /** weitere Stoffe in derselben Stammlösung */
  extras: { componentId: string; name: string; liquid: boolean; ul?: number; suggestedMg?: number; actualMg?: number; stockUM: number; actualStockUM: number }[]
  usesSuggested: boolean
  enough: boolean
}

/** Messkolben-Stammlösung für Eindampf-Aliquote */
export interface EvapStock {
  key: string
  solutionId: string
  componentId: string
  substance: Substance
  massMg: number
  flaskMl: number
  stockUM: number
  totalUL: number
}

export interface EvapItem {
  componentId: string
  name: string
  ul: number
  /** tatsächliche Konzentration in der Küvette nach Runden auf 1 µL / µM */
  actualUM: number
}

export interface Addition {
  key: string
  solutionId: string | null
  kind: Solution['kind'] | 'filler'
  /** Text wie im Laborjournal, z. B. „AA Stamm A“ */
  text: string
  volMl: number
  phase: Phase
  /** Eindampf-Schnappi: was darin ist */
  evap?: EvapItem[]
}

export interface CuvettePlan {
  cuvette: Cuvette
  title: string
  additions: Addition[]
  orgMl: number
  aqMl: number
  fillOrg: number
  fillAq: number
  /** tatsächliche Konzentrationen / µM (nach Einwaage und Rundung) */
  actualUM: Record<string, number>
  errors: string[]
}

export interface Plan {
  vessels: Vessel[]
  evapStocks: EvapStock[]
  cuvettes: CuvettePlan[]
  warnings: string[]
}

// ---------- Hauptrechnung ----------

export function computePlan(exp: Experiment, _pipettes: Pipette[] = []): Plan {
  const cond = exp.conditions
  const V = cond.cuvetteVolume
  const cuvs = sortedCuvettes(exp)
  const warnings: string[] = []
  const vessels: Vessel[] = []
  const evapStocks: EvapStock[] = []
  const solventOf = (p: Phase) => (p === 'org' ? cond.orgSolvent : cond.aqSolvent)
  const comp = (id: string) => exp.components.find((c) => c.id === id)

  // pro Küvette sammeln
  const adds = new Map<string, Addition[]>(cuvs.map((c) => [c.id, []]))
  const actual = new Map<string, Record<string, number>>(cuvs.map((c) => [c.id, {}]))
  const errs = new Map<string, string[]>(cuvs.map((c) => [c.id, []]))

  // Komponenten ohne Zugabeweg
  for (const c of exp.components) {
    if (!exp.solutions.some((s) => s.id === c.solutionId)) warnings.push(`${componentName(exp, c)}: kein Zugabeweg gewählt.`)
  }

  /** Volumen inkl. Reserve aus Einzelvolumina */
  const withReserve = (vols: number[]) => vols.reduce((a, b) => a + b, 0) + cond.reserveCuvettes * Math.max(0, ...vols)

  for (const sol of exp.solutions) {
    const members = exp.components.filter((c) => c.solutionId === sol.id)
    if (sol.kind === 'stock') {
      const lead = stockLead(exp, sol, members)
      const sub = lead && substanceOf(exp, lead.substanceId)
      if (!lead || !sub) {
        if (members.length) warnings.push(`${sol.name}: keine Leitkomponente (eingewogener Stoff) gewählt.`)
        continue
      }
      if (!(sol.volPerCuvette > 0)) {
        warnings.push(`${sol.name}: Volumen pro Küvette fehlt.`)
        continue
      }
      const stockUM = (concUM(lead, undefined) * V) / sol.volPerCuvette
      const vols = cuvs.map((cv) => (concUM(lead, cv) * V) / stockUM)
      const usedMl = vols.reduce((a, b) => a + b, 0)
      const requiredMl = withReserve(vols)
      const suggestedMg = Math.max(cond.minMassMg, stockUM * 1e-6 * requiredMl * sub.mw)
      const mass = sol.actualMg ?? suggestedMg
      const volumeMl = mass / (sub.mw * stockUM * 1e-6)
      const co = members.filter((c) => c.id !== lead.id && c.kind === 'substance')
      const extras: Vessel['extras'] = []
      let liquidUL = 0
      for (const c of co) {
        const s = substanceOf(exp, c.substanceId)
        if (!s) continue
        const cs = (concUM(c, undefined) * V) / sol.volPerCuvette
        const mmol = cs * 1e-6 * volumeMl
        if (s.state === 'flüssig') {
          const ul = (mmol * s.mw) / (s.density || 1)
          liquidUL += ul
          extras.push({ componentId: c.id, name: s.name, liquid: true, ul, stockUM: cs, actualStockUM: cs })
          if (!s.density) warnings.push(`${s.name}: Dichte fehlt (1 g/mL angenommen).`)
        } else {
          const sug = mmol * s.mw
          const act = sol.coActualMg[c.id]
          extras.push({ componentId: c.id, name: s.name, liquid: false, suggestedMg: sug, actualMg: act, stockUM: cs, actualStockUM: act !== undefined ? act / s.mw / volumeMl * 1e6 : cs })
        }
      }
      const v: Vessel = {
        key: `${sol.id}:lead`,
        solutionId: sol.id,
        label: sol.name,
        substance: sub,
        stockUM,
        requiredMl,
        usedMl,
        suggestedMg,
        actualMg: sol.actualMg,
        volumeMl,
        solventMl: volumeMl - liquidUL / 1000,
        solventName: solventOf(sol.phase),
        extras,
        usesSuggested: sol.actualMg === undefined,
        enough: volumeMl + 1e-9 >= usedMl,
      }
      vessels.push(v)
      cuvs.forEach((cv, i) => {
        adds.get(cv.id)!.push({ key: `${sol.id}`, solutionId: sol.id, kind: 'stock', text: sol.name, volMl: vols[i], phase: sol.phase })
        const a = actual.get(cv.id)!
        a[lead.id] = (stockUM * vols[i]) / V
        for (const e of extras) {
          a[e.componentId] = (e.actualStockUM * vols[i]) / V
          const c = comp(e.componentId)!
          const planned = concUM(c, cv)
          if (Math.abs(a[e.componentId] - planned) > planned * 0.005 + 1e-9 && cv.conc[c.id] !== undefined) {
            errs.get(cv.id)!.push(`${e.name}: ${fmtSig(fromUM(planned, c.unit))} ${c.unit} geplant, über ${sol.name} (feste Mischung) erreichbar: ${fmtSig(fromUM(a[e.componentId], c.unit))} ${c.unit}.`)
          }
        }
      })
    } else if (sol.kind === 'buffer') {
      const b = members.find((c) => c.kind === 'buffer')
      const acid = b && substanceOf(exp, b.acidId)
      const base = b && substanceOf(exp, b.baseId)
      if (!b || !acid || !base) {
        warnings.push(`${sol.name}: Säure und Base des Puffers wählen.`)
        continue
      }
      if (!(sol.pairVolume > 0)) {
        warnings.push(`${sol.name}: Volumen pro Küvette fehlt.`)
        continue
      }
      const pKa = bufferPKa(exp, b)
      const stockUM = (concUM(b, undefined) * V) / sol.pairVolume
      const pair = cuvs.map((cv) => (concUM(b, cv) * V) / stockUM)
      const acidV = cuvs.map((cv, i) => pair[i] * fractionAcid(pHof(b, cv), pKa))
      const baseV = cuvs.map((_, i) => pair[i] - acidV[i])
      const mk = (part: 'acid' | 'base', sub: Substance, vols: number[], act: number | undefined): Vessel => {
        const requiredMl = withReserve(vols)
        const usedMl = vols.reduce((a, c) => a + c, 0)
        const suggestedMg = Math.max(cond.minMassMg, stockUM * 1e-6 * requiredMl * sub.mw)
        const mass = act ?? suggestedMg
        const volumeMl = mass / (sub.mw * stockUM * 1e-6)
        return {
          key: `${sol.id}:${part}`,
          solutionId: sol.id,
          label: `${sub.name} Stamm ${sol.label}`.trim(),
          substance: sub,
          stockUM,
          requiredMl,
          usedMl,
          suggestedMg,
          actualMg: act,
          volumeMl,
          solventMl: volumeMl,
          solventName: solventOf(sol.phase),
          extras: [],
          usesSuggested: act === undefined,
          enough: volumeMl + 1e-9 >= usedMl,
        }
      }
      const va = mk('acid', acid, acidV, sol.actualAcidMg)
      const vb = mk('base', base, baseV, sol.actualBaseMg)
      vessels.push(va, vb)
      cuvs.forEach((cv, i) => {
        const list = adds.get(cv.id)!
        list.push({ key: `${sol.id}:acid`, solutionId: sol.id, kind: 'buffer', text: va.label, volMl: acidV[i], phase: sol.phase })
        list.push({ key: `${sol.id}:base`, solutionId: sol.id, kind: 'buffer', text: vb.label, volMl: baseV[i], phase: sol.phase })
        actual.get(cv.id)![b.id] = (stockUM * pair[i]) / V
      })
    } else if (sol.kind === 'evap') {
      const stocks = members
        .map((c) => {
          const m = sol.members.find((x) => x.componentId === c.id) ?? { componentId: c.id, massMg: 0, flaskMl: 0 }
          const s = substanceOf(exp, c.substanceId)
          if (!s) return null
          const stockUM = m.flaskMl > 0 && s.mw > 0 ? (m.massMg / s.mw / m.flaskMl) * 1e6 : 0
          return { m, c, s, stockUM }
        })
        .filter((x): x is NonNullable<typeof x> => !!x)
      const perCuv = cuvs.map((cv) =>
        stocks.map(({ c, s, stockUM }): EvapItem => {
          const ul = stockUM > 0 ? Math.round(((concUM(c, cv) * V) / stockUM) * 1000) : 0
          return { componentId: c.id, name: s.name, ul, actualUM: (stockUM * ul) / 1000 / V }
        }),
      )
      for (const { m, c, s, stockUM } of stocks) {
        if (!(stockUM > 0)) warnings.push(`${s.name}: Einwaage und Messkolben-Volumen für die Eindampf-Stammlösung angeben.`)
        evapStocks.push({
          key: `${sol.id}:${c.id}`,
          solutionId: sol.id,
          componentId: c.id,
          substance: s,
          massMg: m.massMg,
          flaskMl: m.flaskMl,
          stockUM,
          totalUL: perCuv.reduce((a, items) => a + (items.find((x) => x.componentId === c.id)?.ul ?? 0), 0),
        })
      }
      cuvs.forEach((cv, i) => {
        const items = perCuv[i]
        adds.get(cv.id)!.push({ key: `${sol.id}`, solutionId: sol.id, kind: 'evap', text: sol.name, volMl: sol.redissolveMl, phase: sol.phase, evap: items })
        for (const it of items) actual.get(cv.id)![it.componentId] = it.actualUM
      })
    } else if (sol.kind === 'neat') {
      if (members.length > 1) warnings.push(`${sol.name}: „pur pipettieren“ ist für genau einen Stoff gedacht.`)
      const c = members[0]
      const s = c && substanceOf(exp, c.substanceId)
      if (!c || !s) continue
      if (s.state !== 'flüssig' || !s.density) warnings.push(`${s.name}: wird pur pipettiert – Dichte angeben.`)
      cuvs.forEach((cv) => {
        const mmol = concUM(c, cv) * 1e-6 * V
        const ul = (mmol * s.mw) / (s.density || 1)
        adds.get(cv.id)!.push({ key: `${sol.id}`, solutionId: sol.id, kind: 'neat', text: `${s.name} (pur)`, volMl: ul / 1000, phase: sol.phase })
        actual.get(cv.id)![c.id] = concUM(c, cv)
      })
    }
  }

  // Lösungsmittelbilanz
  const varying = variedComponents(exp)
  const cuvettes: CuvettePlan[] = cuvs.map((cv) => {
    const list = adds.get(cv.id)!
    const orgMl = list.filter((a) => a.phase === 'org').reduce((s, a) => s + a.volMl, 0)
    const aqMl = list.filter((a) => a.phase === 'aq').reduce((s, a) => s + a.volMl, 0)
    const targetOrg = V * cond.orgFraction
    const targetAq = V - targetOrg
    const fillOrg = targetOrg - orgMl
    const fillAq = targetAq - aqMl
    const e = errs.get(cv.id)!
    const tol = 0.0005
    const names = (p: Phase) => [...new Set(list.filter((a) => a.phase === p && a.volMl > 0).map((a) => (a.kind === 'evap' ? `„Aufnehmen in“ bei ${a.text}` : a.text)))].join(', ')
    if (fillOrg < -tol) e.push(`${cond.orgSolvent}: ${fmt(orgMl)} mL zugegeben, laut Verhältnis ${ratioText(cond.orgFraction)} erlaubt sind ${fmt(targetOrg)} mL. Anpassen: ${names('org')} (Zugabewege → Details).`)
    if (fillAq < -tol) e.push(`${cond.aqSolvent}: ${fmt(aqMl)} mL zugegeben, laut Verhältnis ${ratioText(cond.orgFraction)} erlaubt sind ${fmt(targetAq)} mL. Anpassen: ${names('aq')} (Zugabewege → Details).`)
    // Reihenfolge wie im Laborjournal: Puffer, Stammlösungen, pure Flüssigkeiten, zuletzt das organische Schnappi
    const order: Record<Addition['kind'], number> = { buffer: 0, stock: 1, neat: 2, filler: 3, evap: 4 }
    const additions = list.map((a, i) => ({ a, i })).sort((x, y) => order[x.a.kind] - order[y.a.kind] || x.i - y.i).map((x) => x.a)
    if (fillAq > tol) additions.push({ key: 'fill:aq', solutionId: null, kind: 'filler', text: `${cond.aqSolvent} (auffüllen)`, volMl: fillAq, phase: 'aq' })
    if (fillOrg > tol) additions.push({ key: 'fill:org', solutionId: null, kind: 'filler', text: `${cond.orgSolvent} (auffüllen)`, volMl: fillOrg, phase: 'org' })
    return { cuvette: cv, title: cuvetteTitle(exp, cv, varying), additions, orgMl, aqMl, fillOrg, fillAq, actualUM: actual.get(cv.id)!, errors: e }
  })

  for (const v of vessels) {
    if (!v.enough) warnings.push(`${v.label}: Einwaage reicht nur für ${fmt(v.volumeMl)} mL, gebraucht werden ${fmt(v.usedMl)} mL.`)
  }
  return { vessels, evapStocks, cuvettes, warnings }
}

/** Komponenten (und pH), die sich zwischen den Küvetten unterscheiden */
export function variedComponents(exp: Experiment): { id: string; pH: boolean }[] {
  const out: { id: string; pH: boolean }[] = []
  for (const c of exp.components) {
    const vals = new Set(exp.cuvettes.map((cv) => concUM(c, cv)))
    if (vals.size > 1) out.push({ id: c.id, pH: false })
    if (c.kind === 'buffer') {
      const ph = new Set(exp.cuvettes.map((cv) => pHof(c, cv)))
      if (ph.size > 1) out.push({ id: c.id, pH: true })
    }
  }
  return out
}

/** Automatische Bezeichnung einer Küvette aus dem, was sich unterscheidet */
export function cuvetteTitle(exp: Experiment, cv: Cuvette, varying = variedComponents(exp)): string {
  if (cv.title.trim()) return cv.title.trim()
  const parts: string[] = []
  for (const v of varying) {
    const c = exp.components.find((x) => x.id === v.id)
    if (!c) continue
    if (v.pH) parts.push(`pH ${fmtSig(pHof(c, cv), 3)}`)
    else parts.push(`${fmtSig(fromUM(concUM(c, cv), c.unit), 4)} ${c.unit} ${componentName(exp, c)}`)
  }
  if (!cv.irradiated) parts.push('dunkel')
  return parts.length ? parts.join(', ') : 'Standardbedingung'
}

/** Gruppenname (Replikate). Leere Gruppe: Küvette steht allein. */
export const groupKey = (cv: Cuvette) => (cv.group.trim() ? cv.group.trim() : `K${cv.no}`)

export function groups(exp: Experiment): { key: string; cuvettes: Cuvette[] }[] {
  const map = new Map<string, Cuvette[]>()
  for (const cv of sortedCuvettes(exp)) {
    const k = groupKey(cv)
    if (!map.has(k)) map.set(k, [])
    map.get(k)!.push(cv)
  }
  return [...map].map(([key, cuvettes]) => ({ key, cuvettes }))
}

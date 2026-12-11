import { useState } from 'react'
import type { Component, ConcUnit, Cuvette, Experiment, Phase, Role, Solution, Substance } from '../../model/types.ts'
import { ROLE_NAMES, ROLES } from '../../model/types.ts'
import { bufferPKa, componentName, componentRole, cuvetteTitle, fractionAcid, sortedCuvettes, stockLead, substanceOf, type Plan } from '../../model/calc.ts'
import { newCuvette } from '../../model/factory.ts'
import { fmt, fmtSig, fromUM, parseNum, ratioText, toUM, uid } from '../../model/util.ts'
import { updateExp, updateSettings, useApp } from '../../store.ts'
import { Messages, Num, NumReq, Panel } from '../common.tsx'
import type { StepProps } from '../ExperimentView.tsx'

type Set = (fn: (e: Experiment) => void) => void
const UNITS: ConcUnit[] = ['µM', 'mM', 'M']
const KIND_NAMES: Record<Solution['kind'], string> = {
  stock: 'Stammlösung (einwiegen, in GB auffüllen)',
  evap: 'Eindampfen (pro Küvette ein Schnappi)',
  buffer: 'Puffer-Paar Säure/Base (pH)',
  neat: 'Pur pipettieren (Flüssigkeit)',
}

export function PlanningStep({ exp, plan }: StepProps) {
  const set: Set = (fn) => updateExp(exp.id, fn)
  // gleiche Meldung für mehrere Küvetten nur einmal zeigen
  const byMsg = new Map<string, number[]>()
  for (const c of plan.cuvettes) for (const e of c.errors) byMsg.set(e, [...(byMsg.get(e) ?? []), c.cuvette.no])
  const cuvErrors = [...byMsg].map(([e, nos]) => `${nos.length === plan.cuvettes.length && nos.length > 1 ? 'Alle Küvetten' : nos.map((n) => `K${n}`).join(', ')}: ${e}`)
  return (
    <div className="col">
      <ConditionsPanel exp={exp} set={set} />
      <ComponentsPanel exp={exp} plan={plan} set={set} />
      <SolutionsPanel exp={exp} plan={plan} set={set} />
      <CuvettesPanel exp={exp} plan={plan} set={set} />
      {(plan.warnings.length > 0 || cuvErrors.length > 0) && (
        <Panel title="Noch zu klären">
          <Messages items={plan.warnings} />
          <Messages items={cuvErrors} kind="err" />
        </Panel>
      )}
    </div>
  )
}

// ---------- Bedingungen ----------

function ConditionsPanel({ exp, set }: { exp: Experiment; set: Set }) {
  const [open, setOpen] = useState(false)
  const c = exp.conditions
  const [timesText, setTimesText] = useState(c.times.join(', '))
  return (
    <Panel
      title="Bedingungen"
      hint="ändern sich selten"
      right={
        <button className="btn small" onClick={() => setOpen(!open)}>
          {open ? 'Fertig' : 'Ändern'}
        </button>
      }
    >
      {!open ? (
        <div className="summary">
          <span className="chip">
            <b>{fmtSig(c.cuvetteVolume, 4)} mL</b> pro Küvette
          </span>
          <span className="chip">
            {c.orgSolvent}/{c.aqSolvent} <b>{ratioText(c.orgFraction)}</b>
          </span>
          <span className="chip">
            Licht <b>{c.lightNm} nm</b>
          </span>
          <span className="chip">
            Messung <b>{c.times.join(', ')} min</b>
          </span>
          <span className="chip">
            Auswertung bei <b>{c.evalNm} nm</b>
          </span>
          <span className="chip">
            Reserve <b>{c.reserveCuvettes} Küvette(n)</b>
          </span>
          <span className="chip">
            Mindesteinwaage <b>{c.minMassMg} mg</b>
          </span>
        </div>
      ) : (
        <div className="form">
          <label className="field">
            Volumen pro Küvette / mL
            <NumReq value={c.cuvetteVolume} onChange={(v) => set((e) => void (e.conditions.cuvetteVolume = v))} />
          </label>
          <label className="field">
            Organisches LöMi
            <input value={c.orgSolvent} onChange={(ev) => set((e) => void (e.conditions.orgSolvent = ev.target.value))} />
          </label>
          <label className="field">
            Wässriges LöMi
            <input value={c.aqSolvent} onChange={(ev) => set((e) => void (e.conditions.aqSolvent = ev.target.value))} />
          </label>
          <label className="field">
            Anteil {c.orgSolvent} / % (Verhältnis {ratioText(c.orgFraction)})
            <NumReq value={Math.round(c.orgFraction * 1000) / 10} onChange={(v) => set((e) => void (e.conditions.orgFraction = Math.min(100, Math.max(0, v)) / 100))} />
          </label>
          <label className="field">
            Bestrahlung / nm
            <NumReq value={c.lightNm} onChange={(v) => set((e) => void (e.conditions.lightNm = v))} />
          </label>
          <label className="field">
            Messzeitpunkte / min
            <input
              value={timesText}
              onChange={(ev) => {
                setTimesText(ev.target.value)
                const t = ev.target.value
                  .split(/[,;\s]+/)
                  .map((x) => parseNum(x))
                  .filter((x): x is number => x !== undefined)
                set((e) => void (e.conditions.times = [...new Set(t)].sort((a, b) => a - b)))
              }}
            />
          </label>
          <label className="field">
            Auswertung bei / nm
            <NumReq value={c.evalNm} onChange={(v) => set((e) => void (e.conditions.evalNm = v))} />
          </label>
          <label className="field">
            Reserve (Küvetten extra)
            <NumReq value={c.reserveCuvettes} onChange={(v) => set((e) => void (e.conditions.reserveCuvettes = Math.max(0, v)))} />
          </label>
          <label className="field">
            Mindesteinwaage / mg
            <NumReq value={c.minMassMg} onChange={(v) => set((e) => void (e.conditions.minMassMg = Math.max(0, v)))} />
          </label>
        </div>
      )}
    </Panel>
  )
}

// ---------- Komponenten ----------

const DEFAULT_CONC: Record<Role, [number, ConcUnit]> = { PS: [10, 'µM'], CAT: [1, 'µM'], SED: [0.1, 'M'], Substrat: [0.25, 'mM'], Additiv: [1, 'mM'] }

/** Stoff ins Experiment holen und passenden Zugabeweg wählen bzw. anlegen */
function addSubstance(e: Experiment, sub: Substance) {
  if (!e.substances.some((s) => s.id === sub.id)) e.substances.push(structuredClone(sub))
  const [conc, unit] = DEFAULT_CONC[sub.role]
  const comp: Component = { id: uid(), kind: 'substance', substanceId: sub.id, conc, unit, solutionId: '' }
  if ((sub.role === 'PS' || sub.role === 'CAT') && sub.state === 'fest') {
    let ev = e.solutions.find((s) => s.kind === 'evap')
    if (!ev) {
      ev = { id: uid(), kind: 'evap', label: '', name: 'PS + CAT (eingedampft)', phase: 'org', members: [], redissolveMl: Math.round(e.conditions.cuvetteVolume * e.conditions.orgFraction * 1000) / 1000 }
      e.solutions.push(ev)
    }
    if (ev.kind === 'evap') ev.members.push({ componentId: comp.id, massMg: 0, flaskMl: 0 })
    comp.solutionId = ev.id
  } else if (sub.state === 'flüssig') {
    const sol: Solution = { id: uid(), kind: 'neat', label: '', name: `${sub.name} (pur)`, phase: 'aq' }
    e.solutions.push(sol)
    comp.solutionId = sol.id
  } else {
    const sol: Solution = { id: uid(), kind: 'stock', label: '', name: `${sub.name} Lösung`, phase: 'aq', volPerCuvette: 0.3, coActualMg: {} }
    e.solutions.push(sol)
    comp.solutionId = sol.id
  }
  e.components.push(comp)
}

function ComponentsPanel({ exp, plan, set }: { exp: Experiment; plan: Plan; set: Set }) {
  const app = useApp()
  const lib = app.settings.substances
  const [pick, setPick] = useState('')
  const [mode, setMode] = useState<'' | 'new' | 'buffer'>('')
  const [bufferAcid, setBufferAcid] = useState('')
  const usedIds = new Set(exp.components.flatMap((c) => [c.substanceId, c.acidId, c.baseId]))
  // einzeln hinzugefügte Puffer-Säure (hat pKa) + mögliche Basen → Zusammenfassen anbieten
  const plain = exp.components.filter((c) => c.kind === 'substance')
  const looseAcids = plain.filter((c) => substanceOf(exp, c.substanceId)?.pKa !== undefined)
  const baseCands = (acid: Component) =>
    plain.filter((c) => c.id !== acid.id && substanceOf(exp, c.substanceId)?.pKa === undefined && substanceOf(exp, c.substanceId)?.state === 'fest' && componentRole(exp, c) === componentRole(exp, acid))
  const cuvs = sortedCuvettes(exp)

  const range = (c: Component) => {
    const vals = plan.cuvettes.map((p) => p.actualUM[c.id]).filter((v): v is number => v !== undefined && Number.isFinite(v))
    if (!vals.length) return '–'
    const lo = Math.min(...vals)
    const hi = Math.max(...vals)
    const f = (v: number) => fmtSig(fromUM(v, c.unit), 4)
    return Math.abs(hi - lo) < 1e-9 * Math.max(1, hi) ? `${f(lo)} ${c.unit}` : `${f(lo)}–${f(hi)} ${c.unit}`
  }

  return (
    <Panel title="Was kommt in die Küvette?" hint="Standardwerte – pro Küvette weiter unten änderbar">
      {exp.components.length > 0 && (
        <div className="tbl-wrap">
          <table className="tbl">
            <thead>
              <tr>
                <th>Stoff</th>
                <th>Rolle</th>
                <th className="num">Standard-Konz.</th>
                <th className="num">pH / pKa</th>
                <th>Zugabe über</th>
                <th className="num" title="tatsächlich, nach Einwaage und Rundung">In Küvette (tats.)</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {exp.components.map((c) => {
                const role = componentRole(exp, c)
                return (
                  <tr key={c.id}>
                    <td>
                      <b>{componentName(exp, c)}</b>
                      {c.kind === 'buffer' && <span className="muted small"> (Puffer)</span>}
                    </td>
                    <td>
                      <span className={`badge role-${role}`}>{role}</span>
                    </td>
                    <td className="num nowrap">
                      <NumReq value={c.conc} onChange={(v) => set((e) => void (e.components.find((x) => x.id === c.id)!.conc = v))} />{' '}
                      <select value={c.unit} onChange={(ev) => set((e) => void (e.components.find((x) => x.id === c.id)!.unit = ev.target.value as ConcUnit))}>
                        {UNITS.map((u) => (
                          <option key={u}>{u}</option>
                        ))}
                      </select>
                    </td>
                    <td className="num nowrap">
                      {c.kind === 'buffer' ? (
                        <>
                          pH <NumReq value={c.pH ?? 7} onChange={(v) => set((e) => void (e.components.find((x) => x.id === c.id)!.pH = v))} />
                          <div className="small muted">
                            pKa{' '}
                            <Num
                              value={c.pKa}
                              placeholder={String(bufferPKa(exp, c))}
                              onChange={(v) => set((e) => void (e.components.find((x) => x.id === c.id)!.pKa = v))}
                            />
                          </div>
                          <BufferMix exp={exp} c={c} />
                        </>
                      ) : (
                        <span className="muted">–</span>
                      )}
                    </td>
                    <td>
                      <select value={c.solutionId} onChange={(ev) => set((e) => moveToSolution(e, c.id, ev.target.value))}>
                        <option value="">– wählen –</option>
                        {exp.solutions.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.name}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="num nowrap">{range(c)}</td>
                    <td>
                      <button className="icon" title="Entfernen" onClick={() => set((e) => removeComponent(e, c.id))}>
                        ✕
                      </button>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
      {!exp.components.length && <p className="muted">Noch keine Stoffe. Füge Photosensitizer, Katalysator, Opferdonor/Puffer und Substrat hinzu.</p>}

      <div className="row" style={{ marginTop: 12 }}>
        <select value={pick} onChange={(e) => setPick(e.target.value)}>
          <option value="">Stoff aus Bibliothek …</option>
          {ROLES.map((r) => {
            const items = lib.filter((s) => s.role === r)
            if (!items.length) return null
            return (
              <optgroup key={r} label={ROLE_NAMES[r]}>
                {items.map((s) => (
                  <option key={s.id} value={s.id} disabled={usedIds.has(s.id)}>
                    {s.name} ({fmtSig(s.mw, 6)} g/mol)
                  </option>
                ))}
              </optgroup>
            )
          })}
        </select>
        <button
          className="btn"
          disabled={!pick}
          onClick={() => {
            const sub = lib.find((s) => s.id === pick)
            if (sub?.pKa !== undefined) {
              // Säure mit pKa → als Puffer-Paar anlegen (pH einstellbar)
              setBufferAcid(sub.id)
              setMode('buffer')
            } else if (sub) set((e) => addSubstance(e, sub))
            setPick('')
          }}
        >
          Hinzufügen
        </button>
        <button
          className="btn"
          onClick={() => {
            setBufferAcid('')
            setMode(mode === 'buffer' ? '' : 'buffer')
          }}
        >
          + Puffer (Säure/Base)
        </button>
        <button className="btn" onClick={() => setMode(mode === 'new' ? '' : 'new')}>
          + Neuer Stoff
        </button>
        {!lib.length && (
          <span className="small muted">
            Bibliothek ist leer – lege Stoffe über „+ Neuer Stoff“ oder unter <a href="#/einstellungen">Einstellungen</a> an.
          </span>
        )}
      </div>
      {mode === 'new' && (
        <NewSubstanceForm
          onDone={(sub) => {
            setMode('')
            if (sub) {
              updateSettings((s) => void s.substances.push(sub))
              set((e) => addSubstance(e, sub))
            }
          }}
        />
      )}
      {mode === 'buffer' && <NewBufferForm key={bufferAcid} exp={exp} lib={lib} initialAcid={bufferAcid} onDone={() => setMode('')} set={set} />}
      {looseAcids.map((a) => {
        const acidName = componentName(exp, a)
        const bases = baseCands(a)
        return (
          <div key={a.id} className="msg warn" style={{ marginTop: 10 }}>
            <b>{acidName}</b> ist einzeln eingetragen – so lässt sich kein pH einstellen. Säure und Base gehören zusammen als <b>Puffer-Paar</b> (fixe Gesamtkonzentration und
            Gesamtvolumen, Verhältnis aus dem pH).{' '}
            {bases.map((b) => (
              <button key={b.id} className="btn small" style={{ marginLeft: 6 }} onClick={() => set((e) => mergeToBuffer(e, e.components.find((x) => x.id === a.id)!, e.components.find((x) => x.id === b.id)!))}>
                {acidName} + {componentName(exp, b)} als Puffer zusammenfassen
              </button>
            ))}
            {!bases.length && ' Füge die Base (z. B. NaA) hinzu oder nutze „+ Puffer (Säure/Base)“.'}
          </div>
        )
      })}
      {cuvs.length === 0 && <p className="small muted">Hinweis: noch keine Küvetten angelegt.</p>}
    </Panel>
  )
}

/** Puffer-Paar (Säure + Base, getrennt eingewogen) mit eigenem Zugabeweg anlegen */
function createBuffer(e: Experiment, lib: Substance[], o: { acid: string; base: string; name: string; concM: number; pH: number; pairVolume: number }) {
  for (const id of [o.acid, o.base]) {
    const s = lib.find((x) => x.id === id) ?? e.substances.find((x) => x.id === id)
    if (s && !e.substances.some((x) => x.id === id)) e.substances.push(structuredClone(s))
  }
  const usedLabels = new Set(e.solutions.map((s) => s.label))
  const label = 'ABCDEFGH'.split('').find((l) => !usedLabels.has(l)) ?? ''
  const nm = o.name.trim()
  const sol: Solution = { id: uid(), kind: 'buffer', label, name: `${nm || 'Puffer'} (Stamm ${label})`, phase: 'aq', pairVolume: o.pairVolume }
  e.solutions.push(sol)
  e.components.push({ id: uid(), kind: 'buffer', name: nm || undefined, acidId: o.acid, baseId: o.base, conc: o.concM, unit: 'M', pH: o.pH, solutionId: sol.id })
}

/** Einzeln hinzugefügte Säure + Base zu einem Puffer zusammenfassen; pH aus dem bisherigen Verhältnis */
function mergeToBuffer(e: Experiment, acidComp: Component, baseComp: Component) {
  const acid = e.substances.find((x) => x.id === acidComp.substanceId)!
  const base = e.substances.find((x) => x.id === baseComp.substanceId)!
  const ca = toUM(acidComp.conc, acidComp.unit)
  const cb = toUM(baseComp.conc, baseComp.unit)
  const pH = ca > 0 && cb > 0 ? Math.round((acid.pKa! + Math.log10(cb / ca)) * 100) / 100 : 6
  const concM = ca + cb > 0 ? Math.round(((ca + cb) / 1e6) * 1e6) / 1e6 : 0.1
  const subs = [structuredClone(acid), structuredClone(base)]
  removeComponent(e, acidComp.id)
  removeComponent(e, baseComp.id)
  createBuffer(e, subs, { acid: acid.id, base: base.id, name: `${acid.name}/${base.name}`, concM, pH, pairVolume: 1.2 })
}

/** passende Base zu einer Säure in der Bibliothek (gleiche Rolle, fest, ohne pKa) – nur wenn eindeutig */
function guessBase(lib: Substance[], acidId: string): string {
  const acid = lib.find((s) => s.id === acidId)
  const cands = lib.filter((s) => s.id !== acidId && s.state === 'fest' && s.pKa === undefined && s.role === acid?.role)
  return cands.length === 1 ? cands[0].id : ''
}

/** „pro Küvette: x mL Säure + y mL Base (je … M)“ */
function BufferMix({ exp, c }: { exp: Experiment; c: Component }) {
  const sol = exp.solutions.find((x) => x.id === c.solutionId)
  if (sol?.kind !== 'buffer') return null
  const f = fractionAcid(c.pH ?? 7, bufferPKa(exp, c))
  const stockM = (toUM(c.conc, c.unit) * exp.conditions.cuvetteVolume) / sol.pairVolume / 1e6
  return (
    <div className="small" style={{ textAlign: 'left', marginTop: 4, color: 'var(--text)' }}>
      pro Küvette: <b>{fmt(sol.pairVolume * f)} mL</b> {substanceOf(exp, c.acidId)?.name} + <b>{fmt(sol.pairVolume * (1 - f))} mL</b> {substanceOf(exp, c.baseId)?.name}
      <div className="muted">
        = {fmt(sol.pairVolume)} mL, beide Stämme {fmtSig(stockM, 4)} M
      </div>
    </div>
  )
}

function moveToSolution(e: Experiment, compId: string, solId: string) {
  const c = e.components.find((x) => x.id === compId)!
  for (const s of e.solutions) if (s.kind === 'evap') s.members = s.members.filter((m) => m.componentId !== compId)
  c.solutionId = solId
  const sol = e.solutions.find((s) => s.id === solId)
  if (sol?.kind === 'evap') sol.members.push({ componentId: compId, massMg: 0, flaskMl: 0 })
}

function removeComponent(e: Experiment, compId: string) {
  e.components = e.components.filter((c) => c.id !== compId)
  for (const s of e.solutions) if (s.kind === 'evap') s.members = s.members.filter((m) => m.componentId !== compId)
  for (const cv of e.cuvettes) {
    delete cv.conc[compId]
    delete cv.pH[compId]
  }
  // nicht mehr benutzte Zugabewege (außer Eindampfen) entfernen
  e.solutions = e.solutions.filter((s) => e.components.some((c) => c.solutionId === s.id))
  e.substances = e.substances.filter((s) => e.components.some((c) => c.substanceId === s.id || c.acidId === s.id || c.baseId === s.id))
}

export function NewSubstanceForm({ onDone }: { onDone: (s: Substance | null) => void }) {
  const [s, setS] = useState<Substance>({ id: uid(), name: '', mw: 0, role: 'PS', state: 'fest' })
  const ok = s.name.trim() && s.mw > 0 && (s.state === 'fest' || (s.density ?? 0) > 0)
  return (
    <div className="card" style={{ marginTop: 12 }}>
      <div className="form">
        <label className="field">
          Name
          <input autoFocus value={s.name} onChange={(e) => setS({ ...s, name: e.target.value })} />
        </label>
        <label className="field">
          Molare Masse / g/mol
          <NumReq value={s.mw} onChange={(v) => setS({ ...s, mw: v })} />
        </label>
        <label className="field">
          Rolle
          <select value={s.role} onChange={(e) => setS({ ...s, role: e.target.value as Role })}>
            {ROLES.map((r) => (
              <option key={r} value={r}>
                {ROLE_NAMES[r]}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          Zustand
          <select value={s.state} onChange={(e) => setS({ ...s, state: e.target.value as Substance['state'] })}>
            <option value="fest">fest (einwiegen)</option>
            <option value="flüssig">flüssig (pipettieren)</option>
          </select>
        </label>
        {s.state === 'flüssig' && (
          <label className="field">
            Dichte / g/mL
            <Num value={s.density} onChange={(v) => setS({ ...s, density: v })} />
          </label>
        )}
        <label className="field">
          pKa (nur Puffer-Säure)
          <Num value={s.pKa} onChange={(v) => setS({ ...s, pKa: v })} />
        </label>
      </div>
      <div className="row" style={{ marginTop: 10 }}>
        <button className="btn primary" disabled={!ok} onClick={() => onDone({ ...s, name: s.name.trim() })}>
          In Bibliothek und Experiment übernehmen
        </button>
        <button className="btn ghost" onClick={() => onDone(null)}>
          Abbrechen
        </button>
      </div>
    </div>
  )
}

function NewBufferForm({ exp, lib, initialAcid, onDone, set }: { exp: Experiment; lib: Substance[]; initialAcid?: string; onDone: () => void; set: Set }) {
  const firstAcid = initialAcid || (lib.find((s) => s.pKa !== undefined)?.id ?? '')
  const [acid, setAcid] = useState(firstAcid)
  const [base, setBase] = useState(() => guessBase(lib, firstAcid))
  const [name, setName] = useState('')
  const [concM, setConcM] = useState(0.1)
  const [pH, setPH] = useState(6)
  const [pairVolume, setPairVolume] = useState(1.2)
  const opts = lib.filter((s) => s.state === 'fest')
  const acidSub = lib.find((s) => s.id === acid)
  const f = acidSub?.pKa !== undefined ? fractionAcid(pH, acidSub.pKa) : NaN
  const stockM = (concM * exp.conditions.cuvetteVolume) / pairVolume
  return (
    <div className="card" style={{ marginTop: 12 }}>
      <p className="small muted" style={{ marginTop: 0 }}>
        Säure und Base werden getrennt eingewogen und in der GB mit Wasser auf dieselbe Stammkonzentration gebracht. Pro Küvette kommen zusammen immer gleich viel mL hinein;
        das Verhältnis Säure : Base ergibt sich aus pH und pKa (Henderson-Hasselbalch). So bleibt die Gesamtkonzentration in der Küvette fest.
      </p>
      <div className="form">
        <label className="field">
          Säure (z. B. Ascorbinsäure)
          <select
            value={acid}
            onChange={(e) => {
              setAcid(e.target.value)
              if (!base) setBase(guessBase(lib, e.target.value))
            }}
          >
            <option value="">–</option>
            {opts.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
                {s.pKa !== undefined ? ` (pKa ${s.pKa})` : ''}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          Base (z. B. Natriumascorbat)
          <select value={base} onChange={(e) => setBase(e.target.value)}>
            <option value="">–</option>
            {opts.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          Name (optional)
          <input value={name} placeholder="z. B. Ascorbat" onChange={(e) => setName(e.target.value)} />
        </label>
        <label className="field">
          Gesamtkonz. in der Küvette / M
          <NumReq value={concM} onChange={setConcM} />
        </label>
        <label className="field">
          pH
          <NumReq value={pH} onChange={setPH} />
        </label>
        <label className="field">
          Säure + Base zusammen pro Küvette / mL
          <NumReq value={pairVolume} onChange={setPairVolume} />
        </label>
      </div>
      {acid && acidSub?.pKa === undefined && <div className="msg warn">Für {acidSub?.name} ist in der Bibliothek kein pKa hinterlegt – bitte unter Einstellungen → Stoffbibliothek eintragen.</div>}
      {Number.isFinite(f) && base && (
        <p className="small" style={{ marginBottom: 0 }}>
          Ergibt: beide Stammlösungen <b>{fmtSig(stockM, 4)} M</b>, pro Küvette <b>{fmt(pairVolume * f)} mL</b> {acidSub?.name} + <b>{fmt(pairVolume * (1 - f))} mL</b>{' '}
          {lib.find((s) => s.id === base)?.name}.
        </p>
      )}
      <div className="row" style={{ marginTop: 10 }}>
        <button
          className="btn primary"
          disabled={!acid || !base || acid === base || acidSub?.pKa === undefined}
          onClick={() => {
            set((e) => createBuffer(e, lib, { acid, base, name, concM, pH, pairVolume }))
            onDone()
          }}
        >
          Puffer hinzufügen
        </button>
        <button className="btn ghost" onClick={onDone}>
          Abbrechen
        </button>
      </div>
      {exp.components.some((c) => c.kind === 'buffer') && <p className="small muted">Es gibt schon einen Puffer in diesem Experiment.</p>}
    </div>
  )
}

// ---------- Zugabewege ----------

function SolutionsPanel({ exp, plan, set }: { exp: Experiment; plan: Plan; set: Set }) {
  const [open, setOpen] = useState(false)
  const phaseName = (p: Phase) => (p === 'org' ? exp.conditions.orgSolvent : exp.conditions.aqSolvent)
  const setSol = (id: string, fn: (s: Solution) => void) => set((e) => fn(e.solutions.find((s) => s.id === id)!))
  const addSol = (kind: Solution['kind']) =>
    set((e) => {
      const id = uid()
      const base = { id, label: '', name: 'Neue Lösung' }
      if (kind === 'stock') e.solutions.push({ ...base, kind, phase: 'aq', volPerCuvette: 0.3, coActualMg: {} })
      if (kind === 'evap') e.solutions.push({ ...base, kind, name: 'Eindampfen', phase: 'org', members: [], redissolveMl: 1.5 })
      if (kind === 'buffer') e.solutions.push({ ...base, kind, phase: 'aq', pairVolume: 1.2 })
      if (kind === 'neat') e.solutions.push({ ...base, kind, phase: 'aq' })
    })

  return (
    <Panel
      title="Zugabewege (Stammlösungen)"
      hint="wie jeder Stoff in die Küvette kommt – meist wie in der letzten Version"
      right={
        <button className="btn small" onClick={() => setOpen(!open)}>
          {open ? 'Einklappen' : 'Details'}
        </button>
      }
    >
      {!open ? (
        <div className="summary">
          {exp.solutions.map((s) => {
            const members = exp.components.filter((c) => c.solutionId === s.id)
            return (
              <span key={s.id} className="chip">
                <b>{s.name}</b>: {members.map((c) => componentName(exp, c)).join(' + ') || '–'} · {s.kind === 'evap' ? `${fmtSig(s.redissolveMl, 4)} mL ${phaseName(s.phase)}` : s.kind === 'stock' ? `${fmt(s.volPerCuvette)} mL/Küvette` : s.kind === 'buffer' ? `${fmt(s.pairVolume)} mL/Küvette` : 'pur'}
              </span>
            )
          })}
          {!exp.solutions.length && <span className="muted">Entstehen automatisch beim Hinzufügen von Stoffen.</span>}
        </div>
      ) : (
        <div className="sol-grid">
          {exp.solutions.map((s) => {
            const members = exp.components.filter((c) => c.solutionId === s.id)
            const vessels = plan.vessels.filter((v) => v.solutionId === s.id)
            return (
              <div key={s.id} className={`card sol-card k-${s.kind}`}>
                <div className="row" style={{ marginBottom: 8 }}>
                  <span className="small muted">{KIND_NAMES[s.kind]}</span>
                  <span className="spacer" />
                  <button
                    className="icon"
                    title="Zugabeweg löschen"
                    onClick={() =>
                      set((e) => {
                        e.solutions = e.solutions.filter((x) => x.id !== s.id)
                        for (const c of e.components) if (c.solutionId === s.id) c.solutionId = ''
                      })
                    }
                  >
                    ✕
                  </button>
                </div>
                <div className="form" style={{ gridTemplateColumns: '1fr 70px 120px' }}>
                  <label className="field">
                    Name
                    <input value={s.name} onChange={(ev) => setSol(s.id, (x) => void (x.name = ev.target.value))} />
                  </label>
                  <label className="field">
                    Kürzel
                    <input value={s.label} onChange={(ev) => setSol(s.id, (x) => void (x.label = ev.target.value))} />
                  </label>
                  <label className="field">
                    Phase
                    <select value={s.phase} onChange={(ev) => setSol(s.id, (x) => void (x.phase = ev.target.value as Phase))}>
                      <option value="aq">{exp.conditions.aqSolvent}</option>
                      <option value="org">{exp.conditions.orgSolvent}</option>
                    </select>
                  </label>
                </div>
                <p className="small" style={{ margin: '10px 0 6px' }}>
                  Enthält: <b>{members.map((c) => componentName(exp, c)).join(' + ') || '– (oben bei „Zugabe über“ zuordnen)'}</b>
                </p>
                {s.kind === 'stock' && (
                  <>
                    <div className="form" style={{ gridTemplateColumns: '1fr 1fr' }}>
                      <label className="field">
                        Volumen pro Küvette / mL
                        <NumReq value={s.volPerCuvette} onChange={(v) => setSol(s.id, (x) => x.kind === 'stock' && void (x.volPerCuvette = v))} />
                      </label>
                      {members.filter((c) => c.kind === 'substance').length > 1 && (
                        <label className="field">
                          Eingewogen wird (bestimmt Volumen)
                          <select value={stockLead(exp, s)?.id ?? ''} onChange={(ev) => setSol(s.id, (x) => x.kind === 'stock' && void (x.leadId = ev.target.value))}>
                            {members.map((c) => (
                              <option key={c.id} value={c.id}>
                                {componentName(exp, c)}
                              </option>
                            ))}
                          </select>
                        </label>
                      )}
                    </div>
                    {vessels.map((v) => (
                      <p key={v.key} className="small muted">
                        Stamm: {fmtSig(v.stockUM / 1000, 4)} mM · Bedarf {fmt(v.requiredMl)} mL inkl. Reserve · Vorschlag ≥ {fmt(v.suggestedMg, 2)} mg {v.substance.name}
                        {v.extras.map((x) => (x.liquid ? ` + ${fmtSig(x.ul ?? 0, 3)} µL ${x.name}` : ` + ${fmt(x.suggestedMg, 2)} mg ${x.name}`)).join('')}
                      </p>
                    ))}
                  </>
                )}
                {s.kind === 'buffer' && (
                  <>
                    <label className="field">
                      Säure + Base zusammen pro Küvette / mL
                      <NumReq value={s.pairVolume} onChange={(v) => setSol(s.id, (x) => x.kind === 'buffer' && void (x.pairVolume = v))} />
                    </label>
                    {members
                      .filter((c) => c.kind === 'buffer')
                      .map((c) => {
                        const pKa = bufferPKa(exp, c)
                        const f = fractionAcid(c.pH ?? 7, pKa)
                        return (
                          <p key={c.id} className="small muted">
                            Beide Stammlösungen {fmtSig(vessels[0]?.stockUM / 1e6, 4)} M · bei pH {c.pH}: {fmt(s.pairVolume * f)} mL {substanceOf(exp, c.acidId)?.name} + {fmt(s.pairVolume * (1 - f))} mL{' '}
                            {substanceOf(exp, c.baseId)?.name}
                          </p>
                        )
                      })}
                  </>
                )}
                {s.kind === 'evap' && (
                  <>
                    <label className="field">
                      In der GB aufnehmen in / mL {phaseName(s.phase)}
                      <NumReq value={s.redissolveMl} onChange={(v) => setSol(s.id, (x) => x.kind === 'evap' && void (x.redissolveMl = v))} />
                    </label>
                    <label className="field">
                      Lösungsmittel der Messkolben (für Experimentalteil)
                      <input value={s.flaskSolvent ?? ''} placeholder="z. B. CH2Cl2" onChange={(e) => setSol(s.id, (x) => x.kind === 'evap' && void (x.flaskSolvent = e.target.value || undefined))} />
                    </label>
                    <EvapTable exp={exp} plan={plan} sol={s} set={set} />
                  </>
                )}
                {s.kind === 'neat' && <p className="small muted">Volumen pro Küvette aus Konzentration, Molmasse und Dichte.</p>}
              </div>
            )
          })}
          <div className="card" style={{ borderStyle: 'dashed' }}>
            <h3>Weiteren Zugabeweg anlegen</h3>
            <div className="col" style={{ alignItems: 'flex-start' }}>
              {(Object.keys(KIND_NAMES) as Solution['kind'][]).map((k) => (
                <button key={k} className="btn small" onClick={() => addSol(k)}>
                  + {KIND_NAMES[k]}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </Panel>
  )
}

/** Messkolben-Stammlösungen für Eindampf-Aliquote (auch auf der Einwaage-Seite) */
export function EvapTable({ exp, plan, sol, set }: { exp: Experiment; plan: Plan; sol: Solution; set: Set }) {
  if (sol.kind !== 'evap') return null
  const members = exp.components.filter((c) => c.solutionId === sol.id)
  const upd = (compId: string, fn: (m: { componentId: string; massMg: number; flaskMl: number }) => void) =>
    set((e) => {
      const s = e.solutions.find((x) => x.id === sol.id)
      if (s?.kind !== 'evap') return
      let m = s.members.find((x) => x.componentId === compId)
      if (!m) {
        m = { componentId: compId, massMg: 0, flaskMl: 0 }
        s.members.push(m)
      }
      fn(m)
    })
  return (
    <table className="tbl compact" style={{ marginTop: 6 }}>
      <thead>
        <tr>
          <th>Stoff</th>
          <th className="num">Einwaage / mg</th>
          <th className="num">Messkolben / mL</th>
          <th className="num">Stamm / µM</th>
          <th className="num">µL pro Küvette</th>
        </tr>
      </thead>
      <tbody>
        {members.map((c) => {
          const m = sol.members.find((x) => x.componentId === c.id)
          const st = plan.evapStocks.find((x) => x.componentId === c.id)
          const uls = plan.cuvettes.flatMap((p) => p.additions.filter((a) => a.solutionId === sol.id).flatMap((a) => a.evap?.filter((it) => it.componentId === c.id).map((it) => it.ul) ?? []))
          const lo = uls.length ? Math.min(...uls) : 0
          const hi = uls.length ? Math.max(...uls) : 0
          return (
            <tr key={c.id}>
              <td>{componentName(exp, c)}</td>
              <td className="num">
                <NumReq value={m?.massMg ?? 0} onChange={(v) => upd(c.id, (x) => void (x.massMg = v))} />
              </td>
              <td className="num">
                <NumReq value={m?.flaskMl ?? 0} onChange={(v) => upd(c.id, (x) => void (x.flaskMl = v))} />
              </td>
              <td className="num">{st && st.stockUM > 0 ? fmtSig(st.stockUM, 4) : '–'}</td>
              <td className="num">{uls.length ? (lo === hi ? lo : `${lo}–${hi}`) : '–'}</td>
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}

// ---------- Küvetten ----------

function CuvettesPanel({ exp, plan, set }: { exp: Experiment; plan: Plan; set: Set }) {
  const cuvs = sortedCuvettes(exp)
  const [gen, setGen] = useState(false)
  const [showBalance, setShowBalance] = useState(false)
  const groupNames = [...new Set(exp.cuvettes.map((c) => c.group).filter(Boolean))]
  const setCuv = (id: string, fn: (c: Cuvette) => void) => set((e) => fn(e.cuvettes.find((c) => c.id === id)!))
  const renumber = (e: Experiment) => [...e.cuvettes].sort((a, b) => a.no - b.no).forEach((c, i) => (c.no = i + 1))
  const guardData = () => !exp.spectra.length || window.confirm('Es gibt schon Messdaten. Küvetten-Nummern können sich verschieben – trotzdem fortfahren?')

  return (
    <Panel
      title={`Küvetten (${cuvs.length})`}
      hint="leere Felder = Standardwert · gleiche Gruppe = Replikate (werden gemittelt)"
      right={
        <>
          <button className="btn small" onClick={() => setGen(!gen)}>
            Reihe erzeugen …
          </button>
          <button
            className="btn small"
            onClick={() =>
              set((e) => {
                e.cuvettes.push(newCuvette(e.cuvettes.length + 1))
              })
            }
          >
            + Küvette
          </button>
        </>
      }
    >
      {gen && <SeriesGenerator exp={exp} set={set} onDone={() => setGen(false)} guard={guardData} />}
      <datalist id="groups">
        {groupNames.map((g) => (
          <option key={g} value={g} />
        ))}
      </datalist>
      <div className="tbl-wrap">
        <table className="tbl">
          <thead>
            <tr>
              <th>Nr.</th>
              <th>Bezeichnung</th>
              <th>Replikat-Gruppe</th>
              <th>Licht</th>
              {exp.components.map((c) => (
                <th key={c.id} className="num">
                  {componentName(exp, c)} / {c.unit}
                </th>
              ))}
              {exp.components
                .filter((c) => c.kind === 'buffer')
                .map((c) => (
                  <th key={`ph-${c.id}`} className="num">
                    pH
                  </th>
                ))}
              <th>Bilanz</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {cuvs.map((cv) => {
              const cp = plan.cuvettes.find((p) => p.cuvette.id === cv.id)
              return (
                <tr key={cv.id} className={cv.irradiated ? '' : 'dark'}>
                  <td>
                    <b>K{cv.no}</b>
                  </td>
                  <td>
                    <input value={cv.title} placeholder={cuvetteTitle(exp, { ...cv, title: '' })} style={{ width: 200 }} onChange={(e) => setCuv(cv.id, (c) => void (c.title = e.target.value))} />
                  </td>
                  <td>
                    <input list="groups" value={cv.group} placeholder="–" style={{ width: 110 }} onChange={(e) => setCuv(cv.id, (c) => void (c.group = e.target.value))} />
                  </td>
                  <td>
                    <label className="check" title={cv.irradiated ? 'wird bestrahlt' : 'Dunkelkontrolle'}>
                      <input type="checkbox" checked={cv.irradiated} onChange={(e) => setCuv(cv.id, (c) => void (c.irradiated = e.target.checked))} />
                      {cv.irradiated ? '' : <span className="small muted">dunkel</span>}
                    </label>
                  </td>
                  {exp.components.map((c) => (
                    <td key={c.id} className="num">
                      <Num
                        value={cv.conc[c.id]}
                        placeholder={fmtSig(c.conc, 4)}
                        onChange={(v) =>
                          setCuv(cv.id, (x) => {
                            if (v === undefined) delete x.conc[c.id]
                            else x.conc[c.id] = v
                          })
                        }
                      />
                    </td>
                  ))}
                  {exp.components
                    .filter((c) => c.kind === 'buffer')
                    .map((c) => (
                      <td key={`ph-${c.id}`} className="num">
                        <Num
                          value={cv.pH[c.id]}
                          placeholder={String(c.pH ?? 7)}
                          onChange={(v) =>
                            setCuv(cv.id, (x) => {
                              if (v === undefined) delete x.pH[c.id]
                              else x.pH[c.id] = v
                            })
                          }
                        />
                      </td>
                    ))}
                  <td>{cp && (cp.errors.length ? <span className="badge err" title={cp.errors.join('\n')}>⚠ {cp.errors.length}</span> : <span className="badge ok">✓</span>)}</td>
                  <td className="nowrap">
                    <button
                      className="icon"
                      title="Duplizieren (z. B. als Replikat)"
                      onClick={() =>
                        set((e) => {
                          const copy = { ...structuredClone(cv), id: uid(), no: e.cuvettes.length + 1 }
                          e.cuvettes.push(copy)
                        })
                      }
                    >
                      ⧉
                    </button>
                    <button
                      className="icon"
                      title="Löschen"
                      onClick={() => {
                        if (!guardData()) return
                        set((e) => {
                          e.cuvettes = e.cuvettes.filter((c) => c.id !== cv.id)
                          e.spectra = e.spectra.filter((s) => s.cuvetteNo !== cv.no)
                          for (const s of e.spectra) if (s.cuvetteNo > cv.no) s.cuvetteNo--
                          renumber(e)
                        })
                      }}
                    >
                      ✕
                    </button>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <div className="row" style={{ marginTop: 8 }}>
        <button className="btn small ghost" onClick={() => setShowBalance(!showBalance)}>
          {showBalance ? '▾' : '▸'} Lösungsmittelbilanz pro Küvette
        </button>
      </div>
      {showBalance && (
        <table className="tbl small">
          <thead>
            <tr>
              <th>Küvette</th>
              <th className="num">{exp.conditions.orgSolvent} aus Zugaben</th>
              <th className="num">{exp.conditions.aqSolvent} aus Zugaben</th>
              <th className="num">{exp.conditions.orgSolvent} auffüllen</th>
              <th className="num">{exp.conditions.aqSolvent} auffüllen</th>
              <th>Hinweise</th>
            </tr>
          </thead>
          <tbody>
            {plan.cuvettes.map((cp) => (
              <tr key={cp.cuvette.id}>
                <td>K{cp.cuvette.no}</td>
                <td className="num">{fmt(cp.orgMl)} mL</td>
                <td className="num">{fmt(cp.aqMl)} mL</td>
                <td className="num">{cp.fillOrg > 0.0005 ? `${fmt(cp.fillOrg)} mL` : '–'}</td>
                <td className="num">{cp.fillAq > 0.0005 ? `${fmt(cp.fillAq)} mL` : '–'}</td>
                <td className="small" style={{ color: 'var(--err)' }}>
                  {cp.errors.join(' ')}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Panel>
  )
}

function SeriesGenerator({ exp, set, onDone, guard }: { exp: Experiment; set: Set; onDone: () => void; guard: () => boolean }) {
  const [compId, setCompId] = useState(exp.components[0]?.id ?? '')
  const [what, setWhat] = useState<'conc' | 'pH'>('conc')
  const [values, setValues] = useState('')
  const [reps, setReps] = useState(2)
  const [dark, setDark] = useState(true)
  const comp = exp.components.find((c) => c.id === compId)
  const vals = values
    .split(/[;\s]+/)
    .map((x) => parseNum(x.replace(/,$/, '')))
    .filter((x): x is number => x !== undefined)
  const n = vals.length * reps + (dark ? 1 : 0)
  return (
    <div className="card" style={{ marginBottom: 12, background: '#fcfbf9' }}>
      <div className="row" style={{ alignItems: 'flex-end' }}>
        <label className="field">
          Variieren
          <select value={compId} onChange={(e) => setCompId(e.target.value)}>
            {exp.components.map((c) => (
              <option key={c.id} value={c.id}>
                {componentName(exp, c)}
              </option>
            ))}
          </select>
        </label>
        {comp?.kind === 'buffer' && (
          <label className="field">
            Größe
            <select value={what} onChange={(e) => setWhat(e.target.value as 'conc' | 'pH')}>
              <option value="conc">Konzentration</option>
              <option value="pH">pH</option>
            </select>
          </label>
        )}
        <label className="field grow">
          Werte ({what === 'pH' ? 'pH' : comp?.unit}, durch Leerzeichen oder Semikolon getrennt)
          <input value={values} placeholder="z. B. 2.5; 15; 20; 25" onChange={(e) => setValues(e.target.value)} />
        </label>
        <label className="field">
          Replikate
          <NumReq value={reps} onChange={(v) => setReps(Math.max(1, Math.round(v)))} />
        </label>
        <label className="check" style={{ paddingBottom: 8 }}>
          <input type="checkbox" checked={dark} onChange={(e) => setDark(e.target.checked)} /> + Dunkelkontrolle
        </label>
      </div>
      <div className="row" style={{ marginTop: 10 }}>
        <span className="small muted">
          Ergibt {n} Küvetten{vals.length ? `: ${vals.map((v) => `${fmtSig(v, 4)}${what === 'pH' ? '' : ` ${comp?.unit}`} ×${reps}`).join(', ')}${dark ? ', 1 × dunkel (Standard)' : ''}` : ''}. Ersetzt die bisherigen Küvetten.
        </span>
        <span className="spacer" />
        <button
          className="btn primary"
          disabled={!vals.length || !comp}
          onClick={() => {
            if (!guard()) return
            set((e) => {
              const list: Cuvette[] = []
              for (const v of vals)
                for (let r = 0; r < reps; r++) {
                  const cv = newCuvette(list.length + 1)
                  if (what === 'pH') cv.pH[compId] = v
                  else cv.conc[compId] = v
                  cv.group = reps > 1 ? (what === 'pH' ? `pH ${fmtSig(v, 3)}` : `${fmtSig(v, 4)} ${comp!.unit}`) : ''
                  list.push(cv)
                }
              if (dark) {
                const cv = newCuvette(list.length + 1)
                cv.irradiated = false
                list.push(cv)
              }
              e.cuvettes = list
              e.spectra = []
            })
            onDone()
          }}
        >
          Küvetten erzeugen
        </button>
        <button className="btn ghost" onClick={onDone}>
          Abbrechen
        </button>
      </div>
    </div>
  )
}


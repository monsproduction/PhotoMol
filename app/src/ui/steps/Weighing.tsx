import type { Experiment } from '../../model/types.ts'
import { volText, type Vessel } from '../../model/calc.ts'
import { prepLines, type Line } from '../../model/report.ts'
import { fmt, fmtSig } from '../../model/util.ts'
import { updateExp, useApp } from '../../store.ts'
import { Messages, Num, Panel } from '../common.tsx'
import type { StepProps } from '../ExperimentView.tsx'
import { EvapTable } from './Planning.tsx'

function setActual(e: Experiment, v: Vessel, mg: number | undefined) {
  const sol = e.solutions.find((s) => s.id === v.solutionId)
  if (!sol) return
  const part = v.key.split(':')[1]
  if (sol.kind === 'stock') sol.actualMg = mg
  if (sol.kind === 'buffer') {
    if (part === 'acid') sol.actualAcidMg = mg
    else sol.actualBaseMg = mg
  }
}

export function WeighingStep({ exp, plan }: StepProps) {
  const app = useApp()
  const pip = app.settings.pipettes
  const set = (fn: (e: Experiment) => void) => updateExp(exp.id, fn)
  const prep = prepLines(plan, pip)
  const evapSols = exp.solutions.filter((s) => s.kind === 'evap')
  const missing = plan.vessels.filter((v) => v.usesSuggested).length

  return (
    <div className="col">
      <Panel
        title="Einwiegen"
        hint="Vorschlag = Mindestmenge. Wiege ungefähr so viel ein und trage die tatsächliche Masse ein – das Lösungsmittelvolumen wird daraus berechnet."
      >
        {!plan.vessels.length ? (
          <p className="muted">Keine Stammlösungen zum Einwiegen geplant.</p>
        ) : (
          <div className="tbl-wrap">
            <table className="tbl">
              <thead>
                <tr>
                  <th>Stammlösung</th>
                  <th>Stoff</th>
                  <th className="num">Stamm-Konz.</th>
                  <th className="num">Bedarf (inkl. Reserve)</th>
                  <th className="num">Vorschlag</th>
                  <th className="num">Tatsächlich / mg</th>
                  <th className="num">→ Lösungsmittel zugeben</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {plan.vessels.map((v) => {
                  const t = volText(v.solventMl, pip)
                  return [
                    <tr key={v.key}>
                      <td>
                        <b>{v.label}</b>
                      </td>
                      <td>{v.substance.name}</td>
                      <td className="num nowrap">{v.stockUM >= 1e5 ? `${fmtSig(v.stockUM / 1e6, 4)} M` : `${fmtSig(v.stockUM / 1000, 4)} mM`}</td>
                      <td className="num nowrap">{fmt(v.requiredMl)} mL</td>
                      <td className="num nowrap">≥ {fmt(v.suggestedMg, 2)} mg</td>
                      <td className="num">
                        <Num className="wide" value={v.actualMg} placeholder={fmt(v.suggestedMg, 2)} onChange={(mg) => set((e) => setActual(e, v, mg))} />
                      </td>
                      <td className="num nowrap">
                        <b>{t.main}</b> {v.solventName}
                        {t.split && <div className="small muted">{t.split}</div>}
                      </td>
                      <td>
                        {v.usesSuggested ? (
                          <span className="badge warn">Einwaage fehlt</span>
                        ) : v.enough ? (
                          <span className="badge ok">reicht für {Math.floor((v.volumeMl / v.usedMl) * plan.cuvettes.length + 1e-9)} Küv.</span>
                        ) : (
                          <span className="badge err">zu wenig</span>
                        )}
                      </td>
                    </tr>,
                    ...v.extras.map((x) => (
                      <tr key={`${v.key}:${x.componentId}`}>
                        <td />
                        <td colSpan={2} className="small">
                          + {x.name} (gleiche Stammlösung)
                        </td>
                        <td />
                        <td className="num small nowrap">{x.liquid ? `${fmtSig(x.ul ?? 0, 4)} µL` : `${fmt(x.suggestedMg, 2)} mg`}</td>
                        <td className="num">
                          {x.liquid ? (
                            <span className="small muted">wird pipettiert</span>
                          ) : (
                            <Num
                              className="wide"
                              value={x.actualMg}
                              placeholder={fmt(x.suggestedMg, 2)}
                              onChange={(mg) =>
                                set((e) => {
                                  const s = e.solutions.find((q) => q.id === v.solutionId)
                                  if (s?.kind !== 'stock') return
                                  if (mg === undefined) delete s.coActualMg[x.componentId]
                                  else s.coActualMg[x.componentId] = mg
                                })
                              }
                            />
                          )}
                        </td>
                        <td className="num small">{x.liquid ? `${fmtSig(x.ul ?? 0, 4)} µL ${x.name} in GB dazu` : `→ ${fmtSig(x.actualStockUM / 1000, 4)} mM`}</td>
                        <td />
                      </tr>
                    )),
                  ]
                })}
              </tbody>
            </table>
          </div>
        )}
        {missing > 0 && <Messages items={[`${missing} Einwaage(n) fehlen noch. Die Glovebox-Anleitung zeigt bis dahin nur Vorschläge (rot markiert).`]} />}
      </Panel>

      {evapSols.length > 0 && (
        <Panel title="Eindampf-Stammlösungen (Messkolben)" hint="ändern sich selten – nur bei neu angesetzter Stammlösung">
          {evapSols.map((s) => (
            <div key={s.id}>
              <h3 style={{ margin: '4px 0' }}>{s.name}</h3>
              <EvapTable exp={exp} plan={plan} sol={s} set={set} />
            </div>
          ))}
        </Panel>
      )}

      <Panel
        title="Vorbereitung außerhalb der Glovebox"
        hint="abhaken während der Arbeit"
        right={
          <button className="btn small no-print" onClick={() => window.print()}>
            Drucken
          </button>
        }
      >
        <CheckList exp={exp} lines={prep.weigh} title="Einwiegen" />
        {prep.evap.length > 0 && <CheckList exp={exp} lines={prep.evap} title="Eindampf-Schnappis vorbereiten (Hamilton)" />}
      </Panel>
    </div>
  )
}

function CheckList({ exp, lines, title }: { exp: Experiment; lines: Line[]; title: string }) {
  return (
    <div style={{ marginBottom: 12 }}>
      <h3 style={{ margin: '6px 0' }}>{title}</h3>
      {lines.map((l) => (
        <label key={l.key} className="check" style={{ display: 'flex', padding: '5px 0', alignItems: 'flex-start' }}>
          <input type="checkbox" checked={!!exp.checks[l.key]} onChange={(e) => updateExp(exp.id, (x) => void (x.checks[l.key] = e.target.checked))} style={{ marginTop: 3 }} />
          <span style={{ opacity: exp.checks[l.key] ? 0.45 : 1 }}>
            <b>{l.amount}</b> {l.text}
            {l.detail && <span className="muted"> – {l.detail}</span>}
            {l.warn && <span style={{ color: 'var(--warn)' }}> ({l.warn})</span>}
          </span>
        </label>
      ))}
    </div>
  )
}

import { useMemo } from 'react'
import { evaluateAll, type CuvetteEval, type GroupEval } from '../../model/evaluate.ts'
import { fmt, fullName } from '../../model/util.ts'
import { download, updateExp, useApp } from '../../store.ts'
import { Messages, Num, NumReq, Panel } from '../common.tsx'
import { PlotBox } from '../PlotBox.tsx'
import { expFigure, expQuantities, groupItems, quantitiesFile, quantitiesTitle, setExpQuantities, spectraFigure, timeFigure } from '../figures.ts'
import { QuantityPicker } from '../QuantityPicker.tsx'
import type { StepProps } from '../ExperimentView.tsx'

export function useEvaluation(exp: StepProps['exp'], plan: StepProps['plan']) {
  const app = useApp()
  return useMemo(() => evaluateAll(exp, plan, app.settings.sdSample, app.settings.concBasis), [exp, plan, app.settings.sdSample, app.settings.concBasis])
}

const groupLabel = (g: GroupEval) => (g.cuvetteNos.length > 1 ? `${g.title} (n = ${g.cuvetteNos.length})` : `${g.title} (K${g.cuvetteNos[0]})`)

export function EvaluationStep({ exp, plan }: StepProps) {
  const app = useApp()
  const ev = useEvaluation(exp, plan)
  const cal = exp.calibration
  const sc = app.settings.calibration
  const calDiffers = cal.a !== sc.a || cal.b !== sc.b || cal.c !== sc.c
  const q1 = expQuantities(exp, 'tonTof')
  const q2 = expQuantities(exp, 'conversion')
  const groupsWithData = ev.groups.filter((g) => g.rows.length)
  const items = groupItems(groupsWithData)
  const warn = [...new Set(ev.cuvettes.filter((c) => c.spectra.length).flatMap((c) => c.warnings))]

  if (!exp.spectra.length)
    return (
      <Panel title="Auswertung">
        <div className="empty">
          Noch keine Messdaten. Unter <a href={`#/exp/${exp.id}/messung`}>Messdaten</a> Dateien hineinziehen oder Demo-Daten simulieren.
        </div>
      </Panel>
    )

  return (
    <div className="col">
      <Panel title="Einstellungen der Auswertung">
        <div className="row" style={{ alignItems: 'flex-end', gap: 18 }}>
          <label className="field">
            Intensität bei / nm
            <NumReq value={exp.conditions.evalNm} onChange={(v) => updateExp(exp.id, (e) => void (e.conditions.evalNm = v))} />
          </label>
          <div className="field">
            Kalibrierung: c(NADH) / µM = a·I² + b·I + c
            <div className="row">
              a <Num value={cal.a} onChange={(v) => updateExp(exp.id, (e) => void (e.calibration.a = v ?? 0))} />
              b <Num value={cal.b} onChange={(v) => updateExp(exp.id, (e) => void (e.calibration.b = v ?? 0))} />
              c <Num value={cal.c} onChange={(v) => updateExp(exp.id, (e) => void (e.calibration.c = v ?? 0))} />
            </div>
          </div>
          {calDiffers && (
            <button className="btn small" onClick={() => updateExp(exp.id, (e) => void (e.calibration = { ...sc }))}>
              Aktuelle Kalibrierung aus Einstellungen übernehmen
            </button>
          )}
          <label className="check">
            <input type="checkbox" checked={exp.showConversion} onChange={(e) => updateExp(exp.id, (x) => void (x.showConversion = e.target.checked))} /> Zweites Diagramm zeigen (Standard: Umsatz)
          </label>
        </div>
        {cal.note && <p className="small muted">{cal.note}</p>}
        <p className="small muted">
          TON = c(NADH) / c(Kat, {app.settings.concBasis === 'nominal' ? 'geplant' : 'tatsächlich'}) · normiert: 0-min-Wert abgezogen · TOF = TON<sub>norm</sub> / t · Umsatz = c(NADH) / c(NAD+) · Fehlerbalken: Standardabweichung (
          {app.settings.sdSample ? 'n−1' : 'n'}) über die Replikat-Gruppe · Intensität zwischen Messpunkten linear interpoliert.
        </p>
        <Messages items={warn} />
      </Panel>

      <div className="grid2">
        <PlotBox
          title={`${quantitiesTitle(q1)} (Mittelwerte)`}
          fileName={`${fullName(exp)}_${quantitiesFile(q1)}`}
          options={timeFigure(items, q1)}
          {...expFigure(exp, 'tonTof')}
          note="Gilt auch für Publikation, Export und Chemotion."
          extra={<QuantityPicker value={q1} onChange={(q) => setExpQuantities(exp, 'tonTof', q)} />}
        />
        {exp.showConversion && (
          <PlotBox
            title={`${quantitiesTitle(q2)} (Mittelwerte)`}
            fileName={`${fullName(exp)}_${quantitiesFile(q2)}`}
            options={timeFigure(items, q2)}
            {...expFigure(exp, 'conversion')}
            note="Gilt auch für Publikation, Export und Chemotion."
            extra={<QuantityPicker value={q2} onChange={(q) => setExpQuantities(exp, 'conversion', q)} />}
          />
        )}
      </div>

      <Panel title="Ergebnisse pro Gruppe" hint="Mittelwert ± Standardabweichung">
        {groupsWithData.map((g) => (
          <details key={g.key} open={groupsWithData.length <= 4}>
            <summary>
              <b style={{ color: 'var(--text)' }}>{groupLabel(g)}</b> – Küvetten {g.cuvetteNos.map((n) => `K${n}`).join(', ')}
              {!g.irradiated && ' · dunkel'}
            </summary>
            <table className="tbl small" style={{ marginBottom: 10 }}>
              <thead>
                <tr>
                  <th className="num">t / min</th>
                  <th className="num">n</th>
                  <th className="num">c(NADH) / µM</th>
                  <th className="num">TON (norm.)</th>
                  <th className="num">TOF (norm.) / h⁻¹</th>
                  <th className="num">Umsatz (norm.) / %</th>
                </tr>
              </thead>
              <tbody>
                {g.rows.map((r) => (
                  <tr key={r.t}>
                    <td className="num">{r.t}</td>
                    <td className="num">{r.n}</td>
                    <td className="num">{pm(r.c.m, r.c.s, r.n, 2)}</td>
                    <td className="num">{pm(r.TONn.m, r.TONn.s, r.n, 2)}</td>
                    <td className="num">{r.TOFn ? pm(r.TOFn.m, r.TOFn.s, r.n, 1) : '–'}</td>
                    <td className="num">{pm(r.convN.m, r.convN.s, r.n, 2)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </details>
        ))}
      </Panel>

      <Panel title="Einzelne Küvetten" hint="Emissionsspektren und Werte jeder Küvette">
        <div className="grid2">
          {ev.cuvettes
            .filter((c) => c.spectra.length)
            .map((c) => (
              <CuvetteCard key={c.cuvette.id} ev={c} name={fullName(exp)} evalNm={exp.conditions.evalNm} fig={expFigure(exp, 'spectra')} />
            ))}
        </div>
      </Panel>
    </div>
  )
}

const pm = (m: number, s: number, n: number, d: number) => (n > 1 ? `${fmt(m, d)} ± ${fmt(s, d)}` : fmt(m, d))

function CuvetteCard({ ev, name, evalNm, fig }: { ev: CuvetteEval; name: string; evalNm: number; fig: ReturnType<typeof expFigure> }) {
  const csv = () => {
    const head = ['Zeit', `Intensitaet bei ${evalNm} nm`, 'Konzentration / µM', 'TON', 'TON normiert', 'TOF normiert / h^-1', 'Umsatz / %', 'Umsatz normiert / %']
    const rows = ev.rows.map((r) => [r.t, r.I, r.c, r.TON, r.TONn, r.TOFn ?? '', r.conv, r.convN].map(String))
    download(`${name}-K${ev.cuvette.no}_TON.csv`, '﻿' + [head, ...rows].map((r) => r.join(';')).join('\n'), 'text/csv')
  }
  return (
    <div className="card">
      <div className="row" style={{ marginBottom: 6 }}>
        <h3 style={{ margin: 0 }}>
          K{ev.cuvette.no} · {ev.title}
        </h3>
        {ev.cuvette.group && <span className="badge">{ev.cuvette.group}</span>}
        <span className="spacer" />
        <button className="btn small" onClick={csv}>
          CSV
        </button>
      </div>
      <PlotBox title="Emissionsspektren" fileName={`${name}-K${ev.cuvette.no}_spektren`} options={spectraFigure(ev)} {...fig} note="Gilt für die Spektren aller Küvetten dieses Experiments." />
      <table className="tbl small" style={{ marginTop: 8 }}>
        <thead>
          <tr>
            <th className="num">t / min</th>
            <th className="num">I({evalNm} nm)</th>
            <th className="num">c / µM</th>
            <th className="num">TON norm.</th>
            <th className="num">TOF norm. / h⁻¹</th>
            <th className="num">Umsatz / %</th>
          </tr>
        </thead>
        <tbody>
          {ev.rows.map((r) => (
            <tr key={r.t}>
              <td className="num">{r.t}</td>
              <td className="num">{fmt(r.I, 1)}</td>
              <td className="num">{fmt(r.c, 2)}</td>
              <td className="num">{fmt(r.TONn, 2)}</td>
              <td className="num">{r.TOFn === null ? '–' : fmt(r.TOFn, 1)}</td>
              <td className="num">{fmt(r.convN, 2)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="small muted" style={{ marginBottom: 0 }}>
        c(Kat) = {fmt(ev.catUM, 4)} µM · c(Substrat) = {fmt(ev.substrateUM, 1)} µM
      </p>
    </div>
  )
}

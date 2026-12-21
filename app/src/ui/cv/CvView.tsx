// CV- und DPV-Experiment: Schritte Angaben → Messdaten → Ferrocen → Peaks → Abbildungen
import { useState } from 'react'
import type { CvExperiment, CvMeasurement } from '../../model/types.ts'
import { actualConcM, fcOf, fmtNum, labelFromFile, paramWarnings, parseCvText, targetMassMg } from '../../model/cv.ts'
import { fullName, fmtSig, uid } from '../../model/util.ts'
import { updateCv, useApp } from '../../store.ts'
import { go } from '../../App.tsx'
import { confirmDelete, Messages, Num, Panel, toast } from '../common.tsx'
import { createVersion, experimentStatus, exportExperiment } from '../actions.ts'
import { filesFromDrop } from '../steps/Data.tsx'
import { CvFerroceneStep, CvPeaksStep } from './CvAnalysis.tsx'
import { CvFiguresStep } from './CvFigures.tsx'
import { CvPicker } from './CvPicker.tsx'
import { CV_PALETTE } from '../cvPlot.ts'

import { ChemotionBadge } from '../ChemotionPanel.tsx'
import { CvChemotionStep } from './CvChemotion.tsx'
export const CV_STEPS = [
  { id: 'angaben', name: 'Angaben' },
  { id: 'messdaten', name: 'Messdaten' },
  { id: 'ferrocen', name: 'Ferrocen' },
  { id: 'peaks', name: 'Peaks & Potentiale' },
  { id: 'abbildungen', name: 'Abbildungen' },
  { id: 'chemotion', name: 'Chemotion' },
] as const
export type CvStepId = (typeof CV_STEPS)[number]['id']

export interface CvStepProps {
  exp: CvExperiment
}

export const setCv = (exp: CvExperiment, fn: (e: CvExperiment) => void) => updateCv(exp.id, fn)

/** Leitsalze mit molarer Masse (für die Soll-Einwaage) */
const ELECTROLYTES: [string, number][] = [
  ['TBAPF6', 387.43],
  ['TBAClO4', 341.93],
  ['TBABF4', 329.27],
  ['LiClO4', 106.39],
]
const SOLVENTS = ['MeCN', 'DCM', 'DMF', 'THF', 'DMSO', 'PhCN', 'H2O']

function doneSteps(e: CvExperiment): Set<CvStepId> {
  const d = new Set<CvStepId>()
  if (e.params.compound.trim() && e.params.solvent.trim() && e.params.electrolyte.trim()) d.add('angaben')
  if (e.measurements.length) d.add('messdaten')
  if (fcOf(e)) d.add('ferrocen')
  if (e.peaks.length) d.add('peaks')
  if (e.figures.some((f) => f.traces.length)) d.add('abbildungen')
  if (e.chemotion?.length) d.add('chemotion')
  return d
}

export function CvView({ exp, step }: { exp: CvExperiment; step: string }) {
  const cur: CvStepId = CV_STEPS.find((s) => s.id === step)?.id ?? 'angaben'
  const done = doneSteps(exp)
  const idx = CV_STEPS.findIndex((s) => s.id === cur)
  const next = CV_STEPS[idx + 1]
  const prev = CV_STEPS[idx - 1]
  const st = experimentStatus(exp)
  return (
    <div>
      <div className="exp-head">
        <span className={`kind-tag ${exp.kind}`}>{exp.kind.toUpperCase()}</span>
        <span className="name">{fullName(exp)}</span>
        <span className={`badge ${st.cls}`}>{st.text}</span>
        <ChemotionBadge exp={exp} />
        <span className="spacer" />
        <button className="btn small" onClick={() => exportExperiment(exp)} title="Experiment als Datei speichern">
          Exportieren
        </button>
        <button className="btn small" onClick={() => go({ page: 'exp', id: createVersion(exp), step: 'angaben' })} title="Angaben übernehmen, Messdaten und Peaks leer">
          Neue Version (V{exp.version + 1})
        </button>
      </div>
      <div className="steps">
        {CV_STEPS.map((s, i) => (
          <button key={s.id} className={`${s.id === cur ? 'active' : ''} ${done.has(s.id) ? 'done' : ''}`} onClick={() => go({ page: 'exp', id: exp.id, step: s.id })}>
            <span className="n">{done.has(s.id) && s.id !== cur ? '✓' : i + 1}</span>
            {s.name}
          </button>
        ))}
      </div>

      {cur === 'angaben' && <CvSetupStep exp={exp} />}
      {cur === 'messdaten' && <CvDataStep exp={exp} />}
      {cur === 'ferrocen' && <CvFerroceneStep exp={exp} />}
      {cur === 'peaks' && <CvPeaksStep exp={exp} />}
      {cur === 'abbildungen' && <CvFiguresStep exp={exp} />}
      {cur === 'chemotion' && <CvChemotionStep exp={exp} />}

      <div className="row no-print" style={{ marginTop: 20 }}>
        {prev && (
          <button className="btn" onClick={() => go({ page: 'exp', id: exp.id, step: prev.id })}>
            ← {prev.name}
          </button>
        )}
        <span className="spacer" />
        {next && (
          <button className="btn primary" onClick={() => go({ page: 'exp', id: exp.id, step: next.id })}>
            Weiter: {next.name} →
          </button>
        )}
      </div>
    </div>
  )
}

// ---------- Angaben ----------

function CvSetupStep({ exp }: CvStepProps) {
  const app = useApp()
  const p = exp.params
  const set = (fn: (e: CvExperiment) => void) => setCv(exp, fn)
  const siblings = app.experiments.filter((e) => e.prefix === exp.prefix && e.name === exp.name && e.id !== exp.id)
  const clash = siblings.some((e) => e.version === exp.version)
  const dpv = exp.kind === 'dpv'
  const detRate = exp.measurements.find((m) => m.detectedScanRate)?.detectedScanRate
  const detStep = exp.measurements.find((m) => m.detectedStepMV)?.detectedStepMV
  const detInterval = exp.measurements.find((m) => m.detectedIntervalS)?.detectedIntervalS

  const row = (what: 'electrolyte' | 'compound') => {
    const isE = what === 'electrolyte'
    const conc = isE ? p.electrolyteConcM : p.compoundConcMM !== undefined ? p.compoundConcMM / 1000 : undefined
    const mw = isE ? p.electrolyteMw : p.compoundMw
    const mass = isE ? p.electrolyteMassMg : p.compoundMassMg
    const target = targetMassMg(conc, p.volumeMl, mw)
    const actual = actualConcM(mass, p.volumeMl, mw)
    return (
      <tr>
        <th>{isE ? 'Leitsalz' : 'Verbindung'}</th>
        <td>
          <input
            value={isE ? p.electrolyte : p.compound}
            list={isE ? 'cv-electrolytes' : undefined}
            placeholder={isE ? 'z. B. TBAPF6' : 'Name / Kürzel'}
            style={{ width: 170 }}
            onChange={(ev) =>
              set((x) => {
                const v = ev.target.value
                if (isE) {
                  x.params.electrolyte = v
                  const known = ELECTROLYTES.find(([n]) => n.toLowerCase() === v.trim().toLowerCase())
                  if (known) x.params.electrolyteMw = known[1]
                } else x.params.compound = v
              })
            }
          />
        </td>
        <td>
          <Num value={isE ? p.electrolyteConcM : p.compoundConcMM} placeholder={isE ? '0.1' : '1'} onChange={(v) => set((x) => void (isE ? (x.params.electrolyteConcM = v) : (x.params.compoundConcMM = v)))} />
          <span className="unit">{isE ? 'M' : 'mM'}</span>
        </td>
        <td>
          <Num value={mw} placeholder="g/mol" onChange={(v) => set((x) => void (isE ? (x.params.electrolyteMw = v) : (x.params.compoundMw = v)))} />
        </td>
        <td className="num muted" title="c · V · M">
          {target !== undefined ? `${fmtSig(target, 3)} mg` : '–'}
        </td>
        <td>
          <Num value={mass} placeholder="mg" onChange={(v) => set((x) => void (isE ? (x.params.electrolyteMassMg = v) : (x.params.compoundMassMg = v)))} />
          <span className="unit">mg</span>
        </td>
        <td className="num muted" title="aus Einwaage, Volumen und molarer Masse">
          {actual !== undefined ? (isE ? `${fmtSig(actual, 3)} M` : `${fmtSig(actual * 1000, 3)} mM`) : '–'}
        </td>
      </tr>
    )
  }

  return (
    <div className="col">
      <Panel title="Bezeichnung">
        <div className="row" style={{ alignItems: 'flex-end' }}>
          <label className="field">
            Kürzel
            <input value={exp.prefix} style={{ width: 70 }} onChange={(e) => set((x) => void (x.prefix = e.target.value.trim()))} />
          </label>
          <label className="field grow">
            Bezeichnung (ohne Leerzeichen)
            <input value={exp.name} onChange={(e) => set((x) => void (x.name = e.target.value.replace(/\s+/g, '-')))} />
          </label>
          <label className="field">
            Version
            <input className="num" value={exp.version} onChange={(e) => set((x) => void (x.version = Math.max(1, Math.round(Number(e.target.value) || 1))))} />
          </label>
        </div>
        {clash && <div className="msg err">Es gibt schon ein Experiment {fullName(exp)}.</div>}
        <label className="field" style={{ marginTop: 12 }}>
          Fragestellung
          <textarea value={exp.question} placeholder="z. B. Redoxpotentiale von 4CzIPN in MeCN bestimmen" onChange={(e) => set((x) => void (x.question = e.target.value))} />
        </label>
      </Panel>

      <Panel title="Messlösung" hint="Soll-Einwaage = c · V · M; Ist-Konzentration aus der Einwaage">
        <div className="row" style={{ alignItems: 'flex-end', marginBottom: 12 }}>
          <label className="field">
            Lösungsmittel
            <input value={p.solvent} list="cv-solvents" style={{ width: 130 }} onChange={(e) => set((x) => void (x.params.solvent = e.target.value))} />
          </label>
          <label className="field">
            Volumen / mL
            <Num value={p.volumeMl} placeholder="z. B. 5" onChange={(v) => set((x) => void (x.params.volumeMl = v))} />
          </label>
        </div>
        <div className="tbl-wrap">
          <table className="tbl cv-params">
            <thead>
              <tr>
                <th />
                <th>Name</th>
                <th>Konzentration</th>
                <th>M / g·mol⁻¹</th>
                <th className="num">Soll-Einwaage</th>
                <th>Einwaage (Masse)</th>
                <th className="num">Ist-Konz.</th>
              </tr>
            </thead>
            <tbody>
              {row('electrolyte')}
              {row('compound')}
            </tbody>
          </table>
        </div>
        <datalist id="cv-electrolytes">
          {ELECTROLYTES.map(([n]) => (
            <option key={n} value={n} />
          ))}
        </datalist>
        <datalist id="cv-solvents">
          {SOLVENTS.map((n) => (
            <option key={n} value={n} />
          ))}
        </datalist>
      </Panel>

      <Panel title="Messung" hint="leer = Wert aus der Messdatei">
        <div className="row" style={{ alignItems: 'flex-end', flexWrap: 'wrap' }}>
          {!dpv && (
            <label className="field">
              Scan rate / mV·s⁻¹
              <Num value={p.scanRate} placeholder={detRate ? String(detRate) : '100'} onChange={(v) => set((x) => void (x.params.scanRate = v))} />
            </label>
          )}
          <label className="field">
            Step / mV
            <Num value={p.stepMV} placeholder={detStep ? String(detStep) : dpv ? '5' : '2.44'} onChange={(v) => set((x) => void (x.params.stepMV = v))} />
          </label>
          {dpv && (
            <>
              <label className="field" title="Pulshöhe">
                Modulation amplitude / mV
                <Num value={p.modAmpMV} placeholder="25" onChange={(v) => set((x) => void (x.params.modAmpMV = v))} />
              </label>
              <label className="field" title="Pulsdauer">
                Modulation time / s
                <Num value={p.modTimeS} placeholder="0.05" onChange={(v) => set((x) => void (x.params.modTimeS = v))} />
              </label>
              <label className="field" title="Zeit pro Schritt">
                Interval time / s
                <Num value={p.intervalS} placeholder={detInterval ? String(detInterval) : '0.5'} onChange={(v) => set((x) => void (x.params.intervalS = v))} />
              </label>
            </>
          )}
          <label className="field grow" style={{ minWidth: 260 }}>
            Aufbau (Arbeits-, Gegen-, Referenzelektrode, Gerät …)
            <input value={p.setup} placeholder="z. B. GC-Arbeitselektrode, Pt-Draht, Ag-Draht (Pseudoreferenz), Autolab" onChange={(e) => set((x) => void (x.params.setup = e.target.value))} />
          </label>
        </div>
        {dpv && p.stepMV && p.intervalS ? <p className="small muted">Effektiver Vorschub: {fmtSig(p.stepMV / p.intervalS, 3)} mV/s (Step / Interval time)</p> : null}
        <Messages items={paramWarnings(p, exp.measurements, dpv)} />
        <label className="field" style={{ marginTop: 12 }}>
          Notizen
          <textarea value={exp.notes} onChange={(e) => set((x) => void (x.notes = e.target.value))} />
        </label>
      </Panel>
    </div>
  )
}

// ---------- Messdaten ----------

interface LogEntry {
  file: string
  kind: 'ok' | 'warn' | 'err'
  msg: string
}

function CvDataStep({ exp }: CvStepProps) {
  const dpv = exp.kind === 'dpv'
  const [over, setOver] = useState(false)
  const [log, setLog] = useState<LogEntry[]>([])
  const [sel, setSel] = useState<string | null>(null)
  const selMeas = exp.measurements.find((m) => m.id === sel) ?? exp.measurements[0]
  const fc = fcOf(exp)

  async function handle(files: File[]) {
    const out: LogEntry[] = []
    const added: CvMeasurement[] = []
    for (const f of files) {
      if (f.size > 50 * 1024 * 1024) {
        out.push({ file: f.name, kind: 'err', msg: 'Datei ist größer als 50 MB.' })
        continue
      }
      try {
        const r = parseCvText(await f.text())
        const nPts = r.scans.reduce((a, s) => a + s.E.length, 0)
        added.push({ id: uid(), file: f.name, label: labelFromFile(f.name), scans: r.scans, ...(dpv ? { detectedIntervalS: r.intervalS } : { detectedScanRate: r.scanRate }), detectedStepMV: r.stepMV, note: '' })
        const info = dpv ? (r.stepMV ? `, Step ${r.stepMV} mV` : '') + (r.intervalS ? `, Intervall ${r.intervalS} s` : '') : r.scanRate ? `, ${r.scanRate} mV/s` : ''
        out.push({ file: f.name, kind: 'ok', msg: `${r.scans.length} Scan${r.scans.length === 1 ? '' : 's'}, ${nPts} Punkte${info} (${r.columns})` })
      } catch (e) {
        out.push({ file: f.name, kind: 'err', msg: e instanceof Error ? e.message : String(e) })
      }
    }
    if (added.length)
      setCv(exp, (x) => {
        for (const m of added) {
          const old = x.measurements.findIndex((o) => o.file === m.file)
          if (old >= 0) {
            // gleiche Datei erneut: ersetzen, Peaks dieser Messung verwerfen
            const oldId = x.measurements[old].id
            x.peaks = x.peaks.filter((p) => p.measId !== oldId)
            if (x.ferrocene.measId === oldId) x.ferrocene = { manualV: x.ferrocene.manualV, useManual: x.ferrocene.useManual }
            x.measurements[old] = m
          } else x.measurements.push(m)
        }
        const rate = added.find((m) => m.detectedScanRate)?.detectedScanRate
        const step = added.find((m) => m.detectedStepMV)?.detectedStepMV
        const interval = added.find((m) => m.detectedIntervalS)?.detectedIntervalS
        if (rate && !x.params.scanRate && !dpv) x.params.scanRate = rate
        if (step && !x.params.stepMV) x.params.stepMV = step
        if (interval && !x.params.intervalS && dpv) x.params.intervalS = interval
      })
    setLog(out)
    if (added.length) {
      setSel(added[0].id)
      toast(`${added.length} Messung${added.length === 1 ? '' : 'en'} übernommen.`)
    }
  }

  const range = (m: CvMeasurement) => {
    let a = Infinity
    let b = -Infinity
    for (const s of m.scans)
      for (const e of s.E) {
        if (e < a) a = e
        if (e > b) b = e
      }
    return `${fmtNum(a, 2)} … ${fmtNum(b, 2)} V`
  }

  return (
    <div className="col">
      <Panel title="Messdateien einlesen" hint={dpv ? 'Textexport des Potentiostaten (z. B. NOVA: Potential und Differenzstrom δI; Semikolon, Dezimalkomma)' : 'Textexport des Potentiostaten (z. B. NOVA: Potential, Strom, Scan; Semikolon, Dezimalkomma)'}>
        <div
          className={`drop ${over ? 'over' : ''}`}
          onDragOver={(e) => {
            e.preventDefault()
            setOver(true)
          }}
          onDragLeave={() => setOver(false)}
          onDrop={async (e) => {
            e.preventDefault()
            setOver(false)
            await handle(await filesFromDrop(e.dataTransfer))
          }}
        >
          <b>Dateien hierher ziehen</b> (auch mehrere oder einen Ordner) – oder{' '}
          <label className="btn small">
            Dateien auswählen …
            <input
              type="file"
              multiple
              accept=".txt,.csv,.dat,.tsv"
              hidden
              onChange={async (e) => {
                const fs = [...(e.target.files ?? [])]
                e.target.value = ''
                await handle(fs)
              }}
            />
          </label>
          <div className="small" style={{ marginTop: 8 }}>
            Eine Datei = eine Messung (z. B. {dpv ? 'oxidativ, reduktiv, Ferrocen' : 'ox, red, mit Ferrocen'}). Gleicher Dateiname erneut = Messung wird ersetzt.
          </div>
        </div>
        {log.map((l, i) => (
          <div key={i} className={`msg ${l.kind === 'ok' ? 'ok' : l.kind}`}>
            <b>{l.file}</b>: {l.msg}
          </div>
        ))}
      </Panel>

      {exp.measurements.length > 0 && (
        <Panel title="Messungen" hint="Name anklicken zum Umbenennen; er erscheint in Tabellen und Legenden">
          <div className="tbl-wrap">
            <table className="tbl">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Datei</th>
                  <th className="num">Scans</th>
                  <th className="num">Bereich (gemessen)</th>
                  <th className="num">{dpv ? 'Intervall' : 'Scan rate'}</th>
                  <th className="num">Step</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {exp.measurements.map((m) => (
                  <tr key={m.id} className={selMeas?.id === m.id ? 'sel-row' : ''} onClick={() => setSel(m.id)} style={{ cursor: 'pointer' }}>
                    <td>
                      <input value={m.label} style={{ width: 140 }} onChange={(e) => setCv(exp, (x) => void (x.measurements.find((y) => y.id === m.id)!.label = e.target.value))} />
                      {exp.ferrocene.measId === m.id && !exp.ferrocene.useManual && (
                        <span className="badge accent" style={{ marginLeft: 6 }}>
                          Fc
                        </span>
                      )}
                    </td>
                    <td className="small muted mono">{m.file}</td>
                    <td className="num">{m.scans.length}</td>
                    <td className="num nowrap">{range(m)}</td>
                    <td className="num nowrap">{dpv ? (m.detectedIntervalS ? `${m.detectedIntervalS} s` : '–') : m.detectedScanRate ? `${m.detectedScanRate} mV/s` : '–'}</td>
                    <td className="num nowrap">{m.detectedStepMV ? `${m.detectedStepMV} mV` : '–'}</td>
                    <td className="right">
                      <button
                        className="btn small ghost danger"
                        onClick={(e) => {
                          e.stopPropagation()
                          if (!confirmDelete(`Messung „${m.label}“ (mit ihren Peaks)`)) return
                          setCv(exp, (x) => {
                            x.measurements = x.measurements.filter((y) => y.id !== m.id)
                            x.peaks = x.peaks.filter((p) => p.measId !== m.id)
                            if (x.ferrocene.measId === m.id) x.ferrocene = { manualV: x.ferrocene.manualV, useManual: x.ferrocene.useManual }
                            for (const f of x.figures) f.traces = f.traces.filter((t) => t.expId || t.measId !== m.id)
                          })
                        }}
                      >
                        Löschen
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {selMeas && (
            <div style={{ marginTop: 14 }}>
              <h3 style={{ marginBottom: 6 }}>Vorschau: {selMeas.label}</h3>
              <CvPicker
                traces={selMeas.scans.map((s, i) => ({ scan: s, color: CV_PALETTE[i % CV_PALETTE.length], label: `${s.no}. Scan` }))}
                refV={fc?.half ?? 0}
                xLabel={fc ? 'E vs. Fc/Fc⁺ / V' : 'E (gemessen) / V'}
                marks={[]}
                height={360}
              />
            </div>
          )}
        </Panel>
      )}
    </div>
  )
}

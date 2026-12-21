// Ferrocen-Bezug und Peak-Picking
import { useState } from 'react'
import type { CvExperiment, CvMeasurement, CvPeak } from '../../model/types.ts'
import { coupleFor, coupleRows, CURRENT_FACTOR, currentUnit, fcOf, fmtNum, nudge, peakRows, type CoupleRow, type PeakRow } from '../../model/cv.ts'
import { uid } from '../../model/util.ts'
import { go } from '../../App.tsx'
import { copyText, Num, Panel } from '../common.tsx'
import { CV_PALETTE } from '../cvPlot.ts'
import { CvPicker, type PickMark } from './CvPicker.tsx'
import { setCv, type CvStepProps } from './CvView.tsx'

const defaultScan = (m: CvMeasurement) => (m.scans.some((s) => s.no === 2) ? 2 : m.scans[m.scans.length - 1]?.no ?? 1)

function NoData({ exp }: CvStepProps) {
  return (
    <Panel>
      <div className="empty">
        <h2>Noch keine Messdaten</h2>
        <p>Zuerst die Messdateien einlesen.</p>
        <button className="btn primary" onClick={() => go({ page: 'exp', id: exp.id, step: 'messdaten' })}>
          Zu den Messdaten
        </button>
      </div>
    </Panel>
  )
}

function MeasTabs({ exp, value, onChange }: { exp: CvExperiment; value: string; onChange: (id: string) => void }) {
  if (exp.measurements.length < 2) return null
  return (
    <span className="seg">
      {exp.measurements.map((m) => (
        <button key={m.id} className={m.id === value ? 'active' : ''} onClick={() => onChange(m.id)}>
          {m.label || m.file}
        </button>
      ))}
    </span>
  )
}

// ---------- Ferrocen ----------

export function CvFerroceneStep({ exp }: CvStepProps) {
  const fc = exp.ferrocene
  const guess = exp.measurements.find((m) => /fc|ferroc/i.test(`${m.label} ${m.file}`)) ?? exp.measurements[0]
  const meas = exp.measurements.find((m) => m.id === fc.measId) ?? guess
  const [scanSel, setScanSel] = useState<number | null>(null)
  const [active, setActive] = useState<'ox' | 'red' | null>(null)
  const dpv = exp.kind === 'dpv'
  const sym = dpv ? 'E(Fc)' : 'E½(Fc)'
  if (!meas) return <NoData exp={exp} />
  const scanNo = scanSel ?? (fc.measId === meas.id && fc.scan !== undefined ? fc.scan : defaultScan(meas))
  const scan = meas.scans.find((s) => s.no === scanNo) ?? meas.scans[0]
  const same = fc.measId === meas.id && fc.scan === scan.no
  const res = fcOf(exp)

  const choose = (measId: string, sc: number) =>
    setCv(exp, (x) => {
      if (x.ferrocene.measId !== measId || x.ferrocene.scan !== sc) x.ferrocene = { measId, scan: sc, manualV: x.ferrocene.manualV, useManual: x.ferrocene.useManual }
    })
  const marks: PickMark[] = []
  if (same && fc.oxIdx !== undefined) marks.push({ id: 'ox', scan: scan.no, idx: fc.oxIdx, kind: 'ox', text: `${dpv ? 'Ep' : 'Epa'} ${fmtNum(scan.E[fc.oxIdx], 3)}`, active: active === 'ox' })
  if (same && fc.redIdx !== undefined) marks.push({ id: 'red', scan: scan.no, idx: fc.redIdx, kind: 'red', text: `${dpv ? 'Ep' : 'Epc'} ${fmtNum(scan.E[fc.redIdx], 3)}`, active: active === 'red' })
  const doNudge = (k: 'ox' | 'red', d: number) =>
    setCv(exp, (x) => {
      const key = k === 'ox' ? 'oxIdx' : 'redIdx'
      const v = x.ferrocene[key]
      if (v !== undefined) x.ferrocene[key] = nudge(scan, v, d)
    })

  return (
    <div className="col">
      <Panel title={dpv ? 'Ferrocen-Peak picken' : 'Ferrocen-Peaks picken'} hint={dpv ? 'E(Fc) = Peakpotential (sind Hin- und Rückscan gepickt: Mittelwert) – danach werden alle Potentiale gegen Fc/Fc⁺ angegeben' : 'E½(Fc) = (Epa + Epc) / 2 – danach werden alle Potentiale gegen Fc/Fc⁺ angegeben'}>
        <div className="row" style={{ marginBottom: 10 }}>
          <span className="small muted">Messung mit Ferrocen:</span>
          <select
            value={meas.id}
            onChange={(e) => {
              const m = exp.measurements.find((x) => x.id === e.target.value)!
              setScanSel(null)
              choose(m.id, defaultScan(m))
            }}
          >
            {exp.measurements.map((m) => (
              <option key={m.id} value={m.id}>
                {m.label} ({m.file})
              </option>
            ))}
          </select>
          {meas.scans.length > 1 && (
            <>
              <span className="small muted">Scan:</span>
              <span className="seg">
                {meas.scans.map((s) => (
                  <button
                    key={s.no}
                    className={s.no === scan.no ? 'active' : ''}
                    onClick={() => {
                      setScanSel(s.no)
                      choose(meas.id, s.no)
                    }}
                  >
                    {s.no}
                  </button>
                ))}
              </span>
            </>
          )}
        </div>
        {dpv ? (
          <p className="small muted" style={{ margin: '0 0 8px' }}>
            In die Nähe des Ferrocen-Peaks fahren und klicken – das Programm springt zum Maximum (oxidativer Scan) bzw. Minimum (reduktiver Scan). Zum Feinjustieren Peak anklicken und Pfeiltasten ← → nutzen.
          </p>
        ) : (
          <ol className="small muted" style={{ margin: '0 0 8px 18px' }}>
            <li>In die Nähe des Oxidationspeaks (oben, Hinlauf) fahren und klicken.</li>
            <li>Dasselbe für den Reduktionspeak (unten, Rücklauf). Zum Feinjustieren Peak anklicken und Pfeiltasten ← → nutzen.</li>
          </ol>
        )}
        <CvPicker
          traces={[{ scan, color: '#000', label: `${meas.label}, ${scan.no}. Scan` }]}
          refV={0}
          xLabel="E (gemessen) / V"
          marks={marks}
          onPick={(sc, idx, kind) => {
            setCv(exp, (x) => {
              if (x.ferrocene.measId !== meas.id || x.ferrocene.scan !== sc) x.ferrocene = { measId: meas.id, scan: sc, manualV: x.ferrocene.manualV }
              if (kind === 'ox') x.ferrocene.oxIdx = idx
              else x.ferrocene.redIdx = idx
              x.ferrocene.useManual = false
            })
            setActive(kind)
          }}
          onSelect={(id) => setActive(id as 'ox' | 'red')}
          onNudge={(d) => active && doNudge(active, d)}
        />
      </Panel>

      <Panel title="Ergebnis">
        {res && !res.manual ? (
          <div className="cv-result">
            <div className="big">
              {sym} = <b>{fmtNum(res.half, 3)} V</b> <span className="muted small">(gemessene Skala{dpv && exp.params.halfCorr && exp.params.modAmpMV ? ', auf E½ umgerechnet' : ''})</span>
            </div>
            <div className="row small">
              {res.Epa !== undefined && (
                <span className="chip">
                  {dpv ? 'Ep (oxidativ)' : 'Epa'} <b>{fmtNum(res.Epa, 3)} V</b>
                </span>
              )}
              {res.Epc !== undefined && (
                <span className="chip">
                  {dpv ? 'Ep (reduktiv)' : 'Epc'} <b>{fmtNum(res.Epc, 3)} V</b>
                </span>
              )}
              {!dpv && (
                <span className="chip">
                  ΔEp <b>{Math.round(res.dEp! * 1000)} mV</b>
                </span>
              )}
              {(['ox', 'red'] as const).filter((k) => (k === 'ox' ? res.Epa : res.Epc) !== undefined).map((k) => (
                <span key={k} className="row" style={{ gap: 2 }}>
                  {dpv ? (k === 'ox' ? 'Ep ox' : 'Ep red') : k === 'ox' ? 'Epa' : 'Epc'}:
                  <button className="btn small" title="einen Punkt nach links" onClick={() => doNudge(k, -1)}>
                    ◀
                  </button>
                  <button className="btn small" title="einen Punkt nach rechts" onClick={() => doNudge(k, 1)}>
                    ▶
                  </button>
                </span>
              ))}
            </div>
            {!dpv && res.dEp! > 0.1 && <div className="msg warn">ΔEp ist größer als 100 mV (reversibel ideal ≈ 59 mV). Richtige Peaks gepickt? Sonst Widerstand/Elektrode prüfen.</div>}
            {!dpv && res.Epa! < res.Epc! && <div className="msg warn">Der Oxidationspeak liegt bei kleinerem Potential als der Reduktionspeak – vertauscht?</div>}
          </div>
        ) : res?.manual ? (
          <div className="big">
            {sym} = <b>{fmtNum(res.half, 3)} V</b> <span className="muted small">(von Hand eingegeben)</span>
          </div>
        ) : (
          <div className="msg info">{dpv ? 'Noch kein Ferrocen-Peak gepickt.' : same && (fc.oxIdx !== undefined || fc.redIdx !== undefined) ? `Noch den ${fc.oxIdx === undefined ? 'Oxidationspeak (Epa)' : 'Reduktionspeak (Epc)'} picken.` : 'Noch keine Ferrocen-Peaks gepickt.'}</div>
        )}
        <div className="row" style={{ marginTop: 12 }}>
          <label className="check">
            <input type="checkbox" checked={!!fc.useManual} onChange={(e) => setCv(exp, (x) => void (x.ferrocene.useManual = e.target.checked))} />
            {sym} von Hand eingeben (z. B. aus einer anderen Messung):
          </label>
          <Num value={fc.manualV} placeholder="V" disabled={!fc.useManual} onChange={(v) => setCv(exp, (x) => void (x.ferrocene.manualV = v))} />
          <span className="small muted">V</span>
        </div>
        {res && <p className="small muted">Alle Potentiale in „Peaks“ und „Abbildungen“ werden jetzt als E − {sym} angegeben, also gegen Fc/Fc⁺.</p>}
        {dpv && <HalfCorr exp={exp} />}
      </Panel>
    </div>
  )
}

// ---------- Peaks ----------

export function CvPeaksStep({ exp }: CvStepProps) {
  const [measId, setMeasId] = useState<string | null>(null)
  const [scansSel, setScansSel] = useState<Record<string, number[]>>({})
  const [active, setActive] = useState<string | null>(null)
  const meas = exp.measurements.find((m) => m.id === measId) ?? exp.measurements[0]
  if (!meas) return <NoData exp={exp} />
  const fc = fcOf(exp)
  const ref = fc?.half ?? 0
  const dpv = exp.kind === 'dpv'
  const scans = scansSel[meas.id] ?? [defaultScan(meas)]
  const shown = meas.scans.filter((s) => scans.includes(s.no))
  const peaksHere = exp.peaks.filter((p) => p.measId === meas.id)
  const Eof = (p: CvPeak) => exp.measurements.find((m) => m.id === p.measId)?.scans.find((s) => s.no === p.scan)?.E[p.idx]
  const act = exp.peaks.find((p) => p.id === active)
  const actScan = act && exp.measurements.find((m) => m.id === act.measId)?.scans.find((s) => s.no === act.scan)

  const marks: PickMark[] = peaksHere
    .filter((p) => scans.includes(p.scan))
    .map((p) => ({ id: p.id, scan: p.scan, idx: p.idx, kind: p.kind, text: dpv ? fmtNum((Eof(p) ?? 0) - ref, 2) : `${p.couple}${p.kind === 'ox' ? 'a' : 'c'}: ${fmtNum((Eof(p) ?? 0) - ref, 2)}`, active: p.id === active }))

  const doNudge = (d: number) => {
    if (!act || !actScan) return
    setCv(exp, (x) => {
      const p = x.peaks.find((y) => y.id === act.id)
      if (p) p.idx = nudge(actScan, p.idx, d)
    })
  }
  const rows = coupleRows(exp, ref)
  const rowsHere = rows.filter((r) => r.measId === meas.id)
  const prows = dpv ? peakRows(exp, ref) : []
  const prowsHere = prows.filter((r) => r.measId === meas.id)
  const maxAbs = Math.max(1e-12, ...meas.scans.flatMap((s) => s.I.map(Math.abs)))
  const unit = currentUnit(maxAbs)
  const uf = CURRENT_FACTOR[unit]
  const refName = fc ? 'vs. Fc/Fc⁺' : 'gemessen'

  const cell = (id: string | undefined, v: number | undefined) =>
    id ? (
      <button className={`peak-cell ${id === active ? 'on' : ''}`} onClick={() => setActive(id === active ? null : id)} title="auswählen (verschieben, Paar ändern, löschen)">
        {fmtNum(v!, 3)}
      </button>
    ) : (
      <span className="muted">–</span>
    )

  return (
    <div className="col">
      {!fc && (
        <div className="msg warn">
          Noch kein Ferrocen-Bezug – Potentiale werden auf der gemessenen Skala angegeben.{' '}
          <button className="btn small" onClick={() => go({ page: 'exp', id: exp.id, step: 'ferrocen' })}>
            Ferrocen picken
          </button>
        </div>
      )}
      <Panel title="Peaks picken" hint={fc ? `Potentiale gegen Fc/Fc⁺ (${dpv ? 'E(Fc)' : 'E½(Fc)'} = ${fmtNum(fc.half, 3)} V gemessen)` : undefined}>
        <div className="row" style={{ marginBottom: 10 }}>
          <MeasTabs
            exp={exp}
            value={meas.id}
            onChange={(id) => {
              setMeasId(id)
              setActive(null)
            }}
          />
          {meas.scans.length > 1 && (
            <span className="row small" style={{ gap: 8 }}>
              <span className="muted">Scans zeigen:</span>
              {meas.scans.map((s, i) => (
                <label key={s.no} className="check">
                  <input
                    type="checkbox"
                    checked={scans.includes(s.no)}
                    onChange={(e) => {
                      const nx = e.target.checked ? [...scans, s.no].sort((a, b) => a - b) : scans.filter((x) => x !== s.no)
                      if (nx.length) setScansSel({ ...scansSel, [meas.id]: nx })
                    }}
                  />
                  <span style={{ color: CV_PALETTE[i % CV_PALETTE.length], fontWeight: 600 }}>{s.no}</span>
                </label>
              ))}
            </span>
          )}
        </div>
        <CvPicker
          traces={shown.map((s) => ({ scan: s, color: shown.length === 1 ? '#000' : CV_PALETTE[meas.scans.indexOf(s) % CV_PALETTE.length], label: `${s.no}. Scan` }))}
          refV={ref}
          xLabel={fc ? 'E vs. Fc/Fc⁺ / V' : 'E (gemessen) / V'}
          marks={marks}
          onPick={(sc, idx, kind) => {
            const dup = exp.peaks.find((p) => p.measId === meas.id && p.scan === sc && p.idx === idx)
            if (dup) return setActive(dup.id)
            const scanObj = meas.scans.find((s) => s.no === sc)!
            const id = uid()
            setCv(exp, (x) => void x.peaks.push({ id, measId: meas.id, scan: sc, idx, kind, couple: coupleFor(x.peaks, meas, sc, kind, scanObj.E[idx]) }))
            setActive(id)
          }}
          onSelect={setActive}
          onNudge={doNudge}
        />
        {act && actScan && act.measId === meas.id && (
          <div className="pick-detail">
            <b>{act.kind === 'ox' ? 'Oxidationspeak' : 'Reduktionspeak'}</b>, {act.scan}. Scan: {fmtNum(actScan.E[act.idx] - ref, 3)} V {refName}, {fmtNum(actScan.I[act.idx] * uf, 3)} {unit}
            <span className="row" style={{ gap: 3 }}>
              <button className="btn small" onClick={() => doNudge(-1)} title="einen Punkt zurück (←)">
                ◀
              </button>
              <button className="btn small" onClick={() => doNudge(1)} title="einen Punkt weiter (→)">
                ▶
              </button>
            </span>
            {!dpv && (
            <label className="row" style={{ gap: 4 }}>
              Paar
              <select value={act.couple} onChange={(e) => setCv(exp, (x) => void (x.peaks.find((y) => y.id === act.id)!.couple = Number(e.target.value)))}>
                {Array.from({ length: Math.max(0, ...peaksHere.filter((p) => p.scan === act.scan).map((p) => p.couple)) + 1 }, (_, i) => i + 1).map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </label>
            )}
            <label className="row" style={{ gap: 4 }}>
              Art
              <select value={act.kind} onChange={(e) => setCv(exp, (x) => void (x.peaks.find((y) => y.id === act.id)!.kind = e.target.value as 'ox' | 'red'))}>
                <option value="ox">{dpv ? 'Oxidation (Maximum)' : 'Oxidation (Epa)'}</option>
                <option value="red">{dpv ? 'Reduktion (Minimum)' : 'Reduktion (Epc)'}</option>
              </select>
            </label>
            <button
              className="btn small danger"
              onClick={() => {
                setCv(exp, (x) => void (x.peaks = x.peaks.filter((y) => y.id !== act.id)))
                setActive(null)
              }}
            >
              Löschen
            </button>
          </div>
        )}
        {dpv ? (
          <>
            <PeakTable rows={prowsHere} active={active} setActive={setActive} uf={uf} unit={unit} showMeas={false} exp={exp} />
            {!prowsHere.length && <p className="small muted">Noch keine Peaks in dieser Messung. In die Nähe eines Peaks klicken – das Programm springt zum Maximum bzw. Minimum.</p>}
            <HalfCorr exp={exp} />
          </>
        ) : (
          <>
            <CoupleTable rows={rowsHere} cell={cell} uf={uf} unit={unit} refName={refName} showMeas={false} exp={exp} />
            {!rowsHere.length && <p className="small muted">Noch keine Peaks in dieser Messung. Zusammengehörige Ox.- und Red.-Peaks werden automatisch zu einem Paar verbunden (E½, ΔEp).</p>}
          </>
        )}
      </Panel>

      {dpv && prows.length > 0 && (
        <Panel
          title="Alle Peakpotentiale"
          hint={refName}
          right={
            <button className="btn small" onClick={() => copyText(peakTsv(exp, prows, fc ? 'vs Fc/Fc+' : 'gemessen'), 'Tabelle')} title="für Excel/Origin (Tabulator getrennt)">
              Tabelle kopieren
            </button>
          }
        >
          <PeakTable rows={prows} active={active} setActive={setActive} uf={uf} unit={unit} showMeas exp={exp} />
        </Panel>
      )}

      {!dpv && rows.length > 0 && (
        <Panel
          title="Alle Redoxpotentiale"
          hint={refName}
          right={
            <button className="btn small" onClick={() => copyText(tsv(exp, rows, fc ? 'vs Fc/Fc+' : 'gemessen'), 'Tabelle')} title="für Excel/Origin (Tabulator getrennt)">
              Tabelle kopieren
            </button>
          }
        >
          <CoupleTable rows={rows} cell={cell} uf={uf} unit={unit} refName={refName} showMeas exp={exp} />
        </Panel>
      )}

      <Panel title="Ergebnisse / Beobachtungen">
        <textarea value={exp.results} placeholder="z. B. reversible Reduktion bei −1.73 V, irreversible Oxidation …" onChange={(e) => setCv(exp, (x) => void (x.results = e.target.value))} />
      </Panel>
    </div>
  )
}

function CoupleTable(props: { rows: CoupleRow[]; cell: (id: string | undefined, v: number | undefined) => React.ReactNode; uf: number; unit: string; refName: string; showMeas: boolean; exp: CvExperiment }) {
  const { rows, cell, uf, unit, showMeas, exp } = props
  if (!rows.length) return null
  return (
    <div className="tbl-wrap" style={{ marginTop: 10 }}>
      <table className="tbl compact">
        <thead>
          <tr>
            {showMeas && <th>Messung</th>}
            <th className="num">Scan</th>
            <th className="num">Paar</th>
            <th className="num">Epa / V</th>
            <th className="num">Epc / V</th>
            <th className="num">E½ / V</th>
            <th className="num">ΔEp / mV</th>
            <th className="num">ipa / {unit}</th>
            <th className="num">ipc / {unit}</th>
            <th className="num" title="Verhältnis der Peakströme (ohne Basislinienkorrektur)">|ipc/ipa|</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={`${r.measId}|${r.scan}|${r.couple}`}>
              {showMeas && <td>{exp.measurements.find((m) => m.id === r.measId)?.label}</td>}
              <td className="num">{r.scan}</td>
              <td className="num">{r.couple}</td>
              <td className="num">{cell(r.oxId, r.Epa)}</td>
              <td className="num">{cell(r.redId, r.Epc)}</td>
              <td className="num">{r.half !== undefined ? <b>{fmtNum(r.half, 3)}</b> : <span className="muted">–</span>}</td>
              <td className="num">{r.dEp !== undefined ? Math.round(r.dEp * 1000) : '–'}</td>
              <td className="num">{r.ipa !== undefined ? fmtNum(r.ipa * uf, 3) : '–'}</td>
              <td className="num">{r.ipc !== undefined ? fmtNum(r.ipc * uf, 3) : '–'}</td>
              <td className="num">{r.ipa && r.ipc ? fmtNum(Math.abs(r.ipc / r.ipa), 2) : '–'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function tsv(exp: CvExperiment, rows: CoupleRow[], refName: string): string {
  const f = (v: number | undefined, d = 4) => (v === undefined ? '' : v.toFixed(d))
  const head = ['Messung', 'Scan', 'Paar', `Epa / V (${refName})`, `Epc / V (${refName})`, `E1/2 / V (${refName})`, 'dEp / mV', 'ipa / A', 'ipc / A']
  const lines = rows.map((r) => [exp.measurements.find((m) => m.id === r.measId)?.label ?? '', r.scan, r.couple, f(r.Epa), f(r.Epc), f(r.half), r.dEp !== undefined ? Math.round(r.dEp * 1000) : '', r.ipa?.toExponential(4) ?? '', r.ipc?.toExponential(4) ?? ''].join('\t'))
  return [head.join('\t'), ...lines].join('\n')
}

/** DPV: Umrechnung Peak → E½ ein/aus */
function HalfCorr({ exp }: CvStepProps) {
  const amp = exp.params.modAmpMV
  return (
    <div style={{ marginTop: 12 }}>
      <label className="check" title="Ep = E½ − ΔE/2 (oxidativer Scan) bzw. E½ + ΔE/2 (reduktiver Scan); wichtig, wenn Fc und Verbindung in verschiedenen Richtungen gemessen wurden">
        <input type="checkbox" checked={!!exp.params.halfCorr} disabled={!amp} onChange={(e) => setCv(exp, (x) => void (x.params.halfCorr = e.target.checked || undefined))} />
        Peakpotentiale auf E½ umrechnen (oxidativ + ΔE/2, reduktiv − ΔE/2{amp ? `, ΔE = ${amp} mV` : ''}) – auch beim Ferrocen
      </label>
      {!amp && <p className="small muted">Dafür unter „Angaben“ die Modulation amplitude eintragen.</p>}
    </div>
  )
}

function PeakTable(props: { rows: PeakRow[]; active: string | null; setActive: (id: string | null) => void; uf: number; unit: string; showMeas: boolean; exp: CvExperiment }) {
  const { rows, active, setActive, uf, unit, showMeas, exp } = props
  if (!rows.length) return null
  const half = !!(exp.params.halfCorr && exp.params.modAmpMV)
  return (
    <div className="tbl-wrap" style={{ marginTop: 10 }}>
      <table className="tbl compact">
        <thead>
          <tr>
            {showMeas && <th>Messung</th>}
            <th className="num">Scan</th>
            <th>Art</th>
            <th className="num">{half ? 'E½ / V' : 'Ep / V'}</th>
            <th className="num">ip / {unit}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id}>
              {showMeas && <td>{exp.measurements.find((m) => m.id === r.measId)?.label}</td>}
              <td className="num">{r.scan}</td>
              <td>{r.kind === 'ox' ? 'Oxidation' : 'Reduktion'}</td>
              <td className="num">
                <button className={`peak-cell ${r.id === active ? 'on' : ''}`} onClick={() => setActive(r.id === active ? null : r.id)} title="auswählen (verschieben, Art ändern, löschen)">
                  <b>{fmtNum(r.E, 3)}</b>
                </button>
              </td>
              <td className="num">{fmtNum(r.I * uf, 3)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function peakTsv(exp: CvExperiment, rows: PeakRow[], refName: string): string {
  const sym = exp.params.halfCorr && exp.params.modAmpMV ? 'E1/2' : 'Ep'
  const head = ['Messung', 'Scan', 'Art', `${sym} / V (${refName})`, 'ip / A']
  const lines = rows.map((r) => [exp.measurements.find((m) => m.id === r.measId)?.label ?? '', r.scan, r.kind === 'ox' ? 'Oxidation' : 'Reduktion', r.E.toFixed(4), r.I.toExponential(4)].join('\t'))
  return [head.join('\t'), ...lines].join('\n')
}

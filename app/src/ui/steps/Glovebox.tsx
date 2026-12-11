import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { cuvetteLines, stockLines, type Line } from '../../model/report.ts'
import { fullName } from '../../model/util.ts'
import { updateExp, useApp } from '../../store.ts'
import type { StepProps } from '../ExperimentView.tsx'

const FONT_KEY = 'photomol.gbFont'
const MODE_KEY = 'photomol.gbMode'
type Mode = 'table' | 'cuvette' | 'solution'

export function GloveboxStep({ exp, plan }: StepProps) {
  const app = useApp()
  const pip = app.settings.pipettes
  const boxRef = useRef<HTMLDivElement>(null)
  const [fs, setFs] = useState(false)
  const [mode, setMode] = useState<Mode>(() => (localStorage.getItem(MODE_KEY) as Mode) || 'table')
  const [font, setFont] = useState(() => Number(localStorage.getItem(FONT_KEY)) || 30)
  // im Vollbild: Schrift automatisch so groß, dass alles ohne Scrollen passt
  const [auto, setAuto] = useState(true)
  const [fitFont, setFitFont] = useState<number | null>(null)
  const [winSize, setWinSize] = useState(() => `${window.innerWidth}x${window.innerHeight}`)
  useEffect(() => localStorage.setItem(FONT_KEY, String(font)), [font])
  useEffect(() => localStorage.setItem(MODE_KEY, mode), [mode])
  useEffect(() => {
    const r = () => setWinSize(`${window.innerWidth}x${window.innerHeight}`)
    window.addEventListener('resize', r)
    return () => window.removeEventListener('resize', r)
  }, [])

  // Vollbild: Browser-Vollbild (ohne Adressleiste) – falls nicht erlaubt, nur Überlagerung
  const enterFs = () => {
    setFs(true)
    document.documentElement.requestFullscreen?.().catch(() => {})
  }
  const exitFs = () => {
    setFs(false)
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {})
  }
  useEffect(() => {
    if (!fs) return
    const k = (e: KeyboardEvent) => e.key === 'Escape' && exitFs()
    // Esc im Browser-Vollbild beendet dieses selbst → mitziehen
    const c = () => !document.fullscreenElement && setFs(false)
    window.addEventListener('keydown', k)
    document.addEventListener('fullscreenchange', c)
    return () => {
      window.removeEventListener('keydown', k)
      document.removeEventListener('fullscreenchange', c)
    }
  }, [fs])

  const stocks = stockLines(plan, pip)
  const cuvs = plan.cuvettes.map((cp) => ({ cp, lines: cuvetteLines(exp, cp, pip) }))
  const allKeys = [...stocks.map((l) => l.key), ...cuvs.flatMap((c) => c.lines.map((l) => l.key))]
  const doneCount = allKeys.filter((k) => exp.checks[k]).length
  const toggle = (key: string) => updateExp(exp.id, (e) => void (e.checks[key] = !e.checks[key]))
  const setMany = (keys: string[], v: boolean) =>
    updateExp(exp.id, (e) => {
      for (const k of keys) e.checks[k] = v
    })
  const missing = plan.vessels.filter((v) => v.usesSuggested)
  const byMsg = new Map<string, number[]>()
  for (const c of plan.cuvettes) for (const e of c.errors) byMsg.set(e, [...(byMsg.get(e) ?? []), c.cuvette.no])
  const errors = [...byMsg].map(([e, nos]) => `${nos.map((n) => `K${n}`).join(', ')}: ${e}`)

  const fitting = fs && auto
  const shown = fitting && fitFont ? fitFont : font
  // Tabelle: Küvetten als Spalten („cols“) oder als Zeilen („rows“) – im Vollbild wird die Variante mit größerer Schrift gewählt
  const [orient, setOrient] = useState<'cols' | 'rows'>('cols')
  const tried = useRef<{ key: string; res: Partial<Record<'cols' | 'rows', number>> }>({ key: '', res: {} })
  const layoutKey = [winSize, mode, ...stocks.map((l) => l.amount + l.split + (l.warn ?? '')), ...cuvs.flatMap((c) => c.lines.map((l) => l.amount + l.split)), errors.length, missing.length].join('|')

  useLayoutEffect(() => {
    const el = boxRef.current
    if (!fitting || !el) {
      // beim nächsten Vollbild neu messen
      tried.current = { key: '', res: {} }
      return
    }
    const fits = (f: number) => {
      el.style.setProperty('--gbf', `${f}px`)
      if (el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1) return false
      // Mengen dürfen nicht über den Zellrand ragen
      for (const c of el.querySelectorAll<HTMLElement>('.gb-matrix td.cell, .gb-matrix th.cuv')) if (c.scrollWidth > c.clientWidth + 1) return false
      return true
    }
    const measure = () => {
      let lo = 9
      let hi = 80
      while (hi - lo > 1) {
        const mid = Math.floor((lo + hi) / 2)
        if (fits(mid)) lo = mid
        else hi = mid
      }
      return lo
    }
    if (tried.current.key !== layoutKey) tried.current = { key: layoutKey, res: {} }
    const res = tried.current.res
    if (res[orient] === undefined) res[orient] = measure()
    if (mode === 'table') {
      const other = orient === 'cols' ? 'rows' : 'cols'
      if (res[other] === undefined) {
        setOrient(other)
        return
      }
      // gewohnte Ausrichtung (Küvetten als Spalten), außer die andere ist deutlich größer
      const best = res.rows! > res.cols! * 1.15 ? 'rows' : 'cols'
      if (best !== orient) {
        setOrient(best)
        return
      }
    }
    el.style.setProperty('--gbf', `${res[orient]}px`)
    setFitFont(res[orient]!)
  }, [fitting, layoutKey, orient, mode])

  // gleiche Zugabe über alle Küvetten (für „Tabelle“ und „Nach Lösung“)
  const bySolution: { title: string; items: { no: number; line: Line }[] }[] = []
  for (const { cp, lines } of cuvs) {
    lines.forEach((l, i) => {
      const a = cp.additions.filter((x) => x.volMl > 0.0000005)[i]
      const title = a.kind === 'evap' ? `${a.phase === 'org' ? exp.conditions.orgSolvent : exp.conditions.aqSolvent} ins Schnappi, dann in Küvette` : a.text
      let g = bySolution.find((x) => x.title === title)
      if (!g) bySolution.push((g = { title, items: [] }))
      g.items.push({ no: cp.cuvette.no, line: l })
    })
  }

  return (
    <div ref={boxRef} className={`gb ${fs ? 'fs' : ''} ${mode === 'table' ? 'compact' : ''}`} style={{ ['--gbf' as string]: `${shown}px` }}>
      <div className="gb-bar">
        <span className="gb-title">{fullName(exp)}</span>
        <span className="gb-count">
          {doneCount}/{allKeys.length} erledigt
        </span>
        <span className="spacer" />
        <button className={`btn ${mode === 'table' ? 'on' : ''}`} onClick={() => setMode('table')} title="Alles kompakt auf einer Seite">
          Tabelle
        </button>
        <button className={`btn ${mode === 'cuvette' ? 'on' : ''}`} onClick={() => setMode('cuvette')}>
          Nach Küvette
        </button>
        <button className={`btn ${mode === 'solution' ? 'on' : ''}`} onClick={() => setMode('solution')}>
          Nach Lösung
        </button>
        <button
          className="btn"
          onClick={() => {
            setFont(Math.max(10, shown - 2))
            setAuto(false)
          }}
        >
          A−
        </button>
        <button
          className="btn"
          onClick={() => {
            setFont(Math.min(72, shown + 2))
            setAuto(false)
          }}
        >
          A+
        </button>
        {fs && (
          <button className={`btn ${auto ? 'on' : ''}`} onClick={() => setAuto(!auto)} title="Schriftgröße so wählen, dass alles ohne Scrollen auf den Bildschirm passt">
            Auto-Größe
          </button>
        )}
        <button className="btn" disabled={doneCount === allKeys.length} onClick={() => setMany(allKeys, true)} title="Stammlösungen und alle Küvetten als erledigt markieren">
          Alles abhaken
        </button>
        <button
          className="btn"
          onClick={() =>
            window.confirm('Alle Haken der Glovebox-Liste entfernen?') &&
            updateExp(exp.id, (e) => {
              for (const k of Object.keys(e.checks)) if (k.startsWith('gb:')) delete e.checks[k]
            })
          }
        >
          Haken zurücksetzen
        </button>
        <button className={`btn ${fs ? 'on' : ''}`} onClick={() => (fs ? exitFs() : enterFs())}>
          {fs ? 'Vollbild beenden (Esc)' : 'Vollbild'}
        </button>
      </div>

      {missing.length > 0 && <div className="gb-warn">Einwaage fehlt: {missing.map((v) => v.label).join(', ')} – Volumina sind nur Vorschläge. Erst auf „Einwaage & Vorbereitung“ eintragen.</div>}
      {errors.map((e, i) => (
        <div key={i} className="gb-warn">
          {e}
        </div>
      ))}

      {mode === 'table' ? (
        <>
          {stocks.length > 0 && (
            <>
              <h2>1 · Stammlösungen ansetzen</h2>
              <table className="gb-stocks">
                <tbody>
                  {stocks.map((l) => (
                    <tr key={l.key} className={exp.checks[l.key] ? 'checked' : ''} onClick={() => toggle(l.key)}>
                      <td className="amt">
                        {/^\d+ × /.test(l.split) && <span className="times">{l.split.split(' × ')[0]}×</span>}
                        {/^\d+ × /.test(l.split) ? l.split.split(' × ')[1] : l.amount}
                      </td>
                      <td className="what">
                        {l.text}
                        {l.warn && <span className="w"> ⚠ {l.warn}</span>}
                      </td>
                      <td className="split">{l.split ? `Summe ${l.amount}` : ''}</td>
                      <td className="det">{l.detail?.startsWith('ergibt') ? '' : l.detail}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}
          <h2>{stocks.length ? '2 · ' : ''}Küvetten befüllen (von oben nach unten)</h2>
          <Matrix exp={exp} cuvs={cuvs} rowsOf={bySolution} orient={orient} toggle={toggle} setMany={setMany} />
          <p className="gb-hint">Antippen = erledigt</p>
        </>
      ) : (
        <>
          {stocks.length > 0 && (
            <>
              <h2>1 · Stammlösungen ansetzen</h2>
              <div className="gb-grid">
                {stocks.map((l) => (
                  <div key={l.key} className="gb-card">
                    <GbLine line={l} checked={!!exp.checks[l.key]} onToggle={() => toggle(l.key)} />
                  </div>
                ))}
              </div>
            </>
          )}

          <h2>{stocks.length ? '2 · ' : ''}Küvetten befüllen</h2>
          {mode === 'cuvette' ? (
            <div className="gb-grid">
              {cuvs.map(({ cp, lines }) => (
                <div key={cp.cuvette.id} className={`gb-card ${cp.cuvette.irradiated ? '' : 'dark'}`}>
                  <h3>Küvette {cp.cuvette.no}</h3>
                  <div className="sub">
                    {cp.title}
                    {cp.cuvette.group ? ` · Gruppe ${cp.cuvette.group}` : ''}
                  </div>
                  {!cp.cuvette.irradiated && <div className="gb-dark">Dunkelkontrolle – nicht bestrahlen</div>}
                  {lines.map((l) => (
                    <GbLine key={l.key} line={l} checked={!!exp.checks[l.key]} onToggle={() => toggle(l.key)} />
                  ))}
                </div>
              ))}
            </div>
          ) : (
            <div className="gb-grid">
              {bySolution.map((g) => (
                <div key={g.title} className="gb-card">
                  <h3>{g.title}</h3>
                  {g.items.map(({ no, line }) => (
                    <GbLine key={line.key} line={{ ...line, text: `→ Küvette ${no}`, detail: undefined }} checked={!!exp.checks[line.key]} onToggle={() => toggle(line.key)} />
                  ))}
                </div>
              ))}
            </div>
          )}
          <p className="gb-hint">Antippen = erledigt</p>
        </>
      )}
    </div>
  )
}

/** „2 × 0.591 mL“ → groß „2× 0.591 mL“, klein „Summe 1.183 mL · P1000“; ohne Aufteilung bleibt die Menge groß */
function Vol({ l }: { l: Line }) {
  const m = /^(\d+) × (.+)$/.exec(l.split)
  const small = m ? [`Summe ${l.amount}`] : []
  return (
    <>
      <div className="amt">
        {m && <span className="times">{m[1]}×</span>}
        {m ? m[2] : l.amount}
      </div>
      {small.some(Boolean) && <div className="split">{small.filter(Boolean).join(' · ')}</div>}
    </>
  )
}

type CuvRow = { cp: StepProps['plan']['cuvettes'][number]; lines: Line[] }
type SolRow = { title: string; items: { no: number; line: Line }[] }

function Matrix(props: { exp: StepProps['exp']; cuvs: CuvRow[]; rowsOf: SolRow[]; orient: 'cols' | 'rows'; toggle: (k: string) => void; setMany: (keys: string[], v: boolean) => void }) {
  const { exp, cuvs, rowsOf, orient, toggle, setMany } = props
  const cuvHead = ({ cp }: CuvRow) => (
    <>
      <div className="no">K{cp.cuvette.no}</div>
      <div className="sub">{cp.title}</div>
    </>
  )
  const solHead = (g: SolRow) => {
    const keys = g.items.map((x) => x.line.key)
    const allDone = keys.every((k) => exp.checks[k])
    return {
      onClick: () => setMany(keys, !allDone),
      body: (
        <>
          {allDone && <span className="ok">✓ </span>}
          {g.title}
        </>
      ),
    }
  }
  const cell = (g: SolRow, c: CuvRow) => {
    const it = g.items.find((x) => x.no === c.cp.cuvette.no)
    if (!it) return <td key={g.title + c.cp.cuvette.id} className="none">–</td>
    const l = it.line
    return (
      <td key={g.title + c.cp.cuvette.id} className={`cell ${exp.checks[l.key] ? 'checked' : ''} ${c.cp.cuvette.irradiated ? '' : 'dark'}`} onClick={() => toggle(l.key)} title={l.detail}>
        <Vol l={l} />
        {l.warn && <div className="w">⚠ {l.warn}</div>}
      </td>
    )
  }
  if (orient === 'cols')
    return (
      <table className="gb-matrix">
        <thead>
          <tr>
            <th className="corner" />
            {cuvs.map((c) => (
              <th key={c.cp.cuvette.id} className={`cuv ${c.cp.cuvette.irradiated ? '' : 'dark'}`}>
                {cuvHead(c)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rowsOf.map((g) => {
            const h = solHead(g)
            return (
              <tr key={g.title}>
                <th className="row-h" onClick={h.onClick} title="Alle Küvetten mit dieser Lösung abhaken">
                  {h.body}
                </th>
                {cuvs.map((c) => cell(g, c))}
              </tr>
            )
          })}
        </tbody>
      </table>
    )
  return (
    <table className="gb-matrix rows">
      <thead>
        <tr>
          <th className="corner" />
          {rowsOf.map((g) => {
            const h = solHead(g)
            return (
              <th key={g.title} className="row-h col-h" onClick={h.onClick} title="Alle Küvetten mit dieser Lösung abhaken">
                {h.body}
              </th>
            )
          })}
        </tr>
      </thead>
      <tbody>
        {cuvs.map((c) => (
          <tr key={c.cp.cuvette.id}>
            <th className={`cuv ${c.cp.cuvette.irradiated ? '' : 'dark'}`}>{cuvHead(c)}</th>
            {rowsOf.map((g) => cell(g, c))}
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function GbLine({ line, checked, onToggle }: { line: Line; checked: boolean; onToggle: () => void }) {
  return (
    <div className={`gb-line ${checked ? 'checked' : ''}`} onClick={onToggle} role="checkbox" aria-checked={checked}>
      <span className="amt">
        {/^\d+ × /.test(line.split) && <span className="times">{line.split.split(' × ')[0]}×</span>}
        {/^\d+ × /.test(line.split) ? line.split.split(' × ')[1] : line.amount}
      </span>
      <span className="what">{line.text}</span>
      {line.split && <span className="split">Summe {line.amount}</span>}
      {line.detail && <span className="det">{line.detail}</span>}
      {line.warn && <span className="w">⚠ {line.warn}</span>}
    </div>
  )
}

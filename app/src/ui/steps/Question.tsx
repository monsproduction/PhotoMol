import { updateExp, useApp } from '../../store.ts'
import { fullName } from '../../model/util.ts'
import { Panel } from '../common.tsx'
import type { StepProps } from '../ExperimentView.tsx'

export function QuestionStep({ exp }: StepProps) {
  const app = useApp()
  const set = (fn: (e: typeof exp) => void) => updateExp(exp.id, fn)
  const siblings = app.experiments.filter((e) => e.prefix === exp.prefix && e.name === exp.name && e.id !== exp.id).sort((a, b) => a.version - b.version)
  const clash = siblings.some((e) => e.version === exp.version)

  return (
    <div className="col">
      <Panel title="Bezeichnung" hint="bestimmt die erwarteten Dateinamen der Messdaten">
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
        <p className="small muted" style={{ marginTop: 10 }}>
          Dateinamen der Messung: <span className="mono">{fullName(exp)}-K1-0min.sp</span>, <span className="mono">{fullName(exp)}-K1-10min.sp</span>, …
        </p>
        {exp.prefix && exp.name.toLowerCase().startsWith(`${exp.prefix.toLowerCase()}-`) && (
          <div className="msg warn">
            Die Bezeichnung beginnt schon mit dem Kürzel „{exp.prefix}-“ – dadurch heißen die Dateien „{exp.prefix}-{exp.prefix}-…“.{' '}
            <button className="btn small" onClick={() => set((x) => void (x.name = x.name.slice(x.prefix.length + 1)))}>
              „{exp.prefix}-“ aus der Bezeichnung entfernen
            </button>
          </div>
        )}
        {clash && <div className="msg err">Es gibt schon ein Experiment {fullName(exp)} – Messdaten wären nicht eindeutig.</div>}
        {siblings.length > 0 && (
          <p className="small muted">
            Andere Versionen:{' '}
            {siblings.map((s, i) => (
              <span key={s.id}>
                {i > 0 && ', '}
                <a href={`#/exp/${s.id}/frage`}>V{s.version}</a>
              </span>
            ))}
          </p>
        )}
      </Panel>

      <Panel title="Fragestellung" hint="Was soll diese Messung beantworten?">
        <textarea value={exp.question} placeholder="z. B. Was passiert bei unterschiedlichen Katalysator-Konzentrationen?" onChange={(e) => set((x) => void (x.question = e.target.value))} />
        <label className="field" style={{ marginTop: 12 }}>
          Ziel / Plan
          <textarea value={exp.goal} placeholder="z. B. 2.5, 15, 20, 25 µM CAT verwenden und mit V6 vergleichen." onChange={(e) => set((x) => void (x.goal = e.target.value))} />
        </label>
        <label className="field" style={{ marginTop: 12 }}>
          Notizen (z. B. Probleme, Wiederholungen)
          <textarea value={exp.notes} placeholder="z. B. Fail am 12.11, am 13.11 nochmal" onChange={(e) => set((x) => void (x.notes = e.target.value))} />
        </label>
      </Panel>

      <Panel title="Ergebnis / Fazit" hint="nach der Auswertung ausfüllen – geht mit in den Research Plan">
        <textarea value={exp.results} placeholder="z. B. TON steigt bis 15 µM PS, darüber kein weiterer Effekt." onChange={(e) => set((x) => void (x.results = e.target.value))} />
      </Panel>
    </div>
  )
}

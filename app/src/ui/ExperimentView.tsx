import { useMemo } from 'react'
import type { Experiment, Pipette } from '../model/types.ts'
import { cuvetteLines, stockLines } from '../model/report.ts'
import { computePlan, type Plan } from '../model/calc.ts'
import { fullName } from '../model/util.ts'
import { useApp } from '../store.ts'
import { go } from '../App.tsx'
import { createVersion, experimentStatus, exportExperiment } from './actions.ts'
import { QuestionStep } from './steps/Question.tsx'
import { PlanningStep } from './steps/Planning.tsx'
import { WeighingStep } from './steps/Weighing.tsx'
import { GloveboxStep } from './steps/Glovebox.tsx'
import { DataStep } from './steps/Data.tsx'
import { EvaluationStep } from './steps/Evaluation.tsx'
import { PublicationStep } from './steps/Publication.tsx'
import { ChemotionStep } from './steps/Chemotion.tsx'
import { ChemotionBadge } from './ChemotionPanel.tsx'

export const STEPS = [
  { id: 'frage', name: 'Fragestellung' },
  { id: 'planung', name: 'Planung' },
  { id: 'einwaage', name: 'Einwaage & Vorbereitung' },
  { id: 'glovebox', name: 'Glovebox' },
  { id: 'messung', name: 'Messdaten' },
  { id: 'auswertung', name: 'Auswertung' },
  { id: 'publikation', name: 'Publikation' },
  { id: 'chemotion', name: 'Chemotion' },
] as const
export type StepId = (typeof STEPS)[number]['id']

export interface StepProps {
  exp: Experiment
  plan: Plan
}

function doneSteps(exp: Experiment, plan: Plan, pipettes: Pipette[]): Set<StepId> {
  const d = new Set<StepId>()
  if (exp.question.trim()) d.add('frage')
  if (exp.components.length && !plan.warnings.length && plan.cuvettes.every((c) => !c.errors.length)) d.add('planung')
  if (plan.vessels.length && plan.vessels.every((v) => !v.usesSuggested && v.enough)) d.add('einwaage')
  const gbKeys = [...stockLines(plan, pipettes), ...plan.cuvettes.flatMap((cp) => cuvetteLines(exp, cp, pipettes))].map((l) => l.key)
  if (gbKeys.length && gbKeys.every((k) => exp.checks[k])) d.add('glovebox')
  if (exp.spectra.length >= exp.cuvettes.length * exp.conditions.times.length && exp.spectra.length) d.add('messung')
  return d
}

export function ExperimentView({ exp, step }: { exp: Experiment; step: StepId }) {
  const app = useApp()
  const plan = useMemo(() => computePlan(exp, app.settings.pipettes), [exp, app.settings.pipettes])
  const done = doneSteps(exp, plan, app.settings.pipettes)
  const idx = STEPS.findIndex((s) => s.id === step)
  const next = STEPS[idx + 1]
  const prev = STEPS[idx - 1]
  const st = experimentStatus(exp)
  const props: StepProps = { exp, plan }

  return (
    <div>
      <div className="exp-head">
        <span className="name">{fullName(exp)}</span>
        <span className={`badge ${st.cls}`}>{st.text}</span>
        <ChemotionBadge exp={exp} />
        <span className="spacer" />
        <button className="btn small" onClick={() => exportExperiment(exp)} title="Experiment als Datei speichern">
          Exportieren
        </button>
        <button className="btn small" onClick={() => go({ page: 'exp', id: createVersion(exp), step: 'frage' })} title="Plan übernehmen, Einwaagen/Messdaten leer">
          Neue Version (V{exp.version + 1})
        </button>
      </div>
      <div className="steps">
        {STEPS.map((s, i) => (
          <button key={s.id} className={`${s.id === step ? 'active' : ''} ${done.has(s.id) ? 'done' : ''}`} onClick={() => go({ page: 'exp', id: exp.id, step: s.id })}>
            <span className="n">{done.has(s.id) && s.id !== step ? '✓' : i + 1}</span>
            {s.name}
          </button>
        ))}
      </div>

      {step === 'frage' && <QuestionStep {...props} />}
      {step === 'planung' && <PlanningStep {...props} />}
      {step === 'einwaage' && <WeighingStep {...props} />}
      {step === 'glovebox' && <GloveboxStep {...props} />}
      {step === 'messung' && <DataStep {...props} />}
      {step === 'auswertung' && <EvaluationStep {...props} />}
      {step === 'publikation' && <PublicationStep {...props} />}
      {step === 'chemotion' && <ChemotionStep {...props} />}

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

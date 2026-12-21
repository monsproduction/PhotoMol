import { useMemo, useState } from 'react'
import { fcOf } from '../../model/cv.ts'
import { cvResearchPlanBlocks, type CvRpParts } from '../../model/cvReport.ts'
import { useApp } from '../../store.ts'
import { ChemotionPanel } from '../ChemotionPanel.tsx'
import { cvXLabel, renderCvPlot, resolveTraces } from '../cvPlot.ts'
import { svgToPng } from '../plot.ts'
import type { CvStepProps } from './CvView.tsx'

/** CV/DPV: Research Plan für Chemotion (Angaben, Ergebnistabelle, Abbildungen) */
export function CvChemotionStep({ exp }: CvStepProps) {
  const app = useApp()
  const [parts, setParts] = useState<CvRpParts>({ setup: true, figures: true, tables: true })
  const widthCm = app.settings.figureWidthCm

  const figs = useMemo(
    () =>
      exp.figures
        .filter((f) => f.traces.length)
        .map((f) => {
          const traces = resolveTraces(f, exp, app.experiments)
          const anyFc = traces.some((t) => !t.hidden && !t.noFc)
          return { title: f.title || 'Abbildung', svg: renderCvPlot(f, traces, widthCm, cvXLabel(anyFc)).svg }
        }),
    [exp, app.experiments, widthCm],
  )
  const blocks = useMemo(() => cvResearchPlanBlocks(exp, parts, figs), [exp, parts, figs])

  const missing: string[] = []
  const p = exp.params
  if (!p.compound.trim() || !p.solvent.trim() || !p.electrolyte.trim()) missing.push('Angaben unvollständig (Verbindung, Lösungsmittel oder Leitsalz fehlt).')
  if (!exp.measurements.length) missing.push('Noch keine Messdaten.')
  else if (!fcOf(exp)) missing.push('Kein Ferrocen-Bezug – Potentiale stehen wie gemessen im Plan.')
  if (exp.measurements.length && !exp.peaks.length) missing.push('Noch keine Peaks gepickt – die Ergebnistabelle fehlt.')
  if (!figs.length) missing.push('Noch keine Abbildung (Schritt „Abbildungen“).')
  if (!exp.results.trim()) missing.push('Keine Ergebnisse / Beobachtungen eingetragen (Schritt „Peaks & Potentiale“).')

  const check = (k: keyof CvRpParts, text: string) => (
    <label className="check">
      <input type="checkbox" checked={parts[k]} onChange={(e) => setParts({ ...parts, [k]: e.target.checked })} /> {text}
    </label>
  )
  return (
    <ChemotionPanel
      exp={exp}
      blocks={blocks}
      figurePng={(i) => svgToPng(figs[i].svg, widthCm, 300)}
      missing={missing}
      options={
        <div className="row">
          {check('setup', 'Angaben (Lösung, Messparameter, Ferrocen-Bezug)')}
          {check('figures', 'Abbildungen')}
          {check('tables', 'Ergebnistabelle')}
          <span className="muted small">Messdateien werden nicht hochgeladen.</span>
        </div>
      }
    />
  )
}

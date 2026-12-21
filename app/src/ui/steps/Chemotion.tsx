import { useMemo, useState } from 'react'
import { researchPlanBlocks, siTable, type ResearchPlanParts } from '../../model/report.ts'
import type { FigureStyle } from '../../model/types.ts'
import { useApp } from '../../store.ts'
import { ChemotionPanel } from '../ChemotionPanel.tsx'
import { expQuantities, groupItems, quantitiesTitle, spectraFigure, timeFigure } from '../figures.ts'
import { plotSvg, printSvg, svgToPng, type PlotOptions } from '../plot.ts'
import type { StepProps } from '../ExperimentView.tsx'
import { useEvaluation } from './Evaluation.tsx'

type FigDef = { title: string; options: PlotOptions; style?: FigureStyle }

export function ChemotionStep({ exp, plan }: StepProps) {
  const app = useApp()
  const ev = useEvaluation(exp, plan)
  const [parts, setParts] = useState<ResearchPlanParts>({ plan: true, figures: true, tables: true })
  const groups = ev.groups.filter((g) => g.rows.length)
  const times = [...new Set(exp.spectra.map((s) => s.time))].sort((a, b) => a - b)

  const { figs, table } = useMemo(() => {
    const items = groupItems(groups)
    const fs = exp.figures ?? {}
    const figs: FigDef[] = groups.length
      ? [
          { title: quantitiesTitle(expQuantities(exp, 'tonTof')), options: timeFigure(items, expQuantities(exp, 'tonTof')), style: fs.tonTof },
          ...(exp.showConversion ? [{ title: quantitiesTitle(expQuantities(exp, 'conversion')), options: timeFigure(items, expQuantities(exp, 'conversion')), style: fs.conversion }] : []),
          ...ev.cuvettes.filter((c) => c.spectra.length).map((c) => ({ title: `Spektren K${c.cuvette.no}`, options: spectraFigure(c), style: fs.spectra })),
        ]
      : []
    const table = groups.length ? siTable(exp, groups, times[times.length - 1] ?? 0, times.find((t) => t > 0) ?? 0) : null
    return { figs, table }
  }, [exp, groups, ev, times])

  const blocks = useMemo(
    () => researchPlanBlocks(exp, plan, app.settings.pipettes, parts, table, figs.map((f) => ({ title: f.title, svg: plotSvg(f.options, f.style) }))),
    [exp, plan, app.settings.pipettes, parts, table, figs],
  )

  const missing: string[] = []
  if (plan.vessels.some((v) => v.usesSuggested)) missing.push('Nicht alle Einwaagen sind eingetragen (im Plan stehen Vorschläge).')
  if (!exp.spectra.length) missing.push('Noch keine Messdaten – Abbildungen und Ergebnisse fehlen.')
  if (!exp.results.trim()) missing.push('Kein Fazit eingetragen (Schritt „Fragestellung“, Feld „Ergebnis / Fazit“).')

  const wcm = app.settings.figureWidthCm
  /** Abbildungen für Chemotion als PNG (300 dpi, gewählte Breite); Reihenfolge wie in den Bausteinen */
  const figurePng = (i: number) => {
    const f = figs[i]
    return svgToPng(printSvg(f.options, f.style, wcm), wcm, 300)
  }

  return (
    <ChemotionPanel
      exp={exp}
      blocks={blocks}
      figurePng={figurePng}
      missing={missing}
      options={
        <div className="row">
          <label className="check">
            <input type="checkbox" checked={parts.plan} onChange={(e) => setParts({ ...parts, plan: e.target.checked })} /> Planungstext (Stammlösungen, Küvetten)
          </label>
          <label className="check">
            <input type="checkbox" checked={parts.figures} onChange={(e) => setParts({ ...parts, figures: e.target.checked })} /> Abbildungen
          </label>
          <label className="check">
            <input type="checkbox" checked={parts.tables} onChange={(e) => setParts({ ...parts, tables: e.target.checked })} /> Ergebnistabelle
          </label>
          <span className="muted small">Rohdaten (.sp) werden nicht hochgeladen.</span>
        </div>
      }
    />
  )
}

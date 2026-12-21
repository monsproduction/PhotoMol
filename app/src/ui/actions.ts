import { DEMO_PIPETTES, DEMO_SUBSTANCES, demoExperiments } from '../model/demo.ts'
import { demoCvExperiment, demoDpvExperiment } from '../model/cvDemo.ts'
import { newCvExperiment, newCvVersion, newExperiment, newVersion } from '../model/factory.ts'
import { isCv, type AnyExperiment, type ExpKind } from '../model/types.ts'
import { checkAnyExperiment, checkState, type StateCheck } from '../model/validate.ts'
import { fullName, uid } from '../model/util.ts'
import { download, getState, update } from '../store.ts'

export const isDemo = (id: string) => id.startsWith('demo-')

/** Demo-Stoffe, -Pipetten, zwei Experimente und einen Vergleich hinzufügen (vorhandene Daten bleiben). */
export function loadDemo() {
  update((s) => {
    for (const sub of DEMO_SUBSTANCES) if (!s.settings.substances.some((x) => x.id === sub.id)) s.settings.substances.push(structuredClone(sub))
    for (const p of DEMO_PIPETTES) if (!s.settings.pipettes.some((x) => x.id === p.id)) s.settings.pipettes.push(structuredClone(p))
    const exps = demoExperiments(s.settings)
    for (const e of [...exps, demoCvExperiment(s.settings.defaults.prefix), demoDpvExperiment(s.settings.defaults.prefix)]) {
      s.experiments = s.experiments.filter((x) => x.id !== e.id)
      s.experiments.push(e)
    }
    if (!s.comparisons.some((c) => c.id === 'demo-cmp')) {
      s.comparisons.push({
        id: 'demo-cmp',
        title: 'V6 Standard vs. V7 PS-Reihe',
        quantity: 'TON',
        showTOF: false,
        series: [
          { expId: exps[0].id, key: 'Standard', label: 'V6: 10 µM 3Cz+' },
          { expId: exps[1].id, key: '2.5 µM', label: 'V7: 2.5 µM 3Cz+' },
          { expId: exps[1].id, key: '15 µM', label: 'V7: 15 µM 3Cz+' },
          { expId: exps[1].id, key: '25 µM', label: 'V7: 25 µM 3Cz+' },
        ],
      })
    }
  })
}

export function removeDemo() {
  update((s) => {
    s.settings.substances = s.settings.substances.filter((x) => !isDemo(x.id))
    s.settings.pipettes = s.settings.pipettes.filter((x) => !isDemo(x.id))
    s.experiments = s.experiments.filter((x) => !isDemo(x.id))
    s.comparisons = s.comparisons.filter((x) => !isDemo(x.id))
  })
}

export function createExperiment(kind: ExpKind = 'photo'): string {
  const e = kind === 'cv' || kind === 'dpv' ? newCvExperiment(getState().settings, undefined, kind) : newExperiment(getState().settings)
  update((s) => {
    s.experiments.push(e)
  })
  return e.id
}

export function createVersion(exp: AnyExperiment): string {
  const s0 = getState()
  const e = isCv(exp) ? newCvVersion(exp, s0.experiments) : newVersion(exp, s0.experiments, s0.settings)
  update((s) => {
    s.experiments.push(e)
  })
  return e.id
}

export function duplicateExperiment(exp: AnyExperiment): string {
  const e: AnyExperiment = structuredClone(exp)
  e.id = uid()
  e.name = `${exp.name}-Kopie`
  e.version = 1
  e.created = e.updated = new Date().toISOString()
  delete e.acceptedFileNames
  delete e.chemotion
  update((s) => {
    s.experiments.push(e)
  })
  return e.id
}

export function deleteExperiment(id: string) {
  update((s) => {
    s.experiments = s.experiments.filter((e) => e.id !== id)
    for (const c of s.comparisons) c.series = c.series.filter((x) => x.expId !== id)
  })
}

export function exportExperiment(exp: AnyExperiment) {
  download(`${fullName(exp)}.photomol.json`, JSON.stringify({ photomol: 1, experiment: exp }, null, 1))
}

export function exportAll() {
  download(`PhotoMol-Sicherung-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify({ photomol: 1, state: getState() }, null, 1))
}

/** Experiment- oder Gesamtdatei einlesen. Alles wird vorher geprüft; Experimente mit gleicher id werden ersetzt. */
export async function importFile(file: File): Promise<string> {
  let data: unknown
  try {
    data = JSON.parse(await file.text())
  } catch {
    throw new Error(`„${file.name}“ ist keine lesbare PhotoMol-Datei (kein gültiges JSON – beschädigt oder falsches Format).`)
  }
  const d = data as { photomol?: unknown; experiment?: unknown; state?: unknown } | null
  if (!d || typeof d !== 'object' || (d.experiment === undefined && d.state === undefined)) throw new Error(`„${file.name}“ ist keine PhotoMol-Datei.`)
  const settings = getState().settings
  if (d.experiment !== undefined) {
    const { exp, errors } = checkAnyExperiment(d.experiment, settings)
    if (!exp) throw new Error(`Import abgebrochen – die Datei ist unvollständig oder beschädigt:\n• ${errors.slice(0, 6).join('\n• ')}${errors.length > 6 ? `\n… und ${errors.length - 6} weitere` : ''}`)
    const replaced = getState().experiments.some((x) => x.id === exp.id)
    update((s) => {
      s.experiments = s.experiments.filter((x) => x.id !== exp.id)
      s.experiments.push(exp)
    })
    return `Experiment ${fullName(exp)} importiert${replaced ? ' (vorhandene Fassung ersetzt)' : ''}.`
  }
  let r: StateCheck
  try {
    r = checkState(d.state)
  } catch {
    throw new Error(`„${file.name}“: Sicherung ist beschädigt.`)
  }
  const st = r.state
  update((s) => {
    for (const e of st.experiments) {
      s.experiments = s.experiments.filter((x) => x.id !== e.id)
      s.experiments.push(e)
    }
    for (const c of st.comparisons) {
      s.comparisons = s.comparisons.filter((x) => x.id !== c.id)
      s.comparisons.push(c)
    }
    for (const sub of st.settings.substances) if (!s.settings.substances.some((x) => x.id === sub.id)) s.settings.substances.push(sub)
    for (const p of st.settings.pipettes) if (!s.settings.pipettes.some((x) => x.id === p.id)) s.settings.pipettes.push(p)
  })
  let msg = `${st.experiments.length} Experimente importiert.`
  if (r.broken.length) msg += ` Nicht übernommen (beschädigt): ${r.broken.map((b) => b.name).join(', ')}.`
  if (r.droppedOther) msg += ` ${r.droppedOther} unbrauchbare Einträge (Stoffe, Pipetten, Vergleiche) übersprungen.`
  return msg
}

export function experimentStatus(e: AnyExperiment): { text: string; cls: string } {
  if (isCv(e)) {
    if (!e.measurements.length) return { text: 'Planung', cls: '' }
    if (e.peaks.length) return { text: 'Ausgewertet', cls: 'ok' }
    return { text: 'Gemessen', cls: 'accent' }
  }
  if (e.spectra.length) {
    const expected = e.cuvettes.length * e.conditions.times.length
    return e.spectra.length >= expected ? { text: 'Gemessen', cls: 'ok' } : { text: `Teilweise gemessen (${e.spectra.length}/${expected})`, cls: 'warn' }
  }
  if (Object.values(e.checks).some(Boolean)) return { text: 'Ansatz läuft', cls: 'accent' }
  return { text: 'Planung', cls: '' }
}

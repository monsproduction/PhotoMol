// Prüft die Rechnungen gegen die Werte aus den Excel-Tabellen, dem Chemotion-Screenshot und den Beispiel-CSVs.
// Aufruf: npm test
import { componentRole, computePlan, concUM, fractionAcid, splitVolume } from '../src/model/calc.ts'
import { concFromIntensity, evaluateAll, fileBelongs, intensityAt, nameFromStem, parseAsciiSpectrum, parseFileName } from '../src/model/evaluate.ts'
import { DEFAULT_CALIBRATION, defaultSettings, OLD_PLACEHOLDER_CALIBRATION, newCuvette, newExperiment } from '../src/model/factory.ts'
import { DEMO_PIPETTES, DEMO_SUBSTANCES, demoExperiments } from '../src/model/demo.ts'
import type { Experiment } from '../src/model/types.ts'
import { sd } from '../src/model/util.ts'
import { buildDataset, buildReport } from '../src/model/dataset.ts'
import { crc32, makeZip } from '../src/model/zip.ts'
import { checkExperiment, checkState } from '../src/model/validate.ts'
import { printSvg, renderPlot, svgSizeCm } from '../src/ui/plot.ts'
import { groupItems, timeFigure } from '../src/ui/figures.ts'
import { getPngDpi, setPngDpi } from '../src/model/png.ts'
import { isPerkinElmerSp, parsePerkinElmerSp } from '../src/model/spfile.ts'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { actualConcM, branches, coupleFor, coupleRows, fcHalf, fcOf, findPeak, fmtNum, labelFromFile, paramWarnings, parseCvText, peakRows, targetMassMg } from '../src/model/cv.ts'
import { demoCvExperiment, demoCvScans, demoDpvExperiment, demoDpvScans, simulateDpv, DEMO_FC_E0, DEMO_OX_E0, DEMO_RED_E0 } from '../src/model/cvDemo.ts'
import { newCvExperiment, newCvFigure, newCvVersion } from '../src/model/factory.ts'
import { checkAnyExperiment, checkCvExperiment } from '../src/model/validate.ts'
import { cvResearchPlanBlocks } from '../src/model/cvReport.ts'
import { CV_PALETTE, cvXLabel, layoutMarkers, markerKey, niceBar, renderCvPlot, resolveTraces } from '../src/ui/cvPlot.ts'
import { isCv, isDpv, isPhoto, type CvExperiment, type CvScan } from '../src/model/types.ts'
import { uid } from '../src/model/util.ts'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

let fails = 0
let n = 0
function near(name: string, got: number, want: number, tol = 1e-3) {
  n++
  const ok = Math.abs(got - want) <= tol * Math.max(1, Math.abs(want))
  if (!ok) fails++
  console.log(`${ok ? 'ok  ' : 'FEHL'} ${name}: ${got} (erwartet ${want})`)
}
function eq(name: string, got: unknown, want: unknown) {
  n++
  const ok = JSON.stringify(got) === JSON.stringify(want)
  if (!ok) fails++
  console.log(`${ok ? 'ok  ' : 'FEHL'} ${name}: ${JSON.stringify(got)} (erwartet ${JSON.stringify(want)})`)
}

const s = defaultSettings()
s.pipettes = DEMO_PIPETTES
const sub = (id: string) => structuredClone(DEMO_SUBSTANCES.find((x) => x.id === id)!)

// 1) Eindampf-Stammlösung (Konzentrationsrechner, Zeile PhenRhCp*): 0.28 mg in 50 mL → 11.446 µM; 263 µL in 3 mL → 1.0035 µM
{
  const e: Experiment = newExperiment(s, 'T1')
  e.substances = [sub('demo-phenrh')]
  e.solutions = [{ id: 'ev', kind: 'evap', label: '', name: 'CAT', phase: 'org', members: [{ componentId: 'cat', massMg: 0.28, flaskMl: 50 }], redissolveMl: 1.5 }]
  e.components = [{ id: 'cat', kind: 'substance', substanceId: 'demo-phenrh', conc: 1.0035, unit: 'µM', solutionId: 'ev' }]
  e.conditions.orgFraction = 0.5
  const p = computePlan(e, s.pipettes)
  near('Eindampf-Stamm PhenRhCp* / µM', p.evapStocks[0].stockUM, 11.446324912108576, 1e-9)
  const it = p.cuvettes[0].additions[0].evap![0]
  eq('Hamilton-Volumen / µL', it.ul, 263)
  near('tatsächliche Konz. in 3 mL / µM', it.actualUM, 1.0034611506281852, 1e-9)
}

// 2) Puffer (pH-Excel + Chemotion-Screenshot): pKa 4.17, pH 6, 0.1 M, 1.2 mL Paar → 0.25 M; 0.0175 / 1.1825 mL
{
  const e = newExperiment(s, 'T2')
  e.substances = [sub('demo-aa'), sub('demo-naa')]
  e.solutions = [{ id: 'b', kind: 'buffer', label: 'A', name: 'Puffer', phase: 'aq', pairVolume: 1.2, actualAcidMg: 13.3, actualBaseMg: 242.3 }]
  e.components = [{ id: 'asc', kind: 'buffer', acidId: 'demo-aa', baseId: 'demo-naa', conc: 0.1, unit: 'M', pH: 6, solutionId: 'b' }]
  e.cuvettes = [1, 2, 3, 4].map(newCuvette)
  const p = computePlan(e, s.pipettes)
  near('Stammkonzentration / M', p.vessels[0].stockUM / 1e6, 0.25, 1e-12)
  near('AA pro Küvette / mL', p.cuvettes[0].additions[0].volMl, 0.017490595788569162, 1e-9)
  near('NaA pro Küvette / mL', p.cuvettes[0].additions[1].volMl, 1.1825094042114308, 1e-9)
  near('13.3 mg AA → Wasser / mL', p.vessels[0].solventMl, 0.302, 2e-3)
  near('242.3 mg NaA → Wasser / mL', p.vessels[1].solventMl, 4.892, 2e-3)
  near('Excel: 12.9 mg AA → 0.29298 mL', (12.9 / 176.12 / 0.25), 0.29298205768794, 1e-9)
  near('Anteil HA bei pH 6', fractionAcid(6, 4.17), 1.4575496490474304e-2, 1e-9)
  const sp = splitVolume(1182.5, s.pipettes)
  eq('1.1825 mL aufteilen (n, Pipette)', [sp.n, sp.pipette?.name], [2, 'P1000'])
  near('… je Schritt / µL', sp.eachUL, 591.25, 1e-9)
}

// 3) NAD+ (Excel, Blatt NAD+): 2.23 mg, 2.5 mM → 1.3445 mL Wasser
{
  const e = newExperiment(s, 'T3')
  e.substances = [sub('demo-nad')]
  e.solutions = [{ id: 'n', kind: 'stock', label: '', name: 'NAD+', phase: 'aq', leadId: 'nad', volPerCuvette: 0.3, actualMg: 2.23, coActualMg: {} }]
  e.components = [{ id: 'nad', kind: 'substance', substanceId: 'demo-nad', conc: 0.25, unit: 'mM', solutionId: 'n' }]
  const p = computePlan(e, s.pipettes)
  near('NAD+-Stamm / mM', p.vessels[0].stockUM / 1000, 2.5, 1e-12)
  near('2.23 mg → Wasser / mL', p.vessels[0].solventMl, 1.3445276818956029, 1e-9)
}

// 4) Mehrstoff-Stammlösung (Excel, TEA-Teil): 50 mg NaH2PO4 → 1.282 mL, dazu 53.31 µL TEA
{
  const e = newExperiment(s, 'T4')
  e.substances = [sub('demo-nah2po4'), sub('demo-tea')]
  e.solutions = [{ id: 't', kind: 'stock', label: '', name: 'TEA/Phosphat', phase: 'aq', leadId: 'p', volPerCuvette: 1.2, actualMg: 50, coActualMg: {} }]
  e.components = [
    { id: 'p', kind: 'substance', substanceId: 'demo-nah2po4', conc: 0.1, unit: 'M', solutionId: 't' },
    { id: 'tea', kind: 'substance', substanceId: 'demo-tea', conc: 0.12, unit: 'M', solutionId: 't' },
  ]
  const p = computePlan(e, s.pipettes)
  near('Stammvolumen / mL', p.vessels[0].volumeMl, 1.2820512820512819, 1e-9)
  near('TEA / µL', p.vessels[0].extras[0].ul!, 53.314014752370902, 1e-9)
  near('Wasser (Volumen minus TEA) / mL', p.vessels[0].solventMl, 1.2820512820512819 - 0.053314014752370902, 1e-9)
}

// 5) Auswertung: Kalibrierung reproduziert die Referenz-CSVs (echte Messwerte: nur lokal in reference-values.local.json,
//    nicht im öffentlichen Repo – fehlt die Datei, wird dieser Teil übersprungen)
{
  const refFile = new URL('./reference-values.local.json', import.meta.url)
  if (existsSync(refFile)) {
    const R = JSON.parse(readFileSync(refFile, 'utf8'))
    const I: number[] = R.I457
    const C: number[] = R.cOld
    // Die Referenz-CSV wurde mit ton_berechnen-v2.py erstellt, dessen Code b = 0.0471 nutzt (der alte Wert)
    I.forEach((x, i) => near(`c(I=${x})`, concFromIntensity(OLD_PLACEHOLDER_CALIBRATION, x), C[i], 1e-8))
    near('TOF normiert 10 min', (C[1] - C[0]) / (10 / 60), R.tof10, 1e-8)
    // Mittelwert-CSV, 60 min: Mittel ± sd → K2 = 2·Mittel − K1; sd(n−1) passt
    near('Stdabw. (n−1) bei 60 min', sd([R.k1_60, 2 * R.mean60 - R.k1_60], true), R.sd60, 1e-6)
  } else console.log('     (reference-values.local.json fehlt – Vergleich mit echten Referenzwerten übersprungen)')
  // aktuelle Kalibrierung (bestätigt 11.12.2026): 0.0001·I² + 0.0427·I
  near('c(I=345) mit 0.0427', concFromIntensity(DEFAULT_CALIBRATION, 345), 0.0001 * 345 ** 2 + 0.0427 * 345, 1e-12)
  eq('Standard-Kalibrierung neuer Einstellungen', [defaultSettings().calibration.a, defaultSettings().calibration.b, defaultSettings().calibration.c], [1e-4, 0.0427, 0])
  near('Interpolation 456.5 nm', intensityAt([456, 457], [10, 20], 456.5), 15, 1e-12)
}

// 6) Dateinamen
eq('Dateiname', parseFileName('AT-3CzIPN+-PhenRhCp-pH6-V3-K1-0min.sp'), { base: 'AT-3CzIPN+-PhenRhCp-pH6', version: 3, cuvette: 1, time: 0 })
eq('Dateiname mit Pfad', parseFileName('/x/AT-3Cz+-MeBiPyRh-V3-K12-120min.txt'), { base: 'AT-3Cz+-MeBiPyRh', version: 3, cuvette: 12, time: 120 })
eq('kein Muster', parseFileName('notizen.txt'), null)

// 7) Demo-Experimente laufen ohne Fehler durch
{
  const [v6, v7] = demoExperiments(s)
  const p6 = computePlan(v6, s.pipettes)
  const r6 = evaluateAll(v6, p6)
  eq('Demo V6: Lösungsmittelbilanz ohne Fehler', p6.cuvettes.flatMap((c) => c.errors), [])
  near('Demo V6: TON normiert bei 0 min', r6.cuvettes[0].rows[0].TONn, 0, 1e-12)
  const p7 = computePlan(v7, s.pipettes)
  eq('Demo V7: Lösungsmittelbilanz ohne Fehler', p7.cuvettes.flatMap((c) => c.errors), [])
  eq('Demo V7: Gruppen', [...new Set(v7.cuvettes.map((c) => c.group || `K${c.no}`))], ['2.5 µM', '15 µM', '25 µM', 'K7'])
}

// 8) Datenpaket (FAIR): ZIP gültig, Texte ohne NaN/undefined, Tabellen vollständig
{
  near('CRC32 von "123456789"', crc32(new TextEncoder().encode('123456789')), 0xcbf43926, 0)
  const [v6] = demoExperiments(s)
  const p6 = computePlan(v6, s.pipettes)
  const r6 = evaluateAll(v6, p6)
  const rep = buildReport(v6, p6, r6, s)
  eq('Bericht: keine NaN/undefined', /NaN|undefined/.test(rep.markdown), false)
  eq('Einzelwerte: 4 Küvetten × 7 Zeiten', rep.tables.find((t) => t.file.endsWith('data_per_cuvette.csv'))!.rows.length, 28)
  eq('Mittelwerte: 2 Gruppen × 7 Zeiten', rep.tables.find((t) => t.file.endsWith('data_per_group.csv'))!.rows.length, 14)
  eq('Experimentalteil ohne deutsche Namen', /Lösung|eingedampft|Puffer|Ascorbat\b/.test(rep.experimental), false)
  eq('Puffer im Text (0.017 + 1.183 mL)', rep.experimental.includes('0.017 mL of the AA stock and 1.183 mL of the NaA stock'), true)
  const ds = await buildDataset({ exp: v6, plan: p6, ev: r6, settings: s, figures: [], originals: [{ name: 'AT-PhenRhCp-3Cz+-V6-K1-0min.sp', data: new Uint8Array([0, 1, 2, 255]) }], title: 'T', description: 'D' })
  const zip = makeZip(ds.entries)
  const dir = mkdtempSync(join(tmpdir(), 'photomol-'))
  const f = join(dir, 'test.zip')
  writeFileSync(f, zip)
  let zipOk = true
  try {
    execFileSync('unzip', ['-tq', f])
  } catch {
    zipOk = false
  }
  eq('ZIP besteht unzip -t', zipOk, true)
  const list = execFileSync('unzip', ['-Z1', f]).toString().split('\n')
  eq('ZIP enthält README, Rohdatei, Spektren', [list.includes(`${ds.root}/README.md`), list.includes(`${ds.root}/raw/AT-PhenRhCp-3Cz+-V6-K1-0min.sp`), list.filter((x) => x.includes('/spectra/')).length], [true, true, 28])
  const raw = execFileSync('unzip', ['-p', f, `${ds.root}/raw/AT-PhenRhCp-3Cz+-V6-K1-0min.sp`])
  eq('Rohdatei unverändert', [...raw], [0, 1, 2, 255])
  rmSync(dir, { recursive: true })
}

// ---------- 9. Prüfung von Import-Dateien und Browser-Speicher ----------
{
  console.log('\n9. Import-/Speicher-Prüfung')
  const s = defaultSettings()
  s.substances = structuredClone(DEMO_SUBSTANCES)
  s.pipettes = structuredClone(DEMO_PIPETTES)
  const demos = demoExperiments(s)
  eq('Demo-Experimente werden alle akzeptiert (kein Fehlalarm)', demos.map((e) => checkExperiment(JSON.parse(JSON.stringify(e)), s).errors), demos.map(() => []))
  eq('Neues leeres Experiment wird akzeptiert', checkExperiment(newExperiment(s), s).errors, [])
  const half = checkExperiment({ id: 'kaputt-1', name: 'Kaputt' }, s)
  eq('Halbe Experiment-Datei wird abgelehnt', [half.exp === undefined, half.errors.length >= 5], [true, true])
  const bad = (fn: (e: any) => void) => {
    const e = JSON.parse(JSON.stringify(demos[0]))
    fn(e)
    return checkExperiment(e, s).errors.length > 0
  }
  eq('Zahl als Text, fehlende Messzeiten, x/y ungleich lang, Verweis ins Leere werden abgelehnt', [
    bad((e) => (e.conditions.lightNm = '<img src=x onerror=alert(1)>')),
    bad((e) => delete e.conditions.times),
    bad((e) => e.spectra[0].y.pop()),
    bad((e) => (e.components[0].substanceId = 'gibt-es-nicht')),
    bad((e) => (e.components[0].unit = 'kg')),
    bad((e) => (e.cuvettes = 'K1')),
  ], [true, true, true, true, true, true])
  const harmless = JSON.parse(JSON.stringify(demos[0]))
  delete harmless.notes
  delete harmless.checks
  delete harmless.calibration
  harmless.figures = { tonTof: { series: { a: { color: '"><script>alert(1)</script>' } }, fontTicks: '9"onload="x' } }
  const h = checkExperiment(harmless, s)
  eq('Fehlende Nebensachen werden ergänzt, gefährliche Stil-Werte entfernt', [h.errors, h.exp?.notes, h.exp?.calibration.a === s.calibration.a, JSON.stringify(h.exp?.figures)], [[], '', true, '{"tonTof":{"series":{"a":{}}}}'])
  const st = checkState({ settings: s, experiments: [...JSON.parse(JSON.stringify(demos)), { id: 'x', name: 'Kaputt' }], comparisons: [{ id: 'c1', series: [] }, 5] })
  eq('Gesamtzustand: 2 gut, 1 beschädigt, 1 Vergleich unbrauchbar', [st.state.experiments.length, st.broken.map((b) => b.name), st.droppedOther], [2, ['Kaputt'], 1])
  const svg = renderPlot({ series: [{ key: 'a', name: 'A', color: '#000', points: [{ x: 0, y: 1 }] }], xLabel: 'x', yLabel: 'y', legend: 'auto' }, { series: { a: { color: '"><script>' } } }).svg
  eq('Diagramm übernimmt keine gefährliche Farbe', svg.includes('<script'), false)
  let big = true
  try {
    renderPlot({ series: [{ key: 'a', name: 'A', color: '#000', points: Array.from({ length: 300000 }, (_, i) => ({ x: i, y: i })) }], xLabel: 'x', yLabel: 'y', legend: 'auto' })
  } catch {
    big = false
  }
  eq('Diagramm mit 300 000 Punkten stürzt nicht ab', big, true)
  // Kopf wie im PerkinElmer-LS55-ASCII (sp_converter.py): Zeilen „435 365“ und „1 0 0“ sind keine Messpunkte
  const pe = ['PE FL                   SPECTRUM    ASCII', '  -1', 'LS55', '340.00', 'ON', '435 365 ', '1 0 0', '#HDR', '-1', '#GR', 'NM', '360.000000', '0.500000', '8', '#DATA']
  const peData = Array.from({ length: 8 }, (_, i) => `${(360 + i * 0.5).toFixed(6)}\t${(65 - i).toFixed(6)} `)
  const peSp = parseAsciiSpectrum([...pe, ...peData, ''].join('\r\n'))
  eq('PE-ASCII: nur die 8 Messpunkte, erster bei 360 nm', [peSp?.x.length, peSp?.x[0], peSp?.y[0]], [8, 360, 65])
}

// ---------- 10. Binäre PerkinElmer-.sp-Dateien ----------
{
  console.log('\n10. PerkinElmer-.sp (binär)')
  // künstliche Datei im Format aus sp_converter.py
  const parts: number[] = [...new TextEncoder().encode('PEPE2D constant interval DataSet file')]
  const block = (marker: number, body: number[]) => {
    const len = body.length + 2
    parts.push(0x8b, len & 255, (len >> 8) & 255, (len >> 16) & 255, len >>> 24, marker, 0x75, ...body)
  }
  const dbl = (...v: number[]) => [...new Uint8Array(new Float64Array(v).buffer)]
  const u32 = (v: number) => [v & 255, (v >> 8) & 255, (v >> 16) & 255, v >>> 24]
  block(0x23, [4, 0, ...new TextEncoder().encode('LS55')])
  block(0x1d, dbl(400, 402))
  block(0x1b, dbl(0.5))
  block(0x16, [...u32(5 * 8), ...dbl(1.5, 2.25, 3, 4.125, 5)])
  const bytes = new Uint8Array(parts)
  const sp = parsePerkinElmerSp(bytes)
  eq('künstliche .sp: erkannt, x und y', [isPerkinElmerSp(bytes), sp.x, sp.y], [true, [400, 400.5, 401, 401.5, 402], [1.5, 2.25, 3, 4.125, 5]])
  let rejected = false
  try {
    parsePerkinElmerSp(bytes.slice(0, 60))
  } catch {
    rejected = true
  }
  eq('abgeschnittene .sp wird abgelehnt', rejected, true)
  // echte Gerätedateien (V3), falls im Projektordner vorhanden: Werte bei 457 nm = Referenz-CSV (dort auf 6 Stellen abgeschnitten)
  const dir = new URL('../../Real-Data/', import.meta.url)
  if (existsSync(new URL('AT-3Cz+-MeBiPyRh-V3-K1-0min.sp', dir)) && existsSync(new URL('./reference-values.local.json', import.meta.url))) {
    const ref: number[] = JSON.parse(readFileSync(new URL('./reference-values.local.json', import.meta.url), 'utf8')).I457
    const got = [0, 10, 20, 30, 60, 90, 120].map((t) => {
      const r = parsePerkinElmerSp(new Uint8Array(readFileSync(new URL(`AT-3Cz+-MeBiPyRh-V3-K1-${t}min.sp`, dir))))
      return intensityAt(r.x, r.y, 457)
    })
    eq('echte V3-K1-Dateien: I(457 nm) = Referenz-CSV (±1e-6)', got.map((g, i) => Math.abs(g - ref[i]) < 1e-6), ref.map(() => true))
  } else console.log('     (Real-Data/ fehlt – Test mit echten Dateien übersprungen)')
}

// ---------- 11. Dateinamen anderer Schreibweise ----------
{
  console.log('\n11. Dateinamen ↔ Experimentname')
  eq('Umbenennen: Kürzel bleibt, Rest wird Name', nameFromStem('AT-3Cz+-MeBiPyRh-V3', 'AT'), { prefix: 'AT', name: '3Cz+-MeBiPyRh', version: 3 })
  eq('Umbenennen: anderes Kürzel', nameFromStem('XY-Test-pH6-V12', 'AT'), { prefix: 'XY', name: 'Test-pH6', version: 12 })
  eq('Umbenennen: ohne Bindestrich nicht möglich', nameFromStem('Messung-V1', 'AT'), null)
  const e = newExperiment(defaultSettings(), 'Neu')
  const p = parseFileName('AT-3Cz+-MeBiPyRh-V3-K1-0min.sp')!
  eq('fremder Name gehört nicht dazu', fileBelongs(e, p), false)
  e.acceptedFileNames = ['AT-3Cz+-MeBiPyRh-V3']
  eq('nach „OK“ gehört er dazu', fileBelongs(e, p), true)
  eq('eigener Name gehört dazu', fileBelongs(e, parseFileName(`AT-Neu-V1-K2-10min.sp`)!), true)
}

// ---------- 12. Abbildungsbreite und PNG-dpi ----------
{
  console.log('\n12. Abbildungsbreite, PNG-dpi')
  const o = { series: [{ key: 'a', name: 'A', color: '#000', points: [{ x: 0, y: 1 }, { x: 10, y: 5 }] }], xLabel: 'x', yLabel: 'y', legend: 'auto' as const }
  const font = (svg: string) => Number(/font-size="([\d.]+)"/.exec(svg)![1])
  const s85 = printSvg(o, {}, 8.5)
  const s17 = printSvg(o, {}, 17)
  eq('Größe in cm: 8.5 × 6.4 bzw. 17 × 6.4 (Höhe bleibt)', [svgSizeCm(s85), svgSizeCm(s17)].map((z) => [+z.w.toFixed(2), +z.h.toFixed(2)]), [[8.5, 6.38], [17, 6.38]])
  eq('SVG trägt Größe in cm', [/<svg[^>]* width="8.5cm"/.test(s85), /<svg[^>]* width="17cm"/.test(s17)], [true, true])
  eq('Schrift bei 8.5 und 17 cm gleich (Einheiten)', font(s17), font(s85))
  eq('Höhe aus Editor (cm → Einheiten) wirkt', +svgSizeCm(printSvg(o, { height: 8 / (8.5 / 640) }, 17)).h.toFixed(2), 8)
  // kleinste gültige PNG (1×1, weiß) – dpi eintragen und zurücklesen
  const png1 = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4//8/AAX+Av4N70a4AAAAAElFTkSuQmCC'), (c) => c.charCodeAt(0))
  const withDpi = setPngDpi(png1, 600)
  eq('PNG: 600 dpi eingetragen, zweimal setzen ergibt nur einen Block', [getPngDpi(png1), getPngDpi(withDpi), setPngDpi(withDpi, 300).length === withDpi.length, getPngDpi(setPngDpi(withDpi, 300))], [undefined, 600, true, 300])
  const dir = mkdtempSync(join(tmpdir(), 'photomol-png-'))
  writeFileSync(join(dir, 'a.png'), withDpi)
  let sipsOk = 'übersprungen'
  try {
    sipsOk = execFileSync('sips', ['-g', 'dpiWidth', join(dir, 'a.png')]).toString().includes('600') ? 'ja' : 'nein'
  } catch {
    /* sips nur auf dem Mac */
  }
  rmSync(dir, { recursive: true })
  eq('macOS (sips) liest 600 dpi', sipsOk === 'nein' ? false : true, true)
}

// ---------- 13. TON / TOF / Umsatz frei kombinierbar ----------
{
  console.log('\n13. Größen kombinieren')
  const s = defaultSettings()
  s.substances = structuredClone(DEMO_SUBSTANCES)
  s.pipettes = structuredClone(DEMO_PIPETTES)
  const v6 = demoExperiments(s)[0]
  const r = evaluateAll(v6, computePlan(v6, s.pipettes))
  const items = groupItems(r.groups)
  const Q = ['TON', 'TOF', 'Conversion'] as const
  const combos = [1, 2, 3, 4, 5, 6, 7].map((m) => Q.filter((_, i) => m & (1 << i)))
  const res = combos.map((qs) => {
    const svg = renderPlot(timeFigure(items, [...qs])).svg
    const vlines = (svg.match(/<line x1="([\d.]+)" y1="[\d.]+" x2="\1" y2="[\d.]+"\/>/g) ?? []).length
    return { qs: qs.join('+'), nan: /NaN|Infinity|undefined/.test(svg), conv: svg.includes('Conversion / %'), outer: /rotate\(-90\)[^>]*>[^<]*<\/text>/g.test(svg) ? (svg.match(/rotate\(-90\)/g) ?? []).length : 0, vlines }
  })
  eq('7 Kombinationen: kein NaN', res.map((x) => x.nan), res.map(() => false))
  eq('Anzahl senkrechter Achsentitel = Anzahl Größen', res.map((x) => x.outer), combos.map((c) => c.length))
  // Standard wie bisher: TON+TOF → Schlüssel ton:/tof:, TOF gepunktet offen rechts; Umsatz allein → ton:, durchgezogen
  const f1 = timeFigure(items, ['TON', 'TOF'])
  const f2 = timeFigure(items, ['Conversion'])
  const n1 = items.length
  eq('TON+TOF: TOF gepunktet/offen rechts, eigene Legendeneinträge', [f1.series[0].key.startsWith('ton:'), f1.series[n1].key.startsWith('tof:'), f1.series[n1].line, f1.series[n1].filled, f1.series[n1].axis, f1.series.filter((x) => !x.noLegend).length, f1.series[0].name, f1.series[n1].name], [true, true, 'dot', false, 'right', 2 * n1, `TON ${items[0].name}`, `TOF ${items[0].name}`])
  eq('Standard Umsatz unverändert', [f2.series[0].key.startsWith('ton:'), f2.series[0].line, f2.series[0].filled, f2.legendKey], [true, 'solid', true, undefined])
  const f3 = timeFigure(items, ['Conversion', 'TON', 'TOF'])
  eq('drei Größen: Reihenfolge TON, TOF, Umsatz auf links/rechts/außen', [f3.yLabel, f3.y2Label, f3.y3Label, f3.series[2 * n1].axis, f3.series[2 * n1].line, f3.series[2 * n1].name, f3.legendKey], ['TON', 'TOF / h⁻¹', 'Conversion / %', 'right2', 'dash', `Conversion ${items[0].name}`, undefined])
  // Auswahl übersteht die Prüfung beim Laden
  const e = JSON.parse(JSON.stringify(v6))
  e.figureQuantities = { tonTof: ['TON', 'Conversion', 'TON', 'Quatsch'], conversion: [] }
  e.figures = { tonTof: { y3: { max: 50, label: 'X' } } }
  const chk = checkExperiment(e, s)
  const st2 = checkState({ settings: s, experiments: [], comparisons: [{ id: 'c', title: 'T', quantity: 'TON', showTOF: false, quantities: ['TOF', 'Conversion'], series: [] }] })
  eq('Auswahl und 3. Achse bleiben beim Laden erhalten', [chk.exp?.figureQuantities, chk.exp?.figures?.tonTof?.y3, st2.state.comparisons[0].quantities], [{ tonTof: ['TON', 'Conversion'] }, { max: 50, label: 'X' }, ['TOF', 'Conversion']])
}

// ---------- 14. TON immer mit der c(Kat) der eigenen Küvette im eigenen Experiment ----------
{
  console.log('\n14. TON je Küvette / Experiment')
  const s = defaultSettings()
  s.substances = structuredClone(DEMO_SUBSTANCES)
  s.pipettes = structuredClone(DEMO_PIPETTES)
  const a = demoExperiments(s)[0]
  const cat = a.components.find((c) => componentRole(a, c) === 'CAT')!
  const b = structuredClone(a)
  const cvB = [...b.cuvettes].sort((x, y) => x.no - y.no)[1]
  cvB.conc[cat.id] = concUM(cat, cvB) * 2 // nur Küvette 2 in Experiment B: doppelte Katalysatormenge (gleiche Spektren)
  const rA = evaluateAll(a, computePlan(a, s.pipettes))
  const rB = evaluateAll(b, computePlan(b, s.pipettes))
  const no = cvB.no
  const ton = (r: typeof rA, n: number) => r.cuvettes.find((c) => c.cuvette.no === n)!.rows.at(-1)!.TON
  const other = rA.cuvettes.find((c) => c.cuvette.no !== no)!.cuvette.no
  eq('doppelte c(Kat) in einer Küvette → halbe TON nur dort, andere Küvette und anderes Experiment unverändert', [+(ton(rB, no) / ton(rA, no)).toFixed(6), ton(rB, other) === ton(rA, other), rB.cuvettes.find((c) => c.cuvette.no === no)!.catUM / rA.cuvettes.find((c) => c.cuvette.no === no)!.catUM], [0.5, true, 2])
}

// ---------- 15. Cyclovoltammetrie ----------
{
  console.log('\n15. CV: Einlesen, Peaks, Ferrocen, Speichern, Abbildung')
  const { fc, compound } = demoCvScans()
  // NOVA-Export nachbauen: Semikolon, Dezimalkomma, WE(1).Potential leer, Zeitspalte, BOM
  const nova = (scans: CvScan[]) => {
    const lines = ['﻿Potential applied (V);Time (s);WE(1).Current (A);WE(1).Potential (V);Scan;Index;WE(1).Charge (C);Q+;Q-;Current range']
    let t = 6.6
    let k = 0
    for (const s of scans)
      s.E.forEach((e, i) => {
        lines.push([String(e), String(t), s.I[i].toExponential(6).replace('e', 'E'), '', s.no, ++k, '0', '0', '0', '1 µA'].map((v) => String(v).replace('.', ',')).join(';'))
        t += 0.0244140625
      })
    return lines.join('\r\n')
  }
  const p = parseCvText(nova(compound))
  eq('NOVA: Scans, Punkte, Vorschub, Schrittweite erkannt', [p.scans.length, p.scans.map((s) => s.E.length), p.scanRate, p.stepMV], [3, compound.map((s) => s.E.length), 100, 2.44])
  eq('NOVA: Werte unverändert (Komma → Punkt, E-Notation)', [p.scans[1].E[100], p.scans[1].I[100], p.columns], [compound[1].E[100], compound[1].I[100], 'Potential applied (V) / WE(1).Current (A) / Scan'])
  const tab = 'E (mV)\tI (µA)\tCycle\n' + compound[0].E.slice(0, 50).map((e, i) => `${e * 1000}\t${compound[0].I[i] * 1e6}\t1`).join('\n')
  const p2 = parseCvText(tab)
  near('Tabulator, Einheiten mV und µA → V und A', p2.scans[0].I[10], compound[0].I[10], 1e-6)
  near('… Potential', p2.scans[0].E[10], compound[0].E[10], 1e-9)
  const p3 = parseCvText('0.1,1e-6\n0.2,2e-6\n0.3,3e-6\n')
  eq('ohne Kopfzeile: Spalte 1 = E, Spalte 2 = I', [p3.scans[0].E, p3.scans[0].I], [[0.1, 0.2, 0.3], [1e-6, 2e-6, 3e-6]])
  let err = ''
  try {
    parseCvText('Datum;Name\nheute;x\n')
  } catch (e) {
    err = (e as Error).message
  }
  eq('unbrauchbare Datei → verständliche Meldung', /Keine Spalten/.test(err), true)
  eq('Name aus Datei', [labelFromFile('AT-109-CV-ox-2.txt'), labelFromFile('Messung.csv')], ['ox-2', 'Messung'])

  // Äste und Peaks
  eq('Äste: Start → Umkehr 1 → Umkehr 2 → Start', branches(compound[1].E).map((b) => b.dir), [-1, 1, -1])
  const near0 = (s: CvScan, E: number, dir: 1 | -1) => {
    let best = -1
    for (const b of branches(s.E).filter((x) => x.dir === dir))
      for (let i = b.start; i <= b.end; i++) if (best < 0 || Math.abs(s.E[i] - E) < Math.abs(s.E[best] - E)) best = i
    return best
  }
  // absichtlich 40 mV neben den Peak klicken: Suche findet ihn trotzdem
  const a = findPeak(fc[1], near0(fc[1], DEMO_FC_E0 + 0.07, 1))
  const c = findPeak(fc[1], near0(fc[1], DEMO_FC_E0 - 0.07, -1))
  const half = (fc[1].E[a.idx] + fc[1].E[c.idx]) / 2
  eq('Fc: Art aus Laufrichtung (Hinlauf Max., Rücklauf Min.)', [a.kind, c.kind], ['ox', 'red'])
  near('Fc: E½ = E⁰ (±5 mV)', half, DEMO_FC_E0, 0.005 / DEMO_FC_E0)
  const dEp = fc[1].E[a.idx] - fc[1].E[c.idx]
  eq('Fc: ΔEp reversibel (50–80 mV)', dEp > 0.05 && dEp < 0.08, true)
  eq('Fc: Maximum ist echtes Maximum auf dem Ast', fc[1].I[a.idx] >= Math.max(...fc[1].I.slice(a.idx - 3, a.idx + 4)) - 2e-7, true)

  // Experiment mit Fc-Bezug und zwei Paaren
  const e = demoCvExperiment()
  const m = e.measurements[0]
  e.ferrocene = { measId: 'demo-cv-fc', scan: 2, oxIdx: a.idx, redIdx: c.idx }
  const pick = (E: number, dir: 1 | -1) => {
    const r = findPeak(m.scans[1], near0(m.scans[1], E, dir))
    e.peaks.push({ id: uid(), measId: m.id, scan: 2, idx: r.idx, kind: r.kind, couple: coupleFor(e.peaks, m, 2, r.kind, m.scans[1].E[r.idx]) })
  }
  pick(DEMO_RED_E0 - 0.03, -1)
  pick(DEMO_OX_E0 + 0.03, 1)
  pick(DEMO_RED_E0 + 0.03, 1)
  pick(DEMO_OX_E0 - 0.03, -1)
  eq('Paare automatisch: Red./Reox. = Paar 1, Ox./Rered. = Paar 2', e.peaks.map((x) => [x.kind, x.couple]), [['red', 1], ['ox', 2], ['ox', 1], ['red', 2]])
  const fcr = fcOf(e)!
  const rows = coupleRows(e, fcr.half)
  near('E½ Reduktion gegen Fc/Fc⁺ (±10 mV)', rows[0].half!, DEMO_RED_E0 - DEMO_FC_E0, 0.01 / 1.5)
  near('E½ Oxidation gegen Fc/Fc⁺ (±10 mV)', rows[1].half!, DEMO_OX_E0 - DEMO_FC_E0, 0.01 / 0.95)
  eq('E½ von Hand hat Vorrang, wenn gewählt', fcHalf({ ...e.ferrocene, useManual: true, manualV: 0.123 }, e.measurements)?.half, 0.123)
  near('Soll-Einwaage TBAPF6: 0.1 M · 5 mL · 387.43 g/mol', targetMassMg(0.1, 5, 387.43)!, 193.715, 1e-6)
  near('Ist-Konzentration aus Einwaage / M', actualConcM(193.715, 5, 387.43)!, 0.1, 1e-9)

  // Speichern und Laden (Browser-Speicher / Datenordner / Import): nichts geht verloren
  const fig = newCvFigure('Test')
  fig.traces = [{ measId: m.id, scan: 2, color: 'url(javascript:alert(1))' }, { measId: m.id, scan: 3, color: '#ff0000', name: 'x' }]
  fig.markers = [{ E: rows[0].half! }]
  ;(fig as unknown as Record<string, unknown>).evil = '<script>'
  e.figures = [fig]
  const s15 = defaultSettings()
  const st = checkState(JSON.parse(JSON.stringify({ settings: s15, experiments: [e, newCvExperiment(s15)], comparisons: [] })))
  const back = st.state.experiments[0] as CvExperiment
  eq('Zustand mit CV-Experimenten: nichts beschädigt', [st.broken.length, st.state.experiments.length, back.kind], [0, 2, 'cv'])
  eq('… Messdaten, Peaks und Fc unverändert', [JSON.stringify(back.measurements) === JSON.stringify(e.measurements), JSON.stringify(back.peaks) === JSON.stringify(e.peaks), JSON.stringify(back.ferrocene) === JSON.stringify(e.ferrocene)], [true, true, true])
  eq('… gefährliche Farbe und unbekannte Felder der Abbildung entfernt', [back.figures[0].traces[0].color, back.figures[0].traces[1].color, 'evil' in back.figures[0]], [undefined, '#ff0000', false])
  const bad = JSON.parse(JSON.stringify(e))
  bad.measurements[0].scans[0].I[5] = 'x'
  bad.peaks.push({ id: 'p', measId: m.id, scan: 2, idx: 99999, kind: 'ox', couple: 9 })
  eq('kaputte Messwerte → abgelehnt; Peak ins Leere → still entfernt', [!!checkCvExperiment(bad).exp, checkCvExperiment({ ...JSON.parse(JSON.stringify(e)), peaks: bad.peaks }).exp?.peaks.length], [false, 4])
  eq('unbekannter Experimenttyp → verständliche Meldung', /Unbekannter Experimenttyp/.test(checkAnyExperiment({ kind: 'nmr', id: 'x' }).errors[0]), true)
  const v2 = newCvVersion(e, [e])
  eq('neue Version: Angaben bleiben, Messdaten/Peaks/Fc leer', [v2.version, v2.params.compound, v2.measurements.length, v2.peaks.length, Object.keys(v2.ferrocene).length, v2.params.compoundMassMg], [2, e.params.compound, 0, 0, 0, undefined])

  // Abbildung
  const tr = resolveTraces(back.figures[0], back, [back])
  eq('Kurven: Potential gegen Fc verschoben, Name/Farbe', [+(tr[0].E[0] - (m.scans[1].E[0] - fcr.half)).toFixed(9), tr[0].name, tr[1].name, tr[0].color], [0, '2. Scan', 'x', CV_PALETTE[0]])
  const r1 = renderCvPlot({ ...back.figures[0], decimalComma: true }, tr, 8.5, cvXLabel(true))
  eq('SVG: Maßstab, E½-Wert mit Komma, kursives vs., hochgestelltes +, kein NaN', [/ µA</.test(r1.svg), r1.svg.includes(`>${fmtNum(rows[0].half!, 2, true)}<`), r1.svg.includes('font-style="italic">vs.'), r1.svg.includes('baseline-shift="super"'), r1.svg.includes('NaN')], [true, true, true, true, false])
  const r2 = renderCvPlot({ ...back.figures[0], layout: 'stacked', ownScale: true, legend: 'tl' }, tr, 8.5, cvXLabel(true))
  eq('gestapelt mit eigenem Maßstab: zwei Maßstabsbalken', (r2.svg.match(/ µA</g) ?? []).length, 2)
  eq('runder Maßstab', [niceBar(37), niceBar(9.6), niceBar(0.18)], [20, 5, 0.1])

  // echte Messdateien (nicht im Repo) – nur, wenn vorhanden
  const real = new URL('../../CV Messdaten/AT-109-CV-ox.txt', import.meta.url)
  if (existsSync(real)) {
    const r = parseCvText(readFileSync(real, 'utf8'))
    eq('echte NOVA-Datei: 3 Scans à 2212 Punkte, 100 mV/s, 2.44 mV', [r.scans.length, r.scans.map((s) => s.E.length), Math.round(r.scanRate!), r.stepMV], [3, [2212, 2212, 2212], 100, 2.44])
  } else console.log('     (CV Messdaten/ fehlt – Test mit echten Dateien übersprungen)')

  // Research Plan (Chemotion) für CV: Angaben, Paar-Tabelle, Ergebnisse
  {
    const ex = structuredClone(e)
    ex.params = { ...ex.params, solvent: 'MeCN', electrolyte: 'TBAPF6', electrolyteConcM: 0.1, compound: 'Test-Verbindung', compoundConcMM: 1, scanRate: 100 }
    ex.results = 'reversible Reduktion'
    const bl = cvResearchPlanBlocks(ex, { setup: true, figures: true, tables: true }, [{ title: 'Abb', svg: '<svg/>' }])
    const txt = bl.filter((b) => b.t === 'text').flatMap((b) => (b.t === 'text' ? b.segs.map((x) => x.text) : [])).join('')
    eq('CV-Plan: Methode, Leitsalz, Scan rate, Fc-Bezug', ['Cyclovoltammetrie', 'Leitsalz: TBAPF6 (0.1 M', 'Scan rate 100 mV/s', 'E½(Fc/Fc⁺) ='].filter((x) => !txt.includes(x)), [])
    const tb = bl.find((b) => b.t === 'table')
    eq('CV-Plan: Tabelle mit E½ vs. Fc und zwei Paaren', tb?.t === 'table' && tb.table.header[5] === 'E½ / V vs. Fc/Fc⁺' && tb.table.rows.length, 2)
    eq('CV-Plan: Reihenfolge Text, Ergebnisse, Tabelle, Fazit, Abbildung', bl.map((b) => b.t), ['text', 'text', 'table', 'text', 'figure'])
    eq('CV-Plan: nur Abbildungen', cvResearchPlanBlocks(ex, { setup: false, figures: true, tables: false }, [{ title: 'Abb', svg: '' }]).map((b) => b.t), ['figure'])
  }
}

// ---------- 16. Differenzpulsvoltammetrie ----------
{
  console.log('\n16. DPV: Einlesen, Peaks, Ferrocen, E½-Umrechnung, Speichern')
  const d = demoDpvScans()
  // NOVA-artiger Export mit normalem und Differenzstrom: der Differenzstrom muss genommen werden
  const lines = ['Potential applied (V);Time (s);WE(1).Current (A);WE(1).δ.Current (A);Index']
  d.ox.E.forEach((e, i) => lines.push([e, (1 + 0.5 * i).toFixed(4), '1E-9', d.ox.I[i].toExponential(6).replace('e', 'E'), i + 1].map((v) => String(v).replace('.', ',')).join(';')))
  const p = parseCvText(lines.join('\r\n'))
  eq('DPV: Differenzstrom-Spalte, Step 5 mV, Intervall 0.5 s', [p.columns, p.scans.length, p.stepMV, p.intervalS, p.scans[0].I[200]], ['Potential applied (V) / WE(1).δ.Current (A)', 1, 5, 0.5, d.ox.I[200]])
  eq('Name aus Datei (DPV)', labelFromFile('AT-110-DPV-red.txt'), 'red')

  const e = demoDpvExperiment()
  eq('Demo-DPV: Typ und Parameter', [e.kind, e.params.stepMV, e.params.modAmpMV, e.params.modTimeS, e.params.intervalS, isCv(e), isDpv(e), isPhoto(e)], ['dpv', 5, 25, 0.05, 0.5, true, true, false])
  const meas = (id: string) => e.measurements.find((m) => m.id === id)!
  const pickAt = (id: string, E: number) => {
    const sc = meas(id).scans[0]
    let n = 0
    for (let i = 0; i < sc.E.length; i++) if (Math.abs(sc.E[i] - E) < Math.abs(sc.E[n] - E)) n = i
    return findPeak(sc, n)
  }
  const fc = pickAt('demo-dpv-fc', 0.43)
  eq('Fc (oxidativer Scan): Maximum', fc.kind, 'ox')
  e.ferrocene = { measId: 'demo-dpv-fc', scan: 1, oxIdx: fc.idx }
  near('E(Fc) aus einem Peak = E⁰ − ΔE/2 (±5 mV)', fcOf(e)!.half, DEMO_FC_E0 - 0.0125, 0.005 / 0.39)
  eq('CV braucht weiterhin beide Peaks', fcHalf(e.ferrocene, e.measurements, false), null)
  for (const [id, E] of [['demo-dpv-ox', DEMO_OX_E0 + 0.04], ['demo-dpv-red', DEMO_RED_E0 - 0.04]] as const) {
    const r = pickAt(id, E)
    e.peaks.push({ id: uid(), measId: id, scan: 1, idx: r.idx, kind: r.kind, couple: 1 })
  }
  let rows = peakRows(e, fcOf(e)!.half)
  const by = (k: 'ox' | 'red') => rows.find((r) => r.kind === k)!
  eq('Peaks: Art aus Scanrichtung (Messung ox → Max., Messung red → Min.)', rows.map((r) => [e.measurements.find((m) => m.id === r.measId)!.label, r.kind]), [['ox', 'ox'], ['red', 'red']])
  near('Ep ox vs. Fc: Versatz hebt sich auf (gleiche Richtung)', by('ox').E, DEMO_OX_E0 - DEMO_FC_E0, 0.006 / 0.95)
  near('Ep red vs. Fc ohne Umrechnung: um ΔE (25 mV) daneben', by('red').E, DEMO_RED_E0 - DEMO_FC_E0 + 0.025, 0.006 / 1.475)
  e.params.halfCorr = true
  rows = peakRows(e, fcOf(e)!.half)
  near('mit Umrechnung auf E½: Reduktion richtig', by('red').E, DEMO_RED_E0 - DEMO_FC_E0, 0.006 / 1.5)
  near('mit Umrechnung auf E½: Oxidation richtig', by('ox').E, DEMO_OX_E0 - DEMO_FC_E0, 0.006 / 0.95)
  near('mit Umrechnung: E(Fc) = E⁰', fcOf(e)!.half, DEMO_FC_E0, 0.005 / 0.4)
  eq('Lage im Bild bleibt am Peak (Bild: Ep − E(Fc), Tabelle: E½ − E½(Fc))', [+(by('ox').Eplot - by('ox').E).toFixed(4), +(by('red').Eplot - by('red').E).toFixed(4)], [-0.0125, 0.0125])
  // dicht liegende Peaks: Klick auf die kleinere Schulter darf nicht zum größeren Nachbarn springen
  const two = simulateDpv({ couples: [{ E0: 0, concMM: 1 }, { E0: 0.11, concMM: 0.45 }], start: -0.4, end: 0.5 })
  const near2 = (E: number) => two.E.reduce((b, x, i) => (Math.abs(x - E) < Math.abs(two.E[b] - E) ? i : b), 0)
  const shoulder = [-0.02, 0, 0.02, 0.04].map((d) => two.E[findPeak(two, near2(0.11 - 0.0125 + d)).idx])
  // Soll: tatsächliches lokales Maximum der Schulter (durch die Überlagerung etwas zum großen Peak hin verschoben)
  let top = near2(0.06)
  for (let i = near2(0.06); i <= near2(0.12); i++) if (two.I[i] > two.I[top]) top = i
  eq('Schulter 110 mV neben größerem Peak wird getroffen (Klicks −20 … +40 mV)', shoulder.every((x) => Math.abs(x - two.E[top]) <= 0.0055), true)
  eq('großer Peak daneben weiterhin getroffen', Math.abs(two.E[findPeak(two, near2(0.02)).idx] + 0.0125) <= 0.006, true)
  eq('Hinweis: Modulationszeit ≥ Intervallzeit', paramWarnings({ ...e.params, modTimeS: 0.6 }, [], true).length, 1)

  const s16 = defaultSettings()
  const st = checkState(JSON.parse(JSON.stringify({ settings: s16, experiments: [e, newCvExperiment(s16, undefined, 'dpv')], comparisons: [] })))
  const back = st.state.experiments[0] as CvExperiment
  const fresh = st.state.experiments[1] as CvExperiment
  eq('Speichern/Laden: DPV bleibt DPV, Parameter und Peaks erhalten', [st.broken.length, back.kind, back.params.modAmpMV, back.params.modTimeS, back.params.intervalS, back.params.halfCorr, back.peaks.length, back.measurements[0].detectedIntervalS], [0, 'dpv', 25, 0.05, 0.5, true, 2, 0.5])
  eq('neues DPV-Experiment: Name, kein Vorschub', [fresh.kind, fresh.name, fresh.params.scanRate], ['dpv', 'Neue-DPV', undefined])
  eq('neue Version eines DPV bleibt DPV', newCvVersion(e, [e]).kind, 'dpv')
  const fig = newCvFigure('DPV')
  fig.traces = e.measurements.map((m) => ({ measId: m.id, scan: 1 }))
  const tr = resolveTraces(fig, e, [e])
  eq('Abbildung: Legende = Name der Messung', tr.map((t) => t.name), ['ox', 'red', 'Fc'])
  eq('Abbildung gestapelt ohne NaN', renderCvPlot({ ...fig, layout: 'stacked', ownScale: true }, tr, 8.5, cvXLabel(true)).svg.includes('NaN'), false)

  // echte DPV-Dateien (nicht im Repo) – nur, wenn vorhanden: jede Datei muss sich einlesen lassen
  const dir = new URL('../../DPV Messdaten/', import.meta.url)
  const files = existsSync(dir) ? readdirSync(dir).filter((f) => /\.(txt|csv|dat|tsv)$/i.test(f)) : []
  if (files.length) {
    const res = files.map((f) => {
      try {
        const r = parseCvText(readFileSync(new URL(encodeURIComponent(f), dir), 'utf8'))
        return r.scans.length > 0 && r.scans[0].E.length > 10
      } catch {
        return false
      }
    })
    eq(`echte DPV-Dateien (${files.length}) lassen sich einlesen`, res.every(Boolean), true)
  } else console.log('     (DPV Messdaten/ fehlt oder ist leer – Test mit echten Dateien übersprungen)')

  // Research Plan (Chemotion) für DPV: Messparameter und Peak-Tabelle
  {
    const bl = cvResearchPlanBlocks(e, { setup: true, figures: false, tables: true }, [])
    const txt = bl.flatMap((b) => (b.t === 'text' ? b.segs.map((x) => x.text) : [])).join('')
    eq('DPV-Plan: Methode und Messparameter', ['Differenzpulsvoltammetrie', 'Modulation amplitude 25 mV', 'Interval time 0.5 s', 'effektiver Vorschub 10 mV/s'].every((x) => txt.includes(x)), true)
    const tb = bl.find((b) => b.t === 'table')
    eq('DPV-Plan: Peak-Tabelle (Art, Ep)', tb?.t === 'table' ? [tb.table.header[3], tb.table.rows.map((r) => r[2]).sort()] : null, [`${e.params.halfCorr ? 'E½' : 'Ep'} / V vs. Fc/Fc⁺`, ['Oxidation', 'Reduktion']])
  }
  // Chemotion-Upload wird vermerkt, übersteht Speichern, neue Versionen/Kopien starten ohne
  {
    const up = { ...structuredClone(e), chemotion: [{ at: '2026-12-21T10:00:00.000Z', id: 42, url: 'https://eln.example/mydb/collection/1/research_plan/42', collection: 'AT' }, { at: 'x', id: 'kaputt', url: 'javascript:alert(1)', collection: 'AT' }] }
    const back = checkCvExperiment(JSON.parse(JSON.stringify(up))).exp!
    eq('Upload-Vermerk bleibt, ungültiger fällt weg', back.chemotion?.map((r) => r.id), [42])
    eq('neue Version ohne Upload-Vermerk', newCvVersion(back, [back]).chemotion, undefined)
    const photo = structuredClone(demoExperiments(defaultSettings())[0])
    const pb = checkExperiment(JSON.parse(JSON.stringify({ ...photo, chemotion: [{ at: '2026-12-21T10:00:00.000Z', id: 7, url: 'https://eln.example/x', collection: 'C' }] }))).exp!
    eq('Photokatalyse: Upload-Vermerk bleibt beim Speichern', pb.chemotion?.[0].id, 7)
  }
}

console.log('\n17. Abbildungen: Linienbeschriftungen ohne Überlappung, Elemente verschiebbar')
{
  // dicht liegende Peak-Linien wie im DPV-Beispiel (−1,90 / −1,39 / −1,28 / −0,14 / 0,08 / 1,54 V)
  const Es = [-1.9, -1.39, -1.28, -0.14, 0.08, 1.54]
  const sxT = (E: number) => 60 + ((E + 2.5) / 4) * 520
  const lay = layoutMarkers(Es.map((E) => ({ x: sxT(E), text: fmtNum(E, 2, false) })), 22)
  const overlap = lay.some((p, i) => lay.some((q, j) => i < j && p.row === q.row && p.a < q.b && q.a < p.b))
  const crossed = lay.some((p) => lay.some((q) => q.row > p.row && q.x > p.a && q.x < p.b))
  eq('Beschriftungen in einer Zeile überlappen nicht', overlap, false)
  eq('keine höher reichende Linie läuft durch eine Beschriftung', crossed, false)
  eq('dicht liegende Linien → weitere Zeile, einzelne bleiben unten', [lay.some((p) => p.row > 0), lay.find((p) => p.text === '1.54')?.row], [true, 0])
  const e = demoDpvExperiment('AT')
  const fig = newCvFigure('Peaks')
  fig.traces = e.measurements.map((m) => ({ measId: m.id, scan: 1 }))
  fig.markers = Es.map((E) => ({ E }))
  const tr = resolveTraces(fig, e, [e])
  const base = renderCvPlot(fig, tr, 8.5, cvXLabel(true))
  eq('Abbildung mit vielen Linien ohne NaN, Plot rückt nach unten', [base.svg.includes('NaN'), base.area.T > renderCvPlot({ ...fig, markers: [{ E: 1.54 }] }, tr, 8.5, cvXLabel(true)).area.T], [false, true])
  fig.offsets = { [markerKey(-1.28)]: { dx: 12.5, dy: -8 }, arrow: { dx: 30, dy: 0 }, bar0: { dx: 0, dy: 20 } }
  const moved = renderCvPlot(fig, tr, 8.5, cvXLabel(true)).svg
  eq('verschobene Elemente → translate im SVG', ['translate(12.5,-8)', 'translate(30,0)', 'translate(0,20)'].every((t) => moved.includes(t)), true)
  e.figures = [fig, { ...fig, id: 'f2', offsets: { 'bad key!': { dx: 1, dy: 1 }, ok: { dx: 'x', dy: 1 }, xlabel: { dx: 9e9, dy: 0 } } as never }]
  const back = checkCvExperiment(JSON.parse(JSON.stringify(e))).exp!
  eq('Verschiebungen bleiben beim Speichern erhalten, ungültige fallen weg', [back.figures[0].offsets, back.figures[1].offsets], [fig.offsets, undefined])
}

console.log(`\n${n - fails}/${n} Prüfungen bestanden`)
if (fails) process.exit(1)

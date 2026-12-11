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
import { existsSync, readFileSync } from 'node:fs'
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

console.log(`\n${n - fails}/${n} Prüfungen bestanden`)
if (fails) process.exit(1)

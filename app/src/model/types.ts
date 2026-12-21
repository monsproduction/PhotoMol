// Datenmodell von PhotoMol. Reine Typen, kein React – wird später auch von der Desktop-App (Electron) genutzt.

export type Role = 'PS' | 'CAT' | 'SED' | 'Substrat' | 'Additiv'
export const ROLES: Role[] = ['PS', 'CAT', 'SED', 'Substrat', 'Additiv']
export const ROLE_NAMES: Record<Role, string> = {
  PS: 'Photosensitizer',
  CAT: 'Katalysator',
  SED: 'Opferdonor (SED)',
  Substrat: 'Substrat',
  Additiv: 'Zusatz',
}

/** In welcher Lösungsmittel-Phase eine Zugabe landet (organisch = z. B. MeCN, wässrig = Wasser) */
export type Phase = 'org' | 'aq'

export type ConcUnit = 'µM' | 'mM' | 'M'

export interface Substance {
  id: string
  name: string
  /** Molare Masse / g/mol */
  mw: number
  role: Role
  state: 'fest' | 'flüssig'
  /** Dichte / g/mL (nur Flüssigkeiten) */
  density?: number
  /** pKa (für Puffer-Säuren) */
  pKa?: number
  note?: string
  /** für Experimentalteil und Datenpaket (FAIR) */
  cas?: string
  supplier?: string
  purity?: string
}

export interface Pipette {
  id: string
  name: string
  type: 'Pipette' | 'Hamilton'
  minUL: number
  maxUL: number
}

/** c(NADH) / µM = a·I² + b·I + c */
export interface Calibration {
  a: number
  b: number
  c: number
  note: string
}

export interface Conditions {
  /** Gesamtvolumen pro Küvette / mL */
  cuvetteVolume: number
  orgSolvent: string
  aqSolvent: string
  /** Anteil organisches Lösungsmittel (0.5 = 1:1) */
  orgFraction: number
  /** Bestrahlungswellenlänge / nm */
  lightNm: number
  /** Messzeitpunkte / min */
  times: number[]
  /** Auswertewellenlänge (NADH-Emission) / nm */
  evalNm: number
  /** Reserve: Stammlösung reicht für so viele Küvetten zusätzlich */
  reserveCuvettes: number
  /** Mindesteinwaage (Waage) / mg */
  minMassMg: number
}

/** Was am Ende in der Küvette sein soll */
export interface Component {
  id: string
  kind: 'substance' | 'buffer'
  /** kind = substance */
  substanceId?: string
  /** kind = buffer: Säure und Base (z. B. Ascorbinsäure / Natriumascorbat) */
  acidId?: string
  baseId?: string
  pKa?: number
  /** Name für Puffer (z. B. „Ascorbat“) */
  name?: string
  /** Standard-Konzentration in der Küvette (in `unit`) */
  conc: number
  unit: ConcUnit
  /** Standard-pH (nur Puffer) */
  pH?: number
  /** Welcher Zugabeweg (Solution.id) */
  solutionId: string
}

interface SolutionBase {
  id: string
  /** Kurzzeichen wie im Laborjournal, z. B. „A“ */
  label: string
  name: string
}

/** Feststoff einwiegen, in der Glovebox mit Lösungsmittel zur Stammlösung auffüllen, Volumen x in jede Küvette */
export interface StockSolution extends SolutionBase {
  kind: 'stock'
  phase: Phase
  /** Komponente, deren Einwaage das Volumen bestimmt (leer: erster Feststoff). Alle anderen Komponenten mit diesem
   *  Zugabeweg kommen mit in dieselbe Stammlösung (z. B. TEA zu NaH2PO4). */
  leadId?: string
  /** Volumen pro Küvette / mL (bei Standard-Konzentration der Leitkomponente) */
  volPerCuvette: number
  /** tatsächliche Einwaage Leitkomponente / mg */
  actualMg?: number
  /** tatsächliche Einwaagen fester Zusatzkomponenten / mg */
  coActualMg: Record<string, number>
}

/** Pro Küvette ein Schnappi: Aliquote aus Messkolben-Stammlösungen eindampfen, in der GB in Lösungsmittel aufnehmen */
export interface EvapSolution extends SolutionBase {
  kind: 'evap'
  phase: Phase
  /** Messkolben-Stammlösungen der zugeordneten Komponenten */
  members: { componentId: string; massMg: number; flaskMl: number }[]
  /** Lösungsmittel zum Aufnehmen in der GB / mL */
  redissolveMl: number
  /** Lösungsmittel der Messkolben-Stammlösungen (für den Experimentalteil) */
  flaskSolvent?: string
}

/** Säure-/Base-Paar (gleiche Konzentration), Mischungsverhältnis aus pH (Henderson-Hasselbalch) */
export interface BufferSolution extends SolutionBase {
  kind: 'buffer'
  phase: Phase
  /** Gesamtvolumen Säure + Base pro Küvette / mL */
  pairVolume: number
  actualAcidMg?: number
  actualBaseMg?: number
}

/** Reine Flüssigkeit direkt pipettieren */
export interface NeatSolution extends SolutionBase {
  kind: 'neat'
  phase: Phase
}

export type Solution = StockSolution | EvapSolution | BufferSolution | NeatSolution

export interface Cuvette {
  id: string
  no: number
  /** eigene Bezeichnung (leer: automatisch) */
  title: string
  /** Replikat-Gruppe: Küvetten mit gleicher Gruppe werden gemittelt */
  group: string
  irradiated: boolean
  /** abweichende Konzentrationen (in der Einheit der Komponente) */
  conc: Record<string, number>
  /** abweichender pH (Puffer-Komponenten) */
  pH: Record<string, number>
  note: string
}

export interface Spectrum {
  cuvetteNo: number
  time: number
  file: string
  x: number[]
  y: number[]
}

/** Experimenttypen. Photokatalyse hat kein Feld `kind` (ältere Dateien) oder `kind: 'photo'`. */
export type ExpKind = 'photo' | 'cv' | 'dpv'
export const EXP_KINDS: { kind: ExpKind | 'uvvis' | 'fluo'; name: string; short: string; ready: boolean }[] = [
  { kind: 'photo', name: 'Photokatalyse', short: 'Photokat.', ready: true },
  { kind: 'cv', name: 'Cyclovoltammetrie (CV)', short: 'CV', ready: true },
  { kind: 'dpv', name: 'Differenzpulsvoltammetrie (DPV)', short: 'DPV', ready: true },
  { kind: 'uvvis', name: 'UV-Vis', short: 'UV-Vis', ready: false },
  { kind: 'fluo', name: 'Fluoreszenz', short: 'Fluoreszenz', ready: false },
]

/** Gemeinsame Felder aller Experimenttypen (Bezeichnung, Ordnername, Versionen) */
export interface ExpBase {
  id: string
  prefix: string
  name: string
  version: number
  created: string
  updated: string
  question: string
  notes: string
  /** Ergebnisse/Beobachtungen nach der Messung */
  results: string
  /** Dateinamen-Stämme anderer Schreibweise, die der Nutzer für dieses Experiment akzeptiert hat */
  acceptedFileNames?: string[]
  /** Uploads als Research Plan nach Chemotion (neueste zuletzt) */
  chemotion?: ChemotionUploadRecord[]
}

/** Ein Upload nach Chemotion: wann, wohin, Link zum Research Plan */
export interface ChemotionUploadRecord {
  at: string
  id: number
  url: string
  collection: string
}

/** Photokatalyse-Experiment */
export interface Experiment {
  kind?: 'photo'
  id: string
  prefix: string
  name: string
  version: number
  created: string
  updated: string
  question: string
  goal: string
  notes: string
  conditions: Conditions
  /** Kopie der verwendeten Stoffe (Experiment bleibt lesbar, auch wenn die Bibliothek sich ändert) */
  substances: Substance[]
  components: Component[]
  solutions: Solution[]
  cuvettes: Cuvette[]
  /** Haken der Glovebox-/Vorbereitungs-Checkliste */
  checks: Record<string, boolean>
  spectra: Spectrum[]
  /** Kalibrierung zum Zeitpunkt der Auswertung (Kopie) */
  calibration: Calibration
  showConversion: boolean
  /** angepasster Stil je Abbildung (tonTof, conversion, spectra) */
  figures?: Record<string, FigureStyle>
  /** Ergebnisse/Beobachtungen nach der Messung */
  results: string
  /** gewählte Größen je Zeitverlauf-Abbildung (leer = Standard: TON+TOF bzw. Umsatz) */
  figureQuantities?: { tonTof?: Quantity[]; conversion?: Quantity[] }
  /** Titel und Beschreibung für das Datenpaket (Repository) */
  dataset?: { title?: string; description?: string }
  /** Dateinamen-Stämme anderer Schreibweise, die der Nutzer für dieses Experiment akzeptiert hat (z. B. „AT-3Cz+-MeBiPyRh-V3“) */
  acceptedFileNames?: string[]
  /** Uploads als Research Plan nach Chemotion (neueste zuletzt) */
  chemotion?: ChemotionUploadRecord[]
}

export type Quantity = 'TON' | 'TOF' | 'Conversion' | 'Konzentration'

// ---------- Abbildungen: vom Nutzer angepasster Stil (leer = automatisch) ----------

export type LineStyle = 'solid' | 'dot' | 'dash' | 'none'
export type MarkerName = 'square' | 'circle' | 'triangle' | 'diamond' | 'none'
export type LegendPos = 'auto' | 'tl' | 'tc' | 'tr' | 'bl' | 'br' | 'below' | 'free' | 'none'

export interface AxisStyle {
  min?: number
  max?: number
  step?: number
  label?: string
}

export interface SeriesStyle {
  name?: string
  color?: string
  marker?: MarkerName
  line?: LineStyle
  filled?: boolean
  hidden?: boolean
  /** Linienstärke dieser Kurve */
  width?: number
}

export interface FigureStyle {
  title?: string
  x?: AxisStyle
  y?: AxisStyle
  y2?: AxisStyle
  /** dritte y-Achse (rechts außen) */
  y3?: AxisStyle
  legend?: LegendPos
  /** freie Legendenposition: linke obere Ecke als Anteil der Diagrammfläche */
  legendX?: number
  legendY?: number
  fontTicks?: number
  fontLabels?: number
  fontLegend?: number
  width?: number
  height?: number
  errorBars?: boolean
  /** Linienstärke aller Kurven (einzelne Kurven können abweichen) */
  lineWidth?: number
  /** Linienstärke von Achsenrahmen und Strichen */
  axisWidth?: number
  /** je Kurve, Schlüssel = PlotSeries.key */
  series?: Record<string, SeriesStyle>
}

export interface CompareSeries {
  expId: string
  /** Gruppenname oder „K3“ für eine einzelne Küvette */
  key: string
  label: string
}

export interface Comparison {
  id: string
  title: string
  quantity: Quantity
  showTOF: boolean
  /** gewählte Größen (bis zu 3, je eigene y-Achse); leer = aus quantity/showTOF */
  quantities?: Quantity[]
  series: CompareSeries[]
  style?: FigureStyle
}

export interface Defaults {
  prefix: string
  cuvetteVolume: number
  orgSolvent: string
  aqSolvent: string
  orgFraction: number
  lightNm: number
  times: number[]
  evalNm: number
  reserveCuvettes: number
  minMassMg: number
}

/** Angaben für Experimentalteil und Datenpaket (Repository, FAIR). Leer = im Text als [fill in: …] markiert. */
export interface PublicationMeta {
  /** eine Person pro Zeile: „Name; Institution; ORCID“ */
  authors: string
  /** SPDX-Kennung, z. B. CC-BY-4.0 */
  license: string
  /** durch Komma getrennt */
  keywords: string
  /** Glovebox-Atmosphäre, z. B. „N2, < 0.1 ppm O2“ */
  atmosphere: string
  /** Küvetten und Verschluss */
  cuvetteType: string
  /** Lösungsmittel: Qualität, Hersteller, Entgasen/Trocknen */
  solvents: string
  /** Bedingungen beim Eindampfen der Aliquote */
  evaporation: string
  /** Lichtquelle (LED, Leistung, Abstand …) */
  lightSource: string
  /** Fluoreszenzspektrometer */
  spectrometer: string
  /** Anregungswellenlänge / nm */
  excitationNm?: number
  /** Spaltbreiten, Integrationszeit … */
  measurement: string
  temperature: string
}

export interface Settings {
  substances: Substance[]
  pipettes: Pipette[]
  calibration: Calibration
  defaults: Defaults
  experimentalTemplate: string
  /** Breite der exportierten Abbildungen / cm */
  figureWidthCm: number
  /** Standardabweichung: Stichprobe (n−1) oder Grundgesamtheit (n) */
  sdSample: boolean
  /** TON/Umsatz bezogen auf geplante (nominal) oder tatsächliche (nach Einwaage/Rundung) Konzentration */
  concBasis: 'nominal' | 'actual'
  publication: PublicationMeta
}

export interface AppState {
  settings: Settings
  /** alle Experimente (Photokatalyse und CV gemischt; unterscheiden mit isCv/isPhoto) */
  experiments: AnyExperiment[]
  comparisons: Comparison[]
}

// ---------- Cyclovoltammetrie ----------

/** Angaben zum Ansatz. Einheiten fest: Leitsalz in M, Verbindung in mM, Massen in mg, Volumen in mL. */
export interface CvParams {
  solvent: string
  /** Leitsalz, z. B. „TBAPF6“ */
  electrolyte: string
  electrolyteConcM?: number
  electrolyteMassMg?: number
  /** molare Masse Leitsalz / g/mol (nur für die Soll-Einwaage) */
  electrolyteMw?: number
  /** untersuchte Verbindung */
  compound: string
  compoundConcMM?: number
  compoundMassMg?: number
  compoundMw?: number
  /** Volumen der Messlösung / mL (nur für die Soll-Einwaage) */
  volumeMl?: number
  /** Vorschubgeschwindigkeit / mV/s */
  scanRate?: number
  /** Schrittweite / mV */
  stepMV?: number
  /** nur DPV: Modulationsamplitude / mV, Modulationszeit / s, Intervallzeit / s */
  modAmpMV?: number
  modTimeS?: number
  intervalS?: number
  /** nur DPV: Peakpotentiale auf E½ umrechnen (oxidativ Ep + ΔE/2, reduktiv Ep − ΔE/2), auch beim Ferrocen */
  halfCorr?: boolean
  /** Elektroden, Referenz, Gerät … (frei) */
  setup: string
}

/** Ein Scan (Zyklus) einer Messung: Potential / V (wie vom Gerät gemessen) und Strom / A */
export interface CvScan {
  no: number
  E: number[]
  I: number[]
}

export interface CvMeasurement {
  id: string
  file: string
  /** Anzeigename (z. B. „ox“, „red“, „mit Fc“) */
  label: string
  scans: CvScan[]
  /** aus der Datei erkannt: Vorschub / mV/s und Schrittweite / mV */
  detectedScanRate?: number
  detectedStepMV?: number
  /** DPV: aus der Zeitspalte erkannte Intervallzeit / s */
  detectedIntervalS?: number
  note: string
}

/** gepickter Peak: Index des Datenpunkts im Scan */
export interface CvPeak {
  id: string
  measId: string
  scan: number
  idx: number
  /** ox = anodisch (Maximum), red = kathodisch (Minimum) */
  kind: 'ox' | 'red'
  /** Redoxpaar (1, 2, …); Peaks mit gleicher Nummer im selben Scan ergeben E½ */
  couple: number
}

/** Ferrocen-Bezug: Peakpaar in einer Messung oder E½(Fc) von Hand (gemessene Skala, V) */
export interface CvFerrocene {
  measId?: string
  scan?: number
  oxIdx?: number
  redIdx?: number
  manualV?: number
  useManual?: boolean
}

export type CvLegendPos = 'tl' | 'tc' | 'tr' | 'bl' | 'br' | 'free' | 'none'

/** Kurve einer CV-Abbildung: Messung (auch aus einem anderen CV-Experiment) und Scan, mit Stil */
export interface CvTrace {
  /** leer = dieses Experiment */
  expId?: string
  measId: string
  scan: number
  name?: string
  color?: string
  width?: number
  hidden?: boolean
}

export interface CvMarker {
  /** Potential gegen Fc/Fc⁺ (bzw. gemessen, wenn kein Fc-Bezug) / V */
  E: number
  /** Beschriftung; leer = Wert */
  text?: string
}

export interface CvFigure {
  id: string
  title: string
  traces: CvTrace[]
  /** übereinander (gestapelt) oder alle in einem Bild */
  layout: 'overlay' | 'stacked'
  /** gestapelt: jede Kurve auf gleiche Höhe skaliert, mit eigenem Maßstab */
  ownScale?: boolean
  /** Strom: Maßstabsbalken (wie Origin-Vorlage) oder y-Achse */
  yMode: 'scalebar' | 'axis'
  unit: 'nA' | 'µA' | 'mA'
  /** Länge des Maßstabsbalkens in `unit`; leer = automatisch */
  scaleBar?: number
  scaleBarPos: 'left' | 'right'
  xMin?: number
  xMax?: number
  xStep?: number
  xLabel?: string
  markers: CvMarker[]
  /** Pfeil für die Scanrichtung am Startpunkt */
  arrow: boolean
  legend: CvLegendPos
  legendX?: number
  legendY?: number
  /** von Hand verschobene Elemente (Beschriftungen, Maßstabsbalken, Pfeil, Achsentitel): Verschiebung in Diagramm-Einheiten */
  offsets?: Record<string, { dx: number; dy: number }>
  decimalComma: boolean
  /** Strom mit umgekehrtem Vorzeichen zeichnen (US-Konvention: kathodisch nach oben) */
  invert: boolean
  fontTicks?: number
  fontLabels?: number
  fontLegend?: number
  lineWidth?: number
  axisWidth?: number
  /** Höhe / Diagramm-Einheiten (wie bei den anderen Abbildungen) */
  height?: number
}

/** Elektrochemie-Experiment: CV oder DPV (gleicher Aufbau; DPV hat andere Messparameter und einzelne Peaks statt Paaren) */
export interface CvExperiment extends ExpBase {
  kind: 'cv' | 'dpv'
  params: CvParams
  measurements: CvMeasurement[]
  peaks: CvPeak[]
  ferrocene: CvFerrocene
  figures: CvFigure[]
}

export type AnyExperiment = Experiment | CvExperiment
/** Elektrochemie (CV oder DPV) */
export const isCv = (e: AnyExperiment): e is CvExperiment => e.kind === 'cv' || e.kind === 'dpv'
export const isDpv = (e: AnyExperiment): e is CvExperiment => e.kind === 'dpv'
export const isPhoto = (e: AnyExperiment): e is Experiment => !isCv(e)

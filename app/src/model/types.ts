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

export interface Experiment {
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
  experiments: Experiment[]
  comparisons: Comparison[]
}

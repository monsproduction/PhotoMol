// Zustand der App. Im Prototyp: Browser-Speicher (localStorage). In der Desktop-App: ein Ordner pro Experiment.
import { useSyncExternalStore } from 'react'
import { isCv, isPhoto, type AnyExperiment, type AppState, type CvExperiment, type Experiment, type Settings } from './model/types.ts'
import { DEFAULT_CALIBRATION, defaultSettings, emptyState, OLD_PLACEHOLDER_CALIBRATION } from './model/factory.ts'
import { checkState } from './model/validate.ts'

const KEY = 'photomol.v1'

/** Speicher-Schnittstelle – wird in der Desktop-App gegen Dateien getauscht */
export interface Storage {
  /** Rohtext des gespeicherten Zustands (null = noch nichts gespeichert) */
  loadRaw(): string | null
  save(s: AppState): void
}

const browserStorage: Storage = {
  loadRaw() {
    try {
      return localStorage.getItem(KEY)
    } catch {
      return null
    }
  },
  save(s) {
    localStorage.setItem(KEY, JSON.stringify(s))
  },
}

export function migrate(s: AppState): AppState {
  const d = defaultSettings()
  s.settings = { ...d, ...s.settings, defaults: { ...d.defaults, ...(s.settings?.defaults ?? {}) }, publication: { ...d.publication, ...(s.settings?.publication ?? {}) } }
  s.experiments ??= []
  s.comparisons ??= []
  // unveränderten alten Platzhalter (b = 0.0471) durch die bestätigte Kalibrierung ersetzen; Experimente behalten ihre eigene Kopie
  const c = s.settings.calibration
  const o = OLD_PLACEHOLDER_CALIBRATION
  if (c && c.a === o.a && c.b === o.b && c.c === o.c && c.note === o.note) s.settings.calibration = { ...DEFAULT_CALIBRATION }
  return s
}

/**
 * Problem beim Laden: Der gespeicherte Zustand war beschädigt oder enthielt unbrauchbare Experimente.
 * Solange es besteht, wird NICHTS gespeichert – sonst würden die alten Daten überschrieben.
 */
export interface LoadProblem {
  kind: 'corrupt' | 'partial'
  /** Originaltext aus dem Speicher (zum Herunterladen/Retten) */
  raw: string
  detail: string
  broken: { name: string; errors: string[]; raw: unknown }[]
  droppedOther: number
}

let loadProblem: LoadProblem | null = null

function initialState(): AppState {
  const raw = browserStorage.loadRaw()
  if (raw === null) return emptyState()
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch (e) {
    loadProblem = { kind: 'corrupt', raw, detail: e instanceof Error ? e.message : String(e), broken: [], droppedOther: 0 }
    return emptyState()
  }
  try {
    const r = checkState(parsed)
    if (r.broken.length || r.droppedOther) loadProblem = { kind: 'partial', raw, detail: '', broken: r.broken, droppedOther: r.droppedOther }
    return migrate(r.state)
  } catch (e) {
    loadProblem = { kind: 'corrupt', raw, detail: e instanceof Error ? e.message : String(e), broken: [], droppedOther: 0 }
    return emptyState()
  }
}

let state: AppState = initialState()
const listeners = new Set<() => void>()
let saveTimer: ReturnType<typeof setTimeout> | null = null
let saveError = ''

function notify() {
  for (const l of listeners) l()
}

/** Desktop-App: Speichern im Datenordner statt im Browser (src/desktopStore.ts) */
export interface Backend {
  save(s: AppState): void
}
let backend: Backend | null = null

/** Desktop-App: geladenen Zustand und Speicherweg übernehmen (vor dem ersten Zeichnen) */
export function installBackend(b: Backend, s: AppState) {
  backend = b
  state = s
  notify()
}

/** Zustand von außen ersetzen (Änderung vom anderen Gerät), ohne erneut zu speichern */
export function replaceSilently(s: AppState) {
  state = s
  notify()
}

export function setSaveError(msg: string) {
  if (msg === saveError) return
  saveError = msg
  notify()
}

function scheduleSave() {
  if (backend) return backend.save(state)
  if (saveTimer) clearTimeout(saveTimer)
  saveTimer = setTimeout(() => {
    if (loadProblem) return notify() // alte Daten nicht überschreiben, solange das Ladeproblem nicht geklärt ist
    try {
      browserStorage.save(state)
      saveError = ''
    } catch (e) {
      saveError = 'Speichern im Browser fehlgeschlagen (Speicher voll?). Bitte Experimente als Datei exportieren.'
      console.warn(e)
    }
    notify()
  }, 250)
}

export function getState() {
  return state
}

export function useApp(): AppState {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => state,
  )
}

export const getSaveError = () => saveError
export const getLoadProblem = () => loadProblem

/** Originaldaten aus dem Speicher als Datei sichern (auch wenn sie beschädigt sind) */
export function downloadRawStore() {
  if (!loadProblem) return
  download(`PhotoMol-Speicher-Original-${new Date().toISOString().slice(0, 10)}.json`, loadProblem.raw)
}

/** Nutzer hat entschieden: mit den lesbaren Daten weiterarbeiten – ab jetzt wird wieder gespeichert. */
export function acceptLoadProblem() {
  // Beschädigtes zusätzlich unter eigenem Schlüssel aufheben (falls der Download vergessen wurde). Speicher voll → egal.
  if (loadProblem) {
    try {
      const keep = loadProblem.kind === 'corrupt' ? loadProblem.raw : JSON.stringify(loadProblem.broken.map((b) => b.raw))
      localStorage.setItem(`${KEY}.beschaedigt-${new Date().toISOString().slice(0, 19)}`, keep)
    } catch {
      /* kein Platz */
    }
  }
  loadProblem = null
  state = { ...state }
  notify()
  scheduleSave()
}

/** Ganzen Zustand ändern (Entwurf wird kopiert) */
export function update(fn: (draft: AppState) => void) {
  const draft = structuredClone(state)
  fn(draft)
  state = draft
  notify()
  scheduleSave()
}

/** Nur ein Photokatalyse-Experiment ändern (schneller: Spektren der anderen werden nicht kopiert) */
export function updateExp(id: string, fn: (e: Experiment) => void) {
  updateAny(id, (e) => isPhoto(e) && fn(e))
}

/** Nur ein CV-Experiment ändern */
export function updateCv(id: string, fn: (e: CvExperiment) => void) {
  updateAny(id, (e) => isCv(e) && fn(e))
}

function updateAny(id: string, fn: (e: AnyExperiment) => void, stamp?: string) {
  const i = state.experiments.findIndex((e) => e.id === id)
  if (i < 0) return
  const e = structuredClone(state.experiments[i])
  fn(e)
  e.updated = stamp ?? new Date().toISOString()
  const experiments = [...state.experiments]
  experiments[i] = e
  state = { ...state, experiments }
  notify()
  scheduleSave()
}

/** Upload nach Chemotion vermerken; „geändert seit dem Upload“ = updated später als at */
export function recordChemotionUpload(id: string, r: { id: number; url: string; collection: string }) {
  const at = new Date().toISOString()
  updateAny(id, (e) => void (e.chemotion = [...(e.chemotion ?? []), { at, ...r }]), at)
}

export function updateSettings(fn: (s: Settings) => void) {
  const s = structuredClone(state.settings)
  fn(s)
  state = { ...state, settings: s }
  notify()
  scheduleSave()
}

export function replaceState(s: AppState) {
  state = migrate(s)
  notify()
  scheduleSave()
}

// ---------- Dateien ----------

export function download(name: string, data: string | Blob, type = 'application/json') {
  const blob = typeof data === 'string' ? new Blob([data], { type }) : data
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 2000)
}

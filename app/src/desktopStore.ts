// Desktop-App: Daten liegen in einem Ordner (z. B. im Nextcloud-Ordner) und werden von zwei Geräten benutzt.
// Gelesen/geschrieben wird über window.photomol (electron/preload.cjs → electron/storage.mjs). Hier passiert:
//  – Laden und Prüfen (dieselbe Prüfung wie beim Import); nicht lesbare Dateien werden gemeldet und nie überschrieben.
//  – Speichern nur der geänderten Dateien (Einstellungen, Vergleiche, je Experiment eine Datei).
//  – Änderungen vom anderen Gerät übernehmen (beim Zurückholen des Fensters und jede Minute), wenn hier nichts
//    Ungespeichertes daran hängt; sonst Konflikt → der Nutzer entscheidet.
import { useSyncExternalStore } from 'react'
import { emptyState } from './model/factory.ts'
import type { AnyExperiment, AppState, Comparison, Settings } from './model/types.ts'
import { fullName } from './model/util.ts'
import { checkAnyExperiment, checkComparison, checkSettings } from './model/validate.ts'
import { getState, installBackend, migrate, replaceSilently, setSaveError } from './store.ts'

type Res<T> = { ok: true; value: T } | { ok: false; error: string }
type WriteResult = { ok: true } | { conflict: true; text: string | null }
interface LoadResult {
  dataDir: string | null
  missing?: boolean
  settings?: string | null
  comparisons?: string | null
  experiments?: { id: string; folder: string; text: string }[]
  conflicts?: string[]
  unreadable?: { file: string; error: string }[]
  device?: string
}
interface DesktopApi {
  isDesktop: true
  platform: string
  storage: {
    load(): Promise<Res<LoadResult>>
    choose(): Promise<Res<string | null>>
    write(key: string, text: string, name: string, force?: boolean): Promise<Res<WriteResult>>
    remove(id: string): Promise<Res<unknown>>
    scan(): Promise<Res<{ changes: { key: string; text: string | null; folder?: string }[]; conflicts: string[] }>>
    accept(key: string, text: string | null, folder?: string): Promise<Res<unknown>>
    setAside(file: string): Promise<Res<{ file?: string }>>
    keepCopy(key: string): Promise<Res<{ file: string | null }>>
    sessions(): Promise<Res<{ device: string; minutesAgo: number }[]>>
    open(): Promise<Res<boolean>>
  }
  chemotion: {
    state(): Promise<Res<ChemotionState>>
    login(server: string, user: string, password: string, remember: boolean): Promise<Res<ChemotionState>>
    logout(): Promise<Res<ChemotionState>>
    collections(): Promise<Res<ChemotionCollection[]>>
    sendPlan(payload: unknown): Promise<Res<{ id: number; url: string; collection: string; images: number }>>
    open(url: string): Promise<Res<boolean>>
  }
  updater?: {
    state(): Promise<UpdateState>
    check(): Promise<UpdateState>
    setEnabled(on: boolean): Promise<UpdateState>
    install(): Promise<boolean>
    onChange(cb: (s: UpdateState) => void): () => void
  }
  onFocus(cb: () => void): () => void
}
/** Zustand der Update-Prüfung (electron/updater.mjs) */
export interface UpdateState {
  supported: boolean
  enabled: boolean
  version: string
  lastCheck: number | null
  checking: boolean
  available: string | null
  downloaded: string | null
  progress: number | null
  error: string
}
export interface ChemotionState {
  server: string
  user: string
  name: string
  loggedIn: boolean
  expires: number | null
  remembered: boolean
  persistent: boolean
}
export interface ChemotionCollection {
  id: number
  label: string
  path: string
  shared: boolean
  sharedWith: string[]
}

export const desk = (window as unknown as { photomol?: DesktopApi }).photomol
export const isDesktop = !!desk?.isDesktop

// ---------- Status für die Oberfläche ----------

export interface DesktopStatus {
  dataDir: string | null
  device: string
  needsFolder: boolean
  folderMissing: boolean
  /** nicht lesbare/ungültige Dateien – werden nicht geladen und nie überschrieben */
  unreadable: { file: string; error: string; key?: string }[]
  /** Konfliktkopien von Nextcloud im Datenordner */
  conflictCopies: string[]
  /** PhotoMol ist (laut Sitzungsdatei) auch auf einem anderen Gerät geöffnet */
  others: { device: string; minutesAgo: number }[]
  /** hier und auf dem anderen Gerät geändert – der Nutzer entscheidet */
  conflicts: { key: string; label: string; theirs: string | null }[]
  /** zuletzt vom anderen Gerät übernommen (für eine kurze Meldung) */
  updated: string[]
}

let status: DesktopStatus = { dataDir: null, device: '', needsFolder: false, folderMissing: false, unreadable: [], conflictCopies: [], others: [], conflicts: [], updated: [] }
const listeners = new Set<() => void>()
function setStatus(p: Partial<DesktopStatus>) {
  status = { ...status, ...p }
  for (const l of listeners) l()
}
export const desktopNeedsFolder = () => status.needsFolder

export function useDesktopStatus(): DesktopStatus {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => status,
  )
}

// ---------- Dateiformat ----------

const serSettings = (s: Settings) => JSON.stringify({ format: 'photomol-einstellungen', version: 1, settings: s }, null, 1)
const serComparisons = (c: Comparison[]) => JSON.stringify({ format: 'photomol-vergleiche', version: 1, comparisons: c }, null, 1)
const serExp = (e: AnyExperiment) => JSON.stringify(e)

function parseSettings(text: string): Settings | null {
  const o = JSON.parse(text)
  if (!o || typeof o !== 'object') return null
  const raw = (o as { settings?: unknown }).settings ?? o
  const r = checkSettings(raw)
  return r.dropped ? null : migrate({ settings: r.settings, experiments: [], comparisons: [] }).settings
}
function parseComparisons(text: string): Comparison[] | null {
  const o = JSON.parse(text)
  const raw = Array.isArray(o) ? o : (o as { comparisons?: unknown })?.comparisons
  if (!Array.isArray(raw)) return null
  const out = raw.map((r) => checkComparison(r))
  return out.every(Boolean) ? (out as Comparison[]) : null
}
function parseExperiment(text: string, settings: Settings): AnyExperiment | null {
  return checkAnyExperiment(JSON.parse(text), settings).exp ?? null
}

/** aktueller Inhalt zu einem Schlüssel (null = gibt es hier nicht) */
function currentText(s: AppState, key: string): string | null {
  if (key === 'settings') return serSettings(s.settings)
  if (key === 'comparisons') return serComparisons(s.comparisons)
  const e = s.experiments.find((x) => `exp:${x.id}` === key)
  return e ? serExp(e) : null
}
function labelOf(key: string, theirs?: string | null, st: AppState = getState()): string {
  if (key === 'settings') return 'Einstellungen (Stoffe, Pipetten, Kalibrierung)'
  if (key === 'comparisons') return 'Vergleiche'
  const e = st.experiments.find((x) => `exp:${x.id}` === key)
  if (e) return fullName(e)
  try {
    const o = JSON.parse(theirs ?? '')
    return `${o.prefix}-${o.name}-V${o.version}`
  } catch {
    return key.slice(4)
  }
}

// ---------- Laden ----------

/** Text, wie er zuletzt gelesen/geschrieben wurde (= Stand auf der Platte aus unserer Sicht) */
const lastWritten = new Map<string, string>()
/** Schlüssel, die nicht geschrieben werden (Datei nicht lesbar – erst beiseitelegen) */
const blocked = new Set<string>()

export async function bootstrapDesktop(): Promise<void> {
  if (!desk) return
  const r = await desk.storage.load()
  if (!r.ok) throw new Error(r.error)
  const v = r.value
  lastWritten.clear()
  blocked.clear()
  const base = { dataDir: v.dataDir, device: v.device ?? '', conflicts: [], updated: [] }
  if (!v.dataDir) {
    setStatus({ ...base, needsFolder: true })
    installBackend({ save: scheduleSave }, emptyState())
    return
  }
  if (v.missing) {
    setStatus({ ...base, folderMissing: true })
    installBackend({ save: () => {} }, emptyState())
    return
  }
  const unreadable: DesktopStatus['unreadable'] = [...(v.unreadable ?? [])]
  const state = emptyState()
  if (v.settings != null) {
    let st: Settings | null = null
    try {
      st = parseSettings(v.settings)
    } catch {
      st = null
    }
    if (st) {
      state.settings = st
      lastWritten.set('settings', v.settings)
    } else {
      blocked.add('settings')
      unreadable.push({ file: 'einstellungen.json', error: 'nicht (vollständig) lesbar – vorerst Standardeinstellungen; die Datei wird nicht überschrieben', key: 'settings' })
    }
  }
  if (v.comparisons != null) {
    let c: Comparison[] | null = null
    try {
      c = parseComparisons(v.comparisons)
    } catch {
      c = null
    }
    if (c) {
      state.comparisons = c
      lastWritten.set('comparisons', v.comparisons)
    } else {
      blocked.add('comparisons')
      unreadable.push({ file: 'vergleiche.json', error: 'nicht (vollständig) lesbar – die Datei wird nicht überschrieben', key: 'comparisons' })
    }
  }
  for (const x of v.experiments ?? []) {
    const file = `Experimente/${x.folder}/experiment.json`
    try {
      const raw = JSON.parse(x.text)
      const chk = checkAnyExperiment(raw, state.settings)
      if (chk.exp) {
        state.experiments.push(chk.exp)
        lastWritten.set(`exp:${x.id}`, x.text)
      } else unreadable.push({ file, error: chk.errors.slice(0, 3).join('; ') + (chk.errors.length > 3 ? ` … (${chk.errors.length - 3} weitere)` : '') })
    } catch {
      unreadable.push({ file, error: 'nicht lesbar (beschädigt oder noch nicht fertig synchronisiert)' })
    }
  }
  setStatus({ ...base, needsFolder: false, folderMissing: false, unreadable, conflictCopies: v.conflicts ?? [] })
  installBackend({ save: scheduleSave }, migrate(state))
  void refreshSessions()
  desk.onFocus(() => void checkOutside())
  setInterval(() => void checkOutside(), 60_000)
}

async function refreshSessions() {
  const r = await desk!.storage.sessions()
  if (r.ok) setStatus({ others: r.value })
}

// ---------- Speichern ----------

let timer: ReturnType<typeof setTimeout> | null = null
let saving = false
let again = false

function scheduleSave() {
  if (timer) clearTimeout(timer)
  timer = setTimeout(() => void saveNow(), 400)
}

/** Geänderte Dateien schreiben. Gibt true zurück, wenn alles geschrieben ist. */
export async function saveNow(): Promise<boolean> {
  if (!desk || status.needsFolder || status.folderMissing) return false
  if (timer) clearTimeout(timer)
  timer = null
  if (saving) {
    again = true
    return false
  }
  if (checking) {
    // Änderungen von außen werden gerade übernommen → gleich danach speichern
    scheduleSave()
    return false
  }
  saving = true
  let err = ''
  try {
    const s = getState()
    const items: [string, string, string][] = [
      ['settings', serSettings(s.settings), ''],
      ['comparisons', serComparisons(s.comparisons), ''],
      ...s.experiments.map((e): [string, string, string] => [`exp:${e.id}`, serExp(e), fullName(e)]),
    ]
    const inConflict = new Set(status.conflicts.map((c) => c.key))
    for (const [key, text, name] of items) {
      if (blocked.has(key) || inConflict.has(key) || lastWritten.get(key) === text) continue
      const r = await desk.storage.write(key, text, name)
      if (!r.ok) {
        err = r.error
        continue
      }
      if ('conflict' in r.value) {
        addConflict(key, r.value.text)
        continue
      }
      lastWritten.set(key, text)
    }
    const ids = new Set(s.experiments.map((e) => `exp:${e.id}`))
    for (const key of [...lastWritten.keys()]) {
      if (!key.startsWith('exp:') || ids.has(key) || inConflict.has(key)) continue
      const r = await desk.storage.remove(key.slice(4))
      if (r.ok) lastWritten.delete(key)
      else err = r.error
    }
  } finally {
    saving = false
    setSaveError(err ? `Speichern im Datenordner fehlgeschlagen: ${err}` : '')
    if (again) {
      again = false
      void saveNow()
    }
  }
  return !err
}

function addConflict(key: string, theirs: string | null) {
  const rest = status.conflicts.filter((c) => c.key !== key)
  setStatus({ conflicts: [...rest, { key, label: labelOf(key, theirs), theirs }] })
}

// ---------- Änderungen vom anderen Gerät ----------

let checking = false
export async function checkOutside(): Promise<void> {
  if (!desk || checking || saving || !status.dataDir || status.needsFolder || status.folderMissing) return
  checking = true
  try {
    const r = await desk.storage.scan()
    if (!r.ok) return
    // ab hier ohne await bis zum Ersetzen: sonst ginge eine Eingabe, die währenddessen passiert, verloren
    let s = getState()
    const updated: string[] = []
    const accepts: { key: string; text: string | null; folder?: string }[] = []
    for (const ch of r.value.changes) {
      if (blocked.has(ch.key)) continue
      if (status.conflicts.some((c) => c.key === ch.key)) {
        addConflict(ch.key, ch.text)
        continue
      }
      const local = currentText(s, ch.key)
      const before = lastWritten.get(ch.key) ?? null
      if (local !== before) {
        // hier auch geändert (oder noch nicht gespeichert) → nicht still überschreiben
        addConflict(ch.key, ch.text)
        continue
      }
      const next = adopt(s, ch.key, ch.text)
      if (!next) continue // (noch) nicht lesbar – beim nächsten Mal
      s = next
      if (ch.text === null) lastWritten.delete(ch.key)
      else lastWritten.set(ch.key, currentText(s, ch.key) ?? ch.text)
      accepts.push(ch)
      updated.push(ch.text === null ? `${labelOf(ch.key, null)} (gelöscht)` : labelOf(ch.key, ch.text, s))
    }
    if (updated.length) replaceSilently(s)
    for (const a of accepts) await desk.storage.accept(a.key, a.text, a.folder)
    setStatus({ conflictCopies: r.value.conflicts, updated })
    await refreshSessions()
  } finally {
    checking = false
  }
}

/** Fremde Fassung in den Zustand übernehmen; null = nicht lesbar */
function adopt(s: AppState, key: string, text: string | null): AppState | null {
  try {
    if (key === 'settings') {
      if (text === null) return s
      const st = parseSettings(text)
      return st ? { ...s, settings: st } : null
    }
    if (key === 'comparisons') {
      if (text === null) return s
      const c = parseComparisons(text)
      return c ? { ...s, comparisons: c } : null
    }
    const id = key.slice(4)
    if (text === null) return { ...s, experiments: s.experiments.filter((e) => e.id !== id) }
    const e = parseExperiment(text, s.settings)
    if (!e || e.id !== id) return null
    const i = s.experiments.findIndex((x) => x.id === id)
    const experiments = [...s.experiments]
    if (i >= 0) experiments[i] = e
    else experiments.push(e)
    return { ...s, experiments }
  } catch {
    return null
  }
}

/** Konflikt lösen: 'theirs' = Fassung vom anderen Gerät übernehmen; 'mine' = eigene behalten (die andere bleibt als Kopie) */
export async function resolveConflict(key: string, choice: 'theirs' | 'mine'): Promise<string> {
  const c = status.conflicts.find((x) => x.key === key)
  if (!c || !desk) return ''
  let msg = ''
  if (choice === 'theirs') {
    if (!adopt(getState(), key, c.theirs)) return 'Die Fassung vom anderen Gerät ist nicht lesbar (vielleicht noch nicht fertig synchronisiert). Bitte gleich nochmal versuchen.'
    const r = await desk.storage.accept(key, c.theirs)
    if (!r.ok) return r.error
    // erst nach dem await auf den aktuellen Zustand anwenden (andere Eingaben in der Zwischenzeit bleiben erhalten)
    const s = adopt(getState(), key, c.theirs)!
    if (c.theirs === null) lastWritten.delete(key)
    else lastWritten.set(key, currentText(s, key) ?? c.theirs)
    replaceSilently(s)
  } else {
    if (c.theirs !== null) {
      const k = await desk.storage.keepCopy(key)
      if (!k.ok) return k.error
      if (k.value.file) msg = `Die Fassung vom anderen Gerät liegt als Kopie im Datenordner: ${k.value.file}`
    }
    const text = currentText(getState(), key)
    if (text === null) {
      const r = await desk.storage.remove(key.slice(4))
      if (!r.ok) return r.error
      lastWritten.delete(key)
    } else {
      const r = await desk.storage.write(key, text, labelOf(key), true)
      if (!r.ok) return r.error
      lastWritten.set(key, text)
    }
  }
  setStatus({ conflicts: status.conflicts.filter((x) => x.key !== key) })
  void saveNow()
  return msg
}

/** Nicht lesbare Datei umbenennen (bleibt erhalten), damit sie nicht mehr stört; Einstellungen/Vergleiche danach neu schreiben */
export async function setAsideUnreadable(): Promise<string> {
  if (!desk) return ''
  const done: string[] = []
  for (const u of status.unreadable) {
    if (u.file.includes(' / ')) continue
    const r = await desk.storage.setAside(u.file)
    if (!r.ok) return r.error
    if (u.key) blocked.delete(u.key)
    if (r.value.file) done.push(r.value.file)
  }
  setStatus({ unreadable: [] })
  void saveNow()
  return done.length ? `Beiseitegelegt (umbenannt, nichts gelöscht): ${done.join(', ')}` : ''
}

export async function chooseDataDir(): Promise<boolean> {
  if (!desk) return false
  await saveNow()
  const r = await desk.storage.choose()
  if (!r.ok || !r.value) return false
  location.reload()
  return true
}

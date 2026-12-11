// Speicherung der PhotoMol-Daten in einem Ordner (z. B. im Nextcloud-Ordner), sicher für zwei Geräte.
//
// Aufbau des Datenordners:
//   einstellungen.json              Einstellungen, Stoffbibliothek, Pipetten
//   vergleiche.json                 freie Vergleiche
//   Experimente/<Name>__<id>/experiment.json
//   Papierkorb/                     gelöschte Experimente (werden nur verschoben, nie gelöscht)
//   Sitzungen/<Gerät>.json          „PhotoMol ist auf Gerät X geöffnet“ (nur Hinweis, keine echte Sperre)
//
// Regeln für den Sync (Nextcloud, zwei Geräte):
//  – Ordnernamen ändern sich nie (auch nicht beim Umbenennen eines Experiments) – Umbenennen auf zwei Geräten erzeugt Konflikte.
//  – Es wird nur geschrieben, was sich geändert hat; jede Datei atomar (Hilfsdatei im selben Ordner, dann umbenennen).
//  – Vor dem Schreiben wird geprüft, ob die Datei seit dem letzten Lesen/Schreiben von außen geändert wurde
//    (anderes Gerät). Dann wird NICHT überschrieben, sondern die Oberfläche fragt nach.
//  – Konfliktkopien von Nextcloud („… (conflicted copy …)“) werden erkannt, gemeldet und nie als Experiment geladen.
//  – Nicht lesbare Dateien (beschädigt oder halb synchronisiert) werden nie überschrieben.
//  – Die Oberfläche nennt nur Schlüssel ('settings', 'comparisons', 'exp:<id>'), nie Pfade; alle Pfade entstehen hier.
import { app, dialog, ipcMain, shell, BrowserWindow } from 'electron'
import { execFileSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const CONFIG = () => path.join(app.getPath('userData'), 'config.json')
const SETTINGS = 'einstellungen.json'
const COMPARISONS = 'vergleiche.json'
const EXP_DIR = 'Experimente'
const EXP_FILE = 'experiment.json'
const TRASH = 'Papierkorb'
const SESSIONS = 'Sitzungen'
const MAX_FILE = 200 * 1024 * 1024
const HEARTBEAT_MS = 2 * 60 * 1000
const STALE_MS = 6 * 60 * 1000

/** Nextcloud/ownCloud-Konfliktkopien und andere Sync-Reste */
export const isConflictName = (n) => /\((conflicted copy|Konflikt|case clash)/i.test(n) || /conflict-\d{8}/i.test(n)
/** eigene Hilfsdateien beim atomaren Schreiben (Muster „~*.tmp“ steht in der Ausschlussliste des Nextcloud-Clients) */
const isTempName = (n) => /^~photomol-.*\.tmp$/.test(n)

// ---------- Einstellungen der App (nicht im Datenordner) ----------

function readConfig() {
  try {
    const c = JSON.parse(fs.readFileSync(CONFIG(), 'utf8'))
    return c && typeof c === 'object' ? c : {}
  } catch {
    return {}
  }
}
function writeConfig(c) {
  fs.mkdirSync(path.dirname(CONFIG()), { recursive: true })
  fs.writeFileSync(CONFIG(), JSON.stringify(c, null, 1))
}

/** Gerätename für die Sitzungsdatei: fester Computername (nicht der Netzwerkname, der sich im WLAN ändern kann) */
let deviceName = null
export const device = () => {
  if (deviceName) return deviceName
  let n = ''
  if (process.platform === 'win32') n = process.env.COMPUTERNAME ?? ''
  else if (process.platform === 'darwin') {
    try {
      n = execFileSync('scutil', ['--get', 'ComputerName'], { encoding: 'utf8', timeout: 2000 }).trim()
    } catch {
      n = ''
    }
  }
  if (!n) n = os.hostname().split('.')[0]
  return (deviceName = safeName(n || 'Geraet', 40))
}

/** Windows-taugliche Datei-/Ordnernamen: keine verbotenen Zeichen, keine Punkte/Leerzeichen am Ende, kurz */
export function safeName(s, max = 60) {
  let n = String(s ?? '')
    .normalize('NFC')
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max)
    .replace(/[. ]+$/, '')
  if (/^(con|prn|aux|nul|com\d|lpt\d)$/i.test(n)) n = '_' + n
  return n || '_'
}

// ---------- Zustand im Hauptprozess ----------

let root = null // Datenordner
/** Schlüssel → { file, hash } : was zuletzt gelesen/geschrieben wurde (Grundlage der Konfliktprüfung) */
const known = new Map()
/** exp-id → Ordnername */
const folders = new Map()

const sha = (buf) => crypto.createHash('sha256').update(buf).digest('hex')
const rel = (f) => path.relative(root, f)

/** Pfad im Datenordner; alles außerhalb wird abgelehnt */
function inside(...parts) {
  const p = path.resolve(root, ...parts)
  const r = path.relative(root, p)
  if (!r || r.startsWith('..') || path.isAbsolute(r)) throw new Error('Pfad außerhalb des Datenordners')
  return p
}

function fileOf(key) {
  if (key === 'settings') return inside(SETTINGS)
  if (key === 'comparisons') return inside(COMPARISONS)
  const m = /^exp:(.+)$/.exec(key)
  if (m && folders.has(m[1])) return inside(EXP_DIR, folders.get(m[1]), EXP_FILE)
  return null
}

function readIfExists(f) {
  try {
    const st = fs.statSync(f)
    if (!st.isFile()) return null
    if (st.size > MAX_FILE) throw new Error('Datei zu groß')
    return fs.readFileSync(f)
  } catch (e) {
    if (e.code === 'ENOENT') return null
    throw e
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

/** atomar schreiben; unter Windows halten Sync-Client oder Virenscanner Dateien kurz fest → mit Pausen wiederholen */
async function atomicWrite(f, buf) {
  fs.mkdirSync(path.dirname(f), { recursive: true })
  const tmp = path.join(path.dirname(f), `~photomol-${crypto.randomBytes(4).toString('hex')}.tmp`)
  try {
    fs.writeFileSync(tmp, buf)
  } catch (e) {
    throw new Error(`Datei konnte nicht gespeichert werden (${e.code ?? e.message}): Ist der Datenordner schreibgeschützt oder voll?`)
  }
  let last
  for (let i = 0; i < 8; i++) {
    try {
      fs.renameSync(tmp, f)
      return
    } catch (e) {
      last = e
      if (!['EPERM', 'EBUSY', 'EACCES', 'ENOTEMPTY'].includes(e.code)) break
      await sleep(100 * 2 ** i) // bis gut 25 s insgesamt
    }
  }
  fs.rmSync(tmp, { force: true })
  throw new Error(`Datei konnte nicht gespeichert werden (${last?.code ?? last?.message}). Ist sie in einem anderen Programm geöffnet?`)
}

async function moveWithRetry(from, to) {
  let last
  for (let i = 0; i < 8; i++) {
    try {
      fs.renameSync(from, to)
      return
    } catch (e) {
      last = e
      if (!['EPERM', 'EBUSY', 'EACCES'].includes(e.code)) break
      await sleep(100 * 2 ** i)
    }
  }
  throw new Error(`Verschieben nicht möglich (${last?.code ?? last?.message}). Ist eine Datei darin geöffnet?`)
}

// ---------- Laden ----------

/** Alles lesen. Liefert Rohtexte; geprüft wird in der Oberfläche (dieselbe Prüfung wie beim Import). */
export function loadAll() {
  if (!root) return { dataDir: null }
  if (!fs.existsSync(root)) return { dataDir: root, missing: true }
  known.clear()
  folders.clear()
  const conflicts = []
  const unreadable = []
  const read = (key, f) => {
    try {
      const b = readIfExists(f)
      if (b === null) return null
      known.set(key, { file: f, hash: sha(b) })
      return b.toString('utf8')
    } catch (e) {
      unreadable.push({ file: rel(f), error: e.message })
      return null
    }
  }
  const settings = read('settings', inside(SETTINGS))
  const comparisons = read('comparisons', inside(COMPARISONS))
  for (const n of safeList(root)) if (isConflictName(n)) conflicts.push(n)
  const experiments = []
  const expRoot = path.join(root, EXP_DIR)
  for (const d of safeList(expRoot)) {
    const dir = path.join(expRoot, d)
    if (!isDir(dir)) continue
    if (isConflictName(d)) {
      conflicts.push(`${EXP_DIR}/${d}`)
      continue
    }
    for (const n of safeList(dir)) if (isConflictName(n)) conflicts.push(`${EXP_DIR}/${d}/${n}`)
    const f = path.join(dir, EXP_FILE)
    let text
    try {
      const b = readIfExists(f)
      if (b === null) continue
      text = b.toString('utf8')
      const id = idOf(text)
      if (!id) {
        unreadable.push({ file: rel(f), error: 'nicht lesbar (beschädigt oder noch nicht fertig synchronisiert)' })
        continue
      }
      if (folders.has(id)) {
        conflicts.push(`${EXP_DIR}/${d} (gleiches Experiment wie ${EXP_DIR}/${folders.get(id)})`)
        continue
      }
      folders.set(id, d)
      known.set(`exp:${id}`, { file: f, hash: sha(b) })
      experiments.push({ id, folder: d, text })
    } catch (e) {
      unreadable.push({ file: rel(f), error: e.message })
    }
  }
  return { dataDir: root, settings, comparisons, experiments, conflicts, unreadable, device: device() }
}

function idOf(text) {
  try {
    const o = JSON.parse(text)
    return o && typeof o.id === 'string' && o.id ? o.id : null
  } catch {
    return null
  }
}
function safeList(d) {
  try {
    return fs.readdirSync(d).filter((n) => !isTempName(n))
  } catch {
    return []
  }
}
function isDir(p) {
  try {
    return fs.statSync(p).isDirectory()
  } catch {
    return false
  }
}

// ---------- Schreiben ----------

/**
 * Eine Datei schreiben. name: lesbarer Name (nur für neue Experimente: Ordnername).
 * force: auch schreiben, wenn sie von außen geändert wurde (nach Rückfrage in der Oberfläche).
 * Ergebnis: { ok: true } | { conflict: true, text } (Datei wurde von außen geändert / gelöscht)
 */
export async function writeKey(key, text, name, force = false) {
  if (!root) throw new Error('Kein Datenordner gewählt')
  if (typeof text !== 'string' || text.length > MAX_FILE) throw new Error('Ungültige Daten')
  let f = fileOf(key)
  const m = /^exp:(.+)$/.exec(key)
  if (!f && m) {
    // neues Experiment: Ordner aus Name + id (bleibt für immer gleich)
    const id = m[1]
    if (typeof id !== 'string' || id.length > 100) throw new Error('Ungültige Kennung')
    const expRoot = inside(EXP_DIR)
    fs.mkdirSync(expRoot, { recursive: true })
    // Windows/Nextcloud unterscheiden Groß-/Kleinschreibung nicht zuverlässig → ohne Beachtung vergleichen
    const taken = new Set(safeList(expRoot).map((x) => x.toLowerCase()))
    const base = `${safeName(name || 'Experiment', 60)}__${safeName(id, 30)}`
    let d = base
    for (let k = 2; taken.has(d.toLowerCase()); k++) d = `${base}-${k}`
    folders.set(id, d)
    f = fileOf(key)
  }
  if (!f) throw new Error('Unbekannter Speicherplatz')
  const k = known.get(key)
  const now = readIfExists(f)
  if (!force) {
    if (k && (now === null || sha(now) !== k.hash)) return { conflict: true, text: now === null ? null : now.toString('utf8') }
    if (!k && now !== null) return { conflict: true, text: now.toString('utf8') }
  }
  const buf = Buffer.from(text, 'utf8')
  await atomicWrite(f, buf)
  known.set(key, { file: f, hash: sha(buf) })
  return { ok: true }
}

/** Experiment löschen = Ordner in den Papierkorb verschieben (bleibt erhalten) */
export async function removeExperiment(id) {
  const d = folders.get(id)
  if (!d) return { ok: true }
  const from = inside(EXP_DIR, d)
  const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')
  const to = inside(TRASH, `${d}__geloescht-${stamp}`)
  fs.mkdirSync(path.dirname(to), { recursive: true })
  if (fs.existsSync(from)) await moveWithRetry(from, to)
  folders.delete(id)
  known.delete(`exp:${id}`)
  return { ok: true }
}

/**
 * Änderungen von außen (anderes Gerät über Nextcloud) suchen: geänderte, neue und verschwundene Dateien.
 * Ergebnis: [{ key, text|null }] – text null = Datei ist verschwunden.
 */
export function scanChanges() {
  if (!root || !fs.existsSync(root)) return { changes: [], conflicts: [] }
  const changes = []
  for (const [key, k] of known) {
    try {
      const b = readIfExists(k.file)
      if (b === null) changes.push({ key, text: null })
      else if (sha(b) !== k.hash) {
        const text = b.toString('utf8')
        if (key.startsWith('exp:') && !idOf(text)) continue // halb synchronisiert – später nochmal
        changes.push({ key, text })
      }
    } catch {
      /* gerade gesperrt – beim nächsten Mal */
    }
  }
  // neue Dateien/Ordner (vom anderen Gerät angelegt)
  for (const [key, name] of [
    ['settings', SETTINGS],
    ['comparisons', COMPARISONS],
  ]) {
    if (!known.has(key)) {
      const b = readIfExists(path.join(root, name))
      if (b) changes.push({ key, text: b.toString('utf8') })
    }
  }
  const conflicts = safeList(root).filter(isConflictName)
  const expRoot = path.join(root, EXP_DIR)
  const knownFolders = new Set(folders.values())
  for (const d of safeList(expRoot)) {
    if (isConflictName(d)) {
      conflicts.push(`${EXP_DIR}/${d}`)
      continue
    }
    for (const n of safeList(path.join(expRoot, d))) if (isConflictName(n)) conflicts.push(`${EXP_DIR}/${d}/${n}`)
    if (knownFolders.has(d)) continue
    try {
      const b = readIfExists(path.join(expRoot, d, EXP_FILE))
      if (!b) continue
      const text = b.toString('utf8')
      const id = idOf(text)
      if (!id || folders.has(id)) continue
      changes.push({ key: `exp:${id}`, text, folder: d })
    } catch {
      /* später */
    }
  }
  return { changes, conflicts }
}

/** Nach dem Übernehmen einer Änderung von außen: als bekannt markieren */
export function acceptExternal(key, text, folder) {
  const m = /^exp:(.+)$/.exec(key)
  if (m && folder && !folders.has(m[1])) folders.set(m[1], folder)
  const f = fileOf(key)
  if (!f) return
  if (text === null) {
    known.delete(key)
    if (m) folders.delete(m[1])
  } else known.set(key, { file: f, hash: sha(Buffer.from(text, 'utf8')) })
}

/** Nicht lesbare Datei beiseitelegen (umbenennen), damit sie erhalten bleibt und nicht mehr stört */
export async function setAside(relFile) {
  const f = inside(relFile)
  if (!fs.existsSync(f)) return { ok: true }
  const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')
  const to = f.replace(/\.json$/i, '') + `.beschaedigt-${stamp}.json`
  await moveWithRetry(f, to)
  for (const [k, v] of known) if (v.file === f) known.delete(k)
  return { ok: true, file: rel(to) }
}

/** Vor dem Überschreiben bei einem Konflikt: die Fassung vom anderen Gerät als Kopie daneben legen */
export function keepCopy(key) {
  const f = fileOf(key)
  if (!f || !fs.existsSync(f)) return { ok: true, file: null }
  const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')
  const to = f.replace(/\.json$/i, '') + `.anderes-Geraet-${stamp}.json`
  fs.copyFileSync(f, to)
  return { ok: true, file: rel(to) }
}

// ---------- „Auf anderem Gerät geöffnet“ ----------

let beat = null
function heartbeat() {
  if (!root || !fs.existsSync(root)) return
  try {
    const f = inside(SESSIONS, `${device()}.json`)
    fs.mkdirSync(path.dirname(f), { recursive: true })
    fs.writeFileSync(f, JSON.stringify({ device: device(), since: Date.now(), pid: process.pid }))
  } catch {
    /* nur ein Hinweis */
  }
}
export function otherSessions() {
  if (!root) return []
  const out = []
  for (const n of safeList(path.join(root, SESSIONS))) {
    if (!n.endsWith('.json') || isConflictName(n) || n === `${device()}.json`) continue
    try {
      const f = path.join(root, SESSIONS, n)
      const age = Date.now() - fs.statSync(f).mtimeMs
      if (age < STALE_MS) out.push({ device: n.replace(/\.json$/, ''), minutesAgo: Math.round(age / 60000) })
    } catch {
      /* egal */
    }
  }
  return out
}
function endSession() {
  if (!root) return
  try {
    fs.rmSync(inside(SESSIONS, `${device()}.json`), { force: true })
  } catch {
    /* egal */
  }
}

// ---------- Datenordner wählen ----------

function setRoot(dir) {
  root = dir ? path.resolve(dir) : null
  known.clear()
  folders.clear()
  if (beat) clearInterval(beat)
  beat = null
  if (root) {
    heartbeat()
    beat = setInterval(heartbeat, HEARTBEAT_MS)
  }
}

async function chooseDir(win) {
  const r = await dialog.showOpenDialog(win, {
    title: 'Datenordner für PhotoMol wählen',
    buttonLabel: 'Diesen Ordner verwenden',
    message: 'Ordner wählen oder neu anlegen, z. B. „PhotoMol-Daten“ im Nextcloud-Ordner',
    properties: ['openDirectory', 'createDirectory', 'promptToCreate'],
  })
  if (r.canceled || !r.filePaths[0]) return null
  const dir = r.filePaths[0]
  fs.mkdirSync(dir, { recursive: true })
  // Ordner mit fremden Dateien (z. B. der ganze Nextcloud-Ordner) → nachfragen
  const entries = safeList(dir).filter((n) => !n.startsWith('.') && ![SETTINGS, COMPARISONS, EXP_DIR, TRASH, SESSIONS, 'desktop.ini'].includes(n))
  if (entries.length) {
    const ok = await dialog.showMessageBox(win, {
      type: 'warning',
      buttons: ['Trotzdem verwenden', 'Anderen Ordner wählen'],
      defaultId: 1,
      cancelId: 1,
      noLink: true,
      title: 'PhotoMol',
      message: 'Dieser Ordner enthält schon andere Dateien.',
      detail: `${entries.slice(0, 6).join(', ')}${entries.length > 6 ? ' …' : ''}\n\nEmpfehlung: einen eigenen, leeren Ordner nur für PhotoMol anlegen (z. B. „PhotoMol-Daten“ im Nextcloud-Ordner). PhotoMol legt darin einstellungen.json, vergleiche.json und den Ordner „Experimente“ an.`,
    })
    if (ok.response !== 0) return chooseDir(win)
  }
  endSession()
  writeConfig({ ...readConfig(), dataDir: dir })
  setRoot(dir)
  return dir
}

export function setupStorage() {
  if (process.env.PHOTOMOL_DATADIR) setRoot(process.env.PHOTOMOL_DATADIR)
  else setRoot(readConfig().dataDir ?? null)
  app.on('will-quit', endSession)

  const wrap = (f) => async (e, ...args) => {
    try {
      return { ok: true, value: await f(BrowserWindow.fromWebContents(e.sender), ...args) }
    } catch (err) {
      return { ok: false, error: err?.message ?? String(err) }
    }
  }
  ipcMain.handle('photomol:storage-load', wrap(() => loadAll()))
  ipcMain.handle('photomol:storage-choose', wrap((win) => chooseDir(win)))
  ipcMain.handle('photomol:storage-write', wrap((_w, key, text, name, force) => writeKey(String(key), text, typeof name === 'string' ? name : '', force === true)))
  ipcMain.handle('photomol:storage-remove', wrap((_w, id) => removeExperiment(String(id))))
  ipcMain.handle('photomol:storage-scan', wrap(() => scanChanges()))
  ipcMain.handle('photomol:storage-accept', wrap((_w, key, text, folder) => acceptExternal(String(key), typeof text === 'string' ? text : null, typeof folder === 'string' ? folder : undefined)))
  ipcMain.handle('photomol:storage-set-aside', wrap((_w, f) => setAside(String(f))))
  ipcMain.handle('photomol:storage-keep-copy', wrap((_w, key) => keepCopy(String(key))))
  ipcMain.handle('photomol:storage-sessions', wrap(() => otherSessions()))
  ipcMain.handle(
    'photomol:storage-open',
    wrap(async () => {
      if (root) await shell.openPath(root)
      return true
    }),
  )
}

/** Für die Tests */
export const __test = { keepCopy, setRoot, loadAll, writeKey, removeExperiment, scanChanges, acceptExternal, setAside, otherSessions, safeName, isConflictName, heartbeat }

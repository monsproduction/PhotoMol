// Updates: einmal am Tag still bei GitHub (Releases von monsproduction/PhotoMol) nachsehen, ob es eine neuere
// Version gibt. Wenn ja, wird sie im Hintergrund geladen und beim Beenden installiert (oder sofort per „Jetzt neu
// starten“ – die Oberfläche speichert vorher). Gesendet wird dabei nur die Abfrage selbst, keine Daten.
// Zustand (an/aus, letzte Prüfung) liegt bei den App-Daten dieses Rechners, nicht im (geteilten) Datenordner.
import { app, ipcMain } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import updaterPkg from 'electron-updater'

const DAY = 24 * 60 * 60 * 1000
const HOUR = 60 * 60 * 1000
// nur für Tests: nachgebauter Update-Server (http://127.0.0.1:…), nie GitHub
const testUrl = process.env.PHOTOMOL_UPDATE_TEST_URL || ''
// Windows-Installer (NSIS) kann sich selbst ersetzen; die Mac-Version ist nicht signiert → dort keine Updates
const supported = (app.isPackaged && process.platform === 'win32') || !!testUrl

let win = null
let au = null
let checking = false
let available = null // Version, die gerade geladen wird
let downloaded = null // Version, die beim Beenden installiert wird
let progress = null // Prozent
let lastError = ''
let timer = null

const file = () => path.join(app.getPath('userData'), 'updates.json')
function readPrefs() {
  try {
    const p = JSON.parse(fs.readFileSync(file(), 'utf8'))
    return { enabled: p.enabled !== false, lastCheck: typeof p.lastCheck === 'number' ? p.lastCheck : 0 }
  } catch {
    return { enabled: true, lastCheck: 0 }
  }
}
function writePrefs(p) {
  try {
    fs.mkdirSync(path.dirname(file()), { recursive: true })
    fs.writeFileSync(file(), JSON.stringify(p, null, 1))
  } catch (e) {
    console.warn('updates.json:', e)
  }
}
let prefs = { enabled: true, lastCheck: 0 }

function state() {
  return { supported, enabled: prefs.enabled, version: app.getVersion(), lastCheck: prefs.lastCheck || null, checking, available, downloaded, progress, error: lastError }
}
function send() {
  if (win && !win.isDestroyed()) win.webContents.send('photomol:update', state())
}

function updater() {
  if (au) return au
  au = updaterPkg.autoUpdater
  au.autoDownload = true
  au.autoInstallOnAppQuit = !testUrl
  // alle bisherigen Releases sind als „Vorabversion“ markiert – ohne das würde nie ein Update gefunden
  au.allowPrerelease = true
  au.allowDowngrade = false
  au.logger = null
  if (testUrl) {
    au.forceDevUpdateConfig = true
    au.setFeedURL({ provider: 'generic', url: testUrl })
  }
  au.on('update-available', (i) => {
    available = i.version
    progress = 0
    send()
  })
  au.on('update-not-available', () => {
    available = null
    send()
  })
  au.on('download-progress', (p) => {
    progress = Math.round(p.percent)
    send()
  })
  au.on('update-downloaded', (i) => {
    downloaded = i.version
    available = null
    progress = null
    send()
  })
  au.on('error', (e) => {
    lastError = shortError(e)
    progress = null
    send()
  })
  return au
}

function shortError(e) {
  const m = String(e?.message ?? e)
  if (/ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ETIMEDOUT|ECONNRESET|net::ERR_/i.test(m)) return 'Keine Verbindung zum Update-Server (offline?).'
  return m.split('\n')[0].slice(0, 200)
}

/** prüft (und lädt ggf. herunter); Fehler bleiben still und erscheinen nur in den Einstellungen */
async function check() {
  if (!supported || checking || downloaded) return state()
  checking = true
  lastError = ''
  send()
  try {
    await updater().checkForUpdates()
    prefs = { ...prefs, lastCheck: Date.now() }
    writePrefs(prefs)
  } catch (e) {
    lastError = shortError(e)
  } finally {
    checking = false
    send()
  }
  return state()
}

/** fällig = eingeschaltet und letzte erfolgreiche Prüfung älter als ein Tag (fehlgeschlagene → nächste Stunde erneut) */
function checkIfDue() {
  if (prefs.enabled && Date.now() - prefs.lastCheck >= DAY) void check()
}

export function setupUpdater(getWin) {
  prefs = readPrefs()
  ipcMain.handle('photomol:update-state', () => {
    win = getWin()
    return state()
  })
  ipcMain.handle('photomol:update-check', () => check())
  ipcMain.handle('photomol:update-enable', (_e, on) => {
    prefs = { ...prefs, enabled: !!on }
    writePrefs(prefs)
    if (on) checkIfDue()
    send()
    return state()
  })
  ipcMain.handle('photomol:update-install', () => {
    if (!downloaded) return false
    // still installieren und danach wieder starten; die Oberfläche hat vorher gespeichert
    setImmediate(() => updater().quitAndInstall(true, true))
    return true
  })
  if (!supported) return
  win = getWin()
  // kurz nach dem Start (App soll erst in Ruhe laden), danach stündlich nachsehen, ob die Tagesprüfung fällig ist –
  // Laborrechner laufen oft tagelang durch
  const first = Number(process.env.PHOTOMOL_UPDATE_FIRST_MS) || 15000
  setTimeout(checkIfDue, first)
  timer = setInterval(checkIfDue, HOUR)
  timer.unref?.()
}

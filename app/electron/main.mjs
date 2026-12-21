// PhotoMol als Desktop-App (Electron). Die Oberfläche ist dieselbe wie im Browser (dist/), gespeichert wird aber
// in einem Datenordner (electron/storage.mjs) statt im Browser-Speicher, Chemotion ist angebunden (electron/chemotion.mjs),
// und einmal am Tag wird nach Updates gesucht (electron/updater.mjs).
import { app, BrowserWindow, Menu, shell } from 'electron'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { setupChemotion } from './chemotion.mjs'
import { setupStorage } from './storage.mjs'
import { setupUpdater } from './updater.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
if (process.env.PHOTOMOL_USERDATA) app.setPath('userData', path.resolve(process.env.PHOTOMOL_USERDATA))
// Tests dürfen eine zweite Instanz starten (zwei „Geräte“ auf einem Rechner)
if (!process.env.PHOTOMOL_MULTI && !app.requestSingleInstanceLock()) app.quit()

let win = null

function createWindow() {
  win = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 900,
    minHeight: 600,
    title: 'PhotoMol',
    backgroundColor: '#ffffff',
    show: false,
    webPreferences: {
      preload: path.join(here, 'preload.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      spellcheck: false,
    },
  })
  win.once('ready-to-show', () => win.show())
  win.on('focus', () => win.webContents.send('photomol:focus'))
  // keine fremden Seiten im App-Fenster; Links (https) im Browser öffnen
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//.test(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })
  win.webContents.on('will-navigate', (e, url) => {
    // Neu laden der App selbst erlauben (z. B. nach der Ordnerwahl); alles andere sperren – auch hineingezogene
    // Dateien, die sonst die App ersetzen würden. Seitenwechsel innerhalb der App laufen über #.
    const page = (u) => String(u).split('#')[0]
    if (page(url) === page(win.webContents.getURL())) return
    e.preventDefault()
  })
  const dev = process.env.PHOTOMOL_DEV_URL
  if (dev && !app.isPackaged) void win.loadURL(dev)
  else void win.loadFile(path.join(here, '..', 'dist', 'index.html'))
}

function menu() {
  const isMac = process.platform === 'darwin'
  const t = [
    ...(isMac ? [{ label: 'PhotoMol', submenu: [{ role: 'about', label: 'Über PhotoMol' }, { type: 'separator' }, { role: 'quit', label: 'PhotoMol beenden' }] }] : []),
    {
      label: 'Datei',
      submenu: [
        { label: 'Datenordner öffnen', click: () => win?.webContents.executeJavaScript('window.photomol.storage.open()') },
        { label: 'Neu laden (Daten neu einlesen)', accelerator: 'F5', click: () => win?.webContents.reload() },
        ...(isMac ? [] : [{ type: 'separator' }, { role: 'quit', label: 'Beenden' }]),
      ],
    },
    {
      label: 'Bearbeiten',
      submenu: [
        { role: 'undo', label: 'Rückgängig' },
        { role: 'redo', label: 'Wiederholen' },
        { type: 'separator' },
        { role: 'cut', label: 'Ausschneiden' },
        { role: 'copy', label: 'Kopieren' },
        { role: 'paste', label: 'Einfügen' },
        { role: 'selectAll', label: 'Alles auswählen' },
      ],
    },
    {
      label: 'Ansicht',
      submenu: [
        { role: 'zoomIn', label: 'Vergrößern' },
        { role: 'zoomOut', label: 'Verkleinern' },
        { role: 'resetZoom', label: 'Originalgröße' },
        { type: 'separator' },
        { role: 'togglefullscreen', label: 'Vollbild' },
        { role: 'toggleDevTools', label: 'Entwicklerwerkzeuge' },
      ],
    },
    { label: 'Fenster', submenu: [{ role: 'minimize', label: 'Minimieren' }, { role: 'close', label: 'Schließen' }] },
  ]
  Menu.setApplicationMenu(Menu.buildFromTemplate(t))
}

app.on('second-instance', () => {
  if (win) {
    if (win.isMinimized()) win.restore()
    win.focus()
  }
})

app.whenReady().then(() => {
  setupStorage()
  setupChemotion()
  menu()
  createWindow()
  setupUpdater(() => win)
})
app.on('window-all-closed', () => app.quit())

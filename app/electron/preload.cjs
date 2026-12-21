// Schmale Brücke zwischen Oberfläche und Hauptprozess: nur diese Funktionen sind in der Oberfläche als
// window.photomol sichtbar (kein Node, kein Dateisystem direkt; Pfade entstehen nur im Hauptprozess).
const { contextBridge, ipcRenderer } = require('electron')

const call = (ch, ...args) => ipcRenderer.invoke(ch, ...args)

contextBridge.exposeInMainWorld('photomol', {
  isDesktop: true,
  platform: process.platform,
  storage: {
    load: () => call('photomol:storage-load'),
    choose: () => call('photomol:storage-choose'),
    write: (key, text, name, force) => call('photomol:storage-write', key, text, name, !!force),
    remove: (id) => call('photomol:storage-remove', id),
    scan: () => call('photomol:storage-scan'),
    accept: (key, text, folder) => call('photomol:storage-accept', key, text, folder),
    setAside: (file) => call('photomol:storage-set-aside', file),
    keepCopy: (key) => call('photomol:storage-keep-copy', key),
    sessions: () => call('photomol:storage-sessions'),
    open: () => call('photomol:storage-open'),
  },
  // Chemotion ELN: nur diese Funktionen, der Zugangs-Token bleibt im Hauptprozess (electron/chemotion.mjs)
  chemotion: {
    state: () => call('photomol:chemotion-state'),
    login: (server, user, password, remember) => call('photomol:chemotion-login', server, user, password, !!remember),
    logout: () => call('photomol:chemotion-logout'),
    collections: () => call('photomol:chemotion-collections'),
    sendPlan: (payload) => call('photomol:chemotion-send-plan', payload),
    open: (url) => call('photomol:chemotion-open', url),
  },
  // Updates (electron/updater.mjs): Zustand, jetzt prüfen, an/aus, installieren
  updater: {
    state: () => call('photomol:update-state'),
    check: () => call('photomol:update-check'),
    setEnabled: (on) => call('photomol:update-enable', !!on),
    install: () => call('photomol:update-install'),
    onChange: (cb) => {
      const h = (_e, st) => cb(st)
      ipcRenderer.on('photomol:update', h)
      return () => ipcRenderer.removeListener('photomol:update', h)
    },
  },
  onFocus: (cb) => {
    const h = () => cb()
    ipcRenderer.on('photomol:focus', h)
    return () => ipcRenderer.removeListener('photomol:focus', h)
  },
})

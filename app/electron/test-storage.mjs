// Prüfreihe für die Ordner-Speicherung (electron/storage.mjs): zwei „Geräte“ auf demselben (synchronisierten) Ordner.
//   npx electron electron/test-storage.mjs
// Arbeitet nur in einem Temp-Ordner.
import { app } from 'electron'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'photomol-storage-'))
app.setPath('userData', path.join(tmp, 'userdata'))
const { __test: S } = await import('./storage.mjs')

const fails = []
const ok = (name, cond, info) => {
  console.log(`${cond ? 'ok  ' : 'FEHLER'} ${name}${!cond && info !== undefined ? ' – ' + JSON.stringify(info).slice(0, 300) : ''}`)
  if (!cond) fails.push(name)
}
const root = path.join(tmp, 'Nextcloud', 'PhotoMol-Daten')
fs.mkdirSync(root, { recursive: true })
const exp = (id, name, extra = {}) => JSON.stringify({ id, prefix: 'AT', name, version: 1, ...extra })

// --- Namen ---
ok('Windows-Namen: verbotene Zeichen', S.safeName('AT-3Cz+/MeBi:Py*Rh?. ') === 'AT-3Cz+_MeBi_Py_Rh_')
ok('Windows-Namen: reservierte Namen', S.safeName('CON') === '_CON')
ok('Konfliktkopie erkannt', S.isConflictName('experiment (conflicted copy 2026-12-11 101010).json') && !S.isConflictName('experiment.json'))

// --- Gerät A legt an ---
S.setRoot(root)
let r = S.loadAll()
ok('leerer Ordner lädt', r.dataDir === root && r.experiments.length === 0 && r.settings === null)
await S.writeKey('settings', '{"settings":{}}', '')
await S.writeKey('exp:abc123', exp('abc123', '3Cz+/MeBiPyRh'), 'AT-3Cz+/MeBiPyRh-V1')
const dirs = fs.readdirSync(path.join(root, 'Experimente'))
ok('Experiment-Ordner mit sicherem Namen', dirs.length === 1 && dirs[0] === 'AT-3Cz+_MeBiPyRh-V1__abc123', dirs)
ok('keine Hilfsdateien übrig', !fs.readdirSync(path.join(root, 'Experimente', dirs[0])).some((n) => n.includes('~photomol')))

// --- Umbenennen ändert den Ordner nicht ---
await S.writeKey('exp:abc123', exp('abc123', 'NeuerName'), 'AT-NeuerName-V1')
ok('Umbenennen: Ordner bleibt', fs.readdirSync(path.join(root, 'Experimente')).join() === dirs[0])

// --- Gerät B (anderer Speicherstand = neues Modul-Abbild simulieren über loadAll) ---
const fileA = path.join(root, 'Experimente', dirs[0], 'experiment.json')
// Änderung „vom anderen Gerät“: Datei direkt ändern
fs.writeFileSync(fileA, exp('abc123', 'VonGeraetB'))
let sc = S.scanChanges()
ok('Änderung von außen erkannt', sc.changes.length === 1 && sc.changes[0].key === 'exp:abc123' && JSON.parse(sc.changes[0].text).name === 'VonGeraetB', sc)
let w = await S.writeKey('exp:abc123', exp('abc123', 'LokaleAenderung'), '')
ok('Schreiben über fremde Änderung wird verweigert', w.conflict === true && JSON.parse(w.text).name === 'VonGeraetB', w)
ok('… und die Datei bleibt unverändert', JSON.parse(fs.readFileSync(fileA, 'utf8')).name === 'VonGeraetB')
S.acceptExternal('exp:abc123', fs.readFileSync(fileA, 'utf8'))
ok('nach Übernahme keine Änderung mehr gemeldet', S.scanChanges().changes.length === 0)
w = await S.writeKey('exp:abc123', exp('abc123', 'Danach'), '')
ok('danach normales Schreiben', w.ok === true)

// --- Konflikt lösen mit „meine Fassung“: Kopie der anderen bleibt ---
fs.writeFileSync(fileA, exp('abc123', 'NochmalB'))
const kc = S.keepCopy('exp:abc123')
w = await S.writeKey('exp:abc123', exp('abc123', 'Meins'), '', true)
const copies = fs.readdirSync(path.dirname(fileA)).filter((n) => n.includes('anderes-Geraet'))
ok('Kopie der anderen Fassung angelegt', kc.file && copies.length === 1 && JSON.parse(fs.readFileSync(path.join(path.dirname(fileA), copies[0]), 'utf8')).name === 'NochmalB', copies)
ok('eigene Fassung geschrieben', JSON.parse(fs.readFileSync(fileA, 'utf8')).name === 'Meins')

// --- neues Experiment vom anderen Gerät ---
const dirB = path.join(root, 'Experimente', 'AT-Neu-V1__xyz')
fs.mkdirSync(dirB)
fs.writeFileSync(path.join(dirB, 'experiment.json'), exp('xyz', 'Neu'))
sc = S.scanChanges()
ok('neues Experiment vom anderen Gerät gefunden', sc.changes.some((c) => c.key === 'exp:xyz' && c.folder === 'AT-Neu-V1__xyz'), sc)
S.acceptExternal('exp:xyz', fs.readFileSync(path.join(dirB, 'experiment.json'), 'utf8'), 'AT-Neu-V1__xyz')
w = await S.writeKey('exp:xyz', exp('xyz', 'Neu2'), '')
ok('… und landet beim Schreiben im selben Ordner', w.ok && JSON.parse(fs.readFileSync(path.join(dirB, 'experiment.json'), 'utf8')).name === 'Neu2')

// --- halb synchronisiert / beschädigt ---
const dirC = path.join(root, 'Experimente', 'Kaputt__k1')
fs.mkdirSync(dirC)
fs.writeFileSync(path.join(dirC, 'experiment.json'), '{"id": "k1", "name": "abgeschnit')
r = S.loadAll()
ok('beschädigte Datei gemeldet, nicht geladen', r.unreadable.some((u) => u.file.includes('Kaputt__k1')) && !r.experiments.some((e) => e.id === 'k1'), r.unreadable)
ok('andere Experimente trotzdem geladen', r.experiments.length === 2)
const aside = await S.setAside('Experimente/Kaputt__k1/experiment.json')
ok('beiseitelegen = umbenennen, nichts gelöscht', /beschaedigt/.test(aside.file) && fs.readFileSync(path.join(root, aside.file), 'utf8').includes('abgeschnit'))

// --- Konfliktkopien von Nextcloud ---
fs.writeFileSync(path.join(path.dirname(fileA), 'experiment (conflicted copy 2026-12-11 120000).json'), exp('abc123', 'Kopie'))
fs.writeFileSync(path.join(root, 'einstellungen (conflicted copy 2026-12-11 120000).json'), '{}')
r = S.loadAll()
ok('Konfliktkopien gemeldet', r.conflicts.length === 2, r.conflicts)
ok('Konfliktkopie nicht als Experiment geladen', r.experiments.filter((e) => e.id === 'abc123').length === 1)
// derselbe Ordner zweimal (z. B. Kopie des Ordners)
fs.cpSync(path.dirname(fileA), path.join(root, 'Experimente', 'Doppelt'), { recursive: true })
r = S.loadAll()
ok('doppeltes Experiment (gleiche id) gemeldet, nur einmal geladen', r.experiments.filter((e) => e.id === 'abc123').length === 1 && r.conflicts.some((c) => c.includes('Doppelt')), r.conflicts)
fs.rmSync(path.join(root, 'Experimente', 'Doppelt'), { recursive: true })

// --- Löschen → Papierkorb ---
S.loadAll()
await S.removeExperiment('xyz')
ok('Löschen verschiebt in den Papierkorb', !fs.existsSync(dirB) && fs.readdirSync(path.join(root, 'Papierkorb')).some((n) => n.startsWith('AT-Neu-V1__xyz__geloescht')))

// --- von außen gelöscht ---
S.loadAll()
fs.rmSync(path.join(root, 'einstellungen.json'))
sc = S.scanChanges()
ok('von außen gelöschte Datei erkannt', sc.changes.some((c) => c.key === 'settings' && c.text === null), sc.changes)

// --- Sitzungen (anderes Gerät) ---
S.heartbeat()
fs.writeFileSync(path.join(root, 'Sitzungen', 'Laborrechner.json'), '{}')
const old = path.join(root, 'Sitzungen', 'Alt.json')
fs.writeFileSync(old, '{}')
const t = (Date.now() - 60 * 60 * 1000) / 1000
fs.utimesSync(old, t, t)
const others = S.otherSessions()
ok('anderes Gerät erkannt, alte Sitzung ignoriert, eigenes Gerät nicht gemeldet', others.length === 1 && others[0].device === 'Laborrechner', others)

// --- Pfade außerhalb ---
let threw = false
try {
  await S.setAside('../../etwas.json')
} catch {
  threw = true
}
ok('Pfade außerhalb des Datenordners abgelehnt', threw)

// --- Datei gesperrt (Windows: Sync-Client/Virenscanner) – Wiederholung ---
// unter macOS nicht nachstellbar; hier nur: Schreiben in schreibgeschützten Ordner meldet verständlichen Fehler
const ro = path.join(root, 'Experimente', dirs[0])
fs.chmodSync(ro, 0o500)
let msg = ''
try {
  await S.writeKey('exp:abc123', exp('abc123', 'X'), '', true)
} catch (e) {
  msg = e.message
}
fs.chmodSync(ro, 0o700)
ok('Schreibfehler mit verständlicher Meldung', /konnte nicht gespeichert|EACCES|permission/i.test(msg), msg)

fs.rmSync(tmp, { recursive: true, force: true })
console.log(fails.length ? `\n${fails.length} FEHLER` : '\nalle Speicher-Prüfungen bestanden')
app.exit(fails.length ? 1 : 0)

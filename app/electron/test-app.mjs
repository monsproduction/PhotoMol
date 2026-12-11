// Gesamttest der Desktop-App: echte App (dist/ + electron/main.mjs) mit einem Temp-Datenordner, bedient über die Oberfläche.
//   npm run build && npx electron electron/test-app.mjs
// Prüft: erster Start (Ordner wählen), Speichern als Dateien, Änderung vom „anderen Gerät“, Konflikt + Lösung,
// beschädigte Datei, Konfliktkopie, anderes Gerät offen, Export (Download), Chemotion-Upload gegen nachgebauten Server.
// Fasst weder den echten Datenordner noch einen echten Server an.
import { app, BrowserWindow, dialog } from 'electron'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'photomol-app-'))
const root = path.join(tmp, 'Nextcloud', 'PhotoMol-Daten')
const downloads = path.join(tmp, 'Downloads')
fs.mkdirSync(downloads, { recursive: true })
process.env.PHOTOMOL_USERDATA = path.join(tmp, 'userdata')
process.env.PHOTOMOL_MULTI = '1'
process.env.PHOTOMOL_CHEMOTION_ALLOW_LOCAL_HTTP = '1'
const firstStart = process.argv.includes('--erster-start')
if (!firstStart) {
  fs.mkdirSync(root, { recursive: true })
  process.env.PHOTOMOL_DATADIR = root
}

const fails = []
const ok = (name, cond, info) => {
  console.log(`${cond ? 'ok  ' : 'FEHLER'} ${name}${!cond && info !== undefined ? ' – ' + JSON.stringify(info).slice(0, 400) : ''}`)
  if (!cond) fails.push(name)
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

// ---------- nachgebauter Chemotion-Server (wie test-chemotion.mjs, kurz) ----------
const mock = { images: [], plans: [] }
const server = http.createServer(async (req, res) => {
  const chunks = []
  for await (const c of req) chunks.push(c)
  const body = Buffer.concat(chunks)
  const send = (code, o) => (res.writeHead(code, { 'Content-Type': 'application/json' }), res.end(JSON.stringify(o)))
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url')
  if (req.url === '/api/v1/public/token') return send(201, { token: `${b64({ alg: 'HS256' })}.${b64({ exp: Math.floor(Date.now() / 1000) + 3600 })}.sig` })
  if (req.url === '/api/v1/users/current') return send(200, { user: { first_name: 'Test', last_name: 'Nutzer' } })
  if (req.url === '/api/v1/collections/roots') return send(200, [{ id: 3, label: 'PhotoMol-Test', children: [] }])
  if (req.url === '/api/v1/research_plans/image') {
    const png = body.indexOf(Buffer.from([0x89, 0x50, 0x4e, 0x47]))
    mock.images.push({ size: body.length, png: png >= 0, dpi600: false })
    return send(201, { file_name: 'a.png', public_name: `${mock.images.length}.png` })
  }
  if (req.url === '/api/v1/research_plans') {
    mock.plans.push(JSON.parse(body.toString()))
    return send(201, { research_plan: { id: 99 } })
  }
  send(404, {})
})
await new Promise((r) => server.listen(0, '127.0.0.1', r))
const chemUrl = `http://127.0.0.1:${server.address().port}`

// ---------- App starten ----------
await import('./main.mjs')
const chem = await import('./chemotion.mjs')
chem.__test.setConfirm(() => true)

app.whenReady().then(async () => {
  let win
  for (let i = 0; i < 100 && !(win = BrowserWindow.getAllWindows()[0]); i++) await sleep(100)
  await new Promise((r) => (win.webContents.isLoading() ? win.webContents.once('did-finish-load', r) : r()))
  win.webContents.session.on('will-download', (_e, item) => item.setSavePath(path.join(downloads, item.getFilename())))
  const js = (code) => win.webContents.executeJavaScript(code)
  const text = () => js('document.body.innerText')
  const waitFor = async (fn, ms = 6000) => {
    for (let t = 0; t < ms; t += 100) {
      if (await fn()) return true
      await sleep(100)
    }
    return false
  }
  const click = (label, sel = 'button, label') =>
    js(`(() => { const el = [...document.querySelectorAll(${JSON.stringify(sel)})].find((b) => b.innerText.trim().startsWith(${JSON.stringify(label)})); if (!el) return false; el.click(); return true })()`)
  // React-Eingabefeld setzen
  const type = (selector, value) =>
    js(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); const set = Object.getOwnPropertyDescriptor(el.constructor.prototype, 'value').set; set.call(el, ${JSON.stringify(value)}); el.dispatchEvent(new Event('input', { bubbles: true })); return true })()`)
  const go = async (hash) => {
    await js(`location.hash = ${JSON.stringify(hash)}`)
    await sleep(400)
  }
  const reload = async () => {
    win.webContents.reload()
    await new Promise((r) => win.webContents.once('did-finish-load', r))
    await sleep(800)
  }
  // Bildschirmfotos nur mit PHOTOMOL_SHOTS=<Ordner>
  const shot = async (name) => {
    if (!process.env.PHOTOMOL_SHOTS) return
    await sleep(300)
    fs.writeFileSync(path.join(process.env.PHOTOMOL_SHOTS, `${name}.png`), (await win.webContents.capturePage()).toPNG())
  }
  const expDirs = () => (fs.existsSync(path.join(root, 'Experimente')) ? fs.readdirSync(path.join(root, 'Experimente')) : [])

  try {
    if (firstStart) {
      ok('erster Start: Datenordner wählen', await waitFor(async () => (await text()).includes('Wo sollen die Daten liegen?')))
      await shot('0-erster-start')
      // Ordnerdialog ersetzen (der echte Systemdialog lässt sich nicht fernsteuern) und wählen
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [root] })
      await click('Datenordner wählen …')
      ok('nach der Ordnerwahl öffnet sich die App', await waitFor(async () => (await text()).includes('Noch keine Experimente')), (await text()).slice(0, 200))
      ok('Ordner gespeichert', JSON.parse(fs.readFileSync(path.join(tmp, 'userdata', 'config.json'), 'utf8')).dataDir === root)
      return
    }
    ok('App startet mit leerem Datenordner', await waitFor(async () => (await text()).includes('Experimente')))
    // fremde Datei (wie beim Hineinziehen) darf die App nicht ersetzen; Neu laden der App selbst muss gehen
    const appUrl = win.webContents.getURL()
    const other = path.join(tmp, 'fremd.txt')
    fs.writeFileSync(other, 'fremde Datei')
    await js(`location.href = ${JSON.stringify('file://' + other)}; true`)
    await sleep(800)
    ok('fremde Datei ersetzt die App nicht', win.webContents.getURL() === appUrl && (await text()).includes('Experimente'), win.webContents.getURL())
    await js('window.__vorReload = 1; location.reload(); true')
    ok('Neu laden der App funktioniert', await waitFor(async () => (await js('window.__vorReload === undefined')) && (await text()).includes('Experimente')))

    // --- Demo laden → Dateien ---
    await go('#/einstellungen/daten')
    ok('Datenordner in den Einstellungen angezeigt', (await text()).includes(root))
    await click('Demo-Daten laden')
    ok(
      'Speichern: Einstellungen, Vergleiche, 2 Experiment-Ordner',
      await waitFor(() => fs.existsSync(path.join(root, 'einstellungen.json')) && fs.existsSync(path.join(root, 'vergleiche.json')) && expDirs().length === 2),
      expDirs(),
    )
    const v6dir = expDirs().find((d) => d.includes('V6'))
    const v6file = path.join(root, 'Experimente', v6dir, 'experiment.json')
    const v6 = JSON.parse(fs.readFileSync(v6file, 'utf8'))
    ok('Experiment-Datei vollständig (mit Spektren)', v6.spectra.length > 10 && v6.id === 'demo-PhenRhCp-3Cz+-6')
    const mtime = fs.statSync(v6file).mtimeMs
    await sleep(1200)
    ok('ohne Änderung wird nichts neu geschrieben', fs.statSync(v6file).mtimeMs === mtime)

    // --- Änderung vom anderen Gerät ---
    fs.writeFileSync(v6file, JSON.stringify({ ...v6, name: 'VonLaptop', updated: new Date().toISOString() }))
    win.webContents.send('photomol:focus')
    ok('Änderung vom anderen Gerät übernommen (Name in der Seitenleiste)', await waitFor(async () => (await text()).includes('AT-VonLaptop-V6')))
    ok('Ordnername bleibt beim Umbenennen', expDirs().includes(v6dir))

    // --- Konflikt: hier und dort geändert ---
    const now = JSON.parse(fs.readFileSync(v6file, 'utf8'))
    fs.writeFileSync(v6file, JSON.stringify({ ...now, notes: 'Notiz vom Laptop' }))
    await go(`#/exp/${v6.id}/auswertung`)
    await click('Zweites Diagramm zeigen')
    ok('Konflikt wird angezeigt', await waitFor(async () => (await text()).includes('wurde hier und auf einem anderen Gerät geändert')))
    await shot('1-konflikt')
    ok('… und die fremde Datei bleibt unangetastet', JSON.parse(fs.readFileSync(v6file, 'utf8')).notes === 'Notiz vom Laptop')
    await click('Meine Fassung behalten')
    const copied = await waitFor(() => fs.readdirSync(path.dirname(v6file)).some((n) => n.includes('anderes-Geraet')))
    await waitFor(() => JSON.parse(fs.readFileSync(v6file, 'utf8')).notes !== 'Notiz vom Laptop')
    const mine = JSON.parse(fs.readFileSync(v6file, 'utf8'))
    ok('Lösung „meine Fassung“: Kopie der anderen angelegt', copied, fs.readdirSync(path.dirname(v6file)))
    ok('Lösung „meine Fassung“: eigene Änderung geschrieben', mine.showConversion === !now.showConversion && mine.notes !== 'Notiz vom Laptop', { show: mine.showConversion, before: now.showConversion, notes: mine.notes })
    ok('Konfliktmeldung verschwindet', await waitFor(async () => !(await text()).includes('wurde hier und auf einem anderen Gerät geändert')))

    // --- Konflikt: Fassung vom anderen Gerät übernehmen ---
    const now2 = JSON.parse(fs.readFileSync(v6file, 'utf8'))
    fs.writeFileSync(v6file, JSON.stringify({ ...now2, name: 'Laptop2' }))
    await click('Zweites Diagramm zeigen')
    await waitFor(async () => (await text()).includes('wurde hier und auf einem anderen Gerät geändert'))
    await click('Fassung vom anderen Gerät übernehmen')
    ok('Lösung „andere Fassung“: übernommen', await waitFor(async () => (await text()).includes('AT-Laptop2-V6')))

    // --- beschädigte Datei, Konfliktkopie, anderes Gerät ---
    fs.mkdirSync(path.join(root, 'Experimente', 'Halb__x1'))
    fs.writeFileSync(path.join(root, 'Experimente', 'Halb__x1', 'experiment.json'), '{"id":"x1","prefix":"AT","na')
    fs.writeFileSync(path.join(root, 'vergleiche (conflicted copy 2026-12-11 101010).json'), '{}')
    fs.writeFileSync(path.join(root, 'Sitzungen', 'Laborrechner.json'), '{}')
    await reload()
    const t = await text()
    await shot('2-hinweise')
    ok('beschädigte/halbe Datei gemeldet', t.includes('Halb__x1'))
    ok('Konfliktkopie von Nextcloud gemeldet', t.includes('Nextcloud hat Konfliktkopien angelegt'))
    ok('anderes Gerät gemeldet', t.includes('„Laborrechner“'))
    ok('andere Experimente trotzdem geladen', t.includes('AT-Laptop2-V6'))
    await go('#/einstellungen/daten')
    await js('window.confirm = () => true; true')
    ok('Demo entfernen geklickt', await click('Demo-Daten entfernen')) // Änderung → Speichern
    await sleep(1200)
    ok('beschädigte Datei wird nicht überschrieben', fs.readFileSync(path.join(root, 'Experimente', 'Halb__x1', 'experiment.json'), 'utf8').endsWith('"na'))

    // --- Laden nach Neustart: Daten wieder da ---
    ok('Demo-Experimente entfernt (Ordner weg)', await waitFor(() => expDirs().filter((d) => !d.startsWith('Halb')).length === 0), expDirs())
    await click('Demo-Daten laden')
    await waitFor(() => expDirs().filter((d) => !d.startsWith('Halb')).length === 2)
    await sleep(600)
    await reload()
    ok('nach Neu laden alles da', (await text()).includes('AT-PhenRhCp-3Cz+-V7'))
    // eine Änderung → nur diese Datei neu schreiben (sonst sieht das andere Gerät lauter „Änderungen“)
    const fileOf = (part) => path.join(root, 'Experimente', expDirs().find((d) => d.includes(part)), 'experiment.json')
    const mt = (f) => fs.statSync(f).mtimeMs
    const before = { v6: mt(fileOf('V6')), v7: mt(fileOf('V7')), set: mt(path.join(root, 'einstellungen.json')), cmp: mt(path.join(root, 'vergleiche.json')) }
    await sleep(1500)
    ok('nach dem Start wird nichts neu geschrieben', mt(fileOf('V6')) === before.v6 && mt(fileOf('V7')) === before.v7 && mt(path.join(root, 'einstellungen.json')) === before.set)
    await go('#/exp/demo-PhenRhCp-3Cz+-6/auswertung')
    await click('Zweites Diagramm zeigen')
    const v6changed = await waitFor(() => mt(fileOf('V6')) !== before.v6)
    await sleep(800)
    ok('eine Änderung schreibt nur das betroffene Experiment', v6changed && mt(fileOf('V7')) === before.v7 && mt(path.join(root, 'einstellungen.json')) === before.set && mt(path.join(root, 'vergleiche.json')) === before.cmp)
    ok('gelöschte Experimente liegen im Papierkorb', fs.readdirSync(path.join(root, 'Papierkorb')).length >= 2)

    // --- Export (Download) ---
    await go('#/einstellungen/daten')
    await click('Alles exportieren')
    ok('Export als Datei gespeichert', await waitFor(() => fs.readdirSync(downloads).some((n) => n.endsWith('.json'))), fs.readdirSync(downloads))

    // --- Chemotion ---
    const v6id = 'demo-PhenRhCp-3Cz+-6'
    await go(`#/exp/${v6id}/chemotion`)
    ok('Chemotion-Anmeldung sichtbar', await waitFor(async () => (await text()).includes('Bei Chemotion anmelden')))
    await type('.chem-login input', chemUrl)
    await type('.chem-login input[autocomplete=username]', 'at')
    await type('.chem-login input[type=password]', 'geheim')
    await click('Bei Chemotion anmelden', 'button')
    ok('angemeldet, Collection geladen', await waitFor(async () => /Angemeldet als\s+Test Nutzer/.test(await text())))
    await waitFor(async () => (await js(`document.querySelector('select')?.options.length ?? 0`)) > 0)
    await click('Research Plan', 'button')
    ok('Research Plan hochgeladen', await waitFor(async () => (await text()).includes('Research Plan angelegt'), 20000), await text())
    await shot('3-chemotion')
    const p = mock.plans[0]
    ok('Inhalt: Text, Tabelle, Bilder', p && p.body.some((f) => f.type === 'richtext') && p.body.some((f) => f.type === 'table') && p.body.filter((f) => f.type === 'image').length === mock.images.length && mock.images.length >= 2, p?.body?.map((f) => f.type))
    ok('Bilder sind PNG', mock.images.every((i) => i.png))
    ok('Name und Collection', p?.name === 'AT-PhenRhCp-3Cz+-V6' && p?.collection_id === 3)
  } catch (e) {
    ok('kein Absturz im Test', false, String(e?.stack ?? e))
  } finally {
    server.close()
    fs.rmSync(tmp, { recursive: true, force: true })
    console.log(fails.length ? `\n${fails.length} FEHLER` : '\nalle App-Prüfungen bestanden')
    app.exit(fails.length ? 1 : 0)
  }
})

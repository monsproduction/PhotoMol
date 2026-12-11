// Prüfreihe für den Research-Plan-Upload (electron/chemotion.mjs) gegen einen nachgebauten Chemotion-Server, der die
// Anfragen so prüft, wie es der Quellcode von Chemotion v3.1.2 erwarten lässt (research_plan_api.rb: name und container
// Pflicht, body als Liste; post :image mit multipart-Feld „file“; JWT im Authorization-Kopf).
//   npx electron electron/test-chemotion.mjs
// Fasst weder echte Daten noch einen echten Server an.
import { app } from 'electron'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'

process.env.PHOTOMOL_CHEMOTION_ALLOW_LOCAL_HTTP = '1'
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'photomol-chemotion-'))
app.setPath('userData', tmp)

const fails = []
const ok = (name, cond, info) => {
  console.log(`${cond ? 'ok  ' : 'FEHLER'} ${name}${!cond && info !== undefined ? ' – ' + JSON.stringify(info).slice(0, 400) : ''}`)
  if (!cond) fails.push(name)
}

// ---------- nachgebauter Server ----------
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url')
const jwt = () => `${b64({ alg: 'HS256' })}.${b64({ user_id: 1, exp: Math.floor(Date.now() / 1000) + 86400 })}.sig`
const mock = { tokens: new Set(), images: [], plans: [], errors: [], v4: false }
const PNG_SIG = [0x89, 0x50, 0x4e, 0x47]

const server = http.createServer(async (req, res) => {
  const chunks = []
  for await (const c of req) chunks.push(c)
  const body = Buffer.concat(chunks)
  const send = (code, o) => {
    res.writeHead(code, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify(o))
  }
  const authed = () => mock.tokens.has((req.headers.authorization ?? '').replace(/^Bearer /, ''))
  if (req.url === '/api/v1/public/token' && req.method === 'POST') {
    const p = JSON.parse(body.toString())
    if (p.username === 'at' && p.password === 'geheim') {
      const t = jwt()
      mock.tokens.add(t)
      return send(201, { token: t })
    }
    return send(401, { error: '401 Unauthorized' })
  }
  if (!authed()) return send(401, { error: '401 Unauthorized' })
  if (req.url === '/api/v1/users/current') return send(200, { user: { first_name: 'Test', last_name: 'Nutzer' } })
  // Chemotion v4: flache Liste; /collections/roots gibt es nicht mehr („roots“ wird als id gelesen)
  if (mock.v4 && req.url === '/api/v1/collections/roots') return send(400, { error: 'id is invalid' })
  if (mock.v4 && req.url === '/api/v1/collections')
    return send(200, {
      own: [
        { id: 1, ancestry: '/', position: 0, label: 'All', is_locked: true, shared: false },
        { id: 12, ancestry: '/', position: 2, label: 'Zweite', is_locked: false, shared: true },
        { id: 7, ancestry: '/', position: 1, label: 'PhotoMol', is_locked: false, shared: false },
        { id: 9, ancestry: '/7/', position: 0, label: 'Tests', is_locked: false, shared: false },
        { id: 10, ancestry: '/7/9/', position: 0, label: 'Tief', is_locked: false, shared: false },
      ],
      shared_with_me: [{ id: 30, ancestry: '/99/', position: 0, label: 'AG-Projekt', is_locked: false, owner_name: 'Chefin Prof' }],
    })
  if (req.url === '/api/v1/collections/roots')
    return send(200, { collections: [{ id: 7, label: 'PhotoMol', children: [] }, { id: 8, label: 'Gruppe', is_shared: true, shared_names: ['AG'], children: [] }] })
  if (req.url === '/api/v1/research_plans/image' && req.method === 'POST') {
    const ct = req.headers['content-type'] ?? ''
    const m = /boundary=(.+)$/.exec(ct)
    if (!m) return send(400, { error: 'file is missing' })
    const txt = body.toString('latin1')
    const part = txt.split('--' + m[1]).find((p) => /name="file"/.test(p))
    if (!part) return send(400, { error: 'file is missing' })
    const fn = /filename="([^"]+)"/.exec(part)?.[1]
    const data = Buffer.from(part.slice(part.indexOf('\r\n\r\n') + 4, part.lastIndexOf('\r\n')), 'latin1')
    const isPng = PNG_SIG.every((b, i) => data[i] === b)
    mock.images.push({ fn, isPng, size: data.length })
    return send(201, { file_name: fn, public_name: `${mock.images.length}-uuid.png` })
  }
  if (req.url === '/api/v1/research_plans' && req.method === 'POST') {
    const p = JSON.parse(body.toString())
    const errs = []
    if (typeof p.name !== 'string' || !p.name) errs.push('name is missing')
    if (!p.container || typeof p.container !== 'object') errs.push('container is missing')
    else if (p.container.container_type !== 'root' || p.container.children?.[0]?.container_type !== 'analyses') errs.push('container root/analyses')
    if (!Array.isArray(p.body)) errs.push('body is invalid')
    if (p.collection_id !== undefined && !Number.isInteger(p.collection_id)) errs.push('collection_id is invalid')
    for (const f of p.body ?? []) {
      if (typeof f.id !== 'string') errs.push('field id')
      if (f.type === 'richtext' && !(Array.isArray(f.value?.ops) && f.value.ops.length && String(f.value.ops.at(-1).insert).endsWith('\n'))) errs.push('richtext delta')
      if (f.type === 'table' && !(Array.isArray(f.value?.columns) && Array.isArray(f.value?.rows) && f.value.columns.every((c) => c.field && c.colId && 'headerName' in c))) errs.push('table')
      if (f.type === 'image' && !(f.value?.public_name && mock.images.some((_, i) => f.value.public_name === `${i + 1}-uuid.png`))) errs.push('image ref')
    }
    if (errs.length) {
      mock.errors.push(...errs)
      return send(400, { error: errs.join(', ') })
    }
    mock.plans.push(p)
    return send(201, { research_plan: { id: 40 + mock.plans.length, name: p.name, type: 'research_plan', body: p.body } })
  }
  send(404, { error: 'Not Found' })
})
await new Promise((r) => server.listen(0, '127.0.0.1', r))
const url = `http://127.0.0.1:${server.address().port}`

// Hinweis: kein top-level „await app.whenReady()“ – das blockiert in einem ESM-Hauptmodul den Start von Electron
app.whenReady().then(async () => {
const { __test: C, state } = await import('./chemotion.mjs')
const asked = []
C.setConfirm((opts) => (asked.push(opts), true))

// ---------- Prüfungen ----------
ok('nur https (außer Test)', (() => {
  try {
    C.normalizeServer('http://chemotion.example.org')
    return false
  } catch {
    return true
  }
})())
let err = ''
await C.login(url, 'at', 'falsch').catch((e) => (err = e.message))
ok('falsches Passwort abgelehnt', /abgelehnt/.test(err), err)
const st = await C.login(url, 'at', 'geheim', false)
ok('Anmeldung, Name gelesen, Token nicht auf der Platte', st.loggedIn && st.name === 'Test Nutzer' && !fs.existsSync(path.join(tmp, 'chemotion-token.bin')), st)
ok('Rückfrage beim neuen Server', asked.length >= 1 && asked.every((o) => /verbinden/i.test(o.message)))
asked.length = 0
await C.login(url, 'at', 'geheim', false)
ok('bekannter Server: keine erneute Rückfrage', asked.length === 0)
const cols = await C.collections()
ok('Collections inkl. Freigabe (v3)', cols.length === 2 && cols[1].shared && cols[1].sharedWith[0] === 'AG', cols)
mock.v4 = true
const cols4 = await C.collections()
ok(
  'Collections Chemotion v4: Baum-Reihenfolge, Pfade, gesperrte weg, geteilte markiert',
  JSON.stringify(cols4.map((c) => [c.id, c.path, c.shared])) ===
    JSON.stringify([[7, 'PhotoMol', false], [9, 'PhotoMol / Tests', false], [10, 'PhotoMol / Tests / Tief', false], [12, 'Zweite', true], [30, 'Geteilt von Chefin Prof / AG-Projekt', true]]),
  cols4,
)
mock.v4 = false
await C.collections()

const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4])
const payload = {
  collectionId: 7,
  name: 'AT-3Cz+-MeBiPyRh-V3',
  fields: [
    { type: 'richtext', segs: [{ text: 'Allgemeine Angaben:', bold: true }, { text: '\n' }, { text: 'Zeile 1\n' }, { text: 'Dunkel', italic: true }] },
    { type: 'table', header: ['Entry', 'TON (120 min)', 'c', 'd', 'e', 'f', 'g', 'h'], rows: [['1', '46.5 ± 1.2', '', '', '', '', '', '8']] },
    { type: 'richtext', segs: [{ text: 'TON und TOF', bold: true }, { text: '\n' }] },
    { type: 'image', title: 'TON und TOF', png },
  ],
}
const body = C.planBody(C.validatePlanPayload(payload), [{ file_name: 'a.png', public_name: 'x.png' }])
ok('Text als Quill-Delta, endet mit Zeilenumbruch', body.body[0].value.ops[0].attributes.bold && body.body[0].value.ops.at(-1).insert === '\n', body.body[0])
ok('Tabelle mit Spalten a…h', body.body[1].value.columns.map((c) => c.field).join('') === 'abcdefgh' && body.body[1].value.rows[0].h === '8', body.body[1].value)
ok('Bildfeld verweist auf hochgeladene Datei', body.body[3].value.public_name === 'x.png' && body.body[3].value.zoom === null)

let threw = ''
await C.sendPlan({ ...payload, collectionId: 8 }).catch((e) => (threw = e.message))
ok('geteilte Collection nur mit Bestätigung', /geteilt/.test(threw), threw)
await C.sendPlan({ ...payload, fields: [{ type: 'image', title: 'x', png: new Uint8Array([1, 2, 3]) }] }).catch((e) => (threw = e.message))
ok('keine PNG → abgelehnt', /PNG/.test(threw), threw)

asked.length = 0
const r = await C.sendPlan(payload)
ok('Research Plan angelegt', r.id === 41 && r.url === `${url}/mydb/collection/7/research_plan/41` && r.images === 1, r)
ok('Rückfrage vor dem Senden nennt Collection und Inhalt', asked.length === 1 && /Collection: PhotoMol/.test(asked[0].detail) && /1 Abbildung/.test(asked[0].detail), asked[0]?.detail)
ok('Bild als multipart „file“ hochgeladen', mock.images.length === 1 && mock.images[0].isPng && mock.images[0].fn.endsWith('.png'), mock.images)
ok('Server hatte nichts zu beanstanden', mock.errors.length === 0, mock.errors)

C.setConfirm(() => false)
await C.sendPlan(payload).catch((e) => (threw = e.message))
ok('Abbrechen in der Rückfrage → nichts gesendet', /abgebrochen/.test(threw) && mock.plans.length === 1 && mock.images.length === 1)

// abgelaufener/ungültiger Token → abgemeldet
mock.tokens.clear()
C.setConfirm(() => true)
await C.sendPlan(payload).catch((e) => (threw = e.message))
ok('ungültiger Token → Meldung und abgemeldet', /angemeldet/i.test(threw) && !state().loggedIn, threw)

server.close()
fs.rmSync(tmp, { recursive: true, force: true })
console.log(fails.length ? `\n${fails.length} FEHLER` : '\nalle Chemotion-Prüfungen bestanden')
app.exit(fails.length ? 1 : 0)
})

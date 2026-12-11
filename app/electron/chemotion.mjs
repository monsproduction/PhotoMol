// Anbindung an Chemotion ELN: einen Research Plan (Planungstext, Ergebnistabelle, Abbildungen) in eine eigene Collection
// anlegen. Anmeldung, Token-Umgang und Rückfragen übernommen aus OpenMol (dort getestet gegen Chemotion v3.1.2).
// Format des Research Plans nach dem Quellcode von Chemotion v3.1.2 (research_plan_api.rb, ResearchPlan.js, QuillEditor.js):
//   POST /api/v1/research_plans/image   (multipart, Feld „file“) → { file_name, public_name }
//   POST /api/v1/research_plans         { name, collection_id, container, body: [Felder] }
//   Felder: richtext { ops: [...] } (Quill-Delta), table { columns: [{headerName, field, colId}], rows: [{a: …}] },
//           image { file_name, public_name, zoom }
//
// Sicherheitsgrundsätze (Forschungsdaten dürfen nicht abfließen):
//  – Nur genau ein Server, nur HTTPS, Zertifikatsprüfung immer an, keine Umleitungen (der Token geht nur an diesen Host).
//  – Das Passwort wird nie gespeichert: es wird nur einmal für den Token-Abruf benutzt. Der Token liegt standardmäßig nur
//    im Speicher (weg beim Beenden); nur mit „Angemeldet bleiben“ verschlüsselt im Schlüsselbund des Systems (safeStorage).
//  – Vor jedem Senden und bei jedem neuen Server fragt ein Fenster des Systems (vom Hauptprozess, nicht aus der Oberfläche
//    fälschbar) mit Server, Collection und Inhalt nach.
//  – Der Token verlässt den Hauptprozess nie. Gesendet wird nur, was die Oberfläche übergibt, geprüft auf Form und Größe;
//    nur in eigene Collections, in geteilte nur mit ausdrücklicher Bestätigung. Nichts davon wird protokolliert.
import { app, BrowserWindow, dialog, ipcMain, safeStorage, shell } from 'electron'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

const cfgFile = () => path.join(app.getPath('userData'), 'chemotion.json')
const tokenFile = () => path.join(app.getPath('userData'), 'chemotion-token.bin')
const TIMEOUT = 30000
const MAX_RESPONSE = 8 * 1024 * 1024

/** Nur für die Tests mit dem nachgebauten Server: http://127.0.0.1 erlauben – nie in der installierten App */
const allowLocalHttp = () => !app.isPackaged && process.env.PHOTOMOL_CHEMOTION_ALLOW_LOCAL_HTTP === '1'

let memToken = null
let cachedCollections = null
const tr = (de) => de // PhotoMol ist deutsch; die englischen Texte aus OpenMol bleiben ungenutzt stehen

/** Rückfrage im Fenster des Systems; true = bestätigt. In den Tests ersetzbar (__test.setConfirm). */
let confirmFn = async (win, opts) => {
  const r = win ? await dialog.showMessageBox(win, opts) : await dialog.showMessageBox(opts)
  return r.response === 0
}
const hostOf = (origin) => {
  try {
    return new URL(origin).host
  } catch {
    return origin
  }
}

const readJson = (f) => {
  try {
    return JSON.parse(fs.readFileSync(f, 'utf8'))
  } catch {
    return null
  }
}

/** Server-Adresse prüfen und auf den Ursprung kürzen: https, kein Benutzer/Passwort in der Adresse */
export function normalizeServer(input) {
  let u
  try {
    u = new URL(String(input ?? '').trim())
  } catch {
    throw new Error('Keine gültige Adresse (Beispiel: https://chemotion.uni-beispiel.de)')
  }
  const local = u.protocol === 'http:' && u.hostname === '127.0.0.1' && allowLocalHttp()
  if (u.protocol !== 'https:' && !local) throw new Error('Nur verschlüsselte Verbindungen (https://) sind erlaubt.')
  if (u.username || u.password) throw new Error('Die Adresse darf keinen Benutzernamen oder kein Passwort enthalten.')
  return u.origin
}

function config() {
  const c = readJson(cfgFile())
  return c && typeof c.server === 'string' ? c : null
}

function saveConfig(c) {
  fs.mkdirSync(path.dirname(cfgFile()), { recursive: true })
  fs.writeFileSync(cfgFile(), JSON.stringify(c, null, 1))
}

/** Token merken: immer im Speicher, auf der Platte (verschlüsselt) nur mit „Angemeldet bleiben“ */
function saveToken(token, remember) {
  memToken = token
  if (!remember || !safeStorage.isEncryptionAvailable()) {
    fs.rmSync(tokenFile(), { force: true })
    return false
  }
  fs.writeFileSync(tokenFile(), safeStorage.encryptString(token), { mode: 0o600 })
  return true
}

function loadToken() {
  if (memToken) return memToken
  try {
    if (!safeStorage.isEncryptionAvailable()) return null
    memToken = safeStorage.decryptString(fs.readFileSync(tokenFile()))
    return memToken
  } catch {
    return null
  }
}

function dropToken() {
  memToken = null
  cachedCollections = null
  fs.rmSync(tokenFile(), { force: true })
}

/** Ablaufzeit aus dem JWT (nur lesen, nicht prüfen – das macht der Server) */
function tokenExpiry(token) {
  try {
    const p = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8'))
    return typeof p.exp === 'number' ? p.exp * 1000 : null
  } catch {
    return null
  }
}

class ChemotionError extends Error {
  constructor(message, status) {
    super(message)
    this.status = status
  }
}

/** Eine Anfrage an den eingetragenen Server; folgt keinen Umleitungen, begrenzt Antwortgröße und Dauer */
async function request(server, method, p, { token, body } = {}) {
  const headers = { Accept: 'application/json' }
  if (token) headers.Authorization = `Bearer ${token}`
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  let res
  try {
    res = await fetch(server + p, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      redirect: 'manual',
      signal: AbortSignal.timeout(TIMEOUT),
    })
  } catch (e) {
    const c = e?.cause?.code ?? ''
    if (/CERT|SELF_SIGNED|UNABLE_TO_VERIFY/i.test(c)) throw new ChemotionError('Das Zertifikat des Servers ist nicht vertrauenswürdig – Verbindung abgebrochen.')
    if (e?.name === 'TimeoutError') throw new ChemotionError('Der Server antwortet nicht (Zeitüberschreitung).')
    throw new ChemotionError('Server nicht erreichbar. Adresse und Netzwerk (ggf. VPN der Einrichtung) prüfen.')
  }
  if (res.status >= 300 && res.status < 400) throw new ChemotionError('Der Server leitet auf eine andere Adresse um – aus Sicherheitsgründen abgebrochen.', res.status)
  const len = Number(res.headers.get('content-length') ?? 0)
  if (len > MAX_RESPONSE) throw new ChemotionError('Antwort des Servers ist zu groß.', res.status)
  const text = await res.text()
  if (text.length > MAX_RESPONSE) throw new ChemotionError('Antwort des Servers ist zu groß.', res.status)
  let data = null
  try {
    data = text ? JSON.parse(text) : null
  } catch {
    data = null
  }
  if (!res.ok) {
    if (res.status === 401) throw new ChemotionError('Nicht angemeldet oder keine Berechtigung.', 401)
    if (res.status === 404) throw new ChemotionError('Diese Funktion gibt es auf dem Server nicht (andere Chemotion-Version?).', 404)
    const msg = typeof data?.error === 'string' ? data.error.slice(0, 300) : `Fehler ${res.status}`
    throw new ChemotionError(`Chemotion meldet: ${msg}`, res.status)
  }
  return data
}

function session() {
  const c = config()
  const token = loadToken()
  if (!c || !token) return null
  const exp = tokenExpiry(token)
  if (exp && exp < Date.now() + 60000) {
    dropToken()
    return null
  }
  return { server: c.server, token }
}

/** Anfrage mit Token; bei 401 ist der Token abgelaufen/ungültig → verwerfen, die Oberfläche fragt neu */
async function authed(method, p, body) {
  const s = session()
  if (!s) throw new ChemotionError('Bitte zuerst bei Chemotion anmelden.', 401)
  try {
    return await request(s.server, method, p, { token: s.token, body })
  } catch (e) {
    if (e.status === 401) dropToken()
    throw e
  }
}

export function state() {
  const c = config()
  const s = session()
  return {
    server: c?.server ?? '',
    user: c?.user ?? '',
    name: c?.name ?? '',
    loggedIn: !!s,
    expires: s ? tokenExpiry(s.token) : null,
    /** Token liegt verschlüsselt auf der Platte („Angemeldet bleiben“) */
    remembered: !!s && fs.existsSync(tokenFile()),
    /** „Angemeldet bleiben“ ist möglich (Verschlüsselung des Systems verfügbar) */
    persistent: safeStorage.isEncryptionAvailable(),
  }
}

export async function login(serverInput, user, password, remember = false, win = null) {
  const server = normalizeServer(serverInput)
  user = String(user ?? '').trim()
  password = String(password ?? '')
  if (!user || !password) throw new ChemotionError('Benutzername und Passwort eingeben.')
  if (user.length > 200 || password.length > 500) throw new ChemotionError('Eingabe zu lang.')
  // neuer oder geänderter Server: im Fenster des Systems bestätigen lassen (gegen untergeschobene Adressen)
  if (config()?.server !== server) {
    const ok = await confirmFn(win, {
      type: 'warning',
      buttons: [tr('Verbinden', 'Connect'), tr('Abbrechen', 'Cancel')],
      defaultId: 1,
      cancelId: 1,
      noLink: true,
      title: 'PhotoMol – Chemotion',
      message: tr(`Mit diesem Chemotion-Server verbinden?\n\n${hostOf(server)}`, `Connect to this Chemotion server?\n\n${hostOf(server)}`),
      detail: tr(
        'Nur bestätigen, wenn das sicher der Chemotion-Server deiner Einrichtung ist. Vorsicht bei Adressen aus E-Mails oder Nachrichten: Ein gefälschter Server würde dein Passwort erhalten.\n\nEmpfehlung: Hier mit einem eigenen Konto nur für PhotoMol anmelden, nicht mit dem normalen Chemotion-Konto.',
        "Only confirm if this is definitely your institution's Chemotion server. Beware of addresses from e-mails or messages: a fake server would receive your password.\n\nOpenMol recommends signing in here with a separate mailbox account just for OpenMol, not your regular Chemotion account.",
      ),
    })
    if (!ok) throw new ChemotionError(tr('Verbindung abgebrochen.', 'Connection cancelled.'))
  }
  // v1.10–v3: /public/token; v4: /authentication/token
  let r
  try {
    r = await request(server, 'POST', '/api/v1/public/token', { body: { username: user, password } })
  } catch (e) {
    if (e.status !== 404) throw e.status === 401 ? new ChemotionError('Anmeldung abgelehnt: Benutzername oder Passwort falsch (bei Uni-Login: lokales Chemotion-Passwort nötig).', 401) : e
    r = await request(server, 'POST', '/api/v1/authentication/token', { body: { username: user, password } }).catch((e2) => {
      throw e2.status === 401 ? new ChemotionError('Anmeldung abgelehnt: Benutzername oder Passwort falsch.', 401) : e2
    })
  }
  const token = typeof r?.token === 'string' ? r.token : ''
  if (!/^[\w-]+\.[\w-]+\.[\w-]+$/.test(token)) throw new ChemotionError('Der Server hat keinen gültigen Token geliefert.')
  // Token prüfen und Anzeigenamen holen
  let name = ''
  try {
    const me = await request(server, 'GET', '/api/v1/users/current', { token })
    const u = me?.user ?? me
    name = [u?.first_name, u?.last_name].filter(Boolean).join(' ').slice(0, 200)
  } catch (e) {
    if (e.status === 401) throw new ChemotionError('Der Server nimmt den eigenen Token nicht an.', 401)
  }
  cachedCollections = null
  saveConfig({ server, user, name })
  saveToken(token, remember === true)
  return state()
}

export function logout() {
  dropToken()
  return state()
}

/** Eigene Collections (ohne die mit mir geteilten), flach mit Pfad und Freigabe-Hinweis */
export async function collections() {
  // Chemotion v4: GET /collections → { own: [...], shared_with_me: [...] } (flache Liste, Eltern über „ancestry“)
  // Chemotion v3: GET /collections/roots → Baum mit children. In v4 gibt es /roots nicht mehr („id is invalid“).
  let v4 = null
  try {
    v4 = await authed('GET', '/api/v1/collections')
  } catch (e) {
    if (!(e instanceof ChemotionError) || ![400, 404, 405, 422].includes(e.status)) throw e
  }
  const out = Array.isArray(v4?.own) ? collectionsV4(v4) : collectionsV3(await authed('GET', '/api/v1/collections/roots'))
  cachedCollections = out
  return out
}

function collectionsV3(r) {
  const roots = Array.isArray(r) ? r : Array.isArray(r?.collections) ? r.collections : []
  const out = []
  const walk = (nodes, prefix, depth) => {
    for (const n of nodes ?? []) {
      if (!n || typeof n.id !== 'number' || depth > 10) continue
      const label = String(n.label ?? '').slice(0, 200)
      const names = Array.isArray(n.shared_names) ? n.shared_names.map(String).slice(0, 20) : []
      const shared = !!(n.is_shared || n.is_synchronized || names.length)
      if (!n.is_locked) out.push({ id: n.id, label, path: prefix ? `${prefix} / ${label}` : label, shared, sharedWith: names })
      walk(n.children, prefix ? `${prefix} / ${label}` : label, depth + 1)
    }
  }
  walk(roots, '', 0)
  return out
}

/** v4: flache Listen in Baum-Reihenfolge bringen; Pfad aus den Namen der Eltern */
function collectionsV4(r) {
  const out = []
  const tree = (list, prefix, mark) => {
    const nodes = (Array.isArray(list) ? list : []).filter((n) => n && typeof n.id === 'number').slice(0, 2000)
    const byId = new Map(nodes.map((n) => [n.id, n]))
    const parentOf = (n) => {
      const ids = String(n.ancestry ?? '').split('/').filter(Boolean).map(Number)
      const p = ids[ids.length - 1]
      return byId.has(p) ? p : null
    }
    const kids = new Map()
    for (const n of nodes) {
      const p = parentOf(n)
      if (!kids.has(p)) kids.set(p, [])
      kids.get(p).push(n)
    }
    const order = (a, b) => (Number(a.position) || 0) - (Number(b.position) || 0) || String(a.label ?? '').localeCompare(String(b.label ?? ''))
    const walk = (parent, path, depth) => {
      if (depth > 10) return
      for (const n of (kids.get(parent) ?? []).sort(order)) {
        const label = String(n.label ?? '').slice(0, 200)
        const full = path ? `${path} / ${label}` : label
        if (!n.is_locked) out.push({ id: n.id, label, path: full, ...mark(n) })
        walk(n.id, full, depth + 1)
      }
    }
    walk(null, prefix, 0)
  }
  // eigene Collections; „shared“ = von dir mit anderen geteilt
  tree(r.own, '', (n) => ({ shared: !!n.shared, sharedWith: [] }))
  // mit dir geteilte Collections (ob du dort anlegen darfst, prüft der Server)
  const shared = (Array.isArray(r.shared_with_me) ? r.shared_with_me : []).filter((n) => n && typeof n.id === 'number')
  const owners = [...new Set(shared.map((n) => String(n.owner_name ?? n.owner ?? 'Geteilt').slice(0, 100)))]
  for (const o of owners) tree(shared.filter((n) => String(n.owner_name ?? n.owner ?? 'Geteilt').slice(0, 100) === o), `Geteilt von ${o}`, () => ({ shared: true, sharedWith: [o] }))
  return out
}

// ---------- Reaktion anlegen (Format wie die Chemotion-Oberfläche v3.1.2: Reaction.serialize / Sample.serializeMaterial) ----------

const uuid = () => crypto.randomUUID()
const emptyContainer = (type) => ({
  id: uuid(),
  is_new: true,
  name: 'new',
  container_type: type,
  description: '',
  extended_metadata: { report: true },
  attachments: [],
  is_deleted: false,
  children: [],
})
const rootContainer = () => ({ ...emptyContainer('root'), children: [emptyContainer('analyses')] })
const quill = (text) => ({ ops: [{ insert: text ? `${text}\n` : '\n' }] })


const str = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '')

// ---------- Research Plan ----------

const MAX_FIELDS = 40
const MAX_TEXT = 200 * 1024
const MAX_PNG = 8 * 1024 * 1024
const MAX_TABLE = 60
const isPng = (b) => b instanceof Uint8Array && b.length > 8 && b.length <= MAX_PNG && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47

/** Text mit Abschnitten → Quill-Delta (fett = Überschrift); der Text endet mit \n, wie es Quill verlangt */
export function quillOps(segs) {
  const ops = []
  for (const s of segs) {
    const text = str(s.text, MAX_TEXT)
    if (!text) continue
    const attrs = {}
    if (s.bold) attrs.bold = true
    if (s.italic) attrs.italic = true
    ops.push(Object.keys(attrs).length ? { insert: text, attributes: attrs } : { insert: text })
  }
  const last = ops[ops.length - 1]
  if (!last || !String(last.insert).endsWith('\n')) ops.push({ insert: '\n' })
  return { ops }
}

/** Spaltenkennungen wie in Chemotion (a, b, c … z, aa, ab …) */
const colName = (i) => (i < 26 ? String.fromCharCode(97 + i) : colName(Math.floor(i / 26) - 1) + String.fromCharCode(97 + (i % 26)))

export function tableValue(header, rows) {
  const columns = header.map((h, i) => ({ headerName: str(h, 200), field: colName(i), colId: colName(i) }))
  return {
    columns,
    rows: rows.map((r) => Object.fromEntries(columns.map((c, i) => [c.field, str(r[i] ?? '', 500)]))),
  }
}

/** Eingaben aus der Oberfläche prüfen: nur bekannte Felder, Größen begrenzt */
export function validatePlanPayload(p) {
  if (!p || typeof p !== 'object') throw new ChemotionError('Ungültige Daten.')
  if (!Number.isInteger(p.collectionId)) throw new ChemotionError('Keine Collection gewählt.')
  const name = str(p.name, 200).trim()
  if (!name) throw new ChemotionError('Der Research Plan braucht einen Namen.')
  if (!Array.isArray(p.fields) || !p.fields.length || p.fields.length > MAX_FIELDS) throw new ChemotionError('Ungültiger Inhalt.')
  const fields = p.fields.map((f) => {
    if (f?.type === 'richtext') {
      if (!Array.isArray(f.segs) || f.segs.length > 5000) throw new ChemotionError('Ungültiger Text.')
      return { type: 'richtext', segs: f.segs.map((s) => ({ text: str(s?.text, MAX_TEXT), bold: s?.bold === true, italic: s?.italic === true })) }
    }
    if (f?.type === 'table') {
      if (!Array.isArray(f.header) || !f.header.length || f.header.length > 40 || !Array.isArray(f.rows) || f.rows.length > MAX_TABLE) throw new ChemotionError('Ungültige Tabelle.')
      return { type: 'table', header: f.header.map((h) => str(h, 200)), rows: f.rows.map((r) => (Array.isArray(r) ? r.map((x) => str(x, 500)) : [])) }
    }
    if (f?.type === 'image') {
      const png = f.png instanceof Uint8Array ? f.png : null
      if (!isPng(png)) throw new ChemotionError('Ungültige Abbildung (nur PNG bis 8 MB).')
      return { type: 'image', title: str(f.title, 200), png }
    }
    throw new ChemotionError('Unbekannter Inhalt.')
  })
  return { collectionId: p.collectionId, name, fields, confirmShared: p.confirmShared === true }
}

/** Körper für POST /api/v1/research_plans; images: Ergebnisse der Bild-Uploads in der Reihenfolge der Bildfelder */
export function planBody(p, images) {
  let k = 0
  const body = p.fields.map((f) => {
    const id = uuid()
    if (f.type === 'richtext') return { id, type: 'richtext', title: 'Text', value: quillOps(f.segs) }
    if (f.type === 'table') return { id, type: 'table', title: 'Table', value: tableValue(f.header, f.rows) }
    const img = images[k++]
    return { id, type: 'image', title: f.title || 'Image', value: { file_name: img.file_name, public_name: img.public_name, zoom: null } }
  })
  return { name: p.name, collection_id: p.collectionId, container: rootContainer(), body }
}

/** Bild hochladen (multipart, wie das Bildfeld der Chemotion-Oberfläche) */
async function uploadImage(png, fileName) {
  const s = session()
  if (!s) throw new ChemotionError('Bitte zuerst bei Chemotion anmelden.', 401)
  const form = new FormData()
  form.append('file', new Blob([png], { type: 'image/png' }), fileName)
  let res
  try {
    res = await fetch(s.server + '/api/v1/research_plans/image', {
      method: 'POST',
      headers: { Accept: 'application/json', Authorization: `Bearer ${s.token}` },
      body: form,
      redirect: 'manual',
      signal: AbortSignal.timeout(TIMEOUT * 2),
    })
  } catch (e) {
    if (e?.name === 'TimeoutError') throw new ChemotionError('Der Server antwortet nicht (Zeitüberschreitung beim Bild-Upload).')
    throw new ChemotionError('Server nicht erreichbar (Bild-Upload).')
  }
  if (res.status === 401) {
    dropToken()
    throw new ChemotionError('Nicht angemeldet oder keine Berechtigung.', 401)
  }
  if (res.status >= 300 && res.status < 400) throw new ChemotionError('Der Server leitet um – aus Sicherheitsgründen abgebrochen.', res.status)
  const text = (await res.text()).slice(0, MAX_RESPONSE)
  let data = null
  try {
    data = JSON.parse(text)
  } catch {
    data = null
  }
  if (!res.ok) throw new ChemotionError(res.status === 404 ? 'Bild-Upload gibt es auf diesem Server nicht (andere Chemotion-Version?).' : `Chemotion meldet beim Bild-Upload: Fehler ${res.status}`, res.status)
  const file_name = str(data?.file_name, 300)
  const public_name = str(data?.public_name, 300)
  if (!public_name) throw new ChemotionError('Chemotion hat das Bild nicht bestätigt.')
  return { file_name, public_name }
}

function planConfirmOptions(p, col) {
  const n = (t) => p.fields.filter((f) => f.type === t).length
  const content = [n('richtext') ? 'Text' : '', n('table') ? `${n('table')} Tabelle(n)` : '', n('image') ? `${n('image')} Abbildung(en)` : ''].filter(Boolean).join(', ')
  const who = col.sharedWith.length ? ` (${col.sharedWith.join(', ')})` : ''
  const shared = col.shared ? `\n\n⚠ Diese Collection ist geteilt${who}. Alle mit Zugriff sehen den Research Plan sofort.` : ''
  return {
    type: col.shared ? 'warning' : 'question',
    buttons: ['Senden', 'Abbrechen'],
    defaultId: col.shared ? 1 : 0,
    cancelId: 1,
    noLink: true,
    title: 'PhotoMol – Chemotion',
    message: 'Research Plan an Chemotion senden?',
    detail: [`Server: ${hostOf(config()?.server ?? '')}`, `Konto: ${config()?.user ?? ''}`, `Collection: ${col.path}`, `Name: ${p.name}`, `Inhalt: ${content}`].join('\n') + shared,
  }
}

export async function sendPlan(payload, win = null) {
  const p = validatePlanPayload(payload)
  const cols = cachedCollections ?? (await collections())
  const col = cols.find((c) => c.id === p.collectionId)
  if (!col) throw new ChemotionError('Die gewählte Collection gehört nicht zu deinen eigenen Collections.')
  if (col.shared && !p.confirmShared) throw new ChemotionError('Die Collection ist geteilt – Senden bitte ausdrücklich bestätigen.')
  const ok = await confirmFn(win, planConfirmOptions(p, col))
  if (!ok) throw new ChemotionError('Senden abgebrochen – es wurde nichts übertragen.')
  const images = []
  let i = 0
  for (const f of p.fields) if (f.type === 'image') images.push(await uploadImage(f.png, `${(f.title || 'Abbildung').replace(/[^\w.-]+/g, '_').slice(0, 60) || 'Abbildung'}_${++i}.png`))
  const r = await authed('POST', '/api/v1/research_plans', planBody(p, images))
  const plan = r?.research_plan ?? r
  const id = plan?.id
  if (!Number.isInteger(id)) throw new ChemotionError('Chemotion hat den Research Plan nicht bestätigt.')
  const s = session()
  return { id, url: `${s.server}/mydb/collection/${p.collectionId}/research_plan/${id}`, collection: col.path, images: images.length }
}

/** IPC-Hülle; withWin: das Fenster des Aufrufers als letztes Argument (für die Rückfragen des Systems) */
const wrap = (f, withWin = false) => async (e, ...args) => {
  try {
    const win = withWin ? BrowserWindow.fromWebContents(e.sender) : null
    return { ok: true, value: await (withWin ? f(...args, win) : f(...args)) }
  } catch (e) {
    return { ok: false, error: e instanceof ChemotionError ? e.message : 'Unerwarteter Fehler bei der Verbindung zu Chemotion.', status: e?.status }
  }
}

export function setupChemotion() {
  ipcMain.handle('photomol:chemotion-state', wrap(state))
  ipcMain.handle('photomol:chemotion-login', wrap((server, user, password, remember, win) => login(server, user, password, remember === true, win), true))
  ipcMain.handle('photomol:chemotion-logout', wrap(logout))
  ipcMain.handle('photomol:chemotion-collections', wrap(collections))
  ipcMain.handle('photomol:chemotion-send-plan', wrap((payload, win) => sendPlan(payload, win), true))
  // nur Links auf den eingetragenen Server öffnen
  ipcMain.handle(
    'photomol:chemotion-open',
    wrap(async (url) => {
      const c = config()
      const u = new URL(String(url))
      if (!c || u.origin !== c.server) throw new ChemotionError('Link gehört nicht zum eingetragenen Server.')
      await shell.openExternal(u.href)
      return true
    }),
  )
}

/** Für die Tests (electron/test-chemotion.mjs) */
export const __test = {
  normalizeServer,
  validatePlanPayload,
  planBody,
  quillOps,
  tableValue,
  sendPlan,
  login,
  collections,
  dropToken,
  setConfirm: (fn) => (confirmFn = async (_w, opts) => fn(opts)),
}

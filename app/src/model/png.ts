// Auflösung (dpi) in eine PNG-Datei schreiben (pHYs-Block). Ohne diese Angabe fügen Word, PowerPoint & Co.
// das Bild mit 72/96 dpi ein – eine 8.5-cm-Abbildung mit 600 dpi wäre dann rund 50 cm breit.
import { crc32 } from './zip.ts'

const SIG = [137, 80, 78, 71, 13, 10, 26, 10]

export function setPngDpi(png: Uint8Array, dpi: number): Uint8Array {
  if (png.length < 33 || !SIG.every((b, i) => png[i] === b)) return png
  const dv = new DataView(png.buffer, png.byteOffset, png.byteLength)
  // vorhandene Blöcke durchgehen, alten pHYs-Block weglassen
  const chunks: Uint8Array[] = []
  let p = 8
  while (p + 12 <= png.length) {
    const len = dv.getUint32(p)
    const type = String.fromCharCode(png[p + 4], png[p + 5], png[p + 6], png[p + 7])
    const end = p + 12 + len
    if (end > png.length) return png // beschädigt – lieber unverändert lassen
    if (type !== 'pHYs') chunks.push(png.subarray(p, end))
    if (type === 'IHDR') chunks.push(physChunk(dpi))
    p = end
  }
  const out = new Uint8Array(8 + chunks.reduce((a, c) => a + c.length, 0))
  out.set(SIG)
  let o = 8
  for (const c of chunks) {
    out.set(c, o)
    o += c.length
  }
  return out
}

function physChunk(dpi: number): Uint8Array {
  const ppm = Math.round(dpi / 0.0254) // Pixel pro Meter
  const c = new Uint8Array(4 + 4 + 9 + 4)
  const dv = new DataView(c.buffer)
  dv.setUint32(0, 9)
  c.set([0x70, 0x48, 0x59, 0x73], 4) // 'pHYs'
  dv.setUint32(8, ppm)
  dv.setUint32(12, ppm)
  c[16] = 1 // Einheit: Meter
  dv.setUint32(17, crc32(c.subarray(4, 17)))
  return c
}

/** dpi aus einer PNG-Datei lesen (für Tests); undefined, wenn keine Angabe */
export function getPngDpi(png: Uint8Array): number | undefined {
  const dv = new DataView(png.buffer, png.byteOffset, png.byteLength)
  let p = 8
  while (p + 12 <= png.length) {
    const len = dv.getUint32(p)
    const type = String.fromCharCode(png[p + 4], png[p + 5], png[p + 6], png[p + 7])
    if (type === 'pHYs' && png[p + 16] === 1) return Math.round(dv.getUint32(p + 8) * 0.0254)
    p += 12 + len
  }
  return undefined
}

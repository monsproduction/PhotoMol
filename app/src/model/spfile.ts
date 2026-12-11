// Liest binäre PerkinElmer-LS55-.sp-Dateien („PEPE2D constant interval DataSet file“) direkt ein.
// Übertragen aus Python/sp_converter.py (Format dort durch Vergleich von Geräte- und ASCII-Dateien rekonstruiert):
//   - Jeder Datenblock beginnt mit 0x8b + 4 Byte Länge (little endian).
//   - Im Block: 1 Byte Typ + 'u':
//       0x23 'u' → Text (2 Byte Länge + Text)
//       0x1d 'u' → 2 Doubles (Wellenlänge Start/Ende bzw. Min/Max)
//       0x1b 'u' → 1 Double (Schrittweite)
//       0x16 'u' → Messdaten (4 Byte Byteanzahl + N Doubles = Intensitäten)
// Die Intensitäten werden in voller Genauigkeit übernommen (der ASCII-Export schneidet auf 6 Nachkommastellen ab).

export interface SpData {
  x: number[]
  y: number[]
  startNm: number
  stepNm: number
}

/** Kurzer Test: sieht nach PerkinElmer-.sp aus? */
export function isPerkinElmerSp(bytes: Uint8Array): boolean {
  const head = latin1(bytes.subarray(0, 200))
  return head.includes('PEPE') || head.includes('DataSet')
}

function latin1(b: Uint8Array): string {
  let s = ''
  for (let i = 0; i < b.length; i++) s += String.fromCharCode(b[i])
  return s
}

type Rec = { t: '2d'; v: [number, number] } | { t: '1d'; v: number } | { t: 'data'; v: number[] }

function parseBlocks(bytes: Uint8Array): Rec[] {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const n = bytes.length
  const recs: Rec[] = []
  let i = 0
  while (i < n - 5) {
    if (bytes[i] === 0x8b) {
      const length = dv.getUint32(i + 1, true)
      if (length > 0 && length <= n - i - 5 && length >= 2 && bytes[i + 6] === 0x75 /* 'u' */) {
        const marker = bytes[i + 5]
        const body = i + 7 // Beginn der Nutzdaten
        const bodyLen = length - 2
        let used = false
        if (marker === 0x23 && bodyLen >= 2) {
          used = true // Text – wird nicht gebraucht, aber übersprungen
        } else if (marker === 0x1d && bodyLen >= 16) {
          recs.push({ t: '2d', v: [dv.getFloat64(body, true), dv.getFloat64(body + 8, true)] })
          used = true
        } else if (marker === 0x1b && bodyLen >= 8) {
          recs.push({ t: '1d', v: dv.getFloat64(body, true) })
          used = true
        } else if (marker === 0x16 && bodyLen >= 4) {
          const cnt = dv.getUint32(body, true)
          if (cnt % 8 === 0 && cnt <= bodyLen - 4) {
            const v: number[] = []
            for (let k = 0; k < cnt / 8; k++) v.push(dv.getFloat64(body + 4 + k * 8, true))
            recs.push({ t: 'data', v })
            used = true
          }
        }
        if (used) {
          i += 5 + length
          continue
        }
      }
    }
    i++
  }
  return recs
}

/** Wirft einen Fehler mit deutscher Meldung, wenn die Datei nicht lesbar ist. */
export function parsePerkinElmerSp(bytes: Uint8Array): SpData {
  const recs = parseBlocks(bytes)
  const data = recs.find((r) => r.t === 'data')?.v as number[] | undefined
  if (!data || data.length < 2) throw new Error('kein Messdaten-Block gefunden (keine PerkinElmer-.sp-Gerätedatei?)')
  const range = recs.find((r): r is Extract<Rec, { t: '2d' }> => r.t === '2d' && r.v[0] >= 100 && r.v[0] <= 2000 && r.v[0] < r.v[1] && r.v[1] <= 2000)
  if (!range) throw new Error('Wellenlängenbereich nicht gefunden')
  const start = range.v[0]
  const stepRec = recs.find((r): r is Extract<Rec, { t: '1d' }> => r.t === '1d' && r.v > 0 && r.v <= 20)
  const step = stepRec ? stepRec.v : (range.v[1] - start) / (data.length - 1)
  if (!data.every(Number.isFinite)) throw new Error('Messdaten enthalten ungültige Werte')
  // Wellenlängen wie im ASCII-Export (Start + i·Schritt, auf 6 Nachkommastellen)
  const x = data.map((_, i) => Math.round((start + i * step) * 1e6) / 1e6)
  return { x, y: [...data], startNm: start, stepNm: step }
}

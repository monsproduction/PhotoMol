import { useState } from 'react'
import type { Experiment, Spectrum } from '../../model/types.ts'
import { fileBelongs, fileStem, looksBinary, nameFromStem, parseAsciiSpectrum, parseFileName } from '../../model/evaluate.ts'
import { isPerkinElmerSp, parsePerkinElmerSp } from '../../model/spfile.ts'
import { simulateSpectra } from '../../model/demo.ts'
import { sortedCuvettes } from '../../model/calc.ts'
import { fullName } from '../../model/util.ts'
import { getState, updateExp } from '../../store.ts'
import { Panel, toast } from '../common.tsx'
import type { StepProps } from '../ExperimentView.tsx'

/** Dateien aus einem Drop – auch ganze Ordner (rekursiv) */
export async function filesFromDrop(dt: DataTransfer): Promise<File[]> {
  const entries = [...dt.items].map((it) => it.webkitGetAsEntry?.()).filter((x): x is FileSystemEntry => !!x)
  if (!entries.length) return [...dt.files]
  const out: File[] = []
  const walk = async (en: FileSystemEntry): Promise<void> => {
    if (en.isFile) {
      out.push(await new Promise<File>((res, rej) => (en as FileSystemFileEntry).file(res, rej)))
    } else if (en.isDirectory) {
      const reader = (en as FileSystemDirectoryEntry).createReader()
      // readEntries liefert in Portionen – so lange lesen, bis nichts mehr kommt
      for (;;) {
        const batch = await new Promise<FileSystemEntry[]>((res, rej) => reader.readEntries(res, rej))
        if (!batch.length) break
        for (const b of batch) await walk(b)
      }
    }
  }
  for (const en of entries) await walk(en)
  return out.filter((f) => !f.name.startsWith('.'))
}

interface LogEntry {
  file: string
  kind: 'ok' | 'warn' | 'err'
  msg: string
}

export function DataStep({ exp }: StepProps) {
  const [over, setOver] = useState(false)
  const [log, setLog] = useState<LogEntry[]>([])
  const [pending, setPending] = useState<Spectrum[]>([])
  /** Hinweis: Dateien heißen anders als das Experiment (Stamm + Anzahl übernommener Spektren) */
  const [nameNote, setNameNote] = useState<{ stem: string; count: number } | null>(null)
  const cuvs = sortedCuvettes(exp)
  const times = [...new Set([...exp.conditions.times, ...exp.spectra.map((s) => s.time)])].sort((a, b) => a - b)
  const expected = `${exp.prefix}-${exp.name}`

  const store = (list: Spectrum[]) =>
    updateExp(exp.id, (e) => {
      for (const sp of list) {
        e.spectra = e.spectra.filter((s) => !(s.cuvetteNo === sp.cuvetteNo && s.time === sp.time))
        e.spectra.push(sp)
      }
    })

  async function handle(files: File[]) {
    const out: LogEntry[] = []
    const good: Spectrum[] = []
    const other: Spectrum[] = []
    const parsed: { sp: Spectrum; stem: string; belongs: boolean; replaced: boolean; inPlan: boolean }[] = []
    for (const f of files) {
      const p = parseFileName(f.name)
      if (!p) {
        out.push({ file: f.name, kind: 'err', msg: `Name passt nicht zum Muster ${expected}-V${exp.version}-K<Nr>-<Zeit>min` })
        continue
      }
      const bytes = new Uint8Array(await f.arrayBuffer())
      if (!bytes.length) {
        out.push({ file: f.name, kind: 'err', msg: 'Datei ist leer.' })
        continue
      }
      let sp: { x: number[]; y: number[] } | null = null
      const utf16 = (bytes[0] === 0xff && bytes[1] === 0xfe) || (bytes[0] === 0xfe && bytes[1] === 0xff)
      if (utf16) sp = parseAsciiSpectrum(new TextDecoder(bytes[0] === 0xff ? 'utf-16le' : 'utf-16be').decode(bytes))
      else if (isPerkinElmerSp(bytes) || looksBinary(bytes)) {
        if (!isPerkinElmerSp(bytes)) {
          out.push({ file: f.name, kind: 'err', msg: 'Binärdatei, aber keine PerkinElmer-.sp-Gerätedatei (Bild, Excel …?).' })
          continue
        }
        try {
          sp = parsePerkinElmerSp(bytes)
        } catch (err) {
          out.push({ file: f.name, kind: 'err', msg: `PerkinElmer-.sp-Datei nicht lesbar: ${err instanceof Error ? err.message : String(err)}` })
          continue
        }
      } else sp = parseAsciiSpectrum(new TextDecoder().decode(bytes))
      if (!sp) {
        out.push({ file: f.name, kind: 'err', msg: 'Keine zwei Zahlenspalten (Wellenlänge, Intensität) gefunden.' })
        continue
      }
      const spectrum: Spectrum = { cuvetteNo: p.cuvette, time: p.time, file: f.name, x: sp.x, y: sp.y }
      if (!cuvs.some((c) => c.no === p.cuvette)) {
        out.push({ file: f.name, kind: 'err', msg: `Küvette K${p.cuvette} gibt es in diesem Experiment nicht.` })
        continue
      }
      parsed.push({ sp: spectrum, stem: fileStem(p), belongs: fileBelongs(exp, p), replaced: exp.spectra.some((s) => s.cuvetteNo === p.cuvette && s.time === p.time), inPlan: exp.conditions.times.includes(p.time) })
    }
    // Fremder Name: übernehmen + Hinweis. Nur wenn Dateien aus mehreren Experimenten gemischt sind, erst nachfragen.
    const foreign = [...new Set(parsed.filter((x) => !x.belongs).map((x) => x.stem))]
    const mixed = foreign.length > 1 || (foreign.length === 1 && parsed.some((x) => x.belongs))
    for (const x of parsed) {
      if (x.belongs || !mixed) {
        out.push({ file: x.sp.file, kind: 'ok', msg: `K${x.sp.cuvetteNo}, ${x.sp.time} min${x.replaced ? ' (ersetzt)' : ''}${x.inPlan ? '' : ' – Zeitpunkt nicht im Plan'}` })
        good.push(x.sp)
      } else {
        out.push({ file: x.sp.file, kind: 'warn', msg: `gehört laut Name zu ${x.stem}` })
        other.push(x.sp)
      }
    }
    setNameNote(!mixed && foreign.length === 1 ? { stem: foreign[0], count: good.length } : null)
    if (good.length) store(good)
    setPending(other)
    setLog(out)
  }

  const okCount = log.filter((l) => l.kind === 'ok').length

  return (
    <div className="col">
      <Panel title="Messdaten hinzufügen" hint={`erwartet: ${fullName(exp)}-K1-0min.sp … (Zuordnung über den Dateinamen)`}>
        <div
          className={`drop ${over ? 'over' : ''}`}
          onDragOver={(e) => {
            e.preventDefault()
            setOver(true)
          }}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => {
            e.preventDefault()
            setOver(false)
            void filesFromDrop(e.dataTransfer).then(handle)
          }}
        >
          <div style={{ fontSize: 18, fontWeight: 600, marginBottom: 6 }}>Dateien hierher ziehen</div>
          <div className="small">
            einzelne Dateien oder ganzen Ordner · alle Küvetten und Zeiten auf einmal ·{' '}
            <label style={{ color: 'var(--accent)', cursor: 'pointer', textDecoration: 'underline' }}>
              oder auswählen
              <input
                type="file"
                multiple
                hidden
                onChange={(e) => {
                  const fs = [...(e.target.files ?? [])]
                  e.target.value = ''
                  void handle(fs)
                }}
              />
            </label>
          </div>
          <div className="small" style={{ marginTop: 8 }}>
            Liest PerkinElmer-.sp-Gerätedateien direkt (ohne Konvertieren) und ASCII-Spektren (zwei Spalten). Beispieldateien liegen im Ordner <span className="mono">PhotoMol/Demo-Messdaten</span> (für das Demo-Experiment V7).
          </div>
        </div>
        {log.length > 0 && (
          <div style={{ marginTop: 12 }}>
            <p className="small">
              <b>{okCount}</b> von {log.length} Dateien übernommen.
            </p>
            <div style={{ maxHeight: 220, overflow: 'auto' }}>
              {log
                .filter((l) => l.kind !== 'ok')
                .map((l, i) => (
                  <div key={i} className={`msg ${l.kind === 'warn' ? 'warn' : 'err'}`}>
                    <span className="mono">{l.file}</span>: {l.msg}
                  </div>
                ))}
            </div>
            {pending.length > 0 && (
              <div className="msg warn" style={{ marginTop: 8 }}>
                Die Dateien stammen laut Namen aus <b>mehreren Experimenten</b>. {pending.length} Datei(en) mit fremdem Namen wurden deshalb noch nicht übernommen.
                <div className="row" style={{ gap: 8, marginTop: 6 }}>
                  <button
                    className="btn small"
                    onClick={() => {
                      store(pending)
                      setPending([])
                      setLog((l) => l.map((x) => (x.kind === 'warn' ? { ...x, kind: 'ok' } : x)))
                    }}
                  >
                    Trotzdem hier übernehmen
                  </button>
                  <button
                    className="btn small"
                    onClick={() => {
                      setPending([])
                      setLog((l) => l.filter((x) => x.kind !== 'warn'))
                    }}
                  >
                    Verwerfen
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
        {nameNote && <NameNote exp={exp} stem={nameNote.stem} count={nameNote.count} onDone={() => setNameNote(null)} />}
        <div className="row" style={{ marginTop: 12 }}>
          <button
            className="btn"
            title="Erzeugt erfundene Spektren für alle Küvetten und Zeitpunkte"
            onClick={() => {
              if (exp.spectra.length && !window.confirm('Vorhandene Messdaten durch simulierte ersetzen?')) return
              const sp = simulateSpectra(exp, getState().settings, Date.now() % 100000)
              updateExp(exp.id, (e) => void (e.spectra = sp))
            }}
          >
            Demo: Messdaten simulieren
          </button>
          {exp.spectra.length > 0 && (
            <button className="btn danger" onClick={() => window.confirm('Alle Messdaten dieses Experiments löschen?') && updateExp(exp.id, (e) => void (e.spectra = []))}>
              Alle Messdaten löschen
            </button>
          )}
        </div>
      </Panel>

      <Panel title="Übersicht" hint={`${exp.spectra.length} von ${cuvs.length * exp.conditions.times.length} geplanten Spektren`}>
        <div className="tbl-wrap">
          <table className="tbl matrix">
            <thead>
              <tr>
                <th>Küvette</th>
                {times.map((t) => (
                  <th key={t} className="num" style={{ textAlign: 'center' }}>
                    {t} min{!exp.conditions.times.includes(t) && '*'}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {cuvs.map((cv) => (
                <tr key={cv.id} className={cv.irradiated ? '' : 'dark'}>
                  <td className="nowrap">
                    <b>K{cv.no}</b> {!cv.irradiated && <span className="small muted">dunkel</span>}
                  </td>
                  {times.map((t) => {
                    const sp = exp.spectra.find((s) => s.cuvetteNo === cv.no && s.time === t)
                    return (
                      <td key={t} className="cell">
                        {sp ? (
                          <span className="cell-ok" title={`${sp.file}\nKlicken zum Entfernen`} style={{ cursor: 'pointer' }} onClick={() => window.confirm(`${sp.file} entfernen?`) && updateExp(exp.id, (e) => void (e.spectra = e.spectra.filter((s) => s !== e.spectra.find((q) => q.cuvetteNo === cv.no && q.time === t))))}>
                            ✓
                          </span>
                        ) : (
                          <span className="cell-miss">–</span>
                        )}
                      </td>
                    )
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {times.some((t) => !exp.conditions.times.includes(t)) && <p className="small muted">* Zeitpunkt nicht im Plan, wird trotzdem ausgewertet.</p>}
      </Panel>
    </div>
  )
}

/** Hinweis nach dem Übernehmen: Dateien heißen anders als das Experiment. „OK“ merkt sich die Schreibweise, „Umbenennen“ übernimmt den Dateinamen. */
function NameNote({ exp, stem, count, onDone }: { exp: Experiment; stem: string; count: number; onDone: () => void }) {
  const target = nameFromStem(stem, exp.prefix)
  return (
    <div className="msg info" style={{ marginTop: 10 }}>
      Die Dateien heißen <b className="mono">{stem}</b>, dieses Experiment heißt <b className="mono">{fullName(exp)}</b>. {count} Spektren wurden trotzdem übernommen.
      <div className="row" style={{ gap: 8, marginTop: 6, flexWrap: 'wrap' }}>
        <button
          className="btn small primary"
          title="Diese Schreibweise für dieses Experiment merken – künftig kein Hinweis mehr"
          onClick={() => {
            updateExp(exp.id, (e) => void (e.acceptedFileNames = [...new Set([...(e.acceptedFileNames ?? []), stem])]))
            onDone()
          }}
        >
          OK
        </button>
        {target && (
          <button
            className="btn small"
            onClick={() => {
              const clash = getState().experiments.find((x) => x.id !== exp.id && x.prefix === target.prefix && x.name === target.name && x.version === target.version)
              if (clash) {
                toast(`Es gibt schon ein Experiment ${fullName(clash)} – bitte das andere zuerst umbenennen.`)
                return
              }
              updateExp(exp.id, (e) => {
                e.prefix = target.prefix
                e.name = target.name
                e.version = target.version
                e.acceptedFileNames = (e.acceptedFileNames ?? []).filter((x) => x !== stem)
              })
              toast(`Experiment heißt jetzt ${fullName(target)}.`)
              onDone()
            }}
          >
            Experiment umbenennen in {fullName(target)}
          </button>
        )}
      </div>
    </div>
  )
}

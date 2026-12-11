import { useMemo, useState } from 'react'
import { experimentalText, siTable, tableToCsv, tableToTsv } from '../../model/report.ts'
import { buildDataset, buildReport, cellText, colHeader, defaultDatasetDescription, defaultDatasetTitle, markdownToPlain, parseAuthors, tableCsv, tableTsv, type DatasetFigure, type Report } from '../../model/dataset.ts'
import { fileBelongs, fileStem, parseFileName } from '../../model/evaluate.ts'
import type { Experiment } from '../../model/types.ts'
import { fullName } from '../../model/util.ts'
import { makeZip } from '../../model/zip.ts'
import { download, updateExp, updateSettings, useApp } from '../../store.ts'
import { copyText, Panel, toast } from '../common.tsx'
import { Markdown } from '../Markdown.tsx'
import { PlotBox } from '../PlotBox.tsx'
import { expFigure, expQuantities, groupItems, quantitiesCaption, quantitiesFile, quantitiesTitle, setExpQuantities, spectraFigure, timeFigure } from '../figures.ts'
import { QuantityPicker } from '../QuantityPicker.tsx'
import { printSvg, svgToPng, WIDTH_CHOICES } from '../plot.ts'
import type { StepProps } from '../ExperimentView.tsx'
import { useEvaluation } from './Evaluation.tsx'
import { filesFromDrop } from './Data.tsx'

export function PublicationStep({ exp, plan }: StepProps) {
  const app = useApp()
  const ev = useEvaluation(exp, plan)
  const times = [...new Set(exp.spectra.map((s) => s.time))].sort((a, b) => a - b)
  const [tonT, setTonT] = useState<number>(times[times.length - 1] ?? 0)
  const [tofT, setTofT] = useState<number>(times.find((t) => t > 0) ?? 0)
  const [cuvNo, setCuvNo] = useState<number>(ev.cuvettes.find((c) => c.spectra.length)?.cuvette.no ?? 1)
  const groups = ev.groups.filter((g) => g.rows.length)
  const items = groupItems(groups)
  const table = siTable(exp, groups, tonT, tofT)
  const report = useMemo(() => buildReport(exp, plan, ev, app.settings), [exp, plan, ev, app.settings])
  const cuv = ev.cuvettes.find((c) => c.cuvette.no === cuvNo)
  const q1 = expQuantities(exp, 'tonTof')
  const q2 = expQuantities(exp, 'conversion')
  const w = app.settings.figureWidthCm

  return (
    <div className="col">
      <Panel
        title="Abbildungen"
        hint="SVG für die Weiterbearbeitung, PNG mit 600 dpi – beide in der gewählten Breite, Schrift bei jeder Breite gleich groß"
        right={
          <label className="small row">
            Breite der Abbildungen
            <select value={w} onChange={(e) => updateSettings((s) => void (s.figureWidthCm = Number(e.target.value)))}>
              {WIDTH_CHOICES.map((c) => (
                <option key={c.cm} value={c.cm}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
        }
      >
        {!groups.length ? (
          <p className="muted">Noch keine ausgewerteten Daten.</p>
        ) : (
          <div className="grid2">
            <PlotBox
              title={quantitiesTitle(q1)}
              fileName={`${fullName(exp)}_${quantitiesFile(q1)}`}
              options={timeFigure(items, q1)}
              {...expFigure(exp, 'tonTof')}
              extra={<QuantityPicker value={q1} onChange={(q) => setExpQuantities(exp, 'tonTof', q)} />}
            />
            <PlotBox
              title={quantitiesTitle(q2)}
              fileName={`${fullName(exp)}_${quantitiesFile(q2)}`}
              options={timeFigure(items, q2)}
              {...expFigure(exp, 'conversion')}
              extra={<QuantityPicker value={q2} onChange={(q) => setExpQuantities(exp, 'conversion', q)} />}
            />
            {cuv && (
              <PlotBox
                title="Emissionsspektren"
                fileName={`${fullName(exp)}-K${cuvNo}_spektren`}
                options={spectraFigure(cuv)}
                {...expFigure(exp, 'spectra')}
                note="Gilt für die Spektren aller Küvetten dieses Experiments."
                extra={
                  <select value={cuvNo} onChange={(e) => setCuvNo(Number(e.target.value))}>
                    {ev.cuvettes
                      .filter((c) => c.spectra.length)
                      .map((c) => (
                        <option key={c.cuvette.no} value={c.cuvette.no}>
                          K{c.cuvette.no}
                        </option>
                      ))}
                  </select>
                }
              />
            )}
          </div>
        )}
        <p className="small muted">PDF-Export kommt mit der Desktop-App. Mehrere Experimente in einem Diagramm: <a href="#/vergleich">Vergleiche</a>.</p>
      </Panel>

      <AllDataPanel exp={exp} report={report} />

      <Panel
        title="Kurztabelle für die Supporting Information"
        hint="ein Wert pro Gruppe – alle Werte stehen oben unter „Alle Daten“"
        right={
          <>
            <label className="small row">
              TON bei
              <select value={tonT} onChange={(e) => setTonT(Number(e.target.value))}>
                {times.map((t) => (
                  <option key={t} value={t}>
                    {t} min
                  </option>
                ))}
              </select>
            </label>
            <label className="small row">
              TOF bei
              <select value={tofT} onChange={(e) => setTofT(Number(e.target.value))}>
                {times.filter((t) => t > 0).map((t) => (
                  <option key={t} value={t}>
                    {t} min
                  </option>
                ))}
              </select>
            </label>
            <button className="btn small" onClick={() => copyText(tableToTsv(table), 'Tabelle')} title="Zum Einfügen in Word/Excel">
              Kopieren
            </button>
            <button className="btn small" onClick={() => download(`${fullName(exp)}_SI.csv`, tableToCsv(table), 'text/csv')}>
              CSV
            </button>
          </>
        }
      >
        <div className="tbl-wrap">
          <table className="tbl">
            <thead>
              <tr>
                {table.header.map((h) => (
                  <th key={h}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {table.rows.map((r, i) => (
                <tr key={i}>
                  {r.map((c, j) => (
                    <td key={j}>{c}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!table.rows.length && <p className="muted">Noch keine Daten.</p>}
      </Panel>

      <ExperimentalPanel exp={exp} report={report} template={app.settings.experimentalTemplate} />

      <DatasetPanel {...{ exp, plan, report }} />
    </div>
  )
}

// ---------- Alle Daten ----------

const TABLE_NAMES = ['Pipettierschema', 'Zusammensetzung je Küvette', 'Stammlösungen', 'Mittelwerte je Gruppe und Zeit', 'Einzelwerte je Küvette und Zeit']
const TABLE_ORDER = [3, 4, 1, 0, 2]

function AllDataPanel({ exp, report }: { exp: Experiment; report: Report }) {
  const [which, setWhich] = useState(3)
  const t = report.tables[which]
  const base = t.file.split('/').pop()!.replace('.csv', '')
  return (
    <Panel
      title="Alle Daten"
      hint="jede Zeit, jede Küvette – CSV mit Komma und Dezimalpunkt (für Origin, Python, Repository)"
      right={
        <>
          <select value={which} onChange={(e) => setWhich(Number(e.target.value))}>
            {TABLE_ORDER.map((i) => (
              <option key={i} value={i}>
                {TABLE_NAMES[i]}
              </option>
            ))}
          </select>
          <button className="btn small" onClick={() => copyText(tableTsv(t), 'Tabelle')} title="Tabulator-getrennt, zum Einfügen in Excel/Origin">
            Kopieren
          </button>
          <button className="btn small" onClick={() => download(`${fullName(exp)}_${base}.csv`, tableCsv(t), 'text/csv')} title="volle Genauigkeit">
            CSV
          </button>
        </>
      }
    >
      <p className="small muted" style={{ marginTop: 0 }}>
        {t.desc} Anzeige gerundet, CSV mit voller Genauigkeit.
      </p>
      <div className="tbl-wrap" style={{ maxHeight: 420, overflow: 'auto' }}>
        <table className="tbl compact sticky">
          <thead>
            <tr>
              {t.cols.map((c) => (
                <th key={c.key} title={c.desc} className={c.digits !== undefined ? 'num' : ''}>
                  {colHeader(c)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {t.rows.map((r, i) => (
              <tr key={i}>
                {r.map((c, j) => (
                  <td key={j} className={t.cols[j].digits !== undefined ? 'num' : ''}>
                    {cellText(c, t.cols[j])}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!t.rows.length && <p className="muted">Noch keine Daten.</p>}
    </Panel>
  )
}

// ---------- Experimentalteil ----------

function MissingList({ items }: { items: string[] }) {
  if (!items.length) return null
  return (
    <div className="msg warn">
      <b>Noch offen</b> – im Text gelb als [fill in: …] markiert. Ergänzen unter{' '}
      <a href="#/einstellungen/publikation">Einstellungen → Publikation & Daten</a> bzw. <a href="#/einstellungen/stoffe">Stoffbibliothek</a>, oder später direkt im Text.
      <ul style={{ margin: '6px 0 0', paddingLeft: 20 }}>
        {items.map((m) => (
          <li key={m}>{m}</li>
        ))}
      </ul>
    </div>
  )
}

function ExperimentalPanel({ exp, report, template }: { exp: Experiment; report: Report; template: string }) {
  const [mode, setMode] = useState<'detail' | 'short'>('detail')
  const short = experimentalText(template, exp)
  return (
    <Panel
      title="Experimentalteil"
      hint="ohne KI, nur aus den Daten des Experiments"
      right={
        <>
          <div className="seg">
            <button className={mode === 'detail' ? 'active' : ''} onClick={() => setMode('detail')}>
              Ausführlich
            </button>
            <button className={mode === 'short' ? 'active' : ''} onClick={() => setMode('short')}>
              Kurz (Vorlage)
            </button>
          </div>
          {mode === 'detail' ? (
            <>
              <button className="btn small" onClick={() => copyText(markdownToPlain(report.experimental), 'Text')} title="als normaler Text, z. B. für Word">
                Kopieren
              </button>
              <button className="btn small primary" onClick={() => download(`${fullName(exp)}_experimental.md`, report.markdown, 'text/markdown')} title="Experimentalteil und alle Tabellen">
                .md herunterladen
              </button>
            </>
          ) : (
            <>
              <a className="small" href="#/einstellungen/vorlage">
                Vorlage bearbeiten
              </a>
              <button className="btn small" onClick={() => copyText(short, 'Text')}>
                Kopieren
              </button>
            </>
          )}
        </>
      }
    >
      {mode === 'detail' ? (
        <>
          <MissingList items={report.missing} />
          <Markdown text={report.experimental} />
          <p className="small muted">Die .md-Datei enthält diesen Text und alle Tabellen (Pipettierschema, Zusammensetzung, Stammlösungen, Mittelwerte, Einzelwerte).</p>
        </>
      ) : (
        <p style={{ lineHeight: 1.6, margin: 0 }}>{short}</p>
      )}
    </Panel>
  )
}

// ---------- Datenpaket (FAIR) ----------

interface Original {
  name: string
  data: Uint8Array
}

function DatasetPanel({ exp, plan, report }: { exp: Experiment; plan: StepProps['plan']; report: Report }) {
  const app = useApp()
  const ev = useEvaluation(exp, plan)
  const [originals, setOriginals] = useState<Original[]>([])
  const [skipped, setSkipped] = useState<(Original & { why: string })[]>([])
  const [over, setOver] = useState(false)
  const [busy, setBusy] = useState(false)
  const meta = app.settings.publication
  const authors = parseAuthors(meta.authors)
  const title = exp.dataset?.title ?? ''
  const desc = exp.dataset?.description ?? ''

  const setDs = (k: 'title' | 'description', v: string) =>
    updateExp(exp.id, (e) => {
      e.dataset = { ...(e.dataset ?? {}), [k]: v || undefined }
    })

  async function addFiles(files: File[]) {
    const ok: Original[] = []
    const skip: (Original & { why: string })[] = []
    for (const f of files) {
      const p = parseFileName(f.name)
      const o = { name: f.name, data: new Uint8Array(await f.arrayBuffer()) }
      if (!p) skip.push({ ...o, why: 'Name passt nicht zum Muster …-K<Nr>-<Zeit>min' })
      // gehört dazu: genau diese Datei wurde als Messdaten eingelesen, oder der Name passt (auch akzeptierte Schreibweise)
      else if (!exp.spectra.some((s) => s.file === f.name) && !fileBelongs(exp, p)) skip.push({ ...o, why: `gehört zu ${fileStem(p)}` })
      else ok.push(o)
    }
    keep(ok)
    setSkipped(skip)
  }
  const keep = (list: Original[]) => setOriginals((prev) => [...prev.filter((x) => !list.some((o) => o.name === x.name)), ...list].sort((a, b) => a.name.localeCompare(b.name)))

  const covered = exp.spectra.filter((sp) =>
    originals.some((o) => {
      const p = parseFileName(o.name)
      return p?.cuvette === sp.cuvetteNo && p.time === sp.time
    }),
  ).length
  const pre: string[] = []
  if (!authors.length) pre.push('Autor:innen')
  if (!meta.license.trim()) pre.push('Lizenz')
  if (!meta.keywords.trim()) pre.push('Schlagwörter')

  async function build() {
    setBusy(true)
    try {
      const groups = ev.groups.filter((g) => g.rows.length)
      const items = groupItems(groups)
      const figs: DatasetFigure[] = []
      const n = fullName(exp)
      const wcm = app.settings.figureWidthCm
      const addFig = async (file: string, title: string, svg: string, png: boolean) => {
        figs.push({ file: `${file}.svg`, title: `${title} (vector graphic, ${wcm} cm wide)`, data: svg })
        if (png) figs.push({ file: `${file}.png`, title: `${title} (PNG, 600 dpi, ${wcm} cm wide)`, data: new Uint8Array(await (await svgToPng(svg, wcm)).arrayBuffer()) })
      }
      if (groups.length) {
        // beide Zeitverlauf-Abbildungen mit der gewählten Kombination (TON/TOF/Umsatz/c(NADH))
        for (const id of ['tonTof', 'conversion'] as const) {
          const qs = expQuantities(exp, id)
          await addFig(`${n}_${quantitiesFile(qs)}`, quantitiesCaption(qs), printSvg(timeFigure(items, qs), exp.figures?.[id], wcm), true)
        }
      }
      for (const c of ev.cuvettes.filter((x) => x.spectra.length)) await addFig(`${n}-K${c.cuvette.no}_spectra`, `Emission spectra of cuvette K${c.cuvette.no}`, printSvg(spectraFigure(c), exp.figures?.spectra, wcm), false)
      const ds = await buildDataset({
        exp,
        plan,
        ev,
        settings: app.settings,
        figures: figs,
        originals,
        title: title || defaultDatasetTitle(exp),
        description: desc || defaultDatasetDescription(exp),
      })
      const zip = makeZip(ds.entries)
      download(`${ds.root}.zip`, new Blob([zip as BlobPart], { type: 'application/zip' }))
      toast(`Datenpaket mit ${ds.entries.length} Dateien erstellt`)
    } catch (e) {
      console.error(e)
      toast('Datenpaket konnte nicht erstellt werden')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Panel title="Datenpaket für ein Repository (FAIR)" hint="z. B. Zenodo – Rohdaten, Zwischenergebnisse und Beschreibung als ZIP">
      <div className="grid2" style={{ alignItems: 'start' }}>
        <div className="col" style={{ gap: 10 }}>
          <label className="field">
            Titel des Datensatzes
            <input value={title} placeholder={defaultDatasetTitle(exp)} onChange={(e) => setDs('title', e.target.value)} />
          </label>
          <label className="field">
            Beschreibung (Englisch)
            <textarea style={{ minHeight: 130 }} value={desc} placeholder={defaultDatasetDescription(exp)} onChange={(e) => setDs('description', e.target.value)} />
          </label>
          <p className="small muted" style={{ margin: 0 }}>
            Leer = grauer Vorschlag aus den Daten. Autor:innen, Lizenz ({meta.license || '–'}) und Schlagwörter: <a href="#/einstellungen/publikation">Einstellungen → Publikation & Daten</a>.
          </p>
          {pre.length > 0 && <div className="msg warn">Fehlt noch: {pre.join(', ')}</div>}
          <MissingList items={report.missing} />
        </div>
        <div className="col" style={{ gap: 10 }}>
          <div
            className={`drop ${over ? 'over' : ''}`}
            style={{ padding: 18 }}
            onDragOver={(e) => {
              e.preventDefault()
              setOver(true)
            }}
            onDragLeave={() => setOver(false)}
            onDrop={(e) => {
              e.preventDefault()
              setOver(false)
              void filesFromDrop(e.dataTransfer).then(addFiles)
            }}
          >
            <div style={{ fontWeight: 600, marginBottom: 4 }}>Original-Messdateien hierher ziehen</div>
            <div className="small">
              .sp-Dateien und/oder konvertierte ASCII-Dateien, auch ganzer Ordner · werden unverändert nach <span className="mono">raw/</span> kopiert ·{' '}
              <label style={{ color: 'var(--accent)', cursor: 'pointer', textDecoration: 'underline' }}>
                auswählen
                <input
                  type="file"
                  multiple
                  hidden
                  onChange={(e) => {
                    const fs = [...(e.target.files ?? [])]
                    e.target.value = ''
                    void addFiles(fs)
                  }}
                />
              </label>
            </div>
          </div>
          {originals.length > 0 ? (
            <div className="row small">
              <span>
                <b>{originals.length}</b> Dateien ({(originals.reduce((a, o) => a + o.data.length, 0) / 1e6).toFixed(1)} MB), passend zu {covered} von {exp.spectra.length} Spektren
              </span>
              <button className="btn small" onClick={() => setOriginals([])}>
                entfernen
              </button>
            </div>
          ) : (
            <p className="small muted" style={{ margin: 0 }}>
              Ohne Originale enthält das Paket die eingelesenen Spektren als CSV (gleiche Werte, ohne Kopfzeilen des Geräts). Die Originale werden nicht im Browser gespeichert – beim nächsten Öffnen erneut hineinziehen.
            </p>
          )}
          {skipped.length > 0 && (
            <div className="msg warn" style={{ maxHeight: 120, overflow: 'auto' }}>
              <div className="row">
                <span>Nicht übernommen ({skipped.length}):</span>
                <button
                  className="btn small"
                  title="z. B. Ausgaben deiner Skripte oder Kalibrierdaten – landen ebenfalls unverändert in raw/"
                  onClick={() => {
                    keep(skipped)
                    setSkipped([])
                  }}
                >
                  Trotzdem hinzufügen
                </button>
              </div>
              {skipped.map((s) => (
                <div key={s.name} className="small">
                  <span className="mono">{s.name}</span>: {s.why}
                </div>
              ))}
            </div>
          )}
          <div className="small">
            <b>Inhalt des ZIP</b>
            <ul style={{ margin: '4px 0', paddingLeft: 20, lineHeight: 1.5 }}>
              <li>
                <span className="mono">README.md</span> – Übersicht, Dateiliste, Bedeutung jeder Spalte (Englisch)
              </li>
              <li>
                <span className="mono">experimental.md</span> – ausführlicher Experimentalteil mit allen Tabellen
              </li>
              <li>
                <span className="mono">raw/</span> – Originaldateien {originals.length ? `(${originals.length})` : '(keine hinzugefügt)'}
              </li>
              <li>
                <span className="mono">spectra/</span> – {exp.spectra.length} Spektren als CSV
              </li>
              <li>
                <span className="mono">processed/</span> – Einzelwerte, Mittelwerte, Zusammensetzung, Pipettierschema, Stammlösungen, Kalibrierung
              </li>
              <li>
                <span className="mono">figures/</span> – Abbildungen als SVG und PNG (mit deinen Anpassungen)
              </li>
              <li>
                <span className="mono">experiment.json</span>, <span className="mono">metadata.json</span>, <span className="mono">MANIFEST-sha256.txt</span> – maschinenlesbar, Prüfsummen
              </li>
            </ul>
          </div>
          <div className="row">
            <button className="btn primary" disabled={busy} onClick={() => void build()}>
              {busy ? 'Wird erstellt …' : 'Datenpaket (ZIP) herunterladen'}
            </button>
          </div>
        </div>
      </div>
    </Panel>
  )
}

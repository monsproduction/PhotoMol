import { useEffect, useMemo, useState } from 'react'
import { researchPlanBlocks, researchPlanHtml, siTable, type ResearchPlanParts, type RpBlock } from '../../model/report.ts'
import type { FigureStyle } from '../../model/types.ts'
import { fullName } from '../../model/util.ts'
import { desk, isDesktop, type ChemotionCollection, type ChemotionState } from '../../desktopStore.ts'
import { download, useApp } from '../../store.ts'
import { Messages, Panel } from '../common.tsx'
import { expQuantities, groupItems, quantitiesTitle, spectraFigure, timeFigure } from '../figures.ts'
import { plotSvg, printSvg, svgToPng, type PlotOptions } from '../plot.ts'
import type { StepProps } from '../ExperimentView.tsx'
import { useEvaluation } from './Evaluation.tsx'

type FigDef = { title: string; options: PlotOptions; style?: FigureStyle }

export function ChemotionStep({ exp, plan }: StepProps) {
  const app = useApp()
  const ev = useEvaluation(exp, plan)
  const [parts, setParts] = useState<ResearchPlanParts>({ plan: true, figures: true, tables: true })
  const [sent, setSent] = useState(false)
  const groups = ev.groups.filter((g) => g.rows.length)
  const times = [...new Set(exp.spectra.map((s) => s.time))].sort((a, b) => a - b)

  const { figs, table } = useMemo(() => {
    const items = groupItems(groups)
    const fs = exp.figures ?? {}
    const figs: FigDef[] = groups.length
      ? [
          { title: quantitiesTitle(expQuantities(exp, 'tonTof')), options: timeFigure(items, expQuantities(exp, 'tonTof')), style: fs.tonTof },
          ...(exp.showConversion ? [{ title: quantitiesTitle(expQuantities(exp, 'conversion')), options: timeFigure(items, expQuantities(exp, 'conversion')), style: fs.conversion }] : []),
          ...ev.cuvettes.filter((c) => c.spectra.length).map((c) => ({ title: `Spektren K${c.cuvette.no}`, options: spectraFigure(c), style: fs.spectra })),
        ]
      : []
    const table = groups.length ? siTable(exp, groups, times[times.length - 1] ?? 0, times.find((t) => t > 0) ?? 0) : null
    return { figs, table }
  }, [exp, groups, ev, times])

  const html = useMemo(
    () => researchPlanHtml(exp, plan, app.settings.pipettes, parts, table, figs.map((f) => ({ title: f.title, svg: plotSvg(f.options, f.style) }))),
    [exp, plan, app.settings.pipettes, parts, table, figs],
  )

  const missing: string[] = []
  if (plan.vessels.some((v) => v.usesSuggested)) missing.push('Nicht alle Einwaagen sind eingetragen (im Plan stehen Vorschläge).')
  if (!exp.spectra.length) missing.push('Noch keine Messdaten – Abbildungen und Ergebnisse fehlen.')
  if (!exp.results.trim()) missing.push('Kein Fazit eingetragen (Schritt „Fragestellung“, Feld „Ergebnis / Fazit“).')

  /** Inhalt für Chemotion: dieselben Bausteine wie die Vorschau; Abbildungen als PNG (300 dpi, gewählte Breite) */
  const buildFields = async () => {
    const wcm = app.settings.figureWidthCm
    const blocks: RpBlock[] = researchPlanBlocks(exp, plan, app.settings.pipettes, parts, table, figs.map((f, i) => ({ title: f.title, svg: String(i) })))
    const fields: unknown[] = []
    for (const b of blocks) {
      if (b.t === 'text') fields.push({ type: 'richtext', segs: b.segs })
      else if (b.t === 'table') fields.push({ type: 'table', header: b.table.header, rows: b.table.rows })
      else {
        const f = figs[Number(b.svg)]
        const png = new Uint8Array(await (await svgToPng(printSvg(f.options, f.style, wcm), wcm, 300)).arrayBuffer())
        fields.push({ type: 'richtext', segs: [{ text: f.title, bold: true }, { text: '\n' }] })
        fields.push({ type: 'image', title: f.title, png })
      }
    }
    return fields
  }

  return (
    <div className="col">
      <Panel title="Research Plan für Chemotion" hint="so wird er angelegt">
        <div className="row">
          <label className="check">
            <input type="checkbox" checked={parts.plan} onChange={(e) => setParts({ ...parts, plan: e.target.checked })} /> Planungstext (Stammlösungen, Küvetten)
          </label>
          <label className="check">
            <input type="checkbox" checked={parts.figures} onChange={(e) => setParts({ ...parts, figures: e.target.checked })} /> Abbildungen
          </label>
          <label className="check">
            <input type="checkbox" checked={parts.tables} onChange={(e) => setParts({ ...parts, tables: e.target.checked })} /> Ergebnistabelle
          </label>
          <span className="muted small">Rohdaten (.sp) werden nicht hochgeladen.</span>
        </div>
        <Messages items={missing} />
        {isDesktop ? (
          <ChemotionUpload name={fullName(exp)} buildFields={buildFields} empty={!parts.plan && !parts.tables && !(parts.figures && figs.length)} />
        ) : (
          <>
            <div className="row" style={{ marginTop: 10 }}>
              <button className="btn primary" onClick={() => setSent(true)}>
                Nach Chemotion hochladen …
              </button>
              <button className="btn" onClick={() => download(`${fullName(exp)}_ResearchPlan.html`, `<!DOCTYPE html><meta charset="utf-8"><title>${fullName(exp)}</title><body style="font-family:Helvetica,Arial">${html}</body>`, 'text/html')}>
                Vorschau als HTML speichern
              </button>
            </div>
            {sent && (
              <div className="msg info">
                <b>Browser-Prototyp: Es wurde nichts gesendet.</b> Das Hochladen geht nur in der Desktop-App (Anmeldung am Chemotion-Server, Collection wählen, Research Plan „{fullName(exp)}“ anlegen).
              </div>
            )}
          </>
        )}
      </Panel>
      <div>
        <div className="rp-head">📋 {fullName(exp)}</div>
        <div className="rp" style={{ borderTopLeftRadius: 0, borderTopRightRadius: 0 }} dangerouslySetInnerHTML={{ __html: html }} />
      </div>
    </div>
  )
}

/** Desktop-App: Anmeldung, Collection, Hochladen (Token bleibt im Hauptprozess) */
function ChemotionUpload({ name, buildFields, empty }: { name: string; buildFields: () => Promise<unknown[]>; empty: boolean }) {
  const [st, setSt] = useState<ChemotionState | null>(null)
  const [server, setServer] = useState('')
  const [user, setUser] = useState('')
  const [password, setPassword] = useState('')
  const [remember, setRemember] = useState(false)
  const [cols, setCols] = useState<ChemotionCollection[] | null>(null)
  const [colId, setColId] = useState<number | null>(null)
  const [confirmShared, setConfirmShared] = useState(false)
  const [busy, setBusy] = useState('')
  const [err, setErr] = useState('')
  const [done, setDone] = useState<{ url: string; collection: string; images: number } | null>(null)
  const api = desk!.chemotion

  useEffect(() => {
    void api.state().then((r) => {
      if (!r.ok) return
      setSt(r.value)
      setServer((s) => s || r.value.server)
      setUser((u) => u || r.value.user)
    })
  }, [api])

  useEffect(() => {
    if (!st?.loggedIn) return
    void api.collections().then((r) => {
      if (r.ok) {
        setCols(r.value)
        setColId((c) => c ?? r.value.find((x) => !x.shared)?.id ?? r.value[0]?.id ?? null)
      } else {
        setErr(r.error)
        void api.state().then((s) => s.ok && setSt(s.value))
      }
    })
  }, [st?.loggedIn, api])

  const col = cols?.find((c) => c.id === colId)

  if (!st) return <p className="small muted">Chemotion wird geprüft …</p>

  if (!st.loggedIn)
    return (
      <form
        className="form chem-login"
        onSubmit={async (e) => {
          e.preventDefault()
          setErr('')
          setBusy('Anmelden …')
          const r = await api.login(server, user, password, remember)
          setBusy('')
          setPassword('')
          if (r.ok) setSt(r.value)
          else setErr(r.error)
        }}
      >
        <label className="field">
          Chemotion-Server
          <input value={server} placeholder="https://chemotion.uni-beispiel.de" onChange={(e) => setServer(e.target.value)} />
        </label>
        <label className="field">
          Benutzername (Kürzel oder E-Mail)
          <input value={user} autoComplete="username" onChange={(e) => setUser(e.target.value)} />
        </label>
        <label className="field">
          Passwort
          <input type="password" value={password} autoComplete="current-password" onChange={(e) => setPassword(e.target.value)} />
        </label>
        <label className="check">
          <input type="checkbox" checked={remember} disabled={!st.persistent} onChange={(e) => setRemember(e.target.checked)} /> Angemeldet bleiben (verschlüsselt im System gespeichert)
        </label>
        <div className="row" style={{ gap: 8 }}>
          <button className="btn primary" disabled={!!busy || !server || !user || !password}>
            {busy || 'Bei Chemotion anmelden'}
          </button>
          <span className="small muted">Das Passwort wird nicht gespeichert.</span>
        </div>
        {err && <div className="msg err">{err}</div>}
      </form>
    )

  return (
    <div className="col" style={{ gap: 8, marginTop: 10 }}>
      <div className="row small" style={{ gap: 8 }}>
        Angemeldet als <b>{st.name || st.user}</b> bei {new URL(st.server).host}
        <button
          className="btn small"
          onClick={async () => {
            const r = await api.logout()
            if (r.ok) setSt(r.value)
            setCols(null)
            setDone(null)
          }}
        >
          Abmelden
        </button>
      </div>
      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
        <label className="field" style={{ minWidth: 280 }}>
          Collection
          <select value={colId ?? ''} onChange={(e) => (setColId(Number(e.target.value)), setConfirmShared(false))}>
            {(cols ?? []).map((c) => (
              <option key={c.id} value={c.id}>
                {c.path}
                {c.shared ? ' (geteilt)' : ''}
              </option>
            ))}
          </select>
        </label>
        {col?.shared && (
          <label className="check">
            <input type="checkbox" checked={confirmShared} onChange={(e) => setConfirmShared(e.target.checked)} /> Geteilte Collection – alle mit Zugriff sehen den Plan sofort. Trotzdem senden.
          </label>
        )}
      </div>
      <div className="row" style={{ gap: 8 }}>
        <button
          className="btn primary"
          disabled={!!busy || !col || empty || (col.shared && !confirmShared)}
          onClick={async () => {
            setErr('')
            setDone(null)
            try {
              setBusy('Abbildungen werden vorbereitet …')
              const fields = await buildFields()
              setBusy('Wird gesendet …')
              const r = await api.sendPlan({ collectionId: col!.id, name, fields, confirmShared })
              if (r.ok) setDone(r.value)
              else {
                setErr(r.error)
                void api.state().then((s) => s.ok && setSt(s.value))
              }
            } catch (e) {
              setErr(e instanceof Error ? e.message : String(e))
            } finally {
              setBusy('')
            }
          }}
        >
          {busy || `Research Plan „${name}“ hochladen …`}
        </button>
      </div>
      {err && <div className="msg err">{err}</div>}
      {done && (
        <div className="msg info">
          Research Plan angelegt in <b>{done.collection}</b> ({done.images} Abbildungen).{' '}
          <button className="btn small" onClick={() => void api.open(done.url)}>
            In Chemotion öffnen
          </button>
        </div>
      )}
    </div>
  )
}

import { chooseDataDir, desk, isDesktop, useDesktopStatus } from '../desktopStore.ts'
import { UpdatesPanel } from './Updates.tsx'
import { useState } from 'react'
import { ROLE_NAMES, ROLES, type Pipette, type PublicationMeta, type Role, type Substance } from '../model/types.ts'
import { DEFAULT_TEMPLATE } from '../model/factory.ts'
import { parseNum, uid } from '../model/util.ts'
import { replaceState, updateSettings, useApp } from '../store.ts'
import { emptyState } from '../model/factory.ts'
import { go } from '../App.tsx'
import { confirmDelete, Num, NumReq, Panel, toast } from './common.tsx'
import { exportAll, importFile, loadDemo, removeDemo } from './actions.ts'

const TABS = [
  { id: 'stoffe', name: 'Stoffbibliothek' },
  { id: 'pipetten', name: 'Pipetten' },
  { id: 'kalibrierung', name: 'Kalibrierung & Auswertung' },
  { id: 'standard', name: 'Standardwerte' },
  { id: 'vorlage', name: 'Vorlage Experimentalteil' },
  { id: 'publikation', name: 'Publikation & Daten' },
  { id: 'daten', name: 'Daten' },
]

export function SettingsPage({ tab }: { tab?: string }) {
  const t = TABS.find((x) => x.id === tab)?.id ?? 'stoffe'
  return (
    <div className="col">
      <h1>Einstellungen</h1>
      <div className="steps">
        {TABS.map((x) => (
          <button key={x.id} className={x.id === t ? 'active' : ''} onClick={() => go({ page: 'settings', tab: x.id })}>
            {x.name}
          </button>
        ))}
      </div>
      {t === 'stoffe' && <SubstancesTab />}
      {t === 'pipetten' && <PipettesTab />}
      {t === 'kalibrierung' && <CalibrationTab />}
      {t === 'standard' && <DefaultsTab />}
      {t === 'vorlage' && <TemplateTab />}
      {t === 'publikation' && <PublicationTab />}
      {t === 'daten' && <DataTab />}
    </div>
  )
}

function SubstancesTab() {
  const app = useApp()
  const setSub = (id: string, fn: (s: Substance) => void) => updateSettings((s) => fn(s.substances.find((x) => x.id === id)!))
  return (
    <Panel title="Stoffbibliothek" hint="Experimente speichern eine Kopie – Änderungen hier wirken nur auf neu hinzugefügte Stoffe">
      <div className="tbl-wrap">
        <table className="tbl">
          <thead>
            <tr>
              <th>Name</th>
              <th className="num">M / g/mol</th>
              <th>Rolle</th>
              <th>Zustand</th>
              <th className="num">Dichte / g/mL</th>
              <th className="num">pKa</th>
              <th title="für Experimentalteil und Datenpaket">CAS</th>
              <th title="für Experimentalteil und Datenpaket">Hersteller</th>
              <th title="für Experimentalteil und Datenpaket">Reinheit</th>
              <th>Notiz</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {app.settings.substances.map((s) => (
              <tr key={s.id}>
                <td>
                  <input value={s.name} onChange={(e) => setSub(s.id, (x) => void (x.name = e.target.value))} />
                </td>
                <td className="num">
                  <NumReq value={s.mw} onChange={(v) => setSub(s.id, (x) => void (x.mw = v))} />
                </td>
                <td>
                  <select value={s.role} onChange={(e) => setSub(s.id, (x) => void (x.role = e.target.value as Role))}>
                    {ROLES.map((r) => (
                      <option key={r} value={r}>
                        {ROLE_NAMES[r]}
                      </option>
                    ))}
                  </select>
                </td>
                <td>
                  <select value={s.state} onChange={(e) => setSub(s.id, (x) => void (x.state = e.target.value as Substance['state']))}>
                    <option value="fest">fest</option>
                    <option value="flüssig">flüssig</option>
                  </select>
                </td>
                <td className="num">
                  <Num value={s.density} onChange={(v) => setSub(s.id, (x) => void (x.density = v))} />
                </td>
                <td className="num">
                  <Num value={s.pKa} onChange={(v) => setSub(s.id, (x) => void (x.pKa = v))} />
                </td>
                <td>
                  <input value={s.cas ?? ''} style={{ width: 100 }} placeholder="z. B. 50-81-7" onChange={(e) => setSub(s.id, (x) => void (x.cas = e.target.value || undefined))} />
                </td>
                <td>
                  <input value={s.supplier ?? ''} style={{ width: 120 }} placeholder="z. B. Sigma-Aldrich" onChange={(e) => setSub(s.id, (x) => void (x.supplier = e.target.value || undefined))} />
                </td>
                <td>
                  <input value={s.purity ?? ''} style={{ width: 90 }} placeholder="z. B. ≥ 99 %" onChange={(e) => setSub(s.id, (x) => void (x.purity = e.target.value || undefined))} />
                </td>
                <td>
                  <input value={s.note ?? ''} style={{ width: 220 }} onChange={(e) => setSub(s.id, (x) => void (x.note = e.target.value))} />
                </td>
                <td>
                  <button className="icon" onClick={() => confirmDelete(s.name) && updateSettings((st) => void (st.substances = st.substances.filter((x) => x.id !== s.id)))}>
                    ✕
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!app.settings.substances.length && <p className="muted">Die Bibliothek ist leer.</p>}
      <button className="btn" style={{ marginTop: 10 }} onClick={() => updateSettings((s) => void s.substances.push({ id: uid(), name: '', mw: 0, role: 'PS', state: 'fest' }))}>
        + Stoff
      </button>
    </Panel>
  )
}

function PipettesTab() {
  const app = useApp()
  const setP = (id: string, fn: (p: Pipette) => void) => updateSettings((s) => fn(s.pipettes.find((x) => x.id === id)!))
  return (
    <Panel title="Pipetten" hint="PhotoMol teilt Volumina auf möglichst wenige gleich große Schritte mit der kleinsten passenden Pipette auf. Hamilton-Spritzen werden für Eindampf-Aliquote benutzt.">
      <table className="tbl">
        <thead>
          <tr>
            <th>Name</th>
            <th>Art</th>
            <th className="num">von / µL</th>
            <th className="num">bis / µL</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {app.settings.pipettes.map((p) => (
            <tr key={p.id}>
              <td>
                <input value={p.name} onChange={(e) => setP(p.id, (x) => void (x.name = e.target.value))} />
              </td>
              <td>
                <select value={p.type} onChange={(e) => setP(p.id, (x) => void (x.type = e.target.value as Pipette['type']))}>
                  <option value="Pipette">Pipette (Eppendorf)</option>
                  <option value="Hamilton">Hamilton-Spritze</option>
                </select>
              </td>
              <td className="num">
                <NumReq value={p.minUL} onChange={(v) => setP(p.id, (x) => void (x.minUL = v))} />
              </td>
              <td className="num">
                <NumReq value={p.maxUL} onChange={(v) => setP(p.id, (x) => void (x.maxUL = v))} />
              </td>
              <td>
                <button className="icon" onClick={() => updateSettings((s) => void (s.pipettes = s.pipettes.filter((x) => x.id !== p.id)))}>
                  ✕
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {!app.settings.pipettes.length && <p className="muted">Keine Pipetten hinterlegt – Volumina werden dann nicht aufgeteilt.</p>}
      <button className="btn" style={{ marginTop: 10 }} onClick={() => updateSettings((s) => void s.pipettes.push({ id: uid(), name: 'P1000', type: 'Pipette', minUL: 100, maxUL: 1000 }))}>
        + Pipette
      </button>
    </Panel>
  )
}

function CalibrationTab() {
  const app = useApp()
  const c = app.settings.calibration
  return (
    <Panel title="NADH-Kalibrierung" hint="gilt für neu angelegte Experimente; bestehende behalten ihre Kopie (dort „übernehmen“ möglich)">
      <p>c(NADH) / µM = a · I² + b · I + c</p>
      <div className="row">
        a <Num className="wide" value={c.a} onChange={(v) => updateSettings((s) => void (s.calibration.a = v ?? 0))} />
        b <Num className="wide" value={c.b} onChange={(v) => updateSettings((s) => void (s.calibration.b = v ?? 0))} />
        c <Num className="wide" value={c.c} onChange={(v) => updateSettings((s) => void (s.calibration.c = v ?? 0))} />
      </div>
      <label className="field" style={{ marginTop: 12 }}>
        Notiz (z. B. Datum, Geräteeinstellungen)
        <input value={c.note} onChange={(e) => updateSettings((s) => void (s.calibration.note = e.target.value))} />
      </label>
      <label className="check" style={{ marginTop: 16 }}>
        <input type="checkbox" checked={app.settings.sdSample} onChange={(e) => updateSettings((s) => void (s.sdSample = e.target.checked))} />
        Standardabweichung als Stichprobe (n−1) – passt zu deiner Beispiel-Mittelwert-CSV
      </label>
      <label className="field" style={{ marginTop: 16, maxWidth: 520 }}>
        TON und Umsatz beziehen sich auf die Konzentration von Katalysator bzw. Substrat …
        <select value={app.settings.concBasis} onChange={(e) => updateSettings((s) => void (s.concBasis = e.target.value as 'nominal' | 'actual'))}>
          <option value="nominal">wie geplant (z. B. 1 µM) – wie dein bisheriges Skript</option>
          <option value="actual">tatsächlich (aus Einwaage, Messkolben und gerundetem Hamilton-Volumen)</option>
        </select>
      </label>
    </Panel>
  )
}

function DefaultsTab() {
  const app = useApp()
  const d = app.settings.defaults
  const [times, setTimes] = useState(d.times.join(', '))
  const set = (fn: (x: typeof d) => void) => updateSettings((s) => fn(s.defaults))
  return (
    <Panel title="Standardwerte für neue Experimente">
      <div className="form">
        <label className="field">
          Kürzel
          <input value={d.prefix} onChange={(e) => set((x) => void (x.prefix = e.target.value))} />
        </label>
        <label className="field">
          Volumen pro Küvette / mL
          <NumReq value={d.cuvetteVolume} onChange={(v) => set((x) => void (x.cuvetteVolume = v))} />
        </label>
        <label className="field">
          Organisches LöMi
          <input value={d.orgSolvent} onChange={(e) => set((x) => void (x.orgSolvent = e.target.value))} />
        </label>
        <label className="field">
          Wässriges LöMi
          <input value={d.aqSolvent} onChange={(e) => set((x) => void (x.aqSolvent = e.target.value))} />
        </label>
        <label className="field">
          Anteil organisch / %
          <NumReq value={d.orgFraction * 100} onChange={(v) => set((x) => void (x.orgFraction = v / 100))} />
        </label>
        <label className="field">
          Bestrahlung / nm
          <NumReq value={d.lightNm} onChange={(v) => set((x) => void (x.lightNm = v))} />
        </label>
        <label className="field">
          Messzeitpunkte / min
          <input
            value={times}
            onChange={(e) => {
              setTimes(e.target.value)
              const t = e.target.value
                .split(/[,;\s]+/)
                .map((x) => parseNum(x))
                .filter((x): x is number => x !== undefined)
              set((x) => void (x.times = [...new Set(t)].sort((a, b) => a - b)))
            }}
          />
        </label>
        <label className="field">
          Auswertung bei / nm
          <NumReq value={d.evalNm} onChange={(v) => set((x) => void (x.evalNm = v))} />
        </label>
        <label className="field">
          Reserve (Küvetten)
          <NumReq value={d.reserveCuvettes} onChange={(v) => set((x) => void (x.reserveCuvettes = v))} />
        </label>
        <label className="field">
          Mindesteinwaage / mg
          <NumReq value={d.minMassMg} onChange={(v) => set((x) => void (x.minMassMg = v))} />
        </label>
      </div>
    </Panel>
  )
}

function TemplateTab() {
  const app = useApp()
  return (
    <Panel
      title="Vorlage Experimentalteil"
      hint="Platzhalter werden mit den Daten des Experiments gefüllt"
      right={
        <button className="btn small" onClick={() => updateSettings((s) => void (s.experimentalTemplate = DEFAULT_TEMPLATE))}>
          Standard wiederherstellen
        </button>
      }
    >
      <textarea style={{ minHeight: 180 }} value={app.settings.experimentalTemplate} onChange={(e) => updateSettings((s) => void (s.experimentalTemplate = e.target.value))} />
      <p className="small muted">
        Platzhalter: {'{PS} {c:PS} {CAT} {c:CAT} {SED} {c:SED} {pH} {Substrat} {c:Substrat} {Additiv} {c:Additiv} {V} {org} {aq} {ratio} {light} {times} {evalNm} {n} {name}'}
      </p>
    </Panel>
  )
}

const PUB_FIELDS: { key: Exclude<keyof PublicationMeta, 'authors' | 'excitationNm'>; label: string; placeholder: string; hint?: string }[] = [
  { key: 'license', label: 'Lizenz (SPDX)', placeholder: 'CC-BY-4.0', hint: 'üblich für Daten: CC-BY-4.0 oder CC0-1.0' },
  { key: 'keywords', label: 'Schlagwörter (Englisch, mit Komma)', placeholder: 'photocatalysis, NADH regeneration, fluorescence' },
  { key: 'atmosphere', label: 'Glovebox-Atmosphäre', placeholder: 'z. B. N2 (< 0.5 ppm O2)' },
  { key: 'cuvetteType', label: 'Küvetten und Verschluss', placeholder: 'z. B. quartz cuvette, 1 cm, screw cap with septum' },
  { key: 'solvents', label: 'Lösungsmittel (Qualität, Entgasen)', placeholder: 'z. B. MeCN (HPLC grade, dried), H2O (Milli-Q), degassed by …' },
  { key: 'evaporation', label: 'Eindampfen der Aliquote', placeholder: 'z. B. under a stream of N2 at room temperature' },
  { key: 'lightSource', label: 'Lichtquelle', placeholder: 'z. B. 460 nm LED, … mW, distance … cm' },
  { key: 'spectrometer', label: 'Fluoreszenzspektrometer', placeholder: 'Hersteller und Modell' },
  { key: 'measurement', label: 'Messparameter', placeholder: 'z. B. slits 5/5 nm, 400–650 nm' },
  { key: 'temperature', label: 'Temperatur', placeholder: 'z. B. 20 °C' },
]

function PublicationTab() {
  const app = useApp()
  const m = app.settings.publication
  const set = (fn: (p: PublicationMeta) => void) => updateSettings((s) => fn(s.publication))
  return (
    <Panel title="Publikation & Daten" hint="für den ausführlichen Experimentalteil und das Datenpaket (Repository). Text auf Englisch. Leere Felder erscheinen als [fill in: …].">
      <div className="grid2" style={{ alignItems: 'start' }}>
        <div className="col" style={{ gap: 10 }}>
          <label className="field">
            Autor:innen – eine Person pro Zeile: Name; Institution; ORCID
            <textarea style={{ minHeight: 110 }} value={m.authors} placeholder={'Nachname, Vorname; Universität …; 0000-0000-0000-0000'} onChange={(e) => set((p) => void (p.authors = e.target.value))} />
          </label>
          {PUB_FIELDS.slice(0, 2).map((f) => (
            <label key={f.key} className="field">
              {f.label}
              <input value={m[f.key]} placeholder={f.placeholder} onChange={(e) => set((p) => void (p[f.key] = e.target.value))} />
              {f.hint && <span className="small muted">{f.hint}</span>}
            </label>
          ))}
        </div>
        <div className="col" style={{ gap: 10 }}>
          {PUB_FIELDS.slice(2).map((f) => (
            <label key={f.key} className="field">
              {f.label}
              <input value={m[f.key]} placeholder={f.placeholder} onChange={(e) => set((p) => void (p[f.key] = e.target.value))} />
            </label>
          ))}
          <label className="field">
            Anregungswellenlänge / nm
            <Num value={m.excitationNm} onChange={(v) => set((p) => void (p.excitationNm = v))} />
          </label>
        </div>
      </div>
      <p className="small muted">CAS, Hersteller und Reinheit der Stoffe trägst du in der Stoffbibliothek ein – sie gelten auch für bestehende Experimente.</p>
    </Panel>
  )
}

function DataTab() {
  const ds = useDesktopStatus()
  return (
    <div className="col">
      {isDesktop && (
        <Panel title="Datenordner" hint="hier liegen alle Daten – z. B. im Nextcloud-Ordner, dann sehen beide Geräte dasselbe">
          <p>
            <code>{ds.dataDir}</code>
          </p>
          <p className="small muted">Dieses Gerät: {ds.device}. Gelöschte Experimente landen im Unterordner „Papierkorb“ und können von dort zurückgeholt werden.</p>
          <div className="row" style={{ gap: 8 }}>
            <button className="btn" onClick={() => void desk?.storage.open()}>
              Im Explorer/Finder öffnen
            </button>
            <button className="btn" onClick={() => void chooseDataDir()}>
              Anderen Ordner wählen …
            </button>
          </div>
        </Panel>
      )}
      {isDesktop && <UpdatesPanel />}
      <Panel title="Demo-Daten" hint="Beispielstoffe, Pipetten, ein gemessenes (V6) und ein geplantes Experiment (V7), ein Vergleich">
        <div className="row">
          <button className="btn" onClick={() => (loadDemo(), toast('Demo-Daten geladen'))}>
            Demo-Daten laden
          </button>
          <button className="btn danger" onClick={() => window.confirm('Alle Demo-Einträge entfernen? Eigene Daten bleiben.') && (removeDemo(), toast('Demo-Daten entfernt'))}>
            Demo-Daten entfernen
          </button>
        </div>
      </Panel>
      <Panel title="Sichern und Übertragen" hint={isDesktop ? 'Sicherung als eine Datei; Import auch für Daten aus dem Browser-Prototyp' : 'Prototyp: Daten liegen im Browser – zur Sicherheit als Datei exportieren'}>
        <div className="row">
          <button className="btn" onClick={exportAll}>
            Alles exportieren
          </button>
          <label className="btn">
            Importieren …
            <input
              type="file"
              accept=".json"
              hidden
              onChange={async (e) => {
                const f = e.target.files?.[0]
                e.target.value = ''
                if (!f) return
                try {
                  toast(await importFile(f))
                } catch (err) {
                  toast(err instanceof Error ? err.message : String(err))
                }
              }}
            />
          </label>
          <span className="spacer" />
          <button className="btn danger" onClick={() => window.confirm('Wirklich ALLES löschen (Experimente, Bibliothek, Einstellungen)?') && replaceState(emptyState())}>
            Alles löschen
          </button>
        </div>
      </Panel>
    </div>
  )
}

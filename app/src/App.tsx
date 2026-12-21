import { useEffect, useState } from 'react'
import { getSaveError, useApp } from './store.ts'
import { fullName } from './model/util.ts'
import { ExperimentList } from './ui/ExperimentList.tsx'
import { ExperimentView, STEPS, type StepId } from './ui/ExperimentView.tsx'
import { CvView } from './ui/cv/CvView.tsx'
import { isCv } from './model/types.ts'
import { ComparePage } from './ui/Compare.tsx'
import { SettingsPage } from './ui/Settings.tsx'
import { ErrorBoundary } from './ui/ErrorBoundary.tsx'
import { LoadProblemBanner } from './ui/LoadProblemBanner.tsx'
import { DesktopBanner } from './ui/DesktopBanner.tsx'
import { UpdateBanner } from './ui/Updates.tsx'
import { isDesktop } from './desktopStore.ts'

/** step: Schritt der Experimentseite (Photokatalyse: StepId, CV: siehe CvView); leer = erster Schritt */
export type Route = { page: 'list' } | { page: 'exp'; id: string; step: string } | { page: 'compare'; id?: string } | { page: 'settings'; tab?: string }

function parseHash(): Route {
  const h = location.hash.replace(/^#\/?/, '').split('/')
  if (h[0] === 'exp' && h[1]) return { page: 'exp', id: h[1], step: h[2] ?? '' }
  if (h[0] === 'vergleich') return { page: 'compare', id: h[1] || undefined }
  if (h[0] === 'einstellungen') return { page: 'settings', tab: h[1] || undefined }
  return { page: 'list' }
}

export function routeHash(r: Route): string {
  if (r.page === 'exp') return `#/exp/${r.id}/${r.step}`
  if (r.page === 'compare') return `#/vergleich${r.id ? `/${r.id}` : ''}`
  if (r.page === 'settings') return `#/einstellungen${r.tab ? `/${r.tab}` : ''}`
  return '#/'
}

export function go(r: Route) {
  location.hash = routeHash(r)
}

export function App() {
  const app = useApp()
  const [route, setRoute] = useState<Route>(parseHash)
  useEffect(() => {
    const on = () => setRoute(parseHash())
    window.addEventListener('hashchange', on)
    return () => window.removeEventListener('hashchange', on)
  }, [])
  useEffect(() => {
    window.scrollTo(0, 0)
  }, [route.page, route.page === 'exp' ? route.id : '', route.page === 'exp' ? route.step : ''])

  const recent = [...app.experiments].sort((a, b) => b.updated.localeCompare(a.updated)).slice(0, 8)
  const exp = route.page === 'exp' ? app.experiments.find((e) => e.id === route.id) : undefined
  const saveError = getSaveError()

  return (
    <div className="app">
      <nav className="side">
        <div className="brand">
          <span>🔆</span> PhotoMol
        </div>
        <button className={route.page === 'list' ? 'active' : ''} onClick={() => go({ page: 'list' })}>
          Experimente
        </button>
        <button className={route.page === 'compare' ? 'active' : ''} onClick={() => go({ page: 'compare' })}>
          Vergleiche
        </button>
        <button className={route.page === 'settings' ? 'active' : ''} onClick={() => go({ page: 'settings' })}>
          Einstellungen
        </button>
        {recent.length > 0 && <div className="sub">Zuletzt</div>}
        {recent.map((e) => (
          <button key={e.id} className={`exp-link ${exp?.id === e.id ? 'active' : ''}`} title={fullName(e)} onClick={() => go({ page: 'exp', id: e.id, step: '' })}>
            {isCv(e) && <span className="kind-tag">{e.kind.toUpperCase()}</span>}
            {fullName(e)}
          </button>
        ))}
        <div className="foot">
          {isDesktop ? 'Testversion – Daten im gewählten Datenordner.' : 'Prototyp – Daten liegen nur in diesem Browser.'}
          <br />
          {isDesktop ? 'Keine KI. Gesendet wird nur, was du an Chemotion schickst, und die tägliche Update-Abfrage.' : 'Keine KI, nichts wird gesendet.'}
        </div>
      </nav>
      <main className="main">
        <LoadProblemBanner />
        {isDesktop && <DesktopBanner />}
        {isDesktop && <UpdateBanner />}
        {saveError && <div className="msg err">{saveError}</div>}
        {/* key: beim Seitenwechsel startet das Auffangnetz neu */}
        <ErrorBoundary key={routeHash(route)}>
          {route.page === 'list' && <ExperimentList />}
          {route.page === 'exp' &&
            (!exp ? (
              <div className="empty">Experiment nicht gefunden.</div>
            ) : isCv(exp) ? (
              <CvView exp={exp} step={route.step} />
            ) : (
              <ExperimentView exp={exp} step={(STEPS.find((s) => s.id === route.step)?.id ?? 'frage') as StepId} />
            ))}
          {route.page === 'compare' && <ComparePage id={route.id} />}
          {route.page === 'settings' && <SettingsPage tab={route.tab} />}
        </ErrorBoundary>
      </main>
    </div>
  )
}

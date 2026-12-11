import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './styles.css'
import { App } from './App.tsx'
import { ErrorBoundary } from './ui/ErrorBoundary.tsx'
import { bootstrapDesktop, desktopNeedsFolder, isDesktop } from './desktopStore.ts'
import { ChooseFolder } from './ui/DesktopBanner.tsx'

async function start() {
  const root = createRoot(document.getElementById('root')!)
  // Desktop-App: Daten erst aus dem Ordner laden, dann zeichnen
  let needsFolder = false
  if (isDesktop) {
    try {
      await bootstrapDesktop()
      needsFolder = desktopNeedsFolder()
    } catch (e) {
      root.render(<div className="msg err" style={{ margin: 40 }}>Daten konnten nicht geladen werden: {e instanceof Error ? e.message : String(e)}</div>)
      return
    }
  }
  root.render(
    <StrictMode>
      <ErrorBoundary where="ganze App">{needsFolder ? <ChooseFolder /> : <App />}</ErrorBoundary>
    </StrictMode>,
  )
}
void start()

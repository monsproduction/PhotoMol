import { useEffect, useState, type ReactNode } from 'react'
import { parseNum } from '../model/util.ts'

/** Zahlenfeld: akzeptiert Komma und Punkt; leer = undefined */
export function Num(props: {
  value: number | undefined
  onChange: (v: number | undefined) => void
  placeholder?: string
  className?: string
  title?: string
  disabled?: boolean
  autoFocus?: boolean
}) {
  const { value, onChange, placeholder, className, title, disabled, autoFocus } = props
  const [text, setText] = useState(value === undefined ? '' : String(value))
  const [focus, setFocus] = useState(false)
  useEffect(() => {
    if (!focus) setText(value === undefined ? '' : String(value))
  }, [value, focus])
  const bad = text.trim() !== '' && parseNum(text) === undefined
  return (
    <input
      className={`num ${className ?? ''}`}
      style={bad ? { borderColor: 'var(--err)' } : undefined}
      value={text}
      placeholder={placeholder}
      title={title}
      disabled={disabled}
      autoFocus={autoFocus}
      inputMode="decimal"
      onFocus={() => setFocus(true)}
      onBlur={() => setFocus(false)}
      onChange={(e) => {
        setText(e.target.value)
        if (e.target.value.trim() === '') onChange(undefined)
        else {
          const v = parseNum(e.target.value)
          if (v !== undefined) onChange(v)
        }
      }}
    />
  )
}

/** Pflicht-Zahl: leer wird zu 0 */
export function NumReq(props: { value: number; onChange: (v: number) => void; className?: string; title?: string }) {
  return <Num value={props.value} onChange={(v) => props.onChange(v ?? 0)} className={props.className} title={props.title} />
}

export function Text(props: { value: string; onChange: (v: string) => void; placeholder?: string; style?: React.CSSProperties; className?: string }) {
  return <input value={props.value} placeholder={props.placeholder} style={props.style} className={props.className} onChange={(e) => props.onChange(e.target.value)} />
}

export function Panel(props: { title?: ReactNode; hint?: ReactNode; right?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`panel ${props.className ?? ''}`}>
      {(props.title || props.right) && (
        <div className="panel-head">
          {props.title && <h2>{props.title}</h2>}
          {props.hint && <span className="hint">{props.hint}</span>}
          <span className="spacer" />
          {props.right}
        </div>
      )}
      {props.children}
    </section>
  )
}

export function Messages({ items, kind = 'warn' }: { items: string[]; kind?: 'warn' | 'err' | 'info' | 'ok' }) {
  if (!items.length) return null
  return (
    <>
      {items.map((m, i) => (
        <div key={i} className={`msg ${kind}`}>
          {m}
        </div>
      ))}
    </>
  )
}

let toastTimer: ReturnType<typeof setTimeout> | null = null
export function toast(text: string) {
  let el = document.getElementById('toast')
  if (!el) {
    el = document.createElement('div')
    el.id = 'toast'
    el.className = 'toast'
    el.title = 'Klicken zum Schließen'
    el.onclick = () => (el!.style.display = 'none')
    document.body.appendChild(el)
  }
  el.textContent = text
  el.style.display = 'block'
  if (toastTimer) clearTimeout(toastTimer)
  toastTimer = setTimeout(() => {
    if (el) el.style.display = 'none'
  }, Math.min(20000, Math.max(2600, text.length * 60))) // lange Meldungen (z. B. Importfehler) bleiben länger stehen
}

export function copyText(text: string, what = 'Text') {
  navigator.clipboard.writeText(text).then(
    () => toast(`${what} kopiert`),
    () => toast('Kopieren nicht möglich'),
  )
}

export const confirmDelete = (what: string) => window.confirm(`${what} wirklich löschen? Das lässt sich nicht rückgängig machen.`)

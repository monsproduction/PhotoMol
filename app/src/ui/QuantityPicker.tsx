// Auswahl der Größen eines Zeitverlauf-Diagramms (bis zu 3, je eigene y-Achse).
import type { Quantity } from '../model/types.ts'
import { MAX_QUANTITIES, Q_NAMES, Q_ORDER } from './figures.ts'

export function QuantityPicker({ value, onChange }: { value: Quantity[]; onChange: (q: Quantity[]) => void }) {
  const full = value.length >= MAX_QUANTITIES
  return (
    <span className="qpick" title="Größen im Diagramm – jede bekommt eine eigene y-Achse (höchstens 3)">
      {Q_ORDER.map((q) => {
        const on = value.includes(q)
        const disabled = (on && value.length === 1) || (!on && full)
        return (
          <label key={q} className={`check small ${disabled && !on ? 'muted' : ''}`}>
            <input type="checkbox" checked={on} disabled={disabled} onChange={() => onChange(on ? value.filter((x) => x !== q) : [...value, q])} /> {Q_NAMES[q]}
          </label>
        )
      })}
    </span>
  )
}

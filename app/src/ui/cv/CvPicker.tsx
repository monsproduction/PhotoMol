// Interaktives Diagramm zum Peak-Picking: Maus in die Nähe eines Peaks → Vorschau, Klick → Peak übernehmen.
// Gesucht wird auf dem Ast unter der Maus: Hinlauf zu positiven Potentialen → Maximum (Oxidation), Rücklauf → Minimum.
// Ziehen mit gedrückter Maustaste zoomt auf einen Potentialbereich, Doppelklick zeigt wieder alles.
import { useMemo, useRef, useState } from 'react'
import type { CvScan } from '../../model/types.ts'
import { CURRENT_FACTOR, currentUnit, findPeak, fmtNum } from '../../model/cv.ts'

export interface PickerTrace {
  scan: CvScan
  color: string
  label: string
}

export interface PickMark {
  id: string
  scan: number
  idx: number
  kind: 'ox' | 'red'
  text: string
  active?: boolean
}

interface Props {
  traces: PickerTrace[]
  /** wird von allen Potentialen abgezogen (E½(Fc)); 0 = gemessene Skala */
  refV: number
  xLabel: string
  marks: PickMark[]
  onPick?: (scan: number, idx: number, kind: 'ox' | 'red') => void
  onSelect?: (id: string) => void
  /** Pfeiltasten: ausgewählten Peak verschieben */
  onNudge?: (d: number) => void
  height?: number
}

const W = 960
const PAD = { l: 76, r: 18, t: 14, b: 52 }

function ticks(a: number, b: number, n = 7) {
  const raw = (b - a) / n
  const mag = 10 ** Math.floor(Math.log10(raw || 1))
  const f = raw / mag
  const st = (f < 1.5 ? 1 : f < 3 ? 2 : f < 7 ? 5 : 10) * mag
  const out: number[] = []
  for (let v = Math.ceil(a / st) * st; v <= b + st * 1e-6; v += st) out.push(v)
  return { list: out, step: st }
}
const dig = (st: number) => Math.max(0, -Math.floor(Math.log10(st) + 1e-9))

export function CvPicker(props: Props) {
  const { traces, refV, marks } = props
  const H = props.height ?? 440
  const pw = W - PAD.l - PAD.r
  const ph = H - PAD.t - PAD.b
  const svgRef = useRef<SVGSVGElement>(null)
  const [zoom, setZoom] = useState<[number, number] | null>(null)
  const [hover, setHover] = useState<{ ti: number; idx: number; peak: number; kind: 'ox' | 'red'; px: number; py: number } | null>(null)
  const [drag, setDrag] = useState<{ x0: number; x1: number } | null>(null)
  const [kindMode, setKindMode] = useState<'auto' | 'ox' | 'red'>('auto')
  const [winMV, setWinMV] = useState(50)

  const full = useMemo(() => {
    let a = Infinity
    let b = -Infinity
    for (const t of traces)
      for (const e of t.scan.E) {
        if (e < a) a = e
        if (e > b) b = e
      }
    return Number.isFinite(a) ? ([a - refV, b - refV] as [number, number]) : ([-1, 1] as [number, number])
  }, [traces, refV])
  const [x0, x1] = zoom ?? [full[0] - 0.02 * (full[1] - full[0]), full[1] + 0.02 * (full[1] - full[0])]

  const maxAbs = Math.max(1e-12, ...traces.flatMap((t) => t.scan.I.map(Math.abs)))
  const unit = currentUnit(maxAbs)
  const uf = CURRENT_FACTOR[unit]
  const [y0, y1] = useMemo(() => {
    let a = Infinity
    let b = -Infinity
    for (const t of traces)
      t.scan.E.forEach((e, i) => {
        const x = e - refV
        if (x < x0 || x > x1) return
        const v = t.scan.I[i] * uf
        if (v < a) a = v
        if (v > b) b = v
      })
    if (!Number.isFinite(a)) return [-1, 1]
    const p = 0.07 * (b - a || 1)
    return [a - p, b + p]
  }, [traces, refV, x0, x1, uf])

  const sx = (x: number) => PAD.l + ((x - x0) / (x1 - x0)) * pw
  const sy = (y: number) => PAD.t + ph - ((y - y0) / (y1 - y0)) * ph
  const ix = (px: number) => x0 + ((px - PAD.l) / pw) * (x1 - x0)

  const toSvg = (e: React.MouseEvent) => {
    const m = svgRef.current?.getScreenCTM()
    if (!m) return null
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse())
    return { x: p.x, y: p.y }
  }

  /** nächster Datenpunkt (in Pixeln) über alle Kurven */
  const nearest = (px: number, py: number) => {
    let best: { ti: number; idx: number; d: number } | null = null
    traces.forEach((t, ti) => {
      const { E, I } = t.scan
      for (let i = 0; i < E.length; i++) {
        const x = E[i] - refV
        if (x < x0 || x > x1) continue
        const d = (sx(x) - px) ** 2 + (sy(I[i] * uf) - py) ** 2
        if (!best || d < best.d) best = { ti, idx: i, d }
      }
    })
    return best as { ti: number; idx: number; d: number } | null
  }

  const onMove = (e: React.MouseEvent) => {
    const p = toSvg(e)
    if (!p) return
    if (drag) {
      setDrag({ ...drag, x1: p.x })
      return
    }
    const n = nearest(p.x, p.y)
    if (!n || n.d > 60 ** 2) return setHover(null)
    const r = findPeak(traces[n.ti].scan, n.idx, kindMode === 'auto' ? undefined : kindMode, winMV / 1000)
    setHover({ ti: n.ti, idx: n.idx, peak: r.idx, kind: r.kind, px: p.x, py: p.y })
  }

  const path = (t: PickerTrace) => {
    const d: string[] = []
    const { E, I } = t.scan
    for (let i = 0; i < E.length; i++) d.push(`${i ? 'L' : 'M'}${sx(E[i] - refV).toFixed(1)},${sy(I[i] * uf).toFixed(1)}`)
    return d.join('')
  }

  const xt = ticks(x0, x1, 9)
  const yt = ticks(y0, y1, 6)
  const hv = hover ? traces[hover.ti] : null

  return (
    <div className="cv-picker">
      <div className="row small" style={{ marginBottom: 6 }}>
        {props.onPick && (
          <>
            <span className="muted">Klick nimmt:</span>
            <span className="seg">
              {(
                [
                  ['auto', 'automatisch (Hinlauf Max., Rücklauf Min.)'],
                  ['ox', 'Maximum'],
                  ['red', 'Minimum'],
                ] as const
              ).map(([k, n]) => (
                <button key={k} className={kindMode === k ? 'active' : ''} onClick={() => setKindMode(k)}>
                  {n}
                </button>
              ))}
            </span>
            <label className="row" style={{ gap: 4 }} title="so weit um die Maus wird nach dem Peak gesucht">
              <span className="muted">Suchbereich ±</span>
              <select value={winMV} onChange={(e) => setWinMV(Number(e.target.value))}>
                {[20, 50, 100, 200].map((v) => (
                  <option key={v} value={v}>
                    {v} mV
                  </option>
                ))}
              </select>
            </label>
          </>
        )}
        <span className="spacer" />
        <span className="muted">Ziehen = Zoom, Doppelklick = alles</span>
        {zoom && (
          <button className="btn small" onClick={() => setZoom(null)}>
            Zoom zurücksetzen
          </button>
        )}
      </div>
      <svg
        ref={svgRef}
        viewBox={`0 0 ${W} ${H}`}
        className="cv-pick-svg"
        tabIndex={0}
        onMouseMove={onMove}
        onMouseLeave={() => {
          setHover(null)
          setDrag(null)
        }}
        onMouseDown={(e) => {
          const p = toSvg(e)
          if (p && e.button === 0) setDrag({ x0: p.x, x1: p.x })
        }}
        onMouseUp={(e) => {
          const d = drag
          setDrag(null)
          if (d && Math.abs(d.x1 - d.x0) > 8) {
            const a = ix(Math.min(d.x0, d.x1))
            const b = ix(Math.max(d.x0, d.x1))
            if (b - a > 0.005) setZoom([a, b])
            return
          }
          // Klick: auf vorhandenen Peak → auswählen, sonst neuen Peak übernehmen
          const p = toSvg(e)
          if (p && props.onSelect) {
            const hit = marks.find((m) => {
              const t = traces.find((x) => x.scan.no === m.scan)
              return t && Math.hypot(sx(t.scan.E[m.idx] - refV) - p.x, sy(t.scan.I[m.idx] * uf) - p.y) < 9
            })
            if (hit) return props.onSelect(hit.id)
          }
          if (hover && props.onPick) props.onPick(traces[hover.ti].scan.no, hover.peak, hover.kind)
        }}
        onDoubleClick={() => setZoom(null)}
        onKeyDown={(e) => {
          if (!props.onNudge) return
          if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
            e.preventDefault()
            props.onNudge((e.key === 'ArrowRight' ? 1 : -1) * (e.shiftKey ? 5 : 1))
          }
        }}
      >
        <rect x={0} y={0} width={W} height={H} fill="#fff" />
        <g stroke="#eeeae4">
          {xt.list.map((v) => (
            <line key={`x${v}`} x1={sx(v)} x2={sx(v)} y1={PAD.t} y2={PAD.t + ph} />
          ))}
          {yt.list.map((v) => (
            <line key={`y${v}`} x1={PAD.l} x2={PAD.l + pw} y1={sy(v)} y2={sy(v)} />
          ))}
        </g>
        {y0 < 0 && y1 > 0 && <line x1={PAD.l} x2={PAD.l + pw} y1={sy(0)} y2={sy(0)} stroke="#cfc8bd" strokeDasharray="4 4" />}
        <rect x={PAD.l} y={PAD.t} width={pw} height={ph} fill="none" stroke="#8d867b" />
        <g fontSize={13} fill="#4f4a42">
          {xt.list.map((v) => (
            <text key={v} x={sx(v)} y={PAD.t + ph + 18} textAnchor="middle">
              {fmtNum(v, dig(xt.step))}
            </text>
          ))}
          {yt.list.map((v) => (
            <text key={v} x={PAD.l - 8} y={sy(v) + 4} textAnchor="end">
              {fmtNum(v, dig(yt.step))}
            </text>
          ))}
          <text x={PAD.l + pw / 2} y={H - 10} textAnchor="middle" fontSize={14}>
            {props.xLabel}
          </text>
          <text transform={`translate(18,${PAD.t + ph / 2}) rotate(-90)`} textAnchor="middle" fontSize={14}>
            I / {unit}
          </text>
        </g>
        <svg x={PAD.l} y={PAD.t} width={pw} height={ph} viewBox={`${PAD.l} ${PAD.t} ${pw} ${ph}`} overflow="hidden">
          {traces.map((t, i) => (
            <path key={i} d={path(t)} fill="none" stroke={t.color} strokeWidth={1.6} strokeLinejoin="round" />
          ))}
        </svg>
        {/* gepickte Peaks */}
        {marks.map((m) => {
          const t = traces.find((x) => x.scan.no === m.scan)
          if (!t || m.idx >= t.scan.E.length) return null
          const X = sx(t.scan.E[m.idx] - refV)
          const Y = sy(t.scan.I[m.idx] * uf)
          if (X < PAD.l - 2 || X > PAD.l + pw + 2) return null
          const up = m.kind === 'ox'
          return (
            <g key={m.id} className="cv-mark" style={{ cursor: 'pointer' }}>
              <line x1={X} x2={X} y1={PAD.t} y2={PAD.t + ph} stroke={m.active ? '#d8691b' : '#b3ada3'} strokeDasharray="3 4" />
              <circle cx={X} cy={Y} r={m.active ? 7 : 5.5} fill={m.active ? '#d8691b' : '#fff'} stroke={m.active ? '#8a3d05' : '#1f1d1a'} strokeWidth={2} />
              <text x={X + 7} y={up ? Y - 10 : Y + 20} fontSize={13} fontWeight={600} fill="#1f1d1a" stroke="#fff" strokeWidth={3} paintOrder="stroke">
                {m.text}
              </text>
            </g>
          )
        })}
        {/* Vorschau */}
        {hover && hv && !drag && (
          <g pointerEvents="none">
            <circle cx={sx(hv.scan.E[hover.idx] - refV)} cy={sy(hv.scan.I[hover.idx] * uf)} r={3} fill={hv.color} />
            {props.onPick && (
              <>
                <line x1={sx(hv.scan.E[hover.peak] - refV)} x2={sx(hv.scan.E[hover.peak] - refV)} y1={PAD.t} y2={PAD.t + ph} stroke="#d8691b" strokeWidth={1} />
                <circle cx={sx(hv.scan.E[hover.peak] - refV)} cy={sy(hv.scan.I[hover.peak] * uf)} r={7} fill="none" stroke="#d8691b" strokeWidth={2.2} />
              </>
            )}
            <g transform={`translate(${Math.min(hover.px + 14, W - 230)},${Math.max(hover.py - 54, 6)})`}>
              <rect width={214} height={props.onPick ? 46 : 26} rx={6} fill="#24211d" opacity={0.9} />
              <text x={9} y={17} fontSize={12.5} fill="#fff">
                {hv.label}: {fmtNum(hv.scan.E[hover.idx] - refV, 3)} V, {fmtNum(hv.scan.I[hover.idx] * uf, 3)} {unit}
              </text>
              {props.onPick && (
                <text x={9} y={36} fontSize={12.5} fill="#f4a259">
                  Klick: {hover.kind === 'ox' ? 'Ox.-Peak' : 'Red.-Peak'} bei {fmtNum(hv.scan.E[hover.peak] - refV, 3)} V
                </text>
              )}
            </g>
          </g>
        )}
        {drag && Math.abs(drag.x1 - drag.x0) > 2 && (
          <rect x={Math.min(drag.x0, drag.x1)} y={PAD.t} width={Math.abs(drag.x1 - drag.x0)} height={ph} fill="#d8691b" opacity={0.12} stroke="#d8691b" />
        )}
      </svg>
      <div className="row small" style={{ marginTop: 4 }}>
        {traces.map((t) => (
          <span key={t.scan.no} className="row" style={{ gap: 5 }}>
            <span style={{ width: 18, height: 3, background: t.color, display: 'inline-block', borderRadius: 2 }} />
            {t.label}
          </span>
        ))}
      </div>
    </div>
  )
}

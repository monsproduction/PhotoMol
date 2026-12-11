// Kleine Markdown-Anzeige für die von PhotoMol erzeugten Texte (Überschriften, Absätze, Listen, Tabellen, fett, Code).
import type { ReactNode } from 'react'

const unesc = (s: string) => s.replace(/\\\*/g, '*')

function inline(text: string): ReactNode[] {
  const out: ReactNode[] = []
  const re = /(\*\*(?:\\\*|[^*])+?\*\*|`[^`]+`|\[fill in:[^\]]*\]|\[not weighed[^\]]*\])/g
  let last = 0
  let m: RegExpExecArray | null
  let i = 0
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(unesc(text.slice(last, m.index)))
    const t = m[0]
    if (t.startsWith('**')) out.push(<b key={i++}>{unesc(t.slice(2, -2))}</b>)
    else if (t.startsWith('`')) out.push(<code key={i++}>{t.slice(1, -1)}</code>)
    else out.push(<mark key={i++} className="fill">{t}</mark>)
    last = m.index + t.length
  }
  if (last < text.length) out.push(unesc(text.slice(last)))
  return out
}

const cells = (line: string) =>
  line
    .trim()
    .replace(/^\||\|$/g, '')
    .split(/(?<!\\)\|/)
    .map((c) => c.trim().replace(/\\\|/g, '|'))

export function Markdown({ text }: { text: string }) {
  const lines = text.split('\n')
  const blocks: ReactNode[] = []
  let i = 0
  let k = 0
  while (i < lines.length) {
    const l = lines[i]
    if (!l.trim()) {
      i++
      continue
    }
    const h = /^(#{1,4})\s+(.*)$/.exec(l)
    if (h) {
      const lvl = h[1].length
      const content = inline(h[2])
      blocks.push(lvl === 1 ? <h2 key={k++}>{content}</h2> : lvl === 2 ? <h3 key={k++}>{content}</h3> : <h4 key={k++}>{content}</h4>)
      i++
      continue
    }
    if (l.trim().startsWith('|')) {
      const rows: string[][] = []
      while (i < lines.length && lines[i].trim().startsWith('|')) {
        if (!/^\|\s*:?-{3,}/.test(lines[i].trim())) rows.push(cells(lines[i]))
        i++
      }
      const [head, ...body] = rows
      blocks.push(
        <div key={k++} className="tbl-wrap">
          <table className="tbl compact">
            <thead>
              <tr>
                {head.map((c, j) => (
                  <th key={j}>{inline(c)}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {body.map((r, ri) => (
                <tr key={ri}>
                  {r.map((c, j) => (
                    <td key={j}>{inline(c)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>,
      )
      continue
    }
    if (/^\s*-\s+/.test(l)) {
      const items: string[] = []
      while (i < lines.length && /^\s*-\s+/.test(lines[i])) items.push(lines[i++].replace(/^\s*-\s+/, ''))
      blocks.push(
        <ul key={k++}>
          {items.map((it, j) => (
            <li key={j}>{inline(it)}</li>
          ))}
        </ul>,
      )
      continue
    }
    if (l.startsWith('>')) {
      blocks.push(<blockquote key={k++}>{inline(l.replace(/^>\s*/, ''))}</blockquote>)
      i++
      continue
    }
    const para: string[] = []
    while (i < lines.length && lines[i].trim() && !/^(#{1,4}\s|\||\s*-\s|>)/.test(lines[i])) para.push(lines[i++])
    blocks.push(<p key={k++}>{inline(para.join(' '))}</p>)
  }
  return <div className="md">{blocks}</div>
}

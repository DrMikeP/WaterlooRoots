import { polygonHull } from 'd3-polygon'
import { select } from 'd3-selection'
import { curveCatmullRomClosed, line } from 'd3-shape'
import { zoom, zoomIdentity, type ZoomTransform } from 'd3-zoom'
import { useEffect, useMemo, useRef, useState } from 'react'
import { bubbleCompanies, computeLayout } from './layout'
import type { GraphData, GraphPerson } from './types'

// Colorblind-safe categorical palette (Okabe-Ito plus extras), assigned to bubble companies.
// Every hue is distinct (no two greens or blues), so arcs and bubbles stay tellable apart.
const PALETTE = ['#0072B2', '#E69F00', '#009E73', '#CC79A7', '#56B4E9', '#D55E00', '#F0E442', '#7F3C8D', '#8C564B', '#E73F74', '#7F7F7F', '#1B1B1B']
const R = 22

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w[0])
    .slice(0, 2)
    .join('')
    .toUpperCase()

export default function NetworkMap({ data }: { data: GraphData }) {
  const svgRef = useRef<SVGSVGElement>(null)
  const [t, setT] = useState<ZoomTransform>(zoomIdentity)
  const [hover, setHover] = useState<string | null>(null)
  const [selected, setSelected] = useState<string | null>(null)
  const [allBubbles, setAllBubbles] = useState(true)
  const [showSuggested, setShowSuggested] = useState(true)

  const pos = useMemo(() => computeLayout(data), [data])
  const bubbleIds = useMemo(() => bubbleCompanies(data), [data])
  // Colour companies so that two companies sharing a person never share a colour
  // (a founder's ring arcs must be distinguishable). Greedy colouring, most-connected first.
  const color = useMemo(() => {
    const peopleOf = new Map<string, Set<string>>()
    for (const m of data.memberships) peopleOf.set(m.companyId, (peopleOf.get(m.companyId) ?? new Set()).add(m.personId))
    const ids = [...new Set([...bubbleIds, ...data.memberships.filter((m) => m.kind === 'founder').map((m) => m.companyId)])]
    ids.sort((a, b) => peopleOf.get(b)!.size - peopleOf.get(a)!.size)
    const out = new Map<string, string>()
    for (const id of ids) {
      const used = new Set(ids.filter((o) => out.has(o) && [...peopleOf.get(id)!].some((p) => peopleOf.get(o)!.has(p))).map((o) => out.get(o)))
      out.set(id, PALETTE.find((c) => !used.has(c)) ?? PALETTE[out.size % PALETTE.length])
    }
    return out
  }, [bubbleIds, data])
  const company = useMemo(() => new Map(data.companies.map((c) => [c.id, c])), [data])
  const person = useMemo(() => new Map(data.people.map((p) => [p.id, p])), [data])

  const focus = hover ?? selected
  const neighbours = useMemo(() => {
    if (!focus) return null
    const s = new Set([focus])
    for (const l of data.links) {
      if (l.source === focus) s.add(l.target)
      if (l.target === focus) s.add(l.source)
    }
    return s
  }, [focus, data])
  const focusCompanies = useMemo(
    () => (focus ? new Set(data.memberships.filter((m) => m.personId === focus).map((m) => m.companyId)) : null),
    [focus, data],
  )

  // Pan/zoom, initially fitted to the layout.
  useEffect(() => {
    const svg = svgRef.current!
    const z = zoom<SVGSVGElement, unknown>().scaleExtent([0.2, 4]).on('zoom', (e) => setT(e.transform))
    select(svg).call(z)
    const pts = [...pos.values()].filter((n) => n.kind === 'person')
    const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y)
    const [minX, maxX, minY, maxY] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]
    const { width, height } = svg.getBoundingClientRect()
    const k = Math.min(1.6, 0.85 * Math.min(width / (maxX - minX + 160), height / (maxY - minY + 160)))
    select(svg).call(z.transform, zoomIdentity.translate(width / 2, height / 2).scale(k).translate(-(minX + maxX) / 2, -(minY + maxY) / 2))
  }, [pos])

  const hull = (companyId: string) => {
    const members = data.memberships.filter((m) => m.companyId === companyId).map((m) => pos.get(m.personId)!)
    const pts: [number, number][] = []
    for (const p of members) for (let a = 0; a < 12; a++) pts.push([p.x + Math.cos((a * Math.PI) / 6) * (R + 16), p.y + Math.sin((a * Math.PI) / 6) * (R + 16)])
    const h = polygonHull(pts)
    return h ? line().curve(curveCatmullRomClosed.alpha(0.5))(h) ?? '' : ''
  }
  // Bubble labels sit above each bubble's top member; nudge apart labels that would overlap.
  const labelPos = useMemo(() => {
    const placed: { x: number; y: number; w: number }[] = []
    const out = new Map<string, { x: number; y: number }>()
    const order = [...bubbleIds].sort((a, b) => topY(a) - topY(b))
    for (const id of order) {
      const w = (company.get(id)?.name.length ?? 8) * 7.5
      const xs = data.memberships.filter((m) => m.companyId === id).map((m) => pos.get(m.personId)!.x)
      const x = xs.reduce((a, b) => a + b, 0) / xs.length
      let y = topY(id) - R - 26
      while (placed.some((q) => Math.abs(q.x - x) < (q.w + w) / 2 && Math.abs(q.y - y) < 16)) y -= 16
      placed.push({ x, y, w })
      out.set(id, { x, y })
    }
    return out
    function topY(id: string) {
      return Math.min(...data.memberships.filter((m) => m.companyId === id).map((m) => pos.get(m.personId)!.y))
    }
  }, [bubbleIds, company, data, pos])
  const visibleBubbles = bubbleIds.filter((id) => allBubbles || focusCompanies?.has(id))

  // Ring segments: one arc per company the person founded, colored by that company.
  const ring = (p: GraphPerson) => {
    const founded = data.memberships.filter((m) => m.personId === p.id && m.kind === 'founder').sort((a, b) => (a.startYear ?? 0) - (b.startYear ?? 0))
    if (!founded.length) return <circle r={R + 3} fill="none" stroke="#94a3b8" strokeWidth={1.5} />
    const n = founded.length
    return founded.map((m, i) => {
      const a0 = (i / n) * 2 * Math.PI - Math.PI / 2 + (n > 1 ? 0.08 : 0)
      const a1 = ((i + 1) / n) * 2 * Math.PI - Math.PI / 2 - (n > 1 ? 0.08 : 0)
      const rr = R + 4
      const large = a1 - a0 > Math.PI ? 1 : 0
      const d = n === 1 ? undefined : `M ${rr * Math.cos(a0)} ${rr * Math.sin(a0)} A ${rr} ${rr} 0 ${large} 1 ${rr * Math.cos(a1)} ${rr * Math.sin(a1)}`
      const c = color.get(m.companyId) ?? '#475569'
      return d ? (
        <path key={m.companyId} d={d} fill="none" stroke={c} strokeWidth={5} strokeLinecap="round">
          <title>{company.get(m.companyId)?.name}</title>
        </path>
      ) : (
        <circle key={m.companyId} r={rr} fill="none" stroke={c} strokeWidth={5}>
          <title>{company.get(m.companyId)?.name}</title>
        </circle>
      )
    })
  }

  const sel = selected ? person.get(selected) : undefined
  const links = data.links.filter((l) => showSuggested || l.confirmed)

  return (
    <div className="map">
      <svg ref={svgRef} className="map-svg" onClick={() => setSelected(null)}>
        <defs>
          <marker id="arrow" viewBox="0 0 10 10" refX="10" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
            <path d="M 0 0 L 10 5 L 0 10 z" fill="#94a3b8" />
          </marker>
        </defs>
        <g transform={t.toString()}>
          {visibleBubbles.map((id) => (
            <g key={id} className="bubble" opacity={focusCompanies && !focusCompanies.has(id) ? 0.25 : 1}>
              <path d={hull(id)} fill={color.get(id)} fillOpacity={0.1} stroke={color.get(id)} strokeOpacity={0.5} strokeWidth={1.5} />
            </g>
          ))}
          {visibleBubbles.map((id) => {
            const lp = labelPos.get(id)!
            return (
              <text key={id} x={lp.x} y={lp.y} textAnchor="middle" className="bubble-label" fill={color.get(id)} opacity={focusCompanies && !focusCompanies.has(id) ? 0.25 : 1}>
                {company.get(id)?.name}
              </text>
            )
          })}
          {links.map((l, i) => {
            const a = pos.get(l.source)!, b = pos.get(l.target)!
            const dim = neighbours && !(neighbours.has(l.source) && neighbours.has(l.target))
            const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || 1
            const hire = l.kind === 'possible-hire'
            const [x2, y2] = hire ? [b.x - (dx / d) * (R + 8), b.y - (dy / d) * (R + 8)] : [b.x, b.y]
            return (
              <line
                key={i}
                x1={a.x}
                y1={a.y}
                x2={x2}
                y2={y2}
                stroke={hire ? '#94a3b8' : (color.get(l.companyId) ?? '#334155')}
                strokeWidth={hire ? 1.2 : 4}
                strokeDasharray={l.confirmed ? undefined : hire ? '4 4' : '8 5'}
                markerEnd={hire ? 'url(#arrow)' : undefined}
                opacity={dim ? 0.1 : 0.9}
              />
            )
          })}
          {data.people.map((p) => {
            const n = pos.get(p.id)!
            const dim = neighbours && !neighbours.has(p.id)
            return (
              <g
                key={p.id}
                transform={`translate(${n.x},${n.y})`}
                className="node"
                opacity={dim ? 0.2 : 1}
                onMouseEnter={() => setHover(p.id)}
                onMouseLeave={() => setHover(null)}
                onClick={(e) => {
                  e.stopPropagation()
                  setSelected(p.id)
                }}
              >
                <circle r={R} className="node-face" />
                <text className="node-initials" dy="0.35em" textAnchor="middle">
                  {initials(p.name)}
                </text>
                {ring(p)}
                <text className="node-label" y={R + 18} textAnchor="middle">
                  {p.name}
                </text>
              </g>
            )
          })}
        </g>
      </svg>

      <div className="map-controls">
        <label>
          <input type="checkbox" checked={allBubbles} onChange={(e) => setAllBubbles(e.target.checked)} /> Always show company bubbles
        </label>
        <label>
          <input type="checkbox" checked={showSuggested} onChange={(e) => setShowSuggested(e.target.checked)} /> Show suggested links
        </label>
        <div className="legend">
          <span><i className="lg-solid" /> Co-founders</span>
          <span><i className="lg-dash-thick" /> Likely co-founders (to confirm)</span>
          <span><i className="lg-dash" /> Possibly hired by (to confirm)</span>
          <span><i className="lg-ring" /> Ring arcs = companies founded</span>
        </div>
      </div>

      {sel && (
        <aside className="panel" onClick={(e) => e.stopPropagation()}>
          <button className="close" onClick={() => setSelected(null)} aria-label="Close">×</button>
          <h2>{sel.name}</h2>
          {sel.headline && <p className="muted">{sel.headline}</p>}
          {sel.location && <p className="muted small">{sel.location}</p>}
          {sel.linkedinUrl && (
            <a href={sel.linkedinUrl} target="_blank" rel="noreferrer noopener" className="btn">
              LinkedIn profile
            </a>
          )}
          <div className="stats">
            <div><b>{sel.stats.connections}</b> Connections</div>
            <div><b>{sel.stats.cofounders}</b> Co-founders</div>
            <div><b>{sel.stats.companiesFounded}</b> Founded</div>
            <div><b>{sel.stats.rootsOf}</b> Roots of</div>
          </div>
          <h3>Companies</h3>
          <ul className="roles">
            {data.memberships
              .filter((m) => m.personId === sel.id)
              .sort((a, b) => (b.startYear ?? 0) - (a.startYear ?? 0))
              .map((m) => (
                <li key={m.companyId}>
                  <b>{company.get(m.companyId)?.name}</b> {m.kind === 'founder' && <span className="tag">founder</span>}
                  <div className="small muted">
                    {m.titles.join(' · ')} · {m.startYear ?? '?'}–{m.current ? 'now' : (m.endYear ?? '?')}
                  </div>
                </li>
              ))}
          </ul>
          {data.otherRoles.some((o) => o.personId === sel.id) && (
            <>
              <h3>Boards and advising</h3>
              <ul className="roles">
                {data.otherRoles
                  .filter((o) => o.personId === sel.id)
                  .map((o, i) => (
                    <li key={i}>
                      <b>{company.get(o.companyId)?.name}</b>
                      <div className="small muted">{o.title}</div>
                    </li>
                  ))}
              </ul>
            </>
          )}
          <h3>Connections</h3>
          <ul className="roles">
            {data.links
              .filter((l) => l.source === sel.id || l.target === sel.id)
              .map((l, i) => {
                const other = person.get(l.source === sel.id ? l.target : l.source)!
                const what =
                  l.kind === 'cofounder'
                    ? 'Co-founder'
                    : l.kind === 'possible-cofounder'
                      ? 'Likely co-founder (to confirm)'
                      : l.source === sel.id
                        ? 'Possibly hired (to confirm)'
                        : 'Possibly hired by (to confirm)'
                return (
                  <li key={i}>
                    <a href="#" onClick={(e) => (e.preventDefault(), setSelected(other.id))}>{other.name}</a>
                    <div className="small muted">
                      {what} · {company.get(l.companyId)?.name}
                    </div>
                  </li>
                )
              })}
          </ul>
        </aside>
      )}
    </div>
  )
}

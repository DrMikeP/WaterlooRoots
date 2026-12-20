import { useMemo, useState } from 'react'
import { KIND_LABEL, type Kind, type Relation, type TreeModel } from './model'

interface Row {
  id: string
  note: string
  kind?: Kind
}

const GROUPS: { kind: Kind; title: string; blurb: string }[] = [
  { kind: 'family', title: 'Family', blurb: 'its roots and branches' },
  { kind: 'sibling', title: 'Siblings', blurb: 'share a parent company' },
  { kind: 'cousin', title: 'Cousins', blurb: 'share an older ancestor' },
  { kind: 'friend', title: 'Friends', blurb: 'someone worked at both' },
]

/**
 * Timeline: a grouped Gantt chart for one picked company, or a year slider listing every
 * company active that year. Bars run from a company's first to last active year; a fading end
 * means still active. Institutions are not shown.
 */
export default function Timeline({
  t, id, year, onCompany, onYear, onFamilyTree,
}: {
  t: TreeModel
  id?: string
  year?: number
  onCompany: (id: string) => void
  onYear: (year: number | undefined) => void
  onFamilyTree: (id: string) => void
}) {
  const [showSame, setShowSame] = useState(false)
  const min = useMemo(() => Math.min(...t.local.map((c) => t.span(c)!.from)), [t])
  const max = t.thisYear
  const picked = id && !year ? id : undefined

  const groups = useMemo(() => {
    if (!picked) return []
    const rel = t.relations(picked)
    const by = (k: Kind): Relation[] => rel.filter((r) => r.kind === k)
    return [...GROUPS.map((g) => ({ ...g, rows: by(g.kind).map((r): Row => ({ id: r.id, note: r.reason, kind: r.kind })) })), { kind: 'same' as Kind, title: 'Same time', blurb: 'only overlapping years', rows: by('same').map((r): Row => ({ id: r.id, note: r.reason, kind: 'same' })) }]
  }, [t, picked])

  const pct = (y: number) => ((y - min) / (max + 1 - min)) * 100
  const ticks: number[] = []
  for (let y = Math.ceil(min / 5) * 5; y <= max; y += 5) ticks.push(y)

  const bar = (cid: string, selected = false) => {
    const s = t.span(cid)!
    const to = t.end(s)
    return (
      <>
        {t.events(cid).filter((e) => e.kind !== 'rename').map((e) => (
          <i key={`${e.kind}${e.year}`} className="marker" style={{ left: `${pct(e.year)}%` }} title={t.exitText(cid)} />
        ))}
      <span className={`bar${selected ? ' selected' : ''}${s.to === null ? ' open' : ''}`} style={{ left: `${pct(s.from)}%`, width: `${Math.max(pct(to + 1) - pct(s.from), 1)}%` }} title={`${t.name(cid)}: ${t.years(cid)}`} />
      </>
    )
  }
  const shade = picked ? t.span(picked) : undefined
  const track = (cid: string, selected = false) => (
    <div className="track" aria-hidden="true">
      {ticks.map((y) => <i key={y} className="grid" style={{ left: `${pct(y)}%` }} />)}
      {shade && <i className="shade" style={{ left: `${pct(shade.from)}%`, width: `${pct(t.end(shade) + 1) - pct(shade.from)}%` }} />}
      {year && <i className="yearline" style={{ left: `${pct(year)}%` }} />}
      {bar(cid, selected)}
    </div>
  )
  const axis = (
    <div className="axis" aria-hidden="true">
      <span />
      <div className="track">{ticks.map((y) => <b key={y} style={{ left: `${pct(y)}%` }}>{y}</b>)}</div>
    </div>
  )
  const row = (r: Row, selected = false) => (
    <li key={r.id} className="trow">
      <button type="button" className="tname" onClick={() => onCompany(r.id)}>
        <b>{t.name(r.id)}</b>
        <span className="small muted">{selected ? `${t.years(r.id)} · selected` : r.note}</span>
      </button>
      {track(r.id, selected)}
      <span className="sr-only">{t.name(r.id)}, active {t.years(r.id)}</span>
    </li>
  )

  if (year) {
    const active = t.activeIn(year).sort((a, b) => t.span(a)!.from - t.span(b)!.from || t.name(a).localeCompare(t.name(b)))
    return (
      <section aria-label="Timeline by year">
        <h1 className="tl-title">{active.length} companies active in {year}</h1>
        <label className="slider">
          <span className="muted">Year</span>
          <input type="range" min={min} max={max} value={year} onChange={(e) => onYear(Number(e.target.value))} aria-label="Year" />
          <b>{year}</b>
        </label>
        <button type="button" className="pill" onClick={() => onYear(undefined)}>Back to {id ? t.name(id) : 'company view'}</button>
        <div className="gantt">
          {axis}
          <ul>{active.map((c) => row({ id: c, note: t.years(c) }))}</ul>
        </div>
        <p className="muted small">Bars run from the first to the last year anyone on the map worked there; a fading end means still active. Only Waterloo-area companies are shown.</p>
      </section>
    )
  }

  if (!picked) return null
  const same = groups.find((g) => g.kind === 'same')!.rows
  return (
    <section aria-label={`Timeline of ${t.name(picked)}`}>
      <p className="tl-title">
        <b>{t.name(picked)}, {t.years(picked)}</b>{' '}
        <button type="button" className="pill" onClick={() => onYear(t.span(picked)!.from)}>Show all companies by year</button>{' '}
        <button type="button" className="link" onClick={() => onFamilyTree(picked)}>Open its family tree</button>
      </p>
      <div className="gantt">
        {axis}
        <ul>{row({ id: picked, note: '' }, true)}</ul>
        {groups.filter((g) => g.kind !== 'same' && g.rows.length).map((g) => (
          <div key={g.kind}>
            <h2 className="group"><span>{g.title}</span> {g.blurb}</h2>
            <ul>{g.rows.map((r) => row(r))}</ul>
          </div>
        ))}
        {same.length > 0 && (
          <div>
            <h2 className="group"><span>{KIND_LABEL.same}</span> {same.length} more</h2>
            {showSame ? (
              <ul>{same.map((r) => row(r))}</ul>
            ) : (
              <button type="button" className="dashed" onClick={() => setShowSame(true)}>Show the {same.length} other companies active then</button>
            )}
          </div>
        )}
      </div>
      <p className="muted small">Bars run from the first to the last year anyone on the map worked there; a fading end means still active. Only Waterloo-area companies are shown.</p>
    </section>
  )
}

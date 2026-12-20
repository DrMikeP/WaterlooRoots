import ShareButton from './ShareButton'
import { Face, PersonChip } from './Face'
import { type TreeModel, narrate } from './model'

const MAX = 5

interface Props {
  t: TreeModel
  id: string
  /** Direction the focus moved, for the slide animation. */
  dir: -1 | 0 | 1
  highlightPerson?: string
  onCompany: (id: string, dir: -1 | 1) => void
  onPerson: (id: string) => void
  onConnector: (id: string) => void
}

export default function FamilyTree({ t, id, dir, highlightPerson, onCompany, onPerson, onConnector }: Props) {
  const roots = t.roots(id)
  const branches = t.branches(id)
  const outside = [...new Set(t.outsideRoots(id).map((l) => l.from))]
  const founders = t.founders(id)
  const unclaimed = t.data.companies.find((c) => c.id === id)?.stats.unclaimed ?? 0
  const others = t.others(id)
  const connectors = t.connectors(id)
  const span = t.span(id)
  const faces = (via: string[]) => via.map((p) => t.people.get(p)).filter((p) => !!p)

  const link = (to: string, via: string[], side: 'root' | 'branch', fromId: string, toId: string) => (
    <li key={`${side}-${to}`} className={`tree-row ${side}`}>
      <button type="button" className="mini" onClick={() => onCompany(to, side === 'root' ? -1 : 1)}>
        <b>{t.name(to)}{t.hasExit(to) && <span className="exit-dot" title={`Exit: ${t.exitText(to)}`}> ★</span>}</b>
        <span className="muted small">
          {t.years(to)} · {t.peopleAt(to).length} people on the map
        </span>
      </button>
      <span className="jump" title={`${faces(via).map((p) => p!.name).join(', ')}: ${t.name(fromId)} to ${t.name(toId)}`}>
        {faces(via).slice(0, 3).map((p) => (
          <Face key={p!.id} person={p!} ring={p!.id === highlightPerson} />
        ))}
      </span>
    </li>
  )

  const cap = <T,>(list: T[]) => ({ shown: list.slice(0, MAX), more: Math.max(0, list.length - MAX) })
  const r = cap(roots), b = cap(branches)

  return (
    <section aria-label={`Family tree of ${t.name(id)}`}>
      <p className="narration" aria-live="polite">
        <strong>{t.name(id)}</strong>
        {narrate(t, id).slice(t.name(id).length)}
      </p>
      <div className={`tree slide${dir === 1 ? '-from-right' : dir === -1 ? '-from-left' : ''}`} key={id}>
        <div className="col roots-col">
          <h2 className="col-title">Roots ←</h2>
          {r.shown.length === 0 && <p className="muted small">No Waterloo-area roots on the map yet.</p>}
          <ul>{r.shown.map((l) => link(l.from, l.via, 'root', l.from, id))}</ul>
          {r.more > 0 && <p className="muted small">+{r.more} more</p>}
          {outside.length > 0 && (
            <>
              <h3 className="col-sub">Also worked at</h3>
              <p className="tags">
                {outside.slice(0, 8).map((o) => (
                  <span key={o} className="tag">{t.name(o)}</span>
                ))}
                {outside.length > 8 && <span className="muted small">+{outside.length - 8} more</span>}
              </p>
            </>
          )}
        </div>

        <article className="focus-card" aria-label={t.name(id)}>
          <h1>{t.name(id)} <ShareButton slug={id} title={t.name(id)} /></h1>
          {t.hasExit(id) && <p className="exit-badge">Exit: {t.exitText(id)}</p>}
          <p className="muted">
            {span ? `${founders.length ? `Founded ${span.from}` : `Active ${t.years(id)}`} · ` : ''}
            {t.peopleAt(id).length} people on the map · {branches.length} {branches.length === 1 ? 'company' : 'companies'} grew from here
          </p>
          {unclaimed > 0 && (
            <p className="muted small headcount">
              {unclaimed} more {unclaimed === 1 ? 'person' : 'people'} worked here and haven't claimed their profile yet, so their names stay private.
            </p>
          )}
          {founders.length > 0 && (
            <>
              <h3 className="card-sub">Founded by</h3>
              <div className="chips">{founders.map((p) => <PersonChip key={p.id} person={p} onOpen={onPerson} />)}</div>
            </>
          )}
          {others.length > 0 && (
            <>
              <h3 className="card-sub">Also worked here</h3>
              <div className="chips">
                {others.slice(0, 8).map((p) => <PersonChip key={p.id} person={p} onOpen={onPerson} />)}
                {others.length > 8 && <span className="muted">+{others.length - 8} more</span>}
              </div>
            </>
          )}
          {t.acquiredBy(id).length > 0 && (
            <>
              <h3 className="card-sub">Acquired</h3>
              <p className="tags">
                {t.acquiredBy(id).map((a) => (
                  <button key={a.companyId} type="button" className="tag connector" onClick={() => onCompany(a.companyId, -1)}>
                    {t.name(a.companyId)} ({a.year})
                  </button>
                ))}
              </p>
            </>
          )}
          {connectors.length > 0 && (
            <>
              <h3 className="card-sub">Connected through</h3>
              <p className="tags">
                {connectors.map((c) => (
                  <button key={c.institutionId} type="button" className="tag connector" onClick={() => onConnector(c.institutionId)} title={`${c.people.length} people passed through ${t.name(c.institutionId)}`}>
                    {t.name(c.institutionId)} · {c.people.length}
                  </button>
                ))}
              </p>
            </>
          )}
        </article>

        <div className="col branches-col">
          <h2 className="col-title">→ Branches</h2>
          {b.shown.length === 0 && <p className="muted small">No companies have grown out of this one yet.</p>}
          <ul>{b.shown.map((l) => link(l.to, l.via, 'branch', id, l.to))}</ul>
          {b.more > 0 && <p className="muted small">+{b.more} more</p>}
        </div>
      </div>
    </section>
  )
}

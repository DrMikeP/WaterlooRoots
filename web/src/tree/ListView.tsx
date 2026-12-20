import { type TreeModel } from './model'

/** The text version of the family tree: everything the tree shows, as plain lists. */
export default function ListView({ t, id, onCompany }: { t: TreeModel; id: string; onCompany: (id: string) => void }) {
  const roots = t.roots(id), branches = t.branches(id)
  const row = (to: string, via: string[]) => (
    <li key={to}>
      <button type="button" className="link" onClick={() => onCompany(to)}>{t.name(to)}</button>{' '}
      <span className="muted">{t.years(to)} · via {via.map((p) => t.people.get(p)?.name).filter(Boolean).join(', ')}</span>
    </li>
  )
  return (
    <section aria-label={`${t.name(id)} as a list`} className="listview">
      <h1>{t.name(id)}</h1>
      <p className="muted">{t.years(id)} · {t.peopleAt(id).length} people on the map</p>
      <h2>Founders</h2>
      <ul>{t.founders(id).map((p) => <li key={p.id}>{p.name}</li>)}</ul>
      <h2>Roots</h2>
      <ul>{roots.map((l) => row(l.from, l.via))}{roots.length === 0 && <li className="muted">None on the map yet</li>}</ul>
      {t.outsideRoots(id).length > 0 && (
        <p className="muted">Also worked at: {[...new Set(t.outsideRoots(id).map((l) => t.name(l.from)))].join(', ')}</p>
      )}
      <h2>Branches</h2>
      <ul>{branches.map((l) => row(l.to, l.via))}{branches.length === 0 && <li className="muted">None yet</li>}</ul>
      <h2>Others who worked here</h2>
      <ul>{t.others(id).map((p) => <li key={p.id}>{p.name}</li>)}</ul>
      <h2>Connected through</h2>
      <ul>{t.connectors(id).map((c) => <li key={c.institutionId}>{t.name(c.institutionId)} ({c.people.length} people)</li>)}</ul>
    </section>
  )
}

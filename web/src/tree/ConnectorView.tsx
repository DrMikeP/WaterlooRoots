import { Face } from './Face'
import type { TreeModel } from './model'

/** A community connector (university, college, accelerator): who passed through, and which Waterloo companies it links. */
export default function ConnectorView({ t, id, onCompany, onPerson }: { t: TreeModel; id: string; onCompany: (id: string) => void; onPerson: (id: string) => void }) {
  const companies = t.connectedCompanies(id)
  const people = [...new Set(companies.flatMap((c) => c.people))].map((p) => t.people.get(p)).filter((p) => !!p)
  return (
    <section aria-label={t.name(id)}>
      <p className="badge family">Community connector</p>
      <h1>{t.name(id)}</h1>
      <p className="muted">
        {people.length} {people.length === 1 ? 'person' : 'people'} on the map passed through, linking {companies.length} Waterloo-area {companies.length === 1 ? 'company' : 'companies'}. Institutions are not part of the family tree; they are where its people crossed paths.
      </p>
      <h2 className="card-sub">People</h2>
      <div className="chips">
        {people.map((p) => (
          <button key={p!.id} type="button" className="chip" onClick={() => onPerson(p!.id)}>
            <Face person={p!} /> {p!.name}
          </button>
        ))}
      </div>
      <h2 className="card-sub">Companies it connects</h2>
      <ul className="cards">
        {companies.map((c) => (
          <li key={c.id}>
            <button type="button" className="mini" onClick={() => onCompany(c.id)}>
              <b>{t.name(c.id)}</b>
              <span className="muted small">{t.years(c.id)} · {c.people.length} {c.people.length === 1 ? 'person' : 'people'} from here</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}

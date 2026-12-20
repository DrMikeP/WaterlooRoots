import { KIND_LABEL, type Relation, type TreeModel } from './model'

/** "Around the same time": the closest relatives active during the focus company's years. */
export default function Around({ t, id, onCompany, onTimeline }: { t: TreeModel; id: string; onCompany: (id: string) => void; onTimeline?: () => void }) {
  const rel = t.relations(id)
  const top = rel.filter((r) => r.kind !== 'family' && r.kind !== 'same').slice(0, 6)
  if (!rel.length) return null
  const years = t.years(id)
  return (
    <section className="around" aria-label="Around the same time">
      <h2>Around the same time</h2>
      <p className="muted">
        {rel.length} other Waterloo-area {rel.length === 1 ? 'company was' : 'companies were'} active during {t.name(id)}'s years ({years}).
      </p>
      <ul className="cards">
        {top.map((r) => <RelationCard key={r.id} t={t} r={r} onOpen={onCompany} />)}
      </ul>
      {onTimeline && (
        <button type="button" className="link" onClick={onTimeline}>See all {rel.length} on the timeline</button>
      )}
    </section>
  )
}

export function RelationCard({ t, r, onOpen }: { t: TreeModel; r: Relation; onOpen: (id: string) => void }) {
  return (
    <li>
      <button type="button" className="mini" onClick={() => onOpen(r.id)}>
        <b>{t.name(r.id)}</b>
        <span className="small">
          <span className={`badge ${r.kind}`}>{KIND_LABEL[r.kind]}</span> <span className="muted" title={r.reason}>{r.reason}</span>
        </span>
      </button>
    </li>
  )
}

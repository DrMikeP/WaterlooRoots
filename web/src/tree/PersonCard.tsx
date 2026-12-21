import ShareButton from './ShareButton'
import { Face } from './Face'
import type { TreeModel } from './model'

/** Person card: side panel on wide screens, bottom sheet on phones. */
export default function PersonCard({
  t, id, onClose, onCompany, onPerson, onShowInTree, onHoverCompany,
}: {
  t: TreeModel
  id: string
  onClose: () => void
  onCompany: (id: string) => void
  onPerson: (id: string) => void
  onShowInTree: (id: string) => void
  /** Hovering or focusing a company name in the career list (the ecosystem page lights that company). */
  onHoverCompany?: (id: string | null) => void
}) {
  const p = t.people.get(id)
  if (!p) return null
  const career = t.career(id)
  const verb = { founded: 'Founded', 'worked-at-institution': 'Worked at', worked: 'Worked at', studied: 'Studied at' } as const
  const nameBtn = (cid: string) =>
    t.isLocal(cid) || t.isInstitution(cid) ? (
      <button type="button" className="link" onClick={() => onCompany(cid)} onMouseEnter={() => onHoverCompany?.(cid)} onMouseLeave={() => onHoverCompany?.(null)} onFocus={() => onHoverCompany?.(cid)} onBlur={() => onHoverCompany?.(null)}>{t.name(cid)}</button>
    ) : (
      <span>{t.name(cid)}</span>
    )
  return (
    <aside className="person-card" aria-label={p.name}>
      <button type="button" className="close" onClick={onClose} aria-label="Close">×</button>
      <div className="pc-head">
        <Face person={p} />
        <div>
          <h2>{p.name}</h2>
          {p.headline && <p className="muted small">{p.headline}</p>}
        </div>
      </div>
      <p>
        <button type="button" className="pill" onClick={() => onShowInTree(id)}>Show {p.name.split(' ')[0]} in the family tree</button>{' '}
        <ShareButton slug={id} title={p.name} />
      </p>
      <h3 className="card-sub">Career</h3>
      <ul className="career">
        {career.map((c, i) => (
          <li key={i}>
            <span className="yrs">{c.from ?? '?'}–{c.to ?? '?'}</span>
            <div>
              <b>{verb[c.kind]}</b> {nameBtn(c.companyId)}
              {c.afterAcquisition && <div className="muted small">Stayed after {t.name(c.afterAcquisition)} acquired it</div>}
              {c.cofounders.length > 0 && (
                <span className="muted small">
                  {' '}with{' '}
                  {c.cofounders.map((o, j) => (
                    <span key={o.id}>
                      {j > 0 && ', '}
                      <button type="button" className="link" onClick={() => onPerson(o.id)}>{o.name}</button>
                    </span>
                  ))}
                </span>
              )}
              {c.titles.length > 0 && <div className="muted small">{c.titles.join(' · ')}</div>}
            </div>
          </li>
        ))}
      </ul>
      {p.linkedinUrl && (
        <p>
          <a className="pill" href={p.linkedinUrl} target="_blank" rel="noreferrer noopener">LinkedIn profile</a>
        </p>
      )}
    </aside>
  )
}

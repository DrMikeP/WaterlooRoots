import { useEffect, useState } from 'react'
import { api, type AddRequestRow, type PersonRow } from '../lib/admin'

/** "Add myself" requests from the public map. Reviewing one means checking the person, then sending them a claim link (People tab). */
export default function AddRequests() {
  const [rows, setRows] = useState<AddRequestRow[]>([])
  const [error, setError] = useState<string>()
  const load = () => api.addRequests().then(setRows, (e: Error) => setError(e.message))
  useEffect(() => void load(), [])
  const resolve = async (id: string, status: 'done' | 'dismissed') => {
    setError(undefined)
    try {
      await api.resolveAddRequest(id, status)
    } catch (e) {
      setError((e as Error).message)
    }
    await load()
  }
  const [people, setPeople] = useState<PersonRow[]>([])
  const [match, setMatch] = useState<{ id: string; q: string }>()
  const [link, setLink] = useState<{ name: string; email: string; url: string }>()
  useEffect(() => void api.people().then(setPeople, () => undefined), [])
  const invite = async (r: AddRequestRow, p: PersonRow) => {
    setError(undefined)
    try {
      const { token } = await api.createClaim(p.id)
      const url = `${window.location.origin}/claim/${token}`
      await navigator.clipboard?.writeText(url).catch(() => undefined)
      setLink({ name: p.name, email: r.email, url })
      setMatch(undefined)
      await api.resolveAddRequest(r.id, 'done')
    } catch (e) {
      setError((e as Error).message)
    }
    await load()
  }
  const open = rows.filter((r) => r.status === 'open')
  const where = (r: AddRequestRow) => (r.companyId ? r.companyId : `${r.fromId} → ${r.toId}`)
  return (
    <section>
      <h2>"Add myself" requests ({open.length} waiting)</h2>
      <p className="muted">Visitors who say they were at a company or made a move on the map. Check them, then match the request to their record to get a claim link (copied; send it to them yourself), or dismiss it.</p>
      {error && <p className="alert">{error}</p>}
      {link && (
        <p className="alert" role="status">
          Claim link for <b>{link.name}</b> (copied; shown once). Send it to {link.email} yourself:
          <br /><input readOnly value={link.url} aria-label="Claim link" style={{ width: '100%' }} onFocus={(e) => e.target.select()} />
        </p>
      )}
      {rows.length === 0 ? (
        <p className="muted">None yet.</p>
      ) : (
        <table className="admin-table">
          <thead><tr><th>When</th><th>Who</th><th>Where</th><th>What they said</th><th /></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <td>{r.createdAt.slice(0, 10)}</td>
                <td>{r.name}<br /><a href={`mailto:${r.email}`}>{r.email}</a>{r.linkedinUrl && <><br /><a href={r.linkedinUrl} target="_blank" rel="noopener noreferrer nofollow">LinkedIn ↗</a></>}</td>
                <td>{where(r)}</td>
                <td>{r.note}</td>
                <td>{r.status === 'open' ? <><button type="button" className="pill" onClick={() => setMatch({ id: r.id, q: r.name })}>Match to a person</button> <button type="button" className="pill" onClick={() => void resolve(r.id, 'done')}>Done</button> <button type="button" className="pill" onClick={() => void resolve(r.id, 'dismissed')}>Dismiss</button>
                  {match?.id === r.id && (
                    <div>
                      <input autoFocus aria-label="Find the person" value={match.q} onChange={(e) => setMatch({ id: r.id, q: e.target.value })} />
                      <ul>
                        {people.filter((p) => p.status === 'unclaimed' && match.q.trim() && p.name.toLowerCase().includes(match.q.trim().toLowerCase())).slice(0, 6).map((p) => (
                          <li key={p.id}>{p.name} <span className="muted small">{p.headline}</span> <button type="button" className="pill" onClick={() => void invite(r, p)}>Invite to claim</button></li>
                        ))}
                      </ul>
                    </div>
                  )}
                </> : r.status}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  )
}

import { useEffect, useState } from 'react'
import { api, type AddRequestRow } from '../lib/admin'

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
  const open = rows.filter((r) => r.status === 'open')
  const where = (r: AddRequestRow) => (r.companyId ? r.companyId : `${r.fromId} → ${r.toId}`)
  return (
    <section>
      <h2>"Add myself" requests ({open.length} waiting)</h2>
      <p className="muted">Visitors who say they were at a company or made a move on the map. Check them, then send a claim link from the People tab and mark the request done.</p>
      {error && <p className="alert">{error}</p>}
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
                <td>{r.status === 'open' ? <><button type="button" className="pill" onClick={() => void resolve(r.id, 'done')}>Done</button> <button type="button" className="pill" onClick={() => void resolve(r.id, 'dismissed')}>Dismiss</button></> : r.status}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  )
}

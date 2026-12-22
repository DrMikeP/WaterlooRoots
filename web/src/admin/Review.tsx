import { useEffect, useState } from 'react'
import { api, type ApiQueueRow } from '../lib/admin'

type Fact = ApiQueueRow['facts'][number]
const FIELDS: { key: 'foundedYear' | 'hqCity' | 'endYear' | 'headcount' | 'operating'; label: string }[] = [
  { key: 'foundedYear', label: 'Founded' },
  { key: 'hqCity', label: 'Headquarters' },
  { key: 'endYear', label: 'Closed' },
  { key: 'operating', label: 'Status' },
  { key: 'headcount', label: 'Peak headcount' },
]

/** One list of everything waiting to be checked: Company · Fact · Now · Proposed · Source, with a tick box per company. */
export default function Review() {
  const [rows, setRows] = useState<ApiQueueRow[]>([])
  const [error, setError] = useState<string>()
  const [off, setOff] = useState<Record<string, Set<string>>>({}) // unticked company ids per batch
  const [busy, setBusy] = useState<string>()
  const load = () => api.apiQueue().then(setRows, (e: Error) => setError(e.message))
  useEffect(() => void load(), [])
  const pending = rows.filter((r) => r.status === 'pending')
  const past = rows.filter((r) => r.status !== 'pending')

  const toggle = (batch: string, id: string) =>
    setOff((o) => {
      const s = new Set(o[batch] ?? [])
      if (!s.delete(id)) s.add(id)
      return { ...o, [batch]: s }
    })
  const all = (r: ApiQueueRow, on: boolean) => setOff((o) => ({ ...o, [r.id]: on ? new Set() : new Set(r.facts.map((f) => f.id)) }))
  const decide = async (r: ApiQueueRow, ok: boolean) => {
    setError(undefined)
    setBusy(r.id)
    try {
      await (ok ? api.approveApiBatch(r.id, [...(off[r.id] ?? [])]) : api.rejectApiBatch(r.id))
    } catch (e) {
      setError((e as Error).message)
    }
    setBusy(undefined)
    await load()
  }

  return (
    <section>
      <h2>Review</h2>
      <p className="muted">Facts sent by research threads, uploads and imports. Nothing here changes the database until you approve it, and approving never publishes the map; that happens on the Publish page.</p>
      {error && <p className="alert">{error}</p>}
      {!pending.length && <p className="muted">Nothing is waiting for review.</p>}
      {pending.map((r) => {
        const unticked = off[r.id] ?? new Set<string>()
        const ticked = r.facts.length - [...r.facts].filter((f) => unticked.has(f.id)).length
        const extra = Math.max(0, r.summary.updatedCompanies.length - r.facts.length)
        return (
          <div key={r.id} className="admin-card">
            <p>
              <strong>{r.by}</strong> · {r.at.slice(0, 16).replace('T', ' ')} · {r.summary.newCompanies.length} new, {r.summary.updatedCompanies.length} updated companies, {r.summary.people} people
            </p>
            {!!r.summary.notStored.length && <p className="muted">Not stored (meet no display criterion): {r.summary.notStored.join(', ')}</p>}
            {!!r.summary.newCompanies.length && <p>New companies: {r.summary.newCompanies.join(', ')}</p>}
            {r.capital?.map((l) => <p key={l} className="muted">{l}</p>)}
            {!!r.facts.length && (
              <table className="admin-table">
                <thead>
                  <tr>
                    <th><input type="checkbox" aria-label="Select all in this batch" checked={ticked === r.facts.length} onChange={(e) => all(r, e.target.checked)} /></th>
                    <th>Company</th><th>Fact</th><th>Now</th><th>Proposed</th>
                  </tr>
                </thead>
                <tbody>
                  {r.facts.map((f) => {
                    const now = r.now?.[f.id]
                    const lines = FIELDS.filter((x) => f[x.key] != null)
                    return lines.map((x, i) => (
                      <tr key={f.id + x.key}>
                        <td>{i === 0 && <input type="checkbox" aria-label={`Include ${now?.name ?? f.id}`} checked={!unticked.has(f.id)} onChange={() => toggle(r.id, f.id)} />}</td>
                        <td>{i === 0 ? now?.name ?? f.id : ''}</td>
                        <td>{x.label}</td>
                        <td>{now?.[x.key] ?? <span className="muted">blank</span>}</td>
                        <td><strong>{(f as Fact)[x.key]}</strong></td>
                      </tr>
                    ))
                  })}
                </tbody>
              </table>
            )}
            {extra > 0 && <p className="muted">{extra} more companies are changed by this batch (events, links); they are included when you approve.</p>}
            <p className="muted">
              Sources:{' '}
              {r.sources.map((s) => <span key={s.url}><a href={s.url} target="_blank" rel="noreferrer noopener">{s.label}</a>{' '}</span>)}
            </p>
            <p>
              <button type="button" className="cta" disabled={busy === r.id} onClick={() => void decide(r, true)}>
                {unticked.size ? `Approve ticked (${ticked})` : r.facts.length ? `Approve all (${r.facts.length})` : 'Approve'}
              </button>{' '}
              <button type="button" className="pill" disabled={busy === r.id} onClick={() => void decide(r, false)}>Reject batch</button>
            </p>
          </div>
        )
      })}
      {!!past.length && (
        <details>
          <summary>Earlier batches ({past.length})</summary>
          <ul>
            {past.map((r) => (
              <li key={r.id}>{r.at.slice(0, 16).replace('T', ' ')} · {r.by} · {r.status}{r.note ? ` · ${r.note}` : ''}</li>
            ))}
          </ul>
        </details>
      )}
    </section>
  )
}

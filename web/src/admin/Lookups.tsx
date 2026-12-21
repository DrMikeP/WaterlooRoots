import { useEffect, useState } from 'react'
import { api, type CompanyList, type Enrichments } from '../lib/admin'

type Apply = { website: boolean; foundedYear: boolean; logo: boolean }

/** Website, founded year and logo lookups for companies: Claude searches the web, you approve what goes on the map. */
export default function Lookups({ companies }: { companies: CompanyList['companies'] }) {
  const [data, setData] = useState<Enrichments>()
  const [error, setError] = useState<string>()
  const [note, setNote] = useState<string>()
  const [busy, setBusy] = useState(false)
  const [pick, setPick] = useState('')
  const [ticks, setTicks] = useState<Record<string, Apply>>({})
  const load = () => api.enrichments().then(setData, (e: Error) => setError(e.message))
  useEffect(() => void load(), [])

  const look = async (ids?: string[]) => {
    setBusy(true)
    setError(undefined)
    setNote('Looking things up… this can take a minute or two.')
    try {
      const r = await api.enrich(ids)
      const count = (o: string) => r.results.filter((x) => x.outcome === o).length
      setNote(`${count('suggested')} suggestion(s), ${count('nothing-found')} with nothing found, ${count('failed')} failed${count('over-budget') ? `, ${count('over-budget')} skipped (daily limit)` : ''}.${r.results.find((x) => x.error)?.error ? ` ${r.results.find((x) => x.error)!.error}` : ''}`)
      await load()
    } catch (e) {
      setNote(undefined)
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  const decide = async (companyId: string, decision: 'approve' | 'reject', apply?: Apply) => {
    setError(undefined)
    try {
      const r = await api.decideEnrichment({ companyId, decision, apply })
      setNote(r.logoError ? `Saved ${r.applied.join(', ') || 'nothing'}. Logo not saved: ${r.logoError}.` : decision === 'approve' ? `Saved ${r.applied.join(', ') || 'nothing'}. Publish to show it on the map.` : 'Rejected.')
      await load()
    } catch (e) {
      setError((e as Error).message)
    }
  }
  /** Applies each row with whatever is ticked on it (everything by default), one after another. */
  const approveAll = async () => {
    const rows = data?.pending ?? []
    setError(undefined)
    setBusy(true)
    let saved = 0
    let failed = 0
    let logoFailed = 0
    for (const p of rows) {
      try {
        const r = await api.decideEnrichment({ companyId: p.companyId, decision: 'approve', apply: tick(p.companyId) })
        if (r.applied.length) saved++
        if (r.logoError) logoFailed++
      } catch (e) {
        failed++
        setError((e as Error).message)
      }
    }
    setNote(`Approved ${saved} of ${rows.length}${failed ? `, ${failed} failed` : ''}${logoFailed ? `, ${logoFailed} logo(s) not saved` : ''}. Publish to show it on the map.`)
    setBusy(false)
    await load()
  }
  const tick = (id: string): Apply => ticks[id] ?? { website: true, foundedYear: true, logo: true }

  return (
    <div>
      <h2>Website, founded year and logo lookups</h2>
      <p className="muted">
        Claude searches the web for each company's official website, founding year and logo. Nothing is saved until you approve it here, logos are copied to our own storage, and changes reach the public map after you publish.
        {data && ` Today: ${data.usage.lookups} of ${data.usage.dailyLimit} lookups used (${data.usage.searches} searches, ${data.usage.inputTokens + data.usage.outputTokens} tokens); at most ${data.usage.perRun} per click.`}
      </p>
      {error && <p className="alert">{error}</p>}
      {note && <p role="status">{note}</p>}
      <div className="actions">
        <button type="button" className="cta" disabled={busy || data?.unlooked === 0} onClick={() => void look()}>
          {busy ? 'Looking…' : `Look up the next ${Math.min(data?.usage.perRun ?? 10, data?.unlooked ?? 10)} companies${data ? ` (${data.unlooked} have no website yet)` : ''}`}
        </button>
        <select value={pick} onChange={(e) => setPick(e.target.value)} aria-label="Company to look up">
          <option value="">One company…</option>
          {companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <button type="button" className="pill" disabled={busy || !pick} onClick={() => void look([pick])}>Look up</button>
      </div>
      {data && data.pending.length > 0 && (
        <p>
          <button type="button" className="cta" disabled={busy} onClick={() => void approveAll()}>Approve all ({data.pending.length})</button>
          <span className="muted small"> Applies the ticked items on every row below; untick what you don't want first.</span>
        </p>
      )}
      {data && data.pending.length > 0 && (
        <table className="admin-table">
          <thead><tr><th>Company</th><th>Found</th><th>Sources</th><th /></tr></thead>
          <tbody>
            {data.pending.map((p) => {
              const a = tick(p.companyId)
              const set = (patch: Partial<Apply>) => setTicks((t) => ({ ...t, [p.companyId]: { ...a, ...patch } }))
              return (
                <tr key={p.companyId}>
                  <td><b>{p.companyName}</b><div className="muted small">{p.confidence} confidence{p.note ? ` · ${p.note}` : ''}</div></td>
                  <td>
                    {p.website && <label className="block"><input type="checkbox" checked={a.website} onChange={(e) => set({ website: e.target.checked })} /> <a href={p.website} target="_blank" rel="noopener noreferrer nofollow">{p.website}</a>{p.current.website ? <span className="muted small"> (replaces {p.current.website})</span> : null}</label>}
                    {p.foundedYear && <label className="block"><input type="checkbox" checked={a.foundedYear} onChange={(e) => set({ foundedYear: e.target.checked })} /> Founded {p.foundedYear}{p.current.foundedYear ? <span className="muted small"> (now {p.current.foundedYear})</span> : null}</label>}
                    {p.logoUrl && <label className="block"><input type="checkbox" checked={a.logo} onChange={(e) => set({ logo: e.target.checked })} /> Logo <img src={p.logoUrl} alt="" referrerPolicy="no-referrer" style={{ height: 28, verticalAlign: 'middle', background: '#fff', border: '1px solid var(--line)', marginLeft: 6 }} /></label>}
                  </td>
                  <td className="muted small">{p.sources.map((s) => <div key={s}><a href={s} target="_blank" rel="noopener noreferrer nofollow">{new URL(s).hostname.replace(/^www\./, '')}</a></div>)}</td>
                  <td>
                    <button type="button" className="cta" onClick={() => void decide(p.companyId, 'approve', a)}>Approve ticked</button>{' '}
                    <button type="button" className="pill" onClick={() => void decide(p.companyId, 'reject')}>Reject</button>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      )}
      {data && data.pending.length === 0 && <p className="muted">No suggestions are waiting.</p>}
    </div>
  )
}

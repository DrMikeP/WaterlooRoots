import { useEffect, useState } from 'react'
import { api, type Overview, type PublishLogRow, type PublishPreview } from '../lib/admin'

const FIELD: Record<string, string> = { foundedYear: 'founding year', endYear: 'closing year', headcount: 'peak headcount', website: 'website', logo: 'logo', name: 'name', hqCity: 'headquarters', status: 'status', headline: 'headline', location: 'location', linkedinUrl: 'link', isFounder: 'founder', variants: 'other names', type: 'type', placeholder: 'placeholder', isWaterlooArea: 'Waterloo area' }
const what = (fields?: string[]) => (fields ?? []).map((f) => FIELD[f] ?? f).join(', ')
const total = (t: PublishPreview['total']) => t.added + t.removed + t.changed

/** Publishing rebuilds the public map from the database. Approving anything never does this by itself. */
export default function Publish({ refresh }: { data: Overview | undefined; refresh: () => void }) {
  const [preview, setPreview] = useState<PublishPreview>()
  const [history, setHistory] = useState<PublishLogRow[]>([])
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState<string>()
  const [error, setError] = useState<string>()
  const load = () => {
    api.previewPublish().then(setPreview, (e: Error) => setError(e.message))
    api.publishHistory().then(setHistory, () => undefined)
  }
  useEffect(load, [])
  const publish = async () => {
    setBusy(true)
    setError(undefined)
    try {
      const r = await api.publish()
      setDone(`Published: ${r.people} people and ${r.companies} companies are live.`)
      setConfirming(false)
      refresh()
      load()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  const n = preview ? total(preview.total) : 0
  const row = (label: string, a: number | undefined, b: number) => (
    <tr><td>{label}</td><td>{a ?? '–'}</td><td>→</td><td><b>{b}</b></td></tr>
  )
  return (
    <div>
      <h1>Publish</h1>
      <p className="muted">Publishing makes the public map match the database. Approving research or importing data changes the database only.</p>
      {error && <p className="alert">{error}</p>}
      {done && <p role="status" className="ok">{done}</p>}
      {!preview ? <p>Loading…</p> : (
        <>
          <table className="admin-table publish-counts">
            <thead><tr><th /><th>Live now</th><th /><th>After publishing</th></tr></thead>
            <tbody>
              {row('People named or counted', preview.live?.people, preview.after.people)}
              {row('Companies', preview.live?.companies, preview.after.companies)}
              {row('Threads (people moving between companies)', preview.live?.links, preview.after.links)}
            </tbody>
          </table>
          {!preview.live && <p className="muted">Nothing has been published yet, so the live site shows the made-up sample network.</p>}
          <div className="actions">
            {confirming ? (
              <>
                <span>Publish {n} {n === 1 ? 'change' : 'changes'} to the live site?</span>
                <button type="button" className="pill publish" disabled={busy} onClick={() => void publish()}>{busy ? 'Publishing…' : 'Yes, publish'}</button>
                <button type="button" className="pill" disabled={busy} onClick={() => setConfirming(false)}>Cancel</button>
              </>
            ) : (
              <button type="button" className="pill publish" disabled={n === 0} onClick={() => setConfirming(true)}>{n === 0 ? 'Nothing to publish' : `Publish ${n} ${n === 1 ? 'change' : 'changes'}`}</button>
            )}
          </div>
          <h2>Changes</h2>
          {n === 0 ? <p className="muted">The live map already matches the database.</p> : (
            <>
              <p className="muted">{preview.total.added} added, {preview.total.changed} changed, {preview.total.removed} removed{preview.truncated ? ` (showing the first ${preview.changes.length})` : ''}.</p>
              <table className="admin-table">
                <thead><tr><th>What</th><th>Name</th><th>Change</th></tr></thead>
                <tbody>
                  {preview.changes.map((c) => (
                    <tr key={`${c.kind}${c.id}`}>
                      <td>{c.kind === 'company' ? 'Company' : 'Person'}</td>
                      <td>{c.name}</td>
                      <td>{c.change === 'changed' ? `Changed: ${what(c.fields)}` : c.change === 'added' ? 'Added' : 'Removed'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}
          <h2>History</h2>
          {history.length === 0 ? <p className="muted">No publishes recorded yet.</p> : (
            <table className="admin-table">
              <thead><tr><th>When</th><th>By</th><th>Result</th><th>Changes</th></tr></thead>
              <tbody>
                {history.map((h) => (
                  <tr key={h.id}>
                    <td>{new Date(h.at).toLocaleString()}</td>
                    <td>{h.by}</td>
                    <td>{h.people} people, {h.companies} companies</td>
                    <td>{h.added} added, {h.changed} changed, {h.removed} removed</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </>
      )}
    </div>
  )
}

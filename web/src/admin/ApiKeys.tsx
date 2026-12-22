import { useEffect, useState } from 'react'
import Goose from './Goose'
import { api, type ApiQueueRow } from '../lib/admin'

type Key = Awaited<ReturnType<typeof api.apiKeys>>[number]

/** Keys for outside research agents (docs/RESEARCH_API.md). A new key is shown once; only its hash is kept. */
export default function ApiKeys() {
  const [keys, setKeys] = useState<Key[]>([])
  const [label, setLabel] = useState('')
  const [upNote, setUpNote] = useState<string>()
  const [applyNow, setApplyNow] = useState(false)
  const [replace, setReplace] = useState(false)
  const [fresh, setFresh] = useState<string>()
  const [error, setError] = useState<string>()
  const [queue, setQueue] = useState<ApiQueueRow[]>([])
  const loadQueue = () => api.apiQueue().then(setQueue, (e: Error) => setError(e.message))
  useEffect(() => void loadQueue(), [])
  const decide = async (row: ApiQueueRow, ok: boolean) => {
    setError(undefined)
    try {
      await (ok ? api.approveApiBatch(row.id) : api.rejectApiBatch(row.id))
      await loadQueue()
    } catch (e) {
      setError((e as Error).message)
      await loadQueue()
    }
  }
  const load = () => api.apiKeys().then(setKeys, (e: Error) => setError(e.message))
  useEffect(() => void load(), [])

  const create = async () => {
    setError(undefined)
    try {
      setFresh((await api.createApiKey(label)).key)
      setLabel('')
      await load()
    } catch (e) {
      setError((e as Error).message)
    }
  }
  const upload = async (file: File | undefined) => {
    if (!file) return
    setError(undefined)
    setUpNote('Checking…')
    try {
      const batch: unknown = JSON.parse(await file.text())
      const r = await api.uploadBatch(batch, { applyNow, replace })
      const sum = r.summary
      const what = `${sum.newCompanies.length} new and ${sum.updatedCompanies.length} updated companies, ${sum.people} people${sum.logos?.length ? `, ${sum.logos.length} logos` : ''}${sum.funds?.length ? `, ${sum.funds.length} funds` : ''}${sum.investments ? `, ${sum.investments} investments` : ''}${sum.fundRoles ? `, ${sum.fundRoles} fund people` : ''}`
      setUpNote(r.queued ? `Checked and queued for review: ${what}. Approve it below.` : `Applied now: ${what}.${r.applied?.logoErrors?.length ? ` Logo problems: ${r.applied.logoErrors.join('; ')}` : ''}`)
      await loadQueue()
    } catch (e) {
      setUpNote(undefined)
      setError(e instanceof SyntaxError ? 'That file is not valid JSON.' : (e as Error).message)
    }
  }
  const revoke = async (k: Key) => {
    if (!window.confirm(`Revoke "${k.label}"? Anything using it stops working immediately.`)) return
    try {
      await api.revokeApiKey(k.id)
      await load()
    } catch (e) {
      setError((e as Error).message)
    }
  }

  return (
    <section>
      <h2>Research API keys</h2>
      <p className="muted">
        A machine with a key can add and update companies from public sources at <code>https://waterlooroots.web.app/api/v1</code>. Batches wait in the review queue below until you approve them; turn on auto-accept for a key you trust. Every request is logged. See docs/RESEARCH_API.md.
      </p>
      {error && <p className="alert">{error}</p>}
      {fresh && (
        <p role="status" className="alert">
          Copy this key now; it is shown only once: <code>{fresh}</code>
        </p>
      )}
      <p>
        <input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Which machine? e.g. research laptop" aria-label="Key label" />{' '}
        <button type="button" className="pill" disabled={!label.trim()} onClick={create}>
          Create a key
        </button>
      </p>
      <h3>Upload a batch</h3>
      <p className="muted">Choose a research batch file (the JSON format in docs/RESEARCH_API.md). It gets the same checks as the API and, unless you tick the box, waits in the queue below for your approval.</p>
      <p>
        <input type="file" accept="application/json,.json" aria-label="Batch JSON file" onChange={(e) => { void upload(e.target.files?.[0]); e.target.value = '' }} />
      </p>
      <p>
        <label><input type="checkbox" checked={applyNow} onChange={(e) => setApplyNow(e.target.checked)} /> Apply right away (skip the queue; still waits for Publish)</label>{' '}
        <label><input type="checkbox" checked={replace} onChange={(e) => setReplace(e.target.checked)} /> Overwrite existing facts and logos</label>
      </p>
      {upNote && <p role="status">{upNote}</p>}
      <Goose onFinished={() => void loadQueue()} />
      <h3>Research queue</h3>
      {!queue.length && <p className="muted">Nothing has been sent yet.</p>}
      {queue.map((r) => (
        <details key={r.id} open={r.status === 'pending'} className="admin-card">
          <summary>
            <strong>{r.by}</strong> · {r.at.slice(0, 16).replace('T', ' ')} · {r.status}
            {' · '}{r.summary.newCompanies.length} new, {r.summary.updatedCompanies.length} updated companies, {r.summary.people} people{r.summary.logos?.length ? `, ${r.summary.logos.length} logos` : ''}{r.summary.funds?.length ? `, ${r.summary.funds.length} funds` : ''}{r.summary.investments ? `, ${r.summary.investments} investments` : ''}{r.summary.fundRoles ? `, ${r.summary.fundRoles} fund people` : ''}
          </summary>
          {r.note && <p className="alert">{r.note}</p>}
          {!!r.summary.notStored.length && <p className="muted">Not stored (meet no display criterion): {r.summary.notStored.join(', ')}</p>}
          {!!r.summary.newCompanies.length && <p>New: {r.summary.newCompanies.join(', ')}</p>}
          <ul>
            {r.facts.map((f) => (
              <li key={f.id}>
                {f.id}: {[f.foundedYear && `founded ${f.foundedYear}`, f.hqCity, f.endYear && `closed ${f.endYear}`, f.headcount && `peak ${f.headcount} people`].filter(Boolean).join(', ')}
              </li>
            ))}
          </ul>
          {!!r.capital?.length && <ul>{r.capital.map((line) => <li key={line}>{line}</li>)}</ul>}
          <p className="muted">
            Sources:{' '}
            {r.sources.map((s) => (
              <span key={s.url}><a href={s.url} target="_blank" rel="noreferrer noopener">{s.label}</a>{' '}</span>
            ))}
          </p>
          {r.status === 'pending' && (
            <p>
              <button type="button" className="pill" onClick={() => decide(r, true)}>Approve</button>{' '}
              <button type="button" className="pill" onClick={() => decide(r, false)}>Reject</button>
            </p>
          )}
        </details>
      ))}
      <h3>Keys</h3>
      <table className="admin-table">
        <thead>
          <tr><th>Label</th><th>Created</th><th>Last used</th><th>Requests</th><th>Refused</th><th>Auto-accept</th><th /></tr>
        </thead>
        <tbody>
          {keys.map((k) => (
            <tr key={k.id}>
              <td>{k.label}{k.revoked ? ' (revoked)' : ''}</td>
              <td>{k.createdAt.slice(0, 10)}</td>
              <td>{k.lastUsedAt ? k.lastUsedAt.slice(0, 16).replace('T', ' ') : 'never'}</td>
              <td>{k.uses}</td>
              <td>{k.rejections}</td>
              <td>
                {!k.revoked && (
                  <label title="Off: batches wait in the review queue. On: they go into the database straight away (the map still waits for Publish).">
                    <input
                      type="checkbox"
                      checked={k.autoAccept}
                      onChange={(e) => {
                        if (e.target.checked && !window.confirm(`Let "${k.label}" change the database without review?`)) return
                        api.setApiKeyAutoAccept(k.id, e.target.checked).then(load, (err: Error) => setError(err.message))
                      }}
                    />{' '}
                    {k.autoAccept ? 'on' : 'off'}
                  </label>
                )}
              </td>
              <td>{!k.revoked && <button type="button" className="pill" onClick={() => revoke(k)}>Revoke</button>}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  )
}

import { useEffect, useState } from 'react'
import { api } from '../lib/admin'

const BRIEF = `You are researching Waterloo-region tech companies for the WaterlooRoots map. Use public sources only (never LinkedIn).
1. Read the live gaps first: GET https://waterlooroots.web.app/api/v1/gaps (and /companies). Do not work from old seed files.
2. Fill only blanks: founding year, headquarters city, closing year, peak headcount, venture funding. Every fact needs a source link.
3. Send findings as a batch (format in docs/RESEARCH_API.md): POST https://waterlooroots.web.app/api/v1/batch with the research key in the Authorization header. Batches wait in Review for the admin to approve.
4. Keep each batch under 700 KB and say which companies you could not find.`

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
      const what = `${sum.newCompanies.length} new and ${sum.updatedCompanies.length} updated companies, ${sum.people} people${sum.logos?.length ? `, ${sum.logos.length} logos` : ''}`
      setUpNote(r.queued ? `Checked and queued for review: ${what}. Approve it in Review.` : `Applied now: ${what}.${r.applied?.logoErrors?.length ? ` Logo problems: ${r.applied.logoErrors.join('; ')}` : ''}`)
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
        A machine with a key can add and update companies from public sources at <code>https://waterlooroots.web.app/api/v1</code>. Batches wait in Review until you approve them; turn on auto-accept for a key you trust. Every request is logged. See docs/RESEARCH_API.md.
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
      <h3>Copy research brief</h3>
      <p className="muted">Paste this into a Claude thread that has the research key. It asks for blanks to be filled from public sources and sent to Review.</p>
      <p>
        <button type="button" className="pill" onClick={() => void navigator.clipboard?.writeText(BRIEF).then(() => setUpNote('Brief copied.'), () => setUpNote('Could not copy; select the text manually.'))}>Copy research brief</button>
      </p>
      <h3>Upload a batch</h3>
      <p className="muted">Choose a research batch file (the JSON format in docs/RESEARCH_API.md). It gets the same checks as the API and, unless you tick the box, waits in Review for your approval.</p>
      <p>
        <input type="file" accept="application/json,.json" aria-label="Batch JSON file" onChange={(e) => { void upload(e.target.files?.[0]); e.target.value = '' }} />
      </p>
      <p>
        <label><input type="checkbox" checked={applyNow} onChange={(e) => setApplyNow(e.target.checked)} /> Apply right away (skip the queue; still waits for Publish)</label>{' '}
        <label><input type="checkbox" checked={replace} onChange={(e) => setReplace(e.target.checked)} /> Overwrite existing facts and logos</label>
      </p>
      {upNote && <p role="status">{upNote}</p>}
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

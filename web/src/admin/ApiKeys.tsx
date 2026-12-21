import { useEffect, useState } from 'react'
import { api } from '../lib/admin'

type Key = Awaited<ReturnType<typeof api.apiKeys>>[number]

/** Keys for outside research agents (docs/RESEARCH_API.md). A new key is shown once; only its hash is kept. */
export default function ApiKeys() {
  const [keys, setKeys] = useState<Key[]>([])
  const [label, setLabel] = useState('')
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
        A machine with a key can add and update companies from public sources at <code>https://waterlooroots.web.app/api/v1</code>. Changes go live straight away; each is logged. See docs/RESEARCH_API.md.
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
      <table className="admin-table">
        <thead>
          <tr><th>Label</th><th>Created</th><th>Last used</th><th>Requests</th><th /></tr>
        </thead>
        <tbody>
          {keys.map((k) => (
            <tr key={k.id}>
              <td>{k.label}{k.revoked ? ' (revoked)' : ''}</td>
              <td>{k.createdAt.slice(0, 10)}</td>
              <td>{k.lastUsedAt ? k.lastUsedAt.slice(0, 16).replace('T', ' ') : 'never'}</td>
              <td>{k.uses}</td>
              <td>{!k.revoked && <button type="button" className="pill" onClick={() => revoke(k)}>Revoke</button>}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  )
}

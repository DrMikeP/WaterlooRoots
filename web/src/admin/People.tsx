import { useEffect, useMemo, useState } from 'react'
import { api, type PersonRow } from '../lib/admin'

export default function People() {
  const [rows, setRows] = useState<PersonRow[]>([])
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [q, setQ] = useState('')
  const [error, setError] = useState<string>()
  const [link, setLink] = useState<{ name: string; url: string; expiresAt: string }>()
  const load = () => api.people().then(setRows, (e: Error) => setError(e.message))
  useEffect(() => void load(), [])
  const shown = useMemo(() => rows.filter((r) => r.name.toLowerCase().includes(q.toLowerCase())), [rows, q])

  const apply = async (hidden: boolean) => {
    try {
      await api.setHidden([...selected], hidden)
      setSelected(new Set())
      await load()
    } catch (e) {
      setError((e as Error).message)
    }
  }
  const claimLink = async (r: PersonRow) => {
    try {
      const { token, expiresAt } = await api.createClaim(r.id)
      const url = `${window.location.origin}/claim/${token}`
      setLink({ name: r.name, url, expiresAt })
      await navigator.clipboard?.writeText(url).catch(() => undefined)
    } catch (e) {
      setError((e as Error).message)
    }
  }
  const toggle = (id: string) => setSelected((s) => (s.has(id) ? new Set([...s].filter((x) => x !== id)) : new Set(s).add(id)))

  return (
    <div>
      <h1>People</h1>
      <p className="muted">Hidden people are never shown on the public map. Changes take effect after you publish from the Overview tab.</p>
      {error && <p className="alert">{error}</p>}
      {link && (
        <p className="alert" role="status">
          Claim link for <b>{link.name}</b> (copied; shown once, expires {new Date(link.expiresAt).toLocaleDateString()}). Send it to them yourself:
          <br /><input readOnly value={link.url} aria-label="Claim link" style={{ width: '100%' }} onFocus={(e) => e.target.select()} />
        </p>
      )}
      <div className="actions">
        <input type="search" placeholder="Filter by name" aria-label="Filter by name" value={q} onChange={(e) => setQ(e.target.value)} />
        <button type="button" className="pill" disabled={!selected.size} onClick={() => void apply(false)}>Show selected ({selected.size})</button>
        <button type="button" className="pill" disabled={!selected.size} onClick={() => void apply(true)}>Hide selected</button>
        <button type="button" className="pill" onClick={() => setSelected(new Set(shown.map((r) => r.id)))}>Select all listed</button>
      </div>
      <table className="admin-table">
        <thead><tr><th /><th>Name</th><th>Headline</th><th>Status</th><th>Public map</th><th /></tr></thead>
        <tbody>
          {shown.map((r) => (
            <tr key={r.id}>
              <td><input type="checkbox" aria-label={`Select ${r.name}`} checked={selected.has(r.id)} onChange={() => toggle(r.id)} /></td>
              <td>{r.name}</td>
              <td className="muted small">{r.headline}</td>
              <td>{r.status}</td>
              <td>{r.hidden ? 'Hidden' : 'Shown'}</td>
              <td><button type="button" className="pill" disabled={r.status !== 'unclaimed'} title={r.status !== 'unclaimed' ? 'Already claimed' : undefined} onClick={() => void claimLink(r)}>Claim link</button></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

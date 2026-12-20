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
  const editSource = async (r: PersonRow) => {
    const url = window.prompt(`A public page (not LinkedIn) that names ${r.name}, for example a news story or the company site. Leave empty to clear.`, r.publicSource)
    if (url === null) return
    try {
      await api.setPublicSource(r.id, url.trim() || null)
      await load()
    } catch (e) {
      setError((e as Error).message)
    }
  }
  const toggle = (id: string) => setSelected((s) => (s.has(id) ? new Set([...s].filter((x) => x !== id)) : new Set(s).add(id)))

  return (
    <div>
      <h1>People</h1>
      <p className="muted">Hidden people are never shown on the public map. At launch, people who have not claimed their profile are counted on their companies but never named, unless you tie them to a public, non-LinkedIn source. Changes take effect after you publish from the Overview tab.</p>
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
        <thead><tr><th /><th>Name</th><th>Headline</th><th>Status</th><th>Public map</th><th>Named at launch</th><th /></tr></thead>
        <tbody>
          {shown.map((r) => (
            <tr key={r.id}>
              <td><input type="checkbox" aria-label={`Select ${r.name}`} checked={selected.has(r.id)} onChange={() => toggle(r.id)} /></td>
              <td>{r.name}</td>
              <td className="muted small">{r.headline}</td>
              <td>{r.status}</td>
              <td>{r.hidden ? 'Hidden' : 'Shown'}</td>
              <td className="small">{r.status !== 'unclaimed' ? 'Claimed' : r.publicSource ? <a href={r.publicSource} target="_blank" rel="noreferrer noopener">Public source</a> : <span className="muted">Headcount only</span>}{r.status === 'unclaimed' && <> <button type="button" className="link" onClick={() => void editSource(r)}>{r.publicSource ? 'Edit' : 'Add source'}</button></>}</td>
              <td><button type="button" className="pill" disabled={r.status !== 'unclaimed'} title={r.status !== 'unclaimed' ? 'Already claimed' : undefined} onClick={() => void claimLink(r)}>Claim link</button></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

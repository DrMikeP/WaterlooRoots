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
  const [asking, setAsking] = useState<{ id: string; url: string }>()
  const setMode = async (r: PersonRow, mode: 'named' | 'counted' | 'hidden', url?: string) => {
    setError(undefined)
    try {
      if (mode === 'hidden') await api.setHidden([r.id], true)
      else {
        if (r.hidden) await api.setHidden([r.id], false)
        if (r.status === 'unclaimed') {
          if (mode === 'named' && !(url ?? r.publicSource)) { setAsking({ id: r.id, url: '' }); return }
          await api.setPublicSource(r.id, mode === 'named' ? (url ?? r.publicSource) : null)
        }
      }
      setAsking(undefined)
      await load()
    } catch (e) {
      setError((e as Error).message)
      await load()
    }
  }
  const modeOf = (r: PersonRow): 'named' | 'counted' | 'hidden' => (r.hidden ? 'hidden' : r.status !== 'unclaimed' || r.publicSource ? 'named' : 'counted')
  const toggle = (id: string) => setSelected((s) => (s.has(id) ? new Set([...s].filter((x) => x !== id)) : new Set(s).add(id)))

  return (
    <div>
      <h2>Everyone</h2>
      <p className="muted">Named people appear by name on the public map. Counted-only people add to their company's headcount without a name (the launch default until they claim their profile; naming one needs a public, non-LinkedIn page). Hidden people are not shown at all. Changes reach the map when you publish.</p>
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
        <thead><tr><th /><th>Name</th><th>Headline</th><th>Status</th><th>On the public map</th><th /></tr></thead>
        <tbody>
          {shown.map((r) => (
            <tr key={r.id}>
              <td><input type="checkbox" aria-label={`Select ${r.name}`} checked={selected.has(r.id)} onChange={() => toggle(r.id)} /></td>
              <td>{r.name}</td>
              <td className="muted small">{r.headline}</td>
              <td>{r.status}</td>
              <td className="small">
                <select aria-label={`Public map visibility for ${r.name}`} value={asking?.id === r.id ? 'named' : modeOf(r)} onChange={(e) => void setMode(r, e.target.value as 'named' | 'counted' | 'hidden')}>
                  <option value="named">Named</option>
                  {r.status === 'unclaimed' && <option value="counted">Counted only</option>}
                  <option value="hidden">Hidden</option>
                </select>
                {modeOf(r) === 'named' && r.status === 'unclaimed' && r.publicSource && <> <a href={r.publicSource} target="_blank" rel="noreferrer noopener">source</a></>}
                {asking?.id === r.id && (
                  <form onSubmit={(e) => { e.preventDefault(); void setMode(r, 'named', asking.url.trim()) }}>
                    <input required type="url" placeholder="Public page (not LinkedIn) that names them" aria-label={`Public source for ${r.name}`} value={asking.url} onChange={(e) => setAsking({ id: r.id, url: e.target.value })} />{' '}
                    <button type="submit" className="pill">Name them</button> <button type="button" className="pill" onClick={() => setAsking(undefined)}>Cancel</button>
                  </form>
                )}
              </td>
              <td><button type="button" className="pill" disabled={r.status !== 'unclaimed'} title={r.status !== 'unclaimed' ? 'Already claimed' : undefined} onClick={() => void claimLink(r)}>Send claim link</button></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

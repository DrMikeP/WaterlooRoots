import { useEffect, useState } from 'react'
import Funds from './Funds'
import Lookups from './Lookups'
import { api, type CompanyList, type EventInput } from '../lib/admin'

const blank: EventInput = { kind: 'acquisition', companyId: '', year: new Date().getFullYear() }

export default function Companies() {
  const [data, setData] = useState<CompanyList>({ companies: [], events: [] })
  const [draft, setDraft] = useState<EventInput>(blank)
  const [error, setError] = useState<string>()
  const load = () => api.companies().then(setData, (e: Error) => setError(e.message))
  useEffect(() => void load(), [])

  const run = async (fn: () => Promise<unknown>) => {
    setError(undefined)
    try {
      await fn()
      await load()
    } catch (e) {
      setError((e as Error).message)
    }
  }
  const set = (patch: Partial<EventInput>) => setDraft((d) => ({ ...d, ...patch }))

  return (
    <div>
      <h1>Companies</h1>
      <p className="muted">Acquisitions, mergers and renames. Changes reach the public map after you publish from the Overview tab.</p>
      {error && <p className="alert">{error}</p>}
      <form
        className="event-form"
        onSubmit={(e) => {
          e.preventDefault()
          const { intoName, intoCompanyId, newName, ...rest } = draft
          const body: EventInput = { ...rest, ...(draft.kind === 'rename' ? { newName } : intoCompanyId ? { intoCompanyId } : { intoName }) }
          void run(async () => {
            await api.saveEvent(body)
            setDraft(blank)
          })
        }}
      >
        <label>
          Kind
          <select value={draft.kind} onChange={(e) => set({ kind: e.target.value as EventInput['kind'] })}>
            <option value="acquisition">Acquired</option>
            <option value="merger">Merged</option>
            <option value="rename">Renamed</option>
          </select>
        </label>
        <label>
          Company
          <select required value={draft.companyId} onChange={(e) => set({ companyId: e.target.value })}>
            <option value="">Choose…</option>
            {data.companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </label>
        {draft.kind === 'rename' ? (
          <label>
            New name
            <input required value={draft.newName ?? ''} onChange={(e) => set({ newName: e.target.value })} />
          </label>
        ) : (
          <>
            <label>
              By (company on the map)
              <select value={draft.intoCompanyId ?? ''} onChange={(e) => set({ intoCompanyId: e.target.value || undefined })}>
                <option value="">Not on the map</option>
                {data.companies.filter((c) => c.id !== draft.companyId).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </label>
            {!draft.intoCompanyId && (
              <label>
                By (name)
                <input required value={draft.intoName ?? ''} onChange={(e) => set({ intoName: e.target.value })} />
              </label>
            )}
          </>
        )}
        <label>
          Year
          <input type="number" required min={1900} max={2100} value={draft.year} onChange={(e) => set({ year: Number(e.target.value) })} />
        </label>
        <button type="submit" className="cta">Add</button>
      </form>
      <Lookups companies={data.companies} />
      <Funds companies={data.companies} />
      <h2>Acquisitions, mergers and renames</h2>
      <table className="admin-table">
        <thead><tr><th>Company</th><th>Event</th><th>Year</th><th>Source</th><th /></tr></thead>
        <tbody>
          {data.events.map((e) => (
            <tr key={e.id}>
              <td>{e.companyName}</td>
              <td>{e.kind === 'rename' ? `Renamed to ${e.newName ?? ''}` : `${e.kind === 'merger' ? 'Merged with' : 'Acquired by'} ${e.intoCompanyName}`}{!e.confirmed && ' (unconfirmed)'}</td>
              <td>{e.year}</td>
              <td className="muted small">{e.source}</td>
              <td><button type="button" className="pill" onClick={() => void run(() => api.deleteEvent(e.id))}>Remove</button></td>
            </tr>
          ))}
          {!data.events.length && <tr><td colSpan={5} className="muted">No events yet.</td></tr>}
        </tbody>
      </table>
    </div>
  )
}

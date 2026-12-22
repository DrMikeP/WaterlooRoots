import { useEffect, useMemo, useState } from 'react'
import { api, type YearSuggestionRow, type CompanyEdit, type CompanyList, type CompanyRow, type EventInput } from '../lib/admin'

type Chip = 'all' | 'nostatus' | 'nofounded' | 'nologo' | 'hidden'
const CHIPS: { id: Chip; label: string; test: (c: CompanyRow) => boolean }[] = [
  { id: 'all', label: 'All', test: () => true },
  { id: 'nofounded', label: 'No founding year', test: (c) => c.type === 'company' && !c.foundedYear },
  { id: 'nostatus', label: 'No status', test: (c) => c.type === 'company' && !c.lifeStatus },
  { id: 'nologo', label: 'No logo', test: (c) => !c.hasLogo },
  { id: 'hidden', label: 'Not on public map', test: (c) => c.hidden },
]

const THIS_YEAR = new Date().getFullYear()
const num = (v: string): number | null => (v.trim() === '' ? null : Number(v))

/** The company directory: search, filter, and open any company to see and edit every fact about it. */
export default function Companies() {
  const [data, setData] = useState<CompanyList>({ companies: [], events: [] })
  const [q, setQ] = useState('')
  const [chip, setChip] = useState<Chip>('all')
  const [openId, setOpenId] = useState<string>()
  const [error, setError] = useState<string>()
  const [sugg, setSugg] = useState<YearSuggestionRow[]>([])
  const load = () => Promise.all([api.companies().then(setData), api.yearSuggestions().then(setSugg)]).then(() => undefined, (e: Error) => setError(e.message))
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
  const rows = useMemo(() => {
    const t = CHIPS.find((c) => c.id === chip)!.test
    const needle = q.trim().toLowerCase()
    return data.companies.filter((c) => t(c) && (!needle || c.name.toLowerCase().includes(needle)))
  }, [data.companies, q, chip])
  const open = data.companies.find((c) => c.id === openId)

  return (
    <div>
      <h1>Companies</h1>
      <p className="muted">Every organization in the database. Open one to see all its facts, edit them, add an acquisition or rename, or take it off the public map. Changes reach the map when you publish.</p>
      {error && <p className="alert">{error}</p>}
      {!!sugg.length && (
        <div className="admin-card">
          <h2>Suggested founding years ({sugg.length})</h2>
          <ul>
            {sugg.map((x) => (
              <li key={x.id}>
                {x.companyName}: <strong>{x.year}</strong> {x.source && <a href={x.source} target="_blank" rel="noreferrer noopener">source</a>}{' '}
                <button type="button" className="pill" onClick={() => void run(() => api.resolveYearSuggestion(x.id, 'accept'))}>Accept</button>{' '}
                <button type="button" className="pill" onClick={() => void run(() => api.resolveYearSuggestion(x.id, 'dismiss'))}>Dismiss</button>
              </li>
            ))}
          </ul>
        </div>
      )}
      <p>
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search companies" aria-label="Search companies" />{' '}
        {CHIPS.map((c) => (
          <button key={c.id} type="button" className={chip === c.id ? 'pill active' : 'pill'} aria-pressed={chip === c.id} onClick={() => setChip(c.id)}>
            {c.label} ({data.companies.filter(c.test).length})
          </button>
        ))}
      </p>
      <div className="dir">
        <table className="admin-table">
          <thead><tr><th>Company</th><th>Founded</th><th>HQ</th><th>Peak people</th><th>Logo</th><th>Public map</th></tr></thead>
          <tbody>
            {rows.map((c) => (
              <tr key={c.id} className={c.id === openId ? 'sel' : undefined}>
                <td><button type="button" className="linkish" onClick={() => setOpenId(c.id)}>{c.name}</button></td>
                <td>{c.foundedYear ?? <span className="muted">blank</span>}</td>
                <td>{c.hqCity ?? <span className="muted">blank</span>}</td>
                <td>{c.headcount ?? ''}</td>
                <td>{c.hasLogo ? 'yes' : <span className="muted">no</span>}</td>
                <td>{c.hidden ? 'hidden' : 'shown'}</td>
              </tr>
            ))}
            {!rows.length && <tr><td colSpan={6} className="muted">No companies match.</td></tr>}
          </tbody>
        </table>
        {open && <Panel key={open.id} c={open} data={data} onClose={() => setOpenId(undefined)} run={run} />}
      </div>
    </div>
  )
}

function Panel({ c, data, onClose, run }: { c: CompanyRow; data: CompanyList; onClose: () => void; run: (fn: () => Promise<unknown>) => Promise<void> }) {
  const [f, setF] = useState({ foundedYear: String(c.foundedYear ?? ''), endYear: String(c.endYear ?? ''), headcount: String(c.headcount ?? ''), hqCity: c.hqCity ?? '', lifeStatus: c.lifeStatus ?? '' })
  const [ev, setEv] = useState<EventInput>({ kind: 'acquisition', companyId: c.id, year: THIS_YEAR })
  const history = data.events.filter((e) => e.companyId === c.id)
  const save = () => run(() => api.updateCompany(c.id, { foundedYear: num(f.foundedYear), endYear: num(f.endYear), headcount: num(f.headcount), hqCity: f.hqCity.trim() || null, lifeStatus: f.lifeStatus || null } satisfies CompanyEdit))
  return (
    <aside className="admin-card panel" aria-label={`${c.name} details`}>
      <p><button type="button" className="pill" onClick={onClose}>Close</button></p>
      <h2>{c.name}</h2>
      <p>
        <label>
          <input type="checkbox" checked={!c.hidden} onChange={(e) => void run(() => api.updateCompany(c.id, { hidden: !e.target.checked }))} /> On the public map
        </label>
      </p>
      <form onSubmit={(e) => { e.preventDefault(); void save() }}>
        <label>Founded <input inputMode="numeric" value={f.foundedYear} onChange={(e) => setF({ ...f, foundedYear: e.target.value })} /></label>{' '}
        <label>Closed <input inputMode="numeric" value={f.endYear} onChange={(e) => setF({ ...f, endYear: e.target.value })} /></label>{' '}
        <label>Peak headcount <input inputMode="numeric" value={f.headcount} onChange={(e) => setF({ ...f, headcount: e.target.value })} /></label>{' '}
        <label>Status
          <select value={f.lifeStatus} onChange={(e) => setF({ ...f, lifeStatus: e.target.value })}>
            <option value="">Not known yet</option>
            <option value="operating">Still operating</option>
            <option value="acquired">Acquired</option>
            <option value="closed">Closed</option>
            <option value="unknown">Unknown (fading bar)</option>
          </select>
        </label>{' '}
        <label>Headquarters <input value={f.hqCity} onChange={(e) => setF({ ...f, hqCity: e.target.value })} /></label>{' '}
        <button type="submit" className="cta">Save facts</button>
      </form>
      <p className="muted">Website: {c.website ? <a href={c.website} target="_blank" rel="noreferrer noopener">{c.website}</a> : 'none'} · Logo: {c.hasLogo ? 'yes' : 'none'}</p>
      {!!c.sources.length && <p className="muted">Sources: {c.sources.map((s) => <span key={s.url}><a href={s.url} target="_blank" rel="noreferrer noopener">{s.label}</a>{' '}</span>)}</p>}
      <h3>History</h3>
      <ul>
        {history.map((e) => (
          <li key={e.id}>
            {e.year}: {e.kind === 'rename' ? `Renamed to ${e.newName ?? ''}` : `${e.kind === 'merger' ? 'Merged with' : 'Acquired by'} ${e.intoCompanyName}`}{!e.confirmed && ' (unconfirmed)'}{' '}
            <button type="button" className="pill" onClick={() => void run(() => api.deleteEvent(e.id))}>Remove</button>
          </li>
        ))}
        {!history.length && <li className="muted">No acquisitions, mergers or renames.</li>}
      </ul>
      <form
        className="event-form"
        onSubmit={(e) => {
          e.preventDefault()
          const { intoName, intoCompanyId, newName, ...rest } = ev
          const body: EventInput = { ...rest, ...(ev.kind === 'rename' ? { newName } : intoCompanyId ? { intoCompanyId } : { intoName }) }
          void run(() => api.saveEvent(body))
        }}
      >
        <label>
          Add
          <select value={ev.kind} onChange={(e) => setEv({ ...ev, kind: e.target.value as EventInput['kind'] })}>
            <option value="acquisition">Acquired</option>
            <option value="merger">Merged</option>
            <option value="rename">Renamed</option>
          </select>
        </label>
        {ev.kind === 'rename' ? (
          <label>New name <input required value={ev.newName ?? ''} onChange={(e) => setEv({ ...ev, newName: e.target.value })} /></label>
        ) : (
          <>
            <label>
              By (company on the map)
              <select value={ev.intoCompanyId ?? ''} onChange={(e) => setEv({ ...ev, intoCompanyId: e.target.value || undefined })}>
                <option value="">Not on the map</option>
                {data.companies.filter((x) => x.id !== c.id).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
              </select>
            </label>
            {!ev.intoCompanyId && <label>By (name) <input required value={ev.intoName ?? ''} onChange={(e) => setEv({ ...ev, intoName: e.target.value })} /></label>}
          </>
        )}
        <label>Year <input type="number" required min={1900} max={2100} value={ev.year} onChange={(e) => setEv({ ...ev, year: Number(e.target.value) })} /></label>
        <button type="submit" className="cta">Add</button>
      </form>
    </aside>
  )
}

import { useEffect, useMemo, useState } from 'react'
import { api, type CompanyList, type FundList, type PersonRow } from '../lib/admin'

type Fund = FundList['funds'][number]

/** Investors directory: funds, angel networks and programs, with the companies they backed and the people at them (no amounts). Shown on the ecosystem page's capital layer. */
export default function Funds({ companies }: { companies: CompanyList['companies'] }) {
  const [data, setData] = useState<FundList>({ funds: [], investments: [], fundRoles: [] })
  const [people, setPeople] = useState<PersonRow[]>([])
  const [q, setQ] = useState('')
  const [openId, setOpenId] = useState<string>()
  const [error, setError] = useState<string>()
  const [fund, setFund] = useState({ name: '', kind: 'fund', foundedYear: '', city: '' })
  const load = () => api.funds().then(setData, (e: Error) => setError(e.message))
  useEffect(() => void load(), [])
  useEffect(() => void api.people().then(setPeople, () => undefined), [])
  const run = async (fn: () => Promise<unknown>) => {
    setError(undefined)
    try {
      await fn()
      await load()
    } catch (e) {
      setError((e as Error).message)
    }
  }
  const rows = useMemo(() => data.funds.filter((f) => !q.trim() || f.name.toLowerCase().includes(q.trim().toLowerCase())), [data.funds, q])
  const open = data.funds.find((f) => f.id === openId)
  return (
    <div>
      <p className="muted">Funds appear along the top of the ecosystem page once at least one confirmed investment links them to a company, or a person is confirmed at the fund. People at a fund add threads from the companies they came from. We never store amounts.</p>
      {error && <p className="alert">{error}</p>}
      <details>
        <summary>Add a fund</summary>
        <form className="event-form" onSubmit={(e) => { e.preventDefault(); void run(async () => { await api.saveFund({ name: fund.name, kind: fund.kind, ...(fund.foundedYear && { foundedYear: Number(fund.foundedYear) }), ...(fund.city && { city: fund.city }) }); setFund({ name: '', kind: 'fund', foundedYear: '', city: '' }) }) }}>
          <label>Name <input required value={fund.name} onChange={(e) => setFund({ ...fund, name: e.target.value })} /></label>
          <label>Kind
            <select value={fund.kind} onChange={(e) => setFund({ ...fund, kind: e.target.value })}>
              <option value="fund">Fund</option>
              <option value="angel-network">Angel network</option>
              <option value="program">Capital program</option>
            </select>
          </label>
          <label>Founded <input inputMode="numeric" value={fund.foundedYear} onChange={(e) => setFund({ ...fund, foundedYear: e.target.value })} /></label>
          <label>City <input value={fund.city} onChange={(e) => setFund({ ...fund, city: e.target.value })} /></label>
          <button type="submit" className="cta">Add fund</button>
        </form>
      </details>
      <p><input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search investors" aria-label="Search investors" /></p>
      <div className="dir">
        <table className="admin-table">
          <thead><tr><th>Investor</th><th>Kind</th><th>Founded</th><th>City</th><th>Companies backed</th><th>People</th></tr></thead>
          <tbody>
            {rows.map((f) => (
              <tr key={f.id} className={f.id === openId ? 'sel' : undefined}>
                <td><button type="button" className="linkish" onClick={() => setOpenId(f.id)}>{f.name}</button></td>
                <td>{f.kind}</td>
                <td>{f.foundedYear ?? <span className="muted">blank</span>}</td>
                <td>{f.city ?? <span className="muted">blank</span>}</td>
                <td>{data.investments.filter((i) => i.fundId === f.id).length}</td>
                <td>{data.fundRoles.filter((r) => r.fundId === f.id).length}</td>
              </tr>
            ))}
            {!rows.length && <tr><td colSpan={6} className="muted">No investors match.</td></tr>}
          </tbody>
        </table>
        {open && <Panel key={open.id} f={open} data={data} companies={companies} people={people} run={run} onClose={() => setOpenId(undefined)} />}
      </div>
    </div>
  )
}

function Panel({ f, data, companies, people, run, onClose }: { f: Fund; data: FundList; companies: CompanyList['companies']; people: PersonRow[]; run: (fn: () => Promise<unknown>) => Promise<void>; onClose: () => void }) {
  const [inv, setInv] = useState({ companyId: '', year: '' })
  const [fr, setFr] = useState({ personId: '', title: '', startYear: '', endYear: '', current: false })
  const [sure, setSure] = useState(false)
  return (
    <aside className="admin-card panel" aria-label={`${f.name} details`}>
      <p><button type="button" className="pill" onClick={onClose}>Close</button></p>
      <h2>{f.name}</h2>
      <p className="muted">{f.kind}{f.foundedYear ? ` · founded ${f.foundedYear}` : ''}{f.city ? ` · ${f.city}` : ''}</p>
      <h3>Companies backed</h3>
      <ul>
        {data.investments.filter((i) => i.fundId === f.id).map((i) => (
          <li key={i.id}>{i.companyName}{i.year ? ` (${i.year})` : ''} <button type="button" className="pill" onClick={() => void run(() => api.deleteInvestment(i.id))}>Remove</button></li>
        ))}
        {!data.investments.some((i) => i.fundId === f.id) && <li className="muted">None yet.</li>}
      </ul>
      <form className="event-form" onSubmit={(e) => { e.preventDefault(); void run(async () => { await api.saveInvestment({ fundId: f.id, companyId: inv.companyId, ...(inv.year && { year: Number(inv.year) }) }); setInv({ companyId: '', year: '' }) }) }}>
        <label>Backed
          <select required value={inv.companyId} onChange={(e) => setInv({ ...inv, companyId: e.target.value })}>
            <option value="">Choose…</option>
            {companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </label>
        <label>Year <input inputMode="numeric" value={inv.year} onChange={(e) => setInv({ ...inv, year: e.target.value })} /></label>
        <button type="submit" className="cta">Add investment</button>
      </form>
      <h3>People</h3>
      <ul>
        {data.fundRoles.filter((r) => r.fundId === f.id).map((r) => (
          <li key={r.id}>{r.personName}{r.title ? ` · ${r.title}` : ''} {r.startYear ?? ''}{r.endYear ? `–${r.endYear}` : r.current ? '–now' : ''} <button type="button" className="pill" onClick={() => void run(() => api.deleteFundRole(r.id))}>Remove</button></li>
        ))}
        {!data.fundRoles.some((r) => r.fundId === f.id) && <li className="muted">None yet.</li>}
      </ul>
      <form className="event-form" onSubmit={(e) => { e.preventDefault(); void run(async () => { await api.saveFundRole({ fundId: f.id, personId: fr.personId, ...(fr.title && { title: fr.title }), ...(fr.startYear && { startYear: Number(fr.startYear) }), ...(fr.endYear && { endYear: Number(fr.endYear) }), ...(fr.current && { current: true }) }); setFr({ personId: '', title: '', startYear: '', endYear: '', current: false }) }) }}>
        <label>Person
          <select required value={fr.personId} onChange={(e) => setFr({ ...fr, personId: e.target.value })}>
            <option value="">Choose…</option>
            {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </label>
        <label>Role <input placeholder="Partner, angel, advisor" value={fr.title} onChange={(e) => setFr({ ...fr, title: e.target.value })} /></label>
        <label>From <input inputMode="numeric" value={fr.startYear} onChange={(e) => setFr({ ...fr, startYear: e.target.value })} /></label>
        <label>To <input inputMode="numeric" value={fr.endYear} onChange={(e) => setFr({ ...fr, endYear: e.target.value })} /></label>
        <label><input type="checkbox" checked={fr.current} onChange={(e) => setFr({ ...fr, current: e.target.checked })} /> Current</label>
        <button type="submit" className="cta">Add person</button>
      </form>
      <p>
        {sure ? (
          <>Remove {f.name} and its links? <button type="button" className="pill" onClick={() => void run(async () => { await api.deleteFund(f.id); onClose() })}>Yes, remove</button> <button type="button" className="pill" onClick={() => setSure(false)}>Cancel</button></>
        ) : (
          <button type="button" className="pill" onClick={() => setSure(true)}>Remove investor</button>
        )}
      </p>
    </aside>
  )
}

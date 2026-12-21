import { useEffect, useState } from 'react'
import { api, type CompanyList, type FundList, type PersonRow } from '../lib/admin'

/** Funds and angel networks, and which companies they backed (no amounts). Shown on the ecosystem page's capital layer. */
export default function Funds({ companies }: { companies: CompanyList['companies'] }) {
  const [data, setData] = useState<FundList>({ funds: [], investments: [], fundRoles: [] })
  const [people, setPeople] = useState<PersonRow[]>([])
  const [fr, setFr] = useState({ fundId: '', personId: '', title: '', startYear: '', endYear: '', current: false })
  const [error, setError] = useState<string>()
  const [fund, setFund] = useState({ name: '', kind: 'fund', foundedYear: '', city: '' })
  const [inv, setInv] = useState({ fundId: '', companyId: '', year: '' })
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
  return (
    <div>
      <h2>Funds and investments</h2>
      <p className="muted">Funds appear along the top of the ecosystem page once at least one confirmed investment links them to a company, or a person is confirmed at the fund. People at a fund add threads from the companies they came from.  We never store amounts.</p>
      {error && <p className="alert">{error}</p>}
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
      <form className="event-form" onSubmit={(e) => { e.preventDefault(); void run(async () => { await api.saveInvestment({ fundId: inv.fundId, companyId: inv.companyId, ...(inv.year && { year: Number(inv.year) }) }); setInv({ ...inv, companyId: '', year: '' }) }) }}>
        <label>Fund
          <select required value={inv.fundId} onChange={(e) => setInv({ ...inv, fundId: e.target.value })}>
            <option value="">Choose…</option>
            {data.funds.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
          </select>
        </label>
        <label>Backed
          <select required value={inv.companyId} onChange={(e) => setInv({ ...inv, companyId: e.target.value })}>
            <option value="">Choose…</option>
            {companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </label>
        <label>Year <input inputMode="numeric" value={inv.year} onChange={(e) => setInv({ ...inv, year: e.target.value })} /></label>
        <button type="submit" className="cta">Add investment</button>
      </form>
      <form className="event-form" onSubmit={(e) => { e.preventDefault(); void run(async () => { await api.saveFundRole({ fundId: fr.fundId, personId: fr.personId, ...(fr.title && { title: fr.title }), ...(fr.startYear && { startYear: Number(fr.startYear) }), ...(fr.endYear && { endYear: Number(fr.endYear) }), ...(fr.current && { current: true }) }); setFr({ ...fr, personId: '', title: '', startYear: '', endYear: '', current: false }) }) }}>
        <label>Fund
          <select required value={fr.fundId} onChange={(e) => setFr({ ...fr, fundId: e.target.value })}>
            <option value="">Choose…</option>
            {data.funds.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
          </select>
        </label>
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
        <button type="submit" className="cta">Add person to fund</button>
      </form>
      <table className="admin-table">
        <thead><tr><th>Fund</th><th>Backed</th><th>Year</th><th /></tr></thead>
        <tbody>
          {data.funds.map((f) => (
            <tr key={f.id}>
              <td><b>{f.name}</b> <span className="muted small">{f.kind}{f.foundedYear ? ` · ${f.foundedYear}` : ''}</span></td>
              <td className="muted small">{data.investments.filter((i) => i.fundId === f.id).map((i) => i.companyName).join(', ') || 'No investments yet'}</td>
              <td />
              <td><button type="button" className="pill" onClick={() => void run(() => api.deleteFund(f.id))}>Remove fund</button></td>
            </tr>
          ))}
          {data.fundRoles.map((r) => (
            <tr key={r.id}>
              <td className="muted small">{r.fundName}</td>
              <td>{r.personName}{r.title ? <span className="muted small"> · {r.title}</span> : null}</td>
              <td>{r.startYear ?? ''}{r.endYear ? `–${r.endYear}` : r.current ? '–now' : ''}</td>
              <td><button type="button" className="pill" onClick={() => void run(() => api.deleteFundRole(r.id))}>Remove</button></td>
            </tr>
          ))}
          {data.investments.map((i) => (
            <tr key={i.id}>
              <td className="muted small">{i.fundName}</td>
              <td>{i.companyName}</td>
              <td>{i.year ?? ''}</td>
              <td><button type="button" className="pill" onClick={() => void run(() => api.deleteInvestment(i.id))}>Remove</button></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

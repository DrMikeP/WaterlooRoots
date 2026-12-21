import type { GraphData } from '../graph/types'

/** A made-up graph of `n` companies for trying out zoom on a big database: open the site with ?data=stress. */
export function stressGraph(n = 520): GraphData {
  let seed = 7
  const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32)
  const companies: GraphData['companies'] = []
  const activeYears: GraphData['activeYears'] = {}
  const primaryParent: Record<string, string> = {}
  const events: GraphData['events'] = {}
  for (let i = 0; i < n; i++) {
    const id = `co-${i}`
    const year = 1975 + Math.floor(Math.pow(rnd(), 0.7) * 50)
    const size = Math.max(1, Math.round(Math.exp(rnd() * rnd() * 6)))
    const ended = rnd() < 0.3 ? Math.min(2026, year + 2 + Math.floor(rnd() * 15)) : null
    companies.push({ id, name: `Stress Co ${i}`, variants: [], type: 'company', foundedYear: year, ...(ended && { endYear: ended }), stats: { alumni: 0, founderFactory: 0, unclaimed: size } })
    activeYears[id] = { from: year, to: ended }
    const older = companies.filter((c) => c.foundedYear! < year)
    if (older.length && rnd() < 0.6) primaryParent[id] = older[Math.floor(rnd() * older.length)].id
    if (ended && rnd() < 0.4 && older.length) events[id] = [{ kind: 'acquisition', intoCompanyId: older[0].id, year: ended }]
  }
  const funds: NonNullable<GraphData['funds']> = Array.from({ length: 40 }, (_, i) => ({ id: `fund-${i}`, name: `Stress Fund ${i}`, kind: 'fund' as const, foundedYear: 1985 + Math.floor(rnd() * 40) }))
  const investments = companies.filter(() => rnd() < 0.4).map((c) => ({ fundId: funds[Math.floor(rnd() * funds.length)].id, companyId: c.id, year: c.foundedYear! + 1 }))
  return { generatedAt: new Date().toISOString(), people: [], companies, memberships: [], links: [], spinouts: [], otherRoles: [], education: [], lineage: [], primaryParent, activeYears, connectors: {}, events, funds, investments, sample: true }
}

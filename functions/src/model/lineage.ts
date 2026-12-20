/**
 * Company family-tree data derived from roles (PRODUCT_SPEC §3 and §4.1; ARCHITECTURE §3):
 * lineage (roots and branches), primary parent line, active years and community connectors.
 * Pure functions over confirmed roles, so they are easy to test and the browser never
 * recomputes them.
 */

export interface LineageMembership {
  personId: string
  companyId: string
  kind: 'founder' | 'employee'
  startYear?: number
  endYear?: number
  current: boolean
}
export interface LineageEducation {
  personId: string
  institutionId: string
  startYear?: number
  endYear?: number
}
export interface LineageCompany {
  id: string
  type: 'company' | 'institution'
  /** Set by an admin; when unset, a company counts as Waterloo-area if someone on the map founded it. */
  isWaterlooArea?: boolean
  placeholder?: boolean
  foundedYear?: number
  endYear?: number
}

/** `to` was founded by someone who worked at `from` before founding it. */
export interface LineageLink {
  from: string
  to: string
  via: string[]
  /** `from` was the last stop (before founding `to`) of at least one of those founders. */
  direct: boolean
}
export interface ActiveYears {
  from: number
  /** null = still active */
  to: number | null
}
export interface Connector {
  institutionId: string
  people: string[]
}
export interface DerivedGraph {
  lineage: LineageLink[]
  primaryParent: Record<string, string>
  activeYears: Record<string, ActiveYears>
  connectors: Record<string, Connector[]>
  featured?: string
}

const endOf = (m: LineageMembership, now: number) => (m.current ? now : (m.endYear ?? m.startYear ?? now))

export function deriveGraph(
  companies: LineageCompany[],
  mems: LineageMembership[],
  education: LineageEducation[],
  opts: { now?: number; date?: Date; pinned?: string } = {},
): DerivedGraph {
  const now = opts.now ?? new Date().getFullYear()
  const co = new Map(companies.map((c) => [c.id, c]))
  const usable = (id: string) => {
    const c = co.get(id)
    return !!c && c.type === 'company' && !c.placeholder
  }
  const byPerson = new Map<string, LineageMembership[]>()
  const byCompany = new Map<string, LineageMembership[]>()
  for (const m of mems) {
    byPerson.set(m.personId, [...(byPerson.get(m.personId) ?? []), m])
    byCompany.set(m.companyId, [...(byCompany.get(m.companyId) ?? []), m])
  }
  const foundersOf = (id: string) => (byCompany.get(id) ?? []).filter((m) => m.kind === 'founder')
  const isLocal = (id: string) => usable(id) && (co.get(id)!.isWaterlooArea ?? foundersOf(id).length > 0)

  // --- Lineage: every earlier employer of a founder, not just the last stop
  const links = new Map<string, { from: string; to: string; via: Set<string>; direct: boolean }>()
  for (const [personId, ms] of byPerson) {
    for (const f of ms.filter((m) => m.kind === 'founder' && m.startYear !== undefined)) {
      if (!usable(f.companyId)) continue
      const earlier = ms.filter((m) => m.companyId !== f.companyId && m.startYear !== undefined && m.startYear < f.startYear! && usable(m.companyId))
      // the last stop: whoever ended most recently, ties to the later start
      const last = [...earlier].sort((a, b) => endOf(b, now) - endOf(a, now) || b.startYear! - a.startYear!)[0]
      for (const m of earlier) {
        const k = `${m.companyId}>${f.companyId}`
        const l = links.get(k) ?? { from: m.companyId, to: f.companyId, via: new Set<string>(), direct: false }
        l.via.add(personId)
        if (m === last) l.direct = true
        links.set(k, l)
      }
    }
  }
  const lineage = [...links.values()]
    .map((l) => ({ ...l, via: [...l.via].sort() }))
    .sort((a, b) => a.from.localeCompare(b.from) || a.to.localeCompare(b.to))

  // --- Primary parent: each founder's most recent Waterloo-area employer before founding;
  // the parent named by most founders wins, ties go to the most recent.
  const primaryParent: Record<string, string> = {}
  for (const c of companies) {
    if (!isLocal(c.id)) continue
    const votes = new Map<string, { n: number; y: number }>()
    for (const f of foundersOf(c.id)) {
      if (f.startYear === undefined) continue
      const prior = (byPerson.get(f.personId) ?? [])
        .filter((m) => m.companyId !== c.id && isLocal(m.companyId) && m.startYear !== undefined && m.startYear < f.startYear!)
        .sort((a, b) => b.startYear! - a.startYear!)[0]
      if (!prior) continue
      const v = votes.get(prior.companyId) ?? { n: 0, y: 0 }
      v.n++
      v.y = Math.max(v.y, prior.startYear!)
      votes.set(prior.companyId, v)
    }
    const best = [...votes].sort((a, b) => b[1].n - a[1].n || b[1].y - a[1].y || a[0].localeCompare(b[0]))[0]
    if (best) primaryParent[c.id] = best[0]
  }

  // --- Active years: founded year to end year, else the span of its people's role dates
  const activeYears: Record<string, ActiveYears> = {}
  for (const c of companies) {
    if (!isLocal(c.id)) continue
    const ms = byCompany.get(c.id) ?? []
    const founderYears = foundersOf(c.id).map((m) => m.startYear).filter((y): y is number => y !== undefined)
    let from = c.foundedYear ?? (founderYears.length ? Math.min(...founderYears) : undefined)
    let to: number | undefined
    let open = false
    for (const m of ms) {
      if (m.startYear !== undefined && (from === undefined || m.startYear < from)) from = m.startYear
      const e = m.current ? now : (m.endYear ?? m.startYear)
      if (m.current) open = true
      if (e !== undefined && (to === undefined || e > to)) to = e
    }
    if (c.endYear !== undefined) {
      to = c.endYear
      open = false
    }
    if (from === undefined) continue
    activeYears[c.id] = { from, to: open ? null : Math.max(to ?? from, from) }
  }

  // --- Connectors: Waterloo institutions a company's people passed through (worked or studied)
  const instPeople = new Map<string, Set<string>>()
  for (const m of mems) if (co.get(m.companyId)?.type === 'institution') instPeople.set(m.companyId, (instPeople.get(m.companyId) ?? new Set()).add(m.personId))
  for (const e of education) if (co.has(e.institutionId)) instPeople.set(e.institutionId, (instPeople.get(e.institutionId) ?? new Set()).add(e.personId))
  const connectors: Record<string, Connector[]> = {}
  for (const c of companies) {
    if (!isLocal(c.id)) continue
    const people = new Set((byCompany.get(c.id) ?? []).map((m) => m.personId))
    const list = [...instPeople]
      .map(([institutionId, ip]) => ({ institutionId, people: [...people].filter((p) => ip.has(p)).sort() }))
      .filter((x) => x.people.length > 0)
      .sort((a, b) => b.people.length - a.people.length || a.institutionId.localeCompare(b.institutionId))
    if (list.length) connectors[c.id] = list
  }

  // --- Featured company: rotates daily among companies with a story on both sides
  let featured = opts.pinned && activeYears[opts.pinned] ? opts.pinned : undefined
  if (!featured) {
    const story = Object.keys(activeYears)
      .filter((id) => lineage.some((l) => l.to === id && isLocal(l.from)) && lineage.some((l) => l.from === id && isLocal(l.to)))
      .sort()
    if (story.length) {
      const day = Math.floor((opts.date ?? new Date()).getTime() / 86_400_000)
      featured = story[day % story.length]
    }
  }
  return { lineage, primaryParent, activeYears, connectors, ...(featured && { featured }) }
}

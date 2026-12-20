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

/** A confirmed acquisition, rename or merger (see `CompanyEvent`). */
export interface FoldEvent {
  kind: 'acquisition' | 'rename' | 'merger'
  companyId: string
  intoCompanyId?: string
  year: number
}

export interface FoldMembership {
  personId: string
  companyId: string
  kind: 'founder' | 'employee'
  titles: string[]
  startYear?: number
  endYear?: number
  current: boolean
  /** Set when this tenure continued at the acquirer: the acquirer's company id. */
  afterAcquisition?: string
}

/**
 * Acquisition folding (ARCHITECTURE §3), applied before lineage. People who stayed through a
 * deal did not change jobs: a role at the acquirer that starts within a year of the deal,
 * right after the same person's role at the acquired company ended, becomes part of that
 * tenure at the acquired company (kind employee, never founder). Repeated so chains
 * (Aeryon Labs, FLIR, Teledyne FLIR) fold fully. Pure: returns new memberships.
 */
export function foldAcquisitions<M extends FoldMembership>(mems: M[], events: FoldEvent[]): M[] {
  let out = mems.map((m) => ({ ...m, titles: [...m.titles] }))
  const deals = events.map((e) => ({ ...e })).filter((e) => (e.kind === 'acquisition' || e.kind === 'merger') && e.intoCompanyId && e.intoCompanyId !== e.companyId)
  for (let pass = 0; pass < 5; pass++) {
    let changed = false
    for (const ev of deals) {
      for (const m of out.filter((x) => x.companyId === ev.intoCompanyId && x.startYear !== undefined && Math.abs(x.startYear - ev.year) <= 1)) {
        if (m.kind === 'founder') continue // someone who founded the acquirer did not just stay on
        const prev = out.find((x) => x.personId === m.personId && x.companyId === ev.companyId && x.endYear !== undefined && Math.abs(x.endYear - m.startYear!) <= 1)
        if (!prev) continue
        prev.titles = [...new Set([...prev.titles, ...m.titles])]
        prev.endYear = m.endYear
        prev.current = m.current
        prev.afterAcquisition = ev.intoCompanyId
        out = out.filter((x) => x !== m)
        changed = true
        // The acquirer is now part of the acquired company's tenure, so a later deal for it applies to that tenure.
        for (const d of deals) if (d !== ev && d.companyId === ev.intoCompanyId) d.companyId = ev.companyId
      }
    }
    if (!changed) break
  }
  return out
}

export interface SuggestedEvent {
  kind: 'acquisition'
  companyId: string
  intoCompanyId?: string
  intoName?: string
  year: number
  source: 'importer-pattern' | 'importer-wording'
  evidence: string
}

/**
 * Acquisitions the importer can only suggest; a person confirms each one.
 * Pattern: two or more people end at A and start at B within a year of each other with no
 * gap, and B already existed (they did not found it). Wording: "(acquired by X)" in a
 * company name or title.
 */
export function suggestAcquisitions(
  mems: FoldMembership[],
  companies: { id: string; name: string; type: 'company' | 'institution'; placeholder?: boolean }[],
  roleTexts: { companyId: string; text: string; year?: number }[],
  known: FoldEvent[] = [],
): SuggestedEvent[] {
  const co = new Map(companies.map((c) => [c.id, c]))
  const ok = (id: string) => co.get(id)?.type === 'company' && !co.get(id)?.placeholder
  const have = new Set(known.map((e) => `${e.companyId}>${e.intoCompanyId}`))
  const out: SuggestedEvent[] = []
  const byPerson = new Map<string, FoldMembership[]>()
  for (const m of mems) byPerson.set(m.personId, [...(byPerson.get(m.personId) ?? []), m])
  const firstStart = new Map<string, number>()
  for (const m of mems) if (m.startYear !== undefined) firstStart.set(m.companyId, Math.min(firstStart.get(m.companyId) ?? Infinity, m.startYear))
  const jumps = new Map<string, { people: Set<string>; years: number[] }>()
  for (const ms of byPerson.values()) {
    for (const a of ms) {
      if (a.endYear === undefined || !ok(a.companyId)) continue
      for (const b of ms) {
        if (b === a || b.kind === 'founder' || !ok(b.companyId) || b.startYear === undefined || a.companyId === b.companyId) continue
        if (Math.abs(b.startYear - a.endYear) > 1) continue
        // B must have existed before they arrived
        const earlier = mems.some((x) => x.companyId === b.companyId && x.personId !== a.personId && x.startYear !== undefined && x.startYear < b.startYear!)
        if (!earlier && (firstStart.get(b.companyId) ?? Infinity) >= b.startYear) continue
        const k = `${a.companyId}>${b.companyId}`
        const j = jumps.get(k) ?? { people: new Set<string>(), years: [] }
        j.people.add(a.personId)
        j.years.push(a.endYear)
        jumps.set(k, j)
      }
    }
  }
  for (const [k, j] of jumps) {
    if (j.people.size < 2 || have.has(k)) continue
    const [companyId, intoCompanyId] = k.split('>')
    const years = j.years.sort((x, y) => x - y)
    out.push({ kind: 'acquisition', companyId, intoCompanyId, year: years[Math.floor(years.length / 2)], source: 'importer-pattern', evidence: `${j.people.size} people moved from one to the other within a year` })
  }
  for (const r of roleTexts) {
    const m = r.text.match(/\b(?:later |was |been )?acquired by\s+([A-Z][A-Za-z0-9&.' -]{1,40}?)(?:\s+in\s+((?:19|20)\d{2}))?(?:\)|,|;|\.|$)/)
    if (!m || !ok(r.companyId)) continue
    const target = companies.find((c) => c.id !== r.companyId && c.name.toLowerCase() === m[1].trim().toLowerCase())
    const year = m[2] ? Number(m[2]) : r.year
    if (year === undefined) continue
    if (out.some((e) => e.companyId === r.companyId && (e.intoCompanyId === target?.id || !target))) continue
    out.push({ kind: 'acquisition', companyId: r.companyId, ...(target ? { intoCompanyId: target.id } : { intoName: m[1].trim() }), year, source: 'importer-wording', evidence: r.text.slice(0, 200) })
  }
  return out
}

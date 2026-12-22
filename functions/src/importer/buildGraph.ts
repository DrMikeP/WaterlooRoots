import { clusterCompanies, normalizeCompanyName } from './companies.js'
import { isInstitutionName, isKnownWaterlooArea, isPlaceholderName } from '../model/institutions.js'
import { deriveGraph, foldAcquisitions, suggestAcquisitions, type ActiveYears, type Connector, type LineageLink, type SuggestedEvent } from '../model/lineage.js'
import type { ParsedProfile, RoleKind } from './linkedinPdf.js'

/** The public graph snapshot the map renders (see docs/ARCHITECTURE.md §3, `graph.json`). */
export interface GraphData {
  generatedAt: string
  people: GraphPerson[]
  companies: GraphCompany[]
  /** One membership per person per company (several titles at one company are merged). */
  memberships: GraphMembership[]
  links: GraphLink[]
  spinouts: { from: string; to: string; via: string[] }[]
  /** Board seats, advisor and investor roles: shown on cards, not drawn as bubbles. */
  otherRoles: { personId: string; companyId: string; kind: RoleKind; title: string }[]
  /** Degrees and schools. Institutions here are community connectors, never roots or branches. */
  education: GraphEducation[]
  /** Company family tree (PRODUCT_SPEC §4.1), derived from confirmed roles. */
  lineage: LineageLink[]
  primaryParent: Record<string, string>
  activeYears: Record<string, ActiveYears>
  connectors: Record<string, Connector[]>
  /** Confirmed acquisitions and renames by company id, for badges and timeline markers. */
  events: Record<string, GraphEvent[]>
  /** Funds and angel networks that backed companies on the map (no amounts). */
  funds?: { id: string; name: string; kind: 'fund' | 'angel-network' | 'program'; foundedYear?: number; city?: string }[]
  investments?: { fundId: string; companyId: string; year?: number }[]
  /** People at funds (partners, angels, advisors); a career stop that threads can follow. */
  fundRoles?: { fundId: string; personId: string; title?: string; startYear?: number; endYear?: number; current?: boolean }[]
  /** Moves between two organizations made by people who may not be named yet (unclaimed): drawn as lines, with no names or ids. `edu` = one end is a school. */
  anonThreads?: { from: string; to: string; count: number; edu?: true }[]
  featured?: string
  /** Importer output only: roles before acquisition folding, which is what gets stored. */
  rawMemberships?: GraphMembership[]
}

export interface GraphEvent {
  kind: 'acquisition' | 'rename' | 'merger'
  intoCompanyId?: string
  intoName?: string
  newName?: string
  year: number
}

/** A confirmed acquisition, rename or merger given to the importer. */
export interface EventInput extends GraphEvent {
  companyId: string
}

export interface GraphEducation {
  personId: string
  institutionId: string
  degree?: string
  startYear?: number
  endYear?: number
}

export interface GraphPerson {
  id: string
  name: string
  headline?: string
  location?: string
  linkedinUrl?: string
  isFounder: boolean
  stats: { connections: number; cofounders: number; companiesFounded: number; rootsOf: number }
}

export interface GraphCompany {
  id: string
  name: string
  variants: string[]
  /** Institutions (universities, accelerators) are community connectors, not family-tree nodes. */
  type: 'company' | 'institution'
  /** Placeholder employers such as "Self Employed" are kept out of the family tree. */
  placeholder?: boolean
  isWaterlooArea?: boolean
  endYear?: number
  /** Peak headcount from a public source; sizes the logo before people claim their roles. */
  headcount?: number
  foundedYear?: number
  website?: string
  logo?: boolean
  /** Whether it still operates, when known (researched or set by an admin). */
  status?: 'operating' | 'acquired' | 'closed' | 'unknown'
  /** `unclaimed`: people on the map here whose names are not public yet (launch mode). */
  stats: { alumni: number; founderFactory: number; unclaimed?: number }
}

export interface GraphMembership {
  personId: string
  companyId: string
  kind: 'founder' | 'employee'
  titles: string[]
  startYear?: number
  endYear?: number
  current: boolean
  /** The acquirer's company id when this tenure carried on there after an acquisition. */
  afterAcquisition?: string
}

export interface GraphLink {
  source: string
  target: string
  kind: 'cofounder' | 'hire' | 'possible-cofounder' | 'possible-hire'
  companyId: string
  /** Links inferred from dates (not stated in a title) are suggestions until a person confirms them. */
  confirmed: boolean
}

const TOP_ROLE = /\b(ceo|cto|coo|president|chief [a-z]+ officer)\b/i

const slug = (s: string) =>
  s.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')

/**
 * A founder role confirmed by a person (or an admin on their behalf) whose LinkedIn title
 * doesn't say "founder". `person` is the LinkedIn handle or full name; `company` is any
 * spelling of the company name, or its id.
 */
export interface FounderConfirmation {
  person: string
  company: string
}

export interface BuildOptions {
  confirmedFounders?: FounderConfirmation[]
  /** Confirmed acquisitions and renames; folded into tenures before lineage is derived. */
  events?: EventInput[]
}

export function buildGraph(profiles: ParsedProfile[], opts: BuildOptions = {}): { graph: GraphData; report: string[]; suggestedEvents: SuggestedEvent[] } {
  const report: string[] = []
  const allCompanyNames = profiles.flatMap((p) => [...p.roles.map((r) => r.company), ...p.education.map((e) => e.school)])
  const { clusters, byName, merges } = clusterCompanies(allCompanyNames)
  report.push(...merges.map((m) => `Company match: ${m}`))

  const people: GraphPerson[] = []
  const ids = new Set<string>()
  const personIdOf = new Map<ParsedProfile, string>()
  for (const p of profiles) {
    let id = p.linkedinUrl ? p.linkedinUrl.split('/in/')[1] : slug(p.name)
    if (ids.has(id)) {
      report.push(`Duplicate person skipped: ${p.name}`)
      continue
    }
    ids.add(id)
    personIdOf.set(p, id)
    people.push({
      id,
      name: p.name,
      headline: p.headline,
      location: p.location,
      linkedinUrl: p.linkedinUrl,
      isFounder: p.roles.some((r) => r.kind === 'founder'),
      stats: { connections: 0, cofounders: 0, companiesFounded: 0, rootsOf: 0 },
    })
  }

  // --- Memberships (employment + founding), merged per person/company
  const memberships = new Map<string, GraphMembership>()
  const otherRoles: GraphData['otherRoles'] = []
  for (const p of profiles) {
    const personId = personIdOf.get(p)
    if (!personId) continue
    for (const r of p.roles) {
      const companyId = byName.get(r.company)
      if (!companyId) continue
      if (r.kind !== 'founder' && r.kind !== 'employee') {
        otherRoles.push({ personId, companyId, kind: r.kind, title: r.title })
        continue
      }
      const k = `${personId}|${companyId}`
      const m = memberships.get(k) ?? { personId, companyId, kind: 'employee' as const, titles: [], current: false }
      if (r.kind === 'founder') m.kind = 'founder'
      if (!m.titles.includes(r.title)) m.titles.push(r.title)
      if (r.start && (m.startYear === undefined || r.start.year < m.startYear)) m.startYear = r.start.year
      if (r.current) m.current = true
      else if (r.end && (m.endYear === undefined || r.end.year > m.endYear)) m.endYear = r.end.year
      memberships.set(k, m)
    }
  }
  const mems = [...memberships.values()]
  for (const m of mems) if (m.current) m.endYear = undefined

  // --- Confirmed founder roles override what the titles say
  const tokens = (n: string) => normalizeCompanyName(n).join(' ')
  for (const c of opts.confirmedFounders ?? []) {
    const person = people.find((p) => p.id === c.person.toLowerCase() || p.name.toLowerCase() === c.person.toLowerCase())
    const want = tokens(c.company)
    const companyIds = new Set([...byName].filter(([raw, id]) => id === c.company || tokens(raw) === want).map(([, id]) => id))
    const m = person && mems.find((x) => x.personId === person.id && companyIds.has(x.companyId))
    if (!m) {
      report.push(`Founder confirmation not applied (no matching role): ${c.person} @ ${c.company}`)
      continue
    }
    m.kind = 'founder'
    person.isFounder = true
    report.push(`Founder confirmed: ${person.name} @ ${c.company}`)
  }

  // --- Acquisition folding: people who stayed through a deal did not change jobs
  const rawMems = mems.map((m) => ({ ...m, titles: [...m.titles] }))
  const validIds = new Set(clusters.map((c) => c.key))
  const events = (opts.events ?? []).filter((e) => validIds.has(e.companyId))
  const foldedMems = foldAcquisitions(mems, events)
  const clusterInfo = clusters.map((c) => ({ id: c.key, name: c.name, type: (isInstitutionName(c.name) ? 'institution' : 'company') as 'company' | 'institution', placeholder: isPlaceholderName(c.name) }))
  const suggestedEvents = suggestAcquisitions(
    rawMems,
    clusterInfo,
    profiles.flatMap((p) =>
      p.roles.flatMap((r) => {
        const companyId = byName.get(r.company)
        return companyId ? [{ companyId, text: `${r.company} ${r.title}`, year: r.end?.year ?? r.start?.year }] : []
      }),
    ),
    events,
  )

  // --- Links
  const links: GraphLink[] = []
  const byCompany = new Map<string, GraphMembership[]>()
  for (const m of mems) byCompany.set(m.companyId, [...(byCompany.get(m.companyId) ?? []), m])
  const thisYear = new Date().getFullYear()
  const endOf = (m: GraphMembership) => (m.current ? thisYear : (m.endYear ?? m.startYear ?? thisYear))
  for (const [companyId, ms] of byCompany) {
    const founders = ms.filter((m) => m.kind === 'founder')
    for (let i = 0; i < founders.length; i++)
      for (let j = i + 1; j < founders.length; j++)
        links.push({ source: founders[i].personId, target: founders[j].personId, kind: 'cofounder', companyId, confirmed: true })
    // Someone in a top role who joined within a year of the founding is probably a co-founder
    // whose title doesn't say so (e.g. "President & CEO").
    const founded = founders.length ? Math.min(...founders.map((f) => f.startYear ?? Infinity)) : undefined
    for (const e of ms.filter((m) => m.kind === 'employee')) {
      if (founded !== undefined && e.startYear !== undefined && Math.abs(e.startYear - founded) <= 1 && e.titles.some((t) => TOP_ROLE.test(t))) {
        for (const f of founders) links.push({ source: f.personId, target: e.personId, kind: 'possible-cofounder', companyId, confirmed: false })
        continue
      }
      for (const f of founders) {
        // A founder who was there when the employee joined may have hired them.
        if (e.startYear !== undefined && f.startYear !== undefined && f.startYear <= e.startYear && e.startYear <= endOf(f))
          links.push({ source: f.personId, target: e.personId, kind: 'possible-hire', companyId, confirmed: false })
      }
    }
  }

  // --- Education
  const education: GraphEducation[] = []
  for (const p of profiles) {
    const personId = personIdOf.get(p)
    if (!personId) continue
    for (const e of p.education) {
      const institutionId = byName.get(e.school)
      if (institutionId) education.push({ personId, institutionId, ...(e.degree && { degree: e.degree }), ...(e.startYear && { startYear: e.startYear }), ...(e.endYear && { endYear: e.endYear }) })
    }
  }

  const companies = finishGraph(
    people,
    clusters.map((c) => ({ id: c.key, name: c.name, variants: c.variants })),
    foldedMems,
    links,
    otherRoles,
    education,
  )
  const spinouts = findSpinouts(people, foldedMems)
  const eventsByCompany: Record<string, GraphEvent[]> = {}
  for (const { companyId, ...e } of events) eventsByCompany[companyId] = [...(eventsByCompany[companyId] ?? []), e].sort((a, b) => a.year - b.year)
  const graph: GraphData = {
    generatedAt: new Date().toISOString(),
    people,
    companies,
    memberships: foldedMems,
    rawMemberships: rawMems,
    links,
    spinouts,
    otherRoles,
    education,
    events: eventsByCompany,
    ...deriveFor(companies, foldedMems, education),
  }
  return { graph, report, suggestedEvents }
}

const thisYearNow = () => new Date().getFullYear()
const endOfM = (m: GraphMembership) => (m.current ? thisYearNow() : (m.endYear ?? m.startYear ?? thisYearNow()))

/** Spin-outs: the company someone was at just before founding another one. */
export function findSpinouts(people: GraphPerson[], mems: GraphMembership[]): GraphData['spinouts'] {
  const spin = new Map<string, Set<string>>()
  for (const person of people) {
    const mine = mems.filter((m) => m.personId === person.id && m.startYear !== undefined)
    for (const y of mine.filter((m) => m.kind === 'founder')) {
      const before = mine
        .filter((x) => x.companyId !== y.companyId && x.startYear! < y.startYear!)
        .sort((a, b) => endOfM(b) - endOfM(a) || b.startYear! - a.startYear!)[0]
      if (!before) continue
      const k = `${before.companyId}>${y.companyId}`
      spin.set(k, (spin.get(k) ?? new Set()).add(person.id))
    }
  }
  return [...spin].map(([k, via]) => {
    const [from, to] = k.split('>')
    return { from, to, via: [...via] }
  })
}

/** Fills in person stats and returns the companies that appear on the map, with their stats. */
export function finishGraph(
  people: GraphPerson[],
  companyInfo: CompanyInfo[],
  mems: GraphMembership[],
  links: GraphLink[],
  otherRoles: GraphData['otherRoles'],
  education: GraphEducation[] = [],
  /** Keep companies nobody on the map is attached to (their people are not public yet). */
  keepAll = false,
): GraphCompany[] {
  const spinouts = findSpinouts(people, mems)
  const byCompany = new Map<string, GraphMembership[]>()
  for (const m of mems) byCompany.set(m.companyId, [...(byCompany.get(m.companyId) ?? []), m])
  const companies: GraphCompany[] = companyInfo
    .filter((c) => keepAll || byCompany.has(c.id) || otherRoles.some((o) => o.companyId === c.id) || education.some((e) => e.institutionId === c.id))
    .map((c) => {
      const ms = byCompany.get(c.id) ?? []
      const founderStarts = ms.filter((m) => m.kind === 'founder' && m.startYear).map((m) => m.startYear!)
      const info = c as CompanyInfo
      return {
        id: c.id,
        name: c.name,
        variants: c.variants,
        type: info.type ?? (isInstitutionName(c.name) ? ('institution' as const) : ('company' as const)),
        ...((info.placeholder ?? isPlaceholderName(c.name)) && { placeholder: true }),
        ...(info.isWaterlooArea !== undefined ? { isWaterlooArea: info.isWaterlooArea } : isKnownWaterlooArea(c.name) ? { isWaterlooArea: true } : {}),
        ...(info.endYear && { endYear: info.endYear }),
        ...(info.headcount && { headcount: info.headcount }),
        foundedYear: founderStarts.length ? Math.min(...founderStarts) : undefined,
        stats: { alumni: new Set(ms.map((m) => m.personId)).size, founderFactory: spinouts.filter((s) => s.from === c.id).length },
      }
    })

  for (const p of people) {
    const neighbours = new Set(links.filter((l) => l.source === p.id || l.target === p.id).map((l) => (l.source === p.id ? l.target : l.source)))
    const founded = mems.filter((m) => m.personId === p.id && m.kind === 'founder').map((m) => m.companyId)
    const hired = links.filter((l) => (l.kind === 'hire' || l.kind === 'possible-hire') && l.source === p.id).map((l) => l.target)
    const rootsOf = new Set(
      mems.filter((m) => hired.includes(m.personId) && m.kind === 'founder' && !founded.includes(m.companyId)).map((m) => m.companyId),
    )
    p.isFounder = founded.length > 0
    p.stats = {
      connections: neighbours.size,
      cofounders: new Set(links.filter((l) => l.kind === 'cofounder' && (l.source === p.id || l.target === p.id)).map((l) => (l.source === p.id ? l.target : l.source))).size,
      companiesFounded: founded.length,
      rootsOf: rootsOf.size,
    }
  }
  return companies
}

export interface CompanyInfo {
  id: string
  name: string
  variants: string[]
  type?: 'company' | 'institution'
  placeholder?: boolean
  isWaterlooArea?: boolean
  endYear?: number
  headcount?: number
}

/** The derived family-tree fields for a finished set of companies and roles. */
export function deriveFor(companies: GraphCompany[], mems: GraphMembership[], education: GraphEducation[], opts: { pinned?: string } = {}) {
  return deriveGraph(
    companies.map((c) => ({ id: c.id, type: c.type, placeholder: c.placeholder, isWaterlooArea: c.isWaterlooArea, foundedYear: c.foundedYear, endYear: c.endYear })),
    mems,
    education.map((e) => ({ personId: e.personId, institutionId: e.institutionId, startYear: e.startYear, endYear: e.endYear })),
    opts,
  )
}

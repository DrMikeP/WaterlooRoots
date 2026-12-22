/**
 * Converts between the importer's graph and Firestore records, and builds the public graph
 * snapshot (`graph.json`) from records. Kept free of Firestore calls so it is easy to test.
 */
import { deriveFor, finishGraph, findSpinouts, type GraphData, type GraphEducation, type GraphLink, type GraphMembership, type GraphPerson } from '../importer/buildGraph.js'
import { foldAcquisitions } from './lineage.js'
import { type Company, type CompanyEvent, eventId, type Fund, type FundRole, type Hire, type Investment, hireId, type PersonPublic, type Role, roleId } from './schema.js'

export interface Records {
  people: Map<string, PersonPublic>
  companies: Map<string, Company>
  roles: Map<string, Role>
  hires: Map<string, Hire>
  /** Acquisitions and renames; only confirmed ones affect the public map. */
  events: Map<string, CompanyEvent>
  funds?: Map<string, Fund>
  investments?: Map<string, Investment>
  fundRoles?: Map<string, FundRole>
}

const safeId = (s: string) =>
  s.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 100)

/**
 * Importer output -> records. Roles come from each person's own profile, so they are
 * confirmed (self-reported). Hires inferred from dates are stored unconfirmed; they stay off
 * the public map until someone confirms them. Inferred co-founders aren't stored: the
 * importer's founder confirmations cover those.
 */
export function graphToRecords(g: GraphData, by: string, now = new Date().toISOString(), opts: { hidden?: boolean } = {}): Records {
  const pid = new Map(g.people.map((p) => [p.id, safeId(p.id)]))
  const cid = new Map(g.companies.map((c) => [c.id, safeId(c.id)]))
  const r: Records = { people: new Map(), companies: new Map(), roles: new Map(), hires: new Map(), events: new Map() }
  for (const p of g.people) {
    r.people.set(pid.get(p.id)!, {
      slug: pid.get(p.id)!,
      name: p.name,
      ...(p.headline && { headline: p.headline }),
      ...(p.location && { location: p.location }),
      ...(p.linkedinUrl && { linkedinUrl: p.linkedinUrl }),
      links: {},
      status: 'unclaimed',
      hiddenFromPublic: opts.hidden ?? false,
      source: 'linkedin-pdf',
      createdBy: by,
      createdAt: now,
      updatedAt: now,
    })
  }
  for (const c of g.companies) {
    r.companies.set(cid.get(c.id)!, {
      slug: cid.get(c.id)!,
      name: c.name,
      formerNames: [],
      aliases: c.variants.filter((v) => v !== c.name),
      type: c.type,
      ...(c.isWaterlooArea !== undefined && { isWaterlooArea: c.isWaterlooArea }),
      links: {},
      sectors: [],
      ...(c.foundedYear && { foundedYear: c.foundedYear }),
      updatedAt: now,
    })
  }
  const roles = [
    ...(g.rawMemberships ?? g.memberships).map((m) => ({ ...m })),
    ...g.otherRoles.map((o) => ({ personId: o.personId, companyId: o.companyId, kind: o.kind, titles: [o.title], current: false })),
  ] as (Omit<GraphMembership, 'kind'> & { kind: Role['kind'] })[]
  for (const m of roles) {
    const personId = pid.get(m.personId)!, companyId = cid.get(m.companyId)!
    const id = roleId(personId, companyId) + (m.kind === 'founder' || m.kind === 'employee' ? '' : `--${m.kind}`)
    const prev = r.roles.get(id)
    r.roles.set(id, {
      personId,
      companyId,
      kind: m.kind,
      titles: [...new Set([...(prev?.titles ?? []), ...m.titles])],
      ...(m.startYear && { startYear: m.startYear }),
      ...(m.endYear && { endYear: m.endYear }),
      current: m.current,
      confirmed: true,
      addedBy: by,
    })
  }
  for (const [companyId, list] of Object.entries(g.events)) {
    for (const e of list) {
      const id = cid.get(companyId)!
      const into = e.intoCompanyId ? cid.get(e.intoCompanyId) : undefined
      r.events.set(eventId(e.kind, id, e.year), {
        kind: e.kind,
        companyId: id,
        ...(into && { intoCompanyId: into }),
        ...(e.intoName && { intoName: e.intoName }),
        ...(e.newName && { newName: e.newName }),
        year: e.year,
        source: 'manual',
        confirmed: true,
        confirmedBy: by,
      })
    }
  }
  for (const e of g.education) {
    const personId = pid.get(e.personId)!, companyId = cid.get(e.institutionId)!
    const id = `${roleId(personId, companyId)}--education`
    const prev = r.roles.get(id)
    const startYear = Math.min(...[prev?.startYear, e.startYear].filter((y): y is number => y !== undefined))
    const endYear = Math.max(...[prev?.endYear, e.endYear].filter((y): y is number => y !== undefined))
    r.roles.set(id, {
      personId,
      companyId,
      kind: 'education',
      titles: [...new Set([...(prev?.titles ?? []), ...(e.degree ? [e.degree] : [])])],
      ...(Number.isFinite(startYear) && { startYear }),
      ...(Number.isFinite(endYear) && { endYear }),
      current: false,
      confirmed: true,
      addedBy: by,
    })
  }
  for (const l of g.links.filter((l) => l.kind === 'possible-hire' || l.kind === 'hire')) {
    const hirerId = pid.get(l.source)!, hireeId = pid.get(l.target)!, companyId = cid.get(l.companyId)!
    r.hires.set(hireId(hirerId, hireeId, companyId), { hirerId, hireeId, companyId, confirmed: l.confirmed, addedBy: by })
  }
  return r
}

/**
 * Records -> the graph snapshot the map renders. The public snapshot holds only people not
 * hidden from the public, confirmed roles and confirmed hires. Members (later) also get
 * unconfirmed hires as suggestions.
 */
/** Who may be named publicly in launch mode: people who claimed their profile, and founders an admin has tied to a public source. */
export const isNameable = (p: { status: string; publicSource?: string }) => p.status !== 'unclaimed' || !!p.publicSource

/**
 * Launch posture: unclaimed people are never named. Their companies and the family tree stay,
 * and each company carries a headcount (`stats.unclaimed`). Everything that points at a person
 * (memberships, links, education, board seats, `via` lists, connector lists) is filtered to the
 * people who may be named.
 */
/** Moves between organizations by people who may not be named: only counts per pair survive, never who. Mirrors buildThreads in the web layout. */
export function anonymousThreads(g: GraphData, keep: (personId: string) => boolean): NonNullable<GraphData['anonThreads']> {
  const orgs = new Set(g.companies.map((c) => c.id))
  const inst = new Set(g.companies.filter((c) => c.type === 'institution').map((c) => c.id))
  const stops = new Map<string, { id: string; year: number; end: number }[]>()
  const add = (personId: string, id: string, start?: number, end?: number) => {
    if (keep(personId) || !orgs.has(id)) return
    stops.set(personId, [...(stops.get(personId) ?? []), { id, year: start ?? end ?? 0, end: end ?? start ?? 0 }])
  }
  for (const m of g.memberships) add(m.personId, m.companyId, m.startYear, m.current ? undefined : m.endYear)
  for (const f of g.fundRoles ?? []) add(f.personId, f.fundId, f.startYear, f.current ? undefined : f.endYear)
  for (const e of g.education) add(e.personId, e.institutionId, e.startYear, e.endYear)
  const counts = new Map<string, { from: string; to: string; count: number; edu?: true }>()
  for (const list of stops.values()) {
    const sorted = [...list].sort((a, b) => a.year - b.year || a.end - b.end)
    const seen = new Set<string>()
    for (let i = 0; i + 1 < sorted.length; i++) {
      const a = sorted[i], b = sorted[i + 1]
      if (a.id === b.id) continue
      const key = `${a.id}>${b.id}`
      if (seen.has(key)) continue
      seen.add(key)
      const t = counts.get(key) ?? { from: a.id, to: b.id, count: 0 }
      t.count++
      if (inst.has(a.id) || inst.has(b.id)) t.edu = true
      counts.set(key, t)
    }
  }
  return [...counts.values()].sort((x, y) => `${x.from}>${x.to}`.localeCompare(`${y.from}>${y.to}`))
}

export function redactUnclaimed(g: GraphData, nameable: (personId: string) => boolean): GraphData {
  const keep = (id: string) => nameable(id)
  const unclaimed = new Map<string, Set<string>>()
  for (const m of g.memberships) if (!keep(m.personId)) unclaimed.set(m.companyId, (unclaimed.get(m.companyId) ?? new Set()).add(m.personId))
  const anonThreads = anonymousThreads(g, keep)
  return {
    ...g,
    ...(anonThreads.length && { anonThreads }),
    people: g.people.filter((p) => keep(p.id)),
    memberships: g.memberships.filter((m) => keep(m.personId)),
    ...(g.fundRoles && { fundRoles: g.fundRoles.filter((f) => keep(f.personId)) }),
    links: g.links.filter((l) => keep(l.source) && keep(l.target)),
    spinouts: g.spinouts.map((s) => ({ ...s, via: s.via.filter(keep) })),
    otherRoles: g.otherRoles.filter((o) => keep(o.personId)),
    education: g.education.filter((e) => keep(e.personId)),
    lineage: g.lineage.map((l) => ({ ...l, via: l.via.filter(keep) })),
    connectors: Object.fromEntries(Object.entries(g.connectors).map(([k, cs]) => [k, cs.map((c) => ({ ...c, people: c.people.filter(keep) }))])),
    companies: g.companies.map((c) => ({ ...c, stats: { ...c.stats, unclaimed: unclaimed.get(c.id)?.size ?? 0 } })),
  }
}

export function buildSnapshot(r: Records, opts: { includeSuggestions?: boolean; pinned?: string } = {}, now = new Date().toISOString()): GraphData {
  const people: GraphPerson[] = [...r.people]
    .filter(([, p]) => !p.hiddenFromPublic)
    .map(([id, p]) => ({
      id,
      name: p.name,
      ...(p.headline && { headline: p.headline }),
      ...(p.location && { location: p.location }),
      ...(p.linkedinUrl && { linkedinUrl: p.linkedinUrl }),
      isFounder: false,
      stats: { connections: 0, cofounders: 0, companiesFounded: 0, rootsOf: 0 },
    }))
  const visible = new Set(people.map((p) => p.id))
  const roles = [...r.roles.values()].filter((x) => x.confirmed && visible.has(x.personId) && r.companies.has(x.companyId))
  const confirmedEvents = [...r.events.values()].filter((e) => e.confirmed && r.companies.has(e.companyId))
  const raw: GraphMembership[] = roles
    .filter((x) => x.kind === 'founder' || x.kind === 'employee')
    .map((x) => ({
      personId: x.personId,
      companyId: x.companyId,
      kind: x.kind as 'founder' | 'employee',
      titles: x.titles,
      ...(x.startYear && { startYear: x.startYear }),
      ...(x.endYear && { endYear: x.endYear }),
      current: x.current,
    }))
  const memberships = foldAcquisitions(raw, confirmedEvents)
  const events: GraphData['events'] = {}
  for (const e of confirmedEvents)
    events[e.companyId] = [...(events[e.companyId] ?? []), { kind: e.kind, ...(e.intoCompanyId && { intoCompanyId: e.intoCompanyId }), ...(e.intoName && { intoName: e.intoName }), ...(e.newName && { newName: e.newName }), year: e.year }].sort((a, b) => a.year - b.year)
  const education: GraphEducation[] = roles
    .filter((x) => x.kind === 'education')
    .map((x) => ({ personId: x.personId, institutionId: x.companyId, ...(x.titles[0] && { degree: x.titles[0] }), ...(x.startYear && { startYear: x.startYear }), ...(x.endYear && { endYear: x.endYear }) }))
  const otherRoles: GraphData['otherRoles'] = roles
    .filter((x) => x.kind !== 'founder' && x.kind !== 'employee' && x.kind !== 'education')
    .map((x) => ({ personId: x.personId, companyId: x.companyId, kind: x.kind as 'board', title: x.titles[0] ?? '' }))

  const links: GraphLink[] = []
  const foundersOf = new Map<string, string[]>()
  for (const m of memberships) if (m.kind === 'founder') foundersOf.set(m.companyId, [...(foundersOf.get(m.companyId) ?? []), m.personId])
  for (const [companyId, fs] of foundersOf)
    for (let i = 0; i < fs.length; i++) for (let j = i + 1; j < fs.length; j++) links.push({ source: fs[i], target: fs[j], kind: 'cofounder', companyId, confirmed: true })
  for (const h of r.hires.values()) {
    if (!visible.has(h.hirerId) || !visible.has(h.hireeId) || !r.companies.has(h.companyId)) continue
    if (h.confirmed) links.push({ source: h.hirerId, target: h.hireeId, kind: 'hire', companyId: h.companyId, confirmed: true })
    else if (opts.includeSuggestions) links.push({ source: h.hirerId, target: h.hireeId, kind: 'possible-hire', companyId: h.companyId, confirmed: false })
  }

  const finished = finishGraph(
    people,
    [...r.companies].map(([id, c]) => ({ id, name: c.name, variants: [c.name, ...c.aliases], type: c.type, isWaterlooArea: c.isWaterlooArea, endYear: c.endYear, headcount: c.headcount })),
    memberships,
    links,
    otherRoles,
    education,
    true,
  )
  const companies = finished.map((c) => {
    const rec = r.companies.get(c.id)
    return { ...c, ...(rec?.foundedYear && { foundedYear: rec.foundedYear }), ...(rec?.links.website && { website: rec.links.website }), ...(rec?.logo && { logo: true }), ...(rec?.lifeStatus && { status: rec.lifeStatus }) }
  })
  return {
    generatedAt: now,
    people,
    companies,
    memberships,
    links,
    spinouts: findSpinouts(people, memberships),
    otherRoles,
    education,
    events,
    ...capitalLayer(r, new Set(companies.map((c) => c.id)), new Set(people.map((p) => p.id))),
    ...deriveFor(companies, memberships, education, { pinned: opts.pinned }),
  }
}

/** Funds that backed a company on the map (or have people on it), those confirmed investments (never amounts), and the confirmed people at each fund. */
function capitalLayer(r: Records, onMap: Set<string>, peopleOnMap: Set<string>): Pick<GraphData, 'funds' | 'investments' | 'fundRoles'> {
  const investments = [...(r.investments?.values() ?? [])].filter((i) => i.confirmed && onMap.has(i.companyId) && r.funds?.has(i.fundId))
  const fundRoles = [...(r.fundRoles?.values() ?? [])].filter((f) => f.confirmed && peopleOnMap.has(f.personId) && r.funds?.has(f.fundId))
  const used = new Set([...investments.map((i) => i.fundId), ...fundRoles.map((f) => f.fundId)])
  const funds = [...(r.funds ?? [])].filter(([id]) => used.has(id)).map(([id, f]) => ({ id, name: f.name, kind: f.kind, ...(f.foundedYear && { foundedYear: f.foundedYear }), ...(f.city && { city: f.city }) }))
  return {
    funds,
    investments: investments.map((i) => ({ fundId: i.fundId, companyId: i.companyId, ...(i.year && { year: i.year }) })),
    fundRoles: fundRoles.map((f) => ({ fundId: f.fundId, personId: f.personId, ...(f.title && { title: f.title }), ...(f.startYear && { startYear: f.startYear }), ...(f.endYear && { endYear: f.endYear }), ...(f.current && { current: true }) })),
  }
}

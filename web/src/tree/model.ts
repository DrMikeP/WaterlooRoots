/**
 * Company family tree: the questions the front page asks of the public graph snapshot
 * (PRODUCT_SPEC §4.1). Everything heavy (lineage, primary parent, active years) is
 * precomputed server-side; this only walks it.
 */
import type { GraphCompany, GraphData, GraphMembership, GraphPerson } from '../graph/types'

export type Kind = 'family' | 'sibling' | 'cousin' | 'friend' | 'same'
export const KIND_LABEL: Record<Kind, string> = { family: 'Family', sibling: 'Sibling', cousin: 'Cousin', friend: 'Friend', same: 'Same time' }

export interface Relation {
  id: string
  kind: Kind
  /** Why this company is shown, in words (also the hover text). */
  reason: string
  /** Overlap in active years. */
  lo: number
  hi: number
}

export interface Span {
  from: number
  to: number | null
}

const ORD = ['', 'first', 'second', 'third', 'fourth', 'fifth', 'sixth']

export class TreeModel {
  readonly companies = new Map<string, GraphCompany>()
  readonly people = new Map<string, GraphPerson>()
  readonly data: GraphData
  readonly thisYear: number
  /** Waterloo-area family-tree companies (those with active years). */
  readonly local: string[]
  private byCompany = new Map<string, GraphMembership[]>()
  private byPerson = new Map<string, GraphMembership[]>()

  constructor(data: GraphData, thisYear = new Date().getFullYear()) {
    this.data = data
    this.thisYear = thisYear
    for (const c of data.companies) this.companies.set(c.id, c)
    for (const p of data.people) this.people.set(p.id, p)
    for (const m of data.memberships) {
      this.byCompany.set(m.companyId, [...(this.byCompany.get(m.companyId) ?? []), m])
      this.byPerson.set(m.personId, [...(this.byPerson.get(m.personId) ?? []), m])
    }
    this.local = Object.keys(data.activeYears).filter((id) => this.companies.has(id))
  }

  name = (id: string) => this.companies.get(id)?.name ?? id
  isLocal = (id: string) => id in this.data.activeYears
  isInstitution = (id: string) => this.companies.get(id)?.type === 'institution'
  span = (id: string): Span | undefined => this.data.activeYears[id]
  end = (s: Span) => s.to ?? this.thisYear
  years = (id: string) => {
    const s = this.span(id)
    return s ? (s.from === (s.to ?? this.thisYear) && s.to !== null ? `${s.from}` : `${s.from}–${s.to ?? 'now'}`) : ''
  }

  membersOf = (id: string) => this.byCompany.get(id) ?? []
  founders = (id: string): GraphPerson[] =>
    [...new Set(this.membersOf(id).filter((m) => m.kind === 'founder').map((m) => m.personId))].map((p) => this.people.get(p)!).filter(Boolean)
  /** Everyone on the map who worked at (or founded) the company, founders first. */
  peopleAt = (id: string): GraphPerson[] => {
    const founders = new Set(this.founders(id).map((p) => p.id))
    const all = [...new Set(this.membersOf(id).map((m) => m.personId))]
    return all.sort((a, b) => Number(founders.has(b)) - Number(founders.has(a))).map((p) => this.people.get(p)!).filter(Boolean)
  }
  others = (id: string) => {
    const f = new Set(this.founders(id).map((p) => p.id))
    return this.peopleAt(id).filter((p) => !f.has(p.id))
  }
  companiesOf = (personId: string) => this.byPerson.get(personId) ?? []

  /** Confirmed acquisitions and renames of a company, oldest first. */
  events = (id: string) => this.data.events[id] ?? []
  /** "Exit: acquired by FLIR (2019), renamed Teledyne FLIR (2021)", or '' when there is none. */
  exitText(id: string): string {
    const parts = this.events(id).map((e, i) =>
      e.kind === 'rename' ? `renamed ${e.newName ?? ''} (${e.year})`.replace('  ', ' ') : `${i ? 'then ' : ''}${e.kind === 'merger' ? 'merged into' : 'acquired by'} ${e.intoCompanyId ? this.name(e.intoCompanyId) : (e.intoName ?? 'another company')} (${e.year})`,
    )
    return parts.join(', ')
  }
  hasExit = (id: string) => this.events(id).some((e) => e.kind !== 'rename')
  /** Companies an acquirer bought, with the year. */
  acquiredBy = (id: string) =>
    Object.entries(this.data.events).flatMap(([companyId, list]) => list.filter((e) => e.kind !== 'rename' && e.intoCompanyId === id).map((e) => ({ companyId, year: e.year })))

  /** Companies this one's founders came from (Waterloo-area family-tree companies only). */
  roots = (id: string) => this.data.lineage.filter((l) => l.to === id && this.isLocal(l.from))
  branches = (id: string) => this.data.lineage.filter((l) => l.from === id && this.isLocal(l.to))
  /** Earlier employers outside the Waterloo-area tree (Apple, Cisco...), shown as grey tags. */
  outsideRoots = (id: string) => this.data.lineage.filter((l) => l.to === id && !this.isLocal(l.from) && !this.isInstitution(l.from))
  connectors = (id: string) => this.data.connectors[id] ?? []
  /** Waterloo-area companies whose people passed through an institution. */
  connectedCompanies = (inst: string) =>
    Object.entries(this.data.connectors)
      .map(([companyId, list]) => ({ id: companyId, people: list.find((c) => c.institutionId === inst)?.people ?? [] }))
      .filter((x) => x.people.length)
      .sort((a, b) => b.people.length - a.people.length || (this.span(a.id)?.from ?? 0) - (this.span(b.id)?.from ?? 0))

  /** The primary parent line, starting with the company itself. */
  chain = (id: string): string[] => {
    const out = [id]
    for (let x = id; this.data.primaryParent[x] && !out.includes(this.data.primaryParent[x]); ) {
      x = this.data.primaryParent[x]
      out.push(x)
    }
    return out
  }

  kinship(a: string, b: string): { kind: Kind; text: string } | null {
    const ca = this.chain(a), cb = this.chain(b)
    for (let i = 0; i < ca.length; i++) {
      const j = cb.indexOf(ca[i])
      if (j < 0) continue
      const via = ` through ${this.name(ca[i])}`
      if (i === 0 || j === 0) {
        // i === 0: this company is the shared ancestor, so `b` descends from it; j === 0: `b` is its ancestor.
        const n = i === 0 ? j : i
        const up = j === 0
        return {
          kind: 'family',
          text: up
            ? n === 1 ? 'its parent' : n === 2 ? 'its grandparent' : `its ancestor, ${n} generations up`
            : n === 1 ? 'grew out of it' : n === 2 ? 'its grandchild' : `its descendant, ${n} generations down`,
        }
      }
      if (i === 1 && j === 1) return { kind: 'sibling', text: `sibling${via}` }
      const m = Math.min(i, j), r = Math.abs(i - j)
      if (m === 1) return { kind: 'cousin', text: i === 1 ? `sibling of its parent${via}`.replace('sibling of its parent', "its parent's sibling") : `sibling of an ancestor${via}` }
      return { kind: 'cousin', text: `${ORD[m - 1] ?? `${m - 1}th`} cousin${r ? ` ${r === 1 ? 'once' : r === 2 ? 'twice' : `${r} times`} removed` : ''}${via}` }
    }
    return null
  }

  /** Waterloo-area companies active at the same time as `id`, with how they relate to it. */
  relations(id: string): Relation[] {
    const sp = this.span(id)
    if (!sp) return []
    const parents = new Set(this.roots(id).map((l) => l.from)), kids = new Set(this.branches(id).map((l) => l.to))
    const mine = new Set(this.peopleAt(id).map((p) => p.id))
    const out: Relation[] = []
    for (const o of this.local) {
      if (o === id) continue
      const so = this.span(o)!
      const lo = Math.max(sp.from, so.from), hi = Math.min(this.end(sp), this.end(so))
      if (lo > hi) continue
      let kind: Kind = 'same'
      let reason = `active ${lo === hi ? `in ${lo}` : `${lo}–${hi === this.thisYear ? 'now' : hi}`}`
      const k = this.kinship(id, o)
      if (parents.has(o)) {
        kind = 'family'
        reason = `${this.name(id)}'s founders came from here`
      } else if (kids.has(o)) {
        kind = 'family'
        reason = `grew out of ${this.name(id)}`
      } else if (k) {
        kind = k.kind
        reason = k.text
      } else {
        const shared = this.peopleAt(o).filter((p) => mine.has(p.id))
        if (shared.length) {
          kind = 'friend'
          reason = `${shared[0].name} worked at both`
        }
      }
      out.push({ id: o, kind, reason, lo, hi })
    }
    const order: Record<Kind, number> = { family: 0, sibling: 1, cousin: 2, friend: 3, same: 4 }
    return out.sort((x, y) => order[x.kind] - order[y.kind] || y.hi - y.lo - (x.hi - x.lo) || this.name(x.id).localeCompare(this.name(y.id)))
  }

  /** Companies active in a given year. */
  activeIn(year: number) {
    return this.local.filter((id) => {
      const s = this.span(id)!
      return s.from <= year && year <= this.end(s)
    })
  }

  featured(): string | undefined {
    return this.data.featured && this.isLocal(this.data.featured) ? this.data.featured : this.local[0]
  }

  /** The company a person's page opens on: most recent founder role, else most recent job. */
  homeCompany(personId: string): string | undefined {
    const ms = this.companiesOf(personId).filter((m) => this.isLocal(m.companyId))
    const rank = (m: GraphMembership) => (m.current ? 9999 : (m.endYear ?? m.startYear ?? 0))
    const best = (list: GraphMembership[]) => [...list].sort((a, b) => rank(b) - rank(a))[0]
    return (best(ms.filter((m) => m.kind === 'founder')) ?? best(ms))?.companyId
  }

  /**
   * Short links share one namespace for companies, institutions and people (PRODUCT_SPEC §4.1).
   * Companies win a clash, then institutions, then people.
   */
  resolve(slug: string): { type: 'company' | 'institution' | 'person'; id: string } | undefined {
    const s = slug.toLowerCase()
    const c = this.companies.get(s)
    if (c && this.isLocal(s)) return { type: 'company', id: s }
    if (c && c.type === 'institution') return { type: 'institution', id: s }
    if (this.people.has(s)) return { type: 'person', id: s }
    return undefined
  }

  /** What a person did, newest first: founded, worked at, studied at. */
  career(personId: string) {
    const jobs = this.companiesOf(personId)
      .map((m) => ({
        companyId: m.companyId,
        kind: m.kind === 'founder' ? ('founded' as const) : this.isInstitution(m.companyId) ? ('worked-at-institution' as const) : ('worked' as const),
        titles: m.titles,
        from: m.startYear,
        to: m.current ? ('now' as const) : m.endYear,
        afterAcquisition: m.afterAcquisition,
        cofounders: m.kind === 'founder' ? this.founders(m.companyId).filter((p) => p.id !== personId) : [],
      }))
    const studied = this.data.education
      .filter((e) => e.personId === personId)
      .map((e) => ({ companyId: e.institutionId, kind: 'studied' as const, titles: e.degree ? [e.degree] : [], from: e.startYear, to: e.endYear, cofounders: [] as GraphPerson[], afterAcquisition: undefined as string | undefined }))
    const key = (x: { from?: number; to?: number | 'now' }) => (x.to === 'now' ? 9999 : (x.to ?? x.from ?? 0))
    return [...jobs, ...studied].sort((a, b) => key(b) - key(a))
  }

  /** Kinds of lookups for the search box. */
  search(q: string, limit = 8): { type: 'company' | 'person'; id: string; label: string }[] {
    const s = q.trim().toLowerCase()
    if (!s) return []
    const hits: { type: 'company' | 'person'; id: string; label: string; score: number }[] = []
    for (const id of this.local) {
      const n = this.name(id).toLowerCase()
      if (n.includes(s)) hits.push({ type: 'company', id, label: this.name(id), score: n.startsWith(s) ? 0 : 1 })
    }
    for (const p of this.people.values()) {
      const n = p.name.toLowerCase()
      if (n.includes(s)) hits.push({ type: 'person', id: p.id, label: p.name, score: n.startsWith(s) ? 0 : 1 })
    }
    return hits.sort((a, b) => a.score - b.score || a.label.localeCompare(b.label)).slice(0, limit)
  }
}

const listWords = (a: string[]) => (a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}`)

/** One sentence that tells the company's story (replaces a legend). */
export function narrate(t: TreeModel, id: string): string {
  const founders = t.founders(id).map((p) => p.name)
  const from = [...new Set(t.roots(id).map((l) => t.name(l.from)))]
  const to = [...new Set(t.branches(id).map((l) => t.name(l.to)))]
  const s = t.span(id)
  let out = `${t.name(id)} ${s ? `was ${founders.length ? 'founded' : 'active'} ${founders.length ? `in ${s.from}` : t.years(id)}` : 'is on the map'}`
  if (founders.length) out += ` by ${listWords(founders.slice(0, 3))}${founders.length > 3 ? ` and ${founders.length - 3} more` : ''}`
  if (from.length) out += `, who came from ${listWords(from.slice(0, 3))}`
  out += '.'
  if (to.length) out += ` People from ${t.name(id)} went on to found ${listWords(to.slice(0, 3))}${to.length > 3 ? ` and ${to.length - 3} more` : ''}.`
  return out
}

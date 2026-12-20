/**
 * What a shared link says about a company or person, built from the public snapshot only
 * (confirmed data, hidden people already excluded). Pure functions, so they are easy to test.
 */
interface Snap {
  people: { id: string; name: string; headline?: string }[]
  companies: { id: string; name: string; type: string; placeholder?: boolean; isWaterlooArea?: boolean; foundedYear?: number; stats: { alumni: number; unclaimed?: number } }[]
  memberships: { personId: string; companyId: string; kind: 'founder' | 'employee'; startYear?: number; endYear?: number; current: boolean }[]
  lineage: { from: string; to: string }[]
  events?: Record<string, { kind: string; intoName?: string; intoCompanyId?: string; newName?: string; year: number }[]>
  activeYears?: Record<string, { from: number; to: number | null }>
}

export interface Card {
  kind: 'site' | 'company' | 'person'
  title: string
  subtitle: string
  /** Up to three names on each side of the tree drawing. */
  roots: string[]
  branches: string[]
  stats: { value: string; label: string }[]
  /** Path of the page this card belongs to. */
  path: string
}

export const SITE_TAGLINE = 'The family tree of Waterloo tech.'

export const siteCard = (): Card => ({ kind: 'site', title: 'Waterloo Roots', subtitle: SITE_TAGLINE, roots: [], branches: [], stats: [], path: '/' })

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

export function describe(snap: Snap, slug: string): Card {
  const s = slug.toLowerCase()
  const name = new Map(snap.companies.map((c) => [c.id, c.name]))
  const company = snap.companies.find((c) => c.id === s && c.type === 'company' && !c.placeholder)
  if (company) {
    const founders = snap.memberships.filter((m) => m.companyId === s && m.kind === 'founder').map((m) => snap.people.find((p) => p.id === m.personId)?.name).filter((n): n is string => !!n)
    const roots = snap.lineage.filter((l) => l.to === s).map((l) => name.get(l.from)).filter((n): n is string => !!n)
    const branches = snap.lineage.filter((l) => l.from === s).map((l) => name.get(l.to)).filter((n): n is string => !!n)
    const exit = snap.events?.[s]?.find((e) => e.kind === 'acquisition')
    const exitBy = exit ? (exit.intoName ?? name.get(exit.intoCompanyId ?? '') ?? '') : ''
    const parts = [
      founders.length ? `Founded by ${list(founders)}` : '',
      roots.length ? `Grew out of ${list(roots)}` : '',
      branches.length ? `Seeded ${list(branches)}` : '',
      exit ? `Acquired${exitBy ? ` by ${exitBy}` : ''} in ${exit.year}` : '',
    ].filter(Boolean)
    const people = new Set(snap.memberships.filter((m) => m.companyId === s).map((m) => m.personId)).size + (company.stats.unclaimed ?? 0)
    return {
      kind: 'company',
      title: company.name,
      subtitle: parts.join(' · ') || 'A Waterloo company on the family tree',
      roots: roots.slice(0, 3),
      branches: branches.slice(0, 3),
      stats: [
        { value: String(people), label: people === 1 ? 'person' : 'people' },
        { value: String(roots.length), label: roots.length === 1 ? 'root' : 'roots' },
        { value: String(branches.length), label: branches.length === 1 ? 'branch' : 'branches' },
      ],
      path: `/${s}`,
    }
  }
  const person = snap.people.find((p) => p.id === s)
  if (person) {
    const ms = snap.memberships.filter((m) => m.personId === s)
    const founded = ms.filter((m) => m.kind === 'founder').map((m) => name.get(m.companyId)).filter((n): n is string => !!n)
    const worked = ms.filter((m) => m.kind !== 'founder').map((m) => name.get(m.companyId)).filter((n): n is string => !!n)
    return {
      kind: 'person',
      title: person.name,
      subtitle: founded.length ? `Founded ${list(founded)}` : worked.length ? `Worked at ${list(worked)}` : (person.headline ?? 'On the Waterloo family tree'),
      roots: worked.slice(0, 3),
      branches: founded.slice(0, 3),
      stats: [
        { value: String(founded.length), label: 'founded' },
        { value: String(new Set(ms.map((m) => m.companyId)).size), label: 'companies' },
      ],
      path: `/${s}`,
    }
  }
  return siteCard()
}

function list(items: string[]) {
  const a = [...new Set(items)]
  return a.length <= 2 ? a.join(' and ') : `${a.slice(0, 2).join(', ')} and ${plural(a.length - 2, 'other')}`
}

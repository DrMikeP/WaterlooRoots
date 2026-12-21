// Mirrors functions/src/importer/buildGraph.ts (the public graph snapshot).
export interface GraphData {
  generatedAt: string
  people: GraphPerson[]
  companies: GraphCompany[]
  memberships: GraphMembership[]
  links: GraphLink[]
  spinouts: { from: string; to: string; via: string[] }[]
  otherRoles: { personId: string; companyId: string; kind: string; title: string }[]
  education: { personId: string; institutionId: string; degree?: string; startYear?: number; endYear?: number }[]
  /** Company family tree, derived server-side from confirmed roles (docs/ARCHITECTURE.md §3). */
  lineage: { from: string; to: string; via: string[]; direct: boolean }[]
  primaryParent: Record<string, string>
  /** `to: null` = still active */
  activeYears: Record<string, { from: number; to: number | null }>
  connectors: Record<string, { institutionId: string; people: string[] }[]>
  /** Confirmed acquisitions and renames by company id. */
  events: Record<string, GraphEvent[]>
  featured?: string
  /** Funds and angel networks that backed companies on the map (no amounts). */
  funds?: GraphFund[]
  investments?: { fundId: string; companyId: string; year?: number }[]
  fundRoles?: { fundId: string; personId: string; title?: string; startYear?: number; endYear?: number; current?: boolean }[]
  /** Moves between two organizations made by people who may not be named yet (unclaimed): drawn as lines, with no names or ids. `edu` = one end is a school. */
  anonThreads?: { from: string; to: string; count: number; edu?: true }[]
  /** True for the made-up sample data shown until real data is published. */
  sample?: boolean
}
export interface GraphFund {
  id: string
  name: string
  kind: 'fund' | 'angel-network' | 'program'
  foundedYear?: number
  city?: string
}
export interface GraphEvent {
  kind: 'acquisition' | 'rename' | 'merger'
  intoCompanyId?: string
  intoName?: string
  newName?: string
  year: number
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
  type: 'company' | 'institution'
  placeholder?: boolean
  isWaterlooArea?: boolean
  endYear?: number
  /** Peak headcount from a public source; sizes the logo before people claim their roles. */
  headcount?: number
  foundedYear?: number
  /** Official website and whether we hold a logo (served at /logo/<id>); both approved by an admin. */
  website?: string
  logo?: boolean
  /** Confirmed state of the company; bars make no claim when it is missing. */
  status?: 'operating' | 'acquired' | 'closed' | 'unknown'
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
  confirmed: boolean
}

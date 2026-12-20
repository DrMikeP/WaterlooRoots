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
  featured?: string
  /** True for the made-up sample data shown until real data is published. */
  sample?: boolean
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
  foundedYear?: number
  stats: { alumni: number; founderFactory: number }
}
export interface GraphMembership {
  personId: string
  companyId: string
  kind: 'founder' | 'employee'
  titles: string[]
  startYear?: number
  endYear?: number
  current: boolean
}
export interface GraphLink {
  source: string
  target: string
  kind: 'cofounder' | 'hire' | 'possible-cofounder' | 'possible-hire'
  companyId: string
  confirmed: boolean
}

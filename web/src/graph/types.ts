// Mirrors functions/src/importer/buildGraph.ts (the public graph snapshot).
export interface GraphData {
  generatedAt: string
  people: GraphPerson[]
  companies: GraphCompany[]
  memberships: GraphMembership[]
  links: GraphLink[]
  spinouts: { from: string; to: string; via: string[] }[]
  otherRoles: { personId: string; companyId: string; kind: string; title: string }[]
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

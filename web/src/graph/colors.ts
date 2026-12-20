import type { GraphData, GraphMembership } from './types'

// Colorblind-safe categorical palette (Okabe-Ito plus extras), assigned to bubble companies.
// Every hue is distinct (no two greens or blues), so arcs and bubbles stay tellable apart.
export const PALETTE = ['#0072B2', '#E69F00', '#009E73', '#CC79A7', '#56B4E9', '#D55E00', '#F0E442', '#7F3C8D', '#8C564B', '#E73F74', '#7F7F7F', '#1B1B1B']

/**
 * Colours companies so that two companies sharing a person never share a colour (a founder's
 * ring arcs must be distinguishable). Greedy colouring, most-connected first. Covers the
 * given bubble companies plus every company someone founded, so each founded company has an arc colour.
 */
export function assignColors(data: Pick<GraphData, 'memberships'>, bubbleIds: string[]): Map<string, string> {
  const peopleOf = new Map<string, Set<string>>()
  for (const m of data.memberships) peopleOf.set(m.companyId, (peopleOf.get(m.companyId) ?? new Set()).add(m.personId))
  const ids = [...new Set([...bubbleIds, ...data.memberships.filter((m) => m.kind === 'founder').map((m) => m.companyId)])]
  ids.sort((a, b) => peopleOf.get(b)!.size - peopleOf.get(a)!.size)
  const out = new Map<string, string>()
  for (const id of ids) {
    const used = new Set(ids.filter((o) => out.has(o) && [...peopleOf.get(id)!].some((p) => peopleOf.get(o)!.has(p))).map((o) => out.get(o)))
    out.set(id, PALETTE.find((c) => !used.has(c)) ?? PALETTE[out.size % PALETTE.length])
  }
  return out
}

/** The companies a person founded, oldest first: one ring arc each. */
export function foundedCompanies(memberships: GraphMembership[], personId: string): GraphMembership[] {
  return memberships.filter((m) => m.personId === personId && m.kind === 'founder').sort((a, b) => (a.startYear ?? 0) - (b.startYear ?? 0))
}

/** Every company a person worked at or founded, most recent first, with whether they founded it. */
export function companiesWorked(memberships: GraphMembership[], personId: string): { companyId: string; founded: boolean }[] {
  return memberships
    .filter((m) => m.personId === personId)
    .sort((a, b) => Number(b.current) - Number(a.current) || (b.startYear ?? 0) - (a.startYear ?? 0))
    .map((m) => ({ companyId: m.companyId, founded: m.kind === 'founder' }))
}

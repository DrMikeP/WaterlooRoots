import { forceCollide, forceLink, forceManyBody, forceSimulation, forceX, forceY, type SimulationNodeDatum } from 'd3-force'
import type { GraphData } from './types'

export interface LayoutNode extends SimulationNodeDatum {
  id: string
  kind: 'person' | 'anchor'
  x: number
  y: number
}

/** Companies drawn as bubbles: those with at least two people on the map. */
export function bubbleCompanies(g: GraphData): string[] {
  return g.companies.filter((c) => new Set(g.memberships.filter((m) => m.companyId === c.id).map((m) => m.personId)).size >= 2).map((c) => c.id)
}

/**
 * Force layout (docs/ARCHITECTURE.md §2.1): each company in a bubble gets an invisible anchor;
 * people are pulled to the anchors of every company they worked at (founders more strongly),
 * anchors repel each other, and people are pushed out of companies they weren't part of.
 */
export function computeLayout(g: GraphData): Map<string, LayoutNode> {
  const bubbles = new Set(bubbleCompanies(g))
  const people: LayoutNode[] = g.people.map((p, i) => ({ id: p.id, kind: 'person', x: Math.cos(i) * 200, y: Math.sin(i) * 200 }))
  const anchors: LayoutNode[] = [...bubbles].map((id, i) => ({ id: `@${id}`, kind: 'anchor', x: Math.cos(i * 2.4) * 300, y: Math.sin(i * 2.4) * 300 }))
  const nodes = [...people, ...anchors]
  const byId = new Map(nodes.map((n) => [n.id, n]))

  const memberLinks = g.memberships
    .filter((m) => bubbles.has(m.companyId))
    .map((m) => ({ source: m.personId, target: `@${m.companyId}`, strength: m.kind === 'founder' ? 0.9 : 0.35 }))
  const personLinks = g.links.map((l) => ({ source: l.source, target: l.target, strength: l.kind === 'cofounder' ? 0.6 : 0.05 }))

  const membersOf = new Map<string, Set<string>>()
  for (const m of g.memberships) membersOf.set(m.companyId, (membersOf.get(m.companyId) ?? new Set()).add(m.personId))

  // Push people out of bubbles they don't belong to.
  const outsider = (alpha: number) => {
    for (const a of anchors) {
      const members = membersOf.get(a.id.slice(1))!
      for (const p of people) {
        if (members.has(p.id)) continue
        const dx = p.x - a.x, dy = p.y - a.y
        const d = Math.hypot(dx, dy) || 1
        if (d < 110) {
          const k = ((110 - d) / d) * alpha * 0.5
          p.vx! += dx * k
          p.vy! += dy * k
        }
      }
    }
  }

  const sim = forceSimulation(nodes)
    .force('member', forceLink(memberLinks).id((n) => (n as LayoutNode).id).distance(55).strength((l) => (l as { strength: number }).strength))
    .force('person', forceLink(personLinks).id((n) => (n as LayoutNode).id).distance(90).strength((l) => (l as { strength: number }).strength))
    .force('charge', forceManyBody().strength((n) => ((n as LayoutNode).kind === 'anchor' ? -900 : -420)))
    .force('collide', forceCollide((n) => ((n as LayoutNode).kind === 'anchor' ? 10 : 52)))
    .force('x', forceX(0).strength(0.03))
    .force('y', forceY(0).strength(0.03))
    .force('outsider', outsider)
    .stop()
  for (let i = 0; i < 500; i++) sim.tick()
  return byId
}

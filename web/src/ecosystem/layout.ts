/**
 * The ecosystem picture (docs/PRODUCT_SPEC.md ecosystem page): funds along the top, companies in the
 * middle, support organizations along the bottom, left to right by founding year, with logo size on a
 * log scale of headcount. Threads are people who moved from one organization to the next.
 * Pure functions, so layout and threads are easy to test.
 */
import type { GraphData } from '../graph/types'

export type Layer = 'capital' | 'company' | 'support'
export interface Item {
  id: string
  layer: Layer
  name: string
  year: number
  /** True when the year is only "first seen on the map", not a confirmed founding year. */
  yearGuessed: boolean
  people: number
  size: number
  closed: boolean
  x: number
  y: number
}
export interface Thread {
  key: string
  from: string
  to: string
  people: { personId: string; year?: number }[]
  d: string
}

export const WIDTH = 1500
export const HEIGHT = 760
const PAD = 70
const CAPITAL_END = 0.2
const SUPPORT_START = 0.8
const BREAK_YEAR = 1995

/** Side of a logo in px: 26 + 16 * log2(headcount); one person is a small square. */
export const logoSize = (headcount: number) => (headcount <= 1 ? 16 : Math.round(26 + 16 * Math.log2(headcount)))

export function makeXScale(minYear: number, maxYear: number, width = WIDTH) {
  const lo = Math.min(minYear, BREAK_YEAR - 1)
  const hi = Math.max(maxYear, BREAK_YEAR + 1)
  const old = lo < BREAK_YEAR - 5 ? 0.2 : 0 // years before the break share a compressed fifth of the width
  return (year: number) => {
    const u = year < BREAK_YEAR ? old * ((year - lo) / (BREAK_YEAR - lo)) : old + (1 - old) * ((year - BREAK_YEAR) / (hi - BREAK_YEAR))
    return PAD + Math.max(0, Math.min(1, u)) * (width - 2 * PAD)
  }
}

interface Options {
  education: boolean
  thisYear?: number
}

export function buildEcosystem(data: GraphData, opts: Options) {
  const thisYear = opts.thisYear ?? new Date().getFullYear()
  const raw: Omit<Item, 'x' | 'y' | 'size'>[] = []
  const firstSeen = (id: string) => {
    const ys = [
      ...data.memberships.filter((m) => m.companyId === id && m.startYear).map((m) => m.startYear!),
      ...data.education.filter((e) => e.institutionId === id && e.startYear).map((e) => e.startYear!),
    ]
    return ys.length ? Math.min(...ys) : undefined
  }
  for (const c of data.companies) {
    if (c.placeholder) continue
    // Waterloo-connected companies only (the family-tree companies), plus support organizations.
    if (c.type === 'company' && !data.activeYears[c.id]) continue
    const people = new Set([...data.memberships.filter((m) => m.companyId === c.id).map((m) => m.personId), ...data.education.filter((e) => e.institutionId === c.id).map((e) => e.personId)]).size + (c.stats.unclaimed ?? 0)
    const known = c.foundedYear ?? data.activeYears[c.id]?.from
    const year = known ?? firstSeen(c.id) ?? thisYear
    const ending = c.endYear ?? data.activeYears[c.id]?.to ?? null
    raw.push({ id: c.id, layer: c.type === 'institution' ? 'support' : 'company', name: c.name, year, yearGuessed: !c.foundedYear && !data.activeYears[c.id], people, closed: ending !== null && ending < thisYear - 1 && !(data.events[c.id]?.length) })
  }
  for (const f of data.funds ?? []) {
    const backed = (data.investments ?? []).filter((i) => i.fundId === f.id)
    const years = backed.map((i) => i.year).filter((y): y is number => !!y)
    raw.push({ id: f.id, layer: 'capital', name: f.name, year: f.foundedYear ?? (years.length ? Math.min(...years) : thisYear), yearGuessed: !f.foundedYear, people: backed.length, closed: false })
  }

  const years = raw.map((r) => r.year)
  const x = makeXScale(years.length ? Math.min(...years) : 1990, Math.max(thisYear, ...(years.length ? years : [thisYear])))
  const bands: Record<Layer, [number, number]> = {
    capital: [24, CAPITAL_END * HEIGHT - 24],
    company: [CAPITAL_END * HEIGHT + 20, SUPPORT_START * HEIGHT - 20],
    support: [SUPPORT_START * HEIGHT + 24, HEIGHT - 44],
  }
  const items: Item[] = []
  for (const layer of ['capital', 'company', 'support'] as const) {
    const [top, bottom] = bands[layer]
    const mid = (top + bottom) / 2
    const placed: Item[] = []
    // Largest first, so the big ones keep the middle line and small ones tuck above and below ("beeswarm").
    for (const r of raw.filter((r) => r.layer === layer).sort((a, b) => b.people - a.people || a.year - b.year || a.id.localeCompare(b.id))) {
      const size = layer === 'capital' ? 30 : layer === 'support' ? Math.min(64, logoSize(r.people)) : logoSize(r.people)
      const px = x(r.year)
      // Try positions outward from the middle line; keep the roomiest one if none is clear.
      let y = mid
      let best = -Infinity
      for (let step = 0; step < 60; step++) {
        const off = Math.ceil(step / 2) * 10 * (step % 2 ? -1 : 1)
        const cy = mid + off
        if (cy - size / 2 < top || cy + size / 2 > bottom) continue
        const room = Math.min(Infinity, ...placed.map((p) => Math.hypot(p.x - px, p.y - cy) - (p.size + size) / 2 - 20))
        if (room >= 0) {
          y = cy
          break
        }
        if (room > best) {
          best = room
          y = cy
        }
      }
      const item: Item = { ...r, size, x: px, y }
      placed.push(item)
      items.push(item)
    }
  }
  return { items, threads: buildThreads(data, new Map(items.map((i) => [i.id, i])), opts.education), x, height: HEIGHT, width: WIDTH, bands }
}

const hash = (s: string) => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7)

/** Smooth cubic curve between two logos; threads between logos at similar heights bow up or down so they never run straight through logos between them. */
export function threadPath(a: { x: number; y: number }, b: { x: number; y: number }, key: string) {
  const dx = (b.x - a.x) / 2
  const flat = Math.abs(b.y - a.y) < 90
  const bow = flat ? (hash(key) % 2 ? 1 : -1) * Math.min(150, 30 + Math.abs(b.x - a.x) * 0.25) : 0
  return `M ${a.x.toFixed(1)} ${a.y.toFixed(1)} C ${(a.x + dx).toFixed(1)} ${(a.y + bow).toFixed(1)}, ${(b.x - dx).toFixed(1)} ${(b.y + bow).toFixed(1)}, ${b.x.toFixed(1)} ${b.y.toFixed(1)}`
}

/** One thread per ordered pair of organizations a person moved between in consecutive stops. */
export function buildThreads(data: GraphData, at: Map<string, { x: number; y: number }>, education: boolean): Thread[] {
  const stops = new Map<string, { id: string; year: number; end: number }[]>()
  const add = (personId: string, id: string, start: number | undefined, end: number | undefined) => {
    if (!at.has(id)) return
    stops.set(personId, [...(stops.get(personId) ?? []), { id, year: start ?? end ?? 0, end: end ?? start ?? 0 }])
  }
  for (const m of data.memberships) add(m.personId, m.companyId, m.startYear, m.current ? undefined : m.endYear)
  if (education) for (const e of data.education) add(e.personId, e.institutionId, e.startYear, e.endYear)
  const groups = new Map<string, Thread>()
  for (const [personId, list] of stops) {
    const sorted = [...list].sort((a, b) => a.year - b.year || a.end - b.end)
    for (let i = 0; i + 1 < sorted.length; i++) {
      const a = sorted[i], b = sorted[i + 1]
      if (a.id === b.id) continue
      const key = `${a.id}>${b.id}`
      const t = groups.get(key) ?? { key, from: a.id, to: b.id, people: [], d: threadPath(at.get(a.id)!, at.get(b.id)!, key) }
      if (!t.people.some((p) => p.personId === personId)) t.people.push({ personId, ...(b.year && { year: b.year }) })
      groups.set(key, t)
    }
  }
  return [...groups.values()].sort((x, y) => x.key.localeCompare(y.key))
}

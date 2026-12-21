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
  /** True when the name is printed under the logo (it then counts as part of the logo's footprint). */
  label: boolean
  closed: boolean
  /** Width of the grid cell for a year-unknown organization, so its label can be kept inside it. */
  cell?: number
  /** Lifespan bar: runs from the logo along the time axis to `end` (px). `open` = still operating (arrow); `capped` = ended by an acquisition (square cap). */
  life: { to: number | null; open: boolean; capped: boolean; end: number }
  /** An admin-approved logo is held for this organization (served at /logo/<id>). */
  logo?: boolean
  x: number
  y: number
}
export interface Thread {
  key: string
  from: string
  to: string
  people: { personId: string; year?: number }[]
  /** Others who made this move but haven't claimed a profile yet: counted and drawn, never named. */
  hidden: number
  d: string
}

/** Height of the name under a logo, and whether a logo of this size gets one (smaller ones show it on hover). */
const LABEL_H = 18
export const hasLabel = (layer: Layer, size: number) => (layer === 'company' ? size >= 40 : size >= 26)
const labelW = (name: string, cell?: number) => Math.min(cell ? cell - 2 : 144, Math.ceil(name.length * 6) + 8)
export interface Box { l: number; r: number; t: number; b: number }
/** The space a logo and its printed name take up. On phones names only show on hover, so only the logo counts. */
export function footprint(layer: Layer, name: string, size: number, x: number, y: number, vertical: boolean, cell?: number): Box {
  const lab = !vertical && hasLabel(layer, size)
  const w = lab ? Math.max(size, labelW(name, cell)) : size
  return { l: x - w / 2, r: x + w / 2, t: y - size / 2, b: y + size / 2 + (lab ? LABEL_H : 0) }
}
/** Empty space between two footprints (negative when they overlap). */
export const sep = (a: Box, b: Box) => Math.max(a.l - b.r, b.l - a.r, a.t - b.b, b.t - a.b)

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
  /** Phone layout: time runs top to bottom and the three layers are columns this wide. */
  vertical?: { width: number }
  /**
   * Semantic zoom, 0 (fully zoomed out: only the biggest organizations) to 1 (everything, six times wider).
   * Left out, every organization shows at the default width.
   */
  zoom?: number
  /** Width of the window the picture is shown in; the zoomed-out picture fits it exactly. */
  viewWidth?: number
}

/** Stage stretch for a zoom setting 0..1: 1x when zoomed out, up to 6x. */
export const zoomFactor = (z: number) => 1 + 5 * Math.pow(Math.max(0, Math.min(1, z)), 1.6)

/**
 * Which companies show: score = log(size), but a company also inherits its parent's score minus a
 * "family gap" (0.5 + (1 - pull) * 4 log units per generation), so spin-offs of companies already on
 * screen come in before unrelated small ones.
 */
export function companyScores(items: { id: string; year: number; people: number }[], parentOf: Record<string, string>, pull = 0.6) {
  const gap = 0.5 + (1 - pull) * 4
  const scores = new Map<string, number>()
  const has = new Set(items.map((i) => i.id))
  for (const it of [...items].sort((a, b) => a.year - b.year || a.id.localeCompare(b.id))) {
    const own = Math.log(Math.max(1, it.people))
    const p = parentOf[it.id]
    const inherited = p && p !== it.id && has.has(p) && scores.has(p) ? scores.get(p)! - gap : -Infinity
    scores.set(it.id, Math.max(own, inherited))
  }
  return scores
}

/** Length of the phone timeline, in px. */
export const VERTICAL_LENGTH = 2400

export function buildEcosystem(data: GraphData, opts: Options) {
  const thisYear = opts.thisYear ?? new Date().getFullYear()
  const raw: Omit<Item, 'x' | 'y' | 'size' | 'life' | 'label'>[] = []
  const lives = new Map<string, Omit<Item['life'], 'end'>>()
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
    if (c.type === 'company' && !data.activeYears[c.id] && !c.foundedYear && !c.isWaterlooArea) continue
    const named = new Set([...data.memberships.filter((m) => m.companyId === c.id).map((m) => m.personId), ...data.education.filter((e) => e.institutionId === c.id).map((e) => e.personId)]).size + (c.stats.unclaimed ?? 0)
    const people = Math.max(named, c.headcount ?? 0)
    const known = c.foundedYear ?? data.activeYears[c.id]?.from
    const year = known ?? firstSeen(c.id) ?? thisYear
    const ending = c.endYear ?? data.activeYears[c.id]?.to ?? null
    const acq = (data.events[c.id] ?? []).find((e) => e.kind === 'acquisition')
    const stillOpen = c.type === 'institution' || ending === null || ending >= thisYear - 1
    lives.set(c.id, acq ? { to: acq.year, open: false, capped: true } : stillOpen ? { to: null, open: true, capped: false } : { to: ending, open: false, capped: false })
    raw.push({ id: c.id, layer: c.type === 'institution' ? 'support' : 'company', name: c.name, year, yearGuessed: !c.foundedYear && !data.activeYears[c.id], people, ...(c.logo && { logo: true }), closed: ending !== null && ending < thisYear - 1 && !(data.events[c.id]?.length) })
  }
  for (const f of data.funds ?? []) {
    const backed = (data.investments ?? []).filter((i) => i.fundId === f.id)
    const years = backed.map((i) => i.year).filter((y): y is number => !!y)
    lives.set(f.id, { to: null, open: true, capped: false })
    raw.push({ id: f.id, layer: 'capital', name: f.name, year: f.foundedYear ?? (years.length ? Math.min(...years) : thisYear), yearGuessed: !f.foundedYear, people: backed.length, closed: false })
  }

  const vertical = !!opts.vertical
  const zooming = opts.zoom !== undefined
  const factor = zooming ? zoomFactor(opts.zoom!) : 1
  const along = Math.round(vertical ? (zooming ? 1400 * factor : VERTICAL_LENGTH) : zooming ? Math.max(900, opts.viewWidth ?? WIDTH) * factor : WIDTH)
  const total = { companies: raw.filter((r) => r.layer === 'company').length, funds: raw.filter((r) => r.layer === 'capital').length }
  // Zoomed out, keep only the biggest organizations; the budget grows with the width so density stays about the same.
  const years = raw.map((r) => r.year) // the time axis is set by everything, so it doesn't shift as zoom hides organizations
  const hiddenUnder = new Map<string, number>()
  if (zooming) {
    const budget = Math.max(6, Math.round((vertical ? 10 : 14) * (along / 1000)))
    const cos = raw.filter((r) => r.layer === 'company')
    const scores = companyScores(cos, data.primaryParent ?? {})
    const keep = new Set([
      ...cos.sort((a, b) => scores.get(b.id)! - scores.get(a.id)! || b.people - a.people || a.id.localeCompare(b.id)).slice(0, budget).map((r) => r.id),
      ...raw.filter((r) => r.layer === 'capital').sort((a, b) => b.people - a.people || a.id.localeCompare(b.id)).slice(0, Math.max(4, Math.round(budget * 0.18))).map((r) => r.id),
      ...raw.filter((r) => r.layer === 'support').map((r) => r.id),
    ])
    for (const r of cos) {
      if (keep.has(r.id)) continue
      let p = data.primaryParent?.[r.id]
      for (let g = 0; p && !keep.has(p) && g < 12; g++) p = data.primaryParent?.[p]
      if (p && keep.has(p)) hiddenUnder.set(p, (hiddenUnder.get(p) ?? 0) + 1)
    }
    raw.splice(0, raw.length, ...raw.filter((r) => keep.has(r.id)))
  }
  const cross = vertical ? opts.vertical!.width : HEIGHT
  const k = vertical ? 0.62 : 1 // logo scale
  const gap = vertical ? 5 : 8
  const step = vertical ? 4 : 5
  // Organizations whose year nobody has found yet would all pile up at "today"; they get their own gutter at the far end instead.
  const unknown = Math.max(0, ...(['capital', 'company', 'support'] as const).map((l) => raw.filter((r) => r.layer === l && r.yearGuessed).length))
  const cell = vertical ? 32 : 56
  const bandSpan = (vertical ? opts.vertical!.width : HEIGHT) * 0.6 - 40
  const gutterCols = unknown ? Math.max(1, Math.ceil(unknown / Math.max(1, Math.floor(bandSpan / cell)))) : 0
  const gutterW = unknown ? Math.min(Math.round(0.4 * along), gutterCols * cell + 24) : 0
  const gutterStart = along - gutterW
  const x = makeXScale(years.length ? Math.min(...years) : 1990, Math.max(thisYear, ...(years.length ? years : [thisYear])), along - gutterW)
  // Bands run across the picture: rows on a laptop, columns on a phone.
  const bands: Record<Layer, [number, number]> = vertical
    ? { capital: [3, CAPITAL_END * cross - 3], company: [CAPITAL_END * cross + 3, SUPPORT_START * cross - 3], support: [SUPPORT_START * cross + 3, cross - 3] }
    : { capital: [24, CAPITAL_END * cross - 24], company: [CAPITAL_END * cross + 20, SUPPORT_START * cross - 20], support: [SUPPORT_START * cross + 24, cross - 44] }
  const items: Item[] = []
  const minSize = vertical ? 10 : 12
  for (const layer of ['capital', 'company', 'support'] as const) {
    const [top, bottom] = bands[layer]
    const mid = (top + bottom) / 2
    // Largest first, so the big ones keep the middle line and small ones tuck above and below ("beeswarm").
    const list = raw.filter((r) => r.layer === layer).sort((a, b) => b.people - a.people || a.year - b.year || a.id.localeCompare(b.id))
    const baseSize = (r: (typeof list)[number]) => (layer === 'capital' ? 30 : layer === 'support' ? Math.min(64, logoSize(r.people)) : Math.min(110, logoSize(r.people))) * k
    // Place every logo for a given shrink factor; `ok` is false if any had to overlap another.
    const attempt = (shrink: number) => {
      const placed: Item[] = []
      let ok = true
      const guessed = gutterW ? list.filter((r) => r.yearGuessed) : []
      const rows = Math.max(1, Math.ceil(guessed.length / Math.max(1, gutterCols)))
      for (const r of list) {
        const size = Math.max(minSize, Math.round(baseSize(r) * shrink))
        if (gutterW && r.yearGuessed) {
          // Year unknown: a regular grid in the gutter, each logo as big as its cell allows.
          const i = guessed.indexOf(r)
          const cols = Math.max(1, gutterCols)
          const cellX = (gutterW - 24) / cols
          const cellY = (bottom - top) / rows
          const gs = Math.max(minSize, Math.min(size * 2, 96, Math.floor(Math.min(cellX, cellY) - gap)))
          const gx = gutterStart + 12 + ((i % cols) + 0.5) * cellX
          const gy = top + (Math.floor(i / cols) + 0.5) * cellY
          const lfg = lives.get(r.id) ?? { to: null, open: true, capped: false }
          placed.push({ ...r, size: gs, label: !vertical && hasLabel(layer, gs), cell: Math.floor(cellX), life: { ...lfg, end: along - (vertical ? 16 : 40) }, x: vertical ? gy : gx, y: vertical ? gx : gy })
          continue
        }
        const px = x(r.year)
        // Try positions outward from the middle line; keep the roomiest one if none is clear.
        let y = mid
        let best = -Infinity
        let found = false
        for (let n = 0; n < 160; n++) {
          const off = Math.ceil(n / 2) * step * (n % 2 ? -1 : 1)
          const cy = mid + off
          const sx = vertical ? cy : px
          const sy = vertical ? px : cy
          const me = footprint(layer, r.name, size, sx, sy, vertical)
          if (vertical ? cy - size / 2 < top || cy + size / 2 > bottom : me.t < top || me.b > bottom) continue
          let room = Infinity
          for (const p of placed) room = Math.min(room, sep(footprint(p.layer, p.name, p.size, p.x, p.y, vertical, p.cell), me) - gap)
          if (room >= 0) {
            y = cy
            found = true
            break
          }
          if (room > best) {
            best = room
            y = cy
          }
        }
        if (!found) ok = false
        const lf = lives.get(r.id) ?? { to: null, open: true, capped: false }
        const end = lf.open || lf.to === null ? along - (vertical ? 16 : 40) : Math.max(px, x(lf.to))
        placed.push({ ...r, size, label: !vertical && hasLabel(layer, size), life: { ...lf, end }, x: vertical ? y : px, y: vertical ? px : y })
      }
      return { placed, ok }
    }
    // No overlapping logos at any zoom: shrink them all just enough to fit the window (never below a tappable minimum).
    let result = attempt(1)
    if (!result.ok) {
      let lo = 0.05, hi = 1
      let fit = attempt(lo)
      for (let i = 0; i < 9; i++) {
        const mid2 = (lo + hi) / 2
        const t = attempt(mid2)
        if (t.ok) {
          lo = mid2
          fit = t
        } else hi = mid2
      }
      result = fit
    }
    // Then let logos use the space they have: each grows (bigger ones faster) until it touches a neighbour, the band edge or its cap.
    const placed = result.placed
    if (result.ok) {
      const start = new Map(placed.map((p) => [p, p.size]))
      const cap = (p: Item) => Math.min((bottom - top) * 0.42, Math.max(48, start.get(p)! * 4))
      for (let round = 0; round < 80; round++) {
        let grew = false
        for (const p of placed) {
          const ns = p.size + Math.max(1, Math.round(start.get(p)! / 16))
          if (ns > cap(p)) continue
          const me = footprint(layer, p.name, ns, p.x, p.y, vertical, p.cell)
          if (vertical ? me.l < top || me.r > bottom : me.t < top || me.b > bottom) continue
          if (placed.some((q) => q !== p && sep(footprint(q.layer, q.name, q.size, q.x, q.y, vertical, q.cell), me) < gap)) continue
          p.size = ns
          p.label = !vertical && hasLabel(layer, ns)
          grew = true
        }
        if (!grew) break
      }
    }
    items.push(...placed)
  }
  // Keyboard (tab) order follows the picture: capital, companies, community, each oldest first.
  const order = { capital: 0, company: 1, support: 2 }
  items.sort((a, b) => order[a.layer] - order[b.layer] || a.year - b.year || a.name.localeCompare(b.name))
  return { items, threads: buildThreads(data, new Map(items.map((i) => [i.id, i])), opts.education, vertical), x, vertical, height: vertical ? along : HEIGHT, width: vertical ? cross : along, bands, hiddenUnder, total, factor, gutter: gutterW ? { start: gutterStart, width: gutterW } : null }
}

const hash = (s: string) => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7)

/** Smooth cubic curve between two logos; threads between logos at similar heights bow up or down so they never run straight through logos between them. */
export function threadPath(a: { x: number; y: number }, b: { x: number; y: number }, key: string, vertical = false) {
  if (vertical) {
    const dy = (b.y - a.y) / 2
    const bow = Math.abs(b.x - a.x) < 30 ? (hash(key) % 2 ? 1 : -1) * Math.min(40, 14 + Math.abs(b.y - a.y) * 0.1) : 0
    return `M ${a.x.toFixed(1)} ${a.y.toFixed(1)} C ${(a.x + bow).toFixed(1)} ${(a.y + dy).toFixed(1)}, ${(b.x + bow).toFixed(1)} ${(b.y - dy).toFixed(1)}, ${b.x.toFixed(1)} ${b.y.toFixed(1)}`
  }
  const dx = (b.x - a.x) / 2
  const flat = Math.abs(b.y - a.y) < 90
  const bow = flat ? (hash(key) % 2 ? 1 : -1) * Math.min(150, 30 + Math.abs(b.x - a.x) * 0.25) : 0
  return `M ${a.x.toFixed(1)} ${a.y.toFixed(1)} C ${(a.x + dx).toFixed(1)} ${(a.y + bow).toFixed(1)}, ${(b.x - dx).toFixed(1)} ${(b.y + bow).toFixed(1)}, ${b.x.toFixed(1)} ${b.y.toFixed(1)}`
}

/** One thread per ordered pair of organizations a person moved between in consecutive stops. */
export function buildThreads(data: GraphData, at: Map<string, { x: number; y: number }>, education: boolean, vertical = false): Thread[] {
  const stops = new Map<string, { id: string; year: number; end: number }[]>()
  const add = (personId: string, id: string, start: number | undefined, end: number | undefined) => {
    if (!at.has(id)) return
    stops.set(personId, [...(stops.get(personId) ?? []), { id, year: start ?? end ?? 0, end: end ?? start ?? 0 }])
  }
  for (const m of data.memberships) add(m.personId, m.companyId, m.startYear, m.current ? undefined : m.endYear)
  for (const f of data.fundRoles ?? []) add(f.personId, f.fundId, f.startYear, f.current ? undefined : f.endYear)
  if (education) for (const e of data.education) add(e.personId, e.institutionId, e.startYear, e.endYear)
  const groups = new Map<string, Thread>()
  for (const [personId, list] of stops) {
    const sorted = [...list].sort((a, b) => a.year - b.year || a.end - b.end)
    for (let i = 0; i + 1 < sorted.length; i++) {
      const a = sorted[i], b = sorted[i + 1]
      if (a.id === b.id) continue
      const key = `${a.id}>${b.id}`
      const t = groups.get(key) ?? { key, from: a.id, to: b.id, people: [], hidden: 0, d: threadPath(at.get(a.id)!, at.get(b.id)!, key, vertical) }
      if (!t.people.some((p) => p.personId === personId)) t.people.push({ personId, ...(b.year && { year: b.year }) })
      groups.set(key, t)
    }
  }
  // Moves by people who haven't claimed a profile still draw a line, so they can find it and add themselves.
  for (const a of data.anonThreads ?? []) {
    if (a.edu && !education) continue
    if (!at.has(a.from) || !at.has(a.to)) continue
    const key = `${a.from}>${a.to}`
    const t = groups.get(key) ?? { key, from: a.from, to: a.to, people: [], hidden: 0, d: threadPath(at.get(a.from)!, at.get(a.to)!, key, vertical) }
    t.hidden += a.count
    groups.set(key, t)
  }
  return [...groups.values()].sort((x, y) => x.key.localeCompare(y.key))
}

/**
 * The ecosystem picture: one lane per organization. The logo sits at its founding year, the name beside
 * it, and the lane itself is the lifespan bar. Companies, then community organizations (and funds, when
 * there are any), left to right by year; organizations with no known year wait on a shelf below the axis.
 * Threads are people who moved from one organization to the next, drawn at the year of the move.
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
  /** Side of the logo in px. */
  size: number
  /** True when the name is printed beside the logo; `labelRoom` is the width it may take. Otherwise the name shows on hover. */
  label: boolean
  labelRoom: number
  /** Only for a known end year; never guessed. */
  closed: boolean
  /** Waiting on the shelf under the axis because nobody has found its founding year yet. */
  shelf?: boolean
  lane: number
  /** Lifespan bar: runs from the logo along the time axis to `end` (px). `open` = confirmed still operating (arrow); `capped` = ended (square cap); `unknown` = no claim, the bar fades out. */
  life: { to: number | null; open: boolean; capped: boolean; unknown: boolean; end: number }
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
  /** Year of the move, when known. */
  year?: number
  d: string
}

export const WIDTH = 1500
export const HEIGHT = 760
const PAD = 70
const BREAK_YEAR = 1995
const TOP = 56
const AXIS = 30

/** Side of a logo in px on a log scale of headcount (kept for the family tree and tests); one person is a small square. */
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
  /** Stretch of the time axis, 0 (the whole timeline fits the window) to 1 (six times wider). */
  zoom?: number
  /** Size of the window the picture is shown in; the unzoomed picture fits it exactly. */
  viewWidth?: number
  viewHeight?: number
}

/** Stage stretch for a zoom setting 0..1: 1x when fitted, up to 6x. */
export const zoomFactor = (z: number) => 1 + 5 * Math.pow(Math.max(0, Math.min(1, z)), 1.6)

const LABEL_GAP = 6
const MIN_LANE = 10
const MAX_LANE = 64
const charW = 6.6

export function buildEcosystem(data: GraphData, opts: Options) {
  const thisYear = opts.thisYear ?? new Date().getFullYear()
  interface Raw { id: string; layer: Layer; name: string; year: number; yearGuessed: boolean; people: number; logo?: boolean; closed: boolean; life: { to: number | null; open: boolean; capped: boolean; unknown: boolean }; parent?: string }
  const raw: Raw[] = []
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
    const acq = (data.events[c.id] ?? []).find((e) => e.kind === 'acquisition')
    // The end of a bar is only ever a known end year or an acquisition, never guessed from when people worked there.
    const ending = c.endYear ?? null
    const operating = c.type === 'institution' || c.status === 'operating' || (c.status === undefined && !acq && ending === null && (c.headcount ?? 0) > 0)
    const life = acq ? { to: acq.year, open: false, capped: true, unknown: false } : ending !== null || c.status === 'closed' ? { to: ending, open: false, capped: ending !== null, unknown: ending === null } : operating ? { to: null, open: true, capped: false, unknown: false } : { to: null, open: false, capped: false, unknown: true }
    raw.push({ id: c.id, layer: c.type === 'institution' ? 'support' : 'company', name: c.name, year, yearGuessed: !c.foundedYear && !data.activeYears[c.id], people, ...(c.logo && { logo: true }), closed: ending !== null && ending < thisYear - 1 && !acq, life, ...(data.primaryParent[c.id] && data.primaryParent[c.id] !== c.id && { parent: data.primaryParent[c.id] }) })
  }
  for (const f of data.funds ?? []) {
    const backed = (data.investments ?? []).filter((i) => i.fundId === f.id)
    const years = backed.map((i) => i.year).filter((y): y is number => !!y)
    raw.push({ id: f.id, layer: 'capital', name: f.name, year: f.foundedYear ?? (years.length ? Math.min(...years) : thisYear), yearGuessed: !f.foundedYear, people: backed.length, closed: false, life: { to: null, open: true, capped: false, unknown: false } })
  }

  const W = Math.max(320, Math.round(opts.viewWidth ?? WIDTH))
  const factor = opts.zoom === undefined ? 1 : zoomFactor(opts.zoom)
  const width = Math.round(W * factor)
  const dated = raw.filter((r) => !r.yearGuessed)
  const undated = raw.filter((r) => r.yearGuessed).sort((a, b) => b.people - a.people || a.name.localeCompare(b.name))
  const years = dated.map((r) => r.year)
  const x = makeXScale(years.length ? Math.min(...years) : 1990, Math.max(thisYear, ...years), width)
  const nowX = x(thisYear)

  // The shelf: a slim grid of small squares under the axis.
  const SHELF_CELL = 30
  const shelfCols = Math.max(1, Math.floor((W - 48) / SHELF_CELL))
  const shelfRows = undated.length ? Math.ceil(undated.length / shelfCols) : 0
  const shelfH = undated.length ? 34 + shelfRows * SHELF_CELL : 0

  // Lanes, in family order: a company is followed by its spin-offs, so threads between relatives stay short.
  const byId = new Map(dated.map((r) => [r.id, r]))
  const kids = new Map<string, Raw[]>()
  for (const r of dated) if (r.parent && byId.has(r.parent)) kids.set(r.parent, [...(kids.get(r.parent) ?? []), r])
  const seen = new Set<string>()
  const ordered: Raw[] = []
  const visit = (r: Raw) => {
    if (seen.has(r.id)) return
    seen.add(r.id)
    ordered.push(r)
    for (const k of (kids.get(r.id) ?? []).sort((a, b) => a.year - b.year || a.name.localeCompare(b.name))) visit(k)
  }
  const sections = (['capital', 'company', 'support'] as const).map((layer) => {
    const list = dated.filter((r) => r.layer === layer).sort((a, b) => a.year - b.year || b.people - a.people || a.name.localeCompare(b.name))
    ordered.length = 0
    for (const r of list.filter((r) => !r.parent || !byId.has(r.parent) || byId.get(r.parent)!.layer !== layer)) visit(r)
    for (const r of list) visit(r)
    return { layer, list: [...ordered] }
  }).filter((s) => s.list.length > 0)

  // Lane height first (it sets logo sizes), from the number of lanes each section will need at the narrowest.
  const sideFor = (r: Raw, laneH: number) => {
    const k = r.people > 0 ? Math.min(1, Math.log10(r.people) / 4.4) : 0.4
    const base = r.layer === 'company' ? laneH * 0.9 : laneH * 0.8
    return Math.round(Math.max(8, Math.min(56, base * (0.6 + 0.4 * k))))
  }
  const pack = (list: Raw[], laneH: number) => {
    const lanes: [number, number][][] = []
    const lane = new Map<string, number>()
    const geom = new Map<string, { x: number; size: number; end: number }>()
    for (const r of list) {
      const size = sideFor(r, laneH)
      const px = x(r.year)
      const lifeEnd = r.life.open ? nowX : r.life.capped && r.life.to ? Math.max(px, x(r.life.to)) : r.life.unknown ? px + Math.max(60, (nowX - px) * 0.35) : nowX
      const tw = Math.min(90, r.name.length * charW)
      const left = px - size / 2
      const right = Math.max(lifeEnd, px + size / 2 + LABEL_GAP + tw)
      let li = r.parent && lane.has(r.parent) ? lane.get(r.parent)! + 1 : 0
      for (; ; li++) {
        if (!lanes[li]) { lanes[li] = []; break }
        if (lanes[li].every(([a, b]) => left > b + LABEL_GAP || right < a - LABEL_GAP)) break
      }
      lanes[li].push([left, right])
      lane.set(r.id, li)
      geom.set(r.id, { x: px, size, end: lifeEnd })
    }
    return { count: lanes.length, lane, geom }
  }
  const SEC_HEAD = 22
  const trial = sections.map((s) => pack(s.list, MAX_LANE))
  const totalLanes = trial.reduce((n, p) => n + p.count, 0)
  const H = Math.max(360, Math.round(opts.viewHeight ?? HEIGHT))
  const avail = H - TOP - AXIS - shelfH - SEC_HEAD * sections.length
  const laneH = Math.max(MIN_LANE, Math.min(MAX_LANE, Math.floor(avail / Math.max(1, totalLanes))))
  const items: Item[] = []
  const bands: Partial<Record<Layer, [number, number]>> = {}
  let cursor = TOP
  for (const s of sections) {
    const p = pack(s.list, laneH)
    cursor += SEC_HEAD
    const top = cursor
    bands[s.layer] = [top - SEC_HEAD, top + p.count * laneH]
    const byLane = new Map<number, Item[]>()
    for (const r of s.list) {
      const g = p.geom.get(r.id)!
      const li = p.lane.get(r.id)!
      const it: Item = { id: r.id, layer: r.layer, name: r.name, year: r.year, yearGuessed: false, people: r.people, size: g.size, label: false, labelRoom: 0, closed: r.closed, lane: li, life: { ...r.life, end: g.end }, ...(r.logo && { logo: true }), x: g.x, y: top + li * laneH + laneH / 2 }
      byLane.set(li, [...(byLane.get(li) ?? []), it])
      items.push(it)
    }
    // A name is printed only when it fits before the next logo in its lane; shorter ones are cut and the full name shows on hover.
    for (const row of byLane.values()) {
      row.sort((a, b) => a.x - b.x)
      row.forEach((it, i) => {
        const next = row[i + 1]
        const room = (next ? next.x - next.size / 2 - LABEL_GAP : width - 8) - (it.x + it.size / 2 + LABEL_GAP)
        it.labelRoom = Math.max(0, Math.floor(room))
        it.label = laneH >= 14 && room > Math.min(it.name.length * charW, 70)
      })
    }
    cursor = top + p.count * laneH + 8
  }
  const axisY = cursor
  const shelfTop = axisY + AXIS
  undated.forEach((r, i) => {
    items.push({ id: r.id, layer: r.layer, name: r.name, year: r.year, yearGuessed: true, people: r.people, size: 20, label: false, labelRoom: 0, closed: false, shelf: true, lane: -1, life: { to: null, open: false, capped: false, unknown: false, end: 0 }, ...(r.logo && { logo: true }), x: 24 + (i % shelfCols) * SHELF_CELL + 10, y: shelfTop + 30 + Math.floor(i / shelfCols) * SHELF_CELL + 10 })
  })
  const height = Math.max(H, shelfTop + shelfH)
  // Keyboard (tab) order follows the picture: capital, companies, community, each oldest first; the shelf last.
  const order = { capital: 0, company: 1, support: 2 }
  items.sort((a, b) => Number(!!a.shelf) - Number(!!b.shelf) || order[a.layer] - order[b.layer] || a.year - b.year || a.name.localeCompare(b.name))
  const total = { companies: raw.filter((r) => r.layer === 'company').length, funds: raw.filter((r) => r.layer === 'capital').length }
  return { items, threads: buildThreads(data, new Map(items.map((i) => [i.id, i])), opts.education, x), x, width, height, bands, axisY, shelf: undated.length ? { top: shelfTop, count: undated.length } : null, total, factor, laneH }
}

/** One thread per ordered pair of organizations a person moved between in consecutive stops. */
type At = Pick<Item, 'x' | 'y' | 'size' | 'life' | 'shelf'>
/** Curve from one lane to the other, leaving the first at the year of the move and joining the second where it was. */
function lanePath(a: At, b: At, year: number | undefined, x: (y: number) => number) {
  const xm = year ? x(year) : b.x
  const sx = a.x < xm ? Math.max(a.x + a.size / 2, Math.min(xm - 14, a.life.end || xm)) : a.x + a.size / 2
  const ex = b.x < xm ? Math.max(b.x + b.size / 2, Math.min(xm, b.life.end || xm)) : b.x - b.size / 2
  const mid = (sx + ex) / 2
  return `M ${sx.toFixed(1)} ${a.y.toFixed(1)} C ${mid.toFixed(1)} ${a.y.toFixed(1)}, ${mid.toFixed(1)} ${b.y.toFixed(1)}, ${ex.toFixed(1)} ${b.y.toFixed(1)}`
}

export function buildThreads(data: GraphData, at: Map<string, At>, education: boolean, x: (y: number) => number): Thread[] {
  const stops = new Map<string, { id: string; year: number; end: number }[]>()
  const add = (personId: string, id: string, start: number | undefined, end: number | undefined) => {
    if (!at.has(id) || at.get(id)!.shelf) return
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
      const t = groups.get(key) ?? { key, from: a.id, to: b.id, people: [], hidden: 0, d: '' }
      if (!t.people.some((p) => p.personId === personId)) t.people.push({ personId, ...(b.year && { year: b.year }) })
      groups.set(key, t)
    }
  }
  // Moves by people who haven't claimed a profile still draw a line, so they can find it and add themselves.
  for (const a of data.anonThreads ?? []) {
    if (a.edu && !education) continue
    if (!at.has(a.from) || !at.has(a.to) || at.get(a.from)!.shelf || at.get(a.to)!.shelf) continue
    const key = `${a.from}>${a.to}`
    const t = groups.get(key) ?? { key, from: a.from, to: a.to, people: [], hidden: 0, d: '' }
    t.hidden += a.count
    groups.set(key, t)
  }
  for (const th of groups.values()) {
    const ys = th.people.map((p) => p.year).filter((y): y is number => !!y)
    if (ys.length) th.year = Math.min(...ys)
    th.d = lanePath(at.get(th.from)!, at.get(th.to)!, th.year, x)
  }
  return [...groups.values()].sort((p, q) => p.key.localeCompare(q.key))
}

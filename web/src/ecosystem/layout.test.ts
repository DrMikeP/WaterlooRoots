import { describe, expect, it } from 'vitest'
import sample from '../../public/sample-graph.json'
import type { GraphData } from '../graph/types'
import { stressGraph } from '../lib/stress'
import { buildEcosystem, logoSize, makeXScale, transposeEco, zoomFactor } from './layout'

const data = sample as unknown as GraphData
/** A synthetic graph of about a hundred organizations: companies with spin-offs, schools, closures and acquisitions. */
const seedData = ((): GraphData => {
  const g = stressGraph(45)
  // No funds, and a few organizations nobody has dated yet (they wait on the shelf).
  const undated = new Set(g.companies.slice(-6).map((c) => c.id))
  return {
    ...g,
    funds: [],
    investments: [],
    companies: g.companies.map((c) => (undated.has(c.id) ? { ...c, foundedYear: undefined, endYear: undefined, isWaterlooArea: true } : c)),
    activeYears: Object.fromEntries(Object.entries(g.activeYears).filter(([id]) => !undated.has(id))),
    events: Object.fromEntries(Object.entries(g.events).filter(([id]) => !undated.has(id))),
    primaryParent: Object.fromEntries(Object.entries(g.primaryParent).filter(([id, p]) => !undated.has(id) && !undated.has(p))),
  }
})()

describe('ecosystem layout', () => {
  it('sizes logos on a log scale, with one person as a small square', () => {
    expect(logoSize(1)).toBe(16)
    expect(logoSize(2)).toBe(42)
    expect(logoSize(64)).toBe(26 + 16 * 6)
    expect(logoSize(1000) / logoSize(10)).toBeLessThan(2.5)
  })
  it('places older organizations further left, with the years before 1995 compressed', () => {
    const x = makeXScale(1957, 2026)
    expect(x(1960)).toBeLessThan(x(1990))
    expect(x(1990)).toBeLessThan(x(2000))
    expect(x(1995) - x(1957)).toBeLessThan((x(2026) - x(1995)) * 0.4)
  })
  it('stacks funds above companies above community organizations, each in its own band', () => {
    const e = buildEcosystem(data, { education: true, thisYear: 2026 })
    const by = (l: string) => e.items.filter((i) => i.layer === l && !i.shelf)
    expect(e.bands.capital![1]).toBeLessThanOrEqual(e.bands.company![0] + 1)
    expect(e.bands.company![1]).toBeLessThanOrEqual(e.bands.support![0] + 1)
    expect(Math.max(...by('capital').map((i) => i.y))).toBeLessThan(Math.min(...by('company').map((i) => i.y)))
    expect(Math.max(...by('company').map((i) => i.y))).toBeLessThan(Math.min(...by('support').map((i) => i.y)))
  })
  it('leaves out the capital band when there are no funds', () => {
    const e = buildEcosystem(seedData, { education: true, thisYear: 2026 })
    expect(seedData.funds?.length ?? 0).toBe(0)
    expect(e.bands.capital).toBeUndefined()
  })
  it('builds threads between consecutive stops and adds school threads only when asked', () => {
    const withEdu = buildEcosystem(data, { education: true, thisYear: 2026 }).threads
    const without = buildEcosystem(data, { education: false, thisYear: 2026 }).threads
    expect(withEdu.length).toBeGreaterThan(without.length)
    expect(without.every((t) => t.from !== t.to && t.people.length > 0)).toBe(true)
    const inst = new Set(data.companies.filter((c) => c.type === 'institution').map((c) => c.id))
    expect(without.some((t) => inst.has(t.from))).toBe(false)
    expect(withEdu.some((t) => inst.has(t.from))).toBe(true)
  })
  it('draws each thread leaving its first lane and ending on its second', () => {
    const e = buildEcosystem(data, { education: true, thisYear: 2026 })
    const at = new Map(e.items.map((i) => [i.id, i]))
    for (const th of e.threads) {
      const nums = th.d.match(/-?\d+(\.\d+)?/g)!.map(Number)
      expect(nums[1]).toBeCloseTo(at.get(th.from)!.y, 0)
      expect(nums.at(-1)).toBeCloseTo(at.get(th.to)!.y, 0)
    }
  })
  it('draws a line for moves by people who are not named, counted but never named', () => {
    const [a, b, c] = data.companies.filter((x) => x.type === 'company').map((x) => x.id)
    const withAnon = { ...data, anonThreads: [{ from: a, to: b, count: 2 }, { from: b, to: c, count: 1, edu: true as const }, { from: a, to: 'not-on-the-map', count: 1 }] }
    const plain = buildEcosystem(data, { education: true, thisYear: 2026 }).threads
    const th = buildEcosystem(withAnon, { education: true, thisYear: 2026 }).threads
    const line = th.find((x) => x.key === `${a}>${b}`)!
    expect(line.hidden).toBeGreaterThanOrEqual(2)
    expect(th.some((x) => x.to === 'not-on-the-map')).toBe(false)
    expect(th.length).toBeGreaterThanOrEqual(plain.length)
    // School moves only draw when schools are switched on.
    expect(buildEcosystem(withAnon, { education: false, thisYear: 2026 }).threads.find((x) => x.key === `${b}>${c}`)?.hidden ?? 0).toBe(0)
  })


  describe('zoom', () => {
    const big = stressGraph(300)
    it('stretches the picture up to six times and never hides an organization', () => {
      expect(zoomFactor(0)).toBe(1)
      expect(zoomFactor(1)).toBe(6)
      const out = buildEcosystem(big, { education: true, thisYear: 2026, zoom: 0, viewWidth: 1000 })
      const inn = buildEcosystem(big, { education: true, thisYear: 2026, zoom: 1, viewWidth: 1000 })
      expect(out.width).toBe(1000)
      expect(inn.width).toBe(6000)
      expect(out.items.length).toBe(inn.items.length)
      expect(out.items.filter((i) => i.layer === 'company').length).toBe(out.total.companies)
    })
    it('keeps every year in the same relative place', () => {
      const out = buildEcosystem(big, { education: true, thisYear: 2026, zoom: 0, viewWidth: 1000 })
      const all = buildEcosystem(big, { education: true, thisYear: 2026, zoom: 1, viewWidth: 1000 })
      expect((out.x(2000) - 70) / (out.width - 140)).toBeCloseTo((all.x(2000) - 70) / (all.width - 140), 5)
    })
  })

  describe('lanes', () => {
    const cases: [string, GraphData][] = [['seed', seedData], ['stress', stressGraph(500)]]
    for (const [name, g] of cases)
      for (const zoom of [0, 1])
        it(`${name} at zoom ${zoom}: names, bars and logos never collide, and nothing is cut off`, () => {
          const e = buildEcosystem(g, { education: true, thisYear: 2026, zoom, viewWidth: 1200, viewHeight: 800 })
          expect(e.laneH).toBeGreaterThanOrEqual(10)
          const lanes = new Map<string, typeof e.items>()
          for (const it of e.items) {
            expect(it.x - it.size / 2).toBeGreaterThanOrEqual(0)
            expect(it.x + it.size / 2).toBeLessThanOrEqual(e.width)
            expect(it.y + it.size / 2).toBeLessThanOrEqual(e.height)
            if (it.shelf) continue
            const k = `${it.layer}${it.lane}`
            lanes.set(k, [...(lanes.get(k) ?? []), it])
          }
          for (const row of lanes.values()) {
            row.sort((a, b) => a.x - b.x)
            for (let i = 0; i + 1 < row.length; i++) {
              const a = row[i], b = row[i + 1]
              expect(a.life.end, `${a.id} bar vs ${b.id}`).toBeLessThan(b.x - b.size / 2)
              expect(a.x + a.size / 2, `${a.id} logo vs ${b.id}`).toBeLessThan(b.x - b.size / 2)
              if (a.label) expect(a.x + a.size / 2 + 6 + a.labelRoom, `${a.id} name vs ${b.id}`).toBeLessThanOrEqual(b.x - b.size / 2)
            }
          }
        })
    it('fits the window: lanes share the height, and the picture only grows past it when lanes would get too thin', () => {
      const e = buildEcosystem(seedData, { education: true, thisYear: 2026, viewWidth: 1400, viewHeight: 800 })
      expect(e.height).toBe(800)
      const tiny = buildEcosystem(stressGraph(500), { education: true, thisYear: 2026, viewWidth: 1400, viewHeight: 500 })
      expect(tiny.laneH).toBe(10)
    })
    it('reuses a lane for a later company only after the earlier one has ended', () => {
      const e = buildEcosystem(stressGraph(300), { education: true, thisYear: 2026, viewWidth: 1200, viewHeight: 800 })
      const used = new Set(e.items.filter((i) => i.layer === 'company' && !i.shelf).map((i) => i.lane))
      expect(used.size).toBeLessThan(e.items.filter((i) => i.layer === 'company' && !i.shelf).length)
    })
    it('puts spin-offs in the first free lane under their parent', () => {
      const e = buildEcosystem(seedData, { education: true, thisYear: 2026, viewWidth: 1400, viewHeight: 800 })
      const by = new Map(e.items.map((i) => [i.id, i]))
      let near = 0, total = 0
      for (const [kid, parent] of Object.entries(seedData.primaryParent)) {
        const k = by.get(kid), p = by.get(parent)
        if (!k || !p || k.shelf || p.shelf || k.layer !== 'company') continue
        total++
        if (k.lane > p.lane && k.lane - p.lane <= 6) near++
      }
      expect(total).toBeGreaterThan(0)
      expect(near).toBeGreaterThan(total / 2)
    })
  })

  describe('thread crossings', () => {
    /** Two threads cross when their time spans overlap and their lanes swap order between the two ends. */
    const crossings = (g: GraphData, tidy: boolean) => {
      const e = buildEcosystem(g, { education: true, thisYear: 2026, viewWidth: 1400, viewHeight: 800, tidy })
      const at = new Map(e.items.map((i) => [i.id, i]))
      const ed = e.threads.map((t) => ({ ya: at.get(t.from)!.y, yb: at.get(t.to)!.y, lo: Math.min(at.get(t.from)!.x, at.get(t.to)!.x), hi: Math.max(at.get(t.from)!.x, at.get(t.to)!.x, t.year ? e.x(t.year) : 0) }))
      let n = 0
      for (let i = 0; i < ed.length; i++) for (let j = i + 1; j < ed.length; j++) if (!(ed[i].hi < ed[j].lo || ed[j].hi < ed[i].lo) && (ed[i].ya - ed[j].ya) * (ed[i].yb - ed[j].yb) < 0) n++
      return { n, e }
    }
    for (const [name, g] of [['sample', data]] as [string, GraphData][])
      it(`${name}: reordering lanes never leaves more crossings than the family order`, () => {
        const a = crossings(g, true)
        const b = crossings(g, false)
        expect(a.e.threads.length).toBeGreaterThan(0)
        expect(a.n).toBeLessThanOrEqual(b.n)
      })
    it('gives the same picture every time and keeps every lane used once', () => {
      const a = buildEcosystem(stressGraph(120), { education: true, thisYear: 2026, viewWidth: 1400, viewHeight: 800 })
      const b = buildEcosystem(stressGraph(120), { education: true, thisYear: 2026, viewWidth: 1400, viewHeight: 800 })
      expect(a.items.map((i) => [i.id, i.y])).toEqual(b.items.map((i) => [i.id, i.y]))
      for (const layer of ['company'] as const) {
        const lanes = new Set(a.items.filter((i) => i.layer === layer && !i.shelf).map((i) => i.lane))
        expect(Math.max(...lanes) + 1).toBe(lanes.size)
      }
    })
  })

  describe('lifespan bars', () => {
    it('ends a bar only at a known end year or an acquisition, never at the founding year', () => {
      const e = buildEcosystem(seedData, { education: true, thisYear: 2026, viewWidth: 1400, viewHeight: 800 })
      const bb = e.items.find((i) => !i.shelf && i.layer === 'company' && !seedData.companies.find((c) => c.id === i.id)!.endYear && !seedData.events[i.id])!
      expect(bb.life.end).toBeGreaterThan(bb.x + 100)
      for (const i of e.items.filter((i) => !i.shelf && i.layer === 'company')) {
        const c = seedData.companies.find((c) => c.id === i.id)!
        const acq = (seedData.events[i.id] ?? []).some((ev) => ev.kind === 'acquisition')
        if (!acq && !c.endYear) expect(i.life.capped).toBe(false)
        if (i.life.capped) expect(acq || !!c.endYear).toBe(true)
      }
    })
    it('claims "still operating" only when it is known, and fades out otherwise', () => {
      const e = buildEcosystem(seedData, { education: true, thisYear: 2026, viewWidth: 1400, viewHeight: 800 })
      const unknown = e.items.filter((i) => i.life.unknown)
      expect(unknown.length).toBeGreaterThan(0)
      for (const i of unknown) {
        expect(i.life.open).toBe(false)
        expect(i.life.capped).toBe(false)
      }
      expect(e.items.filter((i) => i.life.open).every((i) => i.layer !== 'company' || (seedData.companies.find((c) => c.id === i.id)!.headcount ?? 0) > 0)).toBe(true)
    })
    it('never fades a logo as closed without a known end year', () => {
      const e = buildEcosystem(seedData, { education: true, thisYear: 2026, viewWidth: 1400, viewHeight: 800 })
      for (const i of e.items.filter((i) => i.closed)) expect(seedData.companies.find((c) => c.id === i.id)?.endYear).toBeTruthy()
    })
  })

  describe('organizations without a founding year', () => {
    it('wait on a shelf below the axis instead of in the timeline', () => {
      const e = buildEcosystem(seedData, { education: true, thisYear: 2026, viewWidth: 1400, viewHeight: 800 })
      const shelf = e.items.filter((i) => i.shelf)
      expect(shelf.length).toBe(e.shelf!.count)
      expect(shelf.length).toBeGreaterThan(0)
      for (const i of shelf) expect(i.y).toBeGreaterThan(e.axisY)
      for (const i of e.items.filter((i) => !i.shelf)) expect(i.y).toBeLessThan(e.axisY)
    })
  })
  it('turns the picture on its side for phones: time runs down, lanes become columns, the shelf sits at the bottom', () => {
    const eco = buildEcosystem(seedData, { education: true, viewWidth: 700, viewHeight: 390 })
    const v = transposeEco(eco, 390)
    const dated = v.items.filter((i) => !i.shelf)
    for (const it of dated) {
      const h = eco.items.find((o) => o.id === it.id)!
      expect([it.x, it.y]).toEqual([h.y, h.x])
      expect(it.label).toBe(false)
    }
    expect(v.height).toBeGreaterThanOrEqual(eco.width)
    for (const it of v.items.filter((i) => i.shelf)) {
      expect(it.y).toBeGreaterThan(eco.width)
      expect(it.x).toBeLessThan(390)
    }
    expect(v.threads).toHaveLength(eco.threads.length)
  })
})

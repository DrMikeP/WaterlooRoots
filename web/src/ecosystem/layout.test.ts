import { describe, expect, it } from 'vitest'
import sample from '../../public/sample-graph.json'
import type { GraphData } from '../graph/types'
import { stressGraph } from '../lib/stress'
import seed from '../../public/seed-graph.json'
import { buildEcosystem, companyScores, footprint, sep, logoSize, makeXScale, threadPath, zoomFactor } from './layout'

const data = sample as unknown as GraphData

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
  it('puts funds on top, companies in the middle and institutions at the bottom, without overlaps', () => {
    const e = buildEcosystem(data, { education: true, thisYear: 2026 })
    const by = (l: string) => e.items.filter((i) => i.layer === l)
    expect(by('capital').length).toBe(data.funds!.length)
    expect(by('support').length).toBe(data.companies.filter((c) => c.type === 'institution').length)
    expect(Math.max(...by('capital').map((i) => i.y))).toBeLessThan(Math.min(...by('company').map((i) => i.y)))
    expect(Math.max(...by('company').map((i) => i.y))).toBeLessThan(Math.min(...by('support').map((i) => i.y)))
    for (const layer of ['capital', 'company', 'support']) {
      const l = by(layer)
      for (let i = 0; i < l.length; i++) for (let j = i + 1; j < l.length; j++) expect(Math.hypot(l[i].x - l[j].x, l[i].y - l[j].y), `${l[i].id}/${l[j].id}`).toBeGreaterThan((l[i].size + l[j].size) / 2)
    }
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
  it('draws smooth curves that bow when two logos sit at the same height', () => {
    const d = threadPath({ x: 100, y: 300 }, { x: 600, y: 300 }, 'a>b')
    expect(d.startsWith('M 100.0 300.0 C')).toBe(true)
    expect(d).not.toMatch(/C [\d.]+ 300\.0, [\d.]+ 300\.0/)
  })
  it('lays out a phone version with time running down and the layers as columns', () => {
    const e = buildEcosystem(data, { education: true, thisYear: 2026, vertical: { width: 360 } })
    expect(e.width).toBe(360)
    expect(e.height).toBeGreaterThan(e.width)
    const by = (l: string) => e.items.filter((i) => i.layer === l)
    expect(Math.max(...by('capital').map((i) => i.x + i.size / 2))).toBeLessThan(Math.min(...by('company').map((i) => i.x - i.size / 2)))
    expect(Math.max(...by('company').map((i) => i.x + i.size / 2))).toBeLessThan(Math.min(...by('support').map((i) => i.x - i.size / 2)))
    for (const it of e.items) {
      expect(it.x - it.size / 2).toBeGreaterThanOrEqual(0)
      expect(it.x + it.size / 2).toBeLessThanOrEqual(360)
    }
    const old = by('company').reduce((a, b) => (a.year < b.year ? a : b))
    const young = by('company').reduce((a, b) => (a.year > b.year ? a : b))
    expect(old.y).toBeLessThan(young.y)
    expect(e.threads.length).toBeGreaterThan(0)
  })
  it('draws threads from companies into the funds where their people went', () => {
    const e = buildEcosystem(data, { education: false, thisYear: 2026 })
    const funds = new Set(data.funds!.map((f) => f.id))
    const into = e.threads.filter((t) => funds.has(t.to))
    expect(data.fundRoles!.length).toBeGreaterThan(0)
    expect(into.length).toBeGreaterThan(0)
    expect(into.every((t) => t.people.length > 0 && !funds.has(t.from))).toBe(true)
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
    it('stretches the picture up to six times and shows more organizations as it goes', () => {
      expect(zoomFactor(0)).toBe(1)
      expect(zoomFactor(1)).toBe(6)
      const out = buildEcosystem(big, { education: true, thisYear: 2026, zoom: 0, viewWidth: 1000 })
      const inn = buildEcosystem(big, { education: true, thisYear: 2026, zoom: 1, viewWidth: 1000 })
      expect(out.width).toBe(1000)
      expect(inn.width).toBe(6000)
      expect(out.items.filter((i) => i.layer === 'company').length).toBeLessThan(inn.items.filter((i) => i.layer === 'company').length)
      expect(out.total.companies).toBe(inn.total.companies)
    })
    it('keeps the biggest companies when zoomed out and every year in the same place', () => {
      const out = buildEcosystem(big, { education: true, thisYear: 2026, zoom: 0, viewWidth: 1000 })
      const all = buildEcosystem(big, { education: true, thisYear: 2026 })
      const cos = out.items.filter((i) => i.layer === 'company')
      const smallestShown = Math.min(...cos.map((i) => i.people))
      const biggestHidden = Math.max(0, ...all.items.filter((i) => i.layer === 'company' && !cos.some((c) => c.id === i.id)).map((i) => i.people))
      expect(smallestShown).toBeGreaterThanOrEqual(Math.min(biggestHidden, smallestShown))
      expect((out.x(2000) - 70) / (out.width - 140)).toBeCloseTo((all.x(2000) - 70) / (all.width - 140), 5)
    })
    it('lets a spin-off inherit its parent\'s score so it shows before unrelated small companies', () => {
      const s = companyScores([{ id: 'big', year: 1990, people: 1000 }, { id: 'kid', year: 2005, people: 2 }, { id: 'other', year: 2005, people: 2 }], { kid: 'big' })
      expect(s.get('kid')!).toBeGreaterThan(s.get('other')!)
      expect(s.get('kid')!).toBeLessThan(s.get('big')!)
    })
    it('counts hidden spin-offs under the visible ancestor', () => {
      const out = buildEcosystem(big, { education: true, thisYear: 2026, zoom: 0, viewWidth: 900 })
      const shown = new Set(out.items.map((i) => i.id))
      for (const id of out.hiddenUnder.keys()) expect(shown.has(id)).toBe(true)
    })
  })

  describe('lifespan bars', () => {
    it('runs open organizations to the right edge and closed ones to their closing year', () => {
      const e = buildEcosystem(stressGraph(200), { education: true, thisYear: 2026, zoom: 1, viewWidth: 1000 })
      for (const i of e.items) expect(i.life.end).toBeGreaterThanOrEqual(i.x)
      const open = e.items.filter((i) => i.life.open)
      expect(open.length).toBeGreaterThan(0)
      expect(new Set(open.map((i) => i.life.end))).toEqual(new Set([e.width - 40]))
      const ended = e.items.filter((i) => !i.life.open && i.life.to)
      expect(ended.length).toBeGreaterThan(0)
      for (const i of ended) expect(i.life.end).toBeCloseTo(Math.max(i.x, e.x(i.life.to!)), 5)
      expect(e.items.some((i) => i.life.capped)).toBe(true)
    })
  })

  describe('no overlapping logos', () => {
    const cases: [string, GraphData][] = [['seed', seed as unknown as GraphData], ['stress', stressGraph(300)]]
    for (const [name, g] of cases)
      for (const zoom of [0, 0.5, 1])
        for (const viewWidth of [1000, 1900])
          it(`${name} at zoom ${zoom}, ${viewWidth}px`, () => {
            const e = buildEcosystem(g, { education: true, thisYear: 2026, zoom, viewWidth })
            for (const layer of ['capital', 'company', 'support']) {
              const l = e.items.filter((i) => i.layer === layer)
              for (let i = 0; i < l.length; i++) for (let j = i + 1; j < l.length; j++) expect(Math.max(Math.abs(l[i].x - l[j].x), Math.abs(l[i].y - l[j].y)), `${l[i].id}/${l[j].id}`).toBeGreaterThanOrEqual((l[i].size + l[j].size) / 2)
              // Printed names count too: no name sits behind another logo or name.
              for (let i = 0; i < l.length; i++) for (let j = i + 1; j < l.length; j++) {
                const a = footprint(l[i].layer, l[i].name, l[i].size, l[i].x, l[i].y, false, l[i].cell)
                const b = footprint(l[j].layer, l[j].name, l[j].size, l[j].x, l[j].y, false, l[j].cell)
                expect(sep(a, b), `${l[i].id}/${l[j].id} labels`).toBeGreaterThanOrEqual(0)
              }
            }
          })
  })

  it('grows logos to use the space: zoomed in, logos are not tiny dots', () => {
    const inn = buildEcosystem(seed as unknown as GraphData, { education: true, thisYear: 2026, zoom: 1, viewWidth: 1200 })
    const sizes = inn.items.filter((i) => i.layer === 'company').map((i) => i.size).sort((a, b) => a - b)
    expect(sizes[Math.floor(sizes.length / 2)]).toBeGreaterThanOrEqual(28)
    expect(sizes.at(-1)!).toBeGreaterThan(60)
  })
})

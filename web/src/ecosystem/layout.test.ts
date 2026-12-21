import { describe, expect, it } from 'vitest'
import sample from '../../public/sample-graph.json'
import type { GraphData } from '../graph/types'
import { buildEcosystem, logoSize, makeXScale, threadPath } from './layout'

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
})

import { describe, expect, it } from 'vitest'
import { buildGraph } from '../src/importer/buildGraph.js'
import { parseLinkedInProfile } from '../src/importer/linkedinPdf.js'
import { foldAcquisitions, suggestAcquisitions, type FoldMembership } from '../src/model/lineage.js'
import { buildSnapshot, graphToRecords } from '../src/model/records.js'
import { profile } from './fixtures.js'

const m = (personId: string, companyId: string, kind: 'founder' | 'employee', startYear: number, endYear?: number): FoldMembership => ({
  personId, companyId, kind, titles: [`${kind} at ${companyId}`], startYear, endYear, current: endYear === undefined,
})
const deal = { kind: 'acquisition' as const, companyId: 'pix', intoCompanyId: 'cisco', year: 2000 }

describe('foldAcquisitions', () => {
  it('turns a role at the acquirer that continues the same job into one tenure at the acquired company', () => {
    const out = foldAcquisitions([m('a', 'pix', 'employee', 1996, 2000), m('a', 'cisco', 'employee', 2000, 2004)], [deal])
    expect(out).toHaveLength(1)
    expect(out[0]).toMatchObject({ companyId: 'pix', endYear: 2004, afterAcquisition: 'cisco' })
    expect(out[0].titles).toHaveLength(2)
  })
  it('leaves people who really changed jobs alone, and never folds a founder of the acquirer', () => {
    const gap = foldAcquisitions([m('a', 'pix', 'employee', 1996, 1998), m('a', 'cisco', 'employee', 2000, 2004)], [deal])
    expect(gap).toHaveLength(2)
    const founder = foldAcquisitions([m('a', 'pix', 'employee', 1996, 2000), m('a', 'cisco', 'founder', 2000, 2004)], [deal])
    expect(founder).toHaveLength(2)
    const late = foldAcquisitions([m('a', 'pix', 'employee', 1996, 2005), m('a', 'cisco', 'employee', 2005, 2008)], [deal])
    expect(late).toHaveLength(2) // started at the acquirer years after the deal
  })
  it('keeps a founded role as founder (the folded role is never founder)', () => {
    const out = foldAcquisitions([m('a', 'pix', 'founder', 1996, 2000), m('a', 'cisco', 'employee', 2000, 2003)], [deal])
    expect(out).toHaveLength(1)
    expect(out[0].kind).toBe('founder')
  })
  it('folds chains: acquired, then renamed or acquired again', () => {
    const out = foldAcquisitions(
      [m('a', 'aeryon', 'employee', 2008, 2019), m('a', 'flir', 'employee', 2019, 2021), m('a', 'tflir', 'employee', 2021)],
      [{ kind: 'acquisition', companyId: 'aeryon', intoCompanyId: 'flir', year: 2019 }, { kind: 'acquisition', companyId: 'flir', intoCompanyId: 'tflir', year: 2021 }],
    )
    expect(out).toHaveLength(1)
    expect(out[0]).toMatchObject({ companyId: 'aeryon', current: true })
  })
})

describe('suggestAcquisitions', () => {
  const cos = ['pix', 'cisco', 'other'].map((id) => ({ id, name: id === 'cisco' ? 'Cisco' : id, type: 'company' as const }))
  it('suggests a deal when several people make the same jump to an existing company', () => {
    const mems = [
      m('x', 'cisco', 'employee', 1990, 1999),
      m('a', 'pix', 'employee', 1996, 2000), m('a', 'cisco', 'employee', 2000, 2004),
      m('b', 'pix', 'employee', 1997, 2000), m('b', 'cisco', 'employee', 2000, 2002),
    ]
    const s = suggestAcquisitions(mems, cos, [])
    expect(s).toEqual([expect.objectContaining({ companyId: 'pix', intoCompanyId: 'cisco', year: 2000, source: 'importer-pattern' })])
  })
  it('does not suggest a spin-out (they founded B) or a single mover', () => {
    const founders = [m('a', 'pix', 'employee', 1996, 2000), m('a', 'other', 'founder', 2000), m('b', 'pix', 'employee', 1996, 2000), m('b', 'other', 'founder', 2000)]
    expect(suggestAcquisitions(founders, cos, [])).toEqual([])
    expect(suggestAcquisitions([m('x', 'cisco', 'employee', 1990), m('a', 'pix', 'employee', 1996, 2000), m('a', 'cisco', 'employee', 2000)], cos, [])).toEqual([])
  })
  it('suggests from wording, with the year, for an acquirer on or off the map', () => {
    const s = suggestAcquisitions([], cos, [
      { companyId: 'pix', text: 'Pix (acquired by Cisco in 2000)' },
      { companyId: 'other', text: 'CEO, company acquired by Geotab', year: 2019 },
    ])
    expect(s).toEqual([
      expect.objectContaining({ companyId: 'pix', intoCompanyId: 'cisco', year: 2000, source: 'importer-wording' }),
      expect.objectContaining({ companyId: 'other', intoName: 'Geotab', year: 2019 }),
    ])
  })
})

describe('acquisitions end to end', () => {
  const p = (name: string, url: string, jobs: Parameters<typeof profile>[2]) => parseLinkedInProfile(profile(name, url, jobs))
  const profiles = [
    p('Ada Example', 'ada-example', [['Pixel Video Inc.', 'Co-Founder & CEO', '1996 - 2000 (4 years)'], ['Cisco Systems', 'Director', '2000 - 2004 (4 years)'], ['Birch Robotics', 'Co-Founder', '2005 - Present (21 years)']]),
    p('Bo Sample', 'bo-sample', [['Pixel Video Inc.', 'Engineer', '1997 - 2000 (3 years)'], ['Cisco Systems', 'Engineer', '2000 - 2002 (2 years)']]),
    p('Cy Test', 'cy-test', [['Cisco Systems', 'Engineer', '1990 - Present (36 years)']]),
  ]
  const ev = [{ kind: 'acquisition' as const, companyId: 'pixel-video', intoCompanyId: 'cisco-systems', year: 2000 }]

  it('suggests the deal, and a confirmed deal stops the acquirer being a root', () => {
    const before = buildGraph(profiles)
    expect(before.suggestedEvents.map((e) => [e.companyId, e.intoCompanyId])).toContainEqual(['pixel-video', 'cisco-systems'])
    expect(before.graph.lineage.some((l) => l.from === 'cisco-systems' && l.to === 'birch-robotics')).toBe(true)

    const after = buildGraph(profiles, { events: ev })
    expect(after.graph.lineage.some((l) => l.from === 'cisco-systems' && l.to === 'birch-robotics')).toBe(false)
    expect(after.graph.lineage.some((l) => l.from === 'pixel-video' && l.to === 'birch-robotics')).toBe(true)
    const ada = after.graph.memberships.find((x) => x.personId === 'ada-example' && x.companyId === 'pixel-video')!
    expect(ada).toMatchObject({ kind: 'founder', endYear: 2004, afterAcquisition: 'cisco-systems' })
    expect(after.graph.events['pixel-video']).toEqual([{ kind: 'acquisition', intoCompanyId: 'cisco-systems', year: 2000 }])
  })

  it('stores roles unfolded and folds them only when the snapshot is built from confirmed events', () => {
    const r = graphToRecords(buildGraph(profiles, { events: ev }).graph, 'import:test')
    expect([...r.roles.values()].some((x) => x.personId === 'bo-sample' && x.companyId === 'cisco-systems')).toBe(true)
    expect(r.events.size).toBe(1)
    const confirmed = buildSnapshot(r)
    expect(confirmed.memberships.some((x) => x.personId === 'bo-sample' && x.companyId === 'cisco-systems')).toBe(false)
    // unconfirmed events change nothing
    const events = new Map([...r.events].map(([id, e]) => [id, { ...e, confirmed: false }]))
    const open = buildSnapshot({ ...r, events })
    expect(open.memberships.some((x) => x.personId === 'bo-sample' && x.companyId === 'cisco-systems')).toBe(true)
    expect(open.events).toEqual({})
  })
})

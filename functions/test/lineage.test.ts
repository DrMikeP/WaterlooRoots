import { describe, expect, it } from 'vitest'
import { buildGraph } from '../src/importer/buildGraph.js'
import { clusterCompanies } from '../src/importer/companies.js'
import { parseLinkedInProfile } from '../src/importer/linkedinPdf.js'
import { deriveGraph, type LineageCompany, type LineageMembership } from '../src/model/lineage.js'
import { isInstitutionName, isPlaceholderName } from '../src/model/institutions.js'
import { buildSnapshot, graphToRecords } from '../src/model/records.js'
import { profile } from './fixtures.js'

const co = (id: string, extra: Partial<LineageCompany> = {}): LineageCompany => ({ id, type: 'company', ...extra })
const m = (personId: string, companyId: string, kind: 'founder' | 'employee', startYear: number, endYear?: number): LineageMembership => ({
  personId, companyId, kind, startYear, endYear, current: endYear === undefined,
})

describe('deriveGraph: lineage', () => {
  // ada: Acme (1998-2003) -> Birch (2003-2008) -> founds Cedar (2009)
  const companies = [co('acme'), co('birch'), co('cedar'), co('apple'), co('self-employed', { placeholder: true }), co('uw', { type: 'institution' })]
  const mems = [
    m('ada', 'acme', 'employee', 1998, 2003),
    m('ada', 'birch', 'employee', 2003, 2008),
    m('ada', 'apple', 'employee', 2000, 2001),
    m('ada', 'self-employed', 'employee', 2008, 2009),
    m('ada', 'uw', 'employee', 1996, 1998),
    m('ada', 'cedar', 'founder', 2009),
    m('bo', 'birch', 'employee', 2004, 2008),
    m('bo', 'birch', 'founder', 2001, 2008), // founder of birch
  ]

  it('links every earlier employer of a founder, flagging the last stop as direct', () => {
    const { lineage } = deriveGraph(companies, mems, [], { now: 2026 })
    const toCedar = lineage.filter((l) => l.to === 'cedar')
    expect(toCedar.map((l) => l.from).sort()).toEqual(['acme', 'apple', 'birch'])
    expect(toCedar.find((l) => l.from === 'birch')!.direct).toBe(true)
    expect(toCedar.find((l) => l.from === 'acme')!.direct).toBe(false)
    expect(toCedar[0].via).toEqual(['ada'])
  })

  it('never makes institutions or placeholder employers roots or branches', () => {
    const { lineage } = deriveGraph(companies, mems, [], { now: 2026 })
    const ids = lineage.flatMap((l) => [l.from, l.to])
    expect(ids).not.toContain('uw')
    expect(ids).not.toContain('self-employed')
  })

  it('picks the most recent Waterloo-area employer as primary parent (outside employers do not count)', () => {
    const { primaryParent } = deriveGraph(companies, mems, [], { now: 2026 })
    // acme and apple have no founder on the map, so only birch counts as Waterloo-area
    expect(primaryParent.cedar).toBe('birch')
  })

  it('lets the parent most founders came from win, with ties to the most recent', () => {
    const cs = [co('p1', { isWaterlooArea: true }), co('p2', { isWaterlooArea: true }), co('kid')]
    const ms = [
      m('a', 'p1', 'employee', 2000, 2005), m('b', 'p1', 'employee', 2000, 2005), m('c', 'p2', 'employee', 2001, 2006),
      m('a', 'kid', 'founder', 2007), m('b', 'kid', 'founder', 2007), m('c', 'kid', 'founder', 2007),
    ]
    expect(deriveGraph(cs, ms, [], { now: 2026 }).primaryParent.kid).toBe('p1')
    const tie = ms.filter((x) => x.personId !== 'b')
    expect(deriveGraph(cs, tie, [], { now: 2026 }).primaryParent.kid).toBe('p2') // 1 vote each; p2 more recent
  })
})

describe('deriveGraph: active years, connectors, featured', () => {
  it('uses founded year to end year, falling back to people dates, and null while still active', () => {
    const cs = [co('old', { foundedYear: 1990, endYear: 2000 }), co('dated'), co('live')]
    const ms = [m('a', 'old', 'founder', 1991, 1999), m('a', 'dated', 'founder', 2002, 2010), m('b', 'live', 'founder', 2015)]
    const { activeYears } = deriveGraph(cs, ms, [], { now: 2026 })
    expect(activeYears.old).toEqual({ from: 1990, to: 2000 })
    expect(activeYears.dated).toEqual({ from: 2002, to: 2010 })
    expect(activeYears.live).toEqual({ from: 2015, to: null })
  })

  it('lists institutions people studied at or worked at as connectors, most people first', () => {
    const cs = [co('acme'), co('uw', { type: 'institution' }), co('lau', { type: 'institution' })]
    const ms = [m('a', 'acme', 'founder', 2000), m('b', 'acme', 'employee', 2001)]
    const edu = [
      { personId: 'a', institutionId: 'uw' }, { personId: 'b', institutionId: 'uw' }, { personId: 'b', institutionId: 'lau' },
    ]
    const { connectors } = deriveGraph(cs, ms, edu, { now: 2026 })
    expect(connectors.acme).toEqual([
      { institutionId: 'uw', people: ['a', 'b'] },
      { institutionId: 'lau', people: ['b'] },
    ])
  })

  it('rotates the featured company daily among companies with roots and branches, and honours a pin', () => {
    const cs = [co('a'), co('b'), co('c')]
    const ms = [m('q', 'a', 'founder', 1999), m('p', 'a', 'employee', 2000, 2004), m('p', 'b', 'founder', 2005, 2009), m('p', 'c', 'founder', 2010)]
    const day1 = deriveGraph(cs, ms, [], { now: 2026, date: new Date('2026-01-01') })
    expect(day1.featured).toBe('b') // the only one with a story on both sides
    expect(deriveGraph(cs, ms, [], { now: 2026, pinned: 'c' }).featured).toBe('c')
  })
})

describe('institution and placeholder names', () => {
  it('recognises universities, accelerators and placeholder employers', () => {
    for (const n of ['University of Waterloo', 'Wilfrid Laurier University', 'Communitech', 'Creative Destruction Lab', 'Conestoga College']) expect(isInstitutionName(n), n).toBe(true)
    for (const n of ['Aeryon Labs', 'Maple Robotics Inc.', 'Schoolbus Software']) expect(isInstitutionName(n), n).toBe(false)
    for (const n of ['Self Employed', 'Self-employed', 'at home', 'Software']) expect(isPlaceholderName(n), n).toBe(true)
    expect(isPlaceholderName('Software Plant Inc')).toBe(false)
  })
  it('merges known renames', () => {
    const { clusters } = clusterCompanies(['LSI Logic', 'LSI Corporation', 'Teledyne FLIR', 'FLIR Systems'])
    expect(clusters.map((c) => c.key).sort()).toEqual(['flir-systems', 'lsi'])
  })
})

describe('education import and snapshot', () => {
  const parse = (name: string, url: string, jobs: Parameters<typeof profile>[2], schools: Parameters<typeof profile>[3]) => parseLinkedInProfile(profile(name, url, jobs, schools))
  const profiles = [
    parse('Ada Example', 'ada-example', [['Acme Video Corp', 'Engineer', '1999 - 2004 (5 years)'], ['Cedar Robotics', 'Co-Founder & CEO', '2005 - Present (21 years)']], [['University of Waterloo', 'BASc, Systems Design Engineering · (1994 - 1999)']]),
    parse('Bo Sample', 'bo-sample', [['Acme Video Corp', 'Engineer', '2000 - 2005 (5 years)'], ['Cedar Robotics', 'Co-Founder & CTO', '2005 - 2012 (7 years)']], [['University of Waterloo', 'MASc · (1998 - 2000)']]),
  ]

  it('parses schools, degrees and years', () => {
    expect(profiles[0].education).toEqual([{ school: 'University of Waterloo', degree: 'BASc, Systems Design Engineering', startYear: 1994, endYear: 1999 }])
  })

  it('treats the school as an institution connector, not a root', () => {
    const { graph } = buildGraph(profiles)
    const uw = graph.companies.find((c) => c.name === 'University of Waterloo')!
    expect(uw.type).toBe('institution')
    expect(graph.education).toHaveLength(2)
    expect(graph.lineage.flatMap((l) => [l.from, l.to])).not.toContain(uw.id)
    const cedar = graph.companies.find((c) => c.name === 'Cedar Robotics')!
    expect(graph.connectors[cedar.id][0]).toMatchObject({ institutionId: uw.id, people: ['ada-example', 'bo-sample'] })
    expect(graph.lineage.some((l) => l.to === cedar.id && l.from.startsWith('acme'))).toBe(true)
  })

  it('carries the same family-tree fields in the public snapshot, from confirmed roles only', () => {
    const { graph } = buildGraph(profiles)
    const r = graphToRecords(graph, 'import:test')
    expect([...r.roles.values()].filter((x) => x.kind === 'education')).toHaveLength(2)
    const snap = buildSnapshot(r)
    expect(snap.lineage).toEqual(graph.lineage)
    expect(snap.education).toHaveLength(2)
    // an unconfirmed role drops out of the lineage
    const roles = new Map([...r.roles].map(([id, x]) => [id, x.kind === 'employee' && x.companyId.startsWith('acme') ? { ...x, confirmed: false } : x]))
    expect(buildSnapshot({ ...r, roles }).lineage).toEqual([])
  })
})

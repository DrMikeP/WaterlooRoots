import { describe, expect, it } from 'vitest'
import { buildGraph } from '../src/importer/buildGraph.js'
import { anonymousThreads, buildSnapshot, graphToRecords, redactUnclaimed } from '../src/model/records.js'
import { Company, Hire, PersonPublic, Role } from '../src/model/schema.js'
import { profile } from './fixtures.js'
import { parseLinkedInProfile } from '../src/importer/linkedinPdf.js'

const parse = (name: string, url: string, jobs: Parameters<typeof profile>[2]) => parseLinkedInProfile(profile(name, url, jobs))

function sample() {
  const profiles = [
    parse('Ada Example', 'ada-example', [['Maple Robotics Inc.', 'Co-Founder & CEO', '2010 - Present (16 years)']]),
    parse('Bo Sample', 'bo-sample', [['Maple Robotics Inc.', 'Co-Founder & CTO', '2010 - 2018 (8 years)']]),
    parse('Cy Test', 'cy-test', [['Maple Robotics Inc.', 'Software Engineer', '2012 - 2016 (4 years)']]),
  ]
  return buildGraph(profiles).graph
}

describe('graphToRecords', () => {
  const g = sample()
  const r = graphToRecords(g, 'import:test', '2026-01-01T00:00:00.000Z')

  it('produces records that pass the schemas', () => {
    for (const p of r.people.values()) PersonPublic.parse(p)
    for (const c of r.companies.values()) Company.parse(c)
    for (const x of r.roles.values()) Role.parse(x)
    for (const h of r.hires.values()) Hire.parse(h)
    expect(r.people.size).toBe(3)
    expect(r.companies.size).toBe(1)
  })

  it('marks profile-sourced roles confirmed and inferred hires unconfirmed', () => {
    expect([...r.roles.values()].every((x) => x.confirmed)).toBe(true)
    expect(r.hires.size).toBeGreaterThan(0)
    expect([...r.hires.values()].every((h) => !h.confirmed)).toBe(true)
  })

  it('creates every person as unclaimed and public by default', () => {
    for (const p of r.people.values()) expect(p).toMatchObject({ status: 'unclaimed', hiddenFromPublic: false, source: 'linkedin-pdf' })
  })
})

describe('buildSnapshot (public)', () => {
  const r = graphToRecords(sample(), 'import:test')

  it('leaves out unconfirmed hire links', () => {
    expect(buildSnapshot(r).links.some((l) => l.kind === 'possible-hire' || l.kind === 'hire')).toBe(false)
  })

  it('includes a hire once it is confirmed, with correct direction and stats', () => {
    const [id, h] = [...r.hires].find(([, h]) => h.hireeId === 'cy-test')!
    const confirmed = { ...r, hires: new Map(r.hires).set(id, { ...h, confirmed: true, confirmedBy: 'cy-test' }) }
    const snap = buildSnapshot(confirmed)
    const link = snap.links.find((l) => l.kind === 'hire')
    expect(link).toMatchObject({ source: h.hirerId, target: 'cy-test', confirmed: true })
    expect(snap.people.find((p) => p.id === h.hirerId)!.stats.connections).toBeGreaterThan(0)
  })

  it('shows suggestions only when asked (members view)', () => {
    expect(buildSnapshot(r, { includeSuggestions: true }).links.some((l) => l.kind === 'possible-hire')).toBe(true)
  })

  it('leaves out people hidden from the public, and everything that points at them', () => {
    const hidden = { ...r, people: new Map(r.people).set('bo-sample', { ...r.people.get('bo-sample')!, hiddenFromPublic: true }) }
    const snap = buildSnapshot(hidden)
    expect(snap.people.map((p) => p.id)).not.toContain('bo-sample')
    expect(snap.memberships.some((m) => m.personId === 'bo-sample')).toBe(false)
    expect(snap.links.some((l) => l.source === 'bo-sample' || l.target === 'bo-sample')).toBe(false)
  })

  it('leaves out unconfirmed roles', () => {
    const roles = new Map(r.roles)
    const [id, role] = [...roles][0]
    roles.set(id, { ...role, confirmed: false })
    const snap = buildSnapshot({ ...r, roles })
    expect(snap.memberships.some((m) => m.personId === role.personId && m.companyId === role.companyId)).toBe(false)
  })

  it('never carries private or founders-only fields', () => {
    const json = JSON.stringify(buildSnapshot(r))
    for (const key of ['email', 'phone', 'contactEmail', 'notifyPref', 'createdBy']) expect(json).not.toContain(`"${key}"`)
  })

  it('carries confirmed people at funds, and hides unconfirmed ones and people who may not be named', () => {
    const rec = { ...r }
    const ada = [...rec.people.keys()][0]
    const bo = [...rec.people.keys()][1]
    rec.funds = new Map([['seed-fund', { slug: 'seed-fund', name: 'Seed Fund', kind: 'fund' as const, updatedAt: '2026-01-01' }]])
    rec.fundRoles = new Map([
      [`seed-fund--${ada}`, { fundId: 'seed-fund', personId: ada, title: 'Partner', startYear: 2019, current: true, confirmed: true, addedBy: 'test' }],
      [`seed-fund--${bo}`, { fundId: 'seed-fund', personId: bo, confirmed: false, addedBy: 'test' }],
    ])
    const snap = buildSnapshot(rec)
    expect(snap.funds?.map((f) => f.id)).toEqual(['seed-fund']) // a fund with people shows even without an investment
    expect(snap.fundRoles).toEqual([{ fundId: 'seed-fund', personId: ada, title: 'Partner', startYear: 2019, current: true }])
    expect(redactUnclaimed(snap, () => false).fundRoles).toEqual([])
  })
})

describe('anonymous threads', () => {
  const g = buildGraph([
    parse('Ada Example', 'ada-example', [['Maple Robotics Inc.', 'Engineer', '2008 - 2012 (4 years)'], ['Birch Labs Inc.', 'CTO', '2012 - 2016 (4 years)']]),
    parse('Bo Sample', 'bo-sample', [['Maple Robotics Inc.', 'Engineer', '2009 - 2013 (4 years)'], ['Birch Labs Inc.', 'Engineer', '2013 - 2015 (2 years)']]),
  ]).graph
  const ada = g.people.find((p) => p.name === 'Ada Example')!.id

  it('counts moves by people who may not be named, without names or ids', () => {
    const anon = anonymousThreads(g, () => false)
    expect(anon).toHaveLength(1)
    expect(anon[0].count).toBe(2)
    expect(JSON.stringify(anon)).not.toMatch(/ada|bo-sample/i)
  })
  it('leaves out people who can be named, and survives redaction', () => {
    expect(anonymousThreads(g, (id) => id === ada)[0].count).toBe(1)
    const red = redactUnclaimed(g, (id) => id === ada)
    expect(red.anonThreads?.[0].count).toBe(1)
    expect(red.memberships.every((m) => m.personId === ada)).toBe(true)
    expect(redactUnclaimed(g, () => true).anonThreads).toBeUndefined()
  })
})

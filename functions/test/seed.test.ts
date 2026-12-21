import fs from 'node:fs'
import { describe, expect, it } from 'vitest'
import { buildSnapshot, isNameable } from '../src/model/records.js'
import { Company, CompanyEvent, PersonPublic, Role } from '../src/model/schema.js'
import { evaluateCompany } from '../src/seed/criteria.js'
import { SeedFile } from '../src/seed/schema.js'
import { seedToRecords } from '../src/seed/toRecords.js'

const raw = JSON.parse(fs.readFileSync(new URL('../../docs/seed/waterloo/seed-v1.json', import.meta.url), 'utf8'))

const raw2 = JSON.parse(fs.readFileSync(new URL('../../docs/seed/waterloo/seed-v2.json', import.meta.url), 'utf8'))

const raw3 = JSON.parse(fs.readFileSync(new URL('../../docs/seed/waterloo/seed-v3.json', import.meta.url), 'utf8'))

const raw4 = JSON.parse(fs.readFileSync(new URL('../../docs/seed/waterloo/seed-v4.json', import.meta.url), 'utf8'))

describe('Waterloo seed', () => {
  it('companyFacts fills gaps in earlier batches and rejects disagreements', () => {
    const facts = (extra: object) => ({ version: 9, retrievedAt: '2026-12-22', sources: { x: { label: 'x', url: 'https://example.com/x' } }, companies: [], people: [], companyFacts: [{ id: 'auvik', sources: ['x'], ...extra }] })
    const { records } = seedToRecords([raw, raw2, facts({ foundedYear: 2011 })], { now: '2026-01-01T00:00:00.000Z' })
    expect(records.companies.get('auvik')?.foundedYear).toBe(2011)
    expect(() => seedToRecords([raw, raw2, facts({ foundedYear: 2011 }), facts({ foundedYear: 2012 })])).toThrow(/disagrees/)
    expect(() => seedToRecords([raw, { ...facts({}), companyFacts: [{ id: 'nope' }] }])).toThrow(/unknown company/)
  })
  it('batch 4: sale price is a display criterion, so small sales stay hidden', () => {
    const { records, hidden } = seedToRecords([raw, raw2, raw3, raw4], { now: '2026-01-01T00:00:00.000Z' })
    expect(records.companies.get('pixstream')).toBeDefined()
    expect(records.companies.has('mitra-imaging')).toBe(true)
    expect(hidden.sort()).toEqual(['esentire', 'software-metrics', 'volker-craig'])
    for (const c of records.companies.values()) Company.parse(c)
  })
  it('loads batches 1 to 3; support organizations are institutions, not companies', () => {
    const { records } = seedToRecords([raw, raw2, raw3], { now: '2026-01-01T00:00:00.000Z' })
    expect(records.companies.get('communitech')?.type).toBe('institution')
    expect(records.companies.get('electrohome')).toMatchObject({ type: 'company', endYear: 2009, status: 'closed' })
    for (const c of records.companies.values()) Company.parse(c)
    expect(records.companies.size).toBe(36)
  })
  it('loads batches 1 and 2 together, with roles across batches', () => {
    const { records, hidden } = seedToRecords([raw, raw2], { now: '2026-01-01T00:00:00.000Z' })
    expect(records.companies.size).toBe(25 - hidden.length)
    expect(hidden).toEqual([])
    expect(records.roles.get('adam-belsher--blackberry')).toBeDefined()
    for (const p of records.people.values()) PersonPublic.parse(p)
  })

  it('is valid: every fact names a known source and every role a known company', () => {
    expect(() => SeedFile.parse(raw)).not.toThrow()
  })

  it('produces records that pass the app schemas, with named founders visible', () => {
    const { records } = seedToRecords(raw, { now: '2026-01-01T00:00:00.000Z' })
    for (const c of records.companies.values()) Company.parse(c)
    for (const p of records.people.values()) { PersonPublic.parse(p); expect(isNameable(p)).toBe(true) }
    for (const r of records.roles.values()) Role.parse(r)
    for (const e of records.events.values()) CompanyEvent.parse(e)
    expect(records.people.get('mike-lazaridis')).toBeDefined()
    expect(() => buildSnapshot(records, {}, '2026-01-01T00:00:00.000Z')).not.toThrow()
  })

  it('shows pinned companies and hides ones that meet no criterion', () => {
    const seed = SeedFile.parse(raw)
    const up = seed.companies.find((c) => c.id === 'upside-robotics')!
    expect(evaluateCompany(up, seed, {}).show).toBe(true)
    const bare = { ...up, pinned: undefined }
    const r = evaluateCompany(bare, seed, { venture: true })
    expect(r.show).toBe(false)
  })

  it('applies criteria: only companies passing a test are loaded', () => {
    const { shown, hidden } = seedToRecords(raw, { criteria: { minPeakHeadcount: 5000 } })
    expect(shown.map((s) => s.id).sort()).toEqual(['blackberry', 'finite-robotics', 'opentext', 'upside-robotics'])
    expect(hidden).toContain('kik')
  })
})

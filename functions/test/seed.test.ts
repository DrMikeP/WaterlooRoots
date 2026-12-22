import { describe, expect, it } from 'vitest'
import { buildSnapshot, isNameable } from '../src/model/records.js'
import { Company, CompanyEvent, PersonPublic, Role } from '../src/model/schema.js'
import { evaluateCompany } from '../src/seed/criteria.js'
import { SeedFile } from '../src/seed/schema.js'
import { seedToRecords } from '../src/seed/toRecords.js'
import { batch1, batch2, batch3 } from './fixtures/syntheticSeed.js'

const NOW = '2026-01-01T00:00:00.000Z'

describe('seed loader (synthetic batches)', () => {
  it('companyFacts fills gaps in earlier batches and rejects disagreements', () => {
    const facts = (extra: object) => ({ version: 9, retrievedAt: '2026-12-22', sources: { x: { label: 'x', url: 'https://example.com/x' } }, companies: [], people: [], companyFacts: [{ id: 'undated-co', sources: ['x'], ...extra }] })
    const { records } = seedToRecords([batch1(), batch2(), facts({ foundedYear: 2011 })], { now: NOW })
    expect(records.companies.get('undated-co')?.foundedYear).toBe(2011)
    expect(() => seedToRecords([batch1(), batch2(), facts({ foundedYear: 2011 }), facts({ foundedYear: 2012 })])).toThrow(/disagrees/)
    expect(() => seedToRecords([batch1(), { ...facts({}), companyFacts: [{ id: 'nope' }] }])).toThrow(/unknown company/)
  })
  it('sale price is a display criterion, so small sales stay hidden', () => {
    const { records, hidden } = seedToRecords([batch1(), batch2(), batch3()], { now: NOW })
    expect(records.companies.get('bought-co')).toBeDefined()
    expect(hidden.sort()).toEqual(['small-sale', 'tiny-shop'])
    for (const c of records.companies.values()) Company.parse(c)
  })
  it('loads batches together; support organizations are institutions, not companies', () => {
    const { records } = seedToRecords([batch1(), batch2(), batch3()], { now: NOW })
    expect(records.companies.get('hub')?.type).toBe('institution')
    expect(records.companies.get('closedco')).toMatchObject({ type: 'company', endYear: 2009, status: 'closed' })
    for (const c of records.companies.values()) Company.parse(c)
    expect(records.companies.size).toBe(4 + 8 + 2 + 12 + 2 + 20 - 2)
  })
  it('loads batches 1 and 2 together, with roles across batches', () => {
    const { records, hidden } = seedToRecords([batch1(), batch2()], { now: NOW })
    expect(hidden).toEqual(['tiny-shop'])
    expect(records.roles.get('cy-employee--bigco')).toBeDefined()
    for (const p of records.people.values()) PersonPublic.parse(p)
  })
  it('is valid: every fact names a known source and every role a known company', () => {
    expect(() => SeedFile.parse(batch1())).not.toThrow()
    expect(() => SeedFile.parse(batch3())).not.toThrow()
  })
  it('produces records that pass the app schemas, with named founders visible', () => {
    const { records } = seedToRecords(batch1(), { now: NOW })
    for (const c of records.companies.values()) Company.parse(c)
    for (const p of records.people.values()) { PersonPublic.parse(p); expect(isNameable(p)).toBe(true) }
    for (const r of records.roles.values()) Role.parse(r)
    for (const e of records.events.values()) CompanyEvent.parse(e)
    expect(records.people.get('ada-founder')).toBeDefined()
    expect(() => buildSnapshot(records, {}, NOW)).not.toThrow()
  })
  it('shows pinned companies and hides ones that meet no criterion', () => {
    const seed = SeedFile.parse(batch1())
    const robo = seed.companies.find((c) => c.id === 'robo-one')!
    expect(evaluateCompany(robo, seed, {}).show).toBe(true)
    expect(evaluateCompany({ ...robo, pinned: undefined }, seed, { venture: true }).show).toBe(false)
  })
  it('applies criteria: only companies passing a test are loaded', () => {
    const { shown, hidden } = seedToRecords([batch1(), batch2()], { criteria: { minPeakHeadcount: 5000 } })
    expect(shown.map((s) => s.id).sort()).toEqual(['bigco', 'hub', 'robo-one'])
    expect(hidden).toContain('tiny-shop')
  })
})

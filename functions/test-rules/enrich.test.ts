/** Company lookups and their approval against the local Firestore emulator, with a fake lookup and fake logo storage. */
import { getApps, initializeApp } from 'firebase-admin/app'
import { getFirestore, type Firestore } from 'firebase-admin/firestore'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { decideEnrichment, DAILY_LOOKUPS, enrichCompanies, listEnrichments, PER_RUN, type Ask, type Deps } from '../src/enrich/handlers.js'
import { FetchRefused } from '../src/enrich/safeFetch.js'
import { buildSnapshot } from '../src/model/records.js'
import { loadRecords } from '../src/model/store.js'

let db: Firestore
const now = new Date('2026-03-01T12:00:00Z')
const company = (slug: string, name: string, extra = {}) => ({ slug, name, type: 'company', updatedAt: '2026-01-01', aliases: [], formerNames: [], links: {}, sectors: [], ...extra })
beforeAll(() => {
  if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error('Run with the emulator: npm run test:rules')
  if (!getApps().length) initializeApp({ projectId: 'demo-waterlooroots' })
  db = getFirestore()
})
beforeEach(async () => {
  for (const c of ['companies', 'roles', 'enrichments', 'enrichmentUsage', 'people']) await db.recursiveDelete(db.collection(c))
  await db.doc('companies/maple-robotics').set(company('maple-robotics', 'Maple Robotics'))
  await db.doc('companies/oak-systems').set(company('oak-systems', 'Oak Systems', { links: { website: 'https://oak.example/' } }))
  await db.doc('companies/pine-labs').set(company('pine-labs', 'Pine Labs'))
})
const usage = { inputTokens: 1000, outputTokens: 100, searches: 2 }
const found: Ask = async (c) => ({ found: c.name === 'Pine Labs' ? { sources: [], confidence: 'low' } : { website: 'https://maple.example/', foundedYear: 2009, logoUrl: 'https://maple.example/logo.png', sources: ['https://maple.example/about'], confidence: 'high' }, usage })
const deps = (fail = false) => {
  const saved: string[] = []
  const d: Deps = {
    fetchLogo: async () => {
      if (fail) throw new FetchRefused('The logo is not a png, jpeg or webp image')
      return { bytes: Buffer.from([1]), contentType: 'image/png' }
    },
    saveLogo: async (id) => void saved.push(id),
  }
  return { d, saved }
}

describe('company lookups', () => {
  it('looks up only companies with no website and no earlier lookup, and queues suggestions', async () => {
    const r = await enrichCompanies(db, found, undefined, now)
    expect(r.results.map((x) => [x.companyId, x.outcome])).toEqual([['maple-robotics', 'suggested'], ['pine-labs', 'nothing-found']])
    expect(r.usage).toMatchObject({ lookups: 2, searches: 4, inputTokens: 2000 })
    expect((await enrichCompanies(db, found, undefined, now)).results).toEqual([])
    const list = await listEnrichments(db, now)
    expect(list.pending.map((p) => p.companyId)).toEqual(['maple-robotics'])
    expect(list.pending[0]).toMatchObject({ website: 'https://maple.example/', foundedYear: 2009, companyName: 'Maple Robotics' })
  })
  it('stops at the daily budget and at the per-run limit', async () => {
    await db.doc('enrichmentUsage/2026-03-01').set({ lookups: DAILY_LOOKUPS - 1 })
    const r = await enrichCompanies(db, found, ['maple-robotics', 'pine-labs'], now)
    expect(r.results.map((x) => x.outcome)).toEqual(['suggested', 'over-budget'])
    for (let i = 0; i < PER_RUN + 3; i++) await db.doc(`companies/c${i}`).set(company(`c${i}`, `C${i}`))
    await db.doc('enrichmentUsage/2026-03-02').set({ lookups: 0 })
    const next = await enrichCompanies(db, found, undefined, new Date('2026-03-02T12:00:00Z'))
    expect(next.results.length).toBe(PER_RUN)
  })
  it('records a failed lookup without stopping the rest', async () => {
    const flaky: Ask = async (c) => (c.name === 'Maple Robotics' ? Promise.reject(new Error('The lookup service answered 529')) : found(c))
    const r = await enrichCompanies(db, flaky, ['maple-robotics', 'pine-labs'], now)
    expect(r.results.map((x) => x.outcome)).toEqual(['failed', 'nothing-found'])
    expect((await db.doc('enrichments/maple-robotics').get()).exists).toBe(false)
  })
})

describe('approving a suggestion', () => {
  it('applies only the ticked parts and copies the logo into our storage', async () => {
    await enrichCompanies(db, found, ['maple-robotics'], now)
    const { d, saved } = deps()
    const r = await decideEnrichment(db, { companyId: 'maple-robotics', decision: 'approve', apply: { website: true, logo: true } }, 'admin@example.com', d, now)
    expect(r.applied).toEqual(['website', 'logo'])
    expect(saved).toEqual(['maple-robotics'])
    const c = (await db.doc('companies/maple-robotics').get()).data()!
    expect(c.links.website).toBe('https://maple.example/')
    expect(c.foundedYear).toBeUndefined()
    expect(c.logo).toMatchObject({ contentType: 'image/png' })
    expect((await db.doc('enrichments/maple-robotics').get()).get('state')).toBe('approved')
    await expect(decideEnrichment(db, { companyId: 'maple-robotics', decision: 'approve' }, 'a', d, now)).rejects.toThrow('not waiting')
  })
  it('still applies the rest when the logo cannot be fetched, and says why', async () => {
    await enrichCompanies(db, found, ['maple-robotics'], now)
    const r = await decideEnrichment(db, { companyId: 'maple-robotics', decision: 'approve', apply: { website: true, foundedYear: true, logo: true } }, 'a', deps(true).d, now)
    expect(r.applied).toEqual(['website', 'foundedYear'])
    expect(r.logoError).toContain('png, jpeg or webp')
  })
  it('rejecting changes nothing on the company, and approved data reaches the public snapshot', async () => {
    await enrichCompanies(db, found, ['maple-robotics', 'pine-labs'], now)
    await decideEnrichment(db, { companyId: 'maple-robotics', decision: 'reject' }, 'a', deps().d, now)
    expect((await db.doc('companies/maple-robotics').get()).get('links.website')).toBeUndefined()
    await db.doc('enrichments/maple-robotics').update({ state: 'pending' })
    await decideEnrichment(db, { companyId: 'maple-robotics', decision: 'approve', apply: { website: true, foundedYear: true, logo: true } }, 'a', deps().d, now)
    await db.doc('people/pat-person').set({ slug: 'pat-person', name: 'Pat Person', links: {}, status: 'founder', hiddenFromPublic: false, source: 'manual', createdBy: 'x', createdAt: '2026-01-01', updatedAt: '2026-01-01' })
    await db.doc('roles/pat-person--maple-robotics').set({ personId: 'pat-person', companyId: 'maple-robotics', kind: 'founder', titles: [], current: true, confirmed: true, addedBy: 'x' })
    const snap = buildSnapshot(await loadRecords(db))
    expect(snap.companies.find((c) => c.id === 'maple-robotics')).toMatchObject({ website: 'https://maple.example/', foundedYear: 2009, logo: true })
  })
})

/** Research API against the local Firestore emulator (`npm run test:rules`). */
import fs from 'node:fs'
import { getApps, initializeApp } from 'firebase-admin/app'
import { getFirestore, type Firestore } from 'firebase-admin/firestore'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { applyBatch, BatchError } from '../src/api/apply.js'
import { mergeSeeds } from '../src/seed/toRecords.js'
import { ApiAuthError, authenticate, createKey, DAILY_LIMIT, listKeys, revokeKey } from '../src/api/keys.js'

let db: Firestore
beforeAll(() => {
  if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error('Run with the emulator: npm run test:rules')
  if (!getApps().length) initializeApp({ projectId: 'demo-waterlooroots' })
  db = getFirestore()
})
beforeEach(async () => {
  for (const c of ['people', 'companies', 'roles', 'hires', 'publicGraph', 'companyEvents', 'apiKeys', 'apiLog']) await db.recursiveDelete(db.collection(c))
})

const seedDir = new URL('../../docs/seed/waterloo/', import.meta.url)
const seedFiles = fs.readdirSync(seedDir).filter((f) => /^seed-v\d\.json$/.test(f)).sort()
/** The seed files share source keys, so they go in as one self-contained batch. */
const wholeSeed = () => mergeSeeds(seedFiles.map((f) => JSON.parse(fs.readFileSync(new URL(f, seedDir), 'utf8'))))
const src = { s1: { label: 'Example', url: 'https://example.com/a' } }

describe('API keys', () => {
  it('stores only a hash, authenticates, counts, limits and revokes', async () => {
    const { key, id } = await createKey(db, 'laptop', 'admin@example.com')
    expect(JSON.stringify((await db.doc(`apiKeys/${id}`).get()).data())).not.toContain(key)
    expect((await authenticate(db, `Bearer ${key}`)).label).toBe('laptop')
    await expect(authenticate(db, 'Bearer wr_nope_nope_nope_nope_nope')).rejects.toBeInstanceOf(ApiAuthError)
    await expect(authenticate(db, undefined)).rejects.toBeInstanceOf(ApiAuthError)
    await db.doc(`apiKeys/${id}`).update({ usesToday: DAILY_LIMIT, day: new Date().toISOString().slice(0, 10) })
    await expect(authenticate(db, `Bearer ${key}`)).rejects.toMatchObject({ status: 429 })
    await db.doc(`apiKeys/${id}`).update({ usesToday: 0 })
    await revokeKey(db, id)
    await expect(authenticate(db, `Bearer ${key}`)).rejects.toMatchObject({ status: 401 })
    expect((await listKeys(db))[0]).toMatchObject({ label: 'laptop', revoked: true })
  })
})

describe('applying batches', () => {
  it('loads the whole seed, and loading it again changes nothing', async () => {
    await applyBatch(db, wholeSeed(), 'test')
    const first = (await db.collection('companies').get()).size
    expect(first).toBeGreaterThanOrEqual(50)
    const pub = JSON.parse((await db.doc('publicGraph/current').get()).get('json'))
    expect(pub.companies.length).toBe(first)
    const r = await applyBatch(db, wholeSeed(), 'test')
    expect(r.newCompanies).toEqual([])
    expect(r.updatedCompanies).toEqual([])
    expect((await db.collection('companies').get()).size).toBe(first)
  })

  it('fills missing facts on existing companies, keeps existing ones unless replace is set, and logs it', async () => {
    await applyBatch(db, wholeSeed(), 'test')
    const missing = (await db.collection('companies').get()).docs.find((d) => !d.get('foundedYear'))!
    const r = await applyBatch(db, { sources: src, companyFacts: [{ id: missing.id, foundedYear: 2003, hqCity: 'Kitchener', sources: ['s1'] }] }, 'agent-1')
    expect(r.updatedCompanies).toEqual([missing.id])
    let doc = (await db.doc(`companies/${missing.id}`).get()).data()!
    expect(doc.foundedYear).toBe(2003)
    expect(doc.links.custom.some((c: { url: string }) => c.url === 'https://example.com/a')).toBe(true)
    await applyBatch(db, { sources: src, companyFacts: [{ id: missing.id, foundedYear: 1999, sources: ['s1'] }] }, 'agent-1')
    expect((await db.doc(`companies/${missing.id}`).get()).get('foundedYear')).toBe(2003)
    await applyBatch(db, { sources: src, companyFacts: [{ id: missing.id, foundedYear: 1999, sources: ['s1'] }] }, 'agent-1', { replace: true })
    expect((await db.doc(`companies/${missing.id}`).get()).get('foundedYear')).toBe(1999)
    doc = (await db.collection('apiLog').orderBy('at', 'desc').limit(1).get()).docs[0].data()
    expect(doc.by).toBe('agent-1')
  })

  it('adds a new company that meets the criteria and reports one that does not', async () => {
    const co = (id: string, extra: object) => ({ id, name: id, status: 'active', sources: ['s1'], ...extra })
    const r = await applyBatch(db, { sources: src, companies: [co('big-co', { headcount: { peak: 400, source: 's1' } }), co('tiny-co', {})] }, 'agent-1')
    expect(r.newCompanies).toEqual(['big-co'])
    expect(r.notStored).toEqual(['tiny-co'])
    expect((await db.doc('companies/big-co').get()).get('headcount')).toBe(400)
    expect((await db.doc('companies/tiny-co').get()).exists).toBe(false)
  })

  it('refuses LinkedIn sources, unknown companies and bad shapes without changing anything', async () => {
    await expect(applyBatch(db, { sources: { s1: { label: 'LI', url: 'https://www.linkedin.com/in/x' } }, companies: [] }, 'a')).rejects.toBeInstanceOf(BatchError)
    await expect(applyBatch(db, { sources: src, companyFacts: [{ id: 'nope', foundedYear: 2000, sources: ['s1'] }] }, 'a')).rejects.toBeInstanceOf(BatchError)
    await expect(applyBatch(db, { sources: { s1: { label: 'x', url: 'http://insecure.example' } } }, 'a')).rejects.toBeInstanceOf(BatchError)
    await expect(applyBatch(db, 'garbage', 'a')).rejects.toBeInstanceOf(BatchError)
    expect((await db.collection('companies').get()).size).toBe(0)
  })
})

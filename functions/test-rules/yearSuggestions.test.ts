/** Founding-year suggestions against the local Firestore emulator (`npm run test:rules`). */
import { getApps, initializeApp } from 'firebase-admin/app'
import { getFirestore, type Firestore } from 'firebase-admin/firestore'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { listYearSuggestions, resolveYearSuggestion, suggestYear } from '../src/claims/yearSuggestions.js'

let db: Firestore
beforeAll(() => {
  if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error('Run with the emulator: npm run test:rules')
  if (!getApps().length) initializeApp({ projectId: 'demo-waterlooroots' })
  db = getFirestore()
})
beforeEach(async () => {
  for (const c of ['companies', 'yearSuggestions', 'addRequestLimits']) await db.recursiveDelete(db.collection(c))
  await db.doc('companies/acme').set({ name: 'Acme', slug: 'acme', updatedAt: 'x' })
  await db.doc('companies/old').set({ name: 'Old', slug: 'old', foundedYear: 1999, updatedAt: 'x' })
})

describe('founding year suggestions', () => {
  it('queues a suggestion, rejects bad input, and accepting fills the blank', async () => {
    await suggestYear(db, { companyId: 'acme', year: 2004, source: 'https://example.com/a' })
    await expect(suggestYear(db, { companyId: 'acme', year: 1500 })).rejects.toThrow()
    await expect(suggestYear(db, { companyId: 'acme', year: 2004, source: 'https://www.linkedin.com/company/acme' })).rejects.toThrow()
    await expect(suggestYear(db, { companyId: 'old', year: 2001 })).rejects.toThrow(/already/)
    await expect(suggestYear(db, { companyId: 'nope', year: 2001 })).rejects.toThrow()
    await suggestYear(db, { companyId: 'acme', year: 2005, website: 'bot' }) // honeypot: pretend it worked, store nothing
    const rows = await listYearSuggestions(db)
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ companyName: 'Acme', year: 2004 })
    await resolveYearSuggestion(db, rows[0].id, 'accept', 'boss@example.com')
    expect((await db.doc('companies/acme').get()).get('foundedYear')).toBe(2004)
    expect(await listYearSuggestions(db)).toHaveLength(0)
  })
  it('stops queueing after five open suggestions for one company', async () => {
    for (let i = 0; i < 8; i++) await suggestYear(db, { companyId: 'acme', year: 2000 + i })
    expect(await listYearSuggestions(db)).toHaveLength(5)
  })
})

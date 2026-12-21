/** "Add myself" requests against the local Firestore emulator (`npm run test:rules`). */
import { getApps, initializeApp } from 'firebase-admin/app'
import { getFirestore, type Firestore } from 'firebase-admin/firestore'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { AddRequestError, DAILY_ADD_REQUESTS, listAddRequests, resolveAddRequest, submitAddRequest } from '../src/claims/addRequests.js'

let db: Firestore
beforeAll(() => {
  if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error('Run with the emulator: npm run test:rules')
  if (!getApps().length) initializeApp({ projectId: 'demo-waterlooroots' })
  db = getFirestore()
})
beforeEach(async () => {
  for (const c of ['addRequests', 'addRequestLimits']) await db.recursiveDelete(db.collection(c))
})

const good = { name: 'Pat Example', email: 'Pat@Example.com', note: 'Firmware, 2009-2012', companyId: 'aeryon-labs' }

describe('add myself', () => {
  it('stores a request, lists it, and resolves it', async () => {
    await submitAddRequest(db, good)
    await submitAddRequest(db, { ...good, companyId: undefined, fromId: 'a', toId: 'b', linkedinUrl: 'https://www.linkedin.com/in/pat' })
    const rows = await listAddRequests(db)
    expect(rows).toHaveLength(2)
    expect(rows[0].email).toBe('pat@example.com')
    expect(rows.some((r) => r.fromId === 'a' && r.toId === 'b')).toBe(true)
    await resolveAddRequest(db, rows[0].id, 'done', 'admin@example.com')
    expect((await listAddRequests(db))[1].status).toBe('done')
    await expect(resolveAddRequest(db, 'nope', 'done', 'x')).rejects.toBeInstanceOf(AddRequestError)
    await expect(resolveAddRequest(db, rows[0].id, 'maybe', 'x')).rejects.toBeInstanceOf(AddRequestError)
  })
  it('refuses bad input and says why', async () => {
    await expect(submitAddRequest(db, { ...good, email: 'nope' })).rejects.toThrow(/email/)
    await expect(submitAddRequest(db, { ...good, name: '' })).rejects.toThrow(/name/)
    await expect(submitAddRequest(db, { ...good, companyId: undefined })).rejects.toThrow(/which company/)
    await expect(submitAddRequest(db, { ...good, linkedinUrl: 'https://evil.example/x' })).rejects.toThrow(/LinkedIn/)
    await expect(submitAddRequest(db, { ...good, note: 'x'.repeat(801) })).rejects.toThrow(/too long/)
    expect(await listAddRequests(db)).toHaveLength(0)
  })
  it('ignores bots that fill the hidden field, and caps open requests per email and per day', async () => {
    await submitAddRequest(db, { ...good, website: 'http://spam.example' })
    expect(await listAddRequests(db)).toHaveLength(0)
    for (let i = 0; i < 3; i++) await submitAddRequest(db, good)
    await expect(submitAddRequest(db, good)).rejects.toMatchObject({ code: 'resource-exhausted' })
    const day = new Date().toISOString().slice(0, 10)
    await db.doc(`addRequestLimits/${day}`).set({ n: DAILY_ADD_REQUESTS })
    await expect(submitAddRequest(db, { ...good, email: 'other@example.com' })).rejects.toMatchObject({ code: 'resource-exhausted' })
  })
})

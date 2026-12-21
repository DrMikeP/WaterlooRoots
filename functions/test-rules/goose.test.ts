/** Goose runs from the admin page, against the local Firestore emulator (`npm run test:rules`). */
import { getApps, initializeApp } from 'firebase-admin/app'
import { getFirestore, type Firestore } from 'firebase-admin/firestore'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { listQueue } from '../src/api/queue.js'
import { DAILY_ORGS, GooseError, listGooseRuns, runGoose } from '../src/seed/gooseRun.js'

let db: Firestore
beforeAll(() => {
  if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error('Run with the emulator: npm run test:rules')
  if (!getApps().length) initializeApp({ projectId: 'demo-waterlooroots' })
  db = getFirestore()
})
beforeEach(async () => {
  for (const c of ['companies', 'gooseRuns', 'apiQueue', 'apiLog', 'apiKeys', 'publicGraph']) await db.recursiveDelete(db.collection(c))
  for (const n of ['alpha', 'beta', 'gamma']) await db.doc(`companies/${n}`).set({ name: n.toUpperCase(), type: 'company', status: 'active', variants: [], createdAt: '2026-01-01T00:00:00.000Z' })
})

const found = async (c: { name: string }) => (c.name === 'GAMMA' ? { sources: [] } : { sources: [{ label: 'Wiki', url: 'https://en.wikipedia.org/wiki/' + c.name }], foundedYear: 2001 })

describe('Goose from the admin page', () => {
  it('looks up the gaps, records progress, and queues what it found for review', async () => {
    const r = await runGoose(db, { limit: 5, by: 'admin@example.com', research: found })
    expect(r.status).toBe('done')
    expect(r.done).toBe(3)
    expect(r.found).toBe(2)
    expect(r.message).toMatch(/Research queue/)
    expect((await listQueue(db)).length).toBe(1)
    const l = await listGooseRuns(db)
    expect(l.runs[0].status).toBe('done')
    expect(l.gaps).toBeGreaterThan(0)
  })
  it('counts a failed lookup and carries on', async () => {
    const r = await runGoose(db, { limit: 5, by: 'a', research: async (c) => { if (c.name === 'BETA') throw new Error('boom'); return found(c) } })
    expect(r.failed).toBe(1)
    expect(r.done).toBe(3)
  })
  it('refuses odd batch sizes, a second run at once, and going over the daily limit', async () => {
    await expect(runGoose(db, { limit: 7, by: 'a', research: found })).rejects.toBeInstanceOf(GooseError)
    await db.collection('gooseRuns').add({ status: 'running', startedAt: new Date().toISOString(), total: 5, done: 0 })
    await expect(runGoose(db, { limit: 5, by: 'a', research: found })).rejects.toThrow(/already going/)
    await db.recursiveDelete(db.collection('gooseRuns'))
    await db.collection('gooseRuns').add({ status: 'done', startedAt: new Date().toISOString(), total: DAILY_ORGS - 2 })
    await expect(runGoose(db, { limit: 5, by: 'a', research: found })).rejects.toMatchObject({ code: 'resource-exhausted' })
  })
  it('does not show an old run that never finished as still running', async () => {
    await db.collection('gooseRuns').add({ status: 'running', startedAt: new Date(Date.now() - 3600_000).toISOString(), total: 5, done: 1 })
    expect((await listGooseRuns(db)).runs[0].status).toBe('failed')
  })
})

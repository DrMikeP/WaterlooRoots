/** Publish preview, history, and "approving never publishes", against the local Firestore emulator (`npm run test:rules`). */
import { getApps, initializeApp } from 'firebase-admin/app'
import { getFirestore, type Firestore } from 'firebase-admin/firestore'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { publish, updateCompany } from '../src/admin/handlers.js'
import { previewPublish, publishHistory } from '../src/admin/publishPreview.js'
import { applyBatch } from '../src/api/apply.js'

let db: Firestore
beforeAll(() => {
  if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error('Run with the emulator: npm run test:rules')
  if (!getApps().length) initializeApp({ projectId: 'demo-waterlooroots' })
  db = getFirestore()
})
beforeEach(async () => {
  for (const c of ['people', 'companies', 'roles', 'hires', 'publicGraph', 'companyEvents', 'publishLog', 'apiLog', 'funds', 'investments', 'fundRoles']) await db.recursiveDelete(db.collection(c))
})

const batch = (id: string, name: string, year: number) => ({
  version: 1,
  retrievedAt: '2026-12-21T00:00:00.000Z',
  sources: { s1: { label: 'Example', url: 'https://example.com/a' } },
  companies: [{ id, name, foundedYear: year, status: 'active', sectors: [], events: [], sources: ['s1'], headcount: { peak: 120, source: 's1' } }],
  people: [],
  companyFacts: [],
})

describe('publishing', () => {
  it('approving a batch does not publish; the preview lists what would change, and publishing logs it', async () => {
    const r = await applyBatch(db, batch('acme', 'Acme Robotics', 2001), 'tester', {}, {} as never)
    expect(r.newCompanies).toContain('acme')
    expect((await db.doc('publicGraph/current').get()).exists).toBe(false)

    const first = await previewPublish(db)
    expect(first.live).toBeNull()
    expect(first.changes.some((c) => c.kind === 'company' && c.id === 'acme' && c.change === 'added')).toBe(true)
    expect(first.total.added).toBeGreaterThan(0)

    await publish(db, 'boss@example.com')
    const after = await previewPublish(db)
    expect(after.live?.companies).toBe(after.after.companies)
    expect(after.changes).toEqual([])

    // A new fact on a live company shows up as a change to that company, naming the field.
    await db.doc('companies/acme').update({ foundedYear: 1999, updatedAt: new Date().toISOString() })
    const p = await previewPublish(db)
    expect(p.changes).toEqual([{ kind: 'company', id: 'acme', name: 'Acme Robotics', change: 'changed', fields: ['foundedYear'] }])

    const h = await publishHistory(db)
    expect(h).toHaveLength(1)
    expect(h[0]).toMatchObject({ by: 'boss@example.com' })
  })
  it('a company switched off the public map is left out of the snapshot, and facts can be edited by hand', async () => {
    await applyBatch(db, batch('acme', 'Acme Robotics', 2001), 'tester', {}, {} as never)
    await updateCompany(db, 'acme', { foundedYear: 2003, hqCity: 'Kitchener' })
    expect((await db.doc('companies/acme').get()).get('foundedYear')).toBe(2003)
    await expect(updateCompany(db, 'acme', { foundedYear: 12 })).rejects.toThrow()
    await updateCompany(db, 'acme', { hidden: true })
    await publish(db, 'a@b.c')
    expect(JSON.parse((await db.doc('publicGraph/current').get()).get('json')).companies).toHaveLength(0)
    await updateCompany(db, 'acme', { hidden: false })
    await publish(db, 'a@b.c')
    expect(JSON.parse((await db.doc('publicGraph/current').get()).get('json')).companies).toHaveLength(1)
  })
  it('operating status from a batch or an admin reaches the snapshot', async () => {
    await applyBatch(db, batch('acme', 'Acme Robotics', 2001), 'tester', {}, {} as never)
    await applyBatch(db, { sources: { s1: { label: 'Example', url: 'https://example.com/a' } }, companyFacts: [{ id: 'acme', operating: 'operating', sources: ['s1'] }] }, 'tester', {}, {} as never)
    await publish(db, 'a@b.c')
    expect(JSON.parse((await db.doc('publicGraph/current').get()).get('json')).companies[0].status).toBe('operating')
    await updateCompany(db, 'acme', { lifeStatus: 'closed' })
    await publish(db, 'a@b.c')
    expect(JSON.parse((await db.doc('publicGraph/current').get()).get('json')).companies[0].status).toBe('closed')
  })
})

/** Founder tagging against the local Firestore emulator. Made-up people only. */
import { getApps, initializeApp } from 'firebase-admin/app'
import { getFirestore, type Firestore } from 'firebase-admin/firestore'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { ClaimError, getClaimDraft } from '../src/claims/handlers.js'
import { answerNotice, founderCompanies, myNotices, newLinkFor, tagTeammates, taggedBy } from '../src/claims/team.js'
import { buildSnapshot, redactUnclaimed, isNameable } from '../src/model/records.js'
import { loadRecords } from '../src/model/store.js'

let db: Firestore
const now = '2026-01-01T00:00:00.000Z'
const person = (name: string, status = 'unclaimed') => ({ slug: name.toLowerCase().replace(/ /g, '-'), name, links: {}, status, hiddenFromPublic: false, source: 'manual', createdBy: 'x', createdAt: now, updatedAt: now })
beforeAll(() => {
  if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error('Run with the emulator: npm run test:rules')
  if (!getApps().length) initializeApp({ projectId: 'demo-waterlooroots' })
  db = getFirestore()
})
beforeEach(async () => {
  for (const c of ['people', 'companies', 'roles', 'hires', 'claimInvites', 'companyEvents', 'notices', 'outbox', 'referralLog', 'founderQuota']) await db.recursiveDelete(db.collection(c))
  await db.doc('people/fran-founder').set(person('Fran Founder', 'founder'))
  await db.doc('people/nina-network').set(person('Nina Network', 'network'))
  await db.doc('companies/maple-robotics').set({ slug: 'maple-robotics', name: 'Maple Robotics', type: 'company', updatedAt: now, aliases: [], formerNames: [], links: {}, sectors: [] })
  await db.doc('companies/oak-systems').set({ slug: 'oak-systems', name: 'Oak Systems', type: 'company', updatedAt: now, aliases: [], formerNames: [], links: {}, sectors: [] })
  await db.doc('roles/fran-founder--maple-robotics').set({ personId: 'fran-founder', companyId: 'maple-robotics', kind: 'founder', titles: [], current: false, confirmed: true, addedBy: 'x' })
})
const origin = 'https://waterlooroots.web.app'

describe('founder tagging', () => {
  it('only confirmed founders of the company can tag', async () => {
    await expect(tagTeammates(db, 'nina-network', { companyId: 'maple-robotics', people: [{ name: 'Sam Smith' }] }, origin)).rejects.toBeInstanceOf(ClaimError)
    await expect(tagTeammates(db, 'fran-founder', { companyId: 'oak-systems', people: [{ name: 'Sam Smith' }] }, origin)).rejects.toBeInstanceOf(ClaimError)
    await db.doc('roles/fran-founder--maple-robotics').update({ confirmed: false })
    await expect(tagTeammates(db, 'fran-founder', { companyId: 'maple-robotics', people: [{ name: 'Sam Smith' }] }, origin)).rejects.toBeInstanceOf(ClaimError)
    expect(await founderCompanies(db, 'fran-founder')).toEqual([])
  })
  it('creates unclaimed people with a working personal link, counted but not named publicly', async () => {
    const [r] = await tagTeammates(db, 'fran-founder', { companyId: 'maple-robotics', people: [{ name: 'Sam Smith', title: 'Engineer', startYear: 2012, endYear: 2015 }] }, origin)
    expect(r).toMatchObject({ name: 'Sam Smith', outcome: 'link' })
    const token = r.link!.slice(`${origin}/claim/`.length)
    const draft = await getClaimDraft(db, token)
    expect(draft.name).toBe('Sam Smith')
    expect(draft.roles).toMatchObject([{ companyName: 'Maple Robotics', titles: ['Engineer'], startYear: 2012, endYear: 2015 }])
    expect(await taggedBy(db, 'fran-founder', 'maple-robotics')).toEqual([{ personId: 'sam-smith', name: 'Sam Smith', claimed: false }])
    const rec = await loadRecords(db)
    const snap = redactUnclaimed(buildSnapshot(rec), (id) => isNameable(rec.people.get(id)!))
    expect(snap.companies.find((c) => c.id === 'maple-robotics')!.stats.unclaimed).toBe(1) // Sam; Fran is a member, so named
    expect(JSON.stringify(snap)).not.toContain('Sam Smith')
  })
  it('queues exactly one referral email per address, ever, and caps the daily total', async () => {
    const people = [{ name: 'Sam Smith', email: 'Sam@Example.com' }]
    expect((await tagTeammates(db, 'fran-founder', { companyId: 'maple-robotics', people }, origin))[0].outcome).toBe('email-queued')
    const mail = await db.collection('outbox').get()
    expect(mail.size).toBe(1)
    expect(mail.docs[0].data()).toMatchObject({ kind: 'claim-referral', to: 'sam@example.com', fromName: 'Fran Founder', state: 'queued' })
    // A different person tagged with the same address: no second email, a link instead.
    const again = await tagTeammates(db, 'fran-founder', { companyId: 'maple-robotics', people: [{ name: 'Samuel Smith', email: 'sam@example.com' }] }, origin)
    expect(again[0].outcome).toBe('link')
    expect((await db.collection('outbox').get()).size).toBe(1)
    const many = Array.from({ length: 20 }, (_, i) => ({ name: `Person Number${String.fromCharCode(97 + i)}`, email: `p${i}@example.com` }))
    await expect(tagTeammates(db, 'fran-founder', { companyId: 'maple-robotics', people: many }, origin)).rejects.toThrow(/at most 20/)
  })
  it('gives two same-named strangers separate profiles, and does not double-tag the same person', async () => {
    await db.doc('people/sam-smith').set(person('Sam Smith'))
    await db.doc('roles/sam-smith--oak-systems').set({ personId: 'sam-smith', companyId: 'oak-systems', kind: 'employee', titles: [], current: false, confirmed: true, addedBy: 'x' })
    const [a] = await tagTeammates(db, 'fran-founder', { companyId: 'maple-robotics', people: [{ name: 'Sam Smith' }] }, origin)
    expect(a.personId).toBe('sam-smith-2')
    const [b] = await tagTeammates(db, 'fran-founder', { companyId: 'maple-robotics', people: [{ name: 'Sam Smith' }] }, origin)
    expect(b).toMatchObject({ personId: 'sam-smith-2', outcome: 'already-tagged' })
  })
  it('notifies an existing member, who confirms or declines with one tap', async () => {
    const [r] = await tagTeammates(db, 'fran-founder', { companyId: 'maple-robotics', people: [{ name: 'Nina Network', title: 'Designer' }] }, origin)
    expect(r.outcome).toBe('notified')
    expect((await db.doc('roles/nina-network--maple-robotics').get()).get('confirmed')).toBe(false)
    const [n] = await myNotices(db, 'nina-network')
    expect(n).toMatchObject({ byName: 'Fran Founder', companyName: 'Maple Robotics' })
    await expect(answerNotice(db, 'fran-founder', n.id, true)).rejects.toBeInstanceOf(ClaimError)
    await answerNotice(db, 'nina-network', n.id, true)
    expect((await db.doc('roles/nina-network--maple-robotics').get()).data()).toMatchObject({ confirmed: true, confirmedBy: 'nina-network' })
    expect(await myNotices(db, 'nina-network')).toEqual([])
  })
  it('lets the tagging founder mint a new link for an unclaimed person only', async () => {
    const [r] = await tagTeammates(db, 'fran-founder', { companyId: 'maple-robotics', people: [{ name: 'Sam Smith' }] }, origin)
    expect((await newLinkFor(db, 'fran-founder', r.personId, origin)).link).toMatch(/\/claim\//)
    await expect(newLinkFor(db, 'nina-network', r.personId, origin)).rejects.toBeInstanceOf(ClaimError)
    await expect(newLinkFor(db, 'fran-founder', 'nina-network', origin)).rejects.toBeInstanceOf(ClaimError)
  })
})

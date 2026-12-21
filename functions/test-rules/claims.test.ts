/** Claim links against the local Firestore emulator. Made-up people only. */
import { getApps, initializeApp } from 'firebase-admin/app'
import { getFirestore, type Firestore } from 'firebase-admin/firestore'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { ClaimError, createClaimInvite, draftFor, getClaimDraft, hashToken, linkAccount, submitClaim, submitOwnProfile } from '../src/claims/handlers.js'
import { saveRecords } from '../src/model/store.js'
import { graphToRecords } from '../src/model/records.js'

let db: Firestore
beforeAll(() => {
  if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error('Run with the emulator: npm run test:rules')
  if (!getApps().length) initializeApp({ projectId: 'demo-waterlooroots' })
  db = getFirestore()
})
beforeEach(async () => {
  for (const c of ['people', 'companies', 'roles', 'hires', 'claimInvites', 'companyEvents', 'funds', 'investments']) await db.recursiveDelete(db.collection(c))
  const now = '2026-01-01T00:00:00.000Z'
  await db.doc('people/ada').set({ slug: 'ada', name: 'Ada Example', links: {}, status: 'unclaimed', hiddenFromPublic: true, source: 'linkedin-pdf', createdBy: 'x', createdAt: now, updatedAt: now })
  await db.doc('people/bo').set({ slug: 'bo', name: 'Bo Sample', links: {}, status: 'unclaimed', hiddenFromPublic: true, source: 'linkedin-pdf', createdBy: 'x', createdAt: now, updatedAt: now })
  for (const [id, name] of [['maple-robotics', 'Maple Robotics'], ['oak-systems', 'Oak Systems']]) await db.doc(`companies/${id}`).set({ slug: id, name, type: 'company', updatedAt: now, aliases: [], formerNames: [], links: {}, sectors: [] })
  await db.doc('roles/ada--maple-robotics').set({ personId: 'ada', companyId: 'maple-robotics', kind: 'employee', titles: ['Engineer'], startYear: 2010, endYear: 2014, current: false, confirmed: true, addedBy: 'x' })
  await db.doc('roles/ada--oak-systems').set({ personId: 'ada', companyId: 'oak-systems', kind: 'employee', titles: ['Wrong job'], startYear: 2015, current: true, confirmed: true, addedBy: 'x' })
  await db.doc('roles/bo--maple-robotics').set({ personId: 'bo', companyId: 'maple-robotics', kind: 'employee', titles: [], current: false, confirmed: true, addedBy: 'x' })
})

describe('claim links', () => {
  it('stores only a hash, and shows the draft of that one person', async () => {
    const { token } = await createClaimInvite(db, 'ada', 'boss@example.com', 'admin')
    expect((await db.doc(`claimInvites/${hashToken(token)}`).get()).exists).toBe(true)
    expect((await db.doc(`claimInvites/${token}`).get()).exists).toBe(false)
    const d = await getClaimDraft(db, token)
    expect(d.name).toBe('Ada Example')
    expect(d.roles.map((r) => r.companyName)).toEqual(['Oak Systems', 'Maple Robotics'])
    expect(JSON.stringify(d)).not.toContain('Bo Sample')
  })
  it('rejects unknown, malformed and expired links', async () => {
    await expect(getClaimDraft(db, 'x'.repeat(43))).rejects.toBeInstanceOf(ClaimError)
    await expect(getClaimDraft(db, 42)).rejects.toBeInstanceOf(ClaimError)
    const { token } = await createClaimInvite(db, 'ada', 'boss@example.com', 'admin', new Date('2020-01-01'))
    await expect(getClaimDraft(db, token)).rejects.toThrow(/expired/)
  })
  it('applies fixes, adds unconfirmed jobs with new companies, and marks the profile claimed', async () => {
    const { token } = await createClaimInvite(db, 'ada', 'boss@example.com', 'admin')
    await submitClaim(db, token, {
      headline: 'Builder',
      removeRoleIds: ['ada--oak-systems'],
      edits: { 'ada--maple-robotics': { titles: ['Lead Engineer'], endYear: 2015 } },
      add: [{ company: 'Birch Labs Inc.', title: 'Founder', kind: 'founder', startYear: 2016, current: true }],
    })
    expect((await db.doc('roles/ada--oak-systems').get()).exists).toBe(false)
    expect((await db.doc('roles/ada--maple-robotics').get()).data()).toMatchObject({ titles: ['Lead Engineer'], endYear: 2015, confirmed: true })
    expect((await db.doc('roles/ada--birch-labs').get()).data()).toMatchObject({ kind: 'founder', confirmed: false, addedBy: 'claim:ada' })
    expect((await db.doc('companies/birch-labs').get()).get('name')).toBe('Birch Labs')
    expect((await db.doc('people/ada').get()).data()).toMatchObject({ status: 'network', headline: 'Builder', hiddenFromPublic: true })
    expect((await db.doc('people/ada').get()).get('claimedAt')).toBeTruthy()
    await expect(getClaimDraft(db, token)).rejects.toThrow(/already been claimed/)
  })
  it("cannot touch someone else's jobs", async () => {
    const { token } = await createClaimInvite(db, 'ada', 'boss@example.com', 'admin')
    await expect(submitClaim(db, token, { removeRoleIds: ['bo--maple-robotics'] })).rejects.toBeInstanceOf(ClaimError)
    expect((await db.doc('roles/bo--maple-robotics').get()).exists).toBe(true)
    expect((await db.doc('people/ada').get()).get('claimedAt')).toBeUndefined()
  })
  it('re-importing never overwrites a claimed profile or its jobs', async () => {
    const { token } = await createClaimInvite(db, 'ada', 'boss@example.com', 'admin')
    await submitClaim(db, token, { removeRoleIds: ['ada--oak-systems'] })
    const g = {
      people: [{ id: 'ada', name: 'Ada Example', isFounder: false, stats: { connections: 0, cofounders: 0, companiesFounded: 0, rootsOf: 0 } }],
      companies: [{ id: 'oak-systems', name: 'Oak Systems', variants: [], type: 'company', stats: { alumni: 0, founderFactory: 0 } }],
      memberships: [{ personId: 'ada', companyId: 'oak-systems', kind: 'employee', titles: ['Wrong job'], current: true }],
      links: [], spinouts: [], otherRoles: [], education: [], lineage: [], primaryParent: {}, activeYears: {}, connectors: {}, events: {},
    }
    const res = await saveRecords(db, graphToRecords(g as never, 'import', undefined, { hidden: true }))
    expect(res.skipped.join()).toMatch(/claimed/)
    expect((await db.doc('roles/ada--oak-systems').get()).exists).toBe(false)
  })
})

describe('keeping a profile with an account', () => {
  const claimsSet: Record<string, Record<string, unknown> | null> = {}
  const auth = {
    getUser: async () => ({ customClaims: { admin: true } as Record<string, unknown> }),
    setCustomUserClaims: async (uid: string, c: Record<string, unknown> | null) => void (claimsSet[uid] = c),
  }
  const ada = { uid: 'u-ada', email: 'Ada@Example.com', verified: true }
  it('links a verified email after the profile is claimed, keeping other claims', async () => {
    const { token } = await createClaimInvite(db, 'ada', 'boss@example.com', 'admin')
    await expect(linkAccount(db, auth, ada, token)).rejects.toThrow(/Confirm your profile first/)
    await submitClaim(db, token, {})
    await expect(linkAccount(db, auth, { ...ada, verified: false }, token)).rejects.toBeInstanceOf(ClaimError)
    expect(await linkAccount(db, auth, ada, token)).toEqual({ personId: 'ada', tier: 'network' })
    expect(claimsSet['u-ada']).toEqual({ admin: true, personId: 'ada', tier: 'network' })
    expect((await db.doc('people_private/ada').get()).get('email')).toBe('ada@example.com')
    await linkAccount(db, auth, ada, token) // same account again is fine
    await expect(linkAccount(db, auth, { ...ada, uid: 'someone-else' }, token)).rejects.toThrow(/already linked/)
  })
  it('stops linking a week after the claim', async () => {
    const { token } = await createClaimInvite(db, 'ada', 'boss@example.com', 'admin')
    await submitClaim(db, token, {}, new Date('2026-01-01'))
    await expect(linkAccount(db, auth, ada, token, new Date('2026-01-10'))).rejects.toThrow(/no longer/)
  })
  it('lets a linked member edit only their own profile later, without changing their tier', async () => {
    await db.doc('people/ada').update({ status: 'founder' })
    await submitOwnProfile(db, 'ada', { headline: 'Updated', removeRoleIds: ['ada--oak-systems'] })
    expect((await db.doc('people/ada').get()).data()).toMatchObject({ status: 'founder', headline: 'Updated' })
    await expect(submitOwnProfile(db, 'ada', { removeRoleIds: ['bo--maple-robotics'] })).rejects.toBeInstanceOf(ClaimError)
    expect((await draftFor(db, 'ada')).roles.map((r) => r.companyName)).toEqual(['Maple Robotics'])
  })
})

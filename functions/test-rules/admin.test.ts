/**
 * Admin operations against the local Firestore emulator (`npm run test:rules`).
 * Made-up people only.
 */
import { getApps, initializeApp } from 'firebase-admin/app'
import { getFirestore, type Firestore } from 'firebase-admin/firestore'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { AdminError, deleteEvent, deleteFund, deleteInvestment, isAllowedAdmin, listFunds, saveFund, saveInvestment, listAdmins, listCompanies, listPeople, overview, parsePdfs, previewImport, publish, removeAdmin, saveEvent, setPublicSource, saveImport, setPeopleHidden } from '../src/admin/handlers.js'
import { parseLinkedInProfile } from '../src/importer/linkedinPdf.js'
import { profile, toPdf } from '../test/fixtures.js'

let db: Firestore
beforeAll(() => {
  if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error('Run with the emulator: npm run test:rules')
  if (!getApps().length) initializeApp({ projectId: 'demo-waterlooroots' })
  db = getFirestore()
})
beforeEach(async () => {
  for (const c of ['people', 'companies', 'roles', 'hires', 'publicGraph', 'admins', 'companyEvents', 'funds', 'investments']) await db.recursiveDelete(db.collection(c))
})

const people = [
  profile('Ada Example', 'ada-example', [['Maple Robotics Inc.', 'Co-Founder & CEO', '2010 - Present (16 years)']], [['University of Waterloo', 'BASc · (2000 - 2005)']]),
  profile('Bo Sample', 'bo-sample', [['Maple Robotics Inc.', 'Co-Founder & CTO', '2010 - 2018 (8 years)']]),
  profile('Cy Test', 'cy-test', [['Maple Robotics Inc.', 'President & CEO', '2010 - 2015 (5 years)']]),
].map((items) => parseLinkedInProfile(items))

describe('admin allowlist', () => {
  it('lets only verified emails on the list in, ignoring case', async () => {
    await db.doc('admins/boss@example.com').set({ addedAt: 'now' })
    expect(await isAllowedAdmin(db, 'Boss@Example.com', true)).toBe(true)
    expect(await isAllowedAdmin(db, 'boss@example.com', false)).toBe(false)
    expect(await isAllowedAdmin(db, 'other@example.com', true)).toBe(false)
    expect(await isAllowedAdmin(db, undefined, true)).toBe(false)
  })
})

describe('parsePdfs', () => {
  it('reads PDFs in memory, drops the email, and reports bad files', async () => {
    const good = Buffer.from(await toPdf(profile('Ada Example', 'ada-example', [['Maple Robotics Inc.', 'Co-Founder', '2010 - Present (16 years)']]))).toString('base64')
    const r = await parsePdfs([
      { name: 'ada.pdf', data: good },
      { name: 'notes.txt', data: Buffer.from('hello').toString('base64') },
    ])
    expect(r.profiles.map((p) => p.name)).toEqual(['Ada Example'])
    expect('email' in r.profiles[0]).toBe(false)
    expect(r.errors).toEqual([{ name: 'notes.txt', message: 'Not a PDF, or larger than 5 MB' }])
  })
  it('refuses empty and oversized batches', async () => {
    await expect(parsePdfs([])).rejects.toBeInstanceOf(AdminError)
    await expect(parsePdfs(Array.from({ length: 41 }, (_, i) => ({ name: `${i}.pdf`, data: '' })))).rejects.toBeInstanceOf(AdminError)
  })
})

describe('previewImport and saveImport', () => {
  it('previews counts and flags a possible co-founder for a person to confirm', () => {
    const p = previewImport({ profiles: people })
    expect(p.counts).toMatchObject({ people: 3, companies: 1, institutions: 1 })
    expect(p.possibleFounders.map((x) => x.personName)).toEqual(['Cy Test'])
  })
  it('rejects malformed input', () => {
    expect(() => previewImport({ profiles: [{ name: '' }] })).toThrow(AdminError)
    expect(() => previewImport({})).toThrow(AdminError)
  })
  it('saves people hidden from the public, and an unconfirmed-hire map stays out of the snapshot', async () => {
    const r = await saveImport(db, { profiles: people }, 'boss@example.com')
    expect(r.people).toBe(3)
    const o = await overview(db)
    expect(o).toMatchObject({ people: 3, hidden: 3, published: null })
    expect((await db.doc('people/ada-example').get()).get('createdBy')).toBe('admin:boss@example.com')
    const pub = await publish(db)
    expect(pub.people).toBe(0) // everyone is hidden, so the public map is empty
    const after = await overview(db)
    expect(after.published?.people).toBe(0)
    expect(after.notLive).toBe(0) // everything was just published
    // The home page's counts: waiting research, visitor requests, changes since the last publish.
    await db.collection('apiQueue').add({ status: 'pending' })
    await db.collection('addRequests').add({ status: 'open' })
    await db.collection('addRequests').add({ status: 'done' })
    await db.doc('people/ada-example').update({ updatedAt: new Date(Date.now() + 60_000).toISOString() })
    expect(await overview(db)).toMatchObject({ toReview: 1, requests: 1, notLive: 1 })
  })
  it('applies founder confirmations given by the admin', async () => {
    await saveImport(db, { profiles: people, confirmedFounders: [{ person: 'cy-test', company: 'Maple Robotics' }] }, 'boss@example.com')
    const cy = await db.doc('roles/cy-test--maple-robotics').get()
    expect(cy.get('kind')).toBe('founder')
  })
})

describe('acquisitions in an import', () => {
  const acq = [
    profile('Ada Example', 'ada-example', [['Pixel Video Inc.', 'Co-Founder & CEO', '1996 - 2000 (4 years)'], ['Cisco Systems', 'Director', '2000 - 2004 (4 years)']]),
    profile('Bo Sample', 'bo-sample', [['Pixel Video Inc.', 'Engineer', '1997 - 2000 (3 years)'], ['Cisco Systems', 'Engineer', '2000 - 2002 (2 years)']]),
    profile('Cy Test', 'cy-test', [['Cisco Systems', 'Engineer', '1990 - Present (36 years)']]),
  ].map((items) => parseLinkedInProfile(items))
  const ev = { kind: 'acquisition', companyId: 'pixel-video', intoCompanyId: 'cisco-systems', year: 2000 }

  it('suggests the deal in the preview and saves it only when confirmed', async () => {
    const p = previewImport({ profiles: acq })
    expect(p.suggestedEvents[0]).toMatchObject({ companyName: 'Pixel Video', intoCompanyName: 'Cisco Systems', year: 2000 })
    await saveImport(db, { profiles: acq }, 'boss@example.com')
    expect((await db.collection('companyEvents').get()).size).toBe(0)
    await saveImport(db, { profiles: acq, events: [ev] }, 'boss@example.com')
    const saved = await db.doc('companyEvents/acquisition--pixel-video--2000').get()
    expect(saved.data()).toMatchObject({ confirmed: true, confirmedBy: 'admin:boss@example.com', intoCompanyId: 'cisco-systems' })
  })
})

describe('showing and hiding people', () => {
  it('publishes only people an admin has shown, and re-importing keeps that choice', async () => {
    await saveImport(db, { profiles: people }, 'boss@example.com')
    await setPeopleHidden(db, ['ada-example', 'bo-sample'], false)
    // Launch posture: shown but unclaimed people are not named. Once claimed they are.
    expect((await publish(db)).people).toBe(0)
    for (const id of ['ada-example', 'bo-sample']) await db.doc(`people/${id}`).update({ status: 'network' })
    const pub = await publish(db)
    expect(pub.people).toBe(2)
    const list = await listPeople(db)
    expect(list.filter((p) => !p.hidden).map((p) => p.id)).toEqual(['ada-example', 'bo-sample'])
    await saveImport(db, { profiles: people }, 'boss@example.com')
    expect((await listPeople(db)).filter((p) => !p.hidden)).toHaveLength(2)
    await setPeopleHidden(db, ['ada-example'], true)
    expect((await publish(db)).people).toBe(1)
  })
  it('refuses an empty or huge selection', async () => {
    await expect(setPeopleHidden(db, [], true)).rejects.toBeInstanceOf(AdminError)
  })
})

describe('public source', () => {
  it('names an unclaimed person at launch only when tied to a non-LinkedIn https source', async () => {
    await saveImport(db, { profiles: people }, 'boss@example.com')
    await setPeopleHidden(db, ['ada-example'], false)
    await expect(setPublicSource(db, 'ada-example', 'http://example.com/x')).rejects.toBeInstanceOf(AdminError)
    await expect(setPublicSource(db, 'ada-example', 'https://www.linkedin.com/in/ada')).rejects.toBeInstanceOf(AdminError)
    await setPublicSource(db, 'ada-example', 'https://news.example.com/maple-robotics-founders')
    expect((await publish(db)).people).toBe(1)
    const snap = JSON.parse((await db.doc('publicGraph/current').get()).get('json'))
    expect(snap.people.map((p: { id: string }) => p.id)).toEqual(['ada-example'])
    await setPublicSource(db, 'ada-example', null)
    expect((await publish(db)).people).toBe(0)
  })
})

describe('editing company events', () => {
  it('adds, lists and removes a confirmed acquisition, and rejects bad input', async () => {
    await db.doc('companies/maple').set({ name: 'Maple Robotics' })
    await db.doc('companies/oak').set({ name: 'Oak Systems' })
    await saveEvent(db, { kind: 'acquisition', companyId: 'maple', intoCompanyId: 'oak', year: 2016 }, 'boss@example.com')
    const { events } = await listCompanies(db)
    expect(events).toMatchObject([{ companyName: 'Maple Robotics', intoCompanyName: 'Oak Systems', confirmed: true, confirmedBy: 'boss@example.com', source: 'manual' }])
    await expect(saveEvent(db, { kind: 'acquisition', companyId: 'maple', year: 2016 }, 'x')).rejects.toBeInstanceOf(AdminError)
    await expect(saveEvent(db, { kind: 'acquisition', companyId: 'nope', intoName: 'Y', year: 2016 }, 'x')).rejects.toBeInstanceOf(AdminError)
    await expect(saveEvent(db, { kind: 'acquisition', companyId: 'maple', intoCompanyId: 'maple', year: 2016 }, 'x')).rejects.toBeInstanceOf(AdminError)
    await deleteEvent(db, events[0].id)
    expect((await listCompanies(db)).events).toEqual([])
  })
})

describe('removing an admin', () => {
  const calls: string[] = []
  const auth = {
    getUserByEmail: async (e: string) => (e.startsWith('ghost') ? Promise.reject(Object.assign(new Error('x'), { code: 'auth/user-not-found' })) : { uid: 'u1', customClaims: { admin: true, other: 1 } }),
    setCustomUserClaims: async (_u: string, c: Record<string, unknown> | null) => void calls.push(`claims:${JSON.stringify(c)}`),
    revokeRefreshTokens: async (u: string) => void calls.push(`revoke:${u}`),
  }
  it('deletes the allowlist entry, clears only the admin claim and revokes sessions', async () => {
    calls.length = 0
    for (const e of ['boss@example.com', 'two@example.com', 'ghost@example.com']) await db.doc(`admins/${e}`).set({ addedAt: 'now' })
    await removeAdmin(db, auth, 'Two@Example.com', 'boss@example.com')
    expect(await listAdmins(db)).toEqual(['boss@example.com', 'ghost@example.com'])
    expect(calls).toEqual(['claims:{"other":1}', 'revoke:u1'])
    await removeAdmin(db, auth, 'ghost@example.com', 'boss@example.com')
    expect(await listAdmins(db)).toEqual(['boss@example.com'])
  })
  it('refuses to remove yourself, the last admin, or a stranger', async () => {
    await db.doc('admins/boss@example.com').set({ addedAt: 'now' })
    await expect(removeAdmin(db, auth, 'boss@example.com', 'boss@example.com')).rejects.toBeInstanceOf(AdminError)
    await expect(removeAdmin(db, auth, 'nobody@example.com', 'boss@example.com')).rejects.toBeInstanceOf(AdminError)
    await db.doc('admins/b@example.com').set({ addedAt: 'now' })
    await db.doc('admins/boss@example.com').delete()
    await expect(removeAdmin(db, auth, 'b@example.com', 'boss@example.com')).rejects.toBeInstanceOf(AdminError)
  })
})

describe('funds and investments', () => {
  it('adds funds and confirmed investments, and only backed funds reach the public snapshot', async () => {
    await saveImport(db, { profiles: people }, 'boss@example.com')
    await setPeopleHidden(db, ['ada-example', 'bo-sample', 'cy-test'], false)
    for (const id of ['ada-example', 'bo-sample', 'cy-test']) await db.doc(`people/${id}`).update({ status: 'network' })
    const { id } = await saveFund(db, { name: 'Northern Seed Fund', kind: 'fund', foundedYear: 2005 })
    expect(id).toBe('northern-seed-fund')
    await saveFund(db, { name: 'Unused Fund' })
    await expect(saveInvestment(db, { fundId: id, companyId: 'nope' }, 'boss@example.com')).rejects.toBeInstanceOf(AdminError)
    const company = (await db.collection('companies').get()).docs[0].id
    await saveInvestment(db, { fundId: id, companyId: company, year: 2011 }, 'boss@example.com')
    await publish(db)
    const snap = JSON.parse((await db.doc('publicGraph/current').get()).get('json'))
    expect(snap.funds.map((f: { id: string }) => f.id)).toEqual(['northern-seed-fund'])
    expect(snap.investments).toEqual([{ fundId: id, companyId: company, year: 2011 }])
    expect(JSON.stringify(snap)).not.toMatch(/amount/i)
    const l = await listFunds(db)
    expect(l.funds).toHaveLength(2)
    expect(l.investments[0]).toMatchObject({ fundName: 'Northern Seed Fund', confirmed: true })
    await deleteInvestment(db, l.investments[0].id)
    await deleteFund(db, id)
    expect((await listFunds(db)).funds.map((f) => f.id)).toEqual(['unused-fund'])
  })
})

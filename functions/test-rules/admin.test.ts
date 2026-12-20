/**
 * Admin operations against the local Firestore emulator (`npm run test:rules`).
 * Made-up people only.
 */
import { getApps, initializeApp } from 'firebase-admin/app'
import { getFirestore, type Firestore } from 'firebase-admin/firestore'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { AdminError, isAllowedAdmin, listPeople, overview, parsePdfs, previewImport, publish, saveImport, setPeopleHidden } from '../src/admin/handlers.js'
import { parseLinkedInProfile } from '../src/importer/linkedinPdf.js'
import { profile, toPdf } from '../test/fixtures.js'

let db: Firestore
beforeAll(() => {
  if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error('Run with the emulator: npm run test:rules')
  if (!getApps().length) initializeApp({ projectId: 'demo-waterlooroots' })
  db = getFirestore()
})
beforeEach(async () => {
  for (const c of ['people', 'companies', 'roles', 'hires', 'publicGraph', 'admins']) await db.recursiveDelete(db.collection(c))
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
    expect((await overview(db)).published?.people).toBe(0)
  })
  it('applies founder confirmations given by the admin', async () => {
    await saveImport(db, { profiles: people, confirmedFounders: [{ person: 'cy-test', company: 'Maple Robotics' }] }, 'boss@example.com')
    const cy = await db.doc('roles/cy-test--maple-robotics').get()
    expect(cy.get('kind')).toBe('founder')
  })
})

describe('showing and hiding people', () => {
  it('publishes only people an admin has shown, and re-importing keeps that choice', async () => {
    await saveImport(db, { profiles: people }, 'boss@example.com')
    await setPeopleHidden(db, ['ada-example', 'bo-sample'], false)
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

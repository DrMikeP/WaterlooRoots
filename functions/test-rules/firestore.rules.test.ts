/**
 * Security tests: prove what each kind of visitor can and can't read.
 * Run with `npm run test:rules` (starts the Firestore emulator).
 */
import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing'
import { collection, doc, getDoc, getDocs, query, setDoc, where } from 'firebase/firestore'
import fs from 'node:fs'
import { afterAll, beforeAll, describe, it } from 'vitest'

let env: RulesTestEnvironment

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-waterlooroots',
    firestore: { rules: fs.readFileSync(new URL('../../firestore.rules', import.meta.url), 'utf8') },
  })
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore()
    await setDoc(doc(db, 'people/ada'), { name: 'Ada Example', hiddenFromPublic: false })
    await setDoc(doc(db, 'people/hid'), { name: 'Hidden Person', hiddenFromPublic: true })
    await setDoc(doc(db, 'people_founders/ada'), { contactEmail: 'ada@example.com', phone: '555-0100' })
    await setDoc(doc(db, 'people_private/ada'), { email: 'ada.login@example.com', roles: [] })
    await setDoc(doc(db, 'companies/acme'), { name: 'Acme Video' })
    await setDoc(doc(db, 'companies/acme/history/e1'), { editorId: 'ada' })
    await setDoc(doc(db, 'roles/ada--acme'), { personId: 'ada', companyId: 'acme', confirmed: true })
    await setDoc(doc(db, 'roles/bo--acme'), { personId: 'bo', companyId: 'acme', confirmed: false })
    await setDoc(doc(db, 'hires/ada--bo--acme'), { hirerId: 'ada', hireeId: 'bo', confirmed: false })
    await setDoc(doc(db, 'publicGraph/current'), { json: '{}' })
    await setDoc(doc(db, 'companyEvents/e1'), { companyId: 'acme', confirmed: true })
    await setDoc(doc(db, 'companyEvents/e2'), { companyId: 'acme', confirmed: false })
    await setDoc(doc(db, 'joinRequests/r1'), { email: 'someone@example.com' })
  })
})
afterAll(async () => env?.cleanup())

const as = {
  public: () => env.unauthenticatedContext().firestore(),
  network: () => env.authenticatedContext('u-net', { tier: 'network', personId: 'bo' }).firestore(),
  founder: () => env.authenticatedContext('u-cy', { tier: 'founder', personId: 'cy' }).firestore(),
  self: () => env.authenticatedContext('u-ada', { tier: 'founder', personId: 'ada' }).firestore(),
  admin: () => env.authenticatedContext('u-admin', { admin: true, personId: 'dm' }).firestore(),
}

describe('the public (signed out)', () => {
  it('can read public profiles, companies and the published graph', async () => {
    await assertSucceeds(getDoc(doc(as.public(), 'people/ada')))
    await assertSucceeds(getDoc(doc(as.public(), 'companies/acme')))
    await assertSucceeds(getDoc(doc(as.public(), 'publicGraph/current')))
  })
  it('can list only profiles that are not hidden', async () => {
    await assertSucceeds(getDocs(query(collection(as.public(), 'people'), where('hiddenFromPublic', '==', false))))
    await assertFails(getDocs(collection(as.public(), 'people')))
    await assertFails(getDoc(doc(as.public(), 'people/hid')))
  })
  it('cannot read founders-only or private fields', async () => {
    await assertFails(getDoc(doc(as.public(), 'people_founders/ada')))
    await assertFails(getDoc(doc(as.public(), 'people_private/ada')))
  })
  it('cannot read raw roles, hires (which include unconfirmed suggestions) or company edit history', async () => {
    await assertFails(getDoc(doc(as.public(), 'roles/ada--acme')))
    await assertFails(getDoc(doc(as.public(), 'hires/ada--bo--acme')))
    await assertFails(getDoc(doc(as.public(), 'companies/acme/history/e1')))
  })
  it('cannot read join requests or write anything', async () => {
    await assertFails(getDoc(doc(as.public(), 'joinRequests/r1')))
    await assertFails(setDoc(doc(as.public(), 'people/ada'), { name: 'Defaced' }))
    await assertFails(setDoc(doc(as.public(), 'publicGraph/current'), { json: '{}' }))
  })
})

describe('acquisitions and renames', () => {
  it('the public can read confirmed events only, and nobody writes from the browser', async () => {
    await assertSucceeds(getDoc(doc(as.public(), 'companyEvents/e1')))
    await assertFails(getDoc(doc(as.public(), 'companyEvents/e2')))
    await assertSucceeds(getDoc(doc(as.founder(), 'companyEvents/e2')))
    await assertFails(setDoc(doc(as.admin(), 'companyEvents/e3'), { confirmed: true }))
  })
})

describe('Network (alumni) members', () => {
  it('cannot see founders-only fields or other people\'s private data', async () => {
    await assertFails(getDoc(doc(as.network(), 'people_founders/ada')))
    await assertFails(getDoc(doc(as.network(), 'people_private/ada')))
    await assertFails(getDoc(doc(as.network(), 'hires/ada--bo--acme')))
  })
  it('can read their own roles but not other people\'s', async () => {
    await assertSucceeds(getDoc(doc(as.network(), 'roles/bo--acme')))
    await assertFails(getDoc(doc(as.network(), 'roles/ada--acme')))
  })
})

describe('founders', () => {
  it('can read founders-only fields, hidden profiles, roles and hires', async () => {
    await assertSucceeds(getDoc(doc(as.founder(), 'people_founders/ada')))
    await assertSucceeds(getDoc(doc(as.founder(), 'people/hid')))
    await assertSucceeds(getDoc(doc(as.founder(), 'roles/bo--acme')))
    await assertSucceeds(getDoc(doc(as.founder(), 'hires/ada--bo--acme')))
  })
  it('cannot read another person\'s private data (login email)', async () => {
    await assertFails(getDoc(doc(as.founder(), 'people_private/ada')))
  })
  it('cannot write directly; edits go through Functions', async () => {
    await assertFails(setDoc(doc(as.self(), 'people/ada'), { name: 'Ada' }))
    await assertFails(setDoc(doc(as.self(), 'roles/ada--acme'), { confirmed: true }))
  })
})

describe('the person themselves and admins', () => {
  it('a person can read their own private data', async () => {
    await assertSucceeds(getDoc(doc(as.self(), 'people_private/ada')))
  })
  it('admins can read private data and company history, still no direct writes', async () => {
    await assertSucceeds(getDoc(doc(as.admin(), 'people_private/ada')))
    await assertSucceeds(getDoc(doc(as.admin(), 'companies/acme/history/e1')))
    await assertFails(setDoc(doc(as.admin(), 'people/ada'), { name: 'X' }))
  })
  it('the admin allowlist is unreadable and unwritable from any client', async () => {
    await assertFails(getDoc(doc(as.admin(), 'admins/boss@example.com')))
    await assertFails(setDoc(doc(as.admin(), 'admins/me@example.com'), { addedAt: 'x' }))
    await assertFails(getDoc(doc(as.self(), 'admins/boss@example.com')))
  })
})

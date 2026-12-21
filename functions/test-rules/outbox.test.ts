/** The email outbox against the local Firestore emulator, with a fake sender (nothing is ever really sent). */
import { getApps, initializeApp } from 'firebase-admin/app'
import { getFirestore, type Firestore } from 'firebase-admin/firestore'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { deliverQueued, isSuppressed, MailConfigError, sendTestEmail, sha, unsubscribeByToken } from '../src/mail/outbox.js'
import { type Mail, MailError } from '../src/mail/resend.js'
import { tagTeammates } from '../src/claims/team.js'

let db: Firestore
const now = '2026-01-01T00:00:00.000Z'
const queued = (extra = {}) => ({ kind: 'claim-referral', to: 'sam@example.com', fromName: 'Fran Founder', personName: 'Sam Smith', companyName: 'Maple Robotics', link: 'https://waterlooroots.ca/claim/tok1', createdAt: now, state: 'queued', ...extra })
beforeAll(() => {
  if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error('Run with the emulator: npm run test:rules')
  if (!getApps().length) initializeApp({ projectId: 'demo-waterlooroots' })
  db = getFirestore()
})
beforeEach(async () => {
  for (const c of ['outbox', 'config', 'suppressions', 'unsubscribe', 'people', 'companies', 'roles', 'claimInvites', 'referralLog', 'founderQuota']) await db.recursiveDelete(db.collection(c))
  await db.doc('config/mail').set({ postalAddress: '1 Example St, Waterloo ON' })
})
const recorder = () => {
  const sent: { mail: Mail; key: string }[] = []
  return { sent, send: async (mail: Mail, key: string) => (sent.push({ mail, key }), { id: `r_${sent.length}` }) }
}

describe('outbox delivery', () => {
  it('holds everything, without failing it, until the mailing address is set', async () => {
    await db.doc('config/mail').delete()
    await db.doc('outbox/a').set(queued())
    const r = recorder()
    expect(await deliverQueued(db, r.send)).toMatchObject({ sent: 0, held: 'no-postal-address' })
    expect(r.sent).toEqual([])
    expect((await db.doc('outbox/a').get()).get('state')).toBe('queued')
  })
  it('sends a referral from the founder via the site, with unsubscribe headers, once', async () => {
    await db.doc('outbox/a').set(queued())
    const r = recorder()
    expect(await deliverQueued(db, r.send)).toMatchObject({ sent: 1, failed: 0 })
    const { mail, key } = r.sent[0]
    expect(key).toBe('a')
    expect(mail.from).toBe('Fran Founder via Waterloo Roots <hello@mail.waterlooroots.ca>')
    expect(mail.to).toBe('sam@example.com')
    expect(mail.headers!['List-Unsubscribe-Post']).toBe('List-Unsubscribe=One-Click')
    const doc = await db.doc('outbox/a').get()
    expect(doc.get('state')).toBe('sent')
    expect(doc.get('resendId')).toBe('r_1')
    expect(await deliverQueued(db, r.send)).toMatchObject({ sent: 0 })
    expect(r.sent.length).toBe(1)
  })
  it('unsubscribe link works and stops further email to that address', async () => {
    await db.doc('outbox/a').set(queued())
    const r = recorder()
    await deliverQueued(db, r.send)
    const token = (await db.doc('outbox/a').get()).get('unsubToken') as string
    expect(r.sent[0].mail.headers!['List-Unsubscribe']).toBe(`<https://waterlooroots.ca/u/${token}>`)
    expect(await unsubscribeByToken(db, 'not-a-real-token-at-all')).toBe(false)
    expect(await unsubscribeByToken(db, token)).toBe(true)
    expect(await isSuppressed(db, 'SAM@example.com')).toBe(true)
    await db.doc('outbox/b').set(queued())
    expect(await deliverQueued(db, r.send)).toMatchObject({ sent: 0, suppressed: 1 })
    expect(r.sent.length).toBe(1)
  })
  it('retries temporary failures up to three times, and fails permanent ones straight away', async () => {
    await db.doc('outbox/a').set(queued())
    await db.doc('outbox/b').set(queued({ to: 'bo@example.com' }))
    const boom = async (mail: Mail) => {
      throw mail.to === 'sam@example.com' ? new MailError(503, 'down') : new MailError(422, 'bad address')
    }
    await deliverQueued(db, boom)
    expect((await db.doc('outbox/a').get()).get('state')).toBe('queued')
    expect((await db.doc('outbox/b').get()).get('state')).toBe('failed')
    await deliverQueued(db, boom)
    await deliverQueued(db, boom)
    expect((await db.doc('outbox/a').get()).get('state')).toBe('failed')
    expect((await db.doc('outbox/a').get()).get('attempts')).toBe(3)
  })
  it('does not queue a referral to an address that unsubscribed', async () => {
    await db.doc('people/fran-founder').set({ slug: 'fran-founder', name: 'Fran Founder', links: {}, status: 'founder', hiddenFromPublic: false, source: 'manual', createdBy: 'x', createdAt: now, updatedAt: now })
    await db.doc('companies/maple-robotics').set({ slug: 'maple-robotics', name: 'Maple Robotics', type: 'company', updatedAt: now, aliases: [], formerNames: [], links: {}, sectors: [] })
    await db.doc('roles/fran-founder--maple-robotics').set({ personId: 'fran-founder', companyId: 'maple-robotics', kind: 'founder', titles: [], current: false, confirmed: true, addedBy: 'x' })
    await db.doc(`suppressions/${sha('sam@example.com')}`).set({ at: now })
    const [r] = await tagTeammates(db, 'fran-founder', { companyId: 'maple-robotics', people: [{ name: 'Sam Smith', email: 'Sam@Example.com' }] }, 'https://waterlooroots.ca')
    expect(r.outcome).toBe('link')
    expect((await db.collection('outbox').get()).size).toBe(0)
  })
  it('sends a clearly marked test email to the admin only, and refuses without a mailing address', async () => {
    const r = recorder()
    await sendTestEmail(db, r.send, 'admin@example.com')
    expect(r.sent[0].mail.to).toBe('admin@example.com')
    expect(r.sent[0].mail.subject.startsWith('[Test] ')).toBe(true)
    expect((await db.collection('outbox').get()).size).toBe(0)
    await db.doc('config/mail').delete()
    await expect(sendTestEmail(db, r.send, 'admin@example.com')).rejects.toBeInstanceOf(MailConfigError)
  })
})

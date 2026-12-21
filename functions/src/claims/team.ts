/**
 * Founders tag the people who worked with them. Each tagged person gets a personal claim link the
 * founder can pass on, or the founder gives an email and we queue ONE referral email in the
 * founder's name (CASL referral exception: no follow-ups, one message per address, ever).
 * Someone already on the site gets an in-site notice to confirm with one tap instead.
 * Nothing here names anyone publicly: tagged people are headcount until they claim.
 */
import { createHash } from 'node:crypto'
import type { Firestore } from 'firebase-admin/firestore'
import { z } from 'zod'
import { ClaimError, createClaimInvite } from './handlers.js'
import { Role, roleId } from '../model/schema.js'

const year = z.number().int().min(1900).max(2100)
import { isSuppressed } from '../mail/outbox.js'
export const TagInput = z.object({
  companyId: z.string().min(1).max(100),
  people: z
    .array(
      z.object({
        name: z.string().trim().min(2).max(120),
        email: z.email().max(200).optional(),
        title: z.string().trim().max(120).default(''),
        startYear: year.optional(),
        endYear: year.optional(),
        current: z.boolean().default(false),
      }),
    )
    .min(1)
    .max(20),
})
export type TagInput = z.infer<typeof TagInput>

export const MAX_EMAILS_PER_DAY = 20
const sha = (s: string) => createHash('sha256').update(s).digest('hex')
const personSlug = (name: string) =>
  name.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 90) || 'person'

async function requireFounderOf(db: Firestore, personId: string, companyId: string) {
  const role = await db.doc(`roles/${roleId(personId, companyId)}`).get()
  if (!role.exists || role.get('kind') !== 'founder' || role.get('confirmed') !== true) throw new ClaimError('failed-precondition', 'Only a confirmed founder of this company can tag its team')
}

export async function founderCompanies(db: Firestore, personId: string) {
  const roles = await db.collection('roles').where('personId', '==', personId).where('kind', '==', 'founder').where('confirmed', '==', true).get()
  const docs = await Promise.all(roles.docs.map((r) => db.doc(`companies/${r.get('companyId')}`).get()))
  return docs.filter((d) => d.exists).map((d) => ({ id: d.id, name: d.get('name') as string }))
}

export interface TagResult {
  name: string
  personId: string
  outcome: 'link' | 'email-queued' | 'notified' | 'already-tagged'
  /** The personal claim link, shown once. Absent when we emailed it or notified an existing member. */
  link?: string
}

export async function tagTeammates(db: Firestore, founderId: string, input: unknown, origin: string, now = new Date()): Promise<TagResult[]> {
  const parsed = TagInput.safeParse(input)
  if (!parsed.success) throw new ClaimError('invalid-argument', 'Check the names and emails')
  const { companyId, people } = parsed.data
  await requireFounderOf(db, founderId, companyId)
  const [founder, company] = await Promise.all([db.doc(`people/${founderId}`).get(), db.doc(`companies/${companyId}`).get()])
  const stamp = now.toISOString()
  const day = stamp.slice(0, 10)
  const quotaRef = db.doc(`founderQuota/${founderId}`)
  const quota = (await quotaRef.get()).data() as { day: string; emails: number } | undefined
  let emails = quota?.day === day ? quota.emails : 0
  if (emails + people.filter((p) => p.email).length > MAX_EMAILS_PER_DAY) throw new ClaimError('failed-precondition', `You can email at most ${MAX_EMAILS_PER_DAY} people a day. Share personal links for the rest`)

  const results: TagResult[] = []
  for (const p of people) {
    const base = personSlug(p.name)
    // A member with this name gets a notice (they can decline a wrong match). For unclaimed people, reuse someone
    // already linked to this company, otherwise find a free id (two different people can share a name).
    let id = base
    let existing = await db.doc(`people/${id}`).get()
    for (let n = 2; existing.exists && existing.get('status') === 'unclaimed' && !(await db.doc(`roles/${roleId(id, companyId)}`).get()).exists; n++) {
      id = `${base}-${n}`
      existing = await db.doc(`people/${id}`).get()
    }
    const roleRef = db.doc(`roles/${roleId(id, companyId)}`)
    const hadRole = (await roleRef.get()).exists
    const claimed = existing.exists && existing.get('status') !== 'unclaimed'

    if (claimed) {
      // Already a member: they confirm with one tap on /me; the job stays unconfirmed until they do.
      if (!hadRole) await roleRef.set(Role.parse({ personId: id, companyId, kind: 'employee', titles: p.title ? [p.title] : [], ...(p.startYear && { startYear: p.startYear }), ...(!p.current && p.endYear && { endYear: p.endYear }), current: p.current, confirmed: false, addedBy: `founder:${founderId}` }))
      await db.doc(`notices/${id}--${companyId}`).set({ personId: id, kind: 'tagged', companyId, companyName: company.get('name'), byName: founder.get('name'), byPersonId: founderId, createdAt: stamp, state: 'pending' })
      results.push({ name: p.name, personId: id, outcome: 'notified' })
      continue
    }
    if (!existing.exists) {
      await db.doc(`people/${id}`).set({ slug: id, name: p.name, links: {}, status: 'unclaimed', hiddenFromPublic: false, source: 'manual', createdBy: `founder:${founderId}`, createdAt: stamp, updatedAt: stamp })
    }
    if (hadRole) {
      results.push({ name: p.name, personId: id, outcome: 'already-tagged' })
      continue
    }
    await roleRef.set(Role.parse({ personId: id, companyId, kind: 'employee', titles: p.title ? [p.title] : [], ...(p.startYear && { startYear: p.startYear }), ...(!p.current && p.endYear && { endYear: p.endYear }), current: p.current, confirmed: true, confirmedBy: founderId, addedBy: `founder:${founderId}` }))
    const { token } = await createClaimInvite(db, id, founderId, 'founder', now)
    const link = `${origin}/claim/${token}`
    if (p.email) {
      if (await isSuppressed(db, p.email)) {
        // They asked us never to email them: hand the link back instead.
        results.push({ name: p.name, personId: id, outcome: 'link', link })
        continue
      }
      const key = sha(p.email.toLowerCase())
      const log = db.doc(`referralLog/${key}`)
      if ((await log.get()).exists) {
        // Someone already sent this address a referral. Never a second one: hand the link back instead.
        results.push({ name: p.name, personId: id, outcome: 'link', link })
        continue
      }
      await log.set({ firstSentAt: stamp, byPersonId: founderId })
      await db.doc(`outbox/${sha(token)}`).set({ kind: 'claim-referral', to: p.email.toLowerCase(), fromName: founder.get('name'), personName: p.name, companyName: company.get('name'), link, createdAt: stamp, state: 'queued' })
      emails++
      results.push({ name: p.name, personId: id, outcome: 'email-queued' })
    } else {
      results.push({ name: p.name, personId: id, outcome: 'link', link })
    }
  }
  await quotaRef.set({ day, emails })
  return results
}

/** Who this founder tagged at a company, and whether they have claimed yet. */
export async function taggedBy(db: Firestore, founderId: string, companyId: string) {
  await requireFounderOf(db, founderId, companyId)
  const roles = await db.collection('roles').where('companyId', '==', companyId).where('addedBy', '==', `founder:${founderId}`).get()
  const people = await Promise.all(roles.docs.map((r) => db.doc(`people/${r.get('personId')}`).get()))
  return people.filter((p) => p.exists).map((p) => ({ personId: p.id, name: p.get('name') as string, claimed: p.get('status') !== 'unclaimed' }))
}

/** A fresh personal link for someone you tagged who has not claimed yet. */
export async function newLinkFor(db: Firestore, founderId: string, personId: string, origin: string) {
  const person = await db.doc(`people/${personId}`).get()
  if (!person.exists || person.get('status') !== 'unclaimed') throw new ClaimError('failed-precondition', 'That person has already claimed their profile')
  const tagged = await db.collection('roles').where('personId', '==', personId).where('addedBy', '==', `founder:${founderId}`).limit(1).get()
  if (tagged.empty) throw new ClaimError('failed-precondition', 'You did not tag this person')
  const { token } = await createClaimInvite(db, personId, founderId, 'founder')
  return { link: `${origin}/claim/${token}` }
}

export async function myNotices(db: Firestore, personId: string) {
  const snap = await db.collection('notices').where('personId', '==', personId).where('state', '==', 'pending').get()
  return snap.docs.map((d) => ({ id: d.id, ...(d.data() as { kind: string; companyName: string; byName: string }) }))
}

/** One-tap answer to "X says you worked at Y": confirm keeps the job, decline removes it. */
export async function answerNotice(db: Firestore, personId: string, noticeId: string, accept: boolean) {
  const ref = db.doc(`notices/${noticeId}`)
  const n = await ref.get()
  if (!n.exists || n.get('personId') !== personId || n.get('state') !== 'pending') throw new ClaimError('not-found', 'That notice is not available')
  const role = db.doc(`roles/${roleId(personId, n.get('companyId'))}`)
  if (accept) await role.update({ confirmed: true, confirmedBy: personId })
  else await role.delete()
  await ref.update({ state: accept ? 'accepted' : 'declined' })
  return { ok: true }
}


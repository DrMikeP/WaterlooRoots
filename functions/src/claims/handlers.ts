/**
 * Claim links. An admin (or, later, a founder) creates a personal link for an imported
 * profile. Whoever holds the link sees a draft of that one person's career, fixes it, and
 * confirms. Only a hash of the token is stored. Nothing here makes anyone public: an admin
 * still shows people and publishes.
 */
import { createHash, randomBytes } from 'node:crypto'
import { FieldValue, type Firestore, type WriteBatch } from 'firebase-admin/firestore'
import { z } from 'zod'
import { normalizeCompanyName } from '../importer/companies.js'
import { isInstitutionName } from '../model/institutions.js'
import { ClaimInvite, Company, Role, roleId } from '../model/schema.js'

export class ClaimError extends Error {
  constructor(readonly code: 'invalid-argument' | 'not-found' | 'failed-precondition', message: string) {
    super(message)
  }
}

export const CLAIM_DAYS = 30
export const hashToken = (token: string) => createHash('sha256').update(token).digest('hex')

export async function createClaimInvite(db: Firestore, personId: string, by: string, via: 'admin' | 'founder', now = new Date()) {
  if (!(await db.doc(`people/${personId}`).get()).exists) throw new ClaimError('not-found', 'Unknown person')
  const token = randomBytes(32).toString('base64url')
  const expiresAt = new Date(now.getTime() + CLAIM_DAYS * 86_400_000).toISOString()
  await db.doc(`claimInvites/${hashToken(token)}`).set(ClaimInvite.parse({ personId, createdBy: by, via, createdAt: now.toISOString(), expiresAt }))
  return { token, expiresAt }
}

async function openInvite(db: Firestore, token: unknown, now: Date) {
  if (typeof token !== 'string' || token.length < 40 || token.length > 100) throw new ClaimError('not-found', 'This link is not valid')
  const ref = db.doc(`claimInvites/${hashToken(token)}`)
  const snap = await ref.get()
  if (!snap.exists) throw new ClaimError('not-found', 'This link is not valid')
  const invite = ClaimInvite.parse(snap.data())
  if (invite.claimedAt) throw new ClaimError('failed-precondition', 'This profile has already been claimed')
  if (invite.expiresAt < now.toISOString()) throw new ClaimError('failed-precondition', 'This link has expired. Ask for a new one')
  return { ref, invite }
}

const kinds = new Set(['founder', 'employee', 'education'])

export async function getClaimDraft(db: Firestore, token: unknown, now = new Date()) {
  const { invite } = await openInvite(db, token, now)
  return { ...(await draftFor(db, invite.personId)), expiresAt: invite.expiresAt }
}

/** One person's editable career, plus the public company list for autocomplete. */
export async function draftFor(db: Firestore, personId: string) {
  const [person, roles, companies] = await Promise.all([
    db.doc(`people/${personId}`).get(),
    db.collection('roles').where('personId', '==', personId).get(),
    db.collection('companies').get(),
  ])
  const name = new Map(companies.docs.map((d) => [d.id, d.get('name') as string]))
  return {
    name: person.get('name') as string,
    headline: (person.get('headline') as string | undefined) ?? '',
    location: (person.get('location') as string | undefined) ?? '',
    roles: roles.docs
      .filter((d) => kinds.has(d.get('kind')))
      .map((d) => ({
        id: d.id,
        companyId: d.get('companyId') as string,
        companyName: name.get(d.get('companyId')) ?? d.get('companyId'),
        kind: d.get('kind') as string,
        titles: (d.get('titles') as string[]) ?? [],
        startYear: d.get('startYear') as number | undefined,
        endYear: d.get('endYear') as number | undefined,
        current: d.get('current') === true,
        confirmed: d.get('confirmed') === true,
      }))
      .sort((a, b) => (b.startYear ?? 0) - (a.startYear ?? 0)),
    /** For the company autocomplete. Company names are public; nothing about people is. */
    companies: companies.docs
      .filter((d) => d.get('placeholder') !== true)
      .map((d) => ({ id: d.id, name: d.get('name') as string }))
      .sort((a, b) => a.name.localeCompare(b.name)),
  }
}

const year = z.number().int().min(1900).max(2100)
const Edit = z.object({ titles: z.array(z.string().trim().min(1).max(120)).max(5).optional(), startYear: year.optional(), endYear: year.nullable().optional(), current: z.boolean().optional() })
export const ClaimSubmission = z.object({
  headline: z.string().trim().max(300).optional(),
  location: z.string().trim().max(120).optional(),
  removeRoleIds: z.array(z.string()).max(100).default([]),
  edits: z.record(z.string(), Edit).default({}),
  add: z
    .array(z.object({ company: z.string().trim().min(1).max(120), title: z.string().trim().max(120).default(''), kind: z.enum(['employee', 'founder', 'education']).default('employee'), startYear: year.optional(), endYear: year.optional(), current: z.boolean().default(false) }))
    .max(30)
    .default([]),
})
export type ClaimSubmission = z.infer<typeof ClaimSubmission>

/** Applies the person's fixes and marks the profile claimed. New jobs stay unconfirmed until a coworker or founder confirms them. */
export async function submitClaim(db: Firestore, token: unknown, input: unknown, now = new Date()) {
  const sub = parseSubmission(input)
  const { ref, invite } = await openInvite(db, token, now)
  await applySubmission(db, invite.personId, sub, now, true, (batch) => batch.update(ref, { claimedAt: now.toISOString() }))
  return { personId: invite.personId }
}

/** A signed-in member editing their own profile later (no claim bookkeeping). */
export async function submitOwnProfile(db: Firestore, personId: string, input: unknown, now = new Date()) {
  await applySubmission(db, personId, parseSubmission(input), now, false)
  return { personId }
}

function parseSubmission(input: unknown) {
  const parsed = ClaimSubmission.safeParse(input)
  if (!parsed.success) throw new ClaimError('invalid-argument', 'Some of those details are not valid')
  return parsed.data
}

async function applySubmission(db: Firestore, personId: string, sub: ClaimSubmission, now: Date, claiming: boolean, extra?: (b: WriteBatch) => void) {
  const stamp = now.toISOString()
  const own = await db.collection('roles').where('personId', '==', personId).get()
  const ownIds = new Set(own.docs.map((d) => d.id))
  for (const rid of [...sub.removeRoleIds, ...Object.keys(sub.edits)]) if (!ownIds.has(rid)) throw new ClaimError('invalid-argument', 'That job is not on this profile')

  const batch = db.batch()
  for (const rid of sub.removeRoleIds) batch.delete(db.doc(`roles/${rid}`))
  for (const [rid, e] of Object.entries(sub.edits)) {
    if (sub.removeRoleIds.includes(rid)) continue
    const { endYear, ...rest } = e
    batch.update(db.doc(`roles/${rid}`), { ...rest, ...(endYear === null ? { endYear: FieldValue.delete() } : endYear !== undefined ? { endYear } : {}) })
  }
  for (const a of sub.add) {
    const key = normalizeCompanyName(a.company).join('-').slice(0, 100)
    if (!key) throw new ClaimError('invalid-argument', `"${a.company}" does not look like a company name`)
    const company = db.doc(`companies/${key}`)
    if (!(await company.get()).exists) {
      const clean = a.company.replace(/[,\s]+(Inc\.?|Incorporated|Corp\.?|Corporation|Ltd\.?|Limited|LLC)$/i, '').trim()
      batch.set(company, Company.parse({ slug: key, name: clean, type: isInstitutionName(clean) ? 'institution' : 'company', updatedAt: stamp }))
    }
    batch.set(
      db.doc(`roles/${roleId(personId, key)}`),
      Role.parse({ personId, companyId: key, kind: a.kind, titles: a.title ? [a.title] : [], ...(a.startYear && { startYear: a.startYear }), ...(!a.current && a.endYear && { endYear: a.endYear }), current: a.current, confirmed: false, addedBy: `claim:${personId}` }),
      { merge: true },
    )
  }
  batch.update(db.doc(`people/${personId}`), {
    ...(sub.headline !== undefined && { headline: sub.headline }),
    ...(sub.location !== undefined && { location: sub.location }),
    ...(claiming && { status: 'network', claimedAt: stamp }),
    updatedAt: stamp,
  })
  extra?.(batch)
  await batch.commit()
}

export const LINK_WINDOW_DAYS = 7
/** The slice of Firebase Auth that linking needs (a fake in tests). */
export interface AuthLike {
  getUser(uid: string): Promise<{ customClaims?: Record<string, unknown> }>
  setCustomUserClaims(uid: string, claims: Record<string, unknown> | null): Promise<void>
}

/**
 * After claiming, the person can keep their profile by signing in with an email link. Presenting the
 * claim link again (within a week of claiming) ties that verified email to the profile: the account
 * gets the `personId` and `tier` claims, and the email is stored privately.
 */
export async function linkAccount(db: Firestore, auth: AuthLike, who: { uid: string; email?: string; verified?: boolean }, token: unknown, now = new Date()) {
  if (!who.email || !who.verified) throw new ClaimError('failed-precondition', 'Sign in with the emailed link first')
  if (typeof token !== 'string' || token.length < 40 || token.length > 100) throw new ClaimError('not-found', 'This link is not valid')
  const ref = db.doc(`claimInvites/${hashToken(token)}`)
  const snap = await ref.get()
  if (!snap.exists) throw new ClaimError('not-found', 'This link is not valid')
  const invite = ClaimInvite.parse(snap.data())
  if (!invite.claimedAt) throw new ClaimError('failed-precondition', 'Confirm your profile first')
  if (invite.linkedUid && invite.linkedUid !== who.uid) throw new ClaimError('failed-precondition', 'This profile is already linked to an account')
  if (now.getTime() - new Date(invite.claimedAt).getTime() > LINK_WINDOW_DAYS * 86_400_000) throw new ClaimError('failed-precondition', 'This link can no longer be used to sign in')
  const person = await db.doc(`people/${invite.personId}`).get()
  const tier = person.get('status') === 'founder' ? 'founder' : 'network'
  await db.doc(`people_private/${invite.personId}`).set({ email: who.email.toLowerCase(), notifyPref: 'digest', visibility: {}, roles: [], uid: who.uid }, { merge: true })
  const claims = (await auth.getUser(who.uid)).customClaims ?? {}
  await auth.setCustomUserClaims(who.uid, { ...claims, personId: invite.personId, tier })
  await ref.update({ linkedUid: who.uid })
  return { personId: invite.personId, tier }
}

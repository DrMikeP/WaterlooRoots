import '../config.js'
import { getFirestore } from 'firebase-admin/firestore'
import { HttpsError, onCall } from 'firebase-functions/v2/https'
import { answerNotice, founderCompanies, myNotices, newLinkFor, tagTeammates, taggedBy } from './team.js'
import { getAuth } from 'firebase-admin/auth'
import { ClaimError, draftFor, getClaimDraft, linkAccount, submitClaim, submitOwnProfile } from './handlers.js'

/** Anyone holding a claim link may call these; the unguessable token is the credential. */
const claim = <T, R>(fn: (data: T) => Promise<R>) =>
  onCall({ maxInstances: 5 }, async (req) => {
    try {
      return await fn(req.data as T)
    } catch (e) {
      if (e instanceof ClaimError) throw new HttpsError(e.code, e.message)
      throw e
    }
  })

export const claimDraft = claim((d: { token: string }) => getClaimDraft(getFirestore(), d.token))
export const claimSubmit = claim((d: { token: string; submission: unknown }) => submitClaim(getFirestore(), d.token, d.submission))

/** Signed-in members. The `personId` claim (set by linkAccount) says whose profile it is. */
const member = <T, R>(fn: (data: T, personId: string) => Promise<R>) =>
  onCall({ maxInstances: 5 }, async (req) => {
    const personId = req.auth?.token.personId
    if (typeof personId !== 'string') throw new HttpsError('permission-denied', 'This account is not linked to a profile')
    try {
      return await fn(req.data as T, personId)
    } catch (e) {
      if (e instanceof ClaimError) throw new HttpsError(e.code, e.message)
      throw e
    }
  })

export const meDraft = member((_d: void, personId) => draftFor(getFirestore(), personId))
export const meSubmit = member((d: { submission: unknown }, personId) => submitOwnProfile(getFirestore(), personId, d.submission))

/** Ties the signed-in account to the profile behind a claim link. */
export const claimLink = onCall({ maxInstances: 5 }, async (req) => {
  if (!req.auth) throw new HttpsError('unauthenticated', 'Sign in first')
  try {
    return await linkAccount(getFirestore(), getAuth(), { uid: req.auth.uid, email: req.auth.token.email, verified: req.auth.token.email_verified }, (req.data as { token?: unknown })?.token)
  } catch (e) {
    if (e instanceof ClaimError) throw new HttpsError(e.code, e.message)
    throw e
  }
})

const originOf = (req: { rawRequest?: { headers: Record<string, string | string[] | undefined> } }) => {
  const origin = req.rawRequest?.headers.origin
  return typeof origin === 'string' && /^https:\/\/waterlooroots\.(web\.app|firebaseapp\.com)$/.test(origin) ? origin : 'https://waterlooroots.web.app'
}
const memberReq = <T, R>(fn: (data: T, personId: string, origin: string) => Promise<R>) =>
  onCall({ maxInstances: 5 }, async (req) => {
    const personId = req.auth?.token.personId
    if (typeof personId !== 'string') throw new HttpsError('permission-denied', 'This account is not linked to a profile')
    try {
      return await fn(req.data as T, personId, originOf(req))
    } catch (e) {
      if (e instanceof ClaimError) throw new HttpsError(e.code, e.message)
      throw e
    }
  })

export const teamCompanies = memberReq((_d: void, personId) => founderCompanies(getFirestore(), personId))
export const teamTag = memberReq((d: unknown, personId, origin) => tagTeammates(getFirestore(), personId, d, origin))
export const teamTagged = memberReq((d: { companyId: string }, personId) => taggedBy(getFirestore(), personId, String(d.companyId)))
export const teamNewLink = memberReq((d: { personId: string }, personId, origin) => newLinkFor(getFirestore(), personId, String(d.personId), origin))
export const meNotices = memberReq((_d: void, personId) => myNotices(getFirestore(), personId))
export const meAnswerNotice = memberReq((d: { id: string; accept: boolean }, personId) => answerNotice(getFirestore(), personId, String(d.id), d.accept === true))

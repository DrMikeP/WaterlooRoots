import '../config.js'
import { getFirestore } from 'firebase-admin/firestore'
import { HttpsError, onCall } from 'firebase-functions/v2/https'
import { answerNotice, founderCompanies, myNotices, newLinkFor, tagTeammates, taggedBy } from './team.js'
import { getAuth } from 'firebase-admin/auth'
import { flushOutbox, RESEND_API_KEY } from '../mail/handlers.js'
import type { SecretParam } from 'firebase-functions/params'
import { AddRequestError, submitAddRequest } from './addRequests.js'
import { ClaimError, draftFor, getClaimDraft, linkAccount, submitClaim, submitOwnProfile } from './handlers.js'
import { SuggestError, suggestYear } from './yearSuggestions.js'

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
  return typeof origin === 'string' && /^https:\/\/(www\.)?waterlooroots\.(web\.app|firebaseapp\.com|ca|com)$/.test(origin) ? origin : 'https://waterlooroots.web.app'
}
const memberReq = <T, R>(fn: (data: T, personId: string, origin: string) => Promise<R>, opts: { secrets?: SecretParam[] } = {}) =>
  onCall({ maxInstances: 5, ...opts }, async (req) => {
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
export const teamTag = memberReq(
  async (d: unknown, personId, origin) => {
    const results = await tagTeammates(getFirestore(), personId, d, origin)
    if (results.some((r) => r.outcome === 'email-queued')) await flushOutbox()
    return results
  },
  { secrets: [RESEND_API_KEY] },
)
export const teamTagged = memberReq((d: { companyId: string }, personId) => taggedBy(getFirestore(), personId, String(d.companyId)))
export const teamNewLink = memberReq((d: { personId: string }, personId, origin) => newLinkFor(getFirestore(), personId, String(d.personId), origin))
export const meNotices = memberReq((_d: void, personId) => myNotices(getFirestore(), personId))
export const meAnswerNotice = memberReq((d: { id: string; accept: boolean }, personId) => answerNotice(getFirestore(), personId, String(d.id), d.accept === true))

/** Public: anyone can ask to be added to a company or a move. The request waits for an admin. */
export const addMyself = onCall({ maxInstances: 3 }, async (req) => {
  try {
    return await submitAddRequest(getFirestore(), req.data)
  } catch (e) {
    if (e instanceof AddRequestError) throw new HttpsError(e.code, e.message)
    throw e
  }
})

/** Public: offer a founding year for a company that has none. It waits for an admin. */
export const suggestFoundingYear = onCall({ maxInstances: 3 }, async (req) => {
  try {
    return await suggestYear(getFirestore(), req.data)
  } catch (e) {
    if (e instanceof SuggestError) throw new HttpsError(e.code, e.message)
    throw e
  }
})

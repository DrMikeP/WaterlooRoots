import '../config.js'
import { getFirestore } from 'firebase-admin/firestore'
import { HttpsError, onCall } from 'firebase-functions/v2/https'
import { ClaimError, getClaimDraft, submitClaim } from './handlers.js'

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

import '../config.js'
import { getAuth } from 'firebase-admin/auth'
import { getFirestore } from 'firebase-admin/firestore'
import { HttpsError, onCall, type CallableRequest } from 'firebase-functions/v2/https'
import type { SecretParam } from 'firebase-functions/params'
import { MailConfigError, sendTestEmail } from '../mail/outbox.js'
import { RESEND_API_KEY } from '../mail/handlers.js'
import { MailError, sendViaResend } from '../mail/resend.js'
import { createKey, listKeys, revokeKey, setAutoAccept } from '../api/keys.js'
import { approve, listQueue, reject, submitBatch } from '../api/queue.js'
import { ApiAuthError } from '../api/keys.js'
import { BatchError } from '../api/apply.js'
import { previewPublish, publishHistory } from './publishPreview.js'
import { AddRequestError, listAddRequests, resolveAddRequest } from '../claims/addRequests.js'
import { createClaimInvite, ClaimError } from '../claims/handlers.js'
import { AdminError, deleteEvent, deleteFund, deleteFundRole, deleteInvestment, isAllowedAdmin, listFunds, saveFund, saveFundRole, saveInvestment, listAdmins, listCompanies, updateCompany, listPeople, overview, parsePdfs, previewImport, publish, removeAdmin, setPublicSource, saveEvent, saveImport, setPeopleHidden } from './handlers.js'
import { SuggestError, listYearSuggestions, resolveYearSuggestion } from '../claims/yearSuggestions.js'

/** Runs an admin operation; the caller must hold the `admin` claim (set by claimAdmin). */
function admin<T, R>(fn: (data: T, email: string) => Promise<R> | R, opts: { memory?: '256MiB' | '512MiB' | '1GiB'; timeoutSeconds?: number; secrets?: SecretParam[] } = {}) {
  return onCall({ memory: opts.memory ?? '256MiB', timeoutSeconds: opts.timeoutSeconds ?? 60, maxInstances: 3, ...(opts.secrets && { secrets: opts.secrets }) }, async (req: CallableRequest<T>) => {
    if (req.auth?.token.admin !== true || !req.auth.token.email) throw new HttpsError('permission-denied', 'Admins only')
    // The claim can outlive an ID token, so the allowlist is re-checked on every call.
    if (!(await isAllowedAdmin(getFirestore(), req.auth.token.email, req.auth.token.email_verified))) throw new HttpsError('permission-denied', 'Admins only')
    try {
      return await fn(req.data, req.auth.token.email)
    } catch (e) {
      if (e instanceof AdminError) throw new HttpsError(e.code, e.message)
      throw e
    }
  })
}

/**
 * Signed-in users on the admin allowlist get the `admin` claim. Anyone else is told no.
 * The client then refreshes its ID token to pick the claim up.
 */
export const claimAdmin = onCall({ maxInstances: 3 }, async (req) => {
  if (!req.auth) throw new HttpsError('unauthenticated', 'Sign in first')
  const { email, email_verified } = req.auth.token
  if (!(await isAllowedAdmin(getFirestore(), email, email_verified))) throw new HttpsError('permission-denied', 'This email is not on the admin list')
  await getAuth().setCustomUserClaims(req.auth.uid, { ...(await getAuth().getUser(req.auth.uid)).customClaims, admin: true })
  return { admin: true }
})

/** Sends a sample email to the signed-in admin's own address, never anywhere else. */
export const adminSendTestEmail = admin(
  async (_d: void, email) => {
    try {
      await sendTestEmail(getFirestore(), (mail, key) => sendViaResend(RESEND_API_KEY.value(), mail, key), email)
      return { sentTo: email }
    } catch (e) {
      if (e instanceof MailConfigError) throw new HttpsError('failed-precondition', e.message)
      if (e instanceof MailError) throw new HttpsError('unavailable', e.message)
      throw e
    }
  },
  { secrets: [RESEND_API_KEY] },
)
export const adminOverview = admin(() => overview(getFirestore()))
export const adminListPeople = admin(() => listPeople(getFirestore()))
export const adminParsePdfs = admin((d: { files: { name: string; data: string }[] }) => parsePdfs(d.files), { memory: '1GiB', timeoutSeconds: 120 })
export const adminPreviewImport = admin((d: unknown) => previewImport(d))
export const adminSaveImport = admin((d: unknown, email) => saveImport(getFirestore(), d, email), { timeoutSeconds: 120 })
export const adminSetHidden = admin((d: { ids: string[]; hidden: boolean }) => setPeopleHidden(getFirestore(), d.ids, d.hidden === true))
export const adminPublish = admin((_d: void, email) => publish(getFirestore(), email))
export const adminPreviewPublish = admin(() => previewPublish(getFirestore()), { memory: '512MiB' })
export const adminPublishHistory = admin(() => publishHistory(getFirestore()))
export const adminUpdateCompany = admin(async (d: { id: string } & Record<string, unknown>) => { await updateCompany(getFirestore(), String(d?.id), d); return { id: String(d.id) } })
export const adminListCompanies = admin(() => listCompanies(getFirestore()))
export const adminSaveEvent = admin((d: unknown, email) => saveEvent(getFirestore(), d, email))
export const adminDeleteEvent = admin((d: { id: string }) => deleteEvent(getFirestore(), d.id))
export const adminListAdmins = admin(() => listAdmins(getFirestore()))
export const adminRemoveAdmin = admin((d: { email: string }, email) => removeAdmin(getFirestore(), getAuth(), d.email, email))
export const adminCreateClaim = admin(async (d: { personId: string }, email) => {
  try {
    return await createClaimInvite(getFirestore(), String(d.personId), email, 'admin')
  } catch (e) {
    if (e instanceof ClaimError) throw new AdminError('invalid-argument', e.message)
    throw e
  }
})
export const adminSetPublicSource = admin((d: { personId: string; url: string | null }) => setPublicSource(getFirestore(), String(d.personId), d.url ? String(d.url) : null))
export const adminListFunds = admin(() => listFunds(getFirestore()))
export const adminSaveFund = admin((d: unknown) => saveFund(getFirestore(), d))
export const adminDeleteFund = admin((d: { id: string }) => deleteFund(getFirestore(), d.id))
export const adminSaveInvestment = admin((d: unknown, email) => saveInvestment(getFirestore(), d, email))
export const adminSaveFundRole = admin((d: unknown, email) => saveFundRole(getFirestore(), d, email))
export const adminDeleteFundRole = admin((d: { id: string }) => deleteFundRole(getFirestore(), d.id))
export const adminDeleteInvestment = admin((d: { id: string }) => deleteInvestment(getFirestore(), d.id))

/** Keys for outside research agents (docs/RESEARCH_API.md). The key is shown once, here, and never stored. */
export const adminCreateApiKey = admin((d: { label: string }, email) => createKey(getFirestore(), String(d?.label ?? ''), email))
export const adminListApiKeys = admin(() => listKeys(getFirestore()))
export const adminRevokeApiKey = admin((d: { id: string }) => revokeKey(getFirestore(), String(d?.id)))

export const adminSetApiKeyAutoAccept = admin((d: { id: string; on: boolean }) => setAutoAccept(getFirestore(), String(d?.id), d?.on === true))
export const adminListYearSuggestions = admin(() => listYearSuggestions(getFirestore()))
export const adminResolveYearSuggestion = admin(async (d: { id: string; decision: string }, email) => {
  try {
    await resolveYearSuggestion(getFirestore(), d?.id, d?.decision, email)
  } catch (e) {
    if (e instanceof SuggestError) throw new HttpsError(e.code === 'not-found' ? 'not-found' : 'invalid-argument', e.message)
    throw e
  }
})
export const adminListAddRequests = admin(() => listAddRequests(getFirestore()))
export const adminResolveAddRequest = admin(async (d: { id: string; status: string }, email) => {
  try {
    await resolveAddRequest(getFirestore(), d.id, d.status, email)
  } catch (e) {
    if (e instanceof AddRequestError) throw new HttpsError(e.code, e.message)
    throw e
  }
})
export const adminListApiQueue = admin(() => listQueue(getFirestore()))
export const adminApproveApiBatch = admin(async (d: { id: string; skip?: string[] }, email) => {
  try {
    return await approve(getFirestore(), String(d?.id), email, { skip: Array.isArray(d?.skip) ? d.skip.map(String).slice(0, 500) : [] })
  } catch (e) {
    if (e instanceof BatchError) throw new HttpsError('failed-precondition', e.message)
    throw e
  }
}, { memory: '512MiB', timeoutSeconds: 120 })
export const adminRejectApiBatch = admin(async (d: { id: string }, email) => {
  try {
    await reject(getFirestore(), String(d?.id), email)
  } catch (e) {
    if (e instanceof BatchError) throw new HttpsError('failed-precondition', e.message)
    throw e
  }
})

/** An admin uploads a batch file from /admin: same checks and review queue as the API, signed in as themselves instead of with a key. */
export const adminUploadBatch = admin(
  async (d: { batch: unknown; applyNow?: boolean; replace?: boolean; all?: boolean }, email) => {
    try {
      const r = await submitBatch(getFirestore(), { id: `admin:${email}`, label: `upload by ${email}`, autoAccept: d?.applyNow === true }, d?.batch, { replace: d?.replace === true, all: d?.all === true })
      return { queued: r.queued ?? null, applied: r.applied ?? null, summary: r.summary }
    } catch (e) {
      if (e instanceof BatchError) throw new HttpsError('invalid-argument', e.message)
      if (e instanceof ApiAuthError) throw new HttpsError('resource-exhausted', e.message)
      throw e
    }
  },
  { memory: '512MiB', timeoutSeconds: 300 },
)

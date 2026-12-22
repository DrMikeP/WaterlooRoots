import { getAuth, GoogleAuthProvider, isSignInWithEmailLink, signInWithPopup, onIdTokenChanged, sendSignInLinkToEmail, signInWithEmailLink, signOut, type User } from 'firebase/auth'
import { getFunctions, httpsCallable } from 'firebase/functions'
import { useCallback, useEffect, useState } from 'react'
import { app } from './firebase'

export const auth = getAuth(app)
const functions = getFunctions(app, 'northamerica-northeast2')
const call = <In, Out>(name: string) => httpsCallable<In, Out>(functions, name)

/** Google sign-in in a popup. Google's verified email is what the admin list and claim links are matched against. */
export async function signInWithGoogle() {
  const provider = new GoogleAuthProvider()
  provider.setCustomParameters({ prompt: 'select_account' })
  try {
    await signInWithPopup(auth, provider)
  } catch (e) {
    const code = (e as { code?: string }).code
    if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') return
    if (code === 'auth/popup-blocked') throw new Error('Your browser blocked the Google window. Allow pop-ups for this site and try again.')
    if (code === 'auth/operation-not-allowed') throw new Error('Google sign-in is not switched on yet (Firebase console > Authentication > Sign-in method > Google).')
    if (code === 'auth/unauthorized-domain') throw new Error('This web address is not on the Firebase authorized domains list yet.')
    throw e
  }
}

const EMAIL_KEY = 'adminSignInEmail'
const ADMIN_PATH = '/admin'

export type AdminState =
  | { status: 'loading' }
  | { status: 'signed-out' }
  | { status: 'checking'; user: User }
  | { status: 'not-admin'; user: User }
  | { status: 'admin'; user: User }

/** Admin sign-in: email link, then `claimAdmin` turns an allowlisted email into the admin claim. */
export function useAdmin() {
  const [state, setState] = useState<AdminState>({ status: 'loading' })
  const [message, setMessage] = useState<string | undefined>()

  const check = useCallback(async (user: User) => {
    setState({ status: 'checking', user })
    let token = await user.getIdTokenResult()
    if (token.claims.admin !== true) {
      try {
        await call<void, { admin: boolean }>('claimAdmin')()
        token = await user.getIdTokenResult(true)
      } catch {
        setState({ status: 'not-admin', user })
        return
      }
    }
    setState(token.claims.admin === true ? { status: 'admin', user } : { status: 'not-admin', user })
  }, [])

  useEffect(() => {
    // Finish sign-in when the visitor arrives from the emailed link.
    if (isSignInWithEmailLink(auth, window.location.href)) {
      const email = localStorage.getItem(EMAIL_KEY) ?? window.prompt('Confirm your email to finish signing in')
      if (email) {
        signInWithEmailLink(auth, email, window.location.href)
          .then(() => {
            localStorage.removeItem(EMAIL_KEY)
            window.history.replaceState(null, '', ADMIN_PATH)
          })
          .catch((e: Error) => setMessage(`Sign-in failed: ${e.message}`))
      }
    }
    return onIdTokenChanged(auth, (user) => {
      if (!user) setState({ status: 'signed-out' })
      else void check(user)
    })
  }, [check])

  return {
    state,
    message,
    sendLink: async (email: string) => {
      await sendSignInLinkToEmail(auth, email, { url: `${window.location.origin}${ADMIN_PATH}`, handleCodeInApp: true })
      localStorage.setItem(EMAIL_KEY, email)
    },
    signOut: () => signOut(auth),
  }
}

export interface PublishChange { kind: 'company' | 'person'; id: string; name: string; change: 'added' | 'removed' | 'changed'; fields?: string[] }
export interface PublishCounts { people: number; companies: number; links: number }
export interface PublishPreview { live: PublishCounts | null; after: PublishCounts; changes: PublishChange[]; total: { added: number; removed: number; changed: number }; truncated: boolean }
export interface PublishLogRow { id: string; at: string; by: string; people: number; companies: number; added: number; removed: number; changed: number }
export interface Overview {
  /** Batches waiting in the research queue, visitor requests to be added, records changed since the last publish, companies with no founding year. */
  toReview: number
  requests: number
  notLive: number
  missingFacts: number
  people: number
  hidden: number
  companies: number
  roles: number
  hires: number
  published: { generatedAt: string; people: number } | null
}
export interface PersonRow {
  id: string
  name: string
  headline: string
  status: string
  hidden: boolean
  publicSource: string
}
export interface ParsedProfileJson {
  name: string
  linkedinUrl?: string
  roles: { company: string; title: string; kind: string; start?: { year: number }; end?: { year: number }; current: boolean }[]
  education: { school: string; degree?: string; startYear?: number; endYear?: number }[]
  warnings: string[]
  [k: string]: unknown
}
export interface ImportPreview {
  report: string[]
  counts: { people: number; companies: number; institutions: number; coFounderLinks: number; suggestedHires: number; education: number }
  people: { id: string; name: string; roles: number }[]
  possibleFounders: { personId: string; personName: string; companyId: string; companyName: string }[]
  suggestedEvents: SuggestedEvent[]
}
export interface SuggestedEvent {
  kind: 'acquisition'
  companyId: string
  companyName: string
  intoCompanyId?: string
  intoName?: string
  intoCompanyName: string
  year: number
  source: string
  evidence: string
}
export interface EventInput {
  kind: 'acquisition' | 'rename' | 'merger'
  companyId: string
  intoCompanyId?: string
  intoName?: string
  newName?: string
  year: number
}
export interface ImportInput {
  profiles: ParsedProfileJson[]
  confirmedFounders: { person: string; company: string }[]
  events: EventInput[]
}

export interface EventRow extends EventInput {
  id: string
  companyName: string
  intoCompanyName: string
  confirmed: boolean
  source: string
}
export interface YearSuggestionRow { id: string; companyId: string; companyName: string; year: number; source?: string; createdAt: string }
export interface CompanyRow {
  id: string
  name: string
  type: string
  foundedYear?: number
  hqCity?: string
  endYear?: number
  headcount?: number
  website?: string
  hasLogo: boolean
  hidden: boolean
  lifeStatus?: string
  sources: { label: string; url: string }[]
}
export interface CompanyEdit { lifeStatus?: string | null; foundedYear?: number | null; endYear?: number | null; headcount?: number | null; hqCity?: string | null; hidden?: boolean }
export interface CompanyList {
  companies: CompanyRow[]
  events: EventRow[]
}

export interface FundList {
  funds: { id: string; name: string; kind: 'fund' | 'angel-network' | 'program'; foundedYear?: number; city?: string }[]
  investments: { id: string; fundId: string; companyId: string; fundName: string; companyName: string; year?: number }[]
  fundRoles: { id: string; fundId: string; personId: string; fundName: string; personName: string; title?: string; startYear?: number; endYear?: number; current?: boolean }[]
}

export interface Enrichments {
  usage: { lookups: number; inputTokens: number; outputTokens: number; searches: number; dailyLimit: number; perRun: number }
  unlooked: number
  pending: { companyId: string; companyName: string; website?: string; foundedYear?: number; logoUrl?: string; sources: string[]; confidence: 'high' | 'medium' | 'low'; note?: string; current: { website?: string; foundedYear?: number; hasLogo: boolean } }[]
}

export const api = {
  enrichments: () => call<void, Enrichments>('adminListEnrichments')().then((r) => r.data),
  enrich: (ids?: string[]) => call<{ ids?: string[] }, { results: { companyId: string; outcome: string; error?: string }[] }>('adminEnrichCompanies')({ ids }).then((r) => r.data),
  decideEnrichment: (d: { companyId: string; decision: 'approve' | 'reject'; apply?: { website?: boolean; foundedYear?: boolean; logo?: boolean } }) => call<typeof d, { applied: string[]; logoError?: string }>('adminDecideEnrichment')(d).then((r) => r.data),
  funds: () => call<void, FundList>('adminListFunds')().then((r) => r.data),
  saveFund: (f: { name: string; kind: string; foundedYear?: number; city?: string }) => call<typeof f, { id: string }>('adminSaveFund')(f).then((r) => r.data),
  deleteFund: (id: string) => call<{ id: string }, { deleted: string }>('adminDeleteFund')({ id }).then((r) => r.data),
  saveInvestment: (i: { fundId: string; companyId: string; year?: number }) => call<typeof i, { id: string }>('adminSaveInvestment')(i).then((r) => r.data),
  saveFundRole: (r: { fundId: string; personId: string; title?: string; startYear?: number; endYear?: number; current?: boolean }) => call<typeof r, { id: string }>('adminSaveFundRole')(r).then((x) => x.data),
  deleteFundRole: (id: string) => call<{ id: string }, { deleted: string }>('adminDeleteFundRole')({ id }).then((r) => r.data),
  deleteInvestment: (id: string) => call<{ id: string }, { deleted: string }>('adminDeleteInvestment')({ id }).then((r) => r.data),
  setPublicSource: (personId: string, url: string | null) => call<{ personId: string; url: string | null }, { personId: string }>('adminSetPublicSource')({ personId, url }).then((r) => r.data),
  createClaim: (personId: string) => call<{ personId: string }, { token: string; expiresAt: string }>('adminCreateClaim')({ personId }).then((r) => r.data),
  admins: () => call<void, string[]>('adminListAdmins')().then((r) => r.data),
  removeAdmin: (email: string) => call<{ email: string }, { removed: string }>('adminRemoveAdmin')({ email }).then((r) => r.data),
  companies: () => call<void, CompanyList>('adminListCompanies')().then((r) => r.data),
  updateCompany: (id: string, edit: CompanyEdit) => call<CompanyEdit & { id: string }, { id: string }>('adminUpdateCompany')({ id, ...edit }).then((r) => r.data),
  saveEvent: (e: EventInput) => call<EventInput, { id: string }>('adminSaveEvent')(e).then((r) => r.data),
  deleteEvent: (id: string) => call<{ id: string }, { deleted: string }>('adminDeleteEvent')({ id }).then((r) => r.data),
  apiKeys: () => call<void, { id: string; label: string; createdAt: string; lastUsedAt: string | null; revoked: boolean; uses: number; autoAccept: boolean; rejections: number }[]>('adminListApiKeys')().then((r) => r.data),
  createApiKey: (label: string) => call<{ label: string }, { key: string; id: string }>('adminCreateApiKey')({ label }).then((r) => r.data),
  revokeApiKey: (id: string) => call<{ id: string }, void>('adminRevokeApiKey')({ id }).then(() => undefined),
  setApiKeyAutoAccept: (id: string, on: boolean) => call<{ id: string; on: boolean }, void>('adminSetApiKeyAutoAccept')({ id, on }).then(() => undefined),
  gooseRuns: () => call<void, GooseInfo>('adminGooseRuns')().then((r) => r.data),
  // Waits for the whole run (up to 9 minutes), so the default 70 s client timeout is raised.
  runGoose: (limit: number) => httpsCallable<{ limit: number }, GooseRun>(functions, 'adminRunGoose', { timeout: 560_000 })({ limit }).then((r) => r.data),
  addRequests: () => call<void, AddRequestRow[]>('adminListAddRequests')().then((r) => r.data),
  resolveAddRequest: (id: string, status: 'done' | 'dismissed') => call<{ id: string; status: string }, void>('adminResolveAddRequest')({ id, status }).then(() => undefined),
  apiQueue: () => call<void, ApiQueueRow[]>('adminListApiQueue')().then((r) => r.data),
  approveApiBatch: (id: string, skip: string[] = []) => call<{ id: string; skip: string[] }, unknown>('adminApproveApiBatch')({ id, skip }).then((r) => r.data),
  rejectApiBatch: (id: string) => call<{ id: string }, void>('adminRejectApiBatch')({ id }).then(() => undefined),
  uploadBatch: (batch: unknown, o: { applyNow: boolean; replace: boolean }) => call<{ batch: unknown; applyNow: boolean; replace: boolean }, { queued: string | null; applied: { logoErrors?: string[] } | null; summary: { newCompanies: string[]; updatedCompanies: string[]; people: number; notStored: string[]; logos?: string[]; funds?: string[]; investments?: number; fundRoles?: number } }>('adminUploadBatch')({ batch, ...o }).then((r) => r.data),
  yearSuggestions: () => call<void, YearSuggestionRow[]>('adminListYearSuggestions')().then((r) => r.data),
  resolveYearSuggestion: (id: string, decision: 'accept' | 'dismiss') => call<{ id: string; decision: string }, void>('adminResolveYearSuggestion')({ id, decision }).then(() => undefined),
  sendTestEmail: () => call<void, { sentTo: string }>('adminSendTestEmail')().then((r) => r.data),
  previewPublish: () => call<void, PublishPreview>('adminPreviewPublish')().then((r) => r.data),
  publishHistory: () => call<void, PublishLogRow[]>('adminPublishHistory')().then((r) => r.data),
  overview: () => call<void, Overview>('adminOverview')().then((r) => r.data),
  people: () => call<void, PersonRow[]>('adminListPeople')().then((r) => r.data),
  parsePdfs: (files: { name: string; data: string }[]) =>
    call<{ files: { name: string; data: string }[] }, { profiles: ParsedProfileJson[]; errors: { name: string; message: string }[] }>('adminParsePdfs')({ files }).then((r) => r.data),
  preview: (input: ImportInput) => call<ImportInput, ImportPreview>('adminPreviewImport')(input).then((r) => r.data),
  save: (input: ImportInput) => call<ImportInput, { written: number; skipped: string[]; people: number }>('adminSaveImport')(input).then((r) => r.data),
  setHidden: (ids: string[], hidden: boolean) => call<{ ids: string[]; hidden: boolean }, { updated: number }>('adminSetHidden')({ ids, hidden }).then((r) => r.data),
  publish: () => call<void, { people: number; companies: number; links: number }>('adminPublish')().then((r) => r.data),
}

export interface GooseRun { id: string; status: 'running' | 'done' | 'failed'; startedAt: string; by: string; total: number; done: number; failed: number; found: number; queued: number; log: string[]; message?: string }
export interface GooseInfo { runs: GooseRun[]; gaps: number; batchSizes: number[]; dailyLimit: number }
export interface AddRequestRow { id: string; name: string; email: string; note: string; linkedinUrl?: string; companyId?: string; fromId?: string; toId?: string; status: 'open' | 'done' | 'dismissed'; createdAt: string }
export interface ApiQueueRow {
  id: string
  at: string
  by: string
  status: 'pending' | 'approved' | 'rejected' | 'failed'
  summary: { newCompanies: string[]; updatedCompanies: string[]; people: number; notStored: string[]; logos?: string[]; funds?: string[]; investments?: number; fundRoles?: number }
  sources: { label: string; url: string }[]
  facts: { id: string; foundedYear?: number; hqCity?: string; endYear?: number; headcount?: number; operating?: string }[]
  /** Funds, investments and fund people, one readable line each. */
  capital?: string[]
  /** What the database holds now, per company (pending batches only). */
  now?: Record<string, { name?: string; foundedYear?: number; hqCity?: string; endYear?: number; headcount?: number; operating?: string }>
  note?: string
}

import '../config.js'
import { getFirestore } from 'firebase-admin/firestore'
import { getStorage } from 'firebase-admin/storage'
import { defineSecret } from 'firebase-functions/params'
import { onRequest } from 'firebase-functions/v2/https'
import { HttpsError, onCall, type CallableRequest } from 'firebase-functions/v2/https'
import { isAllowedAdmin } from '../admin/handlers.js'
import { researchOne } from '../seed/goose.js'
import { GooseError, listGooseRuns, runGoose } from '../seed/gooseRun.js'
import { lookupCompany } from './claude.js'
import { decideEnrichment, EnrichError, enrichCompanies, listEnrichments } from './handlers.js'
import { fetchLogo } from './safeFetch.js'

const ANTHROPIC_API_KEY = defineSecret('ANTHROPIC_API_KEY')

function admin<T, R>(fn: (data: T, email: string) => Promise<R>, opts: { secrets?: (typeof ANTHROPIC_API_KEY)[]; timeoutSeconds?: number; memory?: '256MiB' | '512MiB' } = {}) {
  return onCall({ memory: opts.memory ?? '256MiB', timeoutSeconds: opts.timeoutSeconds ?? 60, maxInstances: 2, ...(opts.secrets && { secrets: opts.secrets }) }, async (req: CallableRequest<T>) => {
    if (req.auth?.token.admin !== true || !req.auth.token.email) throw new HttpsError('permission-denied', 'Admins only')
    if (!(await isAllowedAdmin(getFirestore(), req.auth.token.email, req.auth.token.email_verified))) throw new HttpsError('permission-denied', 'Admins only')
    try {
      return await fn(req.data, req.auth.token.email)
    } catch (e) {
      if (e instanceof EnrichError || e instanceof GooseError) throw new HttpsError(e.code, e.message)
      throw e
    }
  })
}

/** Looks up a few companies (named, or the next ones with no website) and queues suggestions for approval. */
export const adminEnrichCompanies = admin((d: { ids?: string[] } | undefined) => enrichCompanies(getFirestore(), (c) => lookupCompany(ANTHROPIC_API_KEY.value(), c), Array.isArray(d?.ids) ? d.ids.map(String) : undefined), { secrets: [ANTHROPIC_API_KEY], timeoutSeconds: 540, memory: '512MiB' })
/** Goose research from the admin page: waits for the run (up to 9 minutes) while the page shows progress from `adminGooseRuns`. */
export const adminRunGoose = admin((d: { limit?: number } | undefined, email) => runGoose(getFirestore(), { limit: d?.limit, by: email, research: (c, want) => researchOne(ANTHROPIC_API_KEY.value(), c, want) }), { secrets: [ANTHROPIC_API_KEY], timeoutSeconds: 540, memory: '512MiB' })
export const adminGooseRuns = admin(() => listGooseRuns(getFirestore()))
export const adminListEnrichments = admin(() => listEnrichments(getFirestore()))
export const adminDecideEnrichment = admin(
  (d: { companyId: string; decision: string; apply?: { website?: boolean; foundedYear?: boolean; logo?: boolean } }, email) =>
    decideEnrichment(getFirestore(), d, email, {
      fetchLogo: (url) => fetchLogo(url),
      saveLogo: async (id, bytes, contentType) => {
        await getStorage().bucket().file(`logos/${id}`).save(bytes, { contentType, resumable: false, metadata: { cacheControl: 'public, max-age=86400' } })
      },
    }),
  { memory: '512MiB', timeoutSeconds: 60 },
)

/** GET /logo/<company id>: a logo an admin approved, served from our own storage. */
export const logo = onRequest(async (req, res) => {
  const id = decodeURIComponent(req.path.replace(/^\/logo\//, '')).replace(/\.\w+$/, '').toLowerCase()
  if (!/^[a-z0-9][a-z0-9-]{0,100}$/.test(id)) return void res.status(404).end()
  try {
    const file = getStorage().bucket().file(`logos/${id}`)
    const [meta] = await file.getMetadata()
    const [bytes] = await file.download()
    res.set('Content-Type', String(meta.contentType ?? 'image/png')).set('Cache-Control', 'public, max-age=3600, s-maxage=86400').set('X-Content-Type-Options', 'nosniff').send(bytes)
  } catch {
    res.status(404).end()
  }
})

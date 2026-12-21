import { FieldValue, type Firestore } from 'firebase-admin/firestore'
import { Enrichment } from '../model/schema.js'
import type { Found, Usage } from './claude.js'
import { FetchRefused } from './safeFetch.js'

/** Cost guards: how many companies one click looks up, and how many per day across all clicks. */
export const PER_RUN = 10
export const DAILY_LOOKUPS = 40

export class EnrichError extends Error {
  constructor(
    readonly code: 'invalid-argument' | 'failed-precondition' | 'not-found',
    message: string,
  ) {
    super(message)
  }
}

export type Ask = (c: { name: string; kind: 'company' | 'institution'; years: string }) => Promise<{ found: Found; usage: Usage }>

const dayOf = (d: Date) => d.toISOString().slice(0, 10)

export async function usageToday(db: Firestore, now = new Date()) {
  const d = (await db.doc(`enrichmentUsage/${dayOf(now)}`).get()).data() ?? {}
  return { lookups: (d.lookups as number) ?? 0, inputTokens: (d.inputTokens as number) ?? 0, outputTokens: (d.outputTokens as number) ?? 0, searches: (d.searches as number) ?? 0, dailyLimit: DAILY_LOOKUPS, perRun: PER_RUN }
}

/** Companies that have no website yet and have never been looked up, oldest-named first. */
async function nextTargets(db: Firestore, limit: number) {
  const [companies, done] = await Promise.all([db.collection('companies').orderBy('name').get(), db.collection('enrichments').get()])
  const seen = new Set(done.docs.map((d) => d.id))
  return companies.docs.filter((c) => !seen.has(c.id) && !c.get('links')?.website && !c.get('placeholder')).slice(0, limit).map((c) => c.id)
}

/** Looks up the given companies (or the next ones that need it) and stores suggestions for an admin to approve. */
export async function enrichCompanies(db: Firestore, ask: Ask, ids: string[] | undefined, now = new Date()) {
  const targets = (ids?.length ? ids : await nextTargets(db, PER_RUN)).slice(0, PER_RUN)
  const results: { companyId: string; outcome: 'suggested' | 'nothing-found' | 'failed' | 'over-budget'; error?: string }[] = []
  for (const companyId of targets) {
    const company = await db.doc(`companies/${companyId}`).get()
    if (!company.exists) {
      results.push({ companyId, outcome: 'failed', error: 'Unknown company' })
      continue
    }
    if ((await usageToday(db, now)).lookups >= DAILY_LOOKUPS) {
      results.push({ companyId, outcome: 'over-budget' })
      continue
    }
    const roles = await db.collection('roles').where('companyId', '==', companyId).get()
    const starts = roles.docs.map((r) => r.get('startYear') as number | undefined).filter((y): y is number => !!y)
    const years = starts.length ? `from about ${Math.min(...starts)}` : 'at an unknown time'
    try {
      const { found, usage } = await ask({ name: company.get('name') as string, kind: company.get('type') === 'institution' ? 'institution' : 'company', years })
      await db.doc(`enrichmentUsage/${dayOf(now)}`).set({ lookups: FieldValue.increment(1), inputTokens: FieldValue.increment(usage.inputTokens), outputTokens: FieldValue.increment(usage.outputTokens), searches: FieldValue.increment(usage.searches) }, { merge: true })
      const useful = !!(found.website || found.foundedYear || found.logoUrl)
      await db.doc(`enrichments/${companyId}`).set(
        Enrichment.parse({ companyId, state: useful ? 'pending' : 'rejected', ...(found.website && { website: found.website }), ...(found.foundedYear && { foundedYear: found.foundedYear }), ...(found.logoUrl && { logoUrl: found.logoUrl }), sources: found.sources, confidence: found.confidence, ...(found.note && { note: found.note }), createdAt: now.toISOString(), ...(!useful && { decidedBy: 'lookup', decidedAt: now.toISOString(), applied: [] }) }),
      )
      results.push({ companyId, outcome: useful ? 'suggested' : 'nothing-found' })
    } catch (e) {
      results.push({ companyId, outcome: 'failed', error: (e as Error).message.slice(0, 200) })
    }
  }
  return { results, usage: await usageToday(db, now) }
}

export async function listEnrichments(db: Firestore, now = new Date()) {
  const [pending, companies] = await Promise.all([db.collection('enrichments').where('state', '==', 'pending').get(), db.collection('companies').get()])
  const info = new Map(companies.docs.map((c) => [c.id, { name: c.get('name') as string, website: c.get('links')?.website as string | undefined, foundedYear: c.get('foundedYear') as number | undefined, hasLogo: !!c.get('logo') }]))
  return {
    usage: await usageToday(db, now),
    pending: pending.docs.map((d) => ({ ...Enrichment.parse(d.data()), companyName: info.get(d.id)?.name ?? d.id, current: info.get(d.id) ?? { name: d.id, hasLogo: false } })),
    unlooked: (await nextTargets(db, 1000)).length,
  }
}

export interface Deps {
  fetchLogo: (url: string) => Promise<{ bytes: Buffer; contentType: 'image/png' | 'image/jpeg' | 'image/webp' }>
  saveLogo: (companyId: string, bytes: Buffer, contentType: string) => Promise<void>
}

/** Applies the parts of a suggestion the admin ticked (or rejects it). The logo is copied into our own storage. */
export async function decideEnrichment(db: Firestore, input: { companyId?: unknown; decision?: unknown; apply?: { website?: boolean; foundedYear?: boolean; logo?: boolean } }, by: string, deps: Deps, now = new Date()) {
  const companyId = String(input.companyId ?? '')
  const ref = db.doc(`enrichments/${companyId}`)
  const snap = await ref.get()
  if (!snap.exists || snap.get('state') !== 'pending') throw new EnrichError('failed-precondition', 'That suggestion is not waiting for a decision')
  const e = Enrichment.parse(snap.data())
  if (input.decision === 'reject') {
    await ref.update({ state: 'rejected', decidedBy: by, decidedAt: now.toISOString(), applied: [] })
    return { applied: [] as string[] }
  }
  if (input.decision !== 'approve') throw new EnrichError('invalid-argument', 'Approve or reject')
  const apply = input.apply ?? {}
  const company = db.doc(`companies/${companyId}`)
  if (!(await company.get()).exists) throw new EnrichError('not-found', 'That company no longer exists')
  const update: Record<string, unknown> = { updatedAt: now.toISOString() }
  const applied: string[] = []
  let logoError: string | undefined
  if (apply.website && e.website) {
    update['links.website'] = e.website
    applied.push('website')
  }
  if (apply.foundedYear && e.foundedYear) {
    update.foundedYear = e.foundedYear
    applied.push('foundedYear')
  }
  if (apply.logo && e.logoUrl) {
    try {
      const { bytes, contentType } = await deps.fetchLogo(e.logoUrl)
      await deps.saveLogo(companyId, bytes, contentType)
      update.logo = { contentType, updatedAt: now.toISOString() }
      applied.push('logo')
    } catch (err) {
      logoError = err instanceof FetchRefused ? err.message : 'The logo could not be downloaded'
    }
  }
  await company.update(update)
  await ref.update({ state: 'approved', decidedBy: by, decidedAt: now.toISOString(), applied })
  return { applied, ...(logoError && { logoError }) }
}

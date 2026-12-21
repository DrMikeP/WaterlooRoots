/**
 * Applies a research batch straight to the live database, then republishes the public snapshot.
 * The batch is the seed-file format (docs/seed/waterloo): new companies and people, plus `companyFacts`
 * for companies that already exist. Facts only fill what is missing unless `replace` is set. Every
 * source must be an https URL. Public sources only: LinkedIn URLs are refused.
 */
import { z } from 'zod'
import type { Firestore } from 'firebase-admin/firestore'
import { Company, eventId } from '../model/schema.js'
import { fetchLogo as defaultFetchLogo, FetchRefused } from '../enrich/safeFetch.js'
import { publishGraph, saveRecords } from '../model/store.js'
import { SeedCompany, SeedPerson, SeedSource } from '../seed/schema.js'
import { seedToRecords } from '../seed/toRecords.js'

export class BatchError extends Error {}

const year = z.number().int().min(1900).max(2100)
type LogoType = 'image/png' | 'image/jpeg' | 'image/webp'
/** A logo is either a link the server downloads or the image itself (base64, up to 150 KB). SVG is refused: it can carry scripts. */
const Logo = z.union([
  z.object({ url: z.url({ protocol: /^https$/ }) }),
  z.object({ contentType: z.enum(['image/png', 'image/jpeg', 'image/webp']), data: z.string().max(220_000) }),
])
export const MAX_INLINE_LOGO_BYTES = 150 * 1024

/** Checks the bytes really are the image type claimed. */
export function sniffImage(bytes: Buffer): LogoType | null {
  if (bytes.length > 8 && bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png'
  if (bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg'
  if (bytes.length > 12 && bytes.subarray(0, 4).toString('latin1') === 'RIFF' && bytes.subarray(8, 12).toString('latin1') === 'WEBP') return 'image/webp'
  return null
}
function inlineLogo(l: { contentType: LogoType; data: string }) {
  const bytes = Buffer.from(l.data, 'base64')
  if (!bytes.length || bytes.length > MAX_INLINE_LOGO_BYTES) throw new BatchError('An inline logo must be a non-empty image of at most 150 KB')
  if (sniffImage(bytes) !== l.contentType) throw new BatchError('The inline logo bytes are not the image type claimed (png, jpeg or webp only)')
  return { bytes, contentType: l.contentType }
}

export interface LogoDeps {
  fetchLogo: (url: string) => Promise<{ bytes: Buffer; contentType: LogoType }>
  saveLogo: (id: string, bytes: Buffer, contentType: LogoType) => Promise<void>
}
const defaultDeps: LogoDeps = {
  fetchLogo: (url) => defaultFetchLogo(url),
  saveLogo: async (id, bytes, contentType) => {
    const { getStorage } = await import('firebase-admin/storage')
    await getStorage().bucket().file(`logos/${id}`).save(bytes, { contentType, resumable: false, metadata: { cacheControl: 'public, max-age=86400' } })
  },
}

const Facts = z
  .object({
    id: z.string(),
    foundedYear: year.nullish(),
    hqCity: z.string().max(120).nullish(),
    endYear: year.nullish(),
    headcount: z.object({ peak: z.number().int().positive(), note: z.string().optional(), source: z.string() }).optional(),
    vc: z.object({ raised: z.boolean(), note: z.string().optional(), source: z.string() }).optional(),
    revenue: z.object({ usd: z.number().positive(), year, note: z.string().optional(), source: z.string() }).optional(),
    exit: z.object({ usd: z.number().positive(), year, source: z.string() }).optional(),
    events: z.array(z.object({ kind: z.enum(['acquisition', 'rename']), year, intoName: z.string().max(120).optional(), newName: z.string().max(120).optional(), source: z.string() })).default([]),
    sources: z.array(z.string()).default([]),
    logo: Logo.optional(),
  })
  .loose()

export const Batch = z
  .object({
    version: z.number().int().default(1),
    retrievedAt: z.string().default(() => new Date().toISOString()),
    sources: z.record(z.string(), SeedSource),
    companies: z.array(SeedCompany).default([]),
    people: z.array(SeedPerson).default([]),
    companyFacts: z.array(Facts).default([]),
  })
  .loose()

const LIMITS = { companies: 200, people: 500, companyFacts: 400 }
export const MAX_BATCH_BYTES = 700_000

export interface Applied {
  newCompanies: string[]
  updatedCompanies: string[]
  people: number
  /** Sent as new companies but not stored: they meet none of the display criteria (headcount 50+, venture funding, revenue US$1M+, sale US$10M+, or a publicly named founder). Resend with ?all=1 to store them anyway. */
  notStored: string[]
  /** Companies whose logo was (or on approval will be) stored, and any logo that could not be fetched. */
  logos: string[]
  logoErrors: string[]
  published: { people: number; companies: number }
}

export async function applyBatch(db: Firestore, raw: unknown, who: string, opts: { replace?: boolean; all?: boolean; dryRun?: boolean } = {}, deps: LogoDeps = defaultDeps): Promise<Applied> {
  if (JSON.stringify(raw ?? null).length > MAX_BATCH_BYTES) throw new BatchError('Batch is too large; send smaller batches (under 700 KB)')
  const parsed = Batch.safeParse(raw)
  if (!parsed.success) throw new BatchError(parsed.error.issues.slice(0, 5).map((i) => `${i.path.join('.') || 'batch'}: ${i.message}`).join('; '))
  const b = parsed.data
  for (const k of ['companies', 'people', 'companyFacts'] as const) if (b[k].length > LIMITS[k]) throw new BatchError(`Too many ${k} in one batch (max ${LIMITS[k]})`)
  for (const [k, s] of Object.entries(b.sources)) if (/linkedin\.com/i.test(new URL(s.url).hostname)) throw new BatchError(`source "${k}" is LinkedIn; only public sources are accepted`)

  const existing = new Map((await db.collection('companies').get()).docs.map((d) => [d.id, d.data()]))
  const isNew = (id: string) => !existing.has(id)
  const brandNew = b.companies.filter((c) => isNew(c.id))
  // A company listed again in a batch counts as facts about it.
  const patches = [
    ...b.companies.filter((c) => !isNew(c.id)).map((c) => ({ id: c.id, foundedYear: c.foundedYear, hqCity: c.hqCity, endYear: c.endYear, headcount: c.headcount, events: c.events, sources: c.sources })),
    ...b.companyFacts.filter((f) => !isNew(f.id)),
  ]
  const known = new Set([...existing.keys(), ...brandNew.map((c) => c.id)])
  for (const p of b.people) for (const r of p.roles) if (!known.has(r.company)) throw new BatchError(`${p.id}: unknown company "${r.company}" (send the company in the same batch)`)
  for (const f of b.companyFacts) if (!known.has(f.id)) throw new BatchError(`companyFacts: unknown company "${f.id}"`)
  const checkKey = (k: string, where: string) => { if (!b.sources[k]) throw new BatchError(`${where}: unknown source "${k}"`) }
  for (const f of patches) {
    if (!(f.sources ?? []).length) throw new BatchError(`${f.id}: every fact entry must name at least one source`)
    for (const k of f.sources ?? []) checkKey(k, f.id)
    for (const x of [f.headcount, 'vc' in f ? f.vc : undefined, 'revenue' in f ? f.revenue : undefined, 'exit' in f ? f.exit : undefined]) if (x) checkKey(x.source, f.id)
    for (const e of f.events ?? []) checkKey(e.source, f.id)
  }

  const logoFacts = b.companyFacts.filter((f) => f.logo)
  for (const f of logoFacts) if (f.logo && 'data' in f.logo) inlineLogo(f.logo) // refuse a bad inline logo before anything is written

  const now = new Date().toISOString()
  let people = 0
  let hidden: string[] = []
  // New companies and people go through the same path as the seed loader.
  if (brandNew.length || b.people.length) {
    const stubs = [...existing].map(([id, c]) => ({ id, name: String(c.name), status: 'active', pinned: 'existing', sources: ['ctx'] }))
    const ctx = { version: 1, retrievedAt: now, sources: { ctx: { label: 'existing', url: 'https://waterlooroots.ca/' } }, companies: stubs, people: [] }
    const files: unknown[] = stubs.length ? [ctx] : []
    files.push({ ...b, companies: brandNew, companyFacts: b.companyFacts.filter((f) => isNew(f.id)) })
    const out = seedToRecords(files, { all: opts.all === true, now })
    if (!opts.dryRun) await saveRecords(db, out.records)
    people = out.records.people.size
    hidden = out.hidden
  }
  if (opts.dryRun) {
    // Everything has been checked; report what an approval would do, write nothing.
    return { newCompanies: brandNew.map((c) => c.id).filter((id) => !hidden.includes(id)), updatedCompanies: [...new Set(patches.map((p) => p.id))], people, notStored: hidden, logos: logoFacts.map((f) => f.id), logoErrors: [], published: { people: 0, companies: 0 } }
  }

  const updated: string[] = []
  for (const f of patches) {
    const ref = db.doc(`companies/${f.id}`)
    const prev = existing.get(f.id)!
    const next: Record<string, unknown> = { ...prev }
    const set = (key: string, value: unknown) => { if (value != null && (opts.replace || prev[key] == null)) next[key] = value }
    set('foundedYear', f.foundedYear)
    set('hqCity', f.hqCity)
    set('endYear', f.endYear)
    set('headcount', f.headcount?.peak)
    const custom = [...((prev.links as { custom?: { label: string; url: string }[] } | undefined)?.custom ?? [])]
    for (const k of f.sources ?? []) {
      const s = b.sources[k]
      if (s && !custom.some((c) => c.url === s.url) && custom.length < 10 && !new URL(s.url).hostname.endsWith('wikipedia.org')) custom.push({ label: s.label.slice(0, 40), url: s.url })
    }
    next.links = { ...(prev.links as object), ...(custom.length && { custom }) }
    const before = JSON.stringify(Company.parse(prev))
    const doc = Company.parse(next)
    if (JSON.stringify(doc) !== before) {
      await ref.set({ ...doc, updatedAt: now })
      updated.push(f.id)
    }
    for (const e of f.events ?? []) {
      await db.doc(`companyEvents/${eventId(e.kind, f.id, e.year)}`).set(
        { kind: e.kind, companyId: f.id, ...(e.intoName && { intoName: e.intoName }), ...(e.newName && { newName: e.newName }), year: e.year, source: 'public-source', evidence: b.sources[e.source].label.slice(0, 300), confirmed: true, confirmedBy: `api:${who}` },
        { merge: true },
      )
    }
  }

  // Logos: stored in our own storage and served from /logo/<id> (never hotlinked).
  const logos: string[] = []
  const logoErrors: string[] = []
  for (const f of logoFacts) {
    if (!f.logo || hidden.includes(f.id)) continue
    try {
      const doc = (await db.doc(`companies/${f.id}`).get())
      if (!doc.exists || (doc.get('logo') && !opts.replace)) continue
      const { bytes, contentType } = 'data' in f.logo ? inlineLogo(f.logo) : await deps.fetchLogo(f.logo.url)
      await deps.saveLogo(f.id, bytes, contentType)
      await doc.ref.update({ logo: { contentType, updatedAt: now } })
      logos.push(f.id)
    } catch (e) {
      logoErrors.push(`${f.id}: ${e instanceof FetchRefused || e instanceof BatchError ? e.message : 'could not store the logo'}`)
    }
  }
  const stored = brandNew.map((c) => c.id).filter((id) => !hidden.includes(id))
  const published = await publishGraph(db)
  await db.collection('apiLog').add({ at: now, by: who, newCompanies: stored, updatedCompanies: updated, people, sources: Object.values(b.sources).map((s) => s.url).slice(0, 50) })
  return { newCompanies: stored, updatedCompanies: updated, people, notStored: hidden, logos, logoErrors, published: { people: published.people, companies: published.companies } }
}

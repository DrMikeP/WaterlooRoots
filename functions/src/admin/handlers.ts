/**
 * Admin operations, written as plain functions over Firestore so they can be tested on the
 * emulator. `index.ts` wraps each one in an authenticated callable.
 *
 * Imported profiles are private by default: people are saved with `hiddenFromPublic: true`
 * and the public snapshot leaves hidden people out, so nothing reaches the public map until
 * an admin un-hides people and publishes on purpose.
 */
import { FieldValue, type Firestore } from 'firebase-admin/firestore'
import { z } from 'zod'
import { buildGraph, type EventInput, type FounderConfirmation } from '../importer/buildGraph.js'
import { extractPdfText } from '../importer/extractPdfText.js'
import { parseLinkedInProfile, type ParsedProfile } from '../importer/linkedinPdf.js'
import { CompanyEvent, eventId, Fund, FundRole, fundRoleId, Investment, investmentId } from '../model/schema.js'
import { graphToRecords } from '../model/records.js'
import { saveRecords } from '../model/store.js'
import { publishWithLog } from './publishPreview.js'

export const MAX_FILES = 40
export const MAX_FILE_BYTES = 5_000_000

export class AdminError extends Error {
  constructor(readonly code: 'invalid-argument' | 'permission-denied' | 'failed-precondition', message: string) {
    super(message)
  }
}

/** Admin allowlist: a document per lowercased email in `admins/` (written from the console or scripts/gcp/add-admin.sh). */
export async function isAllowedAdmin(db: Firestore, email: string | undefined, verified: boolean | undefined): Promise<boolean> {
  if (!email || !verified) return false
  return (await db.doc(`admins/${email.toLowerCase()}`).get()).exists
}

export interface UploadedPdf {
  name: string
  /** base64 */
  data: string
}

/**
 * Reads LinkedIn PDFs in memory and returns what was found. The PDF bytes are never written
 * anywhere. The profile's contact email is dropped: we never store it from an import.
 */
export async function parsePdfs(files: UploadedPdf[]): Promise<{ profiles: ParsedProfile[]; errors: { name: string; message: string }[] }> {
  if (!Array.isArray(files) || files.length === 0) throw new AdminError('invalid-argument', 'No files were sent')
  if (files.length > MAX_FILES) throw new AdminError('invalid-argument', `Send at most ${MAX_FILES} PDFs at a time`)
  const profiles: ParsedProfile[] = []
  const errors: { name: string; message: string }[] = []
  for (const f of files) {
    const bytes = Buffer.from(String(f.data ?? ''), 'base64')
    if (bytes.length === 0 || bytes.length > MAX_FILE_BYTES || bytes.subarray(0, 5).toString() !== '%PDF-') {
      errors.push({ name: f.name, message: 'Not a PDF, or larger than 5 MB' })
      continue
    }
    try {
      const { email: _email, ...profile } = parseLinkedInProfile(await extractPdfText(new Uint8Array(bytes)))
      profiles.push(profile)
    } catch (e) {
      errors.push({ name: f.name, message: (e as Error).message })
    }
  }
  return { profiles, errors }
}

const Year = z.object({ year: z.number().int(), month: z.number().int().optional() })
const Profile = z.object({
  name: z.string().min(1).max(200),
  headline: z.string().max(500).optional(),
  location: z.string().max(200).optional(),
  linkedinUrl: z.string().max(300).optional(),
  roles: z
    .array(
      z.object({
        company: z.string().min(1).max(300),
        title: z.string().max(300),
        kind: z.enum(['founder', 'employee', 'board', 'advisor', 'investor']),
        start: Year.optional(),
        end: Year.optional(),
        current: z.boolean(),
        location: z.string().optional(),
        description: z.string().optional(),
      }),
    )
    .max(200),
  education: z.array(z.object({ school: z.string().min(1).max(300), degree: z.string().max(300).optional(), startYear: z.number().optional(), endYear: z.number().optional() })).max(50),
  warnings: z.array(z.string()).default([]),
})
export const ImportInput = z.object({
  profiles: z.array(Profile).min(1).max(200),
  confirmedFounders: z.array(z.object({ person: z.string(), company: z.string() })).max(500).default([]),
  /** Acquisitions and renames a person has confirmed. */
  events: z
    .array(
      z.object({
        kind: z.enum(['acquisition', 'rename', 'merger']),
        companyId: z.string().max(100),
        intoCompanyId: z.string().max(100).optional(),
        intoName: z.string().max(120).optional(),
        newName: z.string().max(120).optional(),
        year: z.number().int().min(1900).max(2100),
      }),
    )
    .max(200)
    .default([]),
})
export type ImportInput = z.infer<typeof ImportInput>

function build(input: unknown) {
  const parsed = ImportInput.safeParse(input)
  if (!parsed.success) throw new AdminError('invalid-argument', `Bad import data: ${parsed.error.issues[0]?.message}`)
  const profiles = parsed.data.profiles as ParsedProfile[]
  return buildGraph(profiles, { confirmedFounders: parsed.data.confirmedFounders as FounderConfirmation[], events: parsed.data.events as EventInput[] })
}

/** What an import would do, for the review screen. Writes nothing. */
export function previewImport(input: unknown) {
  const { graph, report, suggestedEvents } = build(input)
  const name = new Map(graph.companies.map((c) => [c.id, c.name]))
  const person = new Map(graph.people.map((p) => [p.id, p.name]))
  return {
    report,
    /** Acquisitions found in the profiles. They change nothing until a person confirms them. */
    suggestedEvents: suggestedEvents.map((e) => ({
      ...e,
      companyName: name.get(e.companyId) ?? e.companyId,
      intoCompanyName: e.intoCompanyId ? (name.get(e.intoCompanyId) ?? e.intoCompanyId) : (e.intoName ?? 'unknown'),
    })),
    counts: {
      people: graph.people.length,
      companies: graph.companies.filter((c) => c.type === 'company').length,
      institutions: graph.companies.filter((c) => c.type === 'institution').length,
      coFounderLinks: graph.links.filter((l) => l.kind === 'cofounder').length,
      suggestedHires: graph.links.filter((l) => l.kind === 'possible-hire').length,
      education: graph.education.length,
    },
    people: graph.people.map((p) => ({ id: p.id, name: p.name, roles: graph.memberships.filter((m) => m.personId === p.id).length })),
    /** Someone in a top role who joined around the founding: a co-founder only a person can confirm. */
    possibleFounders: [
      ...new Map(
        graph.links
          .filter((l) => l.kind === 'possible-cofounder')
          .map((l) => [`${l.target}|${l.companyId}`, { personId: l.target, personName: person.get(l.target) ?? l.target, companyId: l.companyId, companyName: name.get(l.companyId) ?? l.companyId }]),
      ).values(),
    ],
  }
}

/** Saves an import as private records (people hidden from the public map). */
export async function saveImport(db: Firestore, input: unknown, adminEmail: string) {
  const { graph } = build(input)
  const records = graphToRecords(graph, `admin:${adminEmail}`, new Date().toISOString(), { hidden: true })
  const { written, skipped } = await saveRecords(db, records)
  return { written, skipped, people: graph.people.length }
}

export async function overview(db: Firestore) {
  const [people, companies, roles, hires, pub, queue, requests] = await Promise.all([
    db.collection('people').get(),
    db.collection('companies').get(),
    db.collection('roles').count().get(),
    db.collection('hires').count().get(),
    db.doc('publicGraph/current').get(),
    db.collection('apiQueue').where('status', '==', 'pending').count().get(),
    db.collection('addRequests').where('status', '==', 'open').count().get(),
  ])
  // Records changed since the last publish: what the live site does not show yet.
  const since = pub.exists ? String(pub.get('generatedAt')) : ''
  const changedAfter = (docs: FirebaseFirestore.QueryDocumentSnapshot[]) => docs.filter((d) => String(d.get('updatedAt') ?? d.get('createdAt') ?? '') > since).length
  return {
    toReview: queue.data().count,
    requests: requests.data().count,
    notLive: pub.exists ? changedAfter(people.docs) + changedAfter(companies.docs) : people.size + companies.size,
    missingFacts: companies.docs.filter((d) => d.get('type') !== 'institution' && !d.get('foundedYear')).length,
    people: people.size,
    hidden: people.docs.filter((d) => d.get('hiddenFromPublic') === true).length,
    companies: companies.size,
    roles: roles.data().count,
    hires: hires.data().count,
    published: pub.exists ? { generatedAt: pub.get('generatedAt') as string, people: pub.get('people') as number } : null,
  }
}

export async function listPeople(db: Firestore) {
  const snap = await db.collection('people').orderBy('name').get()
  return snap.docs.map((d) => ({ id: d.id, name: d.get('name') as string, headline: (d.get('headline') as string | undefined) ?? '', status: d.get('status') as string, hidden: d.get('hiddenFromPublic') === true, publicSource: (d.get('publicSource') as string | undefined) ?? '' }))
}

export async function setPeopleHidden(db: Firestore, ids: string[], hidden: boolean) {
  if (!Array.isArray(ids) || ids.length === 0 || ids.length > 500) throw new AdminError('invalid-argument', 'Pick between 1 and 500 people')
  const w = db.bulkWriter()
  for (const id of ids) w.update(db.doc(`people/${String(id)}`), { hiddenFromPublic: hidden, updatedAt: new Date().toISOString() })
  await w.close()
  return { updated: ids.length }
}

/** Rebuilds the public snapshot. Hidden people are never included. */
export async function publish(db: Firestore, by = 'admin') {
  return publishWithLog(db, by)
}

export async function listCompanies(db: Firestore) {
  const [companies, events] = await Promise.all([db.collection('companies').orderBy('name').get(), db.collection('companyEvents').get()])
  const names = new Map(companies.docs.map((d) => [d.id, d.get('name') as string]))
  return {
    companies: companies.docs.map((d) => ({
      id: d.id,
      name: d.get('name') as string,
      type: (d.get('type') as string | undefined) ?? 'company',
      ...(d.get('foundedYear') && { foundedYear: d.get('foundedYear') as number }),
      ...(d.get('hqCity') && { hqCity: d.get('hqCity') as string }),
      ...(d.get('endYear') && { endYear: d.get('endYear') as number }),
      ...(d.get('headcount') && { headcount: d.get('headcount') as number }),
      ...(d.get('links.website') && { website: d.get('links.website') as string }),
      hasLogo: !!d.get('logo'),
      hidden: d.get('hiddenFromPublic') === true,
      ...(d.get('lifeStatus') && { lifeStatus: d.get('lifeStatus') as string }),
      sources: ((d.get('links.custom') as { label: string; url: string }[] | undefined) ?? []).slice(0, 10),
    })),
    events: events.docs.map((d) => {
      const e = CompanyEvent.parse(d.data())
      return { id: d.id, ...e, companyName: names.get(e.companyId) ?? e.companyId, intoCompanyName: e.intoCompanyId ? (names.get(e.intoCompanyId) ?? e.intoCompanyId) : (e.intoName ?? '') }
    }),
  }
}

/** Edits the facts of one company by hand and/or switches it on or off the public map. Applies to the public map after publishing. */
export async function updateCompany(db: Firestore, id: string, input: Record<string, unknown>) {
  const ref = db.doc(`companies/${String(id)}`)
  const snap = await ref.get()
  if (!snap.exists) throw new AdminError('invalid-argument', 'Unknown company')
  const patch: Record<string, unknown> = {}
  const num = (k: string, min: number, max: number) => {
    if (!(k in input)) return
    const v = input[k]
    if (v === null || v === '') { patch[k] = FieldValue.delete(); return }
    if (typeof v !== 'number' || !Number.isInteger(v) || v < min || v > max) throw new AdminError('invalid-argument', `${k} is not a valid number`)
    patch[k] = v
  }
  num('foundedYear', 1900, 2100)
  num('endYear', 1900, 2100)
  num('headcount', 1, 1_000_000)
  if ('hqCity' in input) {
    const v = input.hqCity
    if (!v) patch.hqCity = FieldValue.delete()
    else if (typeof v === 'string' && v.length <= 120) patch.hqCity = v.trim()
    else throw new AdminError('invalid-argument', 'hqCity is not valid')
  }
  if ('lifeStatus' in input) {
    const v = input.lifeStatus
    if (!v) patch.lifeStatus = FieldValue.delete()
    else if (v === 'operating' || v === 'acquired' || v === 'closed' || v === 'unknown') patch.lifeStatus = v
    else throw new AdminError('invalid-argument', 'lifeStatus is not valid')
  }
  if ('hidden' in input) patch.hiddenFromPublic = input.hidden === true
  await ref.update({ ...patch, updatedAt: new Date().toISOString() })
}

/** Adds or edits a confirmed event (acquisition, rename or merger). Applies to the public map after publishing. */
export async function saveEvent(db: Firestore, input: unknown, by: string) {
  const parsed = CompanyEvent.pick({ kind: true, companyId: true, intoCompanyId: true, intoName: true, newName: true, year: true, evidence: true }).safeParse(input)
  if (!parsed.success) throw new AdminError('invalid-argument', 'That event is not valid')
  const e = parsed.data
  if (e.kind !== 'rename' && !e.intoCompanyId && !e.intoName) throw new AdminError('invalid-argument', 'Say who acquired or merged with the company')
  if (e.kind === 'rename' && !e.newName) throw new AdminError('invalid-argument', 'Give the new name')
  if (!(await db.doc(`companies/${e.companyId}`).get()).exists) throw new AdminError('invalid-argument', 'Unknown company')
  if (e.intoCompanyId === e.companyId) throw new AdminError('invalid-argument', 'A company cannot acquire itself')
  const id = eventId(e.kind, e.companyId, e.year)
  const record = CompanyEvent.parse({ ...e, source: 'manual', confirmed: true, confirmedBy: by })
  await db.doc(`companyEvents/${id}`).set(record)
  return { id }
}

export async function deleteEvent(db: Firestore, id: string) {
  if (typeof id !== 'string' || !id) throw new AdminError('invalid-argument', 'Missing event')
  await db.doc(`companyEvents/${id}`).delete()
  return { deleted: id }
}

/** The slice of Firebase Auth that removing an admin needs (a fake in tests). */
export interface AuthLike {
  getUserByEmail(email: string): Promise<{ uid: string; customClaims?: Record<string, unknown> }>
  setCustomUserClaims(uid: string, claims: Record<string, unknown> | null): Promise<void>
  revokeRefreshTokens(uid: string): Promise<void>
}

export async function listAdmins(db: Firestore) {
  const snap = await db.collection('admins').get()
  return snap.docs.map((d) => d.id).sort()
}

/**
 * Removes an admin: deletes them from the allowlist, clears the `admin` claim and revokes their
 * sessions. Every admin call also re-checks the allowlist, so access ends at once.
 * You cannot remove yourself, and the last admin cannot be removed.
 */
export async function removeAdmin(db: Firestore, auth: AuthLike, email: string, by: string) {
  const target = String(email ?? '').trim().toLowerCase()
  if (!target) throw new AdminError('invalid-argument', 'Give an email')
  if (target === by.toLowerCase()) throw new AdminError('failed-precondition', 'You cannot remove yourself; ask another admin')
  const all = await listAdmins(db)
  if (!all.includes(target)) throw new AdminError('invalid-argument', 'That email is not on the admin list')
  if (all.length <= 1) throw new AdminError('failed-precondition', 'The last admin cannot be removed')
  await db.doc(`admins/${target}`).delete()
  try {
    const user = await auth.getUserByEmail(target)
    const { admin: _admin, ...rest } = user.customClaims ?? {}
    await auth.setCustomUserClaims(user.uid, Object.keys(rest).length ? rest : null)
    await auth.revokeRefreshTokens(user.uid)
  } catch (e) {
    if ((e as { code?: string }).code !== 'auth/user-not-found') throw e
  }
  return { removed: target }
}

/** Ties an unclaimed person to a public (non-LinkedIn) page that names them, so they can be named at launch. Empty clears it. */
export async function setPublicSource(db: Firestore, personId: string, url: string | null) {
  const parsed = url ? z.url({ protocol: /^https$/ }).safeParse(url) : { success: true as const, data: null }
  if (!parsed.success) throw new AdminError('invalid-argument', 'Give an https link, for example a news story or the company site')
  if (parsed.data && /linkedin\.com/i.test(parsed.data)) throw new AdminError('invalid-argument', 'LinkedIn does not count as a public source')
  const ref = db.doc(`people/${String(personId)}`)
  if (!(await ref.get()).exists) throw new AdminError('invalid-argument', 'Unknown person')
  await ref.update({ publicSource: parsed.data ?? FieldValue.delete(), updatedAt: new Date().toISOString() })
  return { personId }
}

export async function listFunds(db: Firestore) {
  const [funds, investments, companies, fundRoles, people] = await Promise.all([db.collection('funds').orderBy('name').get(), db.collection('investments').get(), db.collection('companies').get(), db.collection('fundRoles').get(), db.collection('people').get()])
  const person = new Map(people.docs.map((d) => [d.id, d.get('name') as string]))
  const company = new Map(companies.docs.map((d) => [d.id, d.get('name') as string]))
  const fund = new Map(funds.docs.map((d) => [d.id, d.get('name') as string]))
  return {
    funds: funds.docs.map((d) => ({ id: d.id, ...Fund.parse(d.data()) })),
    investments: investments.docs.map((d) => {
      const i = Investment.parse(d.data())
      return { id: d.id, ...i, fundName: fund.get(i.fundId) ?? i.fundId, companyName: company.get(i.companyId) ?? i.companyId }
    }),
    fundRoles: fundRoles.docs.map((d) => {
      const r = FundRole.parse(d.data())
      return { id: d.id, ...r, fundName: fund.get(r.fundId) ?? r.fundId, personName: person.get(r.personId) ?? r.personId }
    }),
  }
}

export async function saveFund(db: Firestore, input: unknown) {
  const parsed = Fund.pick({ name: true, kind: true, foundedYear: true, city: true }).safeParse(input)
  if (!parsed.success) throw new AdminError('invalid-argument', 'That fund is not valid')
  const slug = parsed.data.name.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 90)
  if (!slug) throw new AdminError('invalid-argument', 'Give the fund a name')
  await db.doc(`funds/${slug}`).set(Fund.parse({ ...parsed.data, slug, updatedAt: new Date().toISOString() }))
  return { id: slug }
}

export async function saveInvestment(db: Firestore, input: unknown, by: string) {
  const parsed = Investment.pick({ fundId: true, companyId: true, year: true }).safeParse(input)
  if (!parsed.success) throw new AdminError('invalid-argument', 'That investment is not valid')
  const { fundId, companyId, year } = parsed.data
  const [f, c] = await Promise.all([db.doc(`funds/${fundId}`).get(), db.doc(`companies/${companyId}`).get()])
  if (!f.exists || !c.exists) throw new AdminError('invalid-argument', 'Unknown fund or company')
  await db.doc(`investments/${investmentId(fundId, companyId)}`).set(Investment.parse({ fundId, companyId, ...(year && { year }), confirmed: true, confirmedBy: by, addedBy: by }))
  return { id: investmentId(fundId, companyId) }
}

export async function saveFundRole(db: Firestore, input: unknown, by: string) {
  const parsed = FundRole.pick({ fundId: true, personId: true, title: true, startYear: true, endYear: true, current: true }).safeParse(input)
  if (!parsed.success) throw new AdminError('invalid-argument', 'That role is not valid')
  const { fundId, personId } = parsed.data
  const [f, p] = await Promise.all([db.doc(`funds/${fundId}`).get(), db.doc(`people/${personId}`).get()])
  if (!f.exists || !p.exists) throw new AdminError('invalid-argument', 'Unknown fund or person')
  const { title, startYear, endYear, current } = parsed.data
  await db.doc(`fundRoles/${fundRoleId(fundId, personId)}`).set(FundRole.parse({ fundId, personId, ...(title && { title }), ...(startYear && { startYear }), ...(endYear && { endYear }), ...(current && { current }), confirmed: true, confirmedBy: by, addedBy: by }))
  return { id: fundRoleId(fundId, personId) }
}

export async function deleteFundRole(db: Firestore, id: string) {
  if (typeof id !== 'string' || !id) throw new AdminError('invalid-argument', 'Missing role')
  await db.doc(`fundRoles/${id}`).delete()
  return { deleted: id }
}

export async function deleteInvestment(db: Firestore, id: string) {
  if (typeof id !== 'string' || !id) throw new AdminError('invalid-argument', 'Missing investment')
  await db.doc(`investments/${id}`).delete()
  return { deleted: id }
}

export async function deleteFund(db: Firestore, id: string) {
  if (typeof id !== 'string' || !id) throw new AdminError('invalid-argument', 'Missing fund')
  const [inv, roles] = await Promise.all([db.collection('investments').where('fundId', '==', id).get(), db.collection('fundRoles').where('fundId', '==', id).get()])
  const w = db.bulkWriter()
  for (const d of [...inv.docs, ...roles.docs]) w.delete(d.ref)
  w.delete(db.doc(`funds/${id}`))
  await w.close()
  return { deleted: id }
}

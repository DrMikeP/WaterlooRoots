/** Firestore reads and writes for the graph records (Admin SDK; bypasses security rules). */
import type { Firestore } from 'firebase-admin/firestore'
import { buildSnapshot, isNameable, redactUnclaimed, type Records } from './records.js'
import { Company, CompanyEvent, Fund, FundRole, Hire, Investment, PersonPublic, Role } from './schema.js'

/** Firestore documents are capped at 1 MiB; past this, move the snapshot to Cloud Storage. */
const MAX_SNAPSHOT_BYTES = 900_000

/**
 * Saves imported records. Re-importing is safe: ids are deterministic, profiles someone has
 * claimed are never overwritten, edited company fields are kept, and a confirmed hire is
 * never downgraded to a suggestion.
 */
export async function saveRecords(db: Firestore, r: Records): Promise<{ written: number; skipped: string[] }> {
  const skipped: string[] = []
  let written = 0
  const writer = db.bulkWriter()
  const existing = async (path: string, ids: string[]) =>
    new Map((ids.length ? await db.getAll(...ids.map((id) => db.doc(`${path}/${id}`))) : []).filter((d) => d.exists).map((d) => [d.id, d.data()!]))

  const people = await existing('people', [...r.people.keys()])
  const claimed = new Set<string>()
  for (const [id, p] of r.people) {
    const prev = people.get(id)
    if (prev && prev.status !== 'unclaimed') {
      skipped.push(`people/${id} (claimed by its owner)`)
      claimed.add(id)
      continue
    }
    // Re-importing never changes whether an admin has shown or hidden someone.
    writer.set(db.doc(`people/${id}`), PersonPublic.parse({ ...p, createdAt: prev?.createdAt ?? p.createdAt, hiddenFromPublic: prev?.hiddenFromPublic ?? p.hiddenFromPublic }))
    written++
  }
  const companies = await existing('companies', [...r.companies.keys()])
  for (const [id, c] of r.companies) {
    const prev = companies.get(id)
    const doc = prev ? { ...prev, aliases: [...new Set([...(prev.aliases ?? []), ...c.aliases])] } : c
    writer.set(db.doc(`companies/${id}`), Company.parse(doc))
    written++
  }
  for (const [id, role] of r.roles) {
    if (claimed.has(role.personId)) continue // their own edits win
    writer.set(db.doc(`roles/${id}`), Role.parse(role), { merge: true })
    written++
  }
  const hires = await existing('hires', [...r.hires.keys()])
  for (const [id, h] of r.hires) {
    if (hires.get(id)?.confirmed) continue
    writer.set(db.doc(`hires/${id}`), Hire.parse(h))
    written++
  }
  const events = await existing('companyEvents', [...r.events.keys()])
  for (const [id, e] of r.events) {
    if (events.get(id)?.confirmed && !e.confirmed) continue
    writer.set(db.doc(`companyEvents/${id}`), CompanyEvent.parse(e))
    written++
  }
  await writer.close()
  return { written, skipped }
}

export async function loadRecords(db: Firestore): Promise<Records> {
  const [people, companies, roles, hires, events, funds, investments, fundRoles] = await Promise.all(['people', 'companies', 'roles', 'hires', 'companyEvents', 'funds', 'investments', 'fundRoles'].map((c) => db.collection(c).get()))
  return {
    people: new Map(people.docs.map((d) => [d.id, PersonPublic.parse(d.data())])),
    companies: new Map(companies.docs.map((d) => [d.id, Company.parse(d.data())])),
    roles: new Map(roles.docs.map((d) => [d.id, Role.parse(d.data())])),
    hires: new Map(hires.docs.map((d) => [d.id, Hire.parse(d.data())])),
    events: new Map(events.docs.map((d) => [d.id, CompanyEvent.parse(d.data())])),
    funds: new Map(funds.docs.map((d) => [d.id, Fund.parse(d.data())])),
    investments: new Map(investments.docs.map((d) => [d.id, Investment.parse(d.data())])),
    fundRoles: new Map(fundRoles.docs.map((d) => [d.id, FundRole.parse(d.data())])),
  }
}

/** The public snapshot as it would be built from the database right now (nothing is written). */
export async function buildPublicGraph(db: Firestore, opts: { mode?: 'launch' | 'all' } = {}) {
  const records = await loadRecords(db)
  for (const [id, c] of records.companies) if (c.hiddenFromPublic) records.companies.delete(id)
  const full = buildSnapshot(records)
  // Launch mode (the default): unclaimed people are counted, never named.
  return opts.mode === 'all' ? full : redactUnclaimed(full, (id) => { const p = records.people.get(id); return !!p && isNameable(p) })
}

/** Rebuilds the public snapshot (confirmed data only) and stores it at publicGraph/current. */
export async function publishGraph(db: Firestore, opts: { mode?: 'launch' | 'all' } = {}): Promise<{ people: number; companies: number; links: number; bytes: number }> {
  const graph = await buildPublicGraph(db, opts)
  const json = JSON.stringify(graph)
  const bytes = Buffer.byteLength(json)
  if (bytes > MAX_SNAPSHOT_BYTES) throw new Error(`Graph snapshot is ${bytes} bytes; move it to Cloud Storage (ARCHITECTURE §3)`)
  await db.doc('publicGraph/current').set({ json, generatedAt: graph.generatedAt, people: graph.people.length })
  return { people: graph.people.length, companies: graph.companies.length, links: graph.links.length, bytes }
}

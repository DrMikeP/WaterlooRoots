/** What publishing would change on the live site, and a log of each publish. */
import type { Firestore } from 'firebase-admin/firestore'
import { buildPublicGraph, publishGraph } from '../model/store.js'

export interface Change { kind: 'company' | 'person'; id: string; name: string; change: 'added' | 'removed' | 'changed'; fields?: string[] }
export interface Counts { people: number; companies: number; links: number }
export interface PublishPreview { live: Counts | null; after: Counts; changes: Change[]; total: { added: number; removed: number; changed: number }; truncated: boolean }

type Rec = Record<string, unknown> & { id: string; name: string }
const MAX_LISTED = 300
// Counts that move when people are claimed or hidden, not facts an admin edited: they are not listed as a change on their own.
const DERIVED = new Set(['stats'])

function diff(kind: Change['kind'], live: Rec[], next: Rec[]): Change[] {
  const before = new Map(live.map((r) => [r.id, r]))
  const after = new Map(next.map((r) => [r.id, r]))
  const out: Change[] = []
  for (const [id, r] of after) {
    const old = before.get(id)
    if (!old) {
      out.push({ kind, id, name: r.name, change: 'added' })
      continue
    }
    const fields = [...new Set([...Object.keys(r), ...Object.keys(old)])].filter((k) => !DERIVED.has(k) && JSON.stringify(r[k]) !== JSON.stringify(old[k]))
    if (fields.length) out.push({ kind, id, name: r.name, change: 'changed', fields })
  }
  for (const [id, r] of before) if (!after.has(id)) out.push({ kind, id, name: r.name, change: 'removed' })
  return out
}

export async function previewPublish(db: Firestore): Promise<PublishPreview> {
  const [graph, snap] = await Promise.all([buildPublicGraph(db), db.doc('publicGraph/current').get()])
  const live = snap.exists ? (JSON.parse(String(snap.get('json'))) as typeof graph) : null
  const after = { people: graph.people.length, companies: graph.companies.length, links: graph.links.length }
  const changes = [
    ...diff('company', (live?.companies ?? []) as unknown as Rec[], graph.companies as unknown as Rec[]),
    ...diff('person', (live?.people ?? []) as unknown as Rec[], graph.people as unknown as Rec[]),
  ]
  const total = { added: changes.filter((c) => c.change === 'added').length, removed: changes.filter((c) => c.change === 'removed').length, changed: changes.filter((c) => c.change === 'changed').length }
  return { live: live ? { people: live.people.length, companies: live.companies.length, links: live.links.length } : null, after, changes: changes.slice(0, MAX_LISTED), total, truncated: changes.length > MAX_LISTED }
}

export interface PublishLogRow { id: string; at: string; by: string; people: number; companies: number; added: number; removed: number; changed: number }

/** Publishes and records who did it and how much changed. */
export async function publishWithLog(db: Firestore, by: string) {
  const preview = await previewPublish(db)
  const r = await publishGraph(db)
  await db.collection('publishLog').add({ at: new Date().toISOString(), by, people: r.people, companies: r.companies, ...preview.total })
  return r
}

export async function publishHistory(db: Firestore): Promise<PublishLogRow[]> {
  const snap = await db.collection('publishLog').orderBy('at', 'desc').limit(10).get()
  return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<PublishLogRow, 'id'>) }))
}

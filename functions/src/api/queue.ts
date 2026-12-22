/**
 * Review queue for research batches. A batch from a key without auto-accept waits here until an admin approves it;
 * nothing reaches the live database before that. Auto-accept is per key and off by default.
 */
import type { Firestore } from 'firebase-admin/firestore'
import { applyBatch, Batch, BatchError, type Applied } from './apply.js'
import { MAX_PENDING_PER_KEY, ApiAuthError } from './keys.js'

export interface QueueRow {
  id: string
  at: string
  by: string
  status: 'pending' | 'approved' | 'rejected' | 'failed'
  summary: Applied
  sources: { label: string; url: string }[]
  facts: { id: string; foundedYear?: number; hqCity?: string; endYear?: number; headcount?: number; operating?: string }[]
  /** Funds, investments and fund people in the batch, one readable line each. */
  capital: string[]
  /** What the database holds now for each company in `facts` (pending batches only), so the review can show Now → Proposed. */
  now?: Record<string, { name?: string; foundedYear?: number; hqCity?: string; endYear?: number; headcount?: number; operating?: string }>
  note?: string
}

/** What an admin reads before approving funds. */
function capitalLines(b: ReturnType<typeof Batch.parse>): string[] {
  return [
    ...b.funds.map((f) => `Fund: ${f.name}${[f.city, f.foundedYear].filter(Boolean).length ? ` (${[f.city, f.foundedYear].filter(Boolean).join(', ')})` : ''}`),
    ...b.investments.map((i) => `${i.fund} backed ${i.company}${i.year ? ` (${i.year})` : ''}`),
    ...b.fundRoles.map((r) => `${r.person} at ${r.fund}${r.title ? `, ${r.title}` : ''}`),
  ].slice(0, 200)
}

export async function submitBatch(db: Firestore, key: { id: string; label: string; autoAccept: boolean }, raw: unknown, opts: { replace?: boolean; all?: boolean }): Promise<{ queued?: string; applied?: Applied; summary: Applied }> {
  // Full validation first, with nothing written, so a bad batch is refused whether or not it would be queued.
  const summary = await applyBatch(db, raw, key.label, { ...opts, dryRun: true })
  if (key.autoAccept) return { applied: await applyBatch(db, raw, key.label, opts), summary }
  const pending = (await db.collection('apiQueue').where('keyId', '==', key.id).where('status', '==', 'pending').count().get()).data().count
  if (pending >= MAX_PENDING_PER_KEY) throw new ApiAuthError(429, `This key already has ${pending} batches waiting for review; wait for them to be approved`)
  const capital = capitalLines(Batch.parse(raw))
  const b = raw as { sources?: Record<string, { label: string; url: string }>; companyFacts?: { id: string; foundedYear?: number; hqCity?: string; endYear?: number; headcount?: { peak: number }; operating?: string }[] }
  const ref = await db.collection('apiQueue').add({
    at: new Date().toISOString(),
    by: key.label,
    keyId: key.id,
    status: 'pending',
    batch: JSON.stringify(raw),
    opts: { replace: opts.replace === true, all: opts.all === true },
    summary,
    capital,
    sources: Object.values(b.sources ?? {}).slice(0, 30),
    facts: (b.companyFacts ?? []).slice(0, 60).map((f) => ({ id: f.id, ...(f.foundedYear && { foundedYear: f.foundedYear }), ...(f.hqCity && { hqCity: f.hqCity }), ...(f.endYear && { endYear: f.endYear }), ...(f.headcount && { headcount: f.headcount.peak }), ...(f.operating && { operating: f.operating }) })),
  })
  return { queued: ref.id, summary }
}

export async function listQueue(db: Firestore): Promise<QueueRow[]> {
  const snap = await db.collection('apiQueue').orderBy('at', 'desc').limit(100).get()
  const ids = [...new Set(snap.docs.filter((d) => d.get('status') === 'pending').flatMap((d) => (d.get('facts') ?? []).map((f: { id: string }) => f.id)))]
  const cur = new Map<string, FirebaseFirestore.DocumentData>()
  for (let i = 0; i < ids.length; i += 100) {
    const docs = await db.getAll(...ids.slice(i, i + 100).map((id) => db.doc(`companies/${id}`)))
    for (const c of docs) if (c.exists) cur.set(c.id, c.data()!)
  }
  return snap.docs.map((d) => {
    const pending = d.get('status') === 'pending'
    const facts: QueueRow['facts'] = d.get('facts') ?? []
    const now: NonNullable<QueueRow['now']> = {}
    if (pending) for (const f of facts) {
      const c = cur.get(f.id)
      if (c) now[f.id] = { name: c.name, ...(c.foundedYear && { foundedYear: c.foundedYear }), ...(c.hqCity && { hqCity: c.hqCity }), ...(c.endYear && { endYear: c.endYear }), ...(c.headcount && { headcount: c.headcount }), ...(c.lifeStatus && { operating: c.lifeStatus }) }
    }
    return { id: d.id, at: d.get('at'), by: d.get('by'), status: d.get('status'), summary: d.get('summary'), sources: d.get('sources') ?? [], facts, capital: d.get('capital') ?? [], ...(pending && { now }), ...(d.get('note') && { note: d.get('note') }) }
  })
}

/** `skip` lists company ids the admin did not tick: their facts are left out of what is applied. */
export async function approve(db: Firestore, id: string, admin: string, opts: { skip?: string[] } = {}): Promise<Applied> {
  const ref = db.doc(`apiQueue/${id}`)
  const snap = await ref.get()
  if (!snap.exists || snap.get('status') !== 'pending') throw new BatchError('That batch is not waiting for review')
  try {
    const batch = JSON.parse(snap.get('batch')) as { companyFacts?: { id: string }[]; companies?: { id: string }[] }
    const skip = new Set(opts.skip ?? [])
    if (skip.size) {
      batch.companyFacts = (batch.companyFacts ?? []).filter((f) => !skip.has(f.id))
      batch.companies = (batch.companies ?? []).filter((c) => !skip.has(c.id))
    }
    const applied = await applyBatch(db, batch, `${snap.get('by')} (approved by ${admin})`, snap.get('opts') ?? {})
    await ref.update({ ...(skip.size && { note: `Left out at approval: ${[...skip].slice(0, 20).join(', ')}` }), status: 'approved', decidedBy: admin, decidedAt: new Date().toISOString(), batch: '' })
    return applied
  } catch (e) {
    await ref.update({ status: 'failed', note: (e as Error).message.slice(0, 300), decidedBy: admin, decidedAt: new Date().toISOString() })
    throw e
  }
}

export async function reject(db: Firestore, id: string, admin: string) {
  const ref = db.doc(`apiQueue/${id}`)
  const snap = await ref.get()
  if (!snap.exists || snap.get('status') !== 'pending') throw new BatchError('That batch is not waiting for review')
  await ref.update({ status: 'rejected', decidedBy: admin, decidedAt: new Date().toISOString(), batch: '' })
}

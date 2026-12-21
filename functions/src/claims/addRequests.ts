/** "Add myself": a visitor says they were part of a company or a move between two. An admin reviews it and sends a claim link. */
import { FieldValue, type Firestore } from 'firebase-admin/firestore'

export class AddRequestError extends Error {
  constructor(readonly code: 'invalid-argument' | 'resource-exhausted' | 'not-found', message: string) {
    super(message)
  }
}

export const DAILY_ADD_REQUESTS = 300
const MAX_OPEN_PER_EMAIL = 3
const slug = /^[a-z0-9][a-z0-9-]{0,79}$/
const email = /^[^\s@]{1,64}@[^\s@]{1,120}\.[^\s@]{2,}$/

const text = (v: unknown, max: number, label: string, min = 0): string => {
  if (v === undefined || v === null) v = ''
  if (typeof v !== 'string') throw new AddRequestError('invalid-argument', `${label} must be text`)
  const s = v.trim()
  if (s.length < min) throw new AddRequestError('invalid-argument', `${label} is required`)
  if (s.length > max) throw new AddRequestError('invalid-argument', `${label} is too long (max ${max} characters)`)
  return s
}
const id = (v: unknown): string | undefined => (typeof v === 'string' && slug.test(v) ? v : undefined)

export async function submitAddRequest(db: Firestore, raw: unknown, now = new Date()): Promise<{ ok: true }> {
  const d = (raw ?? {}) as Record<string, unknown>
  // A hidden field only bots fill in: pretend it worked.
  if (typeof d.website === 'string' && d.website.trim()) return { ok: true }
  const name = text(d.name, 80, 'Your name', 2)
  const mail = text(d.email, 160, 'Your email', 5).toLowerCase()
  if (!email.test(mail)) throw new AddRequestError('invalid-argument', 'That email address does not look right')
  const note = text(d.note, 800, 'What you did there')
  const linkedin = text(d.linkedinUrl, 200, 'LinkedIn link')
  if (linkedin && !/^https:\/\/([a-z]+\.)?linkedin\.com\//i.test(linkedin)) throw new AddRequestError('invalid-argument', 'That does not look like a LinkedIn link')
  const companyId = id(d.companyId)
  const fromId = id(d.fromId)
  const toId = id(d.toId)
  if (!companyId && !(fromId && toId)) throw new AddRequestError('invalid-argument', 'Say which company, or which move, you were part of')
  const day = now.toISOString().slice(0, 10)
  const lim = db.doc(`addRequestLimits/${day}`)
  const open = await db.collection('addRequests').where('email', '==', mail).where('status', '==', 'open').count().get()
  if (open.data().count >= MAX_OPEN_PER_EMAIL) throw new AddRequestError('resource-exhausted', 'You already have requests waiting for review. We will be in touch.')
  const used = Number((await lim.get()).get('n') ?? 0)
  if (used >= DAILY_ADD_REQUESTS) throw new AddRequestError('resource-exhausted', 'Too many requests today, please try again tomorrow')
  await lim.set({ n: FieldValue.increment(1) }, { merge: true })
  await db.collection('addRequests').add({ name, email: mail, note, ...(linkedin && { linkedinUrl: linkedin }), ...(companyId && { companyId }), ...(fromId && toId && { fromId, toId }), status: 'open', createdAt: now.toISOString() })
  return { ok: true }
}

export interface AddRequestRow { id: string; name: string; email: string; note: string; linkedinUrl?: string; companyId?: string; fromId?: string; toId?: string; status: 'open' | 'done' | 'dismissed'; createdAt: string }

export async function listAddRequests(db: Firestore): Promise<AddRequestRow[]> {
  const snap = await db.collection('addRequests').orderBy('createdAt', 'desc').limit(200).get()
  return snap.docs.map((x) => ({ id: x.id, ...(x.data() as Omit<AddRequestRow, 'id'>) })).sort((a, b) => Number(b.status === 'open') - Number(a.status === 'open') || b.createdAt.localeCompare(a.createdAt))
}

export async function resolveAddRequest(db: Firestore, reqId: unknown, status: unknown, by: string): Promise<void> {
  if (typeof reqId !== 'string' || !reqId || (status !== 'done' && status !== 'dismissed')) throw new AddRequestError('invalid-argument', 'Bad request')
  const ref = db.doc(`addRequests/${reqId}`)
  if (!(await ref.get()).exists) throw new AddRequestError('not-found', 'No such request')
  await ref.update({ status, resolvedBy: by, resolvedAt: new Date().toISOString() })
}

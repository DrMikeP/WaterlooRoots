/** API keys for outside research agents. Only a SHA-256 of each key is stored; the key itself is shown once, at creation. */
import { createHash, randomBytes } from 'node:crypto'
import { FieldValue, type Firestore } from 'firebase-admin/firestore'

export const hashKey = (key: string) => createHash('sha256').update(key).digest('hex')
export const DAILY_LIMIT = 500
export const MINUTE_LIMIT = 30
export const MAX_PENDING_PER_KEY = 50

export class ApiAuthError extends Error {
  constructor(readonly status: 401 | 429, message: string) {
    super(message)
  }
}

export async function createKey(db: Firestore, label: string, by: string): Promise<{ key: string; id: string }> {
  const clean = label.trim().slice(0, 60)
  if (!clean) throw new Error('Give the key a label, such as the machine that will use it')
  const key = `wr_${randomBytes(32).toString('base64url')}`
  const id = hashKey(key)
  await db.doc(`apiKeys/${id}`).set({ label: clean, createdBy: by, createdAt: new Date().toISOString(), autoAccept: false })
  return { key, id }
}

export async function listKeys(db: Firestore) {
  const snap = await db.collection('apiKeys').get()
  return snap.docs
    .map((d) => ({ id: d.id, label: String(d.get('label')), createdAt: String(d.get('createdAt')), lastUsedAt: (d.get('lastUsedAt') as string | undefined) ?? null, revoked: d.get('revoked') === true, uses: Number(d.get('usesTotal') ?? 0), autoAccept: d.get('autoAccept') === true, rejections: Number(d.get('rejections') ?? 0) }))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
}

/** Auto-accept: batches from this key apply immediately instead of waiting in the review queue. Off by default. */
export async function setAutoAccept(db: Firestore, id: string, on: boolean) {
  const ref = db.doc(`apiKeys/${id}`)
  if (!(await ref.get()).exists) throw new Error('No such key')
  await ref.update({ autoAccept: on })
}

/** Counts a refused request against the key, so a misbehaving key is visible in /admin. */
export async function noteRejection(db: Firestore, id: string) {
  await db.doc(`apiKeys/${id}`).update({ rejections: FieldValue.increment(1), lastRejectedAt: new Date().toISOString() })
}

export async function revokeKey(db: Firestore, id: string) {
  const ref = db.doc(`apiKeys/${id}`)
  if (!(await ref.get()).exists) throw new Error('No such key')
  await ref.update({ revoked: true, revokedAt: new Date().toISOString() })
}

/** Checks `Authorization: Bearer wr_...`, counts the request against the key's daily limit, and returns who it is. */
export async function authenticate(db: Firestore, header: string | undefined, now = new Date()): Promise<{ id: string; label: string; autoAccept: boolean }> {
  const m = /^Bearer (wr_[A-Za-z0-9_-]{20,})$/.exec(header ?? '')
  if (!m) throw new ApiAuthError(401, 'Send your key as "Authorization: Bearer wr_..."')
  const id = hashKey(m[1])
  const ref = db.doc(`apiKeys/${id}`)
  const day = now.toISOString().slice(0, 10)
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref)
    if (!snap.exists || snap.get('revoked') === true) throw new ApiAuthError(401, 'This key is not valid')
    const used = snap.get('day') === day ? Number(snap.get('usesToday') ?? 0) : 0
    if (used >= DAILY_LIMIT) throw new ApiAuthError(429, `Daily limit of ${DAILY_LIMIT} requests reached for this key`)
    const minute = now.toISOString().slice(0, 16)
    const inMinute = snap.get('minute') === minute ? Number(snap.get('usesMinute') ?? 0) : 0
    if (inMinute >= MINUTE_LIMIT) throw new ApiAuthError(429, `Rate limit of ${MINUTE_LIMIT} requests a minute reached; slow down`)
    tx.update(ref, { day, usesToday: used + 1, minute, usesMinute: inMinute + 1, usesTotal: Number(snap.get('usesTotal') ?? 0) + 1, lastUsedAt: now.toISOString() })
    return { id, label: String(snap.get('label')), autoAccept: snap.get('autoAccept') === true }
  })
}

/** "Suggest a founding year": a visitor offers a year for a company that has none. An admin accepts it (which fills the blank) or dismisses it. */
import { FieldValue, type Firestore } from 'firebase-admin/firestore'

export class SuggestError extends Error {
  constructor(readonly code: 'invalid-argument' | 'resource-exhausted' | 'not-found', message: string) {
    super(message)
  }
}

export const DAILY_YEAR_SUGGESTIONS = 200
const MAX_OPEN_PER_COMPANY = 5

export async function suggestYear(db: Firestore, raw: unknown, now = new Date()): Promise<{ ok: true }> {
  const d = (raw ?? {}) as Record<string, unknown>
  if (typeof d.website === 'string' && d.website.trim()) return { ok: true } // honeypot
  const companyId = typeof d.companyId === 'string' && /^[a-z0-9][a-z0-9-]{0,79}$/.test(d.companyId) ? d.companyId : ''
  const year = d.year
  if (!companyId) throw new SuggestError('invalid-argument', 'Say which company')
  if (typeof year !== 'number' || !Number.isInteger(year) || year < 1900 || year > now.getUTCFullYear()) throw new SuggestError('invalid-argument', 'Give a four-digit year')
  const source = typeof d.source === 'string' ? d.source.trim().slice(0, 300) : ''
  if (source && !/^https:\/\//i.test(source)) throw new SuggestError('invalid-argument', 'A source must be a web link starting with https://')
  if (/linkedin\.com/i.test(source)) throw new SuggestError('invalid-argument', 'Please use a public source other than LinkedIn')
  const company = await db.doc(`companies/${companyId}`).get()
  if (!company.exists) throw new SuggestError('not-found', 'No such company')
  if (company.get('foundedYear')) throw new SuggestError('invalid-argument', 'That company already has a founding year')
  const open = await db.collection('yearSuggestions').where('companyId', '==', companyId).where('status', '==', 'open').count().get()
  if (open.data().count >= MAX_OPEN_PER_COMPANY) return { ok: true } // enough waiting; say thanks
  const lim = db.doc(`addRequestLimits/years-${now.toISOString().slice(0, 10)}`)
  if (Number((await lim.get()).get('n') ?? 0) >= DAILY_YEAR_SUGGESTIONS) throw new SuggestError('resource-exhausted', 'Too many suggestions today, please try again tomorrow')
  await lim.set({ n: FieldValue.increment(1) }, { merge: true })
  await db.collection('yearSuggestions').add({ companyId, year, ...(source && { source }), status: 'open', createdAt: now.toISOString() })
  return { ok: true }
}

export interface YearSuggestionRow { id: string; companyId: string; companyName: string; year: number; source?: string; status: 'open' | 'accepted' | 'dismissed'; createdAt: string }

export async function listYearSuggestions(db: Firestore): Promise<YearSuggestionRow[]> {
  const snap = await db.collection('yearSuggestions').where('status', '==', 'open').limit(200).get()
  const names = new Map<string, string>()
  const ids = [...new Set(snap.docs.map((x) => String(x.get('companyId'))))]
  for (let i = 0; i < ids.length; i += 100) for (const c of await db.getAll(...ids.slice(i, i + 100).map((id) => db.doc(`companies/${id}`)))) if (c.exists) names.set(c.id, String(c.get('name')))
  return snap.docs
    .map((x) => ({ id: x.id, ...(x.data() as Omit<YearSuggestionRow, 'id' | 'companyName'>), companyName: names.get(String(x.get('companyId'))) ?? String(x.get('companyId')) }))
    .sort((a, b) => a.companyName.localeCompare(b.companyName) || a.createdAt.localeCompare(b.createdAt))
}

/** Accepting fills the founding year only if the company still has none. */
export async function resolveYearSuggestion(db: Firestore, id: unknown, decision: unknown, by: string): Promise<void> {
  if (typeof id !== 'string' || !id || (decision !== 'accept' && decision !== 'dismiss')) throw new SuggestError('invalid-argument', 'Bad request')
  const ref = db.doc(`yearSuggestions/${id}`)
  const snap = await ref.get()
  if (!snap.exists || snap.get('status') !== 'open') throw new SuggestError('not-found', 'That suggestion is no longer open')
  const at = new Date().toISOString()
  if (decision === 'accept') {
    const c = db.doc(`companies/${snap.get('companyId')}`)
    if (!(await c.get()).get('foundedYear')) await c.update({ foundedYear: snap.get('year'), updatedAt: at })
  }
  await ref.update({ status: decision === 'accept' ? 'accepted' : 'dismissed', resolvedBy: by, resolvedAt: at })
}

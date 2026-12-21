import { createHash, randomBytes } from 'node:crypto'
import type { Firestore } from 'firebase-admin/firestore'
import { type Mail, MailError, type Send } from './resend.js'
import { headerName, renderReferral, REPLY_TO, SENDER_ADDRESS } from './referral.js'

const MAX_ATTEMPTS = 3
const STUCK_MS = 10 * 60 * 1000
export const sha = (s: string) => createHash('sha256').update(s).digest('hex')

export interface Delivery {
  sent: number
  failed: number
  suppressed: number
  /** Why nothing was attempted, when that is the case. */
  held?: 'no-postal-address'
}

/**
 * Sends queued referral emails. Safe to call often and from several places at once: each message is claimed
 * in a transaction first, and Resend gets the message id as an idempotency key so a retry can't double-send.
 * Messages stay queued (not failed) until the legal mailing address is set in `config/mail`.
 */
export async function deliverQueued(db: Firestore, send: Send, opts: { limit?: number; now?: Date } = {}): Promise<Delivery> {
  const now = opts.now ?? new Date()
  const out: Delivery = { sent: 0, failed: 0, suppressed: 0 }
  const postal = ((await db.doc('config/mail').get()).get('postalAddress') as string | undefined)?.trim()
  if (!postal) return { ...out, held: 'no-postal-address' }

  // Anything stuck mid-send (a crashed run) goes back in the queue.
  const stuck = await db.collection('outbox').where('state', '==', 'sending').get()
  for (const d of stuck.docs) if (now.getTime() - Date.parse(d.get('startedAt') ?? 0) > STUCK_MS) await d.ref.update({ state: 'queued' })

  const queued = await db.collection('outbox').where('state', '==', 'queued').limit(opts.limit ?? 25).get()
  for (const doc of queued.docs) {
    const claimed = await db.runTransaction(async (tx) => {
      const cur = await tx.get(doc.ref)
      if (cur.get('state') !== 'queued') return false
      tx.update(doc.ref, { state: 'sending', startedAt: now.toISOString(), attempts: (cur.get('attempts') ?? 0) + 1 })
      return true
    })
    if (!claimed) continue
    const m = doc.data()
    const to = String(m.to)
    if ((await db.doc(`suppressions/${sha(to)}`).get()).exists) {
      await doc.ref.update({ state: 'suppressed' })
      out.suppressed++
      continue
    }
    try {
      const token = (m.unsubToken as string | undefined) ?? randomBytes(24).toString('base64url')
      await db.doc(`unsubscribe/${sha(token)}`).set({ emailHash: sha(to), createdAt: now.toISOString() })
      const unsubscribeUrl = `${new URL(String(m.link)).origin}/u/${token}`
      const mail: Mail = {
        from: `${headerName(String(m.fromName)) || 'A founder'} via Waterloo Roots <${SENDER_ADDRESS}>`,
        to,
        replyTo: REPLY_TO,
        ...renderReferral({ fromName: String(m.fromName), personName: String(m.personName), companyName: String(m.companyName), link: String(m.link), unsubscribeUrl, postalAddress: postal }),
        headers: { 'List-Unsubscribe': `<${unsubscribeUrl}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' },
      }
      const { id } = await send(mail, doc.id)
      await doc.ref.update({ state: 'sent', sentAt: now.toISOString(), resendId: id, unsubToken: token })
      out.sent++
    } catch (e) {
      const err = e as Error
      const retry = (!(e instanceof MailError) || e.retryable) && ((await doc.ref.get()).get('attempts') ?? 1) < MAX_ATTEMPTS
      await doc.ref.update({ state: retry ? 'queued' : 'failed', lastError: err.message.slice(0, 300) })
      if (!retry) out.failed++
    }
  }
  return out
}

/** A sample referral to the admin's own address, to check the domain, key and mailing address end to end. */
export async function sendTestEmail(db: Firestore, send: Send, to: string, origin = 'https://waterlooroots.ca') {
  const postal = ((await db.doc('config/mail').get()).get('postalAddress') as string | undefined)?.trim()
  if (!postal) throw new MailConfigError('Set the mailing address first (scripts/gcp/set-mail-address.sh); every email needs it in the footer.')
  const rendered = renderReferral({ fromName: 'Fran Founder', personName: 'Sam Sample', companyName: 'Maple Robotics', link: `${origin}/claim/test`, unsubscribeUrl: `${origin}/u/test`, postalAddress: postal })
  return send({ from: `Fran Founder via Waterloo Roots <${SENDER_ADDRESS}>`, to, replyTo: REPLY_TO, ...rendered, subject: `[Test] ${rendered.subject}` }, `test-${randomBytes(8).toString('hex')}`)
}
export class MailConfigError extends Error {}

/** Records an unsubscribe for the address behind a one-click token. Returns false for an unknown token. */
export async function unsubscribeByToken(db: Firestore, token: string, now = new Date()): Promise<boolean> {
  if (!/^[A-Za-z0-9_-]{16,80}$/.test(token)) return false
  const ref = await db.doc(`unsubscribe/${sha(token)}`).get()
  if (!ref.exists) return false
  await db.doc(`suppressions/${ref.get('emailHash')}`).set({ at: now.toISOString() })
  return true
}

export const isSuppressed = async (db: Firestore, email: string) => (await db.doc(`suppressions/${sha(email.toLowerCase())}`).get()).exists

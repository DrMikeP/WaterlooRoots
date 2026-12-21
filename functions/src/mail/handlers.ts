import '../config.js'
import { getFirestore } from 'firebase-admin/firestore'
import { logger } from 'firebase-functions/v2'
import { onRequest } from 'firebase-functions/v2/https'
import { onSchedule } from 'firebase-functions/v2/scheduler'
import { defineSecret } from 'firebase-functions/params'
import { deliverQueued, unsubscribeByToken } from './outbox.js'
import { sendViaResend } from './resend.js'

export const RESEND_API_KEY = defineSecret('RESEND_API_KEY')

/** Sends whatever is queued now. Never throws: the caller's own work must not fail because email did. */
export async function flushOutbox() {
  try {
    const r = await deliverQueued(getFirestore(), (mail, key) => sendViaResend(RESEND_API_KEY.value(), mail, key))
    if (r.held) logger.warn(`Outbox held: ${r.held}. Set the mailing address (scripts/gcp/set-mail-address.sh).`)
    return r
  } catch (e) {
    logger.error('Outbox delivery failed', e)
    return undefined
  }
}

/** Retries anything that is still queued (a failed attempt, or the mailing address was just set). */
export const sweepOutbox = onSchedule({ schedule: 'every 30 minutes', secrets: [RESEND_API_KEY], timeZone: 'America/Toronto', maxInstances: 1 }, async () => {
  await flushOutbox()
})

const page = (body: string) => `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Waterloo Roots</title><body style="font-family:system-ui,sans-serif;max-width:30rem;margin:4rem auto;padding:0 1rem;line-height:1.5">${body}`

/** /u/<token>: unsubscribe. GET asks to confirm (so link scanners can't unsubscribe anyone); POST, including mail clients' one-click, does it. */
export const unsub = onRequest(async (req, res) => {
  res.set('Cache-Control', 'no-store')
  const token = decodeURIComponent(req.path.replace(/^\/u\//, '')).replace(/\/+$/, '')
  if (req.method === 'POST') {
    const ok = await unsubscribeByToken(getFirestore(), token)
    res.status(ok ? 200 : 404).send(page(ok ? '<h1>You are unsubscribed</h1><p>We will not email this address again.</p>' : '<h1>That link is not valid</h1>'))
    return
  }
  res.send(page(`<h1>Unsubscribe from Waterloo Roots?</h1><p>We will not email this address again.</p><form method="post"><button style="font-size:1rem;padding:.6rem 1.2rem">Unsubscribe</button></form>`))
})

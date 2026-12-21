import './config.js'
import { initializeApp } from 'firebase-admin/app'
import { getFirestore } from 'firebase-admin/firestore'
import { onRequest } from 'firebase-functions/v2/https'

initializeApp()

/** Liveness check used to verify deploys: GET /api/health */
export const health = onRequest((_req, res) => {
  res.json({ ok: true, service: 'waterlooroots', time: new Date().toISOString() })
})

/**
 * The public network map: GET /graph.json. Serves the published snapshot (confirmed data
 * only), cached at Firebase Hosting's CDN for 5 minutes. 404 until a snapshot is published.
 */
export const graph = onRequest(async (_req, res) => {
  const snap = await getFirestore().doc('publicGraph/current').get()
  if (!snap.exists) {
    res.status(404).set('Cache-Control', 'public, max-age=60').json({ error: 'not published' })
    return
  }
  res.set('Cache-Control', 'public, max-age=60, s-maxage=300').type('application/json').send(snap.get('json'))
})

export * from './admin/callables.js'
export * from './claims/callables.js'
export { og, share } from './share/handlers.js'
export { sweepOutbox, unsub } from './mail/handlers.js'
export * from './enrich/callables.js'
export { researchApi } from './api/handlers.js'

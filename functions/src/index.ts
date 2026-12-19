import { setGlobalOptions } from 'firebase-functions/v2'
import { onRequest } from 'firebase-functions/v2/https'

// Keep compute next to Firestore in Toronto, and cap scale so a traffic spike can't run up costs.
setGlobalOptions({ region: 'northamerica-northeast2', maxInstances: 5 })

/** Liveness check used to verify deploys: GET /api/health */
export const health = onRequest((_req, res) => {
  res.json({ ok: true, service: 'waterlooroots', time: new Date().toISOString() })
})

import '../config.js'
import { getFirestore } from 'firebase-admin/firestore'
import { onRequest } from 'firebase-functions/v2/https'
import { ApiAuthError, authenticate, noteRejection } from './keys.js'
import { BatchError } from './apply.js'
import { submitBatch } from './queue.js'
import { loadGaps } from './gaps.js'

const BASE = /^\/api\/v1\/?/

/**
 * Research API for outside agents (docs/RESEARCH_API.md). Bearer-key auth; keys are made in /admin.
 *   GET  /api/v1/gaps       organizations with missing facts, to research
 *   GET  /api/v1/companies  what the database holds now
 *   POST /api/v1/batch      send a seed-format batch: queued for admin review (202), or applied now (200) for a key with auto-accept (?replace=1 overwrites existing facts; ?all=1 skips the display criteria)
 */
export const researchApi = onRequest({ memory: '512MiB', timeoutSeconds: 120, maxInstances: 2 }, async (req, res) => {
  const db = getFirestore()
  res.set('Cache-Control', 'no-store')
  let keyId: string | undefined
  try {
    const who = await authenticate(db, req.get('authorization'))
    keyId = who.id
    const route = req.path.replace(BASE, '')
    if (req.method === 'GET' && route === 'companies') {
      const snap = await db.collection('companies').get()
      res.json({ companies: snap.docs.map((d) => ({ id: d.id, name: d.get('name'), type: d.get('type'), status: d.get('status') ?? null, foundedYear: d.get('foundedYear') ?? null, hqCity: d.get('hqCity') ?? null, endYear: d.get('endYear') ?? null, headcount: d.get('headcount') ?? null })) })
      return
    }
    if (req.method === 'GET' && route === 'gaps') {
      const gaps = await loadGaps(db)
      res.json({ gaps })
      return
    }
    if (req.method === 'POST' && route === 'batch') {
      const r = await submitBatch(db, who, req.body, { replace: req.query.replace === '1', all: req.query.all === '1' })
      // 202: accepted into the review queue. 200: applied now (this key has auto-accept).
      res.status(r.queued ? 202 : 200).json(r.queued ? { queued: r.queued, status: 'waiting for review in /admin', summary: r.summary } : { applied: r.applied })
      return
    }
    res.status(404).json({ error: 'Unknown endpoint. See docs/RESEARCH_API.md' })
  } catch (e) {
    if (e instanceof ApiAuthError) res.status(e.status).json({ error: e.message })
    else if (e instanceof BatchError) {
      if (keyId) await noteRejection(db, keyId).catch(() => undefined)
      res.status(400).json({ error: e.message })
    }
    else {
      console.error(e)
      res.status(500).json({ error: 'Something went wrong; nothing was changed unless the response said so.' })
    }
  }
})

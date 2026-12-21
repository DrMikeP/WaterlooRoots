import '../config.js'
import { getFirestore } from 'firebase-admin/firestore'
import { onRequest } from 'firebase-functions/v2/https'
import { ApiAuthError, authenticate } from './keys.js'
import { applyBatch, BatchError } from './apply.js'
import { loadGaps } from './gaps.js'

const BASE = /^\/api\/v1\/?/

/**
 * Research API for outside agents (docs/RESEARCH_API.md). Bearer-key auth; keys are made in /admin.
 *   GET  /api/v1/gaps       organizations with missing facts, to research
 *   GET  /api/v1/companies  what the database holds now
 *   POST /api/v1/batch      apply a seed-format batch straight to the live database (?replace=1 overwrites existing facts; ?all=1 skips the display criteria)
 */
export const researchApi = onRequest({ memory: '512MiB', timeoutSeconds: 120, maxInstances: 2 }, async (req, res) => {
  const db = getFirestore()
  res.set('Cache-Control', 'no-store')
  try {
    const who = await authenticate(db, req.get('authorization'))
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
      res.json(await applyBatch(db, req.body, who.label, { replace: req.query.replace === '1', all: req.query.all === '1' }))
      return
    }
    res.status(404).json({ error: 'Unknown endpoint. See docs/RESEARCH_API.md' })
  } catch (e) {
    if (e instanceof ApiAuthError) res.status(e.status).json({ error: e.message })
    else if (e instanceof BatchError) res.status(400).json({ error: e.message })
    else {
      console.error(e)
      res.status(500).json({ error: 'Something went wrong; nothing was changed unless the response said so.' })
    }
  }
})

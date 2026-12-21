/** Goose run from the admin page: looks up gaps in the live database and queues what it finds for review. Progress is kept in `gooseRuns` so the page can show it. */
import { FieldValue, type Firestore } from 'firebase-admin/firestore'
import { submitBatch } from '../api/queue.js'
import { loadGaps } from '../api/gaps.js'
import { buildBatch, researchOne } from './goose.js'

export class GooseError extends Error {
  constructor(readonly code: 'invalid-argument' | 'failed-precondition' | 'resource-exhausted', message: string) {
    super(message)
  }
}

export const BATCH_SIZES = [5, 10, 20] as const
export const DAILY_ORGS = 100
const CONCURRENCY = 4
/** Callables stop at 540 s; no new lookup starts after this. */
const STOP_STARTING_MS = 450_000

type Research = (c: { name: string; status: string }, want: Parameters<typeof researchOne>[2]) => ReturnType<typeof researchOne>

export interface GooseRun {
  id: string
  status: 'running' | 'done' | 'failed'
  startedAt: string
  by: string
  total: number
  done: number
  failed: number
  found: number
  queued: number
  log: string[]
  message?: string
}

export async function runGoose(db: Firestore, o: { limit: unknown; by: string; research: Research; now?: () => Date }): Promise<GooseRun> {
  const now = o.now ?? (() => new Date())
  const limit = Number(o.limit)
  if (!BATCH_SIZES.includes(limit as (typeof BATCH_SIZES)[number])) throw new GooseError('invalid-argument', `Choose a batch of ${BATCH_SIZES.join(', ')}`)
  const recent = await db.collection('gooseRuns').orderBy('startedAt', 'desc').limit(30).get()
  const day = now().toISOString().slice(0, 10)
  if (recent.docs.some((d) => d.get('status') === 'running' && now().getTime() - Date.parse(String(d.get('startedAt'))) < 600_000)) throw new GooseError('failed-precondition', 'A Goose run is already going. Wait for it to finish.')
  const usedToday = recent.docs.filter((d) => String(d.get('startedAt')).startsWith(day)).reduce((n, d) => n + Number(d.get('total') ?? 0), 0)
  if (usedToday + limit > DAILY_ORGS) throw new GooseError('resource-exhausted', `That would pass today's limit of ${DAILY_ORGS} lookups (${usedToday} used)`)
  const gaps = (await loadGaps(db)).slice(0, limit)
  const ref = db.collection('gooseRuns').doc()
  const run: Omit<GooseRun, 'id'> = { status: 'running', startedAt: now().toISOString(), by: o.by, total: gaps.length, done: 0, failed: 0, found: 0, queued: 0, log: [] }
  await ref.set(run)
  if (!gaps.length) {
    const message = 'Nothing to look up: every organization has the facts Goose can find.'
    await ref.update({ status: 'done', message })
    return { id: ref.id, ...run, status: 'done', message }
  }
  const results: { id: string; facts: Awaited<ReturnType<Research>> }[] = []
  const log: string[] = []
  let done = 0, failed = 0
  const started = Date.now()
  const queue = [...gaps]
  const worker = async () => {
    for (let g = queue.shift(); g; g = queue.shift()) {
      if (Date.now() - started > STOP_STARTING_MS) break
      try {
        const facts = await o.research(g, g.gaps)
        results.push({ id: g.id, facts })
        log.push(`${g.name}: ${facts.sources.length ? 'found something' : 'nothing with a source'}`)
      } catch (e) {
        failed++
        log.push(`${g.name}: failed (${(e as Error).message.slice(0, 80)})`)
      }
      done++
      await ref.update({ done, failed, log: log.slice(-6) })
    }
  }
  try {
    await Promise.all(Array.from({ length: CONCURRENCY }, worker))
    const batch = buildBatch(results, 1, now().toISOString())
    let queued = 0
    let message = `Looked up ${done} of ${gaps.length}. Nothing new with a source was found.`
    if (batch.companyFacts.length) {
      const r = await submitBatch(db, { id: 'goose', label: 'goose', autoAccept: false }, batch, {})
      queued = r.summary.updatedCompanies.length
      message = `Looked up ${done} of ${gaps.length}. Queued facts for ${queued} companies: approve them in the Research queue below.`
    }
    const final = { status: 'done' as const, done, failed, found: batch.companyFacts.length, queued, log: log.slice(-6), message, finishedAt: now().toISOString() }
    await ref.update(final)
    return { id: ref.id, ...run, ...final }
  } catch (e) {
    const message = `Goose stopped: ${(e as Error).message.slice(0, 200)}`
    await ref.update({ status: 'failed', message, finishedAt: now().toISOString(), done, failed, log: log.slice(-6), at: FieldValue.serverTimestamp() })
    throw new GooseError('failed-precondition', message)
  }
}

export async function listGooseRuns(db: Firestore): Promise<{ runs: GooseRun[]; gaps: number; batchSizes: readonly number[]; dailyLimit: number }> {
  const snap = await db.collection('gooseRuns').orderBy('startedAt', 'desc').limit(5).get()
  const runs = snap.docs.map((d) => {
    const r = { id: d.id, ...(d.data() as Omit<GooseRun, 'id'>) }
    // A run that stopped reporting (the function was cut off) is not still running.
    if (r.status === 'running' && Date.now() - Date.parse(r.startedAt) > 600_000) return { ...r, status: 'failed' as const, message: r.message ?? 'This run stopped before finishing.' }
    return r
  })
  return { runs, gaps: (await loadGaps(db)).length, batchSizes: BATCH_SIZES, dailyLimit: DAILY_ORGS }
}

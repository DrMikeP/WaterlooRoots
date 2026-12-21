/**
 * Goose researches the gaps in the live database and applies what it finds (sourced facts only).
 *   ANTHROPIC_API_KEY=... GOOGLE_CLOUD_PROJECT=waterlooroots node lib/cli/gooseSeed.js [--limit 10] [--dry-run]
 * Needs Google application-default credentials with Firestore access (the one-click GitHub Action has them).
 * The same job can be done from any machine through the research API (docs/RESEARCH_API.md).
 */
import { initializeApp } from 'firebase-admin/app'
import { getFirestore } from 'firebase-admin/firestore'
import { applyBatch } from '../api/apply.js'
import { loadGaps } from '../api/gaps.js'
import { buildBatch, researchOne } from '../seed/goose.js'

const args = process.argv.slice(2)
const flag = (n: string) => { const i = args.indexOf(n); if (i >= 0) args.splice(i, 1); return i >= 0 }
const opt = (n: string) => { const i = args.indexOf(n); return i >= 0 ? args.splice(i, 2)[1] : undefined }
const dry = flag('--dry-run')
const limit = Number(opt('--limit') ?? 10)
initializeApp({ projectId: process.env.GOOGLE_CLOUD_PROJECT ?? 'waterlooroots' })
const db = getFirestore()
const gaps = await loadGaps(db)
console.error(`${gaps.length} organizations have gaps; looking up ${Math.min(limit, gaps.length)}.`)
for (const g of gaps.slice(0, limit)) console.error(`  ${g.id}: ${g.gaps.join(', ')}`)
if (dry) process.exit(0)
const key = process.env.ANTHROPIC_API_KEY
if (!key) { console.error('Set ANTHROPIC_API_KEY.'); process.exit(2) }
const results: { id: string; facts: Awaited<ReturnType<typeof researchOne>> }[] = []
for (const g of gaps.slice(0, limit)) {
  try {
    const facts = await researchOne(key, g, g.gaps)
    results.push({ id: g.id, facts })
    console.error(`  ${g.id}: ${JSON.stringify({ ...facts, sources: facts.sources.length })}`)
  } catch (e) {
    console.error(`  ${g.id}: failed (${(e as Error).message})`)
  }
}
const batch = buildBatch(results, 1, new Date().toISOString())
if (!batch.companyFacts.length) { console.error('Nothing new was found.'); process.exit(0) }
const r = await applyBatch(db, batch, 'goose')
console.error(`Applied facts for ${r.updatedCompanies.length} companies; snapshot republished (${r.published.companies} companies).`)

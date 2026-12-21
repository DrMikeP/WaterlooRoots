/**
 * Goose fills the gaps in the Waterloo seed from public web sources.
 *   ANTHROPIC_API_KEY=... node lib/cli/gooseSeed.js [--limit 10] [--dry-run] ../docs/seed/waterloo
 * Reads every seed-*.json in the folder, looks up the organizations with missing facts, and writes the
 * answers to the next seed-goose-N.json. Review that file (and its sources) before merging it.
 */
import fs from 'node:fs'
import path from 'node:path'
import { mergeSeeds } from '../seed/toRecords.js'
import { buildBatch, findGaps, researchOne } from '../seed/goose.js'

const args = process.argv.slice(2)
const flag = (n: string) => { const i = args.indexOf(n); if (i >= 0) args.splice(i, 1); return i >= 0 }
const opt = (n: string) => { const i = args.indexOf(n); return i >= 0 ? args.splice(i, 2)[1] : undefined }
const dry = flag('--dry-run')
const limit = Number(opt('--limit') ?? 10)
const dir = args[0] ?? 'docs/seed/waterloo'
const files = fs.readdirSync(dir).filter((f) => /^seed-.*\.json$/.test(f)).sort()
const merged = mergeSeeds(files.map((f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')))) as { companies: Parameters<typeof findGaps>[0] }
const gaps = findGaps(merged.companies)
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
const n = Math.max(0, ...files.map((f) => Number(/^seed-goose-(\d+)\.json$/.exec(f)?.[1] ?? 0))) + 1
const batch = buildBatch(results, n, new Date().toISOString())
if (!batch.companyFacts.length) { console.error('Nothing new was found; no file written.'); process.exit(0) }
const out = path.join(dir, `seed-goose-${n}.json`)
fs.writeFileSync(out, JSON.stringify(batch, null, 1) + '\n')
console.error(`Wrote ${out} with facts for ${batch.companyFacts.length} companies.`)

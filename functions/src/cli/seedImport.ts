/**
 * Loads the Waterloo seed file. Safe to re-run as the file grows.
 *   node lib/cli/seedImport.js <seed.json>... [--all] [--out snapshot.json] [--save [--production]]
 * Prints which companies pass the display criteria, and why. --out writes the public graph
 * snapshot for review. --save writes to the Firestore emulator (FIRESTORE_EMULATOR_HOST) unless
 * --production is also given, then publishes the public snapshot.
 */
import fs from 'node:fs'
import { buildSnapshot } from '../model/records.js'
import { seedToRecords } from '../seed/toRecords.js'

const args = process.argv.slice(2)
const flag = (n: string) => { const i = args.indexOf(n); if (i >= 0) args.splice(i, 1); return i >= 0 }
const opt = (n: string) => { const i = args.indexOf(n); return i >= 0 ? args.splice(i, 2)[1] : undefined }
const all = flag('--all'), save = flag('--save'), production = flag('--production')
const out = opt('--out')
const files = args
if (!files.length) { console.error('usage: seedImport <seed.json>... [--all] [--out snapshot.json] [--save [--production]]'); process.exit(2) }
if (save && !process.env.FIRESTORE_EMULATOR_HOST && !production) {
  console.error('--save writes to the Firestore emulator. Set FIRESTORE_EMULATOR_HOST, or add --production to write to the live database.')
  process.exit(2)
}

const { records, shown, hidden } = seedToRecords(files.map((f) => JSON.parse(fs.readFileSync(f, 'utf8'))), { all })
for (const s of shown) console.error(`  show  ${s.id}: ${s.reasons.join('; ')}`)
for (const h of hidden) console.error(`  hide  ${h}: meets no display criterion`)
console.error(`\n${records.companies.size} companies, ${records.people.size} people, ${records.roles.size} roles, ${records.events.size} events`)

if (out) {
  const snap = buildSnapshot(records, {}, new Date().toISOString())
  fs.writeFileSync(out, JSON.stringify({ ...snap, seed: true }, null, 1))
  console.error(`Wrote ${out}`)
}
if (save) {
  const { initializeApp } = await import('firebase-admin/app')
  const { getFirestore } = await import('firebase-admin/firestore')
  const { publishGraph, saveRecords } = await import('../model/store.js')
  initializeApp({ projectId: process.env.GCLOUD_PROJECT ?? (production ? 'waterlooroots' : 'demo-waterlooroots') })
  const db = getFirestore()
  const { written, skipped } = await saveRecords(db, records)
  console.error(`Saved ${written} documents${production ? ' to PRODUCTION' : ' to the emulator'}.`)
  for (const s of skipped) console.error(`  skipped ${s}`)
  const pub = await publishGraph(db)
  console.error(`Published public snapshot: ${pub.people} people, ${pub.companies} companies, ${pub.links} links.`)
}

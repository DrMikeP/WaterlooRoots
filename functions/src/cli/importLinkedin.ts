/**
 * Admin CLI: turn LinkedIn "Save to PDF" files into graph data.
 *   node lib/cli/importLinkedin.js [--confirm confirmations.json] out.json a.pdf b.pdf ...
 *   add --save to write the people, companies, roles and hires to Firestore and publish the
 *   public snapshot. --save writes to the emulator (FIRESTORE_EMULATOR_HOST) unless
 *   --production is also given.
 * confirmations.json: { "confirmedFounders": [{ "person": "<handle or name>", "company": "<name>" }] }
 * Prints a review report (parsed roles, company matches, warnings) to stderr.
 * Profile data is personal: write output outside the repo, or under the gitignored .data/.
 */
import fs from 'node:fs'
import { buildGraph, type BuildOptions } from '../importer/buildGraph.js'
import { extractPdfText } from '../importer/extractPdfText.js'
import { parseLinkedInProfile, type ParsedProfile } from '../importer/linkedinPdf.js'

const args = process.argv.slice(2)
let opts: BuildOptions = {}
const ci = args.indexOf('--confirm')
if (ci >= 0) opts = JSON.parse(fs.readFileSync(args.splice(ci, 2)[1], 'utf8')) as BuildOptions
const flag = (name: string) => {
  const i = args.indexOf(name)
  if (i >= 0) args.splice(i, 1)
  return i >= 0
}
const save = flag('--save')
const production = flag('--production')
if (save && !process.env.FIRESTORE_EMULATOR_HOST && !production) {
  console.error('--save writes to the Firestore emulator. Set FIRESTORE_EMULATOR_HOST, or add --production to write to the live database.')
  process.exit(2)
}
const [out, ...files] = args
if (!out || files.length === 0) {
  console.error('usage: importLinkedin [--confirm confirmations.json] <out.json> <profile.pdf>...')
  process.exit(2)
}

const profiles: ParsedProfile[] = []
for (const f of files) {
  try {
    const p = parseLinkedInProfile(await extractPdfText(new Uint8Array(fs.readFileSync(f))))
    profiles.push(p)
    console.error(`\n## ${p.name} (${p.roles.length} roles)`)
    for (const r of p.roles) {
      const end = r.current ? 'now' : (r.end?.year ?? '?')
      console.error(`  - [${r.kind}] ${r.title} @ ${r.company} (${r.start?.year ?? '?'}–${end})`)
    }
    for (const w of p.warnings) console.error(`  ! ${w}`)
  } catch (e) {
    console.error(`\n## ${f}: FAILED: ${(e as Error).message}`)
  }
}

const { graph, report } = buildGraph(profiles, opts)
console.error('\n## Review')
for (const r of report) console.error(`  - ${r}`)
console.error(
  `\n${graph.people.length} people, ${graph.companies.length} companies, ${graph.memberships.length} memberships, ` +
    `${graph.links.filter((l) => l.kind === 'cofounder').length} co-founder links, ` +
    `${graph.links.filter((l) => l.kind === 'possible-hire').length} possible-hire links, ${graph.spinouts.length} spin-outs`,
)
fs.writeFileSync(out, JSON.stringify(graph, null, 2))

if (save) {
  const { initializeApp } = await import('firebase-admin/app')
  const { getFirestore } = await import('firebase-admin/firestore')
  const { graphToRecords } = await import('../model/records.js')
  const { publishGraph, saveRecords } = await import('../model/store.js')
  initializeApp({ projectId: process.env.GCLOUD_PROJECT ?? (production ? 'waterlooroots' : 'demo-waterlooroots') })
  const db = getFirestore()
  const { written, skipped } = await saveRecords(db, graphToRecords(graph, 'import:linkedin-pdf'))
  console.error(`\nSaved ${written} documents${production ? ' to PRODUCTION' : ' to the emulator'}.`)
  for (const s of skipped) console.error(`  skipped ${s}`)
  const pub = await publishGraph(db)
  console.error(`Published public snapshot: ${pub.people} people, ${pub.companies} companies, ${pub.links} links, ${pub.bytes} bytes.`)
}

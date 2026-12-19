/**
 * Admin CLI: turn LinkedIn "Save to PDF" files into graph data.
 *   node lib/cli/importLinkedin.js out.json a.pdf b.pdf ...
 * Prints a review report (parsed roles, company matches, warnings) to stderr.
 * Profile data is personal: write output outside the repo, or under the gitignored .data/.
 */
import fs from 'node:fs'
import { buildGraph } from '../importer/buildGraph.js'
import { extractPdfText } from '../importer/extractPdfText.js'
import { parseLinkedInProfile, type ParsedProfile } from '../importer/linkedinPdf.js'

const [out, ...files] = process.argv.slice(2)
if (!out || files.length === 0) {
  console.error('usage: importLinkedin <out.json> <profile.pdf>...')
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

const { graph, report } = buildGraph(profiles)
console.error('\n## Review')
for (const r of report) console.error(`  - ${r}`)
console.error(
  `\n${graph.people.length} people, ${graph.companies.length} companies, ${graph.memberships.length} memberships, ` +
    `${graph.links.filter((l) => l.kind === 'cofounder').length} co-founder links, ` +
    `${graph.links.filter((l) => l.kind === 'possible-hire').length} possible-hire links, ${graph.spinouts.length} spin-outs`,
)
fs.writeFileSync(out, JSON.stringify(graph, null, 2))

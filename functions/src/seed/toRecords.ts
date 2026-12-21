/** Seed file -> the same records the importer produces, so the store, snapshot and map need no changes. */
import { type Records } from '../model/records.js'
import { eventId, roleId, type Company } from '../model/schema.js'
import { DEFAULT_CRITERIA, evaluateCompany, type DisplayCriteria } from './criteria.js'
import { SeedFile } from './schema.js'

/** Batches are separate files so each can be reviewed alone; they are merged before checking. */
export function mergeSeeds(raws: unknown[]): unknown {
  const files = raws as { sources: object; companies: unknown[]; people: unknown[]; version: number; retrievedAt: string }[]
  return {
    version: Math.max(...files.map((f) => f.version)),
    retrievedAt: files.map((f) => f.retrievedAt).sort().at(-1),
    sources: Object.assign({}, ...files.map((f) => f.sources)),
    companies: files.flatMap((f) => f.companies),
    people: files.flatMap((f) => f.people),
  }
}

const BY = 'seed:waterloo-v1'

/** `raw` is one seed file, or an array of batch files. */
export function seedToRecords(raw: unknown, opts: { criteria?: DisplayCriteria; all?: boolean; now?: string } = {}): { records: Records; shown: { id: string; reasons: string[] }[]; hidden: string[] } {
  const seed = SeedFile.parse(Array.isArray(raw) ? mergeSeeds(raw) : raw)
  const now = opts.now ?? new Date().toISOString()
  const records: Records = { people: new Map(), companies: new Map(), roles: new Map(), hires: new Map(), events: new Map() }
  const shown: { id: string; reasons: string[] }[] = []
  const hidden: string[] = []
  const include = new Set<string>()

  for (const c of seed.companies) {
    const { show, reasons } = evaluateCompany(c, seed, opts.criteria ?? DEFAULT_CRITERIA)
    if (!show && !opts.all) { hidden.push(c.id); continue }
    include.add(c.id)
    shown.push({ id: c.id, reasons })
    const links: NonNullable<Company['links']> = {}
    const custom: { label: string; url: string }[] = []
    for (const key of c.sources) {
      const s = seed.sources[key]!
      if (new URL(s.url).hostname.endsWith('wikipedia.org')) links.wikipedia = s.url
      else if (custom.length < 10) custom.push({ label: s.label.slice(0, 40), url: s.url })
    }
    if (custom.length) links.custom = custom
    records.companies.set(c.id, {
      slug: c.id,
      name: c.name,
      formerNames: c.formerNames,
      aliases: [],
      links,
      ...(c.foundedYear && { foundedYear: c.foundedYear }),
      ...(c.hqCity && { hqCity: c.hqCity }),
      type: c.type,
      ...(c.endYear && { endYear: c.endYear }),
      isWaterlooArea: true,
      sectors: c.sectors,
      status: c.status,
      updatedAt: now,
    })
    for (const e of c.events) {
      records.events.set(eventId(e.kind, c.id, e.year), {
        kind: e.kind,
        companyId: c.id,
        ...(e.intoName && { intoName: e.intoName }),
        ...(e.newName && { newName: e.newName }),
        year: e.year,
        source: 'public-source',
        evidence: seed.sources[e.source]!.label.slice(0, 300),
        confirmed: true,
        confirmedBy: BY,
      })
    }
  }

  for (const p of seed.people) {
    const roles = p.roles.filter((r) => include.has(r.company))
    if (!roles.length) continue
    records.people.set(p.id, {
      slug: p.id,
      name: p.name,
      links: {},
      status: 'unclaimed',
      hiddenFromPublic: false,
      // A non-LinkedIn public page that names this person: what lets an unclaimed founder be named.
      publicSource: seed.sources[roles[0]!.source]!.url,
      source: 'manual',
      createdBy: BY,
      createdAt: now,
      updatedAt: now,
    })
    for (const r of roles) {
      const id = roleId(p.id, r.company) + (r.kind === 'founder' || r.kind === 'employee' ? '' : `--${r.kind}`)
      records.roles.set(id, {
        personId: p.id,
        companyId: r.company,
        kind: r.kind,
        titles: r.titles,
        ...(r.start && { startYear: r.start }),
        ...(r.end && { endYear: r.end }),
        current: false,
        confirmed: true,
        addedBy: BY,
      })
    }
  }
  return { records, shown, hidden }
}

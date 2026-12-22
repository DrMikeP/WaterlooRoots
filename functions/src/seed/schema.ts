/**
 * The versioned seed-file format (the real batches live in the database and the project files, not in this repository). Public sources only:
 * every fact names a key in `sources`, so a reviewer can check it without searching.
 */
import { z } from 'zod'

const sourceKey = z.string().min(1)
const year = z.number().int().min(1900).max(2100)
const id = z.string().regex(/^[a-z0-9][a-z0-9-]{0,99}$/)

export const SeedSource = z.object({ label: z.string().min(1), url: z.url({ protocol: /^https$/ }) })

export const SeedEvent = z.object({
  kind: z.enum(['acquisition', 'rename']),
  year,
  intoName: z.string().max(120).optional(),
  newName: z.string().max(120).optional(),
  source: sourceKey,
})

export const SeedCompany = z.object({
  id,
  name: z.string().min(1).max(120),
  formerNames: z.array(z.string()).default([]),
  /** Support organizations and schools are `institution`: community connectors, not family-tree nodes. */
  type: z.enum(['company', 'institution']).default('company'),
  endYear: year.optional(),
  foundedYear: year.nullish(),
  hqCity: z.string().max(120).nullish(),
  status: z.enum(['active', 'acquired', 'ipo', 'closed']),
  sectors: z.array(z.string()).default([]),
  /** Most employees at any time in the company's history, when a source gives one. */
  headcount: z.object({ peak: z.number().int().positive(), note: z.string().optional(), source: sourceKey }).optional(),
  vc: z.object({ raised: z.boolean(), note: z.string().optional(), source: sourceKey }).optional(),
  revenue: z.object({ usd: z.number().positive(), year, note: z.string().optional(), source: sourceKey }).optional(),
  /** Sale price, when a source gives one (US dollars). */
  exit: z.object({ usd: z.number().positive(), year, source: sourceKey }).optional(),
  /** Set when DrMike asked for the company by name; it shows regardless of the criteria. */
  pinned: z.string().optional(),
  events: z.array(SeedEvent).default([]),
  sources: z.array(sourceKey).min(1),
})
export type SeedCompany = z.infer<typeof SeedCompany>

export const SeedRole = z.object({
  company: id,
  kind: z.enum(['founder', 'employee', 'board', 'advisor']),
  titles: z.array(z.string()).default([]),
  start: year.optional(),
  end: year.optional(),
  source: sourceKey,
})

export const SeedPerson = z.object({ id, name: z.string().min(1).max(120), roles: z.array(SeedRole).min(1) })
export type SeedPerson = z.infer<typeof SeedPerson>

export const SeedFile = z
  .object({
    version: z.number().int(),
    retrievedAt: z.string(),
    sources: z.record(z.string(), SeedSource),
    companies: z.array(SeedCompany).min(1),
    people: z.array(SeedPerson),
  })
  .loose()
  .superRefine((s, ctx) => {
    const issue = (message: string) => ctx.addIssue({ code: 'custom', message })
    const companyIds = new Set(s.companies.map((c) => c.id))
    if (companyIds.size !== s.companies.length) issue('duplicate company id')
    if (new Set(s.people.map((p) => p.id)).size !== s.people.length) issue('duplicate person id')
    const check = (key: string, where: string) => { if (!s.sources[key]) issue(`${where}: unknown source "${key}"`) }
    for (const c of s.companies) {
      for (const k of c.sources) check(k, c.id)
      for (const f of [c.headcount, c.vc, c.revenue, c.exit]) if (f) check(f.source, c.id)
      for (const e of c.events) check(e.source, c.id)
    }
    for (const p of s.people) {
      for (const r of p.roles) {
        check(r.source, p.id)
        if (!companyIds.has(r.company)) issue(`${p.id}: unknown company "${r.company}"`)
      }
    }
  })
export type SeedFile = z.infer<typeof SeedFile>

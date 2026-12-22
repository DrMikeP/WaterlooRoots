/**
 * Firestore data model (docs/ARCHITECTURE.md §3). One schema per collection; public and
 * private fields live in separate collections because rules work per document.
 */
import { z } from 'zod'

const url = z.url({ protocol: /^https$/ })
const year = z.number().int().min(1900).max(2100)
const id = z.string().regex(/^[a-z0-9][a-z0-9-]{0,99}$/)

export const LinkedInUrl = z.string().regex(/^https:\/\/www\.linkedin\.com\/in\/[^/?#\s]+$/)

export const PersonLinks = z
  .object({
    x: url, bluesky: url, threads: url, facebook: url, instagram: url, github: url,
    youtube: url, blog: url, website: url,
    custom: z.array(z.object({ label: z.string().min(1).max(40), url })).max(10),
  })
  .partial()

/** people/{personId}: public. Holds only fields the person set to Public. */
export const PersonPublic = z.object({
  slug: id,
  name: z.string().min(1).max(120),
  headline: z.string().max(300).optional(),
  location: z.string().max(120).optional(),
  photoUrl: url.optional(),
  bio: z.string().max(2000).optional(),
  linkedinUrl: LinkedInUrl.optional(),
  links: PersonLinks.default({}),
  openTo: z.array(z.enum(['advising', 'investing', 'cofounding', 'being-hired', 'hiring'])).optional(),
  status: z.enum(['founder', 'network', 'unclaimed']),
  hiddenFromPublic: z.boolean().default(false),
  /** Set when the person confirmed their draft through a claim link. */
  claimedAt: z.string().optional(),
  /** A non-LinkedIn public page that names this person (set by an admin). Lets an unclaimed founder be named at launch. */
  publicSource: url.optional(),
  source: z.enum(['linkedin-pdf', 'manual', 'signup']),
  createdBy: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
})
export type PersonPublic = z.infer<typeof PersonPublic>

/** claimInvites/{sha256 of the token}: a personal claim link. Only the hash is stored. */
export const ClaimInvite = z.object({
  personId: id,
  createdBy: z.string(),
  via: z.enum(['admin', 'founder']),
  createdAt: z.string(),
  expiresAt: z.string(),
  claimedAt: z.string().optional(),
  /** The signed-in account linked to this profile through the invite. */
  linkedUid: z.string().optional(),
})
export type ClaimInvite = z.infer<typeof ClaimInvite>

/** people_founders/{personId}: visible to founders only. */
export const PersonFounders = z.object({
  contactEmail: z.email().optional(),
  phone: z.string().max(40).optional(),
  bookingUrl: url.optional(),
  reachMeNote: z.string().max(300).optional(),
  city: z.string().max(120).optional(),
  links: PersonLinks.optional(),
  openTo: PersonPublic.shape.openTo,
})
export type PersonFounders = z.infer<typeof PersonFounders>

/** people_private/{personId}: the person and admins only. */
export const PersonPrivate = z.object({
  email: z.email().optional(),
  notifyPref: z.enum(['all', 'digest', 'none']).default('digest'),
  visibility: z.record(z.string(), z.enum(['public', 'founders', 'me'])).default({}),
  roles: z.array(z.enum(['moderator', 'admin'])).default([]),
})
export type PersonPrivate = z.infer<typeof PersonPrivate>

export const CompanyLinks = z
  .object({
    website: url, linkedin: url, wikipedia: url, crunchbase: url, x: url, github: url, press: url,
    custom: z.array(z.object({ label: z.string().min(1).max(40), url })).max(10),
  })
  .partial()

/** companies/{companyId}: public. */
export const Company = z.object({
  slug: id,
  name: z.string().min(1).max(120),
  formerNames: z.array(z.string()).default([]),
  aliases: z.array(z.string()).default([]),
  tagline: z.string().max(200).optional(),
  about: z.string().max(5000).optional(),
  links: CompanyLinks.default({}),
  foundedYear: year.optional(),
  hqCity: z.string().max(120).optional(),
  /** A logo copied into our own storage (never hotlinked); served at /logo/<slug>. */
  logo: z.object({ contentType: z.enum(['image/png', 'image/jpeg', 'image/webp']), updatedAt: z.string() }).optional(),
  /** Institutions (universities, accelerators) are community connectors, not family-tree nodes. */
  type: z.enum(['company', 'institution']).default('company'),
  /** Admin-set; when unset a company counts as Waterloo-area if someone on the map founded it. */
  isWaterlooArea: z.boolean().optional(),
  endYear: year.optional(),
  /** Peak headcount from a public source (seed data); sizes the logo until real people claim their roles. */
  headcount: z.number().int().positive().optional(),
  sectors: z.array(z.string()).default([]),
  status: z.enum(['active', 'acquired', 'ipo', 'closed']).optional(),
  /** Admin switch: true keeps the company off the public map (it stays in the database). */
  hiddenFromPublic: z.boolean().optional(),
  /** Whether the organization still operates (researched or set by an admin); drives the lifespan bar. Unset or unknown draws a fading bar. */
  lifeStatus: z.enum(['operating', 'acquired', 'closed', 'unknown']).optional(),
  updatedAt: z.string(),
})
export type Company = z.infer<typeof Company>

/** roles/{roleId}: someone founded or worked at a company. */
export const Role = z.object({
  personId: id,
  companyId: id,
  /** founder/employee draw the person into the company bubble; the rest show on cards only. `education` is a school (titles hold the degree). */
  kind: z.enum(['founder', 'employee', 'board', 'advisor', 'investor', 'education']),
  titles: z.array(z.string()).default([]),
  startYear: year.optional(),
  endYear: year.optional(),
  current: z.boolean().default(false),
  confirmed: z.boolean(),
  confirmedBy: z.string().optional(),
  addedBy: z.string(),
})
export type Role = z.infer<typeof Role>

/** hires/{hireId}: hirer brought hiree into a company. Imports create these unconfirmed. */
export const Hire = z.object({
  hirerId: id,
  hireeId: id,
  companyId: id,
  year: year.optional(),
  confirmed: z.boolean(),
  confirmedBy: z.string().optional(),
  addedBy: z.string(),
})
export type Hire = z.infer<typeof Hire>

/**
 * companyEvents/{eventId}: an acquisition, rename or merger. The importer only suggests these;
 * a person confirms each one, and only confirmed events change the public map.
 */
export const CompanyEvent = z.object({
  kind: z.enum(['acquisition', 'rename', 'merger']),
  /** The acquired or renamed company. */
  companyId: id,
  /** The acquirer, when it is on the map. */
  intoCompanyId: id.optional(),
  /** The acquirer's name, when it is not on the map (Intel, Geotab...). */
  intoName: z.string().max(120).optional(),
  newName: z.string().max(120).optional(),
  year: year,
  source: z.enum(['importer-pattern', 'importer-wording', 'public-source', 'manual']),
  evidence: z.string().max(300).optional(),
  confirmed: z.boolean(),
  confirmedBy: z.string().optional(),
})
export type CompanyEvent = z.infer<typeof CompanyEvent>

/** Deterministic ids, so re-importing the same profile updates instead of duplicating. */
export const roleId = (personId: string, companyId: string) => `${personId}--${companyId}`
export const hireId = (hirerId: string, hireeId: string, companyId: string) => `${hirerId}--${hireeId}--${companyId}`
export const eventId = (kind: string, companyId: string, year: number) => `${kind}--${companyId}--${year}`

/** funds/{fundId}: a venture fund, angel network or capital program. Not a company: never part of the family tree. */
export const Fund = z.object({
  slug: id,
  name: z.string().min(1).max(120),
  kind: z.enum(['fund', 'angel-network', 'program']).default('fund'),
  foundedYear: year.optional(),
  city: z.string().max(120).optional(),
  updatedAt: z.string(),
})
export type Fund = z.infer<typeof Fund>

/** investments/{investmentId}: a fund backed a company. No amounts, ever. Only confirmed ones are public. */
export const Investment = z.object({
  fundId: id,
  companyId: id,
  year: year.optional(),
  confirmed: z.boolean(),
  confirmedBy: z.string().optional(),
  addedBy: z.string(),
  /** Public page that states it, when it came in through the research API. Admin only. */
  sourceUrl: z.url().optional(),
})
export type Investment = z.infer<typeof Investment>
/** fundRoles/{fundId--personId}: a person who works or invested at a fund or angel network (partner, angel, advisor...). Public only when confirmed and the person may be named. */
export const FundRole = z.object({
  fundId: id,
  personId: id,
  title: z.string().max(120).optional(),
  startYear: year.optional(),
  endYear: year.optional(),
  current: z.boolean().optional(),
  confirmed: z.boolean(),
  confirmedBy: z.string().optional(),
  addedBy: z.string(),
  sourceUrl: z.url().optional(),
})
export type FundRole = z.infer<typeof FundRole>
export const fundRoleId = (fundId: string, personId: string) => `${fundId}--${personId}`
export const investmentId = (fundId: string, companyId: string) => `${fundId}--${companyId}`

/** enrichments/{companyId}: what the lookup found, waiting for an admin to approve or reject it. Never public. */
export const Enrichment = z.object({
  companyId: id,
  state: z.enum(['pending', 'approved', 'rejected']),
  website: z.string().url().optional(),
  foundedYear: year.optional(),
  logoUrl: z.string().url().optional(),
  sources: z.array(z.string().url()).max(5).default([]),
  confidence: z.enum(['high', 'medium', 'low']).default('low'),
  note: z.string().max(400).optional(),
  createdAt: z.string(),
  decidedBy: z.string().optional(),
  decidedAt: z.string().optional(),
  applied: z.array(z.string()).optional(),
})
export type Enrichment = z.infer<typeof Enrichment>

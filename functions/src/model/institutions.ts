/**
 * Which "companies" are really institutions (community connectors), and which employer names
 * are placeholders. Institutions are never roots or branches in the company family tree;
 * they show as the places people passed through. Admins can override per company
 * (`type` on the company record); this is the starter classifier for imports.
 */
import { normalizeCompanyName } from '../importer/companies.js'

const INSTITUTION_NAMES = [
  'communitech', 'creative destruction lab', 'startx', 'mars investment accelerator fund', 'laurier launchpad',
  'laurier startup fund', 'canadian robotics council', 'innovation hub', 'value ai institute', 'ietf administration', 'ietf', 'etsi',
  'freebsd foundation', 'the freebsd foundation', 'the freebsd project', 'freebsd project',
  'cira the canadian internet registration authority', 'conestoga college',
]
const INSTITUTION_WORDS = /\b(universit(y|ies)|college|polytechnic|school|institute|academy|accelerator|foundation|board of education|museum)\b/i

const PLACEHOLDERS = new Set(['self employed', 'selfemployed', 'at home', 'software', 'freelance', 'independent', 'independent consultant', 'consultant', 'stealth startup'])

/** Waterloo-area employers that have no founder in the data yet (public knowledge, a starter list). */
export const KNOWN_WATERLOO_AREA = [
  'blackberry', 'open text', 'christie digital systems', 'axonify', 'magnet forensics', 'dejero', 'dozr', 'fleetcarma',
  'northern digital', 'ianywhere', 'sybase software', 'rapidmind', 'fongo', 'postrank', 'virtek vision international',
  'otto motors', 'ssimwave', 'avidbots', 'voyis', 'skygauge robotics', 'litens automotive', 'sandvine', 'clearpath robotics',
  'communitech', 'auvik', 'kik interactive', 'desire2learn', 'd2l', 'shopify', 'miovision', 'thalmic labs', 'waterloo maple',
]

const norm = (name: string) => normalizeCompanyName(name).join(' ')

export function isInstitutionName(name: string): boolean {
  const n = norm(name)
  return INSTITUTION_NAMES.some((i) => norm(i) === n) || INSTITUTION_WORDS.test(name)
}
export const isPlaceholderName = (name: string) => PLACEHOLDERS.has(norm(name).replace(/\s+/g, ' ')) || PLACEHOLDERS.has(name.trim().toLowerCase())
export const isKnownWaterlooArea = (name: string) => KNOWN_WATERLOO_AREA.some((k) => norm(k) === norm(name))

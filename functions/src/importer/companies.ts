/**
 * Company-name matching across profiles. People write the same company differently
 * ("PixStream Inc.", "Pixstream", "PixStream Incorporated"; "Auvik Networks Inc." vs "Auvik").
 * We normalize, then merge names where one is a word-prefix of the other and the shared
 * part is distinctive. Every merge is reported so an admin can review it.
 */

const SUFFIXES = new Set(['inc', 'incorporated', 'corp', 'corporation', 'ltd', 'limited', 'llc', 'co', 'company', 'plc', 'gmbh', 'ulc'])
const GENERIC = new Set([
  'the', 'global', 'digital', 'international', 'canada', 'canadian', 'ontario', 'waterloo', 'north', 'american',
  'group', 'systems', 'solutions', 'technologies', 'technology', 'networks', 'labs', 'software', 'media',
  'capital', 'partners', 'ventures', 'university', 'open', 'new', 'first', 'smart', 'data',
])

/** Known renames and alternate names (normalized form -> canonical normalized form). */
const ALIASES: Record<string, string> = {
  'hp': 'hewlett packard',
  'research in motion': 'blackberry',
  'rim': 'blackberry',
  'lsi logic': 'lsi',
  'university of western ontario': 'western university',
  'teledyne flir': 'flir systems',
}

export function normalizeCompanyName(name: string): string[] {
  // "Preseem (By Aterlo Networks)": the product is listed, the company is in the brackets.
  const by = name.match(/\(\s*by\s+([^)]+)\)/i)
  if (by) name = by[1]
  const tokens = name
    .toLowerCase()
    .replace(/\(.*?\)/g, ' ') // "Preseem (By Aterlo Networks)" -> "preseem"
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(' ')
    .filter((t) => t && !SUFFIXES.has(t))
  if (tokens[0] === 'the' && tokens.length > 1) tokens.shift()
  const alias = ALIASES[tokens.join(' ')]
  return alias ? alias.split(' ') : tokens
}

const isPrefix = (a: string[], b: string[]) => a.length <= b.length && a.every((t, i) => b[i] === t)
const distinctive = (tokens: string[]) => tokens.some((t) => t.length >= 4 && !GENERIC.has(t))

export interface CompanyCluster {
  key: string
  /** Display name: the most common spelling, ties broken by the longest. */
  name: string
  variants: string[]
}

export function clusterCompanies(names: string[]): { clusters: CompanyCluster[]; byName: Map<string, string>; merges: string[] } {
  const counts = new Map<string, number>()
  for (const n of names) counts.set(n, (counts.get(n) ?? 0) + 1)
  const distinct = [...counts.keys()]
  // Shorter names first, so "auvik" becomes the root that "auvik networks" joins.
  const sorted = distinct
    .map((n) => ({ n, t: normalizeCompanyName(n) }))
    .filter((e) => e.t.length > 0)
    .sort((a, b) => a.t.length - b.t.length || a.n.localeCompare(b.n))

  const roots: { tokens: string[]; members: string[] }[] = []
  const merges: string[] = []
  for (const e of sorted) {
    const root = roots.find((r) => r.tokens.join(' ') === e.t.join(' ') || (isPrefix(r.tokens, e.t) && distinctive(r.tokens)))
    if (root) {
      if (root.tokens.join(' ') !== e.t.join(' ')) merges.push(`"${e.n}" → same company as "${root.members[0]}"`)
      root.members.push(e.n)
    } else {
      roots.push({ tokens: e.t, members: [e.n] })
    }
  }

  const byName = new Map<string, string>()
  const clusters = roots.map((r) => {
    const key = r.tokens.join('-')
    const name = [...r.members].sort((a, b) => (counts.get(b)! - counts.get(a)!) || b.length - a.length)[0]
    for (const m of r.members) byName.set(m, key)
    return { key, name: cleanDisplayName(name), variants: r.members }
  })
  return { clusters, byName, merges }
}

/** "PixStream Inc." -> "PixStream"; keeps names that are only a suffix-free word as-is. */
function cleanDisplayName(name: string): string {
  const by = name.match(/\(\s*by\s+([^)]+)\)/i)
  if (by) name = by[1]
  return name.replace(/\s*\(.*?\)\s*/g, ' ').replace(/[,\s]+(Inc\.?|Incorporated|Corp\.?|Corporation|Ltd\.?|Limited|LLC)$/i, '').trim()
}

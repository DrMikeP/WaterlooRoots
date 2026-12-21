/**
 * Display criteria: which seeded companies are shown in the ecosystem. A company passes when
 * ANY enabled test passes (or it is pinned), and the reasons are kept so an admin can see why.
 * Everything is in the seed file regardless; this only decides what is loaded and shown.
 */
import type { SeedCompany, SeedFile } from './schema.js'

export interface DisplayCriteria {
  /** Most employees at any time in history. */
  minPeakHeadcount?: number
  /** Raised venture capital. */
  venture?: boolean
  /** Revenue reached at least this many US dollars in some year. */
  minRevenueUsd?: number
  /** Sold for at least this many US dollars. */
  minExitUsd?: number
  /** At least one founder is named in a public source. */
  publicFounder?: boolean
}

export const DEFAULT_CRITERIA: DisplayCriteria = { minPeakHeadcount: 50, venture: true, minRevenueUsd: 1_000_000, minExitUsd: 10_000_000, publicFounder: true }

export function evaluateCompany(c: SeedCompany, seed: SeedFile, k: DisplayCriteria = DEFAULT_CRITERIA): { show: boolean; reasons: string[] } {
  const reasons: string[] = []
  if (c.type === 'institution') reasons.push('support organization')
  if (c.pinned) reasons.push(`pinned: ${c.pinned}`)
  if (k.minPeakHeadcount && c.headcount && c.headcount.peak >= k.minPeakHeadcount) reasons.push(`peak headcount ${c.headcount.peak}`)
  if (k.venture && c.vc?.raised) reasons.push('raised venture capital')
  if (k.minRevenueUsd && c.revenue && c.revenue.usd >= k.minRevenueUsd) reasons.push(`revenue US$${c.revenue.usd.toLocaleString('en-US')} in ${c.revenue.year}`)
  if (k.minExitUsd && c.exit && c.exit.usd >= k.minExitUsd) reasons.push(`sold for US$${c.exit.usd.toLocaleString('en-US')} in ${c.exit.year}`)
  if (k.publicFounder && seed.people.some((p) => p.roles.some((r) => r.company === c.id && r.kind === 'founder'))) reasons.push('publicly named founder')
  return { show: reasons.length > 0, reasons }
}

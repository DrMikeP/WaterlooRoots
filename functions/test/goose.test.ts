import { describe, expect, it } from 'vitest'
import { buildBatch, findGaps, parseFacts } from '../src/seed/goose.js'
import { mergeSeeds, seedToRecords } from '../src/seed/toRecords.js'
import { allBatches } from './fixtures/syntheticSeed.js'

describe('goose seed research', () => {
  it('lists the facts each organization lacks', () => {
    const g = findGaps([
      { id: 'a', name: 'A', type: 'company', status: 'active' },
      { id: 'b', name: 'B', type: 'institution', status: 'active', foundedYear: 1990, hqCity: 'Waterloo' },
    ])
    expect(g).toEqual([{ id: 'a', name: 'A', type: 'company', status: 'active', gaps: ['foundedYear', 'hqCity', 'headcount', 'vc'] }])
  })
  it('keeps only requested, plausible, sourced facts and never LinkedIn', () => {
    const text = 'Here: {"foundedYear": 1999, "hqCity":"Kitchener", "peakHeadcount": 250, "endYear": 3000, "vcRaised": true, "sources":[{"label":"Wiki","url":"https://en.wikipedia.org/wiki/X"},{"label":"LI","url":"https://www.linkedin.com/company/x"},{"label":"http","url":"http://x.com"}]}'
    const f = parseFacts(text, ['foundedYear', 'headcount'], 2026)
    expect(f).toEqual({ foundedYear: 1999, headcount: { peak: 250 }, sources: [{ label: 'Wiki', url: 'https://en.wikipedia.org/wiki/X' }] })
    expect(parseFacts('{"foundedYear": 1999, "sources": []}', ['foundedYear']).foundedYear).toBeUndefined()
    expect(parseFacts('nonsense', ['foundedYear']).sources).toEqual([])
  })
  it('writes a batch the seed loader accepts', () => {
    const base = allBatches()
    const merged = mergeSeeds(base) as { companies: { id: string; foundedYear?: number }[] }
    const target = merged.companies.find((c) => !c.foundedYear)! // the company with no founding year yet
    const batch = buildBatch([{ id: target.id, facts: { foundedYear: 2001, hqCity: 'Waterloo', sources: [{ label: 'Wiki', url: 'https://en.wikipedia.org/wiki/X' }] } }], 1, '2026-12-21')
    expect(batch.sources['goose-1'].url).toBe('https://en.wikipedia.org/wiki/X')
    const { records } = seedToRecords([...base, batch], { all: true })
    expect(records.companies.get(target.id)?.foundedYear).toBe(2001)
  })
})

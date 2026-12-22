/**
 * Made-up seed batches in the seed-file format, for tests. The real Waterloo data lives in the database,
 * not in this repository. Names here are invented.
 */
const sources = { s1: { label: 'Example Source', url: 'https://example.com/a' } }
const base = (version: number) => ({ version, retrievedAt: '2026-12-21', sources })
const co = (id: string, extra: object = {}) => ({ id, name: id.replace(/-/g, ' '), status: 'active', events: [], sectors: [], formerNames: [], sources: ['s1'], ...extra })
const founder = (id: string, company: string) => ({ id, name: id.replace(/-/g, ' '), roles: [{ company, kind: 'founder', titles: ['Co-founder'], start: 2000, source: 's1' }] })
const filler = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => co(`filler-${from + i}`, { foundedYear: 1990 + ((from + i) % 30), hqCity: 'Waterloo', headcount: { peak: 100, source: 's1' } }))

/** Batch 1: a big company that was renamed, a pinned one, a tiny one that meets no criterion, and a closed one. */
export const batch1 = () => ({
  ...base(1),
  companies: [
    co('bigco', { foundedYear: 1984, status: 'ipo', headcount: { peak: 20000, source: 's1' }, vc: { raised: true, source: 's1' }, events: [{ kind: 'rename', newName: 'BigCo', year: 2013, source: 's1' }] }),
    co('robo-one', { foundedYear: 2012, pinned: 'asked for by name' }),
    co('tiny-shop', { foundedYear: 2015 }),
    co('closedco', { foundedYear: 1995, endYear: 2009, status: 'closed', headcount: { peak: 120, source: 's1' } }),
    ...filler(1, 8),
  ],
  people: [founder('ada-founder', 'bigco'), founder('bo-founder', 'closedco')],
})

/** Batch 2: a support organization, a company with no founding year yet, and an employee of a batch-1 company. */
export const batch2 = () => ({
  ...base(2),
  companies: [
    co('hub', { type: 'institution', foundedYear: 1997 }),
    co('undated-co', { headcount: { peak: 80, source: 's1' } }),
    ...filler(9, 20),
  ],
  people: [{ id: 'cy-employee', name: 'cy employee', roles: [{ company: 'bigco', kind: 'employee', titles: ['Engineer'], start: 1999, end: 2004, source: 's1' }] }],
})

/** Batch 3: sold for a large sum (a display criterion), plus a sale too small to qualify. */
export const batch3 = () => ({
  ...base(3),
  companies: [
    co('bought-co', { foundedYear: 1999, status: 'acquired', exit: { usd: 50_000_000, year: 2005, source: 's1' }, events: [{ kind: 'acquisition', intoName: 'BigCo', year: 2005, source: 's1' }] }),
    co('small-sale', { foundedYear: 2001, status: 'acquired', exit: { usd: 2_000_000, year: 2006, source: 's1' } }),
    ...filler(21, 40),
  ],
  people: [],
})

export const allBatches = () => [batch1(), batch2(), batch3()]

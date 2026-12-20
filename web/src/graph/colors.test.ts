import { describe, expect, it } from 'vitest'
import { assignColors, companiesWorked, foundedCompanies, PALETTE } from './colors'
import type { GraphMembership } from './types'

const m = (personId: string, companyId: string, kind: 'founder' | 'employee', startYear?: number): GraphMembership => ({
  personId, companyId, kind, titles: [], startYear, current: false,
})

describe('assignColors', () => {
  it('gives every founded company a colour, even if it has no bubble', () => {
    const mems = [m('a', 'c1', 'founder'), m('b', 'c2', 'founder'), m('c', 'c3', 'employee')]
    const colors = assignColors({ memberships: mems }, [])
    expect([...colors.keys()].sort()).toEqual(['c1', 'c2'])
  })

  it('never gives two companies that share a person the same colour', () => {
    // One serial founder with 8 companies, plus a web of employees tying companies together.
    const mems: GraphMembership[] = []
    for (let i = 0; i < 8; i++) mems.push(m('serial', `c${i}`, 'founder', 2000 + i))
    for (let i = 0; i < 8; i++) mems.push(m(`p${i}`, `c${i}`, 'employee'), m(`p${i}`, `c${(i + 3) % 8}`, 'employee'))
    const colors = assignColors({ memberships: mems }, ['c0', 'c1', 'c2', 'c3'])
    const peopleOf = new Map<string, Set<string>>()
    for (const x of mems) peopleOf.set(x.companyId, (peopleOf.get(x.companyId) ?? new Set()).add(x.personId))
    const ids = [...colors.keys()]
    expect(ids).toHaveLength(8)
    for (const a of ids)
      for (const b of ids)
        if (a < b && [...peopleOf.get(a)!].some((p) => peopleOf.get(b)!.has(p))) expect(colors.get(a), `${a} vs ${b}`).not.toBe(colors.get(b))
    for (const c of colors.values()) expect(PALETTE).toContain(c)
  })

  it('has no repeated colours within the palette', () => {
    expect(new Set(PALETTE).size).toBe(PALETTE.length)
  })
})

describe('foundedCompanies', () => {
  it('returns one arc per founded company, oldest first, ignoring employee roles and other people', () => {
    const mems = [m('a', 'late', 'founder', 2015), m('a', 'early', 'founder', 2005), m('a', 'job', 'employee', 2010), m('b', 'other', 'founder', 2001)]
    expect(foundedCompanies(mems, 'a').map((x) => x.companyId)).toEqual(['early', 'late'])
  })
})

describe('companiesWorked', () => {
  it('lists every company, current and most recent first, flagging the founded ones', () => {
    const mems = [
      { ...m('a', 'old', 'employee', 2001), current: false },
      { ...m('a', 'mine', 'founder', 2010), current: false },
      { ...m('a', 'now', 'employee', 2018), current: true },
      m('b', 'other', 'founder', 2005),
    ]
    expect(companiesWorked(mems, 'a')).toEqual([
      { companyId: 'now', founded: false },
      { companyId: 'mine', founded: true },
      { companyId: 'old', founded: false },
    ])
  })
  it('gives someone with no roles an empty list', () => {
    expect(companiesWorked([], 'a')).toEqual([])
  })
})

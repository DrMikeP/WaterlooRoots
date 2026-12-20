import { describe, expect, it } from 'vitest'
import { buildSubmission, type Draft } from './claim'

const draft: Draft = {
  name: 'Ada Example', headline: 'Builder', location: '', expiresAt: '2027-01-01',
  companies: [],
  roles: [
    { id: 'a--m', companyId: 'm', companyName: 'Maple', kind: 'employee', titles: ['Engineer'], startYear: 2010, endYear: 2014, current: false, confirmed: true },
    { id: 'a--o', companyId: 'o', companyName: 'Oak', kind: 'employee', titles: [], startYear: 2015, current: true, confirmed: true },
  ],
}
const same = { 'a--m': { title: 'Engineer', startYear: '2010', endYear: '2014', current: false }, 'a--o': { title: '', startYear: '2015', endYear: '', current: true } }

describe('buildSubmission', () => {
  it('sends nothing when nothing changed', () => {
    expect(buildSubmission(draft, { headline: 'Builder', location: '', removed: new Set(), edits: same, add: [] })).toEqual({ removeRoleIds: [], edits: {}, add: [] })
  })
  it('sends only real changes, removals and new jobs', () => {
    const sub = buildSubmission(draft, {
      headline: 'Maker', location: 'Waterloo', removed: new Set(['a--o']),
      edits: { ...same, 'a--m': { title: 'Lead Engineer', startYear: '2010', endYear: '2015', current: false }, 'a--o': { title: 'ignored', startYear: '2000', endYear: '', current: true } },
      add: [{ company: 'Birch Labs', title: '', kind: 'founder', current: true }, { company: '  ', title: '', kind: 'employee', current: false }],
    })
    expect(sub).toEqual({
      headline: 'Maker', location: 'Waterloo', removeRoleIds: ['a--o'],
      edits: { 'a--m': { titles: ['Lead Engineer'], endYear: 2015 } },
      add: [{ company: 'Birch Labs', title: '', kind: 'founder', current: true }],
    })
  })
})

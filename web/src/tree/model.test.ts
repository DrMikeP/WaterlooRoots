import { describe, expect, it } from 'vitest'
import sample from '../../public/sample-graph.json'
import type { GraphData } from '../graph/types'
import { narrate, TreeModel } from './model'

// The made-up sample snapshot (every person and company in it is fictional).
const data = sample as unknown as GraphData
const t = new TreeModel(data, 2026)

describe('TreeModel', () => {
  it('leaves institutions and outside employers out of the family tree', () => {
    expect(t.local).not.toContain('lakeshore-university')
    expect(t.local).not.toContain('globex')
    expect(t.isInstitution('lakeshore-university')).toBe(true)
  })

  it('finds roots and branches, and puts outside employers in a separate list', () => {
    expect(t.roots('kestrel-robotics').map((l) => l.from)).toContain('photon-labs')
    expect(t.branches('photon-labs').map((l) => l.to).sort()).toEqual(expect.arrayContaining(['kestrel-robotics', 'maple-drones']))
    expect(t.outsideRoots('kestrel-robotics').map((l) => l.from)).toContain('globex')
    expect(t.roots('kestrel-robotics').map((l) => l.from)).not.toContain('globex')
  })

  it('labels siblings, cousins and family from the primary parent line', () => {
    expect(t.kinship('kestrel-robotics', 'maple-drones')).toMatchObject({ kind: 'sibling' })
    expect(t.kinship('kestrel-robotics', 'photon-labs')).toMatchObject({ kind: 'family', text: 'its parent' })
    expect(t.kinship('photon-labs', 'kestrel-robotics')).toMatchObject({ kind: 'family', text: 'grew out of it' })
    // tamarack (child of kestrel) and maple drones: tamarack's grandparent photon is maple's parent
    const k = t.kinship('tamarack-ai', 'maple-drones')!
    expect(k.kind).toBe('cousin')
    expect(k.text).toContain('through Photon Labs')
    expect(t.kinship('tamarack-ai', 'cobalt-health')).toMatchObject({ kind: 'cousin' })
    expect(t.kinship('larkspur-software', 'cobalt-health')).toMatchObject({ kind: 'family' })
  })

  it('gives the exact degree in the hover text', () => {
    expect(t.kinship('juniper-design', 'maple-drones')!.text).toBe('sibling of an ancestor through Photon Labs')
    expect(t.kinship('quill-payments', 'kestrel-robotics')!.text).toMatch(/cousin.*through Brightwave Systems/)
  })

  it('relations only include companies active at the same time, and sort family first', () => {
    const rel = t.relations('kestrel-robotics')
    expect(rel[0].kind).toBe('family')
    const sp = t.span('kestrel-robotics')!
    for (const r of rel) {
      const s = t.span(r.id)!
      expect(s.from <= t.end(sp) && sp.from <= t.end(s)).toBe(true)
    }
    expect(rel.map((r) => r.id)).not.toContain('kestrel-robotics')
  })

  it('opens a person on their most recent founder role', () => {
    expect(t.homeCompany('priya-venkataraman')).toBe('kestrel-robotics')
    expect(t.homeCompany('ingrid-halvorsen')).toBe('brightwave-systems')
  })

  it('searches people and companies, prefix matches first', () => {
    expect(t.search('kes')[0]).toMatchObject({ type: 'company', id: 'kestrel-robotics' })
    expect(t.search('priya')[0]).toMatchObject({ type: 'person' })
    expect(t.search('')).toEqual([])
  })

  it('narrates a company in one sentence', () => {
    const s = narrate(t, 'kestrel-robotics')
    expect(s).toMatch(/^Kestrel Robotics was founded in 2009 by .*Priya Venkataraman/)
    expect(s).toContain('who came from')
    expect(s).toContain('went on to found Tamarack AI')
  })

  it('lists the companies an institution connects', () => {
    const c = t.connectedCompanies('lakeshore-university')
    expect(c.length).toBeGreaterThan(3)
    expect(c[0].people.length).toBeGreaterThanOrEqual(c[c.length - 1].people.length)
  })
})

describe('activeIn', () => {
  it('lists companies active in a year, including still-active ones', () => {
    const ids = t.activeIn(2010)
    expect(ids).toContain('kestrel-robotics')
    expect(ids).not.toContain('quill-payments') // founded 2016
    expect(t.activeIn(2024)).toContain('quill-payments')
  })
})

describe('short links and cards', () => {
  it('resolves companies, institutions and people from one namespace', () => {
    expect(t.resolve('kestrel-robotics')).toEqual({ type: 'company', id: 'kestrel-robotics' })
    expect(t.resolve('Lakeshore-University')).toEqual({ type: 'institution', id: 'lakeshore-university' })
    expect(t.resolve('priya-venkataraman')).toEqual({ type: 'person', id: 'priya-venkataraman' })
    expect(t.resolve('globex')).toBeUndefined() // an outside employer has no page
    expect(t.resolve('nobody-here')).toBeUndefined()
  })

  it("builds a person's career newest first, with co-founders and schools", () => {
    const c = t.career('priya-venkataraman')
    expect(c[0]).toMatchObject({ companyId: 'kestrel-robotics', kind: 'founded', to: 'now' })
    expect(c[0].cofounders.map((p) => p.name)).toEqual(['Callum Reid'])
    expect(c.some((x) => x.kind === 'studied' && x.companyId === 'lakeshore-university')).toBe(true)
  })
})

describe('acquisitions', () => {
  it('shows an exit and the acquirer, and one continuous tenure for people who stayed', () => {
    expect(t.hasExit('photon-labs')).toBe(true)
    expect(t.exitText('photon-labs')).toBe('acquired by Globex (2014)')
    expect(t.acquiredBy('globex')).toEqual([{ companyId: 'photon-labs', year: 2014 }])
    const stay = t.career('linnea-berg').find((c) => c.companyId === 'photon-labs')!
    expect(stay).toMatchObject({ from: 2008, to: 2018, afterAcquisition: 'globex' })
    expect(t.career('linnea-berg').some((c) => c.companyId === 'globex')).toBe(false)
  })
  it('keeps the acquired company active as long as its people stayed, and leaves the acquirer out of the tree', () => {
    expect(t.span('photon-labs')!.to).toBe(2018)
    expect(t.isLocal('globex')).toBe(false)
    expect(t.roots('quill-payments').map((l) => l.from)).not.toContain('globex')
  })
})

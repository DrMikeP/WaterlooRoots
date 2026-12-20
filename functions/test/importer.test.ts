import { describe, expect, it } from 'vitest'
import { buildGraph } from '../src/importer/buildGraph.js'
import { classifyTitle, parseLinkedInProfile, type TextItem } from '../src/importer/linkedinPdf.js'
import { clusterCompanies } from '../src/importer/companies.js'

// Synthetic profile in LinkedIn "Save to PDF" layout (fictional people and companies).
function profile(name: string, url: string, jobs: [company: string, title: string, dates: string][]): TextItem[] {
  let y = 700
  const R = (size: number, str: string, page = 1): TextItem => ({ page, x: 224, y: (y -= 16), size, str })
  const items: TextItem[] = [
    { page: 1, x: 22, y: 738, size: 13, str: 'Contact' },
    { page: 1, x: 22, y: 706, size: 11, str: 'www.linkedin.com/in/' },
    { page: 1, x: 22, y: 692, size: 11, str: url },
    { page: 1, x: 99, y: 692, size: 11, str: '(LinkedIn)' },
    { page: 1, x: 224, y: 726, size: 26, str: name },
  ]
  items.push(R(12, 'Builder of things'), R(12, 'Waterloo, Ontario, Canada'), R(15.8, 'Experience'))
  let last = ''
  for (const [company, title, dates] of jobs) {
    if (company !== last) items.push(R(12, company))
    last = company
    items.push(R(11.5, title), R(10.5, dates), R(10.5, 'Waterloo, Ontario'))
  }
  items.push({ page: 1, x: 384, y: 14, size: 9, str: 'Page 1 of 1' }, R(15.8, 'Education'))
  return items
}

describe('parseLinkedInProfile', () => {
  it('reads name, URL, and roles with dates', () => {
    const p = parseLinkedInProfile(
      profile('Ada Example', 'ada-example', [
        ['Maple Robotics Inc.', 'Co-Founder & CEO', 'January 2010 - Present (16 years)'],
        ['Acme Video Corp', 'Software Engineer', '2005 - 2009 (4 years)'],
      ]),
    )
    expect(p.name).toBe('Ada Example')
    expect(p.linkedinUrl).toBe('https://www.linkedin.com/in/ada-example')
    expect(p.location).toBe('Waterloo, Ontario, Canada')
    expect(p.roles).toHaveLength(2)
    expect(p.roles[0]).toMatchObject({ company: 'Maple Robotics Inc.', kind: 'founder', current: true, start: { year: 2010, month: 1 } })
    expect(p.roles[1]).toMatchObject({ kind: 'employee', start: { year: 2005 }, end: { year: 2009 }, location: 'Waterloo, Ontario' })
  })

  it('rejects files that are not LinkedIn profiles', () => {
    expect(() => parseLinkedInProfile([{ page: 1, x: 224, y: 700, size: 12, str: 'hello' }])).toThrow()
  })
})

describe('classifyTitle', () => {
  it.each([
    ['Cofounder', 'founder'],
    ['CEO, Founder', 'founder'],
    ['Member Board of Directors', 'board'],
    ['Board Observer', 'board'],
    ['Strategic Advisor', 'advisor'],
    ['VP Engineering', 'employee'],
  ])('%s -> %s', (title, kind) => expect(classifyTitle(title)).toBe(kind))
})

describe('clusterCompanies', () => {
  it('merges spelling variants and keeps distinct companies apart', () => {
    const { byName } = clusterCompanies(['Acme Video Corp', 'ACME Video', 'Acme Video Incorporated', 'Maple Robotics', 'Maple Leaf Foods', 'HP', 'Hewlett-Packard'])
    expect(byName.get('ACME Video')).toBe(byName.get('Acme Video Corp'))
    expect(byName.get('Acme Video Incorporated')).toBe(byName.get('Acme Video Corp'))
    expect(byName.get('Maple Robotics')).not.toBe(byName.get('Maple Leaf Foods'))
    expect(byName.get('HP')).toBe(byName.get('Hewlett-Packard'))
  })
})

describe('buildGraph', () => {
  it('links co-founders, suggests hires, and finds spin-outs', () => {
    const a = parseLinkedInProfile(profile('Ada Example', 'ada', [['Acme Video', 'Founder', '2000 - 2008 (8 years)']]))
    const b = parseLinkedInProfile(profile('Bo Sample', 'bo', [['Acme Video Inc.', 'Co-founder', '2000 - 2004 (4 years)']]))
    const c = parseLinkedInProfile(
      profile('Cy Test', 'cy', [
        ['Maple Robotics', 'Co-Founder', '2009 - Present (17 years)'],
        ['Acme Video', 'Engineer', '2003 - 2008 (5 years)'],
      ]),
    )
    const { graph } = buildGraph([a, b, c])
    const kinds = graph.links.map((l) => `${l.kind}:${l.source}>${l.target}`)
    expect(kinds).toContain('cofounder:ada>bo')
    expect(kinds).toContain('possible-hire:ada>cy')
    expect(graph.spinouts).toEqual([{ from: 'acme-video', to: 'maple-robotics', via: ['cy'] }])
    expect(graph.people.find((p) => p.id === 'ada')!.stats.rootsOf).toBe(1)
  })

  it('applies founder confirmations for titles that do not say founder', () => {
    const a = parseLinkedInProfile(profile('Ada Example', 'ada', [['Maple Robotics Inc.', 'Cofounder', '2009 - Present (17 years)']]))
    const d = parseLinkedInProfile(profile('Di Demo', 'di', [['Maple Robotics', 'President & CEO', '2009 - 2015 (6 years)']]))
    const before = buildGraph([a, d]).graph.links.map((l) => l.kind)
    expect(before).toEqual(['possible-cofounder'])
    const { graph, report } = buildGraph([a, d], { confirmedFounders: [{ person: 'Di Demo', company: 'Maple Robotics' }] })
    expect(graph.links).toEqual([{ source: 'ada', target: 'di', kind: 'cofounder', companyId: 'maple-robotics', confirmed: true }])
    expect(graph.people.find((p) => p.id === 'di')!.stats.companiesFounded).toBe(1)
    expect(report).toContain('Founder confirmed: Di Demo @ Maple Robotics')
  })
})

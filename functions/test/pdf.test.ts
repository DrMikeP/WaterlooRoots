import { describe, expect, it } from 'vitest'
import { buildGraph } from '../src/importer/buildGraph.js'
import { extractPdfText } from '../src/importer/extractPdfText.js'
import { parseLinkedInProfile } from '../src/importer/linkedinPdf.js'
import { profile, toPdf } from './fixtures.js'

// Everything here uses made-up people and companies. Never add real profile PDFs to the repo.
const parsePdf = async (items: Parameters<typeof toPdf>[0]) => parseLinkedInProfile(await extractPdfText(await toPdf(items)))

describe('LinkedIn PDF parsing (end to end through a real PDF)', () => {
  it('extracts text with positions and font sizes', async () => {
    const items = await extractPdfText(await toPdf(profile('Ada Example', 'ada-example', [['Maple Robotics Inc.', 'Co-Founder', '2010 - Present (16 years)']])))
    const name = items.find((i) => i.str === 'Ada Example')
    expect(name).toBeDefined()
    expect(name!.size).toBeCloseTo(26, 0)
    expect(name!.page).toBe(1)
  })

  it('parses name, URL, location and roles from a generated PDF', async () => {
    const p = await parsePdf(
      profile('Ada Example', 'ada-example', [
        ['Maple Robotics Inc.', 'Co-Founder & CEO', 'January 2010 - Present (16 years)'],
        ['Acme Video Corp', 'Software Engineer', '2005 - 2009 (4 years)'],
      ]),
    )
    expect(p.name).toBe('Ada Example')
    expect(p.linkedinUrl).toBe('https://www.linkedin.com/in/ada-example')
    expect(p.roles.map((r) => [r.company, r.kind])).toEqual([
      ['Maple Robotics Inc.', 'founder'],
      ['Acme Video Corp', 'employee'],
    ])
    expect(p.roles[0]).toMatchObject({ current: true, start: { year: 2010, month: 1 } })
  })

  it('groups several titles under one company', async () => {
    const p = await parsePdf(
      profile('Bo Sample', 'bo-sample', [
        ['Acme Video Corp', 'Director of Engineering', '2012 - 2015 (3 years)'],
        ['Acme Video Corp', 'Software Engineer', '2008 - 2012 (4 years)'],
      ]),
    )
    expect(p.roles).toHaveLength(2)
    expect(new Set(p.roles.map((r) => r.company))).toEqual(new Set(['Acme Video Corp']))
  })

  it('rejects a PDF that is not a LinkedIn profile', async () => {
    await expect(parsePdf([{ page: 1, x: 50, y: 700, size: 12, str: 'Quarterly invoice' }])).rejects.toThrow()
  })

  it('feeds the graph builder: shared founders become co-founders, nobody real is involved', async () => {
    const ada = await parsePdf(profile('Ada Example', 'ada-example', [['Maple Robotics Inc.', 'Co-Founder & CEO', '2010 - Present (16 years)']]))
    const bo = await parsePdf(profile('Bo Sample', 'bo-sample', [['Maple Robotics', 'Co-Founder & CTO', '2010 - 2018 (8 years)']]))
    const { graph } = buildGraph([ada, bo])
    expect(graph.people.map((p) => p.id).sort()).toEqual(['ada-example', 'bo-sample'])
    expect(graph.links.filter((l) => l.kind === 'cofounder')).toHaveLength(1)
  })
})

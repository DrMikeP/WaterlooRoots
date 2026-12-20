import { readFileSync } from 'node:fs'
import { describe as suite, expect, it } from 'vitest'
import { cardPng, cardSvg, wrap } from '../src/share/card.js'
import { describe, siteCard } from '../src/share/describe.js'

const sample = JSON.parse(readFileSync(new URL('../../web/public/sample-graph.json', import.meta.url), 'utf8'))

suite('share cards', () => {
  it('describes a company from the public snapshot', () => {
    const c = describe(sample, 'photon-labs')
    expect(c.kind).toBe('company')
    expect(c.title).toBe('Photon Labs')
    expect(c.subtitle).toMatch(/Acquired by Globex in 2014/)
  })
  it('describes a person, and falls back to the site card for unknown or hostile slugs', () => {
    expect(describe(sample, sample.people[0].id).kind).toBe('person')
    expect(describe(sample, 'nobody-here').kind).toBe('site')
    expect(describe(sample, '<script>').kind).toBe('site')
  })
  it('escapes markup in names', () => {
    expect(cardSvg({ ...siteCard(), title: 'A <b>&</b>' })).not.toContain('<b>')
  })
  it('wraps and truncates long text', () => {
    expect(wrap('one two three four five six', 9, 2)).toHaveLength(2)
  })
  it('renders a 1200x630 PNG', () => {
    const png = cardPng(describe(sample, 'photon-labs'))
    expect(png.subarray(1, 4).toString()).toBe('PNG')
    expect(png.readUInt32BE(16)).toBe(1200)
    expect(png.readUInt32BE(20)).toBe(630)
  })
})

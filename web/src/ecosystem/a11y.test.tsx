import { renderToStaticMarkup } from 'react-dom/server'
import { createElement } from 'react'
import { beforeAll, describe, expect, it } from 'vitest'
import sample from '../../public/sample-graph.json'
import type { GraphData } from '../graph/types'
import { TreeModel } from '../tree/model'
import Ecosystem from './Ecosystem'
import { buildEcosystem } from './layout'

const data = sample as unknown as GraphData

/** Server-side render of the page, so these checks need no browser. */
function html(width: number) {
  Object.assign(globalThis, { window: { innerWidth: width, matchMedia: () => ({ matches: false }), addEventListener() {}, removeEventListener() {} } })
  return renderToStaticMarkup(createElement(Ecosystem, { t: new TreeModel(data, 2026), data, onOpenTree: () => {} }))
}

describe('ecosystem accessibility', () => {
  let desktop = ''
  let phone = ''
  beforeAll(() => {
    desktop = html(1280)
    phone = html(390)
  })

  it('has a labelled landmark and hides the decorative threads from screen readers', () => {
    for (const out of [desktop, phone]) {
      expect(out).toContain('<section class="eco" aria-label="The Waterloo ecosystem">')
      expect(out).toMatch(/<svg class="eco-threads"[^>]*aria-hidden="true"/)
    }
  })

  it('makes every organization a real button with a name', () => {
    for (const out of [desktop, phone]) {
      const logos = [...out.matchAll(/<button type="button" class="logo [^"]*"[^>]*>/g)].map((m) => m[0])
      expect(logos.length).toBe(buildEcosystem(data, { education: true }).items.length)
      for (const l of logos) expect(l).toMatch(/aria-label="[^"]+"/)
    }
  })

  it('tabs through capital, then companies, then community, oldest first', () => {
    const items = buildEcosystem(data, { education: true, thisYear: 2026 }).items
    const rank = { capital: 0, company: 1, support: 2 }
    for (let i = 1; i < items.length; i++) {
      const a = items[i - 1], b = items[i]
      expect(rank[a.layer] <= rank[b.layer], `${a.name} before ${b.name}`).toBe(true)
      if (a.layer === b.layer) expect(a.year).toBeLessThanOrEqual(b.year)
    }
    const labels = [...desktop.matchAll(/<button type="button" class="logo [^"]*"[^>]*aria-label="([^"]+)"/g)].map((m) => m[1].replace(/, \d{4}$/, ''))
    expect(labels).toEqual(items.map((i) => i.name))
  })

  it('keeps the text list reachable with a button, and has a Fit control and no hidden-company counts', () => {
    for (const out of [desktop, phone]) {
      expect(out).toContain('List view')
      expect(out).toContain('>Fit<')
      expect(out).not.toContain('eco-more')
      expect(out).not.toMatch(/\d+ of \d+ companies/)
    }
  })
})

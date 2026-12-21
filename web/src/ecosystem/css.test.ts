import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const css = readFileSync(new URL('./ecosystem.css', import.meta.url), 'utf8')
const rule = (sel: string) => css.split('\n').find((l) => l.startsWith(`${sel} {`))

describe('thread styling', () => {
  it('lays the threads layer over the tinted bands, with a selector that can match', () => {
    expect(rule('.eco-threads')).toMatch(/position: absolute/)
    // A doubled `html[data-theme] html[data-theme]` prefix can never match anything.
    expect(css).not.toMatch(/html\[data-theme='dark'\]\s+html\[data-theme='dark'\]/)
  })
  it('draws threads visibly on the bands, in both themes', () => {
    for (const sel of ['.thread', "html[data-theme='dark'] .thread"]) expect(Number(rule(sel)?.match(/stroke-opacity: ([\d.]+)/)?.[1])).toBeGreaterThanOrEqual(0.4)
  })
})

import { describe, expect, it } from 'vitest'

// Vitest blanks imported stylesheets, so read the file itself (the web build has no Node typings, hence the computed name).
const fs = (await import(/* @vite-ignore */ ['node', 'fs'].join(':'))) as { readFileSync(url: URL, encoding: 'utf8'): string }
const css = fs.readFileSync(new URL('./ecosystem.css', import.meta.url), 'utf8')

/** The declarations of the first rule whose selector is exactly `sel`. */
function rule(sel: string): string | undefined {
  const flat = css.replace(/\/\*[\s\S]*?\*\//g, '')
  let from = 0
  for (;;) {
    const at = flat.indexOf(sel, from)
    if (at < 0) return undefined
    const before = flat.slice(0, at).trimEnd()
    const start = before.length === 0 || before.endsWith('}') || before.endsWith('{')
    const open = flat.slice(at + sel.length).trimStart().startsWith('{')
    if (start && open) return flat.slice(flat.indexOf('{', at) + 1, flat.indexOf('}', at))
    from = at + sel.length
  }
}

describe('thread styling', () => {
  it('lays the threads layer over the tinted bands, with a selector that can match', () => {
    expect(rule('.eco-threads')).toMatch(/position:\s*absolute/)
    // A doubled `html[data-theme] html[data-theme]` prefix can never match anything.
    expect(css).not.toMatch(/html\[data-theme='dark'\]\s+html\[data-theme='dark'\]/)
  })
  it('draws threads visibly on the bands, in both themes', () => {
    for (const sel of ['.thread', "html[data-theme='dark'] .thread"]) expect(Number(rule(sel)?.match(/stroke-opacity:\s*([\d.]+)/)?.[1])).toBeGreaterThanOrEqual(0.4)
  })
})

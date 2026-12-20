import { readFileSync } from 'node:fs'
import { Resvg } from '@resvg/resvg-js'
import type { Card } from './describe.js'

const FONT_DIR = new URL('../../assets/fonts/', import.meta.url)
const fonts = ['Inter-Regular.otf', 'Inter-Bold.otf', 'Inter-ExtraBold.otf'].map((f) => new URL(f, FONT_DIR).pathname)

export const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** Greedy word wrap by approximate glyph width. */
export function wrap(text: string, maxChars: number, maxLines: number): string[] {
  const lines: string[] = []
  let cur = ''
  for (const w of text.split(/\s+/).filter(Boolean)) {
    if (cur && (cur + ' ' + w).length > maxChars) {
      lines.push(cur)
      cur = w
    } else cur = cur ? `${cur} ${w}` : w
  }
  if (cur) lines.push(cur)
  if (lines.length > maxLines) {
    const kept = lines.slice(0, maxLines)
    kept[maxLines - 1] = kept[maxLines - 1].replace(/[\s.,;·]*$/, '') + '…'
    return kept
  }
  return lines
}

const INK = '#1f2a1c'
const SOFT = '#5b6b55'
const GREEN = '#2f6b3a'
const BG = '#f6f1e4'

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s)

/** The 1200x630 share card: a small family tree drawn around the company or person. */
export function cardSvg(c: Card): string {
  const tree = c.kind !== 'site' && (c.roots.length > 0 || c.branches.length > 0)
  const titleSize = tree ? (c.title.length > 14 ? 60 : 76) : c.title.length > 22 ? 72 : 92
  const title = wrap(c.title, tree ? (c.title.length > 14 ? 17 : 12) : c.title.length > 22 ? 20 : 15, 2)
  const sub = wrap(c.subtitle, tree ? 34 : 46, 3)
  const titleY = tree ? 160 : 190
  const subY = titleY + (title.length - 1) * titleSize * 1.05 + (tree ? 62 : 78)
  const subSize = tree ? 28 : 32
  const out: string[] = []
  out.push(`<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">`)
  out.push(`<rect width="1200" height="630" fill="${BG}"/>`)
  if (tree) {
    // The company (or person) sits in the middle; branches grow upward, roots hang below.
    const cx = 915
    const cy = 315
    out.push(`<circle cx="${cx}" cy="${cy}" r="32" fill="${GREEN}"/>`)
    const fan = (names: string[], y: number, up: boolean, caption: string) => {
      const gap = names.length < 3 ? 200 : 160
      names.forEach((n, i) => {
        const x = cx + (i - (names.length - 1) / 2) * gap
        out.push(`<path d="M ${cx} ${cy} C ${cx} ${(cy + y) / 2}, ${x} ${(cy + y) / 2}, ${x} ${y}" stroke="${GREEN}" stroke-width="4" fill="none" opacity="0.55"/>`)
        out.push(`<circle cx="${x}" cy="${y}" r="14" fill="${BG}" stroke="${GREEN}" stroke-width="5"/>`)
        out.push(`<text x="${x}" y="${up ? y - 28 : y + 42}" font-family="Inter" font-size="21" font-weight="700" fill="${INK}" text-anchor="middle">${esc(clip(n, names.length < 3 ? 15 : 12))}</text>`)
      })
      if (names.length) out.push(`<text x="${cx}" y="${up ? 66 : 556}" font-family="Inter" font-size="17" font-weight="700" letter-spacing="3" fill="${SOFT}" text-anchor="middle">${caption}</text>`)
    }
    fan(c.branches, 150, true, c.kind === 'person' ? 'FOUNDED' : 'SEEDED')
    fan(c.roots, 480, false, c.kind === 'person' ? 'WORKED AT' : 'GREW OUT OF')
  } else {
    // The site card: a stylised tree.
    out.push(`<g stroke="${GREEN}" stroke-width="5" fill="none" opacity="0.6"><path d="M900 520 V330 M900 400 L820 330 M900 360 L985 290 M900 330 V230 M820 330 L780 270 M985 290 L1030 230"/></g>`)
    for (const [x, y] of [[900, 230], [780, 270], [1030, 230], [820, 330], [985, 290], [900, 330]]) out.push(`<circle cx="${x}" cy="${y}" r="16" fill="${BG}" stroke="${GREEN}" stroke-width="6"/>`)
    out.push(`<circle cx="900" cy="520" r="26" fill="${GREEN}"/>`)
  }
  title.forEach((t, i) => out.push(`<text x="70" y="${titleY + i * titleSize * 1.05}" font-family="Inter" font-size="${titleSize}" font-weight="800" fill="${INK}">${esc(t)}</text>`))
  sub.forEach((t, i) => out.push(`<text x="70" y="${subY + i * (subSize + 10)}" font-family="Inter" font-size="${subSize}" font-weight="400" fill="${SOFT}">${esc(t)}</text>`))
  c.stats.forEach((s, i) => {
    const x = 70 + i * 160
    out.push(`<text x="${x}" y="498" font-family="Inter" font-size="60" font-weight="800" fill="${GREEN}">${esc(s.value)}</text>`)
    out.push(`<text x="${x}" y="530" font-family="Inter" font-size="20" font-weight="700" letter-spacing="2" fill="${SOFT}">${esc(s.label.toUpperCase())}</text>`)
  })
  out.push(`<rect x="0" y="588" width="1200" height="42" fill="${GREEN}"/>`)
  out.push(`<text x="70" y="617" font-family="Inter" font-size="22" font-weight="700" fill="#fff">Waterloo Roots</text>`)
  out.push(`<text x="1130" y="617" font-family="Inter" font-size="22" font-weight="400" fill="#fff" text-anchor="end">The family tree of Waterloo tech.</text>`)
  out.push('</svg>')
  return out.join('')
}

export function cardPng(c: Card): Buffer {
  const resvg = new Resvg(cardSvg(c), {
    font: { fontFiles: fonts, loadSystemFonts: false, defaultFontFamily: 'Inter' },
    fitTo: { mode: 'width', value: 1200 },
  })
  return Buffer.from(resvg.render().asPng())
}

export const hasFonts = () => fonts.every((f) => { try { readFileSync(f); return true } catch { return false } })

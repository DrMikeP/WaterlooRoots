import { getFirestore } from 'firebase-admin/firestore'
import { onRequest } from 'firebase-functions/v2/https'
import { cardPng, esc } from './card.js'
import { describe, siteCard, SITE_TAGLINE, type Card } from './describe.js'

const ORIGINS = ['https://waterlooroots.web.app', 'https://waterlooroots.firebaseapp.com']
const SLUG = /^[a-z0-9][a-z0-9-]{0,80}$/

/** The public snapshot, or the made-up sample from the same site while nothing is published. */
async function loadSnapshot(): Promise<unknown | undefined> {
  try {
    const snap = await getFirestore().doc('publicGraph/current').get()
    if (snap.exists) return JSON.parse(snap.get('json') as string)
    const res = await fetch(`${ORIGINS[0]}/sample-graph.json`)
    if (res.ok) return await res.json()
  } catch {
    /* fall through to the generic card */
  }
  return undefined
}

async function cardFor(slug: string): Promise<Card> {
  if (!SLUG.test(slug)) return siteCard()
  const snap = await loadSnapshot()
  return snap ? describe(snap as Parameters<typeof describe>[0], slug) : siteCard()
}

const slugOf = (path: string, prefix: string) => decodeURIComponent(path.slice(prefix.length)).replace(/\.png$/, '').replace(/\/+$/, '').toLowerCase()

/** GET /og/<slug>.png: the 1200x630 preview image. */
export const og = onRequest({ memory: '512MiB' }, async (req, res) => {
  const card = await cardFor(slugOf(req.path, '/og/'))
  res.set('Cache-Control', 'public, max-age=3600, s-maxage=86400').type('image/png').send(cardPng(card))
})

/**
 * GET /share/<slug>: the link people post. Crawlers read the preview tags; people are sent on to the
 * real page straight away.
 */
export const share = onRequest(async (req, res) => {
  const slug = slugOf(req.path, '/share/')
  const card = await cardFor(slug)
  const base = ORIGINS[0]
  const page = `${base}${card.path}`
  const description = card.kind === 'site' ? SITE_TAGLINE : card.subtitle
  const title = card.kind === 'site' ? 'Waterloo Roots' : `${card.title} · Waterloo Roots`
  const image = `${base}/og/${card.kind === 'site' ? 'site' : slug}.png`
  res
    .set('Cache-Control', 'public, max-age=300, s-maxage=3600')
    .type('html')
    .send(`<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
<link rel="canonical" href="${esc(page)}">
<meta property="og:site_name" content="Waterloo Roots"><meta property="og:type" content="website">
<meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(description)}">
<meta property="og:url" content="${esc(page)}"><meta property="og:image" content="${esc(image)}">
<meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">
<meta property="og:image:alt" content="${esc(`${card.title}: ${description}`)}">
<meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="${esc(title)}">
<meta name="twitter:description" content="${esc(description)}"><meta name="twitter:image" content="${esc(image)}">
<meta http-equiv="refresh" content="0;url=${esc(card.path)}"></head>
<body><p><a href="${esc(card.path)}">Open ${esc(card.title)} on Waterloo Roots</a></p></body></html>`)
})

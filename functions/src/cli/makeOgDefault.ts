/** Writes the site-wide share card to web/public/og-default.png: `npm run build && node lib/cli/makeOgDefault.js` */
import { writeFileSync } from 'node:fs'
import { cardPng } from '../share/card.js'
import { siteCard } from '../share/describe.js'

writeFileSync(new URL('../../../web/public/og-default.png', import.meta.url), cardPng(siteCard()))
console.log('Wrote web/public/og-default.png')

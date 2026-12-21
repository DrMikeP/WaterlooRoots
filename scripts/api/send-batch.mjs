#!/usr/bin/env node
// Sends one or more research batches (JSON files in the seed format) to the live research API.
//   WR_API_KEY=wr_... node scripts/api/send-batch.mjs batch.json [more.json ...] [--replace] [--all]
//   WR_API_KEY=wr_... node scripts/api/send-batch.mjs --gaps        # what still needs researching
// WR_API_URL overrides the default https://waterlooroots.web.app. See docs/RESEARCH_API.md.
import fs from 'node:fs'

const args = process.argv.slice(2)
const flag = (n) => { const i = args.indexOf(n); if (i >= 0) args.splice(i, 1); return i >= 0 }
const gaps = flag('--gaps')
const query = [flag('--replace') && 'replace=1', flag('--all') && 'all=1'].filter(Boolean).join('&')
const key = process.env.WR_API_KEY
const base = (process.env.WR_API_URL ?? 'https://waterlooroots.web.app').replace(/\/$/, '')
if (!key) { console.error('Set WR_API_KEY to a key made in /admin.'); process.exit(2) }
const headers = { authorization: `Bearer ${key}`, 'content-type': 'application/json' }

if (gaps) {
  const res = await fetch(`${base}/api/v1/gaps`, { headers })
  console.log(JSON.stringify(await res.json(), null, 1))
  process.exit(res.ok ? 0 : 1)
}
if (!args.length) { console.error('Give one or more batch files, or --gaps.'); process.exit(2) }
let failed = false
for (const f of args) {
  const res = await fetch(`${base}/api/v1/batch${query ? `?${query}` : ''}`, { method: 'POST', headers, body: fs.readFileSync(f, 'utf8') })
  console.log(f, res.status, JSON.stringify(await res.json()))
  if (!res.ok) failed = true
}
process.exit(failed ? 1 : 0)

import { describe, expect, it } from 'vitest'

// ES imports run before the importing module's body, so a region set late in index.ts silently
// misses functions defined in other files (they deploy to us-central1). This guards that.
describe('deployed functions', () => {
  it('all live in the Toronto region', async () => {
    process.env.GCLOUD_PROJECT = 'demo-waterlooroots'
    const mod = (await import('../src/index.js')) as Record<string, { __endpoint?: { region?: string[] } }>
    const names = Object.keys(mod)
    expect(names).toEqual(expect.arrayContaining(['health', 'graph', 'claimAdmin', 'adminParsePdfs']))
    for (const n of names) expect(mod[n].__endpoint?.region, n).toEqual(['northamerica-northeast2'])
  })
})

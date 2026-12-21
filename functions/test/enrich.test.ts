import { describe, expect, it } from 'vitest'
import { lookupCompany, parseFound } from '../src/enrich/claude.js'
import { fetchLogo, FetchRefused, isPrivateAddress } from '../src/enrich/safeFetch.js'

describe('which addresses we refuse to fetch', () => {
  it('blocks private, loopback, link-local and metadata addresses, v4 and v6', () => {
    for (const ip of ['127.0.0.1', '10.1.2.3', '172.16.0.1', '172.31.255.255', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '::1', 'fd00::1', 'fe80::1', '::ffff:10.0.0.1']) expect(isPrivateAddress(ip), ip).toBe(true)
    for (const ip of ['8.8.8.8', '172.32.0.1', '151.101.1.69', '2606:4700::1111']) expect(isPrivateAddress(ip), ip).toBe(false)
  })
})

const png = (status = 200, headers: Record<string, string> = { 'content-type': 'image/png' }, body: BodyInit = new Uint8Array([1, 2, 3])) => new Response(body, { status, headers })
const deps = (responses: Response[], resolved: string[] = ['93.184.216.34']) => ({
  resolve: async () => resolved,
  doFetch: (async () => responses.shift()!) as unknown as typeof fetch,
})

describe('downloading a suggested logo', () => {
  it('returns the bytes of a public png', async () => {
    const r = await fetchLogo('https://example.com/logo.png', deps([png()]))
    expect(r.contentType).toBe('image/png')
    expect([...r.bytes]).toEqual([1, 2, 3])
  })
  it('refuses http, odd ports, credentials, and hosts that resolve to private addresses', async () => {
    for (const url of ['http://example.com/a.png', 'https://example.com:8443/a.png', 'https://user:pw@example.com/a.png']) await expect(fetchLogo(url, deps([png()]))).rejects.toBeInstanceOf(FetchRefused)
    await expect(fetchLogo('https://internal.example/a.png', deps([png()], ['10.0.0.5']))).rejects.toThrow('not a public website')
    await expect(fetchLogo('https://169.254.169.254/latest', deps([png()]))).rejects.toBeInstanceOf(FetchRefused)
  })
  it('checks every redirect hop too', async () => {
    const redirect = new Response(null, { status: 302, headers: { location: 'https://evil.example/x.png' } })
    let calls = 0
    const d = { resolve: async (h: string) => (calls++, h === 'evil.example' ? ['192.168.0.9'] : ['93.184.216.34']), doFetch: (async () => redirect) as unknown as typeof fetch }
    await expect(fetchLogo('https://example.com/a.png', d)).rejects.toThrow('not a public website')
    expect(calls).toBe(2)
  })
  it('refuses svg, non-images and oversize files', async () => {
    await expect(fetchLogo('https://example.com/a.svg', deps([png(200, { 'content-type': 'image/svg+xml' })]))).rejects.toThrow('png, jpeg or webp')
    await expect(fetchLogo('https://example.com/a', deps([png(200, { 'content-type': 'text/html' })]))).rejects.toBeInstanceOf(FetchRefused)
    await expect(fetchLogo('https://example.com/a.png', deps([png(200, { 'content-type': 'image/png' }, new Uint8Array(700 * 1024))]))).rejects.toThrow('too large')
    await expect(fetchLogo('https://example.com/a.png', deps([png(404)]))).rejects.toThrow('404')
  })
})

describe('reading the lookup answer', () => {
  it('keeps https links and a plausible year, and never accepts LinkedIn as the website', () => {
    const f = parseFound('Here you go: {"website":"https://maple.example/","foundedYear":2009,"logoUrl":"https://maple.example/logo.png","sources":["https://a.example","http://insecure.example"],"confidence":"high","note":null}')
    expect(f).toMatchObject({ website: 'https://maple.example/', foundedYear: 2009, logoUrl: 'https://maple.example/logo.png', sources: ['https://a.example/'], confidence: 'high' })
    expect(parseFound('{"website":"https://www.linkedin.com/company/maple"}').website).toBeUndefined()
    expect(parseFound('{"website":"http://maple.example"}').website).toBeUndefined()
    expect(parseFound('{"foundedYear":1850}').foundedYear).toBeUndefined()
    expect(parseFound('{"foundedYear":2999}', 2026).foundedYear).toBeUndefined()
  })
  it('survives replies that are not JSON', () => {
    expect(parseFound('I could not find it.')).toMatchObject({ sources: [], confidence: 'low' })
    expect(parseFound('{broken').confidence).toBe('low')
  })
})

describe('the lookup request', () => {
  it('uses web search with a hard cap of three searches and reports usage', async () => {
    let sent: { headers: Record<string, string>; body: Record<string, unknown> } | undefined
    const f = (async (_u: string, init: RequestInit) => {
      sent = { headers: init.headers as Record<string, string>, body: JSON.parse(init.body as string) }
      return new Response(JSON.stringify({ content: [{ type: 'text', text: '{"website":"https://maple.example"}' }], usage: { input_tokens: 900, output_tokens: 120, server_tool_use: { web_search_requests: 2 } } }), { status: 200 })
    }) as unknown as typeof fetch
    const r = await lookupCompany('k', { name: 'Maple Robotics', kind: 'company', years: 'from about 2009' }, f)
    expect(sent!.headers['x-api-key']).toBe('k')
    expect((sent!.body.tools as { max_uses: number }[])[0].max_uses).toBe(3)
    expect(r.usage).toEqual({ inputTokens: 900, outputTokens: 120, searches: 2 })
    expect(r.found.website).toBe('https://maple.example/')
  })
  it('turns a service error into a short message without the key', async () => {
    const f = (async () => new Response('overloaded', { status: 529 })) as unknown as typeof fetch
    const e = await lookupCompany('secret', { name: 'X', kind: 'company', years: '' }, f).catch((x) => x)
    expect(e.message).toContain('529')
    expect(e.message).not.toContain('secret')
  })
})

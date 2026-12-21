import { lookup } from 'node:dns/promises'
import { isIP } from 'node:net'

/** True for loopback, private, link-local and other addresses a public web page must never make us fetch. */
export function isPrivateAddress(ip: string): boolean {
  const v = ip.toLowerCase()
  const mapped = v.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/)
  if (mapped) return isPrivateAddress(mapped[1])
  if (isIP(v) === 4) {
    const [a, b] = v.split('.').map(Number)
    return a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 192 && b === 0) || (a === 198 && (b === 18 || b === 19)) || a >= 224
  }
  if (isIP(v) === 6) return v === '::' || v === '::1' || v.startsWith('fc') || v.startsWith('fd') || /^fe[89ab]/.test(v) || v.startsWith('ff')
  return true
}

export class FetchRefused extends Error {}

const TYPES: Record<string, 'image/png' | 'image/jpeg' | 'image/webp'> = { 'image/png': 'image/png', 'image/jpeg': 'image/jpeg', 'image/jpg': 'image/jpeg', 'image/webp': 'image/webp' }
export const MAX_LOGO_BYTES = 600 * 1024

export interface FetchDeps {
  resolve?: (host: string) => Promise<string[]>
  doFetch?: typeof fetch
}

/**
 * Downloads a logo a web search suggested. The address came from a web page, so: https on the default port
 * only, never an address that resolves inside a private network (checked again on each redirect), a short
 * timeout, a size cap, and only png, jpeg or webp (no svg, which can carry scripts).
 */
export async function fetchLogo(url: string, deps: FetchDeps = {}): Promise<{ bytes: Buffer; contentType: 'image/png' | 'image/jpeg' | 'image/webp' }> {
  const resolve = deps.resolve ?? (async (h: string) => (await lookup(h, { all: true })).map((a) => a.address))
  const doFetch = deps.doFetch ?? fetch
  let current = url
  for (let hop = 0; hop < 4; hop++) {
    const u = new URL(current)
    if (u.protocol !== 'https:' || (u.port && u.port !== '443') || u.username || u.password) throw new FetchRefused('Only plain https addresses are fetched')
    const host = u.hostname.replace(/^\[|\]$/g, '')
    const addrs = isIP(host) ? [host] : await resolve(host)
    if (!addrs.length || addrs.some(isPrivateAddress)) throw new FetchRefused('That address is not a public website')
    const res = await doFetch(u, { redirect: 'manual', signal: AbortSignal.timeout(8000), headers: { 'User-Agent': 'WaterlooRootsLogoFetch/1.0', Accept: 'image/png,image/jpeg,image/webp' } })
    if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
      current = new URL(res.headers.get('location')!, u).toString()
      continue
    }
    if (!res.ok) throw new FetchRefused(`The logo address answered ${res.status}`)
    const contentType = TYPES[(res.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase()]
    if (!contentType) throw new FetchRefused('The logo is not a png, jpeg or webp image')
    if (Number(res.headers.get('content-length') ?? 0) > MAX_LOGO_BYTES) throw new FetchRefused('The logo is too large')
    const chunks: Uint8Array[] = []
    let size = 0
    for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
      size += chunk.length
      if (size > MAX_LOGO_BYTES) throw new FetchRefused('The logo is too large')
      chunks.push(chunk)
    }
    return { bytes: Buffer.concat(chunks), contentType }
  }
  throw new FetchRefused('Too many redirects')
}

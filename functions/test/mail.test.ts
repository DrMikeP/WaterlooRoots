import { describe, expect, it } from 'vitest'
import { headerName, renderReferral } from '../src/mail/referral.js'
import { MailError, sendViaResend } from '../src/mail/resend.js'

const input = { fromName: 'Fran <Founder>', personName: 'Sam Smith', companyName: 'Maple & Oak', link: 'https://waterlooroots.ca/claim/abc', unsubscribeUrl: 'https://waterlooroots.ca/u/tok', postalAddress: '1 Example St, Waterloo ON' }

describe('referral email', () => {
  it('names the founder, links the claim page, and carries the unsubscribe link and mailing address', () => {
    const m = renderReferral(input)
    expect(m.subject).toBe('Fran <Founder> added you to Maple & Oak on Waterloo Roots')
    for (const part of [input.link, input.unsubscribeUrl, input.postalAddress]) {
      expect(m.text).toContain(part)
      expect(m.html).toContain(part)
    }
    expect(m.text).toContain('Hi Sam,')
  })
  it('escapes names in the html', () => {
    const m = renderReferral(input)
    expect(m.html).toContain('Fran &lt;Founder&gt;')
    expect(m.html).toContain('Maple &amp; Oak')
    expect(m.html).not.toContain('<Founder>')
  })
  it('keeps odd characters out of the From name', () => {
    expect(headerName('Fran "<evil@x.com>" Founder\r\nBcc: z')).toBe('Fran evil x.com Founder Bcc z')
  })
})

describe('sending through Resend', () => {
  const mail = { from: 'A via B <hello@mail.example>', to: 'sam@example.com', replyTo: 'hello@example.com', subject: 's', html: '<p>h</p>', text: 't', headers: { 'List-Unsubscribe': '<u>' } }
  it('posts the message with the key and an idempotency key', async () => {
    let seen: { url: string; init: RequestInit } | undefined
    const f = (async (url: string, init: RequestInit) => {
      seen = { url, init }
      return new Response(JSON.stringify({ id: 'r_1' }), { status: 200 })
    }) as unknown as typeof fetch
    expect(await sendViaResend('key', mail, 'out-1', f)).toEqual({ id: 'r_1' })
    expect(seen!.url).toBe('https://api.resend.com/emails')
    const h = seen!.init.headers as Record<string, string>
    expect(h.Authorization).toBe('Bearer key')
    expect(h['Idempotency-Key']).toBe('out-1')
    expect(JSON.parse(seen!.init.body as string)).toMatchObject({ to: ['sam@example.com'], reply_to: 'hello@example.com', headers: { 'List-Unsubscribe': '<u>' } })
  })
  it('tells retryable failures from permanent ones, and never echoes the key', async () => {
    const f = (status: number) => (async () => new Response('nope', { status })) as unknown as typeof fetch
    const e422 = await sendViaResend('secret-key', mail, 'k', f(422)).catch((e) => e)
    expect(e422).toBeInstanceOf(MailError)
    expect(e422.retryable).toBe(false)
    expect(e422.message).not.toContain('secret-key')
    expect((await sendViaResend('k', mail, 'k', f(503)).catch((e) => e)).retryable).toBe(true)
    expect((await sendViaResend('k', mail, 'k', f(429)).catch((e) => e)).retryable).toBe(true)
  })
})

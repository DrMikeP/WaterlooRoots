/** Sending through Resend's HTTP API. The key comes from Secret Manager; nothing here logs it. */
export interface Mail {
  from: string
  to: string
  replyTo?: string
  subject: string
  html: string
  text: string
  headers?: Record<string, string>
}

export class MailError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message)
  }
  /** A bad request will not get better by retrying; rate limits and server errors might. */
  get retryable() {
    return this.status === 429 || this.status >= 500 || this.status === 0
  }
}

export type Send = (mail: Mail, idempotencyKey: string) => Promise<{ id: string }>

export async function sendViaResend(apiKey: string, mail: Mail, idempotencyKey: string, doFetch: typeof fetch = fetch): Promise<{ id: string }> {
  let res: Response
  try {
    res = await doFetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json', 'Idempotency-Key': idempotencyKey },
      body: JSON.stringify({ from: mail.from, to: [mail.to], subject: mail.subject, html: mail.html, text: mail.text, ...(mail.replyTo && { reply_to: mail.replyTo }), ...(mail.headers && { headers: mail.headers }) }),
    })
  } catch (e) {
    throw new MailError(0, `Could not reach Resend: ${(e as Error).message}`)
  }
  if (!res.ok) throw new MailError(res.status, `Resend refused the message (${res.status}): ${(await res.text()).slice(0, 300)}`)
  const body = (await res.json()) as { id?: string }
  return { id: body.id ?? '' }
}

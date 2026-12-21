import { useEffect, useState } from 'react'
import type { GraphData } from '../graph/types'
import { pageTitle } from '../lib/title'
import { sendAddRequest } from '../lib/addMyself'
import './claim.css'

const pretty = (id: string) => id.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())

/** /add?company=<id> or /add?from=<id>&to=<id>: a visitor says they were part of a company or a move. An admin reviews it. */
export default function AddMyself({ graph, params }: { graph: GraphData | null; params: URLSearchParams }) {
  const company = params.get('company') ?? undefined
  const from = params.get('from') ?? undefined
  const to = params.get('to') ?? undefined
  const name = (id: string) => graph?.companies.find((c) => c.id === id)?.name ?? graph?.funds?.find((f) => f.id === id)?.name ?? pretty(id)
  const what = company ? name(company) : from && to ? `${name(from)} → ${name(to)}` : undefined
  const [form, setForm] = useState({ name: '', email: '', linkedinUrl: '', note: '', website: '' })
  const [state, setState] = useState<'idle' | 'sending' | 'sent'>('idle')
  const [error, setError] = useState<string>()
  useEffect(() => {
    document.title = pageTitle('Add myself')
  }, [])
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setForm({ ...form, [k]: e.target.value })
  return (
    <main className="claim">
      <p className="muted small"><a href="/">Waterloo Roots</a></p>
      <h1>Add myself</h1>
      {!what ? (
        <p>Pick a company or a line on the map first, then choose "Add myself".</p>
      ) : state === 'sent' ? (
        <>
          <p>Thanks. We'll check your request and email you a private link to confirm your profile. Nothing about you is shown on the map until you say so.</p>
          <p><a className="pill" href="/">Back to the map</a></p>
        </>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault()
            setError(undefined)
            setState('sending')
            sendAddRequest({ name: form.name, email: form.email, note: form.note, website: form.website, ...(form.linkedinUrl && { linkedinUrl: form.linkedinUrl }), ...(company ? { companyId: company } : { fromId: from, toId: to }) }).then(
              () => setState('sent'),
              (err: Error) => {
                setError(err.message)
                setState('idle')
              },
            )
          }}
        >
          <p>I was part of: <b>{what}</b></p>
          <p className="muted small">Your name stays private until you confirm your profile. This request goes to a human reviewer, not onto the map.</p>
          <label className="claim-field">Your name <input required minLength={2} maxLength={80} autoComplete="name" value={form.name} onChange={set('name')} /></label>
          <label className="claim-field">Email <input type="email" required maxLength={160} autoComplete="email" value={form.email} onChange={set('email')} /></label>
          <label className="claim-field">What you did there and when <textarea maxLength={800} rows={3} value={form.note} onChange={set('note')} placeholder="Firmware engineer, 2009 to 2012" /></label>
          <label className="claim-field">LinkedIn link (optional) <input type="url" maxLength={200} placeholder="https://www.linkedin.com/in/…" value={form.linkedinUrl} onChange={set('linkedinUrl')} /></label>
          <label aria-hidden="true" style={{ position: 'absolute', left: '-9999px' }}>Website <input tabIndex={-1} autoComplete="off" value={form.website} onChange={set('website')} /></label>
          {error && <p className="alert" role="alert">{error}</p>}
          <button type="submit" className="cta" disabled={state === 'sending'}>{state === 'sending' ? 'Sending…' : 'Send request'}</button>
        </form>
      )}
    </main>
  )
}

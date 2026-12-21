import { useEffect, useState } from 'react'
import { pageTitle } from '../lib/title'
import { claimApi, type Draft, type Submission } from '../lib/claim'
import GoogleButton from '../lib/GoogleButton'
import { sendMemberLink } from '../lib/member'
import Editor from './Editor'
import './claim.css'

/** /claim/<token>: a personal draft of someone's career, to confirm or fix. Visible only to the link holder. */
export default function Claim({ token }: { token: string }) {
  const [draft, setDraft] = useState<Draft>()
  const [error, setError] = useState<string>()
  const [done, setDone] = useState(false)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    document.title = pageTitle('Confirm your profile')
    const robots = document.createElement('meta')
    robots.name = 'robots'
    robots.content = 'noindex, nofollow'
    document.head.appendChild(robots)
    claimApi.draft(token).then(setDraft, (e: Error) => setError(e.message))
    return () => robots.remove()
  }, [token])

  const confirm = async (s: Submission) => {
    setBusy(true)
    setError(undefined)
    try {
      await claimApi.submit(token, s)
      setDone(true)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  if (done) return <Done name={draft?.name ?? ''} token={token} />
  if (error && !draft)
    return (
      <main className="claim">
        <h1>This link doesn't work</h1>
        <p>{error}</p>
        <p><a href="/">Go to Waterloo Roots</a></p>
      </main>
    )
  if (!draft) return <main className="claim"><p>Loading your draft…</p></main>

  return (
    <main className="claim">
      <p className="muted small">Waterloo Roots · only you can see this page</p>
      <h1>Hi {draft.name.split(' ')[0]}, is this right?</h1>
      <p>We started a draft of your career from a public profile. Fix anything that's wrong, add anything missing, then confirm. It takes about a minute, and nothing goes public until you do.</p>
      <Editor draft={draft} confirmLabel="Confirm my profile" error={error} busy={busy} onSubmit={(s) => void confirm(s)} />
      <p className="small muted">You can leave any time: nothing is saved until you press confirm.{draft.expiresAt && ` This link expires ${new Date(draft.expiresAt).toLocaleDateString()}.`}</p>
    </main>
  )
}

/** After confirming: an optional one-tap way to keep the profile and edit it later. */
function Done({ name, token }: { name: string; token: string }) {
  const [email, setEmail] = useState('')
  const [sent, setSent] = useState(false)
  const [error, setError] = useState<string>()
  return (
    <main className="claim">
      <h1>Thanks{name ? `, ${name.split(' ')[0]}` : ''}. You're on the tree.</h1>
      <p>Your details are saved. Nothing shows publicly until the site goes live, and new jobs wait for a coworker or founder to confirm them.</p>
      <h2>Keep your profile</h2>
      {sent ? (
        <p>We emailed a sign-in link to <b>{email}</b>. Open it on this device to edit your profile any time.</p>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault()
            setError(undefined)
            sendMemberLink(email.trim(), token).then(() => setSent(true), (err: Error) => setError(err.message))
          }}
        >
          <p>Optional: sign in so you can update it later. No password.</p>
          <GoogleButton then={() => window.location.assign(`/me?link=${encodeURIComponent(token)}`)} />
          <p className="muted">or, with an email link:</p>
          <label className="claim-field">Email <input type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} /></label>
          {error && <p className="alert" role="alert">{error}</p>}
          <button type="submit" className="cta">Email me a sign-in link</button>
        </form>
      )}
      <p><a href="/">See the family tree</a></p>
    </main>
  )
}

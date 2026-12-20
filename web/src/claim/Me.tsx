import { useEffect, useState } from 'react'
import type { Draft, Submission } from '../lib/claim'
import { memberApi, sendMemberLink, useMember } from '../lib/member'
import Editor from './Editor'
import './claim.css'

/** /me: a signed-in member editing their own profile. */
export default function Me() {
  const { state, message, signOut } = useMember()
  return (
    <main className="claim">
      <p className="muted small"><a href="/">Waterloo Roots</a>{state.status === 'member' && <> · <button type="button" className="link" onClick={() => void signOut()}>Sign out</button></>}</p>
      {message && <p className="alert" role="alert">{message}</p>}
      {state.status === 'loading' && <p>Checking sign-in…</p>}
      {state.status === 'signed-out' && <SignIn />}
      {state.status === 'no-profile' && (
        <>
          <h1>No profile linked yet</h1>
          <p>You're signed in as <b>{state.user.email}</b>, but this email isn't tied to a profile. Open the claim link you were sent, confirm your profile, and choose "Email me a sign-in link" at the end.</p>
          <button type="button" className="pill" onClick={() => void signOut()}>Sign out</button>
        </>
      )}
      {state.status === 'member' && <Profile />}
    </main>
  )
}

function SignIn() {
  const [email, setEmail] = useState('')
  const [sent, setSent] = useState(false)
  const [error, setError] = useState<string>()
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        setError(undefined)
        sendMemberLink(email.trim()).then(() => setSent(true), (err: Error) => setError(err.message))
      }}
    >
      <h1>Sign in</h1>
      {sent ? (
        <p>We emailed a sign-in link to <b>{email}</b>. Open it on this device.</p>
      ) : (
        <>
          <p>Use the email you gave when you claimed your profile. No password.</p>
          <label className="claim-field">Email <input type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} /></label>
          {error && <p className="alert" role="alert">{error}</p>}
          <button type="submit" className="cta">Email me a sign-in link</button>
        </>
      )}
    </form>
  )
}

function Profile() {
  const [draft, setDraft] = useState<Draft>()
  const [error, setError] = useState<string>()
  const [busy, setBusy] = useState(false)
  const [saved, setSaved] = useState(0)
  useEffect(() => {
    document.title = 'My profile · Waterloo Roots'
    memberApi.draft().then(setDraft, (e: Error) => setError(e.message))
  }, [saved])
  const save = async (s: Submission) => {
    setBusy(true)
    setError(undefined)
    try {
      await memberApi.submit(s)
      setDraft(undefined)
      setSaved((n) => n + 1)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  if (!draft) return error ? <p className="alert" role="alert">{error}</p> : <p>Loading your profile…</p>
  return (
    <>
      <h1>{draft.name}</h1>
      {saved > 0 && <p role="status">Saved.</p>}
      <Editor key={saved} draft={draft} confirmLabel="Save changes" error={error} busy={busy} onSubmit={(s) => void save(s)} />
    </>
  )
}

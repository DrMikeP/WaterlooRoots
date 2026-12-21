import { useEffect, useState } from 'react'
import { useAdmin } from '../lib/admin'
import GoogleButton from '../lib/GoogleButton'
import { pageTitle } from '../lib/title'
import Admins from './Admins'
import Companies from './Companies'
import Import from './Import'
import Overview from './Overview'
import People from './People'

type Tab = 'overview' | 'import' | 'people' | 'companies' | 'admins'

export default function AdminApp() {
  const { state, message, sendLink, signOut } = useAdmin()
  const [tab, setTab] = useState<Tab>('overview')
  useEffect(() => {
    document.title = pageTitle('Admin')
  }, [])

  return (
    <div className="admin">
      <header className="admin-bar">
        <a href="/" className="brand">Waterloo <span>Roots</span></a>
        <b>Admin</b>
        {state.status === 'admin' && (
          <>
            <nav>
              {(['overview', 'import', 'people', 'companies', 'admins'] as const).map((t) => (
                <button key={t} type="button" className={tab === t ? 'on' : ''} onClick={() => setTab(t)}>
                  {t === 'overview' ? 'Overview' : t === 'import' ? 'Import profiles' : t === 'people' ? 'People' : t === 'companies' ? 'Companies' : 'Admins'}
                </button>
              ))}
            </nav>
            <span className="muted small">{state.user.email}</span>
            <button type="button" className="pill" onClick={() => void signOut()}>Sign out</button>
          </>
        )}
      </header>
      <main className="admin-main">
        {message && <p className="alert">{message}</p>}
        {(state.status === 'loading' || state.status === 'checking') && <p>Checking sign-in…</p>}
        {state.status === 'signed-out' && <SignIn onSend={sendLink} />}
        {state.status === 'not-admin' && (
          <div>
            <h1>Not an admin yet</h1>
            <p>
              You are signed in as <b>{state.user.email}</b>, but that email is not on the admin list. To add it, run
              <code> scripts/gcp/add-admin.sh {state.user.email}</code> in Cloud Shell (docs/SETUP.md), then reload this page.
            </p>
            <button type="button" className="pill" onClick={() => void signOut()}>Sign out</button>
          </div>
        )}
        {state.status === 'admin' && (tab === 'overview' ? <Overview goImport={() => setTab('import')} goPeople={() => setTab('people')} /> : tab === 'import' ? <Import /> : tab === 'people' ? <People /> : tab === 'companies' ? <Companies /> : <Admins me={state.user.email ?? ''} />)}
      </main>
    </div>
  )
}

function SignIn({ onSend }: { onSend: (email: string) => Promise<void> }) {
  const [email, setEmail] = useState('')
  const [sent, setSent] = useState(false)
  const [error, setError] = useState<string>()
  return (
    <form
      className="signin"
      onSubmit={(e) => {
        e.preventDefault()
        setError(undefined)
        onSend(email.trim()).then(() => setSent(true), (err: Error) => setError(err.message))
      }}
    >
      <h1>Admin sign-in</h1>
      <GoogleButton label="Sign in with Google" />
      <p className="muted">or, with an email link:</p>
      {sent ? (
        <p>We emailed a sign-in link to <b>{email}</b>. Open it on this device to continue.</p>
      ) : (
        <>
          <label>
            Email
            <input type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
          </label>
          <button type="submit" className="cta">Email me a sign-in link</button>
        </>
      )}
      {error && <p className="alert">{error}</p>}
    </form>
  )
}

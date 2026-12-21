import { useEffect, useState } from 'react'
import { api, useAdmin, type Overview } from '../lib/admin'
import GoogleButton from '../lib/GoogleButton'
import { pageTitle } from '../lib/title'
import Companies from './Companies'
import Home from './Home'
import Investors from './Investors'
import PeoplePage from './PeoplePage'
import Publish from './Publish'
import ResearchPage from './ResearchPage'
import Settings from './Settings'
import { useRoute } from '../lib/route'

export type Page = 'home' | 'companies' | 'people' | 'investors' | 'research' | 'publish' | 'settings'
const PAGES: { id: Page; label: string }[] = [
  { id: 'home', label: 'Home' },
  { id: 'companies', label: 'Companies' },
  { id: 'people', label: 'People' },
  { id: 'investors', label: 'Investors' },
  { id: 'research', label: 'Research' },
  { id: 'publish', label: 'Publish' },
  { id: 'settings', label: 'Settings' },
]

export default function AdminApp() {
  const { state, message, sendLink, signOut } = useAdmin()
  const [route, go] = useRoute()
  const seg = route.path.split('/')[2] as Page | undefined
  const page: Page = PAGES.some((p) => p.id === seg) ? seg! : 'home'
  const open = (p: Page) => go(p === 'home' ? '/admin' : `/admin/${p}`)
  const [ov, setOv] = useState<Overview>()
  const refresh = () => void api.overview().then(setOv, () => undefined)
  const isAdmin = state.status === 'admin'
  useEffect(() => {
    document.title = pageTitle('Admin')
  }, [])
  useEffect(() => {
    if (isAdmin) refresh()
  }, [isAdmin, page])
  const badge = (p: Page) => (ov ? (p === 'research' ? ov.toReview : p === 'people' ? ov.requests : p === 'publish' ? ov.notLive : 0) : 0)

  return (
    <div className={`admin${isAdmin ? ' shell' : ''}`}>
      {isAdmin && (
        <aside className="admin-side">
          <a href="/" className="brand">Waterloo <span>Roots</span></a>
          <b className="admin-label">Admin</b>
          <nav aria-label="Admin">
            {PAGES.map((p) => (
              <button key={p.id} type="button" className={page === p.id ? 'on' : ''} aria-current={page === p.id ? 'page' : undefined} onClick={() => open(p.id)}>
                {p.label}
                {badge(p.id) > 0 && <span className="badge">{badge(p.id)}</span>}
              </button>
            ))}
          </nav>
          <div className="admin-user">
            <span className="muted small">{state.user.email}</span>
            <button type="button" className="pill" onClick={() => void signOut()}>Sign out</button>
          </div>
        </aside>
      )}
      <div className="admin-body">
        {isAdmin && ov && ov.notLive > 0 && page !== 'publish' && (
          <div className="admin-notlive" role="status">
            <span>{ov.notLive} {ov.notLive === 1 ? 'change isn\'t' : 'changes aren\'t'} live yet.</span>
            <button type="button" className="pill publish" onClick={() => open('publish')}>Review and publish</button>
          </div>
        )}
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
          {isAdmin && (
            page === 'home' ? <Home data={ov} go={open} /> :
            page === 'companies' ? <Companies /> :
            page === 'people' ? <PeoplePage requests={ov?.requests ?? 0} /> :
            page === 'investors' ? <Investors /> :
            page === 'research' ? <ResearchPage toReview={ov?.toReview ?? 0} /> :
            page === 'publish' ? <Publish data={ov} refresh={refresh} /> :
            <Settings me={state.user.email ?? ''} />
          )}
        </main>
      </div>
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

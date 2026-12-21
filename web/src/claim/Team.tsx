import { useEffect, useState } from 'react'
import { pageTitle } from '../lib/title'
import { teamApi, useMember, type TagPerson, type TagResult } from '../lib/member'
import './claim.css'

const blank = (): TagPerson => ({ name: '' })

/** /me/team: a founder tags the people who worked with them and passes each a personal claim link. */
export default function Team() {
  const { state } = useMember()
  return (
    <main className="claim">
      <p className="muted small"><a href="/">Waterloo Roots</a> · <a href="/me">My profile</a></p>
      {state.status === 'loading' && <p>Checking sign-in…</p>}
      {state.status === 'signed-out' && <p>Please <a href="/me">sign in</a> first.</p>}
      {state.status === 'no-profile' && <p>This account is not linked to a profile yet. <a href="/me">Back</a></p>}
      {state.status === 'member' && <Tagger />}
    </main>
  )
}

function Tagger() {
  const [companies, setCompanies] = useState<{ id: string; name: string }[]>()
  const [companyId, setCompanyId] = useState('')
  const [rows, setRows] = useState<TagPerson[]>([blank()])
  const [results, setResults] = useState<TagResult[]>([])
  const [tagged, setTagged] = useState<{ personId: string; name: string; claimed: boolean }[]>([])
  const [error, setError] = useState<string>()
  const [busy, setBusy] = useState(false)
  const [copied, setCopied] = useState<string>()

  useEffect(() => {
    document.title = pageTitle('Your team')
    teamApi.companies().then((c) => {
      setCompanies(c)
      if (c.length === 1) setCompanyId(c[0].id)
    }, (e: Error) => setError(e.message))
  }, [])
  useEffect(() => {
    if (companyId) teamApi.tagged(companyId).then(setTagged, (e: Error) => setError(e.message))
  }, [companyId, results])

  const set = (i: number, patch: Partial<TagPerson>) => setRows((r) => r.map((x, k) => (k === i ? { ...x, ...patch } : x)))
  const copy = async (key: string, link: string) => {
    await navigator.clipboard?.writeText(link).catch(() => undefined)
    setCopied(key)
  }
  const submit = async () => {
    setBusy(true)
    setError(undefined)
    try {
      const people = rows.filter((r) => r.name.trim()).map((r) => ({ ...r, ...(r.email?.trim() ? { email: r.email.trim() } : { email: undefined }) }))
      setResults(await teamApi.tag(companyId, people))
      setRows([blank()])
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  const newLink = async (personId: string) => {
    try {
      const { link } = await teamApi.newLink(personId)
      setResults((r) => [...r.filter((x) => x.personId !== personId), { name: tagged.find((t) => t.personId === personId)?.name ?? '', personId, outcome: 'link', link }])
    } catch (e) {
      setError((e as Error).message)
    }
  }

  if (!companies) return error ? <p className="alert" role="alert">{error}</p> : <p>Loading…</p>
  if (companies.length === 0) return (
    <>
      <h1>Your team</h1>
      <p>Only a confirmed founder of a company can tag its team. Once your founder role is confirmed, it appears here.</p>
    </>
  )
  return (
    <>
      <h1>Your team</h1>
      <p>Tag the people who worked with you. Each gets a personal link to confirm their own history. Until they do, they're only counted, never named publicly.</p>
      {error && <p className="alert" role="alert">{error}</p>}
      <label className="claim-field">Company
        <select value={companyId} onChange={(e) => setCompanyId(e.target.value)}>
          <option value="">Choose…</option>
          {companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
      </label>
      {companyId && (
        <>
          {rows.map((r, i) => (
            <div className="claim-edit" key={i}>
              <label>Name <input value={r.name} onChange={(e) => set(i, { name: e.target.value })} /></label>
              <label>Title <input value={r.title ?? ''} onChange={(e) => set(i, { title: e.target.value })} /></label>
              <label>From <input inputMode="numeric" value={r.startYear ?? ''} onChange={(e) => set(i, { startYear: Number(e.target.value) || undefined })} /></label>
              <label>To <input inputMode="numeric" value={r.endYear ?? ''} onChange={(e) => set(i, { endYear: Number(e.target.value) || undefined })} /></label>
              <label>Email (optional) <input type="email" value={r.email ?? ''} onChange={(e) => set(i, { email: e.target.value })} /></label>
            </div>
          ))}
          <p className="small muted">If you add an email we send <b>one</b> short message in your name with their link, and never follow up. Skip the email to share the link yourself.</p>
          <p>
            <button type="button" className="pill" onClick={() => setRows((r) => [...r, blank()])}>+ Add another</button>{' '}
            <button type="button" className="cta" disabled={busy || !rows.some((r) => r.name.trim())} onClick={() => void submit()}>{busy ? 'Saving…' : 'Tag these people'}</button>
          </p>
        </>
      )}
      {results.length > 0 && (
        <>
          <h2>Done</h2>
          <ul className="claim-roles">
            {results.map((r) => (
              <li key={r.personId}>
                <b>{r.name}</b>{' '}
                {r.outcome === 'link' && r.link && (
                  <>
                    <span className="muted small">Send them this personal link (shown once):</span>
                    <input readOnly value={r.link} aria-label={`Claim link for ${r.name}`} style={{ width: '100%' }} onFocus={(e) => e.target.select()} />
                    <button type="button" className="pill" onClick={() => void copy(r.personId, r.link!)}>{copied === r.personId ? 'Copied' : 'Copy link'}</button>
                  </>
                )}
                {r.outcome === 'email-queued' && <span className="muted">We'll email them their link, once, in your name.</span>}
                {r.outcome === 'notified' && <span className="muted">Already on the site. They'll get a notice to confirm.</span>}
                {r.outcome === 'already-tagged' && <span className="muted">Already tagged.</span>}
              </li>
            ))}
          </ul>
        </>
      )}
      {tagged.length > 0 && (
        <>
          <h2>People you've tagged</h2>
          <ul className="claim-roles">
            {tagged.map((t) => (
              <li key={t.personId} className="claim-role">
                <span>{t.name} <span className="muted small">{t.claimed ? 'claimed' : 'not claimed yet'}</span></span>
                {!t.claimed && <button type="button" className="pill" onClick={() => void newLink(t.personId)}>New link</button>}
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  )
}

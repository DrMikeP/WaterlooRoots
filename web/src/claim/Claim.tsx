import { useEffect, useMemo, useState } from 'react'
import { buildSubmission, claimApi, type Draft, type NewJob, type RoleEdit } from '../lib/claim'
import './claim.css'

const blankJob = (): NewJob => ({ company: '', title: '', kind: 'employee', current: false })
const years = (r: { startYear?: number; endYear?: number; current: boolean }) => `${r.startYear ?? '?'}–${r.current ? 'now' : (r.endYear ?? '?')}`

/** /claim/<token>: a personal draft of someone's career, to confirm or fix. Visible only to the link holder. */
export default function Claim({ token }: { token: string }) {
  const [draft, setDraft] = useState<Draft>()
  const [error, setError] = useState<string>()
  const [done, setDone] = useState(false)
  const [busy, setBusy] = useState(false)
  const [headline, setHeadline] = useState('')
  const [location, setLocation] = useState('')
  const [removed, setRemoved] = useState<Set<string>>(new Set())
  const [edits, setEdits] = useState<Record<string, RoleEdit>>({})
  const [editing, setEditing] = useState<string>()
  const [add, setAdd] = useState<NewJob[]>([])

  useEffect(() => {
    document.title = 'Confirm your Waterloo Roots profile'
    const robots = document.createElement('meta')
    robots.name = 'robots'
    robots.content = 'noindex, nofollow'
    document.head.appendChild(robots)
    claimApi.draft(token).then(
      (d) => {
        setDraft(d)
        setHeadline(d.headline)
        setLocation(d.location)
        setEdits(Object.fromEntries(d.roles.map((r) => [r.id, { title: r.titles[0] ?? '', startYear: r.startYear?.toString() ?? '', endYear: r.endYear?.toString() ?? '', current: r.current }])))
      },
      (e: Error) => setError(e.message),
    )
    return () => robots.remove()
  }, [token])

  const submission = useMemo(() => (draft ? buildSubmission(draft, { headline, location, removed, edits, add }) : undefined), [draft, headline, location, removed, edits, add])
  const setEdit = (id: string, patch: Partial<RoleEdit>) => setEdits((e) => ({ ...e, [id]: { ...e[id], ...patch } }))
  const setJob = (i: number, patch: Partial<NewJob>) => setAdd((a) => a.map((j, k) => (k === i ? { ...j, ...patch } : j)))

  const confirm = async () => {
    if (!submission) return
    setBusy(true)
    setError(undefined)
    try {
      await claimApi.submit(token, submission)
      setDone(true)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  if (done)
    return (
      <main className="claim">
        <h1>Thanks{draft ? `, ${draft.name.split(' ')[0]}` : ''}. You're on the tree.</h1>
        <p>Your details are saved. Nothing shows publicly until the site goes live, and new jobs wait for a coworker or founder to confirm them.</p>
        <p><a className="cta" href="/">See the family tree</a></p>
      </main>
    )
  if (error && !draft)
    return (
      <main className="claim">
        <h1>This link doesn't work</h1>
        <p>{error}</p>
        <p><a href="/">Go to Waterloo Roots</a></p>
      </main>
    )
  if (!draft) return <main className="claim"><p>Loading your draft…</p></main>

  const kept = draft.roles.filter((r) => !removed.has(r.id))
  return (
    <main className="claim">
      <p className="muted small">Waterloo Roots · only you can see this page</p>
      <h1>Hi {draft.name.split(' ')[0]}, is this right?</h1>
      <p>We started a draft of your career from a public profile. Fix anything that's wrong, add anything missing, then confirm. It takes about a minute, and nothing goes public until you do.</p>
      {error && <p className="alert" role="alert">{error}</p>}

      <h2>Your roles</h2>
      <ul className="claim-roles">
        {kept.map((r) => (
          <li key={r.id}>
            {editing === r.id ? (
              <div className="claim-edit">
                <label>Title <input value={edits[r.id].title} onChange={(e) => setEdit(r.id, { title: e.target.value })} /></label>
                <label>From <input inputMode="numeric" value={edits[r.id].startYear} onChange={(e) => setEdit(r.id, { startYear: e.target.value })} /></label>
                <label>To <input inputMode="numeric" value={edits[r.id].endYear} disabled={edits[r.id].current} onChange={(e) => setEdit(r.id, { endYear: e.target.value })} /></label>
                <label className="inline"><input type="checkbox" checked={edits[r.id].current} onChange={(e) => setEdit(r.id, { current: e.target.checked })} /> I still work here</label>
                <button type="button" className="pill" onClick={() => setEditing(undefined)}>Done</button>
              </div>
            ) : (
              <div className="claim-role">
                <div>
                  <b>{r.companyName}</b> {r.kind === 'founder' && <span className="tag">founder</span>} {r.kind === 'education' && <span className="tag">studied</span>}
                  <div className="muted small">{[edits[r.id].title || r.titles[0], years({ startYear: Number(edits[r.id].startYear) || undefined, endYear: Number(edits[r.id].endYear) || undefined, current: edits[r.id].current })].filter(Boolean).join(' · ')}</div>
                </div>
                <div className="claim-actions">
                  <button type="button" className="pill" onClick={() => setEditing(r.id)} aria-label={`Edit ${r.companyName}`}>Edit</button>
                  <button type="button" className="pill" onClick={() => setRemoved((s) => new Set(s).add(r.id))} aria-label={`Remove ${r.companyName}`}>Not me</button>
                </div>
              </div>
            )}
          </li>
        ))}
        {kept.length === 0 && <li className="muted">No roles yet. Add your jobs below.</li>}
      </ul>
      {removed.size > 0 && <p className="small muted">{removed.size} removed. <button type="button" className="link" onClick={() => setRemoved(new Set())}>Undo</button></p>}

      <h2>Add a job</h2>
      <datalist id="companies">{draft.companies.map((c) => <option key={c.id} value={c.name} />)}</datalist>
      {add.map((j, i) => (
        <div className="claim-edit" key={i}>
          <label>Company <input list="companies" value={j.company} onChange={(e) => setJob(i, { company: e.target.value })} placeholder="Start typing" /></label>
          <label>Title <input value={j.title} onChange={(e) => setJob(i, { title: e.target.value })} /></label>
          <label>Role
            <select value={j.kind} onChange={(e) => setJob(i, { kind: e.target.value as NewJob['kind'] })}>
              <option value="employee">Worked here</option>
              <option value="founder">Co-founded</option>
              <option value="education">Studied here</option>
            </select>
          </label>
          <label>From <input inputMode="numeric" value={j.startYear ?? ''} onChange={(e) => setJob(i, { startYear: Number(e.target.value) || undefined })} /></label>
          <label>To <input inputMode="numeric" disabled={j.current} value={j.endYear ?? ''} onChange={(e) => setJob(i, { endYear: Number(e.target.value) || undefined })} /></label>
          <label className="inline"><input type="checkbox" checked={j.current} onChange={(e) => setJob(i, { current: e.target.checked })} /> Current</label>
          <button type="button" className="pill" onClick={() => setAdd((a) => a.filter((_, k) => k !== i))}>Remove</button>
        </div>
      ))}
      <p><button type="button" className="pill" onClick={() => setAdd((a) => [...a, blankJob()])}>+ Add a job</button></p>
      {add.length > 0 && <p className="small muted">New jobs show once a coworker or founder confirms them.</p>}

      <h2>About you</h2>
      <label className="claim-field">Headline <input value={headline} maxLength={300} onChange={(e) => setHeadline(e.target.value)} /></label>
      <label className="claim-field">Location <input value={location} maxLength={120} onChange={(e) => setLocation(e.target.value)} /></label>

      <p><button type="button" className="cta" disabled={busy} onClick={() => void confirm()}>{busy ? 'Saving…' : 'Confirm my profile'}</button></p>
      <p className="small muted">You can leave any time: nothing is saved until you press confirm. This link expires {new Date(draft.expiresAt).toLocaleDateString()}.</p>
    </main>
  )
}

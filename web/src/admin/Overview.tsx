import { useEffect, useState } from 'react'
import { api, type Overview as Data } from '../lib/admin'

export default function Overview({ goImport, goPeople }: { goImport: () => void; goPeople: () => void }) {
  const [data, setData] = useState<Data>()
  const [error, setError] = useState<string>()
  const [publishing, setPublishing] = useState(false)
  const [done, setDone] = useState<string>()
  const [mailNote, setMailNote] = useState<string>()
  const load = () => api.overview().then(setData, (e: Error) => setError(e.message))
  useEffect(() => void load(), [])

  const shown = data ? data.people - data.hidden : 0
  const publish = async () => {
    const ok = window.confirm(
      `Publish the public map now?\n\n${shown} ${shown === 1 ? 'person is' : 'people are'} shown and will appear on the live site for everyone. Hidden people never appear.`,
    )
    if (!ok) return
    setPublishing(true)
    try {
      const r = await api.publish()
      setDone(`Published ${r.people} people, ${r.companies} companies.`)
      await load()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setPublishing(false)
    }
  }

  return (
    <div>
      <h1>Overview</h1>
      {error && <p className="alert">{error}</p>}
      {!data ? <p>Loading…</p> : (
        <>
          <ul className="stats-row">
            <li><b>{data.people}</b> people</li>
            <li><b>{data.hidden}</b> hidden from the public</li>
            <li><b>{data.companies}</b> companies</li>
            <li><b>{data.roles}</b> roles</li>
            <li><b>{data.hires}</b> hire links</li>
          </ul>
          <div className="actions">
            <button type="button" className="cta" onClick={goImport}>Import LinkedIn PDFs</button>
            <button type="button" className="pill" onClick={goPeople}>Choose who is shown</button>
          </div>
          <h2>Public map</h2>
          <p>
            {data.published
              ? `Last published ${new Date(data.published.generatedAt).toLocaleString()} with ${data.published.people} people.`
              : 'Nothing has been published yet, so the live site shows the made-up sample network.'}
          </p>
          <p className="muted">
            Imported profiles start hidden. Nothing reaches the live site until you show people (People tab) and publish here, and at launch unclaimed people are only counted, never named.
          </p>
          <button type="button" className="pill danger" disabled={publishing || shown === 0} onClick={() => void publish()}>
            {publishing ? 'Publishing…' : `Publish public map (${shown} shown)`}
          </button>
          {done && <p role="status">{done}</p>}
          <h2>Email</h2>
          <p className="muted">Founder-tag referral emails go out from hello@mail.waterlooroots.ca. Send yourself a sample to check the domain, the key and the mailing address.</p>
          <button
            type="button"
            className="pill"
            onClick={() => {
              setMailNote('Sending…')
              api.sendTestEmail().then((r) => setMailNote(`Sent to ${r.sentTo}. Check the inbox (and spam).`), (e: Error) => setMailNote(e.message))
            }}
          >
            Send me a test email
          </button>
          {mailNote && <p role="status">{mailNote}</p>}
        </>
      )}
    </div>
  )
}

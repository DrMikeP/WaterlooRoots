import { useState } from 'react'
import { api, type Overview } from '../lib/admin'

/** Publishing rebuilds the public map from the database. Approving anything never does this by itself. */
export default function Publish({ data, refresh }: { data: Overview | undefined; refresh: () => void }) {
  const [publishing, setPublishing] = useState(false)
  const [done, setDone] = useState<string>()
  const [error, setError] = useState<string>()
  const shown = data ? data.people - data.hidden : 0
  const publish = async () => {
    const ok = window.confirm(`Publish the public map now?\n\n${shown} ${shown === 1 ? 'person is' : 'people are'} shown and will appear on the live site for everyone. Hidden people never appear.`)
    if (!ok) return
    setPublishing(true)
    setError(undefined)
    try {
      const r = await api.publish()
      setDone(`Published ${r.people} people, ${r.companies} companies.`)
      refresh()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setPublishing(false)
    }
  }
  return (
    <div>
      <h1>Publish</h1>
      {error && <p className="alert">{error}</p>}
      {!data ? <p>Loading…</p> : (
        <>
          <p>
            {data.published
              ? `Last published ${new Date(data.published.generatedAt).toLocaleString()} with ${data.published.people} people.`
              : 'Nothing has been published yet, so the live site shows the made-up sample network.'}
          </p>
          <p>{data.notLive > 0 ? `${data.notLive} records changed since then and are not live yet.` : 'Everything approved is live.'}</p>
          <p className="muted">Imported profiles start hidden. Nothing reaches the live site until you show people (People) and publish here, and at launch unclaimed people are only counted, never named.</p>
          <button type="button" className="pill publish" disabled={publishing || shown === 0} onClick={() => void publish()}>
            {publishing ? 'Publishing…' : `Publish public map (${shown} shown)`}
          </button>
          {done && <p role="status">{done}</p>}
        </>
      )}
    </div>
  )
}

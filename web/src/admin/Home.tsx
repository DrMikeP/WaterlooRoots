import type { Overview } from '../lib/admin'
import type { Page } from './AdminApp'

/** What needs you right now, and what is live. */
export default function Home({ data, go }: { data: Overview | undefined; go: (p: Page) => void }) {
  if (!data) return <div><h1>Home</h1><p>Loading…</p></div>
  const shown = data.people - data.hidden
  const cards: { page: Page; n: number; title: string; hint: string }[] = [
    { page: 'research', n: data.toReview, title: data.toReview === 1 ? 'batch to review' : 'batches to review', hint: 'Research waiting for your approval' },
    { page: 'people', n: data.requests, title: data.requests === 1 ? 'request to be added' : 'requests to be added', hint: 'Visitors who say they were part of a company' },
    { page: 'publish', n: data.notLive, title: data.notLive === 1 ? 'change not live yet' : 'changes not live yet', hint: 'Approved, but not on the public map' },
    { page: 'companies', n: data.missingFacts, title: data.missingFacts === 1 ? 'company has no founding year' : 'companies have no founding year', hint: 'Copy the research brief on the Research page to fill these' },
  ]
  return (
    <div>
      <h1>Home</h1>
      <div className="admin-cards">
        {cards.map((c) => (
          <button key={c.page} type="button" className={`admin-card${c.n ? ' todo' : ''}`} onClick={() => go(c.page)}>
            <b>{c.n}</b>
            <span>{c.title}</span>
            <small className="muted">{c.hint}</small>
          </button>
        ))}
      </div>
      <h2>On the public map</h2>
      <ul className="stats-row">
        <li><b>{shown}</b> people shown</li>
        <li><b>{data.hidden}</b> hidden</li>
        <li><b>{data.companies}</b> companies</li>
        <li><b>{data.roles}</b> roles</li>
      </ul>
      <p className="muted">
        {data.published ? `Last published ${new Date(data.published.generatedAt).toLocaleString()}.` : 'Nothing has been published yet, so the live site shows the made-up sample network.'}
      </p>
    </div>
  )
}

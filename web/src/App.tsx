import { useEffect, useState } from 'react'
import NetworkMap from './graph/NetworkMap'
import type { GraphData } from './graph/types'
import { app } from './lib/firebase'

declare global {
  interface Window {
    __GRAPH__?: GraphData
  }
}

// Phase 2: the map renders from a graph built by the LinkedIn importer.
// A private test build embeds it as window.__GRAPH__; later it will come from Firestore.
async function loadGraph(): Promise<GraphData | null> {
  if (window.__GRAPH__) return window.__GRAPH__
  try {
    const res = await fetch('/graph.json')
    if (!res.ok || !res.headers.get('content-type')?.includes('json')) return null
    return (await res.json()) as GraphData
  } catch {
    return null
  }
}

export default function App() {
  const [graph, setGraph] = useState<GraphData | null | undefined>(window.__GRAPH__)

  useEffect(() => {
    if (graph === undefined) loadGraph().then(setGraph)
  }, [graph])

  if (graph) {
    return (
      <div className="app">
        <header className="topbar">
          <b>Waterloo Roots</b>
          <span className="muted small">
            {graph.people.length} people · {graph.companies.length} companies
          </span>
        </header>
        <NetworkMap data={graph} />
      </div>
    )
  }

  return (
    <main className="landing">
      <h1>Waterloo Roots</h1>
      <p className="tagline">Every company has a root node.</p>
      <p>
        A map of how Waterloo tech founders are connected: who co-founded with whom, who
        hired whom, and which companies grew out of which.
      </p>
      <p className="status">Coming soon · project {app.options.projectId}</p>
    </main>
  )
}

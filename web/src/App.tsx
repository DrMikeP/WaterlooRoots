import { useEffect, useState } from 'react'
import NetworkMap from './graph/NetworkMap'
import { useRoute } from './lib/route'
import Claim from './claim/Claim'
import AddMyself from './claim/AddMyself'
import Me from './claim/Me'
import Team from './claim/Team'
import AdminApp from './admin/AdminApp'
import Home from './tree/Home'
import type { GraphData } from './graph/types'
import { app } from './lib/firebase'
import { stressGraph } from './lib/stress'

declare global {
  interface Window {
    __GRAPH__?: GraphData
  }
}

// The front page is the company family tree (docs/PRODUCT_SPEC.md §4.1). It reads the public
// snapshot at /graph.json; until the database is loaded it shows the public-source seed snapshot
// (docs/seed/waterloo, rebuilt with `node lib/cli/seedImport.js docs/seed/waterloo/seed-v*.json --out web/public/seed-graph.json`),
// and only if that is missing, made-up sample data.
// A private test build can embed a graph as window.__GRAPH__.
async function loadGraph(): Promise<GraphData | null> {
  if (window.__GRAPH__) return window.__GRAPH__
  if (new URLSearchParams(location.search).get('data') === 'stress') return stressGraph()
  for (const url of ['/graph.json', '/seed-graph.json', '/sample-graph.json']) {
    try {
      const res = await fetch(url)
      if (!res.ok || !res.headers.get('content-type')?.includes('json')) continue
      return (await res.json()) as GraphData
    } catch {
      // try the next source
    }
  }
  return null
}

export default function App() {
  const [graph, setGraph] = useState<GraphData | null | undefined>(window.__GRAPH__)
  const [route] = useRoute()

  useEffect(() => {
    if (graph === undefined) loadGraph().then(setGraph)
  }, [graph])

  if (route.path === '/add') return <AddMyself graph={graph ?? null} params={route.params} />
  if (route.path === '/me') return <Me />
  if (route.path === '/me/team') return <Team />
  if (route.path.startsWith('/claim/')) return <Claim token={route.path.slice('/claim/'.length).replace(/\/+$/, '')} />
  if (route.path === '/admin' || route.path.startsWith('/admin/')) return <AdminApp />
  if (graph && route.path === '/people') {
    return (
      <div className="app">
        <header className="topbar">
          <a href="/"><b>Waterloo Roots</b></a>
          <span className="muted small">
            {graph.people.length} people · {graph.companies.length} companies
          </span>
        </header>
        <NetworkMap data={graph} />
      </div>
    )
  }
  if (graph) return <Home data={graph} />
  if (graph === undefined) return <p className="landing">Loading…</p>

  return (
    <main className="landing">
      <h1>Waterloo Roots</h1>
      <p className="tagline">The family tree of Waterloo tech.</p>
      <p className="status">Coming soon · project {app.options.projectId}</p>
    </main>
  )
}

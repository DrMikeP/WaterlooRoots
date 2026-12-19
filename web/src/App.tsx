import { app } from './lib/firebase'

export default function App() {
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

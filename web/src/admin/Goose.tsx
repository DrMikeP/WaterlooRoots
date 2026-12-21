import { useEffect, useRef, useState } from 'react'
import { api, type GooseInfo } from '../lib/admin'

/** Runs Goose (Claude with web search) on organizations that lack facts. Its findings, with sources, go to the Research queue below. */
export default function Goose({ onFinished }: { onFinished: () => void }) {
  const [info, setInfo] = useState<GooseInfo>()
  const [size, setSize] = useState(10)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const finished = useRef(onFinished)
  useEffect(() => {
    finished.current = onFinished
  })
  const load = () => api.gooseRuns().then(setInfo, (e: Error) => setError(e.message))
  useEffect(() => void load(), [])
  const latest = info?.runs[0]
  const running = busy || latest?.status === 'running'
  // While a run is going, ask for its progress every few seconds.
  useEffect(() => {
    if (!running) return
    const t = setInterval(() => void load(), 3000)
    return () => clearInterval(t)
  }, [running])
  const start = async () => {
    setError(undefined)
    setBusy(true)
    try {
      await api.runGoose(size)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
      await load()
      finished.current()
    }
  }
  return (
    <div>
      <h3>Goose research</h3>
      <p className="muted">
        Goose looks up founding year, headquarters, peak headcount, closing year and venture funding for organizations that lack them, using web search. It never uses LinkedIn, and everything it finds goes to the Research queue below with its sources.
        {info && ` ${info.gaps} organizations have gaps. Limit ${info.dailyLimit} lookups a day.`}
      </p>
      {error && <p className="alert" role="alert">{error}</p>}
      <div className="actions">
        <label>
          Batch size{' '}
          <select value={size} disabled={running} onChange={(e) => setSize(Number(e.target.value))}>
            {(info?.batchSizes ?? [5, 10, 20]).map((n) => <option key={n} value={n}>{n} organizations</option>)}
          </select>
        </label>
        <button type="button" className="cta" disabled={running || info?.gaps === 0} onClick={() => void start()}>{running ? 'Goose is researching…' : 'Run Goose research'}</button>
      </div>
      {latest && (
        <div role="status" aria-live="polite">
          <p>
            {latest.status === 'running' ? <progress max={latest.total || 1} value={latest.done} aria-label="Goose progress" /> : null}{' '}
            {latest.status === 'running' ? `${latest.done} of ${latest.total} looked up` : latest.message}
            <span className="muted small"> · started {new Date(latest.startedAt).toLocaleString()}{latest.failed ? ` · ${latest.failed} failed` : ''}</span>
          </p>
          {latest.log.length > 0 && <ul className="muted small">{latest.log.map((l, i) => <li key={i}>{l}</li>)}</ul>}
        </div>
      )}
    </div>
  )
}

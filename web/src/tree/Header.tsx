import { useId, useState } from 'react'
import type { TreeModel } from './model'

export default function Header({
  t, theme, onTheme, onPick, onHome,
}: {
  t: TreeModel | null
  theme: 'light' | 'dark'
  onTheme: () => void
  onPick: (r: { type: 'company' | 'person'; id: string }) => void
  onHome: () => void
}) {
  const [q, setQ] = useState('')
  const [open, setOpen] = useState(false)
  const listId = useId()
  const hits = t ? t.search(q) : []
  return (
    <header className="site-header">
      <a className="brand" href="/" onClick={(e) => {
          e.preventDefault()
          onHome()
        }}>
        Waterloo <span>Roots</span>
      </a>
      <span className="tagline-inline">How Waterloo's tech companies grew out of each other</span>
      <div className="search" role="search">
        <input
          type="search"
          placeholder="Find a person or company"
          aria-label="Find a person or company"
          aria-controls={listId}
          value={q}
          onChange={(e) => {
            setQ(e.target.value)
            setOpen(true)
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 150)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && hits[0]) {
              onPick(hits[0])
              setQ('')
              setOpen(false)
            }
            if (e.key === 'Escape') setOpen(false)
          }}
        />
        {open && hits.length > 0 && (
          <ul id={listId} className="results">
            {hits.map((h) => (
              <li key={`${h.type}-${h.id}`}>
                <button type="button" onMouseDown={() => {
                    onPick(h)
                    setQ('')
                    setOpen(false)
                  }}>
                  {h.label} <span className="muted small">{h.type}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <button type="button" className="pill" onClick={onTheme}>{theme === 'light' ? 'Dark mode' : 'Light mode'}</button>
      <button type="button" className="cta" disabled title="Invitation requests open soon">Request an invitation</button>
    </header>
  )
}

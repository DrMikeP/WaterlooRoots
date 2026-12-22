import { useState } from 'react'
import { sendYearSuggestion } from '../lib/addMyself'

/** Offered on a company with no founding year. The suggestion waits for an admin; nothing changes on the map until it is accepted and published. */
export default function SuggestYear({ companyId }: { companyId: string }) {
  const [open, setOpen] = useState(false)
  const [year, setYear] = useState('')
  const [source, setSource] = useState('')
  const [bot, setBot] = useState('')
  const [note, setNote] = useState<string>()
  if (note && !open) return <p className="muted small" role="status">{note}</p>
  if (!open) return <p><button type="button" className="pill" onClick={() => setOpen(true)}>Suggest the founding year</button></p>
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        sendYearSuggestion({ companyId, year: Number(year), ...(source.trim() && { source: source.trim() }), website: bot }).then(
          () => { setOpen(false); setNote('Thanks. We will check it before it appears on the map.') },
          (err: Error) => setNote(err.message),
        )
      }}
    >
      <label>Year founded <input required inputMode="numeric" pattern="[0-9]{4}" maxLength={4} value={year} onChange={(e) => setYear(e.target.value)} /></label>{' '}
      <label>Public link that says so (not LinkedIn) <input type="url" placeholder="https://" value={source} onChange={(e) => setSource(e.target.value)} /></label>
      <input name="website" tabIndex={-1} autoComplete="off" aria-hidden="true" value={bot} onChange={(e) => setBot(e.target.value)} style={{ position: 'absolute', left: '-9999px' }} />{' '}
      <button type="submit" className="cta">Send</button> <button type="button" className="pill" onClick={() => setOpen(false)}>Cancel</button>
      {note && <p className="alert" role="alert">{note}</p>}
    </form>
  )
}

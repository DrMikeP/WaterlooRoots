import { useEffect, useState } from 'react'
import { api } from '../lib/admin'

export default function Settings({ me }: { me: string }) {
  const [emails, setEmails] = useState<string[]>([])
  const [error, setError] = useState<string>()
  const load = () => api.admins().then(setEmails, (e: Error) => setError(e.message))
  useEffect(() => void load(), [])

  const remove = async (email: string) => {
    if (!window.confirm(`Remove ${email} as an admin? They are signed out right away.`)) return
    setError(undefined)
    try {
      await api.removeAdmin(email)
      await load()
    } catch (e) {
      setError((e as Error).message)
    }
  }

  return (
    <div>
      <h1>Settings</h1>
      <h2>Admins</h2>
      <p className="muted">To add an admin, run scripts/gcp/add-admin.sh in Cloud Shell (docs/SETUP.md). Removing takes effect immediately.</p>
      {error && <p className="alert">{error}</p>}
      <table className="admin-table">
        <thead><tr><th>Email</th><th /></tr></thead>
        <tbody>
          {emails.map((e) => (
            <tr key={e}>
              <td>{e}{e === me.toLowerCase() && ' (you)'}</td>
              <td>{e !== me.toLowerCase() && <button type="button" className="pill" onClick={() => void remove(e)}>Remove admin</button>}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <Email />
    </div>
  )
}

function Email() {
  const [note, setNote] = useState<string>()
  return (
    <>
      <h2>Email</h2>
      <p className="muted">Founder-tag referral emails go out from hello@mail.waterlooroots.ca. Send yourself a sample to check the domain, the key and the mailing address.</p>
      <button
        type="button"
        className="pill"
        onClick={() => {
          setNote('Sending…')
          api.sendTestEmail().then((r) => setNote(`Sent to ${r.sentTo}. Check the inbox (and spam).`), (e: Error) => setNote(e.message))
        }}
      >
        Send me a test email
      </button>
      {note && <p role="status">{note}</p>}
    </>
  )
}

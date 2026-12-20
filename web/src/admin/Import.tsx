import { useState } from 'react'
import { api, type EventInput, type ImportInput, type ImportPreview, type ParsedProfileJson, type SuggestedEvent } from '../lib/admin'

const BATCH_BYTES = 6_000_000 // stays under the 10 MB request limit once base64-encoded

const toBase64 = (buf: ArrayBuffer) => {
  let s = ''
  const bytes = new Uint8Array(buf)
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(s)
}

/** Upload LinkedIn PDFs, review what was read, confirm co-founders, save privately. PDFs are read once and never stored. */
export default function Import() {
  const [profiles, setProfiles] = useState<ParsedProfileJson[]>([])
  const [errors, setErrors] = useState<{ name: string; message: string }[]>([])
  const [confirmed, setConfirmed] = useState<Set<string>>(new Set())
  const [events, setEvents] = useState<Map<string, EventInput>>(new Map())
  const [preview, setPreview] = useState<ImportPreview>()
  const [busy, setBusy] = useState<string>()
  const [error, setError] = useState<string>()
  const [saved, setSaved] = useState<string>()

  const input = (conf = confirmed, ev = events): ImportInput => ({
    profiles,
    confirmedFounders: [...conf].map((k) => {
      const [person, company] = k.split('|')
      return { person, company }
    }),
    events: [...ev.values()],
  })
  const refresh = async (p = profiles) => {
    if (!p.length) return setPreview(undefined)
    setPreview(await api.preview({ ...input(), profiles: p }))
  }
  const eventKey = (e: SuggestedEvent) => `${e.companyId}|${e.intoCompanyId ?? e.intoName ?? ''}|${e.year}`
  const toggleEvent = async (e: SuggestedEvent) => {
    const next = new Map(events)
    const k = eventKey(e)
    if (next.has(k)) next.delete(k)
    else next.set(k, { kind: 'acquisition', companyId: e.companyId, ...(e.intoCompanyId && { intoCompanyId: e.intoCompanyId }), ...(!e.intoCompanyId && e.intoName && { intoName: e.intoName }), year: e.year })
    setEvents(next)
    setPreview(await api.preview(input(confirmed, next)))
  }

  const onFiles = async (files: FileList | null) => {
    if (!files?.length) return
    setError(undefined)
    setSaved(undefined)
    setBusy('Reading PDFs…')
    try {
      const all = [...files]
      const found: ParsedProfileJson[] = [...profiles]
      const errs: { name: string; message: string }[] = []
      let batch: { name: string; data: string }[] = []
      let size = 0
      const flush = async () => {
        if (!batch.length) return
        const r = await api.parsePdfs(batch)
        for (const p of r.profiles) if (!found.some((x) => x.linkedinUrl && x.linkedinUrl === p.linkedinUrl)) found.push(p)
        errs.push(...r.errors)
        batch = []
        size = 0
      }
      for (const f of all) {
        const data = toBase64(await f.arrayBuffer())
        if (size + data.length > BATCH_BYTES) await flush()
        batch.push({ name: f.name, data })
        size += data.length
      }
      await flush()
      setProfiles(found)
      setErrors(errs)
      await refresh(found)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(undefined)
    }
  }

  const toggleFounder = async (key: string) => {
    const next = new Set(confirmed)
    if (next.has(key)) next.delete(key)
    else next.add(key)
    setConfirmed(next)
    setPreview(await api.preview(input(next)))
  }

  const save = async () => {
    setBusy('Saving…')
    setError(undefined)
    try {
      const r = await api.save(input())
      setSaved(`Saved ${r.people} people (${r.written} records), hidden from the public map. ${r.skipped.length ? `Skipped: ${r.skipped.join('; ')}` : ''}`)
      setProfiles([])
      setPreview(undefined)
      setConfirmed(new Set())
      setEvents(new Map())
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(undefined)
    }
  }

  return (
    <div>
      <h1>Import LinkedIn profiles</h1>
      <p className="muted">
        Drop LinkedIn "Save to PDF" files. Each PDF is read once on the server and then discarded; it is never stored. Imported people start hidden from the public map.
      </p>
      <label className="drop">
        <input type="file" accept="application/pdf" multiple disabled={!!busy} onChange={(e) => void onFiles(e.target.files)} />
        <span>Choose PDFs</span>
      </label>
      {busy && <p role="status">{busy}</p>}
      {error && <p className="alert">{error}</p>}
      {saved && <p role="status" className="ok">{saved}</p>}
      {errors.length > 0 && (
        <ul className="alert">{errors.map((e) => <li key={e.name}>{e.name}: {e.message}</li>)}</ul>
      )}

      {preview && (
        <>
          <h2>Review</h2>
          <ul className="stats-row">
            <li><b>{preview.counts.people}</b> people</li>
            <li><b>{preview.counts.companies}</b> companies</li>
            <li><b>{preview.counts.institutions}</b> institutions</li>
            <li><b>{preview.counts.coFounderLinks}</b> co-founder links</li>
            <li><b>{preview.counts.suggestedHires}</b> suggested hires (kept private until confirmed)</li>
          </ul>

          {preview.possibleFounders.length > 0 && (
            <fieldset>
              <legend>Were these people co-founders?</legend>
              <p className="muted small">Their title is a top role and they joined around the founding, but it doesn't say "founder". Tick the ones who were.</p>
              {preview.possibleFounders.map((p) => {
                const key = `${p.personId}|${p.companyId}`
                return (
                  <label key={key} className="check">
                    <input type="checkbox" checked={confirmed.has(key)} onChange={() => void toggleFounder(key)} /> {p.personName} at {p.companyName}
                  </label>
                )
              })}
            </fieldset>
          )}

          {(preview.suggestedEvents.length > 0 || events.size > 0) && (
            <fieldset>
              <legend>Were these companies acquired?</legend>
              <p className="muted small">
                The profiles suggest these deals. When confirmed, people who stayed on count as one continuous tenure and the buyer is not treated as a root of what they founded later. Nothing changes until you tick it.
              </p>
              {[...preview.suggestedEvents, ...[...events.values()].filter((v) => !preview.suggestedEvents.some((s) => eventKey(s) === `${v.companyId}|${v.intoCompanyId ?? v.intoName ?? ''}|${v.year}`)).map((v) => ({ ...v, kind: 'acquisition' as const, companyName: v.companyId, intoCompanyName: v.intoCompanyId ?? v.intoName ?? '', source: '', evidence: '' }))].map((e) => (
                <label key={eventKey(e)} className="check">
                  <input type="checkbox" checked={events.has(eventKey(e))} onChange={() => void toggleEvent(e)} /> {e.companyName} was acquired by {e.intoCompanyName} in {e.year}
                  {e.evidence && <span className="muted small"> ({e.evidence})</span>}
                </label>
              ))}
            </fieldset>
          )}

          <h3>What was read</h3>
          <ul className="review-people">
            {profiles.map((p) => (
              <li key={p.linkedinUrl ?? p.name}>
                <details>
                  <summary><b>{p.name}</b> · {p.roles.length} roles{p.warnings.length ? ` · ${p.warnings.length} warning${p.warnings.length > 1 ? 's' : ''}` : ''}</summary>
                  <ul className="small">
                    {p.roles.map((r, i) => <li key={i}>[{r.kind}] {r.title} at {r.company} ({r.start?.year ?? '?'}–{r.current ? 'now' : (r.end?.year ?? '?')})</li>)}
                    {p.education.map((e, i) => <li key={`e${i}`}>[education] {e.school}{e.degree ? `, ${e.degree}` : ''}</li>)}
                    {p.warnings.map((w, i) => <li key={`w${i}`} className="alert">{w}</li>)}
                  </ul>
                </details>
              </li>
            ))}
          </ul>
          {preview.report.length > 0 && (
            <details>
              <summary>Company matches and notes ({preview.report.length})</summary>
              <ul className="small">{preview.report.map((r, i) => <li key={i}>{r}</li>)}</ul>
            </details>
          )}
          <button type="button" className="cta" disabled={!!busy} onClick={() => void save()}>Save {preview.counts.people} people (hidden)</button>
        </>
      )}
    </div>
  )
}

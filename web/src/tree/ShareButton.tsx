import { useState } from 'react'

/** Shares the preview-card link (`/share/<slug>`), using the phone's share sheet when there is one. */
export default function ShareButton({ slug, title }: { slug: string; title: string }) {
  const [copied, setCopied] = useState(false)
  const url = `${window.location.origin}/share/${slug}`
  const share = async () => {
    try {
      if (navigator.share) {
        await navigator.share({ title: `${title} · Waterloo Roots`, url })
        return
      }
      await navigator.clipboard.writeText(url)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      /* the person closed the share sheet */
    }
  }
  return (
    <button type="button" className="pill share-btn" onClick={() => void share()} aria-live="polite">
      {copied ? 'Link copied' : 'Share'}
    </button>
  )
}

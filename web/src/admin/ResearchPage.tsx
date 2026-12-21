import { useState } from 'react'
import ApiKeys from './ApiKeys'
import Import from './Import'
import Tabs from './Tabs'

/** Research: every way data comes in, and the queue where it is reviewed. */
export default function ResearchPage({ toReview }: { toReview: number }) {
  const [tab, setTab] = useState<'review' | 'pdfs'>('review')
  return (
    <div>
      <h1>Research</h1>
      <Tabs tabs={[{ id: 'review', label: 'Review, upload and API keys', badge: toReview }, { id: 'pdfs', label: 'Import LinkedIn PDFs' }]} value={tab} onChange={setTab} />
      {tab === 'review' ? <ApiKeys /> : <Import />}
    </div>
  )
}

import { useState } from 'react'
import AddRequests from './AddRequests'
import People from './People'
import Tabs from './Tabs'

/** People: everyone in the database, and visitors who asked to be added. */
export default function PeoplePage({ requests, initial = 'everyone' }: { requests: number; initial?: 'everyone' | 'requests' }) {
  const [tab, setTab] = useState<'everyone' | 'requests'>(initial)
  return (
    <div>
      <Tabs tabs={[{ id: 'everyone', label: 'Everyone' }, { id: 'requests', label: 'Requests to be added', badge: requests }]} value={tab} onChange={setTab} />
      {tab === 'everyone' ? <People /> : <AddRequests />}
    </div>
  )
}

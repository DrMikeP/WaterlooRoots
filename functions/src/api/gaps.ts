import type { Firestore } from 'firebase-admin/firestore'
import { findGaps } from '../seed/goose.js'

/** Organizations in the live database that still lack facts, most-missing first. */
export async function loadGaps(db: Firestore) {
  const snap = await db.collection('companies').get()
  return findGaps(
    snap.docs.map((d) => ({
      id: d.id,
      name: String(d.get('name')),
      type: d.get('type') ?? 'company',
      status: d.get('status') ?? 'active',
      foundedYear: d.get('foundedYear'),
      hqCity: d.get('hqCity'),
      headcount: d.get('headcount') ? { peak: d.get('headcount'), source: 'db' } : undefined,
      endYear: d.get('endYear'),
      vc: d.get('status') ? { raised: false, source: 'db' } : undefined,
    })),
  )
}

/**
 * Import-to-database and public snapshot, against the local Firestore emulator.
 * Run with `npm run test:rules` (starts the emulator and sets FIRESTORE_EMULATOR_HOST).
 */
import { initializeApp } from 'firebase-admin/app'
import { getFirestore, type Firestore } from 'firebase-admin/firestore'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { buildGraph } from '../src/importer/buildGraph.js'
import { parseLinkedInProfile } from '../src/importer/linkedinPdf.js'
import { graphToRecords } from '../src/model/records.js'
import { loadRecords, publishGraph, saveRecords } from '../src/model/store.js'
import { profile } from '../test/fixtures.js'

let db: Firestore
const parse = (name: string, url: string, jobs: Parameters<typeof profile>[2]) => parseLinkedInProfile(profile(name, url, jobs))
const records = () =>
  graphToRecords(
    buildGraph([
      parse('Ada Example', 'ada-example', [['Maple Robotics Inc.', 'Co-Founder & CEO', '2010 - Present (16 years)']]),
      parse('Bo Sample', 'bo-sample', [['Maple Robotics Inc.', 'Co-Founder & CTO', '2010 - 2018 (8 years)']]),
      parse('Cy Test', 'cy-test', [['Maple Robotics Inc.', 'Software Engineer', '2012 - 2016 (4 years)']]),
    ]).graph,
    'import:test',
  )

beforeAll(() => {
  if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error('Run with the emulator: npm run test:rules')
  initializeApp({ projectId: 'demo-waterlooroots' })
  db = getFirestore()
})
beforeEach(async () => {
  for (const c of ['people', 'companies', 'roles', 'hires', 'publicGraph', 'companyEvents', 'funds', 'investments']) await db.recursiveDelete(db.collection(c))
})

describe('saveRecords', () => {
  it('writes people, companies, roles and hires, and reads them back', async () => {
    const r = records()
    const { written, skipped } = await saveRecords(db, r)
    expect(skipped).toEqual([])
    expect(written).toBe(r.people.size + r.companies.size + r.roles.size + r.hires.size)
    const back = await loadRecords(db)
    expect([...back.people.keys()].sort()).toEqual(['ada-example', 'bo-sample', 'cy-test'])
    expect(back.roles.size).toBe(r.roles.size)
    expect(back.hires.size).toBe(r.hires.size)
  })

  it('is safe to run twice: no duplicates', async () => {
    await saveRecords(db, records())
    await saveRecords(db, records())
    const back = await loadRecords(db)
    expect(back.people.size).toBe(3)
    expect(back.companies.size).toBe(1)
  })

  it('never overwrites a profile its owner has claimed', async () => {
    await saveRecords(db, records())
    await db.doc('people/ada-example').update({ status: 'founder', headline: 'Edited by Ada' })
    const { skipped } = await saveRecords(db, records())
    expect(skipped).toEqual(['people/ada-example (claimed by its owner)'])
    expect((await db.doc('people/ada-example').get()).get('headline')).toBe('Edited by Ada')
  })

  it('keeps edited company fields and never downgrades a confirmed hire', async () => {
    const r = records()
    await saveRecords(db, r)
    const companyId = [...r.companies.keys()][0]
    await db.doc(`companies/${companyId}`).update({ tagline: 'Edited tagline' })
    const hireKey = [...r.hires.keys()][0]
    await db.doc(`hires/${hireKey}`).update({ confirmed: true, confirmedBy: 'cy-test' })
    await saveRecords(db, records())
    expect((await db.doc(`companies/${companyId}`).get()).get('tagline')).toBe('Edited tagline')
    expect((await db.doc(`hires/${hireKey}`).get()).get('confirmed')).toBe(true)
  })
})

describe('publishGraph', () => {
  it('publishes confirmed data only; a hire appears after it is confirmed', async () => {
    const r = records()
    await saveRecords(db, r)
    const first = await publishGraph(db, { mode: 'all' })
    expect(first).toMatchObject({ people: 3, companies: 1 })
    let snap = JSON.parse((await db.doc('publicGraph/current').get()).get('json'))
    expect(snap.links.some((l: { kind: string }) => l.kind === 'hire' || l.kind === 'possible-hire')).toBe(false)

    await db.doc(`hires/${[...r.hires.keys()][0]}`).update({ confirmed: true })
    await publishGraph(db, { mode: 'all' })
    snap = JSON.parse((await db.doc('publicGraph/current').get()).get('json'))
    expect(snap.links.filter((l: { kind: string }) => l.kind === 'hire')).toHaveLength(1)
  })

  it('drops people hidden from the public', async () => {
    await saveRecords(db, records())
    await db.doc('people/bo-sample').update({ hiddenFromPublic: true })
    await publishGraph(db, { mode: 'all' })
    const snap = JSON.parse((await db.doc('publicGraph/current').get()).get('json'))
    expect(snap.people.map((p: { id: string }) => p.id)).not.toContain('bo-sample')
  })
})

describe('publishGraph in launch mode', () => {
  it('counts unclaimed people per company but never names them', async () => {
    await saveRecords(db, records())
    await db.doc('people/bo-sample').update({ status: 'network' })
    await publishGraph(db)
    const raw = (await db.doc('publicGraph/current').get()).get('json') as string
    const snap = JSON.parse(raw)
    expect(snap.people.map((p: { id: string }) => p.id)).toEqual(['bo-sample'])
    expect(snap.companies[0].stats.unclaimed).toBe(2)
    for (const name of ['Ada Example', 'Cy Test']) expect(raw).not.toContain(name)
    expect(snap.memberships.every((m: { personId: string }) => m.personId === 'bo-sample')).toBe(true)
  })
})

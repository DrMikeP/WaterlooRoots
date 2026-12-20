import { getFunctions, httpsCallable } from 'firebase/functions'
import { app } from './firebase'

const functions = getFunctions(app, 'northamerica-northeast2')
const call = <In, Out>(name: string) => httpsCallable<In, Out>(functions, name)

export interface DraftRole {
  id: string
  companyId: string
  companyName: string
  kind: string
  titles: string[]
  startYear?: number
  endYear?: number
  current: boolean
  confirmed: boolean
}
export interface Draft {
  name: string
  headline: string
  location: string
  expiresAt?: string
  roles: DraftRole[]
  companies: { id: string; name: string }[]
}
export interface NewJob {
  company: string
  title: string
  kind: 'employee' | 'founder' | 'education'
  startYear?: number
  endYear?: number
  current: boolean
}
export interface Submission {
  headline?: string
  location?: string
  removeRoleIds: string[]
  edits: Record<string, { titles?: string[]; startYear?: number; endYear?: number | null; current?: boolean }>
  add: NewJob[]
}

export const claimApi = {
  draft: (token: string) => call<{ token: string }, Draft>('claimDraft')({ token }).then((r) => r.data),
  submit: (token: string, submission: Submission) => call<{ token: string; submission: Submission }, { personId: string }>('claimSubmit')({ token, submission }).then((r) => r.data),
}

export interface RoleEdit {
  title: string
  startYear: string
  endYear: string
  current: boolean
}

/** Turns what the person changed on screen into the smallest submission: only real differences are sent. */
export function buildSubmission(
  draft: Draft,
  state: { headline: string; location: string; removed: Set<string>; edits: Record<string, RoleEdit>; add: NewJob[] },
): Submission {
  const sub: Submission = { removeRoleIds: [...state.removed], edits: {}, add: state.add.filter((j) => j.company.trim()) }
  if (state.headline !== draft.headline) sub.headline = state.headline
  if (state.location !== draft.location) sub.location = state.location
  for (const r of draft.roles) {
    const e = state.edits[r.id]
    if (!e || state.removed.has(r.id)) continue
    const edit: Submission['edits'][string] = {}
    const title = e.title.trim()
    if (title !== (r.titles[0] ?? '')) edit.titles = title ? [title, ...r.titles.slice(1)] : r.titles.slice(1)
    const start = e.startYear ? Number(e.startYear) : undefined
    if (start !== undefined && start !== r.startYear) edit.startYear = start
    if (e.current !== r.current) edit.current = e.current
    const end = e.current ? null : e.endYear ? Number(e.endYear) : null
    if ((end ?? undefined) !== r.endYear) edit.endYear = end
    if (Object.keys(edit).length) sub.edits[r.id] = edit
  }
  return sub
}

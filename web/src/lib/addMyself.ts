import { getFunctions, httpsCallable } from 'firebase/functions'
import { app } from './firebase'

const KEY = 'waterloo-roots-member'

/** Set once someone has signed in with a claimed profile, so "Add myself" is not offered to them. */
export const markKnownMember = () => {
  try {
    localStorage.setItem(KEY, '1')
  } catch {
    /* private mode: they will just see the link */
  }
}
export const isKnownMember = () => {
  try {
    return localStorage.getItem(KEY) === '1'
  } catch {
    return false
  }
}

/** Link to the "add myself" form for a company, or for a move between two organizations. */
export const addMyselfHref = (what: { company: string } | { from: string; to: string }) => `/add?${new URLSearchParams(what).toString()}`

export interface AddRequestInput {
  name: string
  email: string
  note: string
  linkedinUrl?: string
  companyId?: string
  fromId?: string
  toId?: string
  /** Hidden field: real people leave it empty. */
  website?: string
}
export const sendAddRequest = (input: AddRequestInput) => httpsCallable<AddRequestInput, { ok: true }>(getFunctions(app, 'northamerica-northeast2'), 'addMyself')(input).then((r) => r.data)

export const sendYearSuggestion = (input: { companyId: string; year: number; source?: string; website?: string }) =>
  httpsCallable<typeof input, { ok: true }>(getFunctions(app, 'northamerica-northeast2'), 'suggestFoundingYear')(input).then((r) => r.data)

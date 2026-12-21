import { markKnownMember } from './addMyself'
import { isSignInWithEmailLink, onIdTokenChanged, sendSignInLinkToEmail, signInWithEmailLink, signOut, type User } from 'firebase/auth'
import { getFunctions, httpsCallable } from 'firebase/functions'
import { useEffect, useState } from 'react'
import type { Draft, Submission } from './claim'
import { auth } from './admin'
import { app } from './firebase'

const functions = getFunctions(app, 'northamerica-northeast2')
const call = <In, Out>(name: string) => httpsCallable<In, Out>(functions, name)
const EMAIL_KEY = 'memberSignInEmail'

export const memberApi = {
  draft: () => call<void, Draft>('meDraft')().then((r) => r.data),
  submit: (submission: Submission) => call<{ submission: Submission }, { personId: string }>('meSubmit')({ submission }).then((r) => r.data),
  link: (token: string) => call<{ token: string }, { personId: string; tier: string }>('claimLink')({ token }).then((r) => r.data),
}

/** Sends the one-tap sign-in link. A claim token rides along so the account gets tied to the claimed profile. */
export async function sendMemberLink(email: string, claimToken?: string) {
  const url = `${window.location.origin}/me${claimToken ? `?link=${encodeURIComponent(claimToken)}` : ''}`
  await sendSignInLinkToEmail(auth, email, { url, handleCodeInApp: true })
  localStorage.setItem(EMAIL_KEY, email)
}

export type MemberState =
  | { status: 'loading' }
  | { status: 'signed-out' }
  | { status: 'no-profile'; user: User }
  | { status: 'member'; user: User; personId: string }

/** Member sign-in: email link; a `?link=<claim token>` on the return URL ties the account to a profile once. */
export function useMember() {
  const [state, setState] = useState<MemberState>({ status: 'loading' })
  const [message, setMessage] = useState<string>()

  useEffect(() => {
    let cancelled = false
    const settle = async (user: User | null) => {
      if (!user) return setState({ status: 'signed-out' })
      let token = await user.getIdTokenResult()
      const link = new URLSearchParams(window.location.search).get('link')
      if (link && typeof token.claims.personId !== 'string') {
        try {
          await memberApi.link(link)
          token = await user.getIdTokenResult(true)
          window.history.replaceState(null, '', '/me')
        } catch (e) {
          setMessage((e as Error).message)
        }
      }
      if (cancelled) return
      const personId = token.claims.personId
      if (typeof personId === 'string') markKnownMember()
      setState(typeof personId === 'string' ? { status: 'member', user, personId } : { status: 'no-profile', user })
    }
    const finish = async () => {
      if (isSignInWithEmailLink(auth, window.location.href)) {
        const email = localStorage.getItem(EMAIL_KEY) ?? window.prompt('Confirm your email to finish signing in')
        if (email) {
          try {
            await signInWithEmailLink(auth, email, window.location.href)
            localStorage.removeItem(EMAIL_KEY)
          } catch (e) {
            setMessage(`Sign-in failed: ${(e as Error).message}`)
          }
        }
      }
    }
    void finish()
    const off = onIdTokenChanged(auth, (u) => void settle(u))
    return () => {
      cancelled = true
      off()
    }
  }, [])

  return { state, message, signOut: () => signOut(auth) }
}

export interface TagPerson {
  name: string
  email?: string
  title?: string
  startYear?: number
  endYear?: number
  current?: boolean
}
export interface TagResult {
  name: string
  personId: string
  outcome: 'link' | 'email-queued' | 'notified' | 'already-tagged'
  link?: string
}
export interface Notice {
  id: string
  kind: string
  companyName: string
  byName: string
}

export const teamApi = {
  companies: () => call<void, { id: string; name: string }[]>('teamCompanies')().then((r) => r.data),
  tag: (companyId: string, people: TagPerson[]) => call<{ companyId: string; people: TagPerson[] }, TagResult[]>('teamTag')({ companyId, people }).then((r) => r.data),
  tagged: (companyId: string) => call<{ companyId: string }, { personId: string; name: string; claimed: boolean }[]>('teamTagged')({ companyId }).then((r) => r.data),
  newLink: (personId: string) => call<{ personId: string }, { link: string }>('teamNewLink')({ personId }).then((r) => r.data),
  notices: () => call<void, Notice[]>('meNotices')().then((r) => r.data),
  answer: (id: string, accept: boolean) => call<{ id: string; accept: boolean }, { ok: boolean }>('meAnswerNotice')({ id, accept }).then((r) => r.data),
}

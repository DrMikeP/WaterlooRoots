import { useCallback, useEffect, useState } from 'react'

export interface Route {
  path: string
  params: URLSearchParams
}

const read = (): Route => ({ path: window.location.pathname, params: new URLSearchParams(window.location.search) })

/** Tiny client-side router: path plus query string, with browser Back working. */
export function useRoute(): [Route, (to: string, opts?: { replace?: boolean }) => void] {
  const [route, setRoute] = useState<Route>(read)
  useEffect(() => {
    const on = () => setRoute(read())
    window.addEventListener('popstate', on)
    return () => window.removeEventListener('popstate', on)
  }, [])
  const go = useCallback((to: string, opts: { replace?: boolean } = {}) => {
    if (opts.replace) window.history.replaceState(null, '', to)
    else window.history.pushState(null, '', to)
    setRoute(read())
    window.scrollTo({ top: 0 })
  }, [])
  return [route, go]
}

export const prefersReducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches

export type View = 'ecosystem' | 'tree' | 'timeline' | 'list'

/** Views switched on in the site. Timeline and List are built but hidden for now (DrMike, 2026-12-21); add them back here to restore the tabs, links and routes. */
export const ENABLED_VIEWS: readonly View[] = ['ecosystem', 'tree']

/** Short links: `/aeryon-labs` opens a company, `/jane-doe` opens a person's company with their card. */
export const shortPath = (slug: string, v: View = 'tree', year?: number) => {
  const q = new URLSearchParams()
  if (v !== 'tree') q.set('v', v)
  if (year) q.set('year', String(year))
  const s = q.toString()
  return `/${slug}${s ? `?${s}` : ''}`
}


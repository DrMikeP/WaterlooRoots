import { useEffect, useMemo, useState } from 'react'
import { pageTitle } from '../lib/title'
import type { GraphData } from '../graph/types'
import { ENABLED_VIEWS, prefersReducedMotion, shortPath, useRoute, type View } from '../lib/route'
import Ecosystem from '../ecosystem/Ecosystem'
import Around from './Around'
import ConnectorView from './ConnectorView'
import FamilyTree from './FamilyTree'
import Header from './Header'
import ListView from './ListView'
import PersonCard from './PersonCard'
import Timeline from './Timeline'
import { TreeModel } from './model'

export default function Home({ data }: { data: GraphData }) {
  const t = useMemo(() => new TreeModel(data), [data])
  const [route, go] = useRoute()
  const [theme, setTheme] = useState<'light' | 'dark'>(() => (localStorage.getItem('theme') === 'dark' ? 'dark' : 'light'))
  const [dir, setDir] = useState<-1 | 0 | 1>(0)
  const [trail, setTrail] = useState<string[]>([])

  useEffect(() => {
    document.documentElement.dataset.theme = theme
    localStorage.setItem('theme', theme)
  }, [theme])

  // Old-style links (?c=, /c/, /p/) redirect to the short path.
  const legacy = route.params.get('c') ?? route.params.get('s') ?? route.path.match(/^\/[cp]\/([^/]+)$/)?.[1]
  useEffect(() => {
    if (legacy) go(shortPath(legacy, readView(route.params), Number(route.params.get('year')) || undefined), { replace: true })
  }, [legacy, route.params, go])

  const slug = route.path.replace(/^\/+|\/+$/g, '')
  const target = slug ? t.resolve(slug) : undefined
  // The home page is the ecosystem picture; any other address opens the family tree.
  const view = readView(route.params, !slug)
  const year = Number(route.params.get('year')) || undefined

  // The person whose card is open, and the company shown.
  const personId = target?.type === 'person' ? target.id : undefined
  const instId = target?.type === 'institution' ? target.id : undefined
  const id = target?.type === 'company' ? target.id : personId ? t.homeCompany(personId) : t.featured()
  const isFeatured = !target

  const open = (company: string, d: -1 | 1 = 1) => {
    setDir(prefersReducedMotion() ? 0 : d)
    if (id) setTrail((x) => [...x.filter((c) => c !== id), id].slice(-4))
    go(shortPath(company, view === 'timeline' ? 'timeline' : view === 'ecosystem' ? 'tree' : view))
  }
  const openPerson = (pid: string) => go(shortPath(pid))

  useEffect(() => {
    if (personId) document.title = pageTitle(t.people.get(personId)?.name)
    else if (instId) document.title = pageTitle(t.name(instId))
    else if (!slug && view === 'ecosystem') document.title = pageTitle()
    else if (id) document.title = pageTitle(t.name(id))
  }, [id, personId, instId, t, slug, view])

  if (!id && !instId) return <p className="landing">No companies yet.</p>

  return (
    <div className="site">
      <Header
        t={t}
        theme={theme}
        onTheme={() => setTheme(theme === 'light' ? 'dark' : 'light')}
        onHome={() => {
          setTrail([])
          go('/')
        }}
        onPick={(r) => (r.type === 'company' ? open(r.id) : openPerson(r.id))}
      />
      <main className="page">
        {data.sample && (
          <p className="sample-banner" role="note">
            This is made-up sample data. The real Waterloo network arrives once the people in it have agreed to be shown.
          </p>
        )}
        {personId && (
          <p className="personal-banner" role="note">
            <b>{t.people.get(personId)!.name}</b> shared their Waterloo roots.{' '}
            <button type="button" className="link" onClick={() => go('/')}>Find yours</button>
          </p>
        )}
        {instId ? (
          <ConnectorView t={t} id={instId} onCompany={open} onPerson={openPerson} />
        ) : (
          id && (
            <>
              {view !== 'ecosystem' && (
              <nav className="crumbs" aria-label="Where you have been">
                {isFeatured && trail.length === 0 ? (
                  <span>Today's featured company</span>
                ) : (
                  <>
                    {trail.map((c) => (
                      <span key={c}>
                        <button type="button" className="link" onClick={() => open(c, -1)}>{t.name(c)}</button> ›{' '}
                      </span>
                    ))}
                    <span aria-current="page">{t.name(id)}</span>
                  </>
                )}
              </nav>
              )}
              <div className="views" role="tablist" aria-label="View">
                {(['ecosystem', 'tree', 'timeline', 'list'] as const).filter((v) => ENABLED_VIEWS.includes(v)).map((v) => (
                  <button key={v} type="button" role="tab" aria-selected={view === v} className={view === v ? 'on' : ''} onClick={() => go(v === 'ecosystem' ? '/' : shortPath(slug || id, v))}>
                    {v === 'ecosystem' ? 'Ecosystem' : v === 'tree' ? 'Family tree' : v === 'timeline' ? 'Timeline' : 'List'}
                  </button>
                ))}
              </div>
              {view === 'ecosystem' ? (
                <Ecosystem t={t} data={data} onOpenTree={(s) => go(shortPath(s))} />
              ) : view === 'tree' ? (
                <>
                  <FamilyTree t={t} id={id} dir={dir} highlightPerson={personId} onCompany={open} onPerson={openPerson} onConnector={(c) => go(shortPath(c))} />
                  <Around t={t} id={id} onCompany={open} onTimeline={ENABLED_VIEWS.includes('timeline') ? () => go(shortPath(id, 'timeline')) : undefined} />
                </>
              ) : view === 'timeline' ? (
                <Timeline
                  t={t}
                  id={id}
                  year={year}
                  onCompany={(c) => go(shortPath(c, 'timeline'))}
                  onYear={(y) => go(shortPath(id, 'timeline', y))}
                  onFamilyTree={(c) => go(shortPath(c))}
                />
              ) : (
                <ListView t={t} id={id} onCompany={open} />
              )}
            </>
          )
        )}
      </main>
      {personId && (
        <PersonCard
          t={t}
          id={personId}
          onClose={() => go(shortPath(id ?? ''))}
          onCompany={(c) => go(shortPath(c))}
          onPerson={openPerson}
          onShowInTree={(p) => go(shortPath(t.homeCompany(p) ?? ''))}
        />
      )}
      {view !== 'ecosystem' && <footer className="site-footer">Only confirmed links are shown. Built from public profiles by and for the Waterloo tech community.</footer>}
    </div>
  )
}

function readView(p: URLSearchParams, home = false): View {
  const v = p.get('v')
  if (home && !v) return 'ecosystem'
  if (v === 'ecosystem') return 'ecosystem'
  const asked: View = v === 'list' ? 'list' : v === 'timeline' ? 'timeline' : 'tree'
  return ENABLED_VIEWS.includes(asked) ? asked : 'tree'
}

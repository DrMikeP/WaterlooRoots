import { useEffect, useMemo, useState } from 'react'
import type { GraphData } from '../graph/types'
import { prefersReducedMotion, useRoute } from '../lib/route'
import Around from './Around'
import FamilyTree from './FamilyTree'
import Header from './Header'
import ListView from './ListView'
import Timeline from './Timeline'
import { TreeModel } from './model'

type View = 'tree' | 'timeline' | 'list'

export default function Home({ data }: { data: GraphData }) {
  const t = useMemo(() => new TreeModel(data), [data])
  const [route, go] = useRoute()
  const [theme, setTheme] = useState<'light' | 'dark'>(() => (localStorage.getItem('theme') === 'dark' ? 'dark' : 'light'))
  const [dir, setDir] = useState<-1 | 0 | 1>(0)
  const [trail, setTrail] = useState<string[]>([])
  const [person, setPerson] = useState<string | undefined>()

  useEffect(() => {
    document.documentElement.dataset.theme = theme
    localStorage.setItem('theme', theme)
  }, [theme])

  const v = route.params.get('v')
  const view: View = v === 'list' ? 'list' : v === 'timeline' ? 'timeline' : 'tree'
  const year = Number(route.params.get('year')) || undefined
  const requested = route.params.get('c') ?? undefined
  const id = requested && t.isLocal(requested) ? requested : t.featured()
  const isFeatured = !requested || !t.isLocal(requested)

  const url = (company: string, v: View = view, y?: number) => `/?c=${company}${v === 'tree' ? '' : `&v=${v}`}${y ? `&year=${y}` : ''}`
  const open = (company: string, d: -1 | 1 = 1) => {
    setDir(prefersReducedMotion() ? 0 : d)
    if (id) setTrail((x) => [...x.filter((c) => c !== id), id].slice(-4))
    setPerson(undefined)
    go(url(company))
  }
  const openPerson = (pid: string) => {
    const home = t.homeCompany(pid)
    setPerson(pid)
    if (home) go(url(home))
  }

  useEffect(() => {
    if (id) document.title = `${t.name(id)} · Waterloo Roots`
  }, [id, t])

  if (!id) return <p className="landing">No companies yet.</p>

  return (
    <div className="site">
      <Header
        t={t}
        theme={theme}
        onTheme={() => setTheme(theme === 'light' ? 'dark' : 'light')}
        onHome={() => {
          setTrail([])
          setPerson(undefined)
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
        <div className="views" role="tablist" aria-label="View">
          {(['tree', 'timeline', 'list'] as const).map((v) => (
            <button key={v} type="button" role="tab" aria-selected={view === v} className={view === v ? 'on' : ''} onClick={() => go(url(id, v))}>
              {v === 'tree' ? 'Family tree' : v === 'timeline' ? 'Timeline' : 'List'}
            </button>
          ))}
        </div>
        {view === 'tree' ? (
          <>
            <FamilyTree t={t} id={id} dir={dir} highlightPerson={person} onCompany={open} onPerson={openPerson} />
            <Around t={t} id={id} onCompany={open} onTimeline={() => go(url(id, 'timeline'))} />
          </>
        ) : view === 'timeline' ? (
          <Timeline
            t={t}
            id={id}
            year={year}
            onCompany={(c) => {
              setPerson(undefined)
              go(url(c, 'timeline'))
            }}
            onYear={(y) => go(url(id, 'timeline', y))}
            onFamilyTree={(c) => go(url(c, 'tree'))}
          />
        ) : (
          <ListView t={t} id={id} onCompany={open} />
        )}
      </main>
      <footer className="site-footer">Only confirmed links are shown. Built from public profiles by and for the Waterloo tech community.</footer>
    </div>
  )
}

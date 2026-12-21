import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { GraphData } from '../graph/types'
import { Face } from '../tree/Face'
import PersonCard from '../tree/PersonCard'
import type { TreeModel } from '../tree/model'
import { buildEcosystem, zoomFactor, type Item, type Thread } from './layout'
import { anchorStyle, CARD_W, distToPoints, distToRect, DWELL_MS, HIDE_MS, inRect, inTriangle, LEAVE_MS, nearCorners, NEAR_PX, SWAP_MS, type Pt } from './intent'
import { addMyselfHref, isKnownMember } from '../lib/addMyself'
import './ecosystem.css'

const ZOOM_KEY = 'waterloo-roots-zoom'
const hue = (s: string) => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 0)
const letters = (name: string) => name.replace(/\(.*?\)/g, '').split(/\s+/).filter(Boolean).map((w) => w[0]).slice(0, 2).join('').toUpperCase()
const KIND = { fund: 'Fund', 'angel-network': 'Angel network', program: 'Capital program' } as const

type Sel = { type: 'org'; id: string } | { type: 'person'; id: string } | null
/** The one open card: a thread's people or a logo's preview, anchored where the pointer was when it opened. */
interface Card {
  kind: 'thread' | 'logo'
  key: string
  at: Pt
  pinned: boolean
  /** Points along the thread (or the logo's centre) the pointer started from, and how far they reach. */
  origin: Pt[]
  originR: number
  vis: { left: number; right: number; bottom: number }
}
type Timers = { open?: ReturnType<typeof setTimeout>; swap?: ReturnType<typeof setTimeout>; hide?: ReturnType<typeof setTimeout>; leave?: ReturnType<typeof setTimeout> }

/**
 * The ecosystem home page: funds on top, companies in the middle, support organizations below, left to
 * right by founding year; faint threads are people moving between them.
 */
export default function Ecosystem({ t, data, onOpenTree }: { t: TreeModel; data: GraphData; onOpenTree: (slug: string) => void }) {
  const [education, setEducation] = useState(true)
  const [list, setList] = useState(false)
  const [narrow, setNarrow] = useState(() => window.innerWidth < 700)
  const [boxW, setBoxW] = useState(0)
  const [scrollX, setScrollX] = useState(0)
  const [touch] = useState(() => window.matchMedia?.('(hover: none)').matches ?? false)
  // Zoom 0 = fully zoomed out (first visit); the page remembers each visitor's setting.
  const [zoom, setZoomRaw] = useState(() => {
    try {
      const v = parseFloat(localStorage.getItem(ZOOM_KEY) ?? '')
      return v >= 0 && v <= 1 ? v : 0
    } catch {
      return 0
    }
  })
  const zoomNow = useRef(zoom)
  const anchor = useRef<{ frac: number; at: number } | null>(null)
  const [hover, setHover] = useState<string | null>(null)
  const [hoverPerson, setHoverPerson] = useState<string | null>(null)
  const [hoverOrg, setHoverOrg] = useState<string | null>(null)
  const [card, setCardState] = useState<Card | null>(null)
  const [sel, setSelRaw] = useState<Sel>(null)
  // Panels swap under a resting pointer without a mouse-leave, so opening or closing one also drops name highlights.
  const setSel = (v: Sel) => {
    setHoverPerson(null)
    setHoverOrg(null)
    setSelRaw(v)
  }
  const [thisYear] = useState(() => new Date().getFullYear())
  const scroller = useRef<HTMLDivElement>(null)
  const stage = useRef<HTMLDivElement>(null)
  // Hover-intent bookkeeping lives in refs so pointer handlers always see the latest values.
  const cardNow = useRef<Card | null>(null)
  const cardEl = useRef<HTMLDivElement | null>(null)
  const ptr = useRef<Pt>({ x: 0, y: 0 })
  const inTri = useRef(false)
  const overCard = useRef(false)
  const timers = useRef<Timers>({})
  const lastLogo = useRef<string | null>(null)

  useEffect(() => {
    const on = () => {
      setNarrow(window.innerWidth < 700)
      if (scroller.current) setBoxW(scroller.current.clientWidth)
    }
    on()
    window.addEventListener('resize', on)
    const ro = scroller.current && typeof ResizeObserver !== 'undefined' ? new ResizeObserver(on) : null
    if (ro && scroller.current) ro.observe(scroller.current)
    return () => {
      window.removeEventListener('resize', on)
      ro?.disconnect()
    }
  }, [])
  const eco = useMemo(() => buildEcosystem(data, { education, zoom, viewWidth: boxW > 0 ? boxW - 2 : undefined, vertical: narrow ? { width: boxW > 0 ? boxW - 2 : Math.min(window.innerWidth, 700) - 56 } : undefined }), [data, education, narrow, boxW, zoom])
  const byId = useMemo(() => new Map(eco.items.map((i) => [i.id, i])), [eco])
  const threadByKey = useMemo(() => new Map(eco.threads.map((th) => [th.key, th])), [eco])
  const funds = useMemo(() => new Map((data.funds ?? []).map((f) => [f.id, f])), [data])
  const fundPeople = (id: string) => (data.fundRoles ?? []).filter((r) => r.fundId === id && t.people.has(r.personId))
  const backed = useMemo(() => {
    const m = new Map<string, string[]>()
    for (const i of data.investments ?? []) m.set(i.fundId, [...(m.get(i.fundId) ?? []), i.companyId])
    return m
  }, [data])

  // Open scrolled to the present.
  useEffect(() => {
    if (!narrow) scroller.current?.scrollTo({ left: scroller.current.scrollWidth })
  }, [narrow])

  // Zoom around a point (the pointer, a pinch centre, or the middle of the window), keeping it under the same pixel.
  const setZoom = (next: number, at?: { x: number; y: number }) => {
    const z = Math.max(0, Math.min(1, next))
    const sc = scroller.current, st = stage.current
    if (sc && st && z !== zoomNow.current) {
      if (!narrow) {
        const px = at ? at.x - sc.getBoundingClientRect().left : sc.clientWidth / 2
        anchor.current = { frac: (sc.scrollLeft + px) / st.offsetWidth, at: px }
      } else {
        const py = at ? at.y : window.innerHeight / 2
        anchor.current = { frac: (py - st.getBoundingClientRect().top) / st.offsetHeight, at: py }
      }
    }
    zoomNow.current = z
    setZoomRaw(z)
    try {
      localStorage.setItem(ZOOM_KEY, String(z))
    } catch {
      // private mode: the zoom just isn't remembered
    }
  }
  useLayoutEffect(() => {
    const a = anchor.current
    const sc = scroller.current, st = stage.current
    if (!a || !sc || !st) return
    anchor.current = null
    if (!narrow) sc.scrollLeft = a.frac * st.offsetWidth - a.at
    else window.scrollBy(0, st.getBoundingClientRect().top + a.frac * st.offsetHeight - a.at)
  }, [eco.width, eco.height, narrow])
  const setZoomRef = useRef(setZoom)
  useEffect(() => {
    setZoomRef.current = setZoom
  })
  // Ctrl/⌘ + scroll zooms at the pointer; a two-finger pinch stretches the time axis directly.
  useEffect(() => {
    const el = scroller.current
    if (!el || list) return
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return
      e.preventDefault()
      setZoomRef.current(zoomNow.current - e.deltaY * 0.004, { x: e.clientX, y: e.clientY })
    }
    let pinch: { d: number; f: number } | null = null
    const dist = (t: TouchList) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY)
    const onStart = (e: TouchEvent) => {
      if (e.touches.length === 2) pinch = { d: dist(e.touches), f: zoomFactor(zoomNow.current) }
    }
    const onMove = (e: TouchEvent) => {
      if (!pinch || e.touches.length !== 2) return
      e.preventDefault()
      const f = Math.max(1, Math.min(6, pinch.f * (dist(e.touches) / pinch.d)))
      setZoomRef.current(Math.pow((f - 1) / 5, 1 / 1.6), { x: (e.touches[0].clientX + e.touches[1].clientX) / 2, y: (e.touches[0].clientY + e.touches[1].clientY) / 2 })
    }
    const onEnd = (e: TouchEvent) => {
      if (e.touches.length < 2) pinch = null
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    el.addEventListener('touchstart', onStart, { passive: true })
    el.addEventListener('touchmove', onMove, { passive: false })
    el.addEventListener('touchend', onEnd)
    el.addEventListener('touchcancel', onEnd)
    return () => {
      el.removeEventListener('wheel', onWheel)
      el.removeEventListener('touchstart', onStart)
      el.removeEventListener('touchmove', onMove)
      el.removeEventListener('touchend', onEnd)
      el.removeEventListener('touchcancel', onEnd)
    }
  }, [list])

  const hoveredItem = hover ? byId.get(hover) : undefined
  // A company name hovered in the person panel lights up like hovering its logo, without the preview card.
  const litItem = hoveredItem ?? (hoverOrg ? byId.get(hoverOrg) : undefined)
  // Hovering a person's name in a card or the side panel lights every thread they are on, and the organizations those threads join.
  const personThreads = useMemo(() => (hoverPerson ? new Set(eco.threads.filter((th) => th.people.some((p) => p.personId === hoverPerson)).map((th) => th.key)) : null), [hoverPerson, eco.threads])
  const personOrgs = useMemo(() => {
    if (!personThreads) return null
    const s = new Set<string>()
    for (const th of eco.threads) if (personThreads.has(th.key)) {
        s.add(th.from)
        s.add(th.to)
      }
    for (const m of data.memberships) if (m.personId === hoverPerson && byId.has(m.companyId)) s.add(m.companyId)
    for (const f of data.fundRoles ?? []) if (f.personId === hoverPerson) s.add(f.fundId)
    if (education) for (const e of data.education) if (e.personId === hoverPerson && byId.has(e.institutionId)) s.add(e.institutionId)
    return s
  }, [personThreads, eco.threads, data, hoverPerson, byId, education])
  const lit = useMemo(() => {
    if (personOrgs) return personOrgs
    if (!litItem) return null
    const s = new Set([litItem.id])
    if (litItem.layer === 'capital') for (const c of backed.get(litItem.id) ?? []) s.add(c)
    else {
      for (const th of eco.threads) {
        if (th.from !== litItem.id && th.to !== litItem.id) continue
        s.add(th.from)
        s.add(th.to)
      }
    }
    return s
  }, [litItem, backed, eco.threads, personOrgs])
  const activeThread = card?.kind === 'thread' ? threadByKey.get(card.key) : undefined
  const previewItem = card?.kind === 'logo' ? byId.get(card.key) : undefined

  const pointer = (e: { clientX: number; clientY: number }) => {
    const r = stage.current!.getBoundingClientRect()
    return { x: e.clientX - r.left, y: e.clientY - r.top }
  }
  const stop = (...names: (keyof Timers)[]) => {
    for (const n of names) {
      clearTimeout(timers.current[n])
      timers.current[n] = undefined
    }
  }
  const setCard = (c: Card | null) => {
    cardNow.current = c
    setCardState(c)
  }
  const close = () => {
    stop('open', 'swap', 'hide', 'leave')
    overCard.current = false
    inTri.current = false
    setHover(null)
    setCard(null)
  }
  /** Card rectangle in stage coordinates. */
  const cardRect = () => {
    const el = cardEl.current
    const st = stage.current
    if (!el || !st) return null
    const a = el.getBoundingClientRect()
    const b = st.getBoundingClientRect()
    return { left: a.left - b.left, top: a.top - b.top, right: a.right - b.left, bottom: a.bottom - b.top }
  }
  const open = (spec: Pick<Card, 'kind' | 'key' | 'origin' | 'originR'>, at: Pt, pinned = false) => {
    stop('open', 'swap', 'hide', 'leave')
    inTri.current = false
    overCard.current = false
    const sc = scroller.current
    const left = sc?.scrollLeft ?? 0
    setCard({ ...spec, at, pinned, vis: { left, right: left + (sc?.clientWidth ?? eco.width), bottom: window.innerHeight - stage.current!.getBoundingClientRect().top } })
  }
  const threadSpec = (th: Thread, el: SVGPathElement) => {
    const len = el.getTotalLength()
    const origin = Array.from({ length: 25 }, (_, i) => el.getPointAtLength((len * i) / 24))
    return { kind: 'thread' as const, key: th.key, origin: origin.map((q) => ({ x: q.x, y: q.y })), originR: 8 }
  }
  const logoSpec = (it: Item) => ({ kind: 'logo' as const, key: it.id, origin: [{ x: it.x, y: it.y }], originR: it.size / 2 })

  /** The pointer settled on a thread or logo: open after a short dwell, or swap an open card after a longer one. */
  const aim = (spec: () => Pick<Card, 'kind' | 'key' | 'origin' | 'originR'>, kind: Card['kind'], key: string, at: Pt) => {
    ptr.current = at
    const c = cardNow.current
    if (c?.kind === kind && c.key === key) return stop('hide', 'swap', 'leave')
    if (c) {
      if (c.pinned || inTri.current || overCard.current) return // heading for the card: ignore what we cross
      stop('swap')
      timers.current.swap = setTimeout(() => open(spec(), ptr.current), SWAP_MS)
      return
    }
    stop('open')
    timers.current.open = setTimeout(() => open(spec(), ptr.current), DWELL_MS)
  }
  const idle = () => stop('open', 'swap')

  const onStageMove = (e: { clientX: number; clientY: number }) => {
    const p = pointer(e)
    const last = ptr.current
    ptr.current = p
    const c = cardNow.current
    const r = c ? cardRect() : null
    if (!c || !r) return
    if (inRect(p, r)) {
      inTri.current = false
      return
    }
    const [a, b] = nearCorners(p, r)
    inTri.current = inTriangle(p, last, a, b)
    if (c.pinned || overCard.current) return
    if (inTri.current) return stop('hide')
    if (distToPoints(p, c.origin) <= NEAR_PX + c.originR || distToRect(p, r) <= NEAR_PX) return stop('hide')
    timers.current.hide ??= setTimeout(close, HIDE_MS)
  }
  const onStageLeave = () => {
    const c = cardNow.current
    if (c && !c.pinned && !overCard.current) timers.current.hide ??= setTimeout(close, HIDE_MS)
  }
  const enterCard = () => {
    overCard.current = true
    stop('hide', 'leave')
  }
  const leaveCard = () => {
    overCard.current = false
    if (cardNow.current && !cardNow.current.pinned) timers.current.leave = setTimeout(close, LEAVE_MS)
  }
  const pinThread = (th: Thread, el: SVGPathElement, at: Pt) => {
    const c = cardNow.current
    if (c?.kind === 'thread' && c.key === th.key) return setCard({ ...c, pinned: true })
    setHover(null)
    open(threadSpec(th, el), at, true)
  }

  // Escape closes the card and puts focus back on the logo it came from; unmounting clears timers.
  useEffect(() => {
    if (!card) return
    const on = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      const back = card.kind === 'logo' ? card.key : lastLogo.current
      close()
      if (back) stage.current?.querySelector<HTMLElement>(`[data-logo="${CSS.escape(back)}"]`)?.focus({ preventScroll: true })
    }
    document.addEventListener('keydown', on)
    return () => document.removeEventListener('keydown', on)
  }, [card])
  useEffect(() => () => Object.values(timers.current).forEach((t) => clearTimeout(t)), [])


  const ticks = useMemo(() => {
    const out: { year: number; x: number }[] = []
    let lastX = -100
    const space = eco.vertical ? 30 : 46
    for (let y = 1950; y <= thisYear; y += 5) {
      const x = eco.x(y)
      if (y < 1995 && y % 10) continue
      if (y >= 1995 && y % 5) continue
      if (x - lastX < space) continue
      out.push({ year: y, x })
      lastX = x
    }
    return out
  }, [eco, thisYear])

  const counts = {
    companies: eco.items.filter((i) => i.layer === 'company').length,
    funds: eco.items.filter((i) => i.layer === 'capital').length,
    support: eco.items.filter((i) => i.layer === 'support').length,
  }

  // "17 of 51 companies" = shown at this zoom; when zoomed in past the window, also how many are in view right now.
  const inView = !eco.vertical && boxW > 0 && eco.width > boxW + 4 ? eco.items.filter((i) => i.layer === 'company' && i.x >= scrollX - i.size / 2 && i.x <= scrollX + boxW + i.size / 2).length : null
  const countText = `${counts.companies} of ${eco.total.companies} companies${inView !== null ? ` · ${inView} in view` : ''}`

  return (
    <section className="eco" aria-label="The Waterloo ecosystem">
      <p className="sr-only">
        {counts.companies} companies, {counts.funds} funds and angel networks, {counts.support} support organizations and {eco.threads.length} threads of people moving between them, left to right by founding year.
      </p>
      {/* The text list is the screen-reader (and keyboard) way in: hidden until focused while the picture is showing. */}
      <button type="button" className={list ? 'pill' : 'pill sr-only-focusable'} onClick={() => setList((v) => !v)}>{list ? 'Show the picture' : 'List view'}</button>
      {!list && (
        <div className="eco-controls">
          <span className="eco-count" aria-live="polite">{countText}</span>
          <div className="eco-zoom" role="group" aria-label="Zoom">
            <button type="button" aria-label="Zoom out" disabled={zoom <= 0} onClick={() => setZoom(zoom - 0.15)}>−</button>
            <input type="range" min={0} max={100} step={1} value={Math.round(zoom * 100)} aria-label="Zoom: zoomed out shows only the biggest organizations, zoomed in shows all" aria-valuetext={`${eco.total.companies === counts.companies ? 'all' : `${counts.companies} of ${eco.total.companies}`} companies`} onChange={(e) => setZoom(Number(e.target.value) / 100)} />
            <button type="button" aria-label="Zoom in" disabled={zoom >= 1} onClick={() => setZoom(zoom + 0.15)}>+</button>
          </div>
          <label className="eco-toggle" title="Show the people who moved between a school and a company">
            <input type="checkbox" checked={education} onChange={(e) => setEducation(e.target.checked)} /> Schools
          </label>
        </div>
      )}

      {list ? (
        <EcoList eco={eco} t={t} onOpen={(id) => setSel({ type: 'org', id })} />
      ) : (
        <div className="eco-scroll" ref={scroller} onScroll={(e) => setScrollX(e.currentTarget.scrollLeft)}>
          <div className={`eco-stage${eco.vertical ? ' vert' : ''}`} ref={stage} style={{ width: eco.width, height: eco.height }} onClick={() => (setSel(null), close())} onMouseMove={onStageMove} onMouseLeave={onStageLeave}>
            {eco.vertical ? (
              <>
                <div className="eco-band capital vert" style={{ left: 0, width: eco.bands.capital[1] + 3 }}><span>Capital</span></div>
                <div className="eco-band support vert" style={{ left: eco.bands.support[0] - 3, width: eco.width - eco.bands.support[0] + 3 }}><span>Community</span></div>
              </>
            ) : (
              <>
                <div className="eco-band capital" style={{ top: 0, height: eco.bands.capital[1] + 24 }}><span>Capital</span></div>
                <div className="eco-band support" style={{ top: eco.bands.support[0] - 24, height: eco.height - eco.bands.support[0] + 24 }}><span>Community</span></div>
              </>
            )}
            <svg className="eco-threads" width={eco.width} height={eco.height} aria-hidden="true">
              {eco.threads.map((th) => {
                const on = personThreads ? personThreads.has(th.key) : activeThread?.key === th.key || (lit && lit.has(th.from) && lit.has(th.to) && litItem?.layer !== 'capital')
                const dim = (activeThread && !on) || ((lit || personThreads) && !on)
                return (
                  <g key={th.key}>
                    <path d={th.d} className={`thread${on ? ' on' : ''}${dim ? ' dim' : ''}`} strokeWidth={on ? 2.4 : 1 + Math.min(3, th.people.length + th.hidden - 1) * 0.7} />
                    <path
                      d={th.d}
                      className="thread-hit"
                      onMouseEnter={(e) => {
                        const el = e.currentTarget // read now: the event object is cleared before the dwell timer fires
                        if (!touch) aim(() => threadSpec(th, el), 'thread', th.key, pointer(e))
                      }}
                      onMouseLeave={idle}
                      onClick={(e) => {
                        e.stopPropagation()
                        pinThread(th, e.currentTarget, pointer(e))
                      }}
                    />
                  </g>
                )
              })}
            </svg>
            {eco.gutter && (
              <span className={`eco-tick eco-gutter${eco.vertical ? ' vert' : ''}`} style={eco.vertical ? { top: eco.gutter.start, left: 2, transform: 'none' } : { left: eco.gutter.start + 6, top: eco.height - 26, transform: 'none' }} title="The founding year of these organizations hasn't been found yet">Year unknown</span>
            )}
            {ticks.map((tk) => (
              <span key={tk.year} className={`eco-tick${eco.vertical ? ' vert' : ''}`} style={eco.vertical ? { top: tk.x, left: 2 } : { left: tk.x, top: eco.height - 26 }}>{tk.year}</span>
            ))}
            {eco.items.filter((it) => it.cell === undefined).map((it) => (
              <i
                key={`life-${it.id}`}
                aria-hidden="true"
                className={`eco-life${it.life.open ? ' open' : ''}${it.life.capped ? ' capped' : ''}${lit && !lit.has(it.id) ? ' dim' : ''}`}
                style={eco.vertical ? { left: it.x - 2, top: it.y, height: Math.max(0, it.life.end - it.y), ['--c' as string]: `hsl(${hue(it.id)} 38% 40%)` } : { left: it.x, top: it.y - 2, width: Math.max(0, it.life.end - it.x), ['--c' as string]: `hsl(${hue(it.id)} 38% 40%)` }}
              />
            ))}
            {eco.items.map((it) => (
              <Fragment key={it.id}>
              {!!eco.hiddenUnder.get(it.id) && (
                <button
                  type="button"
                  className="eco-more"
                  style={{ left: it.x + it.size / 2 - 8, top: it.y - it.size / 2 - 8 }}
                  aria-label={`${eco.hiddenUnder.get(it.id)} more companies that came out of ${it.name}. Zoom in to show them`}
                  onClick={(e) => {
                    e.stopPropagation()
                    setZoom(zoom + 0.3, { x: e.clientX, y: e.clientY })
                  }}
                >
                  +{eco.hiddenUnder.get(it.id)}
                </button>
              )}
              <Logo
                it={it}
                dim={!!lit && !lit.has(it.id)}
                onEnter={(e) => {
                  if (touch) return
                  if (!(cardNow.current && (inTri.current || cardNow.current.pinned))) setHover(it.id)
                  aim(() => logoSpec(it), 'logo', it.id, pointer(e))
                }}
                onLeave={() => {
                  idle()
                  const c = cardNow.current
                  if (!touch && !(c && (inTri.current || c.pinned))) setHover(null)
                }}
                onKeyFocus={() => {
                  lastLogo.current = it.id
                  setHover(it.id)
                  open(logoSpec(it), { x: it.x + it.size / 2, y: it.y - it.size / 2 })
                }}
                onBlurIt={() => {
                  setHover(null)
                  if (cardNow.current?.kind === 'logo' && cardNow.current.key === it.id && !overCard.current) close()
                }}
                onOpen={(e) => {
                  // On a touch screen the first tap previews (like hover); a second tap on the same logo opens it.
                  if (touch && !(cardNow.current?.kind === 'logo' && cardNow.current.key === it.id)) {
                    setHover(it.id)
                    return open(logoSpec(it), pointer(e))
                  }
                  close()
                  setSel({ type: 'org', id: it.id })
                }}
              />
              </Fragment>
            ))}
            {previewItem && card && <Preview it={previewItem} card={card} t={t} funds={funds} backed={backed} fundPeople={fundPeople} stage={{ height: eco.height }} cardRef={cardEl} />}
            {activeThread && card && (
              <ThreadCard
                th={activeThread}
                card={card}
                t={t}
                names={(id) => byId.get(id)?.name ?? t.name(id)}
                stage={{ height: eco.height }}
                cardRef={cardEl}
                onEnter={enterCard}
                onLeave={leaveCard}
                onClose={close}
                onPerson={(id) => (close(), setHoverPerson(null), setSel({ type: 'person', id }))}
                onHoverPerson={setHoverPerson}
              />
            )}
          </div>
        </div>
      )}

      {sel?.type === 'org' && <OrgPanel onHoverPerson={setHoverPerson} id={sel.id} t={t} data={data} funds={funds} backed={backed} fundPeople={fundPeople} onClose={() => setSel(null)} onTree={onOpenTree} onPerson={(id) => setSel({ type: 'person', id })} />}
      {sel?.type === 'person' && (
        <PersonCard
          t={t}
          id={sel.id}
          onClose={() => setSel(null)}
          onCompany={onOpenTree}
          onPerson={(id) => setSel({ type: 'person', id })}
          onShowInTree={(p) => onOpenTree(t.homeCompany(p) ?? p)}
          onHoverCompany={setHoverOrg}
        />
      )}
    </section>
  )
}

function Logo({ it, dim, onEnter, onLeave, onKeyFocus, onBlurIt, onOpen }: { it: Item; dim: boolean; onEnter: (e: React.MouseEvent) => void; onLeave: () => void; onKeyFocus: () => void; onBlurIt: () => void; onOpen: (e: React.MouseEvent) => void }) {
  const small = it.size <= 18
  return (
    <button
      type="button"
      className={`logo ${it.layer}${small ? ' tiny' : ''}${it.closed ? ' closed' : ''}${dim ? ' dim' : ''}`}
      style={{ left: it.x - it.size / 2, top: it.y - it.size / 2, width: it.size, height: it.size, ['--c' as string]: `hsl(${hue(it.id)} 38% 36%)`, fontSize: Math.max(9, it.size * 0.36) }}
      aria-label={`${it.name}${it.yearGuessed ? '' : `, ${it.year}`}`}
      data-logo={it.id}
      onMouseEnter={onEnter}
      onMouseLeave={onLeave}
      onFocus={(e) => e.currentTarget.matches(':focus-visible') && onKeyFocus()}
      onBlur={onBlurIt}
      onClick={(e) => {
        e.stopPropagation()
        onOpen(e)
      }}
    >
      {it.logo ? <img className="logo-img" src={`/logo/${it.id}`} alt="" loading="lazy" decoding="async" /> : !small && <span aria-hidden="true">{letters(it.name)}</span>}
      <em className={it.label ? 'logo-label' : 'logo-label hover-only'} style={it.cell ? { maxWidth: Math.max(40, it.cell - 2) } : undefined}>{it.name}</em>
    </button>
  )
}

/** Hovering or focusing a person's name lights their threads on the picture. */
const hoverProps = (set: (id: string | null) => void) => (id: string) => ({ onMouseEnter: () => set(id), onMouseLeave: () => set(null), onFocus: () => set(id), onBlur: () => set(null) })

/** Where a card sits: its nearest corner 8px from where the pointer was when it opened, flipped to stay on screen. It never moves afterwards. */
const placeCard = (card: Card, stage: { height: number }) => ({ position: 'absolute' as const, ...anchorStyle(card.at, card.vis, stage, Math.min(CARD_W, window.innerWidth - 40)) })

function Preview({ it, card, t, funds, backed, fundPeople, stage, cardRef }: { it: Item; card: Card; t: TreeModel; funds: Map<string, { kind: keyof typeof KIND; city?: string }>; backed: Map<string, string[]>; fundPeople: (id: string) => NonNullable<GraphData['fundRoles']>; stage: { height: number }; cardRef: React.Ref<HTMLDivElement> }) {
  return (
    <div className="eco-card" style={placeCard(card, stage)} role="status" ref={cardRef}>
      <b>{it.name}</b>
      {it.layer === 'capital' ? (
        <>
          <p className="muted small">{KIND[funds.get(it.id)?.kind ?? 'fund']}{funds.get(it.id)?.city ? ` · ${funds.get(it.id)!.city}` : ''}</p>
          <p className="small">Backed {(backed.get(it.id) ?? []).map((c) => t.name(c)).join(', ') || 'no companies on the map yet'}</p>
          {fundPeople(it.id).length > 0 && <p className="small">People: {fundPeople(it.id).map((r) => t.people.get(r.personId)?.name).filter(Boolean).join(', ')}</p>}
        </>
      ) : it.layer === 'support' ? (
        <p className="muted small">{it.yearGuessed ? 'On the map since' : 'Founded'} {it.year} · {it.people} {it.people === 1 ? 'person' : 'people'} on the map passed through</p>
      ) : (
        <>
          <p className="muted small">{it.yearGuessed ? 'On the map since' : 'Founded'} {it.year}{t.hasExit(it.id) ? ` · ${t.exitText(it.id)}` : ''}</p>
          <p className="small">{t.roots(it.id).length} {t.roots(it.id).length === 1 ? 'root' : 'roots'} · {t.branches(it.id).length} {t.branches(it.id).length === 1 ? 'branch' : 'branches'} · {it.people} {it.people === 1 ? 'person' : 'people'}</p>
          <div className="faces">{t.founders(it.id).slice(0, 5).map((p) => <Face key={p.id} person={p} />)}</div>
        </>
      )}
      {!isKnownMember() && it.layer !== 'capital' && <p className="muted small">Were you part of this? Click to add yourself.</p>}
    </div>
  )
}

function ThreadCard({ th, card, t, names, stage, cardRef, onEnter, onLeave, onClose, onPerson, onHoverPerson }: { onHoverPerson: (id: string | null) => void; th: Thread; card: Card; t: TreeModel; names: (id: string) => string; stage: { height: number }; cardRef: React.Ref<HTMLDivElement>; onEnter: () => void; onLeave: () => void; onClose: () => void; onPerson: (id: string) => void }) {
  const hp = hoverProps(onHoverPerson)
  return (
    <div className={`eco-card thread-card${card.pinned ? ' pinned' : ''}`} style={placeCard(card, stage)} ref={cardRef} onMouseEnter={onEnter} onMouseLeave={onLeave} onClick={(e) => e.stopPropagation()}>
      {card.pinned && <button type="button" className="close" onClick={onClose} aria-label="Close">×</button>}
      <b>{names(th.from)} → {names(th.to)}</b>
      <p className="muted small">{th.people.length + th.hidden} {th.people.length + th.hidden === 1 ? 'person' : 'people'} made this move</p>
      <ul>
        {th.people.map((p) => {
          const person = t.people.get(p.personId)
          return person ? (
            <li key={p.personId}>
              <button type="button" className="chip" {...hp(p.personId)} onClick={() => onPerson(p.personId)}><Face person={person} /> {person.name}{p.year ? <span className="muted small"> · {p.year}</span> : null}</button>
            </li>
          ) : null
        })}
      </ul>
      {th.hidden > 0 && <p className="muted small">{th.people.length ? `+ ${th.hidden} more` : `${th.hidden === 1 ? 'One person' : `${th.hidden} people`}`} who haven't claimed their profile yet; names stay private until they do.</p>}
      {!isKnownMember() && <p className="add-myself"><a className="pill" href={addMyselfHref({ from: th.from, to: th.to })}>Was this you? Add myself</a></p>}
    </div>
  )
}

function OrgPanel({ id, t, data, funds, backed, fundPeople, onClose, onTree, onPerson, onHoverPerson }: { onHoverPerson: (id: string | null) => void; id: string; t: TreeModel; data: GraphData; fundPeople: (id: string) => NonNullable<GraphData['fundRoles']>; funds: Map<string, { name: string; kind: keyof typeof KIND; city?: string; foundedYear?: number }>; backed: Map<string, string[]>; onClose: () => void; onTree: (slug: string) => void; onPerson: (id: string) => void }) {
  const hp = hoverProps(onHoverPerson)
  const fund = funds.get(id)
  const c = data.companies.find((x) => x.id === id)
  const inst = c?.type === 'institution'
  const people = inst
    ? [...new Set([...data.education.filter((e) => e.institutionId === id).map((e) => e.personId), ...data.memberships.filter((m) => m.companyId === id).map((m) => m.personId)])].map((p) => t.people.get(p)).filter((p) => !!p)
    : t.peopleAt(id)
  const unclaimed = c?.stats.unclaimed ?? 0
  const name = fund?.name ?? c?.name ?? id
  return (
    <aside className="eco-panel" aria-label={name} onClick={(e) => e.stopPropagation()}>
      <button type="button" className="close" onClick={onClose} aria-label="Close">×</button>
      <h2>{name}</h2>
      {fund ? (
        <>
          <p className="muted">{KIND[fund.kind]}{fund.city ? ` · ${fund.city}` : ''}{fund.foundedYear ? ` · since ${fund.foundedYear}` : ''}</p>
          <h3 className="card-sub">Backed</h3>
          <ul className="eco-links">{(backed.get(id) ?? []).map((cid) => <li key={cid}><button type="button" className="link" onClick={() => onTree(cid)}>{t.name(cid)}</button></li>)}</ul>
          {fundPeople(id).length > 0 && (
            <>
              <h3 className="card-sub">People</h3>
              <ul className="eco-links">{fundPeople(id).map((r) => { const p = t.people.get(r.personId)!; return <li key={r.personId}><button type="button" className="chip" {...hp(p.id)} onClick={() => onPerson(p.id)}><Face person={p} /> {p.name}{r.title ? <span className="muted small"> · {r.title}</span> : null}</button></li> })}</ul>
            </>
          )}
        </>
      ) : (
        <>
          <p className="muted">{inst ? 'Support organization' : t.years(id)}{t.hasExit(id) ? ` · ${t.exitText(id)}` : ''}</p>
          {c?.website && <p><a className="link" href={c.website} target="_blank" rel="noopener noreferrer nofollow">{new URL(c.website).hostname.replace(/^www\./, '')} ↗</a></p>}
          {!inst && t.founders(id).length > 0 && (
            <>
              <h3 className="card-sub">Founders</h3>
              <ul className="eco-links">{t.founders(id).map((p) => <li key={p.id}><button type="button" className="chip" {...hp(p.id)} onClick={() => onPerson(p.id)}><Face person={p} /> {p.name}</button></li>)}</ul>
            </>
          )}
          {!inst && (t.roots(id).length > 0 || t.branches(id).length > 0) && (
            <>
              <h3 className="card-sub">Family</h3>
              <ul className="eco-links">
                {t.roots(id).map((l) => <li key={`r${l.from}`}><span className="muted small">grew out of </span><button type="button" className="link" onClick={() => onTree(l.from)}>{t.name(l.from)}</button></li>)}
                {t.branches(id).map((l) => <li key={`b${l.to}`}><span className="muted small">seeded </span><button type="button" className="link" onClick={() => onTree(l.to)}>{t.name(l.to)}</button></li>)}
              </ul>
            </>
          )}
          <h3 className="card-sub">{inst ? 'People who passed through' : 'People'}</h3>
          <ul className="eco-links">{people.slice(0, 12).map((p) => <li key={p!.id}><button type="button" className="chip" {...hp(p!.id)} onClick={() => onPerson(p!.id)}><Face person={p!} /> {p!.name}</button></li>)}</ul>
          {unclaimed > 0 && <p className="muted small">+ {unclaimed} more who haven't claimed their profile yet; their names stay private.</p>}
          {!isKnownMember() && <p><a className="pill" href={addMyselfHref({ company: id })}>Were you here? Add myself</a></p>}
          {!inst && <p><button type="button" className="cta" onClick={() => onTree(id)}>Open in the family tree</button></p>}
        </>
      )}
    </aside>
  )
}

function EcoList({ eco, t, onOpen }: { eco: ReturnType<typeof buildEcosystem>; t: TreeModel; onOpen: (id: string) => void }) {
  const name = (id: string) => eco.items.find((i) => i.id === id)?.name ?? t.name(id)
  return (
    <div className="eco-list">
      {(['capital', 'company', 'support'] as const).map((layer) => (
        <section key={layer}>
          <h2>{layer === 'capital' ? 'Capital' : layer === 'company' ? 'Companies' : 'Community'}</h2>
          <ul>
            {eco.items.filter((i) => i.layer === layer).sort((a, b) => a.year - b.year || a.name.localeCompare(b.name)).map((i) => {
              const from = eco.threads.filter((th) => th.to === i.id).map((th) => name(th.from))
              const to = eco.threads.filter((th) => th.from === i.id).map((th) => name(th.to))
              return (
                <li key={i.id}>
                  <button type="button" className="link" onClick={() => onOpen(i.id)}>{i.name}</button> <span className="muted small">{i.yearGuessed ? 'on the map since ' : ''}{i.year}</span>
                  {(from.length > 0 || to.length > 0) && (
                    <div className="muted small">{from.length > 0 && `People came from ${[...new Set(from)].join(', ')}. `}{to.length > 0 && `People went on to ${[...new Set(to)].join(', ')}.`}</div>
                  )}
                </li>
              )
            })}
          </ul>
        </section>
      ))}
    </div>
  )
}

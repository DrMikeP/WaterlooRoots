import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { GraphData } from '../graph/types'
import { Face } from '../tree/Face'
import PersonCard from '../tree/PersonCard'
import type { TreeModel } from '../tree/model'
import { buildEcosystem, transposeEco, zoomFactor, type Item, type Thread } from './layout'
import { anchorStyle, CARD_W, distToPoints, distToRect, DWELL_MS, HIDE_MS, inRect, inTriangle, LEAVE_MS, nearCorners, NEAR_PX, SWAP_MS, type Pt } from './intent'
import { addMyselfHref, isKnownMember } from '../lib/addMyself'
import SuggestYear from './SuggestYear'
import './ecosystem.css'

const ZOOM_KEY = 'waterloo-roots-zoom'
const hue = (s: string) => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 0)
const letters = (name: string) => name.replace(/\(.*?\)/g, '').split(/\s+/).filter(Boolean).map((w) => w[0]).slice(0, 2).join('').toUpperCase()
const TOP_GRID = 40
/** A small logo (or an initials tile when we hold none) for the hover card and side panel. */
function Mark({ id, name, logo, size = 36 }: { id: string; name: string; logo?: boolean; size?: number }) {
  return logo ? (
    <img className="org-mark" src={`/logo/${id}`} alt="" width={size} height={size} loading="lazy" decoding="async" />
  ) : (
    <span className="org-mark initials" aria-hidden="true" style={{ width: size, height: size, fontSize: size * 0.38, ['--c' as string]: `hsl(${hue(id)} 38% 36%)` }}>{letters(name)}</span>
  )
}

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
  const [boxW, setBoxW] = useState(0)
  const [boxH, setBoxH] = useState(0)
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
      const sc = scroller.current
      if (sc) {
        setBoxW(sc.clientWidth)
        // The map fills the window below the page header; the page itself does not scroll.
        setBoxH(Math.max(360, Math.floor(window.innerHeight - sc.getBoundingClientRect().top - 14)))
      }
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
  // Phones: the picture is turned on its side (time runs down the page, lanes are narrow columns).
  const vertical = boxW > 0 && boxW <= 700
  const eco = useMemo(() => {
    if (vertical) return transposeEco(buildEcosystem(data, { education, zoom, viewWidth: Math.max(320, boxH - 24), viewHeight: boxW - 2 }), boxW - 2)
    return { ...buildEcosystem(data, { education, zoom, viewWidth: boxW > 0 ? boxW - 2 : undefined, viewHeight: boxH > 0 ? boxH : undefined }), timeEnd: 0 }
  }, [data, education, boxW, boxH, zoom, vertical])
  const byId = useMemo(() => new Map(eco.items.map((i) => [i.id, i])), [eco])
  const threadByKey = useMemo(() => new Map(eco.threads.map((th) => [th.key, th])), [eco])
  const funds = useMemo(() => new Map((data.funds ?? []).map((f) => [f.id, f])), [data])
  const fundPeople = (id: string) => (data.fundRoles ?? []).filter((r) => r.fundId === id && t.people.has(r.personId))
  const backed = useMemo(() => {
    const m = new Map<string, string[]>()
    for (const i of data.investments ?? []) m.set(i.fundId, [...(m.get(i.fundId) ?? []), i.companyId])
    return m
  }, [data])

  // Drag to pan with a mouse (touch and trackpads scroll natively).
  const drag = useRef<{ x: number; y: number; l: number; t: number } | null>(null)

  // Zoom around a point (the pointer, a pinch centre, or the middle of the window), keeping it under the same pixel.
  const setZoom = (next: number, at?: { x: number; y: number }) => {
    const z = Math.max(0, Math.min(1, next))
    const sc = scroller.current, st = stage.current
    if (sc && st && z !== zoomNow.current) {
      const rect = sc.getBoundingClientRect()
      if (vertical) {
        const py = at ? at.y - rect.top : sc.clientHeight / 2
        anchor.current = { frac: (sc.scrollTop + py) / st.offsetHeight, at: py }
      } else {
        const px = at ? at.x - rect.left : sc.clientWidth / 2
        anchor.current = { frac: (sc.scrollLeft + px) / st.offsetWidth, at: px }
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
    if (vertical) sc.scrollTop = a.frac * st.offsetHeight - a.at
    else sc.scrollLeft = a.frac * st.offsetWidth - a.at
  }, [eco.width, eco.height, vertical])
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
    return { kind: 'thread' as const, key: th.key, origin: origin.map((q) => (vertical ? { x: q.y, y: q.x } : { x: q.x, y: q.y })), originR: 8 }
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
    const space = 46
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
  // A lane whose logo has scrolled off the left keeps its name at the edge, so you know whose line you are following.
  const sticky = vertical ? [] : eco.items.filter((i) => !i.shelf && i.x + i.size / 2 < scrollX && i.life.end > scrollX + 140 && eco.laneH >= 14)

  return (
    <section className="eco" aria-label="The Waterloo ecosystem">
      <p className="sr-only">
        {counts.companies} companies, {counts.funds} funds and angel networks, {counts.support} support organizations and {eco.threads.length} threads of people moving between them, left to right by founding year.
      </p>
      {/* The text list is the screen-reader (and keyboard) way in: hidden until focused while the picture is showing. */}
      <button type="button" className={list ? 'pill' : 'pill sr-only-focusable'} onClick={() => setList((v) => !v)}>{list ? 'Show the picture' : 'List view'}</button>
      {!list && (
        <div className="eco-controls">
          <div className="eco-zoom" role="group" aria-label="Zoom">
            <button type="button" aria-label="Zoom out" disabled={zoom <= 0} onClick={() => setZoom(zoom - 0.15)}>−</button>
            <input type="range" min={0} max={100} step={1} value={Math.round(zoom * 100)} aria-label="Zoom the timeline" onChange={(e) => setZoom(Number(e.target.value) / 100)} />
            <button type="button" aria-label="Zoom in" disabled={zoom >= 1} onClick={() => setZoom(zoom + 0.15)}>+</button>
            <button type="button" className="eco-fit" disabled={zoom <= 0} onClick={() => { setZoom(0); scroller.current?.scrollTo({ left: 0, top: 0 }) }}>Fit</button>
          </div>
          <label className="eco-toggle" title="Show the people who moved between a school and a company">
            <input type="checkbox" checked={education} onChange={(e) => setEducation(e.target.checked)} /> Schools
          </label>
        </div>
      )}

      {list ? (
        <EcoList eco={eco} t={t} onOpen={(id) => setSel({ type: 'org', id })} />
      ) : (
        <div
          className="eco-scroll"
          ref={scroller}
          style={boxH ? { height: boxH } : undefined}
          onScroll={(e) => setScrollX(vertical ? e.currentTarget.scrollTop : e.currentTarget.scrollLeft)}
          onPointerDown={(e) => {
            const sc = scroller.current
            if (e.pointerType !== 'mouse' || e.button !== 0 || !sc || (e.target as HTMLElement).closest('button,a,input,.eco-card,.eco-controls,path')) return
            drag.current = { x: e.clientX, y: e.clientY, l: sc.scrollLeft, t: sc.scrollTop }
          }}
          onPointerMove={(e) => {
            const d = drag.current
            const sc = scroller.current
            if (!d || !sc) return
            sc.scrollLeft = d.l - (e.clientX - d.x)
            sc.scrollTop = d.t - (e.clientY - d.y)
          }}
          onPointerUp={() => (drag.current = null)}
          onPointerLeave={() => (drag.current = null)}
        >
          <div className="eco-stage" ref={stage} style={{ width: eco.width, height: eco.height }} onClick={() => (setSel(null), close())} onMouseMove={onStageMove} onMouseLeave={onStageLeave}>
            {(['capital', 'company', 'support'] as const).map((l) => eco.bands[l] && (
              <div key={l} className={`eco-band ${l}`} style={vertical ? { left: eco.bands[l]![0], width: eco.bands[l]![1] - eco.bands[l]![0] + 6, top: 0, height: eco.height } : { top: eco.bands[l]![0], height: eco.bands[l]![1] - eco.bands[l]![0] + 6 }}><span style={vertical ? { left: 4, top: scrollX + 4 } : { left: scrollX + 14 }}>{l === 'capital' ? 'Capital' : l === 'company' ? 'Companies' : 'Community'}</span></div>
            ))}
            <svg className="eco-threads" width={eco.width} height={eco.height} aria-hidden="true">
              <g transform={vertical ? 'matrix(0 1 1 0 0 0)' : undefined}>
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
              </g>
            </svg>
            {ticks.map((tk) => (
              <span key={tk.year} className={vertical ? 'eco-tick v' : 'eco-tick'} style={vertical ? { left: 2, top: tk.x - 8 } : { left: tk.x, top: eco.axisY + 4 }}>{tk.year}</span>
            ))}
            {ticks.map((tk) => <i key={`g${tk.year}`} className={vertical ? 'eco-grid h' : 'eco-grid'} aria-hidden="true" style={vertical ? { top: tk.x, left: 0, width: eco.width } : { left: tk.x, top: TOP_GRID, height: eco.axisY - TOP_GRID }} />)}
            {eco.shelf && <p className="eco-shelf" style={vertical ? { top: eco.shelf.top, left: 12 } : { top: eco.shelf.top, left: scrollX + 20 }}>Founding year not known yet ({eco.shelf.count}). Know one? Open the company and add it.</p>}
            {eco.items.filter((it) => !it.shelf).map((it) => (
              <i
                key={`life-${it.id}`}
                aria-hidden="true"
                className={`eco-life${vertical ? ' v' : ''}${it.life.open ? ' open' : ''}${it.life.capped ? ' capped' : ''}${it.life.unknown ? ' unknown' : ''}${lit && !lit.has(it.id) ? ' dim' : ''}`}
                style={vertical ? { left: it.x - 2, top: it.y, height: Math.max(0, it.life.end - it.y), ['--c' as string]: `hsl(${hue(it.id)} 38% 40%)` } : { left: it.x, top: it.y - 2, width: Math.max(0, it.life.end - it.x), ['--c' as string]: `hsl(${hue(it.id)} 38% 40%)` }}
              />
            ))}
            {sticky.map((it) => <span key={`st-${it.id}`} className="eco-sticky" style={{ left: scrollX + 8, top: it.y - 9 }} aria-hidden="true">‹ {it.name}</span>)}
            {eco.items.map((it) => (
              <Fragment key={it.id}>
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
      <em className={it.label ? 'logo-label' : 'logo-label hover-only'} style={it.label ? { maxWidth: it.labelRoom } : undefined}>{it.name}</em>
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
      <b className="card-title"><Mark id={it.id} name={it.name} logo={it.logo} size={28} />{it.name}</b>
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
          <ul className="founder-names">{t.founders(it.id).slice(0, 5).map((p) => <li key={p.id}><Face person={p} /> {p.name}</li>)}</ul>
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
      <h2 className="panel-title"><Mark id={id} name={name} logo={c?.logo} size={44} />{name}</h2>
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
          {!inst && c && !c.foundedYear && <SuggestYear companyId={id} />}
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

/**
 * Hover-intent geometry for the ecosystem cards: when the pointer is heading from a thread or logo toward
 * the card it opened, we keep the card (and ignore the other threads it crosses on the way) so a person
 * in the card can be clicked. Pure functions, tested in intent.test.ts.
 */
export interface Pt {
  x: number
  y: number
}
export interface Rect {
  left: number
  top: number
  right: number
  bottom: number
}

/** Milliseconds and pixels from the hover-intent design. */
export const DWELL_MS = 80 // rest on a thread or logo this long before its card opens
export const SWAP_MS = 150 // rest this long on a different target to swap the open card
export const HIDE_MS = 400 // outside the safe triangle and far from both, hide after this
export const LEAVE_MS = 300 // after the pointer has left the card itself
export const NEAR_PX = 60
export const GAP_PX = 8
export const CARD_W = 280
export const CARD_H = 260 // a tall card's usual height, only used to decide whether to flip above the pointer

const sign = (p: Pt, a: Pt, b: Pt) => (p.x - b.x) * (a.y - b.y) - (a.x - b.x) * (p.y - b.y)

export function inTriangle(p: Pt, a: Pt, b: Pt, c: Pt) {
  const d1 = sign(p, a, b)
  const d2 = sign(p, b, c)
  const d3 = sign(p, c, a)
  const neg = d1 < 0 || d2 < 0 || d3 < 0
  const pos = d1 > 0 || d2 > 0 || d3 > 0
  return !(neg && pos)
}

export const inRect = (p: Pt, r: Rect) => p.x >= r.left && p.x <= r.right && p.y >= r.top && p.y <= r.bottom

/** The two corners of the card's side that faces the pointer. */
export function nearCorners(p: Pt, r: Rect): [Pt, Pt] {
  const dx = p.x < r.left ? r.left - p.x : p.x > r.right ? p.x - r.right : 0
  const dy = p.y < r.top ? r.top - p.y : p.y > r.bottom ? p.y - r.bottom : 0
  if (dx >= dy) {
    const x = p.x < r.left ? r.left : r.right
    return [{ x, y: r.top }, { x, y: r.bottom }]
  }
  const y = p.y < r.top ? r.top : r.bottom
  return [{ x: r.left, y }, { x: r.right, y }]
}

export function distToRect(p: Pt, r: Rect) {
  const dx = Math.max(r.left - p.x, 0, p.x - r.right)
  const dy = Math.max(r.top - p.y, 0, p.y - r.bottom)
  return Math.hypot(dx, dy)
}

export const distToPoints = (p: Pt, pts: Pt[]) => (pts.length ? Math.min(...pts.map((q) => Math.hypot(p.x - q.x, p.y - q.y))) : Infinity)

/**
 * Where to put a card opened with the pointer at (x, y): its nearest corner 8px away, flipped to the left
 * and/or above the pointer when it would run off the visible part of the stage. `visLeft`..`visRight` and
 * `visBottom` are in stage coordinates.
 */
export function anchorStyle(at: Pt, vis: { left: number; right: number; bottom: number }, stage: { height: number }, w = CARD_W, h = CARD_H): { left: number; top?: number; bottom?: number } {
  let left = at.x + GAP_PX
  if (left + w > vis.right) left = at.x - GAP_PX - w
  left = Math.max(vis.left + 8, Math.min(left, vis.right - w - 8))
  if (at.y + GAP_PX + h > vis.bottom) return { left, bottom: stage.height - (at.y - GAP_PX) }
  return { left, top: Math.max(8, at.y + GAP_PX) }
}

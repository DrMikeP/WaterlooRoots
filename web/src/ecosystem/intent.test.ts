import { describe, expect, it } from 'vitest'
import { anchorStyle, distToPoints, distToRect, inTriangle, nearCorners } from './intent'

const card = { left: 200, top: 100, right: 480, bottom: 300 }

describe('hover intent geometry', () => {
  it('knows when the pointer is inside the triangle toward the card', () => {
    const [a, b] = nearCorners({ x: 100, y: 200 }, card)
    expect(a).toEqual({ x: 200, y: 100 })
    expect(b).toEqual({ x: 200, y: 300 })
    const apex = { x: 100, y: 200 }
    expect(inTriangle({ x: 150, y: 200 }, apex, a, b)).toBe(true) // straight toward the card
    expect(inTriangle({ x: 150, y: 160 }, apex, a, b)).toBe(true) // diagonal, still inside
    expect(inTriangle({ x: 120, y: 20 }, apex, a, b)).toBe(false) // heading away
    expect(inTriangle({ x: 60, y: 200 }, apex, a, b)).toBe(false) // backwards
  })
  it('picks the card side that faces the pointer', () => {
    expect(nearCorners({ x: 600, y: 200 }, card)[0].x).toBe(480)
    expect(nearCorners({ x: 300, y: 20 }, card)[0].y).toBe(100)
    expect(nearCorners({ x: 300, y: 500 }, card)[0].y).toBe(300)
  })
  it('measures distance to the card and to the origin thread', () => {
    expect(distToRect({ x: 100, y: 200 }, card)).toBe(100)
    expect(distToRect({ x: 300, y: 200 }, card)).toBe(0)
    expect(distToPoints({ x: 0, y: 0 }, [{ x: 30, y: 40 }, { x: 300, y: 400 }])).toBe(50)
  })
  it('anchors the card 8px from the pointer and flips to stay on screen', () => {
    const vis = { left: 0, right: 1000, bottom: 800 }
    expect(anchorStyle({ x: 100, y: 100 }, vis, { height: 800 })).toEqual({ left: 108, top: 108 })
    expect(anchorStyle({ x: 900, y: 100 }, vis, { height: 800 }).left).toBe(900 - 8 - 280) // flipped left
    expect(anchorStyle({ x: 100, y: 700 }, vis, { height: 800 })).toEqual({ left: 108, bottom: 800 - 692 }) // flipped above
  })
})

import { describe, expect, it } from 'vitest'
import { HOME_TITLE, pageTitle } from './title'

describe('page titles', () => {
  it('always start with the brand, so a truncated tab still shows it', () => {
    expect(pageTitle()).toBe(HOME_TITLE)
    expect(pageTitle('Photon Labs')).toBe('Waterloo Roots · Photon Labs')
    for (const t of [pageTitle(), pageTitle('Ada Example'), pageTitle('People'), pageTitle('Your team')]) expect(t.startsWith('Waterloo Roots')).toBe(true)
  })
})

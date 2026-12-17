import { describe, expect, it } from 'vitest'
import { causeLine, CAUSES, globOf, LICK } from './cause.ts'
import { ENEMIES } from '../enemies/definitions.ts'
import { hasGlyph, measureText } from '../ui/font.ts'

// The captain's ask: the death screen's small line names the last blow, and
// every cause's line fits the 320-pixel picture in the game's font (scale 2).
describe('the death screen cause line', () => {
  it.each(CAUSES)('%s can be lettered and fits across the picture', (cause) => {
    const line = causeLine(cause)
    expect([...line].filter((ch) => !hasGlyph(ch))).toEqual([])
    expect(measureText(line, 2)).toBeLessThanOrEqual(304)
  })

  it('names every creature type that can hurt, and the globs and the lick', () => {
    for (const id of Object.keys(ENEMIES)) expect(causeLine(id)).not.toBe('YOU HAVE BEEN')
    expect(causeLine(globOf('spitter'))).toBe('A SPITTER GLOB LEFT YOU')
    expect(causeLine(globOf('matriarch'))).toBe('MATRIARCH GLOB LEFT YOU')
    expect(causeLine(LICK)).toBe('YOUR SALT LICK LEFT YOU')
    expect(causeLine('grub')).toBe('A GRUB LEFT YOU')
  })

  it('falls back to the old words when nothing is known', () => {
    expect(causeLine(null)).toBe('YOU HAVE BEEN')
  })
})

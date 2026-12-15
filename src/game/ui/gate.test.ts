import { describe, expect, it } from 'vitest'
import {
  DEATH_PROMPT,
  DEATH_WORDS,
  TITLE_KEYS,
  TITLE_PROMPT,
  TITLE_WORDS,
  WIN_PROMPT,
  WIN_WORDS,
} from './gate.ts'
import { hasGlyph, measureText } from './font.ts'

// The approved plan: the title and death screens in the game's own font, with
// the wording they had as page text.
const lines: [string, number][] = [
  ...TITLE_WORDS.map((w): [string, number] => [w, 5]),
  ...TITLE_KEYS.map((line): [string, number] => [line, 1]),
  [TITLE_PROMPT, 1],
  [DEATH_WORDS[0], 2],
  [DEATH_WORDS[1], 5],
  [DEATH_PROMPT, 1],
  [WIN_WORDS[0], 2],
  [WIN_WORDS[1], 5],
  [WIN_PROMPT, 1],
]

describe('the title and death screens', () => {
  it.each(lines)('can letter %s, and fit it across the picture', (text, scale) => {
    expect([...text].filter((ch) => !hasGlyph(ch))).toEqual([])
    expect(measureText(text, scale)).toBeLessThanOrEqual(320)
  })

  it('keeps every control the title listed', () => {
    const all = TITLE_KEYS.join(' · ')
    for (const control of [
      'WASD MOVE',
      'MOUSE LOOK',
      'CLICK FIRE',
      'E / SPACE OPEN DOORS',
      'SHIFT RUN',
      '1 SHAKER',
      '2 GRINDER',
      '3 SPRINKLER',
      '4 ICE MELTER',
      '5 SALT LICK',
      '6 SALT SAW',
      'WHEEL SWAP',
      'M MUSIC',
      '[ ] VOLUME',
      'ESC RELEASE',
    ]) {
      expect(all).toContain(control)
    }
  })
})

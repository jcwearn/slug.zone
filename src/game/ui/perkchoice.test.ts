import { describe, expect, it } from 'vitest'
import {
  createChoice,
  DRIFT_STEP,
  idForKey,
  litId,
  moveLight,
  READ_BEAT,
  readable,
  steer,
  stepChoice,
} from './perkchoice.ts'
import {
  body,
  CARD_GAP,
  CARD_HEIGHT,
  CARD_TOP,
  CARD_WIDTH,
  cardX,
  BODY_Y,
  PERK_HINT,
  PERK_PROMPT,
  TEXT_PITCH,
  withRows,
  wrap,
} from './perkscreen.ts'
import { MARK_HEIGHT, MARK_WIDTH, MARKS } from './marks.ts'
import { glyphHeight, hasGlyph, measureText } from './font.ts'
import { PROMPT_Y, SUMMARY_PITCH, SUMMARY_Y } from './gate.ts'
import { perkMarks } from './hud.ts'
import { causeLine } from '../player/cause.ts'
import { createArsenal, givePerk } from '../weapons/arsenal.ts'
import { PAIRS, PERKS, PLACES } from '../weapons/perks.ts'
import { WEAPONS } from '../weapons/definitions.ts'
import { summarise, summaryLines, createRun } from '../run.ts'
import { createSession } from '../session.ts'
import { parseLevel } from '../world/level.ts'
import { FLOORS } from '../world/floors.fixture.ts'

/**
 * The plan: the choice screen stops the game and works by key and by click.
 * The pointer stays locked while it is up, so the click takes the lit perk and
 * the mouse or wheel moves the light.
 */

describe('the perk choice', () => {
  const choice = () => createChoice(['bounce', 'rocksalt', 'chilli'])

  it('takes the perk a number key names, and nothing for a key past the offer', () => {
    expect(idForKey(choice(), 1)).toBe('bounce')
    expect(idForKey(choice(), 3)).toBe('chilli')
    expect(idForKey(choice(), 4)).toBeNull()
  })

  it('lights the first at the start and moves the light along, stopping at either end', () => {
    const c = choice()
    expect(litId(c)).toBe('bounce')
    moveLight(c, 1)
    expect(litId(c)).toBe('rocksalt')
    moveLight(c, 5)
    expect(litId(c)).toBe('chilli')
    moveLight(c, -9)
    expect(litId(c)).toBe('bounce')
  })

  it('follows the mouse sideways a place at a time, right being along the cards', () => {
    const c = choice()
    steer(c, -DRIFT_STEP * 1.2)
    expect(litId(c)).toBe('rocksalt')
    steer(c, DRIFT_STEP * 1.2)
    expect(litId(c)).toBe('bounce')
  })

  it('keeps a small movement until more of it makes a place', () => {
    const c = choice()
    steer(c, -DRIFT_STEP * 0.6)
    expect(litId(c)).toBe('bounce')
    steer(c, -DRIFT_STEP * 0.6)
    expect(litId(c)).toBe('rocksalt')
  })

  it('takes no key and no click during the reading beat, even with the button up', () => {
    const c = choice()
    stepChoice(c, READ_BEAT / 2, false)
    expect(readable(c)).toBe(false)
    expect(c.armed).toBe(false)
  })

  it('arms the click only once the beat is over and the button is up', () => {
    const c = choice()
    stepChoice(c, READ_BEAT * 2, true)
    expect(readable(c)).toBe(true)
    expect(c.armed).toBe(false)
    stepChoice(c, 1 / 60, false)
    expect(c.armed).toBe(true)
  })

  it('cannot be opened with nothing to choose', () => {
    expect(() => createChoice([])).toThrow()
  })
})

const words = (text: string) => [...text].every((ch) => hasGlyph(ch) || ch === ' ')

describe('the choice screen’s words', () => {
  it('are all in the font, for every perk', () => {
    for (const perk of PERKS) {
      expect(words(perk.name.toUpperCase()), perk.id).toBe(true)
      for (const line of perk.text) expect(words(line), `${perk.id}: ${line}`).toBe(true)
    }
    for (const line of [PERK_HINT, PERK_PROMPT]) {
      expect(words(line), line).toBe(true)
      expect(measureText(line), line).toBeLessThanOrEqual(304)
    }
  })

  it('fit inside a card, and the cards inside the picture', () => {
    for (const perk of PERKS) {
      const name = wrap(perk.name.toUpperCase(), CARD_WIDTH - 8)
      expect(name.length, perk.id).toBeLessThanOrEqual(2)
      for (const line of [...name, ...body(perk)]) {
        expect(measureText(line), `${perk.id}: ${line}`).toBeLessThanOrEqual(CARD_WIDTH - 8)
      }
      const bottom = CARD_TOP + 40 + name.length * 10 + 8 + body(perk).length * TEXT_PITCH
      expect(bottom, perk.id).toBeLessThanOrEqual(CARD_TOP + CARD_HEIGHT)
    }
    expect(cardX(3, 0)).toBeGreaterThan(0)
    expect(cardX(3, 2) + CARD_WIDTH).toBeLessThanOrEqual(320)
    expect(cardX(3, 1) - cardX(3, 0)).toBe(CARD_WIDTH + CARD_GAP)
  })
})

describe('a perk’s picture and its card’s WITH line', () => {
  it('has a picture ten by eight with something drawn in it, for every perk', () => {
    for (const perk of PERKS) {
      const rows = MARKS[perk.id]
      expect(rows, perk.id).toBeDefined()
      expect(rows, perk.id).toHaveLength(MARK_HEIGHT)
      for (const row of rows) expect(row, perk.id).toHaveLength(MARK_WIDTH)
      expect(rows.join('').includes('#'), perk.id).toBe(true)
    }
    expect(Object.keys(MARKS).sort()).toEqual(PERKS.map((p) => p.id).sort())
  })

  it('says what each pair does in the font, within a card, under the description, both ways round', () => {
    const problems: string[] = []
    for (const [a, b, text] of PAIRS) {
      if (!words(text)) problems.push(`${text}: not in the font`)
      for (const [mine, held] of [
        [a, b],
        [b, a],
      ]) {
        const perk = PERKS.find((p) => p.id === mine)!
        const shown = withRows(new Set([held]), perk)
        if (!shown) {
          problems.push(`${mine} with ${held}: no line`)
          continue
        }
        for (const line of shown.rows)
          if (measureText(line) > CARD_WIDTH - 8)
            problems.push(`${mine} with ${held}: ${line} too wide`)
        const bodyEnd = CARD_TOP + BODY_Y + body(perk).length * TEXT_PITCH
        if (shown.top < bodyEnd)
          problems.push(`${mine} with ${held}: over the text by ${bodyEnd - shown.top}`)
      }
    }
    expect(problems).toEqual([])
  })

  it('says nothing with no partner held', () => {
    expect(withRows(new Set(), PERKS[0])).toBeNull()
  })
})

describe('the bar and the end screens list perks', () => {
  it('shows the marks of the perks on the weapon in hand and no others', () => {
    const arsenal = createArsenal()
    arsenal.owned.add('grinder')
    givePerk(arsenal, 'bounce')
    givePerk(arsenal, 'rocksalt')
    expect(perkMarks(arsenal)).toEqual(['bounce'])
    arsenal.current = 'grinder'
    expect(perkMarks(arsenal)).toEqual(['rocksalt'])
    arsenal.current = 'saltsaw'
    expect(perkMarks(arsenal)).toEqual([])
  })

  // From the second run on the screen adds a BEST THIS VISIT row, and a death adds its cause line.
  it.each([
    { run: 1, extra: {} },
    { run: 2, extra: { cause: 'glob:matriarch', best: 5 } },
    { run: 3, extra: { cause: 'shellback', best: 5 } },
  ])(
    'lists every perk held on the death and win screens within the picture, run $run',
    ({ run, extra }) => {
      const level = parseLevel(FLOORS[0])
      // Three places a weapon, so the saw's fourth perk is the one left out: eighteen of nineteen.
      const everything = new Set(PERKS.filter((p) => p.id !== 'spill').map((p) => p.id))
      expect(everything.size).toBe(Object.keys(WEAPONS).length * PLACES)
      const summary = summarise(
        createRun(run, 1),
        createSession(level, 1, 0),
        { index: 0, count: 5, name: 'The Damp Cellar' },
        new Set(Object.keys(WEAPONS)),
        everything,
        extra,
      )
      const lines = summaryLines(summary)
      if (run > 1) expect(lines.join('\n'), 'the best row is there').toContain('BEST THIS VISIT')
      const text = lines.join('\n')
      for (const id of everything) {
        const perk = PERKS.find((p) => p.id === id)!
        expect(text, perk.id).toContain(perk.name.toUpperCase())
      }
      for (const line of [...lines, causeLine(summary.cause)])
        expect(measureText(line)).toBeLessThanOrEqual(320 - 16)
      // Every perk and weapon at once: the last row has to clear the prompt.
      expect(SUMMARY_Y + (lines.length - 1) * SUMMARY_PITCH + glyphHeight()).toBeLessThan(PROMPT_Y)
    },
  )
})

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
  stillOffered,
} from './perkchoice.ts'
import {
  body,
  CARD_GAP,
  CARD_HEIGHT,
  CARD_TOP,
  CARD_WIDTH,
  cardX,
  PERK_HINT,
  TEXT_PITCH,
  wrap,
} from './perkscreen.ts'
import { glyphHeight, hasGlyph, measureText } from './font.ts'
import { PROMPT_Y, SUMMARY_PITCH, SUMMARY_Y } from './gate.ts'
import { perkMarks } from './hud.ts'
import { createArsenal, givePerk } from '../weapons/arsenal.ts'
import { PERKS } from '../weapons/perks.ts'
import { WEAPONS } from '../weapons/definitions.ts'
import { summarise, summaryLines, createRun } from '../run.ts'
import { createSession } from '../session.ts'
import { parseLevel } from '../world/level.ts'
import { LEVELS } from '../world/levels/index.ts'

/**
 * The plan: the choice screen stops the game and works by key and by click.
 * The pointer stays locked while it is up, so the click takes the lit perk and
 * the mouse or wheel moves the light.
 */

describe('the perk choice', () => {
  const choice = () => createChoice(3, ['bounce', 'rocksalt', 'chilli'])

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

  it('offers a second chest’s perks again, without what the first took or what clashes', () => {
    const owned = new Set(['saltshaker', 'saltsaw'])
    const drawn = ['threehole', 'looselid', 'chilli']
    expect(stillOffered(drawn, owned, new Set(['threehole']), () => 0)).toEqual(['chilli'])
    const fresh = stillOffered(['threehole'], owned, new Set(['threehole']), () => 0)
    expect(fresh).not.toContain('threehole')
    expect(fresh.length).toBeGreaterThan(0)
  })

  it('cannot be opened with nothing to choose', () => {
    expect(() => createChoice(0, [])).toThrow()
  })
})

describe('the choice screen’s words', () => {
  const words = (text: string) => [...text].every((ch) => hasGlyph(ch) || ch === ' ')

  it('are all in the font, for every perk', () => {
    for (const perk of PERKS) {
      expect(words(perk.name.toUpperCase()), perk.id).toBe(true)
      expect(words(perk.mark.toUpperCase()), perk.id).toBe(true)
      for (const line of perk.text) expect(words(line), `${perk.id}: ${line}`).toBe(true)
    }
    expect(words(PERK_HINT)).toBe(true)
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

describe('the bar and the end screens list perks', () => {
  it('shows the marks of the perks on the weapon in hand and no others', () => {
    const arsenal = createArsenal()
    arsenal.owned.add('grinder')
    givePerk(arsenal, 'bounce')
    givePerk(arsenal, 'rocksalt')
    expect(perkMarks(arsenal)).toEqual([PERKS.find((p) => p.id === 'bounce')!.mark])
    arsenal.current = 'grinder'
    expect(perkMarks(arsenal)).toEqual([PERKS.find((p) => p.id === 'rocksalt')!.mark])
    arsenal.current = 'saltsaw'
    expect(perkMarks(arsenal)).toEqual([])
  })

  it('lists every perk held on the death and win screens, within the picture', () => {
    const level = parseLevel(LEVELS[0])
    const everything = new Set(PERKS.map((p) => p.id))
    const lines = summaryLines(
      summarise(
        createRun(1, 1),
        createSession(level, 1, 0),
        { index: 0, count: 5, name: 'The Damp Cellar' },
        new Set(Object.keys(WEAPONS)),
        everything,
      ),
    )
    const text = lines.join('\n')
    for (const perk of PERKS) expect(text, perk.id).toContain(perk.name.toUpperCase())
    for (const line of lines) expect(measureText(line)).toBeLessThanOrEqual(320 - 16)
    // All eighteen and every weapon at once: the last row has to clear the prompt.
    expect(SUMMARY_Y + (lines.length - 1) * SUMMARY_PITCH + glyphHeight()).toBeLessThan(PROMPT_Y)
  })
})

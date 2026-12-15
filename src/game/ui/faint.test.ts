import { describe, expect, it } from 'vitest'
import {
  addFade,
  BAR_HEIGHT,
  CLEAR_BY,
  CLOSE_IN,
  HIT_STRENGTH,
  HOLD_UNTIL,
  level,
  MOST_FADES,
  PLAY_CENTRE,
  PLAY_HALF,
  SCREEN_HEIGHT,
  shutAt,
  tickFades,
  toward,
  type Fade,
} from './faint.ts'
import { RT_HEIGHT } from '../engine/renderer.ts'
import { HUD_HEIGHT } from './hud.ts'

/**
 * The approved hit-feedback plan: the view fades to red from the attacker's
 * side, closing in over 0.07 s, held to 0.3 s and gone by 1.1 s; each side its
 * own, a second hit within 30 degrees carrying on from the current level; and
 * the middle of the view at most about a tenth shut.
 */

const STEP = 1 / 60
const deg = (d: number) => (d * Math.PI) / 180

/** The fade's level at a time after one hit, by running the clock. */
function levelAt(seconds: number, health = 6): number {
  const fades: Fade[] = []
  addFade(fades, 0, health)
  for (let t = 0; t < seconds - 1e-9; t += 0.001) tickFades(fades, 0.001)
  return fades.length ? level(fades[0]) : 0
}

/** Share of the play view more than half shut, sampled on its pixel grid. */
function shareHalfShut(fades: readonly Fade[], yaw: number): number {
  const hurt = fades.map((f) => toward(f, yaw))
  let shut = 0
  const w = 320
  const h = SCREEN_HEIGHT - BAR_HEIGHT
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      if (shutAt(((x + 0.5) / w) * 2 - 1, 1 - ((y + 0.5) / h) * 2, hurt) > 0.5) shut++
  return shut / (w * h)
}

describe('the play view the shader lays the fade over', () => {
  it('is the screen above the status bar', () => {
    expect(SCREEN_HEIGHT).toBe(RT_HEIGHT)
    expect(BAR_HEIGHT).toBe(HUD_HEIGHT)
    // The view's top edge is the top of the picture and its bottom the bar's.
    expect(PLAY_CENTRE + PLAY_HALF).toBeCloseTo(1, 12)
    expect(PLAY_CENTRE - PLAY_HALF).toBeCloseTo(HUD_HEIGHT / RT_HEIGHT, 12)
  })
})

describe('one fade over time', () => {
  it('is out of the picture at the start and fully in by 0.07 s', () => {
    expect(levelAt(0)).toBe(0)
    expect(levelAt(CLOSE_IN / 2)).toBeGreaterThan(0)
    expect(levelAt(CLOSE_IN / 2)).toBeLessThan(levelAt(CLOSE_IN))
    expect(levelAt(CLOSE_IN)).toBeCloseTo(0.86, 2)
  })

  it('holds from 0.07 s to 0.3 s, then clears by 1.1 s', () => {
    expect(levelAt(0.2)).toBeCloseTo(levelAt(CLOSE_IN), 9)
    expect(levelAt(HOLD_UNTIL)).toBeCloseTo(levelAt(CLOSE_IN), 9)
    expect(levelAt(0.6)).toBeLessThan(levelAt(HOLD_UNTIL))
    expect(levelAt(CLEAR_BY - 0.01)).toBeLessThan(0.01)
    expect(levelAt(CLEAR_BY)).toBeLessThan(1e-9)
  })

  it('closes in further for a Brute-sized blow than for a Grub bite', () => {
    expect(levelAt(0.2, 30)).toBeCloseTo(1, 9)
    expect(levelAt(0.2, 6)).toBeLessThan(levelAt(0.2, 22))
    expect(levelAt(0.2, 22)).toBeLessThan(levelAt(0.2, 30))
  })

  it('is dropped from the list once it has cleared', () => {
    const fades: Fade[] = []
    addFade(fades, 0, 6)
    tickFades(fades, CLEAR_BY + STEP)
    expect(fades).toEqual([])
  })
})

describe('several hits', () => {
  it('give each side its own fade', () => {
    const fades: Fade[] = []
    addFade(fades, 0, 6)
    addFade(fades, deg(180), 6)
    addFade(fades, deg(90), 6)
    expect(fades).toHaveLength(3)
  })

  it('carry a second hit within 30 degrees on from where the first has got to', () => {
    const fades: Fade[] = []
    addFade(fades, 0, 6)
    tickFades(fades, 0.6)
    const before = level(fades[0])
    expect(before).toBeGreaterThan(0.2)
    addFade(fades, deg(29), 6)
    expect(fades).toHaveLength(1)
    expect(level(fades[0])).toBeCloseTo(before, 6)
    // And from there it closes back in rather than dropping away first.
    tickFades(fades, CLOSE_IN)
    expect(level(fades[0])).toBeGreaterThan(before)
  })

  it('start another fade at 31 degrees', () => {
    const fades: Fade[] = []
    addFade(fades, 0, 6)
    addFade(fades, deg(31), 6)
    expect(fades).toHaveLength(2)
  })

  it('hold the fade up for another 0.23 s when a second hit lands during the hold', () => {
    const fades: Fade[] = []
    addFade(fades, 0, 6)
    tickFades(fades, 0.28)
    addFade(fades, 0, 6)
    tickFades(fades, 0.2)
    expect(level(fades[0])).toBeCloseTo(0.86, 9)
  })

  it('never pass eight sides, dropping the weakest', () => {
    const fades: Fade[] = []
    for (let i = 0; i < MOST_FADES; i++) {
      addFade(fades, deg(i * 40), 6)
      tickFades(fades, 0.05)
    }
    expect(fades).toHaveLength(MOST_FADES)
    addFade(fades, deg(5 * 40 + 20), 6)
    expect(fades).toHaveLength(MOST_FADES)
    expect(fades.some((f) => Math.abs(f.bearing - deg(5 * 40 + 20)) < 1e-9)).toBe(true)
  })

  it('never blink: hits every 0.12 s, the fastest the game allows, dip at most three times a second', () => {
    // The pack bites round the player from four sides, one a tick of immunity apart.
    const fades: Fade[] = []
    const samples: number[] = []
    const probe = [
      [0, 0.9],
      [0.9, 0],
      [0, -0.9],
      [-0.9, 0],
    ]
    for (let n = 0; n < 6 * 5; n++) {
      if (n % 7 === 0) addFade(fades, deg(90 * ((n / 7) % 4)), 6)
      tickFades(fades, STEP)
      const hurt = fades.map((f) => toward(f, 0))
      samples.push(Math.max(...probe.map(([x, y]) => shutAt(x, y, hurt))))
    }
    let dips = 0
    for (let i = 2; i < samples.length; i++) {
      if (samples[i - 1] < samples[i - 2] - 0.02 && samples[i] > samples[i - 1] + 0.02) dips++
    }
    expect(dips).toBeLessThanOrEqual(3)
  })
})

describe('where the fade falls', () => {
  const bite = (bearing: number): Fade => ({ bearing, size: 0, age: CLOSE_IN })

  it('shuts a bite from behind at the bottom and leaves the top clear', () => {
    const hurt = [toward(bite(deg(180)), 0)]
    expect(shutAt(0, -0.9, hurt)).toBeGreaterThan(0.7)
    expect(shutAt(0, 0.9, hurt)).toBeLessThan(0.45)
  })

  it('shuts one from the right at the right edge and leaves the left clearer', () => {
    // Bearing minus 90 degrees is to the right of a player facing yaw 0.
    const hurt = [toward(bite(deg(-90)), 0)]
    expect(shutAt(0.9, 0, hurt)).toBeGreaterThan(0.7)
    expect(shutAt(-0.9, 0, hurt)).toBeLessThan(0.45)
  })

  it('keeps its place in the world as the player turns', () => {
    const behind = bite(deg(180))
    // Turned half way round, what was behind is ahead, so it is the top that shuts.
    const hurt = [toward(behind, Math.PI)]
    expect(shutAt(0, 0.9, hurt)).toBeGreaterThan(0.7)
    expect(shutAt(0, -0.9, hurt)).toBeLessThan(0.45)
  })

  it('shuts at most about a tenth of the middle, at full strength', () => {
    const fades = [0, 90, 180, 270].map((d) => ({ bearing: deg(d), size: 1, age: CLOSE_IN }))
    for (const f of fades) expect(shutAt(0, 0, [toward(f, 0)])).toBeLessThanOrEqual(0.12 * HIT_STRENGTH)
    expect(shutAt(0, 0, fades.map((f) => toward(f, 0)))).toBeLessThanOrEqual(0.12 * HIT_STRENGTH)
  })

  it('puts about a third of the view more than half shut for one Grub bite', () => {
    const share = shareHalfShut([bite(deg(180))], 0)
    expect(share).toBeGreaterThan(0.25)
    expect(share).toBeLessThan(0.38)
  })

  it('never shuts a pixel fully, so the world stays to be seen', () => {
    const fades = [0, 90, 180, 270].map((d) => ({ bearing: deg(d), size: 1, age: CLOSE_IN }))
    const hurt = fades.map((f) => toward(f, 0))
    for (const [x, y] of [[0, 1], [1, 1], [-1, -1], [0, -1]]) expect(shutAt(x, y, hurt)).toBeLessThanOrEqual(0.97)
  })
})

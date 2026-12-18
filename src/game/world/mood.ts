import { FOG, RAMPS } from '../data/palette.ts'

/**
 * Each level's own light and air, in one table.
 *
 * Every colour is an entry of the palette (`mood.test.ts` holds it), so the
 * palette pass in `engine/quantize.ts` has the exact colour to draw rather than
 * the nearest of 125.
 */
export interface Mood {
  /** What the lamps give off, as light on the floor and walls. */
  lamp: number
  /** The glass of a lamp fitting, drawn unlit. */
  bulb: number
  /** What the fog fades to and what is drawn where there is no geometry. */
  fog: number
  /** The player's lantern. */
  lantern: number
  /** How much more a ceiling lamp gives than a wall lamp, which is 1. */
  ceiling: number
}

export const MOODS: Record<string, Mood> = {
  e1m1: {
    lamp: RAMPS.lamp[5],
    bulb: RAMPS.lamp[6],
    fog: FOG,
    lantern: RAMPS.banana[7],
    ceiling: 1.6,
  },
  e1m2: {
    lamp: RAMPS.salt[5],
    bulb: RAMPS.salt[7],
    fog: RAMPS.grey[1],
    lantern: RAMPS.salt[4],
    ceiling: 1.5,
  },
  e1m3: {
    lamp: RAMPS.tile[5],
    bulb: RAMPS.lime[7],
    fog: RAMPS.murk[1],
    lantern: RAMPS.moss[7],
    ceiling: 1.35,
  },
  e1m4: {
    lamp: RAMPS.ice[7],
    bulb: RAMPS.ice[6],
    fog: RAMPS.ice[1],
    lantern: RAMPS.ice[6],
    ceiling: 1.55,
  },
  e1m5: {
    lamp: RAMPS.flesh[7],
    bulb: RAMPS.salt[6],
    fog: RAMPS.flesh[0],
    lantern: RAMPS.salt[3],
    ceiling: 1.35,
  },
}

/** A level the table does not name keeps the look every level had before it. */
const PLAIN: Mood = {
  lamp: RAMPS.lamp[5],
  bulb: RAMPS.lamp[6],
  fog: FOG,
  lantern: 0xbfe08a,
  ceiling: 1,
}

export const moodOf = (levelId: string): Mood => MOODS[levelId] ?? PLAIN

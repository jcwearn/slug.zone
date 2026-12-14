import { describe, expect, it } from 'vitest'
import { damage } from '../enemies/fsm.ts'
import { spawnEnemy } from '../enemies/enemy.ts'
import {
  barLine,
  createFight,
  FIGHT_RADIUS,
  layerVoices,
  restingBars,
  rewind,
  sense,
  threatNear,
  type Fight,
} from './fight.ts'
import { cellar } from './songs/cellar.ts'
import { cold } from './songs/cold.ts'

/**
 * Asked for: the drums and chords join at the next bar when a provoked, living
 * creature is near the player, and leave a few bars after the last one dies.
 */

/** A real creature that has been shot, which is one of the ways it is provoked. */
function provoked(type: string, x: number, z: number) {
  const enemy = spawnEnemy(type, x, z)
  damage(enemy.mind, enemy.def, 1, () => 1)
  return enemy
}

describe('a threat', () => {
  it('is a provoked, living creature near the player', () => {
    expect(threatNear([provoked('grub', 4, 1)], 1, 1)).toBe(true)
  })

  it('is not a creature that has yet to notice you', () => {
    expect(threatNear([spawnEnemy('grub', 2, 1)], 1, 1)).toBe(false)
  })

  it('is not a creature you have killed', () => {
    const grub = provoked('grub', 2, 1)
    damage(grub.mind, grub.def, grub.def.hp, () => 1)
    expect(threatNear([grub], 1, 1)).toBe(false)
  })

  it('is not a creature left far behind', () => {
    expect(threatNear([provoked('grub', 1 + FIGHT_RADIUS, 1)], 1, 1)).toBe(true)
    expect(threatNear([provoked('grub', 1.1 + FIGHT_RADIUS, 1)], 1, 1)).toBe(false)
  })

  it('is any one of a crowd', () => {
    const crowd = [spawnEnemy('grub', 2, 1), provoked('spitter', 40, 1), provoked('brute', 1, 5)]
    expect(threatNear(crowd, 1, 1)).toBe(true)
  })
})

describe('the fight layer', () => {
  /** Whether the layer is in for each of the next `count` bars, with nothing about. */
  const quietBars = (fight: Fight, count: number) =>
    Array.from({ length: count }, () => {
      barLine(fight)
      return fight.joined
    })

  /** A fight under way, whose last threat went part way through this bar. */
  function justCleared(): Fight {
    const fight = createFight()
    sense(fight, true)
    barLine(fight)
    sense(fight, true)
    sense(fight, false)
    return fight
  }

  it('stays out while nothing is after you', () => {
    expect(quietBars(createFight(), 3)).toEqual([false, false, false])
  })

  it('waits for the next bar line to join', () => {
    const fight = createFight()
    sense(fight, true)
    expect(fight.joined).toBe(false)
    barLine(fight)
    expect(fight.joined).toBe(true)
  })

  it('joins for a threat that came and went inside one bar', () => {
    const fight = createFight()
    sense(fight, true)
    sense(fight, false)
    barLine(fight)
    expect(fight.joined).toBe(true)
  })

  it('leaves after four whole quiet bars', () => {
    const fight = justCleared()
    // The first line closes the bar the threat was in.
    expect(quietBars(fight, 6)).toEqual([true, true, true, true, true, false])
  })

  it('counts its quiet bars again after another threat', () => {
    const fight = justCleared()
    quietBars(fight, 3)
    sense(fight, true)
    sense(fight, false)
    expect(quietBars(fight, 6)).toEqual([true, true, true, true, true, false])
  })

  it('joins a song restarted mid-fight at its first bar line', () => {
    const fight = createFight()
    sense(fight, true)
    barLine(fight)
    rewind(fight)
    expect(fight.joined).toBe(false)
    barLine(fight)
    expect(fight.joined).toBe(true)
  })

  it('carries no old fight into a song restarted after one', () => {
    const fight = justCleared()
    rewind(fight)
    expect(quietBars(fight, 2)).toEqual([false, false])
  })
})

/** Asked for: the chords stay in where the melody rests, and the drums still wait. */
describe('a bar where the tune rests', () => {
  it('is one with no melody note, so a pickup is not', () => {
    // The Damp Cellar holds its tune back until a pickup in its fourth bar.
    expect([...restingBars(cellar())]).toEqual([0, 1, 2])
  })

  it('is found wherever it falls, not only at the start', () => {
    // The Cold Store's four bar intro, and the last two bars before it loops.
    expect([...restingBars(cold())]).toEqual([0, 1, 2, 3, 30, 31])
  })

  it('keeps the chords and leaves the drums out while calm', () => {
    expect(layerVoices(createFight(), true)).toEqual({ drums: false, chords: true })
  })

  it('leaves a bar with a tune to the tune and bass while calm', () => {
    expect(layerVoices(createFight(), false)).toEqual({ drums: false, chords: false })
  })

  it('takes both voices in a fight, tune or no tune', () => {
    const fight = createFight()
    sense(fight, true)
    barLine(fight)
    expect(layerVoices(fight, false)).toEqual({ drums: true, chords: true })
    expect(layerVoices(fight, true)).toEqual({ drums: true, chords: true })
  })
})

import { describe, expect, it } from 'vitest'
import { onward } from '../campaign.ts'
import { hitEnemy, spawnEnemy, type Enemy } from '../enemies/enemy.ts'
import { step, type Perception } from '../enemies/fsm.ts'
import { mulberry32 } from '../engine/math.ts'
import { LEVELS } from '../world/levels/index.ts'
import { trackFor } from './cue.ts'
import { SONGS } from './songs/index.ts'

/**
 * The approved music plan: the boss theme starts when the Matriarch first
 * notices the player and gives way to the level's song when she dies, dying
 * brings the level's song back, the tally screen has a jingle and the end of
 * the episode a theme of its own.
 */

const NEST = LEVELS[LEVELS.length - 1]

const matriarch = () => spawnEnemy('matriarch', 25.5, 9.5)
const grub = () => spawnEnemy('grub', 21.5, 10.5)

/** Shot from the doorway side, as the game does it. */
const shoot = (enemy: Enemy, damage: number) =>
  hitEnemy(enemy, damage, 0, enemy.x - 3, enemy.z, mulberry32(1))

const playing = (enemies: Enemy[], dead = false) => trackFor(NEST.music, null, dead, enemies)

const STEP = 1 / 60

describe('the track that plays', () => {
  it('is the level song while the Matriarch has not noticed anyone', () => {
    expect(playing([matriarch(), grub()])).toBe('nest')
  })

  it('is the level song however many other creatures are awake', () => {
    const awake = grub()
    shoot(awake, 1)
    expect(playing([matriarch(), awake])).toBe('nest')
  })

  it('is the boss theme once she is shot', () => {
    const boss = matriarch()
    shoot(boss, 1)
    expect(playing([grub(), boss])).toBe('matriarch')
  })

  it('is the boss theme once she sees the player', () => {
    const boss = matriarch()
    step(boss.mind, boss.def, { distance: 8, hasLineOfSight: true, angleToPlayer: 0 }, STEP)
    expect(playing([grub(), boss])).toBe('matriarch')
  })

  // The plan ends the theme on her death, not on her losing the player.
  it('stays the boss theme after she loses the player and goes back to her post', () => {
    const boss = matriarch()
    shoot(boss, 1)
    const lost: Perception = {
      distance: 20,
      hasLineOfSight: false,
      angleToPlayer: Math.PI,
      arrived: true,
    }
    for (let t = 0; boss.mind.state !== 'idle' && t < 30; t += STEP) {
      step(boss.mind, boss.def, lost, STEP)
    }
    expect(boss.mind.state).toBe('idle')
    expect(playing([boss])).toBe('matriarch')
  })

  it('goes back to the level song on the shot that kills her', () => {
    const boss = matriarch()
    shoot(boss, boss.def.hp)
    expect(playing([boss])).toBe('nest')
  })

  it('goes back to the level song when the player dies to her', () => {
    const boss = matriarch()
    shoot(boss, 1)
    expect(playing([boss], true)).toBe('nest')
  })

  it('is the jingle on a tally with a level still to come', () => {
    expect(trackFor('cellar', onward(LEVELS[0].id), false, [])).toBe('clear')
  })

  it('is the ending on the last tally, even with her walked past and awake', () => {
    const boss = matriarch()
    shoot(boss, 1)
    expect(trackFor(NEST.music, onward(NEST.id), false, [boss])).toBe('ending')
  })

  it('is always a song the registry has', () => {
    const boss = matriarch()
    shoot(boss, 1)
    const asked = [
      playing([boss]),
      trackFor('cellar', onward(LEVELS[0].id), false, []),
      trackFor(NEST.music, onward(NEST.id), false, []),
    ]
    expect(asked.filter((id) => !(id in SONGS))).toEqual([])
  })
})

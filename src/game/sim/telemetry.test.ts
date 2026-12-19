import { describe, expect, it } from 'vitest'
import { generateLevel } from '../rooms/generate.ts'
import { CELLAR } from '../world/cellar.fixture.ts'
import { parseLevel } from '../world/level.ts'
import { runLevel } from './run.ts'
import { createTelemetry } from './telemetry.ts'
import { advance, createSim } from './world.ts'

describe('what woke the creatures of a room that was opened', () => {
  // Opening a room wakes all of it once one creature notices. The creature that noticed saw the
  // player; the others were woken by the room. On floor 25, a player standing still in the first
  // doorway is noticed by one creature and the room wakes two more.
  it('names the one that saw the player and the two the room woke', () => {
    const run = runLevel(generateLevel(0, 25).source, {
      player: 'still',
      seed: 25,
      doorway: true,
      seconds: 25,
    })
    const causes = run.creatures.flatMap((c) => (c.hunt ? [c.hunt.cause] : [])).sort()
    expect(causes).toEqual(['room', 'room', 'saw'])
  })
})

describe('a creature seen before it noticed you', () => {
  // The own-business plan asks the report how many were seen moving, and every
  // routine walks: none is as quick as a creature on the hunt.
  it('counts as moving while it grazes', () => {
    const row = '#' + '.'.repeat(16) + '#'
    const hall = parseLevel({
      ...CELLAR,
      ambushes: [],
      grid: ['#'.repeat(18), row, row, row, '#'.repeat(18)],
      // Thirteen cells off: in the player's view, and out of a Grub's sight.
      entities: [
        { type: 'player', x: 1.5, z: 2.5, angle: -Math.PI / 2 },
        { type: 'grub', x: 14.5, z: 2.5 },
      ],
    })
    const world = createSim(hall, 1)
    const telemetry = createTelemetry(world)
    for (let tick = 0; tick < 600; tick++) {
      advance(world, new Set())
      telemetry.sample()
    }

    const [grub] = telemetry.creatures
    expect(grub).toMatchObject({ woke: null, seenBefore: true, movedBefore: true })
  })
})

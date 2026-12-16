import { describe, expect, it } from 'vitest'
import { generateLevelOne } from '../rooms/generate.ts'
import e1m5 from '../world/levels/e1m5.ts'
import { parseLevel } from '../world/level.ts'
import { runLevel } from './run.ts'
import { createTelemetry } from './telemetry.ts'
import { advance, createSim } from './world.ts'

describe('what woke each creature', () => {
  // A report has to tell a creature that noticed the player from one a
  // neighbour sent. On seed 7, with the player holding the spawn and shooting,
  // two of E1M5's Slimebloats set off without having seen them or been in
  // earshot to look: a Grub's call brings each.
  it('names the two E1M5 Slimebloats that move on seed 7 as called', () => {
    const run = runLevel(e1m5, { player: 'hold', seed: 7 })
    const type = (id: number) => run.creatures.find((c) => c.id === id)?.type

    const woken = run.creatures
      .filter((c) => c.type === 'slimebloat' && c.hunt)
      .map((c) => [c.hunt!.cause, c.hunt!.by === null ? null : type(c.hunt!.by)])

    expect(woken).toEqual([
      ['called', 'grub'],
      ['called', 'grub'],
    ])
  })
})

describe('what woke the creatures of a room that was opened', () => {
  // Opening a room wakes all of it once one creature notices. The creature that noticed saw the
  // player; the others were woken by the room. On floor 11, a player standing still in the first
  // doorway is noticed by one creature and the room wakes two more.
  it('names the one that saw the player and the two the room woke', () => {
    const run = runLevel(generateLevelOne(11).source, {
      player: 'still',
      seed: 11,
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
      ...e1m5,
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

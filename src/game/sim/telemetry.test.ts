import { describe, expect, it } from 'vitest'
import e1m5 from '../world/levels/e1m5.ts'
import { runLevel } from './run.ts'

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

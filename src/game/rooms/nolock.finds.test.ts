import { expect, it } from 'vitest'
import { stuck } from './stuck.ts'

/** SLZ-93: a player that opens the hidden wall, which a locked room must never let it do, is never locked in either. */
it.each(['bot', 'explore'] as const)(
  'never leaves the %s locked in, finding every wall, on seeds 1 to 200',
  (player) => {
    const problems = Array.from({ length: 200 }, (_, i) =>
      stuck(player, i + 1, 300, false, true),
    ).filter(Boolean)
    expect(problems).toEqual([])
  },
  900_000,
)

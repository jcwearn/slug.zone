import { expect, it } from 'vitest'
import { audit } from './audit.ts'

/**
 * The captain's ask: opening a door must not let a player shoot a room from outside it. The
 * explorer, which fights from doorways and back through them, and the route bot play floors
 * 101 to 200. A hit within reach of a dying Slimebloat's burst, which goes through walls, is
 * left out and named, so the exception shows in the failure rather than hiding in the audit.
 */
it.each(['explore', 'bot'] as const)(
  'never hurts a creature of a room not cleared from outside it, 101 to 200, %s',
  (who) => {
    const runs = Array.from({ length: 100 }, (_, i) => audit(who, i + 101, 400))
    expect(
      runs.reduce((n, r) => n + r.hurt, 0),
      `${who} hurt nothing`,
    ).toBeGreaterThan(100)
    expect(runs.flatMap((r) => r.shotFromOutside)).toEqual([])
    // Over 200 floors one hit of each player was a burst's: more than that means shots leak through the excuse.
    const excused = runs.flatMap((r) => r.excused)
    expect(excused.length, excused.join('\n')).toBeLessThanOrEqual(2)
    // Spreading rot reaches through walls on its own, so its hits are named, not counted as shots.
    const rotted = runs.flatMap((r) => r.rotted)
    expect(rotted.length, rotted.join('\n')).toBeLessThanOrEqual(2)
  },
  900_000,
)

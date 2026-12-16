import { expect, it } from 'vitest'
import { audit } from './audit.ts'

/**
 * The captain's ask: opening a door must not let a player shoot a room from outside it. The
 * explorer, which fights from doorways and back through them, plays floors 101 to 200.
 */
it('never hurts a creature of a room not cleared from outside it, on floors 101 to 200', () => {
  const runs = Array.from({ length: 100 }, (_, i) => audit('explore', i + 101, 400))
  expect(
    runs.reduce((n, r) => n + r.hurt, 0),
    'the explorer hurt nothing',
  ).toBeGreaterThan(100)
  expect(runs.flatMap((r) => r.shotFromOutside)).toEqual([])
}, 900_000)

import { expect, it } from 'vitest'
import { audit } from './audit.ts'

/**
 * The captain's ask, from the other side: a player with no sense, random steps, shots and use for
 * two minutes, is never overlapped by the bars or a door, never locked in with nothing to kill,
 * and never left outside a locked room. Floors 101 to 150.
 */
it('breaks none of the hallway rules, on floors 101 to 150', () => {
  const runs = Array.from({ length: 50 }, (_, i) => audit('mash', i + 101, 120))
  expect(
    runs.reduce((n, r) => n + r.opened, 0),
    'it opened rooms',
  ).toBeGreaterThan(20)
  const total = (key: 'overlapped' | 'bothOpen' | 'trapped' | 'outside') =>
    runs.reduce((n, r) => n + r[key], 0)
  expect({
    overlapped: total('overlapped'),
    bothOpen: total('bothOpen'),
    trapped: total('trapped'),
    outside: total('outside'),
  }).toEqual({ overlapped: 0, bothOpen: 0, trapped: 0, outside: 0 })
  expect(runs.flatMap((r) => r.shotFromOutside)).toEqual([])
}, 900_000)

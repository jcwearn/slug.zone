import { expect, it } from 'vitest'
import { stuck } from './stuck.ts'

/** A player locked in a room with nothing left to kill is stuck for good: the gates lift only when a fight is cleared. */

it('never leaves the explorer locked in with nothing to kill', () => {
  const problems = Array.from({ length: 150 }, (_, i) => stuck('explore', i + 1, 400)).filter(
    Boolean,
  )
  expect(problems).toEqual([])
}, 900_000)

it('never leaves a player shooting from the first doorway locked in with nothing to kill', () => {
  // Both rooms lock as one fight, so the door between them stays open.
  const problems = Array.from({ length: 150 }, (_, i) => stuck('hold', i + 1, 90, true)).filter(
    Boolean,
  )
  expect(problems).toEqual([])
}, 900_000)

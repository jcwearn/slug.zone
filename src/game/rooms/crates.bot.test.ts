import { expect, it } from 'vitest'
import { atCrates } from './crates.shared.ts'

/** The route bot opens every crate in a room it clears, over 200 floors, and is stuck on none. */
it('opens every crate in a cleared room on 200 floors, with the route bot', () => {
  const problems = Array.from({ length: 200 }, (_, i) => atCrates('bot', i + 1, 400)).filter(
    Boolean,
  )
  expect(problems).toEqual([])
}, 900_000)

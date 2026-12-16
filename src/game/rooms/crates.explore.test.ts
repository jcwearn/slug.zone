import { expect, it } from 'vitest'
import { atCrates } from './crates.shared.ts'

/** The explorer, which does not know the way, opens every crate in a room it clears, over 200 floors. */
it('opens every crate in a cleared room on 200 floors, with the explorer', () => {
  const problems = Array.from({ length: 200 }, (_, i) => atCrates('explore', i + 1, 500)).filter(
    Boolean,
  )
  expect(problems).toEqual([])
}, 900_000)

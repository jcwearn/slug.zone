import { expect, it } from 'vitest'
import { atCrates } from './crates.shared.ts'

/** SLZ-93: a player that opens the hidden wall opens, works and leaves nothing in the crate behind it. */
it("opens every crate on 200 floors, the hidden room's too, with the explorer that finds walls", () => {
  const problems = Array.from({ length: 200 }, (_, i) =>
    atCrates('explore', i + 1, 500, true),
  ).filter(Boolean)
  expect(problems).toEqual([])
}, 900_000)

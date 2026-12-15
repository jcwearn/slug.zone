import { expect, it } from 'vitest'
import { stuck } from './stuck.ts'

/** A player locked in a room with nothing left to kill is stuck for good: the gates lift only when a fight is cleared. */

it('never leaves the bot locked in with nothing to kill, on seeds 501 to 1000', () => {
  const problems = Array.from({ length: 500 }, (_, i) => stuck('bot', i + 501, 300)).filter(Boolean)
  expect(problems).toEqual([])
}, 900_000)

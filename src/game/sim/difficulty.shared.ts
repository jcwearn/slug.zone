import { appendFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { playEpisode } from './episode.ts'
import type { PlayerName } from './players.ts'
import { LEVELS } from '../world/levels/index.ts'

/**
 * Whole runs, 200 seeded, one scripted player: the plan's difficulty targets.
 * `explore` clears every room it finds and `bot` goes straight to the way out;
 * both take a random perk at each chest. Never fewer than 200 runs: at 40 the
 * finished share moves by ten points between two seeds' worth of luck.
 */

const SEEDS = Array.from({ length: 200 }, (_, i) => i + 1)
/** A level may end at most this share of the runs that reach it, when every room is cleared. */
const MOST_ENDED = 1 / 3

/** `finds` is the share of hidden walls the player opens: 0 ignores them all, 1 finds every one. */
export function describeRuns(player: PlayerName, finishes: [number, number], finds = 0): void {
  const runs = SEEDS.map((seed) => playEpisode({ seed, perks: true, player, finds }))
  const finished = runs.filter((r) => r.finished).length
  const per100 = finished / 2
  if (process.env.RUNS_OUT)
    appendFileSync(
      process.env.RUNS_OUT,
      `${player} finding ${finds}: finished ${per100} in 100 of ${runs.length}\n`,
    )

  describe(`200 seeded runs of the whole episode by the ${player} player finding ${finds} of the walls`, () => {
    it(`finish between ${finishes[0]} and ${finishes[1]} in 100`, () => {
      expect(per100).toBeGreaterThanOrEqual(finishes[0])
      expect(per100).toBeLessThanOrEqual(finishes[1])
    })

    it('never stall: every run that stops has died or got out', () => {
      const stopped = runs.flatMap((r) => r.ends).filter((end) => end !== 'exit' && end !== 'died')
      expect(stopped).toEqual([])
    })

    if (player === 'explore') {
      it.each(LEVELS.map((l, i) => [l.id, i] as const))(
        'leave %s ending no more than a third of the runs that reach it',
        (_id, index) => {
          const reached = runs.filter((r) => r.ends.length > index).length
          const ended = runs.filter((r) => r.ends.length > index && r.ends[index] !== 'exit').length
          expect(ended / reached).toBeLessThanOrEqual(MOST_ENDED)
        },
      )
    }
  })
}

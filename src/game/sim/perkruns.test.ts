import { appendFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { playEpisode } from './episode.ts'

/**
 * The approved roguelike plan's acceptance: perks on finish more of 200
 * seeded runs than perks off. The route bot plays all five levels of each run
 * on one life, level one being the floor its seed draws, taking a random perk at
 * each chest in one set of runs and none in the other: the same floors, the same
 * seeds.
 */

const SEEDS = Array.from({ length: 200 }, (_, i) => i + 1)

const finished = (perks: boolean) =>
  SEEDS.filter((seed) => playEpisode({ seed, perks }).finished).length

describe('200 seeded runs of the whole episode', () => {
  const off = finished(false)
  const on = finished(true)

  if (process.env.RUNS_OUT)
    appendFileSync(process.env.RUNS_OUT, `perks off ${off}, perks on ${on}\n`)

  it('are finished more often with perks than without', () => {
    expect(on, `finished ${on} with perks, ${off} without`).toBeGreaterThan(off)
  })
})

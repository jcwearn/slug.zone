import { describe, expect, it } from 'vitest'
import { bankLevel, createRun, levelSeed, summarise, summaryLines } from './run.ts'
import { createSession } from './session.ts'
import { measureText, hasGlyph } from './ui/font.ts'
import { parseLevel } from './world/level.ts'
import { FLOORS } from './world/floors.fixture.ts'

const level = parseLevel(FLOORS[0])
const finished = (kills: number, elapsed: number) => {
  const session = createSession(level, 10, 0)
  session.kills = kills
  session.elapsed = elapsed
  return session
}

// The brief: one run seed decides every roll in the run, and the same seed
// gives the same rolls.
describe('levelSeed', () => {
  it('is the same for the same run seed and level', () => {
    expect(levelSeed(createRun(1, 1234), 2)).toBe(levelSeed(createRun(7, 1234), 2))
  })

  it('differs between levels of one run, and between runs', () => {
    const seeds = [0, 1, 2, 3, 4].map((i) => levelSeed(createRun(1, 99), i))
    expect(new Set(seeds).size).toBe(5)
    expect(levelSeed(createRun(1, 100), 0)).not.toBe(levelSeed(createRun(1, 99), 0))
  })

  it('is an unsigned 32-bit integer', () => {
    for (let i = 0; i < 5; i++) {
      const seed = levelSeed(createRun(1, 0xffffffff), i)
      expect(Number.isInteger(seed) && seed >= 0 && seed < 2 ** 32).toBe(true)
    }
  })
})

describe('summarise', () => {
  const where = { index: 2, count: 5, name: 'Brine Vats' }

  it('adds the level in play to the levels already banked', () => {
    const run = createRun(3, 1)
    bankLevel(run, finished(4, 60.5))
    bankLevel(run, finished(6, 100))
    const summary = summarise(run, finished(5, 30), where, new Set(['saltshaker']))
    expect(summary).toMatchObject({ number: 3, level: 3, levels: 5, kills: 15, seconds: 190.5 })
  })

  it('lists the weapons held in slot order, without a leading article', () => {
    const owned = new Set(['saltlick', 'saltshaker', 'grinder'])
    const { weapons } = summarise(createRun(1, 1), finished(0, 0), where, owned)
    expect(weapons).toEqual(['Salt Shaker', 'Grinder', 'Salt Lick'])
  })
})

describe('summaryLines', () => {
  it('shows the run number, level reached, kills, time and weapons, and fits the screen', () => {
    const run = createRun(12, 1)
    const owned = new Set(
      Object.keys({ saltshaker: 1, grinder: 1, sprinkler: 1, icemelter: 1, saltlick: 1 }),
    )
    const lines = summaryLines(
      summarise(run, finished(31, 245), { index: 3, count: 5, name: 'Cold Store' }, owned),
    )
    expect(lines.slice(0, 2)).toEqual(['RUN 12   LEVEL 4 OF 5  COLD STORE', 'KILLS 31   TIME 4:05'])
    expect(lines.slice(2).join(' ')).toContain('SALT SHAKER / GRINDER / SPRINKLER')
    for (const line of lines) {
      expect([...line].filter((ch) => !hasGlyph(ch))).toEqual([])
      expect(measureText(line)).toBeLessThanOrEqual(320)
    }
  })
})

describe('best this visit', () => {
  // The captain's ask: from the second run a line shows the best level, memory only.
  const owned = new Set(['saltshaker'])
  const where = { index: 2, count: 5, name: 'Brine Vats' }
  it('shows nothing on the first run, and the best level from the second', () => {
    const first = summarise(createRun(1, 1), finished(0, 0), where, owned, new Set(), { best: 3 })
    expect(summaryLines(first).join('|')).not.toContain('BEST')
    const second = summarise(createRun(2, 1), finished(0, 0), where, owned, new Set(), { best: 3 })
    expect(summaryLines(second)).toContain('BEST THIS VISIT: LEVEL 3')
  })

  it('fits the picture beside the longest list of weapons and perks', () => {
    const all = new Set(
      Object.keys({
        saltshaker: 1,
        grinder: 1,
        sprinkler: 1,
        icemelter: 1,
        saltlick: 1,
        saltsaw: 1,
      }),
    )
    const lines = summaryLines(
      summarise(createRun(20, 1), finished(31, 245), where, all, new Set(), { best: 5 }),
    )
    for (const line of lines) expect(measureText(line)).toBeLessThanOrEqual(320)
  })
})

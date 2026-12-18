import { describe, expect, it } from 'vitest'
import { compare, duos, TRICKS } from './tricks.ts'

/**
 * The perk plan: a perk that asks to be played a certain way is held to a fight played that way,
 * and the perk has to beat the same fight with the plain weapon, played the way a plain weapon is.
 * A perk that only reads differently and plays the same would show as no gain here.
 */

const SEEDS = 24

/** Ten percent better on the clock, or on health lost, and never losing a fight the plain one won. */
const better = (perk: Row, plain: Row) =>
  perk.won >= plain.won && (perk.secs < plain.secs * 0.9 || perk.hurt < plain.hurt * 0.9)

interface Row {
  secs: number
  hurt: number
  won: number
}

const rows = compare(SEEDS)
const pairs = duos(SEEDS)

if (process.env.TRICK_OUT) {
  const c = (r: Row) => `${r.secs}s ${r.hurt}hp won ${r.won.toFixed(2)}`
  console.log(
    [
      ...rows.map((r) => `${r.id}: plain ${c(r.plain)} | perk ${c(r.perk)}`),
      ...pairs.map(
        (d) =>
          `${d.id}: none ${c(d.none)} | ${d.each.map(([p, r]) => `${p} ${c(r)}`).join(' | ')} | both ${c(d.both)}`,
      ),
    ].join('\n'),
  )
}

describe('a perk played its way', () => {
  it('has a duel for every perk that needs a way of playing', () => {
    expect(rows.map((r) => r.id).sort()).toEqual(TRICKS.map((t) => t.id).sort())
  })

  it.each(rows.map((r) => [r.id, r] as const))('%s beats the plain weapon', (_id, row) => {
    expect(better(row.perk, row.plain), JSON.stringify(row)).toBe(true)
  })
})

describe('two perks of one weapon played their way', () => {
  it.each(pairs.map((d) => [d.id, d] as const))(
    '%s beats the weapon with neither, and with either alone',
    (_id, d) => {
      expect(better(d.both, d.none), 'beats neither').toBe(true)
      for (const [id, alone] of d.each) {
        expect(d.both.won, id).toBeGreaterThanOrEqual(alone.won)
      }
    },
  )
})

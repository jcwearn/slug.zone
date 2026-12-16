import { describe, expect, it } from 'vitest'
import { barFill, newHold, stepHold, type Use } from './crateuse.ts'
import { TAP_SECONDS, TRADE_SECONDS } from './rooms.ts'

const DT = 1 / 60

/** Hold the key for `seconds` at an open crate, then let go, and say what it came to. */
function press(seconds: number, { trade = true, near = true } = {}): Use[] {
  const hold = newHold()
  const out: Use[] = []
  for (let t = 0; t < seconds; t += DT) out.push(stepHold(hold, DT, true, near, trade))
  out.push(stepHold(hold, DT, false, near, trade))
  return out.filter((u) => u !== 'none')
}

describe('E at an open crate', () => {
  it('takes everything with a tap shorter than 0.2 s, on letting go', () => {
    expect(press(TAP_SECONDS - 0.05)).toEqual(['take'])
  })

  it('does nothing when let go between a tap and the trade', () => {
    expect(press((TAP_SECONDS + TRADE_SECONDS) / 2)).toEqual([])
  })

  it('gives the item up once, at 0.6 s, and not again on letting go', () => {
    expect(press(1.5)).toEqual(['trade'])
    const hold = newHold()
    let paidAt = -1
    for (let i = 0; i < 90; i++) {
      if (stepHold(hold, DT, true, true, true) === 'trade' && paidAt < 0) paidAt = i * DT
    }
    expect(paidAt).toBeGreaterThanOrEqual(TRADE_SECONDS - DT)
    expect(paidAt).toBeLessThan(TRADE_SECONDS + DT)
  })

  it('is not offered the trade at full health: a long hold does nothing', () => {
    expect(press(1.5, { trade: false })).toEqual([])
  })

  it('counts neither the press that was already down nor one begun out of reach', () => {
    const hold = newHold()
    // Down before the crate was in reach, or the very press that lifted the lid.
    for (let i = 0; i < 5; i++) expect(stepHold(hold, DT, true, false, true)).toBe('none')
    for (let i = 0; i < 90; i++) expect(stepHold(hold, DT, true, true, true)).toBe('none')
    expect(stepHold(hold, DT, false, true, true)).toBe('none')
  })

  it('drops a press when the crate goes out of reach', () => {
    const hold = newHold()
    for (let i = 0; i < 6; i++) stepHold(hold, DT, true, true, true)
    stepHold(hold, DT, true, false, true)
    expect(stepHold(hold, DT, false, true, true)).toBe('none')
  })

  it('fills a bar from the end of a tap to the trade', () => {
    const hold = newHold()
    stepHold(hold, DT, true, true, true)
    expect(barFill(hold)).toBe(0)
    const filled: number[] = []
    for (let t = 0; t < TRADE_SECONDS - 3 * DT; t += DT) {
      stepHold(hold, DT, true, true, true)
      filled.push(barFill(hold))
    }
    expect(filled.every((f, i) => i === 0 || f >= filled[i - 1])).toBe(true)
    expect(filled[filled.length - 1]).toBeGreaterThan(0.9)
  })
})

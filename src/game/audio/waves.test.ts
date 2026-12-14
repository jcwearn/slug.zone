import { describe, expect, it } from 'vitest'
import { lfsrNoise, pulsePartials } from './waves.ts'

describe('pulse partials', () => {
  // The duty cycle is which harmonics go missing: every second one at 50%,
  // every fourth at 25%, every eighth at 12.5%.
  it.each([
    [0.5, 2],
    [0.25, 4],
    [0.125, 8],
  ])('at duty %s drops exactly every harmonic divisible by %s', (duty, every) => {
    const missing = pulsePartials(duty, 16).flatMap((a, i) => (Math.abs(a) < 1e-9 ? [i + 1] : []))
    const expected = Array.from({ length: 16 }, (_, i) => i + 1).filter((k) => k % every === 0)
    expect(missing).toEqual(expected)
  })
})

describe('the noise register', () => {
  it('is 15 bits long: it repeats after 32767 clocks and not before', () => {
    // One sample per clock, so a sample index is a clock count.
    const noise = lfsrNoise(1, 32767 * 2, 1)
    const repeatsAfter = (period: number) =>
      noise.subarray(0, 32767).every((v, i) => v === noise[i + period])
    expect(repeatsAfter(32767)).toBe(true)
    // 32767 is 7 * 31 * 151; a shorter cycle would have to divide it.
    for (const divisor of [1, 7, 31, 151, 217, 1057, 4681]) {
      expect(repeatsAfter(divisor), `repeats after ${divisor}`).toBe(false)
    }
  })
})

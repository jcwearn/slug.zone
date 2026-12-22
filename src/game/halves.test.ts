import { describe, expect, it } from 'vitest'
import { DURATIONS } from '../../vitest.durations.ts'
import { allTestFiles, filesFor, partition, weightOf } from '../../vitest.halves.ts'

// Intent: CI runs the suite on two runners, so the two halves must together hold
// every test file, each file in exactly one (SLZ-145, the two-runner split).
describe('the two CI halves', () => {
  const files = allTestFiles()

  it('hold every test file, each in exactly one half', () => {
    const { 1: one, 2: two } = partition(files)
    expect([...one, ...two].sort()).toEqual(files)
    expect(new Set([...one, ...two]).size).toBe(files.length)
  })

  it('are within the heaviest listed file of each other', () => {
    const { 1: one, 2: two } = partition(files)
    const total = (list: string[]) => list.reduce((sum, file) => sum + weightOf(file), 0)
    const heaviest = Math.max(...Object.values(DURATIONS))
    expect(Math.abs(total(one) - total(two))).toBeLessThanOrEqual(heaviest)
  })

  it('refuse a switch that names neither half', () => {
    expect(() => filesFor('3')).toThrow('TEST_HALF must be 1 or 2')
  })
})

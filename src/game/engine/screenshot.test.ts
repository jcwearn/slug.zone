import { describe, expect, it } from 'vitest'
import { screenshotName } from './screenshot.ts'

describe('screenshotName', () => {
  it('is the local date and time, padded so that names sort by when they were taken', () => {
    expect(screenshotName(new Date(2026, 0, 2, 3, 4, 5))).toBe('slug-zone-2026-01-02-030405.png')
    expect(screenshotName(new Date(2026, 11, 16, 23, 59, 58))).toBe(
      'slug-zone-2026-12-16-235958.png',
    )
  })

  it('has nothing in it a filesystem refuses', () => {
    expect(screenshotName(new Date())).toMatch(/^[a-z0-9.-]+$/)
  })
})

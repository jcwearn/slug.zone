import { describe, expect, it } from 'vitest'
import { fitViewport, RT_HEIGHT, RT_WIDTH } from './renderer.ts'

// Intent (SLZ-99 window, fill): the picture fills the window's height in
// device pixels. The expected sizes are worked out by hand from the window
// sizes, not read back from fitViewport.
describe('fitViewport', () => {
  it("fills the height of the captain's 1470x760 window on a 2x screen: 1216x760, 83%", () => {
    const fit = fitViewport(1470, 760, 2)
    expect([fit.pixelWidth, fit.pixelHeight]).toEqual([2432, 1520])
    expect([fit.width, fit.height]).toEqual([1216, 760])
    expect(fit.marginTop).toBe(0)
    expect((fit.width * fit.height) / (1470 * 760)).toBeGreaterThan(0.82)
  })

  it('fills a 1920x969 window on a 1x screen: 1550x969, 81%', () => {
    const fit = fitViewport(1920, 969, 1)
    expect([fit.width, fit.height]).toEqual([1550, 969])
    expect([fit.pixelWidth, fit.pixelHeight]).toEqual([1550, 969])
  })

  it.each([
    // [window w, h, dpr, expected device-pixel size]
    [1440, 789, 1, 1262, 789],
    [1440, 789, 2, 2525, 1578],
    [1280, 800, 1, 1280, 800],
    [1280, 800, 2, 2560, 1600],
    [1366, 657, 1, 1051, 657],
    [1366, 657, 2, 2102, 1314],
    [1512, 860, 1, 1376, 860],
    [1512, 860, 2, 2752, 1720],
    [1920, 969, 2, 3101, 1938],
    [2560, 1300, 1, 2080, 1300],
    [2560, 1300, 2, 4160, 2600],
    // Narrower than 8:5: width decides and the picture is centred vertically.
    [600, 500, 1, 600, 375],
    [600, 500, 2, 1200, 750],
    // Smaller than the picture: overflows at 1 device pixel a pixel.
    [300, 220, 1, 320, 200],
    [300, 220, 2, 600, 375],
  ])('%ix%i at %ix: %i x %i device pixels', (w, h, dpr, pw, ph) => {
    const fit = fitViewport(w, h, dpr)
    expect([fit.pixelWidth, fit.pixelHeight]).toEqual([pw, ph])
    // The CSS size lands on exactly those device pixels.
    expect(fit.width * dpr).toBeCloseTo(pw, 9)
    expect(fit.height * dpr).toBeCloseTo(ph, 9)
  })

  it('keeps the 8:5 shape within a pixel', () => {
    for (const [w, h, dpr] of [
      [1470, 760, 2],
      [1920, 969, 1],
      [1366, 657, 1],
    ]) {
      const fit = fitViewport(w, h, dpr)
      expect(Math.abs(fit.pixelWidth / fit.pixelHeight - RT_WIDTH / RT_HEIGHT)).toBeLessThan(0.002)
    }
  })

  it('centres vertically when the window is taller than the picture', () => {
    const { height, marginTop } = fitViewport(1000, 900, 1)
    expect(height).toBe(625)
    expect(marginTop).toBe(137.5)
  })

  it('never goes below 1 device pixel a source pixel, and never a negative margin', () => {
    const fit = fitViewport(200, 150, 1)
    expect(fit.scale).toBe(1)
    expect([fit.width, fit.height]).toEqual([RT_WIDTH, RT_HEIGHT])
    expect(fit.marginTop).toBe(0)
  })
})

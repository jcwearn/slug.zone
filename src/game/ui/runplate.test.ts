import { describe, expect, it } from 'vitest'
import { measureText } from './font.ts'
import {
  barFilled,
  BAR_X,
  BAR_WIDTH,
  PLATE_GAP,
  PLATE_WIDTH,
  PLATE_ROWS,
  RUN_PLATE_Y,
  runPlateUp,
} from './runplate.ts'
import { CRATE_LINES_Y } from './screen.ts'
import { HUD_HEIGHT } from './hud.ts'
import { createSprint, SPRINT_SECONDS } from '../player/sprint.ts'

/** The RUN plate of the approved plan: up while the meter is not full, and never over a crate's lines. */
describe('the RUN plate', () => {
  it('is put away at a full meter and up as soon as it is spent', () => {
    const sprint = createSprint()
    expect(runPlateUp(sprint, false)).toBe(false)
    sprint.charge = SPRINT_SECONDS - 0.01
    expect(runPlateUp(sprint, false)).toBe(true)
  })

  it("is put away while a crate's lines are up, which are on the same rows", () => {
    const sprint = createSprint()
    sprint.charge = 2
    expect(runPlateUp(sprint, true)).toBe(false)
    // Same centre to the pixel, so showing both would draw one on the other.
    expect(Math.round(RUN_PLATE_Y * 200)).toBe(Math.round(CRATE_LINES_Y * 200))
  })

  it('sits three pixels over the status bar and fills its bar by the charge left', () => {
    expect(RUN_PLATE_Y * 200 - PLATE_ROWS / 2).toBeCloseTo(HUD_HEIGHT + PLATE_GAP, 6)
    const sprint = createSprint()
    sprint.charge = SPRINT_SECONDS / 2
    expect(barFilled(sprint)).toBe(BAR_WIDTH / 2)
    sprint.charge = 0
    expect(barFilled(sprint)).toBe(0)
  })

  it('keeps its label clear of the bar and the bar inside the plate', () => {
    // Seen failing in a live frame: the label ran into the bar's first pixels.
    expect(5 + measureText('RUN', 1)).toBeLessThan(BAR_X)
    expect(BAR_X + BAR_WIDTH).toBeLessThanOrEqual(PLATE_WIDTH - 2)
  })
})

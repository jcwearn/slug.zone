import { describe, expect, it } from 'vitest'
import {
  CLUTCH_GAP,
  FACE_X,
  FACE_Y,
  FIGURE_RIGHT,
  HUD_HEIGHT,
  ICON_X,
  LABEL_Y,
  SEGMENTS,
  SLOT_PITCH,
  SLOTS,
  well,
  WELL_HEIGHT,
  WELL_Y,
} from './hud.ts'
import { FRAME_HEIGHT, FRAME_WIDTH } from './face.ts'
import { glyphHeight, measureBig, measureText } from './font.ts'
import { WEAPONS } from '../weapons/definitions.ts'
import { createArsenal } from '../weapons/arsenal.ts'

/**
 * The status bar's layout arithmetic, which is pure even though the drawing
 * is not: the bar is 320 pixels of fixed segments, and anything too long for
 * its segment is drawn over its neighbour.
 *
 * Importing the module does no drawing: `Hud` only touches the DOM when it is
 * constructed, and nothing here constructs one.
 */

/** Every icon in a well is this many pixels wide. */
const ICON_WIDTH = 7

/** Whether a figure right-aligned in the segment's well stays clear of its icon. */
function figureFits(segment: { x: number; w: number }, text: string): boolean {
  const rect = well(segment)
  return rect.x + rect.w - FIGURE_RIGHT - measureBig(text) > rect.x + ICON_X + ICON_WIDTH
}

describe('status bar layout', () => {
  // The approved plan: an opaque bar 46 rows high, the width of the picture.
  it('tiles the width of the picture without gaps or overlaps', () => {
    let right = 0
    for (const { x, w } of Object.values(SEGMENTS)) {
      expect(x).toBe(right)
      right = x + w
    }
    expect(right).toBe(320)
    expect(HUD_HEIGHT).toBe(46)
  })

  it('keeps the captions above the wells and the wells inside the bar', () => {
    expect(LABEL_Y + glyphHeight(1)).toBeLessThanOrEqual(WELL_Y)
    expect(WELL_Y + WELL_HEIGHT).toBeLessThanOrEqual(HUD_HEIGHT)
  })

  it('fits full health and armour beside their icons', () => {
    expect(figureFits(SEGMENTS.health, '100%')).toBe(true)
    expect(figureFits(SEGMENTS.armour, '100%')).toBe(true)
  })

  it('fits every weapon name over the ammo well, and the fullest pool in it', () => {
    for (const weapon of Object.values(WEAPONS)) {
      const name = weapon.name.toUpperCase()
      expect(measureText(name), name).toBeLessThan(SEGMENTS.ammo.w)
    }
    const fullest = Math.max(...Object.values(createArsenal().ammoMax))
    expect(figureFits(SEGMENTS.ammo, `${fullest}`)).toBe(true)
  })

  it('has a slot for every weapon inside the arms well', () => {
    for (const weapon of Object.values(WEAPONS)) expect(weapon.slot).toBeLessThanOrEqual(SLOTS)
    expect(SLOTS * SLOT_PITCH - 1).toBeLessThanOrEqual(well(SEGMENTS.arms).w)
  })

  // The approved plan: a count of the clutches still alive on the status bar.
  it('fits the clutch count in the arms well', () => {
    const width = measureText('CLUTCHES') + CLUTCH_GAP + measureText('9')
    expect(width).toBeLessThanOrEqual(well(SEGMENTS.arms).w)
  })

  it('fits the framed portrait in its own segment', () => {
    // Two pixels of frame on every side.
    expect(FACE_X - 2).toBeGreaterThanOrEqual(SEGMENTS.face.x)
    expect(FACE_X + FRAME_WIDTH + 2).toBeLessThanOrEqual(SEGMENTS.face.x + SEGMENTS.face.w)
    expect(FACE_Y - 2).toBeGreaterThanOrEqual(0)
    expect(FACE_Y + FRAME_HEIGHT + 2).toBeLessThanOrEqual(HUD_HEIGHT)
  })
})

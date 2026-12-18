import { describe, expect, it } from 'vitest'
import { PALETTE, RAMPS } from '../data/palette.ts'
import { TEXTURE_KEYS } from '../engine/textures.ts'
import { PLAYER_RADIUS } from '../engine/collision.ts'
import { EYE_HEIGHT } from '../player/controller.ts'
import { ENEMIES, NESTS } from '../enemies/definitions.ts'
import { generateLevel } from '../rooms/generate.ts'
import { LEVELS } from './levels/index.ts'
import {
  ceilingParts,
  ceilingSpans,
  doorFrames,
  FITTING_DEPTH,
  FRAME_DEPTH,
  FRAME_STUFF,
  frameGeometries,
  type Stuff,
} from './fittings.ts'
import { cellAt, parseLevel } from './level.ts'
import { placeLamps } from './lightgrid.ts'
import { LOOKS } from './levels/looks.ts'

/**
 * SLZ-100, the places part: each level has fittings along its ceilings, always above every
 * creature and the player's eye, and one frame round every doorway, none at the hidden wall.
 */
const ids = LOOKS.map((look) => look.id)
const tallest = Math.max(
  ...[...Object.values(ENEMIES), ...Object.values(NESTS)].map((d) => d.height),
)

const stuffs = (id: string): Stuff[] => [
  ...ceilingParts(id, 4).map((p) => p.stuff),
  FRAME_STUFF[id],
]

describe.each(ids)('ceiling fittings of %s', (id) => {
  it('hang no lower than the head of the tallest creature or the eye', () => {
    const h = 4
    for (const part of ceilingParts(id, 4)) {
      part.geometry.computeBoundingBox()
      const low = h + part.geometry.boundingBox!.min.y
      expect(low).toBeGreaterThanOrEqual(h - FITTING_DEPTH - 1e-6)
      expect(low).toBeGreaterThan(tallest * h)
      expect(low).toBeGreaterThan(EYE_HEIGHT * h)
      expect(part.geometry.boundingBox!.max.y).toBeLessThanOrEqual(1e-6)
    }
  })

  it('are painted from the palette: a painted skin, or a step of a ramp', () => {
    const inPalette = new Set(PALETTE)
    for (const stuff of stuffs(id)) {
      if ('skin' in stuff) expect(TEXTURE_KEYS).toContain(stuff.skin)
      else {
        expect(Number.isInteger(stuff.step)).toBe(true)
        expect(inPalette.has(RAMPS[stuff.ramp][stuff.step])).toBe(true)
      }
    }
  })
})

describe('the frame of a doorway', () => {
  const h = 4
  it('stands too shallow for a body walking past to reach, and ends under the lintel depth', () => {
    expect(FRAME_DEPTH).toBeLessThan(PLAYER_RADIUS * 4)
    const { head } = frameGeometries(4, h)
    head.computeBoundingBox()
    expect(head.boundingBox!.min.y).toBeGreaterThan(tallest * h)
    expect(head.boundingBox!.max.y).toBeCloseTo(h)
  })
})

describe.each(LEVELS.map((_, i) => i))('the places of generated level %i', (index) => {
  const floors = Array.from({ length: 12 }, (_, i) =>
    parseLevel(generateLevel(index, i + 1).source),
  )

  it('lay fittings only over open floor, with a gap kept round every ceiling lamp', () => {
    for (const level of floors) {
      const overhead = placeLamps(level).filter((l) => l.overhead)
      const s = level.cellSize
      for (const span of ceilingSpans(level, overhead)) {
        const cell = cellAt(level, Math.floor(span.x / s), Math.floor(span.z / s))
        expect(cell?.floor && !cell.door, level.id).toBeTruthy()
        for (const l of overhead)
          expect(Math.abs(l.x * s - span.x) < s / 2 + 0.5 && Math.abs(l.z * s - span.z) < 0.8).toBe(
            false,
          )
      }
    }
  }, 30_000)

  it('frame every planned door and the seal, and the hidden wall not at all', () => {
    for (const level of floors) {
      const frame = doorFrames(level)
      const seals = level.cells.filter((c) => c.door?.seal).length
      const doors = level.plan!.doors.length
      expect(frame.heads, level.id).toHaveLength(2 * (doors + seals))
      expect(frame.posts, level.id).toHaveLength(4 * (doors + seals))
      const secret = level.plan!.secret
      if (!secret) continue
      const s = level.cellSize
      const at = { x: (secret.x + 0.5) * s, z: (secret.z + 0.5) * s }
      for (const p of [...frame.heads, ...frame.posts])
        expect(Math.hypot(p.x - at.x, p.z - at.z), level.id).toBeGreaterThan(s)
    }
  }, 30_000)

  it('leave the boss room bare: nothing hangs 0.3 down where she rises past the ceiling', () => {
    const nest = (level: ReturnType<typeof parseLevel>) =>
      new Set(level.plan!.rooms.find((r) => r.role === 'exit')!.cells)
    for (const level of floors.filter((l) => l.boss)) {
      const bare = nest(level)
      const s = level.cellSize
      const inside = (p: { x: number; z: number }) =>
        bare.has(Math.floor(p.z / s) * level.width + Math.floor(p.x / s))
      expect(ceilingSpans(level, [], bare).filter(inside), level.id).toEqual([])
      expect(doorFrames(level, bare).heads.filter(inside), level.id).toEqual([])
    }
  }, 30_000)
})

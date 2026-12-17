import { describe, expect, it, vi } from 'vitest'
import * as THREE from 'three'
import { buildLevelBuffers } from './geometry.ts'
import { parseLevel } from './level.ts'
import { TEXTURE_KEYS } from '../engine/textures.ts'
import { FLOORS } from './floors.fixture.ts'

// Named after the key asked for, which is all these tests read; the real one
// needs a 2D canvas.
vi.mock('../engine/textures.ts', async (original) => ({
  ...(await original<typeof import('../engine/textures.ts')>()),
  texture: (key: string) => Object.assign(new THREE.Texture(), { name: key }),
}))

/** SLZ-5, the approved art plan: per-level themes, so the five look distinct. */
describe('level themes', () => {
  const levels = FLOORS.map(parseLevel)

  it('gives each level a wall texture of its own across most of its walls', () => {
    const leading = levels.map((level) => {
      // A wall vertex is one whose face looks sideways.
      const onWalls = [...buildLevelBuffers(level)].map(
        ([key, batch]) =>
          [key, batch.normals.filter((n, i) => i % 3 === 1 && n === 0).length] as const,
      )
      return onWalls.sort((a, b) => b[1] - a[1])[0][0]
    })
    expect(new Set(leading).size, leading.join()).toBe(FLOORS.length)
  })

  it('only names textures that are painted', () => {
    for (const level of levels) {
      for (const key of buildLevelBuffers(level).keys()) {
        expect(TEXTURE_KEYS, level.id).toContain(key)
      }
    }
  })
})

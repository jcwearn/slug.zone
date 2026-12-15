import { describe, expect, it, vi } from 'vitest'
import * as THREE from 'three'
import { DoorViews } from './doorview.ts'
import { buildDoors } from './doors.ts'
import { buildLevelBuffers } from './geometry.ts'
import { parseLevel } from './level.ts'
import { LEVELS } from './levels/index.ts'
import { SECRET, TEXTURE_KEYS } from '../engine/textures.ts'

// Named after the key asked for, which is all these tests read; the real one
// needs a 2D canvas.
vi.mock('../engine/textures.ts', async (original) => ({
  ...(await original<typeof import('../engine/textures.ts')>()),
  texture: (key: string) => Object.assign(new THREE.Texture(), { name: key }),
}))

/** SLZ-5, the approved art plan: per-level themes, so the five look distinct. */
describe('level themes', () => {
  const levels = LEVELS.map(parseLevel)

  it('gives each level a wall texture of its own across most of its walls', () => {
    const leading = levels.map((level) => {
      // A wall vertex is one whose face looks sideways.
      const onWalls = [...buildLevelBuffers(level)].map(
        ([key, batch]) =>
          [key, batch.normals.filter((n, i) => i % 3 === 1 && n === 0).length] as const,
      )
      return onWalls.sort((a, b) => b[1] - a[1])[0][0]
    })
    expect(new Set(leading).size, leading.join()).toBe(LEVELS.length)
  })

  it('only names textures that are painted', () => {
    for (const level of levels) {
      for (const key of buildLevelBuffers(level).keys()) {
        expect(TEXTURE_KEYS, level.id).toContain(key)
      }
    }
  })

  it('gives every secret panel the texture of the walls it hides among', () => {
    let secrets = 0
    for (const level of levels) {
      const doors = buildDoors(level)
      const views = new DoorViews(doors, level)
      doors.forEach((door, i) => {
        if (!door.secret) return
        secrets++
        const mesh = views.group.children[i] as THREE.Mesh<
          THREE.BufferGeometry,
          THREE.MeshLambertMaterial
        >
        // Against what the geometry drew, so a panel that skipped its level's
        // theme matches no wall around it.
        const leaf = mesh.material.map?.name ?? ''
        expect(leaf.startsWith(SECRET), level.id).toBe(true)
        expect([...buildLevelBuffers(level).keys()], level.id).toContain(leaf.slice(SECRET.length))
      })
    }
    expect(secrets).toBeGreaterThan(0)
  })
})

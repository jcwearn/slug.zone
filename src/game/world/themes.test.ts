import { afterEach, describe, expect, it, vi } from 'vitest'
import * as THREE from 'three'
import { buildLevelBuffers, buildLevelMeshes, TANK_FRAME_MS } from './geometry.ts'
import { parseLevel } from './level.ts'
import { TEXTURE_KEYS } from '../engine/textures.ts'
import { FLOORS } from './floors.fixture.ts'
import { fittingAt, textureFor } from './themes.ts'
import { createRun } from '../run.ts'
import { levelFor } from './episode.ts'
import { LOOKS } from './levels/looks.ts'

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

/**
 * SLZ-100, the vats part: the green bushes of The Sorting Floor and The Brine Vats become racks of
 * parcels and glass tanks of brine, on the same wall squares.
 */
describe('tanks and racks', () => {
  const GENERATED = [1, 2, 3, 4, 5, 6, 7, 8].map(
    (seed) => (index: number) => parseLevel(levelFor(createRun(1, seed), index)),
  )
  const wallsOf = (levelIndex: number, makeLevel: (i: number) => ReturnType<typeof parseLevel>) => {
    const level = makeLevel(levelIndex)
    return { level, cells: level.cells.filter((c) => c.wall === 'slime') }
  }

  it.each([
    [1, 'racks', 'rack'],
    [2, 'tank0', 'tank'],
  ] as const)('puts no bush on level %i, only %s', (index, key, kind) => {
    let squares = 0
    for (const make of GENERATED) {
      const { level, cells } = wallsOf(index, make)
      squares += cells.length
      const keys = [...buildLevelBuffers(level).keys()]
      // 'slime' is also the exit's floor, which stays, so only wall faces are read.
      const wallKeys = [...buildLevelBuffers(level)]
        .filter(([, b]) => b.normals.some((n, i) => i % 3 === 1 && n === 0))
        .map(([k]) => k)
      expect(wallKeys, level.id).not.toContain('slime')
      if (cells.length > 0) expect(keys).toContain(key)
      for (const c of cells) expect(fittingAt(level.id, c.wall)).toBe(kind)
    }
    // The levels do draw the wall kind this replaces, or the check above is empty.
    expect(squares).toBeGreaterThan(0)
  })

  it('leaves every other level and wall kind as it was', () => {
    expect(fittingAt('e1m1', 'slime')).toBeNull()
    expect(fittingAt('e1m3', 'brick')).toBeNull()
    expect(fittingAt('e1m4', 'metal')).toBeNull()
    expect(fittingAt('e1m3', undefined)).toBeNull()
  })
})

/** SLZ-100, the vats part: the brine steps through a few frames slowly, and stands still under reduced motion. */
describe('brine in a tank', () => {
  afterEach(() => vi.unstubAllGlobals())

  /** The tank mesh's frame at each of `times` milliseconds, with the reduced-motion setting as given. */
  function framesAt(reduced: boolean, times: number[]): string[] {
    vi.stubGlobal('matchMedia', () => ({ matches: reduced }))
    const level = parseLevel(levelFor(createRun(1, 1), 2))
    const tank = buildLevelMeshes(level).group.children.find(
      (m) => ((m as THREE.Mesh).material as THREE.MeshLambertMaterial).emissiveMap,
    ) as THREE.Mesh
    const mat = tank.material as THREE.MeshLambertMaterial
    return times.map((t) => {
      vi.spyOn(performance, 'now').mockReturnValue(t)
      tank.onBeforeRender({} as never, {} as never, {} as never, {} as never, mat, {} as never)
      return mat.map!.name
    })
  }

  it('shows each frame for a fraction of a second, one after the other', () => {
    const frames = framesAt(
      false,
      [0, 1, 2, 3, 8].map((n) => n * TANK_FRAME_MS),
    )
    expect(frames).toEqual(['tank0', 'tank1', 'tank2', 'tank3', 'tank0'])
  })

  it('stands on one frame when the player asks for reduced motion', () => {
    const frames = framesAt(
      true,
      [0, 1, 2, 3].map((n) => n * TANK_FRAME_MS),
    )
    expect(new Set(frames)).toEqual(new Set(['tank0']))
  })
})

/** SLZ-100, the places part: no two levels share a floor or a ceiling. */
describe('level floors and ceilings', () => {
  // The exit's slime is the way out on every level, so it is not a floor of the level's own.
  const floorsOf = (id: string, key: string) =>
    [0, 1].map((way) => textureFor(id, 'floor', key, way))
  const ceilingOf = (id: string, key: string) => textureFor(id, 'ceil', key)

  it('share no floor key across levels', () => {
    const owned = new Map<string, string>()
    for (const look of LOOKS)
      for (const key of floorsOf(look.id, look.floorTex)) {
        expect(owned.get(key) ?? look.id, key).toBe(look.id)
        owned.set(key, look.id)
      }
  })

  it('share no ceiling key across levels', () => {
    const keys = LOOKS.map((look) => ceilingOf(look.id, look.ceilingTex))
    expect(new Set(keys).size, keys.join()).toBe(LOOKS.length)
  })

  it('name only painted textures', () => {
    for (const look of LOOKS) {
      for (const key of [...floorsOf(look.id, look.floorTex), ceilingOf(look.id, look.ceilingTex)])
        expect(TEXTURE_KEYS, look.id).toContain(key)
    }
  })

  it('give a masonry wall its mended and fitted looks, and a metal one none', () => {
    expect(textureFor('e1m1', 'wall', 'brick', 1)).toBe('brick~1')
    expect(textureFor('e1m3', 'wall', 'brick', 2)).toBe('tile~2')
    expect(textureFor('e1m1', 'wall', 'metal', 1)).toBe('metal')
  })
})

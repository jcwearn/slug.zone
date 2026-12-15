import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { KEY_COLOURS, LIME } from '../data/palette.ts'
import { buildDoors, resetDoors, unseal } from './doors.ts'
import { DRAIN, ExitViews, SIGN } from './exitview.ts'
import { parseLevel, type Level } from './level.ts'
import { LEVELS } from './levels/index.ts'
import type { LevelSource } from './types.ts'

/**
 * SLZ-48, the approved plan: the way out is a drain in the floor with an EXIT
 * sign on the wall behind it, red while the exit seal holds, built from the
 * exit cell and its solid neighbour so no level has to say anything.
 */

/** Two ways out: one behind a seal as on E1M1, one in a dead end. */
const source: LevelSource = {
  id: 'fixture',
  name: 'Two drains',
  music: 'cellar',
  cellSize: 4,
  wallHeight: 4,
  floorTex: 'damp',
  ceilingTex: 'concrete',
  fog: 0.06,
  legend: {
    '#': { wall: 'brick' },
    '.': { floor: true },
    '|': { door: { key: null, seal: true } },
    X: { exit: true },
  },
  grid: ['#######', '#..|X##', '##.##.#', '#X....#', '#######'],
  entities: [{ type: 'player', x: 1.5, z: 1.5 }],
  par: 1000,
}

const named = (views: ExitViews, name: string) =>
  views.group.children.filter((o) => o.name === name) as THREE.Mesh[]

/** The colour a sign's lettering and border are painted, as 0xRRGGBB. */
function colourOf(sign: THREE.Mesh): number {
  const map = (sign.material as THREE.MeshBasicMaterial).map as THREE.DataTexture
  const data = map.image.data as Uint8Array
  return (data[0] << 16) | (data[1] << 8) | data[2]
}

/** The grid step from a cell's middle to where a mesh stands. */
function towards(mesh: THREE.Object3D, level: Level, x: number, z: number): [number, number] {
  return [
    Math.sign(Math.round(mesh.position.x - (x + 0.5) * level.cellSize)),
    Math.sign(Math.round(mesh.position.z - (z + 0.5) * level.cellSize)),
  ]
}

describe('exit views', () => {
  it('puts a drain on the floor and a light at every exit cell', () => {
    const views = new ExitViews(parseLevel(source))
    const drains = named(views, DRAIN)

    expect(drains.map((d) => [d.position.x, d.position.z])).toEqual([
      [18, 6],
      [6, 14],
    ])
    for (const drain of drains) expect(drain.position.y).toBeLessThan(0.1)
    expect(views.group.children.filter((o) => o instanceof THREE.PointLight)).toHaveLength(2)
  })

  it('hangs each sign on the wall facing the way in, never on a door', () => {
    const level = parseLevel(source)
    const [sealed, deadEnd] = named(new ExitViews(level), SIGN)

    // Entered through the seal from the west, so the sign is on the east wall.
    expect(towards(sealed, level, 4, 1)).toEqual([1, 0])
    // Entered from the east along the bottom corridor.
    expect(towards(deadEnd, level, 1, 3)).toEqual([-1, 0])
  })

  it('has somewhere to hang a sign at every shipped exit', () => {
    for (const src of LEVELS) {
      const level = parseLevel(src)
      const exits = level.cells.filter((c) => c.exit).length
      expect(named(new ExitViews(level), SIGN), level.id).toHaveLength(exits)
    }
  })

  it('shows red signs while the seal holds and green once it breaks', () => {
    const level = parseLevel(source)
    const doors = buildDoors(level)
    const views = new ExitViews(level)
    const colours = () => named(views, SIGN).map(colourOf)

    expect(colours()).toEqual([KEY_COLOURS.red, KEY_COLOURS.red])

    unseal(doors)
    views.update(1 / 60, doors)
    expect(colours()).toEqual([LIME, LIME])

    // A restart shuts the way out again on the same views.
    resetDoors(doors, level)
    views.update(1 / 60, doors)
    expect(colours()).toEqual([KEY_COLOURS.red, KEY_COLOURS.red])
  })
})

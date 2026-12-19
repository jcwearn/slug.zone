import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import {
  buildDecor,
  DRUM_COLOURS,
  DRUM_SIZE,
  drumPosition,
  fittingGeometries,
  placeDecor,
} from './decor.ts'
import { PALETTE } from '../data/palette.ts'
import { LEVELS } from './levels/index.ts'
import { ENEMIES, NESTS } from '../enemies/definitions.ts'
import { placeLamps } from './lightgrid.ts'
import { parseLevel, cellAt, type Level } from './level.ts'
import { PLAYER_RADIUS } from '../engine/collision.ts'
import { generateLevel } from '../rooms/generate.ts'
import { FLOORS } from './floors.fixture.ts'
import { spawnEnemy } from '../enemies/enemy.ts'
import { buildEnemyView, poseEnemy } from '../enemies/render.ts'
import { holdPose } from '../playtest.ts'

/**
 * SLZ-5, the approved art plan: nothing collides with a prop. A drum the
 * player could stand in the middle of would show that up, so each one stays
 * tucked into a corner that a body cannot get further into.
 */
describe.each(FLOORS)('drums on $id', (source) => {
  const level = parseLevel(source)
  const { drums } = placeDecor(level, placeLamps(level))
  const s = level.cellSize

  it('sit in a corner, inside the reach of a body stopped by both walls', () => {
    for (const drum of drums) {
      expect(cellAt(level, drum.x + drum.dx, drum.z)?.wall).toBeDefined()
      expect(cellAt(level, drum.x, drum.z + drum.dz)?.wall).toBeDefined()
      const at = drumPosition(drum, s)
      const wallX = (drum.x + (drum.dx > 0 ? 1 : 0)) * s
      const wallZ = (drum.z + (drum.dz > 0 ? 1 : 0)) * s
      expect(Math.abs(at.x - wallX) + DRUM_SIZE / 2).toBeLessThanOrEqual(PLAYER_RADIUS * s)
      expect(Math.abs(at.z - wallZ) + DRUM_SIZE / 2).toBeLessThanOrEqual(PLAYER_RADIUS * s)
    }
  })
})

/** The plan for the swap: a drum in every fight or exit room, and none in the start, hidden or nest room. */
describe.each(LEVELS.map((_, i) => i))('drums on generated level %i', (index) => {
  it('stand in every fight room and no start, hidden or nest room, over 1000 floors', () => {
    let drumless = 0
    for (let seed = 1; seed <= 1000; seed++) {
      const level = parseLevel(generateLevel(index, seed).source)
      const { drums } = placeDecor(level, placeLamps(level))
      for (const room of level.plan!.rooms) {
        const cells = new Set(room.cells)
        const inRoom = drums.filter((d) => cells.has(d.z * level.width + d.x))
        const nest = room.role === 'exit' && level.boss !== null
        const label = `seed ${seed} room ${room.id} ${room.role}`
        if (room.role === 'fight') {
          // A room holding several creatures can have every corner under one; none lacks a drum otherwise.
          if (inRoom.length === 0) {
            drumless++
            expect(room.first.length + room.second.length, label).toBeGreaterThanOrEqual(3)
          } else expect(inRoom.length, label).toBe(1)
        }
        // A small exit room can have no corner clear of its doors and creatures.
        else if (room.role === 'exit' && !nest) expect(inRoom.length, label).toBeLessThanOrEqual(1)
        else expect(inRoom.length, label).toBe(0)
      }
    }
    expect(drumless).toBeLessThan(10)
  }, 60_000)
})

describe('a drum is painted in palette colours', () => {
  it('uses only palette entries', () => {
    const inPalette = new Set(PALETTE)
    for (const [part, colour] of Object.entries(DRUM_COLOURS)) {
      expect(inPalette.has(colour), part).toBe(true)
    }
  })
})

describe('drains on a generated floor', () => {
  it('are the planned ones, which a room holds only with a second wave, and no others', () => {
    for (const seed of [3, 7, 11]) {
      const level = parseLevel(generateLevel(0, seed).source)
      const planned = level.plan!.rooms.flatMap((r) => r.drains.map((d) => `${d.x},${d.z}`))
      const drawn = placeDecor(level, placeLamps(level)).drains.map((d) => `${d.x},${d.z}`)
      expect(drawn.sort(), `seed ${seed}`).toEqual(planned.sort())
    }
  })
})

/**
 * SLZ-100, the light part: ceiling hangings go above every creature at rest, the Matriarch
 * included, who is drawn 0.92 of a room's height. Her breath and her poses stretch her past that,
 * so the lamps over her nest are held by 'lamps over the nest' below.
 */
describe('ceiling lamp fittings', () => {
  const level = parseLevel(FLOORS[4])
  const lamps = placeLamps(level)

  it('have a lowest point above the head of the tallest creature', () => {
    expect(lamps.some((l) => l.overhead)).toBe(true)
    const tallest = Math.max(
      ...[...Object.values(ENEMIES), ...Object.values(NESTS)].map((d) => d.height),
    )
    const lowest = Math.min(
      ...Object.values(fittingGeometries(level.wallHeight)).map((g) => {
        g.computeBoundingBox()
        return g.boundingBox!.min.y
      }),
    )
    expect(lowest).toBeGreaterThan(tallest * level.wallHeight)
  })
})

/**
 * SLZ-126, the decision on the Matriarch and the lamps over her: she rises past a caged fitting
 * just breathing where she stands, so a lamp over her ground hangs no lower than that, and she
 * meets one only in the poses that take her through the ceiling as well.
 */
describe('lamps over the nest', () => {
  /** The highest drawn point of her body breathing in where she stands, in either look. */
  function standingTop(level: Level): number {
    return Math.max(
      ...[false, true].map((enraged) => {
        const enemy = spawnEnemy('matriarch', 3.5, 3.5)
        const view = buildEnemyView(enemy.def)
        holdPose(enemy, 'stand', enraged)
        poseEnemy(view, enemy, level.cellSize, level.wallHeight)
        view.group.updateMatrixWorld(true)
        let top = -Infinity
        const at = new THREE.Vector3()
        view.group.traverse((part) => {
          if (!(part instanceof THREE.Mesh) || !isDrawn(part)) return
          const position = part.geometry.getAttribute('position')
          for (let i = 0; i < position.count; i++) {
            top = Math.max(
              top,
              at.fromBufferAttribute(position, i).applyMatrix4(part.matrixWorld).y,
            )
          }
        })
        return top
      }),
    )
  }

  it('hang above the Matriarch breathing where she stands, on 100 floors of the last level', () => {
    const last = LEVELS.length - 1
    let top = 0
    for (let seed = 1; seed <= 100; seed++) {
      const level = parseLevel(generateLevel(last, seed).source)
      if (seed === 1) top = standingTop(level)
      const s = level.cellSize
      const post = level.entities.find((e) => e.type === level.boss)!
      const nest = level.plan!.rooms.find((r) =>
        r.cells.includes(Math.floor(post.z) * level.width + Math.floor(post.x)),
      )!
      const lamps = placeLamps(level)
      const over = lamps.filter(
        (l) => l.overhead && nest.cells.includes(l.cellZ * level.width + l.cellX),
      )
      expect(over.length, `seed ${seed}`).toBeGreaterThan(0)

      const decor = buildDecor(level, lamps)
      const hung = hungParts(decor.group, level.wallHeight / 2)
      for (const lamp of over) {
        const x = lamp.x * s
        const z = lamp.z * s
        const above = hung.filter(
          (b) => b.min.x <= x && x <= b.max.x && b.min.z <= z && z <= b.max.z,
        )
        expect(above.length, `seed ${seed} lamp ${x},${z}`).toBeGreaterThan(0)
        for (const part of above) expect(part.min.y, `seed ${seed}`).toBeGreaterThan(top)
      }
      decor.dispose()
    }
  }, 60_000)
})

/** Whether a part is drawn: it and everything holding it are visible. */
function isDrawn(part: THREE.Object3D): boolean {
  return part.visible && (part.parent === null || isDrawn(part.parent))
}

/** The world bounds of every copy of every decor part whose bottom is above `y`. */
function hungParts(group: THREE.Group, y: number): THREE.Box3[] {
  const out: THREE.Box3[] = []
  const matrix = new THREE.Matrix4()
  for (const mesh of group.children) {
    if (!(mesh instanceof THREE.InstancedMesh)) continue
    mesh.geometry.computeBoundingBox()
    for (let i = 0; i < mesh.count; i++) {
      mesh.getMatrixAt(i, matrix)
      const box = mesh.geometry.boundingBox!.clone().applyMatrix4(matrix)
      if (box.min.y > y) out.push(box)
    }
  }
  return out
}

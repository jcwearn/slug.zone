import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import {
  bearingTo,
  clearHurt,
  createHurt,
  relativeTo,
  strike,
  tickHurt,
  WINCE_SECONDS,
} from './blow.ts'
import { createFeel, hitKickAngles, tickFeel } from '../weapons/feel.ts'
import { toward } from '../ui/faint.ts'

/**
 * The approved hit-feedback plan: a hit shows from the side it came from
 * (ahead top, behind bottom), winces for half a second, and kicks the view
 * away unless the player asked for less motion.
 */

const YAWS = [0, 0.4, Math.PI / 2, 2.2, Math.PI, -1.1, 5.3]
/** Grid-unit offsets from the player to a thing, in the world's own axes. */
const OFFSETS: [number, number][] = [
  [0, -3],
  [2, -2],
  [3, 0],
  [2, 2],
  [0, 3],
  [-2, 2],
  [-3, 0],
  [-2, -2],
]

/** Where a point lands in the camera's own frame: x right, y up, -z ahead. */
function inCamera(yaw: number, dx: number, dz: number) {
  const cam = new THREE.PerspectiveCamera()
  cam.rotation.set(0, yaw, 0, 'YXZ')
  cam.updateMatrixWorld(true)
  return cam.worldToLocal(new THREE.Vector3(dx, 0, dz))
}

describe('which side a blow came from', () => {
  const player = { x: 10, z: 10 }

  it('agrees with three.js: right of the camera is positive, ahead is zero', () => {
    for (const yaw of YAWS) {
      for (const [dx, dz] of OFFSETS) {
        const local = inCamera(yaw, dx, dz)
        const rel = relativeTo(yaw, bearingTo(player, player.x + dx, player.z + dz))
        const length = Math.hypot(local.x, local.z)
        expect(Math.sin(rel), `right at yaw ${yaw} from ${dx},${dz}`).toBeCloseTo(
          local.x / length,
          9,
        )
        expect(Math.cos(rel), `ahead at yaw ${yaw} from ${dx},${dz}`).toBeCloseTo(
          -local.z / length,
          9,
        )
      }
    }
  })

  it('puts a blow from ahead at the top of the fade and one from behind at the bottom', () => {
    // At yaw 0 ahead is -Z.
    const ahead = toward({ bearing: bearingTo(player, 10, 7), size: 0, age: 0.1 }, 0)
    const behind = toward({ bearing: bearingTo(player, 10, 13), size: 0, age: 0.1 }, 0)
    expect(ahead[1]).toBeCloseTo(1, 9)
    expect(behind[1]).toBeCloseTo(-1, 9)
  })

  it('swings from the bottom to the top when the player turns half way round', () => {
    const fade = { bearing: bearingTo(player, 10, 13), size: 0, age: 0.1 }
    expect(toward(fade, 0)[1]).toBeCloseTo(-1, 9)
    expect(toward(fade, Math.PI)[1]).toBeCloseTo(1, 9)
  })
})

describe('strike', () => {
  const player = { x: 10, z: 10, yaw: 0.7 }
  const grubBite = { amount: 6, x: 10, z: 13 }

  it('starts the fade, the wince and the kick together', () => {
    const hurt = createHurt()
    const feel = createFeel()
    strike(hurt, feel, player, grubBite, false)
    expect(hurt.fades).toHaveLength(1)
    expect(hurt.wince).toBe(WINCE_SECONDS)
    expect(hitKickAngles(feel)).not.toEqual({ roll: 0, pitch: 0 })
  })

  it('winces for half a second, then stops', () => {
    const hurt = createHurt()
    strike(hurt, createFeel(), player, grubBite, false)
    tickHurt(hurt, 0.49)
    expect(hurt.wince).toBeGreaterThan(0)
    tickHurt(hurt, 0.02)
    expect(hurt.wince).toBe(0)
  })

  it('leaves the fade and the wince and drops only the kick under reduced motion', () => {
    const hurt = createHurt()
    const feel = createFeel()
    strike(hurt, feel, player, grubBite, true)
    expect(hurt.fades).toHaveLength(1)
    expect(hurt.wince).toBe(WINCE_SECONDS)
    expect(hitKickAngles(feel)).toEqual({ roll: 0, pitch: 0 })
  })

  it('never moves the player, so the aim stays where it was', () => {
    const mine = { ...player }
    strike(createHurt(), createFeel(), mine, grubBite, false)
    expect(mine).toEqual(player)
  })

  it('tips the view away from the blow and lets it settle', () => {
    const feel = createFeel()
    // A blow from the right (player faces yaw 0, so +X is right).
    strike(createHurt(), feel, { x: 10, z: 10, yaw: 0 }, { amount: 6, x: 13, z: 10 }, false)
    expect(hitKickAngles(feel).roll).toBeGreaterThan(0)
    expect(Math.abs(hitKickAngles(feel).pitch)).toBeLessThan(1e-9)
    for (let i = 0; i < 25; i++) tickFeel(feel, 1 / 60)
    expect(hitKickAngles(feel)).toEqual({ roll: 0, pitch: 0 })
  })

  it('is put away whole by clearHurt, for a death, restart, tally or new level', () => {
    const hurt = createHurt()
    strike(hurt, createFeel(), player, grubBite, false)
    clearHurt(hurt)
    expect(hurt).toEqual(createHurt())
  })
})

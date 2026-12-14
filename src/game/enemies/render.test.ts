import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { buildEnemyView, GOOGLY_LIMIT, poseEnemy, type EnemyView } from './render.ts'
import { hitEnemy, spawnEnemy, updateEnemy } from './enemy.ts'
import { damage, douse, step } from './fsm.ts'
import { ENEMIES } from './definitions.ts'
import { parseLevel } from '../world/level.ts'
import e1m1 from '../world/levels/e1m1.ts'

/**
 * Enemy meshes are built from primitives with plain colour materials -- no
 * canvas textures -- so the posing can be checked in a plain node test.
 *
 * What matters here is a geometric fact rather than an aesthetic one: no part
 * of a body may go below y=0, because the floor is a plane at exactly 0 and
 * anything below it visibly slices through the ground.
 */

const STEP = 1 / 60
const CELL = 4
const ROOM = 4

/** Lowest world-space Y of any vertex in the posed body. */
function lowestPoint(group: THREE.Object3D): number {
  group.updateMatrixWorld(true)
  const box = new THREE.Box3().setFromObject(group)
  return box.min.y
}

type Ball = THREE.Mesh<THREE.SphereGeometry>

/**
 * Each pupil paired with its eyeball. Call on a view that has not been posed:
 * a pupil is built parked over the centre of its eyeball, which is what picks
 * the eyeball out of the body.
 */
function eyes(view: EnemyView): { eye: Ball; pupil: Ball }[] {
  return view.pupils.map((pupil) => {
    const eye = view.body.children.find(
      (part) =>
        part !== pupil &&
        part.position.x === pupil.position.x &&
        part.position.y === pupil.position.y,
    )
    if (!eye) throw new Error('pupil has no eyeball')
    return { eye: eye as Ball, pupil: pupil as Ball }
  })
}

const radius = (ball: Ball) => ball.geometry.parameters.radius * ball.scale.x

describe.each(Object.values(ENEMIES).map((d) => [d.id, d] as const))('%s posing', (id, def) => {
  it('never dips below the floor at any point in the death animation', () => {
    // The bug: the death pose rolled the flattened body about its own base, so
    // one end tipped under y=0 and the corpse sliced diagonally into the floor.
    const enemy = spawnEnemy(id, 3.5, 3.5)
    const view = buildEnemyView(def)
    damage(enemy.mind, def, 9999, () => 1)

    for (let t = 0; t < def.dyingTime + 1; t += STEP) {
      poseEnemy(view, enemy, CELL, ROOM, STEP)
      expect(
        lowestPoint(view.group),
        `${id} at ${t.toFixed(2)}s into dying (state ${enemy.mind.state})`,
      ).toBeGreaterThanOrEqual(-1e-6)
      step(enemy.mind, def, { distance: 9, hasLineOfSight: false, angleToPlayer: 0 }, STEP)
    }
  })

  it('never dips below the floor in any living state', () => {
    const enemy = spawnEnemy(id, 3.5, 3.5)
    const view = buildEnemyView(def)
    const seeing = { distance: 0.5, hasLineOfSight: true, angleToPlayer: 0 }

    for (let t = 0; t < 6; t += STEP) {
      step(enemy.mind, def, seeing, STEP)
      poseEnemy(view, enemy, CELL, ROOM, STEP)
      expect(lowestPoint(view.group), `${id} in state ${enemy.mind.state}`).toBeGreaterThanOrEqual(
        -1e-6,
      )
    }
  })

  it('flattens as it dies rather than staying upright', () => {
    const enemy = spawnEnemy(id, 3.5, 3.5)
    const view = buildEnemyView(def)
    poseEnemy(view, enemy, CELL, ROOM, STEP)
    const aliveHeight = new THREE.Box3().setFromObject(view.group).max.y

    damage(enemy.mind, def, 9999, () => 1)
    for (let t = 0; t < def.dyingTime + 0.5; t += STEP) {
      step(enemy.mind, def, { distance: 9, hasLineOfSight: false, angleToPlayer: 0 }, STEP)
      poseEnemy(view, enemy, CELL, ROOM, STEP)
    }
    view.group.updateMatrixWorld(true)
    const deadHeight = new THREE.Box3().setFromObject(view.group).max.y

    expect(deadHeight).toBeLessThan(aliveHeight * 0.5)
  })

  it('keeps each pupil inside its eyeball through the full swing', () => {
    // The bug: every pupil was posed at the Grub's eye position, so on the
    // other body shapes they floated off their eyeballs.
    const enemy = spawnEnemy(id, 3.5, 3.5)
    const view = buildEnemyView(def)
    const pairs = eyes(view)
    expect(pairs).toHaveLength(2)

    for (let i = -20; i <= 20; i++) {
      view.googlyAngle = (i / 20) * GOOGLY_LIMIT
      poseEnemy(view, enemy, CELL, ROOM)
      for (const { eye, pupil } of pairs) {
        const off = Math.hypot(pupil.position.x - eye.position.x, pupil.position.y - eye.position.y)
        expect(off + radius(pupil), `${id} at swing ${i}/20`).toBeLessThanOrEqual(radius(eye))
      }
    }
  })

  it('sits at its grid position, scaled into world units', () => {
    const enemy = spawnEnemy(id, 3.5, 6.5)
    const view = buildEnemyView(def)
    poseEnemy(view, enemy, CELL, ROOM, STEP)
    expect(view.group.position.x).toBe(3.5 * CELL)
    expect(view.group.position.z).toBe(6.5 * CELL)
    expect(view.group.position.y).toBe(0)
  })
})

/**
 * The approved gunplay plan: a creature that is hit flashes white for two
 * frames, and one knocked back squashes as it slides.
 */
describe.each(Object.keys(ENEMIES))('%s being hit', (id) => {
  const level = parseLevel(e1m1)
  const colours = (group: THREE.Object3D) => {
    const seen: number[] = []
    group.traverse((part) => {
      if (!(part instanceof THREE.Mesh)) return
      seen.push((part.material as THREE.MeshBasicMaterial).color.getHex())
    })
    return seen
  }
  /** Pupils are the only parts that keep their own colour through a flash. */
  const whites = (group: THREE.Object3D) => colours(group).filter((c) => c === 0xffffff).length

  it('flashes white for two frames and then has its own colours back', () => {
    const enemy = spawnEnemy(id, 3.5, 1.5)
    const view = buildEnemyView(enemy.def)
    const frame = () => {
      updateEnemy(enemy, level, 1.5, 1.5, STEP)
      poseEnemy(view, enemy, CELL, ROOM, STEP)
    }
    frame()
    const own = colours(view.group)
    const resting = whites(view.group)

    hitEnemy(enemy, 5, 0, 1.5, 1.5, () => 1)
    frame()
    expect(whites(view.group)).toBeGreaterThan(resting)
    frame()
    expect(whites(view.group)).toBeGreaterThan(resting)
    frame()
    expect(colours(view.group)).toEqual(own)
  })

  it('squashes while knocked back, stays on the floor and recovers', () => {
    const enemy = spawnEnemy(id, 3.5, 1.5)
    const view = buildEnemyView(enemy.def)
    const height = () => new THREE.Box3().setFromObject(view.group).max.y
    const frame = () => {
      updateEnemy(enemy, level, 1.5, 1.5, STEP)
      poseEnemy(view, enemy, CELL, ROOM, STEP)
      view.group.updateMatrixWorld(true)
    }
    frame()
    const resting = height()

    hitEnemy(enemy, 10, 0.002, 1.5, 1.5, () => 0)
    frame()
    const squashed = height()
    expect(squashed).toBeLessThan(resting * 0.9)
    expect(lowestPoint(view.group)).toBeGreaterThanOrEqual(-1e-6)

    for (let t = 0; t < enemy.def.painTime + 0.5; t += STEP) frame()
    // Not back to `resting` exactly: a creature that has woken poses itself.
    expect(height()).toBeGreaterThan(squashed * 1.15)
  })
})

/**
 * The approved gunplay plan: a brined creature pales and shrinks by a tenth,
 * and dies by shrivelling.
 */
describe.each(Object.values(ENEMIES).map((d) => [d.id, d] as const))('%s brined', (id, def) => {
  const posed = (brined: boolean) => {
    const enemy = spawnEnemy(id, 3.5, 3.5)
    const view = buildEnemyView(def)
    if (brined) douse(enemy.mind, def, 0)
    poseEnemy(view, enemy, CELL, ROOM, STEP)
    view.group.updateMatrixWorld(true)
    return { enemy, view }
  }
  const lightness = (view: EnemyView) =>
    view.skin.map(({ mesh }) => {
      const { r, g, b } = (mesh.material as THREE.MeshLambertMaterial).color
      return r + g + b
    })

  it('is a tenth smaller and paler all over', () => {
    const dry = posed(false)
    const wet = posed(true)
    expect(wet.view.group.scale.y).toBeCloseTo(dry.view.group.scale.y * 0.9, 9)
    const before = lightness(dry.view)
    const after = lightness(wet.view)
    after.forEach((value, i) => expect(value).toBeGreaterThan(before[i]))
  })

  // CLAUDE.md: a lit mesh gets lamp light only through lightMaterial.
  it('still takes the lamp light', () => {
    const hooks = (view: EnemyView) =>
      view.skin.map(({ mesh }) => (mesh.material as THREE.Material).customProgramCacheKey())
    expect(hooks(posed(true).view)).toEqual(hooks(posed(false).view))
  })

  it('draws in as it dies, without going through the floor', () => {
    const { enemy, view } = posed(true)
    const width = () => new THREE.Box3().setFromObject(view.group).getSize(new THREE.Vector3()).x
    const alive = width()
    damage(enemy.mind, def, 9999, () => 1)
    for (let t = 0; t < def.dyingTime + 0.5; t += STEP) {
      step(enemy.mind, def, { distance: 9, hasLineOfSight: false, angleToPlayer: 0 }, STEP)
      poseEnemy(view, enemy, CELL, ROOM, STEP)
      expect(lowestPoint(view.group)).toBeGreaterThanOrEqual(-1e-6)
    }
    view.group.updateMatrixWorld(true)
    expect(width()).toBeLessThan(alive * 0.8)
  })
})

describe('googly eyes', () => {
  const def = ENEMIES.grub

  it('hangs the pupils at the bottom of the eyeballs when still', () => {
    const enemy = spawnEnemy('grub', 3.5, 3.5)
    const view = buildEnemyView(def)
    const pairs = eyes(view)
    for (let t = 0; t < 3; t += STEP) poseEnemy(view, enemy, CELL, ROOM, STEP)

    expect(view.googlyAngle).toBeCloseTo(0, 2)
    for (const { eye, pupil } of pairs) {
      expect(pupil.position.y).toBeLessThan(eye.position.y)
    }
  })

  it('swings the pupils when the slug moves sideways', () => {
    const enemy = spawnEnemy('grub', 3.5, 3.5)
    const view = buildEnemyView(def)
    poseEnemy(view, enemy, CELL, ROOM, STEP)

    // Facing 0 means right is +x, so moving in +x is pure lateral motion.
    for (let i = 0; i < 12; i++) {
      enemy.x += 0.06
      poseEnemy(view, enemy, CELL, ROOM, STEP)
    }
    expect(Math.abs(view.googlyAngle)).toBeGreaterThan(0.05)
  })

  it('settles back to hanging once the slug stops', () => {
    const enemy = spawnEnemy('grub', 3.5, 3.5)
    const view = buildEnemyView(def)
    for (let i = 0; i < 12; i++) {
      enemy.x += 0.06
      poseEnemy(view, enemy, CELL, ROOM, STEP)
    }
    for (let t = 0; t < 4; t += STEP) poseEnemy(view, enemy, CELL, ROOM, STEP)
    expect(Math.abs(view.googlyAngle)).toBeLessThan(0.05)
  })

  it('never flings a pupil off the eyeball, however violently the slug moves', () => {
    // The pendulum is driven by the creature's own acceleration, so a teleport
    // or a very fast frame injects a huge impulse. Clamped, or the pupil spins
    // over the top and reads as broken rather than funny.
    const enemy = spawnEnemy('grub', 3.5, 3.5)
    const view = buildEnemyView(def)
    const pairs = eyes(view)
    // Sustained in ONE direction: alternating impulses cancel out and leave
    // the pendulum barely moving.
    for (let i = 0; i < 200; i++) {
      enemy.x += 0.5
      poseEnemy(view, enemy, CELL, ROOM, STEP)
      expect(Number.isFinite(view.googlyAngle)).toBe(true)

      // The observable invariant: a pupil hangs in the LOWER half of its
      // eyeball. Swing it past horizontal and it starts climbing, and past
      // vertical it is over the top and spinning.
      //
      // Not asserted against GOOGLY_LIMIT: comparing the angle with the very
      // constant that clamps it would still pass with the constant raised.
      for (const { eye, pupil } of pairs) {
        expect(pupil.position.y, 'pupil climbed above its eyeball centre').toBeLessThan(
          eye.position.y,
        )
      }
    }
  })

  it('does not move the pupils on the first frame, however far from the origin', () => {
    // lastX/lastZ start at 0 and the enemy does not, so differencing against
    // them on frame one reports the enemy's whole distance from the origin
    // divided by a tick -- hundreds of cells per second. A slug spawned far
    // out would start with its pupils pinned to the side of its head.
    for (const [x, z] of [
      [0.5, 0.5],
      [9.5, 9.5],
      [18.5, 15.5],
    ] as const) {
      const enemy = spawnEnemy('grub', x, z)
      const view = buildEnemyView(def)
      poseEnemy(view, enemy, CELL, ROOM, STEP)
      expect(view.googlyAngle, `spawned at ${x},${z}`).toBe(0)
      expect(view.googlyVelocity, `spawned at ${x},${z}`).toBe(0)
    }
  })
})

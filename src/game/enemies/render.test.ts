import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { buildEnemyView, poseEnemy, type EnemyView } from './render.ts'
import type { SkinUniforms } from './skin.ts'
import {
  CALL_POSE_SECONDS,
  LAY_SECONDS,
  HOP_SECONDS,
  hitEnemy,
  spawnEnemy,
  updateEnemy,
  type Enemy,
} from './enemy.ts'
import { damage, douse, step } from './fsm.ts'
import type { EnemyState } from './types.ts'
import { ENEMIES, NESTS } from './definitions.ts'
import { parseLevel } from '../world/level.ts'
import e1m1 from '../world/levels/e1m1.ts'

/**
 * Creature geometry and textures are built as plain data, with no canvas, so
 * the models and their posing can be checked in a plain node test.
 *
 * What matters here is a geometric fact rather than an aesthetic one: no part
 * of a body may go below y=0, because the floor is a plane at exactly 0 and
 * anything below it visibly slices through the ground.
 */

const STEP = 1 / 60
/** Everything with a body to draw: what hunts, and the nests. */
const DRAWN = { ...ENEMIES, ...NESTS }
const CELL = 4
const ROOM = 4

/** Lowest world-space Y of any vertex in the posed body. */
function lowestPoint(group: THREE.Object3D): number {
  group.updateMatrixWorld(true)
  const box = new THREE.Box3().setFromObject(group)
  return box.min.y
}

/** Whether a part would be drawn: it and everything holding it are visible. */
function drawn(part: THREE.Object3D): boolean {
  return part.visible && (part.parent === null || drawn(part.parent))
}

/** The animal's own meshes: everything on the body but its eyes. */
function skinMeshes(view: EnemyView): THREE.Mesh[] {
  const found: THREE.Mesh[] = []
  view.body.traverse((part) => {
    if (part instanceof THREE.Mesh && part.name !== '') found.push(part)
  })
  return found
}

/**
 * The skin values a mesh's shader is handed when three compiles its material,
 * which is where a tint or a crust has to arrive to be drawn.
 */
function handedToShader(mesh: THREE.Mesh): SkinUniforms {
  const material = mesh.material as THREE.Material
  const source =
    material instanceof THREE.MeshPhongMaterial ? THREE.ShaderLib.phong : THREE.ShaderLib.basic
  const shader = {
    uniforms: {} as Record<string, unknown>,
    vertexShader: source.vertexShader,
    fragmentShader: source.fragmentShader,
  }
  material.onBeforeCompile(shader as never, null as never)
  return shader.uniforms as unknown as SkinUniforms
}

describe.each(Object.values(DRAWN).map((d) => [d.id, d] as const))('%s posing', (id, def) => {
  it('never dips below the floor at any point in the death animation', () => {
    // The bug: the death pose rolled the flattened body about its own base, so
    // one end tipped under y=0 and the corpse sliced diagonally into the floor.
    const enemy = spawnEnemy(id, 3.5, 3.5)
    const view = buildEnemyView(def)
    damage(enemy.mind, def, 9999, () => 1)

    for (let t = 0; t < def.dyingTime + 1; t += STEP) {
      poseEnemy(view, enemy, CELL, ROOM)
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
      poseEnemy(view, enemy, CELL, ROOM)
      expect(lowestPoint(view.group), `${id} in state ${enemy.mind.state}`).toBeGreaterThanOrEqual(
        -1e-6,
      )
    }
  })

  it.skipIf(def.rooted)('winds an attack up with a glow that only shows before it strikes', () => {
    const enemy = spawnEnemy(id, 3.5, 3.5)
    const view = buildEnemyView(def)
    const [first] = skinMeshes(view)
    const skin = handedToShader(first)

    enemy.mind.state = 'chase'
    poseEnemy(view, enemy, CELL, ROOM)
    expect(skin.skinGlow.value).toBe(0)
    const atRest = view.glints[0].scale.x

    enemy.mind.state = 'attack'
    enemy.mind.timer = def.attackWindup * 0.25
    poseEnemy(view, enemy, CELL, ROOM)
    expect(skin.skinGlow.value).toBeCloseTo(0.75)
    expect(view.glints[0].scale.x).toBeGreaterThan(atRest * 1.5)
  })

  it('crusts over with salt and leaves a puddle of slime when it dies', () => {
    const enemy = spawnEnemy(id, 3.5, 3.5)
    const view = buildEnemyView(def)
    const skins = skinMeshes(view).map(handedToShader)
    const puddle = view.group.getObjectByName('puddle')!
    poseEnemy(view, enemy, CELL, ROOM)
    expect(puddle.visible).toBe(false)
    expect(skins.map((s) => s.skinCrust.value)).toEqual(skins.map(() => 0))

    enemy.mind.state = 'dead'
    poseEnemy(view, enemy, CELL, ROOM)
    expect(puddle.visible).toBe(true)
    expect(skins.map((s) => s.skinCrust.value)).toEqual(skins.map(() => 1))
  })

  it('flattens as it dies rather than staying upright', () => {
    const enemy = spawnEnemy(id, 3.5, 3.5)
    const view = buildEnemyView(def)
    poseEnemy(view, enemy, CELL, ROOM)
    const aliveHeight = new THREE.Box3().setFromObject(view.group).max.y

    damage(enemy.mind, def, 9999, () => 1)
    for (let t = 0; t < def.dyingTime + 0.5; t += STEP) {
      step(enemy.mind, def, { distance: 9, hasLineOfSight: false, angleToPlayer: 0 }, STEP)
      poseEnemy(view, enemy, CELL, ROOM)
    }
    view.group.updateMatrixWorld(true)
    const deadHeight = new THREE.Box3().setFromObject(view.group).max.y

    expect(deadHeight).toBeLessThan(aliveHeight * 0.5)
  })

  it('sits at its grid position, scaled into world units', () => {
    const enemy = spawnEnemy(id, 3.5, 6.5)
    const view = buildEnemyView(def)
    poseEnemy(view, enemy, CELL, ROOM)
    expect(view.group.position.x).toBe(3.5 * CELL)
    expect(view.group.position.z).toBe(6.5 * CELL)
    expect(view.group.position.y).toBe(0)
  })
})

/**
 * The approved brain plan: a creature that heard something tilts, one that lost
 * you looks about, and one calling rears up. Read off where the eyes and the
 * top of the body end up, which is what a player can see.
 */
// A nest has no brain to show and no attack to wind up.
describe.each(Object.keys(ENEMIES))('%s thinking', (id) => {
  const posed = (state: 'idle' | 'investigate' | 'search', age = 0, callTime = 0) => {
    const enemy = spawnEnemy(id, 3.5, 3.5)
    enemy.mind.state = state
    enemy.age = age
    enemy.callTime = callTime
    const view = buildEnemyView(enemy.def)
    poseEnemy(view, enemy, CELL, ROOM)
    view.group.updateMatrixWorld(true)
    // The calm look's two eyes come first.
    const [left, right] = view.glints.map((g) => g.getWorldPosition(new THREE.Vector3()))
    // Vertex by vertex: the box around a turned mesh reaches lower than the mesh.
    const box = new THREE.Box3().setFromObject(view.body, true)
    return { left, right, top: box.max.y, bottom: box.min.y }
  }

  it('tilts to investigate', () => {
    const level = posed('idle')
    const tilted = posed('investigate')
    expect(Math.abs(level.left.y - level.right.y)).toBeLessThan(0.02)
    expect(Math.abs(tilted.left.y - tilted.right.y)).toBeGreaterThan(0.08)
  })

  it('looks to one side and then the other while searching', () => {
    const middle = ({ left, right }: ReturnType<typeof posed>) => (left.x + right.x) / 2
    const ahead = middle(posed('idle'))
    // Either side of the sweep's zero crossings, 3.5 radians a second.
    const one = middle(posed('search', Math.PI / 7)) - ahead
    const other = middle(posed('search', (3 * Math.PI) / 7)) - ahead
    expect(one * other).toBeLessThan(0)
    expect(Math.abs(one)).toBeGreaterThan(0.2)
  })

  it('rears up to call', () => {
    const resting = posed('idle')
    const calling = posed('idle', 0, CALL_POSE_SECONDS / 2)
    expect(calling.top).toBeGreaterThan(resting.top * 1.15)
    // Facing 0 looks down -z, so eyes that swing back and up move toward +z.
    expect(calling.left.z - resting.left.z).toBeGreaterThan(0.15)
  })

  it('stays standing where it stood through all three', () => {
    for (let age = 0; age < 2; age += 0.1) {
      expect(posed('search', age).bottom, `search at ${age}`).toBeCloseTo(0, 2)
    }
    expect(posed('investigate').bottom, 'investigate').toBeCloseTo(0, 2)
    for (let left = CALL_POSE_SECONDS; left >= 0; left -= 0.05) {
      expect(posed('idle', 0, left).bottom, `call with ${left} left`).toBeCloseTo(0, 2)
    }
  })
})

/**
 * The approved personalities plan: each creature's new move has a pose of its
 * own, so it can be read before it lands.
 */
const MOVES: [move: string, type: string, make: (enemy: Enemy) => void, from?: EnemyState][] = [
  ['a fuse', 'slimebloat', (e) => Object.assign(e.mind, { state: 'attack', timer: 0.2 })],
  ['pawing', 'brute', (e) => (e.mind.state = 'paw')],
  ['charging', 'brute', (e) => (e.mind.state = 'charge')],
  ['dazed', 'brute', (e) => (e.mind.state = 'daze')],
  ['tucked in', 'shellback', (e) => (e.mind.state = 'tuck')],
  ['fleeing', 'grub', (e) => (e.fleeing = true)],
  ['chittering', 'grub', (e) => (e.chatterTime = 0.3)],
  ['gurgling in cover', 'spitter', (e) => (e.duck = { ...COVER, phase: 'wait' })],
  ['sidestepping', 'spitter', (e) => (e.hop = { x: 1, z: 0, time: HOP_SECONDS / 2 })],
  ['scraping round', 'shellback', (e) => (e.scrapeTime = 0.3)],
  ['laying', 'matriarch', (e) => (e.layTime = LAY_SECONDS / 2)],
  ['roaring', 'matriarch', (e) => (e.roarTime = 0.5)],
  // The own-business plan's routines, each against the same creature standing.
  ['grazing', 'grub', (e) => (e.doing = 'graze'), 'idle'],
  ['perched', 'spitter', (e) => (e.doing = 'perch'), 'idle'],
  ['drifting', 'slimebloat', (e) => (e.doing = 'drift'), 'idle'],
  ['walking its beat', 'shellback', (e) => (e.doing = 'beat'), 'idle'],
  ['pacing', 'matriarch', (e) => (e.doing = 'pace'), 'idle'],
  ['asleep', 'brute', (e) => (e.doing = 'sleep'), 'idle'],
]

const COVER = { cover: { x: 0, z: 0 }, peek: { x: 0, z: 0 }, time: 0 }

describe.each(MOVES)('%s', (move, type, make, from = 'chase') => {
  const posed = (change?: (enemy: Enemy) => void) => {
    const enemy = spawnEnemy(type, 3.5, 3.5)
    // A moment at which none of the oscillating poses is crossing zero.
    enemy.age = 0.3
    enemy.mind.state = from
    change?.(enemy)
    const view = buildEnemyView(enemy.def)
    poseEnemy(view, enemy, CELL, ROOM)
    view.group.updateMatrixWorld(true)
    const box = new THREE.Box3().setFromObject(view.body, true)
    const eyes = view.glints.slice(0, 2).map((g) => g.getWorldPosition(new THREE.Vector3()))
    const size = box.getSize(new THREE.Vector3())
    return { box, size, outline: [...box.min, ...box.max, ...eyes.flatMap((eye) => [...eye])] }
  }

  it('shows, and stays on the floor or above it', () => {
    const resting = posed()
    const moving = posed(make)
    const changed = Math.max(...moving.outline.map((v, i) => Math.abs(v - resting.outline[i])))
    expect(changed, move).toBeGreaterThan(0.1)
    // A fuse glows like any wind-up; what sets it apart is that it blows up.
    if (move === 'a fuse') expect(moving.size.x).toBeGreaterThan(resting.size.x * 1.3)
    if (move === 'sidestepping') expect(moving.box.min.y).toBeGreaterThan(0.5)
    else expect(moving.box.min.y).toBeCloseTo(0, 2)
  })
})

// The approved brood plan: with her shell off she charges as the Brute does, and
// the pawing has to read on her as it does on it.
describe('the Matriarch pawing', () => {
  it('lights up as the charge nears, once her shell is off', () => {
    const enemy = spawnEnemy('matriarch', 3.5, 3.5)
    enemy.mind.hp = 1
    const view = buildEnemyView(enemy.def)
    const glow = (timer: number) => {
      Object.assign(enemy.mind, { state: 'paw', timer })
      poseEnemy(view, enemy, CELL, ROOM)
      return handedToShader(skinMeshes(view)[0]).skinGlow.value
    }
    const early = glow(0.5)
    expect(glow(0.1)).toBeGreaterThan(early + 0.5)
  })
})

/**
 * The approved gunplay plan: a creature that is hit flashes white for two
 * frames, and one knocked back squashes as it slides.
 */
describe.each(Object.keys(DRAWN))('%s being hit', (id) => {
  const level = parseLevel(e1m1)

  it('shows its whole skin white for two frames and no longer', () => {
    const enemy = spawnEnemy(id, 3.5, 1.5)
    const view = buildEnemyView(enemy.def)
    const neighbour = buildEnemyView(enemy.def)
    const skins = skinMeshes(view).map(handedToShader)
    const beside = handedToShader(skinMeshes(neighbour)[0])
    const amounts = () => skins.map((s) => s.skinTintAmount.value)
    const all = (value: number) => skins.map(() => value)
    const frame = () => {
      updateEnemy(enemy, level, 1.5, 1.5, STEP)
      poseEnemy(view, enemy, CELL, ROOM)
    }
    frame()
    expect(amounts()).toEqual(all(0))

    hitEnemy(enemy, 5, 0, 1.5, 1.5, () => 1)
    frame()
    expect(amounts()).toEqual(all(1))
    expect(skins.map((s) => s.skinTint.value.getHex())).toEqual(all(0xffffff))
    // The same type shares geometry and textures, and must not share a flash.
    expect(beside.skinTintAmount.value).toBe(0)
    frame()
    expect(amounts()).toEqual(all(1))
    frame()
    expect(amounts()).toEqual(all(0))
  })

  it('squashes while knocked back, stays on the floor and recovers', () => {
    const enemy = spawnEnemy(id, 3.5, 1.5)
    const view = buildEnemyView(enemy.def)
    const height = () => new THREE.Box3().setFromObject(view.group).max.y
    const frame = () => {
      updateEnemy(enemy, level, 1.5, 1.5, STEP)
      poseEnemy(view, enemy, CELL, ROOM)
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
describe.each(Object.values(DRAWN).map((d) => [d.id, d] as const))('%s brined', (id, def) => {
  const posed = (brined: boolean) => {
    const enemy = spawnEnemy(id, 3.5, 3.5)
    const view = buildEnemyView(def)
    if (brined) douse(enemy.mind, def, 0)
    poseEnemy(view, enemy, CELL, ROOM)
    return { enemy, view }
  }

  it('is a tenth smaller and paler all over', () => {
    const dry = posed(false)
    const wet = posed(true)
    expect(wet.view.group.scale.y).toBeCloseTo(dry.view.group.scale.y * 0.9, 9)
    const pale = (view: EnemyView) =>
      skinMeshes(view).map((mesh) => handedToShader(mesh).skinPale.value)
    expect(pale(dry.view).every((value) => value === 0)).toBe(true)
    expect(pale(wet.view).every((value) => value > 0.3)).toBe(true)
  })

  // CLAUDE.md: a lit mesh gets lamp light only through lightMaterial.
  it('still takes the lamp light', () => {
    const lit = skinMeshes(posed(true).view).filter(
      (mesh) => mesh.material instanceof THREE.MeshPhongMaterial,
    )
    expect(lit.length).toBeGreaterThan(0)
    for (const mesh of lit) expect(handedToShader(mesh)).toHaveProperty('lightGrid')
  })

  it('draws in as it dies, without going through the floor', () => {
    const { enemy, view } = posed(true)
    const width = () => {
      view.group.updateMatrixWorld(true)
      return new THREE.Box3().setFromObject(view.body).getSize(new THREE.Vector3()).x
    }
    const alive = width()
    damage(enemy.mind, def, 9999, () => 1)
    for (let t = 0; t < def.dyingTime + 0.5; t += STEP) {
      step(enemy.mind, def, { distance: 9, hasLineOfSight: false, angleToPlayer: 0 }, STEP)
      poseEnemy(view, enemy, CELL, ROOM)
      expect(lowestPoint(view.group)).toBeGreaterThanOrEqual(-1e-6)
    }
    expect(width()).toBeLessThan(alive * 0.8)
  })
})

/**
 * The approved creature plan: one silhouette per body shape. Every model stands
 * one unit high, so it is the outline along and across that has to differ.
 */
describe('creature silhouettes', () => {
  it('gives every creature a body shape of its own', () => {
    const shapes = Object.values(DRAWN).map((def) => def.shape)
    expect(new Set(shapes).size).toBe(shapes.length)
  })

  it('draws no two body shapes with the same outline', () => {
    const outlines = Object.values(DRAWN).map((def) => {
      const view = buildEnemyView(def)
      const size = new THREE.Box3().setFromObject(view.calm).getSize(new THREE.Vector3())
      return { id: def.id, width: size.x, length: size.z }
    })
    for (const [i, a] of outlines.entries()) {
      for (const b of outlines.slice(i + 1)) {
        const apart = Math.max(Math.abs(a.width - b.width), Math.abs(a.length - b.length))
        expect(apart, `${a.id} and ${b.id}`).toBeGreaterThan(0.1)
      }
    }
  })
})

/** The approved creature plan: the Matriarch loses her shell in her second phase. */
describe("the Matriarch's shell", () => {
  const def = ENEMIES.matriarch
  const threshold = def.hp * def.enrage!.below
  const posedAt = (hp: number) => {
    const enemy = spawnEnemy('matriarch', 3.5, 3.5)
    const view = buildEnemyView(def)
    enemy.mind.hp = hp
    poseEnemy(view, enemy, CELL, ROOM)
    const named = (name: string) => {
      const part = view.group.getObjectByName(name)
      return part !== undefined && drawn(part)
    }
    return { shell: named('shell'), bareCoil: named('coil') }
  }

  it('is on her back above the enrage threshold', () => {
    expect(posedAt(threshold + 1)).toEqual({ shell: true, bareCoil: false })
  })

  it('is gone below it, leaving the coil it covered', () => {
    expect(posedAt(threshold - 1)).toEqual({ shell: false, bareCoil: true })
  })
})

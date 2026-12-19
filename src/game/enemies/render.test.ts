import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { buildEnemyView, poseEnemy, type EnemyView } from './render.ts'
import type { SkinUniforms } from './skin.ts'
import {
  CALL_POSE_SECONDS,
  LAY_SECONDS,
  HOP_SECONDS,
  ROAR_SECONDS,
  hitEnemy,
  spawnEnemy,
  updateEnemy,
  type Enemy,
} from './enemy.ts'
import { douse, step } from './fsm.ts'
import type { EnemyState } from './types.ts'
import { ENEMIES, NESTS } from './definitions.ts'
import { parseLevel } from '../world/level.ts'
import e1m1 from '../world/levels/e1m1.ts'
import { lowestHung } from '../world/ceiling.fixture.ts'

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

/**
 * The lowest and highest world Y of any drawn vertex under `object`. A look that is not shown is
 * left out, and so is a box: one round a turned mesh reaches further than the mesh does.
 */
function drawnSpan(object: THREE.Object3D): { bottom: number; top: number } {
  object.updateMatrixWorld(true)
  const at = new THREE.Vector3()
  let bottom = Infinity
  let top = -Infinity
  object.traverse((part) => {
    if (!(part instanceof THREE.Mesh) || !drawn(part)) return
    const points = part.geometry.getAttribute('position')
    for (let i = 0; i < points.count; i++) {
      const y = at.fromBufferAttribute(points, i).applyMatrix4(part.matrixWorld).y
      bottom = Math.min(bottom, y)
      top = Math.max(top, y)
    }
  })
  return { bottom, top }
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
    return { left, right, ...drawnSpan(view.body) }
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
    // As far as what hangs over it lets it, by the ask to keep the tallest poses under the ceiling.
    // The Matriarch stands 0.28 under her nest's lamps, too close to gain 15% of her height, so she
    // rears right up to them instead.
    const most = lowestHung(id, ROOM, CELL)
    expect(calling.top).toBeGreaterThan(Math.min(resting.top * 1.15, most - 0.02))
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

/**
 * The ask to keep the tallest poses under the ceiling: no creature's pose may rise into it or into
 * anything hung from it, which the Matriarch, the Brute, the Slimebloat and the Spitter all did.
 * Every drawn type is put through every move in each of its looks, its own moves or not, so a move
 * added to MOVES is held here too. A move drawn by a clock is swept across it; the oozing, rocking
 * and swaying ones by their age.
 */
const REACHES: [reach: string, make: (enemy: Enemy, f: number) => void, timed?: boolean][] = [
  ['standing', (e) => (e.mind.state = 'idle')],
  ['walking', (e) => (e.mind.state = 'chase')],
  ['investigating', (e) => (e.mind.state = 'investigate')],
  ['searching', (e) => (e.mind.state = 'search')],
  ['in pain', (e) => (e.mind.state = 'pain')],
  ['knocked back', (e) => (e.shoveTime = 0.1)],
  [
    'winding up',
    (e, f) => Object.assign(e.mind, { state: 'attack', timer: e.def.attackWindup * (1 - f) }),
    true,
  ],
  ['calling', (e, f) => (e.callTime = CALL_POSE_SECONDS * f), true],
  [
    'calling on the move',
    (e, f) => {
      e.mind.state = 'chase'
      e.callTime = CALL_POSE_SECONDS * f
    },
    true,
  ],
  [
    'calling while it roars',
    (e, f) => Object.assign(e, { roarTime: ROAR_SECONDS / 2, callTime: CALL_POSE_SECONDS * f }),
    true,
  ],
  [
    'perched and calling',
    (e, f) => Object.assign(e, { doing: 'perch', callTime: CALL_POSE_SECONDS * f }),
    true,
  ],
  ...MOVES.map(([move, , make, from = 'chase']): (typeof REACHES)[number] => [
    move,
    (e) => {
      e.mind.state = from
      make(e)
    },
  ]),
]
const CLOCK = Array.from({ length: 9 }, (_, i) => i / 8)

const DRAWN_LOOKS = Object.values(DRAWN).flatMap((def) =>
  def.enrage
    ? [[def.id, def, false] as const, [`${def.id} enraged`, def, true] as const]
    : [[def.id, def, false] as const],
)

describe.each(DRAWN_LOOKS)('%s under the ceiling', (_, def, enraged) => {
  const most = lowestHung(def.id, ROOM, CELL)

  // A nest has no attack to wind up.
  const reaches = REACHES.filter(([reach]) => reach !== 'winding up' || !def.rooted)

  it.each(reaches)('stays under what hangs over it %s', (reach, make, timed) => {
    const view = buildEnemyView(def)
    let top = { y: -Infinity, at: '' }
    for (const f of timed ? CLOCK : [1]) {
      // The slowest sway, asleep, comes round in four and a half seconds.
      for (let age = 0; age < 4.5; age += 1 / 16) {
        const enemy = spawnEnemy(def.id, 3.5, 3.5)
        if (enraged) enemy.mind.hp = (def.hp * def.enrage!.below) / 2
        enemy.age = age
        make(enemy, f)
        poseEnemy(view, enemy, CELL, ROOM)
        const y = drawnSpan(view.group).top
        if (y > top.y) top = { y, at: `age ${age.toFixed(2)}, clock ${f}` }
      }
    }
    expect(top.y, `${reach} at ${top.at}`).toBeLessThanOrEqual(most + 1e-9)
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

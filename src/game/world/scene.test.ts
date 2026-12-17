import { describe, expect, it, vi } from 'vitest'
import * as THREE from 'three'
import { parseLevel } from './level.ts'
import { spawnEnemy } from '../enemies/enemy.ts'
import { addCreature, loadWorld, respawnEnemies, unloadWorld } from './scene.ts'
import { FLOORS } from './floors.fixture.ts'

/**
 * The scene graph's bookkeeping across a level change.
 *
 * Only `texture` in `engine/textures.ts` is stubbed, and only because it paints
 * on a 2D canvas that does not exist outside a browser. Everything else here is the
 * real thing: real geometry, real doors, real creature bodies. What is being
 * tested is not how any of it looks -- rendering is not tested in this repo --
 * but whether a level that has been unloaded actually left.
 *
 * That matters because both ways of getting it wrong are silent. Forget to
 * remove a Group and the previous level's slugs and pickups keep drawing,
 * embedded in the new geometry. Dispose one of the SHARED caches and every
 * creature on every later level is built on disposed geometry.
 */
vi.mock('../engine/textures.ts', async (original) => ({
  ...(await original<typeof import('../engine/textures.ts')>()),
  texture: () => new THREE.Texture(),
}))

/** The first geometry in a view, as an identity to compare across loads. */
function geometryOf(group: THREE.Object3D): THREE.BufferGeometry | undefined {
  let found: THREE.BufferGeometry | undefined
  group.traverse((o) => {
    const mesh = o as THREE.Mesh
    if (!found && mesh.geometry) found = mesh.geometry
  })
  return found
}

const e1m1 = parseLevel(FLOORS[0])
const e1m2 = parseLevel(FLOORS[1])

describe('loadWorld', () => {
  it('builds a view for every creature and every pickup on the level', () => {
    const world = loadWorld(e1m1, new THREE.Scene(), 1)
    const entities = e1m1.entities
    expect(world.live).toHaveLength(entities.filter((e) => e.type !== 'pickup').length)
    expect(world.pickups).toHaveLength(entities.filter((e) => e.type === 'pickup').length)
    // Indexed together by main.ts's pose loop, so a mismatch poses the wrong
    // item at the wrong place -- or reads past the end.
    expect(world.pickupViews).toHaveLength(world.pickups.length)
  })

  it('takes its scale from the level rather than assuming one', () => {
    expect(loadWorld(e1m1, new THREE.Scene(), 1).s).toBe(e1m1.cellSize)
  })

  it('sizes the fog-of-war grid to the level it was given', () => {
    // `Explored` is allocated width*height and indexed with that stride. Reuse
    // one across levels of different shapes and the map draws sheared, with
    // out-of-range cells dropped rather than throwing.
    const one = loadWorld(e1m1, new THREE.Scene(), 1)
    const two = loadWorld(e1m2, new THREE.Scene(), 1)
    expect(one.explored.seen.length).toBe(e1m1.width * e1m1.height)
    expect(two.explored.seen.length).toBe(e1m2.width * e1m2.height)
    expect(one.explored.seen.length).not.toBe(two.explored.seen.length)
  })

  it('gives each level a slime map of its own size, and disposes it on unload', () => {
    // The map is sized from the level like `Explored`: one carried across levels would be
    // indexed with the wrong stride, smearing a trail diagonally across the next floor.
    const scene = new THREE.Scene()
    const one = loadWorld(e1m1, scene, 1)
    expect(one.slime.width * one.slime.height).toBe(one.slime.dryAt.length)
    expect(one.slime.width).toBe(e1m1.width * 32)
    const two = loadWorld(e1m2, scene, 1)
    expect(two.slime).not.toBe(one.slime)
    expect(two.slime.height).toBe(e1m2.height * 32)
    let disposed = false
    one.slime.texture.addEventListener('dispose', () => (disposed = true))
    unloadWorld(one, scene)
    expect(disposed).toBe(true)
  })

  it('parses fresh, so doors opened on a previous visit are shut again', () => {
    // `cell.open` is runtime state written onto the Level. A re-entered level
    // that kept its parsed object would start with every door it had ever
    // opened still standing open.
    const first = parseLevel(FLOORS[0])
    const world = loadWorld(first, new THREE.Scene(), 1)
    for (const door of world.doors) first.cells[door.z * first.width + door.x].open = true

    const second = parseLevel(FLOORS[0])
    const reopened = loadWorld(second, new THREE.Scene(), 1)
    for (const door of reopened.doors) {
      expect(second.cells[door.z * second.width + door.x].open ?? false).toBe(false)
    }
  })
})

describe('unloadWorld', () => {
  it('leaves the scene as empty as it found it', () => {
    const scene = new THREE.Scene()
    scene.add(new THREE.AmbientLight())
    const before = scene.children.length

    const world = loadWorld(e1m1, scene, 1)
    expect(scene.children.length).toBeGreaterThan(before)

    unloadWorld(world, scene)
    expect(scene.children.length, 'something from the old level is still in the scene').toBe(before)
  })

  it('leaves nothing behind across a whole episode of transitions', () => {
    const scene = new THREE.Scene()
    let world = loadWorld(e1m1, scene, 1)
    const settled = scene.children.length

    for (const source of [...FLOORS, ...FLOORS]) {
      unloadWorld(world, scene)
      world = loadWorld(parseLevel(source), scene, 1)
    }
    // Not an equality against `settled`, because levels hold different numbers
    // of creatures. What must not happen is unbounded growth.
    expect(scene.children.length).toBeLessThanOrEqual(settled * 3)
  })

  it('leaves the shared creature geometry intact for the next level', () => {
    // Creature bodies are cut from a module-level cache keyed by type, so the
    // same kind of slug on two levels is the same geometry instance. Disposing
    // that cache on a transition -- which is the obvious-looking thing to add
    // here -- throws away work every subsequent level has to redo.
    //
    // Asserted as identity rather than as "the geometry still has vertices":
    // three.js leaves `attributes` in place after `dispose()`, so inspecting
    // them cannot tell a live geometry from a disposed one and a test written
    // that way passes whatever this function does.
    const scene = new THREE.Scene()
    const first = loadWorld(e1m1, scene, 1)
    const grub = first.live.find((l) => l.enemy.def.id === 'grub')
    expect(grub, 'e1m1 should still have a Grub on it').toBeDefined()
    const before = geometryOf(grub!.view.group)

    unloadWorld(first, scene)

    const second = loadWorld(e1m2, scene, 1)
    const laterGrub = second.live.find((l) => l.enemy.def.id === 'grub')
    expect(laterGrub, 'e1m2 should still have a Grub on it').toBeDefined()
    expect(geometryOf(laterGrub!.view.group)).toBe(before)
  })
})

describe('respawnEnemies', () => {
  const posts = (world: ReturnType<typeof loadWorld>) =>
    world.live.map(({ enemy }) => [enemy.def.id, enemy.x, enemy.z, enemy.mind.hp, enemy.wasUnaware])

  // The approved level plan, question 5: a new layout every attempt, restart
  // after dying included.
  it('puts a fresh roster where the seed rolls it', () => {
    const scene = new THREE.Scene()
    const world = loadWorld(e1m1, scene, 1)
    for (const { enemy } of world.live) {
      enemy.x += 3
      enemy.mind.hp = 1
      enemy.wasUnaware = false
    }

    respawnEnemies(world, scene, 2)
    expect(posts(world)).toEqual(posts(loadWorld(e1m1, new THREE.Scene(), 2)))
  })

  it('takes away whatever arrived during the last attempt, leaking nothing', () => {
    const scene = new THREE.Scene()
    const world = loadWorld(e1m1, scene, 1)
    const roster = world.live.length
    const children = scene.children.length
    addCreature(world, scene, spawnEnemy('grub', 1.5, 1.5))
    expect(scene.children.length).toBe(children + 1)

    respawnEnemies(world, scene, 1)
    expect(world.live).toHaveLength(roster)
    expect(scene.children.length).toBe(children)
  })
})

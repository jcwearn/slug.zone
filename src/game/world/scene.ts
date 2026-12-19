import * as THREE from 'three'
import { createRooms, type Rooms } from '../rooms/rooms.ts'
import { postingOf } from '../rooms/posting.ts'
import { ChestViews, DrainViews } from '../rooms/views.ts'
import { spawnEnemy, type Enemy } from '../enemies/enemy.ts'
import { createAmbushes, type Ambush } from '../enemies/spawner.ts'
import { buildEnemyView, disposeEnemyView, type EnemyView } from '../enemies/render.ts'
import { createPickups, type Pickup } from '../pickups/pickups.ts'
import { buildPickupView, type PickupView } from '../pickups/render.ts'
import { createExplored, type Explored } from './explored.ts'
import { buildLevelMeshes, type LevelMeshes } from './geometry.ts'
import { buildDoors, type Door } from './doors.ts'
import { DoorViews } from './doorview.ts'
import { ExitViews } from './exitview.ts'
import { bakeLight, placeLamps } from './lightgrid.ts'
import { useLightGrid } from './lighting.ts'
import { buildDecor, type DecorMeshes } from './decor.ts'
import type { Level } from './level.ts'
import { rollEntities } from './roll.ts'
import { SlimeTrails } from './slime.ts'
import { Drums } from '../weapons/drums.ts'
import { worldSpace, type WorldSpace } from './space.ts'

/**
 * Everything whose lifetime is exactly one level.
 *
 * The player, their health, their arsenal and their keys are deliberately NOT
 * here: those outlive a level, and which of them survive a transition is
 * `campaign.ts`. What is here is what has to be thrown away and rebuilt.
 *
 * The interface IS the checklist. A field added to it will not compile until
 * `loadWorld` returns it, and `unloadWorld` is a line per field mirroring it --
 * which turns "did you remember to rebuild the fourteenth thing" from a
 * code-review question into a type error.
 */

export interface Live {
  enemy: Enemy
  view: EnemyView
}

export interface World {
  level: Level
  space: WorldSpace
  /**
   * `level.cellSize`. Half the game multiplies by it, and it must not be a
   * second copy that can go stale -- a level with a different cell size and a
   * stale scale renders a perfectly plausible, entirely wrong world.
   */
  s: number
  meshes: LevelMeshes
  /** When each point of the floor dries: picture only. */
  slime: SlimeTrails
  /** The baked light the world materials sample. */
  light: THREE.DataTexture
  /** Lamps, pipes, drains and drums: picture only. */
  decor: DecorMeshes
  /** The same drums as the rules know them, whole or split. Index i is `decor`'s drum i. */
  drums: Drums
  doors: Door[]
  doorViews: DoorViews
  exitViews: ExitViews
  /** The rooms of a generated floor, or null on a hand-built level. */
  rooms: Rooms | null
  chestViews: ChestViews
  drainViews: DrainViews
  pickups: Pickup[]
  /** Parallel to `pickups` by index, built here so the two cannot drift. */
  pickupViews: PickupView[]
  live: Live[]
  ambushes: Ambush[]
  explored: Explored
  /** Cells charted so far, so the minimap knows when to repaint. */
  charted: number
}

/** `seed` decides where this attempt's creatures stand. */
export function loadWorld(level: Level, scene: THREE.Scene, seed: number): World {
  const meshes = buildLevelMeshes(level)
  scene.add(meshes.group)

  const lamps = placeLamps(level)
  const light = useLightGrid(level, bakeLight(level, lamps))
  const decor = buildDecor(level, lamps)
  scene.add(decor.group)

  // The leaves are separate meshes because a face merged into the level's
  // static batches cannot move. geometry.ts emits the floor and ceiling they
  // uncover. Built together with the doors they pose, because `DoorViews`
  // indexes its meshes against the door list positionally.
  const doors = buildDoors(level)
  const doorViews = new DoorViews(doors, level)
  scene.add(doorViews.group)

  const exitViews = new ExitViews(level)
  scene.add(exitViews.group)

  const rooms = createRooms(level)
  const chestViews = new ChestViews(level)
  scene.add(chestViews.group)
  const drainViews = new DrainViews(level)
  scene.add(drainViews.group)

  const pickups = createPickups(level)
  const pickupViews = pickups.map((pickup) => {
    const view = buildPickupView(pickup.def)
    scene.add(view.group)
    return view
  })

  const world: World = {
    level,
    space: worldSpace(level),
    s: level.cellSize,
    meshes,
    slime: new SlimeTrails(level),
    light,
    decor,
    drums: new Drums(level),
    doors,
    doorViews,
    exitViews,
    rooms,
    chestViews,
    drainViews,
    pickups,
    pickupViews,
    live: [],
    ambushes: [],
    explored: createExplored(level),
    charted: 0,
  }
  populate(world, scene, seed)
  return world
}

/** Give every pickup that has none a view: a chest pays out into `pickups` as it opens. */
export function syncPickupViews(world: World, scene: THREE.Scene): void {
  for (let i = world.pickupViews.length; i < world.pickups.length; i++) {
    const view = buildPickupView(world.pickups[i].def)
    scene.add(view.group)
    world.pickupViews.push(view)
  }
}

/** Give a creature a body and put it on the roster. */
export function addCreature(world: World, scene: THREE.Scene, enemy: Enemy): void {
  const view = buildEnemyView(enemy.def)
  scene.add(view.group)
  world.live.push({ enemy, view })
}

function populate(world: World, scene: THREE.Scene, seed: number): void {
  for (const entity of rollEntities(world.level, seed)) {
    if (entity.type === 'pickup') continue
    addCreature(
      world,
      scene,
      spawnEnemy(entity.type, entity.x, entity.z, postingOf(world.level, entity, seed)),
    )
  }
  world.ambushes = createAmbushes(world.level)
}

function clearCreatures(world: World, scene: THREE.Scene): void {
  for (const entry of world.live) {
    scene.remove(entry.view.group)
    disposeEnemyView(entry.view)
  }
  world.live.length = 0
}

/**
 * Take a level back out of the scene.
 *
 * Note what is NOT called here: `disposeEnemyMeshes` and `disposeTextures`.
 * Those empty module-level caches SHARED with whatever loads next. They each
 * clear their map as well as disposing, so adding one here would not hand the
 * next level dead geometry -- it would just throw away every body and texture
 * in the game so they can be rebuilt from scratch,
 * during a transition, for nothing. The per-level Groups come out of the scene;
 * the caches they were cut from stay.
 *
 * `exitViews` is the sneaky one: its group carries a PointLight, so forgetting
 * to remove it leaves a green glow hanging at the previous level's exit.
 */
export function unloadWorld(world: World, scene: THREE.Scene): void {
  scene.remove(world.meshes.group)
  world.meshes.dispose()

  scene.remove(world.decor.group)
  world.decor.dispose()
  world.light.dispose()
  world.slime.dispose()

  scene.remove(world.doorViews.group)
  world.doorViews.dispose()

  scene.remove(world.exitViews.group)
  world.exitViews.dispose()

  scene.remove(world.chestViews.group)
  world.chestViews.dispose()
  scene.remove(world.drainViews.group)
  world.drainViews.dispose()

  for (const view of world.pickupViews) scene.remove(view.group)
  clearCreatures(world, scene)
}

/**
 * A new attempt's creatures, for a restart, which reuses the World. Whatever
 * arrived during the last one goes with it, and the ambushes are set again.
 */
export function respawnEnemies(world: World, scene: THREE.Scene, seed: number): void {
  clearCreatures(world, scene)
  populate(world, scene, seed)
}

import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { buildPickupView, posePickup } from './render.ts'
import { ITEMS } from './definitions.ts'
import { itemModel } from './models.ts'
import { KEY_COLOURS, LIME, RAMPS } from '../data/palette.ts'
import type { Pickup } from './pickups.ts'

/**
 * Item models are built in code and skinned with data textures, with no canvas,
 * so they can be posed in a plain node test, as the enemy bodies are.
 *
 * The floor is a plane at exactly y=0, so anything that dips below it visibly
 * slices through the ground. A lift guessed by hand per model gets that right
 * for one shape and wrong for another, which is why it is measured.
 */

const CELL = 4
const ROOM = 4
const VIEWER = { x: 1.5, z: 4.5 }

function lowestPoint(object: THREE.Object3D): number {
  object.updateMatrixWorld(true)
  return new THREE.Box3().setFromObject(object).min.y
}

describe.each(Object.values(ITEMS).map((d) => [d.id, d] as const))('%s', (_id, def) => {
  const pickup = (): Pickup => ({ def, x: 3.5, z: 4.5, taken: false })

  it('never dips below the floor at any point in the bob', () => {
    const view = buildPickupView(def)
    const item = pickup()

    // Sampled across more than a full cycle of both the bob and the spin, so
    // no phase of either can sneak a corner under the floor.
    for (let age = 0; age < 8; age += 1 / 30) {
      posePickup(view, item, CELL, ROOM, age, VIEWER)
      expect(lowestPoint(view.group), `at age ${age.toFixed(2)}`).toBeGreaterThanOrEqual(-1e-6)
    }
  })

  it("shows its floor glow on the floor but not under a chest's hovering item", () => {
    // Captain's report: a red wedge showed beneath a hovering health item.
    const view = buildPickupView(def)
    posePickup(view, pickup(), CELL, ROOM, 0, VIEWER)
    expect(view.glow.visible).toBe(true)
    posePickup(view, { ...pickup(), chest: 0 }, CELL, ROOM, 0, VIEWER)
    expect(view.glow.visible).toBe(false)
  })

  it('stays under the ceiling', () => {
    // The bob is a fraction of the item's own height, so this is only in
    // danger if an item is ever given a height near 1. Cheap to hold.
    const view = buildPickupView(def)
    const item = pickup()
    for (let age = 0; age < 4; age += 1 / 30) {
      posePickup(view, item, CELL, ROOM, age, VIEWER)
      view.group.updateMatrixWorld(true)
      expect(new THREE.Box3().setFromObject(view.group).max.y).toBeLessThan(ROOM)
    }
  })

  it('sits at its cell in world units, with X and Z scaled and Y not', () => {
    const view = buildPickupView(def)
    posePickup(view, pickup(), CELL, ROOM, 0, VIEWER)
    expect(view.group.position.x).toBe(3.5 * CELL)
    expect(view.group.position.z).toBe(4.5 * CELL)
    // The bug worldSpace exists to prevent: Y scaled by cellSize as well would
    // put a knee-high item above a four-unit ceiling.
    expect(view.group.position.y).toBe(0)
    expect(lowestPoint(view.group)).toBeLessThan(ROOM * def.height)
  })

  it('vanishes once collected', () => {
    const view = buildPickupView(def)
    const item = pickup()
    posePickup(view, item, CELL, ROOM, 0, VIEWER)
    expect(view.group.visible).toBe(true)

    item.taken = true
    posePickup(view, item, CELL, ROOM, 0, VIEWER)
    expect(view.group.visible).toBe(false)
  })
})

/** SLZ-48, the approved visuals plan: what each item looks like from across a room. */
describe('telling items apart', () => {
  const colourUnder = (id: string) => {
    const { glow } = buildPickupView(ITEMS[id])
    return (glow.material as THREE.MeshBasicMaterial).color.getHex()
  }

  it.each([
    ['health', 'health', KEY_COLOURS.red],
    ['armour', 'armour', KEY_COLOURS.blue],
    ['ammo', 'coarse', RAMPS.salt[6]],
    ['a weapon', 'grinder', LIME],
    ['the red key', 'redkey', KEY_COLOURS.red],
    ['the blue key', 'bluekey', KEY_COLOURS.blue],
    ['the yellow key', 'yellowkey', KEY_COLOURS.yellow],
  ])('lights the floor under %s in its own colour', (_kind, id, colour) => {
    expect(colourUnder(id)).toBe(colour)
  })

  it('gives every item a model of its own', () => {
    const outline = (id: string) => {
      const parts: string[] = []
      const model = itemModel(id)
      model.updateMatrixWorld(true)
      model.traverse((obj) => {
        if (!(obj instanceof THREE.Mesh)) return
        const map = (obj.material as THREE.MeshLambertMaterial).map
        const size = new THREE.Box3().setFromObject(obj).getSize(new THREE.Vector3())
        parts.push(`${map?.id} ${size.toArray().map((n) => n.toFixed(3))}`)
      })
      return parts.sort().join(';')
    }
    const ids = Object.keys(ITEMS)
    expect(new Set(ids.map(outline)).size).toBe(ids.length)
  })

  it('stands keycards alone in a shaft of light', () => {
    const shafted = Object.keys(ITEMS).filter((id) => buildPickupView(ITEMS[id]).shaft)
    expect(shafted).toEqual(['redkey', 'bluekey', 'yellowkey'])
  })

  it.each([
    ['east', 9, 4.5],
    ['west', 0, 4.5],
    ['south', 3.5, 9],
    ['north-west', 1, 1],
  ])('turns a keycard to face a player to the %s, swaying', (_side, x, z) => {
    const view = buildPickupView(ITEMS.redkey)
    const card: Pickup = { def: ITEMS.redkey, x: 3.5, z: 4.5, taken: false }
    const towards = new THREE.Vector3(x - card.x, 0, z - card.z).normalize()
    const off: number[] = []
    for (let age = 0; age < 6; age += 1 / 10) {
      posePickup(view, card, CELL, ROOM, age, { x, z })
      const facing = new THREE.Vector3(0, 0, 1).applyQuaternion(view.body.quaternion)
      off.push(facing.angleTo(towards))
    }
    // Never edge-on, and never still.
    expect(Math.max(...off)).toBeLessThan(0.6)
    expect(Math.max(...off) - Math.min(...off)).toBeGreaterThan(0.2)
  })
})

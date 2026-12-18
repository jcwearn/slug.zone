import * as THREE from 'three'
import { BRINE, isAlive, soak } from '../enemies/fsm.ts'
import { targetable, type Enemy } from '../enemies/enemy.ts'
import { hasLineOfSight } from '../engine/collision.ts'
import type { Level } from '../world/level.ts'

/**
 * Puddles of brine: what the Ice Melter's Puddles perk leaves where a droplet
 * came down on the floor. A creature standing in one is brined for as long as
 * it stays, which is what burns it.
 *
 * Grid units, like creatures. Pure of drawing, so the game and the bot both
 * lay and step the same ones.
 */

/** Cells across, measured from the middle to a creature's edge. */
export const PUDDLE_RADIUS = 0.7
/** A drop this close to an old puddle tops it up instead of making another. */
const MERGE = 0.35
/** At most this many lie at once; the oldest dries first. */
export const MAX_PUDDLES = 24

export interface Puddle {
  x: number
  z: number
  /** Seconds before it dries. */
  life: number
  /** Seconds it started with, for fading. */
  span: number
  /** What Pickled adds to whoever stands in it. */
  pickle: number
}

export class Puddles {
  readonly items: Puddle[] = []

  add(x: number, z: number, seconds: number, pickle = 0): void {
    const near = this.items.find((p) => Math.hypot(p.x - x, p.z - z) < MERGE)
    if (near) {
      near.life = seconds
      near.span = seconds
      return
    }
    if (this.items.length >= MAX_PUDDLES) this.items.shift()
    this.items.push({ x, z, life: seconds, span: seconds, pickle })
  }

  /**
   * Dry them a tick, and brine whoever stands in one with a clear line to it: a hallway's door is
   * an eighth of a cell thick, less than a puddle reaches across.
   */
  step(level: Level, dt: number, enemies: Iterable<Enemy>): Enemy[] {
    const wet: Enemy[] = []
    for (const puddle of this.items) puddle.life -= dt
    for (let i = this.items.length - 1; i >= 0; i--) {
      if (this.items[i].life <= 0) this.items.splice(i, 1)
    }
    if (this.items.length === 0) return wet
    for (const enemy of targetable([...enemies])) {
      if (!isAlive(enemy.mind) || enemy.def.rooted) continue
      const reach = PUDDLE_RADIUS + enemy.def.radius * 0.5
      const near = (p: Puddle) =>
        Math.hypot(p.x - enemy.x, p.z - enemy.z) <= reach &&
        hasLineOfSight(level, p.x, p.z, enemy.x, enemy.z)
      const puddle = this.items.find(near)
      if (puddle) {
        if (enemy.mind.brine <= 0) wet.push(enemy)
        soak(enemy.mind, BRINE.seconds, puddle.pickle)
      }
    }
    return wet
  }

  clear(): void {
    this.items.length = 0
  }
}

/** Flat discs on the floor, one per puddle. */
export class PuddleViews {
  readonly group = new THREE.Group()
  private readonly discs: THREE.Mesh[] = []
  private readonly material = new THREE.MeshBasicMaterial({
    color: 0x6fd8c8,
    transparent: true,
    opacity: 0.55,
    depthWrite: false,
    fog: false,
  })
  private readonly geometry = new THREE.CircleGeometry(1, 16)

  constructor() {
    for (let i = 0; i < MAX_PUDDLES; i++) {
      const disc = new THREE.Mesh(this.geometry, this.material)
      disc.rotation.x = -Math.PI / 2
      disc.position.y = 0.03
      disc.visible = false
      this.discs.push(disc)
      this.group.add(disc)
    }
  }

  /** `cellSize` is world units a cell is across. */
  sync(puddles: Puddles, cellSize: number): void {
    this.discs.forEach((disc, i) => {
      const puddle = puddles.items[i]
      disc.visible = Boolean(puddle)
      if (!puddle) return
      // Shrinks as it dries, so the end of one is seen coming.
      const left = Math.min(1, puddle.life / Math.min(1, puddle.span))
      disc.position.x = puddle.x * cellSize
      disc.position.z = puddle.z * cellSize
      disc.scale.setScalar(PUDDLE_RADIUS * cellSize * (0.5 + 0.5 * left))
    })
  }

  dispose(): void {
    this.geometry.dispose()
    this.material.dispose()
  }
}

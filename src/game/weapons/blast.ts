import { hasLineOfSight } from '../engine/collision.ts'
import { armourScale, enemyCylinder, hitEnemy, targetable, type Enemy } from '../enemies/enemy.ts'
import type { Level } from '../world/level.ts'
import type { Droplets, Point } from './droplets.ts'
import { perkFired, type Arsenal } from './arsenal.ts'
import type { WeaponDef } from './types.ts'

/**
 * What a thrown block does where it comes down.
 *
 * The game, the level bot and the duels all land their blocks here. Positions
 * are grid units, apart from an explosion's own point, which is where the block
 * was in world units so it can be drawn there.
 */

/**
 * Damage a blast of `weapon` at (x, z) does to a body, before any plating.
 *
 * Measured to the body's edge, so a block that strikes something does it the
 * full figure however wide it is. A wall or a shut door between them stops it.
 */
export function blastDamage(
  weapon: WeaponDef,
  level: Level,
  x: number,
  z: number,
  bodyX: number,
  bodyZ: number,
  bodyRadius: number,
): number {
  const { radius } = weapon.lob!
  const gap = Math.max(0, Math.hypot(bodyX - x, bodyZ - z) - bodyRadius)
  if (gap >= radius || !hasLineOfSight(level, x, z, bodyX, bodyZ)) return 0
  return weapon.damage * (1 - gap / radius)
}

/**
 * Explode at (x, z): each creature takes its share as one hit, shoved away from
 * the blast. Plating is judged from where the block came down rather than from
 * who threw it, so a block landed behind a plated front goes in whole.
 */
export function explode(
  weapon: WeaponDef,
  level: Level,
  x: number,
  z: number,
  enemies: Iterable<Enemy>,
  rng: () => number,
): void {
  for (const enemy of enemies) {
    const amount =
      blastDamage(weapon, level, x, z, enemy.x, enemy.z, enemy.def.radius) *
      armourScale(enemy, x, z)
    if (amount > 0) hitEnemy(enemy, amount, weapon.knockback, x, z, rng)
  }
}

/** A block that went off: where, and what it does to whoever threw it. */
export interface Blast {
  at: Point
  /** Damage to the thrower, 0 when their perk turns the blast into a throw. */
  self: number
  /** How far, in grid units, the blast throws the thrower, or null. */
  push: { x: number; z: number } | null
  /** How wide it went off, grid units, which is smaller for a crumbled piece. */
  radius: number
  /** It had been waiting on the floor. */
  mine: boolean
  /** It broke into pieces where it came down. */
  crumbled: boolean
}

/** Say which of the Salt Lick's perks a blast was: the game and the sim both light the bar from this. */
export function litBy(blast: Blast, arsenal: Arsenal): void {
  if (blast.push) perkFired(arsenal, 'saltjump')
  if (blast.mine) perkFired(arsenal, 'saltmine')
  if (blast.crumbled) perkFired(arsenal, 'crumble')
}

/** What share of a block's damage one of its crumbled pieces does, and how wide it goes off. */
export const PIECE_SHARE = 0.35
export const PIECE_RADIUS = 1.1
/** Cells a thrower standing at the blast point is thrown by Salt jump. */
export const JUMP_CELLS = 3.2

/** Cells from a waiting block to a body's edge that set it off, seconds before it can, and how many wait at once. */
const MINE_REACH = 0.7
const MINE_ARMS = 0.4
const MAX_MINES = 9

/** Blocks that have waited long enough for something to come to them this tick, taken off the floor. */
function tripped(
  blocks: Droplets,
  weapon: WeaponDef,
  level: Level,
  dt: number,
  enemies: Enemy[],
  thrower: { x: number; z: number; radius: number },
): { contact: Point; piece: boolean; mine: boolean }[] {
  const s = level.cellSize
  const out: { contact: Point; piece: boolean; mine: boolean }[] = []
  for (let i = blocks.mines.length - 1; i >= 0; i--) {
    const mine = blocks.mines[i]
    mine.age += dt
    if (mine.age < MINE_ARMS) continue
    const x = mine.x / s
    const z = mine.z / s
    const near = (body: { x: number; z: number }, radius: number, reach: number) =>
      Math.hypot(body.x - x, body.z - z) - radius <= reach &&
      hasLineOfSight(level, x, z, body.x, body.z)
    const met =
      targetable(enemies).some((e) => !e.def.rooted && near(e, e.def.radius, MINE_REACH)) ||
      // Salt jump turns one into a springboard, so treading on it is meant.
      (weapon.mods.jump && near(thrower, thrower.radius, 0.1))
    if (!met && mine.age < weapon.mods.mine) continue
    blocks.mines.splice(i, 1)
    // One that nobody came to crumbles where it lies.
    if (met) out.push({ contact: { x: mine.x, y: 0.3, z: mine.z }, piece: mine.piece, mine: true })
  }
  return out
}

/** A crumbled piece: the same block, smaller. */
const pieceOf = (weapon: WeaponDef): WeaponDef => ({
  ...weapon,
  damage: weapon.damage * PIECE_SHARE,
  lob: { ...weapon.lob!, radius: PIECE_RADIUS },
})

/**
 * Fly the blocks on one tick and set off those that touched something. A block
 * with Crumble breaks into pieces where it comes down, which go off where they
 * land; a thrower with Salt jump is thrown by what would have hurt them.
 */
export function landBlocks(
  blocks: Droplets,
  weapon: WeaponDef,
  level: Level,
  dt: number,
  enemies: Enemy[],
  thrower: { x: number; z: number; radius: number },
  rng: () => number,
): Blast[] {
  const s = level.cellSize
  const targets = targetable(enemies).map((target) => ({
    target,
    cylinder: enemyCylinder(target, s, level.wallHeight),
  }))
  const going: { contact: Point; piece: boolean; mine: boolean }[] = tripped(
    blocks,
    weapon,
    level,
    dt,
    enemies,
    thrower,
  )
  for (const outcome of blocks.step(level, dt, targets)) {
    const { contact, piece } = outcome
    // A block that lands with something in its own blast goes off, a clutch included, which no
    // mine would ever wait for; only one with nothing near waits.
    const lands = { x: contact.x / s, z: contact.z / s }
    const blastRadius = piece ? PIECE_RADIUS : weapon.lob!.radius
    const reached = targets.some(
      ({ target }) =>
        Math.hypot(target.x - lands.x, target.z - lands.z) - target.def.radius <= blastRadius &&
        hasLineOfSight(level, lands.x, lands.z, target.x, target.z),
    )
    if (weapon.mods.mine > 0 && outcome.kind === 'splash' && outcome.floor && !reached) {
      if (blocks.mines.length >= MAX_MINES) blocks.mines.shift()
      blocks.mines.push({ x: contact.x, y: 0, z: contact.z, piece, age: 0 })
    } else going.push({ contact, piece, mine: false })
  }
  return going.map(({ contact, piece, mine }) => {
    const x = contact.x / s
    const z = contact.z / s
    const went = piece ? pieceOf(weapon) : weapon
    explode(went, level, x, z, enemies, rng)
    const crumbled = !piece && weapon.mods.crumble > 0
    if (crumbled) blocks.crumble(weapon, contact, weapon.mods.crumble, rng)
    // Its own pieces spare the thrower, so a block can be broken close by.
    const hurt = piece ? 0 : blastDamage(went, level, x, z, thrower.x, thrower.z, thrower.radius)
    if (!weapon.mods.jump || hurt <= 0)
      return { at: contact, self: hurt, push: null, radius: went.lob!.radius, mine, crumbled }
    const dx = thrower.x - x
    const dz = thrower.z - z
    const away = Math.hypot(dx, dz)
    const force = (hurt / went.damage) * JUMP_CELLS
    return {
      at: contact,
      self: 0,
      push: away < 1e-6 ? null : { x: (dx / away) * force, z: (dz / away) * force },
      radius: went.lob!.radius,
      mine,
      crumbled,
    }
  })
}

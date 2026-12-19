import { hasLineOfSight } from '../engine/collision.ts'
import type { Level } from '../world/level.ts'
import { worldSpace } from '../world/space.ts'
import { EYE_HEIGHT, pushPlayer, type PlayerState } from '../player/controller.ts'
import { damagePlayer, type PlayerHealth } from '../player/health.ts'
import {
  bowl,
  burstChain,
  burstDamage,
  LAY_SECONDS,
  ROAR_SECONDS,
  separateEnemies,
  tell,
  TELL_SECONDS,
  updateEnemy,
  type Enemy,
  type Tell,
} from './enemy.ts'
import { activeDef, isAlive, isUnaware, rouse, shrivelled, warn } from './fsm.ts'
import { findCover, orderGroups } from './habits.ts'
import { cellOf, pathsFor, roomOf } from './paths.ts'
import type { Globs } from './projectiles.ts'
import { hatch, releaseAmbushes, type Ambush } from './spawner.ts'

/**
 * One tick of every creature: deaths, thinking and moving, calls and roars,
 * strikes, the shuffle apart and newcomers.
 *
 * The game, the level bot and the duels all run this, so what is measured is
 * what is played. Sounds and particles are the caller's, from the events.
 */

/** How far a call carries, in cells of path distance. */
export const CALL_RANGE = 6

export interface CreatureWorld {
  level: Level
  enemies: Enemy[]
  player: { x: number; z: number; push?: PlayerState['push'] }
  playerRadius: number
  health: PlayerHealth
  globs: Globs
  rng: () => number
  /** The level's ambushes and the cards that may trip them. */
  ambush?: Ambush[]
  /** Whether a clutch may hatch now. Without it every one hatches for a player it can see. */
  hatching?: (nest: Enemy) => boolean
}

export type CreatureEvent =
  /** `burst` is where and how wide it burst, for a creature that bursts and was not shrivelled by brine. */
  | { kind: 'death'; enemy: Enemy; burst: { x: number; z: number; radius: number } | null }
  /** It has just noticed something is wrong. */
  | { kind: 'alert'; enemy: Enemy }
  /** `told` is whoever had not noticed anything until this call. */
  | { kind: 'call'; enemy: Enemy; told: Enemy[] }
  | { kind: 'spit'; enemy: Enemy }
  /** A roar also says whom it woke, as a call does. */
  | { kind: 'tell'; tell: Tell; enemy: Enemy; told?: Enemy[] }
  /** Brine has just finished it. */
  | { kind: 'shrivel'; enemy: Enemy }
  /** Died during its own step without brine or a shot: a burn, or the wall a shove met. */
  | { kind: 'perish'; enemy: Enemy }
  /** What cost the player health, and where from: the creature's own spot. */
  | { kind: 'hurt'; died: boolean; amount: number; x: number; z: number; by: string }
  /** Thrown into a wall or another creature and hurt by it. */
  | { kind: 'slam'; enemy: Enemy }
  /** A newcomer, for the caller to add to `enemies` before the next tick. */
  | { kind: 'spawn'; enemy: Enemy }

export function updateCreatures(world: CreatureWorld, dt: number): CreatureEvent[] {
  const { level, enemies, player, playerRadius, health, globs, rng } = world
  const space = worldSpace(level)
  const events: CreatureEvent[] = []

  const hurt = (amount: number, from: Enemy) => {
    const result = damagePlayer(health, amount)
    if (result.died || result.applied) {
      events.push({
        kind: 'hurt',
        died: result.died,
        amount,
        x: from.x,
        z: from.z,
        by: from.def.id,
      })
    }
  }

  orderGroups(level, enemies, player.x, player.z, dt)

  for (const enemy of enemies) {
    // Deaths are read BEFORE the machine steps, and that order is the whole of
    // it. `justDied` is set by `damage`, and `step` clears it at the top of
    // every tick -- while the player's shots land EARLIER in the same tick.
    // Reading it after `updateEnemy` reads a flag that has just been wiped, so
    // every creature the player shot would die unobserved: no kill counted, no
    // Slimebloat burst, nothing chained.
    //
    // A creature killed here by another's burst is picked up on this pass if it
    // sits later in the list and on the next one if it sits earlier -- either
    // way before its own `step` runs, which is what makes this safe.
    if (enemy.mind.justDied) {
      const bursts = enemy.def.deathBurst
      events.push({
        kind: 'death',
        enemy,
        burst:
          bursts && !shrivelled(enemy.mind)
            ? { x: enemy.x, z: enemy.z, radius: bursts.radius }
            : null,
      })
      // Checked here rather than at the shot, because a slug can also be killed
      // by another slug's burst, and a chain reaction is the point of them.
      const blast = burstDamage(enemy, player.x, player.z)
      if (blast > 0) hurt(blast, enemy)
      burstChain(enemy, enemies, rng)
    }

    const wasAlive = isAlive(enemy.mind)
    const wasShrivelled = shrivelled(enemy.mind)
    updateEnemy(enemy, level, player.x, player.z, dt, playerRadius)
    // Alive before its own step and brined after means the brine finished it.
    if (wasAlive && !wasShrivelled && shrivelled(enemy.mind)) {
      events.push({ kind: 'shrivel', enemy })
    } else if (wasAlive && !isAlive(enemy.mind)) {
      events.push({ kind: 'perish', enemy })
    }
    if (enemy.tell) {
      if (enemy.tell === 'chitter') enemy.chatterTime = TELL_SECONDS
      events.push({ kind: 'tell', tell: enemy.tell, enemy })
      enemy.tell = null
    }

    const unaware = isUnaware(enemy.mind)
    if (enemy.wasUnaware && !unaware && isAlive(enemy.mind) && !enemy.def.rooted) {
      events.push({ kind: 'alert', enemy })
    }
    enemy.wasUnaware = unaware

    if (enemy.mind.didCall) {
      const told = call(level, enemy, enemies, player.x, player.z)
      events.push({ kind: 'call', enemy, told })
    }

    // Read after its own step, so that a shot, a burst or brine can be what
    // took it into the phase. One that died on the way there never roars.
    const phase = activeDef(enemy.mind, enemy.def)
    if (phase.roar && !enemy.roared && isAlive(enemy.mind)) {
      enemy.roared = true
      enemy.roarTime = ROAR_SECONDS
      const told = roar(level, enemy, enemies, player.x, player.z)
      events.push({ kind: 'tell', tell: 'roar', enemy, told })
    }

    // A charge lands where it ran into you, not at the end of any wind-up.
    const habit = phase.habit
    if (enemy.gored && habit?.kind === 'bull') {
      hurt(habit.damage, enemy)
      pushPlayer(player, enemy.lungeX! * habit.push, enemy.lungeZ! * habit.push)
    }

    // `didStrike`, by contrast, is SET by `step` rather than cleared by it, so
    // it has to be read on the other side. The strike lands at the end of the
    // wind-up, and the state machine has already decided it is in range.
    if (enemy.mind.didStrike) {
      const def = activeDef(enemy.mind, enemy.def)
      if (def.projectile) {
        let aimX = player.x
        let aimZ = player.z
        if (habit?.kind === 'sniper') {
          enemy.throws++
          if (enemy.throws % habit.leadEvery === 0) {
            // Where they will be when it gets there, if they keep going.
            const flight = Math.hypot(aimX - enemy.x, aimZ - enemy.z) / def.projectile.speed
            aimX += enemy.velocityX * flight
            aimZ += enemy.velocityZ * flight
          }
          enemy.duck = findCover(level, enemy, player.x, player.z, habit.cover.within)
        }
        // Launched from the creature's own height toward the player's chest, so
        // the arc is visible against the floor rather than skimming it.
        const dx = aimX - enemy.x
        const dz = aimZ - enemy.z
        const flat = Math.hypot(dx, dz) || 1
        // The aimed glob first, then one to each side of it at the player.
        const offsets = def.projectile.fan ? [0, -def.projectile.fan, def.projectile.fan] : [0]
        for (const offset of offsets) {
          const glob = globs.spawn(
            enemy.x,
            enemy.z,
            def.height * level.wallHeight * 0.8,
            aimX - (dz / flat) * offset,
            aimZ + (dx / flat) * offset,
            space.eyeY(EYE_HEIGHT) - 0.35,
            def.projectile.speed,
            def.damage,
            enemy.def.id,
          )
          if (glob) {
            glob.radius = def.projectile.radius
            if (offset === 0) events.push({ kind: 'spit', enemy })
          }
        }
      } else {
        hurt(def.damage, enemy)
        if (habit?.kind === 'wall') {
          const dx = player.x - enemy.x
          const dz = player.z - enemy.z
          const distance = Math.hypot(dx, dz) || 1
          pushPlayer(player, (dx / distance) * habit.push, (dz / distance) * habit.push)
        }
      }
    }
  }

  // Before they are pushed apart, or one thrown into another never touches it.
  bowl(enemies)
  for (const enemy of enemies) {
    if (!enemy.slammed) continue
    enemy.slammed = false
    events.push({ kind: 'slam', enemy })
  }

  // After everyone has moved, so the push resolves the positions they actually
  // ended up in rather than the ones they started from.
  separateEnemies(enemies, level)

  const arrivals: Enemy[] = []
  for (const enemy of enemies) {
    if (world.hatching && !world.hatching(enemy)) continue
    const children = hatch(enemy, level, enemies, player, rng, dt)
    // A nest hatches in silence; a mother is seen and heard laying.
    if (children.length > 0 && !enemy.def.rooted) {
      enemy.layTime = LAY_SECONDS
      events.push({ kind: 'tell', tell: 'lay', enemy })
    }
    arrivals.push(...children)
  }
  if (world.ambush) {
    const list = world.ambush
    const known = [...enemies, ...arrivals]
    arrivals.push(...releaseAmbushes(list, level, known, player, rng))
  }
  for (const enemy of arrivals) events.push({ kind: 'spawn', enemy })
  return events
}

/** Everyone near enough, by the way round, who can see the caller learns where the player is. */
function call(level: Level, caller: Enemy, enemies: Enemy[], x: number, z: number): Enemy[] {
  const steps = pathsFor(level).toward(cellOf(level, caller.x, caller.z))
  const told: Enemy[] = []
  for (const other of enemies) {
    if (other === caller || !isAlive(other.mind) || other.mind.contact) continue
    if (other.mind.asleep) continue
    const away = steps[cellOf(level, other.x, other.z)]
    if (away < 0 || away > CALL_RANGE) continue
    if (!hasLineOfSight(level, other.x, other.z, caller.x, caller.z)) continue
    const news = summon(other, x, z)
    warn(other.mind, other.def)
    if (news) told.push(other)
  }
  return told
}

/** A call with no limit but the walls and doors of the room. */
function roar(level: Level, roarer: Enemy, enemies: Enemy[], x: number, z: number): Enemy[] {
  const room = roomOf(level, cellOf(level, roarer.x, roarer.z))
  const told: Enemy[] = []
  for (const other of enemies) {
    if (other === roarer || !isAlive(other.mind) || other.mind.contact) continue
    if (!room.has(cellOf(level, other.x, other.z))) continue
    const news = summon(other, x, z)
    rouse(other.mind)
    if (news) told.push(other)
  }
  return told
}

/** True if this was the first it knew of anything. */
function summon(enemy: Enemy, x: number, z: number): boolean {
  const news = isUnaware(enemy.mind)
  tell(enemy, x, z)
  // It was told, so it does not also growl as though it had noticed.
  enemy.wasUnaware = false
  return news
}

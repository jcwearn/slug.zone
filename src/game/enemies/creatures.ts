import type { Level } from '../world/level.ts'
import { worldSpace } from '../world/space.ts'
import { EYE_HEIGHT, pushPlayer, type PlayerState } from '../player/controller.ts'
import { damagePlayer, type PlayerHealth } from '../player/health.ts'
import {
  burstChain,
  burstDamage,
  separateEnemies,
  tell,
  TELL_SECONDS,
  updateEnemy,
  type Enemy,
  type Tell,
} from './enemy.ts'
import { activeDef, isAlive, isUnaware, rouse, shrivelled } from './fsm.ts'
import { findCover, orderGroups } from './habits.ts'
import { cellOf, pathsFor } from './paths.ts'
import type { Globs } from './projectiles.ts'
import { hatch, releaseAmbushes, type Ambush } from './spawner.ts'

/**
 * One tick of every creature: deaths, thinking and moving, calls, strikes, and
 * the shuffle apart.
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
  ambush?: { list: Ambush[]; keys: ReadonlySet<string> }
}

export type CreatureEvent =
  | { kind: 'death'; enemy: Enemy }
  /** It has just noticed something is wrong. */
  | { kind: 'alert'; enemy: Enemy }
  | { kind: 'call'; enemy: Enemy }
  | { kind: 'spit'; enemy: Enemy }
  | { kind: 'tell'; tell: Tell; enemy: Enemy }
  /** Brine has just finished it. */
  | { kind: 'shrivel'; enemy: Enemy }
  | { kind: 'hurt'; died: boolean }
  /** A newcomer, for the caller to add to `enemies` before the next tick. */
  | { kind: 'spawn'; enemy: Enemy }

export function updateCreatures(world: CreatureWorld, dt: number): CreatureEvent[] {
  const { level, enemies, player, playerRadius, health, globs, rng } = world
  const space = worldSpace(level)
  const events: CreatureEvent[] = []

  const hurt = (amount: number) => {
    const result = damagePlayer(health, amount)
    if (result.died || result.applied) events.push({ kind: 'hurt', died: result.died })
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
      events.push({ kind: 'death', enemy })
      // Checked here rather than at the shot, because a slug can also be killed
      // by another slug's burst, and a chain reaction is the point of them.
      const blast = burstDamage(enemy, player.x, player.z)
      if (blast > 0) hurt(blast)
      burstChain(enemy, enemies, rng)
    }

    const wasAlive = isAlive(enemy.mind)
    const wasShrivelled = shrivelled(enemy.mind)
    updateEnemy(enemy, level, player.x, player.z, dt, playerRadius)
    // Alive before its own step and brined after means the brine finished it.
    if (wasAlive && !wasShrivelled && shrivelled(enemy.mind)) {
      events.push({ kind: 'shrivel', enemy })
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
      events.push({ kind: 'call', enemy })
      call(level, enemy, enemies, player.x, player.z)
    }

    // A charge lands where it ran into you, not at the end of any wind-up.
    const habit = enemy.def.habit
    if (enemy.gored && habit?.kind === 'bull') {
      hurt(habit.damage)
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
        const glob = globs.spawn(
          enemy.x,
          enemy.z,
          def.height * level.wallHeight * 0.8,
          aimX,
          aimZ,
          space.eyeY(EYE_HEIGHT) - 0.35,
          def.projectile.speed,
          def.damage,
        )
        if (glob) {
          glob.radius = def.projectile.radius
          events.push({ kind: 'spit', enemy })
        }
      } else {
        hurt(def.damage)
        if (habit?.kind === 'wall') {
          const dx = player.x - enemy.x
          const dz = player.z - enemy.z
          const distance = Math.hypot(dx, dz) || 1
          pushPlayer(player, (dx / distance) * habit.push, (dz / distance) * habit.push)
        }
      }
    }
  }

  // After everyone has moved, so the push resolves the positions they actually
  // ended up in rather than the ones they started from.
  separateEnemies(enemies, level)

  const arrivals: Enemy[] = []
  for (const enemy of enemies) {
    const child = hatch(enemy, level, enemies, player, rng, dt)
    if (child) arrivals.push(child)
  }
  if (world.ambush) {
    const { list, keys } = world.ambush
    const known = [...enemies, ...arrivals]
    arrivals.push(...releaseAmbushes(list, level, known, player, keys, rng))
  }
  for (const enemy of arrivals) events.push({ kind: 'spawn', enemy })
  return events
}

/** Everyone near enough, by the way round, learns where the player is. */
function call(level: Level, caller: Enemy, enemies: Enemy[], x: number, z: number): void {
  const steps = pathsFor(level).toward(cellOf(level, caller.x, caller.z))
  for (const other of enemies) {
    if (other === caller || !isAlive(other.mind) || other.mind.contact) continue
    const away = steps[cellOf(level, other.x, other.z)]
    if (away < 0 || away > CALL_RANGE) continue
    tell(other, x, z)
    rouse(other.mind)
    // It was told, so it does not also growl as though it had noticed.
    other.wasUnaware = false
  }
}

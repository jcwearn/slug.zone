import { hasLineOfSight } from './engine/collision.ts'
import type { Enemy } from './enemies/enemy.ts'
import { isAlive, isUnaware } from './enemies/fsm.ts'
import type { PlayerState } from './player/controller.ts'
import type { PlayerHealth } from './player/health.ts'
import type { Level } from './world/level.ts'
import { creaturesLeft, fightCells, type Rooms } from './rooms/rooms.ts'
import { LEVELS } from './world/levels/index.ts'

/**
 * What the live playtest asks of the running game. main.ts reaches this only
 * behind `import.meta.env.DEV`, so none of it is in the production build.
 */

export interface PlaytestRequest {
  /** Position in the episode. */
  level: number
  /** Fixes where creatures stand, on every attempt. */
  seed: number | null
}

/** `?playtest&level=e1m2&seed=7`, or null without `playtest`. */
export function playtestRequest(search: string): PlaytestRequest | null {
  const query = new URLSearchParams(search)
  if (!query.has('playtest')) return null
  const id = query.get('level')
  const level = id === null ? 0 : LEVELS.findIndex((l) => l.id === id)
  if (level < 0) throw new Error(`no level ${id}`)
  const seed = query.get('seed')
  return { level, seed: seed === null ? null : Number(seed) >>> 0 }
}

export interface LiveGame {
  level: Level
  player: PlayerState
  health: PlayerHealth
  enemies: Enemy[]
  seed: number | null
  seconds: number
  weapon: string
  engaged: boolean
  /** The pause screen is up: a run is on and the mouse is free. */
  paused: boolean
  /** The music's gain at the mixer right now, or null before the synths exist. */
  musicLevel: number | null
  /** Radians of look per pixel of mouse. */
  sensitivity: number
  rooms: Rooms | null
  /** The perk choice that is up, by perk id and the one lit, or null. */
  choice: { ids: string[]; lit: number } | null
  perks: string[]
}

/** A copy of the world as it stands: changing it changes nothing in the game. */
export function playtestState(game: LiveGame) {
  const { level, player, health } = game
  return {
    level: level.id,
    seed: game.seed,
    seconds: game.seconds,
    engaged: game.engaged,
    paused: game.paused,
    musicLevel: game.musicLevel,
    sensitivity: game.sensitivity,
    player: { x: player.x, z: player.z, yaw: player.yaw, pitch: player.pitch },
    hp: health.hp,
    armour: health.armour,
    dead: health.dead,
    weapon: game.weapon,
    choice: game.choice ? { ids: [...game.choice.ids], lit: game.choice.lit } : null,
    perks: [...game.perks],
    rooms: game.rooms
      ? {
          here: game.rooms.here,
          left: creaturesLeft(game.rooms, game.enemies),
          /** Where the creatures of the locked fight stand, by cell. */
          fight: fightCells(game.rooms, game.enemies) ?? [],
          states: [...game.rooms.state],
          chests: game.level.plan!.rooms.map((r) => r.chest),
          opened: [...game.rooms.opened],
          /** What is still in each open crate, by item id. */
          held: game.rooms.held.map((items) => items.filter((p) => !p.taken).map((p) => p.def.id)),
        }
      : null,
    creatures: game.enemies.map((e) => ({
      type: e.def.id,
      height: e.def.height,
      x: e.x,
      z: e.z,
      post: { x: e.postX, z: e.postZ },
      state: e.mind.state,
      alive: isAlive(e.mind),
      hunting: isAlive(e.mind) && !e.def.rooted && !isUnaware(e.mind),
      inSight: hasLineOfSight(level, player.x, player.z, e.x, e.z),
    })),
  }
}

export type PlaytestState = ReturnType<typeof playtestState>

/**
 * `setHealth` is for the crates: a trade is offered only below full health, what it pays depends
 * on how far below, and the developer menu has no row that sets it.
 */
export function exposePlaytest(read: () => LiveGame): void {
  Object.defineProperty(window, 'slugPlaytest', {
    value: Object.freeze({
      state: () => playtestState(read()),
      setHealth: (hp: number) => {
        read().health.hp = hp
      },
    }),
  })
}

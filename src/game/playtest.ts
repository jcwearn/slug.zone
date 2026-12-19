import { hasLineOfSight } from './engine/collision.ts'
import { CALL_POSE_SECONDS, ROAR_SECONDS, type Enemy } from './enemies/enemy.ts'
import { isAlive, isUnaware } from './enemies/fsm.ts'
import { OOZE } from './enemies/render.ts'
import type { PlayerState } from './player/controller.ts'
import type { PlayerHealth } from './player/health.ts'
import type { Level } from './world/level.ts'
import type { LevelSource } from './world/types.ts'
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
  /** Each brine drum, in cells, and whether it has split. */
  drums: readonly { x: number; z: number; split: boolean }[]
  /** Puddles lying now. */
  puddles: number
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
    drums: game.drums.map(({ x, z, split }) => ({ x, z, split })),
    puddles: game.puddles,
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
      brine: e.mind.brine,
      hunting: isAlive(e.mind) && !e.def.rooted && !isUnaware(e.mind),
      inSight: hasLineOfSight(level, player.x, player.z, e.x, e.z),
    })),
  }
}

export type PlaytestState = ReturnType<typeof playtestState>

/** The poses `pose` holds a creature in, each at its tallest. */
export const HELD_POSES = ['stand', 'walk', 'windup', 'roar', 'call'] as const
export type HeldPose = (typeof HELD_POSES)[number]

/** The age at which an ooze of this rate is at the top of its stretch. */
const crest = (rate: number) => Math.PI / (2 * rate)

/**
 * Set what `poseEnemy` reads so the creature shows `pose` at the height of it. Most of these last
 * a fraction of a second in play and pass through their tallest in a frame or two, too quick to
 * photograph against anything. `enraged` is the second look of a creature with a phase, which a
 * roar always has.
 */
export function holdPose(enemy: Enemy, pose: HeldPose, enraged: boolean): void {
  const { def, mind } = enemy
  const rage = def.enrage
  mind.hp = rage && (enraged || pose === 'roar') ? def.hp * rage.below * 0.5 : def.hp
  mind.brine = 0
  mind.timer = 0
  Object.assign(enemy, {
    shoveTime: 0,
    hitAge: Infinity,
    hop: null,
    duck: null,
    fleeing: false,
    chatterTime: 0,
    scrapeTime: 0,
    callTime: 0,
    layTime: 0,
    roarTime: 0,
    strolling: false,
    doing: null,
  })
  if (pose === 'stand') {
    mind.state = 'idle'
    enemy.age = crest(OOZE.still.rate)
    return
  }
  enemy.age = crest(OOZE.moving.rate)
  mind.state = 'chase'
  // A wind-up is drawn by what is left of `timer`, which is 0 as it lands.
  if (pose === 'windup') mind.state = 'attack'
  if (pose === 'roar') enemy.roarTime = ROAR_SECONDS / 2
  if (pose === 'call') enemy.callTime = CALL_POSE_SECONDS / 2
}

/** What main.ts lends the playtest to stop the world for a picture. */
export interface Stillness {
  /** Stop or restart the world's tick. The picture goes on being drawn either way. */
  hold(on: boolean): void
  /** Pose every creature as it now stands, which a held tick no longer does. */
  redraw(): void
}

/** Where to put a creature for `pose`, in cells and radians. */
export interface PoseRequest {
  x: number
  z: number
  facing: number
  pose: HeldPose
  enraged?: boolean
}

/**
 * `setHealth` is for the crates: a trade is offered only below full health, what it pays depends
 * on how far below, and the developer menu has no row that sets it. `pose` and `place` are for a
 * picture of a creature against the level: `pose` holds the world still first, so nothing moves
 * either of them on, and `hold(false)` lets it go.
 */
export function exposePlaytest(
  read: () => LiveGame,
  still: Stillness,
  /** Scratch only: play a hand-made room with these in hand, to film one perk at a time. */
  stage?: (source: LevelSource, kit: { weapons: string[]; hold: string; perks: string[] }) => void,
  /** Scratch only: put up a choice between these. */
  offer?: (ids: string[]) => void,
): void {
  Object.defineProperty(window, 'slugPlaytest', {
    value: Object.freeze({
      state: () => playtestState(read()),
      setHealth: (hp: number) => {
        read().health.hp = hp
      },
      hold: (on: boolean) => still.hold(on),
      /** Creature `index` of `state().creatures`. */
      pose: (index: number, at: PoseRequest) => {
        still.hold(true)
        const enemy = read().enemies[index]
        Object.assign(enemy, { x: at.x, z: at.z, facing: at.facing })
        holdPose(enemy, at.pose, at.enraged ?? false)
        still.redraw()
      },
      /** The player's eye, at standing height whatever the walk had it at. */
      place: (x: number, z: number, yaw: number, pitch: number) => {
        Object.assign(read().player, { x, z, yaw, pitch, eyeOffset: 0 })
      },
      stage,
      offer,
    }),
  })
}

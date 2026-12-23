import { hasLineOfSight, PLAYER_RADIUS } from '../engine/collision.ts'
import type { Action } from '../engine/input.ts'
import { cellAt, isSolid, type Level } from '../world/level.ts'
import { EYE_HEIGHT } from '../player/controller.ts'
import { definition, hasAmmoFor, selectWeapon, weaponOf } from '../weapons/arsenal.ts'
import { WEAPONS } from '../weapons/definitions.ts'
import { targetable, type Enemy } from '../enemies/enemy.ts'
import { isAlive } from '../enemies/fsm.ts'
import { cellOf, crateCells, roomOf } from '../enemies/paths.ts'
import { crateReady, fightCells } from '../rooms/rooms.ts'
import { route } from './route.ts'
import { gapTo } from '../weapons/melee.ts'
import { inReach } from '../weapons/drums.ts'
import {
  closeIn,
  facing,
  openAhead,
  shoot,
  SPIN_LEAD,
  workCrates,
  secretLeft,
  workSecret,
  STEP,
  takeAhead,
  tradeAhead,
  type SimWorld,
  type Tick,
} from './world.ts'

/**
 * The stand-ins for a person at the keyboard. None of them draws at random:
 * a run differs from another only by the world's seed.
 */

export const PLAYERS = ['bot', 'hold', 'still', 'explore', 'sprinter', 'runaway', 'script'] as const
export type PlayerName = (typeof PLAYERS)[number]

export interface Tester {
  /** Decide, shoot and open for this tick; what to hold, or null to stop. */
  step(world: SimWorld): ReadonlySet<Action> | null
  after?(world: SimWorld, tick: Tick): void
  /** Why a script stopped short. */
  readonly problem?: string
}

/** The bot reaches for the Grinder inside this many cells, as a player would. */
export const GRINDER_REACH = 4
/** This many Grubs in sight is a swarm, which is what the Sprinkler is for. */
const SWARM_SEEN = 3
/** Nearer than this a player keeps its licks: the blast would reach it too. */
export const LICK_NEAREST = 3
/** A lick is worth throwing at a creature with company this close, cells. */
const LICK_COMPANY = 2
/** How near the bot walks to a nest before it settles for shooting it. */
const NEST_REACH = 5
/** What the bot reaches for the Ice Melter against, and from how near. */
const BRINE_FOR = new Set(['slimebloat', 'shellback'])
const MELTER_REACH = 5.5
/** Past this far a creature in the open is left alone, cells. */
const ENGAGE_RANGE = 12
/** Ticks between plans. */
const REPLAN = 90

function inSight(world: SimWorld): Enemy[] {
  const { player, level } = world
  const distance = (e: Enemy) => Math.hypot(e.x - player.x, e.z - player.z)
  return targetable(world.enemies)
    .filter((e) => distance(e) < ENGAGE_RANGE)
    .filter((e) => hasLineOfSight(level, player.x, player.z, e.x, e.z))
    .sort((a, b) => distance(a) - distance(b))
}

/** Point the player at the middle of a creature. */
function aimAt(world: SimWorld, target: Enemy): number {
  const { player, level } = world
  player.yaw = facing(player.x, player.z, target.x, target.z)
  const flat = Math.hypot(target.x - player.x, target.z - player.z) * level.cellSize
  const midY = (target.def.height * level.wallHeight) / 2
  player.pitch = Math.atan2(midY - world.space.eyeY(EYE_HEIGHT), Math.max(flat, 1e-6))
  return flat / level.cellSize
}

/**
 * Face the nearest creature in sight and fire at it. Perfect aim, which is why
 * the damage a player here takes is a floor on what a level costs.
 */
function engage(world: SimWorld): Enemy | undefined {
  const seen = inSight(world)
  const threat = seen[0]
  if (!threat) return undefined
  const { arsenal } = world
  const distance = aimAt(world, threat)
  const trick = trickFor(world, seen, threat, distance)
  // A salt lick into a group or the Matriarch from far enough off, else the
  // Sprinkler into a swarm, the Ice Melter on a bloat or a Shellback it can
  // reach, the Grinder up close, the saw on a Shellback that has come to it, the
  // Shaker otherwise, each while there is salt
  // for it.
  const swarm = seen.filter((e) => e.def.id === 'grub').length >= SWARM_SEEN
  const close = distance <= GRINDER_REACH
  const loaded = (id: string) => arsenal.owned.has(id) && hasAmmoFor(arsenal, weaponOf(arsenal, id))
  const soak = BRINE_FOR.has(threat.def.id) && distance <= MELTER_REACH
  const group = seen.some(
    (e) => e !== threat && Math.hypot(e.x - threat.x, e.z - threat.z) <= LICK_COMPANY,
  )
  const blow =
    (group || threat.def.id === 'matriarch') &&
    distance > LICK_NEAREST &&
    distance <= weaponOf(arsenal, 'saltlick').range
  // The saw goes through a shell, open or shut, so it is what a player who can
  // walk up to a Shellback reaches for. The bot cuts only one that has come
  // within a spin-up's walk of it: going out to them cost it Salt Shaker starts
  // on E1M3 once creatures kept to their own posts.
  const sawable =
    arsenal.owned.has('saltsaw') &&
    threat.def.id === 'shellback' &&
    gapTo(world.player, threat) <= SPIN_LEAD
  selectWeapon(
    arsenal,
    trick
      ? trick
      : blow && loaded('saltlick')
        ? 'saltlick'
        : swarm && loaded('sprinkler')
          ? 'sprinkler'
          : sawable
            ? 'saltsaw'
            : soak && loaded('icemelter')
              ? 'icemelter'
              : close && loaded('grinder')
                ? 'grinder'
                : 'saltshaker',
  )
  // A player does not spray at something past where the brine lands, nor lob a
  // block at their own feet.
  const weapon = definition(arsenal)
  const reaches = !weapon.droplet || distance <= weapon.range
  const safe = !weapon.lob || distance > LICK_NEAREST
  // A cutter shoots only once close, but starts the chain a step early.
  const cutting = weapon.melee ? closeIn(world, threat).cutting : true
  if (reaches && safe && cutting) shoot(world, { autoAim: true, behind: threat })
  return threat
}

/** Past this far a drum is not shot, cells: a player waits to be near enough that the brine is seen to land. */
const DRUM_RANGE = 8

/**
 * Shoot a drum that has two or more creatures within its reach, from where it can be seen. Only
 * the explore player does this; the route bot never goes looking for one.
 */
function popDrum(world: SimWorld): boolean {
  const { player, level, arsenal } = world
  if (!arsenal.owned.has('saltshaker') || !hasAmmoFor(arsenal, weaponOf(arsenal, 'saltshaker')))
    return false
  for (const drum of world.drums.items) {
    if (drum.split || inReach(level, drum, world.enemies).length < 2) continue
    const distance = Math.hypot(drum.x - player.x, drum.z - player.z)
    if (distance > DRUM_RANGE || !hasLineOfSight(level, player.x, player.z, drum.x, drum.z))
      continue
    selectWeapon(arsenal, 'saltshaker')
    player.yaw = facing(player.x, player.z, drum.x, drum.z)
    const middle = world.drums.cylinder(drum).yMax / 2
    player.pitch = Math.atan2(
      middle - world.space.eyeY(EYE_HEIGHT),
      Math.max(distance * level.cellSize, 1e-6),
    )
    // Busy with it even while the new weapon comes up, or the next plan would switch it back.
    shoot(world, { autoAim: false })
    return true
  }
  return false
}

/** What a cutter with a cord or chilli leaves alone: one that blows up, and one wider than it is long in reach. */
const NOT_TO_CUT = new Set(['slimebloat', 'matriarch', 'clutch'])
/** Health worth softening before shooting. */
const WORTH_PICKLING = 50

/**
 * The weapon a perk the player holds asks for now, or null: the plain use of each, and nothing
 * clever. Without it a scripted player carries a perk it never uses, and the bands measure that.
 */
function trickFor(world: SimWorld, seen: Enemy[], threat: Enemy, distance: number): string | null {
  const { arsenal, player } = world
  const loaded = (id: string) => arsenal.owned.has(id) && hasAmmoFor(arsenal, weaponOf(arsenal, id))
  const saw = weaponOf(arsenal, 'saltsaw').mods
  const cut = arsenal.current === 'saltsaw' && arsenal.spin > 0
  if (arsenal.owned.has('saltsaw') && !NOT_TO_CUT.has(threat.def.id)) {
    const gap = gapTo(player, threat)
    // The cord pulls only from a saw at rest: one already running and out of reach is let go.
    const pulls = arsenal.cordRest <= 0 && arsenal.spin <= 0 && gap <= saw.cord
    if (saw.cord > 0 && (pulls || (cut && gap < 1.2))) return 'saltsaw'
    if (saw.chilli > 0 && gap <= SPIN_LEAD + 0.5 && seen.length > 1) return 'saltsaw'
    if (saw.guard && threat.def.id === 'spitter' && gap <= 1.5) return 'saltsaw'
  }
  if (
    weaponOf(arsenal, 'icemelter').mods.pickle > 0 &&
    loaded('icemelter') &&
    threat.mind.brine <= 0.3 &&
    threat.mind.hp > WORTH_PICKLING &&
    distance <= weaponOf(arsenal, 'icemelter').range
  )
    return 'icemelter'
  return null
}

/**
 * Whether a cutter has its hands on a creature, and so stands where it is
 * rather than walking its path: a switch to the saw counts from the moment it
 * begins.
 */
function walkingAt(world: SimWorld, threat: Enemy | undefined): boolean {
  const { arsenal } = world
  return Boolean(threat) && Boolean(weaponOf(arsenal, arsenal.pending ?? arsenal.current).melee)
}

/**
 * Walking a planned path, and getting round whatever stands in it. The player
 * is blocked by creatures rather than pushing through them, so walking at one
 * just stops; circling answers both a cork and a shield.
 */
function walker() {
  let path: number[] = []
  let leg = 0
  const recent: { x: number; z: number }[] = []
  let circling: Action = 'left'
  let circleFor = 0
  let wedged = false

  return {
    get arrived() {
      return leg >= path.length
    },
    get goal(): number | undefined {
      return path[path.length - 1]
    },
    plan(next: number[]) {
      path = next
      leg = 1
    },
    /** Clear `held`, and circle if the last half second went nowhere. */
    unstick(world: SimWorld, held: Set<Action>) {
      held.clear()
      const { player } = world
      recent.push({ x: player.x, z: player.z })
      if (recent.length > 30) recent.shift()
      wedged =
        recent.length === 30 && Math.hypot(player.x - recent[0].x, player.z - recent[0].z) < 0.15
      if (!wedged) {
        circleFor = 0
        return
      }
      if (circleFor <= 0) {
        circling = circling === 'left' ? 'right' : 'left'
        circleFor = 60
      }
      circleFor--
      held.add(circling)
    },
    /**
     * Call this after any shot: movement is relative to yaw, so a player that
     * aimed and then walked would walk at whatever it was shooting.
     */
    steer(world: SimWorld, held: Set<Action>, fighting: boolean) {
      if (leg >= path.length) return
      const { player, level } = world
      const target = path[leg]
      const tx = (target % level.width) + 0.5
      const tz = Math.floor(target / level.width) + 0.5
      if (Math.hypot(tx - player.x, tz - player.z) < 0.35 || atCrate(level, target, player)) {
        leg++
        return
      }
      player.yaw = facing(player.x, player.z, tx, tz)
      if (wedged) return
      held.add('forward')
      // Sprint between fights, walk inside them. A player that never runs tows
      // everything it has roused; one that always runs charges into the middle
      // of rooms.
      if (!fighting) held.add('run')
    },
  }
}

/** How near a crate's edge counts as having walked to its cell, which the crate keeps a body out of. */
const AT_CRATE = 0.05

/** Whether a crate stands in cell `index` and the player is at its edge. */
function atCrate(level: Level, index: number, player: { x: number; z: number }): boolean {
  if (!crateCells(level)[index]) return false
  return level.crates.some(
    (c) =>
      cellOf(level, c.x, c.z) === index &&
      Math.hypot(c.x - player.x, c.z - player.z) < c.radius + PLAYER_RADIUS + AT_CRATE,
  )
}

const exitAt = (world: SimWorld, i: number) =>
  Boolean(cellAt(world.level, i % world.level.width, Math.floor(i / world.level.width))?.exit)

/** A cell to shoot a live nest from, if `known` allows any. */
function toNest(
  world: SimWorld,
  from: number,
  known: (nest: Enemy) => boolean = () => true,
): number[] | null {
  const { level } = world
  const nests = world.enemies.filter((e) => e.def.rooted && isAlive(e.mind) && known(e))
  if (nests.length === 0) return null
  return route(level, from, (i) =>
    nests.some((nest) => {
      const x = (i % level.width) + 0.5
      const z = Math.floor(i / level.width) + 0.5
      return (
        Math.hypot(nest.x - x, nest.z - z) <= NEST_REACH &&
        hasLineOfSight(level, x, z, nest.x, nest.z)
      )
    }),
  )
}

/** Ticks between plans while locked in with creatures, which do not hold still. */
const FIGHT_REPLAN = 20
const fighting = (world: SimWorld) => Boolean(world.rooms && world.rooms.fight >= 0)

/** Into the creatures of the fight the player is locked in, nearest first. */
function toFight(world: SimWorld, from: number): number[] | null {
  if (!world.rooms) return null
  const cells = fightCells(world.rooms, world.enemies)
  if (!cells) return null
  const at = new Set(cells)
  return route(world.level, from, (i) => at.has(i))
}

/** Out to a crate in a room the player has cleared and not yet opened. */
function toCrate(world: SimWorld, from: number): number[] | null {
  const { level, rooms } = world
  if (!rooms) return null
  const at = new Set(
    level
      .plan!.rooms.filter((r) => r.chest && crateReady(rooms, r.id) && !world.cratesDone.has(r.id))
      .map((r) => r.chest!.z * level.width + r.chest!.x),
  )
  if (at.size === 0) return null
  return route(level, from, (i) => at.has(i))
}

/** To the floor in front of a hidden wall this player knows of, once its room is cleared. */
function toSecret(world: SimWorld, from: number): number[] | null {
  if (!secretLeft(world)) return null
  const at = world.level.plan!.secret!
  const front = (at.z - at.dz) * world.level.width + at.x - at.dx
  return from === front ? [front, front] : route(world.level, from, (i) => i === front)
}

/**
 * The way to a sealed exit's doorstep, for a level whose seal opens only when
 * the rooms say so: the cells beside the seal door, on the room's side.
 */
function toDoorstep(world: SimWorld, from: number): number[] | null {
  const plan = world.level.plan
  if (!plan) return null
  const { level } = world
  const seal = plan.seal.z * level.width + plan.seal.x
  const beside = [seal - 1, seal + 1, seal - level.width, seal + level.width]
  return route(level, from, (i) => beside.includes(i) && !level.cells[i].exit)
}

/** The `runaway` player puts its head down once a creature is this near, cells. */
const RUN_FROM = 4

const creatureWithin = (world: SimWorld, cells: number): boolean =>
  targetable(world.enemies).some(
    (e) => Math.hypot(e.x - world.player.x, e.z - world.player.z) < cells,
  )

/**
 * Knows the way: to a nest while one is left, else the exit, else the nearest
 * key, fighting what gets in the way. It sprints between fights; `sprinter`
 * holds Shift all the way and `runaway` also sprints once a creature is near,
 * the two ways of playing that spend the sprint meter inside a fight.
 */
function bot(sprint: 'between' | 'always' | 'away' = 'between'): Tester {
  const walk = walker()
  const held = new Set<Action>()
  let replan = 0
  let roomWas = -1
  return {
    step(world) {
      const { level, player } = world
      if (replan <= 0 || walk.arrived) {
        const from = cellOf(level, player.x, player.z)
        const toExit = route(level, from, (i) => exitAt(world, i))
        walk.plan(
          // Locked in with creatures, they come first; then its crate.
          toFight(world, from) ??
            toCrate(world, from) ??
            toSecret(world, from) ??
            // While the way out is sealed, somewhere to shoot a nest from comes first.
            toNest(world, from) ??
            toExit ??
            toDoorstep(world, from) ??
            [],
        )
        replan = fighting(world) ? FIGHT_REPLAN : REPLAN
      }
      replan--
      // Creatures move, and a room clears or locks without a pickup to say so.
      if (world.rooms && (world.roomEvents.length > 0 || world.rooms.here !== roomWas)) replan = 0
      roomWas = world.rooms?.here ?? -1
      walk.unstick(world, held)
      const threat = engage(world)
      if (!threat && (workSecret(world) || workCrates(world))) {
        held.clear()
        return held
      }
      if (!walkingAt(world, threat)) walk.steer(world, held, Boolean(threat))
      if (sprint === 'always' || (sprint === 'away' && creatureWithin(world, RUN_FROM))) {
        held.add('run')
      }
      openAhead(world)
      return held
    },
    after(_world, tick) {
      // A pickup or the seal opening sends it to plan again.
      if (tick.picked || tick.unsealed) replan = 0
    },
  }
}

/** How far a player takes in a cell, and how often it looks. */
const LOOK_RANGE = 10
const LOOK_EVERY = 15

/**
 * Does not know the way. Walks what it has not yet seen, the room it is in
 * first, opens the crates of cleared rooms, and fights what it meets.
 */
function explore(): Tester {
  const walk = walker()
  const held = new Set<Action>()
  const seen = new Set<number>()
  const nests = new Set<Enemy>()
  let replan = 0
  let looked = 0
  /** A goal it walks to even though it has seen it. */
  let errand = false

  function look(world: SimWorld): void {
    const { level, player } = world
    // Only the square round the circle it looks over, in the same order.
    const z0 = Math.max(0, Math.floor(player.z - LOOK_RANGE - 1))
    const z1 = Math.min(level.height - 1, Math.ceil(player.z + LOOK_RANGE + 1))
    const x0 = Math.max(0, Math.floor(player.x - LOOK_RANGE - 1))
    const x1 = Math.min(level.width - 1, Math.ceil(player.x + LOOK_RANGE + 1))
    for (let z = z0; z <= z1; z++) {
      for (let x = x0; x <= x1; x++) {
        const i = z * level.width + x
        if (seen.has(i)) continue
        const away = Math.hypot(x + 0.5 - player.x, z + 0.5 - player.z)
        if (away > LOOK_RANGE) continue
        // A ray at the middle of a solid cell stops in it, so it is never seen while solid.
        if (away > 0 && !level.cells[i].hall && isSolid(level, x, z)) continue
        if (hasLineOfSight(level, player.x, player.z, x + 0.5, z + 0.5)) seen.add(i)
      }
    }
    for (const enemy of inSight(world)) if (enemy.def.rooted) nests.add(enemy)
  }

  function choose(world: SimWorld): number[] | null {
    const { level, player } = world
    const from = cellOf(level, player.x, player.z)
    const to = (goal: (i: number) => boolean) => route(level, from, goal)
    const fight = toFight(world, from)
    if (fight) {
      errand = true
      return fight
    }
    const loot = toCrate(world, from)
    if (loot) {
      errand = true
      return loot
    }
    const hidden = toSecret(world, from)
    if (hidden) {
      errand = true
      return hidden
    }
    errand = false
    const room = roomOf(level, from)
    // A player who clears every room leaves the last one, where the way out is, for after the rest.
    const plan = level.plan
    const lastRoom = new Set(plan ? plan.rooms[plan.exit].cells : [])
    const fresh =
      to((i) => room.has(i) && !seen.has(i) && !lastRoom.has(i)) ??
      to((i) => !seen.has(i) && !lastRoom.has(i)) ??
      to((i) => !seen.has(i))
    if (fresh) return fresh
    errand = true
    const last =
      toNest(world, from, (nest) => nests.has(nest)) ??
      to((i) => exitAt(world, i)) ??
      toDoorstep(world, from)
    // The way out is not passable until the seal has finished rising, and a locked room whose
    // second wave is still bubbling in its drains has no one to fight yet.
    const waiting =
      world.doors.some((d) => d.phase === 'opening') ||
      Boolean(world.rooms?.state.some((state) => state === 'locked'))
    return last ?? (waiting ? [] : null)
  }

  return {
    step(world) {
      if (looked <= 0) {
        look(world)
        looked = LOOK_EVERY
      }
      looked--
      const stale = !errand && walk.goal !== undefined && seen.has(walk.goal)
      if (replan <= 0 || walk.arrived || stale) {
        const path = choose(world)
        if (!path) {
          // Nowhere left to walk, but something it can shoot from here -- a Spitter backed into the
          // doorway of the sealed exit is out of any route's reach -- is not the end of the run.
          if (!engage(world)) return null
          held.clear()
          return held
        }
        walk.plan(path)
        replan = fighting(world) ? FIGHT_REPLAN : REPLAN
      }
      replan--
      if (world.rooms && world.roomEvents.length > 0) replan = 0
      walk.unstick(world, held)
      const threat = popDrum(world) ? inSight(world)[0] : engage(world)
      if (!threat && (workSecret(world) || workCrates(world))) {
        held.clear()
        return held
      }
      if (!walkingAt(world, threat)) walk.steer(world, held, Boolean(threat))
      openAhead(world)
      return held
    },
    after(_world, tick) {
      if (tick.picked || tick.unsealed) replan = 0
    },
  }
}

/** Stands where it spawned and shoots what it sees. */
function hold(): Tester {
  const held = new Set<Action>()
  return {
    step(world) {
      engage(world)
      return held
    },
  }
}

function still(): Tester {
  const held = new Set<Action>()
  return { step: () => held }
}

/** One line of a script. Exactly one of the verbs. */
export type ScriptStep =
  | { walk: [number, number]; fight?: boolean }
  | { face: [number, number] }
  /** Degrees, positive to the right. */
  | { turn: number }
  /** Seconds. */
  | { wait: number }
  /** Seconds of trigger, along the facing or at whatever is nearest in sight. */
  | { fire: number; at?: 'nearest' }
  | { weapon: string }
  | { use: true }
  /** Take everything in the open crate ahead, as a tap of E does. */
  | { take: true }
  /** Give up what is in the open crate ahead for health, as a hold of E does. */
  | { trade: true }

const VERBS = ['walk', 'face', 'turn', 'wait', 'fire', 'weapon', 'use', 'take', 'trade']
/** A walk or a switch still unfinished after this long is given up, seconds. */
const STEP_LIMIT = 60

export function parseScript(json: unknown): ScriptStep[] {
  if (!Array.isArray(json)) throw new Error('a script is a JSON list of steps')
  return json.map((step: unknown, i) => {
    const verbs = VERBS.filter((v) => typeof step === 'object' && step !== null && v in step)
    if (verbs.length !== 1) {
      throw new Error(`step ${i + 1} needs exactly one of ${VERBS.join(', ')}`)
    }
    return step as ScriptStep
  })
}

function script(steps: ScriptStep[]): Tester {
  const walk = walker()
  const held = new Set<Action>()
  let at = 0
  let spent = 0
  let planned = false
  let problem: string | undefined

  const next = () => {
    at++
    spent = 0
    planned = false
    held.clear()
  }

  return {
    get problem() {
      return problem
    },
    step(world) {
      const step = steps[at]
      if (!step || problem) return null
      const { level, player, arsenal } = world
      const fail = (why: string) => {
        problem = `step ${at + 1} (${JSON.stringify(step)}): ${why}`
        return null
      }
      spent += STEP
      held.clear()

      if ('walk' in step) {
        const goal = cellOf(level, step.walk[0], step.walk[1])
        const from = cellOf(level, player.x, player.z)
        if (!planned) {
          const path = from === goal ? [] : route(level, from, (i) => i === goal)
          if (!path) return fail('no way there')
          walk.plan(path)
          planned = true
        }
        if (walk.arrived) {
          next()
          return held
        }
        if (spent > STEP_LIMIT) return fail('did not get there')
        walk.unstick(world, held)
        const threat = step.fight ? engage(world) : undefined
        if (!walkingAt(world, threat)) walk.steer(world, held, Boolean(threat))
        openAhead(world)
      } else if ('face' in step) {
        player.yaw = facing(player.x, player.z, step.face[0], step.face[1])
        player.pitch = 0
        next()
      } else if ('turn' in step) {
        player.yaw -= (step.turn * Math.PI) / 180
        next()
      } else if ('wait' in step) {
        if (spent >= step.wait) next()
      } else if ('fire' in step) {
        const target = step.at === 'nearest' ? inSight(world)[0] : undefined
        if (target) aimAt(world, target)
        // A cutter walks up to what it was told to fire at, and holds the
        // trigger only once the chain can reach it.
        const closed = target && definition(arsenal).melee ? closeIn(world, target, held) : null
        if (step.at !== 'nearest' || (target && closed?.cutting !== false)) {
          shoot(world, { autoAim: true })
        }
        if (spent >= step.fire) next()
      } else if ('weapon' in step) {
        const weapon = WEAPONS[step.weapon]
        if (!weapon || !arsenal.owned.has(step.weapon)) return fail('not carried')
        if (arsenal.current === step.weapon && arsenal.phase === 'ready') next()
        else if (spent > STEP_LIMIT) return fail('could not switch')
        else selectWeapon(arsenal, step.weapon)
      } else if ('take' in step) {
        if (!takeAhead(world)) return fail('no open crate ahead holding anything to take')
        next()
      } else if ('trade' in step) {
        if (!tradeAhead(world)) return fail('no open crate ahead to give up, or health is full')
        next()
      } else {
        openAhead(world)
        next()
      }
      return held
    },
  }
}

export function createTester(name: PlayerName, steps: ScriptStep[] = []): Tester {
  if (name === 'bot') return bot()
  if (name === 'sprinter') return bot('always')
  if (name === 'runaway') return bot('away')
  if (name === 'explore') return explore()
  if (name === 'hold') return hold()
  if (name === 'still') return still()
  return script(steps)
}

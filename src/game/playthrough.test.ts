import { appendFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { PLAYER_RADIUS, hasLineOfSight, type Disc } from './engine/collision.ts'
import { mulberry32 } from './engine/math.ts'
import type { Action } from './engine/input.ts'
import { cellAt, parseLevel, type Level } from './world/level.ts'
import { LEVELS } from './world/levels/index.ts'
import { REBUILT } from './world/rebuilt.ts'
import { buildDoors, tickDoors, tryOpen, unseal, useTarget } from './world/doors.ts'
import { rollEntities } from './world/roll.ts'
import { worldSpace } from './world/space.ts'
import { createPlayer, EYE_HEIGHT, updatePlayer } from './player/controller.ts'
import { createHealth, damagePlayer, tickHealth } from './player/health.ts'
import { collect, createPickups, pickupsTouching, type Pickup } from './pickups/pickups.ts'
import {
  createArsenal,
  damageAtRange,
  type Arsenal,
  fire,
  hasAmmoFor,
  selectWeapon,
  tickArsenal,
} from './weapons/arsenal.ts'
import { WEAPONS } from './weapons/definitions.ts'
import { ENEMIES } from './enemies/definitions.ts'
import { aimDirection } from './player/aim.ts'
import {
  armourScale,
  brineEnemy,
  burstChain,
  burstDamage,
  countsAsKill,
  enemyCylinder,
  hitEnemy,
  makeNoise,
  spawnEnemy,
  targetable,
  type Enemy,
} from './enemies/enemy.ts'
import { updateCreatures } from './enemies/creatures.ts'
import { activeDef, isAlive } from './enemies/fsm.ts'
import { nestsLeft, sealHolds } from './enemies/objective.ts'
import { createAmbushes } from './enemies/spawner.ts'
import { nearestHit, verticalAutoAim } from './enemies/hitscan.ts'
import { Globs } from './enemies/projectiles.ts'
import { Droplets } from './weapons/droplets.ts'
import { landBlocks } from './weapons/blast.ts'
import { atExit, createSession, tickRun } from './session.ts'

/**
 * Play each level to the exit, headlessly, through the real systems.
 *
 * Every other level check in this repo reasons about the GRID: flood fills,
 * adjacency, whether a cell is solid. This one moves a body through the level
 * with the real swept collision, opens the real doors, and lets the real
 * creatures hit back. The two are not the same question. A flood fill says the
 * exit is reachable; it cannot say a doorway is wide enough for a body with a
 * radius, that a corridor is not permanently corked by something standing in
 * it, or that a key can actually be walked to and picked up.
 *
 * It is also the only difficulty measurement available. Nothing in this game
 * has been played in a browser since G5, so "is this level survivable" has
 * been a matter of opinion. A bot with perfect aim and no nerves is not a
 * player, and the damage it takes is a floor rather than an estimate -- but a
 * floor that moves when a level is retuned is worth more than nothing.
 *
 * No rendering, so no canvas: geometry and textures are never built.
 *
 * The creatures' tick is `updateCreatures`, the one main.ts calls. What this
 * does NOT cover: the order of everything around it -- shots before creatures,
 * creatures before globs -- is written out here a second time, so reordering
 * main.ts will not fail anything.
 */

const STEP = 1 / 60
/** Give up rather than hang if the bot cannot finish. */
const TIME_LIMIT = 600
/** The bot reaches for the Grinder inside this many cells, as a player would. */
const GRINDER_REACH = 4
/** This many Grubs in sight is a swarm, which is what the Sprinkler is for. */
const SWARM_SEEN = 3
/** Salt the bot arrives with when it carries a weapon in. */
const CARRIED_COARSE = 20
const CARRIED_FINE = 40
const CARRIED_BRINE = 100
const CARRIED_LICKS = 2
/** Nearer than this the bot keeps its licks: the blast would reach it too. */
const LICK_NEAREST = 3
/** A lick is worth throwing at a creature with company this close, cells. */
const LICK_COMPANY = 2
/** How near the bot walks to a nest before it settles for shooting it. */
const NEST_REACH = 5
/** What the bot reaches for the Ice Melter against, and from how near. */
const BRINE_FOR = new Set(['slimebloat', 'shellback'])
const MELTER_REACH = 5.5

/** Yaw that points from (fromX,fromZ) at (toX,toZ), player convention. */
const facing = (fromX: number, fromZ: number, toX: number, toZ: number) =>
  Math.atan2(-(toX - fromX), -(toZ - fromZ))

/** How far past a plated body's edge the bots put a block, cells. */
const BEHIND_GAP = 0.3
/** How far round from its facing they put it, which is past any plating arc. */
const BEHIND_ANGLE = 2

/**
 * Point the player where they would throw a block at `target`: at its body, or
 * for a plated one on the floor beside and behind it, so the blast gets past
 * the plating.
 */
function aimLick(
  player: { x: number; z: number; yaw: number; pitch: number },
  target: Enemy,
  level: Level,
): void {
  if (!activeDef(target.mind, target.def).armour) return
  const out = target.def.radius + BEHIND_GAP
  // `facing` uses the player's yaw convention: forward is (-sin, -cos).
  const bearing = target.facing + BEHIND_ANGLE
  const x = target.x - Math.sin(bearing) * out
  const z = target.z - Math.cos(bearing) * out
  player.yaw = facing(player.x, player.z, x, z)
  const flat = Math.hypot(x - player.x, z - player.z) * level.cellSize
  player.pitch = Math.atan2(-worldSpace(level).eyeY(EYE_HEIGHT), Math.max(flat, 1e-6))
}

/** Can a body walk into this cell, given the keys it holds? */
function passable(level: Level, index: number, keys: ReadonlySet<string>): boolean {
  const x = index % level.width
  const z = Math.floor(index / level.width)
  const cell = cellAt(level, x, z)
  if (!cell) return false
  if (cell.floor ?? cell.exit) return true
  // The seal answers to the objective rather than to anything held.
  if (cell.door?.seal) return Boolean(cell.open)
  if (cell.door) return cell.door.key === null || keys.has(cell.door.key)
  return false
}

/** Shortest cell path to the nearest cell satisfying `isGoal`, or null. */
function route(
  level: Level,
  from: number,
  isGoal: (index: number) => boolean,
  keys: ReadonlySet<string>,
): number[] | null {
  const previous = new Map<number, number>([[from, -1]])
  const queue = [from]
  for (let head = 0; head < queue.length; head++) {
    const index = queue[head]
    if (isGoal(index) && index !== from) {
      const path: number[] = []
      for (let at = index; at !== -1; at = previous.get(at)!) path.push(at)
      return path.reverse()
    }
    const x = index % level.width
    const z = Math.floor(index / level.width)
    for (const [dx, dz] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]) {
      const nx = x + dx
      const nz = z + dz
      if (nx < 0 || nz < 0 || nx >= level.width || nz >= level.height) continue
      const next = nz * level.width + nx
      if (previous.has(next) || !passable(level, next, keys)) continue
      previous.set(next, index)
      queue.push(next)
    }
  }
  return null
}

/** The seed every one-run figure comes from. */
const BOT_SEED = 7
/**
 * The runs a Salt Shaker start is judged over. A run turns on when the bot
 * happens to pick something up and plan again, so one seed says more about that
 * than about whether the level can be beaten.
 */
const PISTOL_SEEDS = [BOT_SEED, 1, 2, 3, 4, 5, 6, 8]

interface Report {
  finished: boolean
  seconds: number
  kills: number
  killsTotal: number
  /** Health and armour lost over the run. */
  damageTaken: number
  died: boolean
}

/**
 * The bot arrives holding what a player who finished the level before would:
 * the Grinder from the second level on, the Sprinkler from the third, since
 * the second is where it is found, the Ice Melter from the fourth, since it
 * lies on the third, and the Salt Lick on the fifth. `saltOnly` instead leaves every weapon
 * on the floor, which is the pistol start a player gets after dying: a level
 * has to be beatable that way.
 */
function play(source: (typeof LEVELS)[number], { saltOnly = false, seed = BOT_SEED } = {}): Report {
  const level = parseLevel(source)
  const space = worldSpace(level)
  const s = level.cellSize
  const rng = mulberry32(seed)

  const player = createPlayer(level)
  const health = createHealth()
  const arsenal = createArsenal()
  const keys = new Set<string>()
  const doors = buildDoors(level)
  const pickups: Pickup[] = createPickups(level)
  const globs = new Globs()

  const live: Enemy[] = rollEntities(level, seed)
    .filter((e) => e.type !== 'pickup')
    .map((e) => spawnEnemy(e.type, e.x, e.z))
  const ambushes = createAmbushes(level)
  const session = createSession(
    level,
    live.filter(countsAsKill).length + level.ambushes.flatMap((a) => a.creatures).length,
    pickups.length,
    nestsLeft(live),
  )
  if (saltOnly) {
    for (const item of pickups) item.taken = item.def.effect.kind === 'weapon'
  } else {
    const at = LEVELS.indexOf(source)
    if (at >= 1) {
      arsenal.owned.add('grinder')
      arsenal.ammo.coarse = CARRIED_COARSE
    }
    if (at >= 2) {
      arsenal.owned.add('sprinkler')
      arsenal.ammo.fine = CARRIED_FINE
    }
    if (at >= 3) {
      arsenal.owned.add('icemelter')
      arsenal.ammo.brine = CARRIED_BRINE
    }
    if (at >= 4) {
      arsenal.owned.add('saltlick')
      arsenal.ammo.licks = CARRIED_LICKS
    }
  }
  const droplets = new Droplets()
  const blocks = new Droplets()

  const held = new Set<Action>()
  const input = {
    isDown: (a: Action) => held.has(a),
    consumeLook: () => ({ yaw: 0, pitch: 0 }),
  }

  const cellOf = (x: number, z: number) => Math.floor(z) * level.width + Math.floor(x)
  const keyItems = new Map(
    pickups.map((p, i) => [i, /^(red|blue|yellow)key$/.exec(p.def.id)?.[1] ?? null]),
  )

  let damageTaken = 0
  let path: number[] = []
  let leg = 0
  let t = 0
  let replan = 0
  /** Recent positions, to notice being wedged against something. */
  const recent: { x: number; z: number }[] = []
  let circling: Action = 'left'
  let circleFor = 0

  while (t < TIME_LIMIT && !health.dead) {
    // --- decide where to go ---
    if (replan <= 0 || leg >= path.length) {
      const from = cellOf(player.x, player.z)
      // The exit if it can be reached with what is held; otherwise the nearest
      // key that can be, which is the same fixed point `reachableFromStart`
      // runs -- only walked rather than flooded.
      const toExit = route(
        level,
        from,
        (i) => Boolean(cellAt(level, i % level.width, Math.floor(i / level.width))?.exit),
        keys,
      )
      // While the way out is sealed, somewhere to shoot a nest from comes first.
      const nests = live.filter((e) => e.def.rooted && isAlive(e.mind))
      const toNest =
        nests.length === 0
          ? null
          : route(
              level,
              from,
              (i) =>
                nests.some((nest) => {
                  const x = (i % level.width) + 0.5
                  const z = Math.floor(i / level.width) + 0.5
                  return (
                    Math.hypot(nest.x - x, nest.z - z) <= NEST_REACH &&
                    hasLineOfSight(level, x, z, nest.x, nest.z)
                  )
                }),
              keys,
            )
      const wanted =
        toNest ??
        toExit ??
        route(
          level,
          from,
          (i) => pickups.some((p, idx) => !p.taken && keyItems.get(idx) && cellOf(p.x, p.z) === i),
          keys,
        )
      path = wanted ?? []
      leg = 1
      replan = 90
    }
    replan--

    held.delete('forward')
    held.delete('run')

    // --- shoot whatever is in the way ---
    const alive = targetable(live)
    const inSight = alive
      .filter((e) => hasLineOfSight(level, player.x, player.z, e.x, e.z))
      .filter((e) => Math.hypot(e.x - player.x, e.z - player.z) < 12)
      .sort(
        (a, b) =>
          Math.hypot(a.x - player.x, a.z - player.z) - Math.hypot(b.x - player.x, b.z - player.z),
      )
    const threat = inSight[0]

    // Wedged? The player is BLOCKED by creatures rather than pushing through
    // them, so walking at one just stops. Standing there is how the bot lost a
    // level to a single Shellback: it stood at arm's length plinking at an
    // armoured front for nine seconds while everything else in the room ate
    // it. Circling is the answer to both a cork and a shield, and it is the
    // answer a player would reach for immediately -- a bot that cannot do it
    // measures its own blind spot rather than the level.
    recent.push({ x: player.x, z: player.z })
    if (recent.length > 30) recent.shift()
    const wedged =
      recent.length === 30 && Math.hypot(player.x - recent[0].x, player.z - recent[0].z) < 0.15

    held.delete('left')
    held.delete('right')
    if (wedged) {
      if (circleFor <= 0) {
        circling = circling === 'left' ? 'right' : 'left'
        circleFor = 60
      }
      circleFor--
      held.add(circling)
      held.delete('forward')
    } else {
      circleFor = 0
    }

    if (threat) {
      // Face it and fire. Perfect aim, which is why the damage this bot takes
      // is a floor on what a level costs rather than an estimate of it.
      //
      // The PITCH matters as much as the yaw. A Grub tops out at 1.4 world
      // units against an eye at 2.2, and close up the angle down to it falls
      // outside the 0.25 rad autoaim cone -- so a bot that only ever aimed
      // level could not hit the most common creature in the game at the range
      // it attacks from. It landed no shots at all until this was here.
      player.yaw = facing(player.x, player.z, threat.x, threat.z)
      const flat = Math.hypot(threat.x - player.x, threat.z - player.z) * s
      const midY = (threat.def.height * level.wallHeight) / 2
      player.pitch = Math.atan2(midY - space.eyeY(EYE_HEIGHT), Math.max(flat, 1e-6))
      // A salt lick into a group or the Matriarch from far enough off, else
      // the Sprinkler into a swarm, the Ice Melter on a bloat or a Shellback it
      // can reach, the Grinder up close, the Shaker otherwise, each while there
      // is salt for it. Refused while it is already up or a switch is in flight.
      const swarm = inSight.filter((e) => e.def.id === 'grub').length >= SWARM_SEEN
      const close = flat / s <= GRINDER_REACH
      const loaded = (id: string) => arsenal.owned.has(id) && hasAmmoFor(arsenal, WEAPONS[id])
      const soak = BRINE_FOR.has(threat.def.id) && flat / s <= MELTER_REACH
      const group = inSight.some(
        (e) => e !== threat && Math.hypot(e.x - threat.x, e.z - threat.z) <= LICK_COMPANY,
      )
      const blow =
        (group || threat.def.id === 'matriarch') &&
        flat / s > LICK_NEAREST &&
        flat / s <= WEAPONS.saltlick.range
      selectWeapon(
        arsenal,
        blow && loaded('saltlick')
          ? 'saltlick'
          : swarm && loaded('sprinkler')
            ? 'sprinkler'
            : soak && loaded('icemelter')
              ? 'icemelter'
              : close && loaded('grinder')
                ? 'grinder'
                : 'saltshaker',
      )
      // A player does not spray at something past where the brine lands.
      const reaches =
        !WEAPONS[arsenal.current].droplet || flat / s <= WEAPONS[arsenal.current].range
      // Nor lob a block at their own feet.
      const safe = !WEAPONS[arsenal.current].lob || flat / s > LICK_NEAREST
      const result = reaches && safe ? fire(arsenal, rng) : { fired: false as const }
      if (result.fired) makeNoise(live, level, player.x, player.z, result.def!.noise)
      if (result.fired && result.def!.lob) {
        aimLick(player, threat, level)
        const targets = alive.map((enemy) => ({
          target: enemy,
          cylinder: enemyCylinder(enemy, s, level.wallHeight),
        }))
        const shooter = { ...player, eyeY: space.eyeY(EYE_HEIGHT) }
        blocks.lob(result.def!, shooter, level, targets, 0.25)
      } else if (result.fired && result.def!.droplet) {
        const targets = alive.map((enemy) => ({
          target: enemy,
          cylinder: enemyCylinder(enemy, s, level.wallHeight),
        }))
        const shooter = { ...player, eyeY: space.eyeY(EYE_HEIGHT) }
        for (const offset of result.angles!) {
          droplets.launch(result.def!, shooter, offset, s, targets, 0.25)
        }
      } else if (result.fired) {
        const targets = alive.map((enemy) => ({
          target: enemy,
          cylinder: enemyCylinder(enemy, s, level.wallHeight),
        }))
        const eyeY = space.eyeY(EYE_HEIGHT)
        const totals = new Map<Enemy, { damage: number; shield: number }>()
        for (const offset of result.angles!) {
          const raw = aimDirection(player.yaw + offset, player.pitch)
          const dir = verticalAutoAim(
            player.x * s,
            eyeY,
            player.z * s,
            raw.x,
            raw.y,
            raw.z,
            targets,
            result.def!.range * s,
            0.25,
          )
          const hit = nearestHit(
            player.x * s,
            eyeY,
            player.z * s,
            dir.x,
            dir.y,
            dir.z,
            targets,
            result.def!.range * s,
          )
          if (!hit) continue
          const shield = armourScale(hit.target, player.x, player.z)
          const dealt = damageAtRange(result.def!, hit.distance / s) * shield
          const seen = totals.get(hit.target)
          if (seen) seen.damage += dealt
          else totals.set(hit.target, { damage: dealt, shield })
        }
        for (const [enemy, total] of totals) {
          hitEnemy(enemy, total.damage, result.def!.knockback, player.x, player.z, rng)
        }
      }
    }

    // --- steer along the path ---
    //
    // AFTER the shot, deliberately. Movement is relative to yaw, so a bot that
    // aimed and then walked would walk at whatever it was shooting -- closing
    // to melee with Shellbacks and standing inside Slimebloats, which is how
    // it lost this level three times over. Aiming is a thing you do for the
    // instant of the shot; where you are going is a separate question, and a
    // player answers both at once by snapping the mouse and letting go.
    if (leg < path.length) {
      const target = path[leg]
      const tx = (target % level.width) + 0.5
      const tz = Math.floor(target / level.width) + 0.5
      if (Math.hypot(tx - player.x, tz - player.z) < 0.35) leg++
      else {
        player.yaw = facing(player.x, player.z, tx, tz)
        if (!wedged) {
          held.add('forward')
          // Sprint between fights, walk inside them -- which is what a person
          // does, and both halves matter. A bot that never ran could not shed
          // anything it had roused, because a walk is 2.6 and a Grub is 2.4:
          // it towed a train around E1M4's ring and arrived at the last fight
          // with eight creatures on it. A bot that always ran charged into the
          // middle of rooms and was surrounded before it had killed anything.
          if (!threat) held.add('run')
        }
      }
    }

    // --- open whatever is shut ---
    const ahead = useTarget(level, player.x, player.z, player.yaw)
    if (ahead) tryOpen(doors, ahead.x, ahead.z, keys)

    // --- the world moves ---
    tickDoors(doors, level, STEP)
    const blockers: Disc[] = targetable(live).map((e) => ({ x: e.x, z: e.z, radius: e.def.radius }))
    updatePlayer(player, level, input, STEP, blockers)

    for (const item of pickupsTouching(pickups, player.x, player.z, PLAYER_RADIUS)) {
      if (collect(item.def, { health, arsenal, keys }).taken) {
        item.taken = true
        session.items++
        // A key changes what is reachable, so the plan is now stale.
        replan = 0
      }
    }

    for (const outcome of droplets.step(
      level,
      STEP,
      targetable(live).map((enemy) => ({
        target: enemy,
        cylinder: enemyCylinder(enemy, s, level.wallHeight),
      })),
    )) {
      if (outcome.kind !== 'hit') continue
      brineEnemy(
        outcome.target,
        outcome.damage * armourScale(outcome.target, player.x, player.z),
        player.x,
        player.z,
      )
    }

    const before = health.hp + health.armour
    const thrower = { x: player.x, z: player.z, radius: PLAYER_RADIUS }
    for (const { self } of landBlocks(blocks, WEAPONS.saltlick, level, STEP, live, thrower, rng)) {
      damagePlayer(health, self)
    }
    const events = updateCreatures(
      {
        level,
        enemies: live,
        player,
        playerRadius: PLAYER_RADIUS,
        health,
        globs,
        rng,
        ambush: { list: ambushes, keys },
      },
      STEP,
    )
    for (const event of events) {
      if (event.kind === 'spawn') live.push(event.enemy)
      if (event.kind === 'death' && countsAsKill(event.enemy)) session.kills++
    }
    if (!sealHolds(level, live, ambushes) && unseal(doors)) replan = 0

    for (const outcome of globs.step(
      level,
      STEP,
      player.x,
      player.z,
      PLAYER_RADIUS,
      level.wallHeight,
      space.floorY,
      space.eyeY(EYE_HEIGHT) + 0.25,
    )) {
      if (outcome.kind === 'hit') damagePlayer(health, outcome.damage)
    }
    damageTaken += Math.max(0, before - (health.hp + health.armour))

    tickArsenal(arsenal, STEP)
    tickHealth(health, STEP)
    tickRun(session, STEP)
    t += STEP

    if (atExit(level, player.x, player.z)) {
      return {
        finished: true,
        seconds: t,
        kills: session.kills,
        killsTotal: session.killsTotal,
        damageTaken,
        died: false,
      }
    }
  }

  return {
    finished: false,
    seconds: t,
    kills: session.kills,
    killsTotal: session.killsTotal,
    damageTaken,
    died: health.dead,
  }
}

/** Grid units between neighbours in a pack. */
const PACK_SPACING = 1.2

/**
 * Which weapon to hold against the nearest creature, from those carried. The
 * matrix asks for one weapon, falling back on the Salt Shaker once it is dry.
 */
type Pick = (arsenal: Arsenal, distance: number) => string

/**
 * A duel in an empty room: one player, one weapon, and one creature or a pack
 * of the same one.
 *
 * The playthrough cannot answer this. A bot heading for the exit will walk
 * past anything that is not in the doorway, so E1M5 finishing proves only that
 * the level can be finished -- not that the thing standing in the middle of it
 * can be killed, or that killing it is a fight rather than an afternoon. Nor
 * can it say which weapon a creature is best answered with.
 *
 * The player strafes around the target while shooting, which is what the
 * armour asks for and roughly what a person does, and walks back in if pushed
 * farther out than they started.
 */
function duel(
  weapon: string,
  creature: string,
  start: number,
  {
    seed = 4,
    hp = 100,
    count = 1,
    carried = ['saltshaker'],
    pick = (arsenal) => (hasAmmoFor(arsenal, WEAPONS[weapon]) ? weapon : 'saltshaker'),
    behind = false,
  }: {
    seed?: number
    hp?: number
    count?: number
    carried?: string[]
    pick?: Pick
    /** Land blocks behind plating instead of throwing them at the creature. */
    behind?: boolean
  } = {},
) {
  const arena = parseLevel({
    ...LEVELS[0],
    grid: Array.from({ length: 19 }, (_, z) =>
      z === 0 || z === 18 ? '#'.repeat(19) : '#' + '.'.repeat(17) + '#',
    ),
    entities: [{ type: 'player', x: 9.5, z: 15.5 }],
    ambushes: [],
  })
  const space = worldSpace(arena)
  const s = arena.cellSize
  const rng = mulberry32(seed)

  const player = createPlayer(arena)
  const health = createHealth()
  health.hp = hp
  const arsenal = createArsenal()
  for (const id of [weapon, ...carried]) {
    arsenal.owned.add(id)
    const pool = WEAPONS[id].ammo
    if (pool) arsenal.ammo[pool] = arsenal.ammoMax[pool]
  }
  arsenal.current = weapon

  const foes = Array.from({ length: count }, (_, i) =>
    spawnEnemy(creature, 9.5 + (i - (count - 1) / 2) * PACK_SPACING, 15.5 - start),
  )
  // Looking at the player, so armour is what it is in a fight rather than a
  // back that happens to be turned.
  for (const foe of foes) foe.facing = facing(foe.x, foe.z, player.x, player.z)
  const globs = new Globs()
  const droplets = new Droplets()
  const blocks = new Droplets()
  const held = new Set<Action>()
  const input = { isDown: (a: Action) => held.has(a), consumeLook: () => ({ yaw: 0, pitch: 0 }) }

  let t = 0
  let sawSecondPhase = false
  let damageTaken = 0
  const hurt = (amount: number) => {
    const before = health.hp + health.armour
    damagePlayer(health, amount)
    damageTaken += before - (health.hp + health.armour)
  }
  const distanceTo = (foe: Enemy) => Math.hypot(foe.x - player.x, foe.z - player.z)
  const burst = (foe: Enemy) => {
    if (!foe.mind.justDied) return
    hurt(burstDamage(foe, player.x, player.z))
    burstChain(foe, foes, rng)
  }

  while (t < 180 && !health.dead && targetable(foes).length > 0) {
    const alive = targetable(foes)
    if (alive.some((foe) => activeDef(foe.mind, foe.def) !== foe.def)) sawSecondPhase = true
    const nearest = alive.reduce((a, b) => (distanceTo(a) <= distanceTo(b) ? a : b))

    // Face the nearest, and circle. The direction flips on a slow beat so it
    // works its way all the way round rather than oscillating over the same arc.
    player.yaw = facing(player.x, player.z, nearest.x, nearest.z)
    player.pitch = Math.atan2(
      (nearest.def.height * arena.wallHeight) / 2 - space.eyeY(EYE_HEIGHT),
      Math.max(distanceTo(nearest) * s, 1e-6),
    )
    held.clear()
    held.add(Math.floor(t / 3) % 2 === 0 ? 'left' : 'right')
    if (distanceTo(nearest) > start) held.add('forward')

    selectWeapon(arsenal, pick(arsenal, distanceTo(nearest)))
    const def = WEAPONS[arsenal.current]
    // A player does not spray at something past where the brine lands.
    const reaches = !def.droplet || distanceTo(nearest) <= def.range
    const shot = reaches ? fire(arsenal, rng) : { fired: false as const }
    if (shot.fired) makeNoise(foes, arena, player.x, player.z, shot.def!.noise)
    if (shot.fired && def.lob) {
      if (behind) aimLick(player, nearest, arena)
      const targets = alive.map((foe) => ({
        target: foe,
        cylinder: enemyCylinder(foe, s, arena.wallHeight),
      }))
      const shooter = { ...player, eyeY: space.eyeY(EYE_HEIGHT) }
      blocks.lob(def, shooter, arena, targets, 0.25)
    } else if (shot.fired && def.droplet) {
      const targets = alive.map((foe) => ({
        target: foe,
        cylinder: enemyCylinder(foe, s, arena.wallHeight),
      }))
      const shooter = { ...player, eyeY: space.eyeY(EYE_HEIGHT) }
      for (const offset of shot.angles!) {
        droplets.launch(def, shooter, offset, s, targets, 0.25)
      }
    } else if (shot.fired) {
      const targets = alive.map((foe) => ({
        target: foe,
        cylinder: enemyCylinder(foe, s, arena.wallHeight),
      }))
      const eyeY = space.eyeY(EYE_HEIGHT)
      const totals = new Map<Enemy, number>()
      for (const offset of shot.angles!) {
        const raw = aimDirection(player.yaw + offset, player.pitch)
        const hit = nearestHit(
          player.x * s,
          eyeY,
          player.z * s,
          raw.x,
          raw.y,
          raw.z,
          targets,
          shot.def!.range * s,
        )
        if (!hit) continue
        const dealt =
          damageAtRange(shot.def!, hit.distance / s) * armourScale(hit.target, player.x, player.z)
        totals.set(hit.target, (totals.get(hit.target) ?? 0) + dealt)
      }
      for (const [foe, total] of totals) {
        hitEnemy(foe, total, shot.def!.knockback, player.x, player.z, rng)
      }
    }

    const blockers = targetable(foes).map((e) => ({ x: e.x, z: e.z, radius: e.def.radius }))
    updatePlayer(player, arena, input, STEP, blockers)

    for (const outcome of droplets.step(
      arena,
      STEP,
      targetable(foes).map((foe) => ({
        target: foe,
        cylinder: enemyCylinder(foe, s, arena.wallHeight),
      })),
    )) {
      if (outcome.kind !== 'hit') continue
      brineEnemy(
        outcome.target,
        outcome.damage * armourScale(outcome.target, player.x, player.z),
        player.x,
        player.z,
      )
    }

    const thrower = { x: player.x, z: player.z, radius: PLAYER_RADIUS }
    for (const { self } of landBlocks(blocks, WEAPONS.saltlick, arena, STEP, foes, thrower, rng)) {
      hurt(self)
    }

    // The tick damages the player itself, so its share is measured around it.
    const before = health.hp + health.armour
    const events = updateCreatures(
      { level: arena, enemies: foes, player, playerRadius: PLAYER_RADIUS, health, globs, rng },
      STEP,
    )
    // A brood joins the fight, which is not over until it is dead too.
    for (const event of events) if (event.kind === 'spawn') foes.push(event.enemy)
    damageTaken += before - (health.hp + health.armour)
    for (const outcome of globs.step(
      arena,
      STEP,
      player.x,
      player.z,
      PLAYER_RADIUS,
      arena.wallHeight,
      space.floorY,
      space.eyeY(EYE_HEIGHT) + 0.25,
    )) {
      if (outcome.kind === 'hit') hurt(outcome.damage)
    }

    tickArsenal(arsenal, STEP)
    tickHealth(health, STEP)
    t += STEP
  }
  // The burst lands on the tick after the kill, which the loop never reaches.
  for (const foe of foes) burst(foe)

  return {
    seconds: t,
    killed: targetable(foes).length === 0,
    survived: !health.dead,
    sawSecondPhase,
    damageTaken,
    /** Creatures that joined the fight after it began. */
    arrived: foes.length - count,
  }
}

/** Up in its face, and across a long hall. */
const STARTS = [3, 12]
/** How many Grubs make the swarm the matrix fights. */
const SWARM = 6
const SEEDS = 16

/**
 * What a creature, or a pack of them, costs to kill with a weapon from a given
 * start: seconds plus health lost, averaged over seeds. Lower is the better answer. The player is
 * given health to spare so that a losing matchup still has a number.
 */
function score(weapon: string, creature: string, start: number, count = 1): number {
  let total = 0
  for (let seed = 1; seed <= SEEDS; seed++) {
    const fight = duel(weapon, creature, start, { seed, hp: 10_000, count })
    total += fight.killed ? fight.seconds + fight.damageTaken : Infinity
  }
  return total / SEEDS
}

describe('the weapons against the roster', () => {
  // The intent: every weapon has a job of its own, and none replaces another.
  // Range is part of a job, so a fight is a creature AND a distance: the
  // Grinder's is up close and the Salt Shaker's is far off. Grubs come in
  // numbers, so a swarm of them is a fight of its own.
  const arsenal = Object.keys(WEAPONS)
  const fights = [
    ...Object.keys(ENEMIES).map((creature) => ({ creature, count: 1, label: creature })),
    { creature: 'grub', count: SWARM, label: 'grub swarm' },
  ].flatMap(({ creature, count, label }) =>
    STARTS.map((start) => ({ creature, count, start, name: `${label} at ${start}` })),
  )
  const scores = new Map(
    arsenal.map(
      (w) =>
        [w, new Map(fights.map((f) => [f.name, score(w, f.creature, f.start, f.count)]))] as const,
    ),
  )
  const of = (weapon: string, fight: string) => scores.get(weapon)!.get(fight)!

  if (process.env.DUEL_OUT) {
    appendFileSync(
      process.env.DUEL_OUT,
      fights
        .map(({ name }) => `${name}: ${arsenal.map((w) => `${w}=${of(w, name).toFixed(1)}`)}`)
        .join('\n') + '\n',
    )
  }

  it.each(arsenal)('%s is the best answer to at least one creature', (weapon) => {
    const wins = fights.filter(({ name }) =>
      arsenal.every((other) => other === weapon || of(weapon, name) < of(other, name)),
    )
    expect(wins).not.toEqual([])
  })

  it.each(arsenal)('%s does not beat another weapon against every creature', (weapon) => {
    for (const other of arsenal.filter((w) => w !== weapon)) {
      expect(
        fights.every(({ name }) => of(weapon, name) < of(other, name)),
        `${weapon} beats ${other} everywhere`,
      ).toBe(false)
    }
  })
})

describe('the Sprinkler against a swarm of Grubs', () => {
  // The approved gunplay plan: the Sprinkler is the best answer to the Grub,
  // by pinning a swarm. A lone Grub dies to one Grinder blast before anything
  // can spin up, so the swarm is where that is true. A hall's width away, and
  // closer than that.
  it.each([3, 6])('is the best answer from %i cells', (start) => {
    const sprinkler = score('sprinkler', 'grub', start, SWARM)
    expect(sprinkler).toBeLessThan(score('saltshaker', 'grub', start, SWARM))
    expect(sprinkler).toBeLessThan(score('grinder', 'grub', start, SWARM))
  })
})

// The approved gunplay plan: the Ice Melter is the best answer to the
// Slimebloat, by taking away its burst, and to the Shellback from range, by going
// through its plating. A lone bloat still out of burst reach dies sooner to the
// Grinder, so the bloat fights here start inside the burst radius.
describe('the Ice Melter against what it is for', () => {
  const rivals = Object.keys(WEAPONS).filter((w) => w !== 'icemelter')

  it.each([1.5, 2])('is the best answer to a Slimebloat %f cells off', (start) => {
    const melter = score('icemelter', 'slimebloat', start)
    for (const rival of rivals) {
      expect(melter, rival).toBeLessThan(score(rival, 'slimebloat', start))
    }
  })

  // Not from 3 cells: the Shellback opens between shuts so that it can bite, and
  // turns back to the brine, so there the Sprinkler and Salt Shaker are quicker.
  it.each([6, 12])('is the best answer to a Shellback %i cells off', (start) => {
    const melter = score('icemelter', 'shellback', start)
    // From past the brine's reach the melter waits for the Shellback to walk
    // in, and a salt block that catches its flank on the way gets there first.
    const outranged = start > WEAPONS.icemelter.range
    for (const rival of rivals.filter((w) => !(outranged && w === 'saltlick'))) {
      expect(melter, rival).toBeLessThan(score(rival, 'shellback', start))
    }
  })
})

describe('the Matriarch', () => {
  const fight = duel('saltshaker', 'matriarch', 9)
  // The approved brood plan times her fight with the arsenal E1M5 offers, a
  // block from far off and the Grinder up close. Her brood is part of it.
  const armed = duel('saltshaker', 'matriarch', 9, {
    carried: Object.keys(WEAPONS),
    pick: (arsenal, distance) =>
      distance > LICK_NEAREST &&
      distance <= WEAPONS.saltlick.range &&
      hasAmmoFor(arsenal, WEAPONS.saltlick)
        ? 'saltlick'
        : distance <= GRINDER_REACH && hasAmmoFor(arsenal, WEAPONS.grinder)
          ? 'grinder'
          : 'saltshaker',
  })

  it('can be killed by a player who circles and shoots', () => {
    expect(fight.killed, `still standing after ${fight.seconds.toFixed(0)}s`).toBe(true)
  })

  it('is a fight rather than an afternoon', () => {
    // Long enough to be an event, short enough to stay one. A boss that takes
    // three minutes of holding the trigger is a health bar, not an encounter.
    expect(armed.killed).toBe(true)
    expect(armed.sawSecondPhase).toBe(true)
    expect(armed.arrived, 'her brood never joined the fight').toBeGreaterThan(0)
    expect(armed.seconds).toBeGreaterThan(8)
    expect(armed.seconds).toBeLessThan(75)
  })

  it('reaches its second phase before it dies', () => {
    // Otherwise the phase is decoration: the whole design is that the answer
    // which got you to forty percent stops working there.
    expect(fight.sawSecondPhase).toBe(true)
  })

  it('costs the player something', () => {
    expect(fight.damageTaken).toBeGreaterThan(0)
  })
})

// The approved gunplay plan: the Salt Lick is the best answer to the Matriarch,
// by landing behind her plating, and her fight still takes 8 to 75 seconds.
// Three blocks cannot kill her, so the question is what to open with before the
// Grinder, the best weapon to fight her with alone, finishes the job.
describe('the Salt Lick against the Matriarch', () => {
  const carried = Object.keys(WEAPONS)
  const openingWith =
    (opener: string): Pick =>
    (arsenal, distance) =>
      distance <= WEAPONS[opener].range && hasAmmoFor(arsenal, WEAPONS[opener]) ? opener : 'grinder'
  const fightOpenedWith = (
    opener: string,
    start: number,
    options: { seed?: number; hp?: number },
  ) =>
    duel('grinder', 'matriarch', start, {
      ...options,
      carried,
      behind: true,
      pick: openingWith(opener),
    })
  const cost = (opener: string, start: number) => {
    let total = 0
    for (let seed = 1; seed <= SEEDS; seed++) {
      const fight = fightOpenedWith(opener, start, { seed, hp: 10_000 })
      total += fight.killed ? fight.seconds + fight.damageTaken : Infinity
    }
    return total / SEEDS
  }

  // Fought while the file loads: her brood makes these duels too long to fit a
  // single test's time limit on a busy machine.
  const openings = [3, 6, 12].map(
    (start) => [start, new Map(carried.map((w) => [w, cost(w, start)]))] as const,
  )

  it.each(openings)('is the best opening from %i cells', (_start, costs) => {
    for (const rival of carried.filter((w) => w !== 'saltlick')) {
      expect(costs.get('saltlick'), rival).toBeLessThan(costs.get(rival)!)
    }
  })

  it.each([3, 9, 12])('leaves a fight of 8 to 75 seconds from %i cells', (start) => {
    for (let seed = 1; seed <= SEEDS; seed++) {
      const fight = fightOpenedWith('saltlick', start, { seed, hp: 10_000 })
      expect(fight.killed, `seed ${seed}`).toBe(true)
      expect(fight.seconds, `seed ${seed}`).toBeGreaterThan(8)
      expect(fight.seconds, `seed ${seed}`).toBeLessThan(75)
      expect(fight.sawSecondPhase, `seed ${seed}`).toBe(true)
    }
  })
})

describe('a headless playthrough', () => {
  const played = LEVELS.map((source) => [source.id, play(source)] as const)
  const shakerOnly = LEVELS.map(
    (source) =>
      [source.id, PISTOL_SEEDS.map((seed) => play(source, { saltOnly: true, seed }))] as const,
  )

  // Set PLAY_OUT to a path to dump what the bot did. This is the instrument a
  // level gets tuned against -- E1M3 was moved three times on the strength of
  // it -- and it is quiet unless asked, so it costs a normal run nothing.
  if (process.env.PLAY_OUT) {
    appendFileSync(
      process.env.PLAY_OUT,
      [...played, ...shakerOnly.map(([id, runs]) => [`${id}/shaker-only`, runs[0]] as const)]
        .map(
          ([id, r]) =>
            `${id}: finished=${r.finished} died=${r.died} t=${r.seconds.toFixed(1)}s kills=${r.kills}/${r.killsTotal} damage=${r.damageTaken.toFixed(0)}`,
        )
        .join('\n') + '\n',
    )
  }

  it.each(played)('%s can be walked from the spawn to the exit', (_id, report) => {
    // Not a flood fill. A body with a radius, moving under the real swept
    // collision, through doors it has to find the keys for.
    expect(report.finished, `bot stalled after ${report.seconds.toFixed(0)}s`).toBe(true)
  })

  it.each(shakerOnly)('%s can be finished alive with the Salt Shaker alone', (_id, runs) => {
    // Dying restarts a level with nothing but the Shaker, so a level that
    // needs more than that is unwinnable for anyone who died on it.
    expect(
      runs.some((run) => run.finished && !run.died),
      'no run got out alive',
    ).toBe(true)
  })

  it.each(played)('%s does not trap the player behind its own creatures', (_id, report) => {
    // The player is BLOCKED by creatures rather than pushing through them, so
    // something standing in a one-cell corridor is a cork. The bot shoots what
    // it can see, so reaching the exit at all is the proof.
    expect(report.died).toBe(false)
  })

  it.each(played)('%s lets its creatures actually be killed', (_id, report) => {
    // This is the regression test for a bug the bot found on its first run.
    // `step` clears `justDied` at the top of every tick, and the loop read it
    // AFTER stepping -- while the player's shots land earlier in the same tick.
    // Every creature the player shot therefore died unobserved: the kill
    // counter never left zero, the intermission always read KILLS 0%, and no
    // Slimebloat ever burst. Nothing had been played since G5, so nothing had
    // noticed.
    expect(report.kills, 'nothing died, or nothing noticed').toBeGreaterThan(0)
  })

  it.each(played)('%s costs a bot with perfect aim something to cross', (_id, report) => {
    // The floor under "is this level a fight". A bot that never turns, never
    // panics and never misses should still not walk it untouched -- if it can,
    // no human is going to find it dangerous either.
    expect(report.damageTaken, 'a bot crossed this level without being hit').toBeGreaterThan(0)
  })

  it('gets harder as the episode goes on', () => {
    // The only difficulty measurement there is, and a weak one -- it is the
    // cost to a bot rather than to a person. It is held anyway because the
    // direction is not in question even if the numbers are: a level later in
    // the episode that costs LESS than an earlier one is either mis-ordered or
    // under-populated, and both are worth being told about.
    //
    // Compared against the first level rather than pairwise, so reordering two
    // levels of similar weight does not fail it for no reason.
    const first = played[0][1].damageTaken
    const last = played[played.length - 1][1].damageTaken
    expect(last, 'the episode does not escalate').toBeGreaterThan(first)
  })
})

const ROLLS = Array.from({ length: 16 }, (_, i) => i + 1)
const SALT_STARTS = Array.from({ length: 40 }, (_, i) => i + 1)

// Approved level rules: a player carrying weapons in finishes every roll, and
// dying leaves a rebuilt level no harder to beat from the Shaker than it was.
describe.each(REBUILT)('$source.id, rebuilt', ({ source, saltFailures }) => {
  const failed = (seeds: number[], saltOnly: boolean) =>
    seeds
      .map((seed) => ({ seed, ...play(source, { saltOnly, seed }) }))
      .filter((run) => !run.finished || run.died)
      .map((run) => run.seed)

  // Played while the file loads, like the runs above: fifty-odd whole levels do
  // not fit a single test's time limit on a busy machine.
  const rolls = failed(ROLLS, false)
  const seeds = failed(SALT_STARTS, true)

  it('is finished on every roll', () => {
    expect(rolls, 'seeds the bot did not get out of').toEqual([])
  })

  it('fails a Salt Shaker start no more often than it used to', () => {
    expect(seeds.length, `failed seeds ${seeds.join(' ')}`).toBeLessThanOrEqual(saltFailures)
  })
})

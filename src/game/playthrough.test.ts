import { appendFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { mulberry32 } from './engine/math.ts'
import type { Action } from './engine/input.ts'
import { parseLevel } from './world/level.ts'
import { LEVELS } from './world/levels/index.ts'
import { generateLevelOne } from './rooms/generate.ts'
import type { LevelSource } from './world/types.ts'
import { EYE_HEIGHT } from './player/controller.ts'
import { damagePlayer } from './player/health.ts'
import { type Arsenal, hasAmmoFor, selectWeapon, weaponOf } from './weapons/arsenal.ts'
import { PERKS } from './weapons/perks.ts'
import { WEAPONS } from './weapons/definitions.ts'
import { ENEMIES } from './enemies/definitions.ts'
import { burstChain, burstDamage, spawnEnemy, targetable, type Enemy } from './enemies/enemy.ts'
import { activeDef } from './enemies/fsm.ts'
import { createTester, GRINDER_REACH, LICK_NEAREST } from './sim/players.ts'
import { arm, play as playOut, TIME_LIMIT } from './sim/run.ts'
import { advance, buildSim, closeIn, createSim, facing, shoot } from './sim/world.ts'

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
 * It is also a difficulty measurement. A bot with perfect aim and no nerves is
 * not a player, and the damage it takes is a floor rather than an estimate --
 * but a floor that moves when a level is retuned is worth more than nothing.
 *
 * The bot is `sim/players.ts` and the world it plays in `sim/world.ts`, which
 * the playtest harness drives too.
 */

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

/** `saltOnly` is the pistol start a player gets after dying. */
function play(source: LevelSource, { saltOnly = false, seed = BOT_SEED } = {}): Report {
  const world = createSim(parseLevel(source), seed)
  arm(world, saltOnly)
  const end = playOut(world, createTester('bot'), TIME_LIMIT)
  return {
    finished: end === 'exit',
    seconds: world.t,
    kills: world.session.kills,
    killsTotal: world.session.killsTotal,
    damageTaken: world.damageTaken,
    died: end === 'died',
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
    pick = (arsenal) => (hasAmmoFor(arsenal, weaponOf(arsenal, weapon)) ? weapon : 'saltshaker'),
    behind = false,
    perks = [],
  }: {
    seed?: number
    hp?: number
    count?: number
    carried?: string[]
    pick?: Pick
    /** Land blocks behind plating instead of throwing them at the creature. */
    behind?: boolean
    /** Perks held for the whole fight. */
    perks?: string[]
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
  const s = arena.cellSize
  const rng = mulberry32(seed)

  const foes = Array.from({ length: count }, (_, i) =>
    spawnEnemy(creature, 9.5 + (i - (count - 1) / 2) * PACK_SPACING, 15.5 - start),
  )
  const world = buildSim(arena, rng, foes)
  const { player, health, arsenal, space } = world
  health.hp = hp
  for (const id of [weapon, ...carried]) {
    arsenal.owned.add(id)
    const pool = WEAPONS[id].ammo
    if (pool) arsenal.ammo[pool] = arsenal.ammoMax[pool]
  }
  for (const id of perks) arsenal.perks.add(id)
  arsenal.current = weapon
  // Looking at the player, so armour is what it is in a fight rather than a
  // back that happens to be turned.
  // And with the fight already on: from 12 cells one still at its post would
  // never notice, and a duel is about the weapon.
  for (const foe of foes) {
    foe.facing = facing(foe.x, foe.z, player.x, player.z)
    foe.mind.state = 'alert'
    foe.mind.timer = foe.def.reactionTime + 1 / 60
    foe.mind.noticed = true
  }

  const held = new Set<Action>()
  let sawSecondPhase = false
  const distanceTo = (foe: Enemy) => Math.hypot(foe.x - player.x, foe.z - player.z)
  const burst = (foe: Enemy) => {
    if (!foe.mind.justDied) return
    const before = health.hp + health.armour
    damagePlayer(health, burstDamage(foe, player.x, player.z))
    world.damageTaken += before - (health.hp + health.armour)
    burstChain(foe, foes, rng)
  }

  while (world.t < 180 && !health.dead && targetable(foes).length > 0) {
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
    held.add(Math.floor(world.t / 3) % 2 === 0 ? 'left' : 'right')
    selectWeapon(arsenal, pick(arsenal, distanceTo(nearest)))
    const def = weaponOf(arsenal, arsenal.current)
    // A cutter walks up to its target and holds the trigger once the chain can
    // reach; everything else walks back in if pushed past where it started.
    const cutting = def.melee ? closeIn(world, nearest, held).cutting : null
    if (!def.melee && distanceTo(nearest) > start) held.add('forward')
    // A player does not spray at something past where the brine lands.
    if (cutting ?? (!def.droplet || distanceTo(nearest) <= def.range)) {
      shoot(world, { autoAim: false, behind: behind ? nearest : undefined })
    }
    // A brood joins the fight, which is not over until it is dead too.
    advance(world, held)
  }
  // The burst lands on the tick after the kill, which the loop never reaches.
  for (const foe of foes) burst(foe)

  return {
    seconds: world.t,
    killed: targetable(foes).length === 0,
    survived: !health.dead,
    sawSecondPhase,
    damageTaken: world.damageTaken,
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
function score(
  weapon: string,
  creature: string,
  start: number,
  count = 1,
  perks: string[] = [],
): number {
  let total = 0
  for (let seed = 1; seed <= SEEDS; seed++) {
    const fight = duel(weapon, creature, start, { seed, hp: 10_000, count, perks })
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

// The approved roguelike plan: with any one perk on, every weapon still wins
// somewhere and none wins everywhere. The perked weapon is fought again with
// the perk and the rest keep their plain scores, which is what a player holding
// one perk meets, so a perk that lifts its weapon over a rival's only job is
// caught here as the rival having no job left.
describe('the weapons with a perk on', () => {
  const arsenal = Object.keys(WEAPONS)
  const fights = [
    ...Object.keys(ENEMIES).map((creature) => ({ creature, count: 1, label: creature })),
    { creature: 'grub', count: SWARM, label: 'grub swarm' },
  ]
    .flatMap(({ creature, count, label }) =>
      STARTS.map((start) => ({ creature, count, start, name: `${label} at ${start}` })),
    )
    // The two fights the plan names as the Sprinkler's and the Ice Melter's
    // own, which a close-range perk elsewhere could otherwise take from them.
    .concat([
      { creature: 'grub', count: SWARM, start: 6, name: 'grub swarm at 6' },
      { creature: 'slimebloat', count: 1, start: 2, name: 'slimebloat at 2' },
    ])
  const plain = new Map(
    arsenal.map(
      (w) =>
        [
          w,
          new Map(fights.map((f) => [f.name, score(w, f.creature, f.start, f.count)] as const)),
        ] as const,
    ),
  )
  const withPerk = PERKS.map((perk) => {
    const scores = new Map(plain)
    scores.set(
      perk.weapon,
      new Map(
        fights.map(
          (f) => [f.name, score(perk.weapon, f.creature, f.start, f.count, [perk.id])] as const,
        ),
      ),
    )
    return [perk.id, scores] as const
  })

  if (process.env.DUEL_OUT) {
    appendFileSync(
      process.env.DUEL_OUT,
      withPerk
        .map(([id, scores]) =>
          fights
            .map(
              ({ name }) =>
                `${id} ${name}: ${arsenal.map((w) => `${w}=${scores.get(w)!.get(name)!.toFixed(1)}`)}`,
            )
            .join('\n'),
        )
        .join('\n') + '\n',
    )
  }

  it.each(withPerk)('%s leaves every weapon the best answer to something', (_id, scores) => {
    for (const weapon of arsenal) {
      const wins = fights.filter(({ name }) =>
        arsenal.every(
          (other) =>
            other === weapon || scores.get(weapon)!.get(name)! < scores.get(other)!.get(name)!,
        ),
      )
      expect(wins, `${weapon} wins nothing`).not.toEqual([])
    }
  })

  it.each(withPerk)('%s leaves no weapon beating another against everything', (_id, scores) => {
    for (const weapon of arsenal) {
      for (const other of arsenal.filter((w) => w !== weapon)) {
        expect(
          fights.every(
            ({ name }) => scores.get(weapon)!.get(name)! < scores.get(other)!.get(name)!,
          ),
          `${weapon} beats ${other} everywhere`,
        ).toBe(false)
      }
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
    // The salt saw is left out, as the approved roguelike plan says: it cuts
    // through a shell, open or shut, and kills a Shellback in about a third of
    // the time, so the melter is compared with the other guns only.
    for (const rival of rivals.filter((w) => w !== 'saltsaw' && !(outranged && w === 'saltlick'))) {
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
  // Level one in play is generated from the run's seed; the hand-built first
  // level is no longer played, so a floor stands in for it.
  const floors: { id: string; source: LevelSource }[] = [
    { id: 'e1m1 generated', source: generateLevelOne(BOT_SEED).source },
    ...LEVELS.slice(1).map((source) => ({ id: source.id, source })),
  ]
  const played = floors.map(({ id, source }) => [id, play(source)] as const)
  const shakerOnly = floors.map(
    ({ id, source }) =>
      [id, PISTOL_SEEDS.map((seed) => play(source, { saltOnly: true, seed }))] as const,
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
/** Pistol starts in forty the route bot failed on the generated level one when it was first measured. */
const SALT_FAILURES = 0

// A player carrying weapons in finishes every generated floor, and dying
// leaves the first level no harder to beat from the Shaker than it was.
describe('the generated level one', () => {
  const failed = (seeds: number[], saltOnly: boolean) =>
    seeds
      .map((seed) => ({ seed, ...play(generateLevelOne(seed).source, { saltOnly, seed }) }))
      .filter((run) => !run.finished || run.died)
      .map((run) => run.seed)

  // Played while the file loads, like the runs above: fifty-odd whole levels do
  // not fit a single test's time limit on a busy machine.
  const rolls = failed(ROLLS, false)
  const seeds = failed(SALT_STARTS, true)

  it('is finished on every roll', () => {
    expect(rolls, 'seeds the bot did not get out of').toEqual([])
  })

  it('fails no more Salt Shaker starts than it did when measured', () => {
    expect(seeds.length, `failed seeds ${seeds.join(' ')}`).toBeLessThanOrEqual(SALT_FAILURES)
  })
})

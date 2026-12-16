import { describe, expect, it } from 'vitest'
import { mulberry32 } from '../engine/math.ts'
import { parseLevel } from '../world/level.ts'
import e1m1 from '../world/levels/e1m1.ts'
import { ignite, isAlive } from '../enemies/fsm.ts'
import { ENEMIES, NESTS } from '../enemies/definitions.ts'
import { spawnEnemy, type Enemy } from '../enemies/enemy.ts'
import { advance, buildSim, shoot, STEP, type SimWorld } from '../sim/world.ts'
import { EYE_HEIGHT } from '../player/controller.ts'
import { carryInto } from '../campaign.ts'
import { createHealth } from '../player/health.ts'
import {
  createArsenal,
  damageAtRange,
  definition,
  fire,
  givePerk,
  tickArsenal,
  weaponOf,
  type Arsenal,
} from './arsenal.ts'
import { WEAPONS } from './definitions.ts'
import { available, heldPerks, offer, OFFERED, PERKS, weaponFor } from './perks.ts'
import type { Action } from '../engine/input.ts'

/**
 * The approved roguelike plan's eighteen weapon perks (the salt saw's third one
 * is Chilli oil, and its first Long bar). A perk is a partial change to a
 * weapon's definition, so each test below puts one perk on a weapon and
 * watches the weapon, in the sim the scripted players play through, do
 * something it could not do without it.
 */

const NONE = new Set<Action>()
const noPerks = new Set<string>()

/** A 21x21 open hall, the player at (10.5, 16.5) facing -z, with `rows` of its own cut in. */
function hallOf(edit: (rows: string[]) => string[] = (rows) => rows) {
  const open = Array.from({ length: 21 }, (_, z) =>
    z === 0 || z === 20 ? '#'.repeat(21) : `#${'.'.repeat(19)}#`,
  )
  return parseLevel({
    ...e1m1,
    ambushes: [],
    grid: edit(open),
    entities: [{ type: 'player', x: 10.5, z: 16.5 }],
  })
}

/** A world holding every weapon with full ammo, `weapon` in hand and `perks` on. */
function armed(weapon: string, perks: string[], enemies: Enemy[], level = hallOf()): SimWorld {
  const world = buildSim(level, mulberry32(5), enemies)
  for (const id of Object.keys(WEAPONS)) world.arsenal.owned.add(id)
  for (const kind of Object.keys(world.arsenal.ammo) as (keyof Arsenal['ammo'])[]) {
    world.arsenal.ammo[kind] = world.arsenal.ammoMax[kind]
  }
  for (const id of perks) if (!givePerk(world.arsenal, id)) throw new Error(`refused ${id}`)
  world.arsenal.current = weapon
  world.arsenal.lastGun = weapon === 'saltsaw' ? 'saltshaker' : weapon
  world.player.x = 10.5
  world.player.z = 16.5
  world.player.yaw = 0
  world.player.pitch = 0
  return world
}

const run = (world: SimWorld, seconds: number) => {
  for (let i = 0; i < Math.round(seconds / STEP); i++) advance(world, NONE)
}

/** A creature that does not move or fight: an egg clutch, which only stands and takes it. */
const dummy = (x: number, z: number) => spawnEnemy('clutch', x, z)

/** How many shots hold the trigger down for `seconds` gets. */
function shotsIn(perks: string[], weapon: string, seconds: number): number {
  const arsenal = createArsenal()
  arsenal.owned.add(weapon)
  arsenal.ammo = { ...arsenal.ammoMax }
  for (const id of perks) givePerk(arsenal, id)
  arsenal.current = weapon
  const rng = mulberry32(2)
  let shots = 0
  for (let i = 0; i < Math.round(seconds / STEP); i++) {
    if (fire(arsenal, rng).fired) shots++
    tickArsenal(arsenal, STEP)
  }
  return shots
}

describe('the perk list', () => {
  it('has the plan’s eighteen, three to each gun and the saw', () => {
    expect(PERKS.map((p) => p.id).sort()).toEqual(
      [
        'threehole',
        'looselid',
        'bounce',
        'rocksalt',
        'oiledcrank',
        'wallslam',
        'finenozzle',
        'topup',
        'fanspray',
        'longhose',
        'puddles',
        'rot',
        'wideblock',
        'crumble',
        'saltjump',
        'longbar',
        'spill',
        'chilli',
      ].sort(),
    )
    for (const weapon of [
      'saltshaker',
      'grinder',
      'sprinkler',
      'icemelter',
      'saltlick',
      'saltsaw',
    ]) {
      expect(
        PERKS.filter((p) => p.weapon === weapon),
        weapon,
      ).toHaveLength(3)
    }
  })

  it('gives a weapon’s perks marks that differ, so the bar can tell them apart', () => {
    for (const weapon of Object.keys(WEAPONS)) {
      const marks = PERKS.filter((p) => p.weapon === weapon).map((p) => p.mark)
      expect(new Set(marks).size, weapon).toBe(marks.length)
    }
  })

  it('offers nothing for a weapon not held and nothing already taken', () => {
    const owned = new Set(['saltshaker', 'saltsaw'])
    const ids = available(owned, noPerks).map((p) => p.id)
    expect(ids).not.toContain('rocksalt')
    expect(ids).toContain('bounce')
    expect(available(owned, new Set(['bounce'])).map((p) => p.id)).not.toContain('bounce')
  })

  it('never offers Three-hole lid beside Loose lid, either way round', () => {
    const owned = new Set(['saltshaker'])
    expect(available(owned, new Set(['threehole'])).map((p) => p.id)).not.toContain('looselid')
    expect(available(owned, new Set(['looselid'])).map((p) => p.id)).not.toContain('threehole')
  })

  it('offers three different perks, or fewer when fewer are left', () => {
    const owned = new Set(Object.keys(WEAPONS))
    const three = offer(owned, noPerks, mulberry32(1))
    expect(three).toHaveLength(OFFERED)
    expect(new Set(three.map((p) => p.id)).size).toBe(OFFERED)
    const nearlyAll = new Set(
      PERKS.map((p) => p.id).filter((id) => id !== 'chilli' && id !== 'looselid'),
    )
    expect(offer(owned, nearlyAll, mulberry32(1)).map((p) => p.id)).toEqual(['chilli'])
    expect(offer(owned, new Set(PERKS.map((p) => p.id)), mulberry32(1))).toEqual([])
  })

  it('refuses a perk that is not on offer', () => {
    const arsenal = createArsenal()
    expect(givePerk(arsenal, 'rocksalt'), 'grinder not held').toBe(false)
    expect(givePerk(arsenal, 'nonsense')).toBe(false)
    expect(givePerk(arsenal, 'threehole')).toBe(true)
    expect(givePerk(arsenal, 'threehole'), 'twice').toBe(false)
    expect(givePerk(arsenal, 'looselid'), 'excluded').toBe(false)
    expect([...arsenal.perks]).toEqual(['threehole'])
  })

  it('lists the held perks in the order of the guns', () => {
    expect(heldPerks(new Set(['chilli', 'rocksalt', 'bounce'])).map((p) => p.id)).toEqual([
      'bounce',
      'rocksalt',
      'chilli',
    ])
  })
})

describe('weaponFor: the one reader of a weapon', () => {
  it('is the weapon itself with no perk of its own, whatever else is held', () => {
    expect(weaponFor(noPerks, 'grinder')).toBe(WEAPONS.grinder)
    expect(weaponFor(new Set(['bounce']), 'grinder')).toBe(WEAPONS.grinder)
  })

  it('lays a perk over the weapon and leaves the weapon alone', () => {
    const perked = weaponFor(new Set(['rocksalt']), 'grinder')
    expect(perked.pellets).toBe(1)
    expect(perked.damage).toBeGreaterThan(WEAPONS.grinder.damage)
    expect(WEAPONS.grinder.pellets).toBeGreaterThan(1)
    expect(perked.name).toBe(WEAPONS.grinder.name)
  })

  it('is the same object each time for the same perks, and merges a perk that changes a part', () => {
    const a = weaponFor(new Set(['longhose']), 'icemelter')
    expect(weaponFor(new Set(['longhose']), 'icemelter')).toBe(a)
    expect(a.droplet!.speed).toBe(42)
    expect(a.droplet!.gravity).toBe(5)
    expect(weaponOf(createArsenal(), 'saltshaker')).toBe(WEAPONS.saltshaker)
  })
})

describe('perks last until death', () => {
  it('carry from one level to the next', () => {
    const arsenal = createArsenal()
    arsenal.owned.add('grinder')
    givePerk(arsenal, 'rocksalt')
    carryInto(createHealth(), arsenal, new Set())
    expect(arsenal.perks.has('rocksalt')).toBe(true)
    expect(definition({ ...arsenal, current: 'grinder' }).pellets).toBe(1)
  })

  it('are gone from a fresh arsenal, which is what a new run starts with', () => {
    expect(createArsenal().perks.size).toBe(0)
  })
})

describe('Salt Shaker perks', () => {
  it('Three-hole lid: one pull fires three grains but slower between pulls', () => {
    const arsenal = createArsenal()
    givePerk(arsenal, 'threehole')
    const shot = fire(arsenal, mulberry32(1))
    expect(shot.angles).toHaveLength(3)
    expect(arsenal.cooldown).toBeGreaterThan(WEAPONS.saltshaker.cooldown)
  })

  it('Loose lid: holding the trigger keeps firing, quicker than the plain gun ever could', () => {
    const plain = shotsIn([], 'saltshaker', 3)
    const loose = shotsIn(['looselid'], 'saltshaker', 3)
    expect(loose).toBeGreaterThanOrEqual(14)
    expect(loose).toBeGreaterThan(plain * 1.5)
  })

  it('Bouncing grain: a grain that misses and meets a wall comes off it and hits a creature', () => {
    // From (3.5, 10.5) at 45 degrees the grain meets the west wall at (1, 8) and
    // comes off it toward (4, 5), where the creature stands.
    const bounced = (perks: string[]) => {
      const target = dummy(4, 5)
      const world = armed('saltshaker', perks, [target])
      world.player.x = 3.5
      world.player.z = 10.5
      world.player.yaw = Math.PI / 4
      const reach = (2.5 + 3) * Math.SQRT2 * world.level.cellSize
      world.player.pitch = -Math.atan2(world.space.eyeY(EYE_HEIGHT) - 0.8, reach)
      const before = target.mind.hp
      for (let i = 0; i < 20; i++) {
        shoot(world, { autoAim: false })
        run(world, 0.5)
      }
      return before - target.mind.hp
    }
    expect(bounced([]), 'a plain grain stops at the wall').toBe(0)
    expect(bounced(['bounce'])).toBeGreaterThan(0)
  })
})

describe('Salt Grinder perks', () => {
  it('Rock salt: one slug in place of the spread, hitting harder at long range', () => {
    const arsenal = createArsenal()
    arsenal.owned.add('grinder')
    arsenal.ammo.coarse = 20
    arsenal.current = 'grinder'
    givePerk(arsenal, 'rocksalt')
    expect(fire(arsenal, mulberry32(1)).angles).toHaveLength(1)
    // A pellet of the plain spread is weak at long range; the slug is not.
    expect(damageAtRange(definition(arsenal), 15)).toBeGreaterThan(
      3 * damageAtRange(WEAPONS.grinder, 15),
    )
  })

  it('Oiled crank: fires more often than the plain crank', () => {
    const plain = shotsIn([], 'grinder', 12)
    const oiled = shotsIn(['oiledcrank'], 'grinder', 12)
    // The card says half again as fast.
    expect(oiled / plain).toBeGreaterThan(1.4)
    expect(oiled / plain).toBeLessThan(1.6)
  })

  it('Oiled crank: pays for it with fewer grains a shot, so one shot does less', () => {
    const arsenal = createArsenal()
    arsenal.owned.add('grinder')
    givePerk(arsenal, 'oiledcrank')
    expect(weaponOf(arsenal, 'grinder').pellets).toBeLessThan(WEAPONS.grinder.pellets)
  })

  it('Rock salt and Oiled crank together stay one heavy slug, fired half again as fast', () => {
    // The plan lets both be held; five slugs of 40 a blast would be 200 against the plain 72.
    const both = weaponFor(new Set(['oiledcrank', 'rocksalt']), 'grinder')
    expect(both.pellets).toBe(1)
    expect(both.damage).toBe(weaponFor(new Set(['rocksalt']), 'grinder').damage)
    expect(both.cooldown).toBe(weaponFor(new Set(['oiledcrank']), 'grinder').cooldown)
  })

  it('Wall slam: a creature knocked into a wall takes damage, and not without the perk', () => {
    const lost = (perks: string[]) => {
      // A Brute with its back to the west wall and the player three cells east.
      const brute = spawnEnemy('brute', 1.6, 10.5)
      brute.mind.asleep = true
      const world = armed('grinder', perks, [brute])
      world.player.x = 4.6
      world.player.z = 10.5
      world.player.yaw = Math.PI / 2
      shoot(world, { autoAim: true })
      run(world, 0.4)
      return ENEMIES.brute.hp - brute.mind.hp
    }
    expect(lost(['wallslam'])).toBeGreaterThan(lost([]))
  })
})

describe('Sprinkler perks', () => {
  const sprinkler = (perks: string[]) => {
    const arsenal = createArsenal()
    arsenal.owned.add('sprinkler')
    arsenal.ammo.fine = 100
    arsenal.current = 'sprinkler'
    for (const id of perks) givePerk(arsenal, id)
    return arsenal
  }

  it('Fine nozzle: spins up quicker and holds its cone shut', () => {
    const spinTime = (perks: string[]) => {
      const arsenal = sprinkler(perks)
      for (let i = 0; i < 60; i++) {
        if (fire(arsenal, mulberry32(1)).fired) return i * STEP
        tickArsenal(arsenal, STEP)
      }
      return Infinity
    }
    expect(spinTime(['finenozzle'])).toBe(0)
    expect(spinTime([])).toBeGreaterThan(0)
    expect(definition(sprinkler(['finenozzle'])).damage).toBeLessThan(WEAPONS.sprinkler.damage)
    expect(definition(sprinkler(['finenozzle'])).bloom).toBeNull()
  })

  it('Fan spray: three streams side by side that cost three grains between them', () => {
    const arsenal = sprinkler(['finenozzle', 'fanspray'])
    let before = arsenal.ammo.fine
    let shot = fire(arsenal, mulberry32(1))
    for (let i = 0; i < 40 && !shot.fired; i++) {
      tickArsenal(arsenal, STEP)
      before = arsenal.ammo.fine
      shot = fire(arsenal, mulberry32(1))
    }
    expect(shot.fired).toBe(true)
    expect(shot.angles).toHaveLength(3)
    expect(shot.angles![0]).toBeLessThan(shot.angles![1])
    expect(shot.angles![1]).toBeLessThan(shot.angles![2])
    expect(before - arsenal.ammo.fine).toBe(3)
  })

  it('Top-up: a kill gives six grains back, and the creature is killed either way', () => {
    const kill = (perks: string[]) => {
      const target = dummy(10.5, 14.5)
      target.mind.hp = 1
      const world = armed('sprinkler', perks, [target])
      world.arsenal.ammo.fine = 50
      for (let i = 0; i < 80 && target.mind.hp > 0; i++) {
        shoot(world, { autoAim: true })
        advance(world, NONE)
      }
      expect(target.mind.hp, 'it died').toBeLessThanOrEqual(0)
      return world.arsenal.ammo.fine
    }
    expect(kill(['finenozzle', 'topup']) - kill(['finenozzle'])).toBe(6)
  })
})

describe('Ice Melter perks', () => {
  it('Long hose: brine reaches a creature the plain hose falls short of', () => {
    const target = (perks: string[]) => {
      const creature = dummy(10.5, 16.5 - 8)
      const world = armed('icemelter', perks, [creature])
      world.player.pitch = 0.04
      for (let i = 0; i < 60; i++) {
        shoot(world, { autoAim: false })
        advance(world, NONE)
      }
      run(world, 1)
      return creature.mind.brine
    }
    expect(target([])).toBe(0)
    expect(target(['longhose'])).toBeGreaterThan(0)
  })

  it('Puddles: brine that lands on the floor leaves one, and a creature in it is brined', () => {
    const world = armed('icemelter', ['puddles'], [])
    world.player.pitch = -0.2
    for (let i = 0; i < 40; i++) {
      shoot(world, { autoAim: false })
      advance(world, NONE)
    }
    run(world, 0.5)
    const puddle = world.puddles.items.find((p) => p.life > 0)
    expect(puddle, 'a puddle was left').toBeDefined()
    const wader = spawnEnemy('grub', puddle!.x, puddle!.z)
    wader.mind.asleep = true
    world.enemies.push(wader)
    run(world, 0.2)
    expect(wader.mind.brine).toBeGreaterThan(0)
  })

  it('Puddles: with no perk no brine is left on the floor', () => {
    const world = armed('icemelter', [], [])
    world.player.pitch = -0.2
    for (let i = 0; i < 40; i++) {
      shoot(world, { autoAim: false })
      advance(world, NONE)
    }
    run(world, 0.5)
    expect(world.puddles.items.some((p) => p.life > 0)).toBe(false)
  })

  it('Spreading rot: a creature that dies brined brines those beside it', () => {
    const dying = spawnEnemy('grub', 10.5, 8.5)
    const beside = spawnEnemy('grub', 11.7, 8.5)
    const far = spawnEnemy('grub', 17.5, 8.5)
    const world = armed('icemelter', ['rot'], [dying, beside, far])
    for (const e of world.enemies) e.mind.asleep = true
    dying.mind.brine = 5
    dying.mind.hp = 1
    run(world, 0.3)
    expect(dying.mind.hp).toBeLessThanOrEqual(0)
    expect(beside.mind.brine, 'the neighbour caught it').toBeGreaterThan(0)
    expect(far.mind.brine, 'the far one did not').toBe(0)
  })

  it('Spreading rot: without the perk nothing spreads', () => {
    const dying = spawnEnemy('grub', 10.5, 8.5)
    const beside = spawnEnemy('grub', 11.7, 8.5)
    const world = armed('icemelter', [], [dying, beside])
    dying.mind.brine = 5
    dying.mind.hp = 1
    run(world, 0.3)
    expect(beside.mind.brine).toBe(0)
  })
})

describe('Salt Lick perks', () => {
  /** Straight down at the player's feet, with a ring of dummies 2.55 cells off the blast's edge. */
  const dropped = (perks: string[]) => {
    const ring = Array.from({ length: 8 }, (_, i) =>
      dummy(10.5 + Math.cos((i * Math.PI) / 4) * 2.9, 16.5 + Math.sin((i * Math.PI) / 4) * 2.9),
    )
    const world = armed('saltlick', perks, ring)
    world.player.pitch = -Math.PI / 2 + 0.02
    const hp = world.health.hp
    const at = { x: world.player.x, z: world.player.z }
    shoot(world, { autoAim: false })
    run(world, 3)
    return {
      ring: ring.map((c) => c.mind.hp),
      lost: hp - world.health.hp,
      moved: Math.hypot(world.player.x - at.x, world.player.z - at.z),
    }
  }

  it('Wide block: reaches creatures the plain blast, 2.5 cells, falls short of', () => {
    const plain = dropped([])
    const wide = dropped(['wideblock'])
    expect(plain.ring.every((hp) => hp === 60)).toBe(true)
    expect(Math.min(...wide.ring)).toBeLessThan(60)
  })

  it('Crumble: the block breaks into pieces that go off where they land, past the blast', () => {
    expect(Math.min(...dropped([]).ring)).toBe(60)
    expect(Math.min(...dropped(['crumble']).ring)).toBeLessThan(60)
  })

  it('Salt jump: your own blast throws you instead of hurting you', () => {
    const plain = dropped([])
    const jumped = dropped(['saltjump'])
    expect(plain.lost, 'it hurts without the perk').toBeGreaterThan(0)
    expect(jumped.lost).toBe(0)
    expect(jumped.moved).toBeGreaterThan(plain.moved + 0.5)
  })
})

describe('Salt saw perks', () => {
  /** A grub `gap` cells from the player's edge, in front. */
  const gripped = (perks: string[], gap: number) => {
    const grub = dummy(10.5, 16.5 - gap - NESTS.clutch.radius)
    const world = armed('saltsaw', perks, [grub])
    for (let i = 0; i < 40; i++) {
      shoot(world, { autoAim: false })
      advance(world, NONE)
    }
    return { grub, world }
  }

  it('Long bar: the saw reaches 1.4 cells past a body, not just 1', () => {
    expect(gripped([], 1.3).grub.mind.hp, 'plain falls short').toBe(NESTS.clutch.hp)
    expect(gripped(['longbar'], 1.3).grub.mind.hp).toBeLessThan(NESTS.clutch.hp)
  })

  it('Salt spill: a creature the saw kills drops ammo the player is short of', () => {
    const killed = (perks: string[]) => {
      const { grub, world } = gripped(perks, 0.3)
      grub.mind.hp = 0
      world.arsenal.ammo.fine = 0
      const fresh = dummy(10.5, 16.5 - 0.3 - NESTS.clutch.radius)
      fresh.mind.hp = 1
      world.enemies.push(fresh)
      for (let i = 0; i < 40; i++) {
        shoot(world, { autoAim: false })
        advance(world, NONE)
      }
      expect(fresh.mind.hp, 'it died').toBeLessThanOrEqual(0)
      return world.pickups.filter((p) => p.spill)
    }
    expect(killed([])).toHaveLength(0)
    expect(killed(['spill']).length).toBeGreaterThan(0)
  })

  it('Chilli oil: a bitten creature burns, and not without the perk', () => {
    expect(gripped([], 0.3).grub.mind.burn).toBe(0)
    expect(gripped(['chilli'], 0.3).grub.mind.burn).toBeGreaterThan(0)
  })

  it('Chilli oil: what burns keeps losing health for the time it was given, and is never brined', () => {
    const grub = spawnEnemy('grub', 10.5, 8.5)
    grub.mind.asleep = true
    const world = armed('saltsaw', ['chilli'], [grub])
    ignite(grub.mind, 2)
    run(world, 1)
    expect(ENEMIES.grub.hp - grub.mind.hp).toBeGreaterThan(8)
    expect(grub.mind.brine).toBe(0)
    run(world, 3)
    const settled = grub.mind.hp
    run(world, 1)
    expect(grub.mind.hp, 'it stops burning after two seconds').toBe(settled)
  })

  it('Chilli oil: a creature the burn kills is announced as perishing, so it dies with a sound', () => {
    const grub = spawnEnemy('grub', 10.5, 8.5)
    grub.mind.asleep = true
    grub.mind.hp = 3
    const world = armed('saltsaw', ['chilli'], [grub])
    const kinds: string[] = []
    world.watch = (phase, events) => {
      if (phase === 'thought') kinds.push(...events.map((e) => e.kind))
    }
    ignite(grub.mind, 2)
    run(world, 1)
    expect(isAlive(grub.mind)).toBe(false)
    expect(kinds.filter((k) => k === 'perish')).toHaveLength(1)
  })
})

import { describe, expect, it } from 'vitest'
import { mulberry32 } from '../engine/math.ts'
import { parseLevel } from '../world/level.ts'
import e1m1 from '../world/levels/e1m1.ts'
import { ignite, isAlive, stun } from '../enemies/fsm.ts'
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
import {
  available,
  heldPerks,
  offer,
  OFFERED,
  PAIRS,
  PERKS,
  partnerLine,
  weaponFor,
} from './perks.ts'
import { brineEnemy } from '../enemies/enemy.ts'
import { spreadFire } from './perkfx.ts'
import { landBlocks } from './blast.ts'
import { MARKS } from '../ui/marks.ts'
import { cordPull, landReturned, pullCord, turnSpit } from './melee.ts'
import { grainHit } from './grain.ts'
import { SaltLines } from './saltline.ts'
import type { Action } from '../engine/input.ts'

/**
 * The perk plan's nineteen perks: a perk is a partial change to a weapon, so each test below
 * puts one on a weapon and watches the weapon, in the sim the scripted players play through, do
 * something it could not do without it. Each test has the same fight with the perk off, which is
 * what it is held against.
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

/** Shots fired at `target` one after the other with `gap` seconds between them, each one's damage. */
function damageDealt(
  world: SimWorld,
  target: Enemy,
  gaps: number[],
  options: { autoAim: boolean } = { autoAim: true },
): number[] {
  const dealt: number[] = []
  for (const gap of gaps) {
    run(world, gap)
    const before = target.mind.hp
    shoot(world, options)
    advance(world, NONE)
    dealt.push(before - target.mind.hp)
  }
  return dealt
}

describe('the perk list', () => {
  it('has the plan’s nineteen: three to each gun, four to the saw', () => {
    expect(PERKS.map((p) => p.id).sort()).toEqual(
      [
        'packed',
        'bounce',
        'tail',
        'rocksalt',
        'wallslam',
        'freecrank',
        'saltline',
        'lawn',
        'fanspray',
        'pickled',
        'puddles',
        'rot',
        'saltmine',
        'crumble',
        'saltjump',
        'pullcord',
        'guard',
        'spill',
        'chilli',
      ].sort(),
    )
    for (const weapon of Object.keys(WEAPONS)) {
      const count = PERKS.filter((p) => p.weapon === weapon).length
      expect(count, weapon).toBe(weapon === 'saltsaw' ? 4 : 3)
    }
  })

  it('gives a weapon’s perks pictures that differ, so the bar can tell them apart', () => {
    for (const weapon of Object.keys(WEAPONS)) {
      const marks = PERKS.filter((p) => p.weapon === weapon).map((p) => MARKS[p.id].join('/'))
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

  it('stops offering a weapon’s perks once its three places are full', () => {
    const owned = new Set(['saltsaw'])
    const three = new Set(['pullcord', 'guard', 'spill'])
    expect(available(owned, three)).toEqual([])
    expect(
      available(owned, new Set(['pullcord', 'guard']))
        .map((p) => p.id)
        .sort(),
    ).toEqual(['chilli', 'spill'])
  })

  it('refuses a perk that is not on offer, including a fourth for one weapon', () => {
    const arsenal = createArsenal()
    expect(givePerk(arsenal, 'rocksalt'), 'grinder not held').toBe(false)
    expect(givePerk(arsenal, 'nonsense')).toBe(false)
    expect(givePerk(arsenal, 'bounce')).toBe(true)
    expect(givePerk(arsenal, 'bounce'), 'twice').toBe(false)
    for (const id of ['pullcord', 'guard', 'spill']) expect(givePerk(arsenal, id), id).toBe(true)
    expect(givePerk(arsenal, 'chilli'), 'a fourth').toBe(false)
    expect([...arsenal.perks]).toEqual(['bounce', 'pullcord', 'guard', 'spill'])
  })

  it('lists the held perks in the order of the guns', () => {
    expect(heldPerks(new Set(['chilli', 'rocksalt', 'bounce'])).map((p) => p.id)).toEqual([
      'bounce',
      'rocksalt',
      'chilli',
    ])
  })
})

describe('the offer of three', () => {
  const owned = new Set(Object.keys(WEAPONS))

  it('is three different perks, or fewer when fewer are left', () => {
    const three = offer(owned, noPerks, mulberry32(1))
    expect(three).toHaveLength(OFFERED)
    expect(new Set(three.map((p) => p.id)).size).toBe(OFFERED)
    const nearlyAll = new Set(PERKS.map((p) => p.id).filter((id) => id !== 'lawn'))
    const left = offer(owned, nearlyAll, mulberry32(1)).map((p) => p.id)
    expect(left.sort()).toEqual(['lawn'].sort())
    expect(offer(owned, new Set(PERKS.map((p) => p.id)), mulberry32(1))).toEqual([])
  })

  it('holds a card that works with a perk held whenever there is one, from any seed', () => {
    const held = new Set(['packed'])
    const partners = new Set(['bounce', 'tail', 'pickled'])
    for (let seed = 1; seed <= 200; seed++) {
      const ids = offer(owned, held, mulberry32(seed)).map((p) => p.id)
      expect(
        ids.some((id) => partners.has(id)),
        `seed ${seed}: ${ids}`,
      ).toBe(true)
    }
  })

  it('never offers all three for one weapon while another weapon has a perk to give', () => {
    for (let seed = 1; seed <= 300; seed++) {
      const ids = offer(owned, noPerks, mulberry32(seed))
      expect(new Set(ids.map((p) => p.weapon)).size, `seed ${seed}`).toBeGreaterThan(1)
    }
  })

  it('may be all one weapon when it is the only one with a perk left', () => {
    const only = new Set(['saltsaw'])
    const ids = offer(only, noPerks, mulberry32(1))
    expect(ids).toHaveLength(OFFERED)
    expect(ids.every((p) => p.weapon === 'saltsaw')).toBe(true)
  })

  it('has a line for twenty pairs, each of two perks that exist, said the same from either side', () => {
    expect(PAIRS).toHaveLength(20)
    for (const [a, b, text] of PAIRS) {
      expect(
        PERKS.some((p) => p.id === a),
        a,
      ).toBe(true)
      expect(
        PERKS.some((p) => p.id === b),
        b,
      ).toBe(true)
      expect(a).not.toBe(b)
      expect(partnerLine(new Set([b]), a), `${a} with ${b}`).toEqual({ id: b, text })
      expect(partnerLine(new Set([a]), b), `${b} with ${a}`).toEqual({ id: a, text })
    }
    expect(partnerLine(noPerks, 'packed')).toBeNull()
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
    expect(perked.damage).toBe(40)
    expect(perked.mods.pierce).toBe(true)
    expect(WEAPONS.grinder.pellets).toBeGreaterThan(1)
    expect(WEAPONS.grinder.mods.pierce).toBe(false)
    expect(perked.name).toBe(WEAPONS.grinder.name)
  })

  it('is the same object each time for the same perks', () => {
    const a = weaponFor(new Set(['puddles', 'rot']), 'icemelter')
    expect(weaponFor(new Set(['puddles', 'rot']), 'icemelter')).toBe(a)
    expect(a.mods.puddle).toBeGreaterThan(0)
    expect(a.mods.rot).toBeGreaterThan(0)
    expect(weaponOf(createArsenal(), 'saltshaker')).toBe(WEAPONS.saltshaker)
  })
})

describe('perks last until death', () => {
  it('carry from one level to the next', () => {
    const arsenal = createArsenal()
    arsenal.owned.add('grinder')
    givePerk(arsenal, 'rocksalt')
    carryInto(createHealth(), arsenal)
    expect(arsenal.perks.has('rocksalt')).toBe(true)
    expect(definition({ ...arsenal, current: 'grinder' }).pellets).toBe(1)
  })

  it('are gone from a fresh arsenal, which is what a new run starts with', () => {
    expect(createArsenal().perks.size).toBe(0)
  })
})

describe('Salt Shaker perks', () => {
  it('Packed grain: after three seconds without firing the next grain hits five times as hard, once', () => {
    const shots = (perks: string[]) => {
      const target = dummy(10.5, 10.5)
      const world = armed('saltshaker', perks, [target])
      const dealt = damageDealt(world, target, [3.1, 0.4, 0.4])
      return { dealt, packed: world.perkCount.get('packed') ?? 0 }
    }
    const plain = shots([])
    const packed = shots(['packed'])
    expect(plain.dealt[0]).toBeGreaterThan(0)
    expect(packed.dealt[0]).toBeCloseTo(plain.dealt[0] * 5, 5)
    expect(packed.dealt[1], 'the next grain is not saved').toBeCloseTo(plain.dealt[1], 5)
    expect(packed.packed).toBe(1)
    expect(plain.packed).toBe(0)
  })

  it('Packed grain: fires no earlier than the plain gun for a shot that was not waited for', () => {
    const arsenal = createArsenal()
    givePerk(arsenal, 'packed')
    arsenal.saved = 0
    expect(fire(arsenal, mulberry32(1)).packed).toBe(false)
    arsenal.cooldown = 0
    arsenal.saved = 3
    expect(fire(arsenal, mulberry32(1)).packed).toBe(true)
    expect(arsenal.saved, 'spent').toBe(0)
  })

  it('Bank shot: a grain that misses and meets a wall comes off it and hits a creature', () => {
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
      return { lost: before - target.mind.hp, acted: world.perkCount.get('bounce') ?? 0 }
    }
    expect(bounced([]).lost, 'a plain grain stops at the wall').toBe(0)
    const banked = bounced(['bounce'])
    expect(banked.lost).toBeGreaterThan(0)
    expect(banked.acted).toBeGreaterThan(0)
  })

  it('Salted tail: a grain from behind a creature hits three times as hard as from the front', () => {
    const hit = (perks: string[], awayFromPlayer: boolean) => {
      const target = dummy(10.5, 10.5)
      // A clutch faces where it is told; facing the player is the front, away from them the back.
      target.facing = awayFromPlayer ? 0 : Math.PI
      const world = armed('saltshaker', perks, [target])
      const [dealt] = damageDealt(world, target, [0.1])
      return { dealt, acted: world.perkCount.get('tail') ?? 0 }
    }
    const front = hit(['tail'], false)
    const back = hit(['tail'], true)
    expect(back.dealt).toBeCloseTo(front.dealt * 3, 5)
    expect(back.acted).toBe(1)
    expect(front.acted).toBe(0)
    expect(hit([], true).dealt, 'no perk, no bonus').toBeCloseTo(front.dealt, 5)
  })

  it('Packed grain, Bank shot and Salted tail add rather than multiply: all three is eight', () => {
    const arsenal = createArsenal()
    for (const id of ['packed', 'bounce', 'tail']) givePerk(arsenal, id)
    const def = weaponOf(arsenal, 'saltshaker')
    const target = dummy(10.5, 8.5)
    target.facing = 0
    const plain = damageAtRange(WEAPONS.saltshaker, 8)
    const all = grainHit(def, arsenal, target, 8, 10.5, 16.5, { packed: true, banked: true })
    expect(all.damage).toBeCloseTo(plain * (5 + 2 + 3 - 2), 5)
  })
})

describe('Salt Grinder perks', () => {
  it('Rock salt: one lump of 40 that goes through every creature on its line', () => {
    const arsenal = createArsenal()
    arsenal.owned.add('grinder')
    arsenal.ammo.coarse = 20
    arsenal.current = 'grinder'
    givePerk(arsenal, 'rocksalt')
    expect(fire(arsenal, mulberry32(1)).angles).toHaveLength(1)

    const through = (perks: string[]) => {
      const near = dummy(10.5, 12.5)
      const far = dummy(10.5, 8.5)
      const world = armed('grinder', perks, [near, far])
      shoot(world, { autoAim: true })
      run(world, 0.2)
      return { near: near.mind.hp, far: far.mind.hp }
    }
    const plain = through([])
    const rock = through(['rocksalt'])
    expect(plain.near).toBeLessThan(NESTS.clutch.hp)
    expect(plain.far, 'the creature behind is covered by the first').toBe(NESTS.clutch.hp)
    expect(rock.near).toBeLessThan(NESTS.clutch.hp)
    expect(rock.far).toBeLessThan(NESTS.clutch.hp)
  })

  it('Rock salt: the lump stops at a wall and never reaches a creature behind one', () => {
    const level = hallOf((rows) =>
      rows.map((row, z) => (z === 6 ? `#${'.'.repeat(9)}#${'.'.repeat(9)}#` : row)),
    )
    const behindWall = dummy(10.5, 4.5)
    const world = armed('grinder', ['rocksalt'], [behindWall], level)
    world.player.x = 10.5
    world.player.z = 12.5
    shoot(world, { autoAim: false })
    run(world, 0.3)
    expect(behindWall.mind.hp).toBe(NESTS.clutch.hp)
  })

  it('Wall slam: a creature thrown into a wall takes damage, and not without the perk', () => {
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
      return { lost: ENEMIES.brute.hp - brute.mind.hp, slams: world.perkCount.get('wallslam') ?? 0 }
    }
    const plain = lost([])
    const slam = lost(['wallslam'])
    expect(slam.lost).toBeGreaterThan(plain.lost + 14)
    expect(slam.slams).toBeGreaterThan(0)
    expect(plain.slams).toBe(0)
  })

  it('Wall slam: a creature thrown into another hurts both', () => {
    const lost = (perks: string[]) => {
      const first = spawnEnemy('brute', 10.5, 11.5)
      const second = spawnEnemy('brute', 10.5, 9.9)
      for (const e of [first, second]) e.mind.asleep = true
      const world = armed('grinder', perks, [first, second])
      shoot(world, { autoAim: true })
      run(world, 0.5)
      return ENEMIES.brute.hp - second.mind.hp
    }
    expect(lost(['wallslam'])).toBeGreaterThan(lost([]) + 12)
  })

  it('Free crank: killing something of fifty health or more readies the gun and gives the shell back', () => {
    const afterKill = (perks: string[], type: string) => {
      const victim = spawnEnemy(type, 10.5, 12.5)
      victim.mind.asleep = true
      victim.mind.hp = 1
      const world = armed('grinder', perks, [victim])
      const shells = world.arsenal.ammo.coarse
      shoot(world, { autoAim: true })
      advance(world, NONE)
      expect(isAlive(victim.mind), 'it died').toBe(false)
      return { cooldown: world.arsenal.cooldown, spent: shells - world.arsenal.ammo.coarse }
    }
    expect(ENEMIES.brute.hp).toBeGreaterThanOrEqual(50)
    expect(ENEMIES.grub.hp).toBeLessThan(50)
    const plain = afterKill([], 'brute')
    const crank = afterKill(['freecrank'], 'brute')
    expect(plain.cooldown).toBeGreaterThan(0)
    expect(plain.spent).toBeGreaterThan(0)
    expect(crank.cooldown).toBe(0)
    expect(crank.spent).toBe(0)
    const grub = afterKill(['freecrank'], 'grub')
    expect(grub.cooldown, 'a Grub does not count').toBeGreaterThan(0)
    expect(grub.spent).toBeGreaterThan(0)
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

  it('Fan spray: three streams side by side that cost three grains between them', () => {
    const arsenal = sprinkler(['fanspray'])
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

  it('Salt line: a stream that lands on the floor leaves salt, and plain water leaves none', () => {
    const poured = (perks: string[]) => {
      const world = armed('sprinkler', perks, [])
      world.player.pitch = -0.4
      for (let i = 0; i < 90; i++) {
        shoot(world, { autoAim: false })
        advance(world, NONE)
      }
      return world.saltLines.items.length
    }
    expect(poured([])).toBe(0)
    expect(poured(['saltline'])).toBeGreaterThan(0)
  })

  it('Salt line: a creature that walks at it is held back, and walks on through with none', () => {
    const across = (patches: boolean) => {
      const grub = spawnEnemy('shellback', 10.5, 4.5)
      const world = armed('sprinkler', [], [grub])
      grub.facing = Math.PI
      grub.mind.state = 'chase'
      grub.mind.noticed = true
      grub.mind.contact = true
      // A wall of salt, the room wide, between the shellback and the player.
      if (patches) for (let x = 1.5; x <= 19.5; x += 0.4) world.saltLines.add(x, 7.5, 600)
      world.player.z = 16.5
      run(world, 6)
      return grub.z
    }
    expect(across(false), 'no salt: it came past the line').toBeGreaterThan(10)
    expect(across(true), 'salt: it never passed the line').toBeLessThan(7.5)
  })

  it('Salt line: a charging Brute breaks through and scatters it', () => {
    const lines = new SaltLines()
    const level = hallOf()
    for (let x = 9; x <= 12; x += 0.4) lines.add(x, 9.5, 60)
    const brute = spawnEnemy('brute', 10.5, 9.5)
    brute.mind.state = 'charge'
    const before = lines.items.length
    lines.step(level, STEP, [brute])
    expect(lines.items.length).toBeLessThan(before)
    const grub = spawnEnemy('grub', 10.5, 9.5)
    const held = new SaltLines()
    held.add(10.5, 9.5, 60)
    held.step(level, STEP, [grub])
    expect(held.items, 'a Grub does not break it').toHaveLength(1)
  })

  it('Salt line: a patch dries up, and no more than 48 lie at once', () => {
    const lines = new SaltLines()
    for (let i = 0; i < 80; i++) lines.add(1 + i * 0.5, 5, 6)
    expect(lines.items.length).toBeLessThanOrEqual(48)
    lines.add(3, 3, 1)
    lines.step(hallOf(), 1.5, [])
    expect(lines.items.some((p) => p.x === 3 && p.z === 3)).toBe(false)
  })

  it('Lawn sprinkler: held for 0.8 s it hits a creature behind the player, and costs one more grain', () => {
    const held = (perks: string[]) => {
      const grub = spawnEnemy('grub', 10.5, 18.5)
      grub.mind.asleep = true
      const world = armed('sprinkler', perks, [grub])
      const fine = world.arsenal.ammo.fine
      let shots = 0
      for (let i = 0; i < 120; i++) {
        if (shoot(world, { autoAim: false })) shots++
        advance(world, NONE)
      }
      return {
        lost: ENEMIES.grub.hp - grub.mind.hp,
        grains: fine - world.arsenal.ammo.fine,
        shots,
        acted: world.perkCount.get('lawn') ?? 0,
      }
    }
    const plain = held([])
    const lawn = held(['lawn'])
    expect(plain.lost, 'the plain stream looks the other way').toBe(0)
    expect(lawn.lost).toBeGreaterThan(0)
    expect(lawn.grains / lawn.shots).toBeGreaterThan(plain.grains / plain.shots)
    expect(lawn.acted).toBeGreaterThan(0)
  })

  it('Lawn sprinkler: the arms are idle until the trigger has been held long enough', () => {
    const arsenal = sprinkler(['lawn'])
    const rounds: (number[] | undefined)[] = []
    for (let i = 0; i < 90; i++) {
      const shot = fire(arsenal, mulberry32(1))
      if (shot.fired) rounds.push(shot.round)
      tickArsenal(arsenal, STEP)
    }
    expect(rounds[0]).toBeUndefined()
    const lastRound = rounds[rounds.length - 1]
    expect(lastRound).toHaveLength(4)
  })
})

describe('Ice Melter perks', () => {
  it('Pickled: a brined creature takes half again as much from every other weapon, and not without the perk', () => {
    const dealt = (perks: string[], brined: boolean) => {
      const target = dummy(10.5, 10.5)
      const world = armed('saltshaker', [], [target])
      for (const id of perks) givePerk(world.arsenal, id)
      if (brined)
        brineEnemy(
          target,
          1,
          10.5,
          16.5,
          definition({ ...world.arsenal, current: 'icemelter' }).mods.pickle,
        )
      const [hit] = damageDealt(world, target, [0.1])
      return hit
    }
    const dry = dealt(['pickled'], false)
    expect(dealt(['pickled'], true)).toBeGreaterThan(dry * 1.4)
    expect(dealt([], true), 'brined but not pickled').toBeLessThan(dry * 1.2)
  })

  it('Pickled: the saw’s cut counts too', () => {
    const hurt = (perks: string[]) => {
      const target = dummy(10.5, 16.5 - 0.3 - NESTS.clutch.radius)
      const world = armed('saltsaw', perks, [target])
      brineEnemy(
        target,
        1,
        10.5,
        16.5,
        definition({ ...world.arsenal, current: 'icemelter' }).mods.pickle,
      )
      for (let i = 0; i < 20; i++) {
        shoot(world, { autoAim: false })
        advance(world, NONE)
      }
      return NESTS.clutch.hp - target.mind.hp
    }
    expect(hurt(['pickled'])).toBeGreaterThan(hurt([]) * 1.2)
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

  it('Crumble: the block breaks into pieces that go off where they land, past the blast', () => {
    expect(Math.min(...dropped([]).ring)).toBe(60)
    expect(Math.min(...dropped(['crumble']).ring)).toBeLessThan(60)
  })

  it('Crumble: the full blast still lands, and the pieces never hurt the thrower', () => {
    const plain = dropped([])
    const crumbled = dropped(['crumble'])
    expect(plain.lost).toBeGreaterThan(0)
    expect(crumbled.lost, 'the same hurt as the plain block, not more').toBe(plain.lost)
  })

  it('Salt jump: your own blast throws you instead of hurting you', () => {
    const plain = dropped([])
    const jumped = dropped(['saltjump'])
    expect(plain.lost, 'it hurts without the perk').toBeGreaterThan(0)
    expect(jumped.lost).toBe(0)
    expect(jumped.moved).toBeGreaterThan(plain.moved + 0.5)
  })

  it('Salt mine: a block that lands with nothing near waits, and goes off when a creature comes', () => {
    const waited = (perks: string[]) => {
      const world = armed('saltlick', perks, [])
      world.player.pitch = -0.35
      shoot(world, { autoAim: false })
      run(world, 1.5)
      const mine = world.blocks.mines[0]
      const landing = mine
        ? { x: mine.x / world.level.cellSize, z: mine.z / world.level.cellSize }
        : null
      const comer = landing
        ? spawnEnemy('brute', landing.x, landing.z)
        : spawnEnemy('brute', 10.5, 4.5)
      comer.mind.asleep = true
      world.enemies.push(comer)
      run(world, 0.5)
      return { mines: world.blocks.mines.length, hp: comer.mind.hp, landed: landing !== null }
    }
    const plain = waited([])
    const mined = waited(['saltmine'])
    expect(plain.landed, 'the plain block went off where it fell').toBe(false)
    expect(plain.hp).toBe(ENEMIES.brute.hp)
    expect(mined.landed, 'a block lay waiting').toBe(true)
    expect(mined.hp, 'the Brute that came was blown up').toBeLessThan(ENEMIES.brute.hp)
    expect(mined.mines, 'and it is used up').toBe(0)
  })

  it.each(['brute', 'clutch'])(
    'Salt mine: a block that lands with a %s inside its blast goes off at once',
    (kind) => {
      const throwFrom = (creature: Enemy | null) => {
        const world = armed('saltlick', ['saltmine'], creature ? [creature] : [])
        world.player.pitch = -0.35
        shoot(world, { autoAim: false })
        run(world, 1.5)
        return world
      }
      const empty = throwFrom(null)
      const lay = empty.blocks.mines[0]
      expect(lay, 'with nothing near it lies waiting').toBeDefined()
      const cell = empty.level.cellSize
      // Past the mine's own 0.7 cells but well inside the block's 2.5 cell blast. A clutch is
      // rooted and no mine waits for one, so it is blown up where it stands or not at all.
      const near = spawnEnemy(kind, lay.x / cell + 2.2, lay.z / cell)
      near.mind.asleep = true
      const world = throwFrom(near)
      expect(world.blocks.mines, 'it did not wait').toHaveLength(0)
      const full = kind === 'clutch' ? NESTS.clutch.hp : ENEMIES.brute.hp
      expect(near.mind.hp, `the ${kind} beside it was blown up`).toBeLessThan(full)
    },
  )

  it('Salt mine: a crumbled piece measures itself against its own small blast, not the block’s', () => {
    const lands = (creatureAt: { x: number; z: number } | null) => {
      const creature = creatureAt ? spawnEnemy('grub', creatureAt.x, creatureAt.z) : null
      if (creature) creature.mind.asleep = true
      const world = armed('saltlick', ['saltmine', 'crumble'], creature ? [creature] : [])
      const weapon = weaponOf(world.arsenal, 'saltlick')
      const cell = world.level.cellSize
      world.blocks.crumble(weapon, { x: 10.5 * cell, y: 0.3, z: 8.5 * cell }, 4, mulberry32(3))
      for (let i = 0; i < 120; i++) {
        landBlocks(
          world.blocks,
          weapon,
          world.level,
          STEP,
          world.enemies,
          { x: world.player.x, z: world.player.z, radius: 0.3 },
          mulberry32(i),
        )
      }
      return { world, creature, pieces: world.blocks.mines.filter((m) => m.piece) }
    }
    const bare = lands(null)
    expect(bare.pieces.length, 'with nothing near, pieces lie waiting').toBeGreaterThan(0)
    const cell = bare.world.level.cellSize
    const at = { x: bare.pieces[0].x / cell, z: bare.pieces[0].z / cell }
    // 1.8 cells off: past a piece's 1.1 cell blast though inside the whole block's 2.5.
    const beside = lands({ x: at.x + 1.8, z: at.z })
    const waiting = beside.pieces.some(
      (m) => Math.hypot(m.x / cell - at.x, m.z / cell - at.z) < 0.01,
    )
    expect(waiting, 'the piece that would hurt nothing waited').toBe(true)
    expect(beside.creature!.mind.hp).toBe(ENEMIES.grub.hp)
  })

  it('Salt mine: no more than nine wait at once, and one nobody comes to goes in the end', () => {
    const world = armed('saltlick', ['saltmine'], [])
    world.player.pitch = -0.35
    for (let i = 0; i < 12; i++) {
      world.arsenal.cooldown = 0
      shoot(world, { autoAim: false })
      run(world, 1.2)
    }
    expect(world.blocks.mines.length).toBeLessThanOrEqual(9)
    expect(world.blocks.mines.length).toBeGreaterThan(0)
    run(world, 25)
    expect(world.blocks.mines).toHaveLength(0)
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

  it('Pull cord: the first bite after a rest drags the player to a creature up to five cells off', () => {
    const pulled = (perks: string[]) => {
      const target = spawnEnemy('slimebloat', 10.5, 11.5)
      target.mind.asleep = true
      const world = armed('saltsaw', perks, [target])
      shoot(world, { autoAim: false })
      run(world, 0.4)
      return {
        gap: Math.hypot(target.x - world.player.x, target.z - world.player.z),
        acted: world.perkCount.get('pullcord') ?? 0,
        rest: world.arsenal.cordRest,
      }
    }
    const plain = pulled([])
    const cord = pulled(['pullcord'])
    expect(plain.gap).toBeGreaterThan(4.5)
    expect(cord.gap).toBeLessThan(1.5)
    expect(cord.acted).toBe(1)
    expect(cord.rest).toBeGreaterThan(0)
  })

  it('Pull cord: does not pull again inside four seconds, and not at a creature already in reach', () => {
    const world = armed('saltsaw', ['pullcord'], [])
    expect(cordPull(definition(world.arsenal), world.level, world.player, [])).toBeNull()
    const near = spawnEnemy('grub', 10.5, 16.5 - 0.3 - ENEMIES.grub.radius)
    near.mind.asleep = true
    expect(cordPull(definition(world.arsenal), world.level, world.player, [near])).toBeNull()
    const far = spawnEnemy('grub', 10.5, 11.5)
    far.mind.asleep = true
    expect(pullCord(world.arsenal, world.level, world.player, [far])).not.toBeNull()
    expect(pullCord(world.arsenal, world.level, world.player, [far]), 'resting').toBeNull()
  })

  it('Pull cord: a creature the player lands beside is stunned for a moment', () => {
    const state = (perks: string[]) => {
      const lead = spawnEnemy('spitter', 10.5, 11.5)
      const beside = spawnEnemy('spitter', 11.5, 11.8)
      for (const e of [lead, beside]) {
        e.mind.state = 'alert'
        e.mind.noticed = true
        e.mind.timer = 5
      }
      const world = armed('saltsaw', perks, [lead, beside])
      shoot(world, { autoAim: false })
      return beside.mind.state
    }
    expect(state(['pullcord'])).toBe('pain')
    expect(state([])).not.toBe('pain')
  })

  it('Pull cord: stun honours a wind-up already past commitment, a tucked, dazed or charging creature', () => {
    for (const state of ['tuck', 'daze', 'charge'] as const) {
      const brute = spawnEnemy('brute', 10.5, 9.5)
      brute.mind.state = state
      stun(brute.mind, brute.def, 0.9)
      expect(brute.mind.state, state).toBe(state)
    }
    const grub = spawnEnemy('grub', 10.5, 9.5)
    grub.mind.state = 'attack'
    grub.mind.timer = 0
    stun(grub.mind, grub.def, 0.9)
    expect(grub.mind.state, 'committed to its bite').toBe('attack')
    const idle = spawnEnemy('grub', 10.5, 9.5)
    stun(idle.mind, idle.def, 0.9)
    expect(idle.mind.state).toBe('pain')
    expect(idle.mind.timer).toBeCloseTo(0.9, 5)
  })

  it('Splash guard: spit that meets a running saw goes back toward its thrower at four times the harm', () => {
    const meet = (perks: string[], running: boolean) => {
      const spitter = spawnEnemy('spitter', 10.5, 8.5)
      const world = armed('saltsaw', perks, [spitter])
      if (running) world.arsenal.spin = WEAPONS.saltsaw.spinUp
      // Spit heading for the player from the front, one cell off the blade.
      const glob = world.globs.spawn(10.5, 12.5, 1.2, 10.5, 16.5, 1.2, 8, 5)!
      glob.x = 10.5
      glob.z = 15.5
      const turned = turnSpit(world.arsenal, world.player, world.globs, world.enemies, 4)
      return { turned, glob, spitter, world }
    }
    const guarded = meet(['guard'], true)
    expect(guarded.turned).toBe(1)
    expect(guarded.glob.vz, 'now heading back up the room').toBeLessThan(0)
    expect(guarded.glob.damage).toBe(20)
    expect(guarded.world.perkCount.size, 'it is announced when the world ticks').toBe(0)
    expect(guarded.world.arsenal.fired).toContain('guard')
    expect(meet([], true).turned, 'no perk').toBe(0)
    expect(meet(['guard'], false).turned, 'saw not running').toBe(0)

    const hurt = guarded.spitter.mind.hp
    guarded.glob.x = guarded.spitter.x
    guarded.glob.z = guarded.spitter.z
    expect(landReturned(guarded.world.globs, guarded.world.enemies, mulberry32(1))).toEqual([
      guarded.spitter,
    ])
    expect(hurt - guarded.spitter.mind.hp).toBeGreaterThanOrEqual(20)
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

  it('Chilli oil: it burns at twelve a second and lights a creature it touches', () => {
    const grub = spawnEnemy('grub', 10.5, 8.5)
    const touching = spawnEnemy('grub', 10.5 + ENEMIES.grub.radius * 2 + 0.1, 8.5)
    const apart = spawnEnemy('grub', 16.5, 8.5)
    for (const e of [grub, touching, apart]) e.mind.asleep = true
    const world = armed('saltsaw', ['chilli'], [grub, touching, apart])
    ignite(grub.mind, 3)
    run(world, 1)
    expect(ENEMIES.grub.hp - grub.mind.hp).toBeCloseTo(12, 0)
    expect(touching.mind.burn, 'the one beside it caught').toBeGreaterThan(0)
    expect(apart.mind.burn, 'the one across the room did not').toBe(0)
    expect(grub.mind.brine).toBe(0)
  })

  it('Chilli oil: a body that died burning lights nothing, for the rest of the level', () => {
    const corpse = spawnEnemy('grub', 10.5, 8.5)
    const beside = spawnEnemy('grub', 10.5 + ENEMIES.grub.radius * 2 + 0.1, 8.5)
    ignite(corpse.mind, 2)
    expect(spreadFire(2, [corpse, beside]), 'alive and burning, it does').toEqual([beside])
    const other = spawnEnemy('grub', 10.5 + ENEMIES.grub.radius * 2 + 0.1, 8.5)
    corpse.mind.state = 'dead'
    expect(corpse.mind.burn, 'it keeps its burn, which the char look reads').toBeGreaterThan(0)
    expect(spreadFire(2, [corpse, other])).toEqual([])
    expect(other.mind.burn).toBe(0)
  })

  it('Chilli oil: what burns stops burning when the time is up', () => {
    const grub = spawnEnemy('grub', 10.5, 8.5)
    grub.mind.asleep = true
    grub.mind.hp = 500
    const world = armed('saltsaw', ['chilli'], [grub])
    ignite(grub.mind, 2)
    run(world, 3)
    const settled = grub.mind.hp
    run(world, 1)
    expect(grub.mind.hp).toBe(settled)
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

  it('Chilli oil: a lit Slimebloat still bursts', () => {
    const bloat = spawnEnemy('slimebloat', 10.5, 8.5)
    bloat.mind.asleep = true
    const next = spawnEnemy('grub', 10.9, 8.5)
    next.mind.asleep = true
    const world = armed('saltsaw', ['chilli'], [bloat, next])
    bloat.mind.hp = 5
    ignite(bloat.mind, 3)
    run(world, 2)
    expect(isAlive(bloat.mind)).toBe(false)
    expect(next.mind.hp, 'it burst on its neighbour').toBeLessThan(ENEMIES.grub.hp)
  })
})

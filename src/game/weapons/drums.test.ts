import { describe, expect, it } from 'vitest'
import {
  blastDrums,
  burst,
  burstDrums,
  cutDrums,
  Drums,
  inReach,
  shotDrum,
  type Drum,
} from './drums.ts'
import { Puddles } from './puddles.ts'
import { WEAPONS } from './definitions.ts'
import { createArsenal, givePerk } from './arsenal.ts'
import { spawnEnemy, hitEnemy, type Enemy } from '../enemies/enemy.ts'
import {
  AUTOAIM_CONE,
  rayCylinder,
  verticalAutoAim,
  type HitCandidate,
} from '../enemies/hitscan.ts'
import { aimDirection } from '../player/aim.ts'
import { EYE_HEIGHT } from '../player/controller.ts'
import { mulberry32 } from '../engine/math.ts'
import { parseLevel } from '../world/level.ts'
import { placeDecor } from '../world/decor.ts'
import { FLOORS } from '../world/floors.fixture.ts'
import { LEVELS } from '../world/levels/index.ts'
import { createRun } from '../run.ts'
import { levelFor } from '../world/episode.ts'
import e1m1 from '../world/levels/e1m1.ts'
import { advance, buildSim, shoot } from '../sim/world.ts'
import { createTester } from '../sim/players.ts'
import { updateCreatures } from '../enemies/creatures.ts'
import { BRINE } from '../enemies/fsm.ts'

/**
 * SLZ-121's approved plan, part two: a brine drum bursts when a grain, a droplet or the saw hits
 * it or a blast or a Slimebloat's burst reaches it, and brines each living creature within
 * 1.5 cells that has a clear line to it, never the player.
 */

/** An open hall with one pillar cell at (11, 5), cells 4 world units across. */
const hall = parseLevel({
  ...e1m1,
  ambushes: [],
  grid: Array.from({ length: 21 }, (_, z) => {
    if (z === 0 || z === 20) return '#'.repeat(21)
    const row = `#${'.'.repeat(19)}#`
    return z === 5 ? `${row.slice(0, 11)}#${row.slice(12)}` : row
  }),
  entities: [{ type: 'player', x: 3.5, z: 15.5 }],
})

const drumAt = (x: number, z: number): Drum => ({ x, z, radius: 0.85 / 2 / 4, split: false })
const grubAt = (x: number, z: number): Enemy => spawnEnemy('grub', x, z)

function bursting(drum: Drum, enemies: Enemy[]) {
  const puddles = new Puddles()
  burst({ level: hall, enemies, puddles }, drum)
  return puddles
}

describe('what a burst brines', () => {
  it('brines a creature 1.4 cells off and leaves one 1.6 cells off dry', () => {
    const near = grubAt(6.9, 8.5)
    const far = grubAt(7.1, 8.5)
    bursting(drumAt(5.5, 8.5), [near, far])
    expect(near.mind.brine).toBe(BRINE.seconds)
    expect(far.mind.brine).toBe(0)
  })

  it('is stopped by a wall between, and brines the same distance in the open', () => {
    // The pillar fills x 11 to 12 and z 5 to 6; the drum is beside its corner.
    const drum = drumAt(10.95, 4.9)
    const behind = grubAt(11.6, 6.05)
    const open = grubAt(10.3, 6.05)
    expect(Math.hypot(behind.x - drum.x, behind.z - drum.z)).toBeCloseTo(
      Math.hypot(open.x - drum.x, open.z - drum.z),
      0,
    )
    bursting(drum, [behind, open])
    expect(open.mind.brine).toBeGreaterThan(0)
    expect(behind.mind.brine).toBe(0)
  })

  it('costs a brined creature 36 health over 3 seconds and slows it', () => {
    /** Three seconds of a brute coming for a player, after `before` has been done to it. */
    function chase(before: (brute: Enemy) => void) {
      const brute = spawnEnemy('brute', 5.5, 2.5)
      const world = buildSim(hall, mulberry32(5), [brute])
      world.player.x = 5.5
      world.player.z = 18.5
      brute.facing = Math.PI
      before(brute)
      const hp = brute.mind.hp
      for (let t = 0; t < 180; t++) advance(world, new Set())
      return { lost: hp - brute.mind.hp, walked: brute.z - 2.5 }
    }
    const woken = (brute: Enemy) => {
      brute.mind.asleep = false
      brute.mind.noticed = true
      brute.mind.state = 'chase'
    }
    const dry = chase(woken)
    const wet = chase((brute) => {
      woken(brute)
      bursting(drumAt(5.5, 3.5), [brute])
    })
    expect(dry.lost).toBe(0)
    expect(wet.lost).toBeCloseTo(36, 6)
    expect(wet.walked / dry.walked).toBeCloseTo(0.6, 1)
  })

  it('ignores plating, from the front of a Shellback as from behind', () => {
    const front = spawnEnemy('shellback', 5.5, 7.5)
    front.facing = 0
    const back = spawnEnemy('shellback', 5.5, 9.5)
    back.facing = 0
    bursting(drumAt(5.5, 8.5), [front, back])
    expect(front.mind.brine).toBeGreaterThan(0)
    expect(back.mind.brine).toBeGreaterThan(0)
  })

  it('leaves the dead alone', () => {
    const dead = grubAt(6.0, 8.5)
    hitEnemy(dead, 1000, 0, 0, 0, mulberry32(1))
    bursting(drumAt(5.5, 8.5), [dead])
    expect(dead.mind.brine).toBe(0)
  })

  it('lays one puddle where the drum stood that dries in 6 seconds', () => {
    const puddles = bursting(drumAt(5.5, 8.5), [])
    expect(puddles.items).toHaveLength(1)
    expect(puddles.items[0]).toMatchObject({ x: 5.5, z: 8.5, life: 6, span: 6 })
  })

  it('splits once: a second burst brines and lays nothing', () => {
    const drum = drumAt(5.5, 8.5)
    const puddles = bursting(drum, [])
    const later = grubAt(6.0, 8.5)
    expect(burst({ level: hall, enemies: [later], puddles }, drum)).toBeNull()
    expect(later.mind.brine).toBe(0)
    expect(puddles.items).toHaveLength(1)
  })

  it('wakes a creature that had not noticed anything, and is heard across the room', () => {
    const near = grubAt(6.0, 8.5)
    const heard = grubAt(5.5, 16.5)
    bursting(drumAt(5.5, 8.5), [near, heard])
    expect(near.mind).toMatchObject({ noticed: true, state: 'chase' })
    expect(near.goalX).toBeCloseTo(5.5)
    expect(heard.mind.noticed).toBe(false)
    expect(heard.goalZ).toBeCloseTo(8.5)
  })
})

describe('a drum is hit by', () => {
  const rng = mulberry32(3)

  /** A sim in the hall with one drum in the open and the player two cells from it. */
  function sim(enemies: Enemy[] = []) {
    const world = buildSim(hall, rng, enemies)
    world.drums.items.push(drumAt(5.5, 8.5))
    world.player.x = 5.5
    world.player.z = 11.5
    world.player.yaw = 0
    world.arsenal = createArsenal()
    world.arsenal.ammo.fine = 100
    return world
  }

  /** Point the player's eye at the drum's middle from where it stands. */
  function aimAtDrum(world: ReturnType<typeof sim>) {
    const { player, drums } = world
    const middle = world.drums.cylinder(drums.items[0]).yMax / 2
    const flat = Math.hypot(drums.items[0].x - player.x, drums.items[0].z - player.z) * 4
    player.pitch = Math.atan2(middle - world.space.eyeY(EYE_HEIGHT), flat)
  }

  it('a grain, while a player standing within its reach takes nothing', () => {
    const world = sim([grubAt(6.0, 8.5)])
    world.player.z = 9.5
    aimAtDrum(world)
    const before = world.health.hp + world.health.armour
    expect(shoot(world, { autoAim: false })).toBe(true)
    expect(world.drums.items[0].split).toBe(true)
    expect(world.puddles.items).toHaveLength(1)
    expect(world.health.hp + world.health.armour).toBe(before)
  })

  it('a grain level with the eye, which the aim brings down onto it', () => {
    const world = sim()
    world.player.pitch = 0
    shoot(world, { autoAim: true })
    expect(world.drums.items[0].split).toBe(true)
  })

  it('a grain with Bank shot from seven cells off, level and aimed at it', () => {
    for (const autoAim of [true, false]) {
      const world = sim()
      expect(givePerk(world.arsenal, 'bounce')).toBe(true)
      world.player.z = 15.5
      world.player.pitch = 0
      if (!autoAim) aimAtDrum(world)
      shoot(world, { autoAim })
      expect(world.drums.items[0].split).toBe(true)
    }
  })

  it('a grain aimed at it while a creature stands behind a wall on the same line', () => {
    // The pillar cell at (11, 5) hides the grub from the player.
    for (const pitch of [0, null]) {
      const world = sim([grubAt(11.5, 3.5)])
      world.drums.items.splice(0, 1, drumAt(11.5, 8.5))
      world.player.x = 11.5
      if (pitch === null) aimAtDrum(world)
      else world.player.pitch = pitch
      shoot(world, { autoAim: true })
      expect(world.drums.items[0].split).toBe(true)
    }
  })

  it('a grain meant for a creature past it leaves the drum whole', () => {
    const grub = grubAt(5.5, 4.5)
    const world = sim([grub])
    world.player.pitch = 0
    const hp = grub.mind.hp
    shoot(world, { autoAim: true })
    expect(grub.mind.hp).toBeLessThan(hp)
    expect(world.drums.items[0].split).toBe(false)
  })

  it('the saw within reach, and not beyond it', () => {
    const world = sim()
    const saw = WEAPONS.saltsaw.melee!
    world.player.z = 8.5 + 0.85 / 8 + saw.reach + 0.5
    expect(
      cutDrums(
        { level: hall, enemies: [], puddles: world.puddles },
        world.drums,
        world.player,
        saw,
      ),
    ).toEqual([])
    world.player.z = 8.5 + 0.85 / 8 + saw.reach - 0.1
    const [split] = cutDrums(
      { level: hall, enemies: [], puddles: world.puddles },
      world.drums,
      world.player,
      saw,
    )
    expect(split.drum).toBe(world.drums.items[0])
  })

  it('a droplet of brine', () => {
    const world = sim()
    world.arsenal.owned.add('icemelter')
    world.arsenal.current = 'icemelter'
    world.arsenal.ammo.brine = 50
    aimAtDrum(world)
    for (let i = 0; i < 20 && !world.drums.items[0].split; i++) {
      shoot(world, { autoAim: false })
      for (let t = 0; t < 60 && !world.drums.items[0].split; t++) advance(world, new Set())
    }
    expect(world.drums.items[0].split).toBe(true)
  })

  it('a blast that reaches its edge with a clear line, and not one that does not', () => {
    const world = sim()
    const ctx = { level: hall, enemies: [], puddles: world.puddles }
    const edge = 0.85 / 8
    expect(blastDrums(ctx, world.drums, 5.5, 8.5 + edge + 2.6 + 0.1, 2.5)).toEqual([])
    expect(blastDrums(ctx, world.drums, 5.5, 8.5 + edge + 2.4, 2.5)).toHaveLength(1)
  })

  it('no blast through a wall, though its edge is in reach', () => {
    const world = sim()
    const ctx = { level: hall, enemies: [], puddles: world.puddles }
    // The pillar cell at (11, 5) stands between the drum and the blast.
    world.drums.items.splice(0, 1, drumAt(10.5, 5.5))
    expect(blastDrums(ctx, world.drums, 12.5, 5.5, 2.5)).toEqual([])
    expect(blastDrums(ctx, world.drums, 8.5, 5.5, 2.5)).toHaveLength(1)
  })

  it('a Slimebloat bursting where it stands', () => {
    const bloat = spawnEnemy('slimebloat', 6.2, 8.5)
    const world = sim([bloat])
    hitEnemy(bloat, 1000, 0, 0, 0, mulberry32(1))
    const events = updateCreatures(
      {
        level: hall,
        enemies: world.enemies,
        player: world.player,
        playerRadius: 0.35,
        health: world.health,
        globs: world.globs,
        rng: mulberry32(1),
      },
      1 / 60,
    )
    const death = events.find((e) => e.kind === 'death')
    expect(death && death.kind === 'death' && death.burst).toBeTruthy()
    if (death?.kind === 'death' && death.burst)
      burstDrums(
        { level: hall, enemies: world.enemies, puddles: world.puddles },
        world.drums,
        death.burst,
      )
    expect(world.drums.items[0].split).toBe(true)
  })

  it('has a top: a shot coming straight down meets it at its rim height', () => {
    const world = sim()
    const { x, z } = world.drums.cylinder(world.drums.items[0])
    const hit = shotDrum(world.drums, { x: x + 0.1, y: 2.2, z }, { x: 0, y: -1, z: 0 }, 10)
    expect(hit?.distance).toBeCloseTo(2.2 - 1.15, 6)
  })

  it('is no longer a target once split', () => {
    const world = sim()
    const eye = { x: 22, y: 2.2, z: 46 }
    const down = { x: 0, y: -0.1, z: -1 }
    expect(shotDrum(world.drums, eye, down, 80)).not.toBeNull()
    burst({ level: hall, enemies: [], puddles: world.puddles }, world.drums.items[0])
    expect(world.drums.candidates()).toEqual([])
    expect(shotDrum(world.drums, eye, down, 80)).toBeNull()
  })
})

describe('the scripted players and a drum', () => {
  /** One tick of `name` five cells from a drum with two grubs beside it. */
  function firstTick(name: 'explore' | 'bot') {
    const world = buildSim(hall, mulberry32(3), [grubAt(4.3, 8.5), grubAt(6.7, 8.5)])
    world.drums.items.push(drumAt(5.5, 8.5))
    world.player.x = 5.5
    world.player.z = 13.5
    const held = createTester(name).step(world)
    advance(world, held!)
    return world.drums.items[0].split
  }

  it('has the explore player pop it for two creatures in reach, and the bot leave it', () => {
    expect(firstTick('explore')).toBe(true)
    expect(firstTick('bot')).toBe(false)
  })
})

describe('the aim a drum gives', () => {
  const eyeY = 2.2
  const level = hall
  const world = buildSim(level, mulberry32(1), [])
  const drum = drumAt(5.5, 8.5)
  world.drums.items.push(drum)
  const from = { x: 22, z: 46 }

  const aim = (candidates: HitCandidate<unknown>[], pitch: number) => {
    const raw = aimDirection(0, pitch)
    return verticalAutoAim(from.x, eyeY, from.z, raw.x, raw.y, raw.z, candidates, 80, AUTOAIM_CONE)
  }

  it('brings a level shot that crosses a drum down onto it', () => {
    const dir = aim(world.drums.candidates(), 0)
    const t = rayCylinder(
      from.x,
      eyeY,
      from.z,
      dir.x,
      dir.y,
      dir.z,
      world.drums.candidates()[0].cylinder,
      80,
    )
    expect(t).not.toBeNull()
  })

  it('leaves a shot aimed at the ceiling alone', () => {
    expect(aim(world.drums.candidates(), 0.6).y).toBeCloseTo(aimDirection(0, 0.6).y, 9)
  })

  it('never draws a shot at a creature past the drum down onto the drum', () => {
    const beyond = grubAt(5.5, 4.5)
    const creature = [{ target: beyond, cylinder: enemyBody(beyond) }]
    const both = [...world.drums.candidates(), ...creature]
    // Level, so the creature is outside the cone and only the drum could help the aim.
    for (const pitch of [0, -0.02, 0.05]) {
      expect(aim(both, pitch)).toEqual(aim(creature, pitch))
    }
  })

  it('leaves a shot alone that passes over a low creature beyond it, rather than pulling it onto the nearer drum', () => {
    // Close enough that the creature is outside the cone and the shot is too high to count as in its
    // way, so nothing but the drum could help the aim: it must not.
    const low = [
      {
        target: grubAt(5.5, 10.0),
        cylinder: { x: from.x, z: from.z - 6, radius: 0.4, yMin: 0, yMax: 0.5 },
      },
    ]
    const near = world.drums.candidates()
    near[0].cylinder = { ...near[0].cylinder, x: from.x, z: from.z - 3 }
    const raw = aimDirection(0, 0.1)
    expect(aim(low, 0.1)).toEqual({ x: raw.x, y: raw.y, z: raw.z })
    expect(aim([...near, ...low], 0.1)).toEqual(aim(low, 0.1))
    expect(aim(near, 0.1).y).toBeLessThan(raw.y)
  })

  it('takes the creature, not the drum, when a creature is in the cone beyond it', () => {
    const beyond = grubAt(5.5, 7.4)
    const creature = [{ target: beyond, cylinder: enemyBody(beyond) }]
    const both = [...world.drums.candidates(), ...creature]
    expect(aim(both, -0.1)).toEqual(aim(creature, -0.1))
  })
})

function enemyBody(enemy: Enemy) {
  return {
    x: enemy.x * 4,
    z: enemy.z * 4,
    radius: enemy.def.radius * 4,
    yMin: 0,
    yMax: enemy.def.height * 4,
  }
}

describe('drums on a generated floor', () => {
  it('are the drums the picture draws, in the same order', () => {
    for (const source of FLOORS) {
      const level = parseLevel(source)
      const drawn = placeDecor(level, []).drums
      const kept = new Drums(level).items
      expect(kept).toHaveLength(drawn.length)
      drawn.forEach((site, i) => {
        expect(Math.floor(kept[i].x)).toBe(site.x)
        expect(Math.floor(kept[i].z)).toBe(site.z)
      })
    }
  })

  it('stand in no start room, hidden room or Matriarch nest, over many floors', () => {
    for (let index = 0; index < LEVELS.length; index++) {
      for (let seed = 1; seed <= 40; seed++) {
        const level = parseLevel(levelFor(createRun(seed, 1), index))
        const drums = new Drums(level).items
        for (const room of level.plan!.rooms) {
          const cells = new Set(room.cells)
          const inRoom = drums.filter((d) =>
            cells.has(Math.floor(d.z) * level.width + Math.floor(d.x)),
          )
          if (room.role === 'start' || room.role === 'secret') expect(inRoom).toEqual([])
          if (room.role === 'exit' && level.boss) expect(inRoom).toEqual([])
        }
      }
    }
  })
})

describe('inReach', () => {
  it('counts what a burst would brine', () => {
    const drum = drumAt(5.5, 8.5)
    expect(inReach(hall, drum, [grubAt(6.5, 8.5), grubAt(8.5, 8.5)])).toHaveLength(1)
  })
})

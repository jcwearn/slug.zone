import { mulberry32 } from '../engine/math.ts'
import type { Action } from '../engine/input.ts'
import { parseLevel } from '../world/level.ts'
import { CELLAR } from '../world/cellar.fixture.ts'
import { EYE_HEIGHT } from '../player/controller.ts'
import { selectWeapon } from '../weapons/arsenal.ts'
import { WEAPONS } from '../weapons/definitions.ts'
import { spawnEnemy, targetable, type Enemy } from '../enemies/enemy.ts'
import { advance, buildSim, closeIn, facing, shoot, type SimWorld } from '../sim/world.ts'

/** A small fight played the way a perk asks, with the perk and without it. */
export interface Trick {
  id: string
  perks: string[]
  weapons: string[]
  hold: string
  foes: [string, number, number, boolean?][]
  size?: [number, number]
  start?: [number, number]
  saved?: boolean
  act: (w: SimWorld, held: Set<Action>, h: Help) => void
  plain?: (w: SimWorld, held: Set<Action>, h: Help) => void
  stop?: (w: SimWorld) => boolean
}
interface Help {
  near: Enemy
  dist: number
  aim(e: { x: number; z: number; def?: { height?: number } }, part?: number): void
  shoot(): void
  all: Enemy[]
  t: number
  mem: { gun?: boolean }
}

const FIGHT = (_w: SimWorld, held: Set<Action>, h: Help) => {
  h.aim(h.near)
  held.add(Math.floor(h.t / 3) % 2 === 0 ? 'left' : 'right')
  h.shoot()
}
const BACKOFF = (_w: SimWorld, held: Set<Action>, h: Help) => {
  h.aim(h.near)
  held.add('back')
  held.add(Math.floor(h.t / 3) % 2 === 0 ? 'left' : 'right')
  h.shoot()
}
const swarm = (n: number, z: number, x = 9.5, gap = 1.2): [string, number, number][] =>
  Array.from({ length: n }, (_, i) => ['grub', x + (i - (n - 1) / 2) * gap, z])

export const TRICKS: Trick[] = [
  {
    id: 'packed',
    perks: ['packed'],
    weapons: ['saltshaker'],
    hold: 'saltshaker',
    saved: true,
    foes: [['spitter', 9.5, 9]],
    act: FIGHT,
  },
  {
    id: 'bounce',
    perks: ['bounce'],
    weapons: ['saltshaker'],
    hold: 'saltshaker',
    foes: [['shellback', 9.5, 5]],
    start: [9.5, 11],
    act: (w, held, h) => {
      const d = h.dist
      h.aim(h.near)
      w.player.yaw -= Math.asin(Math.min(0.95, 0.6 / d))
      w.player.pitch = 0
      if (d < 2.5) held.add('back')
      h.shoot()
    },
    plain: FIGHT,
  },
  {
    id: 'tail',
    perks: ['tail'],
    weapons: ['saltshaker'],
    hold: 'saltshaker',
    foes: [['brute', 9.5, 9, true]],
    act: FIGHT,
  },
  {
    id: 'rocksalt',
    perks: ['rocksalt'],
    weapons: ['grinder'],
    hold: 'grinder',
    foes: [
      ['grub', 2.5, 8],
      ['grub', 2.5, 6.8],
      ['grub', 2.5, 5.6],
      ['grub', 2.5, 4.4],
      ['spitter', 2.5, 3],
    ],
    size: [5, 19],
    start: [2.5, 13],
    act: (_w, _held, h) => {
      h.aim(h.near)
      h.shoot()
    },
  },
  {
    id: 'wallslam',
    perks: ['wallslam'],
    weapons: ['grinder'],
    hold: 'grinder',
    foes: [
      ['brute', 9.5, 2],
      ['grub', 8, 2],
      ['grub', 11, 2],
    ],
    start: [9.5, 5],
    act: (_w, _held, h) => {
      h.aim(h.near)
      h.shoot()
    },
  },
  {
    id: 'freecrank',
    perks: ['freecrank'],
    weapons: ['grinder'],
    hold: 'grinder',
    foes: [
      ['spitter', 8, 12.4],
      ['spitter', 11, 12.4],
      ['slimebloat', 9.5, 12],
      ['grub', 7, 12.6],
      ['grub', 12, 12.6],
    ],
    act: (_w, held, h) => {
      const big = h.all.filter((e) => e.def.hp >= 50)
      const at = h.dist < 1.2 || !big.length ? h.near : big[0]
      h.aim(at)
      held.add(Math.floor(h.t / 3) % 2 === 0 ? 'left' : 'right')
      h.shoot()
    },
  },
  {
    id: 'saltline',
    perks: ['saltline'],
    weapons: ['sprinkler'],
    hold: 'sprinkler',
    foes: swarm(10, 3, 5.5, 0.8),
    size: [11, 12],
    start: [5.5, 10.4],
    act: (w, _held, h) => {
      const cycle = h.t % 5
      if (cycle < 1.3) {
        w.player.yaw = Math.sin(cycle * 4.8) * 1.2
        w.player.pitch = -0.26
        h.shoot()
      } else {
        h.aim(h.near)
        h.shoot()
      }
    },
    plain: (_w, held, h) => {
      h.aim(h.near)
      held.add(Math.floor(h.t / 1.5) % 2 === 0 ? 'left' : 'right')
      h.shoot()
    },
  },
  {
    id: 'lawn',
    perks: ['lawn'],
    weapons: ['sprinkler'],
    hold: 'sprinkler',
    foes: Array.from(
      { length: 6 },
      (_, i) =>
        ['grub', 9.5 + Math.cos(i * 1.047) * 5, 9.5 + Math.sin(i * 1.047) * 5] as [
          string,
          number,
          number,
        ],
    ),
    start: [9.5, 9.5],
    act: (_w, _held, h) => {
      h.aim(h.near)
      h.shoot()
    },
  },
  {
    id: 'fanspray',
    perks: ['fanspray'],
    weapons: ['sprinkler'],
    hold: 'sprinkler',
    foes: swarm(6, 11),
    act: BACKOFF,
  },
  {
    id: 'pickled',
    perks: ['pickled'],
    weapons: ['icemelter', 'grinder'],
    hold: 'icemelter',
    foes: [
      ['brute', 8.6, 12],
      ['brute', 9.6, 11.6],
      ['shellback', 10.6, 12],
    ],
    plain: (w, held, h) => {
      selectWeapon(w.arsenal, 'grinder')
      FIGHT(w, held, h)
    },
    act: (w, held, h) => {
      const dry = h.all.filter((e) => e.mind.brine <= 0.9)
      if (h.mem.gun && h.near.mind.brine <= 0.1) h.mem.gun = false
      if (!h.mem.gun && dry.length === 0) h.mem.gun = true
      selectWeapon(w.arsenal, h.mem.gun ? 'grinder' : 'icemelter')
      h.aim(h.mem.gun ? h.near : (dry[0] ?? h.near))
      held.add(Math.floor(h.t / 3) % 2 === 0 ? 'left' : 'right')
      h.shoot()
    },
  },
  {
    id: 'puddles',
    perks: ['puddles'],
    weapons: ['icemelter'],
    hold: 'icemelter',
    foes: swarm(6, 6, 3.5, 0.8),
    size: [7, 19],
    start: [3.5, 15],
    act: (w, held, h) => {
      if (h.t < 1.5) {
        w.player.yaw = Math.sin(h.t * 4.2) * 0.5
        w.player.pitch = -0.2
      } else h.aim(h.near)
      if (h.dist < 2.5) held.add('back')
      h.shoot()
    },
    plain: BACKOFF,
  },
  {
    id: 'rot',
    perks: ['rot'],
    weapons: ['icemelter'],
    hold: 'icemelter',
    foes: swarm(6, 11),
    act: BACKOFF,
  },
  {
    id: 'saltmine',
    perks: ['saltmine'],
    weapons: ['saltlick', 'saltshaker'],
    hold: 'saltlick',
    foes: [
      ...swarm(4, 2).map(([a, , z], i) => [a, 2 + i, z] as [string, number, number]),
      ['brute', 3.5, 1.6],
    ],
    size: [7, 19],
    start: [3.5, 12],
    act: (w, held, h) => {
      if (w.arsenal.ammo.licks > 0 && h.t < 4.5) {
        w.player.yaw = [0.25, -0.25, 0][Math.min(2, Math.floor(h.t / 1.25))]
        w.player.pitch = -0.2
      } else {
        if (w.arsenal.ammo.licks <= 0) selectWeapon(w.arsenal, 'saltshaker')
        h.aim(h.near)
        held.add('back')
      }
      h.shoot()
    },
  },
  {
    id: 'crumble',
    perks: ['crumble'],
    weapons: ['saltlick', 'saltshaker'],
    hold: 'saltlick',
    foes: swarm(6, 9),
    act: (w, held, h) => {
      if (w.arsenal.ammo.licks <= 0 || h.dist < 2) selectWeapon(w.arsenal, 'saltshaker')
      BACKOFF(w, held, h)
    },
  },
  {
    id: 'saltjump',
    perks: ['saltjump'],
    weapons: ['saltlick', 'saltshaker'],
    hold: 'saltlick',
    foes: [
      ['brute', 9.5, 13.2],
      ['grub', 8, 13],
      ['grub', 11, 13],
    ],
    act: (w, held, h) => {
      if (w.arsenal.ammo.licks <= 0) selectWeapon(w.arsenal, 'saltshaker')
      BACKOFF(w, held, h)
    },
  },
  {
    id: 'pullcord',
    perks: ['pullcord'],
    weapons: ['saltsaw'],
    hold: 'saltsaw',
    foes: [
      ['spitter', 6, 5],
      ['spitter', 13, 5],
    ],
    act: (w, held, h) => {
      h.aim(h.near)
      if (closeIn(w, h.near, held).cutting) h.shoot()
    },
  },
  {
    id: 'guard',
    perks: ['guard'],
    weapons: ['saltsaw'],
    hold: 'saltsaw',
    foes: [
      ['spitter', 6, 5],
      ['spitter', 13, 5],
    ],
    act: (w, held, h) => {
      h.aim(h.near)
      closeIn(w, h.near, held)
      held.delete('run')
      h.shoot()
    },
  },
  {
    id: 'chilli',
    perks: ['chilli'],
    weapons: ['saltsaw'],
    hold: 'saltsaw',
    foes: swarm(6, 13.4),
    act: (w, held, h) => {
      h.aim(h.near)
      closeIn(w, h.near, held)
      h.shoot()
    },
  },
]

const ROUND = Array.from(
  { length: 8 },
  (_, i) =>
    ['grub', 9.5 + Math.cos(i * 0.785) * 6, 9.5 + Math.sin(i * 0.785) * 6] as [
      string,
      number,
      number,
    ],
)
/** Pairs, each played its way with both, with either and with neither. */
export const DUOS: Trick[] = [
  {
    id: 'lawn+saltline',
    perks: ['lawn', 'saltline'],
    weapons: ['sprinkler'],
    hold: 'sprinkler',
    foes: ROUND,
    start: [9.5, 9.5],
    act: (w, _held, h) => {
      h.aim(h.near)
      if (h.t < 2) w.player.pitch = -0.26
      h.shoot()
    },
  },
  {
    id: 'packed+bounce+tail',
    perks: ['packed', 'bounce', 'tail'],
    weapons: ['saltshaker'],
    hold: 'saltshaker',
    saved: true,
    foes: [['shellback', 9.5, 5]],
    start: [9.5, 11],
    act: (w, held, h) => {
      h.aim(h.near)
      if (w.arsenal.perks.has('bounce')) {
        w.player.yaw -= Math.asin(Math.min(0.95, 0.6 / h.dist))
        w.player.pitch = 0
      } else held.add(Math.floor(h.t / 3) % 2 === 0 ? 'left' : 'right')
      if (h.dist < 2.5) held.add('back')
      h.shoot()
    },
  },
  {
    id: 'pullcord+chilli',
    perks: ['pullcord', 'chilli'],
    weapons: ['saltsaw'],
    hold: 'saltsaw',
    foes: [
      ['spitter', 9.5, 9],
      ['grub', 8.6, 8.6],
      ['grub', 10.4, 8.6],
      ['grub', 9.5, 8],
      ['spitter', 9.2, 7.2],
    ],
    start: [9.5, 14],
    act: (w, held, h) => {
      h.aim(h.near)
      if (closeIn(w, h.near, held).cutting) h.shoot()
    },
  },
  {
    id: 'pickled+rocksalt',
    perks: ['pickled', 'rocksalt'],
    weapons: ['icemelter', 'grinder'],
    hold: 'icemelter',
    foes: [
      ['brute', 2.5, 9],
      ['brute', 2.5, 7.6],
      ['brute', 2.5, 6.2],
    ],
    size: [5, 19],
    start: [2.5, 13.5],
    act: (w, held, h) => {
      if (w.arsenal.perks.has('pickled')) {
        const dry = h.all.filter((e) => e.mind.brine <= 0.9)
        if (h.mem.gun && h.near.mind.brine <= 0.1) h.mem.gun = false
        if (!h.mem.gun && (dry.length === 0 || h.t > 6)) h.mem.gun = true
        selectWeapon(w.arsenal, h.mem.gun ? 'grinder' : 'icemelter')
        h.aim(h.mem.gun ? h.near : (dry[0] ?? h.near))
      } else {
        selectWeapon(w.arsenal, 'grinder')
        h.aim(h.near)
      }
      held.add('back')
      h.shoot()
    },
  },
  {
    id: 'puddles+rot',
    perks: ['rot', 'puddles'],
    weapons: ['icemelter'],
    hold: 'icemelter',
    foes: swarm(8, 6, 4.5, 0.8),
    size: [9, 19],
    start: [4.5, 15],
    act: (w, held, h) => {
      if (h.t < 1.2 && w.arsenal.perks.has('puddles')) {
        w.player.yaw = Math.sin(h.t * 4.2) * 0.5
        w.player.pitch = -0.2
      } else h.aim(h.near)
      if (h.dist < 2.5) held.add('back')
      h.shoot()
    },
  },
]
export function duos(seeds = 24) {
  return DUOS.map((t) => {
    const mean = (perks: string[]) => {
      const rs = Array.from({ length: seeds }, (_, i) => play({ ...t, plain: t.act }, perks, i + 1))
      const m = (f: (r: Played) => number) => rs.reduce((a, r) => a + f(r), 0) / seeds
      return {
        secs: +m((r) => r.secs).toFixed(2),
        hurt: +m((r) => r.hurt).toFixed(1),
        won: m((r) => +r.won),
      }
    }
    return {
      id: t.id,
      none: mean([]),
      each: t.perks.map((p): [string, ReturnType<typeof mean>] => [p, mean([p])]),
      both: mean(t.perks),
    }
  })
}

export interface Played {
  secs: number
  hurt: number
  shots: number
  won: boolean
}
export function play(t: Trick, perks: string[], seed: number) {
  const [gw, gd] = t.size ?? [19, 19]
  const level = parseLevel({
    ...CELLAR,
    grid: Array.from({ length: gd }, (_, z) =>
      z === 0 || z === gd - 1 ? '#'.repeat(gw) : '#' + '.'.repeat(gw - 2) + '#',
    ),
    entities: [{ type: 'player', x: t.start?.[0] ?? 9.5, z: t.start?.[1] ?? 15 }],
    ambushes: [],
  })
  const rng = mulberry32(seed)
  const foes = t.foes.map(([type, x, z]) => spawnEnemy(type, x, z))
  const w = buildSim(level, rng, foes)
  const { player, arsenal, health } = w
  health.hp = 10_000
  for (const id of ['saltshaker', ...t.weapons]) {
    arsenal.owned.add(id)
    const pool = WEAPONS[id].ammo
    if (pool) arsenal.ammo[pool] = arsenal.ammoMax[pool]
  }
  for (const id of perks) arsenal.perks.add(id)
  arsenal.current = t.hold
  if (t.saved) arsenal.saved = 5
  t.foes.forEach(([, , , away], i) => {
    const foe = foes[i]
    if (away) {
      foe.facing = facing(player.x, player.z, foe.x, foe.z)
      return
    }
    foe.facing = facing(foe.x, foe.z, player.x, player.z)
    foe.mind.state = 'alert'
    foe.mind.timer = foe.def.reactionTime + 1 / 60
    foe.mind.noticed = true
  })
  const held = new Set<Action>()
  const mem: { gun?: boolean } = {}
  const act = perks.length ? t.act : (t.plain ?? t.act)
  while (w.t < 60 && targetable(foes).length > 0) {
    const all = targetable(foes)
    const d = (e: { x: number; z: number }) => Math.hypot(e.x - player.x, e.z - player.z)
    const near = all.reduce((a, b) => (d(a) <= d(b) ? a : b))
    held.clear()
    const h: Help = {
      near,
      dist: d(near),
      all,
      t: w.t,
      mem,
      aim: (e) => {
        player.yaw = facing(player.x, player.z, e.x, e.z)
        const high = (((e as Enemy).def?.height ?? 0) * level.wallHeight) / 2
        player.pitch = Math.atan2(
          high - w.space.eyeY(EYE_HEIGHT),
          Math.max(0.01, d(e) * level.cellSize),
        )
      },
      shoot: () => {
        shoot(w, { autoAim: true })
      },
    }
    act(w, held, h)
    advance(w, held)
  }
  return { secs: w.t, hurt: w.damageTaken, shots: 0, won: targetable(foes).length === 0 }
}
export function compare(seeds = 24) {
  return TRICKS.map((t) => {
    const mean = (perks: string[]) => {
      const rs = Array.from({ length: seeds }, (_, i) => play(t, perks, i + 1))
      const m = (f: (r: Played) => number) => rs.reduce((a, r) => a + f(r), 0) / seeds
      return {
        secs: +m((r) => r.secs).toFixed(2),
        hurt: +m((r) => r.hurt).toFixed(1),
        won: m((r) => +r.won),
      }
    }
    return { id: t.id, plain: mean([]), perk: mean(t.perks) }
  })
}

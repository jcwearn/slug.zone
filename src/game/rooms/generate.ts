import { hasLineOfSight } from '../engine/collision.ts'
import { mulberry32 } from '../engine/math.ts'
import {
  isSolid,
  parseLevel,
  reachableFromStart,
  unreachableWalkableCells,
  type Level,
} from '../world/level.ts'
import { LOOKS, type Look } from '../world/levels/looks.ts'
import type {
  DoorPlan,
  EntitySpec,
  FloorPlan,
  LevelSource,
  PlannedCreature,
  Reward,
  RoomPlan,
} from '../world/types.ts'
import { dealer, CHAIN_REACH, GALLERY_APART, GUARD_REACH, type Card } from './cards.ts'
import { PIECES, PLACE_H, PLACE_W, type Piece } from './pieces.ts'

/**
 * A floor of rooms, laid out from hand-drawn pieces and filled from a budget.
 *
 * Everything here is a draw from one seeded stream, so a seed gives the same
 * floor every time. A layout that fails its checks is drawn again from the
 * same stream, which is why the seed alone still decides the result.
 *
 * Y is not touched: a floor is a grid like any other level's, and `cellSize`
 * stays the hand-built level's.
 */

/** The board, in places. A place is `PLACE_W` by `PLACE_H` cells with a wall between. */
const COLS = 3
const ROWS = 4
/** Empty cells round the board, so a wall can be drawn past the outermost room. */
const PAD = 3
/** The automap draws no more than this many cells either way. */
export const MAX_SIDE = 33

/** What a creature costs a room's budget. */
export const COST: Record<string, number> = {
  grub: 1,
  spitter: 2,
  slimebloat: 2,
  shellback: 3,
  brute: 4,
  clutch: 3,
}
/** The most of one kind in a room. */
const CAP: Record<string, number> = {
  grub: 6,
  spitter: 3,
  slimebloat: 2,
  shellback: 2,
  brute: 1,
  clutch: 1,
}
/** Rooms with this many creatures or more hold some back. */
export const WAVE_FROM = 5
/** The share of those that come first, the rest being the second wave. */
const FIRST_SHARE = 0.6
/** A look's budget is scaled by this before the double extra. */
const SCALE = 0.8
/** What the side rooms after the perk's pay. */
const SIDE_PAY: Reward = 'ammo'
/** Rooms on the way from the start to the exit, counting the exit, not the start. */
const PATH = 3
/** Where the way may run to if no room is that far from a way out: a door longer. */
const PATH_LONG = 4
const WEAPONS = ['grinder', 'sprinkler', 'icemelter', 'saltlick']

/** Headings tried when turning a creature from the doors it can be seen from. */
const FACINGS = 72
/** A turn from the way in counts for less than one from any other door, so it is favoured. */
const ENTRY_WEIGHT = 0.5

/** A layout that failed a check. Not an Error: a stack trace per rejected draw costs more than the draw. */
class Reject {
  why: string
  constructor(why: string) {
    this.why = why
  }
}

const pick = <T>(list: readonly T[], rng: () => number): T => list[Math.floor(rng() * list.length)]
const shuffle = <T>(list: readonly T[], rng: () => number): T[] => {
  const out = [...list]
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1))
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}

interface Bare {
  c: number
  r: number
  w: number
  h: number
  piece: string
  cells: [number, number][]
  role: RoomPlan['role']
  hops: number
  onPath: boolean
  /** The way out cannot be reached without passing through it. */
  must: boolean
}

export interface Floor {
  source: LevelSource
  plan: FloorPlan
}

/** Whether `to` can be reached from `from` over the links with room `without` taken away. */
function reaches(
  links: { a: number; b: number }[],
  from: number,
  to: number,
  without: number,
): boolean {
  const seen = new Set([from])
  const queue = [from]
  while (queue.length) {
    const i = queue.shift()!
    for (const l of links) {
      const j = l.a === i ? l.b : l.b === i ? l.a : -1
      if (j < 0 || j === without || seen.has(j)) continue
      seen.add(j)
      queue.push(j)
    }
  }
  return seen.has(to)
}

const toward = (fromX: number, fromZ: number, toX: number, toZ: number) =>
  Math.atan2(-(toX - fromX), -(toZ - fromZ))

function layout(rng: () => number, look: Look) {
  const owner = Array.from({ length: ROWS }, () => Array<number>(COLS).fill(-1))
  const rooms: Bare[] = []
  const fits = (c: number, r: number, w: number, h: number) => {
    if (c + w > COLS || r + h > ROWS) return false
    for (let z = r; z < r + h; z++)
      for (let x = c; x < c + w; x++) if (owner[z][x] >= 0) return false
    return true
  }
  const touching = (c: number, r: number, w: number, h: number) => {
    const near = new Set<number>()
    for (let z = r; z < r + h; z++)
      for (const x of [c - 1, c + w]) if ((owner[z]?.[x] ?? -1) >= 0) near.add(owner[z][x])
    for (let x = c; x < c + w; x++)
      for (const z of [r - 1, r + h]) if ((owner[z]?.[x] ?? -1) >= 0) near.add(owner[z][x])
    return near.size
  }
  let area = 0
  let big = 0
  const place = (c: number, r: number, w: number, h: number) => {
    for (let z = r; z < r + h; z++) for (let x = c; x < c + w; x++) owner[z][x] = rooms.length
    const piece: Piece = pick(PIECES[`${w}x${h}`], rng)
    rooms.push({
      c,
      r,
      w,
      h,
      piece: piece.name,
      cells: [],
      role: 'fight',
      hops: 0,
      onPath: false,
      must: false,
    })
    area += w * h
  }
  // The last room of a level with a boss is the biggest the board holds, drawn first so that it
  // has somewhere to stand whatever else follows.
  if (look.boss) {
    place(Math.floor(rng() * (COLS - 1)), Math.floor(rng() * (ROWS - 1)), 2, 2)
    rooms[0].piece = 'nest'
  }
  while (area < look.slots) {
    const options: [number, number, number, number, number][] = []
    for (const [w, h, weight] of [
      [1, 1, 6],
      [2, 1, 2],
      [1, 2, 2],
    ] as const) {
      if (area + w * h > look.slots || (w * h === 2 && big >= 2)) continue
      for (let r = 0; r < ROWS; r++)
        for (let c = 0; c < COLS; c++) {
          if (!fits(c, r, w, h)) continue
          const t = touching(c, r, w, h)
          if (rooms.length && !t) continue
          options.push([c, r, w, h, t <= 1 ? weight * 2 : weight])
        }
    }
    if (!options.length) throw new Reject('no room fits')
    let roll = rng() * options.reduce((a, o) => a + o[4], 0)
    const [c, r, w, h] = options.find((o) => (roll -= o[4]) <= 0) ?? options[0]
    if (w * h === 2) big++
    place(c, r, w, h)
  }
  return { owner, rooms }
}

/** Where each creature stands and which way it faces, for a floor already parsed. */
function stock(
  level: Level,
  rooms: Bare[],
  doors: { x: number; z: number; a: number; b: number }[],
  seal: { x: number; z: number },
  rng: () => number,
  look: Look,
) {
  const spots = [...doors.map((d) => [d.x, d.z] as const), [seal.x, seal.z] as const]
  const gaps = new Map<number, number>()
  const gap = (x: number, z: number) => {
    const key = z * level.width + x
    let known = gaps.get(key)
    if (known === undefined) {
      known = Infinity
      for (const [a, b] of spots) known = Math.min(known, Math.hypot(a - x, b - z))
      gaps.set(key, known)
    }
    return known
  }
  const clearRound = (x: number, z: number, reach = 1) => {
    for (let a = -reach; a <= reach; a++)
      for (let b = -reach; b <= reach; b++) if (isSolid(level, x + a, z + b)) return false
    return true
  }
  const nestRoom = pick(
    rooms.filter((q) => q.role === 'fight' && q.must),
    rng,
  )
  const deal = dealer(look.deck, (c) => shuffle(c, rng))
  const out = new Map<
    Bare,
    { first: PlannedCreature[]; second: string[]; drains: [number, number][]; used: Set<string> }
  >()
  let showcased = false
  for (const room of rooms) {
    if (room.role === 'start') continue
    let budget = Math.round(
      (look.budget * SCALE + (room.w * room.h > 1 ? 2 : 0)) * (0.85 + rng() * 0.3),
    )
    const list: string[] = []
    // Her room holds her and no one else: she lays her own.
    const boss = room.role === 'exit' && look.boss ? look.boss : null
    if (boss) {
      list.push(boss)
      budget = 0
    }
    if (room === nestRoom) {
      list.push('clutch')
      budget -= COST.clutch
    }
    // A side room is dealt a card; everything else is drawn from the budget.
    const card: Card | null = !room.onPath && !boss ? deal() : null
    if (card) {
      list.push(...card.creatures)
      budget = 0
    }
    // One room on the way is the level's showcase: its headliner in numbers, before the budget
    // fills what is left. It is the first such room in the layout's placement order.
    if (!showcased && room.onPath && room.role === 'fight' && room !== nestRoom && !boss) {
      showcased = true
      for (const type of look.showcase) {
        list.push(type)
        budget -= COST[type]
      }
    }
    // Three kinds a room, drawn by weight, so a room has a character.
    const kinds: string[] = []
    const KINDS = look.kinds
    const pool = Object.keys(KINDS)
    while (kinds.length < 3 && pool.length) {
      let roll = rng() * pool.reduce((a, k) => a + KINDS[k], 0)
      const at = pool.findIndex((k) => (roll -= KINDS[k]) <= 0)
      kinds.push(...pool.splice(at < 0 ? 0 : at, 1))
    }
    while (budget > 0) {
      const can = kinds.filter(
        (k) => COST[k] <= budget && list.filter((t) => t === k).length < CAP[k],
      )
      if (!can.length) break
      let roll = rng() * can.reduce((a, k) => a + KINDS[k], 0)
      const k = can.find((q) => (roll -= KINDS[q]) <= 0) ?? can[0]
      list.push(k)
      budget -= COST[k]
    }
    if (list.length === 0) list.push('grub')

    const used = new Set<string>()
    const placed: [number, number][] = []
    /**
     * Where a card wants its creatures, out of the cells free for one. A card's shape is the
     * point of it, so a chain or a guard that cannot take it in this room rejects the layout.
     */
    const byCard = (type: string, cells: [number, number][]): [number, number][] => {
      if (!card || !placed.length) return cells
      const nearest = (from: [number, number], within: number) => {
        const near = cells.filter(([x, z]) => Math.hypot(x - from[0], z - from[1]) <= within)
        // A card that cannot take its shape in this room is drawn again, not bent.
        if (!near.length) throw new Reject(`no place within ${within} of the ${card.card}'s anchor`)
        return near
      }
      if (card.card === 'chain' && type === 'slimebloat')
        return nearest(placed[placed.length - 1], CHAIN_REACH)
      if (card.card === 'guard' && type !== 'shellback') return nearest(placed[0], GUARD_REACH)
      if (card.card === 'gallery') {
        const away = (c: [number, number]) =>
          Math.min(...placed.map(([x, z]) => Math.hypot(x - c[0], z - c[1])))
        const far = cells.filter((c) => away(c) >= GALLERY_APART)
        if (far.length) return far
        const best = Math.max(...cells.map(away))
        return cells.filter((c) => away(c) === best)
      }
      return cells
    }
    const spot = (type: string): [number, number] => {
      // A Spitter backs away from the player, so it needs open floor behind it as much as a
      // charger needs open floor beside it: one placed against a wall is pinned there.
      const heavy = type === 'brute' || type === 'shellback' || type === 'spitter'
      const cells = room.cells.filter(
        ([x, z]) => !used.has(`${x},${z}`) && gap(x, z) > 2.5 && (!heavy || clearRound(x, z)),
      )
      if (!cells.length) throw new Reject(`no room for a ${type}`)
      // The Matriarch is wider than a cell and walks a map of her own: she stands where five by
      // five cells are open, as far from every door as the room allows.
      const roomy = type === boss ? cells.filter(([x, z]) => clearRound(x, z, 2)) : []
      if (type === boss && !roomy.length) throw new Reject('no ground for the boss')
      const c =
        type === 'clutch' || type === boss
          ? (type === boss ? roomy : cells).reduce((a, b) =>
              gap(b[0], b[1]) > gap(a[0], a[1]) ? b : a,
            )
          : pick(byCard(type, cells), rng)
      used.add(`${c[0]},${c[1]}`)
      placed.push(c)
      return c
    }
    const split = list.length >= WAVE_FROM ? Math.ceil(list.length * FIRST_SHARE) : list.length
    const order = list[0] === 'clutch' || boss || card ? list : shuffle(list, rng)
    const first = order.slice(0, split).map((type): PlannedCreature => {
      const [x, z] = spot(type)
      return { type, x: x + 0.5, z: z + 0.5 }
    })
    const second = order.slice(split)
    // Only a room with a second wave has drains: a grate that never bubbles teaches the wrong ones.
    const drains = second.length
      ? shuffle(
          room.cells.filter(
            ([x, z]) => gap(x, z) > 2 && clearRound(x, z) && !used.has(`${x},${z}`),
          ),
          rng,
        ).slice(0, 3)
      : []
    if (second.length && drains.length === 0) throw new Reject('no drain')

    // Where the chest stands is settled with the rewards, below, clear of these.
    out.set(room, { first, second, drains, used })
  }
  return { out, gap, clearRound }
}

/**
 * Turn each creature from the doors it can be seen from.
 *
 * A player who opens a door stands in the doorway and sees what the doorway
 * sees. A creature that looks back at the door notices that player on the
 * first tick, before it has done anything the player could watch.
 */
function faceAway(
  level: Level,
  creature: PlannedCreature,
  doors: { x: number; z: number; entry: boolean }[],
): number | undefined {
  const bearings: { at: number; entry: boolean }[] = []
  for (const door of doors) {
    // The mouth of the doorway: a step into the room, which is where the leaf stands open.
    const mouth = mouthOf(level, door, creature)
    if (!mouth) continue
    if (!hasLineOfSight(level, creature.x, creature.z, mouth.x, mouth.z)) continue
    // Where the player stands in the open doorway, not the cell in front of it: a step to the side swings a near creature's bearing a long way.
    bearings.push({
      at: toward(creature.x, creature.z, door.x + 0.5, door.z + 0.5),
      entry: door.entry,
    })
  }
  if (bearings.length === 0) return undefined
  // The heading farthest from the nearest of those doors, with the door the
  // player comes in by counting double. With two or three doors a mean points
  // sideways at one of them, inside a Grub's cone; the way in is the one a
  // player stands in first, so it is the one to be turned from.
  const apart = (a: number, b: number) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)))
  let best = 0
  let room = -1
  for (let k = 0; k < FACINGS; k++) {
    const heading = (k / FACINGS) * Math.PI * 2
    const clear = Math.min(
      ...bearings.map((b) => apart(heading, b.at) * (b.entry ? ENTRY_WEIGHT : 1)),
    )
    if (clear > room) {
      room = clear
      best = heading
    }
  }
  return best
}

/** The cell beside a door on the creature's own side of it. */
function mouthOf(
  level: Level,
  door: { x: number; z: number },
  creature: { x: number; z: number },
): { x: number; z: number } | null {
  let best: { x: number; z: number } | null = null
  let nearest = Infinity
  for (const [dx, dz] of [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ]) {
    const x = door.x + dx
    const z = door.z + dz
    if (isSolid(level, x, z)) continue
    const d = Math.hypot(x + 0.5 - creature.x, z + 0.5 - creature.z)
    if (d < nearest) {
      nearest = d
      best = { x: x + 0.5, z: z + 0.5 }
    }
  }
  return best
}

interface Hidden {
  /** The hidden wall, the step through it, and the room behind it. */
  x: number
  z: number
  dx: number
  dz: number
  from: number
  cells: [number, number][]
  chest: [number, number]
}

/** The box round everything that is not void. */
function extent(g: string[][]): { x0: number; x1: number; z0: number; z1: number } {
  let x0 = g[0].length
  let x1 = 0
  let z0 = g.length
  let z1 = 0
  g.forEach((row, z) =>
    row.forEach((ch, x) => {
      if (ch === ' ') return
      x0 = Math.min(x0, x)
      x1 = Math.max(x1, x)
      z0 = Math.min(z0, z)
      z1 = Math.max(z1, z)
    }),
  )
  return { x0, x1, z0, z1 }
}

/** Rooms behind a hidden wall, across the wall by into the ground. */
const HIDDEN_SIZES: readonly (readonly [number, number])[] = [
  [5, 4],
  [5, 3],
  [4, 4],
  [4, 3],
  [3, 4],
  [3, 3],
]

/**
 * Dig a room into the empty ground behind a room's wall and hide the way in. Draws from its own
 * stream, so a floor with one is the same floor otherwise. Null where no wall has the ground.
 */
function hide(g: string[][], rooms: Bare[], rng: () => number, look: Look): Hidden | null {
  const { x0, x1, z0, z1 } = extent(g)
  for (const [across, deep] of shuffle(HIDDEN_SIZES, rng)) {
    const found: (Hidden & { ring: [number, number][] })[] = []
    rooms.forEach((room, from) => {
      // The way out never needs the wall, so only a room the player can skip hides one.
      if (room.onPath) return
      for (const [fx, fz] of room.cells) {
        for (const [dx, dz] of [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ]) {
          // `k` steps out through the wall, `s` steps along it.
          const at = (k: number, s: number) => g[fz + dz * k + dx * s]?.[fx + dx * k + dz * s]
          // A flat stretch of wall with open floor along it.
          if ([-1, 0, 1].some((s) => at(0, s) !== '.' || at(1, s) !== '#')) continue
          for (let shift = 1; shift < across - 1; shift++) {
            const cells: [number, number][] = []
            const ring: [number, number][] = []
            let ok = true
            for (let k = 1; k <= deep + 2 && ok; k++)
              for (let s = -1; s <= across; s++) {
                const side = s - shift
                const ch = at(k, side)
                const x = fx + dx * k + dz * side
                const z = fz + dz * k + dx * side
                const inside = k >= 2 && k <= deep + 1 && s >= 0 && s < across
                if (ch === undefined || (inside ? ch !== ' ' : ch !== ' ' && ch !== '#')) {
                  ok = false
                  break
                }
                if (
                  Math.max(x, x1) - Math.min(x, x0) >= MAX_SIDE ||
                  Math.max(z, z1) - Math.min(z, z0) >= MAX_SIDE
                ) {
                  ok = false
                  break
                }
                if (inside) cells.push([x, z])
                else if (ch === ' ') ring.push([x, z])
              }
            if (!ok) continue
            const mid = Math.floor(across / 2) - shift
            found.push({
              x: fx + dx,
              z: fz + dz,
              dx,
              dz,
              from,
              cells,
              ring,
              chest: [fx + dx * (deep + 0) + dz * mid, fz + dz * (deep + 0) + dx * mid],
            })
          }
        }
      }
    })
    if (!found.length) continue
    const at = pick(found, rng)
    for (const [x, z] of at.ring) g[z][x] = look.second === 'brick' ? '#' : '%'
    for (const [x, z] of at.cells) g[z][x] = '.'
    g[at.z][at.x] = 'S'
    return at
  }
  return null
}

function draw(
  rng: () => number,
  look: Look,
  weapons: readonly string[],
  secrets: (() => number) | null,
): { source: LevelSource; plan: FloorPlan } {
  const { owner, rooms } = layout(rng, look)
  const W = PAD * 2 + COLS * (PLACE_W + 1) + 1
  const H = PAD * 2 + ROWS * (PLACE_H + 1) + 1
  const g = Array.from({ length: H }, () => Array<string>(W).fill(' '))
  for (const room of rooms) {
    const x0 = PAD + room.c * (PLACE_W + 1)
    const z0 = PAD + room.r * (PLACE_H + 1)
    const w = room.w * (PLACE_W + 1) + 1
    const h = room.h * (PLACE_H + 1) + 1
    for (let z = z0; z < z0 + h; z++)
      for (let x = x0; x < x0 + w; x++) if (g[z][x] === ' ') g[z][x] = '#'
    let rows = PIECES[`${room.w}x${room.h}`].find((p) => p.name === room.piece)!.rows
    if (rng() < 0.5) rows = [...rows].reverse()
    if (rng() < 0.5) rows = rows.map((row) => [...row].reverse().join(''))
    rows.forEach((row, z) =>
      [...row].forEach((ch, x) => {
        g[z0 + 1 + z][x0 + 1 + x] = ch
        if (ch === '.') room.cells.push([x0 + 1 + x, z0 + 1 + z])
      }),
    )
  }

  // Where two rooms touch, one door, in a spot that has floor on both sides.
  const roomAtCell = (cx: number, cz: number) =>
    owner[Math.floor((cz - PAD) / (PLACE_H + 1))]?.[Math.floor((cx - PAD) / (PLACE_W + 1))] ?? -1
  const pairs = new Map<string, [number, number][]>()
  for (let z = PAD; z < H - PAD; z++)
    for (let x = PAD; x < W - PAD; x++)
      for (const [dx, dz] of [
        [1, 0],
        [0, 1],
      ]) {
        if (g[z][x] !== '#') continue
        const onV = (x - PAD) % (PLACE_W + 1) === 0
        const onH = (z - PAD) % (PLACE_H + 1) === 0
        if (dx ? !onV || onH : !onH || onV) continue
        if (g[z - dz]?.[x - dx] !== '.' || g[z + dz]?.[x + dx] !== '.') continue
        const a = roomAtCell(x - dx, z - dz)
        const b = roomAtCell(x + dx, z + dz)
        if (a < 0 || b < 0 || a === b) continue
        const key = `${Math.min(a, b)}-${Math.max(a, b)}`
        pairs.set(key, [...(pairs.get(key) ?? []), [x, z]])
      }
  const links: { a: number; b: number; x: number; z: number }[] = []
  const join = (key: string) => {
    const [a, b] = key.split('-').map(Number)
    const [x, z] = pick(pairs.get(key)!, rng)
    links.push({ a, b, x, z })
  }
  const group = rooms.map((_, i) => i)
  const find = (i: number): number => (group[i] === i ? i : find(group[i]))
  const spare: string[] = []
  for (const key of shuffle([...pairs.keys()], rng)) {
    const [a, b] = key.split('-').map(Number)
    if (find(a) === find(b)) {
      spare.push(key)
      continue
    }
    group[find(a)] = find(b)
    join(key)
  }
  if (new Set(rooms.map((_, i) => find(i))).size > 1) throw new Reject('rooms apart')
  if (spare.length && rng() < 0.6) join(spare[0])

  const near = (i: number) => links.flatMap((l) => (l.a === i ? [l.b] : l.b === i ? [l.a] : []))
  const hops = (from: number) => {
    const d = rooms.map(() => -1)
    d[from] = 0
    const queue = [from]
    while (queue.length) {
      const i = queue.shift()!
      for (const j of near(i))
        if (d[j] < 0) {
          d[j] = d[i] + 1
          queue.push(j)
        }
    }
    return d
  }

  // The way out leaves through an outer wall with open air beyond it.
  const outs = new Map<number, [number, number, number, number][]>()
  rooms.forEach((room, i) => {
    for (const [x, z] of room.cells)
      for (const [dx, dz] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ]) {
        const at = (k: number, s = 0) => g[z + dz * k + dx * s]?.[x + dx * k + dz * s]
        if (
          at(1) === '#' &&
          at(2) === ' ' &&
          at(3) === ' ' &&
          at(2, 1) === ' ' &&
          at(2, -1) === ' '
        ) {
          outs.set(i, [...(outs.get(i) ?? []), [x, z, dx, dz]])
        }
      }
  })
  // Three doors from the start to the way out, or four where no room is three away.
  const ends: [number, number][] = []
  const longer: [number, number][] = []
  for (const exit of outs.keys()) {
    if (look.boss && exit !== 0) continue
    const d = hops(exit)
    d.forEach((k, start) => {
      if (rooms[start].w * rooms[start].h !== 1) return
      if (k === PATH) ends.push([start, exit])
      else if (k === PATH_LONG) longer.push([start, exit])
    })
  }
  if (!ends.length && !longer.length) throw new Reject('too short a way')
  const [start, exit] = pick(ends.length ? ends : longer, rng)
  const fromStart = hops(start)
  const fromExit = hops(exit)
  rooms.forEach((q, i) => {
    q.hops = fromStart[i]
    q.onPath = fromStart[i] + fromExit[i] === fromStart[exit]
  })
  rooms[start].role = 'start'
  rooms[exit].role = 'exit'
  // A second way round (the spare link) makes the rooms of the first way optional, and the
  // clutch and the weapon chest must be somewhere the player cannot miss.
  rooms.forEach((q, i) => {
    q.must = i !== start && i !== exit && !reaches(links, start, exit, i)
  })
  if (!rooms.some((q) => q.must && q.role === 'fight')) throw new Reject('no room the way needs')
  const side = rooms.filter((q) => !q.onPath)
  if (side.length < 2) throw new Reject('no side rooms')

  const [ex, ez, dx, dz] = pick(outs.get(exit)!, rng)
  for (let z = -1; z <= 1; z++)
    for (let x = -1; x <= 1; x++)
      if (g[ez + dz * 2 + z][ex + dx * 2 + x] === ' ') g[ez + dz * 2 + z][ex + dx * 2 + x] = '='
  g[ez + dz][ex + dx] = '|'
  g[ez + dz * 2][ex + dx * 2] = 'X'
  for (const l of links) g[l.z][l.x] = 'D'
  // The frame a floor without a hidden room is cropped to. The player's start is picked in it,
  // whatever the hidden room does to the crop: ties in the room's middle round by the cells'
  // coordinates, so picking after a shift moved the start on 41 of 5,000 floors.
  const base = extent(g)
  const hidden = secrets ? hide(g, rooms, secrets, look) : null
  const { x0, x1, z0, z1 } = extent(g)
  if (x1 - x0 >= MAX_SIDE || z1 - z0 >= MAX_SIDE) throw new Reject('past the automap')
  for (const room of rooms) room.cells = room.cells.map(([x, z]) => [x - x0, z - z0])
  for (const l of links) {
    l.x -= x0
    l.z -= z0
  }
  const seal = { x: ex + dx - x0, z: ez + dz - z0 }
  if (hidden) {
    hidden.x -= x0
    hidden.z -= z0
    hidden.cells = hidden.cells.map(([x, z]) => [x - x0, z - z0])
    hidden.chest = [hidden.chest[0] - x0, hidden.chest[1] - z0]
  }

  const source: LevelSource = {
    id: look.id,
    name: look.name,
    music: look.music,
    cellSize: look.cellSize,
    wallHeight: look.wallHeight,
    floorTex: look.floorTex,
    ceilingTex: look.ceilingTex,
    fog: look.fog,
    par: look.par,
    boss: look.boss,
    legend: {
      '#': { wall: 'brick' },
      '=': { wall: 'metal' },
      '%': { wall: look.second },
      '.': { floor: true },
      ' ': { void: true },
      D: { door: {} },
      S: { door: { secret: true } },
      '|': { door: { seal: true } },
      X: { exit: true },
    },
    grid: g.slice(z0, z1 + 1).map((row) => row.slice(x0, x1 + 1).join('')),
    entities: [],
  }
  const first = rooms[start].cells.map(([x, z]): [number, number] => [
    x + x0 - base.x0,
    z + z0 - base.z0,
  ])
  const mid = first.reduce(
    (a, [x, z]) => [a[0] + x / first.length, a[1] + z / first.length],
    [0, 0],
  )
  const [bx, bz] = first.reduce((a, b) =>
    Math.hypot(b[0] - mid[0], b[1] - mid[1]) < Math.hypot(a[0] - mid[0], a[1] - mid[1]) ? b : a,
  )
  const at = [bx + base.x0 - x0, bz + base.z0 - z0]
  const way = links.find((l) => l.a === start || l.b === start)!
  source.entities = [
    {
      type: 'player',
      x: at[0] + 0.5,
      z: at[1] + 0.5,
      angle: toward(at[0], at[1], way.x, way.z),
    },
  ]
  const level = parseLevel(source)

  const stocked = stock(level, rooms, links, seal, rng, look)

  // What pays out. The farthest side room holds a perk, and so does the last room.
  const fights = rooms.filter((q) => q.role !== 'start')
  const sides = shuffle(
    fights.filter((q) => !q.onPath),
    rng,
  ).sort((a, b) => b.hops - a.hops)
  const ways = shuffle(
    fights.filter((q) => q.onPath && q.role === 'fight'),
    rng,
  ).sort((a, b) => Number(b.must) - Number(a.must))
  const reward = new Map<Bare, Reward>()
  reward.set(sides[0], 'perk')
  // The way out of the last level is the Matriarch's room, and winning is what she pays.
  if (!look.boss) reward.set(rooms[exit], 'perk')
  if (ways.length) reward.set(ways[0], 'weapon')
  // No crate holds health: it is bought by giving an item up. Armour and ammo take its place.
  const rest: Reward[] = ['armour', 'ammo', 'armour', 'armour', 'ammo']
  for (const room of ways.slice(1)) {
    const r = rest.shift()
    if (r) reward.set(room, r)
  }
  // The rest of the side rooms pay ammo: armour in its place cost twenty points of explore
  // finishes, because the last level runs short of ammo.
  for (const room of sides.slice(1)) reward.set(room, SIDE_PAY)

  const plans: RoomPlan[] = rooms.map((room, id) => {
    const got = stocked.out.get(room)
    const paid = reward.get(room) ?? null
    let chest: RoomPlan['chest'] = null
    if (paid) {
      const used = got?.used ?? new Set<string>()
      // Nearest the middle, in the frame of a floor without a hidden room, so a tie rounds as it did.
      const centre = room.cells.reduce(
        (a, [x, z]) => [
          a[0] + (x + x0 - base.x0) / room.cells.length,
          a[1] + (z + z0 - base.z0) / room.cells.length,
        ],
        [0, 0],
      )
      const away = ([x, z]: [number, number]) =>
        Math.hypot(x + x0 - base.x0 - centre[0], z + z0 - base.z0 - centre[1])
      const open = room.cells
        .filter(
          ([x, z]) =>
            !used.has(`${x},${z}`) &&
            stocked.clearRound(x, z) &&
            stocked.gap(x, z) > 1.5 &&
            !(got?.drains ?? []).some(([a, b]) => a === x && b === z),
        )
        .sort((a, b) => away(a) - away(b))
      if (!open.length) throw new Reject('no place for a chest')
      chest = { x: open[0][0], z: open[0][1] }
    }
    return {
      id,
      role: room.role,
      onPath: room.onPath,
      hops: room.hops,
      cells: room.cells.map(([x, z]) => z * level.width + x),
      doors: [],
      first: got?.first ?? [],
      second: got?.second ?? [],
      drains: (got?.drains ?? []).map(([x, z]) => ({ x, z })),
      chest,
      reward: paid,
    }
  })
  const doorPlans: DoorPlan[] = links.map((l, i) => {
    plans[l.a].doors.push(i)
    plans[l.b].doors.push(i)
    return { x: l.x, z: l.z, a: l.a, b: l.b }
  })

  if (hidden) {
    plans.push({
      id: plans.length,
      role: 'secret',
      onPath: false,
      hops: rooms[hidden.from].hops + 1,
      cells: hidden.cells.map(([x, z]) => z * level.width + x),
      doors: [],
      first: [],
      second: [],
      drains: [],
      chest: { x: hidden.chest[0], z: hidden.chest[1] },
      reward: secrets!() < 0.5 ? 'ammo' : 'armour',
    })
  }

  // Turn the first wave away from the doors it can be seen from.
  for (const room of plans) {
    const doorsOf = room.doors.map((i) => {
      const door = doorPlans[i]
      const other = rooms[door.a === room.id ? door.b : door.a]
      return { x: door.x, z: door.z, entry: other.hops < room.hops }
    })
    for (const c of room.first) c.angle = faceAway(level, c, doorsOf)
  }

  const plan: FloorPlan = {
    rooms: plans,
    doors: doorPlans,
    start,
    exit,
    seal,
    weapons: [...weapons],
    ...(hidden
      ? {
          secret: {
            x: hidden.x,
            z: hidden.z,
            dx: hidden.dx,
            dz: hidden.dz,
            from: hidden.from,
            room: plans.length - 1,
          },
        }
      : {}),
  }
  source.plan = plan
  source.entities = [
    source.entities[0],
    ...plans.flatMap((room) =>
      room.first.map((c): EntitySpec => ({
        type: c.type,
        x: c.x,
        z: c.z,
        angle: c.angle,
        room: room.id,
      })),
    ),
  ]
  return { source, plan }
}

/** What is wrong with a floor, in words. Empty is a floor that can be played. */
export function faults(source: LevelSource): string[] {
  const level = parseLevel(source)
  const out: string[] = []
  const seen = reachableFromStart(level)
  if (!level.cells.some((c, i) => c.exit && seen.has(i))) out.push('cannot be finished')
  if (unreachableWalkableCells(level).length) out.push('floor nobody can reach')
  if (level.width > MAX_SIDE || level.height > MAX_SIDE) out.push('past the automap')
  return out
}

const TRIES = 5000

/** The weapons a run's chests hand out, in order: three of the four, the fourth never appears. */
export function chestWeapons(runSeed: number): string[] {
  return shuffle(WEAPONS, mulberry32((Math.imul(runSeed >>> 0, 104729) + 3) >>> 0)).slice(0, 3)
}

/**
 * One level of a run, from that level's seed. The same seed gives the same
 * floor, and a floor that fails its checks is drawn again from the same stream.
 * `weapons` is the run's list, in the order its chests give them out.
 */
export function generateLevel(
  index: number,
  seed: number,
  weapons: readonly string[] = WEAPONS,
  /** Off draws the floor a seed gave before hidden rooms: the one every other check compares to. */
  hideRoom = true,
): Floor {
  const look = LOOKS[index]
  const rng = mulberry32((Math.imul(seed >>> 0, 7919) + 17) >>> 0)
  const secrets = mulberry32((Math.imul(seed >>> 0, 6007) + 41) >>> 0)
  for (let attempt = 0; attempt < TRIES; attempt++) {
    try {
      const floor = draw(rng, look, weapons, hideRoom ? secrets : null)
      if (faults(floor.source).length === 0) return floor
    } catch (error) {
      if (!(error instanceof Reject)) throw error
    }
  }
  throw new Error(`no floor for level ${index + 1} seed ${seed} in ${TRIES} draws`)
}

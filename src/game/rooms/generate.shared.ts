import { describe, expect, it } from 'vitest'
import { PLAYER_RADIUS } from '../engine/collision.ts'
import { cellAt, reachableFromStart, unreachableWalkableCells, parseLevel } from '../world/level.ts'
import { LEVELS } from '../world/levels/index.ts'
import { ENEMIES } from '../enemies/definitions.ts'
import { GUARD_REACH } from './cards.ts'
import { generateLevel, WAVE_FROM } from './generate.ts'
import type { FloorPlan, RoomPlan } from '../world/types.ts'
import { mixOf } from './mix.ts'

/**
 * A generated level over a thousand seeds: the "done when" of the rooms plan
 * and of the plan that took the other four levels from hand to generator. Each
 * check reads the floor back from the grid and the plan rather than from the
 * generator's own bookkeeping, which is what lets it fail on a floor the
 * generator thought was fine. One file a level, so the five run side by side.
 */

/** The most cells either way the automap draws at its 2 pixel floor; see CLAUDE.md. */
const AUTOMAP_SIDE = 33
/** The plan's budget for drawing one level, on a machine with the suite running beside it. */
const GENERATE_MS = 100
const SEEDS = Array.from({ length: 1000 }, (_, i) => i + 1)
const sideRooms = (rooms: RoomPlan[]) => rooms.filter((r) => r.role === 'fight' && !r.onPath)

/** Whether taking this room off the floor leaves the exit out of reach of the start, by the doors. */
function cutsTheWay(plan: FloorPlan, room: number): boolean {
  const seen = new Set([plan.start])
  const queue = [plan.start]
  while (queue.length) {
    const at = queue.shift()!
    for (const door of plan.doors) {
      const next = door.a === at ? door.b : door.b === at ? door.a : -1
      if (next < 0 || next === room || seen.has(next)) continue
      seen.add(next)
      queue.push(next)
    }
  }
  return !seen.has(plan.exit)
}

export function describeGenerated(index: number): void {
  const look = LEVELS[index]
  const started = performance.now()
  const floors = SEEDS.map((seed) => ({ seed, ...generateLevel(index, seed) }))
  const meanMs = (performance.now() - started) / SEEDS.length

  describe(`the generated ${look.id}`, () => {
    it('can be finished from the start on every seed', () => {
      for (const { seed, source } of floors) {
        const level = parseLevel(source)
        const seen = reachableFromStart(level)
        const exits = level.cells.filter((c) => c.exit)
        expect(
          exits.some((c) => seen.has(c.z * level.width + c.x)),
          `seed ${seed}`,
        ).toBe(true)
      }
    })

    it('strands no floor', () => {
      for (const { seed, source } of floors) {
        expect(unreachableWalkableCells(parseLevel(source)), `seed ${seed}`).toEqual([])
      }
    })

    it('fits the automap', () => {
      for (const { seed, source } of floors) {
        const level = parseLevel(source)
        expect(Math.max(level.width, level.height), `seed ${seed}`).toBeLessThanOrEqual(
          AUTOMAP_SIDE,
        )
      }
    })

    it('repeats exactly for a seed, and differs between seeds', () => {
      for (const seed of SEEDS.slice(0, 40)) {
        expect(generateLevel(index, seed).source).toEqual(generateLevel(index, seed).source)
      }
      expect(new Set(floors.map((f) => f.source.grid.join('\n'))).size).toBeGreaterThan(900)
      // Generating a floor twice over is slow enough to pass the default five seconds
      // when the whole suite shares the machine.
    }, 30_000)

    it('pays out every side room, and has at least two', () => {
      for (const { seed, plan } of floors) {
        const sides = sideRooms(plan.rooms)
        expect(sides.length, `seed ${seed}`).toBeGreaterThanOrEqual(2)
        for (const room of sides) {
          expect(room.chest, `seed ${seed} room ${room.id}`).not.toBeNull()
          expect(room.reward, `seed ${seed} room ${room.id}`).not.toBeNull()
        }
      }
    })

    it("deals every side room one card of the level's deck, and fewer than a third hold a single creature", () => {
      const cards = look.deck.map((c) => [...c.creatures].sort().join())
      let rooms = 0
      let single = 0
      for (const { seed, plan } of floors) {
        for (const room of sideRooms(plan.rooms)) {
          const held = [...room.first.map((c) => c.type), ...room.second].sort().join()
          expect(cards, `seed ${seed} room ${room.id}`).toContain(held)
          rooms++
          if (room.first.length + room.second.length === 1) single++
        }
      }
      expect(single / rooms).toBeLessThan(1 / 3)
    })

    it("stands a chain's Slimebloats and a guard's Grubs within reach of each other", () => {
      const near = (a: { x: number; z: number }, b: { x: number; z: number }) =>
        Math.hypot(a.x - b.x, a.z - b.z)
      let chains = 0
      let guards = 0
      for (const { seed, plan } of floors) {
        for (const room of sideRooms(plan.rooms)) {
          const bloats = room.first.filter((c) => c.type === 'slimebloat')
          if (bloats.length > 1) {
            chains++
            for (const b of bloats.slice(1)) {
              const closest = Math.min(...bloats.filter((o) => o !== b).map((o) => near(b, o)))
              expect(closest, `seed ${seed} room ${room.id}`).toBeLessThanOrEqual(
                ENEMIES.slimebloat.deathBurst!.radius,
              )
            }
          }
          const shell = room.first.find((c) => c.type === 'shellback')
          if (shell) {
            guards++
            for (const g of room.first.filter((c) => c.type === 'grub'))
              expect(near(shell, g), `seed ${seed} room ${room.id}`).toBeLessThanOrEqual(
                GUARD_REACH,
              )
          }
        }
      }
      expect(chains + guards).toBeGreaterThan(0)
    })

    it('holds no health in any crate: it is bought by giving an item up', () => {
      const paid = new Set(['ammo', 'armour', 'weapon', 'perk'])
      for (const { seed, plan } of floors) {
        for (const room of plan.rooms) {
          if (room.reward) expect(paid.has(room.reward), `seed ${seed} room ${room.id}`).toBe(true)
        }
      }
    })

    it('leaves the player a way round every crate, with no doorway or exit beside one', () => {
      // A crate stops the player, so it must never stand in the way. Every cell round one is open
      // floor that is neither a doorway nor the exit, and the crate keeps a player's middle less than
      // a cell from its own, so the middles of those eight cells are a way round it from any side.
      const blocked: string[] = []
      for (const { seed, source } of floors) {
        const level = parseLevel(source)
        for (const crate of level.crates) {
          const cx = Math.floor(crate.x)
          const cz = Math.floor(crate.z)
          if (crate.radius + PLAYER_RADIUS >= 1)
            blocked.push(`seed ${seed} crate at ${cx},${cz} too wide`)
          for (let a = -1; a <= 1; a++)
            for (let b = -1; b <= 1; b++) {
              const cell = cellAt(level, cx + a, cz + b)
              if ((a || b) && !(cell?.floor && !cell.door && !cell.exit))
                blocked.push(
                  `seed ${seed} crate at ${cx},${cz}: ${cx + a},${cz + b} is not open floor`,
                )
            }
        }
      }
      expect(blocked.slice(0, 5)).toEqual([])
    })

    it('puts the weapon chest and the clutch on the way, and keeps the start quiet', () => {
      for (const { seed, plan } of floors) {
        const start = plan.rooms[plan.start]
        expect(start.first, `seed ${seed}`).toEqual([])
        const weaponWays = plan.rooms.filter((r) => r.reward === 'weapon' && cutsTheWay(plan, r.id))
        expect(weaponWays.length, `seed ${seed} weapon chest on the way`).toBeGreaterThan(0)
        const clutchRooms = plan.rooms.filter((r) => r.first.some((c) => c.type === 'clutch'))
        expect(clutchRooms.length, `seed ${seed}`).toBe(1)
        expect(cutsTheWay(plan, clutchRooms[0].id), `seed ${seed} clutch on the way`).toBe(true)
        expect(clutchRooms[0].role, `seed ${seed}`).toBe('fight')
      }
    })

    it('holds a second wave back in rooms on the way, not only in the side rooms', () => {
      // Budget 5 scaled by 0.8 leaves a single room on the way four creatures and a
      // round of luck to reach the five a second wave needs.
      const withWave = floors.filter(({ plan }) =>
        plan.rooms.some((r) => r.onPath && r.role === 'fight' && r.second.length > 0),
      )
      expect(withWave.length).toBeGreaterThan(floors.length * 0.08)
    })

    it('sends the farthest side room to the perk', () => {
      for (const { seed, plan } of floors) {
        const sides = sideRooms(plan.rooms)
        const meant = sides.filter((r) => r.reward === 'perk')
        expect(meant.length, `seed ${seed}`).toBe(1)
        expect(meant[0].hops, `seed ${seed}`).toBe(Math.max(...sides.map((r) => r.hops)))
      }
    })

    it('has the last room three or four doors from the start', () => {
      for (const { seed, plan } of floors) {
        expect([3, 4], `seed ${seed}`).toContain(plan.rooms[plan.exit].hops)
      }
    })

    it('holds back a second wave only from a room of five or more, with drains to climb out of', () => {
      for (const { seed, plan } of floors) {
        for (const room of plan.rooms) {
          if (room.second.length === 0) continue
          expect(
            room.first.length + room.second.length,
            `seed ${seed} room ${room.id}`,
          ).toBeGreaterThanOrEqual(WAVE_FROM)
          expect(room.drains.length, `seed ${seed} room ${room.id}`).toBeGreaterThan(0)
        }
      }
    })

    it('plans drains for the rooms that hold a second wave and for no others', () => {
      for (const { seed, plan } of floors) {
        for (const room of plan.rooms) {
          expect(room.drains.length > 0, `seed ${seed} room ${room.id}`).toBe(
            room.second.length > 0,
          )
        }
      }
    })

    it('stands every creature inside its own room, on floor', () => {
      for (const { seed, source, plan } of floors) {
        const level = parseLevel(source)
        for (const room of plan.rooms) {
          const cells = new Set(room.cells)
          for (const c of room.first) {
            const at = Math.floor(c.z) * level.width + Math.floor(c.x)
            expect(cells.has(at), `seed ${seed} ${c.type} in room ${room.id}`).toBe(true)
          }
        }
      }
    })

    it("is drawn in under the plan's budget, a floor at a time", () => {
      expect(meanMs).toBeLessThan(GENERATE_MS)
    })

    it('makes its headliner the most common creature after Grubs, in a third of the rooms or more', () => {
      // Plan SLZ-101 part level-headliners: seeds 1 to 200, rooms on the way.
      const mix = mixOf(index, 1, 200)
      const rivals = Object.keys(mix.creatures).filter((t) => t !== look.headliner && t !== 'grub')
      for (const rival of rivals) {
        expect(mix.creatures[look.headliner], `${look.headliner} against ${rival}`).toBeGreaterThan(
          mix.creatures[rival],
        )
      }
      expect(mix.roomsWith[look.headliner] / mix.rooms).toBeGreaterThanOrEqual(1 / 3)
    })

    it('builds one showcase room on the way round the headliner, and never in the clutch room', () => {
      for (const { seed, plan } of floors) {
        const holds = (room: RoomPlan) => {
          const types = [...room.first.map((c) => c.type), ...room.second]
          return look.showcase.every(
            (t) =>
              types.filter((x) => x === t).length >= look.showcase.filter((x) => x === t).length,
          )
        }
        const showcases = plan.rooms.filter(
          (r) =>
            r.onPath && r.role === 'fight' && !r.first.some((c) => c.type === 'clutch') && holds(r),
        )
        expect(showcases.length, `seed ${seed}`).toBeGreaterThanOrEqual(1)
      }
    })

    it('ends the way the level is meant to', () => {
      for (const { seed, plan } of floors) {
        const exit = plan.rooms[plan.exit]
        if (look.boss) {
          expect(
            exit.first.some((c) => c.type === look.boss),
            `seed ${seed}: ${look.boss} holds the last room`,
          ).toBe(true)
          expect(exit.reward, `seed ${seed}`).toBeNull()
        } else {
          expect(
            plan.rooms.some((r) => r.first.some((c) => c.type === 'matriarch')),
            `seed ${seed}`,
          ).toBe(false)
          expect(exit.reward, `seed ${seed}`).toBe('perk')
        }
      }
    })
  })
}

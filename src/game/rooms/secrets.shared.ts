import { describe, expect, it } from 'vitest'
import { parseLevel, reachableFromStart } from '../world/level.ts'
import { LEVELS } from '../world/levels/index.ts'
import { generateLevel, MAX_SIDE } from './generate.ts'

/**
 * SLZ-93, the approved plan "hidden walls that lead to a free crate": every level with ground
 * for one hides a room off a side room, over a thousand floors of each level. One file a level,
 * so the five run side by side.
 */

const SEEDS = Array.from({ length: 1000 }, (_, i) => i + 1)
/** The plan's floor: at least this many floors in 100 hide a room. */
const MOST_HIDE = 94

export function describeSecrets(index: number): void {
  const look = LEVELS[index]
  const floors = SEEDS.map((seed) => ({
    seed,
    ...generateLevel(index, seed),
    before: generateLevel(index, seed, undefined, false),
  }))
  const hiding = floors.filter((f) => f.plan.secret)

  describe(`the hidden room of the generated ${look.id}`, () => {
    it(`is on at least ${MOST_HIDE} floors in 100`, () => {
      expect((hiding.length / floors.length) * 100).toBeGreaterThanOrEqual(MOST_HIDE)
    })

    it('is a room with no creature, no door of its own and one crate paying ammo or armour', () => {
      for (const { seed, plan } of hiding) {
        const room = plan.rooms[plan.secret!.room]
        expect(room.role, `seed ${seed}`).toBe('secret')
        expect(room.first, `seed ${seed}`).toEqual([])
        expect(room.second, `seed ${seed}`).toEqual([])
        expect(room.doors, `seed ${seed}`).toEqual([])
        expect(room.chest, `seed ${seed}`).not.toBeNull()
        expect(['ammo', 'armour'], `seed ${seed}`).toContain(room.reward)
      }
    })

    it('is found from a room that can be skipped, and never from the last', () => {
      for (const { seed, plan } of hiding) {
        const from = plan.rooms[plan.secret!.from]
        expect(from.onPath, `seed ${seed}`).toBe(false)
        expect(from.role, `seed ${seed}`).toBe('fight')
      }
    })

    it('puts the wall between its room and the floor in front of it, with the crate inside', () => {
      for (const { seed, source, plan } of hiding) {
        const level = parseLevel(source)
        const at = plan.secret!
        const wall = level.cells[at.z * level.width + at.x]
        expect(wall.door?.secret, `seed ${seed}`).toBe(true)
        const front = level.cells[(at.z - at.dz) * level.width + at.x - at.dx]
        expect(front.floor, `seed ${seed}`).toBe(true)
        const inside = new Set(plan.rooms[at.room].cells)
        const behind = (at.z + at.dz) * level.width + at.x + at.dx
        expect(inside.has(behind), `seed ${seed}`).toBe(true)
        const chest = plan.rooms[at.room].chest!
        expect(inside.has(chest.z * level.width + chest.x), `seed ${seed}`).toBe(true)
      }
    })

    it('is never needed: the way out is reached with every hidden wall shut, and so is no other room', () => {
      for (const { seed, source, plan } of hiding) {
        const level = parseLevel(source)
        const seen = reachableFromStart(level)
        expect(
          level.cells.some((c) => c.exit && seen.has(c.z * level.width + c.x)),
          `seed ${seed}`,
        ).toBe(true)
        for (const cell of plan.rooms[plan.secret!.room].cells)
          expect(seen.has(cell), `seed ${seed}`).toBe(false)
        for (const room of plan.rooms)
          if (room.role !== 'secret')
            for (const cell of room.cells) expect(seen.has(cell), `seed ${seed}`).toBe(true)
      }
    }, 60_000)

    it(`fits ${MAX_SIDE} by ${MAX_SIDE} cells`, () => {
      for (const { seed, source } of floors) {
        const level = parseLevel(source)
        expect(Math.max(level.width, level.height), `seed ${seed}`).toBeLessThanOrEqual(MAX_SIDE)
      }
    })

    it('leaves every other thing on the floor as the seed gave it before hidden rooms', () => {
      for (const { seed, plan, source, before } of hiding) {
        // The crop can move with the extra room, so everything shifts by the same whole cells.
        const w = before.source.grid[0].length
        const w2 = source.grid[0].length
        const ax = before.plan.rooms[0].cells[0] % w
        const az = Math.floor(before.plan.rooms[0].cells[0] / w)
        const bx = plan.rooms[0].cells[0] % w2
        const bz = Math.floor(plan.rooms[0].cells[0] / w2)
        const dx = bx - ax
        const dz = bz - az
        const moved = (cell: number) => (Math.floor(cell / w) + dz) * w2 + (cell % w) + dx
        const rooms = plan.rooms.filter((r) => r.role !== 'secret')
        expect(rooms.length, `seed ${seed}`).toBe(before.plan.rooms.length)
        rooms.forEach((room, i) => {
          const was = before.plan.rooms[i]
          expect(room.cells, `seed ${seed} room ${i}`).toEqual(was.cells.map(moved))
          expect(room.role, `seed ${seed} room ${i}`).toBe(was.role)
          expect(room.reward, `seed ${seed} room ${i}`).toBe(was.reward)
          expect(room.hops, `seed ${seed} room ${i}`).toBe(was.hops)
          expect(
            room.first.map((c) => [c.type, c.x - dx, c.z - dz]),
            `seed ${seed} room ${i}`,
          ).toEqual(was.first.map((c) => [c.type, c.x, c.z]))
          expect(room.second, `seed ${seed} room ${i}`).toEqual(was.second)
          expect(
            room.drains.map((d) => [d.x - dx, d.z - dz]),
            `seed ${seed} room ${i}`,
          ).toEqual(was.drains.map((d) => [d.x, d.z]))
          expect(room.chest && [room.chest.x - dx, room.chest.z - dz], `seed ${seed}`).toEqual(
            was.chest && [was.chest.x, was.chest.z],
          )
        })
        const start = (f: typeof before) => f.source.entities.find((e) => e.type === 'player')!
        const [now, was] = [start(floors[seed - 1]), start(before)]
        expect([now.x - dx, now.z - dz, now.angle], `seed ${seed} start`).toEqual([
          was.x,
          was.z,
          was.angle,
        ])
        expect(
          plan.doors.map((d) => [d.x - dx, d.z - dz, d.a, d.b]),
          `seed ${seed} doors`,
        ).toEqual(before.plan.doors.map((d) => [d.x, d.z, d.a, d.b]))
        expect(source.entities.length, `seed ${seed}`).toBe(before.source.entities.length)
        expect(plan.weapons).toEqual(before.plan.weapons)
      }
    })
  })
}

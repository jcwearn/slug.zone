import { LEVELS } from '../world/levels/index.ts'
import { generateLevel } from './generate.ts'

/** What the rooms of one generated level hold, over a run of seeds. */
export interface Mix {
  /** Rooms counted: every fight room and the exit room, never the start or a hidden room. */
  rooms: number
  /** Creatures of each type, first wave and held-back wave together, clutches and the boss left out. */
  creatures: Record<string, number>
  /** Rooms that hold at least one of each type. */
  roomsWith: Record<string, number>
}

const LEFT_OUT = new Set(['clutch', 'matriarch'])

/** Read the plan back for seeds `from` to `to`, a level at a time, as the tuning reads it. */
export function mixOf(index: number, from: number, to: number, side = false): Mix {
  const mix: Mix = { rooms: 0, creatures: {}, roomsWith: {} }
  for (let seed = from; seed <= to; seed++) {
    const { plan } = generateLevel(index, seed)
    for (const room of plan.rooms) {
      if (room.role !== 'fight' || room.onPath === side) continue
      mix.rooms++
      const types = [...room.first.map((c) => c.type), ...room.second].filter(
        (t) => !LEFT_OUT.has(t),
      )
      for (const t of types) mix.creatures[t] = (mix.creatures[t] ?? 0) + 1
      for (const t of new Set(types)) mix.roomsWith[t] = (mix.roomsWith[t] ?? 0) + 1
    }
  }
  return mix
}

export const LEVEL_COUNT = LEVELS.length

import type { LevelSource } from '../world/types.ts'
import { LEVELS } from '../world/levels/index.ts'
import { createRun } from '../run.ts'
import { levelFor as playedLevel } from '../world/episode.ts'
import { parseScript, PLAYERS, type PlayerName } from './players.ts'
import { runLevel, type Run } from './run.ts'

/** Every level asked for, played by every player asked for, on the same seeds. */

export interface SuiteOptions {
  /** A level id, or `all`. */
  levels: string[]
  players: string[]
  seeds: number[]
  /** Salt Shaker starts the bot is put through, 0 for none. */
  saltStarts: number
  seconds?: number
  script?: unknown
  /** Start in the first fight's doorway, with its door open. */
  doorway?: boolean
}

export interface SuiteEntry {
  level: string
  name: string
  /** The first run's floor, for a report that reads one. */
  source: LevelSource
  /** The level of each run, by position: a generated floor differs with the seed. */
  sources: LevelSource[]
  player: PlayerName
  runs: Run[]
  /** The seeds of the Salt Shaker starts it did not get out of alive. */
  salt: { failed: number[]; total: number } | null
}

export function runSuite(options: SuiteOptions): SuiteEntry[] {
  const ids = options.levels.includes('all') ? LEVELS.map((l) => l.id) : options.levels
  const sources = ids.map((id) => {
    const index = LEVELS.findIndex((l) => l.id === id)
    if (index < 0) throw new Error(`no level ${id}: have ${LEVELS.map((l) => l.id).join(', ')}`)
    return { look: LEVELS[index], index }
  })
  const players = options.players.map((name) => {
    const player = PLAYERS.find((p) => p === name)
    if (!player) throw new Error(`no player ${name}: have ${PLAYERS.join(', ')}`)
    return player
  })
  if (players.includes('script') && options.script === undefined) {
    throw new Error('the script player needs --script <file.json>')
  }
  const script = options.script === undefined ? undefined : parseScript(options.script)

  /** The floor a seed plays: every level is a floor of its own for each seed. */
  const levelFor = (index: number, seed: number): LevelSource =>
    playedLevel(createRun(1, seed), index)

  return sources.flatMap(({ look, index }) =>
    players.map((player) => ({
      level: look.id,
      name: look.name,
      source: levelFor(index, options.seeds[0] ?? 1),
      sources: options.seeds.map((seed) => levelFor(index, seed)),
      player,
      runs: options.seeds.map((seed) =>
        runLevel(levelFor(index, seed), {
          player,
          seed,
          script,
          seconds: options.seconds,
          doorway: Boolean(options.doorway),
        }),
      ),
      salt:
        player === 'bot' && options.saltStarts > 0
          ? {
              total: options.saltStarts,
              failed: Array.from({ length: options.saltStarts }, (_, i) => i + 1).filter(
                (seed) =>
                  runLevel(levelFor(index, seed), { player, seed, saltOnly: true }).end !== 'exit',
              ),
            }
          : null,
    })),
  )
}

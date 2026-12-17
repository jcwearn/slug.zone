import { mulberry32 } from './engine/math.ts'
import { formatTime, type Session } from './session.ts'
import { measureText } from './ui/font.ts'
import { WEAPONS } from './weapons/definitions.ts'
import { heldPerks } from './weapons/perks.ts'

/**
 * One run: from level one with the starting weapons until the player dies or
 * finishes the last level. Dying ends it and the next one begins at once.
 *
 * Pure, and held in memory only -- closing or reloading the page ends a run,
 * and nothing about one is saved.
 */

export interface Run {
  /** 1 for the first run since the page loaded. */
  number: number
  /** Decides every roll in the run, level by level. */
  seed: number
  /** Kills in the levels already finished; the level in play is in the session. */
  kills: number
  /** Seconds of game time in the levels already finished. */
  elapsed: number
}

export function createRun(number: number, seed: number): Run {
  return { number, seed: seed >>> 0, kills: 0, elapsed: 0 }
}

/**
 * The seed for one level of the run.
 *
 * Mixed with the position rather than shared, so that two levels of a run do
 * not roll the same numbers, yet the same run seed still gives the same level
 * every time.
 */
export function levelSeed(run: Run, index: number): number {
  return Math.floor(mulberry32(run.seed ^ Math.imul(index + 1, 0x9e3779b1))() * 2 ** 32) >>> 0
}

/** Add a finished level to the run's totals. */
export function bankLevel(run: Run, session: Session): void {
  run.kills += session.kills
  run.elapsed += session.elapsed
}

export interface RunSummary {
  number: number
  /** 1-based position of the level the run reached. */
  level: number
  levels: number
  levelName: string
  kills: number
  seconds: number
  weapons: string[]
  /** Every perk held, by weapon, so the two lists read alike. */
  perks: string[]
  /** What killed the player; null on a win or when nothing is known. */
  cause: string | null
  /** The deepest level of any run this visit, shown from the second run on. */
  best: number | null
}

/** The run so far, with the level in play counted in. */
export function summarise(
  run: Run,
  session: Session,
  level: { index: number; count: number; name: string },
  owned: ReadonlySet<string>,
  perks: ReadonlySet<string> = new Set(),
  extra: { cause?: string | null; best?: number } = {},
): RunSummary {
  return {
    number: run.number,
    level: level.index + 1,
    levels: level.count,
    levelName: level.name,
    kills: run.kills + session.kills,
    seconds: run.elapsed + session.elapsed,
    weapons: Object.values(WEAPONS)
      .filter((w) => owned.has(w.id))
      .sort((a, b) => a.slot - b.slot)
      .map((w) => w.name.replace(/^The /, '')),
    perks: heldPerks(perks).map((p) => p.name),
    cause: extra.cause ?? null,
    // Nothing to compare against until a second run has begun.
    best: run.number >= 2 && extra.best ? extra.best : null,
  }
}

const SCREEN_WIDTH = 320
/** Clear of the edges on both sides. */
const MARGIN = 8

/** The lines a death or win screen letters, each short enough to fit across the picture. */
export function summaryLines(summary: RunSummary): string[] {
  const lines = [
    `RUN ${summary.number}   LEVEL ${summary.level} OF ${summary.levels}  ${summary.levelName}`,
    `KILLS ${summary.kills}   TIME ${formatTime(summary.seconds)}`,
  ].map((line) => line.toUpperCase())
  if (summary.best !== null) lines.push(`BEST THIS VISIT: LEVEL ${summary.best}`)

  lines.push(...listLines('WEAPONS', summary.weapons))
  if (summary.perks.length > 0) lines.push(...listLines('PERKS', summary.perks))
  return lines
}

/** A heading and a list, wrapped onto further rows when it will not fit across the picture. */
function listLines(heading: string, names: string[]): string[] {
  const lines: string[] = []
  let row = heading
  for (const name of names.map((n) => n.toUpperCase())) {
    const next = `${row}${row === heading ? ' ' : ' / '}${name}`
    if (measureText(next) > SCREEN_WIDTH - 2 * MARGIN) {
      lines.push(row)
      row = name
    } else row = next
  }
  lines.push(row)
  return lines
}

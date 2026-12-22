import { globSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { DURATIONS } from './vitest.durations.ts'

// CI runs the suite on two runners at once: the shared check runs half 1 and
// .github/workflows/test-half-two.yml runs half 2. TEST_HALF picks one; unset
// runs every file, so a local `npm test` is the whole suite in one process.
//
// Both halves compute this same partition over the same sorted file list, so
// they are complementary by construction: every file is in exactly one half.

export type Half = 1 | 2

const ROOT = fileURLToPath(new URL('.', import.meta.url))

// A file the table does not list counts as small. Those files load and check
// small fixtures and measured a few milliseconds each on a local run, so one
// second is a fair stand-in that keeps them from outweighing the table's files.
const SMALL_FILE_SECONDS = 1

export function weightOf(
  file: string,
  durations: Readonly<Record<string, number>> = DURATIONS,
): number {
  return durations[file] ?? SMALL_FILE_SECONDS
}

// Greedy by weight: the heaviest file goes to whichever half carries less so far.
// Ties in weight fall back to path order, so the split never depends on the
// order the filesystem returned the files in.
export function partition(
  files: readonly string[],
  durations: Readonly<Record<string, number>> = DURATIONS,
): Record<Half, string[]> {
  const sorted = [...files].sort(
    (a, b) => weightOf(b, durations) - weightOf(a, durations) || (a < b ? -1 : a > b ? 1 : 0),
  )
  const halves: Record<Half, string[]> = { 1: [], 2: [] }
  const total: Record<Half, number> = { 1: 0, 2: 0 }
  for (const file of sorted) {
    const half: Half = total[1] <= total[2] ? 1 : 2
    halves[half].push(file)
    total[half] += weightOf(file, durations)
  }
  for (const list of [halves[1], halves[2]]) list.sort()
  return halves
}

// Every test file under src, as paths relative to the repo root with forward
// slashes: the same keys vitest.durations.ts uses.
export function allTestFiles(): string[] {
  return globSync('src/**/*.test.ts', { cwd: ROOT }).sort()
}

// The files one half runs, or every file when no half is named. Anything other
// than 1 or 2 throws, because a mistyped switch that ran nothing would pass.
export function filesFor(half: string | undefined): string[] {
  if (half === undefined) return allTestFiles()
  if (half !== '1' && half !== '2') throw new Error(`TEST_HALF must be 1 or 2, got "${half}"`)
  return partition(allTestFiles())[Number(half) as Half]
}

import { parseLevel } from '../world/level.ts'
import { drawReplay } from './replay.ts'
import type { FloorRecord, Run } from './run.ts'
import type { SuiteEntry } from './suite.ts'
import type { Cause, CreatureRecord } from './telemetry.ts'

/** The files a suite leaves behind: report.md, a replay and a record per roll. */

const hunters = (run: Run, by: number): CreatureRecord[] =>
  run.creatures.filter((c) => !c.rooted && c.hunt && c.hunt.t <= by)

const toldShare = (run: Run): number => {
  const all = hunters(run, 20)
  return all.length === 0
    ? 0
    : (100 * all.filter((c) => c.hunt!.cause === 'called').length) / all.length
}

const count = (run: Run, is: (c: CreatureRecord) => boolean) =>
  run.creatures.filter((c) => !c.rooted && is(c)).length

const movingShare = (run: Run): number => {
  const seen = count(run, (c) => c.seenBefore)
  return seen === 0 ? 0 : (100 * count(run, (c) => c.movedBefore)) / seen
}

interface Measure {
  label: string
  of: (run: Run) => number
  /** Which roll to name: the one where it is highest or lowest. */
  worst: 'max' | 'min'
  digits?: number
}

const FEEL: Measure[] = [
  { label: 'hunting by 5 s', of: (r) => hunters(r, 5).length, worst: 'max' },
  { label: 'hunting by 10 s', of: (r) => hunters(r, 10).length, worst: 'max' },
  { label: 'hunting by 20 s', of: (r) => hunters(r, 20).length, worst: 'max' },
  { label: 'told by a call, % of those hunting by 20 s', of: toldShare, worst: 'max', digits: 0 },
  { label: 'most on you at once (within 4 cells)', of: (r) => r.most.onYou, worst: 'max' },
  { label: 'most hunting at once', of: (r) => r.most.hunting, worst: 'max' },
  { label: 'most post groups fighting at once', of: (r) => r.most.groups, worst: 'max' },
  { label: 'longest quiet stretch, s', of: (r) => r.quiet, worst: 'min' },
  { label: 'seen before it noticed you', of: (r) => count(r, (c) => c.seenBefore), worst: 'min' },
  { label: 'of those, seen moving', of: (r) => count(r, (c) => c.movedBefore), worst: 'min' },
  { label: 'seen moving, % of those seen', of: movingShare, worst: 'min', digits: 0 },
  {
    label: 'arrived unseen from behind',
    of: (r) => count(r, (c) => c.arrivedUnseen),
    worst: 'max',
  },
  { label: 'health and armour lost', of: (r) => r.damageTaken, worst: 'max', digits: 0 },
  { label: 'seconds to exit or death', of: (r) => r.t, worst: 'max' },
  { label: 'kills', of: (r) => r.kills, worst: 'min' },
]

const mean = (runs: Run[], of: (run: Run) => number) =>
  runs.reduce((sum, run) => sum + of(run), 0) / runs.length

function extreme(runs: Run[], { of, worst }: Pick<Measure, 'of' | 'worst'>): Run {
  return runs.reduce((a, b) => ((worst === 'max' ? of(b) > of(a) : of(b) < of(a)) ? b : a))
}

function cell(runs: Run[], measure: Measure): string {
  const digits = measure.digits ?? 1
  const run = extreme(runs, measure)
  return `${mean(runs, measure.of).toFixed(digits)} (${measure.worst} ${measure.of(run).toFixed(digits)}, roll ${run.seed})`
}

function endings(runs: Run[]): string {
  return (['exit', 'died', 'done', 'time'] as const)
    .map((end) => ({ end, runs: runs.filter((r) => r.end === end) }))
    .filter((e) => e.runs.length > 0)
    .map((e) => `${e.end} ${e.runs.length} (first roll ${e.runs[0].seed})`)
    .join(', ')
}

const CAUSES: Cause[] = ['saw', 'called', 'room', 'hit', 'spawned']

function causes(runs: Run[]): string {
  const share = (cause: Cause) =>
    mean(runs, (r) => hunters(r, 20).filter((c) => c.hunt!.cause === cause).length)
  const heard = mean(runs, (r) => count(r, (c) => c.woke?.cause === 'heard' && c.woke.t <= 20))
  return `${CAUSES.map((c) => `${c} ${share(c).toFixed(1)}`).join(', ')}; heard a shot first ${heard.toFixed(1)}`
}

function rooms(runs: Run[]): string {
  const names = runs[0].rooms
  return names
    .map((room, i) => {
      const lost = (run: Run) => run.rooms[i]?.lost ?? 0
      const run = extreme(runs, { of: lost, worst: 'max' })
      return { room, mean: mean(runs, lost), most: lost(run), seed: run.seed }
    })
    .filter((r) => r.mean >= 0.5)
    .sort((a, b) => b.mean - a.mean)
    .slice(0, 5)
    .map(
      (r) =>
        `${r.room.name} at (${r.room.x},${r.room.z}) ${r.mean.toFixed(0)} (max ${r.most.toFixed(0)}, roll ${r.seed})`,
    )
    .join('; ')
}

/** What the rooms did over the rolls, for a level that has them. */
function floorLine(runs: Run[]): string {
  const floors = runs.flatMap((r) => (r.floor ? [r.floor] : []))
  if (floors.length === 0) return ''
  // A run recorded before crates existed has no such fields.
  const per = (of: (f: FloorRecord) => number | undefined) =>
    (floors.reduce((n, f) => n + (of(f) ?? 0), 0) / floors.length).toFixed(1)
  return `rooms cleared ${per((f) => f.cleared)} of ${per((f) => f.rooms)}, crates opened ${per((f) => f.chestsOpened)}, taken ${per((f) => f.cratesTaken)}, given up ${per((f) => f.cratesTraded)} for ${per((f) => f.healthGained)} health, second waves ${per((f) => f.waves)}, seconds locked in ${per((f) => f.lockedSeconds)}`
}

const saltLine = (entry: SuiteEntry) =>
  entry.salt
    ? `${entry.salt.failed.length} of ${entry.salt.total} failed${entry.salt.failed.length ? ` (seeds ${entry.salt.failed.join(' ')})` : ''}`
    : 'not run'

/** The rubric's five questions, each answered with the number that bears on it. */
function rubric(entry: SuiteEntry, ref: SuiteEntry | undefined): string[] {
  const answer = (question: string, of: (e: SuiteEntry) => string) =>
    `- ${question} ${of(entry)}${ref ? `; on the ref: ${of(ref)}` : ''}`
  const measure = (label: string) => (e: SuiteEntry) =>
    cell(
      e.runs,
      FEEL.find((m) => m.label === label)!,
    )
  return [
    answer(
      'Do fights start one room at a time? Post groups fighting at once:',
      measure('most post groups fighting at once'),
    ),
    answer(
      'Is there a quiet stretch between them? Longest, in seconds:',
      measure('longest quiet stretch, s'),
    ),
    answer(
      'Does anything arrive unseen from behind? Creatures:',
      measure('arrived unseen from behind'),
    ),
    answer(
      'Did any creature do something before noticing? Seen moving, % of those seen:',
      measure('seen moving, % of those seen'),
    ),
    answer('Did the change move Salt Shaker start rates?', saltLine),
  ]
}

function section(entry: SuiteEntry, ref: SuiteEntry | undefined): string[] {
  const lines = [`## ${entry.level} ${entry.name}, ${entry.player}`, '']
  lines.push(
    ref ? '| measure | this tree | ref | change |' : '| measure | this tree |',
    ref ? '| --- | --- | --- | --- |' : '| --- | --- |',
  )
  for (const measure of FEEL) {
    const row = [measure.label, cell(entry.runs, measure)]
    if (ref) {
      const moved = mean(entry.runs, measure.of) - mean(ref.runs, measure.of)
      row.push(
        cell(ref.runs, measure),
        `${moved > 0 ? '+' : ''}${moved.toFixed(measure.digits ?? 1)}`,
      )
    }
    lines.push(`| ${row.join(' | ')} |`)
  }
  const both = (label: string, of: (e: SuiteEntry) => string) => {
    lines.push(`- ${label}: ${of(entry) || 'none'}`)
    if (ref) lines.push(`- ${label}, ref: ${of(ref) || 'none'}`)
  }
  lines.push('')
  both('endings', (e) => endings(e.runs))
  both('what set them on you by 20 s, per roll', (e) => causes(e.runs))
  both('health lost by room', (e) => rooms(e.runs))
  if (entry.runs.some((r) => r.floor)) both('rooms, per roll', (e) => floorLine(e.runs))
  if (entry.salt) both('Salt Shaker starts', saltLine)
  const problems = entry.runs.filter((r) => r.problem)
  if (problems.length > 0)
    lines.push(`- script stopped on roll ${problems[0].seed}: ${problems[0].problem}`)
  if (entry.player !== 'still') lines.push('', 'Rubric:', '', ...rubric(entry, ref))
  if (ref) {
    const same = JSON.stringify(entry.runs) === JSON.stringify(ref.runs)
    if (same) lines.push('', 'Every roll is identical to the ref.')
  }
  lines.push('')
  return lines
}

export interface ReportMeta {
  /** What this tree is, for the heading. */
  tree: string
  ref: string | null
  command: string
}

export function render(
  suite: SuiteEntry[],
  ref: SuiteEntry[] | null,
  meta: ReportMeta,
): Record<string, string> {
  const files: Record<string, string> = {}
  const lines = [
    '# Playtest report',
    '',
    `- this tree: ${meta.tree}`,
    `- compared with: ${meta.ref ?? 'nothing'}`,
    `- command: \`${meta.command}\``,
    '',
    'Each number is the mean over the rolls, then the roll that stands out. A roll is its seed:',
    '`replays/<level>-<player>-<seed>.svg` draws it and `runs/` holds its record.',
    '',
  ]
  for (const entry of suite) {
    const other = ref?.find((e) => e.level === entry.level && e.player === entry.player)
    lines.push(...section(entry, other))
  }
  files['report.md'] = lines.join('\n')

  const draw = (entries: SuiteEntry[], folder: string) => {
    for (const entry of entries) {
      for (const [i, run] of entry.runs.entries()) {
        const level = parseLevel(entry.sources?.[i] ?? entry.source)
        const name = `${entry.level}-${entry.player}-${run.seed}`
        files[`${folder}replays/${name}.svg`] = drawReplay(level, run)
        const { trail: _, series, creatures, ...rest } = run
        files[`${folder}runs/${name}.json`] = JSON.stringify(
          { ...rest, creatures: creatures.map(({ trail: _t, ...c }) => c), series },
          null,
          1,
        )
      }
    }
  }
  draw(suite, '')
  if (ref) draw(ref, 'ref/')
  return files
}

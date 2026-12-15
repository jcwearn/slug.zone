import type { Level } from '../world/level.ts'
import type { Run } from './run.ts'
import type { CreatureRecord, Mood } from './telemetry.ts'

/** One roll seen from above: the walls, the posts and where everyone went. */

const CELL = 24
const HEADER = 62
/** Width of the column beside the map that says what woke each creature. */
const KEY = 250
const ROW = 14

const INK = {
  back: '#14161a',
  wall: '#4a505a',
  floor: '#22262d',
  text: '#e6e8eb',
  faint: '#8b929c',
  player: '#7ee04a',
  call: '#c98bff',
  exit: '#2f7d4f',
}
const DOORS: Record<string, string> = { red: '#b33a2f', blue: '#3563b8', yellow: '#b59a2a' }
const MOOD: Record<Mood, string> = { idle: '#7d8590', looking: '#e0b13c', hunting: '#e5533d' }

const n = (value: number) => Math.round(value * 10) / 10
const at = (x: number, z: number) => `${n(x * CELL)},${n(z * CELL + HEADER)}`
const escape = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;')

const text = (x: number, y: number, size: number, fill: string, body: string) =>
  `<text x="${n(x)}" y="${n(y)}" font-size="${size}" fill="${fill}">${escape(body)}</text>`

/** Text that stays readable where paths cross it. */
const label = (x: number, y: number, fill: string, body: string) =>
  `<text x="${n(x)}" y="${n(y)}" font-size="11" fill="${fill}" stroke="${INK.back}" stroke-width="3" paint-order="stroke">${escape(body)}</text>`

const line = (points: string[], colour: string, width: number, extra = '') =>
  `<polyline points="${points.join(' ')}" fill="none" stroke="${colour}" stroke-width="${width}" stroke-linejoin="round" ${extra}/>`

function walls(level: Level): string[] {
  return level.cells.flatMap((cell, i) => {
    if (cell.void) return []
    const x = i % level.width
    const z = Math.floor(i / level.width)
    const fill = cell.exit
      ? INK.exit
      : cell.door
        ? (DOORS[cell.door.key ?? ''] ?? '#77706a')
        : cell.floor
          ? INK.floor
          : INK.wall
    const rect = `<rect x="${x * CELL}" y="${z * CELL + HEADER}" width="${CELL}" height="${CELL}" fill="${fill}"/>`
    // A secret panel is a wall that opens.
    return cell.secretWall
      ? [rect, text(x * CELL + 5, z * CELL + HEADER + 13, 10, INK.faint, 's')]
      : [rect]
  })
}

/** The path in runs of one mood, so its colour says what the creature was doing. */
function path(record: CreatureRecord): string[] {
  const out: string[] = []
  let from = 0
  const { trail } = record
  for (let i = 1; i <= trail.length; i++) {
    if (i < trail.length && trail[i][2] === trail[from][2]) continue
    const points = trail.slice(from, i + 1).map(([x, z]) => at(x, z))
    if (points.length > 1) out.push(line(points, MOOD[trail[from][2]], 2, 'opacity="0.85"'))
    from = i
  }
  return out
}

function creature(record: CreatureRecord): string[] {
  const [px, pz] = at(record.post.x, record.post.z).split(',').map(Number)
  const out = [
    `<circle cx="${px}" cy="${pz}" r="${record.rooted ? 8 : 6}" fill="${record.rooted ? '#8a6d3b' : 'none'}" stroke="${INK.text}" stroke-width="1"><title>${escape(`${record.id} ${record.type}: post`)}</title></circle>`,
    ...path(record),
  ]
  if (record.died !== null) {
    const [x, z] = record.trail[record.trail.length - 1]
    const [cx, cz] = at(x, z).split(',').map(Number)
    out.push(
      `<path d="M${cx - 3} ${cz - 3}l6 6m0 -6l-6 6" stroke="${INK.faint}" stroke-width="1.5"/>`,
    )
  }
  return out
}

/**
 * The numbers on the map. Posts close together share one label, since a nest's
 * hatchlings start on top of one another.
 */
function numbers(records: CreatureRecord[]): string[] {
  const labels: { x: number; z: number; ids: number[] }[] = []
  for (const { id, post } of records) {
    const near = labels.find((l) => Math.hypot(l.x - post.x, l.z - post.z) * CELL < 14)
    if (near) near.ids.push(id)
    else labels.push({ x: post.x, z: post.z, ids: [id] })
  }
  return labels.map(({ x, z, ids }) => {
    const [px, pz] = at(x, z).split(',').map(Number)
    return label(px + 7, pz - 4, INK.text, ids.join(','))
  })
}

/** One line a creature: its number, its type and what set it hunting. */
function roster(records: CreatureRecord[], x: number): string[] {
  return records.map((record, i) => {
    const { hunt } = record
    const woke = hunt
      ? `${hunt.cause}${hunt.by === null ? '' : ` by ${hunt.by}`} ${hunt.t.toFixed(1)}s`
      : 'never hunted'
    return text(x, HEADER + 11 + i * ROW, 11, INK.faint, `${record.id} ${record.type}: ${woke}`)
  })
}

export function drawReplay(level: Level, run: Run): string {
  const map = Math.max(level.width * CELL, 560)
  const width = map + KEY
  const height = HEADER + Math.max(level.height * CELL, run.creatures.length * ROW + 8)
  const title = `${run.level} ${run.player}, roll ${run.seed}: ${run.end} at ${run.t.toFixed(1)}s, ${Math.round(run.damageTaken)} lost, kills ${run.kills}/${run.killsTotal}`
  const trail = run.trail.map(([x, z]) => at(x, z))
  const calls = run.calls.flatMap((call) =>
    call.to.map((to) =>
      line([at(call.from.x, call.from.z), at(to.x, to.z)], INK.call, 1, 'stroke-dasharray="4 3"'),
    ),
  )
  // A tick on the player's path every five seconds, to line it up with the calls.
  let marked = run.trail[0]
  const clock = run.series.flatMap((moment, i) => {
    const step = Math.round(moment.t)
    const previous = i === 0 ? 0 : Math.round(run.series[i - 1].t)
    const here = run.trail[i]
    if (step === previous || step % 5 !== 0 || !here) return []
    // A player standing still would stack every tick on one spot.
    if (Math.hypot(here[0] - marked[0], here[1] - marked[1]) < 1) return []
    marked = here
    const [x, z] = at(...here)
      .split(',')
      .map(Number)
    return [
      `<circle cx="${x}" cy="${z}" r="2" fill="${INK.player}"/>`,
      text(x + 3, z + 11, 9, INK.player, `${step}s`),
    ]
  })
  const legend: [string, string][] = [
    ['player', INK.player],
    ['idle', MOOD.idle],
    ['looking', MOOD.looking],
    ['hunting', MOOD.hunting],
    ['call (dashed)', INK.call],
  ]
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" font-family="ui-monospace, Menlo, monospace">`,
    `<rect width="${width}" height="${height}" fill="${INK.back}"/>`,
    text(8, 20, 13, INK.text, title),
    ...legend.flatMap(([name, colour], i) => [
      `<rect x="${8 + i * 100}" y="36" width="12" height="4" fill="${colour}"/>`,
      text(24 + i * 100, 42, 11, INK.faint, name),
    ]),
    text(
      8,
      56,
      10,
      INK.faint,
      'ring: post. cross: where it died. number: the creature, listed at the right',
    ),
    ...walls(level),
    ...calls,
    ...run.creatures.flatMap(creature),
    ...(trail.length > 1 ? [line(trail, INK.player, 2.5)] : []),
    ...clock,
    ...(trail.length > 0
      ? [
          `<circle cx="${trail[0].split(',')[0]}" cy="${trail[0].split(',')[1]}" r="6" fill="${INK.player}"/>`,
        ]
      : []),
    ...numbers(run.creatures),
    ...run.rooms.map((room) => {
      // Stepped up off the start dot, which sits in its room's first cell.
      const start = run.trail[0]
      const under =
        start && Math.floor(start[0]) === room.x && Math.floor(start[1]) === room.z ? CELL / 2 : 0
      const y = room.z * CELL + HEADER + 11 - under
      return label(room.x * CELL + 2, y, INK.faint, room.name.replace('room ', 'R'))
    }),
    ...roster(run.creatures, map + 10),
    '</svg>',
    '',
  ].join('\n')
}

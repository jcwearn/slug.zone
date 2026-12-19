// Drive the real game in headless Chrome and keep what it looked like.
// `--help` lists the options. Needs Chrome installed, and once:
// `npx playwright-core install ffmpeg` for the video.

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, isAbsolute, join, relative, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import { chromium } from 'playwright-core'
import { createServer, runnerImport } from 'vite'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')

const HELP = `npm run playtest:live -- [options]
  --level <id>         e1m1 to e1m5 (default e1m1); each is a floor the seed draws
  --seed <n>           where creatures stand (default 7)
  --player <name>      still, hold or script (default hold)
  --script <file>      the same JSON steps the headless script player takes
  --doorway            on a generated floor, first walk into the first fight's doorway, open it and face in
  --chest <how>        walk to the first crate on the way out, clearing each room it is locked in, open it
                       with E and then take (tap E), trade (hold E) or leave it. The run ends soon after,
                       and fails if that did not come off
  --secret             with --chest: walk to the hidden room's crate instead, clearing the side room it hangs
                       off, opening the wall with E and going in; fails if there is no hidden room
  --hp <n>             health to set on reaching the crate, for --chest (default 40): a trade is not offered
                       at full health
  --perks <ways>       how to take each perk choice that comes up: key, click or enter, comma separated.
                       With it, --chest walks to the nearest perk crate instead
  --pose <poses>       on a level with a boss, hold her still under the ceiling lamp nearest her post in
                       each pose given (stand, walk, windup, roar, call, comma separated), slid sideways
                       across it a quarter of a cell at a time, and photograph her side on; nothing is
                       played. Add :enraged to a pose for her second look (a roar always has it)
  --creature <type>    with --pose, hold the first creature of this type the floor places instead of the
                       boss, under the ceiling lamp nearest its post in its room
  --drum               stand two creatures a cell or so either side of a brine drum, shoot the drum from
                       three cells off and report whether it split, what it did to each creature and to
                       the player; fails if any of that is off. Nothing else is played
  --seconds <n>        how long to watch (default 12), or the longest to take with --chest (default 180)
  --every <n>          seconds between frames (default 2)
  --out <dir>          where to write; must be outside the repo
  --render <a.svg> ... turn replays into PNGs beside them, and nothing else

The game starts as it does after a death: the Salt Shaker in hand and the salt saw on F.`

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    level: { type: 'string', default: 'e1m1' },
    seed: { type: 'string', default: '7' },
    player: { type: 'string', default: 'hold' },
    script: { type: 'string' },
    doorway: { type: 'boolean' },
    chest: { type: 'string' },
    secret: { type: 'boolean' },
    hp: { type: 'string', default: '40' },
    perks: { type: 'string', default: '' },
    pose: { type: 'string' },
    creature: { type: 'string' },
    drum: { type: 'boolean' },
    seconds: { type: 'string' },
    every: { type: 'string', default: '2' },
    out: { type: 'string' },
    render: { type: 'boolean' },
    help: { type: 'boolean' },
  },
})

if (values.help) {
  console.log(HELP)
  process.exit(0)
}

const launch = () =>
  chromium.launch({
    channel: 'chrome',
    headless: true,
    args: [
      '--enable-gpu',
      '--ignore-gpu-blocklist',
      ...(process.platform === 'darwin' ? ['--use-angle=metal'] : []),
    ],
  })

if (values.render) {
  const browser = await launch()
  const page = await browser.newPage()
  for (const file of positionals) {
    const svg = readFileSync(file, 'utf8')
    const [, width, height] = /width="(\d+)" height="(\d+)"/.exec(svg)
    await page.setViewportSize({ width: Number(width), height: Number(height) })
    await page.goto(pathToFileURL(resolve(file)).href)
    const png = file.replace(/\.svg$/, '.png')
    await page.screenshot({ path: png })
    console.log(resolve(png))
  }
  await browser.close()
  process.exit(0)
}

if (!['still', 'hold', 'script'].includes(values.player)) {
  throw new Error(`no live player ${values.player}: have still, hold, script`)
}
const stamp = new Date().toISOString().replace(/[:.]/g, '-')
const out = resolve(values.out ?? join(tmpdir(), 'slug-playtest', `live-${stamp}`))
const within = relative(ROOT, out)
if (!within.startsWith('..') && !isAbsolute(within)) {
  throw new Error(`--out ${out} is inside the repo`)
}
mkdirSync(join(out, 'frames'), { recursive: true })

const seconds = Number(values.seconds ?? (values.chest ? 180 : 12))
const every = Number(values.every)
const script =
  values.player === 'script' ? JSON.parse(readFileSync(values.script, 'utf8')) : undefined

const load = async (file) =>
  (await runnerImport(join(ROOT, file), { configFile: false, logLevel: 'error' })).module
const { parseScript } = await load('src/game/sim/players.ts')
const { route } = await load('src/game/sim/route.ts')
const { facing } = await load('src/game/sim/world.ts')
const { EYE_HEIGHT } = await load('src/game/player/controller.ts')
const { worldSpace } = await load('src/game/world/space.ts')
const { parseLevel } = await load('src/game/world/level.ts')
const { LEVELS } = await load('src/game/world/levels/index.ts')
const { levelFor } = await load('src/game/world/episode.ts')
const { createRun } = await load('src/game/run.ts')
const { CHEST_HOVER } = await load('src/game/pickups/render.ts')
const { CRATE_REACH } = await load('src/game/rooms/rooms.ts')
const { placeLamps } = await load('src/game/world/lightgrid.ts')
const { hasLineOfSight } = await load('src/game/engine/collision.ts')
const { movementDelta } = await load('src/game/player/controller.ts')
const { HELD_POSES } = await load('src/game/playtest.ts')
const levelAt = LEVELS.findIndex((l) => l.id === values.level)
if (levelAt < 0) throw new Error(`no level ${values.level}`)
// What the game plays: level one is the floor its run seed draws, the same one the page builds.
const source = levelFor(createRun(1, Number(values.seed)), levelAt)
const level = parseLevel(source)
const eye = worldSpace(level).eyeY(EYE_HEIGHT)
const steps = script === undefined ? [] : parseScript(script)
if (values.doorway) {
  // The start room is cleared and empty, so a player who stays in it never meets a fight.
  const plan = level.plan
  if (!plan) throw new Error(`${values.level} is hand-built: it has no doorway to start from`)
  const spec = plan.doors.find(
    (d) =>
      (d.a === plan.start || d.b === plan.start) &&
      plan.rooms[d.a === plan.start ? d.b : d.a].onPath,
  )
  const beyond = plan.rooms[spec.a === plan.start ? spec.b : spec.a]
  const middle = beyond.cells[Math.floor(beyond.cells.length / 2)]
  // A doorway opens only for a player whose whole body is inside its hallway, so the walk ends at
  // the middle, not a third of a cell short of it, and use is pressed there. The wait lets the
  // bars fall and the door rise before the script goes on.
  steps.unshift(
    { walk: [spec.x + 0.5, spec.z + 0.5], near: 0.1 },
    { use: true },
    { face: [(middle % level.width) + 0.5, Math.floor(middle / level.width) + 0.5] },
    { wait: 1.8 },
  )
}

if (values.chest) {
  if (!['take', 'trade', 'leave'].includes(values.chest)) {
    throw new Error(`--chest is take, trade or leave, not ${values.chest}`)
  }
  const hp = Number(values.hp)
  // The game offers nothing for a bar that reads 100, which it shows rounded up.
  const most = values.chest === 'trade' ? 99 : 100
  if (!(hp > 0 && hp <= most)) {
    throw new Error(
      `--hp with --chest ${values.chest} is above 0 and up to ${most}, not ${values.hp}`,
    )
  }
  const [room] = values.secret
    ? (level.plan?.rooms ?? []).filter((r) => r.role === 'secret')
    : (level.plan?.rooms ?? [])
        .filter((r) => r.chest && (values.perks === '' ? r.onPath : r.reward === 'perk'))
        .sort((p, q) => p.hops - q.hops)
  if (!room) throw new Error(`${values.level} has no such crate to walk to`)
  const walk = [room.chest.x + 0.5, room.chest.z + 0.5]
  if (values.secret) {
    // The wall is a closed door to the route finder until it has opened in the game, so the walk
    // to the crate waits for it and then marks it open here too.
    const wall = level.plan.secret
    steps.push(
      {
        walk: [wall.x - wall.dx + 0.5, wall.z - wall.dz + 0.5],
        within: 0.1,
        clear: true,
      },
      { face: [wall.x + 0.5, wall.z + 0.5] },
      { use: true },
      { wait: 2 },
      { opened: wall },
    )
  }
  steps.push({ walk, within: CRATE_REACH - 0.2, clear: true }, { crate: room })
}
/** What `--pose` asks for, as [pose, enraged] pairs, checked before anything starts. */
const poses = (values.pose ?? '')
  .split(',')
  .filter(Boolean)
  .map((asked) => {
    const [pose, second] = asked.split(':')
    if (!HELD_POSES.includes(pose) || (second !== undefined && second !== 'enraged')) {
      throw new Error(
        `--pose takes ${HELD_POSES.join(', ')}, each with :enraged or not, not ${asked}`,
      )
    }
    return [pose, second === 'enraged']
  })
/** What `--pose` holds: the creature asked for, or the level's boss. */
const subject = values.creature ?? level.boss
if (poses.length > 0 && !subject)
  throw new Error(`${values.level} has no boss to hold; name a --creature`)
/** Where `--pose` stood, filled in as it goes. */
let posed = null

// How each choice is taken, in the order they come up; the game puts the cards up for 0.4 s first.
const ways = values.perks === '' ? [] : values.perks.split(',')
const taken = []
/** What `--drum` saw, filled in as it goes. */
let burst = null
/** What came of the crate `--chest` walks to, filled in as it is worked. */
let crate = null

const server = await createServer({
  configFile: join(ROOT, 'vite.config.ts'),
  logLevel: 'error',
  server: { port: 0 },
})
await server.listen()
const browser = await launch()
const size = { width: 1280, height: 800 }
const context = await browser.newContext({ viewport: size, recordVideo: { dir: out, size } })
const page = await context.newPage()
const errors = []
page.on('pageerror', (e) => errors.push(String(e)))
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))

const url = `${server.resolvedUrls.local[0]}game/?playtest&level=${values.level}&seed=${values.seed}`
const samples = []
let frames = 0
let gpu = 'unknown'
let stopped = null
let died = null

try {
  await page.goto(url)
  await page.waitForFunction(() => window.slugPlaytest, null, { timeout: 30_000 })
  gpu = await page.evaluate(() => {
    const gl = document.createElement('canvas').getContext('webgl2')
    const info = gl?.getExtension('WEBGL_debug_renderer_info')
    return info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : 'unknown'
  })
  await page.mouse.click(size.width / 2, size.height / 2)
  await page.waitForFunction(() => window.slugPlaytest.state().engaged, null, { timeout: 10_000 })
  if (values.drum) await burstDrum()
  else if (poses.length > 0) await photograph()
  else await drive()
} finally {
  const video = join(out, 'play.webm')
  await context.close()
  await page.video().saveAs(video)
  await page.video().delete()
  await browser.close()
  await server.close()
  write(video)
}

function framePath() {
  return join(out, 'frames', `${String(frames++).padStart(3, '0')}.png`)
}

function state() {
  return page.evaluate(() => window.slugPlaytest.state())
}

/** The facing that puts the crosshair on a point `y` world units up. */
function aim(player, target, y) {
  const flat = Math.hypot(target.x - player.x, target.z - player.z) * level.cellSize
  return {
    yaw: facing(player.x, player.z, target.x, target.z),
    pitch: Math.atan2(y - eye, Math.max(flat, 1e-6)),
  }
}

/** Turn with the mouse, as a person would; 0.0022 radians a pixel. */
async function look(from, to) {
  const yaw = Math.atan2(Math.sin(to.yaw - from.yaw), Math.cos(to.yaw - from.yaw))
  // The game reads `movementX` off a document mouse move, so one is sent with the whole turn in it.
  const dx = -yaw / 0.0022
  const dy = -(to.pitch - from.pitch) / 0.0022
  await page.evaluate(
    ([movementX, movementY]) =>
      document.dispatchEvent(new MouseEvent('mousemove', { movementX, movementY })),
    [dx, dy],
  )
  // The game takes the move in on its next tick, unless the player has died. A
  // second turn worked out from the old facing would add to this one.
  await page.waitForFunction((want) => {
    const { player, dead } = window.slugPlaytest.state()
    const off = player.yaw - want
    return dead || Math.abs(Math.atan2(Math.sin(off), Math.cos(off))) < 0.05
  }, to.yaw)
}

async function click(held = 60) {
  await page.mouse.down()
  await page.waitForTimeout(held)
  await page.mouse.up()
}

/** Open the crate of a cleared room from where the player stands, and do with it what `--chest` says. */
async function workCrate(room) {
  const until = (test) =>
    page.waitForFunction(test, room.id, { timeout: 5_000 }).then(
      () => true,
      () => false,
    )
  const shot = (name) => page.screenshot({ path: join(out, 'frames', `crate-${name}.png`) })
  const holds = async () => (await state()).rooms.held[room.id]
  const emptied = () => until((id) => window.slugPlaytest.state().rooms.held[id].length === 0)
  // A press is told from a hold by the game's own clock, which on a busy machine runs behind the
  // wall's: a press timed here could fall between two ticks and never be seen.
  const pressed = async (held) => {
    await page.keyboard.down('KeyE')
    const from = (await state()).seconds
    await page.waitForFunction((t) => window.slugPlaytest.state().seconds > t, from + held)
  }
  crate = { room: room.id, pays: room.reward, opened: false, held: [], done: false }

  await until((id) => window.slugPlaytest.state().rooms.states[id] === 'cleared')
  await page.evaluate((hp) => window.slugPlaytest.setHealth(hp), Number(values.hp))
  const { player } = await state()
  await look(player, aim(player, { x: room.chest.x + 0.5, z: room.chest.z + 0.5 }, CHEST_HOVER / 2))
  await page.waitForTimeout(200)
  await shot('1-shut')
  await page.keyboard.press('KeyE')
  crate.opened = await until((id) => window.slugPlaytest.state().rooms.opened[id])
  if (!crate.opened) return
  crate.held = await holds()
  // The lid takes 0.4 s to swing back, and the item then rises over the box.
  await page.waitForTimeout(1200)
  await shot('2-open')
  if (values.chest === 'leave') {
    crate.done = true
    return
  }

  crate.before = (await state()).hp
  if (values.chest === 'trade') {
    // A hold pays at 0.6 s, and its bar shows from 0.2 s.
    await pressed(0.3)
    await shot('3-holding')
    await emptied()
    await page.keyboard.up('KeyE')
  } else {
    await pressed(0)
    await page.keyboard.up('KeyE')
    await emptied()
  }
  await page.waitForTimeout(200)
  await shot(`4-${values.chest}`)
  crate.after = (await state()).hp
  crate.left = await holds()
  crate.done = crate.left.length === 0 && (values.chest !== 'trade' || crate.after > crate.before)
}

/** Two drawn frames, so a picture taken after a change shows it. */
function drawn() {
  return page.evaluate(
    () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
  )
}

/**
 * Shoot a drum beside two creatures. They stand a cell and 1.2 cells to either side of it, across
 * the line of fire, so the shot neither meets them nor is drawn towards them, with a clear line to
 * the drum; the player stands three cells off with a clear line to it as well.
 */
async function burstDrum() {
  const now = await state()
  const clear = (a, b) => hasLineOfSight(level, a.x, a.z, b.x, b.z)
  const floor = (p) => {
    const at = level.cells[Math.floor(p.z) * level.width + Math.floor(p.x)]
    return Boolean(at?.floor && !at.door)
  }
  const free = now.creatures
    .map((c, i) => ({ ...c, i }))
    .filter((c) => c.alive && c.type !== level.boss)
  if (free.length < 2) throw new Error('fewer than two creatures to stand by the drum')
  let plan = null
  for (const drum of now.drums) {
    for (const range of [3, 2.5, 3.5]) {
      for (let k = 0; k < 16 && !plan; k++) {
        const bearing = (k * Math.PI) / 8
        const step = movementDelta(bearing, 0, range)
        const player = { x: drum.x + step.x, z: drum.z + step.z }
        if (!floor(player) || !clear(player, drum)) continue
        // Where a creature could stand: a cell to a cell and a quarter from the drum, in sight of
        // it, and well off the line of fire so the shot meets the drum first.
        const spots = []
        for (const d of [1, 1.25]) {
          for (let j = 0; j < 16; j++) {
            const at = movementDelta((j * Math.PI) / 8, 0, d)
            const spot = { x: drum.x + at.x, z: drum.z + at.z }
            const along = (spot.x - drum.x) * -step.x + (spot.z - drum.z) * -step.z
            const across = Math.abs((spot.x - drum.x) * step.z - (spot.z - drum.z) * step.x) / range
            if (floor(spot) && clear(drum, spot) && (along / range > 0 || across > 0.7))
              if (across > 0.7) spots.push(spot)
          }
        }
        const apart = spots.find((q) => spots.some((r) => Math.hypot(q.x - r.x, q.z - r.z) > 0.8))
        if (!apart) continue
        const other = spots.find((r) => Math.hypot(apart.x - r.x, apart.z - r.z) > 0.8)
        plan = { drum, player, spots: [apart, other] }
      }
    }
    if (plan) break
  }
  if (!plan) throw new Error(`no drum on ${values.level} has room for two creatures and a shot`)
  const { drum, player, spots } = plan
  const yaw = facing(player.x, player.z, drum.x, drum.z)
  // The drum is 1.15 units tall; the crosshair goes on its middle.
  const pitch = Math.atan2(1.15 / 2 - eye, 3 * level.cellSize)
  await page.evaluate(
    ([x, z, w, p]) => window.slugPlaytest.place(x, z, w, p),
    [player.x, player.z, yaw, pitch],
  )
  for (const [n, spot] of spots.entries()) {
    const c = free[n]
    await page.evaluate(
      ([i, at]) => window.slugPlaytest.pose(i, at),
      [c.i, { x: spot.x, z: spot.z, facing: yaw, pose: 'stand' }],
    )
  }
  await drawn()
  frames++
  await page.screenshot({ path: join(out, 'frames', 'drum-before.png') })
  const before = await state()
  await page.evaluate(() => window.slugPlaytest.hold(false))
  // A held world takes a beat to start, and the first press may only wind the weapon; shoot
  // until it splits or three shots have gone, never moving off the drum.
  await page.waitForTimeout(300)
  for (let shots = 0; shots < 3; shots++) {
    await click(120)
    await page.waitForTimeout(350)
    if ((await state()).drums.some((d) => d.split)) break
  }
  frames++
  await page.screenshot({ path: join(out, 'frames', 'drum-after.png') })
  const after = await state()
  const at = free.slice(0, 2).map((c, n) => ({
    type: c.type,
    away: Math.hypot(spots[n].x - drum.x, spots[n].z - drum.z),
    before: before.creatures[c.i].brine,
    after: after.creatures[c.i].brine,
  }))
  burst = {
    shotFrom: player,
    split: after.drums.filter((d) => d.split).length,
    hit: after.drums.findIndex((d) => d.x === drum.x && d.z === drum.z && d.split) >= 0,
    puddles: [before.puddles, after.puddles],
    hp: [before.hp, after.hp],
    armour: [before.armour, after.armour],
    at,
  }
  burst.ok =
    burst.hit &&
    after.puddles === before.puddles + 1 &&
    after.hp === before.hp &&
    after.armour === before.armour &&
    at.every((c) => c.after > 0 && c.before === 0)
}

/** What `--drum` saw, for the report. */
function burstLines() {
  const b = burst
  if (!b) return ['- drum: NOT RUN']
  return [
    `- drum: ${b.ok ? 'split' : 'FAILED'}; drums split ${b.split}, puddles ${b.puddles[0]} to ${b.puddles[1]}, health ${b.hp[0]} to ${b.hp[1]}, armour ${b.armour[0]} to ${b.armour[1]}`,
    ...b.at.map(
      (c) =>
        `  - ${c.type} ${c.away.toFixed(2)} cells from the drum: brine ${c.before.toFixed(2)} to ${c.after.toFixed(2)} s`,
    ),
  ]
}

/**
 * The boss, or the `--creature`, held in each `--pose` under the ceiling lamp nearest its post. Each
 * pose is taken from three cells off and from a cell and a half, side on and head on, with its
 * middle under the lamp and then slid a quarter of a cell at a time towards the camera's right, so
 * the fitting crosses it from the middle of its back to past its edge.
 */
async function photograph() {
  const now = await state()
  const index = now.creatures.findIndex((c) => c.type === subject)
  if (index < 0) throw new Error(`seed ${values.seed} of ${values.level} places no ${subject}`)
  const { post } = now.creatures[index]
  const cell = (x, z) => Math.floor(z) * level.width + Math.floor(x)
  const room = level.plan.rooms.find((r) => r.cells.includes(cell(post.x, post.z)))
  const lamp = placeLamps(level)
    .filter((l) => l.overhead && room?.cells.includes(cell(l.x, l.z)))
    .sort(
      (a, b) => Math.hypot(a.x - post.x, a.z - post.z) - Math.hypot(b.x - post.x, b.z - post.z),
    )[0]
  if (!lamp) throw new Error(`no ceiling lamp hangs in ${subject}'s room`)
  // The camera stands off the lamp on the first bearing with three cells of open floor.
  const off = (bearing, d) => {
    const step = movementDelta(bearing, 0, d)
    return { x: lamp.x + step.x, z: lamp.z + step.z }
  }
  const open = (p) => {
    const at = level.cells[cell(p.x, p.z)]
    return at?.floor && !at.door && hasLineOfSight(level, p.x, p.z, lamp.x, lamp.z)
  }
  const bearing = Array.from({ length: 16 }, (_, k) => (k * Math.PI) / 8).find((b) =>
    open(off(b, 3)),
  )
  if (bearing === undefined) throw new Error('no open floor three cells from the lamp')
  posed = { lamp, cameras: [], shots: [] }
  const shoot = async (name, at) => {
    await page.evaluate(([i, request]) => window.slugPlaytest.pose(i, request), [index, at])
    await drawn()
    frames++
    await page.screenshot({ path: join(out, 'frames', `${name}.png`) })
    posed.shots.push({ name, ...at })
  }
  for (const d of [3, 1.5]) {
    const camera = { ...off(bearing, d), d }
    posed.cameras.push(camera)
    const yaw = facing(camera.x, camera.z, lamp.x, lamp.z)
    // Aimed a little under the fitting, so the crosshair is not drawn over it.
    const aimY = level.wallHeight * (d > 2 ? 0.7 : 0.8)
    const pitch = Math.atan2(aimY - eye, d * level.cellSize)
    await page.evaluate(
      ([x, z, y, p]) => window.slugPlaytest.place(x, z, y, p),
      [camera.x, camera.z, yaw, pitch],
    )
    const right = movementDelta(yaw, 1, 0)
    const back = movementDelta(yaw, 0, -2)
    const from = `${d}cells`
    // The lamp with nothing under it, and her out of sight behind the camera.
    await shoot(`${from}-lamp-alone`, {
      x: camera.x + back.x,
      z: camera.z + back.z,
      facing: yaw,
      pose: 'stand',
    })
    for (const [pose, enraged] of poses) {
      for (const [side, turn] of [
        ['side', Math.PI / 2],
        ['head', Math.PI],
      ]) {
        for (const slide of [0, 0.25, 0.5]) {
          await shoot(`${from}-${side}-${pose}${enraged ? '-enraged' : ''}-${slide.toFixed(2)}`, {
            x: lamp.x + right.x * slide,
            z: lamp.z + right.z * slide,
            facing: yaw + turn,
            pose,
            enraged,
          })
        }
      }
    }
  }
}

async function drive() {
  const started = Date.now()
  const elapsed = () => (Date.now() - started) / 1000
  let at = 0
  let since = 0
  let path = null
  let nextFrame = 0
  let nextSample = 0
  let clock = 0

  while (elapsed() < seconds) {
    const now = await state()
    const t = elapsed()
    // A click made as the player dies restarts the level, which shows only as
    // the run's clock going back.
    if (now.dead || now.seconds < clock) {
      samples.push({ t, ...now, hp: 0 })
      died = t
      await page.screenshot({ path: framePath() })
      return
    }
    clock = now.seconds
    if (t >= nextSample) {
      samples.push({ t, ...now })
      nextSample += 0.5
    }
    if (t >= nextFrame) {
      await page.screenshot({ path: framePath() })
      nextFrame += every
    }
    if (now.choice && taken.length < ways.length) {
      await page.keyboard.up('KeyW')
      await page.screenshot({ path: framePath() })
      await page.waitForTimeout(600)
      const way = ways[taken.length]
      // A key takes the second card, as does the arrow before Enter, so it differs from the lit first one a click takes.
      if (way === 'key') await page.keyboard.press('Digit2')
      else if (way === 'enter') {
        await page.keyboard.press('ArrowRight')
        await page.keyboard.press('Enter')
      } else await click(80)
      await page.waitForFunction(() => window.slugPlaytest.state().choice === null, null, {
        timeout: 5_000,
      })
      const after = await state()
      taken.push({ way, offered: now.choice.ids, held: after.perks })
      await page.screenshot({ path: framePath() })
      continue
    }
    const { player } = now
    // Kept up to date through the turn: a second turn worked out from the facing the loop began with
    // would miss, and `look` would wait for a facing that never comes while the player is bitten.
    let facingNow = player
    const turn = async (to) => {
      await look(facingNow, to)
      facingNow = to
    }
    const nearest = now.creatures
      .filter((c) => c.alive && c.inSight && Math.hypot(c.x - player.x, c.z - player.z) < 12)
      .sort(
        (a, b) =>
          Math.hypot(a.x - player.x, a.z - player.z) - Math.hypot(b.x - player.x, b.z - player.z),
      )[0]
    // The saw bites only once its chain is up to speed, so a tap does nothing.
    const held = now.weapon === 'saltsaw' ? 400 : 60
    const shootNearest = async () => {
      if (!nearest) return
      await turn(aim(player, nearest, (nearest.height * level.wallHeight) / 2))
      await click(held)
    }

    if (values.player === 'hold') await shootNearest()

    const step = steps[at]
    if (step) {
      const next = () => {
        at++
        since = elapsed()
        path = null
      }
      const from = Math.floor(player.z) * level.width + Math.floor(player.x)
      /** Walk at the middle of a cell for this turn of the loop; true once within `near` of it. */
      const toward = async (cell, near) => {
        const x = (cell % level.width) + 0.5
        const z = Math.floor(cell / level.width) + 0.5
        if (Math.hypot(x - player.x, z - player.z) < near) return true
        await turn({ yaw: facing(player.x, player.z, x, z), pitch: 0 })
        await page.keyboard.down('KeyW')
        // At doors only: near a crate the same key opens it, and a second press takes what is in it.
        if (level.cells[from].door || level.cells[cell].door) await page.keyboard.press('KeyE')
        return false
      }
      if ('walk' in step && step.clear && now.rooms?.left > 0) {
        // The bars lift only once the room is clear, so go and find what is out of sight in it, a
        // clutch included. Creatures move, so the way to them is worked out afresh each time.
        path = null
        const quarry = new Set(now.rooms.fight)
        const hunt = nearest ? null : route(level, from, (i) => quarry.has(i))
        if (hunt) await toward(hunt[1], 0)
        else {
          await page.keyboard.up('KeyW')
          await shootNearest()
        }
      } else if ('walk' in step) {
        const goal = Math.floor(step.walk[1]) * level.width + Math.floor(step.walk[0])
        const gap = Math.hypot(step.walk[0] - player.x, step.walk[1] - player.z)
        path ??= from === goal ? [] : route(level, from, (i) => i === goal)?.slice(1)
        if (!path) {
          stopped = `step ${at + 1}: no way there`
          at = steps.length
        } else if (path.length === 0 || gap < (step.within ?? 0)) {
          await page.keyboard.up('KeyW')
          next()
        } else {
          // Movement is relative to the facing, so stand still to shoot and
          // turn back before walking on.
          if ((step.fight || step.clear) && nearest) {
            await page.keyboard.up('KeyW')
            await shootNearest()
          }
          if (await toward(path[0], step.near ?? 0.35)) path.shift()
        }
      } else if ('opened' in step) {
        level.cells[step.opened.z * level.width + step.opened.x].open = true
        next()
      } else if ('crate' in step) {
        await workCrate(step.crate)
        next()
      } else if ('face' in step) {
        await turn({ yaw: facing(player.x, player.z, step.face[0], step.face[1]), pitch: 0 })
        next()
      } else if ('turn' in step) {
        await turn({ yaw: facingNow.yaw - (step.turn * Math.PI) / 180, pitch: facingNow.pitch })
        next()
      } else if ('wait' in step) {
        await page.keyboard.up('KeyW')
        if (elapsed() - since >= step.wait) next()
      } else if ('fire' in step) {
        if (step.at === 'nearest') await shootNearest()
        else await click(held)
        if (elapsed() - since >= step.fire) next()
      } else if ('weapon' in step) {
        // The saw has no number key; F is its only way up, and it also puts it away.
        const slots = ['saltshaker', 'grinder', 'sprinkler', 'icemelter', 'saltlick']
        if (step.weapon === 'saltsaw') {
          if (now.weapon !== 'saltsaw') await page.keyboard.press('KeyF')
        } else await page.keyboard.press(`Digit${slots.indexOf(step.weapon) + 1}`)
        next()
      } else if ('take' in step || 'trade' in step) {
        // A tap is under 0.2 s and a hold is past 0.6 s.
        await page.keyboard.up('KeyW')
        await page.keyboard.down('KeyE')
        await page.waitForTimeout('take' in step ? 80 : 900)
        await page.keyboard.up('KeyE')
        next()
      } else {
        await page.keyboard.press('KeyE')
        next()
      }
    } else if (values.chest && elapsed() - since >= 2) return
    await page.waitForTimeout(50)
  }
}

/** What became of the crate `--chest` was sent to, for the report. */
function crateLine() {
  if (!crate) {
    const last = samples.at(-1)
    const where = last ? ` at ${last.player.x.toFixed(1)},${last.player.z.toFixed(1)}` : ''
    const left = last?.rooms?.left ? `, locked in with ${last.rooms.left} left` : ''
    const why = died === null ? ` in ${seconds}s; stopped` : '; died'
    return `NOT REACHED${why}${where}${left}`
  }
  const which = `room ${crate.room}, set to pay ${crate.pays}`
  if (!crate.opened) return `${which}: reached and NOT OPENED`
  const inside = `${which}: opened, holding ${crate.held.join(' + ')}`
  if (values.chest === 'leave') return `${inside}; left there`
  const health = `health ${crate.before.toFixed(1)} to ${crate.after.toFixed(1)}`
  if (!crate.done) return `${inside}; ${values.chest} FAILED, ${health}`
  return `${inside}; ${values.chest === 'take' ? 'taken' : 'traded'}, ${health}`
}

/** Where `--pose` put the lamp, the camera and the creature it held, for the report. */
function poseLines() {
  const at = (p) => `${p.x.toFixed(2)},${p.z.toFixed(2)}`
  return [
    `- ${subject} held under the ceiling lamp at ${at(posed.lamp)}, from ${posed.cameras.map(at).join(' and ')}`,
    ...posed.shots.map(
      (s) =>
        `  - frames/${s.name}.png: ${s.pose}${s.enraged ? ' enraged' : ''} at ${at(s)}, facing ${s.facing.toFixed(2)}`,
    ),
  ]
}

function write(video) {
  const rows = samples.map((s) => {
    const hunting = s.creatures.filter((c) => c.hunting)
    const near = hunting.filter((c) => Math.hypot(c.x - s.player.x, c.z - s.player.z) <= 4)
    return `| ${s.t.toFixed(1)} | ${s.hp.toFixed(0)} | ${hunting.length} | ${near.length} | ${s.player.x.toFixed(1)},${s.player.z.toFixed(1)} |`
  })
  const lines = [
    '# Live playtest',
    '',
    `- ${values.level}, seed ${values.seed}, ${posed ? 'held for pictures' : `player ${values.player}`}`,
    `- drawn by: ${gpu}`,
    `- video: ${video}`,
    `- frames: ${frames}, in frames/`,
    `- page errors: ${errors.length === 0 ? 'none' : ''}`,
    ...errors.map((e) => `  - ${e}`),
    ...(died === null ? [] : [`- died at ${died.toFixed(1)}s, where the run ends`]),
    ...(stopped ? [`- script stopped: ${stopped}`] : []),
    ...(values.chest ? [`- crate: ${crateLine()}`] : []),
    ...(posed ? poseLines() : []),
    ...(values.drum ? burstLines() : []),
    '',
    ...taken.map(
      (t) =>
        `- perk taken by ${t.way}: offered ${t.offered.join(', ')}; held after: ${t.held.join(', ')}`,
    ),
    '',
    ...(posed || values.drum
      ? []
      : [
          '| seconds | health | hunting | on you | at |',
          '| --- | --- | --- | --- | --- |',
          ...rows,
        ]),
    '',
  ]
  writeFileSync(join(out, 'live.md'), lines.join('\n'))
  console.log(join(out, 'live.md'))
  if (values.chest) console.log(`crate: ${crateLine()}`)
  if (errors.length > 0 || (samples.length === 0 && !values.drum)) process.exitCode = 1
  if (values.chest && !crate?.done) process.exitCode = 1
  if (values.drum) {
    console.log(burstLines().join('\n'))
    if (!burst?.ok) process.exitCode = 1
  }
}

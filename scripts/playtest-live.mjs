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
  --level <id>         e1m1 to e1m5 (default e1m1); e1m1 is the floor the seed draws
  --seed <n>           where creatures stand (default 7)
  --player <name>      still, hold or script (default hold)
  --script <file>      the same JSON steps the headless script player takes
  --doorway            on a generated floor, first walk into the first fight's doorway, open it and face in
  --chest <how>        after the doorway, walk to the first perk crate, fighting on the way, open it with E
                       and then take (tap E), trade (hold E) or leave it
  --perks <ways>       how to take each perk choice that comes up: key, click or enter, comma separated
  --seconds <n>        how long to watch (default 12)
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
    perks: { type: 'string', default: '' },
    seconds: { type: 'string', default: '12' },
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

const seconds = Number(values.seconds)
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
  const room = level.plan?.rooms.find((r) => r.reward === 'perk' && r.chest)
  if (!room) throw new Error(`${values.level} has no perk crate to walk to`)
  const at = [room.chest.x + 0.5, room.chest.z + 0.5]
  // Stand in the crate's cell and look at it from a step off: a crate is open to whoever is within reach and looking.
  steps.push({ walk: at, fight: true }, { wait: 1 }, { face: at }, { use: true }, { wait: 1 })
  if (values.chest !== 'leave') steps.push({ [values.chest]: true })
}
// How each choice is taken, in the order they come up; the game puts the cards up for 0.4 s first.
const ways = values.perks === '' ? [] : values.perks.split(',')
const taken = []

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
  await drive()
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

/** Turn with the mouse, as a person would; 0.0022 radians a pixel. */
async function look(from, to) {
  const yaw = Math.atan2(Math.sin(to.yaw - from.yaw), Math.cos(to.yaw - from.yaw))
  // The game reads `movementX` off a document mouse move. Sending that directly rather than moving
  // the pointer keeps a long run of turns in one direction from carrying the pointer off the page,
  // where moves are no longer delivered.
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
    const nearest = now.creatures
      .filter((c) => c.alive && c.inSight && Math.hypot(c.x - player.x, c.z - player.z) < 12)
      .sort(
        (a, b) =>
          Math.hypot(a.x - player.x, a.z - player.z) - Math.hypot(b.x - player.x, b.z - player.z),
      )[0]
    // Knee-high creatures close up fall outside the autoaim of a level shot.
    const at3 = (target) => {
      const flat = Math.hypot(target.x - player.x, target.z - player.z) * level.cellSize
      const middle = (target.height * level.wallHeight) / 2
      return {
        yaw: facing(player.x, player.z, target.x, target.z),
        pitch: Math.atan2(middle - eye, Math.max(flat, 1e-6)),
      }
    }
    // The saw bites only once its chain is up to speed, so a tap does nothing.
    const held = now.weapon === 'saltsaw' ? 400 : 60
    const shootNearest = async () => {
      if (!nearest) return
      await look(player, at3(nearest))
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
      if ('walk' in step) {
        const goal = Math.floor(step.walk[1]) * level.width + Math.floor(step.walk[0])
        const from = Math.floor(player.z) * level.width + Math.floor(player.x)
        path ??=
          from === goal ? [] : route(level, from, (i) => i === goal, new Set(now.keys))?.slice(1)
        if (!path) {
          stopped = `step ${at + 1}: no way there with the cards held`
          at = steps.length
        } else if (path.length === 0) {
          await page.keyboard.up('KeyW')
          next()
        } else {
          const x = (path[0] % level.width) + 0.5
          const z = Math.floor(path[0] / level.width) + 0.5
          if (Math.hypot(x - player.x, z - player.z) < (step.near ?? 0.35)) path.shift()
          else {
            // Movement is relative to the facing, so stand still to shoot and
            // turn back before walking on.
            let facingNow = player
            if (step.fight && nearest) {
              await page.keyboard.up('KeyW')
              await shootNearest()
              facingNow = at3(nearest)
            }
            await look(facingNow, { yaw: facing(player.x, player.z, x, z), pitch: 0 })
            await page.keyboard.down('KeyW')
            // Doors on the way; pressing use at anything else does nothing.
            await page.keyboard.press('KeyE')
          }
        }
      } else if ('face' in step) {
        await look(player, {
          yaw: facing(player.x, player.z, step.face[0], step.face[1]),
          pitch: 0,
        })
        next()
      } else if ('turn' in step) {
        await look(player, { yaw: player.yaw - (step.turn * Math.PI) / 180, pitch: player.pitch })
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
    }
    await page.waitForTimeout(50)
  }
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
    `- ${values.level}, seed ${values.seed}, player ${values.player}`,
    `- drawn by: ${gpu}`,
    `- video: ${video}`,
    `- frames: ${frames}, in frames/`,
    `- page errors: ${errors.length === 0 ? 'none' : ''}`,
    ...errors.map((e) => `  - ${e}`),
    ...(died === null ? [] : [`- died at ${died.toFixed(1)}s, where the run ends`]),
    ...(stopped ? [`- script stopped: ${stopped}`] : []),
    '',
    ...taken.map(
      (t) =>
        `- perk taken by ${t.way}: offered ${t.offered.join(', ')}; held after: ${t.held.join(', ')}`,
    ),
    '',
    '| seconds | health | hunting | on you | at |',
    '| --- | --- | --- | --- | --- |',
    ...rows,
    '',
  ]
  writeFileSync(join(out, 'live.md'), lines.join('\n'))
  console.log(join(out, 'live.md'))
  if (errors.length > 0 || samples.length === 0) process.exitCode = 1
}

// Play the game headlessly and write what it was like. `--help` lists the options.
//
// The simulation and the report are TypeScript in src/game/sim/; this only
// reads the command line, builds the ref's tree and writes files.

import { execFileSync } from 'node:child_process'
import {
  appendFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, isAbsolute, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { runnerImport } from 'vite'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')

const HELP = `npm run playtest -- [options]
  --level <id|all>     e1m1 to e1m5, comma separated (default all); each is a floor generated from each seed
  --player <name>      bot, hold, still, explore or script, comma separated (default bot)
  --rolls <n>          seeds 1 to n (default 16)
  --seed <n>           one seed instead of --rolls
  --script <file>      JSON list of steps for the script player
  --seconds <n>        stop a run after this long (default 600, 60 for hold and still)
  --salt <n>           Salt Shaker starts for the bot (default 40, 0 for none)
  --doorway            start in the first fight's doorway, door open, on the generated e1m1
  --against <ref>      play the same seeds on that git ref and print the difference
  --out <dir>          where to write; must be outside the repo`

const { values } = parseArgs({
  options: {
    level: { type: 'string', default: 'all' },
    player: { type: 'string', default: 'bot' },
    rolls: { type: 'string', default: '16' },
    seed: { type: 'string' },
    script: { type: 'string' },
    seconds: { type: 'string' },
    salt: { type: 'string', default: '40' },
    against: { type: 'string' },
    doorway: { type: 'boolean' },
    out: { type: 'string' },
    help: { type: 'boolean' },
  },
})

if (values.help) {
  console.log(HELP)
  process.exit(0)
}

const number = (name, text) => {
  const value = Number(text)
  if (!Number.isInteger(value) || value < 0) throw new Error(`--${name} wants a whole number`)
  return value
}

const git = (...args) => execFileSync('git', args, { cwd: ROOT, encoding: 'utf8' }).trim()

const stamp = new Date().toISOString().replace(/[:.]/g, '-')
const out = resolve(values.out ?? join(tmpdir(), 'slug-playtest', stamp))
const within = relative(ROOT, out)
if (!within.startsWith('..') && !isAbsolute(within)) {
  throw new Error(`--out ${out} is inside the repo`)
}

const options = {
  levels: values.level.split(','),
  players: values.player.split(','),
  seeds:
    values.seed === undefined
      ? Array.from({ length: number('rolls', values.rolls) }, (_, i) => i + 1)
      : [number('seed', values.seed)],
  saltStarts: number('salt', values.salt),
  seconds: values.seconds === undefined ? undefined : number('seconds', values.seconds),
  doorway: values.doorway ?? false,
  script: values.script === undefined ? undefined : JSON.parse(readFileSync(values.script, 'utf8')),
}
if (options.seeds.length === 0) throw new Error('--rolls must be at least 1')

/** Sources under `src/game/sim/` import these, so a ref can be missing them. */
const HARNESS_NEEDS = ['src/game/weapons/melee.ts']

const load = async (root, file) =>
  (await runnerImport(join(root, file), { root, configFile: false, logLevel: 'error' })).module

/**
 * That ref's game under this tree's harness, so both are measured the same way
 * and a ref from before the harness can still be compared.
 */
async function runOnRef(ref) {
  const sha = git('rev-parse', '--verify', `${ref}^{commit}`)
  const root = mkdtempSync(join(tmpdir(), 'slug-playtest-ref-'))
  try {
    const archive = execFileSync('git', ['archive', sha, 'src', 'package.json'], {
      cwd: ROOT,
      maxBuffer: 1 << 28,
    })
    execFileSync('tar', ['-x', '-C', root], { input: archive })
    rmSync(join(root, 'src/game/sim'), { recursive: true, force: true })
    cpSync(join(ROOT, 'src/game/sim'), join(root, 'src/game/sim'), { recursive: true })
    // Modules the harness imports that a ref from before them does not have.
    for (const file of HARNESS_NEEDS) {
      if (!existsSync(join(root, file))) cpSync(join(ROOT, file), join(root, file))
    }
    // The harness imports the rooms and the episode, which a ref from before generated rooms
    // lacks. A ref that has its own keeps them: copying this tree's would play this tree's
    // generator for both sides of the comparison.
    const rooms = existsSync(join(root, 'src/game/rooms'))
    // The suite reads the run's seed from `run.ts`, which a ref before 80e3aea lacks.
    if (!existsSync(join(root, 'src/game/run.ts'))) {
      cpSync(join(ROOT, 'src/game/run.ts'), join(root, 'src/game/run.ts'))
    }
    if (!rooms) {
      cpSync(join(ROOT, 'src/game/rooms'), join(root, 'src/game/rooms'), {
        recursive: true,
        filter: (path) => !path.endsWith('.test.ts'),
      })
      cpSync(join(ROOT, 'src/game/world/episode.ts'), join(root, 'src/game/world/episode.ts'))
    }
    // A ref from before crates opens its chests by itself, so the harness has no crate to work: give
    // the rooms it keeps the names the harness imports, answering that none is ever shut or open.
    const roomsFile = join(root, 'src/game/rooms/rooms.ts')
    if (rooms && !readFileSync(roomsFile, 'utf8').includes('crateReady')) {
      appendFileSync(
        roomsFile,
        [
          'export const CRATE_REACH = 1.2',
          'export const crateReady = () => false',
          'export const crateHolds = () => false',
          'export const crateAhead = () => -1',
          'export const openCrate = () => null',
          'export const takeCrate = () => ({ any: false })',
          'export const tradeCrate = () => ({ gained: 0, items: 0, counts: false })',
          'export const tradePays = () => 0',
        ].join('\n'),
      )
    }
    symlinkSync(join(ROOT, 'node_modules'), join(root, 'node_modules'), 'dir')
    const { runSuite } = await load(root, 'src/game/sim/suite.ts')
    // A ref from before the rooms plays its own level one, the hand-built one, which a floor would hide.
    return { name: `${ref} (${sha.slice(0, 9)})`, suite: runSuite({ ...options, floors: rooms }) }
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}

const { runSuite } = await load(ROOT, 'src/game/sim/suite.ts')
const { render } = await load(ROOT, 'src/game/sim/report.ts')

const suite = runSuite(options)
const ref = values.against === undefined ? null : await runOnRef(values.against)

const dirty = git('status', '--porcelain') === '' ? '' : ', with uncommitted changes'
const files = render(suite, ref?.suite ?? null, {
  tree: `${git('rev-parse', '--short=9', 'HEAD')}${dirty}`,
  ref: ref?.name ?? null,
  command: `npm run playtest -- ${process.argv.slice(2).join(' ')}`,
})
for (const [name, content] of Object.entries(files)) {
  const path = join(out, name)
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, content)
}
console.log(join(out, 'report.md'))

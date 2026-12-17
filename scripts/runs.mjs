// Whole runs, for tuning difficulty: `node scripts/runs.mjs --player explore --from 1 --to 200`
// prints one JSON line per seed ({seed, finished, ends, seconds}) and a summary.
// Split a range over processes yourself; each process plays its seeds in turn.

import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { runnerImport } from 'vite'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const { values } = parseArgs({
  options: {
    player: { type: 'string', default: 'bot' },
    from: { type: 'string', default: '1' },
    to: { type: 'string', default: '200' },
    finds: { type: 'string', default: '0' },
    perks: { type: 'string', default: 'on' },
  },
})

const { module } = await runnerImport(join(ROOT, 'src/game/sim/episode.ts'), {
  root: ROOT,
  configFile: false,
  logLevel: 'error',
})
for (let seed = Number(values.from); seed <= Number(values.to); seed++) {
  const run = module.playEpisode({
    seed,
    perks: values.perks === 'on',
    player: values.player,
    finds: Number(values.finds),
  })
  console.log(JSON.stringify({ seed, ...run }))
}

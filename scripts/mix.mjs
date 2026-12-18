// What the rooms of each level hold, over seeds: `node scripts/mix.mjs --from 1 --to 200 [--side]`
// prints, per level, creatures per room and the share of rooms holding each type.
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { runnerImport } from 'vite'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const { values } = parseArgs({
  options: {
    from: { type: 'string', default: '1' },
    to: { type: 'string', default: '200' },
    side: { type: 'boolean', default: false },
  },
})
const { module } = await runnerImport(join(ROOT, 'src/game/rooms/mix.ts'), {
  root: ROOT,
  configFile: false,
  logLevel: 'error',
})
for (let level = 0; level < module.LEVEL_COUNT; level++) {
  const mix = module.mixOf(level, Number(values.from), Number(values.to), values.side)
  const per = (n) => (n / mix.rooms).toFixed(2)
  const types = Object.keys(mix.creatures).sort((a, b) => mix.creatures[b] - mix.creatures[a])
  console.log(
    `level ${level + 1} (${values.side ? 'side' : 'way'} rooms ${mix.rooms}): ` +
      types
        .map(
          (t) =>
            `${t} ${per(mix.creatures[t])}/room in ${((100 * mix.roomsWith[t]) / mix.rooms).toFixed(0)}%`,
        )
        .join(', '),
  )
}

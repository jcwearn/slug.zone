import { availableParallelism } from 'node:os'
import { defineConfig } from 'vitest/config'
import SlowestFirstSequencer from './vitest.sequencer.ts'
import { filesFor } from './vitest.halves.ts'

// Deliberately separate from vite.config.ts, matching the other repos: test
// config out of the build config keeps the conflict surface small on branches
// that touch rollupOptions.input, which every new game entry does.
//
// `environment: 'node'` and no jsdom. Everything worth testing here is pure --
// collision, level parsing, weapon state, the seeded RNG -- and save/scores.ts
// takes an injected storage adapter precisely so a Map-backed fake covers it
// without emulating a DOM.
//
// In CI (GitHub sets CI=true) every processor runs a file: vitest's default
// leaves one idle, which is a quarter of a four-processor runner. The sequencer
// starts the long simulation files first; see vitest.durations.ts for why.
//
// TEST_HALF=1 or 2 runs one half of the files, for the two CI runners; see
// vitest.halves.ts. Unset runs them all.
const CI = process.env.CI === 'true'

export default defineConfig({
  test: {
    include: filesFor(process.env.TEST_HALF),
    environment: 'node',
    globals: false,
    ...(CI
      ? {
          maxWorkers: availableParallelism(),
          sequence: { sequencer: SlowestFirstSequencer },
        }
      : {}),
  },
})

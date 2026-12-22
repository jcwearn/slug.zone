import { relative, sep } from 'node:path'
import { BaseSequencer, type TestSpecification } from 'vitest/node'
import { DURATIONS } from './vitest.durations.ts'

// Starts the files in vitest.durations.ts first, slowest first, so the long
// simulations are not the last file a worker picks up. Every other file keeps
// the default order, which is by size when vitest has measured it and otherwise
// as it was found.
export default class SlowestFirstSequencer extends BaseSequencer {
  async sort(files: TestSpecification[]): Promise<TestSpecification[]> {
    const root = this.ctx.config.root
    const seconds = (spec: TestSpecification): number | undefined =>
      DURATIONS[relative(root, spec.moduleId).split(sep).join('/')]

    const known = files
      .filter((spec) => seconds(spec) !== undefined)
      .sort((a, b) => (seconds(b) ?? 0) - (seconds(a) ?? 0))
    const rest = await super.sort(files.filter((spec) => seconds(spec) === undefined))
    return [...known, ...rest]
  }
}

// Reads the JSON lines scripts/runs.mjs wrote (files as arguments) and prints
// the figures the tuning is held to: finished per 100, and where runs end.
import { readFileSync } from 'node:fs'

const runs = process.argv
  .slice(2)
  .flatMap((file) =>
    readFileSync(file, 'utf8')
      .split('\n')
      .filter((l) => l.startsWith('{')),
  )
  .map((l) => JSON.parse(l))
const n = runs.length
const reached = [0, 0, 0, 0, 0]
const ended = [0, 0, 0, 0, 0]
const stalls = {}
for (const run of runs) {
  run.ends.forEach((end, i) => {
    reached[i]++
    if (end !== 'exit') {
      ended[i]++
      stalls[end] = (stalls[end] ?? 0) + 1
    }
  })
}
console.log(
  `runs ${n}, finished ${runs.filter((r) => r.finished).length} (${((100 * runs.filter((r) => r.finished).length) / n).toFixed(1)} per 100)`,
)
reached.forEach((r, i) =>
  console.log(
    `level ${i + 1}: reached ${r}, ended ${ended[i]} (${r ? ((100 * ended[i]) / r).toFixed(1) : '-'}% of those)`,
  ),
)
console.log('endings other than exit', JSON.stringify(stalls))

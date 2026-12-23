// Seconds each long test file took with both CI halves run at once locally, four workers each,
// read by vitest.sequencer.ts to start them first in CI and by vitest.halves.ts
// to split the files between the two CI runners.
//
// Why a table: these files run their simulations while the file loads, so vitest
// records them as taking 2 to 4 ms, and CI keeps no timing cache to learn better.
// Without the table they start last and the slowest one ends the run.
//
// A new long simulation file goes here, with its seconds from a local run. A key
// that matches no file is silently ignored, so a rename moves the file back to
// the size order: update the key with the rename.
export const DURATIONS: Readonly<Record<string, number>> = {
  'src/game/sim/difficulty.explore.finds.test.ts': 125,
  'src/game/sim/difficulty.explore.test.ts': 116,
  'src/game/playthrough.test.ts': 123,
  'src/game/sim/difficulty.bot.finds.test.ts': 66,
  'src/game/sim/difficulty.bot.test.ts': 66,
  'src/game/rooms/doorway.test.ts': 44,
  'src/game/rooms/nolock.others.test.ts': 38,
  'src/game/rooms/nolock.finds.test.ts': 34,
  'src/game/rooms/nolock.bot-a.test.ts': 27,
  'src/game/rooms/nolock.bot-b.test.ts': 27,
  'src/game/rooms/crates.finds.test.ts': 22,
  'src/game/rooms/hallway.outside.a.test.ts': 20,
  'src/game/world/decor.test.ts': 30,
  'src/game/rooms/hallway.outside.b.test.ts': 20,
  'src/game/rooms/crates.explore.test.ts': 21,
  'src/game/rooms/hallway.mash.a.test.ts': 13,
  'src/game/rooms/hallway.mash.b.test.ts': 14,
  'src/game/rooms/hallway.mash.c.test.ts': 13,
  'src/game/world/lightgrid.test.ts': 18,
  'src/game/rooms/crates.bot.test.ts': 12,
}

---
name: playtest
description: Play a change to creatures, levels or weapons before and after, look at what happened and write the playtest report for its pull request. Use when a change could alter how a fight plays.
---

# Playtest a change

Numbers say what happened. They do not say whether it is any good: open the
replays and the live frames and look.

## 1. Compare the same seeds

```sh
npm run playtest -- --level all --player bot,hold,still,explore --against main
```

`report.md` and everything beside it is written to a folder outside the repo,
and the command prints where. `--against` plays the ref's game under this
tree's harness, so a change to `src/game/sim/` does not show in the comparison.
Run it again on a narrower `--level` or `--player` while tuning.

| player    | what it does                                    | what it is for                 |
| --------- | ----------------------------------------------- | ------------------------------ |
| `bot`     | knows the way, fights what blocks it            | can the level still be beaten  |
| `explore` | walks what it has not seen, fights what it sees | how a first visit unfolds      |
| `hold`    | stands at the spawn and shoots what it sees     | what comes to the player       |
| `still`   | stands at the spawn and does nothing            | who sets off without provoking |
| `script`  | follows `--script steps.json`                   | one situation, on purpose      |

Level one is generated: its spawn is an empty, cleared room, so `hold` and `still`
there meet nothing. Add `--doorway` (on `playtest` and `playtest:live`) to start them
in the first fight's doorway instead.

A script is a JSON list, one verb a step:

```json
[
  { "wait": 2 },
  { "walk": [12.5, 8.5], "fight": true },
  { "turn": 90 },
  { "face": [3.5, 8.5] },
  { "weapon": "grinder" },
  { "fire": 1.5, "at": "nearest" },
  { "use": true }
]
```

`walk` and `face` take cell coordinates as `[x, z]`; `turn` is degrees to the
right; `wait` and `fire` are seconds. If a step cannot be done, the report says
which and why.

## 2. Open two replays

```sh
npm run playtest:live -- --render <out>/replays/e1m1-explore-1.svg <out>/ref/replays/e1m1-explore-1.svg
```

That writes a PNG beside each. Look at the same roll before and after, one
level the change touched and one roll the report names as a worst case. Read
where the player was when each creature set off, and what the creatures did
before they noticed anything.

## 3. Run the live check

```sh
npm run playtest:live -- --level e1m1 --player hold --doorway --seconds 12
```

It drives the real game in headless Chrome on the GPU and writes `play.webm`,
`frames/` and `live.md`. Open the frames. A page error fails the command. Needs
Chrome installed and, once, `npx playwright-core install ffmpeg`.

For a change to crates or perks, walk to one and work it:

```sh
npm run playtest:live -- --chest trade --hp 40
npm run playtest:live -- --chest take --perks key
```

The first clears its way to the first crate on the way out, opens it and holds E.
The second goes to the nearest perk crate instead, taps E and picks a card.
`frames/crate-*.png` show the crate shut, open, held and after, `live.md` says what
came of it, and the command fails if the crate was not reached or not emptied.

For a change to how the boss is drawn or what hangs over her, hold her still:

```sh
npm run playtest:live -- --level e1m5 --seed 7 --pose stand,walk,windup,windup:enraged,roar,call
```

Nothing is played. She is held under the ceiling lamp nearest her post in each
pose at its tallest, slid sideways a quarter cell at a time, and photographed from
3 and 1.5 cells, from the side and head on, with one frame of the lamp alone.
`--creature brute` holds the first Brute of the level instead, and so for any type
the level has.

## 4. Put the report in the pull request

Say what moved, naming the roll behind each worst number. Include two replays,
three frames, and what a person should try on the branch's preview link. Answer
each question, with the number or picture that answers it:

1. Do fights start one room at a time?
2. Is there a quiet stretch between them?
3. Does anything arrive unseen from behind?
4. Did any creature do something before noticing the player?
5. Did the change move the Salt Shaker start rates?

A script cannot tell whether a fight is fun. Say what only a person can judge.

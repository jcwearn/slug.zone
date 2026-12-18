# Progress: slug.zone — Cloudflare Pages + the Salt Shaker FPS

## Current Status: In Progress

| Phase                         | Status      | Updated    | Notes                                                                                                                              |
| ----------------------------- | ----------- | ---------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| 0+1. Scaffold + landing page  | Complete    | 2026-08-22 | Branch renamed to `main`; 2019 React/browserify tree deleted; landing page ships zero JS                                           |
| 2. Cloudflare infra           | Complete    | 2026-08-22 | `slug-zone` project + `deploy-slug.zone` token, applied via cloudflare-infra#43                                                    |
| 3. Deploy workflow            | Complete    | 2026-08-22 | Actions + wrangler; previews verified on push with no PR open                                                                      |
| 4. Interim live-site update   | Complete    | 2026-08-22 | slugzone.github.io#9 merged; PLAY goes to Cloudflare, the 1.19 MB React bundle is gone                                             |
| 5. Game shell                 | Complete    | 2026-08-22 | 320x200 render target, fixed-step loop, pointer lock                                                                               |
| G1. World & movement          | Complete    | 2026-08-22 | Level format, collision, DDA raycast, E1M1                                                                                         |
| G2. Weapons                   | Complete    | 2026-08-22 | Salt Shaker + Grinder, tracers, procedural SFX                                                                                     |
| G3. Enemies wave 1            | Complete    | 2026-08-22 | Grub + Spitter, shared FSM, separation, googly eyes                                                                                |
| G4. Enemies wave 2            | Complete    | 2026-08-24 | Slimebloat, Brute, Shellback. Stunlock diagnosed and fixed in #29                                                                  |
| G5. HUD, pickups, progression | Complete    | 2026-08-22 | Pickups, keycards, doors, secrets, exit, Doom tally, best time in localStorage                                                     |
| G6. Content (E1M2–E1M5)       | Complete    | 2026-08-27 | Registry, progression, E1M1 reworked, E1M2–E1M5 shipped. Five levels, 89 creatures                                                 |
| G7. Boss                      | Complete    | 2026-08-27 | The Matriarch: two phases, new silhouette, in E1M5's nest                                                                          |
| G8. Music                     | Complete    | 2026-12-14 | Tone.js chip voices; a song per level; M mutes, `[` `]` set volume, persisted; drums and chords join in a fight                    |
| Gunplay pass                  | Complete    | 2026-12-14 | Weapon feel and jobs, the Sprinkler, the Ice Melter, the Salt Lick and the Salt Saw                                                |
| World repaint                 | Complete    | 2026-12-14 | Palette textures, per-level themes, baked lamp light, banded fog, palette pass, props                                              |
| New creatures                 | Complete    | 2026-12-14 | Six slug and snail models, painted skins, attack tells, a death for each weapon, with cries                                        |
| Item repaint                  | Complete    | 2026-12-14 | Painted pickups over floor glows, keycards in shafts of light, painted weapons in a bare hand                                      |
| Enemy brain                   | Complete    | 2026-12-14 | Paths, hearing, memory, calls, personalities, and the Matriarch's brood, roar and charge                                           |
| Level objectives              | In Progress | 2026-12-14 | Clutches, ambushes, rolled spots, exit seal; level one is now generated rooms, E1M2–E1M5 hand-built                                |
| Weapon perks                  | In Progress | 2026-12-16 | Perk chests hold a medal that offers one of three of eighteen perks that last until death; level one only, no person has played it |
| G9. Mobile controls           | Not Started | —          | —                                                                                                                                  |
| G10. Polish                   | Not Started | —          | —                                                                                                                                  |
| Final. DNS cutover            | Not Started | —          | Blocked on the friend who controls DNS                                                                                             |

## Where things stand

**Everything through G8 is merged.** After it, the first piece of a gunplay pass
gave the Salt Shaker and the Grinder their own feel and job, the second added
the Sprinkler, the third the Ice Melter, the fourth the Salt Lick and the last the Salt Saw. The art pass has begun: the world is repainted with a locked
125-colour palette, a look per level, wall and ceiling lamps over a low ambient light, and
props nothing collides with. The six creatures are now slugs and snails with a
body of their own each, in place of stacked spheres and boxes and the googly
eyes: a leopard slug, a nudibranch, a sea hare, a reared banana slug, a whelk and
a frilled Matriarch who loses her spined shell when enraged. The items followed:
every pickup is a painted model of its own over a glow in its kind's colour (what hovers over a crate has none),
keycards face you in a shaft of theirs, and the six held weapons are painted and
held in a bare hand. No person has played them yet.
Levels then got an objective: salt every egg clutch or the exit stays sealed.
Creature spots are rolled on each attempt, and taking a card can let creatures
out behind you. E1M1 is rebuilt around this; no person has played it.
Creatures no longer all come at once. One still at its post is slower and
narrower to notice, a call reaches only those that can see the caller, a distant
shot only turns a head, and each placed creature keeps to the ground round its
post. No person has played it.
Level one is now generated each run from hand-drawn room pieces, and each room
with creatures locks until it is cleared, then its crate can be opened. Levels two to five
stay hand-built. No person has played it.
Cleared rooms that hold a perk crate (the farthest side room and the exit room)
let the player open it with E onto a medal item; taking that offers one of three weapon perks, eighteen in all, which last until death and are
listed on the death and win screens. No person has played it.
The chest is now a white steel ammo crate with one caged lamp, red until its room
is clear and then green. The player opens it with E, sees the item, and taps E to
take it or holds E for 0.6 s to give it up for 50 health (or what is missing); no
crate holds health any more. Level one only. No person has played it.
Before it notices anyone, each creature has a business of its own: Grubs graze,
Spitters perch and look about, Slimebloats drift, Shellbacks and the Matriarch
walk to and fro, and the Brute sleeps. No person has played it.
Before that, every creature got one shared brain: it walks round
corners, hears shots, searches where it lost you and calls others nearby.
On top of it each regular creature now moves, attacks and defends its own way:
Grubs take separate sides and run when alone, Spitters duck into cover and lead
a walking target, Slimebloats rush and light a fuse, Brutes charge where there
is room to step aside, and Shellbacks turn slowly, shut under fire and guard
Spitters.
The Matriarch now lays two Grubs every 8 s while she has the player in range, at
most four of hers alive and none counted as a kill. When her shell splits she
roars every creature in the nest awake and takes up the Brute's charge.
1834 tests across 88 test files. The six open PRs on the repo
are all dependabot
bumps against the deleted 2019 browserify tree and can be closed unread.

**The episode is finishable end to end.** Five levels, 87 creatures and two egg
clutches, a boss, a registry that walks from one map to the next carrying your health and weapons,
and an ending screen. `slug.zone` still points at the Cloudflare page over HTTP;
`https://slug-zone.pages.dev/game/` is the same thing with a certificate.

**Jackson has played all five levels** — the first time anyone had — and the
verdict was "not perfect but a good start", plus two bugs, both since fixed (#36).
Note that this playthrough was _before_ the Matriarch landed, so **the boss has
never been played by a person**, only by the duel fixture.

Each generated level now hides one wall off a side room: a brick wall whose
courses sit slightly out of line, which opens with E onto a small room with no
creatures and one white crate, paying ammo or armour. It shows no prompt, answers
CLEAR THE ROOM while its room is still locked, is drawn as wall on the map until
it opens, and the way out never needs it. The end screen adds SECRETS 0/1 or 1/1;
the crate is not an item to find. This brings back the secrets the one-life rework
removed. No person has played it.

### The one thing that has not changed

**Combat is still too easy, by Jackson's account.** That judgement was formed
before #32, which means it was formed against a game where the kill counter never
moved off zero and no Slimebloat had ever exploded. Whether it still holds is
genuinely unknown and is worth asking again before anything is tuned on the
strength of it.

The Salt Shaker was slowed from 48 to about 31 damage a second, still with
infinite ammo, near-zero spread and vertical autoaim, so it no longer does the
Grinder's job. The bot takes more damage for it with the Shaker alone. No person
has played the change yet.

The Sprinkler is in slot 3: ten fine-salt grains a second after a short spin-up,
opening its cone as it is held. It is found in E1M2's spawn room. In the duels it
is the best answer to a swarm of six Grubs; against one to three the Grinder is
still quicker. **Only E1M2 places the weapon**, so a player who dies on E1M3 or
later restarts without it and the fine salt there goes unused until the next run.
No person has played it.

The Ice Melter is in slot 4: a short, arcing brine spray that keeps doing damage
for 3 seconds, ignores the Shellback's plating, slows what it wets, and stops a
Slimebloat bursting. It lies on the way to the yellow card on E1M3. It is the
best answer to a Shellback at range and to a Slimebloat inside its burst radius;
farther out the Grinder still kills a bloat faster. It does nothing useful
against the Matriarch alone. **Only E1M3 places the weapon**, so a player who
dies on E1M4 or later restarts without it. No person has played it.

The Salt Lick is in slot 5: it lobs one block that explodes on contact, hurts
the player too, and goes through plating when it lands behind it. The player can
hold three. It is found on E1M4, with two more blocks in E1M5's nest. Its blast
is the one thing that blows a Slimebloat to pieces. Against the Matriarch it is
the best thing to open with before the Grinder, and her health went from 520 to
560 so that fight still lasts over eight seconds. A block that catches a Shellback's flank
kills it quicker than the Ice Melter. **Only E1M4 places the weapon**, so a player
who dies on E1M5 restarts without it and the two blocks there go unused. No
person has played it.

The Salt Saw is in every new arsenal and has no number key: F switches to it and back
to the gun in hand, and the wheel only cycles guns. It needs no ammo. Hold fire
and after a quarter second it bites one creature every tenth of a second for 7,
up to a cell past the creature's edge, straight through a Shellback's shell open
or shut but not the Matriarch's. It is drawn as a chainsaw seen from behind with a
chain that runs round its bar, sprays salt chips and red gore, and has a held
engine sound that nobody has judged yet in this version. The route bot saws a
Shellback only once it has come to it. No person has played it.

The shared brain makes the fights harder again, by choice: it left creature
health and damage unchanged, and the bot pays more on most levels. Calls and hearing join
rooms, so E1M3 gained a second yellow door. No person
has played this either, and the feel of it is the open question.

Her brood makes her fight longer. In the duels a player using E1M5's arsenal
takes 64 to 67 seconds from 9 or 12 cells, against 50 to 52 before; with the
Salt Shaker alone it takes 77 to 79, against 61, which is past the 75 the full
arsenal keeps to. Started three cells from her, that player now dies in seven of
eight seeded fights, against one before. Her health is unchanged. Over forty
seeds the Shaker-only bot now fails E1M5 ten times rather than nine. No person
has played the fight.

The separate behaviours keep health and damage where they were and ask more of
the player's aim and footwork. The bot, which does neither, pays less on E1M1,
E1M3 and E1M5 and somewhat more on E1M2 and E1M4: lone Grubs run from it and
Slimebloats now burst on their own. Only a person can say which way it feels.
Nobody has played it.

## Next up, in the order I would do it

1. **Play the new weapons.** The Sprinkler, the Ice Melter, the Salt Lick and
   the Salt Saw (and listen to its engine) have only been held to duels and a bot.
2. **Play it again, now that it is whole.** Specifically the Matriarch, the
   level transitions, and the ending — none of those existed when it was last
   played. The transitions and `advance()` are still verified by reading only:
   `world/scene.ts` and `campaign.ts` were extracted so the testable parts could
   leave `main.ts`, but `main.ts` itself has no unit tests and is ~750 lines.
3. **G9, mobile controls.** The most tractable remaining phase without a device
   in hand: the touch-to-action mapping is pure logic and can be unit tested the
   way `moveVector` already is. Only the on-screen layout needs eyes.
4. **G10, polish.** Undefined. Worth deciding what it means before starting.
5. **Listen to the music.** It was composed without audio out, and the mix was
   set by measured loudness. Whether it is any good needs a person; an agent
   cannot tell.
6. **The DNS cutover.** Still the only thing between the game and a real address
   with HTTPS, and still blocked on the friend who controls DNS.

## Handoff notes

### How to work on this

The gate, which is exactly what CI runs and in this order:

```sh
npm run format:check && npm run lint && npm run typecheck && npm test && npm run build
```

`npm ci`, never `npm install`. Pushing any branch deploys it to
`<branch>.slug-zone.pages.dev`, so every PR is playable at a URL before it lands.

**`CLAUDE.md` is the canonical list of things that will bite you** and it is
long for a reason — nearly every entry is a bug that shipped. This document
deliberately does not repeat it. If the two ever disagree, CLAUDE.md is right.

### There is a bot, and it is the tuning instrument

`src/game/playthrough.test.ts` walks every shipped level from spawn to exit
through the real collision, doors, keys and creatures, with no renderer. It is
what catches the things a flood fill cannot: a body that does not fit through a
gap, a corridor corked by something standing in it, a key that cannot actually be
reached.

The bot lives in `src/game/sim/`, beside the other players that
`npm run playtest` compares between two versions of the game.

```sh
PLAY_OUT=/tmp/play.txt npx vitest run src/game/playthrough.test.ts && cat /tmp/play.txt
```

| level | time  | kills | damage | Shaker only: time | kills | damage |
| ----- | ----- | ----- | ------ | ----------------- | ----- | ------ |
| E1M1  | 22.0s | 9/13  | 57     | 25.0s             | 9/13  | 51     |
| E1M2  | 15.3s | 8/16  | 32     | 15.3s             | 7/16  | 33     |
| E1M3  | 33.5s | 13/19 | 64     | 34.2s             | 12/19 | 139    |
| E1M4  | 29.3s | 10/18 | 92     | 28.8s             | 12/18 | 115    |
| E1M5  | 23.8s | 13/21 | 110    | died at 14.0s     | 3/21  | 100    |

The table is one seed. A pistol start is judged over eight, and since the shared
brain it can fail: over forty seeds the Shaker-only bot did not get out of E1M5
5 times and always got out of the other four, the rebuilt E1M1 among them.
Seed 7, the one in the table, is one of those five. The bot never goes out of its way for health, so a person should do
better, but that has not been tried.

In the duels a single Grub runs from the player, so an Ice Melter, which cannot
reach it, takes far longer or never kills it there. In a level it runs to its
friends.

From E1M2 the first run arrives holding the Grinder with 20 coarse salt and uses
it inside 4 cells, and from E1M3 the Sprinkler with 40 fine, which it takes up
when it sees three Grubs at once, and from E1M4 the Ice Melter with 100 brine,
which it turns on a Slimebloat or a Shellback close by, and on E1M5 the Salt
Lick with two blocks, which it lobs at a group or at the Matriarch; the second
leaves every weapon on the floor.
That swarm rarely comes up on the bot's routes, so these figures say almost
nothing about the Sprinkler. The duels are what hold it.

**Read the damage column as the cost of the bot's ROUTE, not as difficulty.** It
sprints between fights, walks inside them, and shoots only what gets in the way,
so a level with a fast line through it scores low however much is in it. E1M5 has
the most creatures in the episode and not the highest figure, and that is not a
bug in the level. Use it to catch a level that costs nothing, and
to compare a level against itself either side of a change. It is not a ranking.

The bot does not fight the Matriarch — she guards the middle of the nest rather
than the doorway, so it runs past her. `duel()` in the same file is what proves
she is beatable: an empty room and a circling player, who kills her with the
Salt Shaker alone and, with E1M5's arsenal, does it in 8 to 75 seconds and
reaches phase two. It also fights each weapon against each creature; `DUEL_OUT=<file>` dumps the scores.

### Known gaps, in the order they will bite

1. **`main.ts` has no tests.** The creature tick now lives in the tested
   `enemies/creatures.ts`; what `main.ts` still holds is the order around
   `updateCreatures` (shots, globs, sounds), which the bot writes out a second
   time. Three of the worst bugs this project has had were in this file, all
   found by writing the same logic out somewhere testable rather than by reading
   it. If something is wrong and the suite is green, look there first.
2. **The boss has never been seen by a person.** The phase transition is the kind
   of thing that either lands or does not the moment the shell splits, and no
   test can tell you which.
3. **Nothing about how the game FEELS is tested and nothing can be.** Every claim
   in this repo's test suite is about whether something is possible, not whether
   it is good.
4. **`CNAME` on `slugzone/slugzone.github.io` holds two domains** — `slug.zone`
   and `www.slug.zone`, on separate lines. GitHub Pages expects one, and this is
   the likeliest reason certificate issuance for the apex was never initiated.
   Deliberately untouched: changing it could take the working HTTP site down and
   that account's login is unrecoverable. It stops mattering at the DNS cutover.

### Do not stack PRs on this repo without checking the head afterwards

G4 was built as three PRs, each based on the one below. GitHub marked the inner
two MERGED when they merged into their _base branches_, which had not yet gone to
main — so the outer PR's head carried only the first commit while 483 lines
across 11 files sat on branches with no open PR pointing at them, one merge away
from being silently lost.

A milder version of the same thing happened on 2026-08-27: #35 and #36 merged
fifteen seconds apart, both having edited this file and CLAUDE.md, and git
resolved the phase table to the older side. It left "G6 In Progress, E1M3–E1M5
outstanding" sitting there for three days after all three had shipped. **Two PRs
that both touch the docs will merge cleanly and still be wrong.**

### What was learned about testing this codebase

Every module here was mutation-checked — reintroduce the bug, watch the suite
fail — and **roughly a quarter of the assertions were worthless on the first
pass.** The failures have shapes, and they recur:

- **Deriving the expectation from the constant under test.** A pickup-radius test
  computed its boundary from `PLAYER_RADIUS + PICKUP_RADIUS`, so an implementation
  that ignored the radius it was handed agreed with it at every value.
- **Asserting one half of a two-sided property.** "The bass is mostly the root"
  passes for a bass line of 128 identical notes. Every rule with a threshold needs
  both directions tested: `commitAt` at 0 makes a creature unstoppable and at 1
  brings the original bug back, and the suite fails on both.
- **A threshold that the bug also satisfies.** "Every creature fights back before
  it dies" was first asserted against one number, which four of five creatures
  passed _with the stunlock still in place_ — the Grub's rate with the fix (43%)
  sits below the Brute's without it (58%). The floors are per-creature now.
- **An assertion nothing can move.** A test that a corpse is not re-killed cannot
  fail, because `damage` already refuses the dead. It is kept with a comment
  saying so rather than left looking load-bearing. Another checked that shared
  geometry still had its `attributes` after a transition — three.js leaves those
  in place after `dispose()`, so it could not tell a live texture from a dead one.
- **Testing the layout when the bug is in the upload.** The automap had a
  per-level "fits on the screen" test and a layout unit test. Both passed for all
  five levels while E1M5's map was frozen solid, because the bug was in the
  texture upload and neither test went near it.
- **Two code paths that both clamp.** A settings test read a clamped value back
  through a loader that also clamps, so it proved nothing about the writer.
- **A mutation that breaks everything proves nothing.** Widening E1M1's exit to
  test a marker rule shortened the grid row and failed all nine shipped-level
  tests for the wrong reason. It read as a pass.
- **A short-circuit upstream of the thing under test.** A standoff test gave the
  enemy line of sight and a ready cooldown, so the attack branch answered before
  the branch being tested could.

### The music is composed, not generated

The first version picked notes at random from a scale. It passed every test
written for it — in key, galloping, snare on two and four — and sounded like
nothing, because those are properties a good tune HAS rather than properties that
make one. The second was hand-written death metal on one 72-bar track, which was
abrasive to listen to for long.

It is now a four-voice chip set playing hand-written songs, one file each under
`audio/songs/`, one per level: `cellar`, `sorting`, `brine` (shuffled), `cold`
and `nest`. Each takes up the six notes `cellar` opens on, in its own key and
rhythm. A new song is a new file, a line in `audio/songs/index.ts`, and that id
in the level. The Matriarch brings a theme of her own once she notices you, a
three-second jingle plays over each tally, and the last tally has an ending
theme; `audio/cue.ts` picks between them. `CLAUDE.md` says how the clash check and the loudness target work.

### Deploy and infra

- The Pages project is **`slug-zone`**; this repo is **`slug.zone`**. They differ,
  and `wrangler pages deploy` CREATES a missing project rather than failing, so a
  typo yields a second empty project and a site that silently stops updating.
- Both workflows pin `jcwearn/workflows@c9e49bd`. **Do not use `@v1`** — that tag
  resolves to a commit predating `cloudflare-pages-deploy.yaml`.
- Cloudflare config lives in `jcwearn/cloudflare-infra` (`pages.tf`, `tokens.tf`,
  `github-secrets.tf`). Plan only; never apply from an agent. `domains` for
  slug-zone is deliberately `[]` until the cutover.
- `CLOUDFLARE_API_TOKEN` / `CLOUDFLARE_ACCOUNT_ID` are written into this repo by
  the infra apply. Do not `gh secret set` them.

### The DNS cutover, when it happens

Ask the friend for one thing: change the two nameserver records at
Google/Squarespace to the Cloudflare pair the dashboard names once `slug.zone` is
added as a zone. Then in cloudflare-infra add `zone-slug-zone.tf`, an entry in
`local.zone_ids`, two proxied CNAMEs, **and** `domains = ["slug.zone",
"www.slug.zone"]` in `pages.tf`. Both are required: a proxied CNAME without the
matching `cloudflare_pages_domain` returns a **522**, not a 404.

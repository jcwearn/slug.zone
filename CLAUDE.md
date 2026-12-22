# Working in this repo

`slug.zone` — a static landing page plus a Doom-style FPS, TypeScript on Vite 8,
three.js, deployed to Cloudflare Pages. Read `docs/plans/slug-zone-fps/` for
where the work is up to; this file covers what is easy to get wrong.

## Before committing

```sh
npm run format:check && npm run lint && npm run typecheck && npm test && npm run build
```

CI runs the same commands in the same order, with the test step split across two
runners: the shared check runs half 1 (`TEST_HALF=1`, set in `ci.yml`) and
`.github/workflows/test-half-two.yml` runs half 2 (`TEST_HALF=2`). Unset, `npm test`
runs every file, so locally it is the whole suite. `npm ci`, not `npm install`.

## Two sites, and only one of them is this repo

`https://slug-zone.pages.dev` is this repo, on Cloudflare Pages.

`http://slug.zone/` is **not**. It is the 2019 page, served by GitHub Pages from
`slugzone/slugzone.github.io` — a repo owned by a separate account we hold only
write access on, whose login is unrecoverable. Nothing here affects it. The
domain moves across in a DNS cutover that needs the friend who controls DNS.

## Things that will bite you

**Y is not scaled by `cellSize`.** X and Z are grid units multiplied by
`cellSize`; Y is not, because `geometry.ts` builds walls from 0 to `wallHeight`
directly. `world/space.ts` is the single place that knows this and everything
must go through it. Scaling Y as well put the muzzle at 8.8 in a room 4 units
tall, and every salt grain spawned above the ceiling — drawn perfectly, entirely
invisible.

**Do not do arithmetic on a packed colour.** Adding an offset to `0xRRGGBB`
carries from each channel into the next: the brick painter did it and every
level's bricks came out violet, cyan and lime. Split into red, green and blue,
change each, then pack. `textures.test.ts` holds the brick texture to brown.

**Never re-derive the facing trig.** Forward is `(-sin(yaw), -cos(yaw))` and
positive pitch is UP, because a three.js camera looks down its own -Z. Use
`movementDelta()` and `aimDirection()`. Both are tested against three.js's own
camera basis rather than a second derivation, because a hand-written expectation
can be wrong in exactly the way the implementation is wrong — which is how both
the WASD bug and the inverted-aim bug survived review.

**A hit cylinder has a top.** A shot aimed down at something short and close
clears the near side and enters through the top face. Testing only the sides
let a Grub at arm's length be aimed at and missed, which a fast Salt Shaker hid
by killing it on the way in.

**Vertical autoaim is not a nicety.** A Grub is 1.4 units tall and the player's
eye is at 2.2, so a level shot passes over its head. `verticalAutoAim()` keeps
the horizontal aim exactly — spread still matters — and snaps only the vertical,
within a full 3D cone so aiming at the ceiling still misses. Nearer than 1.5
cells a Grub is below that cone, so a creature the heading crosses is helped as
well while the aim passes within `OVER` of its top (`inTheWay` in `hitscan.ts`).
Widening the cone instead would let a Grub at your side pull down a shot meant
for something behind it. Brine and salt blocks take the same aim (`aimTarget`).

**Player/enemy collision is asymmetric on purpose.** The player is BLOCKED by
creatures and slides along them; enemies are PUSHED out of the player. Both
pushing separates by twice the overlap each frame and flings you off a slug you
brushed; both blocking traps you inside one that walked onto you. The push skips
the dead, or you shove corpses along the floor.

**Enemies use the same swept collision as the player.** Giving them a simpler
mover is the usual way they end up embedded in geometry.

**A crate stops every body, and nothing that flies.** `level.crates` is a disc of
`CRATE_SPAN` round each of the plan's crates (`world/crates.ts`), sized to the
corner of its lamp cage and its lid opened either way; `world/crates.test.ts`
measures it against the drawing in `rooms/views.ts`, so a bigger crate fails
there first. `moveWithCollision` and `circleFits` count crates unless handed
`NO_CRATES`, so every mover, habit and fit check a creature has keeps out of
them, and so do the player's walk and a throw (`controller.ts`); shots, globs
and blocks never ask. A body that ends a step inside a crate is set on its rim
and reports the hit as a wall does, so it slides round, a charge into one dazes
and a body thrown into one is slammed. The player's slide off a creature takes
the crates in with the creatures, because it keeps one axis of the step and on
a round edge that can end inside. The maps close each crate's cell
(`crateCells`), `clearWalk` refuses a straight line a crate is in the way of,
and `passCrates` turns a heading about to meet one to its edge on the aim's
side; without that last a creature whose target is beside a crate stops dead
against it. The scripted players' `route` passes round a crate's cell too and
enters it only as the goal, and their walk counts the crate's edge as arriving:
without both, half their runs stalled against one. The generator keeps the
eight cells round a crate open floor with no doorway or exit among them, which
leaves anything up to a Slimebloat room to pass between it and a wall, and a
crate is opened from wherever walking at it stops, well inside `CRATE_REACH`;
`generate.shared.ts` and `player/crates.test.ts` hold both. The Matriarch's
nest has no crate.

**`public/faces.png` cannot be regenerated from source.** It is the HUD portrait
sheet: reference art, cropped, downsampled and quantised. `facesheet.test.ts`
holds four properties, and two of them are opposites — no face may have a hole
punched in it, and the corners must actually be cleared — because fixing one of
those is how the other got broken. The private reference photo is not in this
repo and must stay out; only the generated sheet is committed. The two wounded
open-mouth frames kept a patch of the white page, and five frames a few loose
dots of it on the edge of the head; `clearCornerPatch` and `clearStrayDots` in
`ui/face.ts` remove them as the sheet loads, so the file stays as drawn. The
three least hurt snarls have a tooth at the mouth's corner left as one white
pixel; `fillMouthSpots` paints it from the mouth beside it, since clearing a
pixel inside the face would show the bar through it.

**The screen layer blends in linear light,** where even a few percent of
see-through shows a bright wall as a block of it. The status bar and the tally
are opaque for that reason, and the bar covers the bottom `HUD_HEIGHT` rows of
the picture. The title, death and tally screens are canvas screens in the game's
own font; `ScreenLayer` puts the bar, map and plates away behind them.

**A phase is what makes a boss, and `activeDef` is where it lives.**
`EnemyDef.enrage` is a partial def that replaces its fields below a fraction of
full health, and EVERYTHING that reads a stat goes through `activeDef(mind,
def)` -- `step`, `damage` and `armourScale` all do, which is what stops a phase
change reaching three of the five places that care. Read it before applying
damage, so the hit that crosses the threshold is still governed by the phase it
was dealt into. `activeDef` returns the def itself when there is no second
phase, so it costs the creatures without one nothing. The Brute has one too:
below half health its cooldown halves.

Tested two-sided: never engaging and engaging immediately both fail. The
assertion that matters is on the INTENT rather than on the numbers -- a phase
that reads differently and behaves the same is decoration.

**Her phase one throws a fan and her phase two takes half.** `projectile.fan` is
the lateral gap in cells, at the player, between the aimed glob and the one either
side (`updateCreatures` spawns all three); one glob was dodged by anyone who kept
moving, so a player circling at five cells lost 8 of 155 health and armour. The shell
comes off at half health (`enrage.below` 0.5), and `EnemyDef.resist` (0.5 in her second
phase) halves every shot in `damage()` except while she is in `daze`, which only a charge
into a wall causes: making her charge past you into a wall is how to beat her. It is read
through `activeDef` like the rest, from the def the hit is dealt into. Brine, burn and
being thrown (`douse`, `wound`) skip it. The same fight, live and circling at five cells
with the Salt Shaker, cost 117 of 155.

**The Matriarch's habit is part of her phase.** With her shell off `activeDef`
hands her the Brute's `bull` habit (`BULL` in `definitions.ts`), so read `habit`
through it too: `enemy.def.habit` is null for her in both phases. The same def
drops her `brood` and sets `roar`, which `updateCreatures` answers once: every
creature in her room, by `roomOf` in `paths.ts`, learns where the player is.
A room is bounded by doors whether or not they have been opened, or a player who
walked in would have the roar carry back through the whole level. She does not
paw until the roar is over, or neither move reads.

**Her brood is a `brood` like a clutch's, laid by the same `hatch`.** A rooted
nest drops one towards the player; a mother lays `count` at her sides, and only
while she has contact and the player is within `reach` in a straight line. They
have a `parent`, so `countsAsKill` leaves them out of the tally.

**The Matriarch holds the last room and the way out waits for her.** On E1M5 the
exit room is a 2x2 nest she stands in alone (she lays her own brood), and
`sealHolds` keeps the seal shut until she and the clutches are dead. The duel in
`playthrough.test.ts` is what holds that she is beatable at all: an empty room,
one player circling and shooting, and assertions that she dies, that it takes
between eight and seventy-five seconds with the arsenal of a run's last level,
and that the fight reaches its second phase before it ends. Her numbers were
cut for the whole-run bands below (her shot 4, her phase-two bite 8 every 2.4 s at speed 1.5, her death
burst 18), but not her health or her shell, which the duels hold: with the shell
at 0.4 the Grinder opening is as good as the Lick's, and at 0.5 the fight can
end under eight seconds. Her brood joins the duel, which
is over only when they are dead too. With the Salt Shaker alone it runs a few
seconds past seventy-five, so the Shaker duel holds only that she can be killed.

**A new enemy type is not a new colour.** Each `def.shape` has its own animal
in `enemies/bestiary.ts`, grown from three forms in `enemies/anatomy.ts`: a body
lofted along a spine, a tapered tube and a coiled shell. A type that reuses
another's shape is a reskin however different its numbers are, because at
320x200 through fog the silhouette is nearly all the player gets;
`render.test.ts` holds that no two outlines match. It also iterates `ENEMIES`
and `NESTS`, so every new type inherits the floor-clearance property. `render.ts` scales each
model to one unit high and centres it, so `def.height` is its size; a tall part
such as a spine or a tentacle shrinks everything under it.

**Everything done to a creature's skin goes through `enemies/skin.ts`.** Tint,
the death looks (melt, stone, char) and the attack glow are uniforms each creature owns, over geometry
and textures its type shares. `condition()` in `render.ts` decides them, and the
squash, in one place. A new effect belongs there: swapping a material or
colouring a shared one reaches every creature of the type. Each move's pose is
a named amount from `poseChannels`, which `poseEnemy` turns into a roll or a
reshape; add a new move there and to `MOVES` in `render.test.ts`. Eyes are outside the
hook so they stay dark through a white flash.

**No pose rises into what hangs from the ceiling.** A Brute rearing to call stood
5.9 units tall in a room of 4, and the Matriarch's call 6.7. `fitUnder` in `render.ts`
runs last in `poseEnemy` and in the death stage's pose: it measures the drawn body,
eyes included, and presses the group down along the world's up so its top stays
under `headroom`, which is `FITTING_DEPTH` below the ceiling, or `FLUSH_DEPTH` for a
level's `boss`, who keeps to her nest where nothing hangs lower. The press eases into
that limit over the last `EASE` (0.5, or less where a creature stands nearer the
limit), so a rear slows under the ceiling instead of being cut flat, and nothing at
its standing height is pressed. It is picture only: the hit cylinder is still
`def.height`. `render.test.ts` puts every type, in each of its looks, through every
move and `deaths.test.ts` through every death, against the hung geometry itself
(`world/ceiling.fixture.ts`), so a move added to `MOVES` is held there too.

**The Matriarch's two looks are both built up front** and `poseEnemy` shows one,
by `activeDef`. Skins are `DataTexture`s painted from palette ramps in
`enemies/skins.ts`, not canvases, so the models build in node.

**Pain must not be able to delete a committed attack.** `damage()` moves an
enemy into `pain` from any live state, and `pain` overwrites `mind.timer` --
which IS the wind-up clock. Because `attackCooldown` keeps running through the
stagger, a staggered creature restarts a FULL wind-up the instant it recovers,
so any weapon firing faster than the wind-up completes deletes attacks in a
loop. That is why the roster shipped unable to fight back: over 400 seeded lives
a Grub landed a hit in 0% of them and a Brute in 48%, and tripling every health
pool did not fix it, because it is a race between the wind-up and the trigger
rather than a health problem. `def.commitAt` is the fraction of the wind-up past
which the stagger is refused. It is two-sided and both halves are tested: at 0
the creature becomes unstoppable once it twitches, at 1 the bug is back.
A Shellback shutting is a second way into the same loop, and it honours
`commitAt` too; see its habit below.

The one exception is `def.breakAt`: a single volley of that much or more takes
the swing off the creature at any point, with no pain roll. Only the Brute and
the Matriarch's second phase have one. It has to stay out of reach of one Salt
Shaker shot, or the loop above is back. A Brute's paw is a wind-up under the
same rule, its charge is committed from the start, and the breaking volley stops
both.

**What makes a creature itself is its `habit`.** `EnemyDef.habit` in
`enemies/definitions.ts` holds each one's numbers; `enemies/fsm.ts` decides what
it is doing, `enemies/habits.ts` where its feet go while it does it, and
`orderGroups` there what creatures make of each other (which side each Grub
takes, who runs, who the Shellback shields). Things that depend on the level
(whether there is room to charge, or cover to duck into) are worked out outside
the state machine and passed in.

- A lone Grub runs until it meets company, or has been out of sight for two
  seconds; after that it fights alone, and does not run again until it has had
  company and lost it.
- A Spitter's retreat that the away map cannot serve breaks for whichever
  direction gains ground, past the player if need be. `habits.test.ts` walks
  the player at every placed Spitter and fails if one stays put for a second.
- A Slimebloat does not bite. Its wind-up is a fuse that ends in its death,
  wherever the player has got to; brine puts it out and keeps it from lighting.
- A Brute charges only with the player three to eight cells off and open floor
  beside them, so there is always a way to step aside. Running into a wall
  dazes it.
- A Shellback turns slowly, and three hits to its front within a second shut it
  in, where nothing gets through the front. Ice Melter droplets on the front
  count as hits, or it would be the one weapon that could not shut it. A bite
  past `commitAt` lands before it shuts, and hits do not count for a second after
  it opens: without both, a held trigger keeps it shut and it never bites.

Each move announces itself once through `Enemy.tell`, which `updateCreatures`
reports (the Matriarch's laying and roar it reports itself) and `main.ts` plays
from `TELLS` in `audio/sfx.ts`. A blow that throws
the player goes through `pushPlayer`, so walls still stop them.

**Before it notices anyone a creature has a routine.** `EnemyDef.routine` holds
each one's numbers and `routineMove` in `habits.ts` walks it, only while the
creature is idle and not on guard: Grubs graze, Spitters perch and turn,
Slimebloats drift, Shellbacks and the Matriarch walk to and fro, and the Brute
sleeps. It draws from its own `mulberry32` stream, seeded by the attempt and the
post, so it moves none of the shots' or pain's draws. It stops in no doorway, and
nowhere nearer the way into the level than its post: a creature that wandered
that way joined the opening fight. Where even that carries one off the spot a
level put it on for a reason, `holds` on the entity keeps it there; the generator
sets none, and `routine.test.ts` holds it on a hand-built hall. A creature spawned without
a level, or arriving mid-level, has no routine.

**A drain's boil has to be seen from where the wave is made to climb out.** `DrainViews` draws four bubbles and a glow over each drain a wave is about to use, and `WAVE_DISTANCE` puts the wave at least 3.5 cells from the player. Bubbles of radius 0.08 were one or two pixels at that range in the 320x200 picture and the warning went unseen; `views.test.ts` holds the smallest bubble at four rows from `WAVE_DISTANCE`, worked out from the camera's field of view rather than read from the drawing code.

**Sprinting spends a meter, and has its own stride.** `player/sprint.ts` is plain
state (`player.sprint`) ticked by `updatePlayer`, so the game and the test players
share it: Shift with a movement key held drains 1 s a second (6 s full), waits
0.5 s, then refills in 4 s. Once dry the player walks until it is half full (2.5 s
with the rest). Standing still with Shift held costs nothing. `createPlayer` makes
a full one, which is why every new level and run starts full (`beginLevel`
assigns it). Both speeds are unchanged and switch at once; `stride` eases the
PICTURE between them over 0.2 s.

The bob advances 9 / 1.75 = 5.14 phase radians a cell in a sprint against the
walk's 9, so a sprint bounces about 3.7 times a second like the walk. At the
walk's own 9 it played 6.5 a second, which looked goofy. `player.eyeOffset` keeps
the WALK's rise (0.035) always, because shots and globs read it; the sprint's
extra rise (to 0.058) and a 0.012 rad roll at half the beat are added to the
camera alone in `render()` through `sprintLift` and `sprintRoll`, and the
weapon swings wider (`viewmodel.update`'s `stride`). Reduced motion passes a
stride of 0 to both, keeping the walk's height and no roll. Never put the
sprint's rise in `eyeOffset`: the muzzle would move with it.

The meter shows as the RUN plate (`ui/runplate.ts`) just over the status bar,
only while it is not full, and not while a crate's two lines are up: those sit on
the same rows (`CRATE_LINES_Y`). Lime while it lasts; amber with a half mark once
dry, where walking turns back into running. The playtest has `sprinter` (holds
Shift the whole way) and `runaway` (sprints once a creature is within 4 cells),
because the default bot sprints only between fights and so never spends the meter
inside one.

**A death is the stage's, from the tick it happens (`enemies/deaths.ts`).** `poseEnemy`
returns early for a creature that is not alive; `DeathStage.begin` takes over its
body, skin and pool, and everything it adds is picture only. Which death is
`lookFor` in `deathlook.ts`, by weapon, in this order: brine withers (and beats
bursting), Slimebloat, Matriarch and clutch burst, Salt Lick turns to salt, saw
bursts, one-blow kills burst harder, Sprinkler keels over, anything else melts;
Chilli oil (`mind.burn`) chars whatever it was. `main.ts` notes the cause at
each kill site in `Kills` and the `'death'` event takes it, so a new way to kill
notes one too or reads as `other`. The `rng()` draws the old gib and splat
sounds made are kept at the kill sites, so seeded runs are unchanged; the stage
draws from its own stream. Pools take the creature's own colour, never blood
red. Lumps last `LUMP_SECONDS`, splats `SPLAT_SECONDS`; pools and bodies stay for
the level. Under reduced motion every look but the wither is a sink into the
pool, with no thrown pieces and a ring that only fades. `deaths.test.ts`
measures the drawn vertices, eyes included, against the floor: a bounding box
is too loose and hid a dip.

**A creature's sound is placed, the player's is not.** `audio/placement.ts` `place(source, listener)` is the one function: pan by side (from `movementDelta`'s right and `aimDirection`'s forward, tested against three.js's camera), gain 1/(1 + d/8) so half at 8 cells, and a low-pass that closes to 1400 Hz directly behind. Positions are cells, not world units. `audio(at)` in `sfx.ts` returns a sink routed through `placedSink`, which falls back to the unplaced sink rather than throw. Where several creatures sound one kind in a tick (calls, tells, `DeathSounds` cries and body beats) `main.ts` keeps the nearest; `DeathSounds.flush(dt, listener)` places it, and a sound with no position stays centred. The player's own shots, hurt, pickups and the Salt Lick's boom stay in the middle.

**A cry, then the slug sound.** `audio/cries.ts` holds one cry per type and the
body sounds; `DeathSounds` plays one cry per type and one body beat per kind a
tick and `Crowd` thins a crowd, so six deaths at once stay under full scale.
Both take a `Sink` so they render offline for measuring.

**Every shot that lands goes through `hitEnemy`.** It applies the damage, starts
the white flash and pushes the creature by `WeaponDef.knockback` per point of
damage, divided by its radius squared; `updateEnemy` plays the push out as a
slide through `moveWithCollision`. main.ts, the bot and the duels all call it, so
a second path to `damage` for a shot would skip the flash and the push. The dead
do not slide. Two things deliberately do not go through it: a burst calls
`damage` itself, so it flashes and does not push, and the Ice Melter's droplets
land through `brineEnemy`, with no flash, no knockback and no pain roll. Twenty
of those a second would leave a creature white and stuck at the muzzle. A
droplet on a Shellback's front does count towards shutting it.

**The Salt Saw cuts rather than fires, and is in every new arsenal.** `WeaponDef.melee`
(`reach`, `arc`, `sweep`, `through`) is what marks a weapon that does, and
`weapons/melee.ts` is its one implementation: the game, the bot and the duels all
call `cut`, which lands each bite through `hitEnemy`. A melee weapon has no number key: F (`toggleMelee`) switches to it and back to `Arsenal.lastGun`, `BY_SLOT` leaves it out, the wheel cycles guns only, and its `slot` says only where the status bar draws it, as an F. It reaches `reach` cells
past a creature's EDGE, not its middle, within `arc` of the aim, and takes only
the nearest unless `sweep`. `through` skips plating, open or shut, which is why a
bite neither counts towards shutting a Shellback nor is turned away by it --
except on the Matriarch, held by `KEEPS_PLATING`: with her shell ignored a saw
kills her in 8.5 seconds, with it kept in 28. A bite passes `flash: false` to
`hitEnemy` because ten white flashes a second would hold the creature solid
white; `main.ts` throws chips instead. `fire()` still gates it (0.25 s spin-up,
then every 0.1 s) and `makeNoise` still runs on every bite, in reach or not:
a revving saw is loud. A cutter has to be within reach of what it cuts, so the
duels' players walk up with `closeIn` in `sim/world.ts`. The route bot does not
go looking for a Shellback to cut: walking up to them cost it Salt Shaker starts
on the old hand-built third level, so it stands still and saws one that has come within `SPIN_LEAD` of its
edge (`walkingAt` stops it steering along its path meanwhile). The Ice Melter's Shellback test leaves the saw out
of its rivals, as the plan said: it kills a Shellback in about a third of the
time. Its motor is one held voice, `setSawMotor` in `audio/sfx.ts`. Each bite also
throws red gore (`Tracers.emitGore`, from `cutPoint` in `weapons/gore.ts`: the top of the body or the player's eye, whichever is lower, moved back over it until it shows above the status bar, and thrown up hard enough to reach the eye and sideways so no piece reaches the camera; how many from `goreCount` in `melee.ts`),
picture only, beside the salt chips.

**The Ice Melter is the one gun that is not hitscan.** `weapons/droplets.ts`
flies its droplets on an arc, and the game, the bot and the duels all launch and
step that same pool. Land them BEFORE the creature loop, for the reason under
`justDied` below. `clear()` the pool wherever a level is rebuilt.

**Brine lives on the mind, and dying in it is different.** `EnemyMind.brine` is
the seconds left; `step` takes the damage and the slow from it. It ignores
plating because plating is applied at the shot and brine is not a shot (the
droplet's own 1 point is, and plating does take that). A creature that is dead
with brine left is `shrivelled`: no burst, no gib. A corpse keeps its brine for
exactly that reason, so nothing may wind it down after death. `condition()` in
`render.ts` bleaches and shrinks a brined creature and draws its corpse in,
through the skin hook.

**The Salt Lick's block is a second kind of projectile.** It flies in the same
pool type as the brine (`Droplets.lob`), and `weapons/blast.ts` is what happens
where it comes down: `landBlocks` sets it off and hands back the thrower's own
share, so the game, the bot and the duels cannot differ about either. Damage
falls off from the blast point to the body's EDGE, a wall between stops it, and
the blast point is the contact point, held on the near side of a wall. Plating
is judged from that point, not from the player, which is what makes a block
landed behind a Shellback or the Matriarch go in whole. A heading that crosses a
creature throws at its middle; anything else comes down under the crosshair. Land
blocks before the creature loop, as with droplets, and `clear()` the pool with a
level.

**A perk is a partial `WeaponDef`, and `weaponFor` is the one function that reads a
weapon.** `weapons/perks.ts` lists the nineteen (`PERKS`, each an `over` laid on the
base weapon: objects merge a level deep, `null` replaces) and `weaponFor(perks, id)`
returns the merged weapon, the same object for the same perks. `WEAPONS` is the
base list and nothing that plays reads it directly: the game, the held weapon, the
bar, the scripted players and the duels all go through `definition(arsenal)` or
`weaponOf(arsenal, id)`. Reading `WEAPONS[id]` for a weapon the player holds is how
a perk goes unseen by one of them. Every perk changes HOW the player fights, not a
number (an earlier set of eighteen had nine that only moved one, and the best of
them was taken every run): a perk that needs code goes in `WeaponDef.mods`
(`NO_MODS` is its zero) and is read by a module both `main.ts` and `sim/world.ts`
call, so the game, the scripted players and the duels cannot differ:

- Salt Shaker, `grain.ts` (`grainHit`, one grain's damage where it lands) and
  `bounce.ts`: Packed grain (`arsenal.saved`: 3 s without a shot and the next grain
  does x5), Bank shot (a grain that reaches a wall turns to a creature within 1.2 rad
  of its reflection and does x2, plating judged from the wall; `bankAim` keeps a shot
  that passes every creature and drum level, or the aim assist would put it in the floor) and
  Salted tail (a grain 1.9 rad or more round from a creature's facing does x3).
  Multipliers ADD, so all three is x8.
- Grinder: Rock salt (one 40-damage lump that `pierced` carries through everything
  on its heading to the wall, each at its own middle height), Wall slam (knockback 0.0036, slam damage 18;
  a creature thrown into a wall or another takes 18, and so does the one it hits)
  and Free crank (`chainFor` in `perkfx.ts`: killing something of 50 health or more
  ends the cooldown and refunds the shot; Grubs do not count, or a pack would be the
  Grinder's and not the Sprinkler's).
- Sprinkler: Salt line (`saltline.ts`: a stream that lands on the floor lays patches
  no creature crosses; a charging Brute and the Matriarch break through), Lawn
  sprinkler (`fire()` hands back `round`: four arms that turn 7 rad/s once the
  trigger has been held 0.8 s, each hitting the nearest creature within 3.5 cells,
  one more ammo a shot) and Fan spray.
- Ice Melter: Pickled (a brined creature takes x1.5 from every other weapon, the saw
  included, through `mind.pickle`), Puddles, Spreading rot.
- Salt Lick, `blast.ts`: Salt mine (a block that lands with nothing near waits 0.4 s
  to arm and up to 20 s, going off within 0.7 cells of a creature; at most 9), Crumble
  (the full blast, then four pieces of 0.35 its damage that never hurt the thrower),
  Salt jump.
- Salt Saw, `melee.ts`: Pull cord (the first bite after a 4 s rest drags the player
  up to 5 cells through the real collision to the creature within 0.3 rad of the aim,
  and `stun()` in `fsm.ts` holds creatures round the landing 0.9 s, honouring
  `commitAt`, tuck, daze and charge), Splash guard (while the saw runs a glob within
  1.4 cells goes back at its thrower for x4: the scripted player must not hold the
  saw running at something far off, or the cord can never be pulled), Salt spill and
  Chilli oil (a cut creature burns 2 s at 12 a second and lights any it touches,
  `spreadFire`; a burn costs health and nothing else, so a lit Slimebloat still
  bursts).

A weapon has three places on the bar (`PLACES`) and `available` stops offering its
perks when they are full; the Salt Saw has four, so one is always left out. A perk
says it acted with `perkFired(arsenal, id)`, and the game lights its bar mark 0.6 s from
`arsenal.fired`; the sim counts them in `world.perkCount`. The shared modules call it
(`fire` in `arsenal.ts` for Packed grain, Lawn sprinkler and Fan spray, `grain.ts` for Salted tail
and Bank shot, `melee.ts` for Pull cord and Splash guard, `chainFor` for Free crank, `litBy` in
`blast.ts` for the Salt Lick's three), and so do both loops for Rock salt, Salt line and Wall
slam. Puddles, Chilli oil, Spreading rot, Salt spill and Pickled are called in `main.ts`
alone, so the sim never counts those five. A perk nobody calls never lights, so a new one
calls it where it acts. `arsenal.perks` is a set of ids that `carryInto` leaves alone and a new run
replaces; `givePerk` refuses what is not on offer.

**Perk chests are rooms, and nothing outside them says so.** The generator marks
the farthest side room and the exit room `reward: 'perk'`; `openCrate` opens such a
crate like any other and puts one `perk` item over the box (`ITEMS.perk`, a brass
medal, self-lit; it reads within a few cells and is hard to make out beyond that), or an ordinary payout when no perk is
left to offer. Opening the crate never starts a choice and the item stays until
taken, however often the player leaves and returns. Taking it with a tap of E
(`takeCrate`, whose `collect` sets `perk`) draws `offer`: one card from a perk that
pairs with one held when there is one (`PAIRS`, twenty lines; the card says WITH
and the partner in amber, and what the two do), never all three for one weapon while
another has a perk on offer, the rest from the world's seeded stream. With nothing
on offer by then it is a salt plate. The card shows the perk's 10 by 8 picture
(`ui/marks.ts`, the same picture the bar draws), its weapon's three places with the
pictures already held, its name and its effect; `withRows` is the one place that
lays the amber lines out, and a test holds that none runs over the description. A
soft two-note chime plays on taking one. The door
and the map look the same whatever a room pays. The choice stops the game (the module-level `choice` in main.ts, which the update loop checks; it also silences the saw's motor and hides the held weapon): 1-3 take one,
the wheel, the mouse sideways, A and D or the arrows move the light, and Enter or
the click takes the lit one. Both this and the developer menu read those keys through
`consumeSteps`, and opening either calls `clearSteps`, or a key held to walk in goes
on to move the light. The
cards take no key and no click for `READ_BEAT` seconds, and a click is `armed` only
once the button has then been up, so a shot still being fired takes no perk unseen.
One medal exists per perk chest and each chest has its own room, so two choices never
meet. The scripted players take a random offered perk from
the world's own stream, or none when `takesPerks` is off. The bar's three small
places draw the pictures of the perks on the weapon in hand, lit when one acts;
Packed grain stays lit while a grain is saved. The font has no comma: a card's words
are letters, digits and spaces (the test says which).

**The perk numbers are held by the duel matrix and by duels played the perk's way.**
`playthrough.test.ts` fights each perk's weapon again with the perk on, and with
every pair of one weapon's perks, and asks that every weapon still wins somewhere and
none beats another everywhere. `sim/tricks.ts` holds a small fight for each perk that
needs a way of playing (save a grain, aim off a wall, pour a line, lead a Brute into a
wall) and `tricks.test.ts` plays it with the perk and without; the perk has to be ten
percent quicker or hurt the player ten percent less, so a perk that only reads
differently and plays the same fails. The plain weapon is played the way a plain weapon
is, which is what the `plain` function is for. Salt jump takes the Ice Melter's
Slimebloat and the Sprinkler's swarm at 3 cells whatever its numbers, because being
unhurt is the perk, so the perk matrix also fights the swarm at 6 and the Slimebloat
at 2, the two the plan names as theirs. A change to a base weapon moves the same
hair; run that file first.

**A weapon's cooldown is compared against an epsilon.** 0.05 s is three ticks,
and three subtractions of 1/60 leave a positive residue, which made the Ice
Melter fire every fourth tick.

**A volley is ONE hit.** `resolveVolley` sums a shotgun's pellets per creature
and applies the total in a single `hitEnemy` call. Applying pellets individually
made the largest single damage instance in the game 12, against a lowest
`gibThreshold` of 38 -- so gibbing was unreachable --
and it rolled the pain chance eight times per blast, which fed the loop above.
`gibThreshold >= hp` is an invariant the suite holds: a gib is one-blow overkill.

**A lunge latches its direction.** `enemy.ts` recomputes the heading to the
player every tick, which for a charger meant the lunge homed and could not be
sidestepped however the comments described it. `Enemy.lungeX/lungeZ` freeze the
line when the wind-up begins and clear when it ends -- a stale one would steer
the next lunge. `charge` is now sized against a sprinting player (2.6 * 1.75)
rather than well past them; at 8.5 it covered 4.7 cells to their 2.5 and backing
off was not a choice either.

**`Intent.velocity` is signed, and attacking beats retreating.** Negative
velocity walks the line to the player backwards — a kiter giving ground without
turning its back. The FSM tests the attack branch first on purpose: a kiter
that retreats INSTEAD of attacking reverses into a wall and stays there
refusing to shoot, turning the most dangerous thing in the room into a free
kill. Armour is likewise applied at the shot rather than in `damage`, because
it is the only rule that depends on where the shot came from.

**Every hit that costs the player health goes through one path in main.ts.**
`showHit` plays the sound and calls `strike` (`player/blow.ts`), which starts
the red fade, the 0.5 s hurt portrait and the view kick together; `hitPlayer`
is `damagePlayer` followed by it, for what lands in main.ts (globs, your own
Salt Lick blast), and the creature update's `hurt` events go straight to
`showHit` because `updateCreatures` has already taken the health. A new kind of
damage calls one of those two, and carries WHERE it came from: a creature's
position, a glob's line (`vx`, `vz` on its `hit` outcome) or the blast's landing
point. Calling `damagePlayer` and playing a grunt yourself is how an attack ends
up heard and never seen, which is the bug this was built to end.

The fade (`ui/faint.ts`, drawn in `engine/quantize.ts`'s palette pass so the
world and the held hand lose colour and the crosshair, map, plates and bar never
do) keeps its WORLD bearing and is laid against where the player faces each
frame in `RetroRenderer.setHurt`: ahead is the top, behind the bottom.
`shutAt` is the same drawing in TypeScript for the tests, so a change to one is
a change to the other. `HIT_STRENGTH` is the one strength number. The kick
(`hitKick` in `weapons/feel.ts`) is picture only, never moves the aim and is off
under `prefers-reduced-motion`, where the fade stays. Death, restart, the tally
and a new level all `clearHurt` and reset the feel.

**Every shot fired goes through `makeNoise`**, hit or miss, and a dry trigger
does not. A new weapon needs a `noise`, and a new creature type needs a call in
`CALLS` in `audio/sfx.ts`. A new move needs its sound in `TELLS` there.

**Door state lives on the `Cell`, not on `cell.door`.** `parseLevel` copies the
legend spec shallowly, so every `D` cell would otherwise share one object -- the
one the level module exports, and the one every other parse gets. `world/doors.ts`
writes `cell.open`, `leafShut` and `gateShut` every tick (`rooms.ts` sets them once, as it
gives a doorway its hallway); whole-cell doors are read through `isSolid` and a hallway's thin door and bars through
`solidAt`, `strips` and `edgeShut`, which is why the state is on the cell rather
than threaded through ten signatures.

**`geometry.ts` culls faces against `opaque`, never `isSolid`.** A door is solid
to collision but a portal to geometry -- its leaf is a separate mesh that rises
away. Culling against `isSolid` left the jambs beside a doorway with no face and
the door cell with no floor, so opening a door revealed a hole through the wall.
`geometry.test.ts` fails on both counts if that comes back.

**There are no keycards.** Every door opens to a use key; the only door that does
not is the exit seal. `reachableFromStart` floods the level once, then again
through the seal when every clutch and boss spot can be reached.

**A generated level hides one wall, and the way out never needs it.** `hide` in
`rooms/generate.ts` digs a room of 3x3 to 5x4 into empty ground behind a SIDE
room (never one on the way, never the exit room) and turns one wall cell into a
`door: { secret: true }` (legend `S`); 94 to 97 floors in 100 have ground for
one, and the rest have none. The room is a `RoomPlan` of role `'secret'` with no
creatures, no doors and one crate paying ammo or armour, and `plan.secret` names
the wall, the room it is found from and the room behind it. Three things hold it
up:

- **Its draws are its own.** `hide` reads a second `mulberry32` stream, `secrets`,
  so every other roll of a floor is as before and `generateLevel(..., false)`
  draws the floor a seed gave before hidden rooms. `secrets.shared.ts` compares
  the two over a thousand floors of each level and fails if anything but a whole
  shift of the crop differs. Two things in `draw` read coordinates and break ties
  by float rounding, the player's start and each crate's cell nearest its room's
  middle; both work in the frame of the floor WITHOUT the hidden room (`base`), or
  a tie falls the other way and the floor is no longer the same one.
- **It is shut by `reachableFromStart`.** The flood treats a secret door as a wall,
  `unreachableWalkableCells` counts the room behind it as reached, and the route
  finder passes it only once it has opened.
- **Nothing says where it is but the bricks and the map.** `useHint` returns
  nothing for it, so there is no prompt to sweep a crosshair for; `secretWall`
  in `rooms.ts` answers `'wait'` while the room it is found from is not cleared
  (main.ts says CLEAR THE ROOM, so a fight never gains a way out) and `'open'`
  after; the map draws it as wall until it opens (and repaints when it does);
  `placeDecor` leaves the four cells of wall it stands in without a pipe, because
  a pipe broken at it would point at it; the hidden room has a lamp of its own; and
  no ceiling lamp hangs within `SECRET_CLEAR` (`LAMP_REACH` + 1.2) cells of it, so
  the light on its face is exactly the wall lamps' and the clue is as faint as
  before. That leaves its nearest floor to the wall lamps alone.

The leaf is the wall's own texture painted by `secretTell` (`SECRET + key` in
`engine/textures.ts`): courses three rows out of line (two on the Brine Vats'
tile, where the green band makes the same slip far clearer), a dark seam down each
edge and scuffs at hand height. At four cells it cannot be seen, at two it is
faint and at one it is clear. The room is `cleared` from the start, so its crate
opens at once and nothing locks; the crate is left out of `chestsTotal` and of
`countsChest`, so missing it never costs a full ITEMS, and the end screen adds
SECRETS 0/1 or 1/1 on a floor that hides a room. The scripted players
ignore hidden walls unless `world.findsSecrets` (`playEpisode`'s `finds`, `--finds`
on `runs.mjs`): the difficulty bands hold both a player who never looks and one who
opens every wall.

**One creature update, in `enemies/creatures.ts`.** `updateCreatures` is the
tick for deaths, thinking, moving, calls, strikes and separation, and main.ts,
the bot and the duels all call it. It returns events; sounds and particles are
the caller's. Put new creature behaviour there or below it, never in main.ts.

**`justDied` must be read BEFORE the machine steps.** `damage` sets it and
`step` clears it at the top of the next tick, and the player's shots land
earlier in a tick than the creature update does -- so reading it after
`updateEnemy` reads a flag that has just been wiped. It was on the wrong side
from G3 to G6: every creature the player shot died completely unobserved, the
kill counter never left zero, the intermission always read KILLS 0%, and no
Slimebloat ever burst. `didStrike` is the opposite -- `step` SETS that one, so
it has to be read on the far side. Nothing had been played since G5, which is
why neither was noticed.

**The bot's damage figure is the cost of ITS route, not the difficulty of the
level.** It sprints between fights and only shoots what gets in the way, so a
level with a fast line through it scores low however much is in it. Use it
to catch a level that costs nothing, and to compare a level against itself
before and after a change. Do not use it to rank two levels.

**Do not put an armoured or charging creature on a threshold.** A Shellback in a
doorway is an armoured front with a wall on either side and no way round; a
Brute inside one lands its lunge before you are through. Both were authored
on the hand-built levels, both passed every grid check, and both killed the
bot. Where a creature is placed is not where it ends up, either -- they walk to
the choke on their own.

**A creature knows where you are only while it sees you or is told.**
`mind.contact` is that knowledge and it lasts one tick. Without it a creature
walks to `goalX/goalZ` -- where it last saw you, or where it was told to look --
searches six seconds, goes back to its post and stays on guard for the rest of
the level. Noticing takes the sight cone; keeping track of you once fighting
takes only an unbroken line.

**How much noticing takes depends on what it is doing**, and `sensesOf` in
`fsm.ts` is the one place that says. Idle at its post it has `AT_POST`: 0.6 of
its cone, 0.7 of its range and twice its reaction time, so it can be crept up
on; walking home from a watch it is the same. Watching after a distant shot it
has a guard's cone and no more range than at its post. On guard, after a search
or giving up, it sees 1.5 times as wide at full range and reacts in half the
time, whatever it hears. A hit always counts, from anywhere.

It faces `EntitySpec.angle` at its post, or else the middle of the floor it can
see nearby (`roomFacing` in `territory.ts`), until its routine turns it.

A sleeping Brute (`mind.asleep`) sees only as far as its routine's `within`, and
a far shot or a call passes it by. Seeing the player close, a shot fired near, a
hit, a burst beside it or the Matriarch's roar wakes it for good.

`mind.noticed` is the one thing that does not wear off: set the first time a
creature knows where you are, by sight, a hit or a call, and never cleared.
The boss theme starts on it, so losing the Matriarch does not drop her music.
Hearing a shot does not set it.

A search sweeps its facing 1.2 rad to each side of the way it arrived, and the
cone is capped while it does (`SEARCH_CONE` in `fsm.ts`) so that directly behind
it stays unseen. Widening either takes away the hiding place: a Grub's own cone
swung through the sweep covers all the way round.

A shot is heard `WeaponDef.noise` cells of walking away, through anything open.
Within half of that the hearer walks to the SHOT, not to you; farther out it
only turns toward it and watches for `WATCH_SECONDS`. A creature calls on
spotting you -- once, and again only after losing you, three seconds apart at
least -- and the call gives your position to those within six cells of walking
**that can see the caller**, who take their reaction beat before coming. Closed
doors stop both, so **an undivided space is still one encounter**: the generated
floors split fights with their doors, and a floor with an open join would
bring two rooms' creatures into one fight.

**A placed creature keeps to an area round its post**: `EnemyDef.area` path
cells, or its room for the Matriarch and for the creatures of a generated room
(`Posting.area` is the room's own cells there, and waking the room clears it).
At the edge it stops, watches and attacks
if it can reach; three seconds after losing you out there it goes home on guard.
Backing off, running and ducking may carry it out, and it walks back after; all
three end with the hunt, or it would never settle at its post. A
charge is not started at a player outside and pulls up at the edge without a
daze. `spawnEnemy` only gives an area (and a facing) when it is handed a level,
so ambushers, hatchlings, the brood and the duels' creatures hunt anywhere.
`encounters.test.ts` holds, level by level, that a player standing still at the
spawn does not pull in more than can be seen from it and one, and that one
shooting from there sets off no more than the level's figure.

**Creatures walk distance maps.** `enemies/paths.ts` floods the cells from the
target and steers straight only when the line is clear at both shoulders. A body
wider than a cell (the Matriarch) has its own map over the corners where four
open cells meet, or it takes a one-cell way it cannot fit. A retreat follows a
second, smoothed map away from the player. `paths.test.ts` chases round corners
on every shipped level.

**There are scripted players.** `sim/difficulty.*.test.ts` plays 200 whole runs
of each: `explore` clears every room and leaves the last for after the rest,
`bot` goes straight to the way out and fights only what locks it in. They walk
through the real collision, doors and creatures, with no renderer. The players
are in `sim/players.ts` and the tick they play is in `sim/world.ts`, which the
duels and the playtest harness share. They answer questions a flood fill cannot:
whether a body with a radius fits, whether a corridor is corked by something
standing in it, and while a level is sealed they hunt the clutches. It
found the bug above on its first run. `sim/world.ts` calls the same
`updateCreatures` as main.ts, but writes out the order around it a second time,
so none of them can catch main.ts being reordered.

**A level must not fight its roster one at a time.** What makes the bestiary
work is that no two creatures are answered by the same habit, and that only
comes up when two of them ask at once. `level.test.ts` holds that at least two
thirds of a level's creatures have a companion within 8 cells AND line of sight
to them -- through walls does not count, because two creatures either side of
one are two encounters. The generator puts three kinds in a room for that reason.

**Chargers need a room, not a corridor.** The Brute's lunge travels a fixed
line, so it is dodged by stepping sideways; putting one in a one-cell channel
designs the dodge out of it. The generator places a Brute or a Shellback only
where the ring of cells round it is open, and a Spitter likewise, since one
placed against a wall is pinned there when it backs away.

**Levels are a registry, and the world is rebuilt per level.**
`world/levels/index.ts` holds the episode in order and position in that array
IS the progression. `world/scene.ts` owns everything whose lifetime is one
level, and the `World` interface is the rebuild checklist -- a field added to it
will not compile until `loadWorld` returns it. `Explored` and the automap are
both SIZED from `level.width/height`, so both are rebuilt rather than reset;
`resetDoors` is a reset and is actively wrong across levels, because it writes
`open` at the old door coordinates into the new grid. Parse the next level
BEFORE tearing the current one down, so a malformed one throws with something
still standing.

**A run is one life.** Dying anywhere ends it and `newRun()` in main.ts starts
the next at level one with a fresh arsenal, full health and a new seed; finishing
a level carries health, armour, weapons, ammo and perks forward
(`campaign.ts`), and finishing the last one shows the win screen. `run.ts` holds
the run number, the seed (`levelSeed` gives each level its own from it) and what
the death and win screens say. Nothing about a run is saved; what is in
storage is the settings (`save/settings.ts`: music and effects volume, mouse speed,
invert look, screen shake, developer mode), and a browser still holding the old best
times ignores them. A record from before the pause screen holds only the music volume
and developer mode and still loads, the rest at today's values.

**Esc in a run is the pause screen, and the title is only the first visit.** `started`
in main.ts is set by the first engage; after it a released mouse shows `pause`, not
`title`. `ui/pausemenu.ts` holds the rows, the click hit-test and `driveMenu` (mouse, or
arrows and Enter) and `gate.ts` paints them from the same constants, so a click and a
plate cannot disagree. Chrome refuses a pointer lock for 1.25 s after Esc
(`LOCK_REFUSED_MS` in `engine/input.ts`): `Input.requestLock` keeps an early click and
makes it once a lock can work, and a refusal is caught. A click while the mouse is free
is recorded (`consumeClick`) and also put to `Input.meansPlay` (main.ts sets it from
`pausemenu.meansPlay`) inside the mousedown handler, as Enter is inside keydown: the lock
is requested THERE, because WebKit refuses one requested from a frame callback. Only the
wait out of Chrome's window is left to `Input.tick`. The music is ducked
to a quarter while paused (`duckMusic`) and M and `[ ]` are read in `freeMouse`, because
the play path below never runs with the mouse free. Mouse speed is a step in
`MOUSE_FACTORS` with today's 0.0022 as the middle one; invert flips pitch only; the shake
row zeroes recoil, shake and the hit kick together through `viewFeel` and nothing else.

**The death and win screens answer a fresh click, not a held button.** `ui/endwait.ts` counts
the seconds the screen has been up; a press counts only after `READ_TIME`, and main.ts drops the fire flag
on every tick it sees one, so a held automatic weapon or a click inside the wait starts nothing. The
death screen's small line is `causeLine` (`player/cause.ts`): the cause is the creature's `def.id`, a glob
carries its thrower (`Glob.by`), and `showHit`/`hitPlayer` take it, so a new kind of damage names one.
Lines are held under 304 pixels at scale 2; the font has no apostrophe. The best level this visit
(`bestLevel` in main.ts) is memory only and shows from the second run.

**Only the first level is played from a Salt Shaker start.** A run is one life,
so every run begins level one with the Salt Shaker and the saw and carries what
it gains into each later level. Every floor has a weapon crate on the way, so
only a player who left those crates shut, or gave each weapon up for health,
reaches a later level with the Shaker and the saw alone. The hand-built levels
restarted with the Shaker after a death, and `playthrough.test.ts` held each of
them to being finished from it; those tests went with those levels, and no test
asks it of a later generated level. Level one is held by the whole-run bands
below, since every run plays it from that start. A later level is tuned for a
run's arsenal. Played alone from the Shaker over seeds 1 to 40, levels one to
three let explore and the route bot out 39 times or more, level four 32 or more
and level five 3 and 1, against 35 and 33 carrying weapons in (`arm`). Making
level five beatable from that start would make it easier for every run that
reaches it armed. So the playtest's Salt Shaker starts (`--salt`, played through
`saltOnly` in `sim/run.ts`, with the level's crates still paying a weapon) are a
figure to compare against main, not a bar. What the Shaker alone must still do
is kill the Matriarch, and her duel in `playthrough.test.ts` holds that.

**No weapon may replace another.** The same file fights each weapon against each
creature from 3 cells and from 12, scoring seconds plus health lost, and holds
that every weapon wins somewhere and none wins everywhere. Averaging the two
distances together hides the Salt Shaker's job, which is the long one. A new
weapon has to earn its place in that matrix; a number that makes it fail is the
weapon's problem before it is the test's. A creature that comes in numbers needs
a pack in the matrix: the Sprinkler wins nothing one on one, because a single
Grub dies to one Grinder blast before it has spun up. Its fight is the swarm of
six, which it pins while the others are being chewed.

**The Ice Melter beats the Slimebloat only up close.** 90 HP against 32 damage a
second is nearly three seconds, so from 3 cells the Grinder's one-blow kill is
quicker. Inside the burst radius, where that kill costs health, the melter is
far ahead, and its test holds it at 1.5 and 2 cells. Against the Shellback it is
held at 6 and 12, and deliberately not at 3: there the shell's open second lets it
turn back to the brine, and the Sprinkler and Salt Shaker are quicker.

**Three licks cannot kill the Matriarch.** So the duel that holds "the Salt Lick
is her answer" is an opening: blocks landed behind her, then the Grinder, against
opening with any other weapon from 3, 6 and 12 cells. Its aim at a plated
creature (`aimLick`, a floor point behind it) is used there and by the level bot,
not by the matrix, which throws every weapon at the creature. A block that catches
a Shellback's flank or back kills it quicker than the Ice Melter does, so from
past the brine's reach the Melter's Shellback test leaves the Lick out.

**`fire()` is called on EVERY tick the trigger is held, refused or not.** That
call is how the arsenal knows the trigger is down: it feeds the Sprinkler's
spin-up and bloom, which `tickArsenal` winds on and lets go of. A caller that
checks the cooldown itself and only calls `fire` when it expects a shot never
spins the weapon up. Anything new that resets the arsenal in place has to clear
`pulled`, `spin` and `bloom`, as `carryInto` does.

**Picking up a new weapon switches to it** through `takeUp`, which unlike a key
press is never refused. Ammo and duplicates do not switch.

**Recoil and shake are picture only.** `weapons/feel.ts` tips the drawn camera
and offsets the view; neither moves the aim, so neither takes a random draw.

**A resized canvas needs a NEW texture.** three.js allocates a texture's GPU
storage once, with `texStorage2D`, and that allocation is immutable -- every
later upload is a `texSubImage2D` into it. So `Minimap.resize` disposes its
texture and builds another rather than pointing the same one at a bigger
canvas, and repoints the material at it. The automap was first uploaded at
the hand-built E1M1's 60x51, and a later level's 64x40 did not fit inside that
-- so the nest, and only the nest, showed a frozen map. Every
automap test passed for all five, because the bug is in the upload rather than
in the layout.

**The automap overflows past 33 cells.** `minimapLayout`'s scale has a floor of
2 pixels per cell and that floor beats the size cap, so a level wider or taller
than 33 silently overhangs the 320x200 target. `level.test.ts` fails on it per
level. The fix when one is needed is to allow a 1px scale for huge maps, not to
drop the floor everywhere -- at one pixel a wall and the corridor beside it are
the same line.

**Painters write palette entries and nothing else.** `engine/textures.ts`
paints through `put(x, y, ramp, step)`, which can only name a colour in
`data/palette.ts`. `quantize.ts` then snaps every world pixel to the same 125
colours through a 32-step cube, so two palette colours in one cube cell would
collide: each colour claims its own cell, and `quantize.test.ts` fails if a new
one shares another's. Move the new colour; do not drop the claim. Items and
weapons are skinned by the same painters, uploaded as data (`skinTexture`) so
their models build in node.

**The world and the held weapon each get a palette pass; nothing else does.**
`renderer.ts` draws the world into a half-float target and quantises it into the
8-bit target, then the screen layer's `behind` scene, which holds the automap so
that the weapon passes in front of it. It draws the weapon into a second
half-float target cleared to alpha 0, quantises that on top with
`WEAPON_PALETTE` (the world's colours plus the hand's `SKIN` ramp), then redraws
its depth alone so it can still hide the muzzle flash. The flash and crosshair are on `UNQUANTISED_LAYER`, drawn after;
the crosshair ignores depth, so nothing hides it. The status bar goes on last.
Quantising after any of these, or making the 8-bit target float, changes the
status bar and face.

**A level's look is `world/themes.ts`, not its grid.** A level names what a
surface is (`brick`); the theme names the texture it wears there. Geometry and
door leaves both go through `textureFor` -- a door leaf that skips it stands
out from the wall around it.

No two levels share a floor or a ceiling (`themes.test.ts` holds it): boards, painted
lanes (every fourth column of The Sorting Floor, `way` 1 of a floor), a wet tiled floor, rime and
the nest's growth. A plain masonry wall shows one of three looks per FACE, by `wallWay` in
`geometry.ts` (`brick~1` mended or broken, `brick~2` fitted), chosen by `placeSeed` of its
position and never by a random draw. The faces beside the hidden wall are always plain, and a
variant never moves a course, so neither can pass for the leaf's slip; the leaf itself wears the
plain key, so `secretTell` and `textures.test.ts` are unchanged. `world/fittings.ts` holds what
crosses each ceiling and the frame round every planned doorway and the seal, none at the hidden
wall: every part of a ceiling fitting hangs no lower than `FITTING_DEPTH`, which is above the
Matriarch's standing head and the eye (`fittings.test.ts`). Her room (`nestCells`) gets no beam, strand or lintel, because she rises past anything 0.3 down (`FLUSH_DEPTH` is her lamps' answer to it). Frames stand `FRAME_DEPTH` out of the
wall, less than a body can reach. All of it is picture only.

**Lamp light is baked and sampled by world position.** `lightgrid.ts` places the
lamps and bakes the grid as plain data; `lighting.ts` teaches materials to read
it through ONE shared set of uniforms, because creature materials are cached
across levels. A lit mesh gets lamp light only through `lightMaterial`; the exit
marker does not use it. An instanced mesh needs `instanceMatrix` in that shader, which no
test sees: without it every copy reads the light at the map's corner.

Wall lamps (`placeWallLamps`) are a quarter of the wall faces, which left 28 to 33%
of a floor with no lamp light. `placeLamps` adds ceiling lamps (`Lamp.overhead`)
room by room, greedily and with no random stream, until every floor square's lamp
light is over `LIT_MIN` or no lamp outside `SECRET_CLEAR` can lift one; the test
holds under 2% over 40 floors a level. A ceiling lamp gives the level's `ceiling`
strength from `world/mood.ts`, which is also where each level's lamp, bulb, fog and
lantern colour live, all palette entries (`mood.test.ts`). Its caged fitting hangs
no lower than `FITTING_DEPTH`, and no creature's pose reaches it (`fitUnder`, under
the creatures above). Over the Matriarch's nest (`nestCells`) a lamp is a flush panel
instead, no lower than `FLUSH_DEPTH`: breathing where she stands she rises to 0.96 of
the room, past where the cage would hang, so her poses are held under the flush panel
instead. `decor.test.ts` measures her drawn body against everything hung over each
lamp in her nest. `bakeLight`
tries only the lamps that reach each cell: trying all of them at every texel is
what made a floor load several times slower. Three things in `lighting.ts` reach
more than the lamps: surfaces ease the light they receive towards a ceiling
(`SOFT_CEILING`, so a near wall keeps its texture), `lightWorld` floors EVERY point
light's attenuation at `LANTERN_PACE` (the lantern, the exit drain's and the
reveal's lights, and any shot light added later), and the held weapon's lights
follow the baked light under the player (`Viewmodel.lightFrom`).

**The second wall kind is a fitting, and `fittingAt` in `themes.ts` says which.** The generator's
`second: 'slime'` wall is a glass tank of brine in The Brine Vats (`tank0` to `tank7`, stepped by
`geometry.ts` every `TANK_FRAME_MS`, frame 0 only under reduced motion, lit by its own emissive map)
and a rack of parcels on The Sorting Floor (`racks`). The grid is untouched, so collision, sight and
every run are as before. Neither takes a wall lamp or a pipe, or a rack could be read as a crate with
a lamp over it; a tank spills green on the floor in front through `tankSpills` in `lightgrid.ts`,
which is baked into the light but is not a lamp, so `bakeLight(..., false)` leaves it out for the
count of lit floor. A new wall kind that needs the same treatment goes through `fittingAt`.

**Props are picture only, except a brine drum.** `world/decor.ts` is not in the grid, so
collision and line of sight never hear of a prop. A drum is the one with rules, and they live
in `weapons/drums.ts`, which `main.ts` and `sim/world.ts` both call. Where drums stand is
`placeDrums` in `world/drumsites.ts` (one corner of each fight room and non-boss exit room;
a small exit room, and now and then a fight room holding several creatures, has no free corner
and goes without), kept apart
from `decor.ts` so the sim places them without three.js. `World.drums` and `SimWorld.drums`
list them in the same order as `decor.drums`, which is how `decor.splitDrum(index)` knows which
to draw split. A drum stays small enough to sit where a body stopped by two walls barely
reaches.

A drum is a hit cylinder with a top, so hitscan, droplets and the saw (`cutDrums`) split it, and
so does a Salt Lick blast (`blastDrums`, walls stop it) or a Slimebloat's burst (the `burst` on a
`death` event, `burstDrums`). A burst brines each living creature within `BURST_REACH` (1.5
cells, centre to centre) that has a clear line to the drum, through `soak`: 36 damage over 3 s,
0.6 speed, a fuse put out, plating ignored because it is not a shot. It lays one 0.7-cell puddle
for 6 s, makes noise like a shot (`BURST_NOISE`) and wakes what it brines. The player takes
nothing, whatever stands in reach. A split drum is no longer a target and stays split for the
level.

**A drum is a `crossOnly` candidate in the aim, and a creature on the heading beats it.**
`aimTarget` snaps vertical aim to a drum only when the heading already crosses its cylinder,
and not at all when it crosses a creature's: otherwise a shot at a Grub beyond a drum would be
pulled down onto the drum. A creature behind a wall (`hidden`) does not count here, or one in the
next room, lined up past a drum, would level the shot over it. `drums.test.ts` holds both, and that a grain meant for a creature
past a drum leaves the drum whole.

The explore player pops a drum with the Salt Shaker when two or more creatures stand within its
reach (`popDrum` in `sim/players.ts`); the route bot never goes looking for one. Drums barely
move the bands: over seeds 1 to 200 explore finishes 59.0 in 100 either way and the bot 31.0
against 30.5, because explore rarely sees two creatures in reach of a drum: over seeds 1 to 60
`popDrum` fired once and split none, and the 25 of about 1500 drums explore did split were
caught by fights. No dose, reach or budget was tuned. `npm run playtest:live -- --level
e1m3 --seed 7 --drum` shoots one beside two creatures in the real game and fails unless it
splits, brines both, lays a puddle and costs the player nothing.

**Slime trails are a map the floor shader reads, and nothing else does.** `world/slime.ts`
holds `World.slime`, a `Float32Array` of 32 texels a cell giving the clock time each point
dries; `step(dt, creatures())` in main.ts runs the clock and lays a stretch every 0.06 cells
a creature moves, and `sync` sends only the changed rectangles with `copyTextureToTexture`
from a staging texture that is never uploaded (three.js cannot send part of a one-channel
float texture any other way, and a source it has uploaded is read back from the GPU).
`slimefilm.ts` is the GLSL, put into the `surface` material's `map_fragment` in
`lighting.ts` for upward faces only, so the film is lit as the floor it lies on and costs no
mesh. Nothing in a rule, a creature, a scripted player or a random stream reads it; keep it so.
Where trails cross the later time wins (`lay` only ever raises a texel), which is what stops a
crossing darkening or flickering. A trail is 0.6 of the body's radius a side, wavering out to
0.73, so it cannot reach a wall, shut door or bars: a body never gets closer than its radius.
Slime fades from the rim (45% of the time) to the middle (all of it); 20 seconds, green, no
setting. The dead and the rooted lay nothing and a Spitter's hop leaves a gap, but the clock
runs on game `dt`, so a trail pauses with the game and a new level starts clean. The film
needs its own light (`GLOW`), or The Nest hides it. Bodies and death marks are not slime's.

**The way out is drawn from the grid.** `world/exitview.ts` puts a drain, its
glow, a light and an EXIT sign on every exit cell, with the sign on the static
wall facing the way in, so a level says nothing about it. The sign is red while a
seal door is shut. Everything there is unlit and unfogged, to read from the
dark end of a corridor.

**An item's look is `pickups/models.ts`, keyed by its id.** A new item needs a
model there; its glow colour follows from its effect (`glowColour`). A weapon
pickup is the held model from `weapons/models.ts` without the hand.

**The hand is built round a grip.** `GRIPS` in `viewmodel.ts` says where each
held weapon's grip is and how thick, and `weapons/hand.ts` wraps the hand round
it. A new weapon needs a grip, a muzzle point clear of its own parts (the flash
is depth-tested against the weapon), and its place above the status bar.

**Level geometry is data.** Levels are ASCII grids with a legend in
`world/levels/`. `level.test.ts` asserts every shipped level parses, has a
reachable exit, strands no walkable cells, and embeds no entity in a wall; the
generated levels are held to the same over a thousand seeds each. `visibility.test.ts` additionally holds that the starting encounter is
visible from spawn, because reachable is not the same as findable.

**All five levels are generated.** `world/episode.ts` `levelFor(run, index)` draws a
level from the run's seed with `rooms/generate.ts` `generateLevel(index, seed,
weapons)`, and `chestWeapons(run.seed)` is the three of the four chest weapons a
run's chests hand out (one never appears). What makes one level not another is
its `Look` in `world/levels/looks.ts`: name, song, cell size, fog density, textures, par,
a strength `budget` per room (the lamp, bulb, fog and lantern colour are in `world/mood.ts`), `kinds` (weights of the creatures a room draws from),
`slots` (how many rooms), and `boss` on the last. Pieces come from
`rooms/pieces.ts` (hand-drawn, a whole number of 9x7 places each, mirrored at
random, at least thirty) laid on a 3x4 board of places, rooms joined by doors,
`LevelSource.plan` holding the rooms, doors, creatures and chests. A level with a
`boss` puts a 2x2 nest piece first, makes it the exit room and puts her alone on
the ground with five by five open cells, and sends no perk to its exit. The way
out is the room's far side, shut by the seal until the boss and the clutches are
dead. The same seed gives the same floor; `generate.e1m1.test.ts` to `e1m5` hold
every layout finishable, with no stranded floor, inside 33x33, every side room
paying, over a thousand seeds each, and under 100 ms a floor. A layout that fails
is redrawn from the same stream (`Reject` in `generate.ts`), not repaired: one
that cannot be drawn in 5000 tries throws. `world/levels/e1m1.ts` is the hand-built cellar, no longer in the registry and kept
for the tests that stand on it; `world/floors.fixture.ts` is a floor of each level
for the tests that need one.

**Each level has a headliner, and one room on the way is its showcase.** `Look.headliner`
(Grubs, Slimebloats, Brutes, Shellbacks, Spitters, the same every run) carries the largest weight
of any creature but Grubs in that look's `kinds` (Grubs themselves on level one); every other creature but Grubs is cut to about 0.6 of
what it was, so most rooms hold the headliner. `Look.showcase` is what one fight room on the
way holds before the budget fills the rest: the first such room in the layout's placement
order, which is not necessarily the first one the player reaches, and never the clutch's or
the boss's. It is drawn inside `stock`, so nothing about a door, the map or a prompt says
which room it is. `generate.shared.ts` holds that the headliner is the most common creature
after Grubs over seeds 1 to 200 and stands in a third of the rooms or more, and that every
floor has its showcase; `node scripts/mix.mjs` prints what each level's rooms hold.

Side rooms take no part in this: they are dealt a card from the level's deck, so the
headliner's weight and the showcase shape the rooms on the way only. No budget moved with the
headliners. The last level is the one to watch: Spitters at weight 8, or three of them in the
showcase, ended a third of the explorer's runs that reach level five, and the showcase's size
swings the bot's finishes by ten points, so it holds two Spitters and three Grubs (five, which is
what gives a way room its second wave, held by `generate.e1m5.test.ts`) and the weight is 5. A heavy headliner moves the bands: Shellbacks at weight 8 and budget 8.5 ended a
third of the going-straight player's runs on level four, so that look keeps its weight at 6.
The player who opens every hidden wall is the one to watch too (explore with `--finds 1`,
held to 55 to 75 as well). A sleeping Brute is left out of `doorway.test.ts`'s count of
creatures that were busy before they noticed.

**Whole runs are held to bands.** `sim/difficulty.*.test.ts` plays seeds 1 to 200 of the
episode with each scripted player and holds: `explore` finishes 55 to 75 in 100
and no level ends more than a third of the runs that reach it; `bot` finishes 20
to 35 in 100; no run stalls (an ending other than `exit` or `died`). Never fewer
than 200 runs: at 40 the figure moves ten points on luck. The knobs are the
looks' `budget`s, the sizes of the cards in each look's `deck`, `SIDE_PAY` in `generate.ts` and the
Matriarch's numbers. Armour for side rooms looked like the obvious pay and cost twenty points of explore
finishes: ammo is what the last level runs short of. `node scripts/runs.mjs --player explore --from 1 --to 200`
prints one JSON line a run and `scripts/runs-summary.mjs` the bands. Cutting the Matriarch's damage moved the figures far less than the budgets did.

**The rooms are one state machine, in `rooms/rooms.ts`, and the game and the sim
both call it.** `createRooms(level)` is null on a level without a plan, which is only the test cellar. `tickRooms`
runs once a tick AFTER `updateCreatures`; `shotFired` runs when the player fires;
both return events (`lock`, `bubble`, `spawn`, `clear`, `chest`) and sounds,
newcomers and the chest's picture are the caller's. A room is `waiting`,
`locked` or `cleared`, and the start room is cleared from the first tick.

- A creature counts for the room it STANDS in, a doorway counting for both sides.
  A hatchling that wandered out of its clutch's room once left that room unable
  to clear; the first version counted the room a creature was born in.
- **A doorway between rooms is a hallway, and the room is opened from inside
  it.** The cell is still one square. A door an eighth of a cell deep (`LEAF`)
  stands at the far end and iron bars (`GATE`) at the near, the end of the room
  the player reaches first: `Cell.hall` is the step from bars to door,
  `Cell.leafShut` and `gateShut` say what is solid, and `engine/collision.ts`'s
  `strips` is the one place that knows where. Everything that moves, flies or
  looks (`moveWithCollision`, `raycast`, `hasLineOfSight`, `solidAt` for globs
  and droplets, `edgeShut` for the path maps, and so hearing) goes through it;
  `isSolid` alone would see a whole solid cell or none. `orient` in `rooms.ts`
  gives a room's doorways their ends, once: the start room's at creation, another's
  as `enterRoom` opens it, so whichever room is reached first has the bars; a doorway
  that has a hallway keeps it. `hang` does the seal, which gets the thin door and no
  bars and counts for the exit room (`roomAt`), so a body in it is in that room. The test cellar has no `plan`, so no `hall`, and
  keeps its full-cell doors.
- Opening: use does nothing to a door of an uncleared room until the player's
  whole body is inside its hallway (`inHallway`, `roomDoor` answers 'step' and the
  prompt reads STEP INTO THE DOORWAY). Inside, `enterRoom` locks THAT room alone,
  alone because only one room is ever locked: the bars are solid at once
  (`Door.gate`), fall in `GATE_TIME`, and only then does the leaf lift over
  `OPEN_TIME`, so bars and door are never both open on an uncleared room and
  nothing outside can reach it. The bars land behind a body that is already
  past them; nothing can be under them. The door stays up: the hallway is a
  place to fall back to and is inside the room.
- Waking: the locked room's creatures keep to their routines (`unaware`) until
  the player steps clear of the doorways, fires, one is hurt or one notices
  (`mind.noticed`); then `wake` sets all of them hunting. The second wave, the
  told rule and a clutch's hatching wait for it. A creature of a room not yet
  opened stands still (`mind.unopened`, from `tickRooms`, read in `routineMove`):
  one that wandered while the door was shut was met in the doorway by whoever
  opened it. Do not reintroduce a rule that a hit from outside starts a fight:
  no hit from outside can happen, and the one that does (a Slimebloat's burst
  through a wall) must not.
- Gates: every other doorway of the locked room gets bars the same way, each
  only while `bodyInDoorway` is false. They lift when the room clears; the door
  the player came in by is left open, and doors between cleared rooms open from
  either side with no bars. `Door.gate` is the bars, written by `enterRoom` and
  `settleGates` alone; a door that is lifting answers a second use with nothing.
  Brine, blocks and globs are swept against the level each tick (`raycast`), since
  a block moves further in a tick than a door is deep.
- A room of five or more holds back its second wave. It starts when one creature
  is left in the room, bubbles for `BUBBLE_SECONDS` while its grates boil
  (`DrainViews`), and climbs out at least `WAVE_DISTANCE` from the player or at
  the farthest drain. The room is not clear until it has come and been killed.
  With two or fewer left for `TOLD_AFTER` seconds the rest are told where the
  player is and set hunting (`hunt`: `tell` plus `rouse`; `tell` alone moves a
  goal an idle, asleep or searching creature ignores).
- Waking sets every creature of the room hunting at once, whatever it was doing.
  The bar's count is the creatures left in that fight and its wave, and
  nothing outside one. A dropped gate is drawn as iron bars (`DoorViews`).
- `EnemyMind.penned` is set each tick on a creature standing in a locked room: a
  search that comes to nothing begins again, and a chase never gives up, because
  nowhere in a locked room is home.
- The clutch and the weapon chest are drawn only from rooms the exit cannot be
  reached without (`must`), because the spare link can make the rest optional.
- A clutch hatches only for a player in the awake room it is in, or its hallway
  (`hatchesHere`, passed to `updateCreatures` as `hatching`).
- `payout` never gives ammo the player cannot carry, trims a pair of licks to the
  room left for them, and never gives health: it falls through to armour and ends
  at an armour shard. Health is bought with the items (below).
- **A crate is opened by the player, and nothing opens it by itself.** `tickRooms`
  clears a room and does nothing to its crate; `openCrate` (E, within `CRATE_REACH`
  1.2 cells of its middle and within `CRATE_CONE` of looking at it, `crateAhead`) pays
  by `payout` into `pickups` with `chest` set and the items in `rooms.held`. E serves
  the exit first, then a crate, then a door, in main.ts's `promptNow` and use branch
  alike. An item over a crate is not on the floor: `pickupsTouching` leaves it out, so
  walking over it takes nothing. At an open crate `rooms/crateuse.ts` reads the key every
  frame: released under `TAP_SECONDS` (0.2) is `takeCrate`, everything in it; held to
  `TRADE_SECONDS` (0.6) is `tradeCrate`, which pays `tradePays` (50, or what is missing,
  nothing at full health) and breaks the items into salt. A press belongs to the crate
  only if it BEGAN there, which is what keeps the press that lifted the lid from being a
  tap: `workCrate` runs before the use key can open anything. A weapon given up lowers
  `weaponsPaid` so the next weapon crate offers it again; a perk is given up as the
  medal, before `offer`. Taken or traded counts once, by `countsChest`. The lamp
  (`ChestViews.sync`: red while the room is held, green and pulsing once clear, out once
  open) and the lid are picture only.

**A side room is dealt a card, and the card is the room.** `rooms/cards.ts` holds the five
shapes and `Look.deck` what each level's copy of them holds: a Grub pack, a Brute asleep (its
routine is sleep, so alone it is a card), Slimebloats stood within `CHAIN_REACH` (its burst radius less 0.2) of the one
before so one burst reaches the next, a Shellback with Grubs within `GUARD_REACH`, a gallery's
creatures `GALLERY_APART` from each other where the room has floor. `stock` deals the deck shuffled by
the floor's stream, again when it runs out, one card to each side room, and a card ignores the
room's budget; a room on the way is still stocked from the budget. A chain or guard that cannot take
its shape in a room rejects the layout, as a creature with no place does. Side rooms are meant to cost health
(`generate.shared.ts` holds under a third of them to one creature) and to stay optional, so the
card's size is the knob that keeps whole runs inside the bands, with the last level's budget
held up by the test that wants a second wave on the way. Nothing on a door says which card is behind it.

**Creatures of a generated room face away from its doors**, chosen by
`faceAway` in `generate.ts` as the heading farthest from every door they can be
seen from, with the door the player comes in by counting double. A mean of the
doors points sideways at one of them, inside a Grub's cone, and a creature that
sees the player on the first tick has not done anything the player could watch.
`rooms/doorway.test.ts` holds that of the creatures that come for a player
standing still in the first doorway within five seconds of the door opening, which is
after 0 and after 8 seconds in the hallway, more than two thirds were seen moving first. Changing the weight, a creature's cone or the routines moves it.

**The bot and the sims play rooms.** `toFight` heads for the creatures of the
locked fight, `toCrate` for a cleared room's shut crate (`workCrates` in `sim/world.ts` then faces
it, opens it, looks for half a second and takes everything, or gives it up when at or
under `TRADE_BELOW` health; script steps `take` and `trade` do the same by hand), `toDoorstep` for the seal when the
exit is shut. `rooms/nolock.*.test.ts` watch every tick for a player locked in
with nothing left to kill. `hold` and `still` stay in the start room, which is
cleared, so they never lock anything; `runLevel`'s `doorway` option (and
`--doorway` on the playtest) starts them in the first fight's hallway and presses use.
`rooms/audit.ts` plays floors and counts what the hallways must never allow;
`hallway.outside.*.test.ts` and `hallway.mash.*.test.ts` hold it. The sim's pellets
stop at walls as main.ts's do, or that count is of the sim's bug rather than the
doors.

**Creature spots are rolled per attempt.** A creature with `or` spots stands on
one of them: `rollEntities(level, seed)` picks through `mulberry32`, and the
picked spot is its post. `level.entities` alone shows only the first spot, so a
check on where creatures can be has to visit `or` too. Pickups never move.

**A clutch is a creature that is not in `ENEMIES`.** It is in `NESTS`, which
keeps it out of the duel matrix and the companion rule. `def.rooted` means it
is never moved, pushed, knocked back or heard to growl, though a lone Grub does
count it as company. Neither it nor what it hatches counts toward kills, and
`countsAsKill` is the one place that says so. Ambushers do count, from the
start of the level.

**Creatures arrive mid-level.** Hatching, laying and ambushes come out of
`updateCreatures` as `spawn` events, and the caller has to add the newcomer. An
ambush skips a vent the player can see within `VENT_SIGHT` cells, and waits while
all of its vents are seen. A restart removes arrivals and rolls the spots again.

**The exit seal is not a door the player can open.** Its legend entry has
`seal`, `tryOpen` refuses it, and only `unseal` opens it, once `sealHolds` says
the clutches -- and the level's `boss`, if it names one -- are dead.
Reachability passes it only when every spot of every one of those is reachable.

**`world/cellar.fixture.ts` is the hand-built cellar's layout, kept for tests.** Collision
and combat tests stand on it, so rebuilding a level does not move them.

## Playtesting

A change to creatures, levels or weapons is played before and after, with the
`playtest` skill in `.claude/skills/`:

```sh
npm run playtest -- --level all --player bot,hold,still,explore --against main
npm run playtest:live -- --level e1m1 --player hold --doorway
npm run playtest:live -- --chest trade
```

Open two replays, run the live check, and put a playtest report in the pull
request that answers the skill's five questions.

`src/game/sim/` is the game without a renderer, and `scripts/playtest*.mjs` are
its command lines. `src/game/playtest.ts` lets the live check read the running
game through `window.slugPlaytest`, set health so a crate's trade is offered, and
stop the world to hold a creature in one pose (`holdPose`) for a picture:
`npm run playtest:live -- --level e1m5 --seed 7 --pose windup,roar` holds the
Matriarch under the ceiling lamp nearest her post and photographs each pose, and
`--creature brute` holds the first Brute instead, on a level that has one.
main.ts reaches it only behind `import.meta.env.DEV`, with
`?playtest&level=e1m2&seed=7`, so keep it that way: the production build must not
carry it.

## Developer mode

Backquote switches it, in every build including the live site, and
`settings.developer` is the flag. Tab opens its menu (any level, weapon or
perk, and god mode) and P saves a screenshot. God mode is `health.god`, read
only by `damagePlayer`: a hit still lands, shows and sounds, and costs nothing.
It outlasts a level and a run, and goes off with developer mode or a reload.
Developer mode is not `import.meta.env.DEV`: that is for the playtest hooks,
which must stay out of the production build. A new developer feature checks the
flag, adds its key to `DEVELOPER_KEYS` in `ui/gate.ts`, and reads its press
whether or not the mode is on, or a press made while it is off goes off later.
The menu's rows come from `LEVELS`, `WEAPONS` and `PERKS`, so a new one of
those needs nothing here except room: `developer.test.ts` fails when a row runs
off the picture.

**A screenshot is taken in `render()`, straight after the draw.** The browser
clears a WebGL canvas once it has shown it, so a later capture is black.

## Deploying

Pushing any branch deploys it. `main` is production; every other branch gets
`<branch>.slug-zone.pages.dev`, and previews fire on push whether or not a PR is
open. That URL scheme is load-bearing — do not change how deploys work without
preserving it.

The Pages project is **`slug-zone`**; this repo is **`slug.zone`**. They differ,
and `wrangler pages deploy` CREATES a missing project rather than failing, so a
typo in `project-name` yields a second empty project and a site that silently
stops updating.

Both workflows pin `jcwearn/workflows@c9e49bd`. **Do not "simplify" that to
`@v1`** — that tag resolves to a commit predating
`cloudflare-pages-deploy.yaml`, so the deploy fails outright.

Cloudflare config lives in `jcwearn/cloudflare-infra`. Plan only, never apply.

## Music

Songs are written out by hand, one file each in `audio/songs/`, in the notation
of `audio/notation.ts`: melody strings, chord charts, and bass, arpeggio and
drum patterns. There is no seed and no randomness. To change how a song sounds,
change its notes; a level picks its song by the `music` id, which
`audio/songs/index.ts` maps. The boss theme, the level-clear jingle and the
ending are songs in the same registry that no level names: `audio/cue.ts`
decides which id plays now, from the tally, death and whether the Matriarch has
noticed the player, and `main.ts` asks it every tick. That is why `startMusic`
ignores an id it was already asked for, even one still starting; restarting on
every ask would never get as far as playing. Only the jingle has `loop: false`.

`/sound-test/` lists everything in that registry with play and stop, for
listening on a preview link; nothing links to it. Every level's song takes up
the six notes The Damp Cellar opens on, in its own key and rhythm, and
`songs.test.ts` holds it. A song's `swing` shuffles it at playback; the notes are written straight. An earlier generator picked scale
degrees at random and passed every test written for it while sounding like
nothing, so the tests hold structure and catch typos, and only listening says
whether a tune is good.

`songs.test.ts` fails on a lead, harmony or bass note held a semitone from
another channel. A clash that is meant goes in that song's `allowedClashes`,
worded as the failure reports it; an allowance that stops matching fails too.

A level's music plays in two layers: lead and bass always, drums and the chord
voice in a fight. The chord voice also plays through bars where the lead rests,
so an intro is never a bass on its own. `audio/fight.ts` decides and is tested:
a living creature within `FIGHT_RADIUS` cells that is hunting you (`isUnaware`
is false) joins the layer at the next bar line, and `HOLD_BARS` quiet bars take
it out. It asks about distance because a hunter follows the last sighting from
anywhere. `startMusic` plays a song whole; `main.ts` passes `fights` for a
level's music and reports the threat each tick.

`chip.ts` feeds both of the layer's gains a silent source. Chrome stops
computing a gain nothing is feeding, so a fade would stall through a break with
no notes and leak or swallow the chords when they came back.

`audio/chip.ts` is the four voices and `audio/music.ts` the player. `chip.ts` is
not tested, and `music.ts` only for its level while hidden, ducked or muted.
`chip.ts` runs the same in an offline context, which is how to render a
song and measure it: the default volume is meant to sit near -25 LUFS
integrated, under the sound effects. Tone keeps its **own** AudioContext and
starts through `Tone.start()` -- handing it the one `sfx.ts` made, via
`setContext`, is a line shorter and broke click-to-play, because it runs inside
the engage handler and took pointer lock down with it when it threw. Nothing in
the audio path may throw into a caller.

## Testing

Pure logic is tested; rendering is not. Collision, level parsing, the enemy state
machine, weapon state, aim, health, the seeded RNG, the painted texels, the
palette lookup and the baked light grid all have tests. Shaders, the scene graph
and the audio graph do not — those are verified by looking at them.

**Mutation-check anything that matters.** Reintroduce the bug and confirm the
suite fails. Several assertions here were worthless until that was done:
asserting a pupil's distance when `sin`/`cos` bound it regardless of the bug;
comparing a value against the very constant that clamps it; a wall-collision test
whose enemies never moved because nothing had provoked them; a stress test that
alternated direction every frame so the impulses cancelled out. A passing test is
not evidence until you have watched it fail.

Every gameplay random draw goes through the seeded `mulberry32`, not
`Math.random`. That is what makes spread patterns, pain chance and enemy
hesitation assertable rather than merely sampled — pass the rng in.

**CI starts the slow files first from a table.** In CI, `vitest.config.ts` runs
one worker per processor and hands the order to `vitest.sequencer.ts`, which
reads `vitest.durations.ts`: the seconds each long simulation file took in a
local four-worker run. The difficulty bands, `playthrough.test.ts` and the
`rooms/` and `world/` files that play whole floors do their work while the file
loads, so vitest's own timings record them as milliseconds and CI, which keeps
no cache, would start them last. A new long simulation file goes in that table
with its seconds, and a file renamed there has its key renamed too.
The same table sizes the two halves (`vitest.halves.ts`), so a new entry also moves
which runner it lands on.

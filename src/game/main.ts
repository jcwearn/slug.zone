import * as THREE from 'three'
import { RetroRenderer, RT_HEIGHT, RT_WIDTH } from './engine/renderer.ts'
import { Loop } from './engine/loop.ts'
import { Input } from './engine/input.ts'
import { saveScreenshot } from './engine/screenshot.ts'
import { mulberry32 } from './engine/math.ts'
import { hasLineOfSight, PLAYER_RADIUS, raycast, type Disc } from './engine/collision.ts'
import { parseLevel } from './world/level.ts'
import { addCreature, loadWorld, syncPickupViews, unloadWorld } from './world/scene.ts'
import { levelFor } from './world/episode.ts'
import {
  chestsTotal,
  clearedCells,
  comingTotal,
  countsItem,
  crateAhead,
  crateHolds,
  crateReady,
  creaturesLeft,
  exitCleared,
  hatchesHere,
  shotFired,
  openCrate,
  takeCrate,
  tickRooms,
  enterRoom,
  roomDoor,
  secretWall,
  tradeCrate,
  tradePays,
  type RoomEvent,
} from './rooms/rooms.ts'
import { barFill, newHold, stepHold } from './rooms/crateuse.ts'
import { lightWorld } from './world/lighting.ts'
import { lampLightAt } from './world/lightgrid.ts'
import { moodOf } from './world/mood.ts'
import { LEVELS, levelIndex } from './world/levels/index.ts'
import type { Look } from './world/levels/looks.ts'
import { carryInto, onward, outroFor, type Onward } from './campaign.ts'
import type { LevelSource } from './world/types.ts'
import { sprintLift, sprintRoll } from './player/sprint.ts'
import { createPlayer, EYE_HEIGHT, pushPlayer, updatePlayer } from './player/controller.ts'
import { createHealth, damagePlayer, faceBucket, tickHealth } from './player/health.ts'
import { clearHurt, createHurt, strike, tickHurt, type Blow } from './player/blow.ts'
import { ScreenLayer } from './ui/screen.ts'
import {
  createHints,
  dismiss,
  hintNow,
  offer as offerHint,
  sawWouldReach,
  tickHints,
} from './ui/hints.ts'
import { NO_NOTICE, type Notice, type NoticeKind } from './ui/message.ts'
import type { Expression } from './ui/face.ts'
import { collect, pickupsTouching } from './pickups/pickups.ts'
import { CHEST_HOVER, posePickup } from './pickups/render.ts'
import { tickDoors, tryOpen, unseal, useHint, useTarget } from './world/doors.ts'
import { revealFrom } from './world/explored.ts'
import { Reveal } from './world/reveal.ts'
import { atExit, createSession, finishLevel, tickRun } from './session.ts'
import {
  createChoice,
  readable,
  stepChoice,
  idForKey,
  litId,
  moveLight,
  steer,
  type PerkChoice,
} from './ui/perkchoice.ts'
import {
  createDevMenu,
  grantWeapon,
  litRow,
  moveColumn,
  moveRow,
  steerMenu,
  toggleGod,
  togglePerk,
  type DevMenu,
  type DevRow,
} from './developer.ts'
import { createEndWait, tickEndWait } from './ui/endwait.ts'
import { globOf, LICK, type Cause } from './player/cause.ts'
import { createTally, pressTally, snapTally, stepTally, type Tally } from './ui/tally.ts'
import { browserStorage } from './save/storage.ts'
import { bankLevel, createRun, levelSeed, summarise, summaryLines, type Run } from './run.ts'
import {
  loadSettings,
  saveSettings,
  sensitivityFor,
  stepVolume,
  volumePercent,
} from './save/settings.ts'
import { createGateMenu, driveMenu, meansPlay, type RowId } from './ui/pausemenu.ts'
import type { MenuView } from './ui/gate.ts'
import { aimDirection, shotEndpoint } from './player/aim.ts'
import {
  armourScale,
  brineEnemy,
  countsAsKill,
  enemyCylinder,
  hitEnemy,
  makeNoise,
  targetable,
  type Enemy,
  type Tell,
} from './enemies/enemy.ts'
import { updateCreatures } from './enemies/creatures.ts'
import { nestsLeft, sealHolds } from './enemies/objective.ts'
import { poseEnemy } from './enemies/render.ts'
import { isAlive, shrivelled } from './enemies/fsm.ts'
import { AUTOAIM_CONE, verticalAutoAim, type HitCandidate } from './enemies/hitscan.ts'
import { Droplets } from './weapons/droplets.ts'
import {
  blastDrums,
  burst,
  burstDrums,
  cutDrums,
  isDrum,
  shotDrum,
  type Burst,
  type BurstWorld,
  type Drum,
} from './weapons/drums.ts'
import { landBlocks, litBy } from './weapons/blast.ts'
import { cut, goreCount, landReturned, pullCord, turnSpit } from './weapons/melee.ts'
import { cutPoint } from './weapons/gore.ts'
import { BlockRenderer } from './weapons/blockrender.ts'
import { DropletRenderer } from './weapons/dropletrender.ts'
import { Globs } from './enemies/projectiles.ts'
import { GlobRenderer } from './enemies/globrender.ts'
import {
  createArsenal,
  cycleWeapon,
  packedReady,
  perkFired,
  definition,
  fire,
  givePerk,
  hasAmmoFor,
  selectSlot,
  toggleMelee,
  tickArsenal,
  weaponOf,
} from './weapons/arsenal.ts'
import { bankAim, bounce } from './weapons/bounce.ts'
import { chainFor, spillFor, spreadFire, spreadRot } from './weapons/perkfx.ts'
import { PERK_BY_ID, offer } from './weapons/perks.ts'
import { Puddles, PuddleViews } from './weapons/puddles.ts'
import { SaltLines, SaltLineViews } from './weapons/saltline.ts'
import { along, armHit, ARM_FALL, grainHit, pierced, type GrainHit } from './weapons/grain.ts'
import type { WeaponDef } from './weapons/types.ts'
import { createFeel, kickFeel, shakeFeel, tickFeel, viewFeel } from './weapons/feel.ts'
import { Viewmodel } from './weapons/viewmodel.ts'
import { Tracers } from './weapons/tracers.ts'
import { ShotLight } from './weapons/shotlight.ts'
import {
  playAlert,
  playCall,
  playBoom,
  playLob,
  playDryFire,
  playSquelch,
  playGrinderBlast,
  playSprinklerTick,
  playBrineSpray,
  playShrivel,
  playDrumBurst,
  playImpact,
  playRicochet,
  playDeath,
  playHurt,
  playSaltBlast,
  setSawMotor,
  playSplat,
  playSpit,
  playSwitch,
  playReadyClick,
  playPickup,
  playDoor,
  playLocked,
  playSecret,
  playTrade,
  playExit,
  playTallyTick,
  playTell,
  unlockAudio,
  hushEffects,
  setSfxVolume,
  playCord,
  playPerk,
  playSlam,
} from './audio/sfx.ts'
import {
  calmMusic,
  duckMusic,
  hushMusic,
  isMusicOn,
  musicLevelNow,
  musicVolume,
  setMusicVolume,
  setThreat,
  startMusic,
  toggleMusic,
  wakeMusic,
} from './audio/music.ts'
import { trackFor } from './audio/cue.ts'
import { threatNear } from './audio/fight.ts'
import { exposePlaytest, playtestRequest } from './playtest.ts'
import { hiddenByHost } from './host.ts'
import { DeathSounds } from './audio/deathsounds.ts'
import { nearest, place, type Placement } from './audio/placement.ts'
import { DeathStage } from './enemies/deaths.ts'
import { Kills } from './enemies/deathlook.ts'

const canvas = document.querySelector<HTMLCanvasElement>('#viewport')
if (!canvas) throw new Error('#viewport canvas missing')

const view = new RetroRenderer(canvas)
const rng = mulberry32(0xc0ffee)

const lantern = lightWorld(view.scene)
const shotLight = new ShotLight(view.scene)

const tracers = new Tracers()
const reveal = new Reveal()
view.scene.add(reveal.light)
view.scene.add(tracers.mesh)

const droplets = new Droplets()
const dropletRenderer = new DropletRenderer(droplets.items.length)
view.scene.add(dropletRenderer.mesh)

const blocks = new Droplets()
const blockRenderer = new BlockRenderer(blocks.items.length)
view.scene.add(blockRenderer.group)

const puddles = new Puddles()
const puddleViews = new PuddleViews()
view.scene.add(puddleViews.group)

/** How far ahead of the eye a shot's grains start, and the vector they are read into. */
const BARREL_DEPTH = 0.6
const BARREL = new THREE.Vector3()
const saltLines = new SaltLines()
const saltLineViews = new SaltLineViews()
view.scene.add(saltLineViews.mesh)
/** Perks whose name has been said this run, the first time each did something. */
const introduced = new Set<string>()
/** Look down by this much and a Salt line is poured where the crosshair is, not aimed for you. */
const POUR_PITCH = -0.2

const globs = new Globs()
const globRenderer = new GlobRenderer(globs.items.length)
view.scene.add(globRenderer.mesh)

/** What a death looks and sounds like. Picture and sound only. */
const deathSounds = new DeathSounds()
const deaths = new DeathStage((beat, big, at) => deathSounds.body(beat, big, at))
view.scene.add(deaths.group)
/** What killed what, noted where each blow lands and read when the death is reported. */
const kills = new Kills()

const playtest = import.meta.env.DEV ? playtestRequest(location.search) : null
/** The live playtest has stopped the world for a picture: nothing ticks, and it is still drawn. */
let stillForPicture = false

/**
 * A fresh seed for every run. It is the only thing left to chance: every roll
 * in the run comes from `mulberry32` draws seeded from it, so the same seed
 * plays out the same way. A playtest request pins it.
 */
function runSeed(): number {
  return playtest?.seed ?? crypto.getRandomValues(new Uint32Array(1))[0]
}

/** Nothing about a run is saved: a reload is a first run again. */
let run: Run = createRun(1, runSeed())

/** Where the first run starts: level one, or the one a playtest asks for. Later runs start at level one. */
const START = playtest?.level ?? 0

/**
 * Everything belonging to the level currently being played.
 *
 * A `let`, and the one in the file: a level transition swaps this whole object
 * rather than reassigning a dozen module-level bindings, so there is no way to
 * rebuild thirteen of fourteen things and ship the fourteenth stale. See
 * `world/scene.ts`.
 */
let world = loadWorld(parseLevel(levelFor(run, START)), view.scene, levelSeed(run, START))
applyLevelStyling()

/**
 * Fog is MUTATED rather than replaced, because changing the fog's identity or
 * class is the sort of thing that provokes a material recompile -- at the worst
 * possible moment, a click on the tally screen.
 */
function applyLevelStyling(): void {
  const mood = moodOf(world.level.id)
  const fog = view.scene.fog as THREE.FogExp2
  fog.density = world.level.fog
  fog.color.setHex(mood.fog)
  ;(view.scene.background as THREE.Color).setHex(mood.fog)
  lantern.color.setHex(mood.lantern)
}

const player = createPlayer(world.level)
const health = createHealth()
const arsenal = createArsenal()
const screen = new ScreenLayer(world.level)

const session = createSession(world.level, 0, 0)
resetSession()
const store = browserStorage()

// Applied before anything can make a sound. `setMusicVolume` remembers the
// value even though the synths do not exist until the first click.
const settings = loadSettings(store)
setMusicVolume(settings.musicVolume)
setSfxVolume(settings.effectsVolume)
let tally: Tally | null = null
/** A perk chest is open and its three perks are on screen: nothing else moves. */
let choice: PerkChoice | null = null
/** The developer menu is up: nothing else moves. */
let devMenu: DevMenu | null = null
/** The press of E at an open crate, whether it is a tap or a hold. */
const useHold = newHold()
/** The last level is behind the player: the win screen is up. */
let won = false
/** How long the death or win screen has been up. */
const endWait = createEndWait()
/** What killed the player, for the death screen. */
let killedBy: Cause | null = null
/** The deepest level reached in any run since the page loaded; memory only. */
let bestLevel = 0
/**
 * What the click on the finished tally will do.
 *
 * Decided once, in `completeLevel`, rather than recomputed in the render path
 * -- after `advance()` the world has already moved on, so asking "what comes
 * after the current level" on the way out would answer for the wrong one and
 * the caption and the click could disagree.
 */
let after: Onward | null = null

/**
 * The level's totals, taken before anything has arrived: what an ambush will
 * release counts from the start, so springing it never lowers the percentage.
 */
function resetSession(): void {
  const enemies = world.live.map((l) => l.enemy)
  const ambushed = world.ambushes.reduce((n, a) => n + a.spec.creatures.length, 0)
  Object.assign(
    session,
    createSession(
      world.level,
      enemies.filter(countsAsKill).length + ambushed + comingTotal(world.level),
      world.pickups.length + chestsTotal(world.level),
      nestsLeft(enemies),
    ),
  )
}

/** What the death and win screens say about the run so far. */
function runSummary() {
  return summarise(
    run,
    session,
    { index: levelIndex(world.level.id), count: LEVELS.length, name: world.level.name },
    arsenal.owned,
    arsenal.perks,
    { cause: killedBy, best: bestLevel },
  )
}

/**
 * The count under the arms: creatures left in the fight on a generated floor, clutches
 * still to salt on a hand-built level that has them, or nothing.
 */
function clutchCount(): number | null {
  const enemies = world.live.map((l) => l.enemy)
  if (world.rooms) return creaturesLeft(world.rooms, enemies)
  return session.nestsTotal > 0 ? nestsLeft(enemies) : null
}

const countLabel = (): 'CLUTCHES' | 'LEFT' => (world.rooms ? 'LEFT' : 'CLUTCHES')

/**
 * Which portrait frame to show.
 *
 * Ordered by urgency: pain beats everything, then firing, then which way you
 * are turning. The look frames key off actual yaw change rather than which
 * key is held, so turning with the mouse counts too -- and the threshold stops
 * the face flickering on tiny mouse jitter while you stand still.
 */
let snarlTimer = 0
let previousYaw = player.yaw
/** Shared animation phase for every item on the floor. */
let itemClock = 0

function expressionNow(): Expression {
  if (health.painFlash > 0.25 || hurt.wince > 0) return 'hurt'
  if (snarlTimer > 0) return 'snarl'
  const turn = player.yaw - previousYaw
  if (turn > 0.02) return 'left'
  if (turn < -0.02) return 'right'
  return 'neutral'
}
/** Counts brined creature-ticks, which paces the sizzle. */
let sizzleTick = 0
const viewmodel = new Viewmodel()
const feel = createFeel()
const hurt = createHurt()
const stillQuery = window.matchMedia('(prefers-reduced-motion: reduce)')

/**
 * Every hit that cost the player health ends up here: the sound, the red fade
 * from the side it came from, the hurt portrait and the view kick. A new kind
 * of attack goes through `hitPlayer` or, when something else has already taken
 * the health (the creature update), straight to this, and so cannot be heard
 * without being seen.
 */
/** The sprint's own stride in the picture; reduced motion keeps the walk's. */
const strideShown = (): number => (stillQuery.matches ? 0 : player.sprint.stride)

/** Where a creature's sound is heard from, by where the player stands and faces. */
function heard(at: { x: number; z: number }): Placement | undefined {
  return place(at, player)
}

/** Of two creatures making the same sound, the one nearer the player. */
function closer(held: Enemy | undefined, other: Enemy): Enemy {
  return held && nearest([held, other], player) === held ? held : other
}

function showHit(blow: Blow, died: boolean, by: Cause): void {
  if (died) killedBy = by
  if (died) playDeath()
  else playHurt(rng())
  strike(hurt, feel, player, blow, stillQuery.matches)
}

/** Take a hit from `from` (grid units), and show it if it cost health. */
function hitPlayer(amount: number, from: { x: number; z: number }, by: Cause): void {
  const result = damagePlayer(health, amount)
  if (result.died || result.applied) showHit({ amount, x: from.x, z: from.z }, result.died, by)
}

/**
 * The top-of-screen notice, and how long it has left.
 *
 * Long enough to read while running, short enough that it is gone before the
 * next one arrives -- a line that lingers turns a fight through a supply room
 * into a stack of stale text.
 */
const NOTICE_TIME = 2.2
let notice: Notice = NO_NOTICE
let noticeTimer = 0

function say(text: string, kind: NoticeKind): void {
  notice = { text, kind }
  noticeTimer = NOTICE_TIME
}

/**
 * The line under the crosshair telling you what use would do right now.
 *
 * Recomputed every frame from the same `peekUse` the use key itself calls, so
 * the hint cannot promise a door the key would refuse to open. It costs one
 * short DDA raycast, and the band only repaints when the text changes.
 *
 * A closed secret deliberately shows nothing -- `useHint` is where that lives.
 */
function promptNow(): Notice {
  // Same order as the use key: exit first, then a crate, doors after.
  if (atExit(world.level, player.x, player.z)) {
    return { text: 'FINISH THE LEVEL', kind: 'use' }
  }
  // A crate comes before a door: an open one has its own two lines instead.
  const rooms = world.rooms
  if (rooms) {
    if (crateAhead(rooms, player, (r) => crateReady(rooms, r)) >= 0) {
      return { text: 'OPEN', kind: 'use' }
    }
    if (crateAhead(rooms, player, (r) => crateHolds(rooms, r)) >= 0) return NO_NOTICE
  }
  const hint = useHint(world.level, world.doors, player.x, player.z, player.yaw)
  if (hint.kind === 'open') {
    const at = useTarget(world.level, player.x, player.z, player.yaw)
    if (at && world.rooms && roomDoor(world.rooms, at, player) === 'step')
      return { text: 'STEP INTO THE DOORWAY', kind: 'locked' }
    return { text: 'OPEN', kind: 'use' }
  }
  if (hint.kind === 'sealed') return { text: sealedMessage(), kind: 'locked' }
  if (hint.kind === 'gated') {
    return { text: 'CLEAR THE ROOM', kind: 'locked' }
  }
  return NO_NOTICE
}

const creatures = () => world.live.map((l) => l.enemy)

/** Keys said once as they first matter. Never saved: a reload is told again. */
const hints = createHints()

/** What the rooms read of the game. */
function roomsContext() {
  return {
    enemies: creatures(),
    player,
    doors: world.doors,
    pickups: world.pickups,
    health,
    arsenal,
    rng,
  }
}

/** The player has picked one of the three: it is theirs until they die. */
function takePerk(id: string): void {
  if (!choice || !givePerk(arsenal, id)) return
  say(PERK_BY_ID.get(id)!.name.toUpperCase(), 'pickup')
  playPerk()
  choice = null
  screen.showPerks(choice, arsenal.perks)
}

/** The perk item is in hand: the game stops on a choice of three. */
function putChoice(): void {
  const ids = offer(arsenal.owned, arsenal.perks, rng).map((p) => p.id)
  choice = createChoice(ids)
  // Anything pressed on the way here belongs to the walk, not the choice.
  input.consumeSlots()
  input.consumeWheel()
  input.consumeLook()
  input.consumeConfirm()
  input.clearSteps()
}

/** Put the developer menu up or away. Anything pressed or moved before belongs to the other side. */
function setDevMenu(menu: DevMenu | null): void {
  devMenu = menu
  input.releaseFire()
  input.consumeUse()
  input.consumeMelee()
  input.consumeSlots()
  input.consumeWheel()
  input.consumeLook()
  input.consumeConfirm()
  input.clearSteps()
  screen.showDeveloper(devMenu, arsenal, health.god, levelIndex(world.level.id))
}

/** Do what the lit row of the developer menu says. */
function takeDevRow(row: DevRow): void {
  if (row.kind === 'level') {
    carryInto(health, arsenal)
    loadLevel(levelFor(run, row.index))
    playDoor()
    return
  }
  if (row.kind === 'god') toggleGod(health)
  else if (row.kind === 'weapon') grantWeapon(arsenal, row.id)
  else togglePerk(arsenal, row.id)
  playPickup()
}

/** Developer mode and its screenshot key, which work on every screen. */
function developerKeys(): void {
  // Read whether or not the mode is on, so a press made while it is off is not kept.
  const shot = input.consumeScreenshot()
  if (input.consumeDeveloper()) {
    settings.developer = !settings.developer
    saveSettings(store, settings)
    if (!settings.developer) {
      health.god = false
      if (devMenu) setDevMenu(null)
    }
    say(settings.developer ? 'DEVELOPER MODE ON' : 'DEVELOPER MODE OFF', 'pickup')
  } else if (shot && settings.developer) {
    saveScreenshot(view.canvas, (saved) =>
      say(saved ? 'SCREENSHOT SAVED' : 'SCREENSHOT FAILED', saved ? 'pickup' : 'locked'),
    )
  }
}

/** The two lines at an open crate, and the item's name over them. Empty when none is in reach. */
function crateLines(): { name: Notice; take: Notice; trade: Notice } {
  const none = { name: NO_NOTICE, take: NO_NOTICE, trade: NO_NOTICE }
  const rooms = world.rooms
  if (!rooms) return none
  const room = crateAhead(rooms, player, (r) => crateHolds(rooms, r))
  if (room < 0) return none
  const names = rooms.held[room].filter((p) => !p.taken).map((p) => p.def.name)
  const pays = tradePays(health)
  return {
    name: { text: names.join(' + '), kind: 'pickup' },
    take: { text: 'TAKE IT', kind: 'use' },
    trade:
      pays > 0
        ? { text: `HOLD E ${pays} HEALTH`, kind: 'good', progress: barFill(useHold) }
        : NO_NOTICE,
  }
}

/** E at an open crate: a tap took what was in it, or a hold gave it up. */
function workCrate(dt: number): void {
  const rooms = world.rooms
  if (!rooms) return
  const room = crateAhead(rooms, player, (r) => crateHolds(rooms, r))
  const use = stepHold(useHold, dt, input.isDown('use'), room >= 0, tradePays(health) > 0)
  if (room < 0 || use === 'none') return
  if (use === 'take') {
    const took = takeCrate(rooms, room, { health, arsenal })
    if (!took.any) return
    if (took.counts) session.items++
    if (took.message) say(took.message, 'pickup')
    playPickup()
    if (took.perk) putChoice()
    return
  }
  const paid = tradeCrate(rooms, room, health)
  if (paid.gained === 0) return
  if (paid.counts) session.items++
  say(`TRADED FOR ${paid.gained} HEALTH`, 'good')
  playTrade()
  for (const item of paid.items) {
    tracers.emitImpact(item.x * world.s, CHEST_HOVER, item.z * world.s, 0, 0, rng, undefined, 14)
  }
}

/** Rooms report what happened; the sounds, bubbles, newcomers and chest pictures are drawn here. */
function handleRooms(events: RoomEvent[]): void {
  for (const event of events) {
    if (event.kind === 'lock') {
      say('THE GATES DROP', 'locked')
      playLocked()
    } else if (event.kind === 'bubble') {
      playSquelch(rng(), true)
      tracers.emitImpact(event.x * world.s, world.space.eyeY(0.3), event.z * world.s, 0, 0, rng)
    } else if (event.kind === 'spawn') {
      addCreature(world, view.scene, event.enemy)
    } else if (event.kind === 'clear') {
      say('ROOM CLEAR', 'good')
      playDoor()
    } else {
      for (const item of event.items) item.riseFrom = itemClock
      syncPickupViews(world, view.scene)
      world.chestViews.open(event.room, event.side, itemClock)
      playSecret()
    }
  }
}

let clearedFor: object | null = null
let clearedCount = -1
let clearedSet: Set<number> | null = null
/** The cleared rooms' floor, rebuilt only when a room clears. */
function clearedOnMap(): ReadonlySet<number> | null {
  if (!world.rooms) return null
  const count = world.rooms.state.filter((st) => st === 'cleared').length
  if (clearedFor !== world.rooms || count !== clearedCount || !clearedSet) {
    clearedFor = world.rooms
    clearedCount = count
    clearedSet = clearedCells(world.rooms)
  }
  return clearedSet
}

/** A run has begun: Escape from here on pauses it rather than showing the title. */
let started = false
const gateMenu = createGateMenu()

const input = new Input(canvas, () => {
  started = true
  Object.assign(gateMenu, createGateMenu())
  // Order matters: the context has to exist before anything can be scheduled
  // on it, and both hang off the same gesture because a browser will not give
  // you an AudioContext without one.
  unlockAudio()
  wakeMusic()
  cueMusic()
})

input.sensitivity = sensitivityFor(settings.mouseStep)
input.invertLook = settings.invertLook

/** What a change to a setting touches, and the disk. Nothing here may throw. */
function applySettings(changed: RowId | null): void {
  if (changed === null) return
  setMusicVolume(settings.musicVolume)
  setSfxVolume(settings.effectsVolume)
  input.sensitivity = sensitivityFor(settings.mouseStep)
  input.invertLook = settings.invertLook
  saveSettings(store, settings)
  if (changed === 'effects') playReadyClick()
}

function fullscreenState(): boolean | null {
  return document.fullscreenEnabled ? document.fullscreenElement !== null : null
}

function toggleFullscreen(): void {
  try {
    const asked = document.fullscreenElement
      ? document.exitFullscreen()
      : document.documentElement.requestFullscreen()
    asked.catch(() => {})
  } catch {
    // A browser that refuses is a row that does nothing.
  }
}

/**
 * The title, the pause screen and a released death screen: the controls that
 * work with the mouse free, and the music keys, which the play path below only
 * reaches once the mouse is taken.
 */
function freeMouse(gate: 'title' | 'pause' | 'death' | 'win'): void {
  input.tick()
  const click = input.consumeClick()
  const { across, down } = input.consumeSteps()
  const confirm = input.consumeConfirm()
  const back = input.consumeBack()

  if (gate === 'title' || gate === 'pause') {
    const result = driveMenu(gate, gateMenu, settings, {
      click,
      across,
      down,
      confirm,
      back,
      musicOff: !isMusicOn(),
    })
    applySettings(result.changed)
    // A step on a muted music row brings the music back at that volume.
    if (result.changed === 'music' && !isMusicOn()) toggleMusic()
    if (result.fullscreen) toggleFullscreen()
  }

  if (input.consumeMute()) toggleMusic()
  const notches = input.consumeVolume()
  if (notches !== 0) {
    settings.musicVolume = stepVolume(musicVolume(), notches > 0 ? 1 : -1)
    applySettings('music')
  }
}

/** Which screen is up. The loop and the lock listener both ask. */
function gateNow(): 'death' | 'win' | 'pause' | 'title' | null {
  if (health.dead) return 'death'
  if (won) return 'win'
  if (input.isEngaged) return null
  return started ? 'pause' : 'title'
}

// The lock is requested inside the click or Enter handler, where WebKit allows it.
input.meansPlay = (click) => {
  const gate = gateNow()
  return gate !== null && meansPlay(gate, gateMenu, click)
}

function menuView(): MenuView {
  return {
    menu: gateMenu,
    settings,
    musicOn: isMusicOn(),
    fullscreen: fullscreenState(),
    ready: input.canLock,
    runLine: summaryLines(runSummary())[0],
  }
}

/** Cheap enough for every tick: asking for the track already on does nothing. */
function cueMusic(): void {
  const enemies = world.live.map((l) => l.enemy)
  const track = trackFor(world.level.music, after, health.dead, enemies)
  // Only a level's own song waits for a fight: the others play whole.
  startMusic(track, { fights: track === world.level.music })
}

/**
 * The part of starting a level that is the same whether you just died on it or
 * just walked into the one before.
 *
 * Factored out because "restart forgot to reset X" is the bug this whole area
 * invites, and there are now two callers to forget in. It runs AFTER the world
 * is in place, so the session counts the creatures and items of the level being
 * started rather than the one being left -- get that backwards and the tally
 * divides by the previous level's totals and reports 300% kills.
 */
function beginLevel(): void {
  Object.assign(player, createPlayer(world.level))

  deaths.clear()
  globs.clear()
  droplets.clear()
  blocks.clear()
  puddles.clear()
  saltLines.clear()
  blockRenderer.clear()
  reveal.clear()
  calmMusic()
  notice = NO_NOTICE
  noticeTimer = 0
  dismiss(hints)
  snarlTimer = 0
  Object.assign(feel, createFeel())
  clearHurt(hurt)
  itemClock = 0
  previousYaw = player.yaw
  lastPhase = arsenal.phase

  resetSession()
  tally = null
  choice = null
  after = null
  setDevMenu(null)
  screen.hideTally()
}

/**
 * Dying ends the run, and the next one starts at once: back to the first
 * level, with the starting weapons only, full health, no armour and a seed of
 * its own.
 *
 * A fresh world rather than a reset of this one -- the levels are rolled from
 * the run's seed, so the old one is of no use to the new run.
 */
function newRun(): void {
  run = createRun(run.number + 1, runSeed())
  won = false
  killedBy = null
  choice = null
  // God mode is the developer's switch, not the run's.
  Object.assign(health, createHealth(), { god: health.god })
  Object.assign(arsenal, createArsenal())
  introduced.clear()
  loadAfterDraw(() => loadLevel(levelFor(run, 0)))
}

/**
 * Building a level blocks the thread for up to most of a second, so the
 * frame saying LOADING has to be drawn first: `pendingLoad` runs on the first
 * tick after a render that showed it (a frame can run several ticks).
 */
let pendingLoad: (() => void) | null = null
let loadDrawn = false
function loadAfterDraw(build: () => void): void {
  pendingLoad = build
  loadDrawn = false
}

/**
 * Move on to the next level.
 *
 * Parsed BEFORE anything is torn down, so a malformed level throws with the
 * current one still standing and playable rather than leaving the loop running
 * against an empty scene.
 *
 * Everything sized from the level is rebuilt rather than reset: `Explored` is
 * allocated width*height and `Minimap` sizes its canvas the same way, so
 * reusing either across differently shaped levels indexes with the wrong stride
 * and draws a sheared map -- silently, because out-of-range cells are dropped
 * rather than throwing.
 */
function advance(next: Look): void {
  bankLevel(run, session)
  carryInto(health, arsenal)
  loadAfterDraw(() => loadLevel(levelFor(run, levelIndex(next.id))))
}

/**
 * Swap the world for another level's, leaving the player's kit alone.
 *
 * Split from `advance` because the two callers disagree about exactly one
 * thing -- what the player brings -- and that is the thing worth keeping in
 * one obvious place rather than buried in a flag.
 */
function loadLevel(next: LevelSource): void {
  const level = parseLevel(next)
  unloadWorld(world, view.scene)
  world = loadWorld(level, view.scene, levelSeed(run, levelIndex(next.id)))
  applyLevelStyling()

  screen.setLevel(world.level)
  beginLevel()
}

/** Why the way out is still shut. */
function sealedMessage(): string {
  if (world.rooms && !exitCleared(world.rooms)) return 'CLEAR THE ROOM FIRST'
  return nestsLeft(world.live.map((l) => l.enemy)) > 0
    ? 'SALT THE CLUTCHES FIRST'
    : 'SOMETHING STILL GUARDS THE WAY'
}

/**
 * Reaching the exit: stop the clock, and build the tally -- or, past the last
 * level, win the run.
 */
function completeLevel(): void {
  finishLevel(session)
  // Nothing reads the fight behind the tally, and you can leave one running.
  setThreat(false)
  // Nothing ticks the feel behind the tally, so a shake or a climb caught
  // mid-flight would hold the frozen picture askew.
  Object.assign(feel, createFeel())
  clearHurt(hurt)
  after = onward(world.level.id)
  // The win screen stands in for the last level's tally.
  if (after.kind === 'finished') won = true
  else tally = createTally(session)
  playExit()
}

let lastPhase = arsenal.phase

/** Hitscan one pellet and draw what it did. */
function shootPellet(angleOffset: number, packed = false): GrainHit[] {
  // Destructured because a pellet cannot outlive the world it was fired in --
  // nothing between here and the return can swap levels -- and because the
  // scale factor appears a dozen times below.
  const { level, space, s } = world
  const def = definition(arsenal)
  const raw = aimDirection(player.yaw + angleOffset, player.pitch)

  const targets = liveTargets()
  const aimTargets = aimables()

  // Y is NOT scaled by cellSize. geometry.ts builds walls from 0 to
  // `wallHeight` while X and Z are multiplied by `cellSize`, so the room is
  // wallHeight units tall and the camera sits at eyeY directly. worldSpace is
  // the one place that knows this.
  const eyeY = space.eyeY(EYE_HEIGHT + player.eyeOffset)

  // Pouring a line is aimed at the floor, and a creature past it must not lift the stream.
  const pouring = def.mods.line > 0 && player.pitch < POUR_PITCH
  const assisted = pouring
    ? raw
    : verticalAutoAim(
        player.x * s,
        eyeY,
        player.z * s,
        raw.x,
        raw.y,
        raw.z,
        aimTargets,
        def.range * s,
        AUTOAIM_CONE,
      )
  const dir = def.mods.bounce
    ? bankAim(
        { x: player.x * s, y: eyeY, z: player.z * s },
        raw,
        assisted,
        aimTargets,
        def.range * s,
      )
    : assisted

  // The wall raycast is 2D on the ground plane, so it yields a HORIZONTAL
  // distance; shotEndpoint converts that to a distance along the pitched ray
  // and clips it against the floor and ceiling.
  const horizontal = Math.hypot(dir.x, dir.z)
  const wallHit =
    horizontal > 1e-6 ? raycast(level, player.x, player.z, dir.x, dir.z, def.range) : null

  const end = shotEndpoint(
    eyeY,
    dir,
    (wallHit ? wallHit.distance : Infinity) * s,
    def.range * s,
    space.floorY,
    space.ceilingY,
  )

  const originX = player.x * s
  const originZ = player.z * s

  // Offset the visual origin down and to the right so the spray leaves the
  // shaker in your hand rather than the middle of your forehead.
  const rightX = Math.cos(player.yaw)
  const rightZ = -Math.sin(player.yaw)
  const muzzleX = originX + rightX * 0.35 + dir.x * 0.5
  const muzzleZ = originZ + rightZ * 0.35 + dir.z * 0.5
  const muzzleY = eyeY - 0.22

  // Grains leave the barrel the flash is drawn at, whatever the line of the shot.
  const barrel = viewmodel.sight(arsenal, view.camera, BARREL_DEPTH, BARREL)

  const endX = originX + dir.x * end.distance
  const endY = eyeY + dir.y * end.distance
  const endZ = originZ + dir.z * end.distance

  // Enemies are tested only out to the wall distance, so a shot can never
  // kill something in the next room.
  const muzzle = { x: muzzleX, y: muzzleY, z: muzzleZ }
  const struck = along(muzzle, dir, targets, end.distance)
  // A drum nearer than the first creature is what the grain meets, and the grain ends there.
  const drum = shotDrum(world.drums, muzzle, dir, end.distance)
  if (drum && (!struck[0] || drum.distance < struck[0].distance)) {
    const hitX = muzzleX + dir.x * drum.distance
    const hitY = muzzleY + dir.y * drum.distance
    const hitZ = muzzleZ + dir.z * drum.distance
    tracers.emitShot(barrel.x, barrel.y, barrel.z, hitX, hitY, hitZ, def.grain, rng)
    tracers.emitImpact(hitX, hitY, hitZ, -dir.x, -dir.z, rng, def.grain, 10)
    const split = burst(burstWorld(), drum.drum)
    if (split) showBursts([split])
    return []
  }
  const hits =
    def.mods.pierce && struck[0]
      ? pierced(world.level, muzzle, dir, struck[0], targets, def.range * s)
      : struck.slice(0, 1)
  const grain = packed
    ? { ...def.grain, size: def.grain.size * 2.2, count: def.grain.count * 3 }
    : def.grain

  if (hits.length > 0) {
    const last = hits[0].distance
    tracers.emitShot(
      barrel.x,
      barrel.y,
      barrel.z,
      muzzleX + dir.x * last,
      muzzleY + dir.y * last,
      muzzleZ + dir.z * last,
      grain,
      rng,
    )
    if (hits.length > 1) {
      perkFired(arsenal, 'rocksalt')
      const far = hits[hits.length - 1].distance
      const y = muzzleY + dir.y * last
      tracers.emitShot(
        muzzleX + dir.x * last,
        y,
        muzzleZ + dir.z * last,
        muzzleX + dir.x * far,
        y,
        muzzleZ + dir.z * far,
        grain,
        rng,
      )
    }
    return hits.map(({ target, distance }) => {
      tracers.emitImpact(
        muzzleX + dir.x * distance,
        muzzleY + dir.y * last,
        muzzleZ + dir.z * distance,
        -dir.x,
        -dir.z,
        rng,
        grain,
        packed ? 30 : 10,
      )
      // Damage is NOT applied here. See `resolveVolley`.
      return grainHit(def, arsenal, target, distance / s, player.x, player.z, { packed })
    })
  }

  tracers.emitShot(barrel.x, barrel.y, barrel.z, endX, endY, endZ, grain, rng)

  if (def.mods.bounce && end.stoppedBy === 'wall' && wallHit) {
    const second = bounce(
      world.level,
      def,
      { x: originX, y: eyeY, z: originZ },
      dir,
      end.distance,
      { x: wallHit.normalX, z: wallHit.normalZ },
      targets,
    )
    if (second) {
      tracers.emitShot(
        second.wall.x,
        second.wall.y,
        second.wall.z,
        second.end.x,
        second.end.y,
        second.end.z,
        def.grain,
        rng,
      )
      tracers.emitImpact(endX, endY, endZ, wallHit.normalX, wallHit.normalZ, rng, def.grain)
      if (second.hit) {
        tracers.emitImpact(second.end.x, second.end.y, second.end.z, -dir.x, -dir.z, rng, grain, 20)
        return [
          grainHit(
            def,
            arsenal,
            second.hit.target,
            second.travelled / s,
            second.wall.x / s,
            second.wall.z / s,
            { packed, banked: true },
          ),
        ]
      }
      // Missed again: its second burst is where it landed, on that face.
      tracers.emitImpact(
        second.end.x,
        second.end.y,
        second.end.z,
        second.normal.x,
        second.normal.z,
        rng,
        def.grain,
      )
      playImpact()
      return []
    }
  }

  if (end.stoppedBy === 'floor' && def.mods.line > 0)
    saltLines.add(endX / s, endZ / s, def.mods.line)
  if (end.stoppedBy !== 'range') {
    // Scatter off whatever was actually hit, using that surface's normal.
    const nx = end.stoppedBy === 'wall' && wallHit ? wallHit.normalX : 0
    const nz = end.stoppedBy === 'wall' && wallHit ? wallHit.normalZ : 0
    tracers.emitImpact(endX, endY, endZ, nx, nz, rng, def.grain)
    playImpact()
  }
  return []
}

/** Every living creature with its hit volume, for anything that can strike one. */
function liveTargets(): HitCandidate<Enemy>[] {
  return targetable(world.live.map((l) => l.enemy)).map((enemy) => ({
    target: enemy,
    cylinder: enemyCylinder(enemy, world.s, world.level.wallHeight),
    hidden: () => !hasLineOfSight(world.level, player.x, player.z, enemy.x, enemy.z),
  }))
}

/** Creatures and whole drums, for an aim that is helped onto either; a drum only when nothing is beyond it. */
function aimables(): HitCandidate<Enemy | Drum>[] {
  return [...liveTargets(), ...world.drums.candidates()]
}

const burstWorld = (): BurstWorld => ({
  level: world.level,
  enemies: creatures(),
  puddles,
})

/** Show and sound drums that have just split: the drum is sunk, brine flies and the sound is placed. */
function showBursts(bursts: Burst[]): void {
  for (const { drum, brined } of bursts) {
    const index = world.drums.items.indexOf(drum)
    world.decor.splitDrum(index)
    const x = drum.x * world.s
    const z = drum.z * world.s
    tracers.emitImpact(
      x,
      world.space.eyeY(0.12),
      z,
      0,
      0,
      rng,
      weaponOf(arsenal, 'icemelter').grain,
      24,
    )
    playDrumBurst(rng(), heard(drum))
    for (const enemy of brined) {
      tracers.emitImpact(
        enemy.x * world.s,
        world.space.eyeY(enemy.def.height * 0.5),
        enemy.z * world.s,
        0,
        0,
        rng,
        weaponOf(arsenal, 'icemelter').grain,
        4,
      )
    }
  }
}

/** Put a volley of brine in the air. It does its damage when it lands. */
function spray(weapon: WeaponDef, angles: number[]): void {
  const shooter = {
    x: player.x,
    z: player.z,
    yaw: player.yaw,
    pitch: player.pitch,
    eyeY: world.space.eyeY(EYE_HEIGHT + player.eyeOffset),
  }
  for (const angle of angles) {
    droplets.launch(weapon, shooter, angle, world.s, aimables(), AUTOAIM_CONE)

    // A short mist off the nozzle. The droplets alone, seen from behind, read
    // as a single dot rather than as a spray.
    const aim = aimDirection(player.yaw + angle, player.pitch)
    const x = player.x * world.s + Math.cos(player.yaw) * 0.35 + aim.x * 0.6
    const z = player.z * world.s - Math.sin(player.yaw) * 0.35 + aim.z * 0.6
    const y = shooter.eyeY - 0.22
    const reach = world.s * 0.8
    tracers.emitShot(
      x,
      y,
      z,
      x + aim.x * reach,
      y + aim.y * reach,
      z + aim.z * reach,
      weapon.grain,
      rng,
    )
  }
}

/** Show what perks have just done: the mark lights, and the name the first time in a run. */
function showPerks(dt: number): void {
  screen.tickMarks(dt)
  for (const id of arsenal.fired.splice(0)) {
    screen.lightMark(id)
    if (!introduced.has(id)) {
      introduced.add(id)
      say(PERK_BY_ID.get(id)!.name.toUpperCase(), 'secret')
    }
  }
}

/** Seconds the saw's motor stays under load after its last bite lands. */
const LOAD_HOLD = 0.15
let sawLoad = 0

/** One bite of a cutting weapon: chips off what it touches, and the sound of it giving. */
function bite(weapon: WeaponDef): void {
  const cuts = cut(
    weapon,
    world.level,
    player,
    world.live.map((l) => l.enemy),
    rng,
  )
  if (cuts.length > 0) sawLoad = LOAD_HOLD
  if (weapon.melee) showBursts(cutDrums(burstWorld(), world.drums, player, weapon.melee))
  for (const { enemy, killed, turned } of cuts) {
    const away = Math.hypot(player.x - enemy.x, player.z - enemy.z) || 1
    const nx = (player.x - enemy.x) / away
    const nz = (player.z - enemy.z) / away
    const at = cutPoint(
      player,
      enemy,
      world.s,
      world.space.eyeY(EYE_HEIGHT + player.eyeOffset),
      world.space.eyeY(enemy.def.height),
    )
    // Chips, not the white flash: the saw's `flash` is size 0.
    tracers.emitImpact(at.x, at.y, at.z, nx, nz, rng, weapon.grain, turned ? 3 : 6)
    tracers.emitGore(at.x, at.y, at.z, nx, nz, rng, goreCount(killed, turned), at.gap, at.rise)
    if (killed) {
      kills.note(enemy, { by: 'saw', x: player.x, z: player.z })
      // The death sounds when the death is reported; the draw stays so the
      // rolls that follow are the ones a seeded run always saw.
      if (!enemy.mind.gibbed) rng()
      const dropped = spillFor(weapon, arsenal, health, enemy.x, enemy.z)
      if (dropped) {
        perkFired(arsenal, 'spill')
        world.pickups.push(dropped)
        syncPickupViews(world, view.scene)
      }
    } else if (turned) playRicochet(heard(enemy))
  }
}

/** Idle, rev and load for the saw's motor, from what the trigger and the creatures are doing. */
function runMotor(dt: number): void {
  const up = arsenal.current === 'saltsaw' && arsenal.phase !== 'lowering'
  sawLoad = Math.max(0, sawLoad - dt)
  if (!up) return setSawMotor(null)
  const revs = Math.min(1, arsenal.spin / weaponOf(arsenal, 'saltsaw').spinUp)
  setSawMotor({ revs, load: sawLoad > 0 ? 1 : 0 })
}

/** Throw a salt block. It does its damage where it comes down. */
function lob(weapon: WeaponDef): void {
  const shooter = {
    x: player.x,
    z: player.z,
    yaw: player.yaw,
    pitch: player.pitch,
    eyeY: world.space.eyeY(EYE_HEIGHT + player.eyeOffset),
  }
  blocks.lob(weapon, shooter, world.level, aimables(), AUTOAIM_CONE)
}

/** Cells off at which an explosion can no longer be felt. */
const BLAST_FELT = 8

/** Fly the blocks on one tick, and go off where they touch something. */
function landLicks(dt: number): void {
  const weapon = weaponOf(arsenal, 'saltlick')
  const enemies = world.live.map((l) => l.enemy)
  const thrower = { x: player.x, z: player.z, radius: PLAYER_RADIUS }
  const standing = enemies.filter((enemy) => isAlive(enemy.mind))
  const blasts = landBlocks(blocks, weapon, world.level, dt, enemies, thrower, rng)
  if (blasts.length === 0) return
  // A block's blast kills inside `landBlocks`; whoever is dead after it was
  // killed by the nearest block that came down.
  for (const enemy of standing) {
    if (isAlive(enemy.mind)) continue
    const away = ({ at }: (typeof blasts)[number]) =>
      Math.hypot(at.x - enemy.x * world.s, at.z - enemy.z * world.s)
    const closest = blasts.reduce((best, blast) => (away(blast) < away(best) ? blast : best))
    kills.note(enemy, { by: 'lick', x: closest.at.x / world.s, z: closest.at.z / world.s })
  }
  for (const blast of blasts) {
    const { at, self, push, radius } = blast
    litBy(blast, arsenal)
    const x = at.x / world.s
    const z = at.z / world.s
    if (self > 0) {
      hitPlayer(self, { x, z }, LICK)
    }
    // Salt jump: the blast throws the player rather than hurting them.
    if (push) pushPlayer(player, push.x, push.z)
    blockRenderer.explode(at, radius * world.s * 0.4)
    shotLight.blast(at, stillQuery.matches)
    // Debris in every direction, since there is no surface to scatter it off.
    tracers.emitImpact(at.x, at.y, at.z, 0, 0, rng, weapon.grain, 48)
    shakeFeel(feel, 1 - Math.hypot(x - player.x, z - player.z) / BLAST_FELT, stillQuery.matches)
    playBoom(rng())
    showBursts(blastDrums(burstWorld(), world.drums, x, z, radius))
  }
}

/** Fly the brine on one tick and land whatever arrives. */
function landDroplets(dt: number): void {
  const melter = weaponOf(arsenal, 'icemelter')
  const style = melter.grain
  for (const outcome of droplets.step(world.level, dt, aimables())) {
    // Puddles: brine that lands on the floor stays there and burns.
    if (outcome.kind === 'splash' && outcome.floor && melter.mods.puddle > 0) {
      puddles.add(
        outcome.contact.x / world.s,
        outcome.contact.z / world.s,
        melter.mods.puddle,
        melter.mods.pickle,
      )
    }
    if (outcome.kind === 'hit') {
      const enemy = outcome.target
      if (isDrum(enemy)) {
        const split = burst(burstWorld(), enemy)
        if (split) showBursts([split])
        tracers.emitImpact(outcome.x, outcome.y, outcome.z, 0, 0, rng, style, 2)
        continue
      }
      const wasAlive = isAlive(enemy.mind)
      brineEnemy(
        enemy,
        outcome.damage * armourScale(enemy, player.x, player.z),
        player.x,
        player.z,
        melter.mods.pickle,
      )
      if (wasAlive && !isAlive(enemy.mind)) playShrivel(rng(), heard(enemy))
    }
    tracers.emitImpact(outcome.x, outcome.y, outcome.z, 0, 0, rng, style, 2)
  }
}

/**
 * Fire every pellet, then apply each creature's total as ONE hit.
 *
 * Per-pellet application made a shotgun blast eight separate events, which was
 * wrong three ways. `gibThreshold` became unreachable: the largest single
 * instance in the game is a 12-point Salt Shaker shot at the muzzle, and no
 * threshold in the roster is anywhere near that low, so `mind.gibbed` could
 * never be true and `playGib` was dead code. It rolled the pain chance eight
 * times, making a Grinder blast a near-guaranteed stagger and feeding the loop
 * that left the roster unable to fight back. And it stacked eight squelches
 * into mud.
 *
 * A volley is one hit from the creature's point of view, so it is one call.
 *
 * `shield` is taken from the first pellet to land and not re-read, because
 * `armourScale` measures from the PLAYER's position rather than each pellet's
 * -- every pellet in a volley therefore hits the same plating from the same
 * side, and averaging them would only reintroduce rounding.
 */
function resolveVolley(
  weapon: WeaponDef,
  angles: number[],
  packed = false,
  round: number[] = [],
): void {
  const totals = new Map<Enemy, { damage: number; shield: number }>()
  const addHit = (hit: GrainHit) => {
    const seen = totals.get(hit.target)
    if (seen) seen.damage += hit.damage
    else totals.set(hit.target, { damage: hit.damage, shield: hit.shield })
  }
  for (const angle of angles) shootPellet(angle, packed).forEach(addHit)
  for (const heading of round) throwArm(weapon, heading).forEach(addHit)

  for (const [enemy, total] of totals) {
    const wasAlive = isAlive(enemy.mind)
    if (enemy.mind.brine > 0 && enemy.mind.pickle > 0) perkFired(arsenal, 'pickled')
    hitEnemy(enemy, total.damage, weapon.knockback, player.x, player.z, rng, {
      slam: weapon.mods.slam,
    })

    if (wasAlive && enemy.mind.justDied) {
      if (chainFor(weapon, arsenal, enemy)) playReadyClick()
      const by = weapon.id === 'sprinkler' ? 'sprinkler' : 'gun'
      kills.note(enemy, { by, x: player.x, z: player.z })
      // Sounded with the death, but the draw stays: see `bite`.
      if (!enemy.mind.gibbed) rng()
    } else if (total.shield < 1) {
      // A ricochet, not a squelch. A creature soaking nine tenths of every
      // shot while still sounding wet reads as a broken weapon rather than as
      // armour, and the player never works out to go round it.
      playRicochet(heard(enemy))
    } else {
      playSquelch(rng() * 0.5, false, heard(enemy))
    }
  }
}

/** One arm of a lawn sprinkler: at whoever is in its sweep, or down on the floor. */
function throwArm(def: WeaponDef, heading: number): GrainHit[] {
  const { level, s, space } = world
  const yaw = player.yaw + heading
  const hit = armHit(level, player.x, player.z, yaw, creatures())
  const wall = raycast(level, player.x, player.z, -Math.sin(yaw), -Math.cos(yaw), ARM_FALL)
  const far = wall ? wall.distance - 0.1 : ARM_FALL
  const toX = hit ? hit.target.x : player.x - Math.sin(yaw) * far
  const toZ = hit ? hit.target.z : player.z - Math.cos(yaw) * far
  const toY = hit ? space.eyeY(hit.target.def.height * 0.6) : 0.05
  const fromY = space.eyeY(EYE_HEIGHT + player.eyeOffset) - 0.5
  tracers.emitShot(
    player.x * s - Math.sin(yaw) * 0.6,
    fromY,
    player.z * s - Math.cos(yaw) * 0.6,
    toX * s,
    toY,
    toZ * s,
    def.grain,
    rng,
  )
  if (hit) {
    tracers.emitImpact(toX * s, toY, toZ * s, 0, 0, rng, def.grain, 4)
    return [grainHit(def, arsenal, hit.target, hit.distance, player.x, player.z)]
  }
  if (def.mods.line > 0) saltLines.add(toX, toZ, def.mods.line)
  return []
}

if (import.meta.env.DEV && playtest) {
  exposePlaytest(
    () => ({
      level: world.level,
      player,
      health,
      enemies: world.live.map((l) => l.enemy),
      seed: playtest.seed,
      seconds: session.elapsed,
      weapon: arsenal.current,
      engaged: input.isEngaged,
      paused: started && !input.isEngaged && !health.dead && !won,
      musicLevel: musicLevelNow(),
      sensitivity: input.sensitivity,
      rooms: world.rooms,
      drums: world.drums.items,
      puddles: puddles.items.length,
      choice,
      perks: [...arsenal.perks],
    }),
    {
      hold: (on) => {
        stillForPicture = on
      },
      redraw: () => {
        for (const entry of world.live)
          poseEnemy(entry.view, entry.enemy, world.s, world.level.wallHeight)
      },
    },
    (source, kit) => {
      Object.assign(health, createHealth())
      Object.assign(arsenal, createArsenal())
      introduced.clear()
      loadLevel(source)
      for (const id of kit.weapons) grantWeapon(arsenal, id)
      for (const id of kit.perks) arsenal.perks.add(id)
      Object.assign(arsenal, {
        current: kit.hold,
        lastGun: kit.hold,
        pending: null,
        phase: 'ready',
        timer: 0,
      })
      notice = NO_NOTICE
    },
    (ids) => {
      choice = createChoice(ids)
      input.consumeLook()
    },
  )
}

// The loop below stops in a hidden tab, so it cannot be what silences a held
// engine there.
document.addEventListener('visibilitychange', () => {
  if (document.hidden) setSawMotor(null)
})
document.addEventListener('pointerlockchange', () => {
  if (!document.pointerLockElement) setSawMotor(null)
  // The loop stops in a hidden tab while the music plays on, so the duck
  // cannot wait for it.
  duckMusic(started && !document.pointerLockElement && !health.dead && !won)
})
window.addEventListener('message', (event) => {
  const hidden = hiddenByHost(event, window.parent)
  if (hidden === null) return
  hushMusic(hidden)
  hushEffects(hidden)
})

new Loop({
  update(dt) {
    if (import.meta.env.DEV && stillForPicture) return
    if (pendingLoad) {
      screen.showGate('loading', dt)
      if (loadDrawn) {
        const build = pendingLoad
        pendingLoad = null
        build()
      }
      return
    }
    // Death stays up over a released mouse: it is what the next click answers.
    const gate = gateNow()
    screen.showGate(
      gate,
      dt,
      gate === 'death' || gate === 'win' ? runSummary() : null,
      settings.developer,
      gate === 'title' || gate === 'pause' ? menuView() : null,
    )
    duckMusic(gate === 'pause')
    if (gate !== null && !input.isEngaged) freeMouse(gate)
    viewmodel.showInPlay(gate === null && !tally && !choice && !devMenu)
    // Read on every tick, so a press made where the menu cannot open is not kept.
    const menuKey = input.consumeMenu() && settings.developer
    if (!input.isEngaged) return setSawMotor(null)

    // One tick behind whatever changed it, so no other path has to remember to.
    cueMusic()

    if (health.dead || tally || choice || devMenu) setSawMotor(null)
    // Counts only while a death or win screen is up.
    if (!health.dead && !won) endWait.seconds = 0

    if (health.dead) {
      session.phase = 'dead'
      bestLevel = Math.max(bestLevel, levelIndex(world.level.id) + 1)
      setThreat(false)
      Object.assign(feel, createFeel())
      clearHurt(hurt)
      // A fresh click restarts, no sooner than READ_TIME after the screen came
      // up. The flag is dropped on every tick it is seen, so a button held
      // from the killing blow, or a click inside the wait, starts nothing.
      const press = input.isDown('fire')
      input.releaseFire()
      if (tickEndWait(endWait, dt, press)) {
        newRun()
        return
      }
      tickHealth(health, dt)
      screen.update(health, arsenal, 'neutral', undefined, undefined, clutchCount(), countLabel())
      return
    }

    if (won) {
      setThreat(false)
      bestLevel = Math.max(bestLevel, levelIndex(world.level.id) + 1)
      // The same wait for a fresh click as the death screen.
      const press = input.isDown('fire')
      input.releaseFire()
      if (tickEndWait(endWait, dt, press)) {
        newRun()
        return
      }
      screen.update(health, arsenal, 'neutral', undefined, undefined, clutchCount(), countLabel())
      return
    }

    if (choice) {
      stepChoice(choice, dt, input.isDown('fire'))
      for (const slot of input.consumeSlots()) {
        const id = choice && readable(choice) ? idForKey(choice, slot) : null
        if (id) takePerk(id)
      }
      if (choice) {
        const wheel = input.consumeWheel()
        if (wheel !== 0) moveLight(choice, wheel > 0 ? 1 : -1)
        const { across } = input.consumeSteps()
        if (across !== 0) moveLight(choice, across)
        steer(choice, input.consumeLook().yaw)
        // Read on every tick, so an Enter inside the reading beat is not kept.
        const entered = input.consumeConfirm() && readable(choice)
        if (entered || (choice.armed && input.isDown('fire'))) {
          input.releaseFire()
          takePerk(litId(choice))
        }
      }
      screen.showPerks(choice, arsenal.perks)
      screen.update(health, arsenal, 'neutral', undefined, undefined, clutchCount(), countLabel())
      return
    }
    screen.showPerks(null)

    if (tally) {
      const step = stepTally(tally, dt)
      if (step.ticked) playTallyTick()

      // The same two-stage press the death screen uses, for the same reason:
      // the fire button is still down from the last thing you shot. The first
      // press skips the count-up, the second replays -- with a beat in between
      // so a held button cannot do both.
      if (input.isDown('fire')) {
        input.releaseFire()
        const press = pressTally(tally)
        if (press === 'snap') snapTally(tally)
        else if (press === 'restart') {
          // Straight out. Both branches null `tally`, and TypeScript does not
          // un-narrow a module-level `let` across a call -- so everything
          // below here still believes it holds a tally and would hand null to
          // the intermission, which sets itself visible before it reads it.
          //
          // `after` was decided at the exit, not here, so the caption the
          // player just read and the thing this does cannot disagree.
          if (after?.kind === 'advance') advance(after.next)
          else newRun()
          return
        }
      }

      screen.showTally(world.level.name, tally, outroFor(after), faceBucket(health))
      screen.update(health, arsenal, 'neutral', undefined, undefined, clutchCount(), countLabel())
      // Doors keep moving so a leaf caught mid-rise is not frozen behind the
      // tally, and the enemies are deliberately left where they stood.
      tickDoors(world.doors, world.level, dt)
      world.doorViews.sync(world.doors, world.level)
      return
    }

    if (menuKey) setDevMenu(devMenu ? null : createDevMenu())
    if (devMenu) {
      const wheel = input.consumeWheel()
      if (wheel !== 0) moveRow(devMenu, wheel)
      const { across, down } = input.consumeSteps()
      if (across !== 0) moveColumn(devMenu, across)
      if (down !== 0) moveRow(devMenu, down)
      const look = input.consumeLook()
      steerMenu(devMenu, look.yaw, look.pitch)
      input.consumeSlots()
      if (input.consumeConfirm() || input.isDown('fire')) {
        input.releaseFire()
        takeDevRow(litRow(devMenu))
      }
      screen.showDeveloper(devMenu, arsenal, health.god, levelIndex(world.level.id))
      return
    }

    tickRun(session, dt)

    const before = { x: player.x, z: player.z }
    // Live slugs only -- corpses are scenery you walk over.
    const blockers: Disc[] = targetable(world.live.map((l) => l.enemy)).map((e) => ({
      x: e.x,
      z: e.z,
      radius: e.def.radius,
    }))
    input.applyTurn(dt)
    updatePlayer(player, world.level, input, dt, blockers)
    const moving = Math.hypot(player.x - before.x, player.z - before.z) > 1e-5

    // Collected where the player ACTUALLY ended up, after walls and slugs have
    // had their say -- testing the position they asked for would let you grab
    // an item through a door you were standing against.
    for (const item of pickupsTouching(world.pickups, player.x, player.z, PLAYER_RADIUS)) {
      const result = collect(item.def, { health, arsenal })
      if (!result.taken) continue
      item.taken = true
      if (countsItem(world.rooms, item)) session.items++
      if (result.message) say(result.message, 'pickup')
      playPickup()
      if (result.perk) putChoice()
    }

    // Use, before the exit check: a door opened on the tick you step onto the
    // exit should still open.
    if (input.consumeMute()) {
      say(toggleMusic() ? 'MUSIC ON' : 'MUSIC OFF', 'pickup')
    }

    const notches = input.consumeVolume()
    if (notches !== 0) {
      // One notch per frame at most, so a held key slides at a readable rate
      // rather than crossing the whole range in three frames of key repeat.
      const next = stepVolume(musicVolume(), notches > 0 ? 1 : -1)
      setMusicVolume(next)
      settings.musicVolume = next
      saveSettings(store, settings)
      say(`MUSIC ${volumePercent(next)}%`, 'pickup')
    }

    // Read before the use key can open a lid, so the press that lifts it is neither a tap nor a hold.
    workCrate(dt)

    if (input.consumeUse()) {
      // The exit wins, and standing on it is the whole test -- no aiming. It
      // is checked with the same `atExit` the prompt uses, in the same order,
      // so the line under the crosshair cannot offer something use will not
      // do. Anywhere else, use belongs to the doors.
      if (atExit(world.level, player.x, player.z)) {
        completeLevel()
        return
      }

      // Then a crate: one in reach and in view is what E is for, so no door behind it opens.
      const rooms = world.rooms
      const ready = rooms ? crateAhead(rooms, player, (r) => crateReady(rooms, r)) : -1
      const holding = rooms ? crateAhead(rooms, player, (r) => crateHolds(rooms, r)) : -1
      if (rooms && ready >= 0) handleRooms([openCrate(rooms, ready, roomsContext())!])
      const target =
        ready >= 0 || holding >= 0 ? null : useTarget(world.level, player.x, player.z, player.yaw)
      const room = target && rooms ? roomDoor(rooms, target, player) : null
      const wall = target && rooms ? secretWall(rooms, target) : null
      const result =
        target && room !== 'step'
          ? wall === 'wait'
            ? { outcome: 'gated' as const }
            : tryOpen(world.doors, target.x, target.z)
          : { outcome: 'none' as const }

      if (result.outcome === 'opened' && wall) {
        session.secrets++
        say('SECRET FOUND', 'secret')
        playSecret()
        playDoor()
        reveal.burst(world.level, target!, player, tracers, rng)
      } else if (result.outcome === 'opened') {
        if (room === 'enter') handleRooms(enterRoom(world.rooms!, roomsContext(), target!))
        playDoor()
      } else if (result.outcome === 'gated') {
        // The line under the crosshair already says it for a door; only a
        // hidden wall, which has no hint, needs the notice.
        if (wall === 'wait') say('CLEAR THE ROOM', 'locked')
        playLocked()
      } else if (result.outcome === 'sealed') {
        // No notice: the line under the crosshair is already saying why.
        playLocked()
      }
    }

    tickDoors(world.doors, world.level, dt)

    for (const slot of input.consumeSlots()) selectSlot(arsenal, slot)
    if (input.consumeMelee()) toggleMelee(arsenal)
    const wheel = input.consumeWheel()
    if (wheel !== 0) cycleWeapon(arsenal, wheel > 0 ? 1 : -1)

    if (input.isDown('fire')) {
      const pull = pullCord(arsenal, world.level, player, creatures())
      if (pull) {
        player.push = pull
        playCord()
        shakeFeel(feel, 0.5)
      }
      const result = fire(arsenal, rng)
      if (result.fired) {
        if (world.rooms) handleRooms(shotFired(world.rooms, roomsContext()))
        // Before the shot lands, so what it hits and what only hears it are
        // told the same place.
        makeNoise(
          world.live.map((l) => l.enemy),
          world.level,
          player.x,
          player.z,
          result.def!.noise,
        )
        if (result.def!.melee) bite(result.def!)
        else if (result.def!.lob) lob(result.def!)
        else if (result.def!.droplet) spray(result.def!, result.angles!)
        else resolveVolley(result.def!, result.angles!, result.packed, result.round)
        viewmodel.onFire(result.def!)
        shotLight.fired(result.def!, stillQuery.matches)
        kickFeel(feel, result.def!, stillQuery.matches)
        snarlTimer = 0.35
        if (result.packed) {
          playSlam()
          shakeFeel(feel, 0.6)
        }
        if (result.def!.id === 'grinder') playGrinderBlast(rng())
        else if (result.def!.id === 'sprinkler') playSprinklerTick(rng())
        else if (result.def!.id === 'icemelter') playBrineSpray(rng())
        else if (result.def!.id === 'saltlick') playLob()
        // The saw's sound is its motor, which `runMotor` holds.
        else if (!result.def!.melee) playSaltBlast(rng())
        // Semi-automatic: drop the held flag so the shot needs a fresh click.
        if (!result.def!.automatic) input.releaseFire()
      } else if (result.reason === 'no-ammo') {
        playDryFire()
        offerHint(hints, 'dry')
        input.releaseFire()
      }
    }

    runMotor(dt)

    // Before the creature pass, like the shots above, so that a droplet's
    // kill is still marked when its death is read.
    landDroplets(dt)
    landLicks(dt)
    if (puddles.step(world.level, dt, creatures()).length > 0) perkFired(arsenal, 'puddles')
    if (spreadFire(weaponOf(arsenal, 'saltsaw').mods.chilli, creatures()).length > 0)
      perkFired(arsenal, 'chilli')

    const events = updateCreatures(
      {
        level: world.level,
        enemies: world.live.map((l) => l.enemy),
        player,
        playerRadius: PLAYER_RADIUS,
        health,
        globs,
        rng,
        ambush: world.ambushes,
        hatching: world.rooms ? hatchesHere(world.rooms) : undefined,
      },
      dt,
    )
    // One of each kind of call per tick: a room spotting you at once is a
    // chord, not six copies of one sound stacked on each other.
    const turned = saltLines.step(world.level, dt, creatures())
    for (const enemy of turned) {
      perkFired(arsenal, 'saltline')
      if (++sizzleTick % 3 === 0) tracers.emitSizzle(enemy.x * world.s, 0.3, enemy.z * world.s, rng)
    }
    // The nearest creature of a kind is the one heard.
    const calls = new Map<string, Enemy>()
    const tells = new Map<Tell, Enemy>()
    for (const event of events) {
      if (event.kind === 'hurt') {
        showHit({ amount: event.amount, x: event.x, z: event.z }, event.died, event.by)
      } else if (event.kind === 'shrivel') {
        playShrivel(rng(), heard(event.enemy))
      } else if (event.kind === 'perish') {
        // A burn or a wall finished it. Its sound comes with its death; the
        // draw stays so a seeded run rolls what it always did.
        if (!event.enemy.def.deathBurst) rng()
      } else if (event.kind === 'slam') {
        perkFired(arsenal, 'wallslam')
        playSlam()
        shakeFeel(feel, 0.35)
        tracers.emitImpact(
          event.enemy.x * world.s,
          world.space.eyeY(event.enemy.def.height * 0.5),
          event.enemy.z * world.s,
          0,
          0,
          rng,
          weaponOf(arsenal, 'grinder').grain,
          18,
        )
        if (
          !isAlive(event.enemy.mind) &&
          chainFor(weaponOf(arsenal, 'grinder'), arsenal, event.enemy)
        )
          playReadyClick()
      } else if (event.kind === 'alert') {
        playAlert(rng(), heard(event.enemy))
      } else if (event.kind === 'call') {
        calls.set(event.enemy.def.id, closer(calls.get(event.enemy.def.id), event.enemy))
      } else if (event.kind === 'tell') {
        tells.set(event.tell, closer(tells.get(event.tell), event.enemy))
      } else if (event.kind === 'spit') {
        playSpit(rng(), heard(event.enemy))
      } else if (event.kind === 'spawn') {
        addCreature(world, view.scene, event.enemy)
      } else {
        // Spreading rot: what dies brined brines whatever stands near it.
        const rot = weaponOf(arsenal, 'icemelter').mods.rot
        const entry = world.live.find((l) => l.enemy === event.enemy)
        if (entry) {
          const kill = kills.take(event.enemy, player)
          deaths.begin(entry.view, event.enemy, kill, player, world.level)
          deathSounds.cry(event.enemy.def.id, event.enemy.mind.brine > 0, event.enemy)
        }
        if (event.burst) showBursts(burstDrums(burstWorld(), world.drums, event.burst))
        if (spreadRot(rot, event.enemy, creatures()).length > 0) perkFired(arsenal, 'rot')
        if (countsAsKill(event.enemy)) session.kills++
        else if (event.enemy.def.rooted) session.nests++
        if (event.enemy.def.deathBurst && !shrivelled(event.enemy.mind)) {
          tracers.emitImpact(
            event.enemy.x * world.s,
            world.space.eyeY(event.enemy.def.height * 0.5),
            event.enemy.z * world.s,
            0,
            0,
            rng,
          )
        }
      }
    }
    for (const [type, enemy] of calls) playCall(type, heard(enemy))
    for (const [tell, enemy] of tells) playTell(tell, heard(enemy))

    if (world.rooms) handleRooms(tickRooms(world.rooms, roomsContext(), dt))
    const roster = world.live.map((l) => l.enemy)
    if (
      !sealHolds(world.level, roster, world.ambushes) &&
      (!world.rooms || exitCleared(world.rooms)) &&
      unseal(world.doors)
    ) {
      say('THE WAY OUT IS OPEN', 'good')
      playDoor()
      playSecret()
    }

    // A wisp every fourth tick off anything still brined, corpses excepted.
    for (const { enemy } of world.live) {
      if (
        (enemy.mind.brine <= 0 && enemy.mind.burn <= 0) ||
        !isAlive(enemy.mind) ||
        ++sizzleTick % 4 !== 0
      )
        continue
      const spread = enemy.def.radius * world.s
      tracers.emitSizzle(
        enemy.x * world.s + (rng() - 0.5) * spread * 1.6,
        enemy.def.height * world.level.wallHeight * (0.5 + rng() * 0.5),
        enemy.z * world.s + (rng() - 0.5) * spread * 1.6,
        rng,
      )
    }

    setThreat(
      threatNear(
        world.live.map((l) => l.enemy),
        player.x,
        player.z,
      ),
    )

    if (turnSpit(arsenal, player, globs, creatures(), world.level.wallHeight) > 0) playRicochet()
    for (const enemy of landReturned(globs, creatures(), rng)) {
      playSplat()
      tracers.emitImpact(
        enemy.x * world.s,
        world.space.eyeY(enemy.def.height * 0.5),
        enemy.z * world.s,
        0,
        0,
        rng,
      )
    }
    for (const outcome of globs.step(
      world.level,
      dt,
      player.x,
      player.z,
      PLAYER_RADIUS,
      world.level.wallHeight,
      world.space.floorY,
      // A little above the eye, so a glob aimed at your face connects rather
      // than clipping past the top of the hitbox.
      world.space.eyeY(EYE_HEIGHT + player.eyeOffset) + 0.25,
    )) {
      const worldX = outcome.kind === 'none' ? 0 : outcome.x * world.s
      const worldZ = outcome.kind === 'none' ? 0 : outcome.z * world.s
      if (outcome.kind === 'hit') {
        // It came in along its own line, so it is from where that line began.
        hitPlayer(
          outcome.damage,
          { x: player.x - outcome.vx, z: player.z - outcome.vz },
          globOf(outcome.by),
        )
        tracers.emitImpact(worldX, outcome.worldY, worldZ, 0, 0, rng)
      } else if (outcome.kind === 'wall' || outcome.kind === 'expired') {
        tracers.emitImpact(worldX, outcome.worldY, worldZ, 0, 0, rng)
        playSplat(heard({ x: outcome.x, z: outcome.z }))
      }
    }

    const cooling = arsenal.cooldown > 0
    const packedBefore = packedReady(arsenal)
    tickArsenal(arsenal, dt)
    if (!packedBefore && packedReady(arsenal) && arsenal.current === 'saltshaker') playReadyClick()
    showPerks(dt)
    const held = definition(arsenal)
    if (cooling && arsenal.cooldown === 0 && held.crank && hasAmmoFor(arsenal, held)) {
      playReadyClick()
    }
    if (lastPhase === 'lowering' && arsenal.phase === 'raising') playSwitch()
    lastPhase = arsenal.phase

    world.slime.step(dt, creatures())
    for (const entry of world.live)
      poseEnemy(entry.view, entry.enemy, world.s, world.level.wallHeight)
    deaths.still = stillQuery.matches
    deaths.update(dt)
    deathSounds.flush(dt, player)

    // One clock for every item, so a room full of them pulses together rather
    // than each bobbing on its own phase.
    itemClock += dt
    for (let i = 0; i < world.pickups.length; i++) {
      const pickup = world.pickups[i]
      posePickup(world.pickupViews[i], pickup, world.s, world.level.wallHeight, itemClock)
    }
    world.doorViews.sync(world.doors, world.level)
    if (world.rooms) {
      world.drainViews.sync(world.rooms, world.rooms.clock)
      world.chestViews.sync(world.rooms, itemClock)
    }
    world.exitViews.update(dt, world.doors)

    // After the doors, so a door opened this frame charts what it opened onto
    // rather than waiting for the player to take another step.
    world.charted += revealFrom(world.level, world.explored, player.x, player.z)
    screen.updateMinimap(
      world.level,
      world.explored,
      player.x,
      player.z,
      player.yaw,
      world.charted,
      targetable(world.live.map((l) => l.enemy)).filter((e) => e.def.rooted),
      clearedOnMap(),
    )

    tickHealth(health, dt)
    snarlTimer = Math.max(0, snarlTimer - dt)
    noticeTimer = Math.max(0, noticeTimer - dt)
    if (noticeTimer === 0) notice = NO_NOTICE
    tickHints(hints, dt)
    if (sawWouldReach(world.level, player, creatures(), arsenal)) offerHint(hints, 'saw')
    const prompt = promptNow()
    const lines = crateLines()
    screen.showCrate(lines.take, lines.trade)
    screen.showRun(player.sprint, lines.take.text !== '' || lines.trade.text !== '')
    screen.update(
      health,
      arsenal,
      expressionNow(),
      notice.text ? notice : lines.name,
      prompt.text ? prompt : hintNow(hints),
      clutchCount(),
      countLabel(),
    )
    previousYaw = player.yaw
    viewmodel.update(arsenal, dt, player.bobPhase, moving, strideShown())
    tickFeel(feel, dt)
    tickHurt(hurt, dt)
    tracers.eye.copy(view.camera.position)
    tracers.still = stillQuery.matches
    globRenderer.eye.copy(view.camera.position)
    shotLight.update(dt, view.camera, globs.items, world.s)
    tracers.update(dt)
    reveal.update(dt)
    globRenderer.sync(globs, world.s)
    dropletRenderer.sync(droplets)
    puddleViews.sync(puddles, world.s)
    saltLineViews.sync(saltLines, world.s)
    blockRenderer.update(blocks, dt)
  },

  render() {
    // Shots and globs read the walk's rise; the camera alone adds a sprint's.
    const stride = strideShown()
    const eyeY = world.space.eyeY(
      EYE_HEIGHT + player.eyeOffset + sprintLift(player.bobPhase, stride),
    )
    view.camera.position.set(player.x * world.s, eyeY, player.z * world.s)
    // Every frame rather than every tick, so a fade put away behind the death
    // screen or the tally is not left drawn on the frozen picture.
    view.setHurt(hurt.fades, player.yaw)
    const { climb, kick, offset: shake } = viewFeel(feel, settings.screenShake)
    view.camera.rotation.set(
      player.pitch + climb + kick.pitch,
      player.yaw,
      kick.roll + sprintRoll(player.bobPhase, stride),
      'YXZ',
    )
    // A view offset rather than a moved camera, so the shake is whole pixels
    // of the low-resolution picture and the HUD stays put.
    if (shake.x === 0 && shake.y === 0) view.camera.clearViewOffset()
    else {
      view.camera.setViewOffset(RT_WIDTH, RT_HEIGHT, shake.x, shake.y, RT_WIDTH, RT_HEIGHT)
    }
    lantern.position.copy(view.camera.position)
    world.slime.sync(view.renderer)
    // The texture was built from a Uint8Array, so that is what it holds.
    const baked = world.light.image as { data: Uint8Array; width: number }
    viewmodel.lightFrom(lampLightAt(baked.data, baked.width, player.x, player.z))
    view.render(viewmodel, screen)
    if (pendingLoad) loadDrawn = true
    // In the same task as the draw, which is what a screenshot needs.
    developerKeys()
  },
}).start()

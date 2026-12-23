import type { EnemyDef, EnemyState } from './types.ts'

/**
 * The shared enemy state machine.
 *
 * Pure: it takes what the enemy can perceive and returns the next state plus
 * what it wants to do. No three.js, no level, no audio. Every enemy type runs
 * this same machine with different numbers, so a transition bug is one bug
 * rather than seven, and the awkward cases -- dying mid-windup, taking a hit
 * during a stagger, losing sight mid-chase -- are unit tests instead of
 * something you hope to notice while playing.
 *
 *   idle -> alert -> chase <-> attack
 *   idle -> investigate (heard a shot nearby) -> search -> return -> idle
 *   idle -> watch (heard a shot far off) -> return -> idle
 *   chase (lost the player out of its area) -> return
 *   chase (lost the player, reached where it last saw them) -> search
 *   investigate, watch, search, return -> alert on sight
 *   chase -> paw -> charge -> chase or daze   (a Brute)
 *   any live state -> tuck -> chase           (a Shellback)
 *   any live state -> pain -> chase
 *   any live state -> dying -> dead
 *
 * A creature knows where the player is only while `contact` is set, or when it
 * is told: by a shot it hears or feels, or by another creature's call. Where it
 * walks to is the caller's business, which owns positions.
 */

/** How long it looks around where the trail ran out. */
export const SEARCH_SECONDS = 6
/** How far a search looks to either side of the way it arrived, radians. */
export const SEARCH_SWEEP = 1.2
/** Half the wedge behind it that a whole search never sees, radians. */
export const SEARCH_BLIND = 0.6
/**
 * The widest it watches while searching. A Grub's own cone swung through the
 * sweep would cover all the way round, so hiding behind it would never work.
 */
const SEARCH_CONE = Math.PI - SEARCH_SWEEP - SEARCH_BLIND
/** The least time between one creature's calls. */
export const CALL_SECONDS = 3
/** A creature that has been fooled once watches wider and reacts sooner. */
export const GUARD_CONE = 1.5
export const GUARD_REACTION = 0.5
/** How long a distant shot keeps it watching. */
export const WATCH_SECONDS = 10
/** How long it waits for a player who has left its area before going home. */
export const GIVE_UP_SECONDS = 3

/** Multiples of its sight cone, sight range and reaction time. */
export interface Senses {
  cone: number
  range: number
  reaction: number
}

const ALERT: Senses = { cone: 1, range: 1, reaction: 1 }
const ON_GUARD: Senses = { cone: GUARD_CONE, range: 1, reaction: GUARD_REACTION }
/** Standing at its post with no reason to look, so it can be crept up on. */
export const AT_POST: Senses = { cone: 0.6, range: 0.7, reaction: 2 }
/**
 * Turned toward a distant shot: a guard's cone, but no farther sight than from
 * its post, or a shot would let it spot a player it could not have before.
 */
export const WATCHING: Senses = { cone: GUARD_CONE, range: AT_POST.range, reaction: 1 }

/** Asleep, it has its cone at the post and its own short range. */
const asleepSenses = (def: EnemyDef): Senses => ({
  ...AT_POST,
  range: def.routine?.kind === 'sleep' ? def.routine.within / def.sightRange : AT_POST.range,
})

export function sensesOf(mind: EnemyMind, def?: EnemyDef): Senses {
  if (mind.asleep && def) return asleepSenses(def)
  if (mind.guard) return ON_GUARD
  if (mind.state === 'watch') return WATCHING
  return mind.state === 'idle' || mind.state === 'return' ? AT_POST : ALERT
}

export interface EnemyMind {
  state: EnemyState
  hp: number
  /** Seconds left in whatever timed state it is in. */
  timer: number
  /** Seconds it has gone after a player who left its area, without seeing them. */
  lost: number
  /** Seconds until it may attack again. */
  attackCooldown: number
  /** It knows where the player is on this tick. */
  contact: boolean
  /**
   * Set once it gives up, after a search or on a player who left its area, for
   * the rest of the level.
   */
  guard: boolean
  /**
   * It stands in a room that is locked, and so has nowhere to go home to: a
   * search that comes to nothing begins again where the player was last known
   * instead of walking back to a post and standing guard. Set each tick by the
   * rooms, and clear everywhere else.
   */
  penned: boolean
  /** Its room has not been opened, so its routine has not begun. Set each tick by the rooms. */
  unopened: boolean
  /** Not yet stirred from its sleep: a far shot or a call passes it by. */
  asleep: boolean
  /**
   * Set the first time it knows where the player is -- by sight, a hit or a
   * call -- and never cleared. The boss theme starts on it and must not drop
   * out while she searches for a player she has lost. Hearing a shot is not
   * noticing: that says where the shot was, not where the player is.
   */
  noticed: boolean
  /** Seconds until it may call again. */
  callCooldown: number
  /** True on the tick it calls. */
  didCall: boolean
  /** True while an attack's windup has completed this tick. */
  didStrike: boolean
  /** True on the tick it entered dying. */
  justDied: boolean
  /** True if that death was a gib. */
  gibbed: boolean
  /** Seconds of brine left on it. A corpse keeps what it died with. */
  brine: number
  /** Seconds it has left to burn, from the saw's Chilli oil. Unlike brine it neither slows nor stops a burst. */
  burn: number
  /** Share more it takes from a hit while brined, from the Ice Melter's Pickled. */
  pickle: number
  /** It has caught fire from another once, which is as often as it can. */
  scorched: boolean
  /** Gone behind cover on purpose, so coming back out is not spotting anyone. */
  ducking: boolean
  /** How long ago, in seconds, each recent hit on the plating landed. */
  plated: number[]
  /** Hit enough to shut while committed to a bite, which lands first. */
  shutting: boolean
  /** Seconds after opening in which hits on the plating do not count. */
  shellRest: number
}

/**
 * What the Ice Melter leaves behind: a refreshing, non-stacking soak that
 * damages through plating, never staggers, and slows.
 */
export const BRINE = {
  seconds: 3,
  /** Damage a second. */
  dps: 12,
  /** Fraction of its speed a brined creature keeps. */
  speed: 0.6,
}

export interface Perception {
  /** Straight-line distance to the player, grid units. */
  distance: number
  /** Clear line of sight, ignoring the sight cone. */
  hasLineOfSight: boolean
  /** Absolute angle between its facing and the player, radians. */
  angleToPlayer: number
  /** It has reached where it was walking, or can get no nearer. */
  arrived?: boolean
  /** A charge has the range and the room to be sidestepped. */
  canCharge?: boolean
  /** Where it last knew the player to be is outside its area. */
  beyond?: boolean
}

export function createMind(def: EnemyDef): EnemyMind {
  return {
    state: 'idle',
    hp: def.hp,
    timer: 0,
    lost: 0,
    attackCooldown: 0,
    contact: false,
    guard: false,
    penned: false,
    unopened: false,
    asleep: false,
    noticed: false,
    callCooldown: 0,
    didCall: false,
    didStrike: false,
    justDied: false,
    gibbed: false,
    brine: 0,
    burn: 0,
    pickle: 0,
    scorched: false,
    ducking: false,
    plated: [],
    shutting: false,
    shellRest: 0,
  }
}

export const isAlive = (mind: EnemyMind) => mind.state !== 'dying' && mind.state !== 'dead'

/** Died brined: no burst and no gib. */
export const shrivelled = (mind: EnemyMind) => !isAlive(mind) && mind.brine > 0

function die(mind: EnemyMind, def: EnemyDef, amount: number): void {
  mind.state = 'dying'
  mind.timer = def.dyingTime
  mind.justDied = true
  mind.gibbed = mind.brine <= 0 && amount >= def.gibThreshold
}

/** Can it currently see the player: line of sight, in range, within its cone. */
export function canSee(def: EnemyDef, perception: Perception, senses = ALERT): boolean {
  return (
    perception.distance <= def.sightRange * senses.range &&
    perception.angleToPlayer <= def.sightCone * senses.cone &&
    perception.hasLineOfSight
  )
}

/** Not fighting, and not on the way to one. */
export const isUnaware = (mind: EnemyMind) =>
  mind.state === 'idle' ||
  mind.state === 'investigate' ||
  mind.state === 'watch' ||
  mind.state === 'search' ||
  mind.state === 'return'

/**
 * A shot was heard. A near one sends it to look; a far one only turns it to
 * watch, unless it is already following something up. True if where the shot
 * came from is now where it should look.
 */
export function hear(mind: EnemyMind, near: boolean): boolean {
  if (!isUnaware(mind)) return true
  if (mind.asleep && !near) return false
  mind.asleep = false
  if (near) mind.state = 'investigate'
  else if (mind.state === 'investigate' || mind.state === 'search') return false
  else {
    mind.state = 'watch'
    mind.timer = WATCH_SECONDS
  }
  return true
}

/** Hit, or woken by a roar or an arrival: hunt, with no reaction beat. */
export function rouse(mind: EnemyMind): void {
  mind.asleep = false
  mind.noticed = true
  mind.lost = 0
  if (isUnaware(mind) || mind.state === 'alert') mind.state = 'chase'
}

/** Told where the player is by another's call: it takes its reaction beat first. */
export function warn(mind: EnemyMind, base: EnemyDef): void {
  mind.noticed = true
  mind.lost = 0
  if (!isUnaware(mind)) return
  mind.timer = activeDef(mind, base).reactionTime * sensesOf(mind).reaction
  mind.state = 'alert'
}

/**
 * The numbers it is fighting by right now.
 *
 * Everything that reads a stat goes through here, so a phase change reaches
 * the whole machine at once rather than the three places somebody remembered.
 * Returns the def itself when there is no second phase, which is most of the
 * roster -- so this costs nothing for the ones that do not use it.
 */
export function activeDef(mind: EnemyMind, def: EnemyDef): EnemyDef {
  const rage = def.enrage
  if (!rage || mind.hp > def.hp * rage.below) return def
  return { ...def, ...rage.def }
}

/**
 * Has a wind-up gone far enough that the swing can no longer be taken off it?
 *
 * Rolling the pain chance is not enough on its own. A stagger overwrites
 * `timer`, which IS the wind-up clock, so the pending strike is discarded --
 * and because `attackCooldown` keeps running through the stagger, the creature
 * restarts a FULL wind-up the instant it recovers. A weapon that fires faster
 * than the wind-up completes therefore deletes attacks in a loop, and the
 * creature dies having never once hit back.
 *
 * That is not a health problem and cannot be fixed with one: over 400 seeded
 * lives a Grub landed a hit in 0% of them, and tripling every health pool in
 * the roster still left it silent in 91%. It is a race between the wind-up and
 * the trigger, so the fix belongs at the wind-up.
 *
 * This holds off the pain roll, and a Shellback's shut until its bite has
 * landed (`platingHit`). A `breakAt` volley still takes the swing, see `damage`.
 */
function committed(mind: EnemyMind, def: EnemyDef): boolean {
  if (mind.state === 'charge') return true
  const windup =
    mind.state === 'attack'
      ? def.attackWindup
      : mind.state === 'paw' && def.habit?.kind === 'bull'
        ? def.habit.paw
        : 0
  return windup > 0 && 1 - mind.timer / windup >= def.commitAt
}

/**
 * Apply damage.
 *
 * Pain is rolled, not guaranteed. Guaranteed stagger means a fast enough weapon
 * locks an enemy in place permanently -- the classic chaingun stunlock -- and
 * removes any reason to move. It is also why the roll takes an injected rng:
 * "does this weapon stunlock" is a question worth answering in a test.
 *
 * A committed swing is immune to the stagger but NOT to the damage: shoot it
 * early and you interrupt it, shoot it late and you wear the hit even if the
 * shot kills it. Dying still beats commitment -- a corpse does not swing.
 * The exception is a single volley of `breakAt` or more, which takes the swing
 * off it at any point.
 */
export function damage(mind: EnemyMind, base: EnemyDef, amount: number, rng: () => number): void {
  if (!isAlive(mind)) return

  // Read BEFORE the damage lands, so the hit that crosses the threshold is
  // still governed by the phase it was dealt into.
  const def = activeDef(mind, base)
  const attacking = mind.state === 'attack' || mind.state === 'paw' || mind.state === 'charge'
  const breaks = attacking && def.breakAt !== null && amount >= def.breakAt
  // A shut shell and a dazed Brute cannot be staggered out of it: that would
  // hand back the turn and the attack it has just given up.
  const locked = mind.state === 'tuck' || mind.state === 'daze' || committed(mind, def)

  // After `def`, so the phase a hit is dealt into decides it. A daze opens her up.
  if (def.resist !== undefined && mind.state !== 'daze') amount *= def.resist

  mind.hp -= amount

  if (mind.hp <= 0) {
    die(mind, def, amount)
    return
  }

  // A burst beside it is a hit too, and nothing else would tell it.
  if (mind.asleep) rouse(mind)

  // A breaking volley staggers without a roll: a heavy blast that only
  // sometimes stops the lunge is not something a player can plan around.
  if (breaks || (!locked && rng() < def.painChance)) {
    mind.state = 'pain'
    mind.timer = def.painTime
  }
}

/**
 * A hit on the plating. Enough of them close together and it shuts itself in,
 * dropping whatever it was doing, except a bite it is already committed to.
 */
export function platingHit(mind: EnemyMind, def: EnemyDef): void {
  if (def.habit?.kind !== 'wall' || !isAlive(mind) || mind.state === 'tuck') return
  if (mind.shutting || mind.shellRest > 0) return
  const { tuck } = def.habit
  mind.plated = [...mind.plated.filter((age) => age <= tuck.within), 0]
  if (mind.plated.length < tuck.hits) return
  mind.plated = []
  if (mind.state === 'attack' && committed(mind, def)) mind.shutting = true
  else shut(mind, tuck.seconds)
}

function shut(mind: EnemyMind, seconds: number): void {
  mind.shutting = false
  mind.state = 'tuck'
  mind.timer = seconds
}

/**
 * A droplet of brine landing: its own small damage, and the soak.
 *
 * Apart from `damage` because it must not roll pain -- at twenty droplets a
 * second the roll would pin everything in the roster.
 */
export function douse(mind: EnemyMind, base: EnemyDef, amount: number): void {
  if (!isAlive(mind)) return
  const def = activeDef(mind, base)
  // Before the damage, so a droplet that kills leaves a brined corpse.
  mind.brine = BRINE.seconds
  mind.hp -= amount
  if (mind.hp <= 0) die(mind, def, amount)
}

/** Damage a second to a burning creature: the same as brine, with none of its other effects. */
export const BURN_DPS = 12

/** Set a living creature burning for at least this long. */
export function ignite(mind: EnemyMind, seconds: number): void {
  if (isAlive(mind)) mind.burn = Math.max(mind.burn, seconds)
}

/**
 * Knock the wits out of a creature for at least this long, unless it is shut in,
 * dazed already or past stopping. Whoever calls it has to be slower than a
 * wind-up, or it is the loop `commitAt` exists to prevent.
 */
export function stun(mind: EnemyMind, base: EnemyDef, seconds: number): void {
  if (!isAlive(mind) || mind.state === 'tuck' || mind.state === 'daze' || mind.state === 'charge')
    return
  if (committed(mind, activeDef(mind, base))) return
  if (mind.asleep) rouse(mind)
  mind.timer = Math.max(mind.state === 'pain' ? mind.timer : 0, seconds)
  mind.state = 'pain'
}

/** Leave a living creature brined for at least this long, with no damage dealt now. */
export function soak(mind: EnemyMind, seconds: number, pickle = 0): void {
  if (!isAlive(mind)) return
  mind.brine = Math.max(mind.brine, seconds)
  mind.pickle = Math.max(mind.pickle, pickle)
}

/**
 * Hurt a creature without the rest of what a shot does: no stagger, no brine.
 * For harm that is not a shot, such as being thrown against a wall.
 */
export function wound(mind: EnemyMind, base: EnemyDef, amount: number): void {
  if (!isAlive(mind)) return
  mind.hp -= amount
  if (mind.hp <= 0) die(mind, activeDef(mind, base), amount)
}

export interface Intent {
  /**
   * Signed speed in grid units per second. Positive closes on the player, or on
   * where it is headed when it has no contact; negative gives ground; zero
   * holds.
   *
   * A number rather than a "should it move" flag because two of the three
   * things that make a slug feel different are speeds: a Spitter backing off
   * between shots moves at its own pace, and a Brute lunging during its
   * wind-up moves at a different one from the one it walks at. The caller
   * still owns the actual movement, because that needs the level.
   */
  velocity: number
  /** Should it turn to face where it is heading, or the player it can see. */
  turn: boolean
}

const HOLD: Intent = { velocity: 0, turn: false }
const WATCH: Intent = { velocity: 0, turn: true }

/** Back to hunting, with the cooldown a finished attack starts. */
export function endCharge(mind: EnemyMind, base: EnemyDef): void {
  mind.state = 'chase'
  mind.attackCooldown = activeDef(mind, base).attackCooldown
}

/**
 * Advance one fixed step. Returns what the enemy wants to do; the caller owns
 * actually moving it, because movement needs the level and collision.
 */
export function step(mind: EnemyMind, base: EnemyDef, perception: Perception, dt: number): Intent {
  mind.didStrike = false
  mind.justDied = false
  mind.didCall = false
  const hadContact = mind.contact
  mind.contact = false
  if (mind.plated.length > 0) mind.plated = mind.plated.map((age) => age + dt)
  mind.shellRest = Math.max(0, mind.shellRest - dt)

  if (isAlive(mind) && mind.burn > 0) {
    mind.hp -= BURN_DPS * Math.min(dt, mind.burn)
    mind.burn = Math.max(0, mind.burn - dt)
    if (mind.hp <= 0) {
      die(mind, activeDef(mind, base), 0)
      return HOLD
    }
  }

  const brined = isAlive(mind) && mind.brine > 0
  if (brined) {
    // Plating is applied at the shot, so taking this straight off `hp` is what
    // makes brine go through it.
    mind.hp -= BRINE.dps * Math.min(dt, mind.brine)
    // Killed here rather than by a shot, so `justDied` stays up until the next
    // step, where the caller reads it like any other death.
    if (mind.hp <= 0) {
      die(mind, activeDef(mind, base), 0)
      return HOLD
    }
    mind.brine = Math.max(0, mind.brine - dt)
  }

  const intent = act(mind, base, perception, dt, hadContact)
  return brined ? { ...intent, velocity: intent.velocity * BRINE.speed } : intent
}

function act(
  mind: EnemyMind,
  base: EnemyDef,
  perception: Perception,
  dt: number,
  hadContact: boolean,
): Intent {
  const def = activeDef(mind, base)

  if (mind.state === 'dead') return HOLD

  mind.attackCooldown = Math.max(0, mind.attackCooldown - dt)
  mind.callCooldown = Math.max(0, mind.callCooldown - dt)

  if (mind.state === 'dying') {
    mind.timer -= dt
    if (mind.timer <= 0) mind.state = 'dead'
    return HOLD
  }

  if (def.rooted) {
    // A flinch is all it does; whatever a shot or a call told it wears off.
    if (mind.state === 'pain') {
      mind.timer -= dt
      if (mind.timer > 0) return HOLD
    }
    mind.state = 'idle'
    return HOLD
  }

  // Noticing takes the sight cone. Keeping track of a player it is already
  // fighting takes only an unbroken line, so circling behind is not vanishing.
  const sees =
    canSee(def, perception, sensesOf(mind, def)) &&
    (mind.state !== 'search' || perception.angleToPlayer <= SEARCH_CONE)
  const tracks = perception.distance <= def.sightRange && perception.hasLineOfSight
  // A stagger does not make it lose a player it had, or recovering from every
  // hit would count as spotting them again.
  const fighting =
    mind.state === 'alert' ||
    mind.state === 'chase' ||
    mind.state === 'attack' ||
    mind.state === 'paw' ||
    mind.state === 'charge' ||
    mind.state === 'daze' ||
    mind.state === 'tuck' ||
    (mind.state === 'pain' && hadContact)
  mind.contact = sees || (fighting && tracks)
  if (mind.contact) {
    mind.noticed = true
    mind.lost = 0
  }
  // Here rather than in any one state: it calls when it spots the player, which
  // is the reaction beat for one that notices and mid-chase for one that was
  // told where to look.
  if (mind.contact && !hadContact && !mind.ducking && mind.callCooldown <= 0) {
    mind.didCall = true
    mind.callCooldown = CALL_SECONDS
  }

  if (sees && isUnaware(mind)) {
    mind.timer = def.reactionTime * sensesOf(mind, def).reaction
    mind.asleep = false
    mind.state = 'alert'
    // Turning while idle would make it track the player before noticing them,
    // which reads as the enemy cheating.
    return HOLD
  }

  switch (mind.state) {
    case 'idle':
      return HOLD

    case 'investigate':
      if (perception.arrived) {
        mind.state = 'search'
        mind.timer = SEARCH_SECONDS
        return HOLD
      }
      return { velocity: def.speed, turn: true }

    case 'watch':
      mind.timer -= dt
      if (mind.timer <= 0) {
        if (mind.penned) {
          mind.state = 'search'
          mind.timer = SEARCH_SECONDS
        } else mind.state = 'return'
      }
      return WATCH

    case 'search':
      mind.timer -= dt
      if (mind.timer <= 0) {
        if (mind.penned) {
          mind.timer = SEARCH_SECONDS
        } else {
          mind.state = 'return'
          mind.guard = true
        }
      }
      return HOLD

    case 'return':
      if (mind.penned) {
        mind.state = 'search'
        mind.timer = SEARCH_SECONDS
        return HOLD
      }
      if (perception.arrived) {
        mind.state = 'idle'
        return HOLD
      }
      return { velocity: def.speed, turn: true }

    case 'alert':
      mind.timer -= dt
      if (mind.timer <= 0) mind.state = 'chase'
      // Turns during the reaction beat, so the wind-up is visible.
      return WATCH

    case 'pain':
      mind.timer -= dt
      if (mind.timer <= 0) mind.state = 'chase'
      return HOLD

    case 'chase':
      if (!mind.contact) {
        // A trail that leaves its area ends at the edge, which is nowhere to search.
        if (perception.beyond) {
          mind.lost += dt
          if (mind.lost >= GIVE_UP_SECONDS && !mind.penned) {
            mind.state = 'return'
            mind.guard = true
            return HOLD
          }
        } else if (perception.arrived) {
          mind.state = 'search'
          mind.timer = SEARCH_SECONDS
          return HOLD
        }
        return { velocity: def.speed, turn: true }
      }
      // Attacking is tested FIRST, before giving ground. The other order lets
      // a cornered kiter back into a wall and stay there refusing to shoot,
      // which turns the most dangerous thing in the room into a free kill.
      // A brined bomb cannot light its fuse.
      if (
        perception.distance <= def.attackRange &&
        mind.attackCooldown <= 0 &&
        !(def.habit?.kind === 'bomb' && mind.brine > 0)
      ) {
        mind.state = 'attack'
        mind.timer = def.attackWindup
        return WATCH
      }
      if (def.habit?.kind === 'bull' && perception.canCharge && mind.attackCooldown <= 0) {
        mind.state = 'paw'
        mind.timer = def.habit.paw
        return HOLD
      }
      // Too close for comfort: back off between shots rather than letting the
      // player walk into its face and stay there.
      if (def.standoff > 0 && perception.distance < def.standoff) {
        return { velocity: -def.speed, turn: true }
      }
      if (perception.distance <= def.attackRange) {
        // In range and reloading: hold position rather than shuffling into
        // the player's face.
        return WATCH
      }
      return { velocity: def.speed, turn: true }

    case 'paw':
      mind.timer -= dt
      if (mind.timer <= 0 && def.habit?.kind === 'bull') {
        mind.state = 'charge'
        mind.timer = def.habit.length / def.habit.speed
      }
      return HOLD

    // Where it goes, and what ends it early, is the caller's: both need the level.
    case 'charge':
      mind.timer -= dt
      if (mind.timer <= 0 || def.habit?.kind !== 'bull') {
        endCharge(mind, def)
        return HOLD
      }
      return { velocity: def.habit.speed, turn: false }

    case 'daze':
    case 'tuck':
      mind.timer -= dt
      if (mind.timer <= 0) {
        if (mind.state === 'tuck' && def.habit?.kind === 'wall') {
          mind.shellRest = def.habit.tuck.rest
        }
        mind.state = 'chase'
      }
      return HOLD

    case 'attack':
      if (def.habit?.kind === 'bomb' && mind.brine > 0) {
        mind.state = 'chase'
        mind.attackCooldown = def.attackCooldown
        return WATCH
      }
      mind.timer -= dt
      if (mind.timer <= 0) {
        if (def.habit?.kind === 'bomb') {
          mind.hp = 0
          die(mind, def, 0)
          return HOLD
        }
        // The strike lands at the END of the windup, which is what makes the
        // telegraph mean something: step out of range during it and it misses.
        mind.didStrike = perception.distance <= def.attackRange && perception.hasLineOfSight
        mind.attackCooldown = def.attackCooldown
        mind.state = 'chase'
        if (mind.shutting && def.habit?.kind === 'wall') shut(mind, def.habit.tuck.seconds)
        return WATCH
      }
      // A charger closes during its own telegraph, so the wind-up is a lunge
      // you step out of rather than a pause you shoot through.
      return { velocity: def.charge ?? 0, turn: true }

    default:
      return HOLD
  }
}

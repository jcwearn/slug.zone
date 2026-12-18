export type EnemyState =
  | 'idle'
  | 'alert'
  | 'investigate'
  /** Turned toward a distant shot, standing where it is. */
  | 'watch'
  | 'chase'
  | 'search'
  | 'return'
  | 'attack'
  /** A Brute pawing the floor, running its charge, or stunned at the end of one. */
  | 'paw'
  | 'charge'
  | 'daze'
  /** A Shellback shut in its shell. */
  | 'tuck'
  | 'pain'
  | 'dying'
  | 'dead'

export type EnemyShape =
  'slug' | 'nudibranch' | 'bloat' | 'brute' | 'shell' | 'matriarch' | 'clutch'

/**
 * The one thing a creature does that no other does. Distances are grid cells,
 * speeds cells a second, times seconds.
 */
export type Habit =
  /** The Grub. */
  | {
      kind: 'pack'
      /** How far out each takes its own side before it goes in to bite. */
      ring: number
      weave: { beyond: number; reach: number }
      /**
       * With no other creature within `within` it runs, until it comes within
       * `meets` of one or has been out of sight for `hidden`. Two distances, or
       * a creature on the edge of one would turn it round every tick.
       */
      alone: { within: number; meets: number; speed: number; hidden: number }
    }
  /** The Spitter. */
  | {
      kind: 'sniper'
      /** The length of one strafing leg. */
      strafe: number
      /** Every nth glob is aimed where the player is going. */
      leadEvery: number
      cover: { within: number; wait: number }
      sidestep: { distance: number; every: number }
    }
  /** The Slimebloat: its wind-up is a fuse, and when it ends it bursts and dies. */
  | { kind: 'bomb'; rush: { within: number; speed: number } }
  /** The Banana Brute. */
  | {
      kind: 'bull'
      /** It charges only from between `from` and `to`. */
      from: number
      to: number
      paw: number
      speed: number
      length: number
      damage: number
      push: number
      daze: number
    }
  /** The Shellback. */
  | {
      kind: 'wall'
      /**
       * This many hits on the plating inside `within` shut it for `seconds`.
       * For `rest` after it opens, hits do not count, or a held trigger would
       * never let it move again.
       */
      tuck: { hits: number; within: number; seconds: number; rest: number }
      /** How far its bite throws the player. */
      push: number
      escort: { of: string; within: number; stand: number }
    }

/**
 * What a placed creature does before it has noticed anything. `reach` is path
 * cells from its post, `pace` a share of its own speed, times seconds.
 */
export type Routine =
  /** The Grub: a few cells over, then head down for a while. */
  | { kind: 'graze'; reach: number; pace: number; pause: [number, number] }
  /**
   * The Spitter: to the spot that sees the most, then turning `sweep` radians
   * to each side of the way it looks out, `rate` radians of that swing a second.
   */
  | { kind: 'perch'; reach: number; pace: number; sweep: number; rate: number }
  /** The Slimebloat: one slow wander after another. */
  | { kind: 'drift'; reach: number; pace: number }
  /** To and fro between its post and the far end, stopping at each. */
  | { kind: 'beat' | 'pace'; reach: number; pace: number; pause: number }
  /** The Brute: asleep, seeing only `within` cells until something stirs it. */
  | { kind: 'sleep'; within: number }

export interface EnemyDef {
  id: string
  name: string
  hp: number
  /** Grid units per second. */
  speed: number
  /** Radians per second. */
  turnSpeed: number
  habit: Habit | null
  /** Null for one that stays as it was put. */
  routine: Routine | null
  /** Collision and hit radius, grid units. */
  radius: number
  /** Height as a fraction of the room height. */
  height: number
  damage: number
  /** Grid units. Inside this, it attacks instead of chasing. */
  attackRange: number
  /** Seconds between attacks. */
  attackCooldown: number
  /** Seconds spent winding up before the hit lands. */
  attackWindup: number
  /** 0..1 chance a hit staggers it. */
  painChance: number
  /** Seconds a stagger lasts. */
  painTime: number
  /**
   * How far into a wind-up an attack becomes un-cancellable, as a fraction of
   * `attackWindup`. 1 leaves it interruptible to the last instant.
   *
   * Without this a fast weapon deletes attacks faster than they complete: the
   * stagger overwrites the wind-up clock, and because the cooldown keeps
   * running through the stagger the creature restarts a FULL wind-up the
   * moment it recovers. That loop is why the roster died without fighting
   * back -- measured over 400 seeds, a Grub landed a hit in 0% of its lives
   * and a Brute in 48%, and tripling everyone's health did not fix it because
   * the loop is a race between the wind-up and the trigger, not the health
   * pool.
   *
   * Past the commit point the creature still takes the damage and can still
   * be killed mid-swing; short of a `breakAt` volley it just cannot have the
   * swing taken off it.
   */
  commitAt: number
  /**
   * Damage in one volley at or above this cancels an attack even past
   * `commitAt`, or null if nothing can. Set high enough that only a heavy
   * blast reaches it, or the stagger loop `commitAt` closes comes back.
   */
  breakAt: number | null
  /** Seconds the death animation runs before the corpse settles. */
  dyingTime: number
  /** Half-angle of its forward vision, radians. */
  sightCone: number
  /** Grid units it can notice the player from. */
  sightRange: number
  /**
   * Damage in one hit at or above this gibs it instead of a normal death.
   *
   * "One hit" means one VOLLEY -- `resolveVolley` sums a shotgun's pellets per
   * creature before applying them. While each pellet landed separately the
   * largest single instance in the game was 12 against a lowest threshold of
   * 20, so this was unreachable and `playGib` was dead code.
   */
  gibThreshold: number
  /** Seconds after alerting before it starts moving. */
  reactionTime: number
  /**
   * How far a placed creature goes from its post: path cells, or `room` for the
   * room it stands in. Null for one that goes nowhere.
   */
  area: number | 'room' | null
  /**
   * Which body the renderer builds. Colour and scale alone make a recoloured
   * Grub, not a new creature.
   */
  shape: EnemyShape
  /**
   * Armour that only covers one side, or null for a soft-all-over slug.
   *
   * `arc` is the half-angle around its facing that the plating covers, and
   * `multiplier` is what a hit inside it is scaled by. This is the one thing
   * in the roster that asks the player to move rather than to aim, so the arc
   * is wide enough that walking around it is the answer rather than strafing
   * a few degrees and carrying on.
   */
  armour: { arc: number; multiplier: number } | null
  /**
   * Backs away when the player gets nearer than this, in grid units. 0 for an
   * enemy that always closes.
   *
   * Kiting, not fleeing: it still attacks whenever its cooldown is up, and
   * only gives ground between shots. An enemy that retreats INSTEAD of
   * attacking becomes harmless the moment it is cornered, which turns the one
   * dangerous thing in the room into a free kill.
   */
  standoff: number
  /**
   * Speed while winding up an attack, in grid units per second, or null for
   * an enemy that plants its feet to swing.
   *
   * A charger closes during the telegraph rather than before it, so the
   * wind-up reads as a lunge you have to move out of rather than a pause.
   */
  charge: number | null
  /**
   * Damage dealt to everything within `radius` when it dies, or null.
   *
   * The counterweight to the shotgun: something that punishes killing it from
   * arm's length gives the Salt Shaker a job at range that the Grinder cannot
   * do for it.
   */
  deathBurst: { damage: number; radius: number } | null
  /**
   * Fields that replace theirs once it is hurt badly enough, or null.
   *
   * The whole of what separates a boss from a large Brute. A creature with one
   * behaviour is a creature you solve once and then execute; a second set of
   * numbers on the far side of a health threshold means the answer that got
   * you there stops working, and you have to find another one while losing.
   *
   * Deliberately a partial def rather than a state machine: a phase is not a
   * different creature, it is the same creature fighting differently, and
   * everything that reads a stat already goes through one function.
   */
  enrage: { below: number; def: Partial<EnemyDef> } | null

  /**
   * Ranged attack, or null for a melee enemy.
   *
   * Melee damage lands the instant the wind-up ends. Ranged damage is carried
   * by a glob that has to travel and can be dodged -- which is what makes a
   * ranged enemy a different problem rather than a melee one with more reach.
   */
  projectile: { speed: number; radius: number; fan?: number } | null

  /**
   * Fraction of every shot's damage it takes, except while dazed. A phase that
   * is hard to hurt unless the player makes it run into a wall, so the answer
   * is the Brute's: get it to charge past you.
   */
  resist?: number

  /** It has no brain to speak of: it never moves, attacks, calls or is pushed. */
  rooted?: true
  /**
   * Creatures it keeps producing: `count` of `type` (1 if unset) every `every`
   * seconds give or take `jitter`, never more than `cap` of its own alive.
   *
   * A `rooted` nest produces while the player is in its sight and no more than
   * `reach` cells of walking away, and at any time once it has been hurt. One
   * that moves lays at its sides, and only while it knows where the player is
   * and they are within `reach` cells of it in a straight line.
   */
  brood?: {
    type: string
    every: number
    jitter: number
    cap: number
    reach: number
    count?: number
  }
  /** On taking this def up it roars, and every creature in its room hunts the player. */
  roar?: true
}

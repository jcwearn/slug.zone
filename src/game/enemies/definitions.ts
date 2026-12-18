import type { EnemyDef, Habit } from './types.ts'

/** The charge, which the Brute has and the Matriarch takes up with her shell off. */
const BULL: Habit = {
  kind: 'bull',
  from: 3,
  to: 8,
  paw: 0.6,
  speed: 6,
  length: 8,
  damage: 22,
  push: 1.5,
  daze: 1.5,
}

/**
 * The bestiary.
 *
 * Designed as a set rather than one at a time, because what makes a roster
 * work is that no two of them are answered by the same habit. The Grub
 * punishes standing still and the Spitter punishes standing at range; the
 * three that follow punish killing things at arm's length, being caught in
 * the open, and fighting head-on in a corridor.
 *
 * Five rather than the seven the plan called for. Two more recoloured slugs
 * would have been a longer list rather than a deeper one, and there is only
 * one level to spread them across -- the count is worth revisiting in G6 when
 * there is somewhere to put them.
 */
export const ENEMIES: Record<string, EnemyDef> = {
  grub: {
    id: 'grub',
    name: 'Grub',
    // Three Salt Shaker shots rather than two. At 15 it died in 0.28s while
    // needing 0.40s to notice you and bite -- so it could not land a hit even
    // in principle, and no amount of pain tuning reaches that. It is still the
    // flimsiest thing in the roster; the swarm is the threat, not the Grub.
    hp: 28,
    speed: 2.4,
    turnSpeed: 4.5,
    habit: {
      kind: 'pack',
      ring: 1.4,
      weave: { beyond: 3, reach: 0.4 },
      alone: { within: 6, meets: 2, speed: 1.3, hidden: 2 },
    },
    routine: { kind: 'graze', reach: 2, pace: 0.35, pause: [1, 3] },
    radius: 0.3,
    height: 0.35,
    damage: 6,
    attackRange: 0.85,
    attackCooldown: 0.9,
    // Quick off the mark rather than tough. The Grub should stay a three-shot
    // pushover -- what was wrong was that it took LONGER to bite than to die,
    // and the fix for a swarmer is to make it faster, not to give it a health
    // pool it has no business having.
    attackWindup: 0.2,
    painChance: 0.75,
    painTime: 0.25,
    // Flinches at almost anything, so without a commit point it never bites at
    // all -- it is the roster's most staggerable creature and its wind-up is
    // the shortest. A late one: the swarm is meant to punish standing still,
    // not to be unstoppable once it has started.
    commitAt: 0.3,
    breakAt: null,
    dyingTime: 0.45,
    // Nearly all-round awareness: a swarmer that can be walked behind is not a
    // swarmer.
    sightCone: 2.4,
    sightRange: 14,
    gibThreshold: 38,
    reactionTime: 0.1,
    area: 12,
    shape: 'slug',
    armour: null,
    standoff: 0,
    charge: null,
    enrage: null,
    deathBurst: null,
    projectile: null,
  },

  spitter: {
    id: 'spitter',
    name: 'Spitter',
    // Same problem as the Grub and worse: a 0.55s wind-up on top of a 0.35s
    // reaction meant 0.90s to its first glob against a 0.78s life expectancy.
    // Five shots at its preferred range, where falloff has taken 12 down to 11.
    hp: 55,
    speed: 1.5,
    turnSpeed: 4.5,
    habit: {
      kind: 'sniper',
      strafe: 1.2,
      leadEvery: 2,
      cover: { within: 3, wait: 1 },
      sidestep: { distance: 1, every: 2 },
    },
    routine: { kind: 'perch', reach: 2, pace: 0.5, sweep: 1.2, rate: 0.5 },
    radius: 0.36,
    height: 0.5,
    damage: 11,
    // Attacks from well outside melee, and G4 gives it the backpedal that
    // makes closing the distance the player's problem.
    attackRange: 7.5,
    attackCooldown: 1.9,
    attackWindup: 0.55,
    painChance: 0.4,
    painTime: 0.3,
    // Committing matters more for the one that fights at range: it is being
    // shot at for the whole of its long wind-up, which is exactly the
    // situation the stagger loop was eating.
    commitAt: 0.35,
    breakAt: null,
    dyingTime: 0.6,
    sightCone: 1.2,
    sightRange: 18,
    gibThreshold: 62,
    reactionTime: 0.3,
    area: 6,
    shape: 'nudibranch',
    armour: null,
    // Gives ground when you close, which is what turns "walk at it until it
    // dies" into a fight. Comfortably inside its 7.5 reach, so backing off
    // never takes it out of the range it wants to shoot from.
    standoff: 4.5,
    charge: null,
    enrage: null,
    deathBurst: null,
    // Slow enough to see coming and step out of. A Spitter that cannot be
    // dodged is just a Grub that hits you from across the room.
    projectile: { speed: 7.5, radius: 0.18 },
  },
  slimebloat: {
    id: 'slimebloat',
    name: 'Slimebloat',
    // Survives one full Grinder blast and dies to the second -- which is the
    // trade it exists to offer: the shotgun kills it fastest and the shotgun
    // is the one weapon that puts you inside its burst.
    hp: 90,
    speed: 1.1,
    turnSpeed: 4.5,
    habit: { kind: 'bomb', rush: { within: 4, speed: 2 } },
    routine: { kind: 'drift', reach: 1, pace: 0.35 },
    radius: 0.46,
    height: 0.55,
    // It never strikes: the wind-up is a fuse, and the burst is all it does.
    damage: 0,
    attackRange: 1.2,
    attackCooldown: 1.4,
    attackWindup: 1,
    // Never flinches. A creature you can stunlock never gets close enough to
    // matter, and getting close is the entire point of it.
    painChance: 0,
    painTime: 0.2,
    commitAt: 0,
    breakAt: null,
    dyingTime: 0.5,
    sightCone: 2.0,
    sightRange: 12,
    // Above a Grinder volley, so only a salt lick blows one to pieces.
    gibThreshold: 100,
    reactionTime: 0.3,
    area: 8,
    shape: 'bloat',
    armour: null,
    standoff: 0,
    charge: null,
    enrage: null,
    // Hurts more than a Grub's bite and reaches further than melee, so
    // popping one in a doorway you are standing in is a real mistake.
    deathBurst: { damage: 32, radius: 2.6 },
    projectile: null,
  },

  brute: {
    id: 'brute',
    name: 'Banana Brute',
    // Seven shots. Also takes it back out of one-shot range for a point-blank
    // Grinder volley, which at 72 killed it outright before it could swing.
    hp: 80,
    // Slow to walk, fast to lunge. The gap between the two is the tell.
    speed: 1.6,
    turnSpeed: 4.5,
    habit: BULL,
    routine: { kind: 'sleep', within: 4 },
    radius: 0.44,
    height: 0.75,
    damage: 22,
    attackRange: 1.6,
    attackCooldown: 1.6,
    // Long, because the whole attack is the telegraph. Shorten this and the
    // lunge becomes unavoidable rather than something you sidestep.
    attackWindup: 0.55,
    painChance: 0.3,
    painTime: 0.22,
    // The earliest commit in the roster, because the lunge IS the creature.
    // There is still a window at the top of the wind-up where a shot stops it,
    // so reading the tell and reacting is rewarded -- what is gone is stopping
    // it by holding the trigger down and never looking at it.
    commitAt: 0.3,
    breakAt: 50,
    dyingTime: 0.7,
    sightCone: 1.4,
    sightRange: 16,
    gibThreshold: 90,
    reactionTime: 0.25,
    area: 8,
    shape: 'brute',
    armour: null,
    standoff: 0,
    // Enough to close on a player who backs straight up at a sprint, and not a
    // great deal more. At 8.5 it covered 4.7 cells to a sprinter's 2.5 during
    // the same 0.55s, which is not a lunge you dodge -- it is one you wear.
    //
    // Stepping aside is the answer, and it only became an answer once the
    // lunge stopped homing: `enemy.ts` latches the direction when the wind-up
    // begins, so this travels the line you were standing on.
    charge: 4.5,
    // Hurt past halfway it comes back twice as often.
    enrage: { below: 0.5, def: { attackCooldown: 0.8 } },
    deathBurst: null,
    projectile: null,
  },

  shellback: {
    id: 'shellback',
    name: 'Shellback',
    // Measured from BEHIND, which is the only side these numbers describe --
    // the front is a different weapon entirely.
    hp: 65,
    speed: 1.2,
    // Slow enough that a sprinting player can get round behind it.
    turnSpeed: 1.2,
    habit: {
      kind: 'wall',
      tuck: { hits: 3, within: 1, seconds: 1.5, rest: 1 },
      push: 1,
      escort: { of: 'spitter', within: 6, stand: 1.5 },
    },
    routine: { kind: 'beat', reach: 2, pace: 0.5, pause: 1.5 },
    radius: 0.42,
    height: 0.5,
    damage: 14,
    attackRange: 1.2,
    attackCooldown: 1.5,
    attackWindup: 0.4,
    painChance: 0.5,
    painTime: 0.25,
    commitAt: 0.35,
    breakAt: null,
    dyingTime: 0.6,
    // Narrow: the plating faces where it is looking, so its blind spot and its
    // soft spot are the same place and getting behind it does two jobs.
    sightCone: 0.9,
    sightRange: 14,
    gibThreshold: 70,
    reactionTime: 0.4,
    area: 5,
    shape: 'shell',
    // A wide arc and a hard multiplier together. A narrow arc makes strafing a
    // few degrees the answer, and a soft multiplier makes shooting the shell
    // merely slow rather than wrong.
    armour: { arc: 1.5, multiplier: 0.12 },
    standoff: 0,
    charge: null,
    enrage: null,
    deathBurst: null,
    projectile: null,
  },
  /**
   * The Matriarch. The thing the rest of them came out of.
   *
   * Two creatures wearing one body. While the plating holds she will not let
   * you close: she gives ground to keep you at glob range, lays Grubs beside
   * her, and the front of her is mostly proof, so the fight is a long one fought
   * at distance, from behind the pillars, working round to a flank.
   *
   * Under half her health the shell splits, and everything that made
   * that fight work stops being true. She roars the nest awake, stops giving
   * ground, stops throwing, stops laying, stops flinching, and comes at you at
   * nearly twice the speed, charging from across the room and lunging up close
   * harder than anything else in the game. The answer that got you
   * there is the wrong answer for what is left, which is the whole point of
   * her -- and the reason it is a phase rather than a second creature is that
   * the health bar you have been chipping at is the timer.
   */
  matriarch: {
    id: 'matriarch',
    name: 'The Matriarch',
    // Sized against the clock rather than by feel. Seven hundred behind a
    // tenth-damage front took a circling player eighty-nine seconds, which is
    // not an encounter, it is an errand. Nor much below this: at 520, opening with
    // three salt blocks and finishing with the Grinder took under eight.
    hp: 560,
    speed: 0.9,
    turnSpeed: 4.5,
    habit: null,
    routine: { kind: 'pace', reach: 3, pace: 0.6, pause: 1 },
    radius: 0.7,
    // Nearly the full height of the room. The silhouette is most of what a
    // boss is at this resolution.
    height: 0.92,
    damage: 4,
    attackRange: 9,
    attackCooldown: 2.2,
    attackWindup: 0.7,
    // She flinches, but not much, and not at all once the shell is off.
    painChance: 0.2,
    painTime: 0.25,
    commitAt: 0.3,
    breakAt: null,
    dyingTime: 1.4,
    sightCone: 1.6,
    sightRange: 24,
    // Unreachable on purpose: nothing in the arsenal comes near it, and a boss
    // that can be blown to pieces by a lucky volley has no ending.
    gibThreshold: 900,
    reactionTime: 0.5,
    area: 'room',
    shape: 'matriarch',
    // Softer than the Shellback's tenth, because there is sixty times as much
    // of her to get through: at a tenth the front is not a reason to move
    // round, it is a reason to stop shooting.
    armour: { arc: 1.3, multiplier: 0.22 },
    // Backs off to keep you at throwing distance, comfortably inside her reach.
    standoff: 6,
    charge: null,
    deathBurst: { damage: 18, radius: 4.5 },
    // Three in a fan, the aimed one and a side glob either way, `fan` cells
    // apart where they reach the player. One glob was dodged by anyone who kept
    // moving: a player circling at five cells lost 8 of 155 health and armour.
    projectile: { speed: 8.5, radius: 0.3, fan: 1.6 },
    brood: { type: 'grub', every: 8, jitter: 0, cap: 4, reach: 9, count: 2 },
    enrage: {
      below: 0.5,
      def: {
        roar: true,
        brood: undefined,
        habit: BULL,
        armour: null,
        // Only a charge into a wall, which dazes her, opens her up.
        resist: 0.5,
        standoff: 0,
        projectile: null,
        charge: 5.2,
        speed: 1.5,
        attackRange: 2.4,
        attackCooldown: 2.4,
        attackWindup: 0.5,
        damage: 8,
        painChance: 0.05,
        reactionTime: 0.2,
        // Only once the shell is off: a full blast can still stop her lunge.
        breakAt: 60,
      },
    },
  },
}

/**
 * What the sealed exits wait for. Apart from `ENEMIES` because a nest does not
 * hunt: the roster's rules about fighting back, searching and which weapon
 * answers it do not apply.
 */
export const NESTS: Record<string, EnemyDef> = {
  clutch: {
    id: 'clutch',
    name: 'Egg Clutch',
    // Low enough that the Salt Shaker finishes it in a few shots.
    hp: 60,
    speed: 0,
    turnSpeed: 0,
    habit: null,
    routine: null,
    radius: 0.35,
    height: 0.4,
    damage: 0,
    attackRange: 0,
    attackCooldown: 0,
    attackWindup: 0,
    painChance: 0.5,
    painTime: 0.2,
    commitAt: 1,
    breakAt: null,
    dyingTime: 0.6,
    sightCone: Math.PI,
    sightRange: 16,
    gibThreshold: 60,
    reactionTime: 0,
    area: null,
    shape: 'clutch',
    armour: null,
    standoff: 0,
    charge: null,
    deathBurst: null,
    enrage: null,
    projectile: null,
    rooted: true,
    brood: { type: 'grub', every: 6, jitter: 2, cap: 3, reach: 8 },
  },
}

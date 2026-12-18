/** Ammo pools. Weapons share pools, so picking up a Grinder is not free. */
export type AmmoKind = 'fine' | 'coarse' | 'brine' | 'licks'

/** How far the view and the weapon jump when it fires. */
export interface Recoil {
  /** Viewmodel kick, 1 being a moderate jolt. */
  kick: number
  /** How fast the kick and the climb die away, per second. */
  recover: number
  /** Radians the view tips up. Visual only: it never moves the aim. */
  climb: number
}

export interface Grain {
  /** World units, smallest grain. */
  size: number
  /** Grains drawn per pellet. */
  count: number
  /** Seconds a grain takes to cover the shot, so smaller is faster. */
  travel: number
  /** Sideways jitter as a fraction of the distance: 0 is a ruled line. */
  scatter: number
  colour: number
  /** World units per second squared. */
  gravity: number
  /**
   * Grains per pellet that drop from the muzzle instead of flying. They fall
   * close to the eye, so a fast weapon stacks them into blocks over its aim.
   */
  spill: number
}

export interface Bloom {
  /** The cone's half-angle once fully open, radians. */
  spread: number
  /** Seconds of firing to open from `spread` to here. */
  open: number
  /** Seconds off the trigger to close again from fully open. */
  close: number
}

export interface WeaponDef {
  id: string
  name: string
  /** Slot the number keys select; a melee weapon has no key and keeps its slot as its cell in the status bar. */
  slot: number
  ammo: AmmoKind | null
  /** Rounds removed from the pool per shot. */
  ammoPerShot: number
  /** Seconds between shots. */
  cooldown: number
  /** Seconds the trigger has to be held before the first shot. 0 is instant. */
  spinUp: number
  /** How held fire opens the cone, or null for a fixed one. */
  bloom: Bloom | null
  /** Projectiles emitted per shot. >1 is a spread. */
  pellets: number
  /** Max half-angle of the spread cone before any bloom, radians. 0 is perfectly accurate. */
  spread: number
  damage: number
  /** Grid units. Beyond this a hitscan shot does nothing. */
  range: number
  /** Damage falls off linearly from 1.0 at point blank to this at max range. */
  falloff: number
  /** Held fire keeps shooting. */
  automatic: boolean
  /** Seconds to raise the weapon when switched to. */
  raiseTime: number
  recoil: Recoil
  /** Screen shake, in pixels of the 320x200 picture. */
  shake: { pixels: number; seconds: number }
  flash: { size: number; colour: number }
  grain: Grain
  /**
   * Grid cells a creature is shoved per point of damage in one volley, before
   * dividing by its radius squared. 0 shoves nothing.
   */
  knockback: number
  /** Turns a crank through its cooldown and clicks when it can fire again. */
  crank: boolean
  /**
   * Fires droplets of brine that fly and fall, or null for a hitscan weapon.
   * `speed` and `gravity` are world units, per second and per second squared.
   */
  droplet: { speed: number; gravity: number } | null
  /** How far a shot is heard, in cells of path distance through open doors. */
  noise: number
  /**
   * Throws a block that explodes on whatever it touches, or null for any other
   * weapon. `speed` and `gravity` are as for a droplet. `radius` is in grid
   * units: `damage` is dealt at the blast and falls to nothing that far from a
   * body's edge.
   */
  lob: { speed: number; gravity: number; radius: number } | null
  /**
   * Cuts what is in front of the player instead of firing anything, or null
   * for a gun. `reach` is cells past a creature's edge, `arc` the half-angle in
   * radians to either side of the aim, `sweep` whether it takes everything in
   * the arc rather than the nearest, and `through` whether it ignores plating.
   */
  melee: Melee | null
  /** What a perk can switch on; every field is off on a weapon as defined. */
  mods: Mods
}

/**
 * The behaviours a perk adds that no other field of a weapon can say. Each
 * reads off the weapon the player holds, through `weaponFor`, so the game, the
 * bot and the duels all give the same weapon the same behaviour.
 */
export interface Mods {
  /** Seconds a grain is saved before it hits hard. 0 for never. */
  packed: number
  /** A grain that misses and meets a wall goes on off it to a creature, and hits harder. */
  bounce: boolean
  /** A hit from behind a creature hits harder. */
  tail: boolean
  /** A shot goes on through everything on its line. */
  pierce: boolean
  /** Extra damage taken by a creature thrown into a wall, and by both when it is thrown into another. 0 for none. */
  slam: number
  /** A kill makes the weapon ready at once and gives its ammo back. */
  chain: boolean
  /** Seconds a line of salt lies where the stream met the floor. 0 for none. */
  line: number
  /** Seconds held before the weapon also sprays all round the player. 0 for never. */
  lawn: number
  /** Radians between the streams of a fan, which fires three flat streams. 0 for one cone. */
  fan: number
  /** Share more that a brined creature takes from everything that is not brine. 0 for none. */
  pickle: number
  /** Seconds a puddle of brine lies where a droplet landed on the floor. 0 for none. */
  puddle: number
  /** Cells round a dying brined creature in which it passes its brine on. 0 for none. */
  rot: number
  /** Seconds a block that came down on the floor waits there for a creature. 0 goes off at once. */
  mine: number
  /** Small blocks a block breaks into where it lands. 0 for none. */
  crumble: number
  /** The player's own blast throws them and does them no harm. */
  jump: boolean
  /** Cells off from which the first pull drags the player to a creature. 0 for none. */
  cord: number
  /** Running, it throws spit back where it came from. */
  guard: boolean
  /** A kill drops ammo for a gun the player holds. */
  spill: boolean
  /** Seconds what is cut is left burning, lighting whatever it touches. 0 for none. */
  chilli: number
}

export const NO_MODS: Readonly<Mods> = Object.freeze({
  packed: 0,
  bounce: false,
  tail: false,
  pierce: false,
  slam: 0,
  chain: false,
  line: 0,
  lawn: 0,
  fan: 0,
  pickle: 0,
  puddle: 0,
  rot: 0,
  mine: 0,
  crumble: 0,
  jump: false,
  cord: 0,
  guard: false,
  spill: false,
  chilli: 0,
})

export interface Melee {
  reach: number
  arc: number
  sweep: boolean
  through: boolean
}

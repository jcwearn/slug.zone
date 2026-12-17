import type { Enemy } from './enemy.ts'

/**
 * How a creature dies, from what killed it. Picture and sound only: nothing
 * here is read by a rule of the game.
 */

/** What dealt the blow, as far as the picture cares. */
export type Killer = 'gun' | 'sprinkler' | 'saw' | 'lick' | 'other'

/** Who killed it and from where, in grid units. */
export interface Kill {
  by: Killer
  x: number
  z: number
}

export type DeathLook = 'melt' | 'burst' | 'keel' | 'salt' | 'wither'

/**
 * Every weapon its own death. A creature wet with brine withers whatever
 * killed it, and a Slimebloat or a clutch bursts whatever killed it, because
 * bursting is what it does. After those the Salt Lick sets it to salt, the saw
 * and any one-blow kill burst it, the Sprinkler bowls it over and the rest
 * melt it.
 */
export function lookFor(kill: Kill, enemy: Enemy): DeathLook {
  if (enemy.mind.brine > 0) return 'wither'
  if (enemy.def.deathBurst || enemy.def.rooted) return 'burst'
  if (kill.by === 'lick') return 'salt'
  if (kill.by === 'saw' || enemy.mind.gibbed) return 'burst'
  if (kill.by === 'sprinkler') return 'keel'
  return 'melt'
}

/** Who killed what, noted where the blow lands and read when the death is reported. */
export class Kills {
  private readonly seen = new WeakMap<Enemy, Kill>()

  /** The first blow noted for a creature is the one that killed it. */
  note(enemy: Enemy, kill: Kill): void {
    if (!this.seen.has(enemy)) this.seen.set(enemy, kill)
  }

  /** What is known of its death, or `fallback` when nothing noted it: a burn, a chain, a wall. */
  take(enemy: Enemy, fallback: { x: number; z: number }): Kill {
    const kill = this.seen.get(enemy) ?? { by: 'other', ...fallback }
    this.seen.delete(enemy)
    return kill
  }
}

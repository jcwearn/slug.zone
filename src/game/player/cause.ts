/**
 * What dealt the blow that killed the player, as the death screen words it.
 *
 * A creature's cause is its `EnemyDef.id`; a Slimebloat can only hurt by
 * bursting, so its id reads as the burst. A glob is named for whoever threw it.
 */
export type Cause = string

/** A Spitter's or the Matriarch's glob, which is not the creature touching you. */
export const globOf = (thrower: string): Cause => `glob:${thrower}`

/** The player's own block coming down too close. */
export const LICK: Cause = 'lick'

const LINES: Record<string, string> = {
  grub: 'A GRUB LEFT YOU',
  spitter: 'A SPITTER LEFT YOU',
  slimebloat: 'A SLIMEBLOAT POPPED YOU',
  brute: 'A BANANA BRUTE LEFT YOU',
  shellback: 'A SHELLBACK LEFT YOU',
  matriarch: 'THE MATRIARCH LEFT YOU',
  'glob:spitter': 'A SPITTER GLOB LEFT YOU',
  'glob:matriarch': 'MATRIARCH GLOB LEFT YOU',
  lick: 'YOUR SALT LICK LEFT YOU',
}

/** Every cause there is a line for. */
export const CAUSES = Object.keys(LINES)

/** The death screen's small line; the old wording when nothing is known. */
export function causeLine(cause: Cause | null): string {
  return (cause && LINES[cause]) || 'YOU HAVE BEEN'
}

import { PERK_BY_ID, available, offer, type Perk } from '../weapons/perks.ts'

/**
 * The choice a perk chest puts to the player, and how it is answered.
 *
 * Pure: the screen draws it and the loop feeds it keys, the wheel, the mouse
 * and the click. The pointer stays locked while it is up, so a click has no
 * place on the screen: it takes whichever perk is lit, and the mouse moving
 * sideways or the wheel moves the light. The keys 1 to 3 take one outright.
 */

export interface PerkChoice {
  /** The room whose chest is open, so it can be counted once it is answered. */
  room: number
  /** Perk ids on offer, in the order drawn. */
  ids: string[]
  /** The one lit, which a click takes. */
  lit: number
  /** Mouse travel since the light last moved, radians of look. */
  drift: number
  /** Seconds it has been up. */
  age: number
  /**
   * Whether the fire button has been up since the reading beat ended. The
   * player was probably holding fire for the last creature, and that press
   * must not take a perk unseen.
   */
  armed: boolean
}

/** Seconds the cards are up before a key or a click takes one, as the tally's reading beat. */
export const READ_BEAT = 0.4

/** Radians of sideways look that move the light one place. */
export const DRIFT_STEP = 0.12

export function createChoice(room: number, ids: string[]): PerkChoice {
  if (ids.length === 0) throw new Error('a choice needs something to choose')
  return { room, ids, lit: 0, drift: 0, age: 0, armed: false }
}

export const perksOnOffer = (choice: PerkChoice): Perk[] =>
  choice.ids.map((id) => PERK_BY_ID.get(id)!)

/**
 * Advance the reading beat. A key or a click takes nothing until it is over,
 * and a click only once the button has been up after it.
 */
export function stepChoice(choice: PerkChoice, dt: number, fireDown: boolean): void {
  choice.age += dt
  if (choice.age >= READ_BEAT && !fireDown) choice.armed = true
}

/** Whether a number key may take a perk yet. */
export const readable = (choice: PerkChoice): boolean => choice.age >= READ_BEAT

/**
 * The perks still to offer from `ids` for what is held now, or a fresh draw
 * when none is left: a second chest opened in the same moment was drawn before
 * the first perk was taken, and may now repeat or clash with it.
 */
export function stillOffered(
  ids: string[],
  owned: ReadonlySet<string>,
  perks: ReadonlySet<string>,
  rng: () => number,
): string[] {
  const open = new Set(available(owned, perks).map((p) => p.id))
  const left = ids.filter((id) => open.has(id))
  return left.length > 0 ? left : offer(owned, perks, rng).map((p) => p.id)
}

/** Move the light by a place or more, stopping at the ends. */
export function moveLight(choice: PerkChoice, places: number): void {
  choice.lit = Math.min(choice.ids.length - 1, Math.max(0, choice.lit + places))
}

/**
 * The mouse moved sideways by `yaw` radians of look (positive turns left). The
 * light follows it a place at a time, and a pause between does not lose the
 * remainder.
 */
export function steer(choice: PerkChoice, yaw: number): void {
  // A positive yaw turns left, and the cards run left to right.
  choice.drift -= yaw
  while (Math.abs(choice.drift) >= DRIFT_STEP) {
    const places = Math.sign(choice.drift)
    moveLight(choice, places)
    choice.drift -= places * DRIFT_STEP
  }
}

/** The perk a number key picks, or null when the key names nothing on offer. */
export const idForKey = (choice: PerkChoice, slot: number): string | null =>
  choice.ids[slot - 1] ?? null

export const litId = (choice: PerkChoice): string => choice.ids[choice.lit]

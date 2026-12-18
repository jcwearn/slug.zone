/**
 * The cards a side room is dealt from.
 *
 * A side room is optional, so it has to be worth the walk: each draws one card from its level's
 * deck, and a card is a way of fighting, not a smaller helping of the level's usual mix. What a
 * card holds on a given level is `Look.deck`, the shape of it is here. A room on the way is not
 * dealt one; it is stocked from the level's budget.
 */

import { ENEMIES } from '../enemies/definitions.ts'

export type CardId = 'pack' | 'sleeper' | 'chain' | 'guard' | 'gallery'

export interface Card {
  card: CardId
  /** Who is in the room. The first of a `guard` is the Shellback; the rest stand within `GUARD_REACH` of it. */
  creatures: readonly string[]
}

/** How far a Slimebloat may stand from the one beside it, in cells: its burst's radius less 0.2, since the burst is measured from centre to centre and creatures stand on cell middles. */
export const CHAIN_REACH = ENEMIES.slimebloat.deathBurst!.radius - 0.2
/** How far the creatures a Shellback guards stand from it, in cells. */
export const GUARD_REACH = 2.6
/** The least any creature of a gallery stands from another of it, when the room has the floor for it. */
export const GALLERY_APART = 4

/** A level's deck as a floor deals it: shuffled, and shuffled again when it runs out. */
export function dealer(deck: readonly Card[], shuffle: (c: readonly Card[]) => Card[]): () => Card {
  let left: Card[] = []
  return () => {
    if (!left.length) left = shuffle(deck)
    return left.pop()!
  }
}

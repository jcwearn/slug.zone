import { describe, expect, it } from 'vitest'
import { ENEMIES, NESTS } from './definitions.ts'
import { Kills, lookFor, type Killer } from './deathlook.ts'
import { spawnEnemy } from './enemy.ts'
import { damage, douse } from './fsm.ts'

// The approved plan for better creature deaths (death E, "By weapon"): the saw
// bursts, the Salt Lick sets to salt, the Sprinkler keels over and the rest
// melt; one-blow kills burst, a Slimebloat and a clutch always burst, and
// anything wet with brine withers.

const at = { x: 3, z: 3 }

/** A creature of `id` just killed, by a blow as big as its health or as its gib threshold. */
function died(id: string, { oneBlow = false, brined = false } = {}) {
  const enemy = spawnEnemy(id, 3.5, 3.5)
  if (brined) douse(enemy.mind, enemy.def, 0)
  damage(enemy.mind, enemy.def, oneBlow ? enemy.def.gibThreshold : enemy.mind.hp, () => 1)
  expect(enemy.mind.state).toBe('dying')
  return enemy
}

const ALL: Killer[] = ['gun', 'sprinkler', 'saw', 'lick', 'other']

describe('how a creature dies', () => {
  it.each(['grub', 'spitter', 'brute', 'shellback'])(
    'gives a %s the death of what killed it',
    (id) => {
      const enemy = died(id)
      expect(enemy.mind.gibbed).toBe(false)
      expect(lookFor({ by: 'gun', ...at }, enemy)).toBe('melt')
      expect(lookFor({ by: 'other', ...at }, enemy)).toBe('melt')
      expect(lookFor({ by: 'sprinkler', ...at }, enemy)).toBe('keel')
      expect(lookFor({ by: 'saw', ...at }, enemy)).toBe('burst')
      expect(lookFor({ by: 'lick', ...at }, enemy)).toBe('salt')
    },
  )

  it.each(['grub', 'spitter', 'brute', 'shellback'])(
    'bursts a %s killed in one blow, except by the Salt Lick',
    (id) => {
      const enemy = died(id, { oneBlow: true })
      expect(enemy.mind.gibbed).toBe(true)
      expect(lookFor({ by: 'gun', ...at }, enemy)).toBe('burst')
      expect(lookFor({ by: 'sprinkler', ...at }, enemy)).toBe('burst')
      expect(lookFor({ by: 'lick', ...at }, enemy)).toBe('salt')
    },
  )

  it.each(['slimebloat', 'matriarch', 'clutch'])('bursts a %s whatever killed it', (id) => {
    const enemy = died(id)
    for (const by of ALL) expect(lookFor({ by, ...at }, enemy), `${id} by ${by}`).toBe('burst')
  })

  it.each([...Object.keys(ENEMIES), ...Object.keys(NESTS)])(
    'withers a brined %s whatever killed it',
    (id) => {
      for (const oneBlow of [false, true]) {
        const enemy = died(id, { oneBlow, brined: true })
        for (const by of ALL) expect(lookFor({ by, ...at }, enemy), `${id} by ${by}`).toBe('wither')
      }
    },
  )
})

describe('Kills', () => {
  it('keeps the first blow noted for a creature and forgets it once read', () => {
    const kills = new Kills()
    const enemy = spawnEnemy('grub', 3.5, 3.5)
    kills.note(enemy, { by: 'lick', ...at })
    kills.note(enemy, { by: 'gun', x: 9, z: 9 })
    expect(kills.take(enemy, { x: 0, z: 0 })).toEqual({ by: 'lick', ...at })
    expect(kills.take(enemy, { x: 1, z: 2 })).toEqual({ by: 'other', x: 1, z: 2 })
  })
})

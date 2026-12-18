import { describe, expect, it } from 'vitest'
import {
  COLUMN_STEP,
  createDevMenu,
  DEV_ROWS,
  grantWeapon,
  litRow,
  moveColumn,
  moveRow,
  RIGHT_COLUMN,
  ROW_STEP,
  steerMenu,
  toggleGod,
  togglePerk,
} from './developer.ts'
import {
  DEV_HINTS,
  DEV_TITLE,
  HINT_PITCH,
  HINT_Y,
  ROW_PITCH,
  rowBox,
  rowText,
  TEXT_INSET,
} from './ui/devscreen.ts'
import { glyphHeight, hasGlyph, measureText } from './ui/font.ts'
import { createHealth, damagePlayer } from './player/health.ts'
import { createArsenal, tickArsenal, weaponOf } from './weapons/arsenal.ts'
import { WEAPONS } from './weapons/definitions.ts'
import { PERKS } from './weapons/perks.ts'
import { LEVELS } from './world/levels/index.ts'

const found = Object.keys(WEAPONS).filter((id) => !createArsenal().owned.has(id))

describe('the developer menu', () => {
  it('lists every level, every weapon a run does not start with, and every perk', () => {
    const ids = (kind: string) =>
      DEV_ROWS.flatMap((r) => (r.kind === kind && 'id' in r ? [r.id] : []))
    expect(DEV_ROWS.flatMap((r) => (r.kind === 'level' ? [r.index] : []))).toEqual(
      LEVELS.map((_, i) => i),
    )
    expect(ids('weapon').sort()).toEqual([...found].sort())
    expect(ids('perk')).toEqual(PERKS.map((p) => p.id))
  })

  it('moves the light a row at a time and stops at both ends', () => {
    const menu = createDevMenu()
    moveRow(menu, -1)
    expect(menu.lit).toBe(0)
    moveRow(menu, 1)
    expect(menu.lit).toBe(1)
    moveRow(menu, 1000)
    expect(menu.lit).toBe(DEV_ROWS.length - 1)
  })

  it('follows the mouse down, and keeps what is left over between ticks', () => {
    const menu = createDevMenu()
    // Looking down is negative pitch.
    steerMenu(menu, 0, -ROW_STEP * 0.6)
    expect(menu.lit).toBe(0)
    steerMenu(menu, 0, -ROW_STEP * 0.6)
    expect(menu.lit).toBe(1)
    steerMenu(menu, 0, ROW_STEP * 1.3)
    expect(menu.lit).toBe(0)
  })

  it('crosses to a real row in the other column from every row, and not past it', () => {
    for (let i = 0; i < DEV_ROWS.length; i++) {
      const menu = { ...createDevMenu(), lit: i }
      const right = i >= RIGHT_COLUMN
      // Turning right is negative yaw.
      const over = right ? COLUMN_STEP : -COLUMN_STEP
      steerMenu(menu, -over, 0)
      expect(menu.lit, 'already at that side').toBe(i)
      steerMenu(menu, over, 0)
      expect(litRow(menu), `from row ${i}`).toBeDefined()
      expect(menu.lit >= RIGHT_COLUMN).toBe(!right)
    }
  })
})

describe('the menu by key', () => {
  it('crosses to the other column and back, and stays put past either side', () => {
    const menu = { ...createDevMenu(), lit: 2 }
    moveColumn(menu, -1)
    expect(menu.lit).toBe(2)
    moveColumn(menu, 1)
    expect(menu.lit).toBe(RIGHT_COLUMN + 2)
    moveColumn(menu, 1)
    expect(menu.lit).toBe(RIGHT_COLUMN + 2)
    moveColumn(menu, -1)
    expect(menu.lit).toBe(2)
  })
})

describe('god mode', () => {
  it('fills health when switched on, and lets hits cost again when switched off', () => {
    const health = createHealth()
    health.hp = 3
    toggleGod(health)
    expect(health).toMatchObject({ god: true, hp: health.hpMax })
    toggleGod(health)
    damagePlayer(health, 10)
    expect(health.hp).toBe(health.hpMax - 10)
  })
})

describe('taking a weapon', () => {
  it.each(found)('gives %s full and brings it up', (id) => {
    const arsenal = createArsenal()
    grantWeapon(arsenal, id)
    const ammo = weaponOf(arsenal, id).ammo!
    expect(arsenal.ammo[ammo]).toBe(arsenal.ammoMax[ammo])
    for (let i = 0; i < 120; i++) tickArsenal(arsenal, 1 / 60)
    expect(arsenal.current).toBe(id)
  })

  it('refills one already in hand without putting it away', () => {
    const arsenal = createArsenal()
    grantWeapon(arsenal, 'grinder')
    for (let i = 0; i < 120; i++) tickArsenal(arsenal, 1 / 60)
    arsenal.ammo.coarse = 0
    grantWeapon(arsenal, 'grinder')
    expect(arsenal.ammo.coarse).toBe(arsenal.ammoMax.coarse)
    expect(arsenal.phase).toBe('ready')
  })
})

describe('taking a perk', () => {
  it.each(PERKS.map((p) => [p.id, p.weapon]))(
    'takes %s with its weapon, and puts it down again',
    (id, weapon) => {
      const arsenal = createArsenal()
      togglePerk(arsenal, id)
      expect([...arsenal.perks]).toEqual([id])
      expect(arsenal.owned.has(weapon)).toBe(true)
      togglePerk(arsenal, id)
      expect(arsenal.perks.size).toBe(0)
    },
  )

  it('takes a fourth perk of a weapon in place of its oldest, since a weapon has three places', () => {
    const arsenal = createArsenal()
    for (const id of ['pullcord', 'guard', 'spill', 'chilli']) togglePerk(arsenal, id)
    expect([...arsenal.perks].sort()).toEqual(['chilli', 'guard', 'spill'])
  })
})

describe('the menu screen', () => {
  it('can letter everything on it', () => {
    const all = [DEV_TITLE, ...DEV_HINTS, ...DEV_ROWS.flatMap((r) => Object.values(rowText(r)))]
    expect(all.filter((text) => [...text].some((ch) => !hasGlyph(ch)))).toEqual([])
  })

  it('fits the hints under the weapons, inside the left column', () => {
    expect(HINT_Y).toBeGreaterThan(rowBox(RIGHT_COLUMN - 1).y + glyphHeight(1))
    expect(HINT_Y + (DEV_HINTS.length - 1) * HINT_PITCH + glyphHeight(1)).toBeLessThan(200)
    const { x, w } = rowBox(0)
    for (const hint of DEV_HINTS) expect(x + measureText(hint), hint).toBeLessThanOrEqual(x + w)
  })

  it('keeps every row on the picture, inside its column and clear of the next', () => {
    DEV_ROWS.forEach((row, i) => {
      const { x, y, w } = rowBox(i)
      const { name, aside } = rowText(row)
      expect(x + w, name).toBeLessThanOrEqual(320)
      expect(y + glyphHeight(1), name).toBeLessThan(200)
      const gap = aside ? measureText(aside) + 6 : 0
      expect(TEXT_INSET + measureText(name) + gap, name).toBeLessThanOrEqual(w)
      const next = i + 1 === RIGHT_COLUMN || i + 1 === DEV_ROWS.length ? null : rowBox(i + 1)
      if (next) expect(next.y - y).toBeGreaterThanOrEqual(ROW_PITCH)
    })
    const left = rowBox(0)
    expect(left.x + left.w).toBeLessThanOrEqual(rowBox(RIGHT_COLUMN).x)
  })
})

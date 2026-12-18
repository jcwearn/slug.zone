import { describe, expect, it } from 'vitest'
import {
  BACK_PLATE,
  CARRY_ON,
  createGateMenu,
  driveMenu,
  HINT_Y,
  hitTest,
  KEYS_COLUMN_PITCH,
  KEYS_COLUMN_Y,
  KEYS_COLUMNS,
  KEYS_HINT,
  KEYS_LEFT,
  KEYS_RIGHT,
  KEYS_HEAD_Y,
  litCount,
  meansPlay,
  MIDDLE,
  PAUSE_PLATE_Y,
  plateRect,
  ROW_LEFT,
  ROW_PITCH,
  ROW_RIGHT,
  ROWS,
  ROWS_Y,
  rowReadout,
  SETTINGS_PLATE,
  TITLE_PLAY_Y,
  TITLE_SETTINGS_Y,
  VALUE_LEFT,
  VALUE_MIDDLE,
  type GateMenu,
  type MenuInput,
} from './pausemenu.ts'
import { glyphHeight, hasGlyph, measureText } from './font.ts'
import { plate, PLATES } from './paint.ts'
import { loadSettings, MOUSE_FACTORS, type Settings } from '../save/settings.ts'

const settings = (): Settings => loadSettings({ getItem: () => null, setItem: () => {} })
const idle: MenuInput = { click: null, across: 0, down: 0, confirm: false, back: false }
const rowY = (i: number) => ROWS_Y + i * ROW_PITCH + 3
const rowIndex = (id: string) => ROWS.findIndex((r) => r.id === id)

describe('the pause screen layout', () => {
  it('has the six rows the plan names, in its order', () => {
    expect(ROWS.map((r) => r.id)).toEqual([
      'music',
      'effects',
      'mouse',
      'invert',
      'shake',
      'fullscreen',
    ])
  })

  it('letters everything in the game font and fits it across the picture', () => {
    const lines = [
      CARRY_ON,
      BACK_PLATE,
      SETTINGS_PLATE,
      KEYS_HINT,
      ...ROWS.map((r) => r.name),
      ...KEYS_LEFT,
      ...KEYS_RIGHT,
    ]
    for (const line of lines) {
      expect(
        [...line].filter((ch) => !hasGlyph(ch)),
        line,
      ).toEqual([])
      expect(measureText(line), line).toBeLessThanOrEqual(320 - 16)
    }
  })

  it('lists every key in two columns that neither run together nor leave the picture', () => {
    for (const [c, column] of [KEYS_LEFT, KEYS_RIGHT].entries()) {
      const widest = Math.max(...column.map((line) => measureText(line)))
      expect(KEYS_COLUMNS[c] + widest).toBeLessThan(c === 0 ? KEYS_COLUMNS[1] - 4 : 316)
    }
    const last =
      KEYS_COLUMN_Y + (Math.max(KEYS_LEFT.length, KEYS_RIGHT.length) - 1) * KEYS_COLUMN_PITCH
    expect(last + glyphHeight()).toBeLessThan(HINT_Y)
    expect(HINT_Y + glyphHeight()).toBeLessThanOrEqual(200)
  })

  it('stacks the plate, the rows and the keys without touching', () => {
    const plateBottom = PAUSE_PLATE_Y + 13
    expect(ROWS_Y - 1).toBeGreaterThan(plateBottom)
    const rowsBottom = ROWS_Y + ROWS.length * ROW_PITCH
    expect(KEYS_HEAD_Y).toBeGreaterThanOrEqual(rowsBottom)
    expect(KEYS_COLUMN_Y).toBeGreaterThan(KEYS_HEAD_Y + glyphHeight())
  })

  it('keeps each row name clear of its value', () => {
    for (const row of ROWS) expect(ROW_LEFT + 8 + measureText(row.name)).toBeLessThan(VALUE_LEFT)
  })

  it('has every key of the game written down', () => {
    const all = [...KEYS_LEFT, ...KEYS_RIGHT].join(' ')
    for (const key of [
      'WASD',
      'MOUSE',
      'CLICK',
      'E /',
      'SPACE',
      'SHIFT',
      'ARROWS',
      'ESC',
      '1-5',
      'WHEEL',
      'F ',
      'M ',
      '[ ]',
      'SALT SAW',
      'RUN',
    ]) {
      expect(all, key).toContain(key)
    }
  })
})

describe('where a click lands', () => {
  // A recording canvas: the plate is hit where it is drawn, not where this file thinks.
  const drawn = (text: string, y: number) => {
    const boxes: { x: number; y: number; w: number; h: number }[] = []
    const ctx = {
      fillRect: (x: number, yy: number, w: number, h: number) => boxes.push({ x, y: yy, w, h }),
      fillStyle: '',
    } as unknown as CanvasRenderingContext2D
    plate(ctx, text, MIDDLE, y, PLATES.green)
    return boxes[0]
  }

  it.each([
    [CARRY_ON, PAUSE_PLATE_Y],
    [BACK_PLATE, PAUSE_PLATE_Y],
    [SETTINGS_PLATE, TITLE_SETTINGS_Y],
  ])('takes %s exactly where its plate is painted', (text, y) => {
    expect(plateRect(text, MIDDLE, y)).toEqual(drawn(text, y))
  })

  it('carries on from the pause plate and from nowhere else outside the rows', () => {
    const menu = createGateMenu()
    const r = plateRect(CARRY_ON, MIDDLE, PAUSE_PLATE_Y)
    expect(hitTest('pause', menu, r.x + 2, r.y + 2)).toEqual({ kind: 'plate' })
    expect(hitTest('pause', menu, r.x - 1, r.y + 2)).toBeNull()
    expect(hitTest('pause', menu, 5, 5)).toBeNull()
  })

  it('splits a numeric row into a lower half and a higher half, and takes the name as a selection', () => {
    const menu = createGateMenu()
    const y = rowY(rowIndex('mouse'))
    expect(hitTest('pause', menu, ROW_LEFT + 10, y)).toEqual({
      kind: 'row',
      index: 2,
      direction: 0,
    })
    expect(hitTest('pause', menu, VALUE_LEFT + 2, y)).toEqual({
      kind: 'row',
      index: 2,
      direction: -1,
    })
    expect(hitTest('pause', menu, VALUE_MIDDLE + 2, y)).toEqual({
      kind: 'row',
      index: 2,
      direction: 1,
    })
    expect(hitTest('pause', menu, ROW_RIGHT, y)).toBeNull()
  })

  it('flips a switch from anywhere on its value', () => {
    const menu = createGateMenu()
    for (const id of ['invert', 'shake', 'fullscreen']) {
      const y = rowY(rowIndex(id))
      expect(hitTest('pause', menu, VALUE_LEFT + 2, y)).toMatchObject({ direction: 1 })
      expect(hitTest('pause', menu, VALUE_MIDDLE + 20, y)).toMatchObject({ direction: 1 })
    }
  })

  it('finds no row above the first or below the last', () => {
    const menu = createGateMenu()
    expect(hitTest('pause', menu, VALUE_LEFT + 2, ROWS_Y - 3)).toBeNull()
    expect(hitTest('pause', menu, VALUE_LEFT + 2, ROWS_Y + ROWS.length * ROW_PITCH)).toBeNull()
  })

  it('opens settings from the title plate and plays from a click anywhere else', () => {
    const menu = createGateMenu()
    const r = plateRect(SETTINGS_PLATE, MIDDLE, TITLE_SETTINGS_Y)
    expect(hitTest('title', menu, r.x + 3, r.y + 3)).toEqual({ kind: 'settings' })
    expect(hitTest('title', menu, 10, 10)).toBeNull()
    expect(plateRect(SETTINGS_PLATE, MIDDLE, TITLE_SETTINGS_Y).y).toBeGreaterThan(TITLE_PLAY_Y + 13)
  })
})

describe('driving the pause screen', () => {
  const press = (
    menu: GateMenu,
    s: Settings,
    input: Partial<MenuInput>,
    gate: 'pause' | 'title' = 'pause',
  ) => driveMenu(gate, menu, s, { ...idle, ...input })

  it('starts on the plate, where Enter carries on', () => {
    const menu = createGateMenu()
    expect(meansPlay('pause', menu, null)).toBe(true)
    press(menu, settings(), { down: 1 })
    expect(meansPlay('pause', menu, null)).toBe(false)
  })

  it('moves the light down and up through the plate and six rows, round the ends', () => {
    const menu = createGateMenu()
    const s = settings()
    press(menu, s, { down: 1 })
    expect(menu.lit).toBe(1)
    press(menu, s, { down: 6 })
    expect(menu.lit).toBe(0)
    press(menu, s, { down: -1 })
    expect(menu.lit).toBe(ROWS.length)
  })

  it('changes the lit row with left and right, and says which changed', () => {
    const menu = createGateMenu()
    const s = settings()
    press(menu, s, { down: 1 })
    const music = s.musicVolume
    expect(press(menu, s, { across: 1 }).changed).toBe('music')
    expect(s.musicVolume).toBeCloseTo(music + 0.1, 9)
    press(menu, s, { across: -1 })
    press(menu, s, { across: -1 })
    expect(s.musicVolume).toBeCloseTo(music - 0.1, 9)
  })

  it('does nothing to a setting with left and right while the light is on the plate', () => {
    const s = settings()
    const before = JSON.stringify(s)
    expect(press(createGateMenu(), s, { across: 1 }).changed).toBeNull()
    expect(JSON.stringify(s)).toBe(before)
  })

  it('steps mouse speed up through its table and stops at the top', () => {
    const menu: GateMenu = { page: 'main', lit: 1 + rowIndex('mouse') }
    const s = settings()
    for (let i = 0; i < 12; i++) press(menu, s, { across: 1 })
    expect(s.mouseStep).toBe(MOUSE_FACTORS.length - 1)
    expect(press(menu, s, { across: 1 }).changed).toBeNull()
  })

  it('takes Enter on a number as one step up, and round to the bottom from the top', () => {
    const menu: GateMenu = { page: 'main', lit: 1 + rowIndex('effects') }
    const s = settings()
    expect(s.effectsVolume).toBe(1)
    press(menu, s, { confirm: true })
    expect(s.effectsVolume).toBe(0)
    press(menu, s, { confirm: true })
    expect(s.effectsVolume).toBeCloseTo(0.1, 9)
  })

  it.each([
    ['invert', 'invertLook', false],
    ['shake', 'screenShake', true],
  ] as const)('flips %s with Enter, either arrow, or a click', (id, key, start) => {
    const lit = 1 + rowIndex(id)
    for (const input of [{ confirm: true }, { across: 1 }, { across: -1 }]) {
      const s = settings()
      press({ page: 'main', lit }, s, input)
      expect(s[key], JSON.stringify(input)).toBe(!start)
    }
    const s = settings()
    const result = press(createGateMenu(), s, {
      click: { x: VALUE_LEFT + 4, y: rowY(rowIndex(id)) },
    })
    expect(s[key]).toBe(!start)
    expect(result.changed).toBe(id)
  })

  it('asks for full screen rather than changing a setting', () => {
    const s = settings()
    const before = JSON.stringify(s)
    const result = press({ page: 'main', lit: 1 + rowIndex('fullscreen') }, s, { confirm: true })
    expect(result).toEqual({ changed: null, fullscreen: true })
    expect(JSON.stringify(s)).toBe(before)
  })

  it('moves the light to a row it was clicked on, even on its name', () => {
    const menu = createGateMenu()
    const s = settings()
    const before = JSON.stringify(s)
    press(menu, s, { click: { x: ROW_LEFT + 12, y: rowY(3) } })
    expect(menu.lit).toBe(4)
    expect(JSON.stringify(s)).toBe(before)
  })

  it('carries on from a click on the plate but not from one on empty screen or a row', () => {
    const r = plateRect(CARRY_ON, MIDDLE, PAUSE_PLATE_Y)
    const menu = createGateMenu()
    expect(meansPlay('pause', menu, { x: r.x + 4, y: r.y + 4 })).toBe(true)
    expect(meansPlay('pause', menu, { x: 3, y: 190 })).toBe(false)
    expect(meansPlay('pause', menu, { x: VALUE_LEFT + 2, y: rowY(0) })).toBe(false)
  })

  it('turns a muted music back on with any step on its row', () => {
    const s = settings()
    s.musicVolume = 1
    const menu: GateMenu = { page: 'main', lit: 1 }
    expect(press(menu, s, { across: 1, musicOff: true }).changed).toBe('music')
    expect(press(menu, s, { across: 1 }).changed).toBeNull()
  })
})

describe('driving the title', () => {
  const title = (menu: GateMenu, input: Partial<MenuInput>) =>
    driveMenu('title', menu, settings(), { ...idle, ...input })

  it('plays on a click anywhere but the settings plate', () => {
    expect(meansPlay('title', createGateMenu(), { x: 4, y: 4 })).toBe(true)
    expect(meansPlay('title', createGateMenu(), { x: -1, y: -1 })).toBe(true)
    const r = plateRect(SETTINGS_PLATE, MIDDLE, TITLE_SETTINGS_Y)
    const menu = createGateMenu()
    const click = { x: r.x + 4, y: r.y + 4 }
    expect(meansPlay('title', menu, click)).toBe(false)
    title(menu, { click })
    expect(menu).toEqual({ page: 'settings', lit: 0 })
    expect(meansPlay('title', menu, { x: 4, y: 4 })).toBe(false)
  })

  it('opens settings by arrows and Enter, and comes back with Enter on the top plate or Escape', () => {
    const menu = createGateMenu()
    expect(litCount('title', menu)).toBe(2)
    title(menu, { down: 1 })
    expect(meansPlay('title', menu, null)).toBe(false)
    title(menu, { confirm: true })
    expect(menu).toEqual({ page: 'settings', lit: 0 })
    expect(litCount('title', menu)).toBe(1 + ROWS.length)
    title(menu, { confirm: true })
    expect(menu).toEqual({ page: 'main', lit: 1 })
    title(menu, { confirm: true })
    title(menu, { back: true })
    expect(menu.page).toBe('main')
  })

  it('plays with Enter while the light is on the play plate', () => {
    expect(meansPlay('title', createGateMenu(), null)).toBe(true)
  })

  it('plays from any click or Enter on a death or win screen', () => {
    for (const gate of ['death', 'win'] as const) {
      expect(meansPlay(gate, createGateMenu(), { x: 9, y: 9 })).toBe(true)
      expect(meansPlay(gate, createGateMenu(), null)).toBe(true)
    }
  })

  it('does not let the arrows edit anything on the plain title', () => {
    const menu = createGateMenu()
    expect(title(menu, { across: 1 }).changed).toBeNull()
  })

  it('does not close the settings page on Escape while paused', () => {
    const menu: GateMenu = { page: 'main', lit: 0 }
    expect(driveMenu('pause', menu, settings(), { ...idle, back: true })).toEqual({
      changed: null,
      fullscreen: false,
    })
  })
})

describe('what each row reads', () => {
  const extra = { musicOn: true, fullscreen: false as boolean | null }
  it('shows the music as off when it is muted, whatever the volume', () => {
    expect(rowReadout(settings(), 'music', { ...extra, musicOn: false }).text).toBe('OFF')
    expect(rowReadout(settings(), 'music', extra).text).toBe('30%')
  })

  it('shows today as 1X in the middle of the mouse bar', () => {
    const read = rowReadout(settings(), 'mouse', extra)
    expect(read.text).toBe('1X')
    expect(read.fill).toBe(0.5)
  })

  it('says full screen is not here where the browser has none', () => {
    expect(rowReadout(settings(), 'fullscreen', { ...extra, fullscreen: null }).text).toBe(
      'NOT HERE',
    )
  })
})

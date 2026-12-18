import { PLATE_HEIGHT, plateWidth } from './paint.ts'
import {
  mouseLabel,
  stepMouse,
  stepVolume,
  volumePercent,
  type Settings,
} from '../save/settings.ts'

/**
 * The settings screen shared by the pause screen and the title's SETTINGS AND
 * KEYS page: what its rows are, how the light moves, where a click lands and
 * what a step on each row does. Pure, so it is tested without a canvas; the
 * painting is `gate.ts`'s and reads the same layout constants.
 */

export type RowId = 'music' | 'effects' | 'mouse' | 'invert' | 'shake' | 'fullscreen'

export const ROWS: readonly { id: RowId; name: string }[] = [
  { id: 'music', name: 'MUSIC VOLUME' },
  { id: 'effects', name: 'EFFECTS VOLUME' },
  { id: 'mouse', name: 'MOUSE SPEED' },
  { id: 'invert', name: 'INVERT LOOK' },
  { id: 'shake', name: 'SCREEN SHAKE' },
  { id: 'fullscreen', name: 'FULL SCREEN' },
]

/** Words the title and pause plates carry. */
export const PAUSE_WORDS = 'PAUSED'
export const CARRY_ON = 'CLICK TO CARRY ON'
export const SETTINGS_PLATE = 'SETTINGS AND KEYS'
export const SETTINGS_WORDS = 'SETTINGS'
export const BACK_PLATE = 'BACK TO THE TITLE'

export const KEYS_LEFT = [
  'WASD MOVE',
  'MOUSE LOOK',
  'CLICK FIRE',
  'E / SPACE OPEN DOORS',
  'SHIFT RUN',
  'ESC PAUSE',
]
export const KEYS_RIGHT = [
  '1-5 CHOOSE A GUN',
  'WHEEL SWAP GUNS',
  'F SALT SAW',
  'M MUSIC ON OR OFF',
  '[ ] MUSIC VOLUME',
  'ARROWS WALK AND TURN',
]
export const KEYS_HINT = 'ARROWS MOVE AND CHANGE · ENTER TAKES'

/** Where things sit on the 320x200 picture. */
export const MIDDLE = 160
export const PAUSE_PLATE_Y = 40
export const ROWS_Y = 58
export const ROW_PITCH = 10
export const ROW_LEFT = 40
export const ROW_RIGHT = 280
/** Where a row's value starts, and where the minus half ends and the plus half begins. */
export const VALUE_LEFT = 176
export const VALUE_MIDDLE = 228
export const KEYS_HEAD_Y = 124
export const KEYS_COLUMN_Y = 134
export const KEYS_COLUMN_PITCH = 8
export const KEYS_COLUMNS = [24, 176]
export const HINT_Y = 188
/** The title's two plates. */
export const TITLE_PLAY_Y = 103
export const TITLE_SETTINGS_Y = 118

export interface GateMenu {
  /** The title has a plain page and a settings page; pause is all one page. */
  page: 'main' | 'settings'
  /** 0 is the plate; on a settings screen 1.. are `ROWS`. */
  lit: number
}

export const createGateMenu = (): GateMenu => ({ page: 'main', lit: 0 })

/** How many things the light can rest on. */
export function litCount(gate: 'title' | 'pause', menu: GateMenu): number {
  if (gate === 'title' && menu.page === 'main') return 2
  return 1 + ROWS.length
}

/** Move the light one place, round the ends. */
export function moveLit(menu: GateMenu, count: number, direction: -1 | 1): void {
  menu.lit = (menu.lit + direction + count) % count
}

export interface Rect {
  x: number
  y: number
  w: number
  h: number
}

/** Exactly where `paint.plate` draws a plate, so a click on it and the plate agree. */
export function plateRect(text: string, middle: number, y: number): Rect {
  const w = plateWidth(text)
  return { x: Math.round(middle - w / 2), y, w, h: PLATE_HEIGHT }
}

const inside = (r: Rect, x: number, y: number) =>
  x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h

export type Hit =
  { kind: 'plate' } | { kind: 'settings' } | { kind: 'row'; index: number; direction: -1 | 0 | 1 }

/** What a click at (x, y) is on, or null for nothing a plate or row owns. */
export function hitTest(gate: 'title' | 'pause', menu: GateMenu, x: number, y: number): Hit | null {
  if (gate === 'title' && menu.page === 'main') {
    return inside(plateRect(SETTINGS_PLATE, MIDDLE, TITLE_SETTINGS_Y), x, y)
      ? { kind: 'settings' }
      : null
  }
  const plate = gate === 'pause' ? CARRY_ON : BACK_PLATE
  if (inside(plateRect(plate, MIDDLE, PAUSE_PLATE_Y), x, y)) return { kind: 'plate' }
  if (x < ROW_LEFT || x >= ROW_RIGHT) return null
  const index = Math.floor((y - (ROWS_Y - 1)) / ROW_PITCH)
  if (index < 0 || index >= ROWS.length || y < ROWS_Y - 1) return null
  const id = ROWS[index].id
  if (x < VALUE_LEFT) return { kind: 'row', index, direction: 0 }
  if (id === 'invert' || id === 'shake' || id === 'fullscreen') {
    return { kind: 'row', index, direction: 1 }
  }
  return { kind: 'row', index, direction: x < VALUE_MIDDLE ? -1 : 1 }
}

/**
 * Take one step on a row. A toggle flips whichever way it is pushed. The
 * numbers stop at their ends, except that Enter (`wrap`) goes round from the
 * top to the bottom so a keyboard has a way back without the arrows.
 * Returns whether anything moved. Full screen is the browser's and not here.
 */
export function adjust(settings: Settings, id: RowId, direction: -1 | 1, wrap = false): boolean {
  switch (id) {
    case 'music': {
      const next =
        wrap && settings.musicVolume >= 1 && direction === 1
          ? 0
          : stepVolume(settings.musicVolume, direction)
      const moved = next !== settings.musicVolume
      settings.musicVolume = next
      return moved
    }
    case 'effects': {
      const next =
        wrap && settings.effectsVolume >= 1 && direction === 1
          ? 0
          : stepVolume(settings.effectsVolume, direction)
      const moved = next !== settings.effectsVolume
      settings.effectsVolume = next
      return moved
    }
    case 'mouse': {
      const top = stepMouse(Number.MAX_SAFE_INTEGER, 1)
      const next =
        wrap && settings.mouseStep >= top && direction === 1
          ? 0
          : stepMouse(settings.mouseStep, direction)
      const moved = next !== settings.mouseStep
      settings.mouseStep = next
      return moved
    }
    case 'invert':
      settings.invertLook = !settings.invertLook
      return true
    case 'shake':
      settings.screenShake = !settings.screenShake
      return true
    case 'fullscreen':
      return false
  }
}

/** What each row reads, and how full its bar is (null for a switch). */
export function rowReadout(
  settings: Settings,
  id: RowId,
  extra: { musicOn: boolean; fullscreen: boolean | null },
): { text: string; fill: number | null } {
  switch (id) {
    case 'music':
      return extra.musicOn
        ? { text: `${volumePercent(settings.musicVolume)}%`, fill: settings.musicVolume }
        : { text: 'OFF', fill: 0 }
    case 'effects':
      return { text: `${volumePercent(settings.effectsVolume)}%`, fill: settings.effectsVolume }
    case 'mouse': {
      const top = stepMouse(Number.MAX_SAFE_INTEGER, 1)
      return {
        text: mouseLabel(settings.mouseStep),
        fill: Math.min(top, Math.max(0, settings.mouseStep)) / top,
      }
    }
    case 'invert':
      return { text: settings.invertLook ? 'ON' : 'OFF', fill: null }
    case 'shake':
      return { text: settings.screenShake ? 'ON' : 'OFF', fill: null }
    case 'fullscreen':
      return {
        text: extra.fullscreen === null ? 'NOT HERE' : extra.fullscreen ? 'ON' : 'OFF',
        fill: null,
      }
  }
}

export interface MenuInput {
  click: { x: number; y: number } | null
  /** Net presses of left (negative) and right, and up (negative) and down. */
  across: number
  down: number
  confirm: boolean
  back: boolean
  /** The music is muted, so a step on its row turns it back on. */
  musicOff?: boolean
}

export interface MenuResult {
  /** The row a setting was changed on, for the caller to apply and save. */
  changed: RowId | null
  /** The full screen row was taken. */
  fullscreen: boolean
}

/**
 * Whether a click at `click` (or Enter, for null) takes the mouse and plays.
 * `Input` asks this inside the event handler, because WebKit only gives a
 * pointer lock to a request made there. Anything on the settings page, a row or
 * the title's settings plate is not play.
 */
export function meansPlay(
  gate: 'title' | 'pause' | 'death' | 'win',
  menu: GateMenu,
  click: { x: number; y: number } | null,
): boolean {
  if (gate === 'death' || gate === 'win') return true
  if (click === null) return gate === 'pause' || menu.page === 'main' ? menu.lit === 0 : false
  const hit = hitTest(gate, menu, click.x, click.y)
  if (gate === 'pause') return hit?.kind === 'plate'
  return menu.page === 'main' && hit === null
}

/**
 * One frame of the title's or the pause screen's controls, by mouse or by
 * arrows and Enter. Moves the light and edits `settings`; everything outside
 * the menu (the mouse, the browser, the disk) is for the caller to do from
 * what comes back.
 */
export function driveMenu(
  gate: 'title' | 'pause',
  menu: GateMenu,
  settings: Settings,
  input: MenuInput,
): MenuResult {
  const out: MenuResult = { changed: null, fullscreen: false }
  const count = litCount(gate, menu)

  for (let i = 0; i < Math.abs(input.down); i++) moveLit(menu, count, input.down > 0 ? 1 : -1)

  const take = (index: number, direction: -1 | 1, wrap: boolean) => {
    const row = ROWS[index]
    if (row.id === 'fullscreen') out.fullscreen = true
    else if (row.id === 'music' && input.musicOff) {
      adjust(settings, row.id, direction, wrap)
      out.changed = 'music'
    } else if (adjust(settings, row.id, direction, wrap)) out.changed = row.id
  }
  const press = (kind: 'plate' | 'settings') => {
    if (kind === 'settings') {
      menu.page = 'settings'
      menu.lit = 0
    } else if (gate === 'title') {
      menu.page = 'main'
      menu.lit = 1
    }
  }

  const onSettingsList = !(gate === 'title' && menu.page === 'main')
  if (input.across !== 0 && onSettingsList && menu.lit > 0) {
    take(menu.lit - 1, input.across > 0 ? 1 : -1, false)
  }
  if (input.confirm) {
    if (!onSettingsList) {
      if (menu.lit === 1) press('settings')
    } else if (menu.lit === 0) press('plate')
    else take(menu.lit - 1, 1, true)
  }
  if (input.back && gate === 'title' && menu.page === 'settings') {
    menu.page = 'main'
    menu.lit = 1
  }

  if (input.click) {
    const hit = hitTest(gate, menu, input.click.x, input.click.y)
    if (hit?.kind === 'settings') press('settings')
    else if (hit?.kind === 'plate') press('plate')
    else if (hit?.kind === 'row') {
      menu.lit = hit.index + 1
      if (hit.direction !== 0) take(hit.index, hit.direction, false)
    }
  }
  return out
}

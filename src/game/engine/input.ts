/**
 * Keyboard + pointer-lock mouse look, behind a click-to-play gate.
 *
 * The gate is not decoration. Both requestPointerLock and AudioContext need a
 * user gesture, and a page that calls either on load gets a console warning
 * and silence -- so the same click that starts the game is what unlocks sound
 * later. Anything that needs a gesture hangs off `onEngage`.
 *
 * Key state is tracked by KeyboardEvent.code, not .key: code is the physical
 * key, so WASD keeps working on AZERTY and Dvorak instead of turning into
 * ZQSD.
 */

export type Action =
  | 'forward'
  | 'back'
  | 'left'
  | 'right'
  | 'turnLeft'
  | 'turnRight'
  | 'use'
  | 'fire'
  | 'run'
  | 'melee'
  | 'mute'
  | 'louder'
  | 'quieter'
  | 'developer'
  | 'menu'
  | 'confirm'
  | 'screenshot'
  | 'back'

/**
 * The part of `Input` the player controller actually reads.
 *
 * Named so the controller can be driven by something that is not a browser --
 * the players in `sim/` walk whole levels using the real movement and collision
 * code, and they cannot construct an `Input` because that one wants a canvas and
 * pointer lock. `Input` satisfies this structurally; nothing has to declare that
 * it implements it.
 */
export interface PlayerInput {
  isDown(action: Action): boolean
  consumeLook(): { yaw: number; pitch: number }
}

const BINDINGS: Record<string, Action> = {
  KeyW: 'forward',
  ArrowUp: 'forward',
  KeyS: 'back',
  ArrowDown: 'back',
  KeyA: 'left',
  KeyD: 'right',
  ArrowLeft: 'turnLeft',
  ArrowRight: 'turnRight',
  KeyE: 'use',
  Space: 'use',
  KeyF: 'melee',
  KeyM: 'mute',
  BracketRight: 'louder',
  BracketLeft: 'quieter',
  Equal: 'louder',
  Minus: 'quieter',
  Backquote: 'developer',
  Tab: 'menu',
  Enter: 'confirm',
  NumpadEnter: 'confirm',
  KeyP: 'screenshot',
  ShiftLeft: 'run',
  ShiftRight: 'run',
}

/**
 * How long Chrome refuses a pointer lock after the player's Escape, in
 * milliseconds (`kEffectiveUserEscapeDuration` in Chromium's
 * pointer_lock_controller.cc is 1.25 s), and a hair more for the lock's own
 * release to be seen after the press that caused it.
 */
export const LOCK_REFUSED_MS = 1300

/** Whether a lock asked for now has a chance, `released` being when the last one ended. */
export const lockReady = (now: number, released: number): boolean =>
  now - released >= LOCK_REFUSED_MS

/**
 * The turn one mouse movement makes. Invert flips the vertical alone: mouse
 * up then looks down. Pitch is positive UP, so moving the mouse down (positive
 * `movementY`) lowers it by default.
 */
export function lookDelta(
  movementX: number,
  movementY: number,
  sensitivity: number,
  invert: boolean,
): { yaw: number; pitch: number } {
  return {
    yaw: -movementX * sensitivity,
    pitch: (invert ? 1 : -1) * movementY * sensitivity,
  }
}

const UP = { across: 0, down: -1 }
const DOWN = { across: 0, down: 1 }
const LEFT = { across: -1, down: 0 }
const RIGHT = { across: 1, down: 0 }

/**
 * Where a key moves the light on a menu or the perk cards. By key rather than
 * by action, because the left and right arrows do nothing in play.
 */
const STEPS: Record<string, { across: number; down: number }> = {
  KeyW: UP,
  ArrowUp: UP,
  KeyS: DOWN,
  ArrowDown: DOWN,
  KeyA: LEFT,
  ArrowLeft: LEFT,
  KeyD: RIGHT,
  ArrowRight: RIGHT,
}

/** Radians a second the arrow keys turn the view. */
export const TURN_RATE = 2.2

/**
 * Wheel pixels that make one weapon step, and the quiet after which the next
 * gesture starts. A trackpad flick sends dozens of events, decaying over most
 * of a second with gaps of about 16 ms, so it stays one gesture; a notched
 * wheel's click sends one event of 100 or so and is one gesture each.
 */
export const WHEEL_STEP = 40
export const WHEEL_GAP_MS = 80

export class Input {
  /** Actions held, and by which physical keys: letting go of W must not stop Up. */
  private readonly held = new Set<Action>()
  private readonly keysFor = new Map<Action, Set<string>>()
  private wheelSum = 0
  private wheelSpent = false
  private lastWheelAt = -Infinity
  /** Mouse movement accumulated since the last consume(), in radians. */
  private yawDelta = 0
  private pitchDelta = 0
  private engaged = false

  /** Radians of look per pixel of mouse movement. */
  sensitivity = 0.0022
  invertLook = false
  /**
   * Whether a click (its place on the 320x200 picture, or null for Enter) means
   * play. Asked inside the event handler so the lock is requested there: WebKit
   * refuses a request made outside a user gesture, and a frame callback is one.
   */
  meansPlay: ((click: { x: number; y: number } | null) => boolean) | null = null
  private clicked: { x: number; y: number } | null = null
  /** When the lock last ended, and whether a click is waiting for one to be possible. */
  private released = Number.NEGATIVE_INFINITY
  private lockWanted = false
  private backPressed = false

  /** Weapon slots pressed since the last consume, in order. */
  private readonly slotQueue: number[] = []
  /** Net wheel notches since the last consume. */
  private wheelDelta = 0
  /** Set on the press edge of the use key, cleared when consumed. */
  private usePressed = false
  /** Same, for the melee key. */
  private meleePressed = false
  /** Same, for the music toggle. */
  private mutePressed = false
  /** Same, for the developer mode keys. */
  private developerPressed = false
  private menuPressed = false
  private confirmPressed = false
  /** Net presses of the `STEPS` keys since the last consume. */
  private steps = { across: 0, down: 0 }
  /** The one whose repeats count: the last pressed since `clearSteps`. */
  private stepping: string | null = null
  private screenshotPressed = false
  /** Net volume notches since the last consume. */
  private volumeDelta = 0

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly onEngage?: () => void,
  ) {
    window.addEventListener('keydown', this.onKeyDown)
    window.addEventListener('keyup', this.onKeyUp)
    window.addEventListener('blur', this.onBlur)
    document.addEventListener('pointerlockchange', this.onLockChange)
    document.addEventListener('mousemove', this.onMouseMove)
    // On window, not the canvas: the title screen asks for a click, and one on
    // the black bars beside the picture counts.
    window.addEventListener('mousedown', this.onMouseDown)
    window.addEventListener('mouseup', this.onMouseUp)
    window.addEventListener('wheel', this.onWheel, { passive: true })
    window.addEventListener('contextmenu', this.onContextMenu)
    document.addEventListener('pointerlockerror', this.onLockError)
  }

  /** The press of the mouse button since the last call, where the picture was under it. */
  consumeClick(): { x: number; y: number } | null {
    const out = this.clicked
    this.clicked = null
    return out
  }

  /** True once per press of Escape, which a locked mouse never delivers. */
  consumeBack(): boolean {
    const out = this.backPressed
    this.backPressed = false
    return out
  }

  /** Whether a lock asked for now has a chance of being given. */
  get canLock(): boolean {
    return lockReady(performance.now(), this.released)
  }

  /**
   * Take the mouse, as soon as the browser will give it.
   *
   * Chrome refuses a lock for a moment after Escape, so an early ask is kept
   * and made by `tick`. A refusal is caught and forgotten: the next click asks
   * again, and nothing here may throw into the loop.
   */
  requestLock(): void {
    this.lockWanted = true
    this.tick()
  }

  /** Make the lock a click asked for, once it can work. Call every frame. */
  tick(): void {
    if (!this.lockWanted || this.engaged || !this.canLock) return
    this.lockWanted = false
    try {
      const asked = this.canvas.requestPointerLock() as unknown
      if (asked instanceof Promise) asked.catch(() => {})
    } catch {
      // Refused outright: the player clicks again.
    }
  }

  get isEngaged() {
    return this.engaged
  }

  isDown(action: Action) {
    return this.held.has(action)
  }

  /**
   * Drop the fire flag without waiting for mouseup.
   *
   * Semi-automatic weapons call this after a shot so holding the button does
   * not autofire. Without it, `isDown('fire')` stays true for as long as the
   * button is held and the only thing limiting the rate is the cooldown --
   * which turns every weapon into a full-auto one.
   */
  releaseFire(): void {
    this.held.delete('fire')
  }

  /** Turn the view by the arrow keys held for `dt` seconds; the next `consumeLook` returns it. */
  applyTurn(dt: number): void {
    const turn = (this.held.has('turnLeft') ? 1 : 0) - (this.held.has('turnRight') ? 1 : 0)
    this.yawDelta += turn * TURN_RATE * dt
  }

  /** Returns look deltas accumulated since the last call, and resets them. */
  consumeLook(): { yaw: number; pitch: number } {
    const out = { yaw: this.yawDelta, pitch: this.pitchDelta }
    this.yawDelta = 0
    this.pitchDelta = 0
    return out
  }

  /** Weapon slot keys pressed since the last call, oldest first. */
  consumeSlots(): number[] {
    return this.slotQueue.splice(0, this.slotQueue.length)
  }

  /** Net weapon-cycle notches since the last call. */
  consumeWheel(): number {
    const out = this.wheelDelta
    this.wheelDelta = 0
    return out
  }

  /**
   * True once per physical press of the use key.
   *
   * An edge rather than `isDown('use')`, because the OS repeats keydown while
   * a key is held: a level-triggered use would fire sixty times a second at a
   * door, and once secrets are counted that is sixty attempts on the same one.
   */
  consumeUse(): boolean {
    const out = this.usePressed
    this.usePressed = false
    return out
  }

  /** True once per physical press of the melee key. */
  consumeMelee(): boolean {
    const out = this.meleePressed
    this.meleePressed = false
    return out
  }

  /** True once per physical press of the music key. */
  consumeMute(): boolean {
    const out = this.mutePressed
    this.mutePressed = false
    return out
  }

  /** True once per physical press of the developer mode key. */
  consumeDeveloper(): boolean {
    const out = this.developerPressed
    this.developerPressed = false
    return out
  }

  /** True once per physical press of the developer menu key. */
  consumeMenu(): boolean {
    const out = this.menuPressed
    this.menuPressed = false
    return out
  }

  /** True once per physical press of Enter. */
  consumeConfirm(): boolean {
    const out = this.confirmPressed
    this.confirmPressed = false
    return out
  }

  /** Net WASD and arrow presses since the last call. Repeats count, so holding a key slides. */
  consumeSteps(): { across: number; down: number } {
    const out = this.steps
    this.steps = { across: 0, down: 0 }
    return out
  }

  /**
   * Drop any steps waiting, and the repeats of a key already down: one held to
   * walk as a menu or the perk cards open must not go on to move the light.
   */
  clearSteps(): void {
    this.steps = { across: 0, down: 0 }
    this.stepping = null
  }

  /** True once per physical press of the screenshot key. */
  consumeScreenshot(): boolean {
    const out = this.screenshotPressed
    this.screenshotPressed = false
    return out
  }

  /**
   * Net volume notches since the last call. Positive is louder.
   *
   * Accumulated rather than latched to one press, because this is the one
   * binding where key repeat is wanted: holding the key should walk the volume
   * rather than move it once and stop.
   */
  consumeVolume(): number {
    const out = this.volumeDelta
    this.volumeDelta = 0
    return out
  }

  private onWheel = (e: WheelEvent) => {
    if (!this.engaged) return
    // Sideways scrolling is a trackpad's other axis, not a weapon change.
    if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) return
    const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1
    if (e.timeStamp - this.lastWheelAt > WHEEL_GAP_MS) {
      this.wheelSum = 0
      this.wheelSpent = false
    }
    this.lastWheelAt = e.timeStamp
    if (this.wheelSpent) return
    this.wheelSum += e.deltaY * unit
    if (Math.abs(this.wheelSum) >= WHEEL_STEP) {
      this.wheelDelta += this.wheelSum > 0 ? 1 : -1
      this.wheelSpent = true
    }
  }

  /** In play the right button is not for the browser's menu. */
  private onContextMenu = (e: Event) => {
    if (this.engaged) e.preventDefault()
  }

  private onKeyDown = (e: KeyboardEvent) => {
    // Cmd and Ctrl chords are the browser's (find, print, zoom), never the game's.
    if (e.metaKey || e.ctrlKey) return
    if ((e.code === 'Enter' || e.code === 'NumpadEnter') && !this.engaged && !e.repeat) {
      if (this.meansPlay?.(null)) this.requestLock()
    }
    // Left alone, so Escape still leaves full screen.
    if (e.code === 'Escape') {
      if (!e.repeat) this.backPressed = true
      return
    }
    // Digit1..Digit9 select a weapon slot. Queued rather than held, because a
    // tap between two frames must not be lost.
    const digit = /^Digit([1-9])$/.exec(e.code)
    if (digit) {
      e.preventDefault()
      this.slotQueue.push(Number(digit[1]))
      return
    }

    const step = STEPS[e.code]
    if (step) {
      e.preventDefault()
      if (!e.repeat) this.stepping = e.code
      if (this.stepping === e.code) {
        this.steps.across += step.across
        this.steps.down += step.down
      }
    }

    const action = BINDINGS[e.code]
    if (!action) return
    // Space and the arrows scroll the page otherwise, which fights the canvas.
    e.preventDefault()
    // Latched before the add, so `held` still lacks the action on a genuine
    // first press and already has it on every auto-repeat.
    // Volume is read on every keydown INCLUDING the OS repeats, so holding it
    // slides. The use and melee keys latch on the press edge only.
    if (action === 'louder') this.volumeDelta++
    else if (action === 'quieter') this.volumeDelta--
    else if (!this.held.has(action)) {
      if (action === 'use') this.usePressed = true
      if (action === 'melee') this.meleePressed = true
      if (action === 'mute') this.mutePressed = true
      if (action === 'developer') this.developerPressed = true
      if (action === 'menu') this.menuPressed = true
      if (action === 'confirm') this.confirmPressed = true
      if (action === 'screenshot') this.screenshotPressed = true
    }
    this.hold(action, e.code)
  }

  private onKeyUp = (e: KeyboardEvent) => {
    const action = BINDINGS[e.code]
    if (!action) return
    const keys = this.keysFor.get(action)
    keys?.delete(e.code)
    if (!keys || keys.size === 0) this.held.delete(action)
  }

  private hold(action: Action, code: string): void {
    this.held.add(action)
    let keys = this.keysFor.get(action)
    if (!keys) this.keysFor.set(action, (keys = new Set()))
    keys.add(code)
  }

  /**
   * Alt-tabbing away mid-strafe otherwise leaves that key stuck down: the
   * keyup fires on whatever window has focus, never on this one, and the
   * player returns to a character walking into a wall on their own.
   */
  private onBlur = () => {
    this.releaseAll()
    this.slotQueue.length = 0
    this.wheelDelta = 0
    this.wheelSum = 0
    this.usePressed = false
    this.meleePressed = false
    this.mutePressed = false
    this.developerPressed = false
    this.menuPressed = false
    this.confirmPressed = false
    this.clearSteps()
    this.screenshotPressed = false
    this.volumeDelta = 0
  }

  private releaseAll(): void {
    this.held.clear()
    this.keysFor.clear()
  }

  private onMouseDown = (e: MouseEvent) => {
    if (!this.engaged) {
      // What the click means is the caller's: a plate, a row, or just play.
      const at = this.overPicture(e.clientX, e.clientY)
      this.clicked = at ?? { x: -1, y: -1 }
      if (this.meansPlay?.(this.clicked)) this.requestLock()
      return
    }
    this.held.add('fire')
  }

  private onMouseUp = () => {
    this.held.delete('fire')
  }

  private onLockChange = () => {
    const nowEngaged = document.pointerLockElement === this.canvas
    const engaging = nowEngaged && !this.engaged
    const wasEngaged = this.engaged

    // State first, callback second, and the callback cannot throw out of here.
    //
    // `onEngage` is where everything that needs a user gesture happens --
    // unlocking audio, starting the music -- and it used to run BEFORE
    // `engaged` was set. So anything that threw in there left `engaged` false
    // for good: pointer lock held, mouse captured, and the loop bailing out
    // every frame to put the click-to-play gate back up. The game looked like
    // the button had simply stopped working, and no amount of clicking fixed
    // it because the lock was already taken.
    //
    // Input's job is input. It must not be taken down by something that
    // merely wanted to know when input started.
    this.engaged = nowEngaged
    if (nowEngaged) {
      this.lockWanted = false
      this.clicked = null
    } else {
      this.backPressed = false
    }
    if (!nowEngaged && wasEngaged) this.released = performance.now()
    if (!nowEngaged) {
      this.releaseAll()
      this.usePressed = false
      this.meleePressed = false
      this.mutePressed = false
      this.developerPressed = false
      this.menuPressed = false
      this.confirmPressed = false
      this.clearSteps()
      this.screenshotPressed = false
      this.volumeDelta = 0
    }

    if (engaging) {
      try {
        this.onEngage?.()
      } catch (error) {
        console.error('engage handler failed; carrying on without it', error)
      }
    }
  }

  private onMouseMove = (e: MouseEvent) => {
    if (!this.engaged) return
    const look = lookDelta(e.movementX, e.movementY, this.sensitivity, this.invertLook)
    this.yawDelta += look.yaw
    this.pitchDelta += look.pitch
  }

  /** A window position as a pixel of the 320x200 picture, or null off it. */
  private overPicture(clientX: number, clientY: number): { x: number; y: number } | null {
    const box = this.canvas.getBoundingClientRect()
    if (box.width === 0 || box.height === 0) return null
    const x = ((clientX - box.left) / box.width) * 320
    const y = ((clientY - box.top) / box.height) * 200
    return x < 0 || y < 0 || x >= 320 || y >= 200 ? null : { x, y }
  }

  /** Nothing about asking is an error worth stopping for. */
  private onLockError = () => {
    this.lockWanted = false
  }

  dispose() {
    window.removeEventListener('keydown', this.onKeyDown)
    window.removeEventListener('keyup', this.onKeyUp)
    window.removeEventListener('blur', this.onBlur)
    document.removeEventListener('pointerlockchange', this.onLockChange)
    document.removeEventListener('mousemove', this.onMouseMove)
    document.removeEventListener('pointerlockerror', this.onLockError)
    window.removeEventListener('mousedown', this.onMouseDown)
    window.removeEventListener('mouseup', this.onMouseUp)
    window.removeEventListener('wheel', this.onWheel)
    window.removeEventListener('contextmenu', this.onContextMenu)
  }
}

/**
 * Movement intent as a normalised vector in local space (x = strafe right,
 * z = forward). Pure so the diagonal case is a test: without normalising,
 * holding forward+strafe moves you 1.41x faster than forward alone, which is
 * the original Quake strafe-running bug and trivial to reintroduce.
 */
export function moveVector(held: (a: Action) => boolean): { x: number; z: number } {
  let x = (held('right') ? 1 : 0) - (held('left') ? 1 : 0)
  let z = (held('forward') ? 1 : 0) - (held('back') ? 1 : 0)
  const len = Math.hypot(x, z)
  if (len > 1) {
    x /= len
    z /= len
  }
  return { x, z }
}

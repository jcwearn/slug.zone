import * as THREE from 'three'
import { Hud, type CountLabel } from './hud.ts'
import { plateWidth } from './paint.ts'
import { MessageLine, NO_NOTICE, PROMPT_Y, type Notice } from './message.ts'
import { DevScreen } from './devscreen.ts'
import { GateScreen, type Gate, type MenuView } from './gate.ts'
import { Intermission, type Outro } from './intermission.ts'
import { Minimap } from './minimap.ts'
import type { PerkChoice } from './perkchoice.ts'
import { RunPlate } from './runplate.ts'
import { PerkScreen } from './perkscreen.ts'
import type { Tally } from './tally.ts'
import type { DevMenu } from '../developer.ts'
import type { RunSummary } from '../run.ts'
import type { Explored } from '../world/explored.ts'
import type { Level } from '../world/level.ts'
import type { PlayerHealth } from '../player/health.ts'
import type { SprintState } from '../player/sprint.ts'
import type { Arsenal } from '../weapons/arsenal.ts'
import { FaceSheet, type Expression } from './face.ts'

/**
 * Where the two lines of an open crate sit: side by side along the foot of the picture, just above the
 * status bar, so neither covers the item hovering over the box or the plate on its front.
 */
export const CRATE_LINES_Y = 0.275
/** Pixels between the two lines of an open crate, in the 320-wide picture. */
const CRATE_GAP = 8

/**
 * The screen-space layer: the status bar, the message plates, the full-screen
 * screens and the damage flash.
 *
 * Orthographic over 0..1 in both axes, so positions read as fractions of the
 * screen and nothing has to know the render target's pixel size.
 */
export class ScreenLayer {
  readonly scene = new THREE.Scene()
  /**
   * Drawn before the weapon rather than over it: the automap's frame and
   * backing are solid, and would cut the top off whatever reaches that corner.
   */
  readonly behind = new THREE.Scene()
  readonly camera = new THREE.OrthographicCamera(0, 1, 1, 0, -1, 1)

  // One sheet for every portrait on screen, decoded once.
  private readonly faces = new FaceSheet()
  /** What belongs to play: put away while a whole screen is up over it. */
  private readonly play = new THREE.Group()
  private readonly hud = new Hud(this.faces)
  private readonly message = new MessageLine()
  private readonly prompt = new MessageLine(PROMPT_Y)
  private readonly run = new RunPlate()
  private readonly take = new MessageLine(CRATE_LINES_Y)
  private readonly trade = new MessageLine(CRATE_LINES_Y)
  private readonly intermission = new Intermission(this.faces)
  private readonly gate = new GateScreen(this.faces)
  private readonly perks = new PerkScreen()
  private readonly developer = new DevScreen()
  private readonly minimap: Minimap
  private readonly flash: THREE.Mesh
  private readonly flashMaterial: THREE.MeshBasicMaterial

  constructor(level: Level) {
    this.minimap = new Minimap(level)
    this.behind.add(this.minimap.mesh)
    this.play.add(
      this.hud.mesh,
      this.message.mesh,
      this.prompt.mesh,
      this.run.mesh,
      this.take.mesh,
      this.trade.mesh,
    )
    this.scene.add(this.play)
    this.scene.add(this.intermission.mesh)
    this.scene.add(this.perks.mesh)
    this.scene.add(this.developer.mesh)
    this.scene.add(this.gate.mesh)

    // Full-screen red wash, additive so it tints rather than covers -- an
    // opaque overlay at any real strength hides the thing that is hitting you,
    // which is the worst possible moment to lose the picture.
    this.flashMaterial = new THREE.MeshBasicMaterial({
      color: 0xd02010,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthTest: false,
      depthWrite: false,
    })
    this.flash = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), this.flashMaterial)
    this.flash.position.set(0.5, 0.5, 0)
    this.flash.renderOrder = -1
    this.scene.add(this.flash)
  }

  update(
    health: PlayerHealth,
    arsenal: Arsenal,
    expression: Expression = 'neutral',
    notice: Notice = NO_NOTICE,
    prompt: Notice = NO_NOTICE,
    clutches: number | null = null,
    label: CountLabel = 'CLUTCHES',
  ): void {
    this.hud.update(health, arsenal, expression, clutches, label)
    this.message.update(notice)
    this.prompt.update(prompt)
    // Capped well below 1: the flash should read as being hit, not as a
    // screen transition.
    this.flashMaterial.opacity = Math.min(0.55, health.painFlash * 0.55)
    this.flash.visible = this.flashMaterial.opacity > 0.002
  }

  /** A perk has just done something: its mark lights. */
  lightMark(id: string): void {
    this.hud.lightMark(id)
  }

  tickMarks(dt: number): void {
    this.hud.tickMarks(dt)
  }

  /** The sprint meter's RUN plate; put away when full, and while a crate's lines are up. */
  showRun(sprint: SprintState, crateLinesUp: boolean): void {
    this.run.update(sprint, crateLinesUp)
  }

  /** The two lines at an open crate: take it, and give it up. Empty text puts one away. */
  showCrate(take: Notice = NO_NOTICE, trade: Notice = NO_NOTICE): void {
    this.take.update(take)
    this.trade.update(trade)
    // One line sits in the middle; two sit side by side as a pair, the pair itself centred.
    const wide = (n: Notice) => plateWidth(n.text, n.kind === 'use')
    if (trade.text && take.text) {
      const total = wide(take) + CRATE_GAP + wide(trade)
      const left = (320 - total) / 2
      this.take.setX(left + wide(take) / 2)
      this.trade.setX(left + wide(take) + CRATE_GAP + wide(trade) / 2)
    } else {
      this.take.setX(160)
      this.trade.setX(160)
    }
  }

  /**
   * The automap. Hidden behind the tally, which covers the whole screen.
   */
  updateMinimap(
    level: Level,
    explored: Explored,
    x: number,
    z: number,
    yaw: number,
    charted: number,
    clutches: readonly { x: number; z: number }[] = [],
    cleared: ReadonlySet<number> | null = null,
  ): void {
    this.minimap.update(level, explored, x, z, yaw, charted, clutches, cleared)
  }

  /** Wipe the map for a fresh run. */
  clearMinimap(): void {
    this.minimap.invalidate()
  }

  /**
   * The level-complete tally, over everything else.
   *
   * Takes the tally OR null, and null hides it. Visibility is then a property
   * of whether a run has finished rather than something two call sites have to
   * remember to keep in step -- which they did not: restarting from the tally
   * nulled it and then fell through to this method, which turned the overlay
   * back on before throwing on the null it had just been handed.
   */
  showTally(levelName: string, tally: Tally | null, outro: Outro, bucket: number): void {
    if (!tally) {
      this.hideTally()
      return
    }
    this.intermission.show(levelName, tally, outro, bucket)
    this.cover()
  }

  /** The title, pause, death or win screen over everything, or null for none. */
  showGate(
    gate: Gate | null,
    dt: number,
    summary: RunSummary | null = null,
    developer = false,
    view: MenuView | null = null,
  ): void {
    this.gate.show(gate, dt, summary, developer, view)
    this.cover()
  }

  /** The perk chest's choice over everything but the title, or null for none. */
  showPerks(choice: PerkChoice | null, held: ReadonlySet<string> = new Set()): void {
    this.perks.show(choice, held)
    this.cover()
  }

  /** The developer menu over everything but the title, or null for none. */
  showDeveloper(menu: DevMenu | null, arsenal: Arsenal, god: boolean, level: number): void {
    this.developer.show(menu, arsenal, god, level)
    this.cover()
  }

  /**
   * Re-fit the automap for a new level.
   *
   * Only the minimap is level-shaped. The rest of the layer is not rebuilt on a
   * transition on purpose: a rebuild would load the portrait sheet afresh and
   * blank the HUD face until the decode landed.
   */
  setLevel(level: Level): void {
    this.minimap.resize(level)
  }

  hideTally(): void {
    this.intermission.hide()
    this.cover()
  }

  private cover(): void {
    this.play.visible =
      !this.gate.mesh.visible &&
      !this.intermission.mesh.visible &&
      !this.perks.mesh.visible &&
      !this.developer.mesh.visible
    this.behind.visible = this.play.visible
  }

  dispose(): void {
    this.hud.dispose()
    this.message.dispose()
    this.prompt.dispose()
    this.run.dispose()
    this.take.dispose()
    this.trade.dispose()
    this.intermission.dispose()
    this.gate.dispose()
    this.perks.dispose()
    this.developer.dispose()
    this.minimap.dispose()
    this.flash.geometry.dispose()
    this.flashMaterial.dispose()
  }
}

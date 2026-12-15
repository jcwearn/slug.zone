import * as THREE from 'three'
import { WEAPON_PALETTE } from '../data/palette.ts'
import { makeQuantizer, type Quantizer } from './quantize.ts'
import { MOST_FADES, toward, type Fade } from '../ui/faint.ts'

/**
 * The hybrid look: real 3D geometry, rendered at 320x200, then blitted to the
 * canvas at a whole-number scale with nearest-neighbour filtering.
 *
 * Rendering small and scaling up is the entire effect. Doing it the other way
 * -- rendering at native resolution and shrinking the textures -- gives you
 * crisp polygon edges with blurry surfaces, which reads as "low quality
 * modern" rather than "1994". Chunky *edges* are what sell it.
 *
 * Three details matter and all three are easy to lose:
 *
 *  - setPixelRatio(1). Left at devicePixelRatio, a retina display renders the
 *    blit quad at 2x and every pixel gets resampled, undoing the whole thing.
 *  - NearestFilter on both min and mag of the render target.
 *  - An INTEGER upscale. 2.5x makes some source pixels two screen pixels wide
 *    and others three, which shimmers horribly when you turn. Better to
 *    letterbox a few dozen pixels of black than to ship a non-integer scale.
 */

export const RT_WIDTH = 320
export const RT_HEIGHT = 200
/** The world camera's vertical field of view, degrees. */
export const CAMERA_FOV = 75

/** The overlay's layer for what is drawn over the weapon and never snapped. */
export const UNQUANTISED_LAYER = 1

export class RetroRenderer {
  readonly renderer: THREE.WebGLRenderer
  readonly scene = new THREE.Scene()
  readonly camera: THREE.PerspectiveCamera

  /** The world alone, before the palette pass. */
  private readonly worldTarget: THREE.WebGLRenderTarget
  private readonly quantizer: Quantizer
  /** The held weapon alone, with alpha, before its own palette pass. */
  private readonly weaponTarget: THREE.WebGLRenderTarget
  private readonly weaponQuantizer: Quantizer
  /** The fades both palette passes read. */
  private readonly hurt = { value: Array.from({ length: MOST_FADES }, () => new THREE.Vector3()) }
  private readonly depthOnly = new THREE.MeshBasicMaterial({ colorWrite: false })
  private readonly target: THREE.WebGLRenderTarget
  private readonly blitScene = new THREE.Scene()
  private readonly blitCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1)

  constructor(readonly canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false })
    // Not devicePixelRatio. See the note above -- this is load-bearing.
    this.renderer.setPixelRatio(1)

    // Half float because these levels are dark: 8 linear bits leave only a
    // handful of steps down there, and the palette pass would dither the bands.
    this.worldTarget = new THREE.WebGLRenderTarget(RT_WIDTH, RT_HEIGHT, {
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
      type: THREE.HalfFloatType,
      depthBuffer: true,
    })
    this.quantizer = makeQuantizer(this.worldTarget.texture, { hurt: this.hurt })

    this.weaponTarget = this.worldTarget.clone()
    // Less dither than the world: it is close to the eye, and the hand's eight
    // tones turn to noise under more.
    this.weaponQuantizer = makeQuantizer(this.weaponTarget.texture, {
      colours: WEAPON_PALETTE,
      dither: 1 / 16,
      cutout: true,
      hurt: this.hurt,
    })

    // 8-bit on purpose: the weapon and HUD blend into this one, and their
    // pixels depend on its format.
    this.target = new THREE.WebGLRenderTarget(RT_WIDTH, RT_HEIGHT, {
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
      depthBuffer: true,
    })

    // 200/320 is 5:8, but the source is displayed at the canvas's aspect, so
    // the camera uses the RT's own ratio and the letterboxing handles the rest.
    this.camera = new THREE.PerspectiveCamera(CAMERA_FOV, RT_WIDTH / RT_HEIGHT, 0.1, 200)

    this.blitScene.add(
      new THREE.Mesh(
        new THREE.PlaneGeometry(2, 2),
        new THREE.MeshBasicMaterial({ map: this.target.texture, depthTest: false }),
      ),
    )

    this.resize()
    window.addEventListener('resize', this.resize)
  }

  /** Set the fades for the next frame, against where the player now faces. */
  setHurt(fades: readonly Fade[], yaw: number): void {
    this.hurt.value.forEach((v, i) => {
      if (i < fades.length) v.set(...toward(fades[i], yaw))
      else v.set(0, 0, 0)
    })
  }

  resize = () => {
    const { width, height, marginTop } = fitViewport(window.innerWidth, window.innerHeight)

    this.canvas.style.width = `${width}px`
    this.canvas.style.height = `${height}px`
    this.canvas.style.marginTop = `${marginTop}px`
    this.renderer.setSize(width, height, false)
  }

  /**
   * Render the world, snap it to the palette, then any overlay, then blit.
   *
   * The overlay (the weapon in your hands) draws into its own target of the
   * same size and is snapped onto the world's, so it is pixelated identically
   * to the world but cannot be occluded by it. Rendering it after the blit
   * instead would leave it at full screen resolution -- a crisp weapon in front
   * of a 320x200 world, which looks exactly as wrong as it sounds.
   */
  render(
    overlay?: { scene: THREE.Scene; camera: THREE.Camera },
    screen?: { behind: THREE.Scene; scene: THREE.Scene; camera: THREE.Camera },
  ) {
    this.renderer.setRenderTarget(this.worldTarget)
    this.renderer.render(this.scene, this.camera)

    this.renderer.setRenderTarget(this.target)
    this.renderer.render(this.quantizer.scene, this.quantizer.camera)

    // What the weapon passes in front of goes down before it.
    if (screen) {
      this.renderer.autoClear = false
      this.renderer.render(screen.behind, screen.camera)
      this.renderer.autoClear = true
    }

    if (overlay) this.renderOverlay(overlay.scene, overlay.camera)

    // Screen-space layer -- HUD, damage flash -- last and still inside the
    // render target, so it is pixelated with everything else. Its camera is
    // orthographic over 0..1 rather than perspective, because a status bar has
    // no business having a vanishing point.
    if (screen) {
      this.renderer.autoClear = false
      this.renderer.clearDepth()
      this.renderer.render(screen.scene, screen.camera)
      this.renderer.autoClear = true
    }

    this.renderer.setRenderTarget(null)
    this.renderer.render(this.blitScene, this.blitCamera)
  }

  private renderOverlay(scene: THREE.Scene, camera: THREE.Camera) {
    camera.layers.set(0)
    this.renderer.setRenderTarget(this.weaponTarget)
    this.renderer.setClearAlpha(0)
    this.renderer.render(scene, camera)
    this.renderer.setClearAlpha(1)

    this.renderer.setRenderTarget(this.target)
    this.renderer.autoClear = false
    this.renderer.render(this.weaponQuantizer.scene, this.weaponQuantizer.camera)

    // The weapon's depth again, so that it can still hide the muzzle flash.
    this.renderer.clearDepth()
    scene.overrideMaterial = this.depthOnly
    this.renderer.render(scene, camera)
    scene.overrideMaterial = null

    camera.layers.set(UNQUANTISED_LAYER)
    this.renderer.render(scene, camera)
    camera.layers.set(0)
    this.renderer.autoClear = true
  }

  dispose() {
    window.removeEventListener('resize', this.resize)
    this.worldTarget.dispose()
    this.quantizer.dispose()
    this.weaponTarget.dispose()
    this.weaponQuantizer.dispose()
    this.depthOnly.dispose()
    this.target.dispose()
    this.renderer.dispose()
  }
}

/**
 * Largest whole-number multiple of the render target that fits in the window,
 * plus the top margin that centres it. Pure, so the letterboxing is a unit
 * test rather than something you check by dragging a window around.
 *
 * Scale never drops below 1: on a viewport smaller than 320x200 we overflow
 * rather than render a fractional image, because a 0.5x scale resamples every
 * pixel and destroys the effect the whole renderer exists to produce.
 */
export function fitViewport(
  windowWidth: number,
  windowHeight: number,
): { scale: number; width: number; height: number; marginTop: number } {
  const scale = Math.max(1, Math.floor(Math.min(windowWidth / RT_WIDTH, windowHeight / RT_HEIGHT)))
  const width = RT_WIDTH * scale
  const height = RT_HEIGHT * scale
  return { scale, width, height, marginTop: Math.max(0, (windowHeight - height) / 2) }
}

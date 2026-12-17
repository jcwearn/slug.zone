import * as THREE from 'three'
import { WEAPON_PALETTE } from '../data/palette.ts'
import { makeQuantizer, type Quantizer } from './quantize.ts'
import { MOST_FADES, toward, type Fade } from '../ui/faint.ts'

/**
 * The hybrid look: real 3D geometry, rendered at 320x200, then blitted to the
 * canvas, filling the window's height, with nearest-neighbour filtering.
 *
 * Rendering small and scaling up is the entire effect. Doing it the other way
 * -- rendering at native resolution and shrinking the textures -- gives you
 * crisp polygon edges with blurry surfaces, which reads as "low quality
 * modern" rather than "1994". Chunky *edges* are what sell it.
 *
 * Three details matter and all are easy to lose:
 *
 *  - setPixelRatio(1) with the buffer sized in device pixels by fitViewport.
 *    Sizing it in CSS pixels leaves the browser to stretch it, and that
 *    stretch is smoothed.
 *  - NearestFilter on both min and mag of the render target.
 *  - No smoothing anywhere. The scale is not a whole number any more, so a
 *    few source pixels are a device pixel wider than the rest; see fitViewport.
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
    // Load-bearing: see the note above.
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

    // The canvas is 8:5 like the RT, but not when the window is narrower, where
    // the picture is fitted by width and the camera keeps the RT's own ratio.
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
    const { pixelWidth, pixelHeight, width, height, marginTop } = fitViewport(
      window.innerWidth,
      window.innerHeight,
      window.devicePixelRatio,
    )

    this.canvas.style.width = `${width}px`
    this.canvas.style.height = `${height}px`
    this.canvas.style.marginTop = `${marginTop}px`
    // The drawing buffer is the device-pixel size, at pixel ratio 1.
    this.renderer.setSize(pixelWidth, pixelHeight, false)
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
 * The size of the picture in a window, in device pixels, and the CSS size and
 * top margin that put it on exactly those pixels.
 *
 * The picture fills the window's height (or its width, when the window is
 * narrower than 8:5) at any scale, whole or not, and the blit samples with
 * nearest-neighbour. At a fractional scale some source pixels are one device
 * pixel wider than their neighbours; that is the price of covering 80% of the
 * window rather than 55%, and a sharp-bilinear blend that hid it was tried and
 * darkened the picture's edges. The canvas is sized in device pixels, never CSS
 * pixels, so the browser does no resampling of its own on top.
 *
 * Scale never drops below 1 device pixel: a window smaller than 320x200
 * overflows rather than shrinking the picture below its own resolution.
 */
export function fitViewport(
  windowWidth: number,
  windowHeight: number,
  pixelRatio = 1,
): {
  scale: number
  pixelWidth: number
  pixelHeight: number
  width: number
  height: number
  marginTop: number
} {
  const dpr = pixelRatio > 0 ? pixelRatio : 1
  const scale = Math.max(
    1,
    Math.min((windowWidth * dpr) / RT_WIDTH, (windowHeight * dpr) / RT_HEIGHT),
  )
  const pixelWidth = Math.round(RT_WIDTH * scale)
  const pixelHeight = Math.round(RT_HEIGHT * scale)
  const height = pixelHeight / dpr
  return {
    scale,
    pixelWidth,
    pixelHeight,
    width: pixelWidth / dpr,
    height,
    marginTop: Math.max(0, (windowHeight - height) / 2),
  }
}

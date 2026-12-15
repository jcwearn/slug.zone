import * as THREE from 'three'
import { PALETTE } from '../data/palette.ts'
import {
  MOST_FADES,
  MOST_SHUT,
  PLAY_CENTRE,
  PLAY_HALF,
  RING_FROM,
  RING_TO,
  RING_WEIGHT,
  SIDE_FROM,
  SIDE_TO,
} from '../ui/faint.ts'

/**
 * The palette lock: pixels snapped to a palette, with a 4x4 ordered dither so
 * the ramps still read as gradients. The world has one pass and the held weapon
 * another; the muzzle flash, crosshair and status bar are never snapped.
 */

/** Steps per channel of the lookup cube. */
export const LUT_STEPS = 32

/** Which step of the cube an 8-bit sRGB channel lands on. The shader does the same. */
export const lutStep = (channel: number) => Math.floor((channel / 255) * (LUT_STEPS - 1) + 0.5)

/** Byte offset of a cube cell in the strip: blue picks the slice, red runs along it. */
export const lutOffset = (r: number, g: number, b: number) =>
  (g * LUT_STEPS * LUT_STEPS + b * LUT_STEPS + r) * 4

const rgb = (c: number) => [(c >> 16) & 255, (c >> 8) & 255, c & 255]

/**
 * A 32x32x32 lookup from sRGB to the nearest palette entry, laid out as a
 * 1024x32 RGBA strip. Distance is the "redmean" approximation, which weights
 * green roughly as the eye does.
 */
export function buildLut(colours: readonly number[] = PALETTE): Uint8Array<ArrayBuffer> {
  const data = new Uint8Array(LUT_STEPS ** 3 * 4)
  const entries = colours.map(rgb)
  const put = (at: number, [r, g, b]: number[]) => data.set([r, g, b, 255], at)

  for (let b = 0; b < LUT_STEPS; b++) {
    for (let g = 0; g < LUT_STEPS; g++) {
      for (let r = 0; r < LUT_STEPS; r++) {
        const R = (r / (LUT_STEPS - 1)) * 255
        const G = (g / (LUT_STEPS - 1)) * 255
        const B = (b / (LUT_STEPS - 1)) * 255
        let best = entries[0]
        let bestDistance = Infinity
        for (const entry of entries) {
          const mean = (R + entry[0]) / 2
          const dr = R - entry[0]
          const dg = G - entry[1]
          const db = B - entry[2]
          const d = (2 + mean / 256) * dr * dr + 4 * dg * dg + (2 + (255 - mean) / 256) * db * db
          if (d < bestDistance) {
            bestDistance = d
            best = entry
          }
        }
        put(lutOffset(r, g, b), best)
      }
    }
  }

  // A cell's centre is not the colour that lands in it, so among close darks the
  // nearest entry to the centre can be a neighbour. Each palette colour claims
  // its own cell, or painting with it would draw something else.
  for (const entry of entries) {
    put(lutOffset(lutStep(entry[0]), lutStep(entry[1]), lutStep(entry[2])), entry)
  }
  return data
}

export interface QuantizeOptions {
  colours?: readonly number[]
  /** Width of the dither, in sRGB units of 0..1. */
  dither?: number
  /** Leave what the source never drew, by its alpha, showing through. */
  cutout?: boolean
  /**
   * The fades to draw, as `toward` in ui/faint.ts reports them. Shared by the
   * world and the weapon, so the hand loses colour with the room round it.
   */
  hurt?: { value: THREE.Vector3[] }
}

export interface Quantizer {
  scene: THREE.Scene
  camera: THREE.Camera
  dispose(): void
}

export function makeQuantizer(
  source: THREE.Texture,
  {
    colours = PALETTE,
    dither = 1 / 9,
    cutout = false,
    hurt = { value: Array.from({ length: MOST_FADES }, () => new THREE.Vector3()) },
  }: QuantizeOptions = {},
): Quantizer {
  const lut = new THREE.DataTexture(
    buildLut(colours),
    LUT_STEPS * LUT_STEPS,
    LUT_STEPS,
    THREE.RGBAFormat,
  )
  lut.magFilter = lut.minFilter = THREE.NearestFilter
  lut.generateMipmaps = false
  lut.needsUpdate = true

  const material = new THREE.ShaderMaterial({
    uniforms: {
      tSource: { value: source },
      tLut: { value: lut },
      strength: { value: dither },
      cutout: { value: cutout },
      hurt,
    },
    depthTest: false,
    depthWrite: false,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D tSource;
      uniform sampler2D tLut;
      uniform float strength;
      uniform bool cutout;
      uniform vec3 hurt[${MOST_FADES}];
      varying vec2 vUv;
      float bayer4(vec2 p) {
        vec2 q = mod(floor(p), 4.0);
        int i = int(q.y * 4.0 + q.x);
        int m[16] = int[16](0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5);
        return (float(m[i]) + 0.5) / 16.0;
      }
      vec3 toSRGB(vec3 c) {
        return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
      }
      vec3 toLinear(vec3 c) {
        return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c));
      }
      void main() {
        vec4 source = texture2D(tSource, vUv);
        if (cutout && source.a < 0.5) discard;
        vec3 s = toSRGB(clamp(source.rgb, 0.0, 1.0));
        // The red fade, laid over the play view only: the bar is drawn over
        // the rows under it. It mirrors shutAt in ui/faint.ts.
        vec2 p = vec2(vUv.x * 2.0 - 1.0, (vUv.y - ${PLAY_CENTRE}) / ${PLAY_HALF});
        float ring = ${RING_WEIGHT} * smoothstep(${RING_FROM}, ${RING_TO}, length(p));
        float shut = 0.0;
        for (int h = 0; h < ${MOST_FADES}; h++) {
          float edge = smoothstep(${SIDE_FROM}, ${SIDE_TO}, dot(p, hurt[h].xy)) + ring;
          shut = max(shut, hurt[h].z * min(${MOST_SHUT}, edge));
        }
        s = mix(s, vec3(dot(s, vec3(0.3, 0.59, 0.11))), shut * 0.8);
        s = clamp(s + (bayer4(gl_FragCoord.xy) - 0.5) * strength, 0.0, 1.0);
        vec3 i = floor(s * ${LUT_STEPS - 1}.0 + 0.5);
        vec2 at = vec2((i.b * ${LUT_STEPS}.0 + i.r + 0.5) / ${LUT_STEPS * LUT_STEPS}.0, (i.g + 0.5) / ${LUT_STEPS}.0);
        vec3 c = toLinear(texture2D(tLut, at).rgb);
        if (shut > 0.0) {
          // Ten dithered bands, so the fade is a gradient in this palette's
          // own grain; then the world is darkened to red and given a glow.
          shut = min(1.0, floor(shut * 10.0 + bayer4(gl_FragCoord.xy)) / 10.0);
          c = c * mix(vec3(1.0), vec3(0.30, 0.02, 0.015), shut)
            + vec3(0.075, 0.001, 0.001) * shut * shut
            + vec3(0.125, 0.030, 0.012) * pow(shut, 4.0);
        }
        gl_FragColor = vec4(c, 1.0);
      }
    `,
  })
  const geometry = new THREE.PlaneGeometry(2, 2)
  const scene = new THREE.Scene()
  scene.add(new THREE.Mesh(geometry, material))

  return {
    scene,
    camera: new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1),
    dispose() {
      geometry.dispose()
      material.dispose()
      lut.dispose()
    },
  }
}

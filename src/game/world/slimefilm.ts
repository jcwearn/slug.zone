import * as THREE from 'three'
import { RAMPS } from '../data/palette.ts'

/**
 * The GPU side of the slime trails: the film is painted into the floor's own
 * fragment, before the lamps light it, so it can neither stand off the floor,
 * overlap itself nor pass a wall. The map it reads is `SlimeTrails` in
 * `slime.ts`, whose texels hold the moment each point dries.
 */

/** Seconds from a creature leaving a point to its middle being dry. */
export const SLIME_SECONDS = 20
/** Share of the floor the film hides at full wetness. */
const COVER = 0.75
/** Share of its own colour the film gives off, or The Nest hides it. */
const GLOW = 0.12

const colour = (hex: number) => new THREE.Color(hex)

/** Shared by every floor material, like the light grid's: a level change swaps `slimeMap` once. */
export const slimeUniforms = {
  slimeMap: { value: null as THREE.Texture | null },
  slimeNow: { value: 0 },
  slimeBody: { value: colour(RAMPS.moss[4]) },
  slimeRim: { value: colour(RAMPS.moss[2]) },
  slimeGlint: { value: colour(RAMPS.moss[7]) },
}

export const SLIME_HEAD = /* glsl */ `
  uniform sampler2D slimeMap;
  uniform float slimeNow;
  uniform vec3 slimeBody;
  uniform vec3 slimeRim;
  uniform vec3 slimeGlint;
  float slimeHash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
  float slimeLump(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(slimeHash(i), slimeHash(i + vec2(1, 0)), f.x),
               mix(slimeHash(i + vec2(0, 1)), slimeHash(i + vec2(1, 1)), f.x), f.y);
  }`

/** Runs after the floor's texture is read and before it is lit, so the film is lit with it. */
export const SLIME_GLSL = /* glsl */ `
  if (vLightNormal.y > 0.5) {
    // Lumps are laid on the floor texture's own 64 texels a cell.
    vec2 slimeTexel = floor(vLightPosition.xz / lightCell * 64.0);
    float wet = clamp((texture2D(slimeMap, vLightPosition.xz / lightExtent).r - slimeNow) / ${SLIME_SECONDS.toFixed(1)}, 0.0, 1.0);
    if (wet > 0.0) {
      // Fading all the way down: the film goes see-through before it goes.
      float there = min(1.0, wet * 1.7);
      float lump = slimeLump(slimeTexel / 5.0);
      float crest = slimeLump(slimeTexel / vec2(9.0, 4.0) + 17.0);
      vec3 slime = mix(slimeRim, slimeBody, smoothstep(0.0, 0.2, wet) * (0.55 + 0.45 * lump));
      slime = mix(slime, slimeGlint, smoothstep(0.74, 0.86, crest) * smoothstep(0.2, 0.7, wet) * 0.8);
      vec3 under = diffuseColor.rgb * 0.7;
      diffuseColor.rgb = mix(diffuseColor.rgb, mix(under, slime, ${COVER.toFixed(2)}), there);
      totalEmissiveRadiance += slime * ${GLOW.toFixed(2)} * there;
    }
  }`

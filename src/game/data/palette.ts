// Shared with the landing page. #54e508 is the lime the site has used since
// 2019 and is the one colour that must not drift -- the border, the type, and
// the game's fog and HUD all key off it.
export const LIME = 0x54e508

/** What the fog fades to and what is drawn where there is no geometry. */
export const FOG = 0x0a1405

// The slug browns, taken from public/slug.png so enemies read as the same
// creature the front page shows.
export const SLUG_BROWN = 0x8b6b3f
export const SLUG_DARK = 0x4a3520
export const SLUG_PALE = 0xc4a878

// The three keycards. One table, because the HUD pip and the card lying on the
// floor being different reds is exactly the kind of mismatch nobody reports as
// a bug and everybody notices.
export const KEY_COLOURS = {
  red: 0xc8341a,
  blue: 0x3a6ad0,
  yellow: 0xd0b23a,
} as const

/**
 * The world's colours. Each ramp runs dark to light, cooler as it darkens and
 * warmer as it lightens, which is what stops a 64x64 texture reading as noise
 * over a flat fill.
 *
 * No two entries of the whole palette may share a cell of the 32-step lookup in
 * `engine/quantize.ts`, or one of them can never be drawn. `quantize.test.ts`
 * holds it.
 */
export const RAMPS = {
  brick: [0x1a0f0e, 0x2b1714, 0x3f201a, 0x57301f, 0x6e4128, 0x8a5634, 0xa56f45, 0xc08d5e],
  stone: [0x121215, 0x1d1c20, 0x2a2829, 0x3a3633, 0x4d4741, 0x645c52, 0x7e7466, 0x9c917f],
  moss: [0x0e1408, 0x18210c, 0x233210, 0x304414, 0x42591a, 0x587222, 0x718d2e, 0x8ea83e],
  lime: [0x102a04, 0x1b4706, 0x2a6808, 0x3d8c0a, LIME, 0x8af23a, 0xc4ff7a, 0xeaffc0],
  rust: [0x1f0d06, 0x3a170a, 0x5a250e, 0x7c3712, 0x9c4c18, 0xbb6624, 0xd48838, 0xe8ac5a],
  steel: [0x0c1018, 0x1a1f28, 0x262d38, 0x343d4a, 0x46505e, 0x5b6674, 0x737f8c, 0x8f9ba6],
  salt: [0x5c5446, 0x7b7058, 0x9a8f74, 0xb8ae96, 0xd2c9b0, 0xe6dfc8, 0xf4f0dc, 0xffffff],
  flesh: [0x1e0a16, 0x34112a, 0x4e1a40, 0x6a2656, 0x88366c, 0xa84c84, 0xc46a9a, 0xdc94b8],
  banana: [0x2a2006, 0x4a3a0c, 0x6a5612, 0x8c741a, 0xad9426, 0xc9b03a, 0xd8c34a, 0xece27c],
  slug: [0x1c120a, 0x2e1e10, SLUG_DARK, 0x66492c, SLUG_BROWN, 0xa8885a, SLUG_PALE, 0xdcc69c],
  ice: [0x0c1820, 0x142838, 0x1e3c52, 0x2c546e, 0x3e6e8a, 0x5a8ca6, 0x80aec2, 0xb0d4e0],
  tile: [0x22261e, 0x3a4034, 0x56604c, 0x76806a, 0x98a28a, 0xb8c0a8, 0xd4dac4, 0xeef0e0],
  murk: [0x040703, 0x0d1907, 0x111d0b, 0x192712, 0x22321a, 0x2d3d24, 0x3a4a30, 0x4a5a3e],
  grey: [0x0b0b0c, 0x161617, 0x222224, 0x303033, 0x424245, 0x58585c, 0x737377, 0x949498],
  lamp: [0x3a2004, 0x6a360c, 0x9a5a14, 0xc88420, 0xe8a83a, 0xf8c860, 0xffe49a, 0xfff6d8],
} as const

export type RampName = keyof typeof RAMPS

/** Every colour the world may be drawn in: black, the fog, the cards, the ramps. */
export const PALETTE: readonly number[] = [
  0x000000,
  FOG,
  ...Object.values(KEY_COLOURS),
  ...Object.values(RAMPS).flat(),
]

/**
 * The held hand's skin, sampled from the healthy frames of public/faces.png so
 * it matches the portrait under it. Only the weapon's palette pass has these:
 * the world keeps its own colours.
 */
export const SKIN = [
  0x3a1408, 0x541b10, 0x6f3621, 0x924527, 0xa55c3f, 0xc67757, 0xd8957a, 0xecb8a0,
] as const

/** What the held weapon may be drawn in. */
export const WEAPON_PALETTE: readonly number[] = [...PALETTE, ...SKIN]

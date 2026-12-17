/**
 * Whether this browser and device can play at all, decided before the game's
 * code runs. Pure over what it is told so it is tested in node.
 */
export interface Environment {
  /** True when a WebGL2 context can be made. */
  webgl: () => boolean
  /** A touch screen is the main pointer and there is no mouse or trackpad. */
  touchOnly: boolean
}

export const NEEDS_MOUSE = 'SALT SHAKER NEEDS A KEYBOARD AND MOUSE. OPEN THIS PAGE ON A COMPUTER.'
export const NEEDS_WEBGL =
  'SALT SHAKER NEEDS WEBGL. TRY A CURRENT CHROME, FIREFOX, SAFARI OR EDGE, AND TURN ON HARDWARE ACCELERATION.'

/** What stops the game from running here, or null when nothing does. */
export function unsupported(env: Environment): string | null {
  if (env.touchOnly) return NEEDS_MOUSE
  let gl = false
  try {
    gl = env.webgl()
  } catch {
    gl = false
  }
  return gl ? null : NEEDS_WEBGL
}

export function browserEnvironment(): Environment {
  const matches = (q: string) => window.matchMedia(q).matches
  return {
    webgl: () => document.createElement('canvas').getContext('webgl2') !== null,
    touchOnly: matches('(pointer: coarse)') && !matches('(any-pointer: fine)'),
  }
}

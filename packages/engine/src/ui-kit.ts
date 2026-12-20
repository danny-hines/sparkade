// The look of a game's screens outside play (story cards, controls, pause,
// results, high scores) and of its header. A presentation family sets the
// layout and the wording; the kit sets how the panels are drawn: the frame
// around each one, which of the game's own colours fill it, and the pattern
// behind it. All of it is flat pixel art on the game's grid.
//
// A game's kit comes from its seed, so two games rarely share one, and a game
// keeps its own for good.

export const UI_FRAMES = [
  'corners',
  'brackets',
  'marquee',
  'double',
  'bevel',
  'round',
  'block',
  'tape',
  'rivet',
] as const;
export type UiFrame = (typeof UI_FRAMES)[number];

export const UI_SCHEMES = ['night', 'ink', 'ember', 'rival', 'dusk', 'paper'] as const;
export type UiScheme = (typeof UI_SCHEMES)[number];

export const UI_PATTERNS = [
  'plain',
  'dots',
  'bars',
  'checker',
  'diagonal',
  'scanlines',
  'stars',
] as const;
export type UiPattern = (typeof UI_PATTERNS)[number];

export interface UiKit {
  frame: UiFrame;
  scheme: UiScheme;
  pattern: UiPattern;
}

/** A well-mixed 32-bit number from `seed` and `salt`. */
function mix(seed: number, salt: number): number {
  let h = (Math.imul(seed | 0, 0x9e3779b1) ^ Math.imul(salt + 1, 0x85ebca6b)) >>> 0;
  h ^= h >>> 16;
  h = Math.imul(h, 0x7feb352d) >>> 0;
  h ^= h >>> 15;
  h = Math.imul(h, 0x846ca68b) >>> 0;
  return (h ^ (h >>> 16)) >>> 0;
}

/** The kit of the game with this seed: the same seed always gives the same. */
export function uiKitFor(seed: number): UiKit {
  const whole = Number.isFinite(seed) ? Math.floor(seed) : 0;
  return {
    frame: UI_FRAMES[mix(whole, 1) % UI_FRAMES.length]!,
    scheme: UI_SCHEMES[mix(whole, 2) % UI_SCHEMES.length]!,
    pattern: UI_PATTERNS[mix(whole, 3) % UI_PATTERNS.length]!,
  };
}

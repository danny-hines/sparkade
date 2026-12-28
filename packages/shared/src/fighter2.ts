// What a fighter2 game stores beside its spec: the painted fighters, frame by
// frame, and the arenas they meet in. The server writes it
// (packages/server/src/pipeline/fighter2-paint.ts), the game reads it
// (packages/archetypes/src/fighter2).
import type { FighterSpec } from './types';

/** Who fights: the player, the ladder in order, the boss. */
export const FIGHTER2_SLOTS = ['player', 'opponent1', 'opponent2', 'opponent3', 'boss'] as const;
export type Fighter2Slot = (typeof FIGHTER2_SLOTS)[number];
/** Where they fight: one place an opponent. */
export const FIGHTER2_PLACES = ['level1', 'level2', 'level3', 'boss'] as const;
export type Fighter2Place = (typeof FIGHTER2_PLACES)[number];

/** The moves a painted fighter has frames of its own for. */
export type FighterMoveName =
  'punchHigh' | 'punchLow' | 'kickHigh' | 'kickLow' | 'airPunch' | 'airKick' | 'pulse';

export interface FighterFrame {
  /** Where it is in the sheet, and its size there, in pixels. */
  sx: number;
  sy: number;
  w: number;
  h: number;
  /** Its top left corner from the fighter's place on the ground, facing right. */
  x: number;
  y: number;
  /** The foremost point, from the same place: the fist or the foot of a blow. */
  tip: { x: number; y: number };
}

/** A frame and its share of the part of the move it belongs to. */
export type FrameShare = readonly [frame: string, share: number];

export interface FighterMoveFrames {
  startup: readonly FrameShare[];
  active: readonly FrameShare[];
  recovery: readonly FrameShare[];
}

export interface FighterMoves {
  /** Frames in the walk, and how far one round of it goes (screen units). */
  walk: { frames: number; stride: number };
  /** The breathing in the guard: frames in turn, and seconds for each. */
  idle: { frames: readonly string[]; beatS: number };
  attacks: Partial<Record<FighterMoveName, FighterMoveFrames>>;
  /** The jump: frames in turn, each shown until the fighter falls faster than
   * the speed beside it (the rules' units a second; below zero is rising). */
  jump: readonly (readonly [frame: string, until: number])[];
  /** The winner's pose, played once; the last frame stays. */
  win: { frames: readonly string[]; beatS: number };
}

/** Whose grunts and shouts a fighter has: six voices every fighter2 game shares
 * (packages/web/src/fight-sounds). */
export const FIGHTER_VOICES = ['woman', 'womanLow', 'man', 'manRough', 'giant', 'robot'] as const;
export type FighterVoice = (typeof FIGHTER_VOICES)[number];

/** One painted fighter, as its sheet's own list says. */
export interface Fighter2Art {
  frames: Record<string, FighterFrame>;
  moves: FighterMoves;
  /** Where in the sheet the square head and shoulders for the bars are. */
  face: { x: number; y: number; size: number };
  /** Its voice; a game made before there were voices has none. */
  voice?: FighterVoice;
  /** The version of each move it was dealt, by id, and its body: what the
   * frames were made from. The game reads only the body, for how tall the
   * fighter stands. */
  mix: Record<string, string>;
}

/** An arena's picture: the row where its floor begins, and the row the
 * fighters' feet stand on. */
export interface Fighter2Arena {
  width: number;
  height: number;
  floorTop: number;
  feet: number;
}

/** A stored fighter2 game's art description (the `fighter2Art` file). */
export interface Fighter2ArtManifest {
  version: 1;
  fighters: Record<Fighter2Slot, Fighter2Art>;
  arenas: Record<Fighter2Place, Fighter2Arena>;
}

/** A painted V2 fighter: a fighter's spec, played by the same rules. Only what
 * is seen differs, and that is all in its art. Kept out of `GameSpec` like the
 * other V2 types. */
export interface Fighter2Spec extends Omit<FighterSpec, 'archetype'> {
  archetype: 'fighter2';
}

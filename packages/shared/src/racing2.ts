// What a racing2 game stores beside its spec: how its racers move, where the
// three races are held, and what is where in its painted pictures. The server
// writes it (packages/server/src/pipeline/racing2-paint.ts), the game reads it
// (packages/archetypes/src/racing2).
import type { RacingSpec } from './types';

/** The ways of moving a race can have. Every racer in a game has the same one,
 * whatever the player dreamed up: a bathtub on wheels sits flat like a kart, a
 * dinosaur moves its body like a runner. */
export const RACING2_RIDES = ['hover', 'kart', 'moto', 'jetski', 'runner'] as const;
export type Racing2Ride = (typeof RACING2_RIDES)[number];
/** The shapes of place it can be held in: open land, streets, the inside of
 * something, a track in the sky, and one in empty space. Any theme is one of
 * them with paintings of its own. */
export const RACING2_PLACES = ['land', 'city', 'ship', 'clouds', 'space'] as const;
export type Racing2Place = (typeof RACING2_PLACES)[number];
/** Who races, in the order of the grid: the player, then the spec's rivals. */
export const RACING2_RACERS = ['player', 'rival1', 'rival2', 'rival3', 'rival4'] as const;
export type Racing2Racer = (typeof RACING2_RACERS)[number];
export const RACING2_RACES = ['level1', 'level2', 'level3'] as const;
export type Racing2Race = (typeof RACING2_RACES)[number];

/** Rides whose wheels can be seen turning. */
export const RACING2_WHEELED: readonly Racing2Ride[] = ['kart', 'moto'];
/** How many lugs of a tyre the picture of the wheels can count, from nothing to
 * full red: more than are ever seen of one wheel. */
export const RACING2_LUGS_COUNTED = 12;

/** Pictures of a racer all seen from the same height: by how far the racer
 * leans its body, then by how far it is turned, then by the step of its
 * stride. */
export interface Racing2SheetBlock {
  /** Degrees the eye is above it. */
  above: number;
  /** Degrees its nose points to the right; the left is the same, mirrored. */
  turns: readonly number[];
  /** Leaning left (-1), upright, leaning right; or upright alone. */
  hangs: readonly number[];
  frames: number;
  cell: readonly [w: number, h: number];
  from: readonly [x: number, y: number];
  cols: number;
  /** Pictures trimmed to what is on them and packed wherever they fit, in the
   * same order: where each lies on the sheet, and the part of the whole picture
   * it covers, -1 to 1 from the middle, y up. Half as much empty sheet. */
  cuts?: ReadonlyArray<
    readonly [
      x: number,
      y: number,
      w: number,
      h: number,
      left: number,
      low: number,
      right: number,
      high: number,
    ]
  >;
}
/** Every racer from behind at a few angles, on one picture. */
export interface Racing2Sheet {
  size: readonly [w: number, h: number];
  /** Half the width and height a picture covers, and the height of its middle,
   * in the units the racer was made in; and how far away it was seen from. */
  half: readonly [number, number];
  mid: number;
  far: number;
  /** Size in the world against the units it was made in. */
  scale?: number;
  /** One engine's mouth and width; its twin is on the other side. */
  jet?: readonly [x: number, y: number, z: number, wide: number];
  racers: ReadonlyArray<{ blocks: readonly Racing2SheetBlock[]; jet?: Racing2Sheet['jet'] }>;
}

type Rgb = readonly [r: number, g: number, b: number];

/** The far view of one race. */
export interface Racing2Sky {
  /** What far things fade into: its colour at the horizon, 0 to 1. */
  haze: Rgb;
  /** How far down the picture the horizon is, 0 to 1. */
  horizon: number;
  /** Its height over its width. */
  tall: number;
  /** The colour and strength of the light on what faces it, and on what faces
   * away; left out, the place's own. */
  light?: { sun: Rgb; shade: Rgb };
  /** Large things painted in it: their place round the compass, how high they
   * are and half their width, all as angles. */
  bodies?: ReadonlyArray<{ turn: number; up: number; half: number }>;
}

/** A stored racing2 game's art description (the `racing2Art` file). */
export interface Racing2ArtManifest {
  version: 1;
  ride: Racing2Ride;
  place: Racing2Place;
  /** The course of each race is drawn by the game from its seed. In a game that
   * was opened early (`racing2.openEarly`) the sky of a later race is left out
   * until it is painted; race 1's is always there. */
  races: { level1: { seed: number; sky: Racing2Sky } } & Record<
    Exclude<Racing2Race, 'level1'>,
    { seed: number; sky?: Racing2Sky }
  >;
  sheet: Racing2Sheet;
  /** Whether it has a picture of where the racers' wheels are, laid out as the
   * racers are: the game draws the tread on them and rolls it. */
  wheels?: true;
  /** Height over width of the wide picture among the standing things. */
  wide: number;
  /** Each racer's colour on the little map (hex), the player's first. */
  colors: readonly string[];
}

/** What a generation job says of a racing2 game before anything of it is painted
 * (the `racing2` payload of a feed event). */
export interface Racing2Plan {
  ride: Racing2Ride;
  place: Racing2Place;
  seeds: Record<Racing2Race, number>;
  colors: readonly string[];
  /** Pictures its place has none of its own of, and the one used for each. */
  standIns: Readonly<Record<string, string>>;
  /** Its music is being recorded, not only composed. */
  recorded: boolean;
}

/** The V2 racer: a racing game's spec, raced in real 3D on courses of its own.
 * What it is raced on, and where, is all in its art. Kept out of `GameSpec`
 * like the other V2 types. */
export interface Racing2Spec extends Omit<RacingSpec, 'archetype'> {
  archetype: 'racing2';
}

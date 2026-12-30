// Where a V2 race can be held. There are four kinds of place, told apart by what
// surrounds the track, and any theme a player dreams up is one of them with its
// own paintings: a night market is a street, a whale is an inside, rooftops are
// floating. Any way of moving can race in any of them.
import {
  RACING2_PLACES,
  type Racing2City,
  type Racing2Liquid,
  type Racing2Place,
  type Racing2Thing,
} from '@sparkade/shared';

export type Kind = 'open' | 'street' | 'inside' | 'floating';
export type SettingId = Racing2Place;
/** What the lap runs through or past, on top of its kind. `bridge`, `tunnel`
 * and `hull` take the lap out of its kind for a while. */
export type SetPiece =
  'canyon' | 'tunnel' | 'bridge' | 'overpass' | 'hall' | 'duct' | 'hull' | 'gates';
type Rgb = readonly [r: number, g: number, b: number];

export interface Setting {
  id: SettingId;
  kind: Kind;
  /** A loose ring, or straight streets with square corners. */
  plan: 'ring' | 'blocks';
  /** Its hills against open land's. */
  grade: number;
  /** In the order they come; a harder race has more of them. */
  pieces: readonly SetPiece[];
  /** How far bends lean: the gain, and the most, as a slope. */
  bank: readonly [gain: number, most: number];
  /** Colour of what faces the light, and what faces away. */
  sun: Rgb;
  shade: Rgb;
  /** Tint of the water, for a race on it. */
  water: Rgb;
  /** Brightness inside a tunnel: at a lamp, beside it, between them; its tint. */
  tunnel: readonly [lamp: number, beside: number, between: number, tint: Rgb];
  /** The same three for the track itself. */
  under: readonly [lamp: number, beside: number, between: number];
  /** Room past the edge of the track before something stops a racer. */
  room: number;
  /** Share of its speed across that a racer is thrown back with. */
  bounce: number;
  /** Share of its top speed a racer that keeps touching the edge is dragged
   * down towards, so that leaning on it is no way through a bend. */
  scrape: number;
  /** How far under a floating track something lies; 0 when nothing does. */
  depth: number;
  /** What floats past is kept apart: a few large things, each on its own, with
   * emptiness between. Left out, it drifts by thick and fast, as clouds do. */
  roomy?: true;
  /** What a game brings of its own, on top of its paintings: how its city is
   * built, the many things of its sheet, and what flows there. */
  city?: Racing2City;
  things?: readonly Racing2Thing[];
  liquid?: Racing2Liquid;
}
/** What flows unless a game says otherwise. */
export const PLAIN_WATER: Racing2Liquid = { foam: [1.06, 1.14, 1.16], glow: 0, thick: 0 };

/** Room past the edge of the track before the wall, where there is ground. */
export const EDGE = 2.6;

export const SETTINGS: Record<SettingId, Setting> = {
  land: {
    id: 'land',
    kind: 'open',
    plan: 'ring',
    grade: 1,
    pieces: [],
    bank: [11, 0.2],
    sun: [0.88, 0.68, 0.42],
    shade: [0.6, 0.54, 0.68],
    water: [1.02, 1, 1.02],
    tunnel: [1.5, 0.8, 0.38, [1.2, 0.98, 0.84]],
    under: [1.5, 0.95, 0.5],
    room: EDGE,
    bounce: 0.15,
    scrape: 1,
    depth: 0,
  },
  city: {
    id: 'city',
    kind: 'street',
    plan: 'blocks',
    grade: 0.5,
    pieces: ['overpass', 'bridge', 'tunnel', 'overpass', 'bridge'],
    bank: [0, 0],
    sun: [0.75, 0.5, 0.3],
    shade: [0.66, 0.6, 0.82],
    water: [0.7, 0.86, 0.9],
    tunnel: [1.28, 0.92, 0.6, [1.08, 1, 0.86]],
    under: [1.25, 0.95, 0.66],
    room: EDGE,
    bounce: 0.15,
    scrape: 1,
    depth: 0,
  },
  ship: {
    id: 'ship',
    kind: 'inside',
    plan: 'ring',
    grade: 0.7,
    pieces: ['hall', 'hull', 'duct', 'hall', 'hull'],
    bank: [9, 0.14],
    sun: [0.5, 0.55, 0.62],
    shade: [0.66, 0.68, 0.8],
    water: [0.5, 1.25, 0.95],
    tunnel: [1.8, 1, 0.5, [0.9, 1.05, 1.2]],
    under: [1.45, 1, 0.62],
    room: EDGE,
    bounce: 0.15,
    scrape: 1,
    depth: 0,
  },
  clouds: {
    id: 'clouds',
    kind: 'floating',
    plan: 'ring',
    grade: 1.25,
    pieces: ['gates', 'tunnel', 'gates', 'tunnel', 'gates'],
    bank: [19, 0.34],
    sun: [0.62, 0.52, 0.36],
    shade: [0.68, 0.72, 0.86],
    water: [1.05, 1.15, 1.12],
    tunnel: [1.35, 1.1, 0.86, [1, 0.97, 1.06]],
    under: [1.2, 1.12, 1],
    room: 0.25,
    bounce: 0.5,
    scrape: 0.55,
    depth: 44,
  },
  space: {
    id: 'space',
    kind: 'floating',
    plan: 'ring',
    grade: 1.25,
    pieces: ['gates', 'tunnel', 'gates', 'tunnel', 'gates'],
    bank: [19, 0.34],
    sun: [0.8, 0.7, 0.62],
    shade: [0.42, 0.42, 0.62],
    water: [0.75, 0.7, 1.35],
    tunnel: [1.9, 0.9, 0.36, [0.85, 0.75, 1.3]],
    under: [1.6, 1, 0.55],
    room: 0.25,
    bounce: 0.5,
    scrape: 0.55,
    depth: 0,
    roomy: true,
  },
};
export const SETTING_IDS = RACING2_PLACES;

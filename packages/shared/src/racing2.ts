// What a racing2 game stores beside its spec: how its racers move, where the
// three races are held, and what is where in its painted pictures. The server
// writes it (packages/server/src/pipeline/racing2-paint.ts), the game reads it
// (packages/archetypes/src/racing2).
import type { RacingSpec } from './types';

/** The ways of moving a race can have. Every racer in a game has the same one,
 * whatever the player dreamed up: a bathtub on wheels sits flat like a kart, a
 * dinosaur moves its body like a runner. */
export const RACING2_RIDES = [
  'hover',
  'kart',
  'moto',
  'jetski',
  'runner',
  'plane',
  'mount',
  'swimmer',
] as const;
export type Racing2Ride = (typeof RACING2_RIDES)[number];
/** The two on an animal's back, one that runs and one that swims, and the shapes
 * of animal each can have: what is painted on a horse's can be a unicorn. Every
 * racer has one of their own. */
export const RACING2_BEASTS = {
  mount: ['horse', 'ostrich', 'hamster', 'beetle', 'dino'],
  swimmer: ['dolphin', 'shark', 'whale', 'turtle', 'serpent'],
} as const satisfies Partial<Record<Racing2Ride, readonly string[]>>;
export type Racing2Creatures = keyof typeof RACING2_BEASTS;
export type Racing2Beast = (typeof RACING2_BEASTS)[Racing2Creatures][number];
export const isRacing2Creatures = (ride: string): ride is Racing2Creatures =>
  Object.hasOwn(RACING2_BEASTS, ride);
/** Those whose left and right side do the same at once: seen in a mirror, a step
 * of theirs is the same step (`Racing2Sheet`). */
export const RACING2_EVEN_BEASTS: readonly Racing2Beast[] = ['horse', 'dolphin', 'whale', 'turtle'];
/** What a kiosk that can fly planes adds to the game types it can play
 * (`CloudGenerationInput.playableArchetypes`). The first kiosks that played
 * racing2 games know the other rides only: they get no game with planes. */
export const RACING2_PLANES = 'racing2planes';
/** What a kiosk with the rides on animals adds to it: one from before them
 * cannot race such a game at all. */
export const RACING2_CREATURES = 'racing2creatures';
/** What a kiosk that can build a game's own city, show its sheet of many things
 * and move its liquid adds to the same list. Such a game can be raced on the
 * others too, which show it with the plainer pictures it has as well; but it is
 * made only for those who can show all of it. */
export const RACING2_TAILORED = 'racing2tailored';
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
/** The heights the picture of a swimmer's depths runs over, black to full red,
 * in the units it was made in; the surface of the water is at 0. */
export const RACING2_DEPTHS = { low: -2, high: 5 } as const;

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
  racers: ReadonlyArray<{
    blocks: readonly Racing2SheetBlock[];
    jet?: Racing2Sheet['jet'];
    /** Each step of its stride is the same step in a mirror: both its sides do
     * the same at once, as in a dolphin. Else its other foot is forward there. */
    same?: boolean;
  }>;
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

/** How a building of a city ends: a plain roof, one storey set back on another, a
 * slanted or gabled roof, a needle, a dome. */
export const RACING2_TOPS = ['flat', 'steps', 'gable', 'spire', 'dome'] as const;
export type Racing2Top = (typeof RACING2_TOPS)[number];
/** From least to most. */
export const RACING2_RISES = ['low', 'middling', 'high', 'towering'] as const;
export const RACING2_WIDTHS = ['narrow', 'ordinary', 'grand'] as const;
export const RACING2_SIGNS = ['none', 'few', 'many', 'everywhere'] as const;
export const RACING2_ACROSS = ['nothing', 'strings', 'bridges'] as const;
/** What makes one city unlike the next beside its paintings: the game builds it
 * from this, in streets on the ground (`city`) or as towers round a track high
 * in the air (`clouds`). */
export interface Racing2City {
  /** One for each of the four buildings on the picture of them, left to right. */
  buildings: ReadonlyArray<{
    /** How often it is built against the others: 0 never, 3 most of all. */
    share: number;
    top: Racing2Top;
    /** Its height against the rest of the city: 1 is as high. */
    tall: number;
  }>;
  rise: (typeof RACING2_RISES)[number];
  /** Room between the two sides. */
  width: (typeof RACING2_WIDTHS)[number];
  signs: (typeof RACING2_SIGNS)[number];
  /** What leads over the track from one side to the other. */
  across: (typeof RACING2_ACROSS)[number];
  /** Colour of the roofs, and of the lights along edges and on strings (hex). */
  roof: string;
  lights: string;
}

/** One object of a game's sheet of many. */
export interface Racing2Thing {
  /** Which of the six on the sheet of old it can stand in for (0 to 5), or a
   * sign, which hangs on walls. */
  spot: number | 'sign';
  /** Where it is on the sheet, in its own pixels. */
  box: readonly [x: number, y: number, w: number, h: number];
  /** Its width and height, both against the width of its spot. */
  fill: readonly [w: number, h: number];
}

/** What is raced on where that flows: water unless it says otherwise. */
export interface Racing2Liquid {
  /** What it throws up, and its crests. */
  foam: Rgb;
  /** 0 is lit like anything else, 1 shines by itself, as lava does. */
  glow: number;
  /** 0 flows like water, 1 creeps like syrup. */
  thick: number;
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
  /** Whether it has a picture of how high every point of the racers is (red, over
   * `RACING2_DEPTHS`) and how far forward (green), laid out as they are: the game
   * lays the water over what is below it. */
  depths?: true;
  /** What each racer rides, the player first, where that is an animal. */
  beasts?: readonly Racing2Beast[];
  /** Height over width of the wide picture among the standing things. */
  wide: number;
  /** Each racer's colour on the little map (hex), the player's first. */
  colors: readonly string[];
  /** Its own city, for a race through one; a game without it, or a kiosk that
   * does not know of it yet, has the same city as every other. */
  city?: Racing2City;
  /** Its sheet of many objects (the `things` picture), beside the six on the
   * `props` one. */
  things?: { size: readonly [w: number, h: number]; list: readonly Racing2Thing[] };
  liquid?: Racing2Liquid;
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
  /** As in `Racing2ArtManifest`. */
  city?: Racing2City;
  liquid?: Racing2Liquid;
}

/** The V2 racer: a racing game's spec, raced in real 3D on courses of its own.
 * What it is raced on, and where, is all in its art. Kept out of `GameSpec`
 * like the other V2 types. */
export interface Racing2Spec extends Omit<RacingSpec, 'archetype'> {
  archetype: 'racing2';
}

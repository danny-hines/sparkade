// adventure2: a top-down adventure built around one idea, which opens the way in
// every room and beats the guardian. There are two ideas so far:
//
// - `worlds`: every room exists twice, in two worlds that share one place: a wall
//   or a drop in one is open floor in the other, and the hero crosses between
//   them. World 0 is the one the game starts in ("day" in the code), world 1 the
//   other ("night"); what the two are, and what they are called, is each game's
//   own.
// - `hook`: a thrown hook that pulls the hero to posts across the drops, and
//   pulls crates, rings, shields and foes to the hero. It has one world, 0.
//
// What is here is what a stored game holds. The rooms are made, and proven to
// need the idea, by packages/archetypes/src/adventure2.
import { WEATHER_KINDS, type WeatherKind } from './constants';

/** A room, in tiles of 16 units. */
export const ADVENTURE2_COLS = 32;
export const ADVENTURE2_ROWS = 16;
/** An area: rooms side by side, painted as one picture. */
export const ADVENTURE2_AREA_COLS = 2;
export const ADVENTURE2_AREA_ROWS = 3;
export const ADVENTURE2_AREAS = 3;

export const ADVENTURE2_IDEAS = ['worlds', 'hook'] as const;
export type Adventure2Idea = (typeof ADVENTURE2_IDEAS)[number];

export type Adventure2World = 0 | 1;
export type Adventure2Side = 'n' | 'e' | 's' | 'w';

/** A rule of this game's own: with two worlds, one that only the other world
 * has; with the hook, one of the whole place. */
export const ADVENTURE2_LAWS = {
  worlds: ['calm', 'breath', 'ice', 'slow'],
  hook: ['calm', 'ice', 'gale', 'dark'],
} as const;
export type Adventure2Law = (typeof ADVENTURE2_LAWS)[Adventure2Idea][number];

/** What the guardian brings to the later parts of its fight. */
export const ADVENTURE2_TEMPERS = ['embers', 'orbs', 'guards'] as const;
export type Adventure2Temper = (typeof ADVENTURE2_TEMPERS)[number];

/** What the hero swings, which the game draws in their hand. */
export const ADVENTURE2_WEAPONS = ['sword', 'axe', 'hammer', 'staff'] as const;
export type Adventure2Weapon = (typeof ADVENTURE2_WEAPONS)[number];

export const ADVENTURE2_KINDS = [
  // Of either idea.
  'gift',
  'shield',
  'hub',
  'guardian',
  // Of two worlds.
  'wall',
  'weave',
  'both',
  'stone',
  'plate',
  'bridge',
  'step',
  'zipper',
  // Of the hook.
  'gaps',
  'isles',
  'leap',
  'fill',
  'weight',
  'yank',
] as const;
export type Adventure2Kind = (typeof ADVENTURE2_KINDS)[number];

export interface Adventure2Spot {
  x: number;
  y: number;
}
export interface Adventure2Foe extends Adventure2Spot {
  /** An `archer` stands where it is and throws; only a hook's game has them. */
  kind: 'grunt' | 'shield' | 'archer';
  w: Adventure2World;
}
/** Built into a wall, firing along `dir` every `every` seconds. */
export interface Adventure2Turret extends Adventure2Spot {
  dir: Adventure2Side;
  w: Adventure2World;
  every: number;
  offset: number;
}
/** Two tiles wide in the room's outer wall, `at` being the first of them. Doors
 * are open in world 0 only. */
export interface Adventure2Door {
  side: Adventure2Side;
  at: number;
  /** The room behind it in this area, or -1: on to the next area. */
  to: number;
  /** The way on, not a way back or aside. */
  on?: true;
  /** Held shut until the room's `bars` are lifted. */
  barred?: true;
}
export interface Adventure2Item extends Adventure2Spot {
  /** `tool`: crosses anywhere, or is the hook. `shard`: a hub's gate needs them
   * all. */
  what: 'tool' | 'shard' | 'treasure';
}

export interface Adventure2Room {
  kind: Adventure2Kind;
  /** Column and row in the area. */
  cell: readonly [number, number];
  /** Rows of `#` wall, `.` floor and `~` drop, for each world there is. */
  worlds: readonly (readonly string[])[];
  /** Where someone who comes in the usual way first stands. */
  start: Adventure2Spot;
  doors: readonly Adventure2Door[];
  /** What lifts the bars: no foe left, a stone on every plate, every shard, every
   * ring pulled. In a dead end they keep its item. */
  bars?: 'foes' | 'plates' | 'shards' | 'rings';
  /** Mirror pools: stepping on one crosses over. */
  pools: readonly Adventure2Spot[];
  /** Stand in both worlds at once and are pushed; or are crates, which come when
   * the hook pulls them. Either fills a drop it ends up in. */
  stones: readonly Adventure2Spot[];
  /** What the hook pulls the hero to: solid, and it catches from any side. */
  posts?: readonly Adventure2Spot[];
  /** In a wall, for the hook to pull. */
  rings?: readonly Adventure2Spot[];
  plates: readonly Adventure2Spot[];
  foes: readonly Adventure2Foe[];
  turrets: readonly Adventure2Turret[];
  hearts: readonly (Adventure2Spot & { w: Adventure2World })[];
  item?: Adventure2Item;
  /** In a dead end: the pool that shows once its item is taken, and the room of
   * this area it leads back to. */
  back?: Adventure2Spot & { to: number };
  guardian?: Adventure2Spot;
}

export interface Adventure2Area {
  name: string;
  /** Said on arrival. */
  line: string;
  /** In each world there is. */
  weather: readonly WeatherKind[];
  /** The first is where the area is entered. */
  rooms: readonly Adventure2Room[];
}

/** What an adventure2 game has beyond an adventure's fields. */
export interface Adventure2Quest {
  version: 1;
  idea: Adventure2Idea;
  /** What each world there is is called on screen. */
  names: readonly string[];
  /** What the hero crosses with, or the hook, and what a hub's gate wants, in a
   * word or two. */
  tool: string;
  shard: string;
  weapon: Adventure2Weapon;
  law: Adventure2Law;
  temper: Adventure2Temper;
  areas: readonly Adventure2Area[];
}

const spot = {
  type: 'object',
  required: ['x', 'y'],
  properties: {
    x: { type: 'integer', minimum: 0, maximum: ADVENTURE2_COLS - 1 },
    y: { type: 'integer', minimum: 0, maximum: ADVENTURE2_ROWS - 1 },
  },
} as const;
const withSpot = (properties: object, required: readonly string[]) => ({
  type: 'object',
  additionalProperties: false,
  required: [...spot.required, ...required],
  properties: { ...spot.properties, ...properties },
});
const plainSpot = withSpot({}, []);
const world = { type: 'integer', enum: [0, 1] };
const listOf = (items: object, maxItems: number) => ({ type: 'array', maxItems, items });
const map = {
  type: 'array',
  minItems: ADVENTURE2_ROWS,
  maxItems: ADVENTURE2_ROWS,
  items: { type: 'string', pattern: `^[#.~]{${ADVENTURE2_COLS}}$` },
};

/** How many worlds a game has. */
export const worldsOf = (idea: Adventure2Idea): 1 | 2 => (idea === 'worlds' ? 2 : 1);

/** JSON schema of a stored game's `quest`. That its worlds, names and weathers are
 * as many as its idea has is for the lint to say. */
export const ADVENTURE2_QUEST_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['version', 'idea', 'names', 'tool', 'shard', 'weapon', 'law', 'temper', 'areas'],
  properties: {
    version: { type: 'integer', const: 1 },
    idea: { type: 'string', enum: [...ADVENTURE2_IDEAS] },
    names: {
      type: 'array',
      minItems: 1,
      maxItems: 2,
      items: { type: 'string', minLength: 1, maxLength: 16 },
    },
    tool: { type: 'string', minLength: 1, maxLength: 24 },
    shard: { type: 'string', minLength: 1, maxLength: 24 },
    weapon: { type: 'string', enum: [...ADVENTURE2_WEAPONS] },
    law: {
      type: 'string',
      enum: [...new Set([...ADVENTURE2_LAWS.worlds, ...ADVENTURE2_LAWS.hook])],
    },
    temper: { type: 'string', enum: [...ADVENTURE2_TEMPERS] },
    areas: {
      type: 'array',
      minItems: ADVENTURE2_AREAS,
      maxItems: ADVENTURE2_AREAS,
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['name', 'line', 'weather', 'rooms'],
        properties: {
          name: { type: 'string', minLength: 1, maxLength: 28 },
          line: { type: 'string', minLength: 1, maxLength: 160 },
          weather: {
            type: 'array',
            minItems: 1,
            maxItems: 2,
            items: { type: 'string', enum: [...WEATHER_KINDS] },
          },
          rooms: {
            type: 'array',
            minItems: 1,
            maxItems: ADVENTURE2_AREA_COLS * ADVENTURE2_AREA_ROWS,
            items: {
              type: 'object',
              additionalProperties: false,
              required: [
                'kind',
                'cell',
                'worlds',
                'start',
                'doors',
                'pools',
                'stones',
                'plates',
                'foes',
                'turrets',
                'hearts',
              ],
              properties: {
                kind: { type: 'string', enum: [...ADVENTURE2_KINDS] },
                cell: {
                  type: 'array',
                  minItems: 2,
                  maxItems: 2,
                  items: { type: 'integer', minimum: 0, maximum: ADVENTURE2_AREA_ROWS - 1 },
                },
                worlds: { type: 'array', minItems: 1, maxItems: 2, items: map },
                start: plainSpot,
                doors: listOf(
                  {
                    type: 'object',
                    additionalProperties: false,
                    required: ['side', 'at', 'to'],
                    properties: {
                      side: { type: 'string', enum: ['n', 'e', 's', 'w'] },
                      at: { type: 'integer', minimum: 1, maximum: ADVENTURE2_COLS - 3 },
                      to: { type: 'integer', minimum: -1, maximum: 5 },
                      on: { type: 'boolean', const: true },
                      barred: { type: 'boolean', const: true },
                    },
                  },
                  5,
                ),
                bars: { type: 'string', enum: ['foes', 'plates', 'shards', 'rings'] },
                pools: listOf(plainSpot, 8),
                stones: listOf(plainSpot, 8),
                posts: listOf(plainSpot, 12),
                rings: listOf(plainSpot, 4),
                plates: listOf(plainSpot, 4),
                foes: listOf(
                  withSpot(
                    { kind: { type: 'string', enum: ['grunt', 'shield', 'archer'] }, w: world },
                    ['kind', 'w'],
                  ),
                  14,
                ),
                turrets: listOf(
                  withSpot(
                    {
                      dir: { type: 'string', enum: ['n', 'e', 's', 'w'] },
                      w: world,
                      every: { type: 'number', minimum: 0.8, maximum: 6 },
                      offset: { type: 'number', minimum: 0, maximum: 6 },
                    },
                    ['dir', 'w', 'every', 'offset'],
                  ),
                  12,
                ),
                hearts: listOf(withSpot({ w: world }, ['w']), 6),
                item: withSpot({ what: { type: 'string', enum: ['tool', 'shard', 'treasure'] } }, [
                  'what',
                ]),
                back: withSpot({ to: { type: 'integer', minimum: 0, maximum: 5 } }, ['to']),
                guardian: plainSpot,
              },
            },
          },
        },
      },
    },
  },
} as const;

// The rooms of the test dungeon, the waiting room of a painted adventure: four of
// them in a ring, made by hand. The hall, with the gate into the finished game
// behind a shaft; the drop, the yard, and the store. A game of the hook crosses
// them with posts and crates; one of two worlds has the blueprint, where what is
// only planned stands already: a bridge to the gate, a gangway over the drop.
//
// Server and shell share them: every game paints these rooms in its own look
// while the player is in them (packages/server/src/pipeline/adventure2-paint.ts).
import {
  type Adventure2Foe,
  type Adventure2Idea,
  type Adventure2Room,
  type Adventure2Spot,
} from '@sparkade/shared';

/** The rows of rooms in the area's picture that are used. */
export const TEST_DUNGEON_ROWS = 2;
export const HALL = 0;
export const DROP = 1;
export const YARD = 2;
export const STORE = 3;

const HALL_ROWS = [
  '###############..###############',
  '#.........~~~......~~~.........#',
  '#.........~~~......~~~.........#',
  '#...####..~~~......~~~..####...#',
  '#...####..~~~~~~~~~~~~..####...#',
  '#.........~~~~~~~~~~~~.........#',
  '#.........~~~~~~~~~~~~.........#',
  '#...............................',
  '#...............................',
  '#..............................#',
  '#...##....................##...#',
  '#...##....................##...#',
  '#..............................#',
  '#..............................#',
  '#..............................#',
  '###############..###############',
];
const DROP_ROWS = [
  '################################',
  '#....~~~~~~~~~~~~~~~~~~~~~~....#',
  '#....~~~~~~~~~~~~~~~~~~~~~~....#',
  '#....~~~~~~~...~~~~~~..~~~~....#',
  '#....~~~~~~~...~~~~~~..~~~~....#',
  '#....~~~~~~~...~~~~~~~~~~~~....#',
  '#....~~~~~~~~~~~~~~~~~~~~~~....#',
  '.....~~~~~~~~~~~~~~~~~~~~~~....#',
  '.....~~..~~~~~~~~~~~~~~~~~~....#',
  '#....~~..~~~~~~~~...~~~~~~~....#',
  '#....~~~~~~~~~~~~...~~~~~~~....#',
  '#....~~~~~~~~~~~~~~~~~~~~~~....#',
  '#....~~~~~~~~~~~~~~~~~~~~~~....#',
  '#....###################.......#',
  '#....###################.......#',
  '########################..######',
];
const YARD_ROWS = [
  '########################..######',
  '#..............................#',
  '#..............................#',
  '#..............................#',
  '#.....##..............##.......#',
  '#.....##..............##.......#',
  '#..............................#',
  '...............~~~.............#',
  '...............~~~.............#',
  '#..............~~~.............#',
  '#.....##..............##.......#',
  '#.....##..............##.......#',
  '#..............................#',
  '#..............................#',
  '#..............................#',
  '################################',
];
const STORE_ROWS = [
  '###############..###############',
  '#..............................#',
  '#..............................#',
  '#..............................#',
  '#......~~..............##......#',
  '#######~~..............##......#',
  '#######~~......................#',
  '#......~~.......................',
  '#......~~.......................',
  '#......~~......................#',
  '#######~~..............##......#',
  '#######~~..............##......#',
  '#......~~......................#',
  '#..............................#',
  '#..............................#',
  '################################',
];

/** The rows with a rectangle of them turned into something else. */
const put = (
  rows: readonly string[],
  what: '.' | '#',
  [left, top]: readonly [number, number],
  [right, bottom]: readonly [number, number],
): string[] =>
  rows.map((row, y) =>
    y < top || y > bottom
      ? row
      : row.slice(0, left) + what.repeat(right - left + 1) + row.slice(right + 1),
  );

const nothing = {
  pools: [],
  stones: [],
  plates: [],
  foes: [],
  turrets: [],
  hearts: [],
} satisfies Partial<Adventure2Room>;

const ring: readonly Pick<Adventure2Room, 'kind' | 'cell' | 'start' | 'doors' | 'item'>[] = [
  {
    kind: 'gaps',
    cell: [0, 0],
    start: { x: 15, y: 11 },
    doors: [
      { side: 'n', at: 15, to: -1, on: true, barred: true },
      { side: 'e', at: 7, to: DROP },
      { side: 's', at: 15, to: STORE },
    ],
  },
  {
    kind: 'isles',
    cell: [1, 0],
    start: { x: 2, y: 7 },
    doors: [
      { side: 'w', at: 7, to: HALL },
      { side: 's', at: 24, to: YARD },
    ],
    item: { x: 21, y: 3, what: 'shard' },
  },
  {
    kind: 'yank',
    cell: [1, 1],
    start: { x: 28, y: 13 },
    doors: [
      { side: 'n', at: 24, to: DROP },
      { side: 'w', at: 7, to: STORE },
    ],
  },
  {
    kind: 'fill',
    cell: [0, 1],
    start: { x: 28, y: 7 },
    doors: [
      { side: 'n', at: 15, to: HALL },
      { side: 'e', at: 7, to: YARD },
    ],
    item: { x: 2, y: 8, what: 'shard' },
  },
];

const HOOK: readonly Partial<Adventure2Room>[] = [
  {
    worlds: [HALL_ROWS],
    // One to the gate, and one back while it is shut.
    posts: [
      { x: 14, y: 2 },
      { x: 17, y: 8 },
    ],
    stones: [
      { x: 7, y: 9 },
      { x: 24, y: 9 },
    ],
  },
  {
    worlds: [DROP_ROWS],
    posts: [
      { x: 12, y: 4 },
      { x: 18, y: 10 },
      { x: 22, y: 4 },
      { x: 27, y: 8 },
      { x: 4, y: 10 },
    ],
  },
  { worlds: [YARD_ROWS] },
  {
    worlds: [STORE_ROWS],
    stones: [
      { x: 5, y: 7 },
      { x: 3, y: 7 },
      { x: 18, y: 4 },
    ],
  },
];
const WORLDS: readonly Partial<Adventure2Room>[] = [
  // The bridge to the gate.
  {
    worlds: [HALL_ROWS, put(HALL_ROWS, '.', [14, 4], [17, 6])],
    stones: [
      { x: 7, y: 9 },
      { x: 24, y: 9 },
    ],
  },
  // The gangway over the drop, with a way off it to the cog.
  {
    worlds: [DROP_ROWS, put(put(DROP_ROWS, '.', [5, 7], [26, 8]), '.', [21, 5], [22, 6])],
  },
  { worlds: [YARD_ROWS, put(YARD_ROWS, '.', [15, 7], [17, 9])] },
  // Planks into the chamber, and a wall before them: who crosses at the brink is
  // past it.
  {
    worlds: [STORE_ROWS, put(put(STORE_ROWS, '.', [7, 7], [8, 9]), '#', [11, 1], [12, 14])],
  },
];

/** Who is in the yard, and comes back there for more. `throwers`: once the
 * game's own are painted. */
export const packOf = (idea: Adventure2Idea, throwers: boolean): readonly Adventure2Foe[] =>
  idea === 'hook'
    ? [
        { kind: 'shield', x: 11, y: 7, w: 0 },
        { kind: 'grunt', x: 13, y: 3, w: 0 },
        throwers ? { kind: 'archer', x: 4, y: 12, w: 0 } : { kind: 'grunt', x: 13, y: 12, w: 0 },
      ]
    : [
        { kind: 'shield', x: 11, y: 7, w: 0 },
        { kind: 'grunt', x: 13, y: 3, w: 0 },
        { kind: 'grunt', x: 13, y: 12, w: 1 },
        { kind: 'grunt', x: 19, y: 8, w: 1 },
      ];

export const testDungeonRooms = (idea: Adventure2Idea): Adventure2Room[] =>
  ring.map((room, n) => ({
    ...nothing,
    ...room,
    ...(idea === 'hook' ? HOOK : WORLDS)[n]!,
    ...(n === YARD ? { foes: packOf(idea, false) } : {}),
    worlds: (idea === 'hook' ? HOOK : WORLDS)[n]!.worlds!,
  }));

/** Names these very walls and drops: a painting of others is not walked on. */
export function testDungeonKey(idea: Adventure2Idea): string {
  let key = 5381;
  for (const { cell, worlds } of testDungeonRooms(idea))
    for (const letter of `${cell}${worlds.flat().join('')}`)
      key = (Math.imul(key, 33) ^ letter.charCodeAt(0)) >>> 0;
  return key.toString(36);
}

/** Where the guardian of the game stands under its cloth, in the hall: on the
 * block to the left, in tiles. */
export const STATUE: Adventure2Spot = { x: 6, y: 4.75 };

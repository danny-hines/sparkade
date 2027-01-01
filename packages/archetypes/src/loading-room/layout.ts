// The loading room as a place: its tiles, where its machines stand, and the
// platformer spec it runs on. World units (16 to a tile) unless noted.
//
//   machine ──► belt ───────────────► pipe ──► tank
//                                              door (under the tank)
import type { PlatformerEntity, PlatformerSpec } from '@sparkade/shared';

const T = 16;

/** '#' block, '=' one-way walkway, '>' the belt (it carries whoever stands on
 * it). The room has no pits and nothing that hurts. */
export const ROOM_TILES: readonly string[] = [
  '################################################',
  '#..............................................#',
  '#..............................................#',
  '#..=======.....................................#',
  '#............===.====.====.====................#',
  '#..............................................#',
  '#..............................................#',
  '#..........>>>>>>>>>>>>>>>>>>>>>>>.............#',
  '#..............................................#',
  '#........##....................................#',
  '#.......###....................................#',
  '################################################',
  '################################################',
];

export const ROOM_COLS = ROOM_TILES[0]!.length;
export const ROOM_ROWS = ROOM_TILES.length;
export const ROOM_W = ROOM_COLS * T;
export const ROOM_H = ROOM_ROWS * T;

/** Top of the floor, and of the belt. */
export const FLOOR_Y = 11 * T;
export const BELT_Y = 7 * T;
export const BELT_LEFT = 11 * T;
export const BELT_RIGHT = 34 * T;
/** The engine carries a player on a belt at this speed; the pieces ride along
 * at the same one, so a player can stand beside them. */
export const BELT_SPEED = 42;

// Where things are in the painted room (scripts/loading-room-art.mts paints
// each over a guide drawn at these places).
export const MACHINE = { x: 44, y: 52, w: 128, h: FLOOR_Y - 52 } as const;
/** The glass of the machine's status screen. */
export const SCREEN = { x: 58, y: 78, w: 84, h: 38 } as const;
/** The row of lamps over it. */
export const LAMPS = { x: 57, y: 62.2, gap: 16, count: 7 } as const;
/** How many teeth the painted cog has. */
export const COG_TEETH = 8;
/** The three round wells the cogs turn in: middle, and the cog's size. */
export const COGS = [
  { x: 72, y: 146, size: 30, speed: 0.9 },
  { x: 112, y: 146, size: 23, speed: -1.2 },
  { x: 150, y: 140, size: 17.5, speed: 1.6 },
] as const;
/** The upper crates (tiles 9 and 10 of row 9), which hide part of that last
 * well and of the cog in it. */
export const CRATES = { x: 9 * T, y: 9 * T, w: 2 * T, h: T } as const;
/** Where a piece leaves the machine, above the belt. */
export const OUTLET = { x: 188, y: 84 } as const;
/** Where the pipe takes a piece off the belt. */
export const PIPE_MOUTH = { x: 524, y: 80 } as const;
export const PIPE_PATH: readonly { x: number; y: number }[] = [
  PIPE_MOUTH,
  { x: 524, y: 28 },
  { x: 604, y: 28 },
  { x: 628, y: 49.8 },
];
/** The end of the pipe that hangs into the tank: the box its cut-out fills.
 * The path above stops at the middle of its opening. */
export const NOZZLE = { x: 594, y: 12, w: 46, h: 54 } as const;
/** Inside the tank's glass, and the beam under it that carries the title. */
export const TANK = { x: 596, y: 21, w: 139, h: 96, r: 17, beam: 122 } as const;
/** The doorway in the tank's base, and the lamps beside it. */
export const DOOR = {
  x: 664,
  y: 132.4,
  w: 37.8,
  h: 41.2,
  r: 2.6,
  lamps: [632, 696],
  lampY: 142,
} as const;
export const BUTTON = { x: 232, w: 15 } as const;

/** In front of the machine, with the start of the belt in view. */
export const ROOM_SPAWN = { x: 6, y: 10 } as const;

const bolt = (x: number, y: number): PlatformerEntity => ({ type: 'coin', x, y });

/** Loose bolts to pick up, a spring by the pipe, and a lift up the machine. */
export const ROOM_ENTITIES: readonly PlatformerEntity[] = [
  bolt(4, 2),
  bolt(6, 2),
  bolt(8, 2),
  bolt(14, 3),
  bolt(18, 3),
  bolt(19, 3),
  bolt(23, 3),
  bolt(24, 3),
  bolt(28, 3),
  bolt(29, 3),
  // Straight above the spring.
  bolt(35, 4),
  bolt(19, 10),
  bolt(22, 10),
  bolt(25, 10),
  bolt(28, 10),
  bolt(45, 10),
  { type: 'spring', x: 35, y: 10 },
  { type: 'movingPlatform', x: 1, y: 9, props: { dx: 0, dy: -6.6, periodMs: 6400 } },
];
export const ROOM_BOLTS = ROOM_ENTITIES.filter((entity) => entity.type === 'coin').length;

/** Steel and shadow, with one warm accent; the game's own colours arrive with
 * its design (`LoadingRoomState.setGame`). */
export const ROOM_PALETTE: readonly string[] = [
  '#000000',
  '#0b0f1a',
  '#141c2e',
  '#22304a',
  '#3a4d6e',
  '#3fd0c9',
  '#2a8f95',
  '#b9c6d8',
  '#4a6db5',
  '#7a97d8',
  '#ffd75e',
  '#e0503a',
  '#ff9e3a',
  '#ffcf3e',
  '#9ad8ff',
  '#f1f5fb',
];

const REST = Array.from({ length: 16 }, () => '-');
const quiet = { pulse1: REST, pulse2: REST, bass: REST, drums: REST };

/** A quiet work-floor loop: clanking hats, a walking bass, a few high plinks. */
const bar = (bass: [string, string, string], plinks: [string, string, string]) => ({
  bass: `${bass[0]}:3 - - ${bass[1]}:1 ${bass[2]}:2 - ${bass[1]}:2 - ${bass[0]}:3 - - ${bass[1]}:1 ${bass[2]}:2 - ${bass[0]}:2 -`.split(
    ' ',
  ),
  drums: 'K - H - H - S - K - H K H - S H'.split(' '),
  pulse1:
    `- - ${plinks[0]}:1 - - - ${plinks[1]}:1 - - - ${plinks[2]}:2 - - - ${plinks[1]}:1 -`.split(
      ' ',
    ),
  pulse2: `${plinks[0]}:6 - - - - - - - ${plinks[1]}:6 - - - - - - -`
    .replace(/([A-G])5/g, '$14')
    .split(' '),
});

/** The spec the shared platformer runs the room from. It is never stored,
 * linted or generated, and its story and boss are never reached. */
export function loadingRoomSpec(): PlatformerSpec {
  return {
    specVersion: 1,
    archetype: 'platformer',
    seed: 20261221,
    meta: { title: 'The workshop', tagline: '', heroConcept: '' },
    palette: [...ROOM_PALETTE],
    story: { intro: [], levelIntros: [''], bossIntro: '', victory: [], defeat: [] },
    sprites: {
      assign: { coin: 'custom:bolt' },
      custom: {
        bolt: {
          w: 16,
          h: 16,
          rows: [
            '................',
            '................',
            '.....111111.....',
            '....17ffff71....',
            '...17ffffff71...',
            '..17fff11fff71..',
            '..1fff1..1fff1..',
            '..1ff1....1ff1..',
            '..17f1....1f71..',
            '..177f1..1f771..',
            '..1777f11f7771..',
            '...1777777771...',
            '....17777771....',
            '.....111111.....',
            '................',
            '................',
          ],
        },
      },
    },
    levels: [
      {
        name: 'The workshop',
        musicSong: 'theme',
        tiles: [...ROOM_TILES],
        legend: { '#': 'solid', '=': 'platform', '>': 'conveyorRight' },
        entities: ROOM_ENTITIES.map((entity) => ({ ...entity })),
        playerSpawn: { ...ROOM_SPAWN },
        exit: { x: 41, y: 10 },
      },
    ],
    boss: { name: '', hp: 1, phases: [{ attacks: ['stomp'], tempo: 1 }] },
    music: {
      bpm: 104,
      key: 'A minor',
      instruments: {
        pulse1: { duty: 0.125, decay: 0.16, vol: 0.32 },
        pulse2: { duty: 0.25, decay: 0.5, vol: 0.14 },
        bass: { decay: 0.24, vol: 0.5 },
        drums: { vol: 0.3 },
      },
      patterns: {
        workA: bar(['A1', 'E2', 'A2'], ['A5', 'C5', 'E5']),
        workB: bar(['F1', 'C2', 'F2'], ['A5', 'C5', 'F5']),
        workC: bar(['C2', 'G2', 'C3'], ['G5', 'C5', 'E5']),
        workD: bar(['G1', 'D2', 'G2'], ['G5', 'B5', 'D5']),
        rest: quiet,
      },
      songs: { theme: ['workA', 'workB', 'workC', 'workD'], boss: ['rest'] },
      jingles: { victory: quiet, gameover: quiet, levelIntro: quiet },
    },
    backdrop: 'circuit',
    weather: 'none',
    lighting: 'none',
    playerHeightTiles: 2,
    platformerScale: 'heroic',
    platformerArtDensity: 'detailed',
    movementProfile: 'balanced',
    scoring: {
      events: { enemyKill: 0, pickup: 0, bossHit: 0, levelClear: 0 },
      timeBonusPerSecond: 0,
    },
  } as PlatformerSpec;
}

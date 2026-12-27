// The versions of each move, and who gets which. Every fighter is painted over
// a mannequin; a mannequin has several ways to stand, punch, kick, jump and
// win, and each fighter gets one of each before it is painted, so no two of a
// game fight alike. A version is only looks: how long a move takes and how far
// it reaches is the rules' business and the same for all.
import { Rng } from '@sparkade/engine';
import type { FighterCharacter } from '@sparkade/shared';
import type { FighterMoveFrames, FighterMoves } from './frames';

export type MannequinBody = 'lean' | 'heavy';
/** How a fighter carries itself; a version is likelier for one it suits. */
export type FighterTemper = 'quick' | 'calm' | 'showy' | 'rough';

export const MOVE_SLOTS = [
  'stance',
  'punchHigh',
  'kickHigh',
  'punchLow',
  'kickLow',
  'jump',
  'win',
] as const;
export type MoveSlot = (typeof MOVE_SLOTS)[number];
/** One version of every move, by id. */
export type MoveMix = { body: MannequinBody } & Record<MoveSlot, string>;

interface Version<T> {
  name: string;
  suits: readonly FighterTemper[];
  moves: T;
}
/** Standing, walking and blocking go together: a stance is one person. */
type Stance = Pick<FighterMoves, 'walk' | 'idle'>;
interface Versions {
  stance: Record<string, Version<Stance>>;
  punchHigh: Record<string, Version<FighterMoveFrames>>;
  kickHigh: Record<string, Version<FighterMoveFrames>>;
  punchLow: Record<string, Version<FighterMoveFrames>>;
  kickLow: Record<string, Version<FighterMoveFrames>>;
  jump: Record<string, Version<FighterMoves['jump']>>;
  win: Record<string, Version<FighterMoves['win']>>;
}

/** Two frames of wind-up at most fit a quick blow: a punch is out in under a
 * tenth of a second, a kick a little later. */
const parts = (
  startup: FighterMoveFrames['startup'],
  hit: string,
  recovery: FighterMoveFrames['recovery'],
): FighterMoveFrames => ({ startup, active: [[hit, 1]], recovery });
const AIR_ATTACKS = {
  airPunch: parts([['airKick0', 1]], 'airPunch', [
    ['airPunch', 1],
    ['airKick0', 1],
  ]),
  airKick: parts([['airKick0', 1]], 'airKick1', [
    ['airKick1', 1],
    ['airKick0', 1],
  ]),
};
const SWEEP = parts(
  [
    ['sweep0', 1],
    ['sweep1', 1],
  ],
  'sweep2',
  [
    ['sweep2', 2],
    ['sweep1', 2],
    ['sweep0', 2],
  ],
);
const JAB = parts([['jab0', 1]], 'jab1', [
  ['jab1', 2],
  ['jab0', 3],
]);
/** Wind-up in two frames, the blow, and one frame of drawing back. */
const punch = (n = 'punch') =>
  parts(
    [
      [`${n}0`, 1],
      [`${n}1`, 1],
    ],
    `${n}2`,
    [
      [`${n}2`, 3],
      [`${n}3`, 2],
    ],
  );
const WIN = { frames: ['win0', 'win1', 'win2', 'win3'], beatS: 0.12 };
const TUCK: FighterMoves['jump'] = [
  ['air0', -190],
  ['air1', 170],
  ['air2', 999],
];
const breathe = (beatS: number) => ({ frames: ['idle0', 'idle1', 'idle2', 'idle1'], beatS });

export const MOVE_VERSIONS: Record<MannequinBody, Versions> = {
  lean: {
    stance: {
      boxer: {
        name: 'boxer',
        suits: ['quick'],
        moves: { walk: { frames: 8, stride: 269 }, idle: breathe(0.17) },
      },
      kungfu: {
        name: 'kung fu',
        suits: ['calm'],
        moves: {
          walk: { frames: 8, stride: 425 },
          idle: { frames: ['idle0', 'idle1', 'idle2', 'idle3', 'idle2', 'idle1'], beatS: 0.24 },
        },
      },
      dance: {
        name: 'capoeira',
        suits: ['showy'],
        moves: { walk: { frames: 8, stride: 430 }, idle: breathe(0.2) },
      },
      brawl: {
        name: 'street brawler',
        suits: ['rough'],
        moves: { walk: { frames: 8, stride: 250 }, idle: breathe(0.14) },
      },
    },
    punchHigh: {
      straight: {
        name: 'straight punch',
        suits: ['quick', 'calm'],
        moves: parts([['punch0', 1]], 'punch1', [
          ['punch1', 2],
          ['punch2', 3],
        ]),
      },
      backfist: { name: 'spinning backfist', suits: ['showy', 'quick'], moves: punch() },
      palm: { name: 'palm strike', suits: ['calm'], moves: punch() },
      over: { name: 'overhand punch', suits: ['rough'], moves: punch() },
    },
    kickHigh: {
      heel: {
        name: 'spinning heel kick',
        suits: ['showy', 'quick'],
        moves: parts(
          [
            ['kick0', 2],
            ['kick1', 3],
            ['kick2', 3],
          ],
          'kick3',
          [
            ['kick3', 3],
            ['kick4', 4],
          ],
        ),
      },
      boot: {
        name: 'front kick',
        suits: ['rough'],
        moves: parts(
          [
            ['kick0', 1],
            ['kick1', 1],
            ['kick2', 1],
          ],
          'kick3',
          [
            ['kick3', 3],
            ['kick4', 4],
          ],
        ),
      },
      axe: {
        name: 'axe kick',
        suits: ['showy', 'rough'],
        moves: parts(
          [
            ['kick0', 2],
            ['kick1', 3],
            ['kick2', 1],
          ],
          'kick3',
          [
            ['kick3', 3],
            ['kick4', 3],
          ],
        ),
      },
      side: {
        name: 'side kick',
        suits: ['calm', 'quick'],
        moves: parts(
          [
            ['kick0', 1],
            ['kick1', 1],
          ],
          'kick2',
          [
            ['kick2', 3],
            ['kick3', 2],
            ['kick4', 2],
          ],
        ),
      },
    },
    punchLow: {
      jab: { name: 'low jab', suits: ['quick'], moves: JAB },
      hook: {
        name: 'low hook',
        suits: ['rough', 'showy'],
        moves: parts(
          [
            ['jab0', 1],
            ['jab1', 1],
          ],
          'jab2',
          [
            ['jab2', 2],
            ['jab1', 2],
          ],
        ),
      },
      palms: {
        name: 'double palm push',
        suits: ['calm'],
        moves: parts(
          [
            ['jab0', 1],
            ['jab1', 1],
          ],
          'jab2',
          [
            ['jab2', 2],
            ['jab0', 2],
          ],
        ),
      },
    },
    kickLow: {
      sweep: { name: 'sweep', suits: ['quick', 'calm'], moves: SWEEP },
      spin: {
        name: 'spinning low kick',
        suits: ['showy', 'calm'],
        moves: parts(
          [
            ['sweep0', 2],
            ['sweep1', 1],
            ['sweep2', 1],
          ],
          'sweep3',
          [
            ['sweep3', 3],
            ['sweep2', 1],
            ['sweep1', 2],
          ],
        ),
      },
      slide: {
        name: 'slide',
        suits: ['rough', 'quick'],
        moves: parts(
          [
            ['sweep0', 1],
            ['sweep1', 1],
          ],
          'sweep2',
          [
            ['sweep2', 3],
            ['sweep3', 3],
          ],
        ),
      },
    },
    jump: {
      tuck: { name: 'spring jump', suits: ['quick', 'rough'], moves: TUCK },
      flip: {
        name: 'backflip',
        suits: ['showy', 'quick'],
        moves: [
          ['air0', -230],
          ['air1', -125],
          ['air2', -25],
          ['air3', 75],
          ['air4', 185],
          ['air5', 999],
        ],
      },
      crane: { name: 'crane leap', suits: ['calm', 'showy'], moves: TUCK },
    },
    win: {
      fist: { name: 'raised fist', suits: ['quick'], moves: WIN },
      bow: { name: 'bow', suits: ['calm'], moves: { ...WIN, beatS: 0.2 } },
      arms: { name: 'folded arms', suits: ['rough', 'calm'], moves: { ...WIN, beatS: 0.16 } },
      cheer: { name: 'jump for joy', suits: ['showy', 'quick'], moves: { ...WIN, beatS: 0.14 } },
    },
  },
  heavy: {
    stance: {
      wrestler: {
        name: 'wrestler',
        suits: ['rough', 'showy'],
        moves: { walk: { frames: 8, stride: 280 }, idle: breathe(0.26) },
      },
      sumo: {
        name: 'sumo',
        suits: ['calm', 'quick'],
        moves: { walk: { frames: 8, stride: 150 }, idle: breathe(0.28) },
      },
    },
    punchHigh: {
      swing: {
        name: 'swinging punch',
        suits: ['quick', 'calm'],
        moves: parts(
          [
            ['punch0', 4],
            ['punch1', 2],
          ],
          'punch2',
          [
            ['punch2', 3],
            ['punch1', 3],
          ],
        ),
      },
      smash: { name: 'two-handed smash', suits: ['rough', 'showy'], moves: punch() },
    },
    kickHigh: {
      boot: {
        name: 'stamping kick',
        suits: ['calm', 'showy'],
        moves: parts(
          [
            ['kick0', 1],
            ['kick1', 1],
            ['kick2', 1],
          ],
          'kick3',
          [
            ['kick3', 3],
            ['kick4', 4],
          ],
        ),
      },
      charge: { name: 'shoulder charge', suits: ['rough', 'quick'], moves: punch('kick') },
    },
    punchLow: { jab: { name: 'low jab', suits: [], moves: JAB } },
    kickLow: { sweep: { name: 'sweep', suits: [], moves: SWEEP } },
    jump: { hop: { name: 'heavy hop', suits: [], moves: TUCK } },
    win: {
      fist: { name: 'raised fist', suits: ['rough', 'quick'], moves: WIN },
      flex: { name: 'muscle pose', suits: ['showy', 'calm'], moves: { ...WIN, beatS: 0.16 } },
    },
  },
};

export function versionsOf(body: MannequinBody, slot: MoveSlot): string[] {
  return Object.keys(MOVE_VERSIONS[body][slot]);
}

/** What a version is called, in plain words: "spinning backfist". */
export function versionName(body: MannequinBody, slot: MoveSlot, id: string): string {
  return versionOf(body, slot, id).name;
}

function versionOf(body: MannequinBody, slot: MoveSlot, id: string): Version<unknown> {
  const version = (MOVE_VERSIONS[body][slot] as Record<string, Version<unknown>>)[id];
  if (!version) throw new Error(`No ${body} ${slot} version "${id}"`);
  return version;
}

/** The frame list a fighter with this mix plays from. */
export function movesOf(mix: MoveMix): FighterMoves {
  const all = MOVE_VERSIONS[mix.body];
  for (const slot of MOVE_SLOTS) versionOf(mix.body, slot, mix[slot]);
  return {
    ...all.stance[mix.stance]!.moves,
    attacks: {
      ...AIR_ATTACKS,
      punchHigh: all.punchHigh[mix.punchHigh]!.moves,
      kickHigh: all.kickHigh[mix.kickHigh]!.moves,
      punchLow: all.punchLow[mix.punchLow]!.moves,
      kickLow: all.kickLow[mix.kickLow]!.moves,
    },
    jump: all.jump[mix.jump]!.moves,
    win: all.win[mix.win]!.moves,
  };
}

/** How a character carries itself, as far as its numbers tell. */
export function temperOf(
  c: Pick<FighterCharacter, 'combatProfile' | 'speedScale' | 'powerScale'>,
): FighterTemper {
  if ((c.powerScale ?? 1) >= 1.08) return 'rough';
  if ((c.speedScale ?? 1) >= 1.08) return 'quick';
  if (c.combatProfile === 'rushdown') return 'quick';
  return c.combatProfile === 'rangedControl' ? 'showy' : 'calm';
}

/** Stances the player never gets: the capoeira guard keeps a forearm across
 * the face, and the player's is often their own. */
const RIVALS_ONLY: readonly string[] = ['dance'];

export interface CastMember {
  temper: FighterTemper;
  /** A big, heavy mannequin. Opponents only: the player never gets one. */
  heavy?: boolean;
}

/** Gives every fighter of a game its moves, the player first. Opponents never
 * stand like the player, and a version comes back only once the others have
 * had their turn, or nearly. */
export function castMoves(
  seed: number,
  player: Pick<CastMember, 'temper'>,
  opponents: readonly CastMember[],
): MoveMix[] {
  const rng = new Rng(seed);
  const used = new Map<string, number>();
  const cast: MoveMix[] = [];
  for (const member of [{ temper: player.temper } as CastMember, ...opponents]) {
    const body: MannequinBody = member.heavy ? 'heavy' : 'lean';
    const mix = { body } as MoveMix;
    for (const slot of MOVE_SLOTS) {
      let ids = versionsOf(body, slot);
      const times = (id: string) => used.get(`${body} ${slot} ${id}`) ?? 0;
      if (slot === 'stance') {
        const [player] = cast;
        ids = ids.filter((id) =>
          player ? player.body !== body || id !== player.stance : !RIVALS_ONLY.includes(id),
        );
        const fewest = Math.min(...ids.map(times));
        ids = ids.filter((id) => times(id) === fewest);
      }
      mix[slot] = weighted(rng, ids, (id) => {
        const suits = versionOf(body, slot, id).suits.includes(member.temper);
        return (suits ? 3 : 1) / (1 + 3 * times(id)) ** 2;
      });
      used.set(`${body} ${slot} ${mix[slot]}`, times(mix[slot]) + 1);
    }
    cast.push(mix);
  }
  return cast;
}

function weighted(rng: Rng, ids: readonly string[], weight: (id: string) => number): string {
  let left = rng.next() * ids.reduce((sum, id) => sum + weight(id), 0);
  for (const id of ids) if ((left -= weight(id)) < 0) return id;
  return ids[ids.length - 1]!;
}

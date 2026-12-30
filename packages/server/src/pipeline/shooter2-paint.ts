// Paints a V2 vertical shooter: every picture of the game, in the order each
// needs the others. What a picture shows is in shooter2-prompts.ts, and how a
// painting becomes the game's own art in assets/shooter2-*.ts; here is only
// what is asked for when, what is asked for again, and what is done without.
//
//   ship ----> guide board -> roll sheets -> roll
//    |                                                    boss -> wreck -> wreck
//    +----------- cover -> the pilot's three story cards ---+-> the boss's card
//                 cover -> the player's portrait -> the same one, sad
//   three fleets, pickups, shots, blast, mine, lightning, cloud -> cast
//   each level's ground, strip by strip; the boss's, and the piece that loops it
//
// The ship, the first fleet and the flagship are the game: without one of them
// there is none. Everything else has something to fall back on.
import type { PaintedPlace, Shooter2ArtManifest, Shooter2Ground } from '@sparkade/shared';
import { normalizeKeyArt, prepareImageReference, type StoryArtRole } from '../assets/game-art';
import {
  CARD_SHEET,
  cardLayout,
  coverForCards,
  cutCards,
  drawnCard,
  pilotOnCover,
  plainPortrait,
  type PilotCard,
  type ShipView,
} from '../assets/shooter2-cards';
import {
  SHEET_SIZES,
  cutBlast,
  cutBoss,
  cutFleet,
  cutGlows,
  cutLightning,
  cutMine,
  cutPickups,
  cutWisps,
  cutWreck,
  packBoss,
  packCast,
  type CastPictures,
} from '../assets/shooter2-cast';
import {
  LOOP_HEIGHT,
  STRIP_HEIGHT,
  STRIP_WIDTH,
  checkPaintedOn,
  joinLoop,
  joinStrips,
  keepStrip,
  loopInput,
  mirroredStrip,
  nextStripInput,
  type Ground,
} from '../assets/shooter2-ground';
import type { Raster } from '../assets/shooter2-raster';
import {
  ROLL_BOARD,
  ROLL_FIT,
  bestRollSheet,
  cutRollSheet,
  cutShip,
  packRoll,
  rollGuide,
  shipPicture,
  standingShip,
  type RollGuide,
} from '../assets/shooter2-roll';
import { SHIP_SIZE, standInPainting, type StandIn } from '../assets/shooter2-standins';
import {
  TRIES,
  kept,
  needed,
  orPlain,
  painted,
  stripByStrip,
  type PaintKit,
  type ShowSoFar,
} from './painting';
import { OWN_PORTRAITS, ownPortraits } from './own-portraits';
import type { PortraitMood } from './painted-job';
import { settleAll } from './parallel';
import {
  BLAST_PROMPT,
  LIGHTNING_PROMPT,
  WISPS_PROMPT,
  bossPrompt,
  cardPrompt,
  cardsPrompt,
  coverPrompt,
  fleetPrompt,
  glowsPrompt,
  loopPrompt,
  minePrompt,
  pickupsPrompt,
  portraitPrompt,
  rollPrompt,
  shipPrompt,
  stripPrompt,
  wreckPrompt,
  type SceneWorld,
  type SeenFrom,
} from './shooter2-prompts';
import {
  SHOOTER2_LEVELS,
  shooter2Newcomers,
  type Shooter2Fleet,
  type Shooter2Place,
  type Shooter2World,
} from './shooter2-world';

export type Shooter2Kit = PaintKit<Shooter2World>;

const PREFIX = 'shooter2-';
/** Paintings in a game when each is right at the first try, and a few more for
 * the ones that are not: what an estimate counts. */
export const SHOOTER2_PAINTINGS = 35;
interface Ship {
  /** As it was painted, on its green ground (PNG): what the painters of the
   * roll and of the story cards look at. */
  painting: Buffer;
  /** Cut out alone, on nothing (PNG). */
  picture: Buffer;
  /** The same, small, for the building screen (WebP). */
  standing: Buffer;
  guide: RollGuide;
}

async function paintShip(kit: Shooter2Kit): Promise<Ship> {
  return needed(
    kit,
    {
      role: `${PREFIX}ship`,
      label: 'The ship',
      prompt: shipPrompt(kit.world),
      ...SHIP_SIZE,
    },
    async (painting) => {
      const cut = await cutShip(painting);
      const [picture, standing, guide] = await Promise.all([
        shipPicture(cut),
        standingShip(cut),
        rollGuide(cut),
      ]);
      return { painting, picture, standing, guide };
    },
  );
}

export type Roll = Awaited<ReturnType<typeof packRoll>>;

/** The painted ship turned by the computer. */
const turnedRoll = (kit: Shooter2Kit, { guide }: Ship): Promise<Roll> =>
  kept(kit, 'turned-roll', [guide.board], async () =>
    packRoll(await cutRollSheet(guide.board, guide), guide),
  );

/** The best of several sheets of the roll; failing all, the ship turned by the
 * computer. */
async function paintRoll(kit: Shooter2Kit, made: Ship): Promise<Roll> {
  const { painting: ship, guide } = made;
  const sheet = (n: number) =>
    painted(
      kit,
      {
        role: `${PREFIX}roll-${n}`,
        label: 'The barrel roll',
        prompt: rollPrompt(kit.world),
        ...ROLL_BOARD,
        image: guide.board,
        references: [ship],
      },
      1,
      async (painting) => {
        const { worst, mirrored, ...sheet } = await cutRollSheet(painting, guide);
        return { worst, mirrored, roll: await packRoll({ worst, mirrored, ...sheet }, guide) };
      },
    );
  const best = (sheets: Awaited<ReturnType<typeof sheet>>[]) =>
    bestRollSheet(sheets.filter((made) => made !== null).filter(({ worst }) => worst >= ROLL_FIT))
      ?.roll;
  const first = best(await settleAll([sheet(1), sheet(2)]));
  if (first) return first;
  kit.note('The barrel roll: painting it again');
  const again = best([await sheet(3)]);
  if (again) return again;
  kit.note('The barrel roll: turned by the computer instead');
  return turnedRoll(kit, made);
}

export type Cast = Awaited<ReturnType<typeof packCast>>;

/** How a game type's enemies are painted: from above, or from the side. */
export interface CastLook {
  /** What its paintings' roles begin with. */
  prefix: string;
  fleetPrompt(fleet: Shooter2Fleet): string;
  bossPrompt: string;
  symmetrical: boolean;
  packBoss(stages: readonly Raster[]): Promise<BossPack>;
  standIn(name: StandIn, image?: Buffer): Promise<Buffer>;
}
type CastWorld = Pick<
  Shooter2World,
  'fleets' | 'newcomer' | 'pickups' | 'shots' | 'mine' | 'lightning' | 'sky' | 'boss'
>;

const fromAbove = (world: Shooter2World): CastLook => ({
  prefix: PREFIX,
  fleetPrompt,
  bossPrompt: bossPrompt(world),
  symmetrical: true,
  packBoss,
  standIn: standInPainting,
});

export async function paintCast(kit: PaintKit<CastWorld>, look: CastLook): Promise<Cast> {
  const { world } = kit;
  const { prefix, fleetPrompt, symmetrical } = look;
  const newcomers = shooter2Newcomers(world);
  const first = needed(
    kit,
    {
      role: `${prefix}fleet-level1`,
      label: 'The enemies of level 1',
      prompt: fleetPrompt(world.fleets.level1),
      ...SHEET_SIZES.fleet,
    },
    (painting) => cutFleet(painting, 'pod', undefined, { symmetrical }),
  );
  // A later level without its own fleet meets the first one again, and its
  // newcomer comes in the shape of the first fleet's heaviest craft.
  const later = async (level: 'level2' | 'level3'): Promise<CastPictures> => {
    const newcomer = newcomers[level];
    const fleet = await painted(
      kit,
      {
        role: `${prefix}fleet-${newcomer}`,
        label: `The enemies of level ${level.slice(-1)}`,
        prompt: fleetPrompt(world.fleets[level]),
        ...SHEET_SIZES.fleet,
      },
      TRIES.other,
      (painting) => cutFleet(painting, newcomer, level, { symmetrical }),
    );
    if (fleet) return fleet;
    kit.note(`Level ${level.slice(-1)} meets the enemies of level 1 again`);
    const base = await first;
    return { [newcomer]: newcomer === 'minelayer' ? base.tank! : base.turret! };
  };
  const sheet = (
    name: 'pickups' | 'glows' | 'blast' | 'mine' | 'lightning' | 'wisps',
    label: string,
    prompt: string,
    cut: (painting: Buffer) => Promise<CastPictures>,
  ) =>
    orPlain(kit, { role: `${prefix}${name}`, label, prompt, ...SHEET_SIZES[name] }, cut, () =>
      look.standIn(name),
    );
  const cloudy = SHOOTER2_LEVELS.some((level) => world.sky[level].cloud > 0);
  const parts = await settleAll<Promise<CastPictures>[]>([
    first,
    later('level2'),
    later('level3'),
    sheet('pickups', 'The power-ups', pickupsPrompt(world), cutPickups),
    sheet('glows', 'The shots', glowsPrompt(world), cutGlows),
    sheet('blast', 'The explosions', BLAST_PROMPT, cutBlast),
    sheet('mine', 'The mines', minePrompt(world), cutMine),
    ...(world.lightning !== 'none'
      ? [sheet('lightning', 'The lightning', LIGHTNING_PROMPT, cutLightning)]
      : []),
    ...(cloudy ? [sheet('wisps', 'The low cloud', WISPS_PROMPT, cutWisps)] : []),
  ]);
  const cast = Object.assign({}, ...parts) as CastPictures;
  return kept(
    kit,
    `cast ${Object.entries(cast)
      .map(([name, { w, h }]) => `${name} ${w}x${h}`)
      .join(', ')}`,
    Object.values(cast).map(({ data }) => data),
    () => packCast(cast),
  );
}

/** The flagship whole, as it was painted (PNG). */
export async function paintFlagship(
  kit: PaintKit<CastWorld>,
  { prefix, bossPrompt: prompt, symmetrical }: CastLook,
): Promise<Buffer> {
  return needed(
    kit,
    {
      role: `${prefix}boss`,
      label: 'The flagship',
      prompt,
      ...SHEET_SIZES.boss,
    },
    async (painting) => {
      await cutBoss(painting, { symmetrical });
      return painting;
    },
  );
}

export type BossPack = Awaited<ReturnType<typeof packBoss>>;

/** The flagship as it is until its wrecks are painted: whole to the end. */
export const wholeBoss = (
  kit: PaintKit<CastWorld>,
  whole: Buffer,
  { symmetrical, packBoss }: CastLook,
): Promise<BossPack> =>
  kept(kit, 'boss', [whole], async () => packBoss([await cutBoss(whole, { symmetrical })]));

/** The flagship whole, damaged, and almost destroyed: each is painted over the
 * last. It has fewer looks when one cannot be. */
export async function paintWrecks(
  kit: PaintKit<CastWorld>,
  whole: Buffer,
  { prefix, symmetrical, packBoss }: CastLook,
): Promise<BossPack> {
  const stages = [whole];
  for (const n of [1, 2] as const) {
    const wreck = await painted(
      kit,
      {
        role: `${prefix}wreck-${n}`,
        label: n === 1 ? 'The damaged flagship' : 'The broken flagship',
        prompt: wreckPrompt(kit.world, n),
        ...SHEET_SIZES.boss,
        image: stages.at(-1)!,
      },
      TRIES.other,
      async (painting) => {
        await cutWreck(painting, await cutBoss(whole, { symmetrical }));
        return painting;
      },
    );
    if (!wreck) break;
    stages.push(wreck);
  }
  return kept(kit, 'boss', stages, async () => {
    const cut = await cutBoss(whole, { symmetrical });
    return packBoss([
      cut,
      ...(await Promise.all(stages.slice(1).map((wreck) => cutWreck(wreck, cut)))),
    ]);
  });
}

/** Strips of level 1 that are enough to begin with, where a game is played
 * before all of them are painted: the next one is there long before the player
 * is. */
export const ENOUGH_STRIPS = 2;

/** A place, from where the level starts to where it ends. One that comes to a
 * stop part of the way is flown over more slowly; one that cannot be started
 * is null, and the game keeps the backdrop it draws itself. `show` is given the
 * place as far as it has come. */
async function paintGround(
  kit: Shooter2Kit,
  place: Shooter2Place,
  show?: ShowSoFar<Ground>,
): Promise<Ground | null> {
  const ground = kit.world.grounds[place];
  const boss = place === 'boss';
  const label = boss ? 'The ground of the boss' : `The ground of level ${place.slice(-1)}`;
  const count = ground.strips.length;
  const paintStrip = async (n: number, last?: Buffer): Promise<Buffer | null> => {
    const image = last && (await kept(kit, 'next-strip', [last], () => nextStripInput(last)));
    return painted(
      kit,
      {
        role: `${PREFIX}ground-${place}-${n + 1}`,
        label,
        prompt: stripPrompt(ground, n, boss),
        width: STRIP_WIDTH,
        height: STRIP_HEIGHT,
        ...(image ? { image } : {}),
      },
      TRIES.other,
      async (painting) => {
        if (image) await checkPaintedOn(image, painting);
        return keepStrip(painting);
      },
    );
  };
  const strips = await stripByStrip(kit, count, paintStrip, {
    least: ENOUGH_STRIPS,
    show:
      show &&
      (async (soFar) =>
        show(await kept(kit, `ground of ${count}`, soFar, () => joinStrips(soFar, count)))),
  });
  if (!strips.length) {
    kit.note(`${label} could not be painted: it keeps the drawn backdrop`);
    return null;
  }
  if (!boss) return kept(kit, 'ground', strips, () => joinStrips(strips));
  const input = await kept(kit, 'loop-input', [strips[0]!], () => loopInput(strips[0]!));
  const closing = await painted(
    kit,
    {
      role: `${PREFIX}loop`,
      label,
      prompt: loopPrompt(ground),
      width: STRIP_WIDTH,
      height: LOOP_HEIGHT,
      image: input,
    },
    TRIES.other,
    async (painting) => {
      await checkPaintedOn(input, painting);
      return keepStrip(painting);
    },
  );
  return kept(kit, 'loop', closing ? [strips[0]!, closing] : strips, () =>
    closing ? joinLoop(strips[0]!, closing) : mirroredStrip(strips[0]!),
  );
}

/** Everything a game is painted from, each as soon as it is ready. */
export interface Shooter2Paintings {
  ship: Promise<Ship>;
  roll: Promise<Roll>;
  /** What the ship rolls with until that is painted. */
  turnedRoll(): Promise<Roll>;
  cast: Promise<Cast>;
  flagship: Promise<Buffer>;
  boss: Promise<BossPack>;
  /** What the boss is until it can break up. */
  wholeBoss(): Promise<BossPack>;
  grounds: Record<Shooter2Place, Promise<Ground | null>>;
  /** The game's cover, or null. */
  cover(): Promise<Buffer | null>;
  /** A story card, at the size the game draws it, or null. `pilot`: the
   * game's cover as it is stored, for a card that shows them; used as it is only
   * when the game did not paint that cover itself. */
  card(role: StoryArtRole, pilot: Buffer | null): Promise<Buffer | null>;
  /** The player's portrait beside the story, and the same one crying after a
   * defeat; null without a photo, or when there is no cover to see them on. */
  portrait(mood: PortraitMood): Promise<Buffer | null>;
}

/** The paintings a photo adds to a game with a ship: both portraits. */
export const SHIP_GAME_PORTRAITS = 1 + OWN_PORTRAITS;

const PORTRAIT = { width: 1024, height: 1024 } as const;
const CARD = { width: 1792, height: 768 } as const;
const COVER = { width: 1792, height: 1024 } as const;

/** Whoever asks for a picture hears why there is none; until then nobody
 * listens, and that must not count as an error nobody handled. */
export const started = <T>(made: Promise<T>): Promise<T> => {
  made.catch(() => {});
  return made;
};

/** `show`: for a game that is played before all of it is painted, given level
 * 1's ground as far as it has come. */
export function paintShooter2(kit: Shooter2Kit, show?: ShowSoFar<Ground>): Shooter2Paintings {
  const look = fromAbove(kit.world);
  const ship = started(paintShip(kit));
  const flagship = started(paintFlagship(kit, look));
  return {
    ship,
    roll: started(ship.then((made) => paintRoll(kit, made))),
    turnedRoll: async () => turnedRoll(kit, await ship),
    cast: started(paintCast(kit, look)),
    flagship,
    boss: started(flagship.then((made) => paintWrecks(kit, made, look))),
    wholeBoss: async () => wholeBoss(kit, await flagship, look),
    grounds: {
      level1: started(paintGround(kit, 'level1', show)),
      level2: started(paintGround(kit, 'level2')),
      level3: started(paintGround(kit, 'level3')),
      boss: started(paintGround(kit, 'boss')),
    },
    ...storyPictures(kit, PREFIX, { ship, flagship, from: 'above' }),
  };
}

/** What the painters of the cover and of the story cards look at. */
export interface Flown {
  /** As it was painted, and cut out alone. */
  ship: Promise<{ painting: Buffer; picture: Buffer }>;
  flagship: Promise<Buffer>;
  /** How both are seen there. */
  from: ShipView;
  view?: SeenFrom;
}

/** The cover of a game with a ship, its story cards and the player's portraits:
 * the three cards that show the pilot are painted together after the cover, the
 * boss's alone. */
export function storyPictures(
  kit: PaintKit<SceneWorld>,
  prefix: string,
  flown: Flown,
): Pick<Shooter2Paintings, 'cover' | 'card' | 'portrait'> {
  let painting: ReturnType<typeof paintCover> | undefined;
  const cover = () => (painting ??= paintCover(kit, prefix, flown));
  /** All three wait for one picture, whichever of them is asked for first. */
  let together: ReturnType<typeof paintCards> | undefined;
  /** Both portraits wait for one painting too. */
  let bust: ReturnType<typeof paintPortrait> | undefined;
  return {
    cover: async () => (await cover())?.keyArt ?? null,
    card: async (role, keyArt) => {
      if (role === 'boss' || !keyArt) return paintCard(kit, prefix, role, flown, null);
      const pilot = (await cover())?.pilot ?? keyArt;
      const cards = await (together ??= paintCards(kit, prefix, flown, pilot));
      return cards?.[role] ?? paintCard(kit, prefix, role, flown, pilot);
    },
    portrait: ownPortraits(kit, { role: `${prefix}sad`, lost: 'a dogfight' }, () => {
      bust ??= cover().then((made) => made && paintPortrait(kit, prefix, flown, made.pilot));
      return bust;
    }),
  };
}

/** The player's photo, as a painter is shown it. */
const photoOf = async (kit: PaintKit): Promise<Buffer | null> => {
  const { photo } = kit;
  return photo ? kept(kit, 'photo', [photo], () => prepareImageReference(photo)) : null;
};

/** The cover, painted while looking at the ship, the flagship and the player's
 * photo; null when it could not be. With it what the painter of the cards is
 * shown of it. */
export async function paintCover(
  kit: PaintKit<SceneWorld>,
  prefix: string,
  flown: Flown,
): Promise<{ keyArt: Buffer; pilot: Buffer } | null> {
  const [ship, flagship, face] = await settleAll([
    flown.ship,
    flown.flagship,
    photoOf(kit),
  ] as const);
  return painted(
    kit,
    {
      role: `${prefix}cover`,
      label: 'The cover',
      prompt: coverPrompt(kit.world, !!face, flown.view),
      ...COVER,
      image: ship.painting,
      references: [flagship, ...(face ? [face] : [])],
    },
    TRIES.other,
    async (painting) => {
      const [keyArt, pilot] = await Promise.all([
        normalizeKeyArt(painting),
        coverForCards(painting, flown.from),
      ]);
      return { keyArt, pilot };
    },
  );
}

/** The pilot's head and shoulders, painted while looking at them on the cover and
 * at the player's photo; null when it could not be. `pilot`: the cover as the
 * painter of the cards is shown it. */
async function paintPortrait(
  kit: PaintKit<SceneWorld>,
  prefix: string,
  { from }: Flown,
  pilot: Buffer,
): Promise<Buffer | null> {
  const face = await photoOf(kit);
  if (!face) return null;
  return painted(
    kit,
    {
      role: `${prefix}portrait`,
      label: 'Your portrait',
      prompt: portraitPrompt(kit.world),
      ...PORTRAIT,
      image:
        from === 'side'
          ? pilot
          : await kept(kit, 'pilot on the cover', [pilot], () => pilotOnCover(pilot)),
      references: [face],
    },
    TRIES.other,
    plainPortrait,
  );
}

/** The cards that show the pilot, painted as one picture so that they are drawn
 * once and alike; null when it could not be used. */
async function paintCards(
  kit: PaintKit<SceneWorld>,
  prefix: string,
  { ship: made, from, view }: Flown,
  pilot: Buffer,
): Promise<Record<PilotCard, Buffer> | null> {
  const [ship, face] = await settleAll([made, photoOf(kit)] as const);
  const cards = await painted(
    kit,
    {
      role: `${prefix}cards`,
      label: 'The story scenes',
      prompt: cardsPrompt(kit.world, face ? 'cover and photo' : 'cover', from, view),
      ...CARD_SHEET,
      image: await kept(kit, `card layout from ${from}`, [ship.picture], () =>
        cardLayout(ship.picture, from),
      ),
      references: [ship.painting, pilot, ...(face ? [face] : [])],
    },
    TRIES.other,
    cutCards,
  );
  if (!cards) kit.note('The story scenes: painted one at a time instead');
  return cards;
}

/** One story card, painted while looking at what is flown, and at the pilot,
 * when they are on it; null when it could not be. */
async function paintCard(
  kit: PaintKit<SceneWorld>,
  prefix: string,
  role: StoryArtRole,
  { ship: made, flagship, view }: Flown,
  pilot: Buffer | null,
): Promise<Buffer | null> {
  const [ship, enemy, face] = await settleAll([
    made,
    role === 'boss' ? flagship : null,
    pilot && photoOf(kit),
  ] as const);
  const beside = [enemy, pilot, face].filter((picture) => picture !== null);
  return painted(
    kit,
    {
      role: `${prefix}card-${role}`,
      label: `The ${role} scene`,
      prompt: cardPrompt(kit.world, role, pilot && (face ? 'cover and photo' : 'cover'), view),
      ...CARD,
      image: ship.painting,
      ...(beside.length ? { references: beside } : {}),
    },
    TRIES.other,
    drawnCard,
  );
}

/** The places by the names their files have. */
export const PLACE_NAMES = {
  level1: 'Level1',
  level2: 'Level2',
  level3: 'Level3',
  boss: 'Boss',
} as const satisfies Record<Shooter2Place, Shooter2Ground>;
export const PLACES = Object.keys(PLACE_NAMES) as Shooter2Place[];

/** A place's size, as the game reads it. */
export const placeSize = (place: Ground): PaintedPlace => ({
  width: place.width,
  height: place.height,
  pieces: place.pieces.length,
  ...(place.painted ? { painted: place.painted } : {}),
});

/** What the game reads its painted files by. `grounds` has null for a place
 * that could not be painted; `coming` are those that are still to come. */
export function shooter2Manifest(
  roll: Roll,
  { cast }: Cast,
  { boss }: BossPack,
  grounds: Readonly<Partial<Record<Shooter2Place, Ground | null>>>,
  coming: readonly Shooter2Place[] = [],
): Shooter2ArtManifest {
  return {
    version: 1,
    roll: { frameWidth: roll.frameWidth, frameHeight: roll.frameHeight },
    cast,
    boss,
    grounds: Object.fromEntries(
      PLACES.flatMap((place) => {
        const ground = grounds[place];
        return ground ? [[PLACE_NAMES[place], placeSize(ground)]] : [];
      }),
    ),
    ...(coming.length ? { coming: coming.map((place) => PLACE_NAMES[place]) } : {}),
  };
}

/** The mock provider's answer to a shooter2 painting, by the call's role. */
export async function mockShooter2Painting(role: string, image?: Buffer): Promise<Buffer | null> {
  if (!role.startsWith(PREFIX)) return null;
  const name = role.slice(PREFIX.length).replace(/-try\d+$/, '');
  const kinds: [RegExp, StandIn][] = [
    [/^ground-/, 'ground'],
    [/^roll-/, 'roll'],
    [/^wreck-/, 'wreck'],
    [/^cards$/, 'cards'],
    [/^portrait$/, 'portrait'],
    [/^(card-|cover$)/, 'card'],
  ];
  if (name === 'sad') return image ?? null;
  return standInPainting(kinds.find(([is]) => is.test(name))?.[1] ?? (name as StandIn), image);
}

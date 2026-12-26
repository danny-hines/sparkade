// Paints a V2 vertical shooter: every picture of the game, in the order each
// needs the others. What a picture shows is in shooter2-prompts.ts, and how a
// painting becomes the game's own art in assets/shooter2-*.ts; here is only
// what is asked for when, what is asked for again, and what is done without.
//
//   ship ----> guide board -> roll sheets -> roll
//    |                                                    boss -> wreck -> wreck
//    +---------------- story cards ------------------------+
//   three fleets, pickups, shots, blast, mine, lightning, cloud -> cast
//   each level's ground, strip by strip; the boss's, and the piece that loops it
//
// The ship, the first fleet and the flagship are the game: without one of them
// there is none. Everything else has something to fall back on.
//
// Each result is kept in the job's artifact cache once it has passed its
// checks, so neither a retry nor a cloud job's next pass pays or cuts again.
import { createHash } from 'node:crypto';
import sharp from 'sharp';
import type { Shooter2ArtManifest } from '@sparkade/shared';
import type { StoryArtRole } from '../assets/game-art';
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
import { UnusablePaintingError } from '../assets/shooter2-raster';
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
import type { ArtifactCache } from './artifact-cache';
import { settleAll } from './parallel';
import {
  BLAST_PROMPT,
  LIGHTNING_PROMPT,
  SHOOTER2_ART_VERSION,
  WISPS_PROMPT,
  bossPrompt,
  cardPrompt,
  fleetPrompt,
  glowsPrompt,
  loopPrompt,
  minePrompt,
  pickupsPrompt,
  rollPrompt,
  shipPrompt,
  stripPrompt,
  wreckPrompt,
} from './shooter2-prompts';
import {
  SHOOTER2_LEVELS,
  shooter2Newcomers,
  type Shooter2Place,
  type Shooter2World,
} from './shooter2-world';

/** One painting to ask for. */
export interface PaintAsk {
  /** Names the call in the ledger and picks the mock provider's stand-in:
   * `shooter2-` and what it is, then `-try<n>` when it is asked for again. */
  role: string;
  /** For the build screen. */
  label: string;
  prompt: string;
  width: number;
  height: number;
  /** Painted over. */
  image?: Buffer;
  /** Looked at only: `@Image2` and on in the prompt. */
  references?: readonly Buffer[];
}

export interface Shooter2Kit {
  world: Shooter2World;
  /** What paints, so that another painter's results are never taken for its. */
  model: string;
  /** One paid painting. Throws when there is none. */
  paint(ask: PaintAsk): Promise<Buffer>;
  cache: Pick<ArtifactCache, 'getOrCompute'>;
  /** Rethrows what must end the branch: a cloud step still to be answered, a
   * canceled job, a refused key. */
  rethrow(error: unknown): void;
  /** Something the player may read on the build screen. */
  note(message: string): void;
  /** A painting that was not used, and why. */
  refused?(ask: PaintAsk, painting: Buffer, reason: string): void;
}

const PREFIX = 'shooter2-';
/** Paintings in a game when each is right at the first try, and a few more for
 * the ones that are not: what an estimate counts. */
export const SHOOTER2_PAINTINGS = 36;
/** The most often a picture is asked for: those the game cannot do without,
 * and the others. */
const TRIES = { needed: 3, other: 2 } as const;

const sha256 = (data: Buffer | string) => createHash('sha256').update(data).digest('hex');

/** A painting that passed its checks, as `cut` left it; null when no try did. */
async function painted<T>(
  kit: Shooter2Kit,
  ask: PaintAsk,
  tries: number,
  cut: (painting: Buffer) => Promise<T>,
): Promise<T | null> {
  const key = JSON.stringify([
    SHOOTER2_ART_VERSION,
    kit.model,
    ask.role,
    ask.width,
    ask.height,
    sha256(ask.prompt),
    ...[ask.image, ...(ask.references ?? [])].map((picture) => (picture ? sha256(picture) : '')),
  ]);
  return kit.cache.getOrCompute<T | null>(key, async () => {
    for (let n = 1; n <= tries; n++) {
      const again = n === 1 ? ask : { ...ask, role: `${ask.role}-try${n}` };
      let painting: Buffer;
      try {
        painting = await kit.paint(again);
      } catch (error) {
        kit.rethrow(error);
        continue;
      }
      try {
        return await cut(painting);
      } catch (error) {
        kit.rethrow(error);
        if (!(error instanceof UnusablePaintingError)) throw error;
        kit.refused?.(again, painting, error.message);
        kit.note(`${ask.label}: ${error.message}${n < tries ? '; painting it again' : ''}`);
      }
    }
    return null;
  });
}

async function needed<T>(
  kit: Shooter2Kit,
  ask: PaintAsk,
  cut: (painting: Buffer) => Promise<T>,
): Promise<T> {
  const made = await painted(kit, ask, TRIES.needed, cut);
  if (made === null) throw new UnusablePaintingError(`${ask.label} could not be painted`);
  return made;
}

/** The plain drawn one when the painter's cannot be used. */
async function orPlain<T>(
  kit: Shooter2Kit,
  ask: PaintAsk,
  cut: (painting: Buffer) => Promise<T>,
  plain: StandIn,
): Promise<T> {
  const made = await painted(kit, ask, TRIES.other, cut);
  if (made !== null) return made;
  kit.note(`${ask.label}: drawn plainly instead`);
  return cut(await standInPainting(plain));
}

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

type Roll = Awaited<ReturnType<typeof packRoll>>;

/** `make`'s result, kept: these take seconds of drawing, and a cloud job goes
 * over all of it again in every pass. `from` is what it is made of. */
const kept = <T>(kit: Shooter2Kit, what: string, from: readonly Buffer[], make: () => Promise<T>) =>
  kit.cache.getOrCompute(JSON.stringify([SHOOTER2_ART_VERSION, what, ...from.map(sha256)]), make);

/** The best of several sheets of the roll; failing all, the guide itself,
 * which is the painted ship turned by the computer. */
async function paintRoll(kit: Shooter2Kit, { painting: ship, guide }: Ship): Promise<Roll> {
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
  const made = best(await settleAll([sheet(1), sheet(2)]));
  if (made) return made;
  kit.note('The barrel roll: painting it again');
  const again = best([await sheet(3)]);
  if (again) return again;
  kit.note('The barrel roll: turned by the computer instead');
  return kept(kit, 'turned-roll', [guide.board], async () =>
    packRoll(await cutRollSheet(guide.board, guide), guide),
  );
}

type Cast = Awaited<ReturnType<typeof packCast>>;

async function paintCast(kit: Shooter2Kit): Promise<Cast> {
  const { world } = kit;
  const newcomers = shooter2Newcomers(world);
  const first = needed(
    kit,
    {
      role: `${PREFIX}fleet-level1`,
      label: 'The enemies of level 1',
      prompt: fleetPrompt(world.fleets.level1),
      ...SHEET_SIZES.fleet,
    },
    (painting) => cutFleet(painting, 'pod'),
  );
  // A later level without its own fleet meets the first one again, and its
  // newcomer comes in the shape of the first fleet's heaviest craft.
  const later = async (level: 'level2' | 'level3'): Promise<CastPictures> => {
    const newcomer = newcomers[level];
    const fleet = await painted(
      kit,
      {
        role: `${PREFIX}fleet-${newcomer}`,
        label: `The enemies of level ${level.slice(-1)}`,
        prompt: fleetPrompt(world.fleets[level]),
        ...SHEET_SIZES.fleet,
      },
      TRIES.other,
      (painting) => cutFleet(painting, newcomer, level),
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
  ) => orPlain(kit, { role: `${PREFIX}${name}`, label, prompt, ...SHEET_SIZES[name] }, cut, name);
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
  return packCast(Object.assign({}, ...parts) as CastPictures);
}

/** The flagship whole, as it was painted (PNG). */
async function paintFlagship(kit: Shooter2Kit): Promise<Buffer> {
  return needed(
    kit,
    {
      role: `${PREFIX}boss`,
      label: 'The flagship',
      prompt: bossPrompt(kit.world),
      ...SHEET_SIZES.boss,
    },
    async (painting) => {
      await cutBoss(painting);
      return painting;
    },
  );
}

type BossPack = Awaited<ReturnType<typeof packBoss>>;

/** The flagship whole, damaged, and almost destroyed: each is painted over the
 * last. It has fewer looks when one cannot be. */
async function paintWrecks(kit: Shooter2Kit, whole: Buffer): Promise<BossPack> {
  const stages = [whole];
  for (const n of [1, 2] as const) {
    const wreck = await painted(
      kit,
      {
        role: `${PREFIX}wreck-${n}`,
        label: n === 1 ? 'The damaged flagship' : 'The broken flagship',
        prompt: wreckPrompt(kit.world, n),
        ...SHEET_SIZES.boss,
        image: stages.at(-1)!,
      },
      TRIES.other,
      async (painting) => {
        await cutWreck(painting, await cutBoss(whole));
        return painting;
      },
    );
    if (!wreck) break;
    stages.push(wreck);
  }
  return kept(kit, 'boss', stages, async () => {
    const cut = await cutBoss(whole);
    return packBoss([
      cut,
      ...(await Promise.all(stages.slice(1).map((wreck) => cutWreck(wreck, cut)))),
    ]);
  });
}

/** A place, from where the level starts to where it ends. One that comes to a
 * stop part of the way is flown over more slowly; one that cannot be started
 * is null, and the game keeps the backdrop it draws itself. */
async function paintGround(kit: Shooter2Kit, place: Shooter2Place): Promise<Ground | null> {
  const ground = kit.world.grounds[place];
  const boss = place === 'boss';
  const label = boss ? 'The ground of the boss' : `The ground of level ${place.slice(-1)}`;
  const strips: Buffer[] = [];
  for (let n = 0; n < ground.strips.length; n++) {
    const image = n > 0 ? await nextStripInput(strips[n - 1]!) : undefined;
    const strip = await painted(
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
    if (!strip) break;
    strips.push(strip);
  }
  if (!strips.length) {
    kit.note(`${label} could not be painted: it keeps the drawn backdrop`);
    return null;
  }
  if (!boss) return kept(kit, 'ground', strips, () => joinStrips(strips));
  const input = await loopInput(strips[0]!);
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
  cast: Promise<Cast>;
  flagship: Promise<Buffer>;
  boss: Promise<BossPack>;
  grounds: Record<Shooter2Place, Promise<Ground | null>>;
  /** A story card, at the size the game draws it, or null. `pilot`: the
   * game's cover, for a game whose pilot is the player. */
  card(role: StoryArtRole, pilot: Buffer | null): Promise<Buffer | null>;
}

/** The size a story card is painted in, and the size it is kept at: every
 * pixel of the 420 by 180 units the game gives it. */
const CARD = { width: 1792, height: 768 } as const;
const CARD_DRAWN = { width: 840, height: 360 } as const;

export function paintShooter2(kit: Shooter2Kit): Shooter2Paintings {
  // Whoever asks for a picture hears why there is none; until then nobody
  // listens, and that must not count as an error nobody handled.
  const started = <T>(made: Promise<T>): Promise<T> => {
    made.catch(() => {});
    return made;
  };
  const ship = started(paintShip(kit));
  const flagship = started(paintFlagship(kit));
  return {
    ship,
    roll: started(ship.then((made) => paintRoll(kit, made))),
    cast: started(paintCast(kit)),
    flagship,
    boss: started(flagship.then((made) => paintWrecks(kit, made))),
    grounds: {
      level1: started(paintGround(kit, 'level1')),
      level2: started(paintGround(kit, 'level2')),
      level3: started(paintGround(kit, 'level3')),
      boss: started(paintGround(kit, 'boss')),
    },
    card: async (role, pilot) => {
      const [{ painting }, enemy] = await settleAll([ship, flagship] as const);
      const beside = role === 'boss' ? enemy : pilot;
      return painted(
        kit,
        {
          role: `${PREFIX}card-${role}`,
          label: `The ${role} scene`,
          prompt: cardPrompt(kit.world, role, role !== 'boss' && !!pilot),
          ...CARD,
          image: painting,
          ...(beside ? { references: [beside] } : {}),
        },
        TRIES.other,
        (card) =>
          sharp(card)
            .resize(CARD_DRAWN.width, CARD_DRAWN.height, { fit: 'cover' })
            .png()
            .toBuffer(),
      );
    },
  };
}

/** What the game reads its painted files by. */
export function shooter2Manifest(
  roll: Roll,
  { cast }: Cast,
  { boss }: BossPack,
  grounds: Readonly<Record<Shooter2Place, Ground | null>>,
): Shooter2ArtManifest {
  const about = (ground: Ground | null) =>
    ground
      ? { width: ground.width, height: ground.height, pieces: ground.pieces.length }
      : undefined;
  const sizes = {
    Level1: about(grounds.level1),
    Level2: about(grounds.level2),
    Level3: about(grounds.level3),
    Boss: about(grounds.boss),
  };
  return {
    version: 1,
    roll: { frameWidth: roll.frameWidth, frameHeight: roll.frameHeight },
    cast,
    boss,
    grounds: Object.fromEntries(Object.entries(sizes).filter(([, size]) => size)),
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
    [/^card-/, 'card'],
  ];
  return standInPainting(kinds.find(([is]) => is.test(name))?.[1] ?? (name as StandIn), image);
}

// Paints a V2 horizontal shooter: every picture of the game, in the order each
// needs the others. What a picture shows is in hshooter2-prompts.ts, and how a
// painting becomes the game's own art in assets/hshooter2-*.ts; the enemies,
// the flagship and the effects are painted and cut as the vertical shooter's
// are (shooter2-paint.ts), only seen from the side.
//
//   ship ------ cover -> story cards ----- boss -> wreck -> wreck
//   three fleets, pickups, shots, blast, mine, lightning, mist -> cast
//   each cave's walls, strip by strip over its outline; what lies far behind
//
// Most of the paintings are walls: each strip is painted twice at once and the
// one closer to its outline is taken, because the paint is what the ship runs
// into and the next strip carries on from it.
import {
  CAVE_STYLES,
  CaveWalls,
  caveProblem,
  caveShape,
  chamberShape,
  shapeRock,
  type CaveShape,
} from '@sparkade/archetypes';
import type { HShooter2ArtManifest } from '@sparkade/shared';
import type { StoryArtRole } from '../assets/game-art';
import {
  SIDE_SHIP_SIZE,
  cutSideShip,
  sideShipPicture,
  type SideShipPicture,
} from '../assets/hshooter2-ship';
import {
  CAVE_PACE,
  FAR_SHEET,
  WALL_SHEET,
  caveLength,
  cutWalls,
  drawnWalls,
  farView,
  joinWalls,
  loopWalls,
  wallAsk,
  type Cave,
  type FarView,
  type WallStrip,
} from '../assets/hshooter2-walls';
import { packSideBoss } from '../assets/shooter2-cast';
import { shipPicture } from '../assets/shooter2-roll';
import { farStandIn, standInFromTheSide, type StandIn } from '../assets/shooter2-standins';
import { TRIES, kept, needed, painted, sha256, type PaintKit } from './painting';
import { settleAll } from './parallel';
import {
  CARD_VIEWS,
  bossPrompt,
  farPrompt,
  fleetPrompt,
  shipPrompt,
  wallPrompt,
} from './hshooter2-prompts';
import { CAVE_STRIPS, type HShooter2World } from './hshooter2-world';
import {
  paintCard,
  paintCast,
  paintCover,
  paintFlagship,
  paintWrecks,
  started,
  type BossPack,
  type Cast,
  type CastLook,
} from './shooter2-paint';
import { cardPrompt, coverPrompt } from './shooter2-prompts';
import type { Shooter2Place } from './shooter2-world';

type Kit = PaintKit<HShooter2World>;

const PREFIX = 'hshooter2-';
/** Paintings in a game when most are right at the first try, and a few more
 * for the ones that are not: what an estimate counts. */
export const HSHOOTER2_PAINTINGS = 53;

interface Ship {
  /** As it was painted, on its green ground (PNG): what the story cards'
   * painter looks at. */
  painting: Buffer;
  /** Cut out alone, on nothing (PNG). */
  picture: Buffer;
  /** The same as the game and the building screen show it. */
  flown: SideShipPicture;
}

const paintShip = (kit: Kit): Promise<Ship> =>
  needed(
    kit,
    {
      role: `${PREFIX}ship`,
      label: 'The ship',
      prompt: shipPrompt(kit.world),
      ...SIDE_SHIP_SIZE,
    },
    async (painting) => {
      const cut = await cutSideShip(painting);
      const [picture, flown] = await Promise.all([shipPicture(cut), sideShipPicture(cut)]);
      return { painting, picture, flown };
    },
  );

/** The outline of a place's cave: another for every game, and always one that
 * can be flown before anything is painted over it. */
function shapeOf(world: HShooter2World, place: Shooter2Place): CaveShape {
  const width = Math.ceil(caveLength(CAVE_STRIPS[place]));
  const first = parseInt(sha256(`${world.ship.name}|${world.place}|${place}`).slice(0, 7), 16);
  if (place === 'boss') return chamberShape(first, width);
  for (let seed = first; seed < first + 12; seed++) {
    const shape = caveShape(seed, width, CAVE_STYLES[place]);
    if (!caveProblem(new CaveWalls(shapeRock(shape, 2)), CAVE_PACE)) return shape;
  }
  throw new Error(`no cave for ${place} can be flown`);
}

/** A place's walls. One whose painting comes to a stop part of the way goes on
 * as its own mirror image; one that cannot be started is drawn plainly, since
 * there must be a cave to fly through. */
async function paintCave(kit: Kit, place: Shooter2Place): Promise<Cave> {
  const { world } = kit;
  const boss = place === 'boss';
  const label = boss ? "The boss's chamber" : `The walls of level ${place.slice(-1)}`;
  const drawn = JSON.stringify([world.ship.name, world.place, place]);
  const shape = await kept(kit, `cave shape ${drawn}`, [], async () => shapeOf(world, place));
  const askFor = (n: number, last: WallStrip | null) =>
    kept(
      kit,
      `wall ask ${drawn} ${n} ${JSON.stringify(last?.end ?? null)}`,
      last ? [last.tail] : [],
      () => wallAsk(shape, n, last),
    );
  const count = CAVE_STRIPS[place];
  const strips: WallStrip[] = [];
  for (let n = 0; n < count; n++) {
    const ask = await askFor(n, strips.at(-1) ?? null);
    const candidate = (which: string) =>
      painted(
        kit,
        {
          role: `${PREFIX}walls-${place}-${n + 1}${which}`,
          label,
          prompt: wallPrompt(world, place, n),
          ...WALL_SHEET,
          image: ask.input,
        },
        1,
        (painting) => cutWalls(painting, ask),
      );
    const made = (await settleAll([candidate('a'), candidate('b')])).filter((one) => one !== null);
    const best =
      made.sort((a, b) => a.cost - b.cost)[0] ?? (await candidate('c')) ?? (await candidate('d'));
    if (!best) break;
    strips.push(best.strip);
  }
  const from = strips.flatMap(({ picture }) => [picture]);
  if (!strips.length) {
    kit.note(`${label}: drawn plainly instead`);
    for (let n = 0; n < count; n++) {
      const ask = await askFor(n, strips.at(-1) ?? null);
      const drawing = await drawnWalls(ask.input, world.caves[place].colour);
      strips.push((await cutWalls(drawing, ask, { checked: false })).strip);
    }
    from.push(...strips.map(({ picture }) => picture));
  } else if (strips.length < count) kit.note(`${label}: they go on as their own mirror image`);
  return kept(kit, boss ? 'chamber' : 'cave', from, () =>
    boss ? loopWalls(strips[0]!) : joinWalls(strips, count),
  );
}

/** What lies far behind a place's walls; without it, it is dark there. */
const paintFar = (kit: Kit, place: Shooter2Place): Promise<FarView | null> =>
  painted(
    kit,
    {
      role: `${PREFIX}far-${place}`,
      label: place === 'boss' ? 'Behind the boss' : `The far view of level ${place.slice(-1)}`,
      prompt: farPrompt(kit.world, place),
      ...FAR_SHEET,
    },
    TRIES.other,
    (painting) => farView(painting, place === 'boss'),
  );

/** Everything a game is painted from, each as soon as it is ready. */
export interface HShooter2Paintings {
  ship: Promise<Ship>;
  cast: Promise<Cast>;
  flagship: Promise<Buffer>;
  boss: Promise<BossPack>;
  caves: Record<Shooter2Place, Promise<Cave>>;
  far: Record<Shooter2Place, Promise<FarView | null>>;
  cover(): Promise<Buffer | null>;
  card(role: StoryArtRole, pilot: Buffer | null): Promise<Buffer | null>;
}

export function paintHShooter2(kit: Kit): HShooter2Paintings {
  const { world } = kit;
  const look: CastLook = {
    prefix: PREFIX,
    fleetPrompt,
    bossPrompt: bossPrompt(world),
    symmetrical: false,
    packBoss: packSideBoss,
    standIn: standInFromTheSide,
  };
  const ship = started(paintShip(kit));
  const flagship = started(paintFlagship(kit, look));
  const everywhere = <T>(paint: (kit: Kit, place: Shooter2Place) => Promise<T>) => ({
    level1: started(paint(kit, 'level1')),
    level2: started(paint(kit, 'level2')),
    level3: started(paint(kit, 'level3')),
    boss: started(paint(kit, 'boss')),
  });
  return {
    ship,
    cast: started(paintCast(kit, look)),
    flagship,
    boss: started(flagship.then((made) => paintWrecks(kit, made, look))),
    caves: everywhere(paintCave),
    far: everywhere(paintFar),
    cover: () =>
      paintCover(kit, PREFIX, {
        prompt: (photo) => coverPrompt(world, photo, CARD_VIEWS),
        ship: ship.then(({ painting }) => painting),
        flagship,
      }),
    card: (role, pilot) =>
      paintCard(kit, PREFIX, role, {
        prompt: cardPrompt(world, role, role !== 'boss' && !!pilot, CARD_VIEWS),
        ship: ship.then(({ painting }) => painting),
        flagship,
        pilot,
      }),
  };
}

/** What the game reads its painted files by. */
export function hshooter2Manifest(
  { flown }: Ship,
  { cast }: Cast,
  { boss }: BossPack,
  caves: Readonly<Record<Shooter2Place, Cave>>,
  far: Readonly<Record<Shooter2Place, FarView | null>>,
): HShooter2ArtManifest {
  const size = ({ width, height, pieces }: FarView) => ({ width, height, pieces: pieces.length });
  const walls = (cave: Cave) => ({ ...size(cave), rock: cave.rock });
  const seen = {
    Level1: far.level1,
    Level2: far.level2,
    Level3: far.level3,
    Boss: far.boss,
  };
  return {
    version: 1,
    ship: { width: flown.width, height: flown.height },
    cast,
    boss,
    walls: {
      Level1: walls(caves.level1),
      Level2: walls(caves.level2),
      Level3: walls(caves.level3),
      Boss: walls(caves.boss),
    },
    backdrops: Object.fromEntries(
      Object.entries(seen).flatMap(([place, view]) => (view ? [[place, size(view)]] : [])),
    ),
  };
}

/** The mock provider's answer to an hshooter2 painting, by the call's role. */
export async function mockHShooter2Painting(role: string, image?: Buffer): Promise<Buffer | null> {
  if (!role.startsWith(PREFIX)) return null;
  const name = role.slice(PREFIX.length).replace(/-try\d+$/, '');
  if (name.startsWith('walls-')) return image ? drawnWalls(image) : null;
  if (name.startsWith('far-')) return farStandIn();
  const kind = name.replace(/^(wreck|card)-.*/, '$1').replace(/^cover$/, 'card') as StandIn;
  return standInFromTheSide(kind, image);
}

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
  wallsSoFar,
  type Cave,
  type FarView,
  type WallStrip,
} from '../assets/hshooter2-walls';
import { packSideBoss } from '../assets/shooter2-cast';
import { shipPicture } from '../assets/shooter2-roll';
import { farStandIn, standInFromTheSide, type StandIn } from '../assets/shooter2-standins';
import {
  TRIES,
  kept,
  needed,
  painted,
  sha256,
  stripByStrip,
  type PaintKit,
  type ShowSoFar,
} from './painting';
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
  ENOUGH_STRIPS,
  PLACES,
  PLACE_NAMES,
  paintCard,
  paintCast,
  paintCover,
  paintFlagship,
  paintWrecks,
  placeSize,
  started,
  wholeBoss,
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
export const HSHOOTER2_PAINTINGS = 43;

export interface Ship {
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

/** The paintings a strip of wall may take, one after the other. */
const WALL_TRIES = ['a', 'b', 'c', 'd'] as const;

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
 * there must be a cave to fly through. `show` is given the cave as far as it has
 * come. */
async function paintCave(kit: Kit, place: Shooter2Place, show?: ShowSoFar<Cave>): Promise<Cave> {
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
  const paintStrip = async (n: number, last?: WallStrip): Promise<WallStrip | null> => {
    const ask = await askFor(n, last ?? null);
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
    // One at a time: over three real games 32 of 39 strips held at the first
    // try (2026-12-29), so a spare ordered with each was a cent thrown away.
    let made: Awaited<ReturnType<typeof candidate>> = null;
    for (const which of WALL_TRIES) if ((made = await candidate(which))) break;
    return made?.strip ?? null;
  };
  const strips = await stripByStrip(kit, count, paintStrip, {
    least: ENOUGH_STRIPS,
    show:
      show &&
      (async (soFar) =>
        show(
          await kept(
            kit,
            `cave of ${count}`,
            soFar.map(({ picture }) => picture),
            () => wallsSoFar(soFar, count),
          ),
        )),
  });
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
  /** What the boss is until it can break up. */
  wholeBoss(): Promise<BossPack>;
  caves: Record<Shooter2Place, Promise<Cave>>;
  far: Record<Shooter2Place, Promise<FarView | null>>;
  cover(): Promise<Buffer | null>;
  card(role: StoryArtRole, pilot: Buffer | null): Promise<Buffer | null>;
}

/** `show`: for a game that is played before all of it is painted, given level
 * 1's cave as far as it has come. */
export function paintHShooter2(kit: Kit, show?: ShowSoFar<Cave>): HShooter2Paintings {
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
    wholeBoss: async () => wholeBoss(kit, await flagship, look),
    caves: everywhere((_, place) => paintCave(kit, place, place === 'level1' ? show : undefined)),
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

/** What the game reads its painted files by. `far` has null for a view that
 * could not be painted; `coming` are the places that are still to come, or one
 * half of them. */
export function hshooter2Manifest(
  { flown }: Ship,
  { cast }: Cast,
  { boss }: BossPack,
  caves: Readonly<Partial<Record<Shooter2Place, Cave>>>,
  far: Readonly<Partial<Record<Shooter2Place, FarView | null>>>,
  coming: readonly Shooter2Place[] = [],
): HShooter2ArtManifest {
  return {
    version: 1,
    ship: { width: flown.width, height: flown.height },
    cast,
    boss,
    walls: Object.fromEntries(
      PLACES.flatMap((place) => {
        const cave = caves[place];
        return cave ? [[PLACE_NAMES[place], { ...placeSize(cave), rock: cave.rock }]] : [];
      }),
    ),
    backdrops: Object.fromEntries(
      PLACES.flatMap((place) => {
        const view = far[place];
        return view ? [[PLACE_NAMES[place], placeSize(view)]] : [];
      }),
    ),
    ...(coming.length ? { coming: coming.map((place) => PLACE_NAMES[place]) } : {}),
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

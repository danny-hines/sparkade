// Paints a V2 racer: every picture of the game, in the order each needs the
// others. What a picture shows is in racing2-prompts.ts, and how a painting
// becomes the game's own art in assets/racing2-*.ts.
//
//   the player's model sheet -> the player's board --+-> one sheet of racers
//   four rivals' boards ------------------------------+
//    `-> cover, story cards
//   the player's model sheet -> their portrait -> the same one, sad
//   the track, the ground, the walls, the standing things; a sky for every race
//
// Every picture but the objects is painted over a packaged template, so a place
// that cannot be painted is its recoloured template, and a rival its tinted
// model. Only the player must be painted: without that there is no game.
//
// A world with a city, a liquid and things of its own (racing2-tailored.ts) has
// other pictures for them. Each that cannot be painted is what it is without.
import { createHash } from 'node:crypto';
import sharp from 'sharp';
import { WAYS } from '@sparkade/archetypes';
import {
  RACING2_RACES,
  RACING2_WHEELED,
  isRacing2Creatures,
  type DesignDoc,
  type Racing2ArtManifest,
  type Racing2Beast,
  type Racing2Picture,
  type Racing2Plan,
  type Racing2Race,
  type Racing2Ride,
  type Racing2Sheet,
  type Racing2Sky,
} from '@sparkade/shared';
import { normalizeKeyArt, prepareImageReference, type StoryArtRole } from '../assets/game-art';
import {
  BACKS,
  angleLook,
  anglePicture,
  angleRow,
  angleSize,
  boardPicture,
  boardSize,
  racerBoard,
  shapeOf,
  type Back,
  type RacerBody,
  type RacerShape,
} from '../assets/racing2-boards';
import {
  PAINTED_FOR,
  PROP_CELLS,
  STANDS_IN,
  emptySheet,
  guideSize,
  laidAs,
  liquidGuide,
  paintedSize,
  placeGuide,
  placePicture,
  propsGuide,
  propsPicture,
  sharedPicture,
  skyGuide,
  skyPicture,
  skySize,
  wallsGuide,
  wallsPicture,
  wallsSize,
  type PlacePicture,
  type Scenery,
  type SkyTurn,
} from '../assets/racing2-places';
import {
  MODEL_SHEET_SIZE,
  checkModelSheet,
  cutRacer,
  packRacers,
  racerPortrait,
  type CutRacer,
} from '../assets/racing2-racers';
import { THINGS_PAINTED, thingsPicture, type ThingsSheet } from '../assets/racing2-things';
import { UnusablePaintingError } from '../assets/shooter2-raster';
import { mockModelSheet } from '../assets/character-pipelines/mock';
import { bustFrom } from '../assets/sheet-avatar';
import { bustOrNone, ownPortraits } from './own-portraits';
import type { Painted } from './painted-job';
import { TRIES, kept, needed, orPlain, painted, type PaintKit } from './painting';
import { settleAll } from './parallel';
import { BEASTS } from './racing2-beasts';
import {
  backFor,
  cardPrompt,
  coverPrompt,
  liquidPrompt,
  ownSkyPrompt,
  placePrompt,
  propsPrompt,
  racerPrompt,
  sheetPrompt,
  skyPrompt,
  surfaceOf,
  thingsPrompt,
  wallsPrompt,
} from './racing2-prompts';
import { cityOf, isWater, liquidOf, ownSky, rowsOf } from './racing2-tailored';
import { RIVALS, type Racing2Person, type Racing2Rival, type Racing2World } from './racing2-world';
import { started } from './shooter2-paint';

type Kit = PaintKit<Racing2World>;
type Surface = Exclude<PlacePicture, 'props'>;

const PREFIX = 'racing2-';
const CARD = { width: 1792, height: 768 } as const;
const CARD_DRAWN = { width: 840, height: 360 } as const;
const COVER = { width: 1792, height: 1024 } as const;
/** Paintings in a game when most are right at the first try, and a few more for
 * the ones that are not: the player's sheet, five racers, up to six pictures of
 * the place, three skies, the cover and four story cards make twenty. A city or
 * a liquid of its own is painted instead of the usual one, and so is the large
 * sheet of things; only the towers of a city in the air are one more. Animals
 * that are painted angle by angle (`byAngle`) take two more each, which only a
 * race of ostriches has more than one or two of. */
export const RACING2_PAINTINGS = 23;

const RIVAL_LABELS: Record<Racing2Rival, string> = {
  rival1: 'The first rival',
  rival2: 'The second rival',
  rival3: 'The third rival',
  rival4: 'The fourth rival',
};
const LABELS: Record<PlacePicture, string> = {
  road: 'The track',
  trail: 'The track',
  ground: 'The ground',
  rock: 'The trackside',
  inner: 'The tunnels',
  water: 'The water',
  props: 'The landmarks',
};
const SKY_TURNS: Record<Racing2Race, SkyTurn> = {
  level1: 'plain',
  level2: 'mirrored',
  level3: 'round',
};

/** What is raced on; the riders of a jet ski have water for a road. */
export function trackOf(ride: Racing2Ride, place: Scenery): Surface {
  const surface = ride === 'hover' ? 'road' : WAYS[ride].surface;
  return surface === 'trail' && place !== 'land' ? 'road' : surface;
}
/** Every surface painted for a game. */
export function surfacesOf(ride: Racing2Ride, place: Scenery): Surface[] {
  const track = trackOf(ride, place);
  return [
    track,
    ...PAINTED_FOR[place].filter((name): name is Surface => name !== 'props'),
    // It lies beside the streets of a city.
    ...(place === 'city' && track !== 'water' ? (['water'] as const) : []),
  ];
}
/** What the game knows a surface as. */
const pictureName = (name: Surface): Racing2Picture => (name === 'trail' ? 'road' : name);

// ------------------------------------------------------------------- racers

const wordsOf = ({ who, outfit, vehicle }: Racing2Person) => [who, outfit, vehicle] as const;

/** A racer's board as its painter is given it. */
const boardFor = (kit: Kit, shape: RacerShape, back: Back): Promise<Buffer> =>
  kept(kit, `board ${kit.world.ride} ${shape} ${back}`, [], () =>
    boardPicture(kit.world.ride, shape, back),
  );
/** Which board a racer of the world is painted over. */
const shapeIn = (body: RacerBody, { beast }: Racing2Person): RacerShape => shapeOf(body, beast);

/** A racer on an animal that is painted angle by angle: first from straight
 * behind, then the turned ones in the look of that. Null when one of them cannot
 * be painted. */
async function paintAngles(
  kit: Kit,
  body: RacerBody,
  racer: Racing2Person,
  { role, label }: { role: string; label: string },
  sheet: readonly Buffer[],
  tries: number,
): Promise<CutRacer | null> {
  const { ride } = kit.world;
  const back = backFor(...wordsOf(racer));
  const shape = shapeIn(body, racer);
  const board = racerBoard(ride, shape);
  const models = await boardFor(kit, shape, back);
  const paint = async (row: number, references: readonly Buffer[]) => {
    const cut = (straight: boolean) => async (painting: Buffer) => {
      const views = await angleRow(painting, board, back);
      const made = await cutRacer(views, ride, shape, back, { row, straight });
      return { ...made, look: row ? null : await angleLook(views, board) };
    };
    return painted(
      kit,
      {
        role: row ? `${role}-angle${row + 1}` : role,
        label,
        prompt: racerPrompt(ride, body, racer, back, row),
        ...angleSize(board),
        image: await kept(kit, `angle ${row}`, [models], () =>
          anglePicture(models, board, row, back),
        ),
        ...(references.length ? { references: [...references] } : {}),
      },
      tries,
      cut(true),
      cut(false),
    );
  };
  const first = await paint(0, sheet);
  if (!first) return null;
  const others = await settleAll(
    Array.from({ length: board.rows - 1 }, (_, n) => paint(n + 1, [first.look!])),
  );
  const all = [first, ...others.flatMap((row) => (row ? [row] : []))];
  if (all.length < board.rows) return null;
  return { views: all.flatMap(({ views }) => views), fits: all.flatMap(({ fits }) => fits) };
}
const byAngle = ({ beast }: Racing2Person) => !!beast && !!BEASTS[beast].byAngle;

async function paintPlayer(kit: Kit, sheet: Promise<Buffer>): Promise<CutRacer> {
  const { ride, player } = kit.world;
  const name = { role: `${PREFIX}player`, label: 'You' };
  if (byAngle(player)) {
    const made = await paintAngles(kit, 'player', player, name, [await sheet], TRIES.needed);
    if (!made) throw new UnusablePaintingError(`${name.label} could not be painted`);
    return made;
  }
  const back = backFor(...wordsOf(player));
  const shape = shapeIn('player', player);
  const board = racerBoard(ride, shape);
  const [image, model] = await Promise.all([boardFor(kit, shape, back), sheet]);
  const cut = (straight: boolean) => (painting: Buffer) =>
    cutRacer(painting, ride, shape, back, { straight });
  return needed(
    kit,
    {
      ...name,
      prompt: racerPrompt(ride, 'player', player, back),
      ...boardSize(board),
      image,
      references: [model],
    },
    cut(isRacing2Creatures(ride)),
    cut(false),
  );
}

async function paintRival(kit: Kit, slot: Racing2Rival): Promise<CutRacer> {
  const { ride, rivals } = kit.world;
  const rival = rivals[slot];
  const { body } = rival;
  const name = { role: `${PREFIX}${slot}`, label: RIVAL_LABELS[slot] };
  const back = backFor(...wordsOf(rival));
  const shape = shapeIn(body, rival);
  const board = racerBoard(ride, shape);
  const cut = (straight: boolean) => (painting: Buffer) =>
    cutRacer(painting, ride, shape, back, { straight });
  const plain = () => boardPicture(ride, shape, back, rival.colour);
  if (byAngle(rival)) {
    const made = await paintAngles(kit, body, rival, name, [], TRIES.other);
    if (made) return made;
    kit.note(`${name.label}: drawn plainly instead`);
    return cut(false)(await plain());
  }
  return orPlain(
    kit,
    {
      ...name,
      prompt: racerPrompt(ride, body, rival, back),
      ...boardSize(board),
      image: await boardFor(kit, shape, back),
    },
    cut(isRacing2Creatures(ride)),
    plain,
    cut(false),
    cut(false),
  );
}

export interface RacersPicture {
  webp: Buffer;
  sheet: Racing2Sheet;
  /** Where the wheels are on it, for racers whose wheels turn. */
  wheels?: Buffer;
  /** How deep in the water each point of them is, for racers that swim. */
  depths?: Buffer;
}

// ------------------------------------------------------------------- places

async function paintSurface(kit: Kit, name: Surface): Promise<Buffer> {
  const { world } = kit;
  const { place, tailored } = world;
  const tones = surfaceOf(world, name);
  const guide = () =>
    kept(kit, `guide ${JSON.stringify([place, name, tones])}`, [], () =>
      placeGuide(place, name, tones),
    );
  const cut = (painting: Buffer) => placePicture(painting, place, name);
  // The walls of its own city, laid out as every street's are.
  if (name === 'rock' && place === 'city' && tailored?.city)
    return orPlain(kit, await wallsAsk(kit, tailored.city, false), wallsCut(false), guide, cut);
  if (name === 'water' && tailored && !isWater(tailored))
    return orPlain(
      kit,
      {
        role: `${PREFIX}liquid`,
        label: 'What flows there',
        prompt: liquidPrompt(world, tailored),
        ...paintedSize(guideSize(place, name)),
        image: await kept(kit, `liquid ${JSON.stringify(tones)}`, [], () => liquidGuide(tones)),
      },
      cut,
      guide,
    );
  const image = await guide();
  return orPlain(
    kit,
    {
      role: `${PREFIX}${name}`,
      label: LABELS[name],
      prompt: placePrompt(world, name),
      ...paintedSize(guideSize(place, name)),
      image,
    },
    cut,
    async () => image,
  );
}

type OwnCity = NonNullable<NonNullable<Racing2World['tailored']>['city']>;
/** Four buildings of its own city; `air`: towers without an end. */
async function wallsAsk(kit: Kit, city: OwnCity, air: boolean) {
  const colours = city.buildings.map(({ colour }) => colour);
  return {
    role: `${PREFIX}walls`,
    label: 'The buildings',
    prompt: wallsPrompt(kit.world, city, air),
    ...paintedSize(wallsSize(air)),
    image: await kept(kit, `walls ${JSON.stringify([air, colours])}`, [], () =>
      wallsGuide(air, colours),
    ),
  };
}
const wallsCut = (air: boolean) => (painting: Buffer) => wallsPicture(painting, air);

/** The towers a city in the air stands on; null in any other game, and where
 * they cannot be painted: it is then the plain one, with nothing below. */
async function paintTowers(kit: Kit): Promise<Buffer | null> {
  const { place, tailored } = kit.world;
  if (place !== 'skycity' || !tailored?.city) return null;
  return painted(kit, await wallsAsk(kit, tailored.city, true), TRIES.other, wallsCut(true));
}

/** The many things of its own sheet; null in a game without one, and where it
 * cannot be painted. */
async function paintThings(kit: Kit): Promise<ThingsSheet | null> {
  const { world } = kit;
  const { place, tailored } = world;
  if (!tailored) return null;
  const back = backFor(...tailored.things.map(({ look }) => look));
  const { width, height } = THINGS_PAINTED;
  return painted(
    kit,
    {
      role: `${PREFIX}things`,
      label: LABELS.props,
      prompt: thingsPrompt(world, tailored, back),
      width,
      height,
      image: await sharp({ create: { width, height, channels: 3, background: BACKS[back] } })
        .png()
        .toBuffer(),
    },
    TRIES.other,
    (painting) =>
      thingsPicture(painting, place, back, rowsOf(place, tailored), streetLampOf(world)),
  );
}

/** A lamp's own light, in the lightest colour the first sky has. */
const lampOf = ({ lamp, skies }: Racing2World) => (lamp === 'yes' ? skies.level1.glow : null);
/** The glow is drawn round the first object of a street, the lamp itself. */
const streetLampOf = (world: Racing2World) => (world.place === 'city' ? lampOf(world) : null);

/** The one picture painted over nothing: its shapes are the game's own. */
async function paintProps(kit: Kit): Promise<Buffer> {
  const { tailored } = kit.world;
  const { place } = kit.world;
  // The first thing of each kind, where it was to have more of them.
  const world = {
    ...kit.world,
    objects: byName(
      PROP_CELLS,
      (cell) =>
        tailored?.things.find(({ spot }) => spot === PROP_CELLS.indexOf(cell))?.look ??
        kit.world.objects[cell],
    ),
  };
  const back = backFor(...Object.values(world.objects));
  const lamp = streetLampOf(world);
  return orPlain(
    kit,
    {
      role: `${PREFIX}props`,
      label: LABELS.props,
      prompt: propsPrompt(world, back),
      ...paintedSize(guideSize(place, 'props')),
      image: await emptySheet(place, back),
    },
    (painting) => propsPicture(painting, place, back, lamp),
    () => propsGuide(place, back),
  );
}

export interface SkyMade {
  webp: Buffer;
  about: Racing2Sky;
}
async function paintSky(kit: Kit, race: Racing2Race): Promise<SkyMade> {
  const { world } = kit;
  const { place } = world;
  const turn = SKY_TURNS[race];
  const tones = world.skies[race];
  const guide = (soft: boolean) =>
    kept(kit, `sky ${JSON.stringify([place, tones, turn, soft])}`, [], () =>
      skyGuide(place, tones, turn, soft),
    );
  // Its outlines are then the painter's own as well.
  const own = !!world.tailored && ownSky(place);
  return orPlain(
    kit,
    {
      role: `${PREFIX}sky-${race}`,
      label: `The view of race ${race.slice(-1)}`,
      prompt: own ? ownSkyPrompt(world, race) : skyPrompt(world, race),
      ...paintedSize(skySize(place)),
      image: await guide(own),
    },
    (painting) => skyPicture(painting, place, turn),
    () => guide(false),
  );
}

// --------------------------------------------------------------- all of them

/** Everything a game is painted from, each as soon as it is ready. */
export interface Racing2Paintings {
  world: Racing2World;
  racers: Promise<RacersPicture>;
  surfaces: ReadonlyArray<{ picture: Racing2Picture; made: Promise<Buffer> }>;
  props: Promise<Buffer>;
  /** Its own sheet of many things, and the towers of its city in the air. */
  things: Promise<ThingsSheet | null>;
  towers: Promise<Buffer | null>;
  skies: Record<Racing2Race, Promise<SkyMade>>;
  cover(): Promise<Buffer | null>;
  card(role: StoryArtRole): Promise<Buffer | null>;
  /** The player's, cut from their model sheet; null without a photo. */
  portrait: NonNullable<Painted['portrait']>;
}

const byName = <K extends string, T>(names: readonly K[], make: (name: K) => T) =>
  Object.fromEntries(names.map((name) => [name, make(name)])) as Record<K, T>;

export function paintRacing2(kit: Kit): Racing2Paintings {
  const { world } = kit;
  const { ride, place, player, champion } = world;
  const sheet = started(
    (async () => {
      const face = kit.photo;
      const photo = face && (await kept(kit, 'photo', [face], () => prepareImageReference(face)));
      return needed(
        kit,
        {
          role: `${PREFIX}sheet`,
          label: 'Your look',
          prompt: sheetPrompt(player, !!photo),
          ...MODEL_SHEET_SIZE,
          ...(photo ? { image: photo } : {}),
        },
        async (painting) => {
          await checkModelSheet(painting);
          return painting;
        },
      );
    })(),
  );
  const things = started(paintThings(kit));
  const you = started(paintPlayer(kit, sheet));
  const rivals = byName(RIVALS, (slot) => started(paintRival(kit, slot)));
  const racers = started(
    settleAll([you, ...RIVALS.map((slot) => rivals[slot])]).then((cut) => {
      const shapes = [
        shapeIn('player', world.player),
        ...RIVALS.map((slot) => shapeIn(world.rivals[slot].body, world.rivals[slot])),
      ];
      return kept(
        kit,
        `${ride} racers, wheels apart, ${shapes.join(' ')}`,
        cut.flatMap(({ views }) => views.map(({ picture }) => picture)),
        () =>
          packRacers(
            ride,
            cut.map(({ views }, n) => ({ shape: shapes[n]!, views })),
          ),
      );
    }),
  );
  /** Looked at beside the model sheet: how the hero, and the champion, race. */
  const scene = async <T>(
    role: string,
    label: string,
    prompt: string,
    size: { width: number; height: number },
    withChampion: boolean,
    cut: (painting: Buffer) => Promise<T>,
  ): Promise<T | null> => {
    const portrait = async (racer: Promise<CutRacer>, shape: RacerShape) => {
      const { views } = await racer;
      return kept(
        kit,
        `portrait ${ride} ${shape}`,
        views.map(({ picture }) => picture),
        () => racerPortrait(ride, shape, { views }),
      );
    };
    const [model, hero, other] = await settleAll([
      sheet,
      portrait(you, shapeIn('player', world.player)),
      withChampion
        ? portrait(rivals[champion], shapeIn(world.rivals[champion].body, world.rivals[champion]))
        : Promise.resolve(null),
    ] as const);
    return painted(
      kit,
      {
        role: `${PREFIX}${role}`,
        label,
        prompt,
        ...size,
        image: model,
        references: [hero, ...(other ? [other] : [])],
      },
      TRIES.other,
      cut,
    );
  };
  return {
    world,
    racers,
    surfaces: surfacesOf(ride, place).map((name) => ({
      picture: pictureName(name),
      made: started(paintSurface(kit, name)),
    })),
    props: started(things.then((made) => made?.props ?? paintProps(kit))),
    things,
    towers: started(paintTowers(kit)),
    skies: byName(RACING2_RACES, (race) => started(paintSky(kit, race))),
    cover: () => scene('cover', 'The cover', coverPrompt(world), COVER, true, normalizeKeyArt),
    card: (role) =>
      scene(
        `card-${role}`,
        `The ${role} scene`,
        cardPrompt(world, role),
        CARD,
        world.scenes[role].includes('{boss}'),
        (card) =>
          sharp(card)
            .resize(CARD_DRAWN.width, CARD_DRAWN.height, { fit: 'cover' })
            .png()
            .toBuffer(),
      ),
    portrait: ownPortraits(kit, { role: `${PREFIX}sad`, lost: 'a race' }, async () => {
      const model = await sheet;
      return kept(kit, 'bust', [model], () => bustOrNone(bustFrom(model)));
    }),
  };
}

/** Pictures a place has none of its own of, and the one used for each. */
export const standIns = (place: Scenery) =>
  Object.entries(STANDS_IN[place]) as [Racing2Picture, Racing2Picture][];
export const packagedPictures = (): Record<'bits' | 'pad', Buffer> => ({
  bits: sharedPicture('bits'),
  pad: sharedPicture('pad'),
});

/** The courses of a game: other ones for every title. */
export function seedsOf({ title }: Pick<DesignDoc, 'title'>): Record<Racing2Race, number> {
  return byName(
    RACING2_RACES,
    (race) => createHash('sha256').update(`${title}\n${race}`).digest().readUInt16BE(0) + 1,
  );
}

/** Each racer's colour on the little map, the player's first. */
const mapColors = (world: Racing2World): string[] =>
  [world.player, ...RIVALS.map((slot) => world.rivals[slot])].map(({ colour }) => colour);

/** What each racer rides, the player first, where that is an animal. */
function beastsIn({ player, rivals }: Racing2World): { beasts?: Racing2Beast[] } {
  const beasts = [player, ...RIVALS.map((slot) => rivals[slot])].flatMap(({ beast }) =>
    beast ? [beast] : [],
  );
  return beasts.length ? { beasts } : {};
}

/** What the game is told of its own city and of what flows there. `towers`:
 * those of a city in the air are painted. */
function ownPlace({ ride, place, tailored }: Racing2World, towers: boolean) {
  if (!tailored) return {};
  const { city } = tailored;
  const flows = !isWater(tailored) && surfacesOf(ride, place).includes('water');
  return {
    ...(city && (towers || place !== 'skycity') ? { city: cityOf(city) } : {}),
    ...(flows ? { liquid: liquidOf(tailored) } : {}),
  };
}

/** What is known before anything is painted: for the building screen, whose
 * waiting room lays the game's track with it. */
export const racing2Plan = (
  world: Racing2World,
  seeds: Readonly<Record<Racing2Race, number>>,
  recorded: boolean,
): Racing2Plan => ({
  ride: world.ride,
  place: laidAs(world.place),
  seeds,
  colors: mapColors(world),
  standIns: Object.fromEntries(standIns(world.place)),
  recorded,
  ...ownPlace(world, true),
});
/** The rivals in the answer of the levels pass, whatever that is. */
export function rivalNames(levels: unknown): string[] {
  const first = (Array.isArray(levels) ? levels[0] : null) as { rivals?: unknown } | null;
  return (Array.isArray(first?.rivals) ? first.rivals : [])
    .map((rival: { name?: unknown } | null) => rival?.name)
    .filter((name): name is string => typeof name === 'string' && !!name.trim());
}

/** What the game reads its painted files by. Written before every sky is there
 * only for a game that opens early: a later race is then without its own. */
export function racing2Manifest(
  world: Racing2World,
  sheet: Racing2Sheet,
  skies: Readonly<Partial<Record<Racing2Race, Racing2Sky>> & { level1: Racing2Sky }>,
  seeds: Readonly<Record<Racing2Race, number>>,
  own: { things?: ThingsSheet | null; towers?: boolean } = {},
): Racing2ArtManifest {
  const { things, towers = false } = own;
  return {
    version: 1,
    ride: world.ride,
    place: laidAs(world.place),
    races: {
      level1: { seed: seeds.level1, sky: skies.level1 },
      level2: { seed: seeds.level2, ...(skies.level2 ? { sky: skies.level2 } : {}) },
      level3: { seed: seeds.level3, ...(skies.level3 ? { sky: skies.level3 } : {}) },
    },
    sheet,
    ...(RACING2_WHEELED.includes(world.ride) ? { wheels: true as const } : {}),
    ...(world.ride === 'swimmer' ? { depths: true as const } : {}),
    ...beastsIn(world),
    // The wide cell is 1024 by 512, less what its neighbours could bleed into.
    wide: 0.498,
    colors: mapColors(world),
    ...ownPlace(world, towers),
    ...(things ? { things: { size: things.size, list: things.list } } : {}),
  };
}

// ---------------------------------------------------------- the mock painter

const drawn = (width: number, height: number, inside: string) =>
  sharp(
    Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">${inside}</svg>`,
    ),
  )
    .png()
    .toBuffer();
const plainScene = ({ width, height }: { width: number; height: number }) =>
  drawn(
    width,
    height,
    `<defs><linearGradient id="s" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#2a4a6a"/><stop offset="1" stop-color="#e8a050"/></linearGradient></defs><rect width="${width}" height="${height}" fill="url(#s)"/><path d="M${width * 0.42} ${height}L${width * 0.62} ${height * 0.5}h${width * 0.04}L${width} ${height}z" fill="#40384c"/><circle cx="${width * 0.66}" cy="${height * 0.45}" r="${height * 0.12}" fill="#e2b28c"/>`,
  );

/** The models dressed in a colour each, so that a free game's five racers can
 * be told apart. */
const TINTS: Record<string, string> = {
  player: '#f28c28',
  rival1: '#4a86f0',
  rival2: '#58a878',
  rival3: '#efe2c4',
  rival4: '#e04a9c',
};
async function dressed(board: Buffer, colour: string): Promise<Buffer> {
  const { data, info } = await sharp(board)
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const suit = [1, 3, 5].map((k) => parseInt(colour.slice(k, k + 2), 16));
  for (let i = 0; i < data.length; i += 3) {
    const [r, g, b] = [data[i]!, data[i + 1]!, data[i + 2]!];
    if (Math.max(r, g, b) - Math.min(r, g, b) > 60) continue;
    const light = (r + g + b) / 480;
    for (let k = 0; k < 3; k++) data[i + k] = Math.min(255, suit[k]! * light);
  }
  return sharp(data, { raw: { width: info.width, height: info.height, channels: 3 } })
    .png()
    .toBuffer();
}

/** Six plain things on the empty sheet, each another shape. */
async function mockObjects(sheet: Buffer): Promise<Buffer> {
  const { width = 0, height = 0 } = await sharp(sheet).metadata();
  const things =
    '<path d="M4 1h2l1 8H3z" fill="#d8b46a"/><path d="M12 5a3 3 0 1 1 6 0l-2 1v3h-2V6z" fill="#5a8cc0"/><path d="M21 4h8v5h-8zM22 2h6l1 2h-8z" fill="#c8643c"/><circle cx="35" cy="5.5" r="3.5" fill="#e8e2d0"/><path d="M2 14h16l-4 4H6z" fill="#7a6a9a"/><path d="M34 11h2l1 8h-4z" fill="#c0c8d0"/>';
  const drawing = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 40 20">${things}</svg>`;
  return sharp(sheet)
    .composite([{ input: Buffer.from(drawing) }])
    .png()
    .toBuffer();
}

/** As many plain things in each row of the empty sheet as its painter is asked
 * for, each another shape and colour. */
async function mockThings(sheet: Buffer, prompt: string): Promise<Buffer> {
  const { width, height } = THINGS_PAINTED;
  const rows = prompt.split(/^ROW \d+ /m).slice(1);
  const high = height / rows.length;
  let n = 0;
  const things = rows.flatMap((row, y) => {
    const said = row.split('\n').filter((line) => line.startsWith('  - '));
    const spans = said.map((line) => (line.startsWith('  - twice as wide') ? 2 : 1));
    const column = width / spans.reduce((sum, span) => sum + span, 0);
    let x = 0;
    return spans.map((span) => {
      const [w, h] = [span * column * 0.62, high * 0.72];
      const [left, top] = [(x + span * 0.19) * column, (y + 0.14) * high];
      x += span;
      const paint = `fill="hsl(${(n * 47) % 80},55%,${38 + ((n * 13) % 40)}%)"`;
      const corner = [0, 0.5, 0.2][n++ % 3]!;
      return `<path d="M${left + w * 0.3} ${top + h * 0.5}h${w * 0.4}v${h * 0.5}h${-w * 0.4}z" ${paint}/><rect x="${left}" y="${top}" width="${w}" height="${h * 0.6}" rx="${w * corner}" ${paint}/>`;
    });
  });
  return sharp(sheet)
    .composite([
      {
        input: Buffer.from(
          `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">${things.join('')}</svg>`,
        ),
      },
    ])
    .png()
    .toBuffer();
}

/** The mock provider's answer to a racing2 painting, by the call's role: the
 * template itself, which is a finished if plain picture of everything. */
export async function mockRacing2Painting(
  role: string,
  image?: Buffer,
  prompt = '',
): Promise<Buffer | null> {
  if (!role.startsWith(PREFIX)) return null;
  const name = role.slice(PREFIX.length).replace(/(-angle\d)?(-try\d+)?$/, '');
  if (name === 'sheet') return mockModelSheet(MODEL_SHEET_SIZE.width, MODEL_SHEET_SIZE.height);
  if (name === 'sad') return image ?? null;
  if (name === 'cover') return plainScene(COVER);
  if (name.startsWith('card-')) return plainScene(CARD);
  if (!image) return null;
  if (name === 'props') return mockObjects(image);
  if (name === 'things') return mockThings(image, prompt);
  return TINTS[name] ? dressed(image, TINTS[name]) : image;
}

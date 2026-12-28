// Painting an adventure2 game. Everything that can be painted at once is:
//
//   the hero standing (over mannequins, with the player's photo) -> its run and
//                                 its blows, a picture a way; the cover, the cards;
//                                 the player's portrait -> the same one, sad
//   each kind of foe standing -> its moves, a picture a way
//   the guardian standing -> its walk, its slam; the cover, its card
//   the objects
//   the rooms the player waits in, in the look of the first area
//   each area: its first world's ground (over its plan) -> a close-up of it
//                                             -> its other world's ground
//
// A game of the hook has one world, and two sheets more: the hero throwing the
// hook and flying after it, and the guardian's charge.
//
// Many grounds come back with a wall in the wrong place. Fronts that were only
// painted too tall are pulled straight (`adventure2-straighten.ts`); for the rest
// two are painted at once and the one truest to its plan is taken, and a third
// is asked for only when neither is good. A figure's moves are asked for again while a
// frame of them is wrong, and each frame is taken from the try that has it best.
// A ground nobody could paint is drawn plainly in the area's own colours, a foe
// or the guardian as its mannequin in plain clothes; without its hero a game is
// not worth playing, so that one fails the job.
//
// A game that is played before all of it is painted (`FirstLook`) need not wait
// for a picture to be painted again: it is given the best there is of it so far.
import sharp from 'sharp';
import { TEST_DUNGEON_ROWS, testDungeonKey, testDungeonRooms } from '@sparkade/archetypes';
import {
  type Adventure2ArtManifest,
  type Adventure2Figure,
  type Adventure2Idea,
  type Adventure2PictureList,
  type Adventure2World,
} from '@sparkade/shared';
import {
  boardOf,
  boardSize,
  boardTemplate,
  dressed,
  type BoardName,
} from '../assets/adventure2-boards';
import { straightGround } from '../assets/adventure2-straighten';
import {
  FIGURE_SHEETS,
  bestFrames,
  boardFault,
  checkedSheet,
  cutRows,
  figureAlone,
  figureStandIn,
  frameIsBetter,
  framesKept,
  heroBust,
  joinRows,
  type CutFigure,
  type FrameKept,
} from '../assets/adventure2-figures';
import {
  GOOD_GROUND,
  GROUND_SIZE,
  drawnGround,
  groundDetail,
  groundPlan,
  planPicture,
  recoloured,
  storedGround,
  type CutGround,
  type GroundColours,
  type GroundPlan,
} from '../assets/adventure2-grounds';
import { PROPS_SHEET, cutProps, propsStandIn, type CutProps } from '../assets/adventure2-props';
import { normalizeKeyArt, prepareImageReference } from '../assets/game-art';
import { UnusablePaintingError } from '../assets/shooter2-raster';
import {
  boardPrompt,
  cardPrompt,
  coverPrompt,
  creatureSheetPrompt,
  groundPrompt,
  heroSheetPrompt,
  propsPrompt,
  type MoveBoard,
} from './adventure2-prompts';
import {
  ADVENTURE2_AREA_KEYS,
  adventure2Rooms,
  plainColours,
  sidesOf,
  type Adventure2WorldLook,
} from './adventure2-world';
import { bustOrNone, ownPortraits } from './own-portraits';
import type { Painted } from './painted-job';
import {
  TRIES,
  kept,
  needed,
  oneTry,
  orPlain,
  painted,
  shownMeanwhile,
  type PaintAsk,
  type PaintKit,
  type ShowSoFar,
} from './painting';
import { settleAll } from './parallel';
import { started } from './shooter2-paint';

const PREFIX = 'adventure2-';
type Kit = PaintKit<Adventure2WorldLook>;
const CARD = { width: 1792, height: 768 } as const;
const CARD_DRAWN = { width: 840, height: 360 } as const;
const COVER = { width: 1792, height: 1024 } as const;
/** Paintings in a game when most are right at the first try, and a few more
 * for the ones that are not: what an estimate counts. One of the hook, which
 * nobody knows before it is asked for, has three fewer. */
export const ADVENTURE2_PAINTINGS = 41;

/** An area's ground in one world: painted, or drawn. */
export interface Ground {
  webp: Buffer;
  /** A close look at a painted one, for its other world's painter. */
  detail: Buffer | null;
}

export interface Adventure2Paintings extends Painted {
  world: Adventure2WorldLook;
  /** Those its idea has; null for one the game can do without, when it could not
   * be painted. */
  figures: Partial<Record<Adventure2Figure, Promise<CutFigure | null>>>;
  props: Promise<CutProps>;
  /** The waiting room's own rooms, in each world there is; null for one that
   * could not be painted, whose room stays as it is. */
  waiting: readonly Promise<Buffer | null>[];
  /** For each area, in each world there is. */
  grounds: readonly (readonly Promise<Ground>[])[];
}

/** A picture of area 1 as good as it is so far, while some of it is painted
 * again: a figure, or the ground that is painted last there. */
export type FirstLook =
  { figure: Adventure2Figure; made: CutFigure } | { world: Adventure2World; made: Ground };
/** Whom the player meets in area 1. */
const MET_FIRST: readonly Adventure2Figure[] = ['heroWalk', 'heroAct', 'foe1', 'foe2'];

/** Who a figure is, for its painter. */
interface Who {
  /** Names its paintings, and what the build screen calls it. */
  role: string;
  label: string;
  look: string;
  /** Only the hero holds the weapon. */
  armed?: boolean;
}

/** The rows of a figure's sheet that one of its boards fills: painted up to
 * three times until every frame of one or another try is right, each then taken
 * from the try that has it best. They are all of the one character sheet, so
 * they go together. Null when the move is lost. `soFar` is told of what there is
 * already when it has to be painted again. */
export async function paintMoves(
  kit: Kit,
  figure: Adventure2Figure,
  name: MoveBoard,
  { role, label, look, armed }: Who,
  sheet: Buffer,
  soFar?: (rows: () => Promise<Buffer>) => void,
): Promise<Buffer | null> {
  const { weapon } = kit.world;
  const template = await boardTemplate(name, weapon.kind);
  const ask: PaintAsk = {
    role: `${PREFIX}${role}-${name.slice(name.indexOf('-') + 1)}`,
    label,
    prompt: boardPrompt(name, look, armed ? weapon : undefined),
    ...boardSize(boardOf(name)),
    image: template,
    references: [sheet],
  };
  return kept(kit, `${ask.role}:${kit.model}:${ask.prompt}`, [template, sheet], async () => {
    const tries: { painting: Buffer; frames: FrameKept[] }[] = [];
    for (let n = 1; n <= TRIES.needed; n++) {
      const one = n === 1 ? ask : { ...ask, role: `${ask.role}-try${n}` };
      let painting: Buffer;
      try {
        painting = await kit.paint(one);
      } catch (error) {
        kit.rethrow(error);
        continue;
      }
      const frames = await kept(kit, `frames ${name}`, [painting, template], () =>
        framesKept(name, painting, template),
      );
      tries.push({ painting, frames });
      const fault = boardFault(frames);
      if (!fault) break;
      kit.refused?.(one, painting, fault);
      // The best of all tries so far, frame by frame, may be right already.
      if (!boardFault(bestOf(tries))) break;
      kit.note(`${label}: ${fault}${n < TRIES.needed ? '; painting it again' : ''}`);
      const usable = n < TRIES.needed && bestFrames(tries);
      if (usable) soFar?.(() => cutRows(figure, name, usable));
    }
    const best = bestFrames(tries);
    return best && cutRows(figure, name, best);
  });
}
const bestOf = (tries: readonly { frames: readonly FrameKept[] }[]): FrameKept[] =>
  tries[0]!.frames.map((_, n) =>
    tries.map(({ frames }) => frames[n]!).reduce((a, b) => (frameIsBetter(b, a) ? b : a)),
  );

/** All of a figure's moves, painted at once after its character sheet; null
 * when one of them is lost. `show` is given it once every move is there in some
 * version while one is painted again; in a cloud job's pass, when the pass ends
 * on that. */
export async function paintFigure(
  kit: Kit,
  figure: Adventure2Figure,
  who: Who,
  sheet: Buffer,
  show?: ShowSoFar<CutFigure>,
): Promise<CutFigure | null> {
  const { boards } = FIGURE_SHEETS[figure];
  const join = (rows: readonly Buffer[]) =>
    kept(kit, `figure-${figure}`, rows, () => joinRows(figure, rows));
  const best = new Map<string, () => Promise<Buffer>>();
  let unfinished = boards.length;
  let shown: Promise<void> | null = null;
  const showBest = () => {
    if (!show || shown || !unfinished || best.size < boards.length) return;
    shown = (async () =>
      show(await join(await settleAll(boards.map((name) => best.get(name)!())))))();
    shown.catch(() => {});
  };
  const there = (name: string, rows: () => Promise<Buffer>) => {
    best.set(name, rows);
    if (!kit.inPasses) showBest();
  };
  let rows: (Buffer | null)[];
  try {
    rows = await settleAll(
      boards.map(async (name) => {
        const whole = await paintMoves(kit, figure, name as MoveBoard, who, sheet, (soFar) =>
          there(name, soFar),
        );
        unfinished--;
        if (whole) there(name, async () => whole);
        return whole;
      }),
    );
  } catch (error) {
    if (kit.inPasses) showBest();
    await shown;
    throw error;
  }
  await shown;
  if (!rows.every((part) => part !== null)) return null;
  return join(rows);
}

/** The guardian or a kind of foe: standing first, then its moves. `sheet` is
 * null when it could not be painted; the figure is then a plain one. */
function paintCreature(
  kit: Kit,
  figure: 'foe1' | 'foe2' | 'guardian',
  who: Who,
  show?: ShowSoFar<CutFigure>,
) {
  const kind = figure === 'guardian' ? 'guardian' : 'foe';
  const name = `${kind}-sheet` as const;
  const { kind: weapon } = kit.world.weapon;
  const sheet = started(
    (async () =>
      painted(
        kit,
        {
          role: `${PREFIX}${who.role}-sheet`,
          label: who.label,
          prompt: creatureSheetPrompt(kind, who.look),
          ...boardSize(boardOf(name)),
          image: await boardTemplate(name, weapon),
        },
        TRIES.needed,
        (painting) => checkedSheet(name, painting, weapon),
      ))(),
  );
  const made = started(
    sheet.then(async (look) => {
      const cut = look && (await paintFigure(kit, figure, who, look, show));
      if (cut) return cut;
      kit.note(`${who.label}: drawn plainly instead`);
      return kept(kit, `plain-${figure}`, [], () => figureStandIn(figure, weapon));
    }),
  );
  return { sheet, made };
}

/** The truest of up to three paintings of a ground; the drawn one when none
 * can be played on. `show` is given the truer of the first two while the third
 * is painted. */
async function paintGround(
  kit: Kit,
  area: number,
  world: Adventure2World,
  plans: () => readonly GroundPlan[],
  detail: Buffer | null,
  show?: ShowSoFar<Ground>,
): Promise<Ground> {
  const look = kit.world.areas[ADVENTURE2_AREA_KEYS[area]!];
  const face = look[world ? 'there' : 'here'];
  const { idea, seed, law } = kit.world;
  const picture = await kept(
    kit,
    `plan-${[idea, seed, law, look.edges, area, world].join('-')}`,
    [],
    () => planPicture(plans()[world]!),
  );
  const prompt = groundPrompt(face, !!detail);
  const ask: PaintAsk = {
    role: `${PREFIX}ground${area + 1}-${world ? 'there' : 'here'}`,
    label:
      idea === 'hook' ? look.name : `${look.name}, ${kit.world.names[world ? 'there' : 'here']}`,
    prompt,
    ...GROUND_SIZE,
    image: picture,
    ...(detail ? { references: [detail] } : {}),
  };
  return kept(
    kit,
    `${ask.role}:${kit.model}:${prompt}`,
    [picture, ...(detail ? [detail] : [])],
    async () => {
      const mine = () => plans()[world]!;
      // The first world's painter never sees the other one.
      const other = () => (world ? plans()[0]! : null);
      type Try = Pick<CutGround, 'webp' | 'cost'> & { detail: Buffer };
      const attempt = (n: number): Promise<Try | null> =>
        oneTry(
          kit,
          n === 1 ? ask : { ...ask, role: `${ask.role}-try${n}` },
          async (asPainted): Promise<Try> => {
            const { webp, cost, painting } = await straightGround(asPainted, mine(), other());
            return { webp, cost, detail: await groundDetail(painting, mine()) };
          },
        );
      const truest = (tries: readonly (Try | null)[]) =>
        tries.reduce((best, one) => (one && (!best || one.cost < best.cost) ? one : best), null);
      let best = truest(await settleAll([attempt(1), attempt(2)]));
      if (!best || best.cost > GOOD_GROUND) {
        kit.note(`${ask.label}: a wall stands in the wrong place; painting it again`);
        const soFar = best;
        const third = await shownMeanwhile(kit, soFar && show ? () => show(soFar) : undefined, () =>
          attempt(3),
        );
        best = truest([best, third]);
      }
      if (best) return { webp: best.webp, detail: best.detail };
      kit.note(`${ask.label}: drawn plainly instead`);
      return { webp: await storedGround(await drawnGround(mine(), face.colours)), detail: null };
    },
  );
}

/** The rooms the player waits in, as if they were of the game's first area. The
 * painter of the other world does not wait for a look at the first: they are
 * there for a minute. */
function paintWaitingRoom(kit: Kit, world: Adventure2World): Promise<Buffer | null> {
  const { idea, names, areas } = kit.world;
  const { edges, ...area } = areas.area1;
  const side = world ? 'there' : 'here';
  return started(
    (async () => {
      const rooms = testDungeonRooms(idea);
      const picture = await kept(kit, `room plan ${[idea, edges, world].join('-')}`, [], () =>
        planPicture(groundPlan(rooms, world, edges)),
      );
      return painted(
        kit,
        {
          role: `${PREFIX}room-${side}`,
          label: `The test dungeon${idea === 'hook' ? '' : `, ${names[side]}`}`,
          prompt: groundPrompt(area[side], false),
          ...GROUND_SIZE,
          image: picture,
        },
        TRIES.other,
        async (painting) => {
          const plan = groundPlan(rooms, world, edges);
          return (await straightGround(painting, plan, null, TEST_DUNGEON_ROWS)).webp;
        },
      );
    })(),
  );
}

/** `show`: for a game that is played before all of it is painted. */
export function paintAdventure2(kit: Kit, show?: ShowSoFar<FirstLook>): Adventure2Paintings {
  const { world, photo } = kit;
  const player = photo
    ? started(kept(kit, 'photo', [photo], () => prepareImageReference(photo)))
    : null;
  const { idea, weapon } = world;
  const showFigure = (figure: Adventure2Figure) =>
    show && MET_FIRST.includes(figure) ? (made: CutFigure) => show({ figure, made }) : undefined;
  const sheet = started(
    (async () => {
      const face = player ? await player : null;
      return needed(
        kit,
        {
          role: `${PREFIX}hero-sheet`,
          label: 'The hero',
          prompt: heroSheetPrompt(world.hero, weapon, !!face),
          ...boardSize(boardOf('hero-sheet')),
          image: await boardTemplate('hero-sheet', weapon.kind),
          ...(face ? { references: [face] } : {}),
        },
        (painting) => checkedSheet('hero-sheet', painting, weapon.kind),
      );
    })(),
  );
  const heroMoves = (figure: 'heroWalk' | 'heroAct' | 'heroHook', label: string) =>
    started(
      sheet.then(async (look) => {
        const who = { role: 'hero', label, look: world.hero, armed: true };
        const made = await paintFigure(kit, figure, who, look, showFigure(figure));
        if (made) return made;
        if (figure !== 'heroHook') throw new UnusablePaintingError(`${label} could not be painted`);
        // It throws as it stands, then.
        kit.note(`${label}: left out`);
        return null;
      }),
    );
  const foes = (figure: 'foe1' | 'foe2', side: 'here' | 'there') =>
    paintCreature(
      kit,
      figure,
      {
        role: figure,
        label:
          idea === 'hook'
            ? `The foes that ${side === 'here' ? 'come close' : 'throw'}`
            : `The foes of ${world.names[side]}`,
        look: world.foes[side],
      },
      showFigure(figure),
    ).made;
  const boss = paintCreature(kit, 'guardian', {
    role: 'guardian',
    label: world.guardian.name,
    look: world.guardian.look,
  });
  const figures: Adventure2Paintings['figures'] = {
    heroWalk: heroMoves('heroWalk', "The hero's run"),
    heroAct: heroMoves('heroAct', "The hero's blows"),
    foe1: foes('foe1', 'here'),
    foe2: foes('foe2', 'there'),
    guardian: boss.made,
    ...(idea === 'hook'
      ? {
          heroHook: heroMoves('heroHook', "The hero's throw"),
          // Without it, it comes as it walks.
          charge: started(
            boss.sheet.then(
              (look) =>
                look &&
                paintFigure(
                  kit,
                  'charge',
                  {
                    role: 'guardian',
                    label: `${world.guardian.name}, charging`,
                    look: world.guardian.look,
                  },
                  look,
                ),
            ),
          ),
        }
      : {}),
  };
  const waiting = sidesOf(idea).map((_, side) => paintWaitingRoom(kit, side as Adventure2World));
  const grounds = adventure2Rooms(world).map((rooms, area) => {
    const { edges } = world.areas[ADVENTURE2_AREA_KEYS[area]!];
    let made: readonly GroundPlan[] | undefined;
    const plans = () =>
      (made ??= sidesOf(idea).map((_, side) => groundPlan(rooms, side as Adventure2World, edges)));
    const paint = (side: Adventure2World, detail: Buffer | null) =>
      paintGround(
        kit,
        area,
        side,
        plans,
        detail,
        // The other world's painter waits for the first one's ground anyway.
        show && !area && side === sidesOf(idea).length - 1
          ? (made) => show({ world: side, made })
          : undefined,
      );
    const here = started(paint(0, null));
    if (idea === 'hook') return [here];
    return [here, started(here.then(({ detail }) => paint(1, detail)))];
  });

  // The hero and the guardian alone, large, for the pictures they are in.
  const hero = started(
    sheet.then((made) => kept(kit, 'hero-alone', [made], () => figureAlone('hero-sheet', made))),
  );
  const guardian = started(
    boss.sheet.then(async (made) => {
      const name = 'guardian-sheet';
      const seen = made ?? (await dressed(name, await boardTemplate(name, weapon.kind)));
      return kept(kit, 'guardian-alone', [seen], () => figureAlone(name, seen));
    }),
  );
  const scene = async (
    role: string,
    label: string,
    prompt: string,
    size: { width: number; height: number },
    withGuardian: boolean,
    cut: (painting: Buffer) => Promise<Buffer>,
  ) => {
    const image = await hero;
    const references = [
      ...(withGuardian ? [await guardian] : []),
      ...(player ? [await player] : []),
    ];
    return painted(
      kit,
      {
        role: `${PREFIX}${role}`,
        label,
        prompt,
        ...size,
        image,
        ...(references.length ? { references } : {}),
      },
      TRIES.other,
      cut,
    );
  };
  return {
    world,
    figures,
    props: started(
      orPlain(
        kit,
        {
          role: `${PREFIX}props-${idea}`,
          label: `${world.tool.name}, ${world.shard.name} and the ${idea === 'hook' ? 'crates' : 'pools'}`,
          prompt: propsPrompt(world),
          ...PROPS_SHEET,
        },
        (painting) => cutProps(painting, idea),
        () => propsStandIn(idea),
      ),
    ),
    waiting,
    grounds,
    cover: () =>
      scene('cover', 'The cover', coverPrompt(world, !!photo), COVER, true, normalizeKeyArt),
    card: (role) =>
      scene(
        `card-${role}`,
        `The ${role} scene`,
        cardPrompt(world, role, !!photo),
        CARD,
        role === 'boss',
        (card) =>
          sharp(card)
            .resize(CARD_DRAWN.width, CARD_DRAWN.height, { fit: 'cover' })
            .png()
            .toBuffer(),
      ),
    portrait: ownPortraits(kit, { role: `${PREFIX}sad`, lost: 'a fight' }, async () => {
      const made = await sheet;
      return kept(kit, 'bust', [made], () => bustOrNone(heroBust(made)));
    }),
  };
}

/** What the game reads its painted files by. `grounds`: for each area, whether
 * each of its worlds is there; `coming`: the areas something is still painted
 * for. */
export const adventure2Manifest = (
  { glow }: Adventure2WorldLook,
  figures: Partial<Record<Adventure2Figure, CutFigure>>,
  { props }: CutProps,
  grounds: Adventure2ArtManifest['grounds'],
  coming: readonly number[] = [],
): Adventure2ArtManifest => ({
  version: 1,
  glow: [glow.here, glow.there],
  figures: Object.fromEntries(
    Object.entries(figures).map(([name, { sheet }]) => [name, sheet]),
  ) as Adventure2ArtManifest['figures'],
  props,
  grounds,
  ...(coming.length ? { coming } : {}),
});

/** What the waiting room reads its own rooms by. */
export const waitingRoomList = ({
  idea,
  glow,
  names,
}: Adventure2WorldLook): Adventure2PictureList => ({
  room: {
    key: testDungeonKey(idea),
    glow: [glow.here, glow.there],
    names: sidesOf(idea).map((side) => names[side]),
  },
});

/** The mock provider's answer to an adventure2 painting, by the call's role. */
export async function mockAdventure2Painting(role: string, image?: Buffer): Promise<Buffer | null> {
  if (!role.startsWith(PREFIX)) return null;
  const name = role.slice(PREFIX.length).replace(/-try\d+$/, '');
  const props = /^props-(worlds|hook)$/.exec(name);
  if (props) return propsStandIn(props[1] as Adventure2Idea);
  const ground = /^(?:ground([1-3])|room)-(here|there)$/.exec(name);
  if (ground) {
    const colours: GroundColours = plainColours(
      Number(ground[1] ?? 1) - 1,
      ground[2] as 'here' | 'there',
    );
    return image ? recoloured(image, colours) : null;
  }
  if (name === 'sad') return image ?? null;
  if (name === 'cover') return sceneStandIn(COVER);
  if (name.startsWith('card-')) return sceneStandIn(CARD);
  if (!image || !/^(hero|foe\d|guardian)-/.test(name)) return null;
  return dressed(name.replace(/^foe\d/, 'foe') as BoardName, image);
}
/** Two worlds, side by side. */
const sceneStandIn = ({ width, height }: { width: number; height: number }) =>
  sharp(
    Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="#33456e"/><path d="M0 0h${width * 0.56}L${width * 0.44} ${height}H0z" fill="#b5794a"/><path d="M0 ${height * 0.7}h${width}v${height}H0z" fill="#0008"/></svg>`,
    ),
  )
    .png()
    .toBuffer();

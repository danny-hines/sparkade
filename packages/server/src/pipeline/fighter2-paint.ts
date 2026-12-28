// Paints a V2 fighter: every picture of the game, in the order each needs the
// others. What a picture shows is in fighter2-prompts.ts, how a board of
// mannequins becomes a fighter in assets/fighter2-*.ts.
//
//   each fighter: model sheet -> the boards of its moves, all at once -> sheet
//   the arenas
//   the player's and the boss's model sheets -> story cards, cover
//
// Each painted board is checked twice: its outlines against the mannequins',
// and by a text model that looks at both. One with a fault is painted once
// more, told what was wrong, and every frame is taken from the better try. The
// player's fighter can be had before that, as the first tries left them: the
// gym, where one waits for the game, shows them then.
import sharp from 'sharp';
import { movesOf, type MoveMix } from '@sparkade/archetypes';
import {
  FIGHTER2_PLACES,
  FIGHTER2_SLOTS,
  type Fighter2Art,
  type Fighter2ArtManifest,
  type Fighter2Place,
  type Fighter2Slot,
  type FighterVoice,
  withSheetList,
} from '@sparkade/shared';
import { BOARD_SIZE, boardPicture, boardsFor, type FighterBoard } from '../assets/fighter2-boards';
import {
  ARENA_ASK,
  ARENA_SIZE,
  MODEL_SHEET_SIZE,
  arenaPicture,
  cutBoard,
  faceFrom,
  missingFrames,
  packFighter,
  type ArenaPicture,
  type FighterSheet,
  type PaintedFrame,
} from '../assets/fighter2-frames';
import {
  arenaStandIn,
  boardStandIn,
  sceneStandIn,
  sheetStandIn,
} from '../assets/fighter2-standins';
import { normalizeKeyArt, prepareImageReference, type StoryArtRole } from '../assets/game-art';
import { UnusablePaintingError } from '../assets/shooter2-raster';
import { TRIES, kept, needed, orPlain, painted, type PaintKit } from './painting';
import { settleAll } from './parallel';
import {
  CHECK_SCHEMA,
  PROBLEMS,
  arenaPrompt,
  boardPrompt,
  briefOf,
  checkPrompt,
  coverPrompt,
  fightCardPrompt,
  placeOf,
  sheetPrompt,
  type FighterBrief,
  type Problem,
} from './fighter2-prompts';
import { mixesOf, type Fighter2World } from './fighter2-world';
import { started } from './shooter2-paint';

type Kit = PaintKit<Fighter2World>;

const PREFIX = 'fighter2-';
const CARD = { width: 1792, height: 768 } as const;
const CARD_DRAWN = { width: 840, height: 360 } as const;
const COVER = { width: 1792, height: 1024 } as const;
/** Paintings in a game when most are right at the first try, and a few more
 * for the ones that are not: what an estimate counts. */
export const FIGHTER2_PAINTINGS = 63;
/** The boards among them, first and second tries, each of which a text model
 * looks at. Both counts are the first real game's (2026-12-26). */
export const FIGHTER2_CHECKS = 50;

const CALLED: Record<Fighter2Slot, string> = {
  player: 'Your fighter',
  opponent1: 'The first rival',
  opponent2: 'The second rival',
  opponent3: 'The third rival',
  boss: 'The champion',
};

interface ModelSheet {
  painting: Buffer;
  /** The head and shoulders, on nothing (PNG). */
  face: Buffer;
}

const paintSheet = async (kit: Kit, slot: Fighter2Slot, brief: FighterBrief, photo?: Buffer) =>
  needed(
    kit,
    {
      role: `${PREFIX}${slot}-sheet`,
      label: CALLED[slot],
      prompt: sheetPrompt(brief, !!photo),
      ...MODEL_SHEET_SIZE,
      ...(photo ? { image: photo } : {}),
    },
    async (painting): Promise<ModelSheet> => ({ painting, face: await faceFrom(painting) }),
  );

// ------------------------------------------------------------------- boards

/** The mannequins above, what was painted over them below: what a text model
 * is shown (JPEG). */
async function sideBySide(over: Buffer, painting: Buffer): Promise<Buffer> {
  const size = { width: 1280, height: 800 };
  const [above, below] = await Promise.all(
    [over, painting].map((picture) =>
      sharp(picture)
        .resize({ ...size, fit: 'fill' })
        .png()
        .toBuffer(),
    ),
  );
  return sharp({
    create: { width: size.width, height: size.height * 2, channels: 3, background: '#000' },
  })
    .composite([
      { input: above!, left: 0, top: 0 },
      { input: below!, left: 0, top: size.height },
    ])
    .jpeg({ quality: 82 })
    .toBuffer();
}

/** By how much one try's frame must beat the other's to be lent. */
const PLAINLY = 0.1;

interface BoardCut {
  frames: PaintedFrame[];
  /** The board and its painting, for a text model to look at. */
  shown: Buffer | null;
}
interface BoardTry {
  frames: PaintedFrame[];
  /** By figure: what is wrong with it, or null. */
  faults: (string | null)[];
}

/** What the text model finds wrong, by figure; null when it cannot be asked,
 * or its answer makes no sense, which counts as nothing found. */
async function lookedAt(
  kit: Kit,
  board: FighterBoard,
  shown: Buffer,
): Promise<(string | null)[] | null> {
  const found: (string | null)[] = board.frames.map(() => null);
  const answer = (await kit.look?.({
    ...checkPrompt(board),
    jsonSchema: CHECK_SCHEMA,
    image: shown,
  })) as { wrong?: unknown } | null | undefined;
  if (!Array.isArray(answer?.wrong)) return null;
  for (const entry of answer.wrong as { figure?: unknown; problem?: unknown; words?: unknown }[]) {
    const n = Number(entry?.figure) - 1;
    const problem = PROBLEMS[entry?.problem as Problem];
    if (!problem || !(n in found)) continue;
    // Meant to be seen from behind: a turning kick.
    if (entry.problem === 'seen_from_behind' && /back turned|turn/.test(board.frames[n]!.words))
      continue;
    const words = typeof entry.words === 'string' ? entry.words.slice(0, 160).trim() : '';
    found[n] = words ? `${problem} (${words})` : problem;
  }
  return found;
}

interface PaintedBoard {
  board: FighterBoard;
  over: Buffer;
  frames: PaintedFrame[];
}
/** A board as its first try left it, faults and all. */
type FirstLook = PaintedBoard & BoardTry;

/** A board, and before that its first try. */
function paintBoard(...about: BoardAsk): {
  first: Promise<FirstLook>;
  best: Promise<PaintedBoard>;
} {
  let show!: (look: FirstLook) => void;
  const shown = new Promise<FirstLook>((resolve) => (show = resolve));
  const best = started(paintTries(show, ...about));
  // Fails with the board, unless there was something to show before that.
  return { first: started(Promise.race([shown, best.then(() => shown)])), best };
}

type BoardAsk = [
  kit: Kit,
  slot: Fighter2Slot,
  board: FighterBoard,
  brief: FighterBrief,
  sheet: ModelSheet,
  photo?: Buffer,
];

async function paintTries(
  show: (look: FirstLook) => void,
  ...[kit, slot, board, brief, sheet, photo]: BoardAsk
): Promise<PaintedBoard> {
  const label = `${CALLED[slot]}: ${board.name.replace(/\d$/, '')}`;
  const over = await kept(kit, `board ${JSON.stringify(board)}`, [], () => boardPicture(board));
  const attempt = async (which: string, wrong: readonly string[]): Promise<BoardTry | null> => {
    const ask = {
      role: `${PREFIX}${slot}-${board.name}${which}`,
      label,
      prompt: boardPrompt(board, brief, !!photo, wrong),
      ...BOARD_SIZE,
      image: over,
      references: photo ? [sheet.painting, photo] : [sheet.painting],
    };
    let painting: Buffer | undefined;
    // Kept as it was cut: looking at it takes a cloud job another pass.
    const cut = await painted(kit, ask, 1, async (made): Promise<BoardCut> => {
      painting = made;
      const frames = await cutBoard(made, board, over);
      return { frames, shown: kit.look ? await sideBySide(over, made) : null };
    });
    if (!cut) return null;
    const { frames, shown } = cut;
    const seen =
      shown &&
      (await kept(kit, `looked at ${ask.role}`, [shown], () => lookedAt(kit, board, shown)));
    const faults = frames.map(({ fault }, n) => seen?.[n] ?? fault);
    if (painting && faults.some(Boolean))
      kit.refused?.(
        ask,
        painting,
        faults
          .map((fault, n) => (fault ? `${placeOf(board, n)}: ${fault}` : ''))
          .filter(Boolean)
          .join('\n'),
      );
    return { frames, faults };
  };
  const wrongIn = (made: BoardTry | null) =>
    (made?.faults ?? []).flatMap((fault, n) => (fault ? [`${placeOf(board, n)}: ${fault}.`] : []));
  const tries: BoardTry[] = [];
  const add = (made: BoardTry | null) => {
    if (!made) return;
    if (!tries.length) show({ board, over, ...made });
    tries.push(made);
  };
  const first = await attempt('', []);
  add(first);
  if (!first || wrongIn(first).length) add(await attempt('-again', wrongIn(first)));
  if (!tries.length) add(await attempt('-last', []));
  if (!tries.length) throw new UnusablePaintingError(`${label} could not be painted`);
  return { board, over, frames: best(tries) };
}

/** The frames of the better try. One board's frames belong together (an apron
 * hangs the same way in all of them), so the other try lends a frame only where
 * its own is plainly better: a fault costs more than a loosely covered mannequin. */
export function best(tries: readonly BoardTry[]): PaintedFrame[] {
  const worth = ({ frames, faults }: BoardTry, n: number) =>
    frames[n]!.overlap - (faults[n] ? 0.4 : 0);
  const whole = (one: BoardTry) => one.frames.reduce((sum, _, n) => sum + worth(one, n), 0);
  const [main, ...others] = [...tries].sort((a, b) => whole(b) - whole(a));
  return main!.frames.map((frame, n) => {
    const other = others.sort((a, b) => worth(b, n) - worth(a, n))[0];
    return other && worth(other, n) > worth(main!, n) + PLAINLY ? other.frames[n]! : frame;
  });
}

// ------------------------------------------------------------- whole fighters

export interface PaintedFighterSheet extends FighterSheet {
  mix: MoveMix;
  voice: FighterVoice;
}

/** What the game reads a fighter by. */
const artOf = ({ frames, face, mix, voice }: Omit<PaintedFighterSheet, 'webp'>): Fighter2Art => ({
  frames,
  moves: movesOf(mix),
  face,
  voice,
  mix: { ...mix },
});

/** The sheet with its list in it, once it has every frame its moves need. */
function whole(
  { world }: Kit,
  slot: Fighter2Slot,
  mix: MoveMix,
  packed: FighterSheet,
): PaintedFighterSheet {
  const missing = missingFrames(movesOf(mix), packed.frames);
  if (missing.length) throw new Error(`${slot} has no frame ${missing.join(', ')}`);
  const { voice } = slot === 'player' ? world.player : world.rivals[slot];
  const webp = withSheetList(packed.webp, artOf({ ...packed, mix, voice }));
  return { ...packed, webp: Buffer.from(webp), mix, voice };
}

interface FighterWork {
  sheet: Promise<PaintedFighterSheet>;
  /** The fighter as the first try of each board left them; null when none is
   * painted again, and the sheet itself is as soon there. Made when asked for. */
  first(): Promise<PaintedFighterSheet | null>;
}

function paintFighter(
  kit: Kit,
  slot: Fighter2Slot,
  mix: MoveMix,
  sheet: Promise<ModelSheet>,
  photo: Promise<Buffer | undefined>,
): FighterWork {
  const brief = briefOf(kit.world, slot, slot === 'player' && !!kit.photo);
  const boards = started(
    settleAll([sheet, photo] as const).then(([model, face]) =>
      boardsFor(mix).map((board) => paintBoard(kit, slot, board, brief, model, face)),
    ),
  );
  const make = async () => {
    const made = await settleAll((await boards).map(({ best }) => best));
    const { face } = await sheet;
    const packed = await kept(
      kit,
      `${slot} sheet`,
      made.flatMap(({ frames }) => frames.map(({ picture }) => picture)),
      () => packFighter(made, face),
    );
    return whole(kit, slot, mix, packed);
  };
  return {
    sheet: started(make()),
    first: async () => {
      const looks = await settleAll((await boards).map(({ first }) => first));
      if (!looks.some(({ faults }) => faults.some(Boolean))) return null;
      const { face } = await sheet;
      return whole(kit, slot, mix, await packFighter(looks, face, insteadOf(mix, looks)));
    },
  };
}

/** Which frame is shown for each that has a fault: the nearest one of the same
 * move that has none. The moment a blow lands stays as it is, for one that does
 * not reach out looks worse than a wrong hand. */
export function insteadOf(
  mix: MoveMix,
  looks: readonly { frames: readonly { id: string }[]; faults: readonly (string | null)[] }[],
): Record<string, string> {
  const landing = new Set(
    Object.values(movesOf(mix).attacks).flatMap(({ active }) => active.map(([frame]) => frame)),
  );
  const move = (id: string) => id.replace(/\d+$/, '');
  const step = (id: string) => Number(/\d+$/.exec(id)?.[0] ?? 0);
  const all = looks.flatMap(({ frames, faults }) =>
    frames.map(({ id }, n) => ({ id, fault: faults[n] ?? null })),
  );
  return Object.fromEntries(
    all.flatMap(({ id, fault }) => {
      if (!fault || landing.has(id)) return [];
      const [near] = all
        .filter((other) => !other.fault && move(other.id) === move(id))
        .sort((a, b) => Math.abs(step(a.id) - step(id)) - Math.abs(step(b.id) - step(id)));
      return near ? [[id, near.id]] : [];
    }),
  );
}

const paintArena = (kit: Kit, place: Fighter2Place): Promise<ArenaPicture> =>
  orPlain(
    kit,
    {
      role: `${PREFIX}arena-${place}`,
      label: place === 'boss' ? 'The last arena' : `Arena ${place.slice(-1)}`,
      prompt: arenaPrompt(kit.world, place),
      ...ARENA_ASK,
    },
    arenaPicture,
    () => arenaStandIn(place),
  );

/** Everything a game is painted from, each as soon as it is ready. */
export interface Fighter2Paintings {
  fighters: Record<Fighter2Slot, Promise<PaintedFighterSheet>>;
  /** The player's fighter before their faulty boards are painted again. */
  playerFirst: FighterWork['first'];
  arenas: Record<Fighter2Place, Promise<ArenaPicture>>;
  cover(): Promise<Buffer | null>;
  card(role: StoryArtRole): Promise<Buffer | null>;
}

export function paintFighter2(kit: Kit): Fighter2Paintings {
  const { world } = kit;
  const mixes = mixesOf(world);
  const face = kit.photo;
  const photo = face
    ? started(kept(kit, 'photo', [face], () => prepareImageReference(face)))
    : null;
  const forSlots = <T>(make: (slot: Fighter2Slot) => Promise<T>) =>
    byName(FIGHTER2_SLOTS, (slot) => started(make(slot)));
  const photoOf = async (slot: Fighter2Slot) =>
    slot === 'player' && photo ? await photo : undefined;
  const sheets = forSlots(async (slot) => {
    const shown = await photoOf(slot);
    return paintSheet(kit, slot, briefOf(world, slot, !!shown), shown);
  });
  const scene = async <T>(
    role: string,
    label: string,
    prompt: string,
    size: { width: number; height: number },
    withBoss: boolean,
    cut: (painting: Buffer) => Promise<T>,
  ): Promise<T | null> => {
    const [hero, champion] = await settleAll([sheets.player, sheets.boss] as const);
    return painted(
      kit,
      {
        role: `${PREFIX}${role}`,
        label,
        prompt,
        ...size,
        image: hero.painting,
        ...(withBoss ? { references: [champion.painting] } : {}),
      },
      TRIES.other,
      cut,
    );
  };
  const fighters = byName(FIGHTER2_SLOTS, (slot) =>
    paintFighter(kit, slot, mixes[slot], sheets[slot], photoOf(slot)),
  );
  return {
    fighters: byName(FIGHTER2_SLOTS, (slot) => fighters[slot].sheet),
    playerFirst: fighters.player.first,
    arenas: byName(FIGHTER2_PLACES, (place) => started(paintArena(kit, place))),
    cover: () => scene('cover', 'The cover', coverPrompt(world), COVER, true, normalizeKeyArt),
    card: (role) =>
      scene(
        `card-${role}`,
        `The ${role} scene`,
        fightCardPrompt(world, role),
        CARD,
        world.scenes[role].includes('{boss}'),
        (card) =>
          sharp(card)
            .resize(CARD_DRAWN.width, CARD_DRAWN.height, { fit: 'cover' })
            .png()
            .toBuffer(),
      ),
  };
}

const byName = <K extends string, T>(names: readonly K[], make: (name: K) => T) =>
  Object.fromEntries(names.map((name) => [name, make(name)])) as Record<K, T>;

/** What the game reads its painted files by. */
export function fighter2Manifest(
  fighters: Readonly<Record<Fighter2Slot, PaintedFighterSheet>>,
  arenas: Readonly<Record<Fighter2Place, ArenaPicture>>,
): Fighter2ArtManifest {
  return {
    version: 1,
    fighters: byName(FIGHTER2_SLOTS, (slot) => artOf(fighters[slot])),
    arenas: byName(FIGHTER2_PLACES, (place) => {
      const { floorTop, feet } = arenas[place];
      return { ...ARENA_SIZE, floorTop, feet };
    }),
  };
}

/** The mock provider's answer to a fighter2 painting, by the call's role. */
export async function mockFighter2Painting(role: string, image?: Buffer): Promise<Buffer | null> {
  if (!role.startsWith(PREFIX)) return null;
  const name = role.slice(PREFIX.length).replace(/-(try\d+|again|last)$/, '');
  const arena = /^arena-(.+)$/.exec(name);
  if (arena) return arenaStandIn(arena[1] as Fighter2Place);
  if (name === 'cover') return sceneStandIn(COVER);
  if (name.startsWith('card-')) return sceneStandIn(CARD);
  const [slot, what] = name.split(/-(.+)/) as [Fighter2Slot, string];
  if (!(FIGHTER2_SLOTS as readonly string[]).includes(slot)) return null;
  return what === 'sheet' ? sheetStandIn(slot) : image ? boardStandIn(slot, image) : null;
}

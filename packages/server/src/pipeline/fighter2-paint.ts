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
// more, told what was wrong, and every frame is taken from the better try.
import sharp from 'sharp';
import { movesOf, type MoveMix } from '@sparkade/archetypes';
import {
  FIGHTER2_PLACES,
  FIGHTER2_SLOTS,
  type Fighter2Art,
  type Fighter2ArtManifest,
  type Fighter2Place,
  type Fighter2Slot,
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

interface BoardTry {
  frames: PaintedFrame[];
  /** By figure: what is wrong with it, or null. */
  faults: (string | null)[];
}

/** What the text model finds wrong, by figure. A board it cannot be asked
 * about, or an answer that makes no sense, counts as nothing found. */
async function lookedAt(
  kit: Kit,
  board: FighterBoard,
  over: Buffer,
  painting: Buffer,
): Promise<(string | null)[]> {
  const found: (string | null)[] = board.frames.map(() => null);
  if (!kit.look) return found;
  const answer = (await kit.look({
    ...checkPrompt(board),
    jsonSchema: CHECK_SCHEMA,
    image: await sideBySide(over, painting),
  })) as { wrong?: unknown } | null;
  if (!Array.isArray(answer?.wrong)) return found;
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

async function paintBoard(
  kit: Kit,
  slot: Fighter2Slot,
  board: FighterBoard,
  brief: FighterBrief,
  sheet: ModelSheet,
  photo?: Buffer,
): Promise<{ board: FighterBoard; over: Buffer; frames: PaintedFrame[] }> {
  const label = `${CALLED[slot]}: ${board.name.replace(/\d$/, '')}`;
  // Not kept: it is drawn again sooner than a cloud job could carry it along.
  const over = await boardPicture(board);
  const attempt = (which: string, wrong: readonly string[]) =>
    painted(
      kit,
      {
        role: `${PREFIX}${slot}-${board.name}${which}`,
        label,
        prompt: boardPrompt(board, brief, !!photo, wrong),
        ...BOARD_SIZE,
        image: over,
        references: photo ? [sheet.painting, photo] : [sheet.painting],
      },
      1,
      async (painting): Promise<BoardTry> => {
        const frames = await cutBoard(painting, board, over);
        const seen = await lookedAt(kit, board, over, painting);
        const faults = frames.map(({ fault }, n) => seen[n] ?? fault);
        if (faults.some(Boolean))
          kit.refused?.(
            { role: `${PREFIX}${slot}-${board.name}${which}`, label, prompt: '', ...BOARD_SIZE },
            painting,
            faults
              .map((fault, n) => (fault ? `${placeOf(board, n)}: ${fault}` : ''))
              .filter(Boolean)
              .join('\n'),
          );
        return { frames, faults };
      },
    );
  const wrongIn = (made: BoardTry | null) =>
    (made?.faults ?? []).flatMap((fault, n) => (fault ? [`${placeOf(board, n)}: ${fault}.`] : []));
  const tries: BoardTry[] = [];
  const first = await attempt('', []);
  if (first) tries.push(first);
  if (!first || wrongIn(first).length) {
    const second = await attempt('-again', wrongIn(first));
    if (second) tries.push(second);
  }
  if (!tries.length) {
    const last = await attempt('-last', []);
    if (last) tries.push(last);
  }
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
}

async function paintFighter(
  kit: Kit,
  slot: Fighter2Slot,
  mix: MoveMix,
  sheet: Promise<ModelSheet>,
  photo?: Buffer,
): Promise<PaintedFighterSheet> {
  const brief = briefOf(kit.world, slot);
  const model = await sheet;
  const boards = await settleAll(
    boardsFor(mix).map((board) => paintBoard(kit, slot, board, brief, model, photo)),
  );
  const packed = await kept(
    kit,
    `${slot} sheet`,
    boards.flatMap(({ frames }) => frames.map(({ picture }) => picture)),
    () => packFighter(boards, model.face),
  );
  const missing = missingFrames(movesOf(mix), packed.frames);
  if (missing.length) throw new Error(`${slot} has no frame ${missing.join(', ')}`);
  return { ...packed, mix };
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
  arenas: Record<Fighter2Place, Promise<ArenaPicture>>;
  cover(): Promise<Buffer | null>;
  card(role: StoryArtRole): Promise<Buffer | null>;
}

export function paintFighter2(kit: Kit): Fighter2Paintings {
  const { world } = kit;
  const mixes = mixesOf(world);
  const photo = kit.photo ? started(prepareImageReference(kit.photo)) : null;
  const forSlots = <T>(make: (slot: Fighter2Slot) => Promise<T>) =>
    byName(FIGHTER2_SLOTS, (slot) => started(make(slot)));
  const photoOf = async (slot: Fighter2Slot) =>
    slot === 'player' && photo ? await photo : undefined;
  const sheets = forSlots(async (slot) =>
    paintSheet(kit, slot, briefOf(world, slot), await photoOf(slot)),
  );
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
  return {
    fighters: forSlots(async (slot) =>
      paintFighter(kit, slot, mixes[slot], sheets[slot], await photoOf(slot)),
    ),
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
    fighters: byName(FIGHTER2_SLOTS, (slot): Fighter2Art => {
      const { frames, face, mix } = fighters[slot];
      return { frames, moves: movesOf(mix), face, mix: { ...mix } };
    }),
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

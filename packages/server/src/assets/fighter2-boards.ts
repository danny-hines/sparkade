// The boards a V2 fighter is painted on. Every frame of a fighter starts as a
// moment of a mannequin in motion (packages/generation/fighter-mannequins);
// the frames of the moves a fighter was dealt are laid out on a few boards, up
// to eight figures each, and the painter draws the fighter over every figure
// (pipeline/fighter2-paint.ts).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';
import { MOVE_SLOTS, type MannequinBody, type MoveMix } from '@sparkade/archetypes';
import { packagedFighterMannequins } from '@sparkade/generation';

export const BOARD_SIZE = { width: 2560, height: 1600 } as const;
const PER_BOARD = 8;
/** The least a figure stands above the lower edge of its cell. */
const UNDER = 80;

interface Mannequin {
  /** Where it is in its strip. */
  x: number;
  w: number;
  h: number;
  /** The fighter's place on the ground, from the figure's top left corner. */
  ground: [number, number];
  /** Turning over in the air: it stands on nothing. */
  tumbles?: boolean;
  /** What it shows, for the painter. */
  words: string;
}
interface Library {
  /** Board pixels for one of the clips' own. */
  pixels: number;
  bodies: Record<MannequinBody, Record<string, Record<string, Mannequin>>>;
}

let library: Library | null = null;
const mannequins = (): Library =>
  (library ??= JSON.parse(
    readFileSync(join(packagedFighterMannequins(), 'mannequins.json'), 'utf8'),
  ) as Library);
export const boardPixels = (): number => mannequins().pixels;

export type Rect = readonly [x: number, y: number, w: number, h: number];
export interface BoardFrame {
  id: string;
  words: string;
  tumbles: boolean;
  cell: Rect;
  /** Where the mannequin is on the board, and the ground it stands on. */
  box: Rect;
  ground: readonly [number, number];
  /** Its strip, and where it starts in it. */
  strip: string;
  from: number;
}
/** One mannequin alone, on nothing (PNG). */
export async function mannequinFigure(
  body: MannequinBody,
  strip: string,
  id: string,
): Promise<Buffer> {
  const { x, w, h } = mannequins().bodies[body][strip]![id]!;
  return sharp(join(packagedFighterMannequins(), body, `${strip}.webp`))
    .extract({ left: x, top: 0, width: w, height: h })
    .png()
    .toBuffer();
}

export interface FighterBoard {
  name: string;
  body: MannequinBody;
  cols: number;
  /** Someone on it is seen from behind or upside down. */
  turns: boolean;
  frames: BoardFrame[];
}

const TURNED = /back turned|upside down|head straight down/;

type Entry = { id: string; strip: string; frame: Mannequin };

/** Every frame of a fighter's moves, on as few boards as they fit. Moves stay
 * together, and the winner's pose never shares a board with one that turns
 * away: the painter then draws the winner from behind too. `needs`: only these
 * frames, for one who never does the rest (scripts/gym-art.mts). */
export function boardsFor(
  mix: MoveMix,
  needs: (id: string) => boolean = () => true,
): FighterBoard[] {
  const { body } = mix;
  const frames = mannequins().bodies[body];
  const of = (strip: string, wanted: (id: string) => boolean = () => true): Entry[] => {
    const found = frames[strip];
    if (!found) throw new Error(`No ${body} mannequin for ${strip}`);
    return Object.entries(found).flatMap(([id, frame]) =>
      wanted(id) && needs(id) ? [{ id, strip, frame }] : [],
    );
  };
  const strips = Object.fromEntries(MOVE_SLOTS.map((slot) => [slot, `${slot}.${mix[slot]}`]));
  const shared = (name: RegExp) => of('shared', (id) => name.test(id));
  const jump = of(strips['jump']!);
  // Reeling from a blow is a pose like any other; lying down is not.
  const falls = shared(/^fall/);
  const lies = falls.some(({ id }) => id === 'fall5');
  const flips = jump.some(({ frame }) => frame.tumbles);
  const groups = [
    [...of(strips['stance']!, (id) => !id.startsWith('walk')), ...shared(/^crouch/)],
    of(strips['kickHigh']!),
    of(strips['win']!),
    of(strips['punchHigh']!),
    of(strips['kickLow']!),
    ...(flips ? [] : [jump]),
    of(strips['punchLow']!),
    shared(/^airKick/),
    shared(/^airPunch/),
    ...(lies ? [] : [falls]),
  ];
  const turns = (list: readonly Entry[]) => list.some(({ frame }) => TURNED.test(frame.words));
  const wins = (list: readonly Entry[]) => list.some(({ id }) => id.startsWith('win'));
  const boards: Entry[][] = [];
  for (const group of groups.filter(({ length }) => length).sort((a, b) => b.length - a.length)) {
    const free = boards.find(
      (board) =>
        board.length + group.length <= PER_BOARD &&
        !(wins(board) && turns(group)) &&
        !(wins(group) && turns(board)),
    );
    if (free) free.push(...group);
    else boards.push([...group]);
  }
  return [
    laidOut(
      'walk',
      body,
      of(strips['stance']!, (id) => id.startsWith('walk')),
    ),
    ...boards.map((board, n) => laidOut(`moves${n + 1}`, body, board)),
    ...(flips ? [laidOut('flip', body, jump)] : []),
    ...(lies ? [laidOut('fall', body, falls)] : []),
  ];
}

function laidOut(name: string, body: MannequinBody, entries: readonly Entry[]): FighterBoard {
  const cols = entries.length > 6 ? 4 : 3;
  const cw = Math.floor(BOARD_SIZE.width / cols);
  const ch = BOARD_SIZE.height / 2;
  return {
    name,
    body,
    cols,
    turns: entries.some(({ frame }) => TURNED.test(frame.words)),
    frames: entries.map(({ id, strip, frame }, n) => {
      const { w, h, x, ground, tumbles, words } = frame;
      const cell: Rect = [(n % cols) * cw, Math.floor(n / cols) * ch, cw, ch];
      const left = Math.round(cell[0] + (cw - w) / 2);
      const top = Math.round(cell[1] + ch - Math.min(UNDER, (ch - h) / 2) - h);
      return {
        id,
        words,
        tumbles: !!tumbles,
        cell,
        box: [left, top, w, h],
        ground: [left + ground[0], top + ground[1]],
        strip,
        from: x,
      };
    }),
  };
}

/** The board as the painter gets it: the figures on flat green (PNG). */
export async function boardPicture({ body, frames }: FighterBoard): Promise<Buffer> {
  const figures = await Promise.all(
    frames.map(async ({ strip, from, box: [left, top, width, height] }) => ({
      input: await sharp(join(packagedFighterMannequins(), body, `${strip}.webp`))
        .extract({ left: from, top: 0, width, height })
        .png()
        .toBuffer(),
      left,
      top,
    })),
  );
  return sharp({ create: { ...BOARD_SIZE, channels: 3, background: '#00ff00' } })
    .composite(figures)
    .png()
    .toBuffer();
}

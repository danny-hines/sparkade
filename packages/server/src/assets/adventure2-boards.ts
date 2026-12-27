// The boards the figures of an adventure2 game are painted over: a mannequin
// filmed with a video model, one picture a move and way to face
// (packages/generation/adventure-mannequins). A mannequin calculated by code
// came before them, and its run never looked right (2026-12-26).
//
// The hero's mannequin holds a bare rod; the head of this game's weapon is
// drawn on it here, so that a painter knows where it is and how large.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';
import { adventureMannequins } from '@sparkade/generation';
import type { Adventure2Weapon } from '@sparkade/shared';

/** Where a figure faces: the viewer, the right, away. */
export const WAYS = ['down', 'right', 'up'] as const;
export type Way = (typeof WAYS)[number];
export type BoardName =
  | `${'hero' | 'foe' | 'guardian'}-sheet`
  | `hero-${'run' | 'act' | 'hook'}-${Way}`
  | `foe-${Way}`
  | `guardian-${'walk' | 'slam' | 'charge'}`;

type Point = readonly [x: number, y: number];
/** Everything in the board's pixels, from the frame's upper left corner. */
export interface BoardFrame {
  /** The point on the ground under the figure. */
  ground: Point;
  /** Pixels to a world unit, across and down. */
  per: Point;
  /** What the hero holds: its far end, and from there toward the hand and
   * toward a cutting edge, each as far as a weapon's head is large. */
  rod?: { tip: Point; along: Point; edge: Point };
  /** The hand that throws the hook. */
  hand?: Point;
}
export interface Board {
  columns: number;
  rows: number;
  cell: readonly [w: number, h: number];
  frames: readonly BoardFrame[];
}

let read: Readonly<Record<BoardName, Board>> | undefined;
export const boardOf = (name: BoardName): Board =>
  (read ??= JSON.parse(readFileSync(join(adventureMannequins(), 'boards.json'), 'utf8')) as Record<
    BoardName,
    Board
  >)[name];

export const boardSize = ({ columns, rows, cell }: Pick<Board, 'columns' | 'rows' | 'cell'>) => ({
  width: columns * cell[0],
  height: rows * cell[1],
});

/** A weapon's head on the end of the rod: how far toward the hand, and how far
 * toward the edge. A sword is its rod, and a staff ends in a ball. */
const HEADS: Readonly<Record<Exclude<Adventure2Weapon, 'sword' | 'staff'>, readonly Point[]>> = {
  axe: [
    [0, -0.2],
    [0, 0.3],
    [-0.25, 0.95],
    [0.1, 1.08],
    [0.55, 1.1],
    [1.05, 0.9],
    [0.72, 0.3],
    [0.72, -0.2],
  ],
  hammer: [
    [-0.12, -0.8],
    [-0.12, 0.8],
    [0.62, 0.8],
    [0.62, -0.8],
  ],
};
/** The heads of a whole board's weapons, as SVG. */
function weaponHeads(board: Board, weapon: Adventure2Weapon): string {
  if (weapon === 'sword') return '';
  const [w, h] = board.cell;
  const heads = board.frames.map(({ rod }, n) => {
    if (!rod) return '';
    const [left, top] = [(n % board.columns) * w, Math.floor(n / board.columns) * h];
    const at = ([u, v]: Point) =>
      [
        left + rod.tip[0] + rod.along[0] * u + rod.edge[0] * v,
        top + rod.tip[1] + rod.along[1] * u + rod.edge[1] * v,
      ].map((c) => c.toFixed(1));
    if (weapon !== 'staff') return `<path d="M${HEADS[weapon].map(at).join('L')}Z"/>`;
    const [x, y] = at([0.12, 0]);
    const size = Math.max(Math.hypot(...rod.along), Math.hypot(...rod.edge));
    return `<circle cx="${x}" cy="${y}" r="${(size * 0.4).toFixed(1)}"/>`;
  });
  return heads.some(Boolean)
    ? `<g fill="#ff7a00" stroke="#1c1c1c" stroke-width="5" stroke-linejoin="round">${heads.join('')}</g>`
    : '';
}

/** Up to eighteen boards of over four million pixels are drawn at about the same time,
 * and their paintings cut: one after another they fit a cloud function's
 * memory. Never called from inside itself. */
let last: Promise<unknown> = Promise.resolve();
export function inTurn<T>(work: () => Promise<T>): Promise<T> {
  const mine = last.then(work, work);
  last = mine.catch(() => undefined);
  return mine;
}

async function drawBoard(name: BoardName, weapon: Adventure2Weapon): Promise<Buffer> {
  const board = boardOf(name);
  const { width, height } = boardSize(board);
  const data = await sharp(join(adventureMannequins(), `${name}.webp`))
    .removeAlpha()
    .raw()
    .toBuffer();
  // What the compression did to the flat green.
  for (let i = 0; i < data.length; i += 3)
    if (data[i + 1]! - Math.max(data[i]!, data[i + 2]!) > 170) data.set([0, 255, 0], i);
  const heads = weaponHeads(board, weapon);
  return sharp(data, { raw: { width, height, channels: 3 } })
    .composite(
      heads
        ? [
            {
              input: Buffer.from(
                `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">${heads}</svg>`,
              ),
            },
          ]
        : [],
    )
    .removeAlpha()
    .png()
    .toBuffer();
}
const drawn = new Map<string, Promise<Buffer>>();
/** The board a figure is painted over (PNG), drawn once. `weapon`: what the
 * hero holds; nobody else holds one. */
export function boardTemplate(name: BoardName, weapon: Adventure2Weapon): Promise<Buffer> {
  const key = name.startsWith('hero') ? `${name}-${weapon}` : name;
  const made = drawn.get(key) ?? inTurn(() => drawBoard(name, weapon));
  drawn.set(key, made);
  return made;
}

type Colour = readonly [r: number, g: number, b: number];
interface Clothes {
  body: Colour;
  head: Colour;
  face: Colour;
}
const PLAIN: Readonly<Record<'hero' | 'foe' | 'guardian', Clothes>> = {
  hero: { body: [226, 138, 60], head: [84, 62, 48], face: [255, 226, 194] },
  foe: { body: [200, 80, 74], head: [143, 54, 50], face: [232, 138, 125] },
  guardian: { body: [133, 98, 168], head: [75, 52, 101], face: [255, 216, 77] },
};
const HAFT: Colour = [122, 78, 44];
const BLADE: Colour = [190, 200, 214];

/** A board's mannequins in plain clothes (PNG): a figure nobody could paint,
 * and what a mock painter answers with. */
export const dressed = (name: BoardName, template: Buffer): Promise<Buffer> =>
  inTurn(() => dress(name, template));
async function dress(name: BoardName, template: Buffer): Promise<Buffer> {
  const { body, head, face } = PLAIN[name.split('-')[0] as keyof typeof PLAIN];
  const { data, info } = await sharp(template)
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  for (let i = 0; i < data.length; i += 3) {
    const [r, g, b] = [data[i]!, data[i + 1]!, data[i + 2]!];
    if (g - Math.max(r, b) > 60) continue;
    const [colour, light] =
      Math.min(r, b) - g > 50
        ? [head, Math.max(r, b) / 255]
        : Math.min(g, b) - r > 50
          ? [face, b / 255]
          : r - b > 70
            ? [g > r * 0.62 ? HAFT : BLADE, r / 255]
            : [body, Math.max(r, g, b) / 190];
    for (const c of [0, 1, 2] as const) data[i + c] = Math.min(255, colour[c] * light);
  }
  return sharp(data, { raw: { width: info.width, height: info.height, channels: 3 } })
    .png()
    .toBuffer();
}

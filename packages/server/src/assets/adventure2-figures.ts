// The figures of an adventure2 game: the paintings over their boards
// (adventure2-boards.ts), checked frame by frame and cut into the game's own
// sheets.
//
// A painted frame must keep its pose, because the game counts on where the
// weapon is and on every step being another one: each is held against its
// mannequin, and one that fell apart, moved, lost the weapon or repeats a step
// is not used when another try has it right.
import sharp from 'sharp';
import type { Adventure2Figure, Adventure2Sheet, Adventure2Weapon } from '@sparkade/shared';
import {
  WAYS,
  boardOf,
  boardSize,
  boardTemplate,
  dressed,
  inTurn,
  type Board,
  type BoardFrame,
  type BoardName,
} from './adventure2-boards';
import { bustOf } from './sheet-avatar';
import {
  UnusablePaintingError,
  asWebp,
  cutFromGreen,
  shapesOf,
  type Raster,
} from './shooter2-raster';

/** How the game keeps a figure: its boards one after another, and a frame's
 * size and the point under the figure in it, in world units. */
interface FigureSheet extends Adventure2Sheet {
  boards: readonly BoardName[];
}
const FOE: FigureSheet = {
  boards: WAYS.map((way) => `foe-${way}` as const),
  columns: 6,
  rows: 6,
  cell: [60, 56],
  foot: [28, 43],
};
export const FIGURE_SHEETS: Readonly<Record<Adventure2Figure, FigureSheet>> = {
  heroWalk: {
    boards: WAYS.map((way) => `hero-run-${way}` as const),
    columns: 8,
    rows: 3,
    cell: [56, 55],
    foot: [28, 44],
  },
  heroAct: {
    boards: WAYS.map((way) => `hero-act-${way}` as const),
    columns: 4,
    rows: 6,
    cell: [76, 64],
    foot: [38, 52],
  },
  heroHook: {
    boards: WAYS.map((way) => `hero-hook-${way}` as const),
    columns: 4,
    rows: 6,
    cell: [72, 66],
    foot: [36, 50],
  },
  foe1: FOE,
  foe2: FOE,
  guardian: {
    boards: ['guardian-walk', 'guardian-slam'],
    columns: 4,
    rows: 4,
    cell: [100, 94],
    foot: [50, 73],
  },
  charge: {
    boards: ['guardian-charge'],
    columns: 4,
    rows: 3,
    cell: [80, 72],
    foot: [40, 58],
  },
};

// ---------------------------------------------------------------- the check

/** The check looks at every frame this many pixels wide. */
const LOOK = 120;
/** How much of a mannequin the paint must cover, and how much of the paint may
 * lie away from it: hair, a coat and wings do. Of the sixteen boards painted
 * for the first game (2026-12-27) every frame covers 0.83 and more, and 0.13 of
 * the paint at most lies astray. */
const COVERED = 0.68;
const ASTRAY = 0.45;
/** How much of the mannequin's magenta and cyan head may be left. */
const BARE = 0.5;
/** How much of the weapon must have paint within `BESIDE` pixels of it. The
 * three frames there that lost it have 0.52 and less, the others 0.63 and more. */
const HELD = 0.56;
const BESIDE = 4;
/** How well the legs of a step must move as the mannequin's do, from -1 to 1.
 * All but one of the good steps there reach 0.16; of those same steps in
 * another order, or only two of them taken in turn, two and more fall below. */
const STEP = 0.1;
const AROUND = Array.from({ length: (2 * BESIDE + 1) ** 2 }, (_, i) => [
  (i % (2 * BESIDE + 1)) - BESIDE,
  Math.floor(i / (2 * BESIDE + 1)) - BESIDE,
]).filter(([x, y]) => x! * x! + y! * y! <= BESIDE * BESIDE) as [x: number, y: number][];
/** The frames of a board that are one cycle of steps, and what of a figure its
 * legs are, round the point under it: to each side, up and down, in units. */
const STEPS = 8;
const LEGS: readonly (readonly [board: RegExp, side: number, up: number, down: number])[] = [
  [/^hero-run/, 16, 18, 9],
  [/^foe-(?!sheet)/, 18, 13, 9],
  [/^guardian-walk/, 20, 12, 17],
];

export interface FrameKept {
  /** The part of the mannequin that is painted over. */
  covered: number;
  /** The part of the paint that is well outside the mannequin. */
  astray: number;
  /** The part of the head that is still the template's magenta and cyan. */
  bare: number;
  /** The part of the weapon that is painted; 1 when there is none. */
  held: number;
  /** How well its legs are where this step has them; 1 where none is taken. */
  step: number;
}

interface Small {
  data: Buffer;
  w: number;
  cellH: number;
  /** Its pixels to one of the board's. */
  k: number;
}
async function small(picture: Buffer, { columns, rows, cell }: Board): Promise<Small> {
  const k = LOOK / cell[0];
  const [w, h] = [LOOK * columns, Math.round(cell[1] * k) * rows];
  const data = await sharp(picture).resize(w, h, { fit: 'fill' }).removeAlpha().raw().toBuffer();
  return { data, w, cellH: h / rows, k };
}
const isGreen = (r: number, g: number, b: number) => g > 120 && g - Math.max(r, b) > 60;
const filled = ({ data }: Small, i: number) =>
  !isGreen(data[i * 3]!, data[i * 3 + 1]!, data[i * 3 + 2]!);
/** The yellow and orange of a template's weapon, in any light. */
const isWeapon = (r: number, g: number, b: number) => r > 110 && b < r * 0.3 && g > r * 0.3;
/** The magenta and cyan of its head. */
const isHead = (r: number, g: number, b: number) =>
  (r > 190 && b > 190 && g < 70) || (r < 40 && g > 180 && b > 200);

/** How well each step of a painted cycle is the mannequin's. A painter likes to
 * draw one step eight times. So what MOVES in the painting is held against what
 * moves in the template: clothes, which only make a figure wider, drop out. */
function stepsKept(name: BoardName, mine: Small, plan: Small, board: Board): number[] {
  const legs = LEGS.find(([boards]) => boards.test(name));
  if (!legs) return [];
  const [, side, up, down] = legs;
  const moving = ({ data, w, cellH, k }: Small) => {
    const shapes = board.frames.slice(0, STEPS).map(({ ground, per }, n) => {
      const [left, top] = [(n % board.columns) * LOOK, Math.floor(n / board.columns) * cellH];
      const shape: number[] = [];
      for (let v = -up; v < down; v += 0.5)
        for (let u = -side; u < side; u += 0.5) {
          const x = Math.round((ground[0] + u * per[0]) * k);
          const y = Math.round((ground[1] + v * per[1]) * k);
          const i = ((top + y) * w + left + x) * 3;
          const inside = x >= 0 && x < LOOK && y >= 0 && y < cellH;
          shape.push(inside && !isGreen(data[i]!, data[i + 1]!, data[i + 2]!) ? 1 : 0);
        }
      return shape;
    });
    const mean = shapes[0]!.map((_, i) => shapes.reduce((sum, s) => sum + s[i]!, 0) / STEPS);
    return shapes.map((shape) => shape.map((v, i) => v - mean[i]!));
  };
  const poses = moving(plan);
  return moving(mine).map((step, n) => {
    let [both, one, two] = [0, 0, 0];
    for (const [i, v] of step.entries()) {
      const pose = poses[n]![i]!;
      both += v * pose;
      one += v * v;
      two += pose * pose;
    }
    return one && two ? both / Math.sqrt(one * two) : 0;
  });
}

/** How well each frame of a painting keeps to its mannequin. */
export async function framesKept(
  name: BoardName,
  painting: Buffer,
  template: Buffer,
  board: Board = boardOf(name),
): Promise<FrameKept[]> {
  const [mine, plan] = await Promise.all([small(painting, board), small(template, board)]);
  const { w, cellH } = plan;
  const steps = stepsKept(name, mine, plan, board);
  const near = Math.round(LOOK * 0.06);
  return board.frames.map((_, n) => {
    const [left, top] = [(n % board.columns) * LOOK, Math.floor(n / board.columns) * cellH];
    const count = {
      plan: 0,
      covered: 0,
      paint: 0,
      astray: 0,
      weapon: 0,
      held: 0,
      head: 0,
      bare: 0,
    };
    for (let y = top; y < top + cellH; y++)
      for (let x = left; x < left + LOOK; x++) {
        const i = y * w + x;
        const painted = filled(mine, i);
        if (filled(plan, i)) {
          count.plan++;
          if (painted) count.covered++;
          const [r, g, b] = [plan.data[i * 3]!, plan.data[i * 3 + 1]!, plan.data[i * 3 + 2]!];
          if (isHead(r, g, b)) {
            count.head++;
            if (isHead(mine.data[i * 3]!, mine.data[i * 3 + 1]!, mine.data[i * 3 + 2]!))
              count.bare++;
          }
          if (isWeapon(r, g, b)) {
            count.weapon++;
            const beside = AROUND.some(([u, v]) => {
              const [X, Y] = [x + u, y + v];
              const inside = X >= left && X < left + LOOK && Y >= top && Y < top + cellH;
              return inside && filled(mine, Y * w + X);
            });
            if (beside) count.held++;
          }
        }
        if (!painted) continue;
        count.paint++;
        let close = false;
        for (let v = -near; v <= near && !close; v += 2)
          for (let u = -near; u <= near && !close; u += 2) {
            const [X, Y] = [x + u, y + v];
            if (X < left || X >= left + LOOK || Y < top || Y >= top + cellH) continue;
            close = filled(plan, Y * w + X);
          }
        if (!close) count.astray++;
      }
    return {
      covered: count.covered / Math.max(1, count.plan),
      astray: count.astray / Math.max(1, count.paint),
      bare: count.head < 12 ? 0 : count.bare / count.head,
      held: count.weapon < 12 ? 1 : count.held / count.weapon,
      step: steps[n] ?? 1,
    };
  });
}

/** What makes a frame unfit for the game, or null. */
export function frameProblem({ covered, astray, bare }: FrameKept): string | null {
  if (covered < COVERED) return 'does not keep its pose';
  if (astray > ASTRAY) return 'is not where its pose is';
  return bare > BARE ? 'still shows the mannequin' : null;
}
const frameFault = (frame: FrameKept): string | null =>
  frameProblem(frame) ??
  (frame.held < HELD ? 'lost the weapon' : frame.step < STEP ? 'takes another step' : null);
/** What a board is worth painting again for, or null. One step that is not
 * quite the mannequin's shows in no run. */
export function boardFault(frames: readonly FrameKept[]): string | null {
  const faults = frames.map(frameFault);
  const n = faults.findIndex((fault) => fault && fault !== 'takes another step');
  if (n >= 0) return `frame ${n + 1} ${faults[n]}`;
  return faults.filter(Boolean).length > 1 ? 'the steps are not right' : null;
}
/** Of two paintings of one frame, whether the first is the better. */
export function frameIsBetter(a: FrameKept, b: FrameKept): boolean {
  const rank = (frame: FrameKept) => (frameProblem(frame) ? 0 : frameFault(frame) ? 1 : 2);
  const worth = ({ covered, astray, held, step }: FrameKept) => covered - astray + held + step;
  return rank(a) === rank(b) ? worth(a) > worth(b) : rank(a) > rank(b);
}

/** One frame of the game's, and the painting it is taken from. */
export interface TakenFrame {
  painting: Buffer;
  frame: number;
}
/** The frames to show of a board that was painted once or more, each from the
 * try that has it best. One that none has is shown as its neighbour; null when
 * so many are missing that the move is lost. */
export function bestFrames(
  tries: readonly { painting: Buffer; frames: readonly FrameKept[] }[],
): TakenFrame[] | null {
  if (!tries.length) return null;
  const best = tries[0]!.frames.map((_, n) =>
    tries.reduce((a, b) => (frameIsBetter(b.frames[n]!, a.frames[n]!) ? b : a)),
  );
  const good = best.flatMap(({ frames }, n) => (frameProblem(frames[n]!) ? [] : [n]));
  if (good.length < best.length * 0.75) return null;
  return best.map((_, n) => {
    const frame = good.reduce((a, b) => (Math.abs(b - n) < Math.abs(a - n) ? b : a));
    return { painting: best[frame]!.painting, frame };
  });
}

// ------------------------------------------------------------------ cutting

/** Pixels to a world unit in the stored sheets: twice what the game draws. */
const STORED = 4;

export interface CutFigure {
  webp: Buffer;
  sheet: Adventure2Sheet;
}

/** What the game reads a figure's sheet by. */
export function sheetOf(figure: Adventure2Figure): Adventure2Sheet {
  const { boards, columns, rows, cell, foot } = FIGURE_SHEETS[figure];
  const round = (v: number) => Math.round(v * 10) / 10;
  const hands = boards.flatMap((name) =>
    boardOf(name).frames.flatMap(({ hand, ground, per }) =>
      hand
        ? [
            [
              round((hand[0] - ground[0]) / per[0]),
              round((hand[1] - ground[1]) / per[1]),
              name.endsWith('up') ? -1 : 1,
            ] as const,
          ]
        : [],
    ),
  );
  return { columns, rows, cell, foot, ...(hands.length ? { hands } : {}) };
}

/** A hat or a boot that reaches into the next frame shows there as a sliver at
 * its edge: a frame keeps its own figure, and of the rest only what lies free
 * of the edges. */
export function clearEdges({ data, w, h }: Raster, columns: number, rows: number): void {
  const [cw, ch] = [w / columns, h / rows];
  const mark = new Int32Array(w * h);
  for (let n = 0; n < columns * rows; n++) {
    const [left, top] = [(n % columns) * cw, Math.floor(n / columns) * ch];
    const shows = (x: number, y: number) =>
      x >= left && x < left + cw && y >= top && y < top + ch && data[(y * w + x) * 4 + 3]! > 24;
    const pieces: { list: number[]; edge: boolean }[] = [];
    for (let y = top; y < top + ch; y++)
      for (let x = left; x < left + cw; x++) {
        if (mark[y * w + x] || !shows(x, y)) continue;
        const piece = { list: [y * w + x], edge: false };
        mark[y * w + x] = 1;
        for (let k = 0; k < piece.list.length; k++) {
          const p = piece.list[k]!;
          const [px, py] = [p % w, Math.floor(p / w)];
          if (px < left + 2 || px >= left + cw - 2 || py < top + 2 || py >= top + ch - 2)
            piece.edge = true;
          for (const [u, v] of [
            [px - 1, py],
            [px + 1, py],
            [px, py - 1],
            [px, py + 1],
          ] as const) {
            if (!shows(u, v) || mark[v * w + u]) continue;
            mark[v * w + u] = 1;
            piece.list.push(v * w + u);
          }
        }
        pieces.push(piece);
      }
    const own = pieces.reduce((a, b) => (b.list.length > a.list.length ? b : a), pieces[0]!);
    for (const piece of pieces)
      if (piece !== own && piece.edge) for (const p of piece.list) data.fill(0, p * 4, p * 4 + 4);
    // Nothing touches the frame's very edge, so that no neighbour bleeds in as
    // it is drawn smaller.
    for (let x = left; x < left + cw; x++)
      for (const y of [top, top + ch - 1]) data.fill(0, (y * w + x) * 4, (y * w + x) * 4 + 4);
    for (let y = top; y < top + ch; y++)
      for (const x of [left, left + cw - 1]) data.fill(0, (y * w + x) * 4, (y * w + x) * 4 + 4);
  }
}

/** The screen lights up whatever it shines through. A patch of green at least
 * this large (pixels of a board) that is darker than this on the whole (its green
 * and half of its red or blue) is the colour of the thing itself: a dark green
 * cap comes to 209 at most, the shaded side of a net to 224 at least. */
const OWN_GREEN = { patch: 64, light: 215 };

/** A net, a veil or a glassy wing is painted with the green behind it showing
 * through: as far in as that green reaches from the outside, or from a pocket of
 * bright green that threads close off, it becomes the see-through thing it
 * stands for. Nobody wears pure bright green (the world's brief says so), and
 * dark and yellowish greens are left as they are, and so is a green cap or coat
 * that was reached through a thin outline (`OWN_GREEN`). */
function seeThrough({ data, w, h }: Raster): void {
  const tinted = (p: number) => {
    const [r, g, b] = [data[p * 4]!, data[p * 4 + 1]!, data[p * 4 + 2]!];
    return data[p * 4 + 3]! > 0 && g > 120 && g > Math.max(r, b) * 1.22;
  };
  const near = (p: number) => [
    ...(p % w > 0 ? [p - 1] : []),
    ...(p % w < w - 1 ? [p + 1] : []),
    ...(p >= w ? [p - w] : []),
    ...(p < w * (h - 1) ? [p + w] : []),
  ];
  const seen = new Uint8Array(w * h);
  const list: number[] = [];
  const visit = (p: number) => {
    if (seen[p] || !tinted(p)) return;
    seen[p] = 1;
    list.push(p);
  };
  const bright = (p: number) => {
    const [r, g, b] = [data[p * 4]!, data[p * 4 + 1]!, data[p * 4 + 2]!];
    return g > 150 && g > Math.max(r, b) * 1.7;
  };
  for (let p = 0; p < w * h; p++) {
    if (data[p * 4 + 3]! < 40) near(p).forEach(visit);
    else if (bright(p)) visit(p);
  }
  for (let k = 0; k < list.length; k++) near(list[k]!).forEach(visit);
  // Whatever touches nothing is an edge, and joins no patch to another.
  const inside = (p: number) =>
    seen[p] === 1 && near(p).every((other) => data[other * 4 + 3]! >= 40);
  for (const start of list) {
    if (!inside(start)) continue;
    const patch = [start];
    seen[start] = 2;
    let light = 0;
    for (let k = 0; k < patch.length; k++) {
      const at = patch[k]! * 4;
      light += data[at + 1]! + Math.max(data[at]!, data[at + 2]!) / 2;
      for (const p of near(patch[k]!)) {
        if (!inside(p)) continue;
        seen[p] = 2;
        patch.push(p);
      }
    }
    if (patch.length >= OWN_GREEN.patch && light < patch.length * OWN_GREEN.light)
      for (const p of patch) seen[p] = 0;
  }
  for (const p of list) {
    if (!seen[p]) continue;
    const at = p * 4;
    const [r, g, b] = [data[at]!, data[at + 1]!, data[at + 2]!];
    const green = Math.min(0.9, (g - Math.max(r, b) * 0.85) / 255);
    data[at] = Math.min(255, r / (1 - green));
    data[at + 1] = Math.min(255, (g - 255 * green) / (1 - green));
    data[at + 2] = Math.min(255, b / (1 - green));
    data[at + 3] = Math.round(data[at + 3]! * (1 - green));
  }
}

/** A painting of a board, cut out, at the board's own size. */
async function cutBoard(painting: Buffer, board: Board): Promise<Raster> {
  const { width, height } = boardSize(board);
  const cut = await cutFromGreen(
    await sharp(painting).resize(width, height, { fit: 'fill' }).png().toBuffer(),
  );
  seeThrough(cut);
  clearEdges(cut, board.columns, board.rows);
  return cut;
}

/** A frame of the game's sheet out of a board's: the same size in the world
 * wherever it was painted, with the point under the figure where it belongs. */
async function placed(
  { data, w, h }: Raster,
  { columns, cell: [cw, ch] }: Board,
  { ground, per }: BoardFrame,
  n: number,
  { cell, foot }: Pick<Adventure2Sheet, 'cell' | 'foot'>,
): Promise<Buffer> {
  const [width, height] = [Math.round(cell[0] * per[0]), Math.round(cell[1] * per[1])];
  const left = Math.round(ground[0] - foot[0] * per[0]);
  const top = Math.round(ground[1] - foot[1] * per[1]);
  // As much nothing around it as the frame reaches past the board's.
  const spare = Math.max(0, -left, -top, left + width - cw, top + height - ch);
  const own = await sharp(data, { raw: { width: w, height: h, channels: 4 } })
    .extract({ left: (n % columns) * cw, top: Math.floor(n / columns) * ch, width: cw, height: ch })
    .extend({ top: spare, bottom: spare, left: spare, right: spare, background: '#0000' })
    .raw()
    .toBuffer();
  const size = { width: cw + 2 * spare, height: ch + 2 * spare, channels: 4 as const };
  return sharp(own, { raw: size })
    .extract({ left: left + spare, top: top + spare, width, height })
    .resize(cell[0] * STORED, cell[1] * STORED, { fit: 'fill', kernel: 'lanczos3' })
    .raw()
    .toBuffer();
}

/** The rows of a figure's sheet that one of its boards fills (WebP, exact). */
export const cutRows = (
  figure: Adventure2Figure,
  name: BoardName,
  frames: readonly TakenFrame[],
): Promise<Buffer> => inTurn(() => cutRowsNow(figure, name, frames));
async function cutRowsNow(
  figure: Adventure2Figure,
  name: BoardName,
  frames: readonly TakenFrame[],
): Promise<Buffer> {
  const board = boardOf(name);
  const sheet = sheetOf(figure);
  const [w, h] = [sheet.cell[0] * STORED, sheet.cell[1] * STORED];
  const cut = new Map<Buffer, Raster>();
  for (const { painting } of frames)
    if (!cut.has(painting)) cut.set(painting, await cutBoard(painting, board));
  const parts = await Promise.all(
    frames.map(({ painting, frame }) =>
      placed(cut.get(painting)!, board, board.frames[frame]!, frame, sheet),
    ),
  );
  return sharp({
    create: {
      width: w * sheet.columns,
      height: (h * frames.length) / sheet.columns,
      channels: 4,
      background: '#0000',
    },
  })
    .composite(
      parts.map((input, n) => ({
        input,
        raw: { width: w, height: h, channels: 4 as const },
        left: (n % sheet.columns) * w,
        top: Math.floor(n / sheet.columns) * h,
      })),
    )
    .webp({ lossless: true, effort: 1 })
    .toBuffer();
}

/** The rows of all its boards as the figure's sheet. */
export const joinRows = (figure: Adventure2Figure, parts: readonly Buffer[]): Promise<CutFigure> =>
  inTurn(() => joinRowsNow(figure, parts));
async function joinRowsNow(figure: Adventure2Figure, parts: readonly Buffer[]): Promise<CutFigure> {
  const sheet = sheetOf(figure);
  const [w, h] = [sheet.cell[0] * STORED * sheet.columns, sheet.cell[1] * STORED * sheet.rows];
  const data = await sharp({ create: { width: w, height: h, channels: 4, background: '#0000' } })
    .composite(parts.map((input, n) => ({ input, left: 0, top: (n * h) / parts.length })))
    .raw()
    .toBuffer();
  const raster = { data, w, h };
  clearEdges(raster, sheet.columns, sheet.rows);
  return { webp: await asWebp(raster), sheet };
}

/** A figure nobody painted: its mannequins in plain clothes. */
export async function figureStandIn(
  figure: Adventure2Figure,
  weapon: Adventure2Weapon,
): Promise<CutFigure> {
  const parts = FIGURE_SHEETS[figure].boards.map(async (name) => {
    const painting = await dressed(name, await boardTemplate(name, weapon));
    return cutRows(
      figure,
      name,
      boardOf(name).frames.map((_, frame) => ({ painting, frame })),
    );
  });
  return joinRows(figure, await Promise.all(parts));
}

/** The sheet that shows a figure from its sides: every one of them must be
 * right before anyone paints after it. */
export async function checkedSheet(
  name: `${'hero' | 'foe' | 'guardian'}-sheet`,
  painting: Buffer,
  weapon: Adventure2Weapon,
): Promise<Buffer> {
  const problem = boardFault(await framesKept(name, painting, await boardTemplate(name, weapon)));
  if (problem) throw new UnusablePaintingError(problem);
  return painting;
}

/** The first figure of such a sheet cut out alone, on nothing (PNG): what the
 * cover and the build screen show. */
export async function figureAlone(
  name: `${'hero' | 'foe' | 'guardian'}-sheet`,
  painting: Buffer,
): Promise<Buffer> {
  const board = boardOf(name);
  const { data, w, h } = await cutBoard(painting, board);
  const frame = await sharp(data, { raw: { width: w, height: h, channels: 4 } })
    .extract({ left: 0, top: 0, width: board.cell[0], height: board.cell[1] })
    .png()
    .toBuffer();
  return sharp(frame).trim({ threshold: 10 }).png().toBuffer();
}

/** The side of the hero's portrait, as a share of the hero's height: this hero's
 * head is a fourth of it, and a little further down the weapon comes into view. */
const HERO_BUST = 0.4;

/** The hero's head and shoulders on a plain ground (PNG, square), cut from the
 * first figure of their sheet, which faces the viewer. Nothing is made see-through
 * here (`seeThrough`): a veil may stay a little green, but so does a green cap,
 * and the player's own hat is the one that must look right. */
export async function heroBust(sheet: Buffer): Promise<Buffer> {
  const {
    columns,
    cell: [width, height],
  } = boardOf('hero-sheet');
  const about = await sharp(sheet).metadata();
  // By itself, as large as it was painted: a wide hat reaches no other figure.
  const front = await sharp(sheet)
    .extract({ left: 0, top: 0, width: Math.floor(about.width! / columns), height: about.height! })
    .png()
    .toBuffer();
  const raster = await cutFromGreen(
    await sharp(front).resize(width, height, { fit: 'fill' }).png().toBuffer(),
  );
  const [figure] = shapesOf(raster, 128, (width * height) / 100).sort(
    (a, b) => b.pixels.length - a.pixels.length,
  );
  if (!figure) throw new UnusablePaintingError('the hero is not on their sheet');
  const rows = figure.pixels.map((p) => Math.floor(p / width));
  const top = rows.reduce((a, b) => Math.min(a, b));
  const bottom = rows.reduce((a, b) => Math.max(a, b)) + 1;
  // The head is in the top tenth, and the weapon is held below that.
  const head = { left: width, right: 0 };
  for (const p of figure.pixels) {
    if (p >= (top + (bottom - top) * 0.1) * width) continue;
    head.left = Math.min(head.left, p % width);
    head.right = Math.max(head.right, p % width);
  }
  const scale = about.height! / height;
  return bustOf(
    front,
    {
      top: top * scale,
      bottom: bottom * scale,
      head: { left: head.left * scale, right: head.right * scale },
    },
    HERO_BUST,
  );
}

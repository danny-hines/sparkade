// Every racer from every angle it is seen from, on one picture, and which of
// them to show. The camera is always behind, so a racer is a flat picture that
// changes as the eye moves round it, not a model.
import type { Racing2Sheet } from '@sparkade/shared';

export type CraftSheet = Racing2Sheet;
export interface CraftView {
  uv: readonly [number, number, number, number];
  /** The part of the picture's place that is drawn: left, low, right, high. */
  box: readonly [number, number, number, number];
  /** The angles the picture shown was made at: turned right is positive. */
  turn: number;
  above: number;
  hang: number;
}

/** Steps of a stride, after which a sheet holds a jump and a stumble. */
export const STRIDES = 8;
/** How far past the halfway mark an angle must go before the picture changes,
 * so a craft hovering between two of them does not flicker. */
const HOLD = { turn: 2, above: 2.5, hang: 0.12 };

/** The number in a list nearest to one asked for, keeping the last unless
 * another is nearer by a clear margin. */
function nearest(
  list: readonly number[],
  to: number,
  last: number | undefined,
  hold: number,
): number {
  let best = list[0]!;
  for (const v of list) if (Math.abs(v - to) < Math.abs(best - to)) best = v;
  if (
    last !== undefined &&
    last !== best &&
    list.includes(last) &&
    Math.abs(last - to) - Math.abs(best - to) < hold * 2
  )
    return last;
  return best;
}

/** The picture of a racer nearest to how the eye sees it. `last` is the view it
 * had a moment ago. */
export function craftView(
  sheet: CraftSheet,
  cell: number,
  want: { turn: number; above: number; hang?: number; frame?: number },
  last?: CraftView,
): CraftView {
  const { blocks, same } = sheet.racers[cell]!;
  const above = nearest(
    blocks.map((b) => b.above),
    want.above,
    last?.above,
    HOLD.above,
  );
  const block = blocks.find((b) => b.above === above)!;
  const both = [
    ...block.turns
      .filter((t) => t > 0)
      .map((t) => -t)
      .reverse(),
    ...block.turns,
  ];
  const turn = nearest(both, want.turn, last?.turn, HOLD.turn);
  const flip = turn < 0;
  const hang = nearest(block.hangs, want.hang ?? 0, last?.hang, HOLD.hang);
  let frame = Math.min(block.frames - 1, want.frame ?? 0);
  // Seen in a mirror the other foot is forward: half a stride away.
  if (flip && !same && block.frames > 1 && frame < STRIDES) frame = (frame + STRIDES / 2) % STRIDES;
  const n =
    (block.hangs.indexOf(flip && hang ? -hang : hang) * block.turns.length +
      block.turns.indexOf(Math.abs(turn))) *
      block.frames +
    frame;
  const cut = block.cuts?.[n];
  const [w, h] = cut ? [cut[2], cut[3]] : block.cell;
  const [x, y] = cut ?? [
    block.from[0] + (n % block.cols) * w,
    block.from[1] + Math.floor(n / block.cols) * h,
  ];
  const [left, low, right, high] = cut
    ? (cut.slice(4) as [number, number, number, number])
    : [-1, -1, 1, 1];
  const [W, H] = sheet.size;
  const [u0, v0, u1, v1] = [(x + 1) / W, (y + 1) / H, (x + w - 1) / W, (y + h - 1) / H];
  return {
    uv: flip ? [u1, v0, u0, v1] : [u0, v0, u1, v1],
    box: flip ? [-right, low, -left, high] : [left, low, right, high],
    turn,
    above,
    hang,
  };
}

/** Where a point on the racer falls in its picture, -1 to 1 from the middle.
 * x is right, y up, z forward. */
export function onCraft(
  sheet: CraftSheet,
  x: number,
  y: number,
  z: number,
  view: CraftView,
): readonly [number, number] {
  const [t, a] = [(view.turn * Math.PI) / 180, (view.above * Math.PI) / 180];
  const across = Math.cos(t) * x + Math.sin(t) * z;
  const along = Math.cos(t) * z - Math.sin(t) * x;
  const up = y - sheet.mid;
  const k = sheet.far / (sheet.far - up * Math.sin(a) + along * Math.cos(a));
  return [
    (across * k) / sheet.half[0],
    ((up * Math.cos(a) + along * Math.sin(a)) * k) / sheet.half[1],
  ];
}

const rival = (row: number, jet: NonNullable<CraftSheet['jet']>) => {
  const turns = [0, 7, 14, 21, 28];
  const y = 512 + row * 250;
  return {
    jet,
    blocks: [
      { above: 17, turns, hangs: [0], frames: 1, cell: [250, 250], from: [0, y], cols: 5 },
      { above: 7, turns, hangs: [0], frames: 1, cell: [158, 158], from: [1250, y], cols: 5 },
    ],
  } as const;
};
/** The five painted hover racers. */
export const HOVER_SHEET: CraftSheet = {
  size: [2048, 2048],
  half: [2.2, 2.2],
  mid: 0.32,
  far: 9.8,
  scale: 0.9,
  racers: [
    {
      jet: [0.98, -0.2, -1.72, 0.27],
      blocks: [
        {
          above: 17,
          turns: [0, 7, 14],
          hangs: [0],
          frames: 1,
          cell: [512, 512],
          from: [0, 0],
          cols: 3,
        },
      ],
    },
    rival(0, [0.42, -0.12, -2.1, 0.2]),
    rival(1, [0.52, -0.14, -1.98, 0.28]),
    rival(2, [0.44, -0.14, -2.08, 0.22]),
    rival(3, [0.5, -0.2, -1.9, 0.25]),
  ],
};

// The kinds of rooms of a hook's game, each a small problem that only the hook
// solves; drawn the same way round as those of two worlds (./rooms.ts), from a
// start strip on the left to a goal strip on the right, and proven as they are
// (./hook-solve.ts).
import {
  ADVENTURE2_COLS as COLS,
  ADVENTURE2_ROWS as ROWS,
  type Adventure2Kind,
  type Adventure2Spot,
} from '@sparkade/shared';
import type { Rng } from '@sparkade/engine';
import { GOAL_COL, crowd, many, swaying, type Draft, type Make, type Order } from './rooms';

const INSIDE_ROWS = ROWS - 2;

const things = (d: Draft): Adventure2Spot[] => [
  ...d.posts,
  ...d.stones,
  ...d.plates,
  ...d.foes,
  ...d.hearts,
  ...(d.item ? [d.item] : []),
];
/** Loose blocks on open floor, clear of what is there. */
function blocks(d: Draft, rng: Rng, from: number, to: number, count: number): void {
  for (let n = 0; n < count; n++) {
    const [x, y] = [rng.int(from, to), rng.int(2, 12)];
    const long = rng.int(1, 3);
    const [w, h] = rng.chance(0.5) ? [long, 1] : [1, long];
    const near = things(d).some(
      (q) => q.x >= x - 1 && q.x <= x + w && q.y >= y - 1 && q.y <= y + h,
    );
    const rows = d.day.text();
    const over = Array.from(
      { length: w * h },
      (_, k) => rows[y + Math.floor(k / w)]?.[x + (k % w)],
    );
    if (!near && over.every((tile) => tile === '.')) d.day.box('#', x, y, w, h);
  }
}
/** Turrets in the top and bottom walls, shooting across the room. */
function guns(d: Draft, rng: Rng, count: number, from = 7, to = 24): void {
  for (let n = 0; n < count; n++) {
    const down = rng.chance(0.5);
    const x = rng.int(from, to);
    if (d.turrets.some((q) => Math.abs(q.x - x) < 2) || d.rings.some((q) => q.x === x)) continue;
    d.turrets.push({
      dir: down ? 's' : 'n',
      x,
      y: down ? 0 : ROWS - 1,
      w: 0,
      every: rng.range(1.5, 2.1),
      offset: rng.range(0, 1.4),
    });
  }
}

/** A drop from wall to wall with a post on its far side; perhaps one behind a
 * wall, so that one has to find where to throw from. Returns the far edge. */
function gap(d: Draft, { rng }: Order, x: number, w: number, hidden: boolean): number {
  const sway = swaying(rng, 1);
  d.day.line('~', x, w, 0, 0, sway);
  const post = { x: x + w + 1 + rng.int(0, 1), y: rng.int(2, 13) };
  d.posts.push(post);
  if (hidden) {
    const top = Math.max(1, Math.min(ROWS - 5, post.y + rng.int(-4, 2)));
    d.day.line('#', x - 3, 1, top, 3);
  }
  return x + w;
}

/** Where the hook lies, and a drop that asks for it at once. */
const gift: Make = (d, order) => {
  const { rng } = order;
  const x = rng.int(11, 13);
  const edge = gap(d, order, x, rng.int(4, 5), false);
  gap(d, order, edge + rng.int(4, 5), 3, false);
  d.item = { x: rng.int(6, 8), y: rng.int(5, 10) };
  const { x: a, y: b } = d.item;
  d.day.box('#', a - 1, b - 2, 3, 1).box('#', a - 1, b + 2, 3, 1);
};

/** Drops from wall to wall, and foes on the ground between them. */
const gaps: Make = (d, order) => {
  const { rng, level } = order;
  const starts = level > 1 ? [8, 15, 22] : [rng.int(8, 10), rng.int(18, 20)];
  starts.forEach((x, n) => {
    gap(d, order, x, level > 1 ? 3 : rng.int(4, 5), n === 0 ? rng.chance(0.6) : rng.chance(0.4));
  });
  blocks(d, rng, 5, 26, 4);
  if (level) {
    crowd(d, order, 0, many(level, 'grunt' as const), starts[0]! + 6, starts.at(-1)! - 1);
    guns(d, rng, level);
  }
  if (rng.chance(0.5)) d.hearts.push({ x: GOAL_COL, y: rng.pick([3, 12]), w: 0 });
};

/** Ground in pieces over one great drop, a post on each. Returns the pieces the
 * way leads over. */
function pieces(d: Draft, { rng }: Order, count: number): Adventure2Spot[] {
  d.day.box('~', 5, 1, 22, INSIDE_ROWS);
  const way: Adventure2Spot[] = [];
  let last = { x: 4, y: rng.int(4, 11) };
  for (let n = 0; n < count; n++) {
    const x = Math.round(5 + ((n + 1) * 21) / (count + 1)) + rng.int(-1, 1);
    let y = rng.int(3, 12);
    for (let k = 0; k < 30 && (Math.abs(y - last.y) < 3 || Math.abs(y - last.y) > 6); k++)
      y = rng.int(3, 12);
    last = { x, y };
    way.push(last);
    const [w, h] = rng.pick([
      [3, 3],
      [3, 3],
      [4, 3],
      [3, 4],
    ] as const);
    d.day.box('.', x - 1, y - 1, w, h);
    d.posts.push(last);
  }
  d.posts.push({ x: 28, y: Math.max(2, Math.min(13, last.y + rng.int(-4, 4))) });
  return way;
}
/** A piece of ground off the way, if there is room for one near a place. */
function aside(d: Draft, rng: Rng, near: Adventure2Spot): Adventure2Spot | null {
  for (let n = 0; n < 30; n++) {
    const [x, y] = [near.x + rng.int(-5, 5), near.y + rng.int(-6, 6)];
    if (x < 7 || x > 24 || y < 2 || y > 13) continue;
    const rows = d.day.text();
    let clear = true;
    for (let j = -2; j <= 2; j++)
      for (let i = -2; i <= 2; i++) if ((rows[y + j]?.[x + i] ?? '#') === '.') clear = false;
    if (!clear) continue;
    d.day.box('.', x - 1, y - 1, 3, 3);
    return { x, y };
  }
  return null;
}

const isles: Make = (d, order) => {
  const { rng, level } = order;
  const way = pieces(d, order, 2 + Math.min(2, level));
  const off = aside(d, rng, rng.pick(way));
  if (off) {
    d.posts.push(off);
    d.hearts.push({ x: off.x + 1, y: off.y + 1, w: 0 });
  }
  if (level) {
    const post = aside(d, rng, rng.pick(way));
    if (post) d.foes.push({ kind: 'archer', ...post, w: 0 });
  }
  guns(d, rng, 1 + level);
};

/** The same, with a ring to pull that holds the bars up, seen from one piece of
 * ground only. */
const leap: Make = (d, order) => {
  const { rng, level } = order;
  const way = pieces(d, order, 2 + Math.min(1, level));
  for (let n = 0; n < (level > 1 ? 2 : 1); n++) {
    const off = aside(d, rng, rng.pick(way));
    if (!off) continue;
    d.posts.push(off);
    const up = off.y < 8;
    const x = Math.max(6, Math.min(25, off.x + rng.int(-2, 2)));
    if (!d.rings.some((q) => Math.abs(q.x - x) < 2)) d.rings.push({ x, y: up ? 0 : ROWS - 1 });
  }
  d.bars = 'rings';
  guns(d, rng, 1 + level);
};

/** Drops a crate fills. Crates only ever come toward whoever pulls, and a wide
 * drop takes two, so it has to be a row with two of them in it. */
const fill: Make = (d, order) => {
  const { rng, level } = order;
  const at = level ? [rng.int(8, 10), rng.int(18, 20)] : [rng.int(11, 15)];
  for (const [n, x] of at.entries()) {
    const wide = n || !level || level > 1 ? 2 : 1;
    d.day.line('~', x, wide, 0, 0, swaying(rng, 1));
    const from = x + wide + 1;
    const row = rng.int(3, 12);
    const first = from + rng.int(0, 1);
    d.stones.push({ x: first, y: row });
    if (wide > 1) d.stones.push({ x: first + rng.int(1, 4), y: row });
    // One that is alone in its row is no use here.
    const other = rng.int(3, 12);
    if (n === at.length - 1 && Math.abs(other - row) > 1)
      d.stones.push({ x: from + rng.int(0, 3), y: other });
  }
  blocks(d, rng, 5, 26, 6 + level);
};

/** A plate wants a weight on it, and a crate slides till something stops it. */
const weight: Make = (d, order) => {
  const { rng, level } = order;
  const x = rng.int(18, 22);
  if (rng.chance(0.6)) gap(d, order, x, rng.int(2, 3), false);
  const to = d.posts.length ? x - 2 : 24;
  d.plates.push({ x: rng.int(7, to), y: rng.int(3, 12) });
  d.stones.push({ x: rng.int(8, to), y: rng.int(3, 12) });
  // Drops that swallow it, where it must not be pulled over.
  for (let n = 0; n < level; n++) {
    const [px, py] = [rng.int(7, to - 1), rng.int(3, 11)];
    if (!things(d).some((q) => Math.abs(q.x - px) < 3 && Math.abs(q.y - py) < 3))
      d.day.box('~', px, py, 2, 2);
  }
  blocks(d, rng, 6, to, 7);
  d.bars = 'plates';
};

/** Foes to pull into drops, and archers out of a blade's reach. */
const yank: Make = (d, order) => {
  const { rng, level } = order;
  const [y, h] = [rng.int(4, 6), rng.int(4, 6)];
  d.day.box('~', rng.int(9, 11), y, rng.int(6, 8), h);
  const x = rng.int(19, 21);
  d.day.box('~', x, 1, 6, 3).box('~', x, ROWS - 4, 6, 3);
  // Two tiles square: a painter makes nothing of a single one.
  for (const [n, top] of [1, ROWS - 3].entries()) {
    const at = x + rng.int(2, 3);
    d.day.box('.', at, top, 2, 2);
    if (n === 0 || level) d.foes.push({ kind: 'archer', x: at, y: n ? top : 2, w: 0 });
  }
  if (rng.chance(0.6)) {
    d.day.box('~', 26, 1, 2, INSIDE_ROWS);
    d.posts.push({ x: 29, y: rng.int(4, 11) });
  }
  crowd(d, order, 0, many(2 + level, 'grunt' as const), 17, 25);
  d.bars = 'foes';
  d.hearts.push({ x: 2, y: rng.pick([2, 13]), w: 0 });
};

/** Shields that fill the way: no going round them, only pulling them off. */
const shield: Make = (d, order) => {
  const { rng, level } = order;
  const x = rng.int(11, 13);
  const y = rng.int(4, 8);
  d.day.line('#', x, 2, y, 4);
  d.foes.push({ kind: 'shield', x: x + 3, y, w: 0 }, { kind: 'shield', x: x + 3, y: y + 3, w: 0 });
  const far = x + rng.int(5, 6);
  d.day.box('~', far, 1, 4, rng.int(3, 5)).box('~', far, ROWS - 5, 4, 4);
  if (rng.chance(0.6)) {
    d.day.box('~', 25, 1, 3, INSIDE_ROWS);
    d.posts.push({ x: 29, y: rng.int(4, 11) });
  }
  crowd(d, order, 0, many(1 + level, 'grunt' as const), far + 4, 24);
  d.bars = 'foes';
  d.hearts.push({ x: 2, y: rng.pick([2, 13]), w: 0 });
};

/** Two ways off, over drops with posts on both sides, and the gate. */
const hub: Make = (d, order) => {
  const { rng, level } = order;
  const x = rng.int(8, 10);
  const w = rng.int(3, 4);
  for (const from of [x, COLS - 1 - x - w]) {
    d.day.line('~', from, w, 0, 0, swaying(rng, 1));
    d.posts.push({ x: from - 2, y: rng.int(3, 12) }, { x: from + w + 1, y: rng.int(3, 12) });
  }
  blocks(d, rng, 13, 18, 3);
  crowd(d, order, 0, many(1 + (level > 1 ? 1 : 0), 'grunt' as const), 14, 18);
  d.bars = 'shards';
};

/** Drops to pull it into, and posts to get away to. */
const guardian: Make = (d, order) => {
  const { rng } = order;
  const shape = rng.int(0, 2);
  if (shape === 0) {
    const [w, h] = [rng.int(3, 4) * 2, rng.int(2, 3) * 2];
    d.day.box('~', COLS / 2 - w / 2, ROWS / 2 - h / 2, w, h);
  } else if (shape === 1) {
    const y = rng.int(5, 6);
    d.day.box('~', 9, y, 4, 5).box('~', 19, 11 - y, 4, 5);
  } else {
    d.day.box('~', 13, 1, 6, rng.int(3, 4)).box('~', 13, ROWS - 5, 6, 4);
  }
  for (const x of [4, 27]) for (const y of [3, 12]) d.posts.push({ x, y });
  d.guardian = { x: 25, y: 7 };
};

export const HOOK_MAKERS: Readonly<Partial<Record<Adventure2Kind, Make>>> = {
  gift,
  gaps,
  isles,
  leap,
  fill,
  weight,
  yank,
  shield,
  hub,
  guardian,
};

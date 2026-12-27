// The kinds of rooms, each a small problem that only crossing between the two
// worlds solves (those the hook solves are in ./hook-rooms.ts). Every kind is drawn the same way round, from a start strip on
// the left to a goal strip on the right, with its sizes and places dealt from
// the game's seed; the map maker (./dungeon.ts) turns it to fit its doors and
// has it proven (./solve.ts), and asks for another when it does not hold.
//
// The start strip (columns 1 to 4) and the goal strip (27 to 30) are open floor
// in world 0, so a door can be put anywhere along them.
import {
  ADVENTURE2_COLS as COLS,
  ADVENTURE2_ROWS as ROWS,
  type Adventure2Foe,
  type Adventure2Idea,
  type Adventure2Kind,
  type Adventure2Room,
  type Adventure2Spot,
  type Adventure2Turret,
  type Adventure2World,
} from '@sparkade/shared';
import type { Rng } from '@sparkade/engine';
import { HOOK_MAKERS } from './hook-rooms';

const DAY = 0;
const NIGHT = 1;
const INSIDE_ROWS = ROWS - 2;

/** Steps to the side for a line down the room: one or two of them, `reach` at
 * the most. */
export function swaying(rng: Rng, reach: number): number[] {
  const steps = Array.from({ length: rng.int(1, 2) }, () => rng.int(3, ROWS - 4));
  let off = rng.int(-reach, reach);
  return Array.from({ length: ROWS }, (_, y) => {
    if (steps.includes(y)) off = rng.int(-reach, reach);
    return off;
  });
}

class Grid {
  private rows: string[][] = Array.from({ length: ROWS }, (_, y) =>
    Array.from({ length: COLS }, (_, x) =>
      x === 0 || y === 0 || x === COLS - 1 || y === ROWS - 1 ? '#' : '.',
    ),
  );
  box(tile: string, x: number, y: number, w = 1, h = 1): this {
    for (let j = Math.max(1, y); j < Math.min(ROWS - 1, y + h); j++)
      for (let i = Math.max(1, x); i < Math.min(COLS - 1, x + w); i++) this.rows[j]![i] = tile;
    return this;
  }
  /** A wall or drop from top to bottom, with an opening `gap` rows tall. `sway`
   * is how far it stands from `x` in each row; it stays whole where it steps. */
  line(tile: string, x: number, w: number, gapAt = 0, gap = 0, sway: readonly number[] = []): this {
    for (let y = 1; y < ROWS - 1; y++) {
      if (gap && y >= gapAt && y < gapAt + gap) continue;
      const here = sway[y] ?? 0;
      const above = sway[y - 1] ?? here;
      this.box(tile, x + Math.min(here, above), y, w + Math.abs(here - above));
    }
    return this;
  }
  text(): string[] {
    return this.rows.map((row) => row.join(''));
  }
}

/** A room being drawn. */
export interface Draft {
  day: Grid;
  night: Grid;
  both(draw: (grid: Grid) => void): void;
  pools: Adventure2Spot[];
  stones: Adventure2Spot[];
  posts: Adventure2Spot[];
  rings: Adventure2Spot[];
  plates: Adventure2Spot[];
  foes: Adventure2Foe[];
  turrets: Adventure2Turret[];
  hearts: (Adventure2Spot & { w: Adventure2World })[];
  bars?: Adventure2Room['bars'];
  /** Where a dead end's item lies, or the tool. */
  item?: Adventure2Spot;
  guardian?: Adventure2Spot;
}

export interface Order {
  rng: Rng;
  /** 0 in the first area, 2 in the last. */
  level: number;
  /** Whether the hero can cross anywhere by now, or only at pools. */
  tool: boolean;
}

export const START_COL = 3;
export const GOAL_COL = 28;

function draft(): Draft {
  const day = new Grid();
  const night = new Grid();
  return {
    day,
    night,
    both: (draw) => [day, night].forEach(draw),
    pools: [],
    stones: [],
    posts: [],
    rings: [],
    plates: [],
    foes: [],
    turrets: [],
    hearts: [],
  };
}

/** A few loose blocks on open floor between two columns, clear of what is there. */
function clutter(d: Draft, { rng }: Order, from: number, to: number, count: number): void {
  for (let n = 0; n < count; n++) {
    const x = rng.int(from, to);
    const y = rng.int(2, 12);
    const wide = rng.chance(0.5);
    const w = wide ? 2 : 1;
    const h = wide ? 1 : 2;
    const near = [...d.pools, ...d.stones, ...d.plates, ...(d.item ? [d.item] : [])].some(
      (q) => q.x >= x - 2 && q.x <= x + w + 1 && q.y >= y - 2 && q.y <= y + h + 1,
    );
    if (!near) (rng.chance(0.5) ? d.day : d.night).box('#', x, y, w, h);
  }
}

/** Outcrops along the top and the bottom, in both worlds, so that no two rooms
 * have quite the same outline. */
function outline(d: Draft, { rng }: Order): void {
  const things = [
    ...d.pools,
    ...d.stones,
    ...d.posts,
    ...d.rings,
    ...d.plates,
    ...d.foes,
    ...d.hearts,
  ];
  for (const top of [true, false])
    for (let x = rng.int(5, 9); x < 25; x += rng.int(5, 11)) {
      const w = Math.min(rng.int(2, 5), 26 - x);
      const h = rng.pick([1, 1, 2, 2, 3]);
      const y = top ? 1 : ROWS - 1 - h;
      const inTheWay =
        things.some((q) => q.x >= x - 1 && q.x <= x + w && q.y >= y - 2 && q.y <= y + h + 1) ||
        d.turrets.some((q) => q.x >= x && q.x < x + w);
      if (!inTheWay) d.both((grid) => grid.box('#', x, y, w, h));
    }
}

/** Small drops on open floor, for foes to be knocked into. */
function pits(d: Draft, { rng }: Order, count: number): void {
  for (let n = 0; n < count; n++) {
    const [x, y] = [rng.int(8, 21), rng.int(3, 10)];
    const [w, h] = [rng.int(2, 4), rng.int(2, 3)];
    const near = [...d.pools, ...d.stones, ...d.plates].some(
      (q) => q.x >= x - 2 && q.x <= x + w + 1 && q.y >= y - 2 && q.y <= y + h + 1,
    );
    if (near) continue;
    const draw = (grid: Grid) => grid.box('~', x, y, w, h);
    if (n % 3 === 2) d.both(draw);
    else draw(n % 2 ? d.day : d.night);
  }
}

/** Foes for one world, spread over the columns given. */
export function crowd(
  d: Draft,
  { rng }: Order,
  w: Adventure2World,
  kinds: readonly Adventure2Foe['kind'][],
  from: number,
  to: number,
): void {
  const rows = (w ? d.night : d.day).text();
  const free = (x: number, y: number) =>
    rows[y]![x] === '.' && !d.foes.some((f) => Math.abs(f.x - x) + Math.abs(f.y - y) < 3);
  for (const kind of kinds)
    for (let n = 0; n < 30; n++) {
      const x = rng.int(from, to);
      const y = rng.int(2, ROWS - 3);
      if (!free(x, y)) continue;
      d.foes.push({ kind, x, y, w });
      break;
    }
}

export const many = <T>(count: number, of: T): T[] =>
  Array.from({ length: Math.max(0, count) }, () => of);

export type Make = (d: Draft, order: Order) => void;

/** A wall in one world that is not there in the other. */
const wall: Make = (d, order) => {
  const { rng, tool } = order;
  const x = rng.int(13, 16);
  const gap = rng.int(2, 11);
  const sway = swaying(rng, 2);
  d.day.line('#', x, 2, 0, 0, sway);
  d.night.line('#', x, 2, gap, 3, sway);
  // The walk in the other world is not a straight one.
  const low = gap < 7;
  d.night.box('#', x - 4, low ? 1 : 6, 1, 9);
  d.night.box('#', x + 5, low ? 1 : 6, 1, rng.int(6, 9));
  if (!tool) {
    d.pools.push({ x: rng.int(6, x - 6), y: rng.int(3, 12) });
    d.pools.push({ x: rng.int(x + 7, 25), y: rng.int(3, 12) });
  }
  clutter(d, order, 5, 26, 4);
};

/** Three walls, each open in one world only, and never the same twice running. */
const weave: Make = (d, order) => {
  const { rng, tool, level } = order;
  const walls = level > 1 ? [8, 13, 18, 23] : [9, 15, 21];
  walls.forEach((x, n) => {
    const [open, shut] = n % 2 ? [d.day, d.night] : [d.night, d.day];
    const tile = n > 0 && rng.chance(0.35) ? '~' : '#';
    const sway = swaying(rng, 1);
    shut.line(tile, x, tile === '~' ? 2 : 1, 0, 0, sway);
    open.line('#', x, 1, rng.int(2, 11), 2, sway);
  });
  if (tool) return;
  const between = [4, ...walls, 28];
  for (let n = 0; n + 1 < between.length; n++) {
    const from = between[n]! + 2;
    d.pools.push({ x: rng.int(from, Math.max(from, between[n + 1]! - 3)), y: rng.int(3, 12) });
  }
};

/** Foes in both worlds; the bars lift when neither has any left. */
const both: Make = (d, order) => {
  const { rng, level, tool } = order;
  const x = rng.int(13, 17);
  const cover = rng.int(3, 5);
  d.day.box('#', x, 1, 2, cover).box('#', x, ROWS - 1 - cover, 2, cover);
  const y = rng.int(4, 8);
  d.night.box('#', x - 5, y, 2, 4).box('#', x + 5, y + rng.int(-2, 2), 2, 4);
  d.bars = 'foes';
  if (!tool) d.pools.push({ x: 7, y: rng.int(3, 5) }, { x: 24, y: rng.int(10, 12) });
  pits(d, order, 2 + level);
  clutter(d, order, 9, 24, 2);
  const shields = tool ? level : 0;
  crowd(
    d,
    order,
    DAY,
    [...many(1 + level, 'grunt' as const), ...many(shields > 1 ? 1 : 0, 'shield' as const)],
    14,
    26,
  );
  crowd(
    d,
    order,
    NIGHT,
    [
      ...many(2 + (level > 1 ? 1 : 0), 'grunt' as const),
      ...many(shields ? 1 : 0, 'shield' as const),
    ],
    10,
    25,
  );
  d.hearts.push({ x: 28, y: rng.pick([2, 13]), w: NIGHT });
};

/** One stone in both worlds. It is walled in where it starts, but not in the
 * other world, and what stops it there is not here. Returns its row and where it
 * must end. */
function lane(d: Draft, { rng, level }: Order): { row: number; end: number } {
  const row = rng.int(4, 11);
  const x = rng.int(9, 11);
  const end = rng.int(20, 22);
  d.stones.push({ x, y: row });
  d.day
    .box('#', x - 1, row - 1, 1, 3)
    .box('#', x, row - 1)
    .box('#', x, row + 1);
  // It has to be let go of in one world and taken up again in the other.
  const first = rng.int(x + 3, level ? x + 5 : end - 3);
  d.night.box('#', first, row - 1, 1, 3);
  if (level) d.day.box('#', rng.int(first + 2, end - 2), row - 1, 1, 3);
  return { row, end };
}
function lanePools(d: Draft, { rng, tool }: Order, row: number, end: number): void {
  if (tool) return;
  d.pools.push({ x: 6, y: row < 8 ? row + 4 : row - 4 });
  d.pools.push({
    x: rng.int(14, end - 4),
    y: row < 8 ? rng.int(row + 3, 12) : rng.int(3, row - 3),
  });
}

/** The stone fills a drop that runs from wall to wall. */
const stone: Make = (d, order) => {
  const { row, end } = lane(d, order);
  d.both((grid) => grid.line('~', end, 1));
  d.night.line('#', end + 1, 2);
  // Past the ends of the row the drop is as wide as it likes to be.
  d.both((grid) => grid.box('~', end - 1, 1, 1, row - 4).box('~', end - 1, row + 5, 1, ROWS));
  lanePools(d, order, row, end);
};

/** The stone holds a plate down, and the plate holds the bars up. */
const plate: Make = (d, order) => {
  const { row, end } = lane(d, order);
  d.plates.push({ x: end, y: row });
  d.both((grid) => grid.box('#', end + 1, row - 1, 1, 3));
  d.bars = 'plates';
  lanePools(d, order, row, end);
  if (order.level) crowd(d, order, order.rng.chance(0.5) ? DAY : NIGHT, ['grunt'], 14, 26);
};

/** Paths over a drop, in pieces, turn about in the two worlds. */
function crossingPaths(d: Draft, order: Order, pieces: number, wide: number): void {
  const { rng } = order;
  d.both((grid) => grid.box('~', 5, 1, 22, INSIDE_ROWS));
  const points: Adventure2Spot[] = [{ x: 4, y: rng.int(3, 11) }];
  for (let n = 1; n < pieces; n++) {
    const last = points[n - 1]!.y;
    const x = Math.round(5 + (n * 20) / pieces);
    let y = rng.int(2, 11);
    for (let k = 0; k < 20 && Math.abs(y - last) < 4; k++) y = rng.int(2, 11);
    points.push({ x, y });
  }
  points.push({ x: 27, y: rng.int(3, 11) });
  for (let n = 0; n + 1 < points.length; n++) {
    const grid = n % 2 ? d.night : d.day;
    const from = points[n]!;
    const to = points[n + 1]!;
    // Along, then up or down; or the other way about.
    const turnAt = rng.chance(0.5) ? to.x : from.x;
    const top = Math.min(from.y, to.y);
    grid.box('.', turnAt, top, 2, Math.abs(to.y - from.y) + 2);
    grid.box('.', from.x, turnAt === to.x ? from.y : to.y, to.x - from.x + 2, 2);
  }
  // Ground to cross over on: in both worlds.
  for (const { x, y } of points.slice(1, -1)) d.both((grid) => grid.box('.', x, y, wide, wide));
  // Ground that leads nowhere.
  for (let n = 0; n < 2; n++)
    (n ? d.day : d.night).box('.', rng.int(8, 22), rng.int(2, 12), rng.int(2, 4), 2);
}

const bridge: Make = (d, order) => {
  crossingPaths(d, order, 3, 3);
  // The points the paths meet at, found again by the ground both worlds share.
  for (const { x, y } of shared(d)) d.pools.push({ x: x + 1, y: y + 1 });
};
/** The corners of the 3 by 3 pads that are floor in both worlds. */
function shared(d: Draft): Adventure2Spot[] {
  const [a, b] = [d.day.text(), d.night.text()];
  const pads: Adventure2Spot[] = [];
  for (let y = 1; y < ROWS - 3; y++)
    for (let x = 6; x < 24; x++) {
      let whole = true;
      for (let j = 0; j < 3; j++)
        for (let i = 0; i < 3; i++)
          if (a[y + j]![x + i] !== '.' || b[y + j]![x + i] !== '.') whole = false;
      if (whole && !pads.some((q) => Math.abs(q.x - x) < 4 && Math.abs(q.y - y) < 4))
        pads.push({ x, y });
    }
  return pads;
}

/** The same with no pools: cross in stride, with shots coming down the paths. */
const step: Make = (d, order) => {
  const { rng, level } = order;
  crossingPaths(d, order, level > 1 ? 5 : 3, 2);
  for (let n = 0; n < 3 + level; n++) {
    const w: Adventure2World = n % 2 ? NIGHT : DAY;
    const down = rng.chance(0.5);
    d.turrets.push({
      dir: down ? 's' : 'n',
      x: rng.int(7, 24),
      y: down ? 0 : ROWS - 1,
      w,
      every: rng.range(1.5, 2.1),
      offset: rng.range(0, 1.4),
    });
  }
  d.hearts.push({ x: GOAL_COL, y: rng.pick([3, 12]), w: DAY });
};

/** Thin walls close together, turn about in the two worlds, and shots down the
 * lanes between them: cross, step, cross, step. */
const zipper: Make = (d, order) => {
  const { rng, level } = order;
  const apart = level > 1 ? 3 : 4;
  let n = 0;
  for (let x = 7; x <= 24; x += apart, n++) {
    const tile = rng.chance(0.3) ? '~' : '#';
    (n % 2 ? d.night : d.day).line(tile, x, 1, 0, 0, apart > 3 ? swaying(rng, 1) : []);
    if (x + 1 > 24 || !rng.chance(0.75)) continue;
    const down = rng.chance(0.5);
    d.turrets.push({
      dir: down ? 's' : 'n',
      x: x + 1 + (rng.chance(0.5) ? 1 : 0),
      y: down ? 0 : ROWS - 1,
      w: rng.chance(0.5) ? NIGHT : DAY,
      every: rng.range(1.5, 2.2),
      offset: rng.range(0, 1.4),
    });
  }
};

/** Shields cover the front only: cross over, walk round behind, come back. */
const shield: Make = (d, order) => {
  const { rng, level } = order;
  const x = rng.int(12, 15);
  const cover = rng.int(4, 5);
  d.day.box('#', x, 1, 2, cover).box('#', x, ROWS - 1 - cover, 2, cover);
  const y = rng.int(3, 6);
  d.night.box('#', x + 7, y, 2, 6).box('#', x - 5, rng.int(3, 8), 1, 3);
  d.bars = 'foes';
  d.foes.push(
    { kind: 'shield', x: x + 4, y: 6, w: DAY },
    { kind: 'shield', x: x + 4, y: 9, w: DAY },
  );
  pits(d, order, 2);
  crowd(d, order, NIGHT, many(1 + level, 'grunt' as const), 9, 26);
  crowd(d, order, DAY, many(level, 'grunt' as const), 18, 26);
  d.hearts.push({ x: GOAL_COL, y: rng.pick([2, 13]), w: NIGHT });
};

/** Where the tool lies, and a wall that asks for it at once. */
const gift: Make = (d, order) => {
  const { rng } = order;
  const x = rng.int(17, 20);
  const sway = swaying(rng, 2);
  d.day.line('#', x, 2, 0, 0, sway);
  d.night.line('#', x, 2, rng.int(2, 11), 3, sway);
  d.item = { x: rng.int(9, 13), y: rng.int(6, 9) };
  // A ring of low walls round it, so it is seen before it is reached.
  const { x: a, y: b } = d.item;
  d.day.box('#', a - 2, b - 2, 5, 1).box('#', a - 2, b + 2, 5, 1);
  d.night.box('#', a - 4, b - 3, 1, 3).box('#', a + 4, b + 1, 1, 3);
};

/** Two ways off, and a gate that wants what lies at the end of each. */
const hub: Make = (d, order) => {
  const { rng, level } = order;
  const x = rng.int(11, 18);
  const h = rng.int(2, 4);
  d.both((grid) => grid.box('#', x, 3, 2, h).box('#', x, ROWS - 3 - h, 2, h));
  d.night.line('#', 24, 2);
  pits(d, order, 3);
  clutter(d, order, 7, 22, 3);
  crowd(d, order, DAY, many(1 + (level > 1 ? 1 : 0), 'grunt' as const), 15, 23);
  crowd(d, order, NIGHT, ['grunt'], 9, 22);
  d.bars = 'shards';
};

const guardian: Make = (d, order) => {
  const { rng } = order;
  const a = rng.int(6, 8);
  const [y, z] = [rng.int(3, 4), rng.int(9, 10)];
  d.day.box('#', a, y, 2, 2).box('#', COLS - 2 - a, z, 2, 2);
  d.night.box('#', a, z, 2, 2).box('#', COLS - 2 - a, y, 2, 2);
  d.guardian = { x: 22, y: 7 };
};

const MAKERS: Readonly<Partial<Record<Adventure2Kind, Make>>> = {
  wall,
  weave,
  both,
  stone,
  plate,
  bridge,
  gift,
  step,
  zipper,
  shield,
  hub,
  guardian,
};

export function drawRoom(idea: Adventure2Idea, kind: Adventure2Kind, order: Order): Draft {
  const d = draft();
  (idea === 'hook' ? HOOK_MAKERS : MAKERS)[kind]!(d, order);
  outline(d, order);
  return d;
}

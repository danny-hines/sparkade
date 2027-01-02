// What the walls of a V2 horizontal shooter's cave are shaped like when they
// are not plain rock. A painter keeps to the outline it is given, so steel
// plates asked for over a rippling outline come back as steel with rubble along
// its edge: the outline itself has to be of the kind the walls are made of.
//
// `cave.ts` decides what happens where (`Passage`: here it narrows, here things
// stick out of roof and floor by turns); each form says how that is drawn.
// Lengths along the cave are in world units, depths of rock in tiles.

/** World units to a tile of the trial caves the shapes were tuned in. */
export const TILE = 16;

/** - `rock`: ripples and stalactites, for stone, earth and ice caves;
 * - `built`: flat runs, square steps, blocks and pillars, for anything made by
 *   hands or machines;
 * - `jagged`: straight slanting faces and sharp points, for crystal, ice,
 *   wreckage and broken glass;
 * - `grown`: round bulges that meet in creases, for coral, cloud, fungus, flesh
 *   and sweets. */
export const WALL_FORMS = ['rock', 'built', 'jagged', 'grown'] as const;
export type WallForm = (typeof WALL_FORMS)[number];

type Point = readonly [x: number, y: number];

/** One wall's part of a stretch of cave. */
export interface Passage {
  from: number;
  to: number;
  depth: number;
  /** The most it may come in, for the way past it to stay as high as it should
   * be. What sticks out by turns may come further. */
  most: number;
  /** Where something sticks out of the wall here. */
  spikes: number[];
}

export interface FormTools {
  /** One wall, as corners from left to right; two at the same x are a sheer
   * face. */
  wall(passages: readonly Passage[], width: number): Point[];
  /** The closed outline of a thing that hangs in the open, in world units. */
  island(cx: number, cy: number, rx: number, ry: number): Point[];
}

type Random = () => number;

const ease = (t: number) => t * t * (3 - 2 * t);
/** No wall is thinner, in tiles: a painter thickens anything less. */
const THINNEST = 1.6;
const THINNEST_BUILT = 1.5;
/** How much of a stretch is spent coming to its depth, and leaving it. */
const TURN = 0.26;

/** Where a wall goes from one stretch's depth to the next one's. It always draws
 * back before the seam between them and comes forward after it, so that roof and
 * floor are never both far in on the way from one to the other. */
function turns(passages: readonly Passage[]) {
  return passages.slice(1).map((next, n) => {
    const last = passages[n]!;
    const forward = next.depth > last.depth;
    return {
      from: forward ? next.from : last.to - (last.to - last.from) * TURN,
      to: forward ? next.from + (next.to - next.from) * TURN : next.from,
      was: last.depth,
      is: next.depth,
    };
  });
}

/** The depth a wall is meant to have at each x, without any shape of its own. */
function course(passages: readonly Passage[], bend: (t: number) => number) {
  const all = turns(passages);
  return (x: number): number => {
    let depth = passages[0]!.depth;
    for (const turn of all) {
      if (x <= turn.from) break;
      depth =
        turn.was +
        (turn.is - turn.was) * bend(Math.min(1, (x - turn.from) / (turn.to - turn.from)));
    }
    return depth;
  };
}

/** The most a wall may come in at each x. */
const limit = (passages: readonly Passage[]) => (x: number) =>
  (passages.find(({ to }) => x < to) ?? passages.at(-1)!).most;

// ------------------------------------------------------------------- built

/** Everything built lies on a grid of half tiles. */
const GRID = TILE / 2;
const half = (v: number) => Math.round(v * 2) / 2;

function built(next: Random): FormTools {
  // One cave is square all through, another has its corners cut off.
  const cut = next() < 0.5 ? 0 : 0.5;
  // Long plates with few joints, or many short blocks.
  const plate = next() < 0.5 ? 6 : 4;
  // All of its pillars are of one make.
  const wide = (1 + Math.floor(next() * 2) * 0.5) * TILE;
  const footed = next() < 0.6;

  /** Runs of one depth each, as corners. */
  const corners = (runs: readonly { from: number; to: number; depth: number }[]): Point[] => {
    const line: [number, number][] = [];
    // How much is cut off the corner between a run and the next.
    const off = runs.map((run, n) => {
      const after = runs[n + 1];
      if (!after) return 0;
      const step = Math.abs(after.depth - run.depth);
      const short = Math.min(run.to - run.from, after.to - after.from) / TILE;
      if (step < 1 || short < 1.5) return 0;
      return cut * (step >= 2 && short >= 2.5 ? 2 : 1);
    });
    for (const [n, { from, to, depth }] of runs.entries()) {
      // Of two runs it is the deeper one whose corner stands out.
      const start = n > 0 && depth > runs[n - 1]!.depth ? off[n - 1]! : 0;
      const end = n + 1 < runs.length && depth > runs[n + 1]!.depth ? off[n]! : 0;
      line.push([from, depth - start]);
      if (start) line.push([from + start * TILE, depth]);
      if (end) line.push([to - end * TILE, depth]);
      line.push([to, depth - end]);
    }
    return line;
  };

  return {
    wall(passages, width) {
      const cells = new Float32Array(Math.ceil(width / GRID) + 1);
      const fill = (from: number, to: number, depth: number) => {
        const end = Math.min(cells.length, Math.round(to / GRID));
        for (let n = Math.max(0, Math.round(from / GRID)); n < end; n++) cells[n] = depth;
      };
      // Flat through each stretch, and between two of them up or down in stairs.
      const most = new Float32Array(cells.length);
      for (const passage of passages) {
        fill(passage.from, passage.to, half(passage.depth));
        most.fill(Math.floor(passage.most * 2) / 2, Math.round(passage.from / GRID));
      }
      for (const { from, to, was, is } of turns(passages)) {
        const rise = half(is) - half(was);
        const steps = Math.max(1, Math.round(Math.abs(rise) / (1.5 + next() * 1.5)));
        for (let n = 0; n < steps; n++) {
          const at = (part: number) => from + ((to - from) * part) / steps;
          fill(at(n), at(n + 1), half(half(was) + (rise * (n + (is > was ? 1 : 0))) / steps));
        }
      }
      // The plates it is made of do not all lie level, and some carry a block, or
      // a row of them: nothing looks as much made as what comes again and again.
      for (let x = passages[0]!.from; x < width;) {
        const long = plate + Math.floor(next() * 4);
        const pick = next();
        const off = pick < 0.55 ? 0 : pick < 0.75 ? 0.5 : pick < 0.92 ? -0.5 : 1;
        const start = Math.round(x / GRID);
        const end = Math.min(cells.length, start + long * 2);
        const row = next();
        const high = next() < 0.5 ? 0.5 : 1;
        // Only where the wall is level: a stair keeps its own steps.
        const depth = cells[start]!;
        if (cells.subarray(start, end).every((cell) => cell === depth)) {
          for (let n = start; n < end; n++) cells[n] = Math.max(THINNEST_BUILT, depth + off);
          if (off <= 0 && row < 0.3)
            for (let n = start + 2; n + 2 < end; n += 4) cells.fill(depth + off + high, n, n + 2);
          else if (off <= 0 && row < 0.5) {
            const wide = 2 + Math.floor(next() * 3);
            const at = start + Math.floor((end - start - wide) / 2);
            cells.fill(depth + off + high, at, at + wide);
          }
        }
        x += long * TILE;
      }
      for (const [n, depth] of cells.entries()) cells[n] = Math.min(depth, most[n]!);
      // Pillars standing up and blocks hanging down, each on a wider foot.
      for (const { depth, spikes } of passages)
        for (const spike of spikes) {
          const x = Math.round(spike / GRID) * GRID;
          const long = half(depth + 3 + next());
          if (footed) fill(x - wide - TILE, x + wide + TILE, half(depth) + 1);
          fill(x - wide, x + wide, long);
        }
      // What is left half a tile wide between two of these is no plate of its own.
      for (let n = 1; n + 1 < cells.length; n++)
        if (cells[n] !== cells[n - 1] && cells[n] !== cells[n + 1])
          cells[n] = Math.min(cells[n - 1]!, cells[n + 1]!);
      const runs: { from: number; to: number; depth: number }[] = [];
      for (const [n, depth] of cells.entries()) {
        const last = runs.at(-1);
        if (last?.depth === depth) last.to = (n + 1) * GRID;
        else runs.push({ from: n * GRID, to: (n + 1) * GRID, depth });
      }
      return corners(runs);
    },
    island(cx, cy, rx, ry) {
      // A long block with a shorter one on top and another below it, which is
      // often the same again.
      const grid = (v: number) => Math.round(v / GRID) * GRID;
      const [w, h] = [grid(rx), grid(ry * 0.62)];
      const side = (centred: boolean): [number, number, number] => {
        const long = grid(rx * (0.35 + next() * 0.3));
        const at = centred ? 0 : grid((next() - 0.5) * (w - long) * 1.2);
        return [at - long, at + long, grid(ry) + (next() < 0.5 ? 0 : GRID)];
      };
      const same = next() < 0.5;
      const [a, b, up] = side(same);
      const [c, d, down] = same ? [a, b, up] : side(false);
      const c0 = cut * TILE;
      const shape: Point[] = [
        [-w, -h + c0],
        [-w + c0, -h],
        [a, -h],
        [a, -up],
        [b, -up],
        [b, -h],
        [w - c0, -h],
        [w, -h + c0],
        [w, h - c0],
        [w - c0, h],
        [d, h],
        [d, down],
        [c, down],
        [c, h],
        [-w + c0, h],
        [-w, h - c0],
      ];
      return shape.map(([x, y]): Point => [cx + x, cy + y]);
    },
  };
}

// ------------------------------------------------------------------ jagged

function jagged(next: Random): FormTools {
  return {
    wall(passages, width) {
      const depth = course(passages, (t) => Math.max(0, Math.min(1, t * 1.6 - 0.3)));
      const most = limit(passages);
      const spikes = passages.flatMap((passage) => passage.spikes);
      const line: [number, number][] = [];
      // Long faces that slant out and short steep ones that fall back, as broken
      // crystal lies. Which way they lean changes now and then.
      let leans = next() < 0.5;
      for (let x = -TILE, out = leans; x < width + 4 * TILE; out = !out) {
        const far = out ? 0.3 + next() * 0.55 : -0.25 - next() * 0.45;
        line.push([x, Math.max(THINNEST, Math.min(depth(x) + far, most(x)))]);
        if (!out && next() < 0.2) leans = !leans;
        x += (out === leans ? 0.45 + next() * 0.7 : 1.6 + next() * 3.2) * TILE;
      }
      // Shards lean, and most have a small one at their foot.
      for (const x of spikes) {
        const lean = (next() - 0.5) * 1.5 * TILE;
        const tip = depth(x) + 3.2 + next();
        const shard = (
          at: number,
          long: number,
          wide: number,
          over: number,
        ): [number, number][] => [
          [at - wide, depth(at) - 0.1],
          [at + over, long],
          [at + wide, depth(at) - 0.1],
        ];
        const wide = (1 + next() * 0.4) * TILE;
        const small = next() < 0.5 ? -1 : 1;
        const beside = shard(
          x + small * (wide + 0.75 * TILE),
          depth(x) + 1.3 + next() * 0.6,
          0.75 * TILE,
          lean * 0.3,
        );
        const main = shard(x, tip, wide, lean);
        const all = small < 0 ? [...beside, ...main] : [...main, ...beside];
        const [from, to] = [all[0]![0], all.at(-1)![0]];
        const rest = line.filter(([at]) => at < from || at > to);
        line.splice(0, line.length, ...rest, ...all);
        line.sort((a, b) => a[0] - b[0]);
      }
      return line;
    },
    island(cx, cy, rx, ry) {
      const shape: Point[] = [];
      // Two sharp ends, and a few uneven corners above and below.
      for (const side of [-1, 1]) {
        shape.push([side * rx * 1.08, side * ry * (next() - 0.5) * 0.7]);
        const corners = 3 + Math.floor(next() * 2);
        for (let n = 1; n <= corners; n++) {
          const along = 1 - (2 * (n - 0.5 + (next() - 0.5) * 0.5)) / corners;
          const high = ry * (1.05 - 0.35 * Math.abs(along)) * (0.75 + next() * 0.4);
          shape.push([side * rx * along, side * high]);
        }
      }
      return shape.map(([x, y]): Point => [cx + x, cy + y]);
    },
  };
}

// ------------------------------------------------------------------- grown

function grown(next: Random): FormTools {
  return {
    wall(passages, width) {
      const depth = course(passages, ease);
      const most = limit(passages);
      const bulges: { at: number; wide: number; foot: number; high: number; power: number }[] = [];
      for (let x = -TILE * 2; x < width + TILE * 2;) {
        const steep = Math.abs(depth(x + TILE * 2) - depth(x)) > 0.8;
        const wide = (0.9 + next() * next() * (steep ? 0.4 : 3)) * TILE;
        const at = x + wide;
        // On a slope each stands on its own height, one above the other.
        const rise = Math.abs(depth(at + wide) - depth(at - wide)) / 2;
        const high = 0.35 + (wide / TILE) * 0.34 + rise;
        const top = Math.min(depth(at) - 0.15 + (wide / TILE) * 0.34, most(x), most(at + wide));
        bulges.push({ at, wide, foot: top - high, high, power: 2 });
        // They overlap a little, so they meet in creases and not in gaps.
        x += wide * 1.86;
      }
      for (const x of passages.flatMap((passage) => passage.spikes)) {
        const side = next() < 0.5 ? -1 : 1;
        const wide = (0.95 + next() * 0.3) * TILE;
        const foot = depth(x) - 0.5;
        bulges.push(
          { at: x, wide, foot, high: 3.3 + next(), power: 3.4 },
          { at: x + side * wide * 1.5, wide: wide * 0.8, foot, high: 1.7 + next() * 0.8, power: 3 },
        );
      }
      const line: [number, number][] = [];
      for (let x = 0; x <= width; x += 2) {
        let out = THINNEST - 0.2;
        for (const { at, wide, foot, high, power } of bulges) {
          const u = Math.abs(x - at) / wide;
          if (u < 1) out = Math.max(out, foot + high * Math.sqrt(1 - u ** power));
        }
        line.push([x, out]);
      }
      return line;
    },
    island(cx, cy, rx, ry) {
      // A row of balls, the biggest in the middle.
      const count = 4 + Math.floor(next() * 2);
      const balls = Array.from({ length: count }, (_, n) => {
        const along = (n / (count - 1)) * 2 - 1;
        return {
          x: along * rx * 0.74,
          y: (next() - 0.5) * ry * 0.5,
          w: (rx / count) * 1.5,
          h: ry * (1.05 - 0.4 * along * along) * (0.9 + next() * 0.15),
        };
      });
      const edge = (side: -1 | 1): Point[] => {
        const line: Point[] = [];
        const left = Math.min(...balls.map((ball) => ball.x - ball.w));
        const right = Math.max(...balls.map((ball) => ball.x + ball.w));
        for (let n = 0; n <= 90; n++) {
          // Closer together at the two ends, where the outline turns.
          const x = left + (right - left) * (0.5 - 0.5 * Math.cos((n / 90) * Math.PI));
          let far = -Infinity;
          for (const ball of balls) {
            const u = (x - ball.x) / ball.w;
            if (Math.abs(u) <= 1.0001)
              far = Math.max(far, side * ball.y + ball.h * Math.sqrt(Math.max(0, 1 - u * u)));
          }
          line.push([cx + x, cy + side * far]);
        }
        return line;
      };
      return [...edge(-1), ...edge(1).reverse()];
    },
  };
}

export const FORMS = { built, jagged, grown } satisfies Record<
  Exclude<WallForm, 'rock'>,
  (next: Random) => FormTools
>;

/** A wall's corners as the depth of its rock at each unit of the cave, in
 * units. */
export function depths(line: readonly Point[], width: number): Float32Array {
  let at = 0;
  return Float32Array.from({ length: width }, (_, x) => {
    while (at < line.length && line[at]![0] <= x) at++;
    const a = line[Math.max(0, at - 1)]!;
    const b = line[Math.min(line.length - 1, at)]!;
    const part = b[0] === a[0] ? 0 : Math.max(0, Math.min(1, (x - a[0]) / (b[0] - a[0])));
    return (a[1] + (b[1] - a[1]) * part) * TILE;
  });
}

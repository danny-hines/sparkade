// Pulls the walls of a painted ground to where its plan has them. Painters keep
// a plan's every wall and drop, but like the fronts of walls taller than they
// were drawn, often by a whole step, and the hero then walks over their feet:
// the fault of nearly every ground that used to be thrown away. Such a front is
// squeezed up to its line, into the plain top of its wall, and the floor below
// it is drawn out to meet it.
import sharp from 'sharp';
import {
  GOOD_GROUND,
  GROUND_SIZE,
  K,
  cutGround,
  kinds,
  type CutGround,
  type GroundPlan,
} from './adventure2-grounds';
import { UnusablePaintingError } from './shooter2-raster';

const px = (units: number) => Math.round(units * K);
/** How far below its line the foot of a front is looked for, and above it. */
const [BELOW, ABOVE] = [px(24), px(4)];
/** How much of a wall above its foot takes the squeezing, and how much floor
 * below it the stretching, where nothing else stands closer. */
const [SQUEEZED, STRETCHED] = [px(36), px(80)];
/** How far to each side a front is looked at to find its foot. */
const [NEAR, WIDE] = [px(5), px(26)];
/** How near to the next line it is no longer looked for. */
const SPARE = px(5);
/** The least difference between a wall and its floor, of 441, and the part of
 * the greatest one that still counts: below a dark front comes its paler foot. */
const [PLAIN, SHARE] = [24, 0.6];
/** How far to its sides a shift is evened out, at a line and out on a floor. */
const [LEAST_SOFT, MOST_SOFT] = [px(2), px(20)];
/** A foot this close to its line is where it belongs. */
const CLOSE = px(2.5);

const median = (list: number[]): number =>
  list.sort((a, b) => a - b)[Math.floor(list.length / 2)] ?? 0;

/** Where the feet of the walls are, below their lines in a plan: for each
 * column, how far at each line (plan pixels). */
function slides(plan: GroundPlan, seen: Buffer): Map<number, number>[] {
  const { w, h } = plan;
  const kind = kinds(plan);
  const columns = Array.from({ length: w }, () => new Map<number, number>());
  const done = new Uint8Array(w * h);
  const foot = (x: number, y: number) =>
    y >= 0 && y < h - 1 && kind[y * w + x] === 1 && kind[(y + 1) * w + x] !== 1;
  for (let y0 = 0; y0 < h - 1; y0++)
    for (let x0 = 0; x0 < w; x0++) {
      if (!foot(x0, y0) || done[y0 * w + x0]) continue;
      // One foot of wall, followed to the right as it wanders.
      const line: number[] = [];
      for (let [x, y] = [x0, y0]; x < w; x++) {
        const next = [0, 1, -1, 2, -2].map((by) => y + by).find((at) => foot(x, at));
        if (next === undefined || done[next * w + x]) break;
        y = next;
        done[y * w + x] = 1;
        line.push(y);
      }
      // Beside a drop it cannot be told from the drop's own side.
      const known = line.map((y, n) => {
        if (kind[(y + 1) * w + x0 + n] !== 0) return null;
        const colour = (k: number) => {
          const sum = [0, 0, 0];
          let all = 0;
          for (let m = Math.max(0, n - NEAR); m <= Math.min(line.length - 1, n + NEAR); m++) {
            const i = (Math.max(0, Math.min(h - 1, line[m]! + k)) * w + x0 + m) * 3;
            for (let c = 0; c < 3; c++) sum[c]! += seen[i + c]!;
            all++;
          }
          return sum.map((v) => v / all);
        };
        const colours = Array.from({ length: ABOVE + BELOW + 6 }, (_, i) => colour(i - ABOVE - 2));
        // Not past the floor below it: the next line there is another one's.
        let deep = 1;
        while (deep < BELOW + SPARE && y + deep + 1 < h && kind[(y + deep + 1) * w + x0 + n] === 0)
          deep++;
        const looked = Math.max(ABOVE + 1, ABOVE + Math.min(BELOW, deep - SPARE) + 1);
        const jumps = Array.from({ length: looked }, (_, i) =>
          Math.hypot(...colours[i]!.map((v, c) => v - colours[i + 5]![c]!)),
        );
        const enough = Math.max(PLAIN, SHARE * Math.max(...jumps));
        // The lowest plain step down, at its steepest.
        let at = jumps.length - 1;
        while (at >= 0 && jumps[at]! < enough) at--;
        while (at > 0 && jumps[at - 1]! > jumps[at]!) at--;
        return at < 0 ? null : at - ABOVE;
      });
      line.forEach((y, n) => {
        const around = known.slice(Math.max(0, n - WIDE), n + WIDE + 1).filter((v) => v !== null);
        const by = around.length ? median(around) : 0;
        if (Math.abs(by) > CLOSE) columns[x0 + n]!.set(y, by);
      });
    }
  return columns;
}

/** The painting with its walls' feet on their lines; the painting itself when
 * they already are. */
export async function straightened(painting: Buffer, plan: GroundPlan): Promise<Buffer> {
  const { w, h } = plan;
  const kind = kinds(plan);
  const seen = await sharp(painting)
    .resize(w, h, { fit: 'fill' })
    .removeAlpha()
    .blur(0.8)
    .raw()
    .toBuffer();
  const columns = slides(plan, seen);
  if (!columns.some((column) => column.size)) return painting;

  // How far below itself each pixel of the plan is found in the painting.
  const off = new Float32Array(w * h);
  columns.forEach((column, x) => {
    // Every line in the column stays where it is, but for the feet that slid.
    const pins: [y: number, by: number][] = [[0, 0]];
    const pin = (y: number, by: number) => {
      const last = pins.at(-1)!;
      if (y > last[0]) pins.push([y, by]);
    };
    const lines: number[] = [];
    for (let y = 0; y < h - 1; y++) if (kind[y * w + x] !== kind[(y + 1) * w + x]) lines.push(y);
    lines.forEach((y, n) => {
      const by = column.get(y) ?? 0;
      if (by) pin(Math.max((lines[n - 1] ?? 0) + 1, y - SQUEEZED), 0);
      pin(y, by);
      // Never past the next line, nor so far that the floor would turn over.
      if (by) pin(Math.min((lines[n + 1] ?? h - 1) - 1, y + STRETCHED), 0);
    });
    pin(h - 1, 0);
    for (let n = 1; n < pins.length; n++) {
      const [[y0, a], [y1, b]] = [pins[n - 1]!, pins[n]!];
      for (let y = y0; y <= y1; y++) off[y * w + x] = a + ((b - a) * (y - y0)) / (y1 - y0);
    }
  });
  // Softened to the sides, so that nothing tears where one wall ends: a little
  // at a line, more the farther out on the floor.
  const soft = new Float32Array(w * h);
  const since = new Uint16Array(w);
  const sums = new Float64Array(w + 1);
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) sums[x + 1] = sums[x]! + off[row + x]!;
    for (let start = 0, end = 0; start < w; start = end) {
      while (end < w && kind[row + end] === kind[row + start]) end++;
      for (let x = start; x < end; x++) {
        since[x] = y && kind[row - w + x] === kind[row + x] ? since[x]! + 1 : 0;
        const side = LEAST_SOFT + Math.min(MOST_SOFT, since[x]! >> 1);
        const [from, to] = [Math.max(start, x - side), Math.min(end, x + side + 1)];
        soft[row + x] = (sums[to]! - sums[from]!) / (to - from);
      }
    }
  }

  const { width: W, height: H } = GROUND_SIZE;
  const from = await sharp(painting).resize(W, H, { fit: 'fill' }).removeAlpha().raw().toBuffer();
  const to = Buffer.alloc(W * H * 3);
  const scale = H / h;
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const [px0, py0] = [Math.floor(x / scale), Math.floor(y / scale)];
      const here = py0 * w + px0;
      const [right, down] = [px0 < w - 1 ? 1 : 0, py0 < h - 1 ? w : 0];
      const [u, v] = [x / scale - px0, y / scale - py0];
      const by =
        (soft[here]! * (1 - u) + soft[here + right]! * u) * (1 - v) +
        (soft[here + down]! * (1 - u) + soft[here + down + right]! * u) * v;
      const at = Math.max(0, Math.min(H - 1.001, y + by * scale));
      const [row, part] = [Math.floor(at), at % 1];
      const [i, a] = [(y * W + x) * 3, (row * W + x) * 3];
      for (let c = 0; c < 3; c++)
        to[i + c] = from[a + c]! * (1 - part) + from[a + W * 3 + c]! * part + 0.5;
    }
  return sharp(to, { raw: { width: W, height: H, channels: 3 } })
    .png({ compressionLevel: 1 })
    .toBuffer();
}

/** `cutGround` with the walls pulled straight first, and the painting it came
 * of. One that only got worse by it is taken as it was painted. */
export async function straightGround(
  painting: Buffer,
  mine: GroundPlan,
  other: GroundPlan | null,
  rows?: number,
): Promise<CutGround & { painting: Buffer }> {
  const cut = async (one: Buffer) => ({
    ...(await cutGround(one, mine, other, rows)),
    painting: one,
  });
  const pulled = await straightened(painting, mine);
  if (pulled === painting) return cut(painting);
  const best = await cut(pulled).catch((error: unknown) => {
    if (error instanceof UnusablePaintingError) return null;
    throw error;
  });
  if (best && best.cost <= GOOD_GROUND) return best;
  const plain = await cut(painting).catch((error: unknown) => {
    if (best && error instanceof UnusablePaintingError) return best;
    throw error;
  });
  return best && best.cost <= plain.cost ? best : plain;
}

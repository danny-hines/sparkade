// Shooter V2 lab: the painted pose sheets cut into the game's roll frames.
//
//   npx tsx scripts/shooter2-roll-pack.mts --guide <dir of shooter2-roll-guide>
//       --out <file.png> [--height <ship height in canvas pixels>] <sheet.png> ...
//
// Every painted frame is held against its guide's outline, as painted and
// mirrored (a painter sometimes draws the ship leaning the other way: the
// mirror image is then the right frame). Of the sheets that needed the fewest
// frames mirrored, the one whose worst frame fits best is packed as one row of nine frames, each lined up with its guide. No model
// calls.
import { join, resolve } from 'node:path';
import sharp from 'sharp';
import { maskGeneratedFighterPose } from '../packages/server/src/assets/fighter-pose';

const CW = 512;
const CH = 768;
const FRAMES = 9;
const args = process.argv.slice(2);
const taken = new Set<number>();
const arg = (name: string) => {
  const at = args.indexOf(`--${name}`);
  if (at < 0) return undefined;
  taken.add(at).add(at + 1);
  return args[at + 1];
};
const guideDir = resolve(arg('guide')!);
const out = resolve(arg('out')!);
const shipHeight = Number(arg('height') ?? 104);
const sheets = args.filter((_, i) => !taken.has(i));

type Cell = { data: Buffer; mask: Uint8Array };
const guides = await Promise.all(
  Array.from({ length: FRAMES }, async (_, n) => {
    const { data } = await sharp(join(guideDir, `angle-${n}.png`))
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    return Uint8Array.from({ length: CW * CH }, (_, p) => (data[p * 4 + 3]! > 128 ? 1 : 0));
  }),
);

/** The nine ships of a painted sheet: each connected shape goes to the cell
 * its middle lies in, so a wing tip that strays over a cell's edge is kept. */
async function cut(path: string): Promise<Cell[]> {
  const { data, width, height } = await maskGeneratedFighterPose(
    await sharp(path).png().toBuffer(),
    { removeGreenSpill: true },
  );
  const label = new Int32Array(width * height).fill(-1);
  const cells: Cell[] = Array.from({ length: FRAMES }, () => ({
    data: Buffer.alloc(CW * CH * 4),
    mask: new Uint8Array(CW * CH),
  }));
  for (let start = 0; start < label.length; start++) {
    if (label[start] !== -1 || data[start * 4 + 3]! < 100) continue;
    const shape = [start];
    label[start] = start;
    let sx = 0;
    let sy = 0;
    for (let k = 0; k < shape.length; k++) {
      const p = shape[k]!;
      const x = p % width;
      const y = (p - x) / width;
      sx += x;
      sy += y;
      for (const [dx, dy] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ] as const) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
        const q = ny * width + nx;
        if (label[q] !== -1 || data[q * 4 + 3]! < 100) continue;
        label[q] = start;
        shape.push(q);
      }
    }
    if (shape.length < 400) continue;
    const col = Math.min(4, Math.floor(sx / shape.length / CW));
    const row = Math.min(1, Math.floor(sy / shape.length / CH));
    const cell = cells[row * 5 + col];
    if (!cell) continue;
    for (const p of shape) {
      const x = (p % width) - col * CW;
      const y = Math.floor(p / width) - row * CH;
      if (x < 0 || y < 0 || x >= CW || y >= CH) continue;
      data.copy(cell.data, (y * CW + x) * 4, p * 4, p * 4 + 4);
      cell.mask[y * CW + x] = 1;
    }
  }
  return cells;
}

/** How well a painted outline fits its guide (shared over covered), at the
 * small shift where it fits best. */
function fit(mask: Uint8Array, guide: Uint8Array, mirror: boolean) {
  let best = { score: 0, dx: 0, dy: 0 };
  const at = (dx: number, dy: number, step: number) => {
    let both = 0;
    let any = 0;
    for (let y = 0; y < CH; y += step)
      for (let x = 0; x < CW; x += step) {
        const px = (mirror ? CW - 1 - x : x) - (mirror ? -dx : dx);
        const py = y - dy;
        const a = px >= 0 && py >= 0 && px < CW && py < CH ? mask[py * CW + px]! : 0;
        const b = guide[y * CW + x]!;
        if (a && b) both++;
        if (a || b) any++;
      }
    return any ? both / any : 0;
  };
  for (let dy = -24; dy <= 24; dy += 6)
    for (let dx = -48; dx <= 48; dx += 6) {
      const score = at(dx, dy, 6);
      if (score > best.score) best = { score, dx, dy };
    }
  const rough = best;
  best = { ...rough, score: 0 };
  for (let dy = rough.dy - 5; dy <= rough.dy + 5; dy++)
    for (let dx = rough.dx - 5; dx <= rough.dx + 5; dx++) {
      const score = at(dx, dy, 3);
      if (score > best.score) best = { score, dx, dy };
    }
  return best;
}

const judged = [];
for (const path of sheets) {
  const cells = await cut(resolve(path));
  const frames = cells.map((cell, n) => {
    const plain = fit(cell.mask, guides[n]!, false);
    const mirrored = fit(cell.mask, guides[n]!, true);
    // Level and upside-down frames are symmetrical: never mirrored.
    return mirrored.score > plain.score + 0.02 && n % 8 !== 0
      ? { ...mirrored, mirror: true }
      : { ...plain, mirror: false };
  });
  const worst = Math.min(...frames.map((f) => f.score));
  console.log(
    `${path.split('/').at(-1)}: ${frames.map((f) => `${f.score.toFixed(2)}${f.mirror ? 'm' : ''}`).join(' ')}  worst ${worst.toFixed(2)}`,
  );
  judged.push({
    path,
    cells,
    frames,
    worst,
    mirrored: frames.filter((f) => f.mirror).length + (worst < 0.55 ? 9 : 0),
  });
}
judged.sort((a, b) => a.mirrored - b.mirrored || b.worst - a.worst);
const only = judged[0]!;
console.log(`packed ${only.path.split('/').at(-1)}`);

const guideRows = guides[0]!;
let top = CH;
let bottom = 0;
for (let y = 0; y < CH; y++)
  if (guideRows.subarray(y * CW, y * CW + CW).includes(1)) {
    top = Math.min(top, y);
    bottom = y;
  }
const scale = shipHeight / (bottom - top + 1);
const w = Math.round((CW * scale) / 2) * 2;
const h = Math.round((CH * scale) / 2) * 2;
const strip = await Promise.all(
  only.cells.map(async (cell, n) => {
    const { mirror, dx, dy } = only.frames[n]!;
    const placed = Buffer.alloc(CW * CH * 4);
    for (let y = 0; y < CH; y++)
      for (let x = 0; x < CW; x++) {
        const px = mirror ? CW - 1 - x + dx : x - dx;
        const py = y - dy;
        if (px < 0 || py < 0 || px >= CW || py >= CH) continue;
        cell.data.copy(placed, (y * CW + x) * 4, (py * CW + px) * 4, (py * CW + px) * 4 + 4);
      }
    return {
      input: await sharp(placed, { raw: { width: CW, height: CH, channels: 4 } })
        .resize(w, h, { fit: 'fill', kernel: 'lanczos3' })
        .png()
        .toBuffer(),
      left: n * w,
      top: 0,
    };
  }),
);
await sharp({
  create: { width: w * FRAMES, height: h, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } },
})
  .composite(strip)
  .png()
  .toFile(out);
console.log(`${out}: nine ${w}x${h} frames`);

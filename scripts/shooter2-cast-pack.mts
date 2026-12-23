// Shooter V2 lab: the painted enemies, pickups, shots, blasts and boss cut out
// and packed as the game loads them.
//
//   npx tsx scripts/shooter2-cast-pack.mts --cast <png> --pickups <png> --glows <png>
//       --blast <png> --boss <png>[,<png>...] --out <dir>
//       [--fleets <level>=<png>=<the sixth craft>,...] [--mine <png>]
//       [--lightning <png>] [--wisps <png>]
//
// A fleet is a later level's own six craft: the first five stand in for the
// usual ones there (`level2/tank`), the sixth is new and goes by its own name.
// The boss pictures are its stages, whole first; each later one is a painting
// over the first, so they are cut to one common box. Writes cast.webp (one
// atlas), cast.json and boss-<n>.webp. No model calls.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import sharp from 'sharp';
import { maskGeneratedFighterPose } from '../packages/server/src/assets/fighter-pose';

/** Canvas pixels to a world unit. */
const SCALE = 2;
/** Drawn sizes in world units, before the game's own craft size: the side of a
 * square as large as the box around the craft, so a wide one and a long one of
 * the same kind come out equally big. */
const CRAFT = {
  popcorn: 33,
  weaver: 37,
  tank: 53,
  turret: 46,
  kamikaze: 39,
  pod: 34,
  minelayer: 48,
  lancer: 50,
} as const;
type Craft = keyof typeof CRAFT;
const FIVE: Craft[] = ['popcorn', 'weaver', 'tank', 'turret', 'kamikaze'];
const PICKUPS = [
  ['spread', 26],
  ['rapid', 26],
  ['shield', 26],
  ['bomb', 26],
  ['missile', 11],
] as const;
const GLOWS = [
  ['bolt', 9],
  ['drop', 12],
  ['wave', 46],
  ['shot', 18],
  ['heavy', 28],
  ['flame', 13],
] as const;
const BLAST = 84;
const BOSS_W = 218;
const MINE = 25;
/** Lightning runs the whole height of the screen and a little past it. */
const STRIKE_H = 316;
const WISP_W = 180;

const args = process.argv.slice(2);
const arg = (name: string) => {
  const at = args.indexOf(`--${name}`);
  if (at < 0) throw new Error(`--${name} is missing`);
  return args[at + 1]!;
};
const given = (name: string) => (args.includes(`--${name}`) ? arg(name) : null);
const out = resolve(arg('out'));
mkdirSync(out, { recursive: true });

interface Raster {
  data: Buffer;
  w: number;
  h: number;
}
interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

async function green(path: string): Promise<Raster> {
  const { data, width, height } = await maskGeneratedFighterPose(
    await sharp(resolve(path)).png().toBuffer(),
    { removeGreenSpill: true },
  );
  return { data, w: width, h: height };
}

/** Light painted on black: how bright a pixel is becomes how solid it is. */
async function light(path: string): Promise<Raster> {
  const { data, info } = await sharp(resolve(path))
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  for (let p = 0; p < data.length; p += 4) {
    const top = Math.max(data[p]!, data[p + 1]!, data[p + 2]!);
    const alpha = Math.max(0, Math.min(1, (top - 10) / 215));
    for (let c = 0; c < 3; c++) data[p + c] = top ? Math.min(255, (data[p + c]! * 255) / top) : 0;
    data[p + 3] = Math.round(alpha * 255);
  }
  return { data, w: info.width, h: info.height };
}

/** Each connected shape goes to the cell its middle lies in. */
function cells(raster: Raster, cols: number, rows: number, solid: number, least: number): Raster[] {
  const { data, w, h } = raster;
  const seen = new Uint8Array(w * h);
  const found = Array.from({ length: cols * rows }, () => ({
    data: Buffer.alloc(w * h * 4),
    w,
    h,
  }));
  for (let start = 0; start < seen.length; start++) {
    if (seen[start] || data[start * 4 + 3]! < solid) continue;
    const shape = [start];
    seen[start] = 1;
    let sx = 0;
    let sy = 0;
    for (let k = 0; k < shape.length; k++) {
      const p = shape[k]!;
      const x = p % w;
      const y = (p - x) / w;
      sx += x;
      sy += y;
      if (x > 0) visit(p - 1);
      if (x < w - 1) visit(p + 1);
      if (y > 0) visit(p - w);
      if (y < h - 1) visit(p + w);
    }
    if (shape.length < least) continue;
    const col = Math.min(cols - 1, Math.floor((sx / shape.length / w) * cols));
    const row = Math.min(rows - 1, Math.floor((sy / shape.length / h) * rows));
    const to = found[row * cols + col]!;
    for (const p of shape) data.copy(to.data, p * 4, p * 4, p * 4 + 4);
    function visit(q: number): void {
      if (seen[q] || data[q * 4 + 3]! < solid) return;
      seen[q] = 1;
      shape.push(q);
    }
  }
  return found;
}

function bounds({ data, w, h }: Raster, solid: number): Box {
  const box = { left: w, top: h, right: 0, bottom: 0 };
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      if (data[(y * w + x) * 4 + 3]! >= solid) {
        box.left = Math.min(box.left, x);
        box.right = Math.max(box.right, x + 1);
        box.top = Math.min(box.top, y);
        box.bottom = Math.max(box.bottom, y + 1);
      }
  if (box.right <= box.left) throw new Error('an expected object is missing from its cell');
  return box;
}

async function shrink(raster: Raster, box: Box, width: number): Promise<Raster> {
  const w = Math.round(width / 2) * 2;
  const h = Math.round(((box.bottom - box.top) * w) / (box.right - box.left) / 2) * 2;
  const { data } = await sharp(raster.data, {
    raw: { width: raster.w, height: raster.h, channels: 4 },
  })
    .extract({
      left: box.left,
      top: box.top,
      width: box.right - box.left,
      height: box.bottom - box.top,
    })
    .resize(w, h, { fit: 'fill', kernel: 'lanczos3' })
    .raw()
    .toBuffer({ resolveWithObject: true });
  return { data, w, h };
}

const frames: { name: string; raster: Raster }[] = [];
async function take(
  sheet: Raster,
  names: readonly (readonly [string, number])[],
  solid: number,
): Promise<void> {
  const found = cells(sheet, 3, 2, solid, 200);
  for (const [n, [name, width]] of names.entries())
    frames.push({
      name,
      raster: await shrink(found[n]!, bounds(found[n]!, solid), width * SCALE),
    });
}
async function takeCraft(path: string, names: readonly (readonly [string, Craft])[]) {
  const found = cells(await green(path), 3, 2, 100, 200);
  for (const [n, [name, craft]] of names.entries()) {
    const box = bounds(found[n]!, 100);
    const wide = Math.sqrt((box.right - box.left) / (box.bottom - box.top));
    frames.push({ name, raster: await shrink(found[n]!, box, CRAFT[craft] * wide * SCALE) });
  }
}
await takeCraft(
  arg('cast'),
  [...FIVE, 'pod' as const].map((name) => [name, name]),
);
for (const entry of given('fleets')?.split(',') ?? []) {
  const [level, path, sixth] = entry.split('=') as [string, string, Craft];
  await takeCraft(path, [
    ...FIVE.map((name) => [`${level}/${name}`, name] as const),
    [sixth, sixth],
  ]);
}
const mine = given('mine');
if (mine) {
  const raster = await green(mine);
  frames.push({ name: 'mine', raster: await shrink(raster, bounds(raster, 100), MINE * SCALE) });
}
const lightning = given('lightning');
if (lightning)
  for (const [n, bolt] of cells(await light(lightning), 3, 1, 24, 4000).entries()) {
    const box = { ...bounds(bolt, 24), top: 0, bottom: bolt.h };
    const width = ((box.right - box.left) * STRIKE_H * SCALE) / bolt.h;
    frames.push({ name: `strike${n}`, raster: await shrink(bolt, box, width) });
  }
const wisps = given('wisps');
if (wisps) {
  const sheet = await light(wisps);
  for (const n of [0, 1]) {
    const box = {
      left: 0,
      top: (n * sheet.h) / 2,
      right: sheet.w,
      bottom: ((n + 1) * sheet.h) / 2,
    };
    // Soft all through, so half the pixels do.
    frames.push({ name: `wisp${n}`, raster: await shrink(sheet, box, WISP_W * SCALE) });
  }
}
await take(await green(arg('pickups')), PICKUPS, 100);
await take(await light(arg('glows')), GLOWS, 24);

// A blast keeps its cells whole, so it grows and breaks up around one middle.
const blast = await light(arg('blast'));
for (let n = 0; n < 8; n++) {
  const side = blast.w / 4;
  const left = (n % 4) * side;
  const top = Math.floor(n / 4) * (blast.h / 2);
  frames.push({
    name: `blast${n}`,
    raster: await shrink(
      blast,
      { left, top, right: left + side, bottom: top + blast.h / 2 },
      BLAST * SCALE,
    ),
  });
}

// Shelves, tallest first.
const WIDTH = 1024;
const about: Record<string, { x: number; y: number; w: number; h: number }> = {};
let x = 2;
let y = 2;
let shelf = 0;
const placed = [...frames]
  .sort((a, b) => b.raster.h - a.raster.h)
  .map(({ name, raster }) => {
    if (x + raster.w + 2 > WIDTH) {
      x = 2;
      y += shelf + 2;
      shelf = 0;
    }
    about[name] = { x, y, w: raster.w, h: raster.h };
    const input = {
      input: raster.data,
      raw: { width: raster.w, height: raster.h, channels: 4 as const },
      left: x,
      top: y,
    };
    x += raster.w + 2;
    shelf = Math.max(shelf, raster.h);
    return input;
  });
const atlas = await sharp({
  create: {
    width: WIDTH,
    height: y + shelf + 2,
    channels: 4,
    background: { r: 0, g: 0, b: 0, alpha: 0 },
  },
})
  .composite(placed)
  .webp({ quality: 92, alphaQuality: 100 })
  .toBuffer();
writeFileSync(join(out, 'cast.webp'), atlas);

/** The strongest colour in a glow, as bright as it gets. */
function lightOf(name: string): string {
  const { data } = frames.find((frame) => frame.name === name)!.raster;
  const sum = [0, 0, 0];
  for (let p = 0; p < data.length; p += 4) {
    const top = Math.max(data[p]!, data[p + 1]!, data[p + 2]!);
    const strong = top - Math.min(data[p]!, data[p + 1]!, data[p + 2]!);
    for (let c = 0; c < 3; c++) sum[c]! += data[p + c]! * strong * (data[p + 3]! / 255);
  }
  const top = Math.max(...sum);
  return `#${sum
    .map((v) =>
      Math.round((v / top) * 255)
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`;
}

const stages = await Promise.all(arg('boss').split(',').map(green));
const boxes = stages.map((stage) => bounds(stage, 100));
const box = {
  left: Math.min(...boxes.map((b) => b.left)),
  top: Math.min(...boxes.map((b) => b.top)),
  right: Math.max(...boxes.map((b) => b.right)),
  bottom: Math.max(...boxes.map((b) => b.bottom)),
};
// Even margins about the painting's middle line, so the ship sits on it.
const side = Math.max(stages[0]!.w / 2 - box.left, box.right - stages[0]!.w / 2);
box.left = Math.max(0, Math.floor(stages[0]!.w / 2 - side));
box.right = Math.min(stages[0]!.w, Math.ceil(stages[0]!.w / 2 + side));
let size = { w: 0, h: 0 };
let core = { x: 0, y: 0 };
let bytes = atlas.length;
for (const [n, stage] of stages.entries()) {
  const small = await shrink(stage, box, BOSS_W * SCALE);
  size = { w: small.w, h: small.h };
  const webp = await sharp(small.data, { raw: { width: small.w, height: small.h, channels: 4 } })
    .webp({ quality: 92, alphaQuality: 100 })
    .toBuffer();
  bytes += webp.length;
  writeFileSync(join(out, `boss-${n}.webp`), webp);
  if (n > 0) continue;
  // The power core: the brightest, strongest-coloured round patch on the middle line.
  const r = Math.round(small.w * 0.03);
  let best = -1;
  for (let cy = r; cy < small.h - r; cy++) {
    let sum = 0;
    for (let dy = -r; dy <= r; dy++)
      for (let dx = -r; dx <= r; dx++) {
        const p = ((cy + dy) * small.w + small.w / 2 + dx) * 4;
        const [a, b, c] = [small.data[p]!, small.data[p + 1]!, small.data[p + 2]!];
        sum += Math.max(a, b, c) * 2 - Math.min(a, b, c);
      }
    if (sum > best) {
      best = sum;
      core = { x: small.w / 2, y: cy };
    }
  }
}
writeFileSync(
  join(out, 'cast.json'),
  JSON.stringify(
    {
      frames: about,
      glow: { enemy: lightOf('shot'), player: lightOf('drop') },
      boss: { ...size, core, stages: stages.length },
    },
    null,
    1,
  ),
);
console.log(
  `${frames.length} pictures in ${WIDTH}x${y + shelf + 2}, boss ${size.w}x${size.h} with its core at ${core.y}, ${(bytes / 1e3).toFixed(0)} kB`,
);

// Shooter V2 lab: tall strips of ground, each painted on from the end of the
// last, joined into one flyover and cut into pieces the game can load.
//
//   npx tsx scripts/shooter2-flyover-join.mts --out <dir> --overlap <pixels> <strip 1.png> <strip 2.png> ...
//
// Strip 1 is the bottom of the flyover (the level's start). Each next strip
// repeats the end of the one before it over its lowest `overlap` pixels; the
// two are faded into each other there, and how far apart they were is printed.
// Writes piece-<n>.webp (piece 0 is the start) and flyover.json. No model calls.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import sharp from 'sharp';

const PIECE = 1024;
const args = process.argv.slice(2);
const taken = new Set<number>();
const arg = (name: string) => {
  const at = args.indexOf(`--${name}`);
  if (at < 0) throw new Error(`--${name} is missing`);
  taken.add(at).add(at + 1);
  return args[at + 1]!;
};
const out = resolve(arg('out'));
const overlap = Number(arg('overlap'));
const strips = await Promise.all(
  args
    .filter((_, i) => !taken.has(i))
    .map(async (path) => {
      const { data, info } = await sharp(resolve(path))
        .removeAlpha()
        .raw()
        .toBuffer({ resolveWithObject: true });
      return { data, w: info.width, h: info.height, path };
    }),
);
mkdirSync(out, { recursive: true });
const W = strips[0]!.w;
const total = strips.reduce((sum, s) => sum + s.h, 0) - overlap * (strips.length - 1);
const whole = Buffer.alloc(W * total * 3);
let bottom = total;
strips.forEach((strip, n) => {
  const top = bottom - strip.h;
  let apart = 0;
  for (let y = 0; y < strip.h; y++) {
    const fromEnd = strip.h - 1 - y;
    // The middle half of the overlap fades from the old strip to the new one.
    const t = n === 0 ? 1 : Math.max(0, Math.min(1, (fromEnd - overlap * 0.25) / (overlap * 0.5)));
    const mix = t * t * (3 - 2 * t);
    for (let x = 0; x < W * 3; x++) {
      const at = (top + y) * W * 3 + x;
      const fresh = strip.data[y * W * 3 + x]!;
      if (n > 0 && fromEnd < overlap) {
        apart += Math.abs(fresh - whole[at]!);
        whole[at] = whole[at]! * (1 - mix) + fresh * mix;
      } else whole[at] = fresh;
    }
  }
  if (n > 0)
    console.log(
      `join ${n}: the two paintings are ${(apart / (overlap * W * 3)).toFixed(1)} of 255 apart`,
    );
  bottom = top + overlap;
});
let bytes = 0;
const pieces = Math.ceil(total / PIECE);
for (let n = 0; n < pieces; n++) {
  const top = Math.max(0, total - (n + 1) * PIECE);
  const height = total - n * PIECE - top;
  const webp = await sharp(whole, { raw: { width: W, height: total, channels: 3 } })
    .extract({ left: 0, top, width: W, height })
    .webp({ quality: 86 })
    .toBuffer();
  bytes += webp.length;
  writeFileSync(join(out, `piece-${n}.webp`), webp);
}
writeFileSync(
  join(out, 'flyover.json'),
  JSON.stringify({ width: W, height: total, piece: PIECE, pieces }),
);
await sharp(whole, { raw: { width: W, height: total, channels: 3 } })
  .resize({ width: 256 })
  .png()
  .toFile(join(out, '..', 'flyover-small.png'));
console.log(`${W}x${total}, ${pieces} pieces, ${(bytes / 1e6).toFixed(1)} MB`);

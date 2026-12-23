// Shooter V2 lab: the ground of a boss fight must go on for as long as the
// fight does, so its strip is made to repeat.
//
//   npx tsx scripts/shooter2-loop-in.mts input <strip.png> <overlap> <height> <out.png>
//   npx tsx scripts/shooter2-loop-in.mts join <strip.png> <overlap> <painted.png> <out dir>
//
// `input` writes the picture a painter fills in: the strip's top end at the
// bottom, the strip's bottom end at the top, flat grey between. `join` fades
// the painted piece into both ends and writes pieces plus ground.json; the
// last piece runs into the first. No model calls.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import sharp from 'sharp';

const PIECE = 1024;
const [mode, stripPath, overlapText, ...rest] = process.argv.slice(2);
const overlap = Number(overlapText);
const read = async (path: string) => {
  const { data, info } = await sharp(resolve(path))
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return { data, w: info.width, h: info.height };
};
const strip = await read(stripPath!);
const row = strip.w * 3;

if (mode === 'input') {
  const height = Number(rest[0]);
  const whole = Buffer.alloc(row * height, 128);
  strip.data.copy(whole, 0, (strip.h - overlap) * row, strip.h * row);
  strip.data.copy(whole, (height - overlap) * row, 0, overlap * row);
  await sharp(whole, { raw: { width: strip.w, height, channels: 3 } })
    .png()
    .toFile(resolve(rest[1]!));
} else {
  const patch = await read(rest[0]!);
  const out = resolve(rest[1]!);
  mkdirSync(out, { recursive: true });
  // From the top: the painted piece without its top end, then the strip. The
  // strip's own bottom end is where the piece's top end belongs.
  const total = strip.h + patch.h - 2 * overlap;
  const whole = Buffer.alloc(row * total);
  strip.data.copy(whole, (total - strip.h) * row);
  const smooth = (t: number) => t * t * (3 - 2 * t);
  const fade = (n: number) => smooth(Math.max(0, Math.min(1, (n / overlap - 0.25) * 2)));
  const apart = [0, 0];
  for (let y = 0; y < patch.h; y++) {
    // The piece's rows run from `overlap` above the picture's top (the strip's
    // bottom end, one lap on) down into the strip's top end.
    const at = (((y - overlap) % total) + total) % total;
    const fromEnd = patch.h - 1 - y;
    const mix = y < overlap ? fade(y) : fromEnd < overlap ? fade(fromEnd) : 1;
    for (let x = 0; x < row; x++) {
      const fresh = patch.data[y * row + x]!;
      const old = whole[at * row + x]!;
      if (mix < 1) apart[y < overlap ? 1 : 0]! += Math.abs(fresh - old);
      whole[at * row + x] = old * (1 - mix) + fresh * mix;
    }
  }
  console.log(
    `ends: the paintings are ${apart.map((a) => (a / (overlap * row)).toFixed(1)).join(' and ')} of 255 apart`,
  );
  const pieces = Math.ceil(total / PIECE);
  let bytes = 0;
  for (let n = 0; n < pieces; n++) {
    const top = Math.max(0, total - (n + 1) * PIECE);
    const height = total - n * PIECE - top;
    const webp = await sharp(whole, { raw: { width: strip.w, height: total, channels: 3 } })
      .extract({ left: 0, top, width: strip.w, height })
      .webp({ quality: 86 })
      .toBuffer();
    bytes += webp.length;
    writeFileSync(join(out, `ground-${n}.webp`), webp);
  }
  writeFileSync(
    join(out, 'ground.json'),
    JSON.stringify({ width: strip.w, height: total, pieces }),
  );
  // Two laps, small, to look at the ends.
  const small = await sharp(whole, { raw: { width: strip.w, height: total, channels: 3 } })
    .resize({ width: 256 })
    .png()
    .toBuffer();
  const smallH = (await sharp(small).metadata()).height!;
  await sharp({ create: { width: 256, height: smallH * 2, channels: 3, background: '#000' } })
    .composite([
      { input: small, left: 0, top: 0 },
      { input: small, left: 0, top: smallH },
    ])
    .png()
    .toFile(join(out, '..', 'ground-two-laps.png'));
  console.log(`${strip.w}x${total}, ${pieces} pieces, ${(bytes / 1e6).toFixed(1)} MB`);
}

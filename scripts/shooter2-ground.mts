// Shooter V2 lab: paints one level's flyover, strip after strip, each carried
// on from the end of the last, then joins them (shooter2-flyover-join.mts).
//
//   npx tsx scripts/shooter2-ground.mts <world.json> <level key> <out dir> --live
//
// world.json's `grounds.<level key>` holds the place and what each strip shows,
// from the start of the level to its end. Strips already painted are kept, so a
// stopped run goes on from where it was. Without --live nothing is sent.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import sharp from 'sharp';
import { Budget, paint, readKeys } from './shooter2-paint.mts';

const W = 1024;
const H = 4096;
const OVERLAP = 640;
const [worldPath, level, out] = process.argv.slice(2);
const world = JSON.parse(readFileSync(resolve(worldPath!), 'utf8')) as {
  budget: { tag: string; limitUsd: number };
  grounds: Record<string, { place: string; middle: string; sides: string; strips: string[] }>;
};
const ground = world.grounds[level!]!;
const budget = new Budget(world.budget.tag, world.budget.limitUsd);

const about = (strip: string) =>
  `Paint one very tall strip of the WORLD FAR BELOW, seen by a pilot looking STRAIGHT DOWN from high in the air, for a vertical arcade shooter. It is a map-like plan view: everything is seen from directly above, at the SAME small scale from the bottom edge to the top edge. There is no horizon, no sky, no side of any cliff or building, no vanishing point, and nothing gets smaller or paler toward the top. The world: ${ground.place} ${strip} The game's ships, enemies and bright bullets are drawn IN FRONT of this picture, so keep all of it quiet: dark to middling tones, soft low contrast, gentle broad shapes, small dim lights only, no bright white, no strong glow, no hard black outlines. Keep the middle half of the width the calmest (${ground.middle}) and put the interesting things (${ground.sides}) toward the left and right, only now and then crossing the middle. A richly detailed hand-painted digital illustration at the full resolution of this picture, with fine brushwork and smooth shading. This is NOT pixel art: no visible square pixels, no dithering, no retro game look; no photorealism or 3D rendering. Scenery only. No aircraft, airship, balloon, creature, person, face, giant object, bullet, text, letters, numbers, logo, UI, watermark, frame or border. One continuous picture filling the whole canvas edge to edge, not a collage or panels.`;

console.log(`${level}: ${ground.strips.length} strips; $${budget.spent().toFixed(3)} spent so far`);
if (!process.argv.includes('--live')) process.exit(0);
readKeys();
const strips: string[] = [];
for (const [n, shows] of ground.strips.entries()) {
  const name = `${level}-${n + 1}`;
  const target = join(resolve(out!), `${name}.png`);
  strips.push(target);
  if (existsSync(target)) continue;
  const started = Date.now();
  let image: string | undefined;
  let prompt = about(`This strip, from the bottom edge to the top: ${shows}`);
  if (n > 0) {
    // The end of the last strip along the bottom, blank grey above it.
    const end = await sharp(strips[n - 1]!)
      .extract({ left: 0, top: 0, width: W, height: OVERLAP })
      .toBuffer();
    image = join(resolve(out!), `${name}.in.png`);
    await sharp({ create: { width: W, height: H, channels: 3, background: '#808080' } })
      .composite([{ input: end, left: 0, top: H - OVERLAP }])
      .png()
      .toFile(image);
    prompt = `This tall picture is one long scrolling background, half finished. The BOTTOM part is already painted. Everything above it is still blank flat grey. Keep the painted bottom part EXACTLY as it is, unchanged in place, scale, colour and light, and paint the whole blank grey area above it so the picture carries straight on from it: every shape that is cut off at the top of the painted part continues upward without any visible line, step or change of brightness. No grey remains. ${about(`The new part, from just above the painted part to the top edge: ${shows}`)}`;
  }
  await paint(
    { name, model: 'meta:muse-image-2.0', prompt, width: W, height: H, image },
    budget,
    out!,
  );
  console.log(`${name}: ${((Date.now() - started) / 1000).toFixed(0)} s`);
}
console.log(
  execFileSync(
    'npx',
    [
      'tsx',
      'scripts/shooter2-flyover-join.mts',
      '--out',
      join(out!, `${level}-out`),
      '--overlap',
      String(OVERLAP),
      ...strips,
    ],
    { encoding: 'utf8' },
  ),
);

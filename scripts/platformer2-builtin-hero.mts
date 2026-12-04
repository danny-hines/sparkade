#!/usr/bin/env tsx
// Builds the platformer2 built-in heroes from a plain library body: the body
// sheet, a ball where the head goes, and the near-arm layer on top,
// composited into one palette PNG and written with its manifest as a module
// inside the archetypes package (so the game needs no data folder). Two
// variants share one manifest:
//   builtin-hero.generated.ts        magenta ball head (the dev playtest's
//                                    built-in hero; the head stands out)
//   builtin-hero-plain.generated.ts  a featureless ball in the mannequin's own
//                                    body greys (the fallback a stored game
//                                    plays when its own hero cannot load)
//
//   npx tsx scripts/platformer2-builtin-hero.mts \
//     [--body data/experiments/body-library/bodies/mannequin-01]
//
// Only use a body made for the purpose (the plain mannequin): never a made
// character, whose head comes from a photo and must stay in data/.
import { readFileSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import sharp from 'sharp';
import { heroManifestFromBody } from '../packages/archetypes/src/platformer2/manifest.ts';
import {
  runCycleFromPixels,
  runFeetFromPixels,
} from '../packages/archetypes/src/platformer2/stride.ts';

const root = resolve(import.meta.dirname, '..');
const i = process.argv.indexOf('--body');
const bodyDir = resolve(
  i < 0 ? join(root, 'data/experiments/body-library/bodies/mannequin-01') : process.argv[i + 1]!,
);
const outDir = join(root, 'packages/archetypes/src/platformer2');
const out = join(outDir, 'builtin-hero.generated.ts');
const outPlain = join(outDir, 'builtin-hero-plain.generated.ts');

interface Frame {
  column: number;
  head: { x: number; y: number; r: number } | null;
  /** The fist in an aiming frame; carried into the manifest as `fist`. */
  tip?: { x: number; y: number } | null;
}
const body = JSON.parse(readFileSync(join(bodyDir, 'body.json'), 'utf8')) as {
  id: string;
  canvas: { width: number; height: number };
  animations: Record<string, { row: number; frames: Frame[] }>;
};
const manifest: Record<string, unknown> & ReturnType<typeof heroManifestFromBody> = {
  ...heroManifestFromBody(body),
  scales: [1],
};
const { width, height } = body.canvas;
// Shots leave from the fist: every aiming animation must carry its fist points
// (`tip` in body.json, `fist` in the manifest; see heroManifestFromBody).
for (const name of ['shoot', 'run-shoot', 'jump-shoot'] as const) {
  const anim = manifest.animations[name];
  if (anim && !anim.fist?.every(Boolean))
    throw new Error(`${body.id}: ${name} needs a fist tip on every frame`);
}

// The head ball: magenta for the dev built-in, or shaded in the mannequin's own
// body greys (its main tone is #c3c3c5) for the plain fallback.
const PLAIN_HEAD_GRADIENT =
  '<defs><radialGradient id="head" cx="50%" cy="50%" r="50%" fx="38%" fy="34%">' +
  '<stop offset="0%" stop-color="#d1d0d5"/><stop offset="65%" stop-color="#c3c3c5"/>' +
  '<stop offset="100%" stop-color="#8c8b90"/></radialGradient></defs>';
const balls = (fill: string) =>
  Object.values(body.animations).flatMap((anim) =>
    anim.frames.flatMap((frame) =>
      frame.head
        ? [
            `<circle cx="${(frame.column * width + frame.head.x).toFixed(2)}" cy="${(anim.row * height + frame.head.y).toFixed(2)}" r="${frame.head.r.toFixed(2)}" fill="${fill}" stroke="#1c1a22" stroke-width="1.5"/>`,
          ]
        : [],
    ),
  );
const { width: sheetW = 0, height: sheetH = 0 } = await sharp(join(bodyDir, 'sheet.png')).metadata();
const composite = (defs: string, fill: string) =>
  sharp(join(bodyDir, 'sheet.png'))
    .composite([
      {
        input: Buffer.from(
          `<svg xmlns="http://www.w3.org/2000/svg" width="${sheetW}" height="${sheetH}">${defs}${balls(fill).join('')}</svg>`,
        ),
      },
      { input: join(bodyDir, 'sheet-front.png') },
    ])
    .png({ palette: true, colours: 64, effort: 10, compressionLevel: 9 })
    .toBuffer();
const png = await composite('', '#ff00ff');
const plainPng = await composite(PLAIN_HEAD_GRADIENT, 'url(#head)');

// Ground per run cycle, and each run-cycle frame's feet (planted foot, lowest
// row), measured from the rows of the finished sheet as the game would at load.
const rowPixels = async (row: number, frames: number, sheet = png) => {
  const { data, info } = await sharp(sheet)
    .extract({ left: 0, top: row * height, width: frames * width, height })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return { width: info.width, height: info.height, data };
};
const run = manifest.animations.run!;
const runCycle = runCycleFromPixels(await rowPixels(run.row, run.frames), manifest, 1);
if (runCycle) manifest.runCycle = Math.round(runCycle * 100) / 100;
for (const name of ['run', 'run-shoot'] as const) {
  const anim = manifest.animations[name];
  if (!anim) continue;
  const feet = runFeetFromPixels(await rowPixels(anim.row, anim.frames), manifest, 1, name);
  if (feet) anim.feet = feet;
}

// Both variants share the manifest, so the plain sheet must measure the same:
// the head ball differs only in colour, never in shape.
const plainRunCycle = runCycleFromPixels(await rowPixels(run.row, run.frames, plainPng), manifest, 1);
if (Math.round((plainRunCycle ?? 0) * 100) !== Math.round((runCycle ?? 0) * 100))
  throw new Error('the plain-head sheet measures a different run cycle');
for (const name of ['run', 'run-shoot'] as const) {
  const anim = manifest.animations[name];
  if (!anim) continue;
  const feet = runFeetFromPixels(await rowPixels(anim.row, anim.frames, plainPng), manifest, 1, name);
  if (JSON.stringify(feet ?? null) !== JSON.stringify(anim.feet ?? null))
    throw new Error(`the plain-head sheet measures different ${name} feet`);
}

writeFileSync(
  out,
  `// Generated by scripts/platformer2-builtin-hero.mts from library body ${body.id}
// (${relative(root, bodyDir)}): body sheet, magenta ball head, near-arm layer.
// Do not edit by hand. ${png.length} bytes of PNG.
import type { HeroManifest } from './manifest';

export const BUILTIN_HERO_MANIFEST: HeroManifest = ${JSON.stringify(manifest, null, 2)};

export const BUILTIN_HERO_SHEET =
  'data:image/png;base64,${png.toString('base64')}';
`,
);
console.log(`${png.length} bytes -> ${relative(root, out)}`);
writeFileSync(
  outPlain,
  `// Generated by scripts/platformer2-builtin-hero.mts from library body ${body.id}
// (${relative(root, bodyDir)}): body sheet, plain grey ball head, near-arm layer.
// The same cells as BUILTIN_HERO_SHEET (BUILTIN_HERO_MANIFEST describes both);
// only the head's colour differs. Do not edit by hand. ${plainPng.length} bytes of PNG.

export const BUILTIN_PLAIN_HERO_SHEET =
  'data:image/png;base64,${plainPng.toString('base64')}';
`,
);
console.log(`${plainPng.length} bytes -> ${relative(root, outPlain)}`);

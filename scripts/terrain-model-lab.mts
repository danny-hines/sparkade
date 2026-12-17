#!/usr/bin/env tsx
// Terrain model lab: paints ONE level of a stored platformer2 game with a
// chosen image model, through the same block picture, prompt, cut and checks
// generation uses (packages/server/src/pipeline/platformer2-terrain.ts), to
// compare models on the same level.
//
//   npx tsx scripts/terrain-model-lab.mts --game <game dir> --level <1-3> --out <dir>
//       --model google:<model id>|meta:<model id> [--size 2K|4K]
//       [--look <text>] [--blocks <png> --prompt-file <txt>] [--raw <png>] [--live]
//       [--spend <spend.jsonl>]
//
// --raw cuts a stored answer (a raw.png this script wrote) again, with no call.
//
// --blocks and --prompt-file send a saved block picture and prompt instead of
// the ones built here (the level's cells and layout still come from the game),
// so a model can be given exactly what another one got. Without --live nothing
// is sent and the mock painter answers. With --live exactly ONE image call is
// made: only the block picture and the prompt (the game's title and tagline, and
// --look, the level's look line) are sent. Keys are read from the repo's .env and never printed.
//
// Writes <out>/blocks.png, prompt.txt, raw.png, layer.png and run.json.
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import sharp from 'sharp';
import {
  cutTerrainLayer,
  mockTerrainAnswer,
  prepareTerrainPainting,
  terrainProblem,
  type TerrainSize,
} from '../packages/server/src/pipeline/platformer2-terrain';
import { editImageWith, parseImageEditModel } from '../packages/server/src/providers/image-edit';
import { MetaImageAdapter } from '../packages/server/src/providers/meta-image';
import { repoRoot } from '../packages/server/src/util';

const args = process.argv.slice(2);
const arg = (name: string) => {
  const at = args.indexOf(`--${name}`);
  return at < 0 ? undefined : args[at + 1];
};
const gameDir = arg('game') && resolve(arg('game')!);
const out = arg('out') && resolve(arg('out')!);
const levelNumber = Number(arg('level') ?? 1);
const model = arg('model') ?? '';
const size = (arg('size') ?? '2K') as TerrainSize;
const live = args.includes('--live');
if (!gameDir || !out || !model.includes(':')) {
  console.error(
    'Usage: npx tsx scripts/terrain-model-lab.mts --game <game dir> --level <1-3> --out <dir> --model <provider>:<id> [--live]',
  );
  process.exit(2);
}
mkdirSync(out, { recursive: true });

const game = JSON.parse(readFileSync(join(gameDir, 'game.json'), 'utf8')) as {
  meta: { title: string; tagline: string };
  backdrop?: string;
  palette?: string[];
  levels: { name: string; tiles: string[]; legend: Record<string, string> }[];
};
const level = game.levels[levelNumber - 1];
if (!level) throw new Error(`the game has no level ${levelNumber}`);
const prepared = await prepareTerrainPainting({
  level,
  world: {
    title: game.meta.title,
    tagline: game.meta.tagline,
    ...(arg('look') ? { levelLook: arg('look') } : {}),
    ...(game.backdrop ? { backdrop: game.backdrop } : {}),
    ...(game.palette ? { palette: game.palette } : {}),
  },
  size,
  model,
});
if (!prepared) throw new Error('this level has no layout to paint');
const { cells, layout } = prepared;
const blocks = arg('blocks') ? readFileSync(resolve(arg('blocks')!)) : prepared.blockPicture;
const prompt = arg('prompt-file')
  ? readFileSync(resolve(arg('prompt-file')!), 'utf8')
  : prepared.prompt;
const sent = await sharp(blocks).metadata();
if (sent.width !== layout.width || sent.height !== layout.height)
  throw new Error(
    `the block picture is ${sent.width}x${sent.height}, the layout ${layout.width}x${layout.height}`,
  );
writeFileSync(join(out, 'blocks.png'), blocks);
writeFileSync(join(out, 'prompt.txt'), prompt);

const started = Date.now();
let raw: Buffer;
let costUsd: number | null = 0;
let note: string | undefined;
if (arg('raw')) {
  // A stored answer, cut again: no model call.
  raw = readFileSync(resolve(arg('raw')!));
  note = 're-cut of a stored answer';
} else if (!live) {
  raw = await mockTerrainAnswer(blocks);
} else {
  const envFile = join(repoRoot(), '.env');
  if (existsSync(envFile)) process.loadEnvFile(envFile);
  const at = model.indexOf(':');
  if (model.slice(0, at) === 'meta') {
    // Meta's edit API; muse-image-2.0 takes its size in exact pixels.
    const result = await new MetaImageAdapter({
      model: model.slice(at + 1),
      timeoutMs: 420_000,
    }).edit({
      prompt,
      image: blocks,
      imageMimeType: 'image/png',
      imageFilename: 'blocks.png',
      outputFormat: 'png',
      size: `${layout.width}x${layout.height}`,
    });
    const came = await sharp(result.image).metadata();
    note = `came back ${came.width}x${came.height}`;
    raw =
      came.width === layout.width && came.height === layout.height
        ? result.image
        : await sharp(result.image)
            .resize(layout.width, layout.height, { fit: 'fill', kernel: 'lanczos3' })
            .png()
            .toBuffer();
    costUsd = 0.01 * result.imageCount;
  } else {
    const answer = await editImageWith(
      parseImageEditModel(model),
      { prompt, image: blocks, width: layout.width, height: layout.height, imageSize: size },
      { timeoutMs: 420_000 },
    );
    raw = answer.png;
    costUsd = answer.costUsd;
  }
}
const seconds = Math.round((Date.now() - started) / 100) / 10;
writeFileSync(join(out, 'raw.png'), raw);
const { layer, checks } = await cutTerrainLayer(cells, layout, raw);
writeFileSync(join(out, 'layer.png'), layer);
const problem = terrainProblem(checks, prepared.limits);
const record = {
  model,
  size,
  level: levelNumber,
  live,
  seconds,
  costUsd,
  tilePx: layout.tile,
  checks,
  kept: !problem,
  problem,
  ...(note ? { note } : {}),
};
writeFileSync(join(out, 'run.json'), `${JSON.stringify(record, null, 1)}\n`);
console.log(JSON.stringify(record));
const spend = arg('spend');
if (live && spend)
  appendFileSync(
    resolve(spend),
    `${JSON.stringify({ at: new Date().toISOString(), what: `terrain model lab: level ${levelNumber} (${model}, ${size}; ${out})`, costUsd: costUsd ?? 0 })}\n`,
  );

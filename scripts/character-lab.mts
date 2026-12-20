#!/usr/bin/env tsx
// Character lab: turns a player's photo into an animated sprite on a posed
// body from the player body library, through one of several pipelines.
//
//   npx tsx scripts/character-lab.mts --body ninja-01 --player sam=photos/sam.jpg
//   npx tsx scripts/character-lab.mts --body ninja-01 --player sam=photos/sam.jpg \
//     --pipeline full-edit --character "a pirate captain in a long red coat"
//
// Every pipeline takes the same inputs (a built body, a photo, a character
// description) and writes the same outputs, so they can be compared side by
// side here; game generation picks one by id (the server's
// platformer2.headPipeline setting). See PIPELINES below.
//
// Both pipelines so far work the same way up to the last step. The body's
// chosen source frames (magenta ball heads and all) are laid out eight to a
// board, one animation per board where it fits, with the photo in the corner,
// and the image-edit model redraws the board. The run cycle goes first; a
// crop of its result is added to the other boards as a second reference so
// every board draws the same character. Each result is checked (head present,
// facing forward, sized like the others, pose intact) and tried again when it
// fails. What is kept is carried onto the sprite canvas through the frame
// mapping in body.json.
//
// Writes <out>/<body>/characters/<pipeline>/<name>/{sheet.png,sheet@2x.png,
// character.json} in the layout of the body's own sheets, and rebuilds the
// review page, where the result appears under Head as "made: ...".
//
// Options: --inbox DIR, --out DIR (as scripts/body-library-lab.mts), --redo
// (ignore stored model results), --tries N (attempts per board, 3 unless
// given), --max-image-calls N (paid image calls allowed in one run, 40 unless
// given), --colors N (palette size), --no-review (skip rebuilding the review
// page). Each board is one
// paid image call plus one SAM call; results are stored under the character's
// work/ folder and reused while the board sent is unchanged.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import {
  BOARD_HEIGHT as H,
  BOARD_WIDTH as W,
  DEFAULT_CHARACTER_PIPELINE,
  characterPipelines,
  faceMasksFromSam,
  sheetFile,
  type FaceSegmentFn,
  type ImageEditFn,
} from '../packages/server/src/assets/character-pipelines/index';
import { SamResponseCache } from '../packages/server/src/assets/platformer-sam-rig';
import { MetaImageAdapter } from '../packages/server/src/providers/meta-image';
import { MetaSamAdapter } from '../packages/server/src/providers/meta-sam';
import { ConfigStore } from '../packages/server/src/storage/config';

const root = resolve(import.meta.dirname, '..');
const arg = (name: string): string | undefined => {
  const i = process.argv.indexOf(`--${name}`);
  return i < 0 ? undefined : process.argv[i + 1];
};
const base = join(root, 'data', 'experiments', 'body-library');
const inbox = resolve(arg('inbox') ?? join(base, 'inbox'));
const out = resolve(arg('out') ?? join(base, 'bodies'));
const bodyId = arg('body');
const [headName, photoPath] = (arg('player') ?? arg('head') ?? '').split('=');

// The pipelines themselves (boards, checks, sheets) live in
// packages/server/src/assets/character-pipelines/, shared with game generation.
// This script supplies the frames, the paid calls with their stored results,
// and writes the files.
const PIPELINES = characterPipelines();
const pipeline = PIPELINES.find(
  (entry) => entry.id === (arg('pipeline') ?? DEFAULT_CHARACTER_PIPELINE),
);
const character = (arg('character') ?? '').trim();
if (
  !bodyId ||
  !headName ||
  !photoPath ||
  !pipeline ||
  (pipeline.keeps === 'figure' && !character)
) {
  console.log(
    'Usage: npx tsx scripts/character-lab.mts --body <id> --player <name>=<photo> [--pipeline <id>] [--character "<description>"]',
  );
  for (const entry of PIPELINES) console.log(`  ${entry.id}: ${entry.summary}`);
  if (pipeline?.keeps === 'figure' && !character) console.log('This pipeline needs --character.');
  process.exit(1);
}
const COLORS = Number(arg('colors') ?? pipeline.colors);
const REDO = process.argv.includes('--redo');
const FPS = 24;

interface BodyJson {
  animations: Record<string, { file: string; frames: { sourceFrame: number }[] }>;
}
const bodyDir = join(out, bodyId);
const body = JSON.parse(readFileSync(join(bodyDir, 'body.json'), 'utf8')) as BodyJson;
const headDir = join(bodyDir, 'characters', pipeline.id, headName);
const work = join(headDir, 'work');
mkdirSync(join(work, 'frames'), { recursive: true });

// ---------------------------------------------------------------------------
// Source frames, cut from the body's clips

for (const [animation, entry] of Object.entries(body.animations)) {
  const wanted = [...new Set(entry.frames.map((frame) => frame.sourceFrame))].sort((a, b) => a - b);
  const missing = wanted.filter(
    (source) => !existsSync(join(work, 'frames', `${animation}-${source}.png`)),
  );
  if (missing.length) {
    const pattern = join(work, 'frames', `${animation}-tmp-%03d.png`);
    execFileSync('ffmpeg', [
      '-v',
      'error',
      '-y',
      '-i',
      join(inbox, bodyId, entry.file),
      '-vf',
      `fps=${FPS},select='${missing.map((source) => `eq(n\\,${source})`).join('+')}'`,
      '-fps_mode',
      'passthrough',
      '-start_number',
      '0',
      pattern,
    ]);
    missing.forEach((source, i) =>
      execFileSync('mv', [
        pattern.replace('%03d', String(i).padStart(3, '0')),
        join(work, 'frames', `${animation}-${source}.png`),
      ]),
    );
  }
}

// ---------------------------------------------------------------------------
// Paid calls, stored under work/

process.loadEnvFile(join(root, '.env'));
const config = new ConfigStore(resolve(process.env.SPARKADE_DATA ?? join(root, 'data'))).get()
  .imageGeneration;
const adapter = new MetaImageAdapter(config);
let calls = 0;
/** Paid image calls this run may make; stored results do not count. */
const MAX_IMAGE_CALLS = Math.max(0, Number(arg('max-image-calls') ?? 40));
/** The model's result for a board, stored by what was sent. */
const edit: ImageEditFn = async ({ image: input, prompt, attempt, board }) => {
  writeFileSync(join(work, `board-${board}-in.png`), input);
  const key = createHash('sha256')
    .update(input)
    .update(prompt)
    .update(String(attempt))
    .digest('hex');
  const stored = join(work, `edit-${key.slice(0, 16)}.png`);
  if (existsSync(stored) && !REDO) return readFileSync(stored);
  if (calls >= MAX_IMAGE_CALLS)
    throw new Error(
      `Stopped at ${calls} image calls (--max-image-calls ${MAX_IMAGE_CALLS}); results so far are stored and will be reused.`,
    );
  calls++;
  const result = await adapter.edit({ image: input, prompt, size: `${W}x${H}` });
  writeFileSync(stored, result.image);
  return result.image;
};

// SAM's "face" mask gives each head's facing and size.
const sam = new SamResponseCache({
  cacheDir: join(work, 'sam'),
  live: true,
  segment: (png, concept) => new MetaSamAdapter(config).segmentImage(png, concept),
  maxLiveCalls: 40,
  concurrency: 4,
  retryErrors: true,
});
const segment: FaceSegmentFn = async ({ image, board, attempt, concept }) => {
  const answer = await sam.get({
    game: `${bodyId}-${headName}`,
    frame: `board-${board}-try-${attempt}`,
    concept,
    // The board is sent as it is; these only name the stored response.
    input: { scale: 1, pad: 0, background: 'gray' },
    png: image,
  });
  return answer ? faceMasksFromSam(answer.masks) : null;
};

const started = Date.now();
const result = await pipeline.run(
  {
    body: {
      json: body,
      id: bodyId,
      sourceFrame: (animation, source) =>
        readFileSync(join(work, 'frames', `${animation}-${source}.png`)),
    },
    head: { image: readFileSync(resolve(photoPath)), kind: 'photo' },
    name: headName,
    model: config.model,
    character,
    tries: Number(arg('tries') ?? 3),
    colors: COLORS,
    outfitLimit: Number(arg('outfit-limit') ?? 0.1),
  },
  {
    edit,
    segment,
    usage: () => ({
      imageCalls: calls,
      segmentCalls: sam.usage.liveCalls,
      costUsd: calls * config.pricePerImageUsd + sam.usage.estimatedCostUsd,
    }),
    onBoard: (board) => writeFileSync(join(work, `board-${board.index}-out.png`), board.output),
  },
);
for (const { scale, png } of result.sheets) writeFileSync(join(headDir, sheetFile(scale)), png);
writeFileSync(join(headDir, 'character.json'), JSON.stringify(result.characterJson, null, 2));
const { warnings } = result.characterJson;
const harvests = result.frames;
const boards = result.boards;
console.log(
  `${bodyId} + ${headName} (${pipeline.id}): ${harvests.length} frames on ${boards.length} boards, ${calls} image calls and ${sam.usage.liveCalls} SAM calls (about $${(calls * config.pricePerImageUsd + sam.usage.estimatedCostUsd).toFixed(2)}), ${((Date.now() - started) / 1000).toFixed(0)} s`,
);
for (const warning of warnings) console.log(`  ! ${warning}`);
if (!process.argv.includes('--no-review'))
  execFileSync(
    'npx',
    [
      'tsx',
      join(root, 'scripts', 'body-library-lab.mts'),
      '--review-only',
      '--inbox',
      inbox,
      '--out',
      out,
    ],
    { stdio: 'inherit' },
  );

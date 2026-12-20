// The platformer2 key art on its own, through the same prompt-and-reference
// code a game uses (libraryHeroArt + buildKeyArtPrompt in
// packages/server/src/assets), so the outfit and bare-head instructions can be
// checked against a body without making a whole game.
//
//   npx tsx scripts/platformer2-art-lab.mts --out <file.png> --body <id>
//     (--game <dir with game.json> | --prompt "..." --concept "...")
//     [--photo <file>] [--library <dir>] [--live] [--env-file <.env>] [--spend <spend.jsonl> --label "..."]
//
// --game reads a stored game's spec (title, story, boss, palette, play style
// and the design's hero concept); otherwise the golden platformer is used
// with --prompt as its tagline and --concept as the hero concept. Without
// --live nothing is sent: the prompt and reference are written beside --out
// (as <out>.prompt.txt and <out>.reference.png) and a mock picture is made.
// With --live it makes exactly ONE image call (an edit when there is a
// reference, as the game does; about $0.01), and with --spend appends a
// line to that spend log. Keys are read from the environment (or --env-file)
// and never printed.
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { loadGolden } from '@sparkade/generation';
import type { PlatformerSpec } from '@sparkade/shared';
import { loadBodyCatalogue } from '../packages/server/src/assets/body-library';
import {
  buildKeyArtPrompt,
  KEY_ART_ASPECT_HINT,
  mockGeneratedImage,
  normalizeKeyArt,
} from '../packages/server/src/assets/game-art';
import { libraryHeroArt } from '../packages/server/src/assets/platformer2-art';
import { describeBodyForArt } from '../packages/server/src/assets/body-library';
import { platformer2BodyLibrary } from '../packages/server/src/pipeline/platformer2-settings';
import { MetaImageAdapter } from '../packages/server/src/providers/meta-image';
import { ConfigStore } from '../packages/server/src/storage/config';
import { repoRoot } from '../packages/server/src/util';

const args = process.argv.slice(2);
const arg = (name: string) => {
  const at = args.indexOf(`--${name}`);
  return at < 0 ? undefined : args[at + 1];
};
const usage =
  'Usage: npx tsx scripts/platformer2-art-lab.mts --out <file.png> --body <id> (--game <dir> | --prompt "..." --concept "...") [--photo <file>] [--library <dir>] [--live] [--env-file <file>] [--spend <file> --label "..."]';
const out = arg('out') && resolve(arg('out')!);
const bodyId = arg('body');
if (!out || !bodyId || (!arg('game') && !arg('concept'))) {
  console.error(usage);
  process.exit(2);
}
const live = args.includes('--live');
const photoPath = arg('photo') && resolve(arg('photo')!);
if (photoPath && !existsSync(photoPath)) throw new Error(`No file at ${photoPath}`);

const root = repoRoot();
if (live) {
  const envFile = resolve(arg('env-file') ?? join(root, '.env'));
  if (existsSync(envFile)) process.loadEnvFile(envFile);
}
const config = new ConfigStore(resolve(process.env.SPARKADE_DATA ?? join(root, 'data'))).get();
const library = arg('library') ? resolve(arg('library')!) : platformer2BodyLibrary(config);
if (!library) throw new Error('No body library: pass --library or set SPARKADE_BODY_LIBRARY');

// The game: a stored spec, or the golden platformer with the given words.
let spec: PlatformerSpec;
if (arg('game')) {
  const stored = JSON.parse(
    readFileSync(join(resolve(arg('game')!), 'game.json'), 'utf8'),
  ) as PlatformerSpec;
  spec = { ...stored, archetype: 'platformer' } as PlatformerSpec;
  if (arg('concept')) spec = { ...spec, meta: { ...spec.meta, heroConcept: arg('concept')! } };
} else {
  const golden = loadGolden('platformer') as PlatformerSpec;
  spec = {
    ...golden,
    meta: {
      ...golden.meta,
      tagline: arg('prompt') ?? golden.meta.tagline,
      heroConcept: arg('concept')!,
    },
  };
}

const catalogue = await loadBodyCatalogue(library);
const entry = catalogue.entries.find((e) => e.id === bodyId);
if (!entry) throw new Error(`body "${bodyId}" is not a usable library body`);
const photo = photoPath ? readFileSync(photoPath) : undefined;
const art = await libraryHeroArt({
  entry,
  artDescription: describeBodyForArt(entry),
  heroConcept: spec.meta.heroConcept ?? '',
  ...(photo ? { photo } : {}),
  ...(spec.playStyle ? { playStyle: spec.playStyle } : {}),
});
const prompt = buildKeyArtPrompt(spec, !!photo, art.heroConcept, undefined, art.reference?.kind);
const reference = art.reference?.image;

mkdirSync(dirname(out), { recursive: true });
writeFileSync(`${out}.prompt.txt`, prompt);
if (reference) writeFileSync(`${out}.reference.png`, reference);
console.log(
  `body ${entry.id}; reference: ${art.reference?.kind ?? 'none'}; prompt ${prompt.length} chars`,
);

let raw: Buffer;
if (live) {
  const imageConfig = config.imageGeneration;
  const images = new MetaImageAdapter({
    baseUrl: imageConfig.baseUrl,
    model: imageConfig.model,
    apiKeyEnv: imageConfig.apiKeyEnv,
    timeoutMs: imageConfig.timeoutMs,
  });
  const started = Date.now();
  const result = reference
    ? await images.edit({
        prompt,
        image: reference,
        imageMimeType: 'image/png',
        imageFilename: 'reference.png',
        outputFormat: 'png',
        size: KEY_ART_ASPECT_HINT,
      })
    : await images.generate({ prompt, outputFormat: 'png', size: KEY_ART_ASPECT_HINT });
  raw = result.image;
  const cost = (imageConfig.pricePerImageUsd ?? 0.01) * result.imageCount;
  console.log(
    `live ${reference ? 'edit' : 'generate'} in ${((Date.now() - started) / 1000).toFixed(1)}s, $${cost}`,
  );
  const spend = arg('spend');
  if (spend)
    appendFileSync(
      resolve(spend),
      `${JSON.stringify({ at: new Date().toISOString(), what: arg('label') ?? `platformer2 art lab: ${bodyId}`, costUsd: cost })}\n`,
    );
} else {
  raw = await mockGeneratedImage(prompt);
}
writeFileSync(out.replace(/\.png$/, '') + '.raw.png', raw);
writeFileSync(out, await normalizeKeyArt(raw));
console.log(`wrote ${out}`);

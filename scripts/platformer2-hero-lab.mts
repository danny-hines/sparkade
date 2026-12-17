#!/usr/bin/env tsx
// Runs ONLY the platformer2 hero step (packages/server/src/pipeline/platformer2-hero.ts,
// the same code generation uses) for one case, and writes a complete playable
// platformer2 game with that hero into a data folder, the way
// scripts/platformer2-handmade-game.mts does (golden platformer spec and art,
// staging, atomic publish, database row), so tools/capture-case.sh can film it.
//
//   npx tsx scripts/platformer2-hero-lab.mts --out <dir> --prompt "..." \
//     [--concept "hero concept text"] [--photo <file> | --picture <file>] \
//     [--body <id>] [--play-style acrobat|runAndGun|towerClimber|meleeAction|armedClimber] \
//     [--library <dir>] [--live] [--store <dir>]
//     [--image-model <openrouter id> | meta:<Meta image model id>]
//     [--image-size 1K|2K|4K] [--image-scale <1-3>] [--reference-images]
//     [--style pixel|painted]
//
// Without --live the head step uses the mock painter and segmentation (no paid
// calls; SPARKADE_MOCK_HERO_FAIL=head|all forces the fallbacks). With --live it
// uses the real image edit, SAM and one text call (keys from the repo's .env,
// models from data/config.json). The library is --library, else
// SPARKADE_BODY_LIBRARY, else the platformer2.bodyLibrary setting.
//
// Writes <out>/data/ (the game), <out>/result.json and <out>/hero/ (flat
// sheets, the manifest, and each board's input and output PNG).
//
// --image-model <id> (with --live) sends the image edits to that OpenRouter
// image model instead (e.g. google/gemini-nano-banana-3; OPENROUTER_API_KEY),
// to compare models on the same hero; face segmentation stays as it is. Use a
// separate --store per model: stored answers are not keyed by model.
//
// --store <dir> keeps every image edit and face segmentation the run gets
// (by what was sent) and answers from it when the same board and prompt are
// sent again, at no cost: a live run can be replayed without --live after a
// change to how heads are cut out and carried to the sheet.
import sharp from 'sharp';
import { createHash, randomBytes } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { platformer2, platformerStyleExample, toPlatformer2Spec } from '@sparkade/archetypes';
import { loadGolden } from '@sparkade/generation';
import {
  ENGINE_VERSION,
  PLATFORMER_PLAY_STYLES,
  mechanicalFingerprint,
  type GameMetaFile,
  type GameSpec,
  type PlatformerPlayStyle,
  type PlatformerSpec,
} from '@sparkade/shared';
import {
  HERO_STYLES,
  characterPipeline,
  faceMasksFromSam,
  type BoardReport,
  type FaceSegmentFn,
  type HeadReference,
  type HeroStyle,
  type ImageEditFn,
} from '../packages/server/src/assets/character-pipelines/index';
import { editImageWith, parseImageEditModel } from '../packages/server/src/providers/image-edit';
import { GameAssetWorkspace, writePlatformer2Hero } from '../packages/server/src/assets/manifest';
import {
  HERO_BODY_STAGE,
  PLATFORMER_PLAYER_ROLES,
  choosePlatformer2Body,
  heroBodyAskRequest,
  heroBrief,
  heroUsageTotals,
  makePlatformer2Hero,
  mockHeroCalls,
  pictureDescription,
  type HeroKit,
  type MockHeroFail,
} from '../packages/server/src/pipeline/platformer2-hero';
import {
  platformer2BodyLibrary,
  platformer2HeadPipeline,
} from '../packages/server/src/pipeline/platformer2-settings';
import { diagnosticsForSpec } from '../packages/server/src/pipeline/repair-analysis';
import { costOf } from '../packages/server/src/pipeline/cost';
import { MetaImageAdapter } from '../packages/server/src/providers/meta-image';
import {
  META_SAM_MODEL,
  META_SAM_PRICE_PER_IMAGE_USD,
  MetaSamAdapter,
} from '../packages/server/src/providers/meta-sam';
import { stageProvider } from '../packages/server/src/providers/index';
import { ConfigStore } from '../packages/server/src/storage/config';
import { Db } from '../packages/server/src/storage/db';
import { GameFiles } from '../packages/server/src/storage/files';
import { nowIso, repoRoot } from '../packages/server/src/util';

const args = process.argv.slice(2);
const arg = (name: string) => {
  const at = args.indexOf(`--${name}`);
  return at < 0 ? undefined : args[at + 1];
};
const live = args.includes('--live');
const out = arg('out') && resolve(arg('out')!);
const prompt = arg('prompt');
if (!out || !prompt) {
  console.error(
    'Usage: npx tsx scripts/platformer2-hero-lab.mts --out <dir> --prompt "..." [--concept "..."] [--photo <file> | --picture <file>] [--body <id>] [--play-style <style>] [--library <dir>] [--live] [--store <dir>]',
  );
  process.exit(2);
}
const photoPath = arg('photo') && resolve(arg('photo')!);
const picturePath = arg('picture') && resolve(arg('picture')!);
if (photoPath && picturePath) throw new Error('Give --photo or --picture, not both');
for (const file of [photoPath, picturePath])
  if (file && !existsSync(file)) throw new Error(`No file at ${file}`);
const playStyle = (arg('play-style') ?? 'acrobat') as PlatformerPlayStyle;
if (!PLATFORMER_PLAY_STYLES.includes(playStyle))
  throw new Error(`--play-style must be one of ${PLATFORMER_PLAY_STYLES.join(', ')}`);

const root = repoRoot();
const data = join(out, 'data');
const heroDir = join(out, 'hero');
mkdirSync(data, { recursive: true });
mkdirSync(join(heroDir, 'boards'), { recursive: true });
if (live) process.loadEnvFile(join(root, '.env'));
const config = new ConfigStore(resolve(process.env.SPARKADE_DATA ?? join(root, 'data'))).get();
const library = arg('library') ? resolve(arg('library')!) : platformer2BodyLibrary(config);
const pipelineId = platformer2HeadPipeline(config);
const failEnv = process.env.SPARKADE_MOCK_HERO_FAIL;
const mockFail: MockHeroFail | null =
  !live && (failEnv === 'head' || failEnv === 'all') ? failEnv : null;

// The game: the golden platformer in the chosen play style.
const golden = platformerStyleExample(loadGolden('platformer') as PlatformerSpec, playStyle);
const concept = arg('concept') ?? golden.meta.heroConcept ?? '';
const platformerSpec: PlatformerSpec = {
  ...golden,
  meta: { ...golden.meta, title: 'Hero Lab', heroConcept: concept },
};
const spec = toPlatformer2Spec(platformerSpec);
const problems = diagnosticsForSpec(spec);
if (problems.length) {
  for (const p of problems) console.error(`[${p.code}] ${p.path}: ${p.message}`);
  throw new Error(`The ${playStyle} platformer2 spec does not validate`);
}
const kit: HeroKit = {
  heroConcept: concept,
  playStyle,
  ...(platformerSpec.mechanics ? { mechanics: platformerSpec.mechanics } : {}),
  abilityLoadout: platformerSpec.abilityLoadout ?? [],
};

// The injected calls, with the same usage rows the runner records.
const usage: { stage: string; costUsd: number | null; failed: boolean }[] = [];
const imageConfig = config.imageGeneration;
// --image-model meta:<id> sends the edits to that Meta image model through
// generation's own provider (e.g. meta:muse-image-2.0). --image-scale (the
// server's own model only) asks for a picture that many times the board's
// size and shrinks the answer.
const imageModelArg = live ? arg('image-model') : undefined;
const metaImageModel = imageModelArg?.startsWith('meta:') ? imageModelArg.slice(5) : undefined;
const imageScale = Number(arg('image-scale') ?? 1);
if (!(imageScale >= 1 && imageScale <= 3)) throw new Error('--image-scale is 1 to 3');
const imageModel = live ? (metaImageModel ?? imageModelArg ?? imageConfig.model) : 'mock-image';
const mock = mockHeroCalls(mockFail);
const images = live
  ? new MetaImageAdapter({
      baseUrl: imageConfig.baseUrl,
      model: metaImageModel ?? imageConfig.model,
      apiKeyEnv: imageConfig.apiKeyEnv,
      timeoutMs: imageConfig.timeoutMs,
    })
  : null;
/** Image edits through an OpenRouter image model (a comparison, lab only). The
 * answer is resized to the requested size, as the Meta adapter does. */
const otherImageModel = metaImageModel ? undefined : imageModelArg;
const otherImageSize = arg('image-size') ?? '2K';
const otherImageCosts: number[] = [];
async function openRouterEdit(request: {
  prompt: string;
  image: Buffer;
  width: number;
  height: number;
}): Promise<{ image: Buffer; costUsd: number | null }> {
  const key = process.env.OPENROUTER_API_KEY;
  if (!key) throw new Error('--image-model needs OPENROUTER_API_KEY in .env');
  const ratio = request.width / request.height;
  const aspect = (
    [
      ['1:1', 1],
      ['3:2', 1.5],
      ['2:3', 2 / 3],
      ['4:3', 4 / 3],
      ['3:4', 0.75],
      ['16:9', 16 / 9],
      ['9:16', 9 / 16],
    ] as const
  ).reduce((best, next) =>
    Math.abs(next[1] - ratio) < Math.abs(best[1] - ratio) ? next : best,
  )[0];
  const response = await fetch('https://openrouter.ai/api/v1/chat/completions', {
    method: 'POST',
    headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
    signal: AbortSignal.timeout(300_000),
    body: JSON.stringify({
      model: otherImageModel,
      modalities: ['image', 'text'],
      image_config: { aspect_ratio: aspect, image_size: otherImageSize },
      usage: { include: true },
      messages: [
        {
          role: 'user',
          content: [
            { type: 'text', text: request.prompt },
            {
              type: 'image_url',
              image_url: { url: `data:image/png;base64,${request.image.toString('base64')}` },
            },
          ],
        },
      ],
    }),
  });
  const body = (await response.json().catch(() => null)) as {
    error?: { message?: string };
    usage?: { cost?: number };
    choices?: {
      message?: { content?: string | null; images?: { image_url?: { url?: string } }[] };
    }[];
  } | null;
  if (!response.ok || !body || body.error)
    throw new Error(
      `OpenRouter ${otherImageModel}: ${response.status} ${body?.error?.message ?? 'no answer'}`,
    );
  const url = body.choices?.[0]?.message?.images?.[0]?.image_url?.url;
  if (!url)
    throw new Error(
      `OpenRouter ${otherImageModel} returned no image: ${String(body.choices?.[0]?.message?.content ?? '').slice(0, 200)}`,
    );
  const raw = Buffer.from(url.slice(url.indexOf(',') + 1), 'base64');
  const image = await sharp(raw)
    .resize(request.width, request.height, { fit: 'fill', kernel: 'lanczos3' })
    .png()
    .toBuffer();
  const costUsd = typeof body.usage?.cost === 'number' ? body.usage.cost : null;
  if (costUsd !== null) otherImageCosts.push(costUsd);
  return { image, costUsd };
}
const sam = live
  ? new MetaSamAdapter({
      baseUrl: imageConfig.baseUrl,
      apiKeyEnv: imageConfig.apiKeyEnv,
      timeoutMs: imageConfig.timeoutMs,
    })
  : null;
/** --reference-images (with --image-model meta:<id>): the hero step sends
 * every pose board with the full model sheet and the photo, as generation
 * does for a model that takes several pictures. */
const referenceImages = args.includes('--reference-images');
if (referenceImages && !metaImageModel)
  throw new Error('--reference-images needs --image-model meta:<id>');
const store = arg('store') && resolve(arg('store')!);
if (store) mkdirSync(store, { recursive: true });
const storedAt = (kind: string, ...parts: (Buffer | string)[]) => {
  const hash = createHash('sha256');
  for (const part of parts) hash.update(part);
  return join(store!, `${kind}-${hash.digest('hex').slice(0, 20)}`);
};
/** When each paid call was asked for and answered, for <out>/hero/calls.json. */
const calls: { stage: string; startedMs: number; ms: number; cached: boolean }[] = [];
const clock = Date.now();
const timed = async <T,>(stage: string, cached: boolean, call: () => Promise<T>): Promise<T> => {
  const startedMs = Date.now() - clock;
  try {
    return await call();
  } finally {
    calls.push({ stage, startedMs, ms: Date.now() - clock - startedMs, cached });
  }
};
/** --style pixel|painted: `platformer2.heroStyle`. */
const heroStyle = (arg('style') ?? 'pixel') as HeroStyle;
if (!HERO_STYLES.includes(heroStyle)) throw new Error('--style is pixel or painted');
const edit: ImageEditFn = async (request) => {
  const stage = `image:${request.label}`;
  const kept = store && storedAt('edit', request.image, request.prompt, String(request.attempt));
  if (kept && existsSync(`${kept}.png`)) {
    usage.push({ stage, costUsd: 0, failed: false });
    return readFileSync(`${kept}.png`);
  }
  if (!images) {
    const png = await mock.edit(request);
    usage.push({ stage, costUsd: 0, failed: false });
    return png;
  }
  if (otherImageModel) {
    try {
      const result = await timed(stage, false, () => openRouterEdit(request));
      usage.push({ stage, costUsd: result.costUsd, failed: false });
      if (kept) writeFileSync(`${kept}.png`, result.image);
      return result.image;
    } catch (error) {
      usage.push({ stage, costUsd: 0, failed: true });
      throw error;
    }
  }
  if (metaImageModel) {
    // Generation's own Meta provider (providers/image-edit.ts).
    try {
      const answer = await timed(stage, false, () =>
        editImageWith(parseImageEditModel(`meta:${metaImageModel}`), {
          prompt: request.references
            ? `${request.prompt}\n\n${request.references.words}`
            : request.prompt,
          image: request.image,
          width: request.width,
          height: request.height,
          ...(request.references ? { references: request.references.pictures } : {}),
        }),
      );
      usage.push({ stage, costUsd: answer.costUsd, failed: false });
      if (kept) writeFileSync(`${kept}.png`, answer.png);
      return answer.png;
    } catch (error) {
      usage.push({ stage, costUsd: 0, failed: true });
      throw error;
    }
  }
  try {
    const result = await timed(stage, false, () =>
      images.edit({
        prompt: request.prompt,
        image: request.image,
        imageMimeType: 'image/png',
        imageFilename: 'reference.png',
        outputFormat: 'png',
        size: `${Math.round(request.width * imageScale)}x${Math.round(request.height * imageScale)}`,
      }),
    );
    usage.push({ stage, costUsd: imageConfig.pricePerImageUsd * result.imageCount, failed: false });
    const image =
      imageScale === 1
        ? result.image
        : await sharp(result.image)
            .resize(request.width, request.height, { fit: 'fill', kernel: 'lanczos3' })
            .png()
            .toBuffer();
    if (kept) writeFileSync(`${kept}.png`, image);
    return image;
  } catch (error) {
    usage.push({ stage, costUsd: 0, failed: true });
    throw error;
  }
};
const segment: FaceSegmentFn = async (request) => {
  const stage = `segment:${request.label}`;
  const kept = store && storedAt('segment', request.image, request.concept);
  if (kept && existsSync(`${kept}.json`)) {
    usage.push({ stage, costUsd: 0, failed: false });
    return faceMasksFromSam(JSON.parse(readFileSync(`${kept}.json`, 'utf8')));
  }
  if (!sam) {
    const masks = await mock.segment(request);
    usage.push({ stage, costUsd: 0, failed: false });
    return masks;
  }
  try {
    const answer = await timed(stage, false, () =>
      sam.segmentImage(request.image, request.concept),
    );
    usage.push({ stage, costUsd: META_SAM_PRICE_PER_IMAGE_USD, failed: false });
    if (kept) writeFileSync(`${kept}.json`, JSON.stringify(answer.masks));
    return faceMasksFromSam(answer.masks);
  } catch (error) {
    usage.push({ stage, costUsd: 0, failed: true });
    throw error;
  }
};
const ask = async (text: string): Promise<string> => {
  const { provider, model } = stageProvider(config, 'review');
  const response = await provider.complete(
    { ...heroBodyAskRequest(text), effort: 'low' },
    { model },
  );
  usage.push({
    stage: HERO_BODY_STAGE,
    costUsd: costOf(response.model ?? model, response.usage, config.pricing),
    failed: false,
  });
  return response.text;
};
const labelPrefix = characterPipeline(pipelineId).labelPrefix;
const totals = () => heroUsageTotals(usage, labelPrefix);
const boards: BoardReport[] = [];

const options = {
  library,
  pipelineId,
  model: imageModel,
  seed: `lab-${Date.now()}`,
  mock: !live,
  mockFail,
  style: heroStyle,
  references: referenceImages,
  ...(arg('body') ? { forceBodyId: arg('body')! } : {}),
};
const started = Date.now();
const pick = await choosePlatformer2Body(
  heroBrief(prompt, concept, kit),
  options,
  live ? { ask } : {},
);
const head: HeadReference | null = photoPath
  ? { image: readFileSync(photoPath), kind: 'photo' }
  : picturePath
    ? {
        image: readFileSync(picturePath),
        kind: 'picture',
        description: pictureDescription(concept),
      }
    : null;
const hero = await makePlatformer2Hero(pick, head, kit, options, {
  edit,
  segment,
  usage: totals,
  onBoard: (board) => boards.push(board),
  onSheet: (sheet) => writeFileSync(join(heroDir, 'character-sheet.png'), sheet),
});
const seconds = Math.round((Date.now() - started) / 100) / 10;

// Inspection copies.
for (const [scale, png] of hero.sheets) writeFileSync(join(heroDir, `sheet-${scale}x.png`), png);
writeFileSync(join(heroDir, 'manifest.json'), `${JSON.stringify(hero.manifest, null, 2)}\n`);
writeFileSync(join(heroDir, 'record.json'), `${JSON.stringify(hero.record, null, 2)}\n`);
writeFileSync(join(heroDir, 'calls.json'), `${JSON.stringify(calls, null, 2)}\n`);
// The head step's own report (face size, rescale and warnings per frame) and
// its head-only character sheets, before they are flattened over the body.
if (hero.result) {
  writeFileSync(
    join(heroDir, 'character.json'),
    `${JSON.stringify(hero.result.characterJson, null, 2)}\n`,
  );
  for (const sheet of hero.result.sheets)
    writeFileSync(join(heroDir, `character-${sheet.scale}x.png`), sheet.png);
}
writeFileSync(
  join(heroDir, 'attempts.json'),
  `${JSON.stringify(
    (hero.result?.boards ?? boards).map(({ label, tries, chosen, attempts }) => ({
      label,
      tries,
      chosen,
      attempts,
    })),
    null,
    2,
  )}\n`,
);
for (const board of hero.result?.boards ?? boards) {
  writeFileSync(join(heroDir, 'boards', `board-${board.index}-in.png`), board.input);
  writeFileSync(join(heroDir, 'boards', `board-${board.index}-out.png`), board.output);
}

// The game, stored like a generated one.
const gameId = `g-${randomBytes(5).toString('hex')}`;
const jobId = `lab-${gameId}`;
const files = new GameFiles(data);
const db = new Db(data);
try {
  const staging = files.stagingFor(jobId);
  const assetsDir = join(staging, 'assets');
  const goldenAssets = join(root, 'packages', 'generation', 'golden', 'golden-platformer.assets');
  if (existsSync(goldenAssets)) cpSync(goldenAssets, assetsDir, { recursive: true });
  await new GameAssetWorkspace(assetsDir, 'golden').discard(PLATFORMER_PLAYER_ROLES);
  await writePlatformer2Hero(
    assetsDir,
    spec.archetype,
    { manifest: hero.manifest, sheets: hero.sheets, promptVersion: hero.promptVersion },
    imageModel,
  );
  writeFileSync(join(staging, 'game.json'), JSON.stringify(spec, null, 1));
  writeFileSync(
    join(staging, 'mechanics.json'),
    JSON.stringify(mechanicalFingerprint(platformerSpec as GameSpec), null, 2),
  );
  const { paidCalls, costUsd } = totals();
  const meta: GameMetaFile = {
    id: gameId,
    status: 'ready',
    createdAt: nowIso(),
    archetype: spec.archetype as GameMetaFile['archetype'],
    seed: spec.seed,
    engineVersion: ENGINE_VERSION,
    archetypeVersion: platformer2.version,
    specVersion: spec.specVersion,
    title: spec.meta.title,
    tagline: spec.meta.tagline,
    sourcePrompt: prompt,
    sourceKind: 'typed',
    hadPhoto: !!photoPath,
    model: 'hero-lab',
    provider: live ? 'live' : 'mock',
    costUsd,
    costBreakdown: [],
    priceSnapshot: {},
    platformer2Hero: { ...hero.record, paidCalls, costUsd },
  };
  writeFileSync(join(staging, 'meta.json'), JSON.stringify(meta, null, 2));
  files.publish(jobId, gameId);
  db.upsertGame({
    id: gameId,
    title: meta.title,
    tagline: meta.tagline,
    archetype: meta.archetype,
    status: 'ready',
    createdAt: meta.createdAt,
    golden: false,
    jobId: null,
    costUsd: costUsd ?? 0,
    cover: files.coverFor(platformerSpec, gameId),
    failure: null,
    engineVersion: meta.engineVersion,
    archetypeVersion: meta.archetypeVersion,
  });
} finally {
  db.close();
}

const { paidCalls, costUsd } = totals();
const result = {
  status: 'done',
  gameStatus: 'ready',
  gameId,
  playStyle,
  specArchetype: spec.archetype,
  live,
  data,
  hero: {
    bodyId: hero.record.body.id,
    method: hero.record.body.method,
    reason: hero.record.body.reason,
    fit: hero.record.body.fit,
    fallback: hero.record.fallback.used ? hero.record.fallback.reason : null,
    outcome: hero.record.outcome,
    headReference: hero.record.headReference,
    headReferenceCrop: hero.record.headReferenceCrop ?? null,
    seconds,
    paidCalls,
    costUsd,
    triesPerBoard: hero.record.boards.map((b) => b.tries),
    retries: hero.record.retries,
    borrowedHeads: hero.record.borrowedHeads,
    flaggedFrames: hero.record.flaggedFrames,
  },
  usage,
  samModel: META_SAM_MODEL,
};
writeFileSync(join(out, 'result.json'), `${JSON.stringify(result, null, 1)}\n`);
console.log(JSON.stringify(result.hero, null, 1));
console.log(gameId);

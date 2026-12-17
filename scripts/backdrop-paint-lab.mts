// Backdrop paint lab: ask Muse Image for a platformer level's background plate
// in the painted style (not pixel art), and show it behind that level's
// painted ground the way the game would draw it.
//
//   npx tsx scripts/backdrop-paint-lab.mts paint --game <game dir> --out <dir>
//       --role level1|level2|level3|boss --variant plain|depth|noref|built
//       [--size <width>x<height>] [--live] [--env-file <.env>] [--spend <spend.jsonl>]
//   npx tsx scripts/backdrop-paint-lab.mts screen --game <game dir> --out <file.jpg>
//       --level <1-3> --col <first column on screen> --plate <png> [--plate <png> ...]
//       [--dim 0.22,0] [--pan drift|across]
//   npx tsx scripts/backdrop-paint-lab.mts plate --game <game dir> --out <file.png>
//       --raw <png> --height <pixels> --aspect <width over height> [--top <0-1>]
//   npx tsx scripts/backdrop-paint-lab.mts plate --game <game dir> --out <file.png>
//       --raw <png> --built
//
// `plate` cuts a band of the given shape out of a picture as the model
// returned it (--top says where between the top, 0, and the bottom, 1) and
// sizes it to --height. A plate shorter than the screen is stretched by the
// game, the way the painted ground is. `--pan across` shows the backdrop
// travelling its whole width over the level instead of the game's present
// drift, which starts in the middle and runs out.
//   npx tsx scripts/backdrop-paint-lab.mts game --game <game dir> --out <data dir>
//       --backdrop level1=<png> [--backdrop boss=<png> ...] [--title "..."] [--weather <kind>]
//
// `game` writes a copy of the stored game with the given plates in place of
// its backdrops (no model calls), through staging and the atomic publish, and
// prints the new game id.
//
// Variants:
//   plain  the stored prompt with only the style sentence swapped
//   depth  written for a painted game: far scenery only, hazier with distance,
//          calm where the ground will cover it
//   noref  `depth` without the key art attached
//   built  the prompt, picture shape and plate that `platformer2.backdrops:
//          painted` uses in generation (assets/platformer-backdrop.ts)
//
// Without --live nothing is sent: the prompt is written to disk. With --live a
// paint makes exactly ONE Muse Image call (about 1 cent). Only the game's key
// art, title, tagline, level name and level intro are sent. Keys are read from
// the environment (or --env-file) and never printed.
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import sharp from 'sharp';
import {
  PLATFORMER_BACKDROP_ASPECT_HINT,
  PLATFORMER_BACKDROP_HEIGHT,
  PLATFORMER_BACKDROP_WIDTH,
  PLATFORMER_PAINTED_BACKDROP_ASPECT_HINT,
  buildPaintedPlatformerBackdropPrompt,
  normalizePaintedPlatformerBackdrop,
  buildPlatformerBackdropPrompt,
  type GeneratedPlatformerBackdrop,
} from '../packages/server/src/assets/platformer-backdrop';
import { randomBytes } from 'node:crypto';
import { cpSync } from 'node:fs';
import type { GameMetaFile, GameSpec } from '@sparkade/shared';
import { GameAssetWorkspace, sha256 } from '../packages/server/src/assets/manifest';
import { PLATFORMER_BACKDROP_ASSET_ROLES } from '../packages/server/src/assets/platformer-backdrop';
import { MetaImageAdapter } from '../packages/server/src/providers/meta-image';
import { ConfigStore } from '../packages/server/src/storage/config';
import { Db } from '../packages/server/src/storage/db';
import { GameFiles } from '../packages/server/src/storage/files';
import { nowIso, repoRoot } from '../packages/server/src/util';

const args = process.argv.slice(2);
const step = args[0];
const arg = (name: string) => {
  const at = args.indexOf(`--${name}`);
  return at < 0 ? undefined : args[at + 1];
};
const all = (name: string) =>
  args.flatMap((value, at) => (value === `--${name}` && args[at + 1] ? [args[at + 1]!] : []));
const root = repoRoot();
const gameDir = arg('game') && resolve(arg('game')!);
const out = arg('out') && resolve(arg('out')!);
if (!gameDir || !out || !['paint', 'screen', 'game', 'plate'].includes(step ?? '')) {
  console.error(
    'Usage: npx tsx scripts/backdrop-paint-lab.mts paint|screen|game|plate --game <dir> --out <path> [...]',
  );
  process.exit(2);
}

const game = JSON.parse(readFileSync(join(gameDir, 'game.json'), 'utf8')) as {
  meta: { title: string; tagline: string };
  backdrop?: string;
  palette: string[];
  story: { levelIntros: string[] };
  levels: { name: string; tiles: string[] }[];
};

const PIXEL_STYLE =
  'Polished high-density 16-bit SNES-era pixel art with crisp square pixel clusters, hard edges, limited flat color ramps, deliberate dithering, and no photorealism, blur, smooth vector shapes, or 3D rendering.';
const PAINTED_STYLE =
  'A richly detailed hand-painted digital illustration at the full resolution of this picture, with fine brushwork and smooth shading. This is NOT pixel art: no visible square pixels, no blocky clusters, no dithering, no retro game look; no photorealism or 3D rendering.';
const PIXEL_REFERENCE =
  "Use the attached key art only as a visual reference for the environment's era, architecture, materials, atmosphere, palette, and crisp pixel-art technique.";
const PAINTED_REFERENCE =
  'Use the attached key art only as a reference for the world: its era, architecture, materials, mood and colours. Do NOT copy its drawing technique; it is pixel art and this picture is not.';

function clean(value: string, max = 500): string {
  return value.replace(/\s+/g, ' ').trim().slice(0, max);
}

function scene(role: GeneratedPlatformerBackdrop) {
  if (role === 'boss') return { sceneName: 'Final arena', sceneBeat: game.meta.tagline };
  const index = Number.parseInt(role.slice(-1), 10) - 1;
  return {
    sceneName: game.levels[index]?.name ?? `Level ${index + 1}`,
    sceneBeat: game.story.levelIntros[index] ?? game.meta.tagline,
  };
}

function prompt(role: GeneratedPlatformerBackdrop, variant: string): string {
  const { sceneName, sceneBeat } = scene(role);
  const family = game.backdrop ?? 'the game-specific environment shown in the key art';
  const colors = game.palette.join(', ');
  if (variant === 'built')
    return buildPaintedPlatformerBackdropPrompt({
      gameTitle: game.meta.title,
      tagline: game.meta.tagline,
      role,
      sceneName,
      sceneBeat,
      backdrop: family,
      colors,
    });
  if (variant === 'plain') {
    const stored = buildPlatformerBackdropPrompt({
      gameTitle: game.meta.title,
      tagline: game.meta.tagline,
      role,
      sceneName,
      sceneBeat,
      backdrop: family,
      colors,
    });
    if (!stored.includes(PIXEL_STYLE) || !stored.includes(PIXEL_REFERENCE))
      throw new Error('the stored backdrop prompt no longer holds the sentences this lab swaps');
    return stored.replace(PIXEL_STYLE, PAINTED_STYLE).replace(PIXEL_REFERENCE, PAINTED_REFERENCE);
  }
  const finale = role === 'boss';
  const reference = variant !== 'noref';
  return [
    'Paint an extra-wide panoramic BACKGROUND for a side-scrolling platform game: the far scenery of one place, seen from the side, with nobody in it.',
    reference
      ? `${PAINTED_REFERENCE} Ignore every hero, villain, creature, vehicle, face or other subject in it, and never repeat or allude to one of them in the scenery.`
      : '',
    `Game: ${clean(game.meta.title, 80)} — ${clean(game.meta.tagline, 120)}.`,
    finale
      ? 'This is the final arena: build the climax from dramatic weather, light, architecture and scale alone. Do not show or hint at the opponent: no giant figure, eye, face, statue, mural, shadow or shape resembling a living being.'
      : `Level ${role.slice(-1)}: ${clean(sceneName, 100)}. Scene direction: ${clean(sceneBeat, 360)}. Show this through the place alone, not through characters.`,
    `Kind of place: ${clean(family, 80)}. Colour direction: ${clean(colors, 300)}.`,
    "The game's ground, platforms, hero and enemies are painted separately and drawn IN FRONT of this picture, so paint only what is FAR AWAY. Top to bottom: sky (or ceiling) with weather and light; far landmarks; a middle-distance band of scenery. Nothing near the camera: no close plants, rocks, fences, floor, ledge, platform or anything a player could stand on.",
    'Use strong atmospheric perspective: the farther a thing is, the paler, hazier and softer it is. Keep the whole picture softer, lower in contrast and less saturated than a foreground painting would be, with no hard dark outlines, so the sharp colourful ground and characters in front stand out against it at a glance.',
    'The bottom third is mostly hidden behind the ground: let the scenery fade there into simple quiet haze or shadow with nothing important in it. Keep landmarks away from the far left and right edges.',
    PAINTED_STYLE,
    'Scenery only. No hero, person, creature, enemy, vehicle, item, text, letters, numbers, logo, UI, watermark, signature, frame or border.',
    'One continuous picture filling the whole canvas edge to edge. Not a sprite sheet, collage or set of panels.',
  ]
    .filter(Boolean)
    .join(' ');
}

/** The plate as the game would store it, in full colour: a painting does not
 * survive the 128-colour palette the pixel-art plates are saved with. */
async function normalizePainted(image: Buffer): Promise<Buffer> {
  return sharp(image)
    .rotate()
    .resize(PLATFORMER_BACKDROP_WIDTH, PLATFORMER_BACKDROP_HEIGHT, {
      fit: 'cover',
      position: 'centre',
      kernel: sharp.kernel.lanczos3,
    })
    .flatten({ background: '#10131f' })
    .png({ compressionLevel: 9, adaptiveFiltering: true })
    .toBuffer();
}

if (step === 'paint') {
  const role = arg('role') as GeneratedPlatformerBackdrop;
  const variant = arg('variant') ?? 'depth';
  if (!['level1', 'level2', 'level3', 'boss'].includes(role)) throw new Error('--role?');
  if (!['plain', 'depth', 'noref', 'built'].includes(variant)) throw new Error('--variant?');
  mkdirSync(out, { recursive: true });
  const name = `${role}-${variant}${arg('size') ? `-${arg('size')}` : ''}`;
  const text = prompt(role, variant);
  writeFileSync(join(out, `${name}.prompt.txt`), text);
  if (!args.includes('--live')) {
    console.log(`${name}: prompt written (${text.length} characters); nothing sent`);
    process.exit(0);
  }
  const envFile = resolve(arg('env-file') ?? join(root, '.env'));
  if (existsSync(envFile)) process.loadEnvFile(envFile);
  const config = new ConfigStore(resolve(process.env.SPARKADE_DATA ?? join(root, 'data'))).get()
    .imageGeneration;
  const images = new MetaImageAdapter({
    baseUrl: config.baseUrl,
    model: config.model,
    apiKeyEnv: config.apiKeyEnv,
    timeoutMs: 240_000,
  });
  const started = Date.now();
  const request = {
    prompt: text,
    outputFormat: 'png' as const,
    size:
      arg('size') ??
      (variant === 'built'
        ? PLATFORMER_PAINTED_BACKDROP_ASPECT_HINT
        : PLATFORMER_BACKDROP_ASPECT_HINT),
  };
  const result =
    variant === 'noref'
      ? await images.generate(request)
      : await images.edit({
          ...request,
          image: readFileSync(join(gameDir, 'assets/key-art.png')),
          imageMimeType: 'image/png',
          imageFilename: 'reference.png',
        });
  const seconds = (Date.now() - started) / 1000;
  const costUsd = (config.pricePerImageUsd ?? 0.01) * result.imageCount;
  const size = await sharp(result.image).metadata();
  const plate =
    variant === 'built'
      ? await normalizePaintedPlatformerBackdrop(result.image)
      : await normalizePainted(result.image);
  writeFileSync(join(out, `${name}.raw.png`), result.image);
  writeFileSync(join(out, `${name}.png`), plate);
  const record = {
    model: config.model,
    role,
    variant,
    seconds,
    costUsd,
    rawWidth: size.width,
    rawHeight: size.height,
    plateBytes: plate.length,
  };
  writeFileSync(join(out, `${name}.json`), JSON.stringify(record, null, 1));
  console.log(
    `${name}: ${seconds.toFixed(1)}s, $${costUsd.toFixed(4)}, came back ${size.width}x${size.height}, plate ${(plate.length / 1e6).toFixed(2)} MB`,
  );
  const spend = arg('spend');
  if (spend)
    appendFileSync(
      resolve(spend),
      `${JSON.stringify({ at: new Date().toISOString(), what: `backdrop paint lab: ${name} (${config.model}; ${basename(gameDir)})`, costUsd })}\n`,
    );
}

if (step === 'screen') {
  // One game screen (1024 x 600: 16 columns of 64 pixels) for each plate, with
  // the level's painted ground in front, stacked top to bottom.
  const SCREEN_W = 1024;
  const SCREEN_H = 600;
  const TILE = 64;
  // The game darkens a generated backdrop by 22%; --dim gives one value a plate.
  const dims = (arg('dim') ?? '').split(',').filter(Boolean).map(Number);
  const level = Number(arg('level') ?? 1);
  const col = Number(arg('col') ?? 0);
  const plates = all('plate').map((path) => resolve(path));
  const tiles = game.levels[level - 1]!.tiles;
  const rows = tiles.length;
  const cols = tiles[0]!.length;

  // Where the camera would sit with the hero standing mid-screen.
  const mid = Math.min(cols - 1, col + 8);
  let feet = tiles.findIndex((row) => row[mid] === '#');
  if (feet < 0) feet = rows - 2;
  const viewRows = SCREEN_H / TILE;
  const top = Math.max(0, Math.min(rows - viewRows, feet - 0.75 - 0.55 * viewRows));

  const terrainPath = join(gameDir, `assets/platformer2-terrain-level-${level}.png`);
  const terrain = existsSync(terrainPath)
    ? await sharp(terrainPath)
        .resize(cols * TILE, rows * TILE, { fit: 'fill', kernel: 'cubic' })
        .extract({
          left: Math.round(col * TILE),
          top: Math.round(top * TILE),
          width: SCREEN_W,
          height: SCREEN_H,
        })
        .png()
        .toBuffer()
    : null;

  const panels: Buffer[] = [];
  for (const [at, path] of plates.entries()) {
    const meta = await sharp(path).metadata();
    const sh = meta.height!;
    const sw = Math.min(meta.width!, Math.round((sh * SCREEN_W) / SCREEN_H));
    const maxX = meta.width! - sw;
    // The game's drift: a fifth of the camera's travel in world units (16 a
    // tile), counted in the plate's own pixels, starting from the middle.
    // `across` instead travels the whole plate over the whole level.
    const sx =
      arg('pan') === 'across'
        ? Math.round((maxX * col) / Math.max(1, cols - SCREEN_W / TILE))
        : Math.max(0, Math.min(maxX, Math.round(maxX / 2 + col * 16 * 0.2)));
    const view = await sharp(path)
      .extract({ left: sx, top: 0, width: sw, height: sh })
      .resize(SCREEN_W, SCREEN_H, { fit: 'fill', kernel: 'cubic' })
      .composite([
        {
          input: {
            create: {
              width: SCREEN_W,
              height: SCREEN_H,
              channels: 4,
              background: { r: 0, g: 0, b: 0, alpha: dims[at] ?? 0.22 },
            },
          },
        },
      ])
      .png()
      .toBuffer();
    panels.push(
      terrain
        ? await sharp(view)
            .composite([{ input: terrain }])
            .png()
            .toBuffer()
        : view,
    );
  }
  const GAP = 8;
  mkdirSync(dirname(out), { recursive: true });
  await sharp({
    create: {
      width: SCREEN_W,
      height: panels.length * SCREEN_H + (panels.length - 1) * GAP,
      channels: 3,
      background: '#000000',
    },
  })
    .composite(panels.map((input, at) => ({ input, left: 0, top: at * (SCREEN_H + GAP) })))
    .jpeg({ quality: 90 })
    .toFile(out);
  console.log(`${out}: ${panels.length} screen(s), level ${level}, columns ${col}-${col + 16}`);
}

if (step === 'game') {
  const sourceMeta = JSON.parse(readFileSync(join(gameDir, 'meta.json'), 'utf8')) as GameMetaFile;
  const spec = JSON.parse(readFileSync(join(gameDir, 'game.json'), 'utf8')) as GameSpec;
  const title = arg('title') ?? `${spec.meta.title}: painted backdrops`;
  const gameId = `g-${randomBytes(5).toString('hex')}`;
  const jobId = `backdrop-${gameId}`;
  const files = new GameFiles(out);
  const db = new Db(out);
  try {
    const staging = files.stagingFor(jobId);
    const assetsDir = join(staging, 'assets');
    cpSync(join(gameDir, 'assets'), assetsDir, { recursive: true });
    const workspace = new GameAssetWorkspace(assetsDir, 'backdrop-paint-lab');
    for (const pair of all('backdrop')) {
      const [role, path] = pair.split('=') as [GeneratedPlatformerBackdrop, string];
      if (!(role in PLATFORMER_BACKDROP_ASSET_ROLES)) throw new Error(`--backdrop ${role}?`);
      await workspace.store(
        PLATFORMER_BACKDROP_ASSET_ROLES[role],
        readFileSync(resolve(path)),
        'backdrop-paint-lab',
        sha256(resolve(path)),
      );
    }
    // --weather <kind>: the copy's ambient weather, to look at one kind.
    const weather = arg('weather');
    const titled = {
      ...spec,
      meta: { ...spec.meta, title },
      ...(weather ? { weather } : {}),
    } as GameSpec;
    writeFileSync(join(staging, 'game.json'), JSON.stringify(titled, null, 1));
    cpSync(join(gameDir, 'mechanics.json'), join(staging, 'mechanics.json'));
    const meta: GameMetaFile = {
      ...sourceMeta,
      id: gameId,
      status: 'ready',
      createdAt: nowIso(),
      title,
      sourcePrompt: `Copy of ${sourceMeta.id} with painted backdrops`,
      sourceKind: 'preset',
      costUsd: 0,
      costBreakdown: [],
      priceSnapshot: {},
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
      costUsd: 0,
      cover: files.coverFor({ ...titled, archetype: 'platformer' } as GameSpec, gameId),
      failure: null,
      engineVersion: meta.engineVersion,
      archetypeVersion: meta.archetypeVersion,
    });
  } finally {
    db.close();
  }
  console.log(gameId);
}

if (step === 'plate') {
  const raw = resolve(arg('raw')!);
  if (args.includes('--built')) {
    // The plate exactly as generation stores it.
    const built = await normalizePaintedPlatformerBackdrop(readFileSync(raw));
    mkdirSync(dirname(out), { recursive: true });
    writeFileSync(out, built);
    const size = await sharp(built).metadata();
    console.log(`${out}: ${size.width}x${size.height}, ${(built.length / 1e6).toFixed(2)} MB`);
    process.exit(0);
  }
  const height = Number(arg('height'));
  const aspect = Number(arg('aspect'));
  const at = Number(arg('top') ?? 0.5);
  const meta = await sharp(raw).metadata();
  const bandHeight = Math.min(meta.height!, Math.round(meta.width! / aspect));
  const bandWidth = Math.min(meta.width!, Math.round(bandHeight * aspect));
  const plate = await sharp(raw)
    .extract({
      left: Math.round((meta.width! - bandWidth) / 2),
      top: Math.round((meta.height! - bandHeight) * at),
      width: bandWidth,
      height: bandHeight,
    })
    .resize(Math.round(height * aspect), height, { fit: 'fill', kernel: 'lanczos3' })
    .png({ compressionLevel: 9, adaptiveFiltering: true })
    .toBuffer();
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, plate);
  console.log(
    `${out}: ${Math.round(height * aspect)}x${height} from a ${bandWidth}x${bandHeight} band, ${(plate.length / 1e6).toFixed(2)} MB, ${((600 * aspect) / 1024).toFixed(2)} screens wide`,
  );
}

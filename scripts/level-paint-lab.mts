// Level paint lab: hand an image model a plain block picture of one stretch of
// a platformer level and ask it to repaint the blocks as one landscape, then
// measure how well the painting kept to the blocks.
//
//   npx tsx scripts/level-paint-lab.mts guides --out <dir>
//   npx tsx scripts/level-paint-lab.mts paint  --out <dir> --shape flat|hilly --section a|b
//       --model meta|google:<model id> [--live] [--env-file <.env>] [--spend <spend.jsonl>]
//   npx tsx scripts/level-paint-lab.mts score  --out <dir>
//
// A stretch is 56 tiles wide and 18 high, painted as two pictures of 32 tiles
// (2048 x 1152 at 64 pixels a tile) that share 8 tiles: section `a` is painted
// from blocks alone; section `b` is handed `a`'s finished right edge in its
// left quarter and asked to carry on, so the join can be judged. `flat` is the
// stretch of the stored game's level 1; `hilly` is a hand-shaped version of it.
// Hazards and checkpoints are left as air: the game draws those as sprites.
//
// Without --live nothing is sent and a stand-in picture is made. With --live a
// paint makes exactly ONE image call (Muse Image about 1 cent, Nano Banana 3
// about 6 cents). Only the block picture and the game's title and tagline are
// sent. Keys are read from the environment (or --env-file) and never printed.
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import sharp from 'sharp';
import { editImageWith, parseImageEditModel } from '../packages/server/src/providers/image-edit';
import { MetaImageAdapter } from '../packages/server/src/providers/meta-image';
import { ConfigStore } from '../packages/server/src/storage/config';
import { repoRoot } from '../packages/server/src/util';

const TILE = 64;
const COLS = 32;
const ROWS = 18;
const W = COLS * TILE;
const H = ROWS * TILE;
const OVERLAP = 8;
const STRETCH = COLS * 2 - OVERLAP;
/** How much of a platform's cell the slab fills, from the top. */
const SLAB = 40;
/** Detail allowed past a terrain edge without counting as paint in the air. */
const FRINGE = { top: 20, side: 8, bottom: 12 };
const KEY = { r: 255, g: 0, b: 255 };

const GAME =
  'data/experiments/runs/platformer-v2-gen/rounds/_package/live1/data/games/g-vancv83igk';
const FLAT_FROM = 12;

const args = process.argv.slice(2);
const step = args[0];
const arg = (name: string) => {
  const at = args.indexOf(`--${name}`);
  return at < 0 ? undefined : args[at + 1];
};
const root = repoRoot();
const out = arg('out') && resolve(arg('out')!);
if (!out || !['guides', 'paint', 'score'].includes(step ?? '')) {
  console.error('Usage: npx tsx scripts/level-paint-lab.mts guides|paint|score --out <dir> [...]');
  process.exit(2);
}
mkdirSync(out, { recursive: true });

type Shape = 'flat' | 'hilly';
type Section = 'a' | 'b';

// ---- The two block levels ----------------------------------------------------

const game = JSON.parse(readFileSync(join(root, GAME, 'game.json'), 'utf8')) as {
  meta: { title: string; tagline: string };
  levels: { name: string; tiles: string[] }[];
};

function flatGrid(): string[] {
  return game.levels[0]!.tiles.map((row) => row.slice(FLAT_FROM, FLAT_FROM + STRETCH));
}

/** The same stretch with shaped ground: the top row of the ground in each
 * column (18 = a gap to the bottom), plus floating platforms and one island. */
function hillyGrid(): string[] {
  const top: number[] = [];
  const run = (count: number, y: number) => {
    for (let i = 0; i < count; i++) top.push(y);
  };
  run(5, 14);
  run(2, 18); // pit
  run(6, 14);
  top.push(13, 12, 11); // steps up
  run(8, 10); // plateau
  top.push(12, 13);
  run(6, 15); // valley
  top.push(14, 13, 12);
  run(7, 11); // ridge
  run(3, 18); // pit
  run(4, 12);
  top.push(13, 14);
  run(5, 15);
  if (top.length !== STRETCH) throw new Error(`hilly profile is ${top.length} columns`);
  const cells = Array.from({ length: ROWS }, () => Array<string>(STRETCH).fill('.'));
  top.forEach((y, x) => {
    for (let row = y; row < ROWS; row++) cells[row]![x] = '#';
  });
  const put = (x0: number, x1: number, y: number, ch: string) => {
    for (let x = x0; x <= x1; x++) cells[y]![x] = ch;
  };
  put(8, 11, 11, '='); // a step toward the plateau
  put(21, 24, 6, '='); // above the plateau
  put(27, 31, 9, '#'); // an island over the valley, two rows thick
  put(28, 30, 10, '#');
  put(34, 36, 8, '=');
  put(45, 47, 9, '='); // across the second pit
  put(50, 53, 7, '=');
  return cells.map((row) => row.join(''));
}

const grids: Record<Shape, string[]> = { flat: flatGrid(), hilly: hillyGrid() };

function sectionGrid(shape: Shape, section: Section): string[] {
  const from = section === 'a' ? 0 : COLS - OVERLAP;
  return grids[shape].map((row) => row.slice(from, from + COLS));
}

// ---- Block pictures and masks --------------------------------------------------

/** 1 where the painting should hold terrain, 0 where it should be air. */
function terrainMask(grid: string[]): Uint8Array {
  const mask = new Uint8Array(W * H);
  grid.forEach((row, ty) => {
    [...row].forEach((ch, tx) => {
      if (ch !== '#' && ch !== '=') return;
      const height = ch === '#' ? TILE : SLAB;
      for (let y = ty * TILE; y < ty * TILE + height; y++)
        mask.fill(1, y * W + tx * TILE, y * W + (tx + 1) * TILE);
    });
  });
  return mask;
}

/** The air that small detail may spill into: just past a terrain edge. */
function fringeMask(mask: Uint8Array): Uint8Array {
  const fringe = new Uint8Array(W * H);
  const at = (x: number, y: number) => x >= 0 && x < W && y >= 0 && y < H && mask[y * W + x] === 1;
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      if (mask[y * W + x]) continue;
      let near = false;
      for (let d = 1; d <= FRINGE.top && !near; d++) near = at(x, y + d);
      for (let d = 1; d <= FRINGE.bottom && !near; d++) near = at(x, y - d);
      for (let d = 1; d <= FRINGE.side && !near; d++) near = at(x - d, y) || at(x + d, y);
      if (near) fringe[y * W + x] = 1;
    }
  return fringe;
}

async function blockPicture(grid: string[]): Promise<Buffer> {
  let shapes = '';
  grid.forEach((row, ty) => {
    [...row].forEach((ch, tx) => {
      const x = tx * TILE;
      const y = ty * TILE;
      if (ch === '#') {
        shapes += `<rect x="${x}" y="${y}" width="${TILE}" height="${TILE}" fill="#7a7a7a"/>`;
        if (grid[ty - 1]?.[tx] !== '#')
          shapes += `<rect x="${x}" y="${y}" width="${TILE}" height="12" fill="#d0d0d0"/>`;
      } else if (ch === '=') {
        shapes += `<rect x="${x}" y="${y}" width="${TILE}" height="${SLAB}" fill="#2f6bff"/>`;
      }
    });
  });
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="#ff00ff"/>${shapes}</svg>`;
  return sharp(Buffer.from(svg)).png().toBuffer();
}

// ---- Prompts -------------------------------------------------------------------

const WORLD = `${game.meta.title}: ${game.meta.tagline} Stage "${game.levels[0]!.name}": an overgrown greenhouse of rich soil beds, moss, roots, terracotta, mossy stone and weathered timber.`;

function prompt(section: Section): string {
  return [
    'The attached picture is the collision blockout of one stretch of a side-scrolling platformer level, seen exactly side-on.',
    'Grey shapes are solid ground, and the pale band along their tops is the surface the hero walks on. Blue slabs are thin floating platforms. Flat magenta (#FF00FF) is empty air.',
    ...(section === 'b'
      ? [
          'The left quarter of the picture is ALREADY FINISHED terrain. Leave that part exactly as it is, and carry the same world, materials, palette, surface layer and level of detail across the rest of the blockout, so that no join can be seen where the finished part ends.',
        ]
      : []),
    `Repaint the blockout as finished game terrain for this world: ${WORLD}`,
    'Paint each ground mass as ONE continuous hand-painted piece of landscape, not as square tiles: no grid, no repeated blocks, no regular seams. Give the ground a distinct surface layer on top and a varied interior below it (soil strata, roots, buried stones, pots, pipes) that flows across the whole shape. Paint each floating platform as one sturdy plank, shelf or planter with a flat top.',
    'KEEP THE SILHOUETTE EXACTLY. Every grey and blue shape stays where it is, at the same size, with the same edges. Every walkable top stays flat and at exactly the same height. Vertical steps stay vertical steps. Do not add ground, platforms, ledges, ramps, bridges, pillars or walls; do not move, shrink, round off, remove or fill anything; do not close or narrow a gap.',
    'KEEP ALL EMPTY AIR FLAT PURE MAGENTA (#FF00FF): no sky, background, scenery, clouds, light rays, shadow or glow in it. Only small soft detail (grass blades, leaves, moss, short hanging roots) may poke a few pixels past a terrain edge.',
    'Polished high-density 16-bit SNES-era pixel art with crisp square pixel clusters, hard edges and limited flat colour ramps; no blur, photorealism, smooth vector shapes or 3D rendering.',
    'No characters, creatures, enemies, pickups, doors, signs, text, UI, frame or border. Same canvas, same framing, same scale.',
  ].join(' ');
}

// ---- Files ---------------------------------------------------------------------

const modelDir = (model: string) => join(out, model.replace(/[^a-z0-9]+/gi, '-').toLowerCase());
const guideFile = (shape: Shape, section: Section) =>
  join(out, 'guides', `${shape}-${section}.png`);

const isKey = (r: number, g: number, b: number) =>
  Math.abs(r - KEY.r) + Math.abs(g - KEY.g) + Math.abs(b - KEY.b) < 150 ||
  // A softened key: strongly magenta, far more red and blue than green.
  (r > 150 && b > 150 && g < 90 && Math.abs(r - b) < 70);

async function rgb(image: Buffer): Promise<Buffer> {
  return sharp(image)
    .resize(W, H, { fit: 'fill', kernel: 'lanczos3' })
    .removeAlpha()
    .raw()
    .toBuffer();
}

// ---- Steps ---------------------------------------------------------------------

if (step === 'guides') {
  mkdirSync(join(out, 'guides'), { recursive: true });
  for (const shape of ['flat', 'hilly'] as const) {
    for (const section of ['a', 'b'] as const)
      writeFileSync(guideFile(shape, section), await blockPicture(sectionGrid(shape, section)));
    writeFileSync(join(out, 'guides', `${shape}.txt`), grids[shape].join('\n') + '\n');
  }
  writeFileSync(join(out, 'guides', 'prompt-a.txt'), prompt('a'));
  writeFileSync(join(out, 'guides', 'prompt-b.txt'), prompt('b'));
  console.log(`wrote guides to ${join(out, 'guides')}`);
}

if (step === 'paint') {
  const shape = arg('shape') as Shape;
  const section = arg('section') as Section;
  const model = arg('model') ?? '';
  if (!['flat', 'hilly'].includes(shape) || !['a', 'b'].includes(section) || !model)
    throw new Error('paint needs --shape flat|hilly --section a|b --model meta|google:<id>');
  const live = args.includes('--live');
  const dir = modelDir(model);
  mkdirSync(dir, { recursive: true });
  const name = `${shape}-${section}`;

  // Section b starts from a's finished right edge in its left quarter.
  let input = await blockPicture(sectionGrid(shape, section));
  if (section === 'b') {
    const before = join(dir, `${shape}-a.png`);
    if (!existsSync(before)) throw new Error(`paint section a first: no ${before}`);
    const edge = await sharp(before)
      .extract({ left: (COLS - OVERLAP) * TILE, top: 0, width: OVERLAP * TILE, height: H })
      .png()
      .toBuffer();
    input = await sharp(input)
      .composite([{ input: edge, left: 0, top: 0 }])
      .png()
      .toBuffer();
  }
  writeFileSync(join(dir, `${name}.input.png`), input);

  const started = Date.now();
  let raw: Buffer;
  let costUsd: number | null = 0;
  if (!live) {
    // A stand-in: the blocks themselves, moved two pixels down, so the
    // scoring has a known answer (no paint in the air, tops two pixels low).
    const moved = await sharp(input)
      .extend({ top: 2, bottom: 0, left: 0, right: 0, background: '#ff00ff' })
      .png()
      .toBuffer();
    raw = await sharp(moved).extract({ left: 0, top: 0, width: W, height: H }).png().toBuffer();
  } else {
    const envFile = resolve(arg('env-file') ?? join(root, '.env'));
    if (existsSync(envFile)) process.loadEnvFile(envFile);
    if (model === 'meta') {
      const config = new ConfigStore(resolve(process.env.SPARKADE_DATA ?? join(root, 'data'))).get()
        .imageGeneration;
      const images = new MetaImageAdapter({
        baseUrl: config.baseUrl,
        model: config.model,
        apiKeyEnv: config.apiKeyEnv,
        timeoutMs: 240_000,
      });
      const result = await images.edit({
        prompt: prompt(section),
        image: input,
        imageMimeType: 'image/png',
        imageFilename: 'blockout.png',
        outputFormat: 'png',
        size: `${W}x${H}`,
      });
      raw = result.image;
      costUsd = (config.pricePerImageUsd ?? 0.01) * result.imageCount;
    } else {
      const answer = await editImageWith(
        parseImageEditModel(model),
        { prompt: prompt(section), image: input, width: W, height: H },
        { timeoutMs: 240_000 },
      );
      raw = answer.png;
      costUsd = answer.costUsd;
    }
  }
  const seconds = (Date.now() - started) / 1000;
  const size = await sharp(raw).metadata();
  writeFileSync(join(dir, `${name}.raw.png`), raw);
  writeFileSync(
    join(dir, `${name}.png`),
    await sharp(raw).resize(W, H, { fit: 'fill', kernel: 'lanczos3' }).png().toBuffer(),
  );
  const record = {
    model,
    shape,
    section,
    live,
    seconds,
    costUsd,
    rawWidth: size.width,
    rawHeight: size.height,
  };
  writeFileSync(join(dir, `${name}.json`), JSON.stringify(record, null, 1));
  console.log(
    `${model} ${name}: ${seconds.toFixed(1)}s, ${costUsd === null ? 'cost unknown' : `$${costUsd.toFixed(4)}`}, came back ${size.width}x${size.height}`,
  );
  const spend = arg('spend');
  if (live && spend)
    appendFileSync(
      resolve(spend),
      `${JSON.stringify({ at: new Date().toISOString(), what: `level paint lab: ${model} ${name} (rounds/_levelpaint)`, costUsd: costUsd ?? 0 })}\n`,
    );
}

if (step === 'score') {
  const { readdirSync } = await import('node:fs');
  const backdrop = await sharp(join(root, GAME, 'assets/platformer-backdrop-level-1.png'))
    .resize(W, H, { fit: 'cover', position: 'left' })
    .modulate({ brightness: 0.78 })
    .removeAlpha()
    .raw()
    .toBuffer();
  const results: Record<string, unknown>[] = [];
  for (const entry of readdirSync(out, { withFileTypes: true })) {
    if (!entry.isDirectory() || entry.name === 'guides') continue;
    const dir = join(out, entry.name);
    for (const shape of ['flat', 'hilly'] as const)
      for (const section of ['a', 'b'] as const) {
        const name = `${shape}-${section}`;
        const file = join(dir, `${name}.png`);
        if (!existsSync(file)) continue;
        const grid = sectionGrid(shape, section);
        const mask = terrainMask(grid);
        const fringe = fringeMask(mask);
        const pixels = await rgb(readFileSync(file));
        const painted = new Uint8Array(W * H);
        for (let i = 0; i < W * H; i++)
          painted[i] = isKey(pixels[i * 3]!, pixels[i * 3 + 1]!, pixels[i * 3 + 2]!) ? 0 : 1;
        // Section b's left quarter was handed over finished: score the rest.
        const fromX = section === 'b' ? OVERLAP * TILE : 0;

        let air = 0;
        let airPainted = 0;
        let farAir = 0;
        let farAirPainted = 0;
        let terrain = 0;
        let terrainMissing = 0;
        for (let y = 0; y < H; y++)
          for (let x = fromX; x < W; x++) {
            const i = y * W + x;
            if (mask[i]) {
              terrain++;
              if (!painted[i]) terrainMissing++;
            } else {
              air++;
              if (painted[i]) airPainted++;
              if (!fringe[i]) {
                farAir++;
                if (painted[i]) farAirPainted++;
              }
            }
          }

        // Where each walkable top landed: per column and exposed top, the
        // painted surface's row against the block's row.
        const offsets: number[] = [];
        let topsLost = 0;
        for (let ty = 0; ty < ROWS; ty++)
          for (let tx = 0; tx < COLS; tx++) {
            const ch = grid[ty]![tx]!;
            if (ch !== '#' && ch !== '=') continue;
            const above = grid[ty - 1]?.[tx];
            if (above === '#' || above === '=') continue;
            if (tx * TILE < fromX) continue;
            for (const x of [tx * TILE + 16, tx * TILE + 48]) {
              const want = ty * TILE;
              // Walk up from inside the block while the paint is solid.
              let y = want + 8;
              if (!painted[y * W + x]) {
                // No paint just under the top: look down for where it starts.
                while (y < Math.min(H, want + TILE) && !painted[y * W + x]) y++;
                if (y >= Math.min(H, want + TILE)) {
                  topsLost++;
                  continue;
                }
                offsets.push(y - want);
                continue;
              }
              while (y > 0 && y > want - TILE && painted[(y - 1) * W + x]) y--;
              offsets.push(y - want);
            }
          }
        const sorted = offsets.map(Math.abs).sort((a, b) => a - b);
        const pick = (q: number) =>
          sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * q))] ?? 0;
        const within = (px: number) =>
          sorted.filter((v) => v <= px).length / Math.max(1, sorted.length);

        // The game layer: paint kept inside the blocks and their fringe, laid
        // over the game's backdrop; and a picture of where it went wrong.
        const layer = Buffer.alloc(W * H * 3);
        const wrong = Buffer.alloc(W * H * 3);
        for (let i = 0; i < W * H; i++) {
          const keep = painted[i] && (mask[i] || fringe[i]);
          for (let c = 0; c < 3; c++) {
            layer[i * 3 + c] = keep ? pixels[i * 3 + c]! : backdrop[i * 3 + c]!;
            wrong[i * 3 + c] = Math.round(pixels[i * 3 + c]! * 0.35 + (painted[i] ? 60 : 20));
          }
          if (mask[i] && !painted[i]) {
            wrong[i * 3] = 40;
            wrong[i * 3 + 1] = 120;
            wrong[i * 3 + 2] = 255; // blocks left unpainted: blue
          } else if (!mask[i] && !fringe[i] && painted[i]) {
            wrong[i * 3] = 255;
            wrong[i * 3 + 1] = 40;
            wrong[i * 3 + 2] = 40; // paint in the air: red
          }
        }
        const save = (data: Buffer, suffix: string) =>
          sharp(data, { raw: { width: W, height: H, channels: 3 } })
            .png()
            .toFile(join(dir, `${name}.${suffix}.png`));
        await save(layer, 'game');
        await save(wrong, 'wrong');

        // The layer the game draws: the kept paint on a transparent ground.
        // A pixel beside the air that is still tinted with the key colour
        // (the model's soft edge) is dropped with it.
        const cut = Buffer.alloc(W * H * 4);
        const airNear = (x: number, y: number) => {
          for (let dy = -2; dy <= 2; dy++)
            for (let dx = -2; dx <= 2; dx++) {
              const nx = x + dx;
              const ny = y + dy;
              if (nx >= 0 && nx < W && ny >= 0 && ny < H && !painted[ny * W + nx]) return true;
            }
          return false;
        };
        for (let y = 0; y < H; y++)
          for (let x = 0; x < W; x++) {
            const i = y * W + x;
            if (!painted[i] || !(mask[i] || fringe[i])) continue;
            const r = pixels[i * 3]!;
            const g = pixels[i * 3 + 1]!;
            const b = pixels[i * 3 + 2]!;
            if (Math.min(r, b) - g > 45 && airNear(x, y)) continue;
            cut[i * 4] = r;
            cut[i * 4 + 1] = g;
            cut[i * 4 + 2] = b;
            cut[i * 4 + 3] = 255;
          }
        await sharp(cut, { raw: { width: W, height: H, channels: 4 } })
          .png()
          .toFile(join(dir, `${name}.layer.png`));

        const record = existsSync(join(dir, `${name}.json`))
          ? (JSON.parse(readFileSync(join(dir, `${name}.json`), 'utf8')) as Record<string, unknown>)
          : {};
        const pct = (n: number, d: number) => Math.round((1000 * n) / Math.max(1, d)) / 10;
        results.push({
          ...record,
          dir: entry.name,
          name,
          airPaintedPct: pct(airPainted, air),
          airPaintedBeyondFringePct: pct(farAirPainted, farAir),
          blocksUnpaintedPct: pct(terrainMissing, terrain),
          tops: sorted.length,
          topsLost,
          topOffsetMedianPx: pick(0.5),
          topOffsetP90Px: pick(0.9),
          topsWithin8pxPct: Math.round(within(8) * 1000) / 10,
          topsWithin16pxPct: Math.round(within(16) * 1000) / 10,
        });
      }
  }
  // The two sections of a stretch side by side as the game would show them:
  // section a whole, then section b from where its own painting starts. Also
  // how far section b changed the finished quarter it was handed (0 = kept).
  for (const entry of readdirSync(out, { withFileTypes: true })) {
    if (!entry.isDirectory() || entry.name === 'guides') continue;
    const dir = join(out, entry.name);
    for (const shape of ['flat', 'hilly'] as const) {
      const a = join(dir, `${shape}-a.game.png`);
      const b = join(dir, `${shape}-b.game.png`);
      if (!existsSync(a) || !existsSync(b)) continue;
      const own = await sharp(b)
        .extract({ left: OVERLAP * TILE, top: 0, width: W - OVERLAP * TILE, height: H })
        .png()
        .toBuffer();
      await sharp({
        create: { width: STRETCH * TILE, height: H, channels: 3, background: '#000000' },
      })
        .composite([
          { input: a, left: 0, top: 0 },
          { input: own, left: W, top: 0 },
        ])
        .png()
        .toFile(join(dir, `${shape}.game.png`));
      // The same two sections as one transparent layer, at full and half detail.
      const ownLayer = await sharp(join(dir, `${shape}-b.layer.png`))
        .extract({ left: OVERLAP * TILE, top: 0, width: W - OVERLAP * TILE, height: H })
        .png()
        .toBuffer();
      const layer = await sharp({
        create: {
          width: STRETCH * TILE,
          height: H,
          channels: 4,
          background: { r: 0, g: 0, b: 0, alpha: 0 },
        },
      })
        .composite([
          { input: join(dir, `${shape}-a.layer.png`), left: 0, top: 0 },
          { input: ownLayer, left: W, top: 0 },
        ])
        .png()
        .toBuffer();
      writeFileSync(join(dir, `${shape}.layer.png`), layer);
      writeFileSync(
        join(dir, `${shape}.layer-half.png`),
        await sharp(layer)
          .resize((STRETCH * TILE) / 2, H / 2, { kernel: 'nearest' })
          .png()
          .toBuffer(),
      );
      const quarter = { left: 0, top: 0, width: OVERLAP * TILE, height: H };
      const handed = await sharp(join(dir, `${shape}-b.input.png`))
        .extract(quarter)
        .removeAlpha()
        .raw()
        .toBuffer();
      const back = await sharp(join(dir, `${shape}-b.png`))
        .extract(quarter)
        .removeAlpha()
        .raw()
        .toBuffer();
      let diff = 0;
      for (let i = 0; i < handed.length; i++) diff += Math.abs(handed[i]! - back[i]!);
      const record = results.find((r) => r.dir === entry.name && r.name === `${shape}-b`);
      if (record) record.handedQuarterChange = Math.round((diff / handed.length) * 10) / 10;
    }
  }
  writeFileSync(join(out, 'results.json'), JSON.stringify(results, null, 1));
  console.table(
    results.map((r) => ({
      model: r.dir,
      piece: r.name,
      'air painted %': r.airPaintedBeyondFringePct,
      'blocks bare %': r.blocksUnpaintedPct,
      'top median px': r.topOffsetMedianPx,
      'top p90 px': r.topOffsetP90Px,
      'tops within 8px %': r.topsWithin8pxPct,
      'tops lost': r.topsLost,
      'handed part changed': r.handedQuarterChange ?? '',
      seconds: typeof r.seconds === 'number' ? Math.round(r.seconds) : '',
      cost: r.costUsd,
    })),
  );
}

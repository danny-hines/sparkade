// Level pack lab: a whole platformer level in ONE picture. The level (144
// tiles by 18) is cut into two strips of 72 tiles, laid one above the other
// with a black divider, handed to an image model as plain blocks, and the
// painted strips are cut back out and joined into the level's terrain layer.
// Follows scripts/level-paint-lab.mts, which painted 32 tiles a picture.
//
//   npx tsx scripts/level-pack-lab.mts guide --out <dir>
//   npx tsx scripts/level-pack-lab.mts paint --out <dir> --name <run> --size 2K|4K
//       --model google:<model id>|fal:<endpoint id>|meta:<model id> [--thinking minimal|medium|high]
//       [--live] [--env-file <.env>] [--spend <spend.jsonl>]
//   npx tsx scripts/level-pack-lab.mts score --out <dir>
//
// The block picture is 2720 x 1530 with 36 pixels a tile (2K) or 5440 x 3060
// with 72 (4K). Hazards and checkpoints are left as air: the game draws those
// as sprites. Without --live nothing is sent and a stand-in is made. With
// --live a paint makes exactly ONE image call; only the block picture and the
// game's title and tagline are sent. Keys are read from the environment (or
// --env-file) and never printed.
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import sharp from 'sharp';
import {
  GOOGLE_IMAGE_PRICING,
  GOOGLE_IMAGE_URL,
} from '../packages/server/src/providers/image-edit';
import { MetaImageAdapter } from '../packages/server/src/providers/meta-image';
import { repoRoot } from '../packages/server/src/util';

const COLS = 144;
const ROWS = 18;
const STRIP = 72;
const STRIPS = COLS / STRIP;
const SIZES = {
  '2K': { width: 2720, height: 1530, tile: 36 },
  '4K': { width: 5440, height: 3060, tile: 72 },
} as const;
type Size = keyof typeof SIZES;
/** A platform's slab, and the detail allowed past an edge, as parts of a tile. */
const SLAB = 0.625;
const FRINGE = { top: 0.32, side: 0.125, bottom: 0.19 };
const FAL_SEEDREAM_USD = 0.027;

const GAME =
  'data/experiments/runs/platformer-v2-gen/rounds/_package/live1/data/games/g-vancv83igk';

const args = process.argv.slice(2);
const step = args[0];
const arg = (name: string) => {
  const at = args.indexOf(`--${name}`);
  return at < 0 ? undefined : args[at + 1];
};
const root = repoRoot();
const out = arg('out') && resolve(arg('out')!);
if (!out || !['guide', 'paint', 'score'].includes(step ?? '')) {
  console.error('Usage: npx tsx scripts/level-pack-lab.mts guide|paint|score --out <dir> [...]');
  process.exit(2);
}
mkdirSync(out, { recursive: true });

const game = JSON.parse(readFileSync(join(root, GAME, 'game.json'), 'utf8')) as {
  meta: { title: string; tagline: string };
  levels: { name: string }[];
};

// ---- The level ---------------------------------------------------------------

/** A hand-shaped level: the top row of the ground in each column (18 = a pit
 * to the bottom), floating platforms and islands. Steps are at most three
 * tiles and pits at most three wide, as the platformer's jump allows. */
function level(): string[] {
  const top: number[] = [];
  const run = (count: number, y: number) => {
    for (let i = 0; i < count; i++) top.push(y);
  };
  run(5, 14);
  run(2, 18);
  run(6, 14);
  top.push(13, 12, 11);
  run(8, 10);
  top.push(12, 13);
  run(6, 15);
  top.push(14, 13, 12);
  run(7, 11);
  run(3, 18);
  run(4, 12);
  top.push(13, 14);
  run(5, 15); // 56 columns: the hilly stretch of the first trial
  top.push(14, 13);
  run(6, 12);
  run(2, 18);
  run(8, 12); // the cut between the two strips (column 72) is on this flat
  top.push(11, 10, 9);
  run(6, 8); // a high bluff
  top.push(10, 12, 14);
  run(7, 15); // a deep hollow
  run(3, 18);
  run(5, 15);
  top.push(13, 11);
  run(9, 10);
  top.push(11, 12, 13);
  run(6, 14);
  run(2, 18);
  run(6, 14);
  top.push(13, 12);
  run(10, 11);
  top.push(12, 13);
  run(COLS - top.length, 14);
  if (top.length !== COLS) throw new Error(`the level profile is ${top.length} columns`);
  const cells = Array.from({ length: ROWS }, () => Array<string>(COLS).fill('.'));
  top.forEach((y, x) => {
    for (let row = y; row < ROWS; row++) cells[row]![x] = '#';
  });
  const put = (x0: number, x1: number, y: number, ch: string) => {
    for (let x = x0; x <= x1; x++) cells[y]![x] = ch;
  };
  put(8, 11, 11, '=');
  put(21, 24, 6, '=');
  put(27, 31, 9, '#');
  put(28, 30, 10, '#');
  put(34, 36, 8, '=');
  put(45, 47, 9, '=');
  put(50, 53, 7, '=');
  put(59, 62, 8, '=');
  put(67, 70, 9, '=');
  put(93, 97, 11, '#'); // an island over the hollow
  put(94, 96, 12, '#');
  put(100, 102, 10, '=');
  put(112, 115, 6, '=');
  put(124, 127, 10, '=');
  put(134, 137, 7, '=');
  return cells.map((row) => row.join(''));
}

const grid = level();
const stripGrid = (strip: number) =>
  grid.map((row) => row.slice(strip * STRIP, (strip + 1) * STRIP));

// ---- The block picture -------------------------------------------------------

/** Where the strips sit in a picture of this size. */
function layout(size: Size) {
  const { width, height, tile } = SIZES[size];
  const x = Math.round((width - STRIP * tile) / 2);
  const y = Math.round((height - (STRIPS * ROWS + (STRIPS - 1)) * tile) / 2);
  return { width, height, tile, x, stripY: (strip: number) => y + strip * (ROWS + 1) * tile };
}

async function blockPicture(size: Size): Promise<Buffer> {
  const at = layout(size);
  const { tile } = at;
  let shapes = '';
  for (let strip = 0; strip < STRIPS; strip++) {
    const rows = stripGrid(strip);
    const y0 = at.stripY(strip);
    shapes += `<rect x="${at.x}" y="${y0}" width="${STRIP * tile}" height="${ROWS * tile}" fill="#ff00ff"/>`;
    rows.forEach((row, ty) => {
      [...row].forEach((ch, tx) => {
        const x = at.x + tx * tile;
        const y = y0 + ty * tile;
        if (ch === '#') {
          shapes += `<rect x="${x}" y="${y}" width="${tile}" height="${tile}" fill="#7a7a7a"/>`;
          if (rows[ty - 1]?.[tx] !== '#')
            shapes += `<rect x="${x}" y="${y}" width="${tile}" height="${Math.round(tile * 0.19)}" fill="#d0d0d0"/>`;
        } else if (ch === '=') {
          shapes += `<rect x="${x}" y="${y}" width="${tile}" height="${Math.round(tile * SLAB)}" fill="#2f6bff"/>`;
        }
      });
    });
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${at.width}" height="${at.height}" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="#000000"/>${shapes}</svg>`;
  return sharp(Buffer.from(svg)).png().toBuffer();
}

const WORLD = `${game.meta.title}: ${game.meta.tagline} Stage "${game.levels[0]!.name}": an overgrown greenhouse of rich soil beds, moss, roots, terracotta, mossy stone and weathered timber.`;

/** The style sentence. `chunky` is the one every earlier painting used;
 * `fine` asks for art pixels the size of the picture's own pixels. */
const STYLES: Record<string, string> = {
  chunky:
    'Polished high-density 16-bit SNES-era pixel art with crisp square pixel clusters, hard edges and limited flat colour ramps; no blur, photorealism, smooth vector shapes or 3D rendering.',
  painted:
    'A richly detailed hand-painted digital illustration at the full resolution of this picture, with fine brushwork, sharp small details and smooth shading. This is NOT pixel art: no visible square pixels, no blocky clusters, no retro game look; no photorealism or 3D rendering.',
  fine: 'Polished, very fine-grained pixel art in the spirit of a 16-bit game but at high resolution: every art pixel is exactly ONE pixel of this picture, never enlarged into visible square blocks, so each block of ground holds dozens of distinct pixels of detail across. Small crisp shapes, fine texture, hard edges and limited flat colour ramps; no chunky enlarged pixels, no blur, photorealism, smooth vector shapes or 3D rendering.',
};

const PROMPT = [
  'The attached picture is the collision blockout of a side-scrolling platformer level, seen exactly side-on. The level is too long for one row, so it is shown as TWO SEPARATE STRIPS, one above the other, on a black sheet: the lower strip carries on from the right end of the upper strip. The strips are not connected to each other up and down.',
  'Inside each strip: grey shapes are solid ground, and the pale band along their tops is the surface the hero walks on. Blue slabs are thin floating platforms. Flat magenta (#FF00FF) is empty air. Black is outside the level.',
  `Repaint the blockout as finished game terrain for this world: ${WORLD}`,
  'Paint each ground mass as ONE continuous hand-painted piece of landscape, not as square tiles: no grid, no repeated blocks, no regular seams. Give the ground a distinct surface layer on top and a varied interior below it (soil strata, roots, buried stones, pots, pipes) that flows across the whole shape. Paint each floating platform as one sturdy plank, shelf or planter with a flat top. Use the same materials, palette and level of detail in both strips, and paint the ground at the right end of the upper strip and the left end of the lower strip as the same piece of ground.',
  'KEEP THE SILHOUETTE EXACTLY. Every grey and blue shape stays where it is, at the same size, with the same edges. Every walkable top stays flat and at exactly the same height. Vertical steps stay vertical steps. Do not add ground, platforms, ledges, ramps, bridges, pillars or walls; do not move, shrink, round off, remove or fill anything; do not close or narrow a gap.',
  'KEEP ALL EMPTY AIR FLAT PURE MAGENTA (#FF00FF): no sky, background, scenery, clouds, light rays, shadow or glow in it. Only small soft detail (grass blades, leaves, moss, short hanging roots) may poke a few pixels past a terrain edge. KEEP ALL BLACK FLAT PURE BLACK: nothing crosses the black divider or the black border.',
  STYLES[arg('style') ?? 'chunky'] ?? STYLES['chunky']!,
  'No characters, creatures, enemies, pickups, doors, signs, text, UI or frame. Same canvas, same framing, same scale.',
].join(' ');

// ---- Providers ---------------------------------------------------------------

interface Painted {
  png: Buffer;
  costUsd: number | null;
  note?: string;
}

async function paintWithGoogle(
  model: string,
  image: Buffer,
  size: Size,
  thinking?: string,
): Promise<Painted> {
  const key = process.env.GEMINI_API_KEY?.trim();
  if (!key) throw new Error('GEMINI_API_KEY is not set');
  const response = await fetch(GOOGLE_IMAGE_URL, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-goog-api-key': key,
      'api-revision': '2026-05-20',
    },
    body: JSON.stringify({
      model,
      input: [
        { type: 'text', text: PROMPT },
        { type: 'image', mime_type: 'image/png', data: image.toString('base64') },
      ],
      response_format: {
        type: 'image',
        mime_type: 'image/png',
        aspect_ratio: '16:9',
        image_size: size,
      },
      ...(thinking ? { generation_config: { thinking_level: thinking } } : {}),
      store: false,
    }),
    signal: AbortSignal.timeout(420_000),
  });
  const text = await response.text();
  if (!response.ok) throw new Error(`Google ${model}: ${response.status} ${text.slice(0, 400)}`);
  const body = JSON.parse(text) as {
    steps?: { type?: string; content?: { type?: string; data?: string }[] }[];
    usage?: {
      total_input_tokens?: number;
      total_thought_tokens?: number;
      output_tokens_by_modality?: { modality?: string; tokens?: number }[];
    };
  };
  const data = (body.steps ?? [])
    .filter((s) => s.type === 'model_output')
    .flatMap((s) => s.content ?? [])
    .find((part) => part.type === 'image' && typeof part.data === 'string')?.data;
  if (!data) throw new Error(`Google ${model}: no image in the answer (${text.slice(0, 300)})`);
  const price = GOOGLE_IMAGE_PRICING[model];
  const usage = body.usage ?? {};
  const textOut = (usage.output_tokens_by_modality ?? [])
    .filter((entry) => entry.modality !== 'image')
    .reduce((sum, entry) => sum + (entry.tokens ?? 0), 0);
  const costUsd = price?.perImage[size]
    ? price.perImage[size]! +
      ((usage.total_input_tokens ?? 0) / 1e6) * price.inputPerM +
      (((usage.total_thought_tokens ?? 0) + textOut) / 1e6) * price.textOutputPerM
    : null;
  return {
    png: Buffer.from(data, 'base64'),
    costUsd,
    note: `input ${usage.total_input_tokens ?? '?'} tokens, thought ${usage.total_thought_tokens ?? '?'}`,
  };
}

async function paintWithFal(endpoint: string, image: Buffer, size: Size): Promise<Painted> {
  const key = process.env.FAL_KEY?.trim();
  if (!key) throw new Error('FAL_KEY is not set');
  const { width, height } = SIZES[size];
  const response = await fetch(`https://fal.run/${endpoint}`, {
    method: 'POST',
    headers: { Authorization: `Key ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      prompt: PROMPT,
      image_urls: [`data:image/png;base64,${image.toString('base64')}`],
      image_size: { width, height },
      num_images: 1,
      output_format: 'png',
    }),
    signal: AbortSignal.timeout(420_000),
  });
  const text = await response.text();
  if (!response.ok) throw new Error(`fal ${endpoint}: ${response.status} ${text.slice(0, 400)}`);
  const url = (JSON.parse(text) as { images?: { url?: string }[] }).images?.[0]?.url;
  if (!url) throw new Error(`fal ${endpoint}: no image in the answer (${text.slice(0, 300)})`);
  const png = url.startsWith('data:')
    ? Buffer.from(url.slice(url.indexOf(',') + 1), 'base64')
    : Buffer.from(await (await fetch(url)).arrayBuffer());
  return { png, costUsd: /seedream\/v5\/flash/.test(endpoint) ? FAL_SEEDREAM_USD : null };
}

/** Meta's image edit API. `muse-image-2.0` takes its size in exact pixels (up
 * to 4,608,000) and is billed a flat cent a picture, so a 4K sheet does not
 * fit: that is asked for at the 2K size. */
async function paintWithMeta(model: string, image: Buffer, size: Size): Promise<Painted> {
  const { width, height } =
    SIZES[size].width * SIZES[size].height > 4_608_000 ? SIZES['2K'] : SIZES[size];
  const result = await new MetaImageAdapter({ model, timeoutMs: 420_000 }).edit({
    prompt: PROMPT,
    image,
    imageMimeType: 'image/png',
    imageFilename: 'blocks.png',
    outputFormat: 'png',
    size: `${width}x${height}`,
  });
  return {
    png: result.image,
    costUsd: 0.01 * result.imageCount,
    ...(result.usage ? { note: `usage ${JSON.stringify(result.usage)}` } : {}),
  };
}

// ---- Scoring -----------------------------------------------------------------

const isKey = (r: number, g: number, b: number) =>
  Math.abs(r - 255) + g + Math.abs(b - 255) < 150 ||
  (r > 150 && b > 150 && g < 90 && Math.abs(r - b) < 70);
const isBlack = (r: number, g: number, b: number) => r + g + b < 60;

/** 1 where a strip's painting should hold terrain, at `tile` pixels a tile. */
function terrainMask(rows: string[], tile: number): Uint8Array {
  const w = STRIP * tile;
  const mask = new Uint8Array(w * ROWS * tile);
  rows.forEach((row, ty) => {
    [...row].forEach((ch, tx) => {
      if (ch !== '#' && ch !== '=') return;
      const height = ch === '#' ? tile : Math.round(tile * SLAB);
      for (let y = ty * tile; y < ty * tile + height; y++)
        mask.fill(1, y * w + tx * tile, y * w + (tx + 1) * tile);
    });
  });
  return mask;
}

function fringeMask(mask: Uint8Array, w: number, h: number, tile: number): Uint8Array {
  const fringe = new Uint8Array(w * h);
  const top = Math.round(FRINGE.top * tile);
  const side = Math.round(FRINGE.side * tile);
  const bottom = Math.round(FRINGE.bottom * tile);
  const at = (x: number, y: number) => x >= 0 && x < w && y >= 0 && y < h && mask[y * w + x] === 1;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      if (mask[y * w + x]) continue;
      let near = false;
      for (let d = 1; d <= top && !near; d++) near = at(x, y + d);
      for (let d = 1; d <= bottom && !near; d++) near = at(x, y - d);
      for (let d = 1; d <= side && !near; d++) near = at(x - d, y) || at(x + d, y);
      if (near) fringe[y * w + x] = 1;
    }
  return fringe;
}

// ---- Steps -------------------------------------------------------------------

if (step === 'guide') {
  for (const size of Object.keys(SIZES) as Size[])
    writeFileSync(join(out, `guide-${size}.png`), await blockPicture(size));
  writeFileSync(join(out, 'level.txt'), grid.join('\n') + '\n');
  writeFileSync(join(out, 'prompt.txt'), PROMPT);
  console.log(`wrote the guides and level.txt to ${out}`);
}

if (step === 'paint') {
  const name = arg('name');
  const model = arg('model') ?? '';
  const size = (arg('size') ?? '2K') as Size;
  const thinking = arg('thinking');
  if (!name || !model || !(size in SIZES))
    throw new Error('paint needs --name, --model and --size 2K|4K');
  const live = args.includes('--live');
  const dir = join(out, name);
  mkdirSync(dir, { recursive: true });
  const input = await blockPicture(size);
  const started = Date.now();
  let painted: Painted;
  if (!live) {
    // A stand-in with a known answer: the blocks themselves, three pixels low.
    const moved = await sharp(input)
      .extend({ top: 3, bottom: 0, left: 0, right: 0, background: '#000000' })
      .png()
      .toBuffer();
    painted = {
      png: await sharp(moved)
        .extract({ left: 0, top: 0, width: SIZES[size].width, height: SIZES[size].height })
        .png()
        .toBuffer(),
      costUsd: 0,
    };
  } else {
    const envFile = resolve(arg('env-file') ?? join(root, '.env'));
    if (existsSync(envFile)) process.loadEnvFile(envFile);
    const at = model.indexOf(':');
    const provider = model.slice(0, at);
    const id = model.slice(at + 1);
    if (provider === 'google') painted = await paintWithGoogle(id, input, size, thinking);
    else if (provider === 'fal') painted = await paintWithFal(id, input, size);
    else if (provider === 'meta') painted = await paintWithMeta(id, input, size);
    else throw new Error('--model is google:<model id>, fal:<endpoint id> or meta:<model id>');
  }
  const seconds = (Date.now() - started) / 1000;
  const raw = await sharp(painted.png).metadata();
  writeFileSync(join(dir, 'raw.png'), painted.png);
  const record = {
    name,
    model,
    size,
    thinking: thinking ?? 'default',
    live,
    seconds,
    costUsd: painted.costUsd,
    rawWidth: raw.width,
    rawHeight: raw.height,
    note: painted.note,
  };
  writeFileSync(join(dir, 'run.json'), JSON.stringify(record, null, 1));
  console.log(
    `${name}: ${seconds.toFixed(1)}s, ${painted.costUsd === null ? 'cost unknown' : `$${painted.costUsd.toFixed(4)}`}, came back ${raw.width}x${raw.height}${painted.note ? `, ${painted.note}` : ''}`,
  );
  const spend = arg('spend');
  if (live && spend)
    appendFileSync(
      resolve(spend),
      `${JSON.stringify({ at: new Date().toISOString(), what: `level pack lab: ${name} (${model}, ${size}, thinking ${thinking ?? 'default'}; rounds/_levelpaint/trial2)`, costUsd: painted.costUsd ?? 0 })}\n`,
    );
}

if (step === 'score') {
  const results: Record<string, unknown>[] = [];
  for (const entry of readdirSync(out, { withFileTypes: true })) {
    const dir = join(out, entry.name);
    if (!entry.isDirectory() || !existsSync(join(dir, 'run.json'))) continue;
    const record = JSON.parse(readFileSync(join(dir, 'run.json'), 'utf8')) as {
      size: Size;
    } & Record<string, unknown>;
    const at = layout(record.size);
    const { tile } = at;
    const w = STRIP * tile;
    const h = ROWS * tile;
    // The answer on the block picture's own canvas, whatever size came back.
    const whole = await sharp(readFileSync(join(dir, 'raw.png')))
      .resize(at.width, at.height, { fit: 'fill', kernel: 'lanczos3' })
      .removeAlpha()
      .raw()
      .toBuffer();
    const layer = Buffer.alloc(COLS * tile * h * 4);
    let air = 0;
    let airPainted = 0;
    let terrain = 0;
    let bare = 0;
    let blackInside = 0;
    const offsets: number[] = [];
    let topsLost = 0;
    for (let strip = 0; strip < STRIPS; strip++) {
      const rows = stripGrid(strip);
      const mask = terrainMask(rows, tile);
      const fringe = fringeMask(mask, w, h, tile);
      const y0 = at.stripY(strip);
      const px = (x: number, y: number) => (y0 + y) * at.width * 3 + (at.x + x) * 3;
      const painted = new Uint8Array(w * h);
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
          const i = px(x, y);
          const r = whole[i]!;
          const g = whole[i + 1]!;
          const b = whole[i + 2]!;
          const key = isKey(r, g, b);
          const black = isBlack(r, g, b);
          painted[y * w + x] = key || (black && !mask[y * w + x]) ? 0 : 1;
          if (black && mask[y * w + x]) blackInside++;
        }
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
          const i = y * w + x;
          if (mask[i]) {
            terrain++;
            if (!painted[i]) bare++;
          } else if (!fringe[i]) {
            air++;
            if (painted[i]) airPainted++;
          }
        }
      // Where each walkable top landed, measured in sixty-fourths of a tile.
      for (let ty = 0; ty < ROWS; ty++)
        for (let tx = 0; tx < STRIP; tx++) {
          const ch = rows[ty]![tx]!;
          if (ch !== '#' && ch !== '=') continue;
          const above = rows[ty - 1]?.[tx];
          if (above === '#' || above === '=') continue;
          for (const x of [Math.round((tx + 0.25) * tile), Math.round((tx + 0.75) * tile)]) {
            const want = ty * tile;
            let y = want + Math.round(tile / 8);
            if (!painted[y * w + x]) {
              while (y < Math.min(h, want + tile) && !painted[y * w + x]) y++;
              if (y >= Math.min(h, want + tile)) topsLost++;
              else offsets.push(((y - want) * 64) / tile);
              continue;
            }
            while (y > 0 && y > want - tile && painted[(y - 1) * w + x]) y--;
            offsets.push(((y - want) * 64) / tile);
          }
        }
      // The strip's kept paint into the level's layer, dropping edge pixels
      // still tinted with the key colour.
      const airNear = (x: number, y: number) => {
        for (let dy = -2; dy <= 2; dy++)
          for (let dx = -2; dx <= 2; dx++) {
            const nx = x + dx;
            const ny = y + dy;
            if (nx >= 0 && nx < w && ny >= 0 && ny < h && !painted[ny * w + nx]) return true;
          }
        return false;
      };
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
          const i = y * w + x;
          if (!painted[i] || !(mask[i] || fringe[i])) continue;
          const s = px(x, y);
          const r = whole[s]!;
          const g = whole[s + 1]!;
          const b = whole[s + 2]!;
          if (Math.min(r, b) - g > 45 && airNear(x, y)) continue;
          const t = (y * COLS * tile + strip * w + x) * 4;
          layer[t] = r;
          layer[t + 1] = g;
          layer[t + 2] = b;
          layer[t + 3] = 255;
        }
    }
    const layerPng = await sharp(layer, { raw: { width: COLS * tile, height: h, channels: 4 } })
      .png()
      .toBuffer();
    writeFileSync(join(dir, 'layer.png'), layerPng);
    // For looking at: the layer over the game's backdrop, as two rows.
    const backdrop = await sharp(join(root, GAME, 'assets/platformer-backdrop-level-1.png'))
      .resize(w, h, { fit: 'cover', position: 'left' })
      .modulate({ brightness: 0.78 })
      .png()
      .toBuffer();
    const rowsOut = [];
    for (let strip = 0; strip < STRIPS; strip++)
      rowsOut.push(
        await sharp(backdrop)
          .composite([
            {
              input: await sharp(layerPng)
                .extract({ left: strip * w, top: 0, width: w, height: h })
                .png()
                .toBuffer(),
            },
          ])
          .png()
          .toBuffer(),
      );
    await sharp({
      create: { width: w, height: h * STRIPS + 8, channels: 3, background: '#14141c' },
    })
      .composite(rowsOut.map((input, strip) => ({ input, left: 0, top: strip * (h + 8) })))
      .jpeg({ quality: 90 })
      .toFile(join(dir, 'game.jpg'));
    // The join between the strips, as the game shows it: 12 tiles either side.
    await sharp({ create: { width: 24 * tile, height: h, channels: 3, background: '#000000' } })
      .composite([
        {
          input: await sharp(backdrop)
            .extract({ left: 0, top: 0, width: 24 * tile, height: h })
            .png()
            .toBuffer(),
        },
        {
          input: await sharp(layerPng)
            .extract({ left: (STRIP - 12) * tile, top: 0, width: 24 * tile, height: h })
            .png()
            .toBuffer(),
        },
      ])
      .png()
      .toFile(join(dir, 'join.png'));

    const sorted = offsets.map(Math.abs).sort((a, b) => a - b);
    const pick = (q: number) =>
      Math.round(sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * q))] ?? 0);
    const pct = (n: number, d: number) => Math.round((1000 * n) / Math.max(1, d)) / 10;
    results.push({
      ...record,
      pixelsPerTile: tile,
      airPaintedPct: pct(airPainted, air),
      blocksBarePct: pct(bare, terrain),
      blackInsideBlocksPct: pct(blackInside, terrain),
      topsLost,
      topOffsetMedian64ths: pick(0.5),
      topOffsetP90_64ths: pick(0.9),
      topsWithinEighthTilePct: pct(sorted.filter((v) => v <= 8).length, sorted.length),
    });
  }
  writeFileSync(join(out, 'results.json'), JSON.stringify(results, null, 1));
  console.table(
    results.map((r) => ({
      run: r.name,
      'px/tile': r.pixelsPerTile,
      'air painted %': r.airPaintedPct,
      'blocks bare %': r.blocksBarePct,
      'top median /64': r.topOffsetMedian64ths,
      'top p90 /64': r.topOffsetP90_64ths,
      'tops within 1/8 tile %': r.topsWithinEighthTilePct,
      'tops lost': r.topsLost,
      seconds: typeof r.seconds === 'number' ? Math.round(r.seconds) : '',
      cost: typeof r.costUsd === 'number' ? Math.round(r.costUsd * 1000) / 1000 : r.costUsd,
      raw: `${r.rawWidth}x${r.rawHeight}`,
    })),
  );
}

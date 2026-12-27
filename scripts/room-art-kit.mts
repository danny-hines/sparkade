// What the scripts that paint a room's own art share (loading-room-art.mts,
// hangar-art.mts, gym-art.mts): one Muse Image 2.0 call at a time, recorded in the V2 spend
// ledger, and cutting a painting out of its flat magenta ground. Run by hand
// when a room's art changes, never by a kiosk or a job.
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import sharp from 'sharp';
import { httpJson, metaApiKeyFor } from '../packages/server/src/providers/base';
import { repoRoot } from '../packages/server/src/util';

const args = process.argv.slice(2);
export const arg = (name: string) => {
  const at = args.indexOf(`--${name}`);
  return at < 0 ? undefined : args[at + 1];
};
const all = (name: string) =>
  args.flatMap((value, at) => (value === `--${name}` && args[at + 1] ? [args[at + 1]!] : []));

export const root = repoRoot();
// A worktree has none: the keys come with the command there (--env-file).
if (existsSync(join(root, '.env'))) process.loadEnvFile(join(root, '.env'));
const ledger = join(root, 'data/experiments/runs/platformer-v2-gen/spend.jsonl');

export interface Cut {
  data: Buffer;
  width: number;
  height: number;
}

/** A painting with its flat magenta made see-through. The background's own
 * colour is read from the corners (a sheet's magenta drifts), and an edge
 * pixel gives back the share of magenta mixed into it. */
export async function cutOut(file: string): Promise<Cut> {
  const { data, info } = await sharp(file)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const { width, height } = info;
  const corner = (x: number, y: number) => {
    const at = (y * width + x) * 4;
    return [data[at]!, data[at + 1]!, data[at + 2]!];
  };
  const corners = [
    corner(4, 4),
    corner(width - 5, 4),
    corner(4, height - 5),
    corner(width - 5, height - 5),
  ];
  const back = [0, 1, 2].map((c) => corners.map((rgb) => rgb[c]!).sort((a, b) => a - b)[1]!);
  const full = Math.min(back[0]!, back[2]!) - back[1]!;
  for (let at = 0; at < data.length; at += 4) {
    const share = (Math.min(data[at]!, data[at + 2]!) - data[at + 1]!) / full;
    const mixed = Math.max(0, Math.min(1, (share - 0.1) / 0.72));
    const alpha = 1 - mixed;
    data[at + 3] = Math.round(alpha * 255);
    if (mixed > 0 && alpha > 0)
      for (let c = 0; c < 3; c++)
        data[at + c] = Math.max(0, Math.min(255, (data[at + c]! - mixed * back[c]!) / alpha));
  }
  return { data, width, height };
}

export const asSharp = (cut: Cut) =>
  sharp(cut.data, { raw: { width: cut.width, height: cut.height, channels: 4 } });

/** The part of a cut inside a box given in shares of the picture, trimmed to
 * what is painted there. */
export async function trimmed(cut: Cut, box = { x0: 0, y0: 0, x1: 1, y1: 1 }): Promise<Cut> {
  const x0 = Math.round(box.x0 * cut.width);
  const y0 = Math.round(box.y0 * cut.height);
  const x1 = Math.round(box.x1 * cut.width);
  const y1 = Math.round(box.y1 * cut.height);
  // A row or column counts once it holds more than a stray speck.
  const solid = (x: number, y: number) => (cut.data[(y * cut.width + x) * 4 + 3]! > 128 ? 1 : 0);
  const rows = Array.from({ length: y1 - y0 }, (_, y) => {
    let n = 0;
    for (let x = x0; x < x1; x++) n += solid(x, y + y0);
    return n > 3;
  });
  const cols = Array.from({ length: x1 - x0 }, (_, x) => {
    let n = 0;
    for (let y = y0; y < y1; y++) n += solid(x + x0, y);
    return n > 3;
  });
  const left = x0 + cols.indexOf(true);
  const top = y0 + rows.indexOf(true);
  const width = x0 + cols.lastIndexOf(true) + 1 - left;
  const height = y0 + rows.lastIndexOf(true) + 1 - top;
  const data = await asSharp(cut).extract({ left, top, width, height }).raw().toBuffer();
  return { data, width, height };
}

/** Objects side by side in one band of a sheet, left to right. */
export async function inBand(cut: Cut, y0: number, y1: number): Promise<Cut[]> {
  const from = Math.round(y0 * cut.height);
  const to = Math.round(y1 * cut.height);
  const runs: [number, number][] = [];
  for (let x = 0; x < cut.width; x++) {
    let n = 0;
    for (let y = from; y < to; y++) if (cut.data[(y * cut.width + x) * 4 + 3]! > 128) n++;
    if (n <= 3) continue;
    const last = runs.at(-1);
    if (last && x - last[1] <= 6) last[1] = x;
    else runs.push([x, x]);
  }
  return Promise.all(
    runs
      .filter(([a, b]) => b - a > 40)
      .map(([a, b]) => trimmed(cut, { x0: a / cut.width, x1: (b + 1) / cut.width, y0, y1 })),
  );
}

export const sized = (cut: Cut, width: number, height: number): Promise<Buffer> =>
  asSharp(cut)
    .resize(Math.round(width), Math.round(height), { fit: 'fill', kernel: 'lanczos3' })
    .png()
    .toBuffer();

export interface RoomArtJob {
  /** Its folder under data/experiments. */
  folder: string;
  /** How its rows in the ledger begin. */
  what: string;
  /** The ledger's tag, and what may be spent under it in all. */
  budget: string;
  limitUsd?: number;
}

/** A Muse Image 2.0 picture, whatever its size. */
const PRICE = 0.01;

export function roomArtKit(job: RoomArtJob) {
  const outDir = join(root, 'data/experiments', job.folder);
  mkdirSync(outDir, { recursive: true });

  /** Calls that are on their way: they are paid for, but not in the ledger yet. */
  let underWay = 0;
  function checkLimit(next: number): void {
    if (job.limitUsd === undefined) return;
    const spent = readFileSync(ledger, 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((line) => JSON.parse(line) as { budget?: string; costUsd: number })
      .filter(({ budget }) => budget === job.budget)
      .reduce((sum, { costUsd }) => sum + costUsd, 0);
    if (spent + underWay + next > job.limitUsd + 1e-9)
      throw new Error(`${job.budget}: $${spent.toFixed(2)} of $${job.limitUsd} is spent`);
  }

  function spend(what: string, costUsd: number): void {
    const row = {
      at: new Date().toISOString(),
      what: `${job.what}: ${what}`,
      costUsd,
      budget: job.budget,
    };
    appendFileSync(ledger, `${JSON.stringify(row)}\n`);
  }

  async function paint(input: {
    name: string;
    prompt: string;
    width: number;
    height: number;
    pictures?: Buffer[];
  }): Promise<Buffer> {
    checkLimit(PRICE);
    underWay += PRICE;
    try {
      return await ask(input);
    } finally {
      underWay -= PRICE;
    }
  }

  async function ask(input: Parameters<typeof paint>[0]): Promise<Buffer> {
    const key = metaApiKeyFor('META_API_KEY', 'meta-image');
    const fields = {
      model: 'muse-image-2.0',
      prompt: input.prompt,
      n: '1',
      response_format: 'b64_json',
      output_format: 'png',
      size: `${input.width}x${input.height}`,
    };
    const pictures = input.pictures ?? [];
    let body: { data?: { b64_json?: string }[] };
    if (pictures.length) {
      const form = new FormData();
      for (const [name, value] of Object.entries(fields)) form.append(name, value);
      pictures.forEach((picture, index) =>
        form.append(
          'image',
          new Blob([new Uint8Array(picture)], { type: 'image/png' }),
          `image${index + 1}.png`,
        ),
      );
      body = await httpJson('https://api.meta.ai/v1/images/edits', {
        headers: { Authorization: `Bearer ${key}` },
        body: form,
        timeoutMs: 180_000,
      });
    } else
      body = await httpJson('https://api.meta.ai/v1/images/generations', {
        headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...fields, n: 1 }),
        timeoutMs: 180_000,
      });
    const encoded = body.data?.[0]?.b64_json;
    if (!encoded) throw new Error(`${input.name}: no picture came back`);
    spend(input.name, PRICE);
    return Buffer.from(encoded, 'base64');
  }

  async function paintCommand(): Promise<void> {
    const name = arg('name')!;
    const prompt = readFileSync(resolve(arg('prompt-file')!), 'utf8').trim();
    const [width, height] = arg('size')!.split('x').map(Number) as [number, number];
    const pictures = await Promise.all(
      [...(arg('image') ? [arg('image')!] : []), ...all('ref')].map((file) =>
        sharp(resolve(file)).png().toBuffer(),
      ),
    );
    let first = 1;
    while (existsSync(join(outDir, `${name}-${first}.png`))) first++;
    writeFileSync(join(outDir, `${name}-${first}.txt`), `${prompt}\n`);
    const results = await Promise.allSettled(
      Array.from({ length: Number(arg('tries') ?? 1) }, async (_, index) => {
        const png = await paint({ name, prompt, width, height, pictures });
        const file = join(outDir, `${name}-${first + index}.png`);
        writeFileSync(file, png);
        return file;
      }),
    );
    for (const result of results)
      console.log(result.status === 'fulfilled' ? result.value : `FAILED ${String(result.reason)}`);
  }

  return { outDir, spend, paint, paintCommand };
}

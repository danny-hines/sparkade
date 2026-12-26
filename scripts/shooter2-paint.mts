// Shooter V2 lab: one paid call, held to a spending limit and written to the
// runs' spending log. Shared by the scripts that paint and that make music.
// Keys are read from .env and never printed.
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { MetaImageAdapter } from '../packages/server/src/providers/meta-image';
import {
  editImageWith,
  imageEditExpectedCost,
  parseImageEditModel,
} from '../packages/server/src/providers/image-edit';
import { repoRoot } from '../packages/server/src/util';

export interface PaintJob {
  name: string;
  model: string;
  prompt: string;
  width: number;
  height: number;
  image?: string;
  references?: string[];
}

const root = repoRoot();
const ledger = join(root, 'data/experiments/runs/platformer-v2-gen/spend.jsonl');

export function readKeys(): void {
  for (const line of readFileSync(join(root, '.env'), 'utf8').split('\n')) {
    const match = /^(META_API_KEY|GEMINI_API_KEY|FAL_KEY)=(.*)$/.exec(line.trim());
    if (match) process.env[match[1]!] ||= match[2]!.replace(/^["']|["']$/g, '');
  }
}

export class Budget {
  private inFlight = 0;
  constructor(
    readonly tag: string,
    readonly limitUsd: number,
  ) {}

  spent(): number {
    return readFileSync(ledger, 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((line) => JSON.parse(line) as { costUsd?: number; budget?: string })
      .filter((entry) => entry.budget === this.tag)
      .reduce((sum, entry) => sum + (entry.costUsd ?? 0), 0);
  }

  /** Runs a call expected to cost `usd`; it answers what it did cost. Nothing
   * is sent when that would pass the limit. */
  async spend<T>(what: string, usd: number, call: () => Promise<{ value: T; costUsd: number }>) {
    if (this.spent() + this.inFlight + usd > this.limitUsd)
      throw new Error(`${what}: that would pass the limit; not sent`);
    this.inFlight += usd;
    try {
      const { value, costUsd } = await call();
      const line = { at: new Date().toISOString(), what, costUsd, budget: this.tag };
      appendFileSync(ledger, `${JSON.stringify(line)}\n`);
      return value;
    } finally {
      this.inFlight -= usd;
    }
  }
}

export function paintCost(job: PaintJob): number {
  const cost = imageEditExpectedCost(parseImageEditModel(job.model));
  if (cost === null) throw new Error(`${job.name}: no known price for ${job.model}`);
  return cost;
}

/** Paints one picture into `out` and returns its path. */
export async function paint(job: PaintJob, budget: Budget, out: string): Promise<string> {
  mkdirSync(resolve(root, out), { recursive: true });
  const target = join(resolve(root, out), `${job.name}.png`);
  if (existsSync(target)) throw new Error(`${job.name}: already painted; name it anew`);
  const model = parseImageEditModel(job.model);
  const expected = paintCost(job);
  const png = await budget.spend(`shooter v2: ${job.name} (${job.model})`, expected, async () => {
    if (job.image) {
      const answer = await editImageWith(model, {
        prompt: job.prompt,
        image: readFileSync(resolve(root, job.image)),
        references: job.references?.map((path) => readFileSync(resolve(root, path))),
        width: job.width,
        height: job.height,
      });
      return { value: answer.png, costUsd: answer.costUsd ?? expected };
    }
    if (model.provider !== 'meta') throw new Error(`${job.name}: ${job.model} needs a picture`);
    const answer = await new MetaImageAdapter({
      model: model.model,
      apiKeyEnv: 'META_API_KEY',
      timeoutMs: 240_000,
    }).generate({ prompt: job.prompt, size: `${job.width}x${job.height}` });
    return { value: answer.image, costUsd: expected * answer.imageCount };
  });
  writeFileSync(target, png);
  writeFileSync(target.replace(/\.png$/, '.prompt.txt'), job.prompt);
  return target;
}

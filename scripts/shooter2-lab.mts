// Shooter V2 lab: the paid picture calls of the V2 shooter's trials, held to a
// spending limit. Each job is one call: a picture painted from words alone, or
// an edit of a picture (with further pictures to look at, for Muse Image).
//
//   npx tsx scripts/shooter2-lab.mts <jobs.json> [--live]
//
// jobs.json: { "budget": "<tag>", "limitUsd": 0.4, "out": "<dir>", "jobs": [
//   { "name", "model": "meta:muse-image-2.0", "prompt", "width", "height",
//     "image"?: "<png>", "references"?: ["<png>"] } ] }
//
// Without --live nothing is sent; the plan and its expected cost are printed.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Budget, paint, paintCost, readKeys, type PaintJob } from './shooter2-paint.mts';

const file = process.argv[2];
if (!file) {
  console.error('Usage: npx tsx scripts/shooter2-lab.mts <jobs.json> [--live]');
  process.exit(2);
}
const plan = JSON.parse(readFileSync(resolve(file), 'utf8')) as {
  budget: string;
  limitUsd: number;
  out: string;
  jobs: PaintJob[];
};
const budget = new Budget(plan.budget, plan.limitUsd);
const expected = plan.jobs.reduce((sum, job) => sum + paintCost(job), 0);
const spent = budget.spent();
console.log(
  `${plan.jobs.length} call(s), about $${expected.toFixed(3)}; ${plan.budget} has spent $${spent.toFixed(3)} of $${plan.limitUsd.toFixed(2)}`,
);
if (spent + expected > plan.limitUsd) throw new Error('that would pass the limit; nothing sent');
if (!process.argv.includes('--live')) process.exit(0);
readKeys();
const settled = await Promise.allSettled(
  plan.jobs.map(async (job) => {
    const started = Date.now();
    await paint(job, budget, plan.out);
    return `${job.name}: ${((Date.now() - started) / 1000).toFixed(0)} s`;
  }),
);
for (const result of settled)
  console.log(
    result.status === 'fulfilled' ? result.value : `FAILED ${String(result.reason).slice(0, 400)}`,
  );

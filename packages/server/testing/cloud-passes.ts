// A generation job run to its end as a cloud host runs it: resumable passes
// (pipeline/durable-pass.ts), each on a fresh filesystem, with every paid call
// a step answered between two of them. It lives outside test/ because the website's
// tests use it too, and .vercelignore keeps packages/server/test off the build that
// type-checks them.
import { expect, vi } from 'vitest';
import type { SparkadeConfig } from '@sparkade/shared';
import {
  advancePipeline,
  collectFiles,
  type PassCheckpoint,
  type ProviderResult,
  type ProviderTask,
} from '../src/pipeline/durable-pass';
import { executeProviderTask, providerUsageEvent } from '../src/pipeline/durable-provider';
import { JobState } from '../src/pipeline/job-state';
import { GenerationRunner } from '../src/pipeline/runner';
import { SseHub } from '../src/pipeline/sse';
import { GameFiles } from '../src/storage/files';

/** Job state as Postgres JSONB returns it (keys shortest first, then bytewise). */
function jsonbRoundTrip<T>(value: T): T {
  return JSON.parse(JSON.stringify(value), (_key, item: unknown) =>
    item && typeof item === 'object' && !Array.isArray(item)
      ? Object.fromEntries(
          Object.entries(item).sort(
            ([a], [b]) => a.length - b.length || Buffer.compare(Buffer.from(a), Buffer.from(b)),
          ),
        )
      : item,
  ) as T;
}

export type CloudAnswer = (task: ProviderTask, gameId: string) => Promise<ProviderResult>;
export type PassOutput = Awaited<ReturnType<typeof advancePipeline>>;
export interface CloudWatch {
  /** Steps answered last, one a pass, once nothing else waits. */
  hold?: (task: ProviderTask) => boolean;
  onPass?: (output: PassOutput) => void;
}

/** Runs `inputs` in `dir`. Every pending step is answered once by `answer`
 * (the mock provider by default); a refused one is answered with its error. */
export async function runCloudPasses(
  config: SparkadeConfig,
  inputs: Parameters<GenerationRunner['createJob']>[0],
  { dir, answer, watch = {} }: { dir: string; answer?: CloudAnswer; watch?: CloudWatch },
) {
  vi.stubEnv('SPARKADE_PROVIDER', 'mock');
  vi.stubEnv('SPARKADE_MOCK_FAST', '1');
  const db = new JobState();
  db.state.config = config;
  new GenerationRunner(db, new GameFiles(dir), { get: () => config }, new SseHub()).createJob(
    inputs,
    { defer: true },
  );
  let checkpoint: PassCheckpoint = { state: db.state, files: collectFiles(dir) };
  const responses: Record<string, ProviderResult> = {};
  const tasks: ProviderTask[] = [];
  const passMs: number[] = [];
  const held = new Map<string, ProviderTask>();
  let passes = 0;
  for (; passes < 60; passes++) {
    const started = performance.now();
    const output = await advancePipeline(
      { ...JSON.parse(JSON.stringify(checkpoint)), state: jsonbRoundTrip(checkpoint.state) },
      async (id) => responses[id],
      config,
      Object.keys(responses),
    );
    passMs.push(performance.now() - started);
    checkpoint = output;
    watch.onPass?.(output);
    if (output.state.job?.status === 'failed')
      throw new Error(`job failed: ${JSON.stringify(output.state.job.error)}`);
    if (output.state.job?.status === 'done') break;
    expect(output.pending.length).toBeGreaterThan(0);
    // Left for a later pass although they are answered: that one follows at once.
    const answered = new Set(output.held);
    let due = output.pending.filter((task) => !held.has(task.id) && !answered.has(task.id));
    for (const task of due) if (watch.hold?.(task)) held.set(task.id, task);
    due = due.filter((task) => !held.has(task.id));
    if (!due.length && !answered.size) {
      const [next] = held.values();
      due = [next!];
      held.delete(next!.id);
    }
    for (const task of due) {
      // A step that was answered is never asked for again.
      expect(responses[task.id]).toBeUndefined();
      tasks.push(task);
      responses[task.id] = await (
        answer
          ? answer(task, output.state.job!.gameId)
          : executeProviderTask(task, config, output.state.job!.gameId)
      ).catch((error: unknown): ProviderResult => ({
        kind: 'error',
        message: error instanceof Error ? error.message : String(error),
        status: 400,
      }));
      checkpoint.state.usage.push(
        providerUsageEvent(task, responses[task.id]!, checkpoint.state, 1),
      );
    }
  }
  const gameId = checkpoint.state.job!.gameId;
  const read = <T>(path: string): T =>
    JSON.parse(Buffer.from(checkpoint.files[`games/${gameId}/${path}`]!, 'base64').toString()) as T;
  return { checkpoint, tasks, passes, passMs, gameId, read };
}

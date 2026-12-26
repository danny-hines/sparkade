import type { GameRow } from '../storage/db';
import { createHash } from 'node:crypto';
import { mkdtempSync, readdirSync, readFileSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import type {
  CompleteRequest,
  CompleteResponse,
  GameAssetManifest,
  GameSpec,
  SparkadeConfig,
  StageName,
} from '@sparkade/shared';
import { GenerationRunner } from './runner';
import { JobState, type PipelineState } from './job-state';
import { GameFiles } from '../storage/files';
import { SseHub } from './sse';
import { ProviderAuthError, ProviderHttpError } from '../providers/base';
import type { SegmentationMaskRecord } from '@meta-sam/parser';
import {
  PipelineSuspended,
  type DurableImageEditRequest,
  type DurableImageRequest,
  type DurableMusicRequest,
  type DurableSegmentRequest,
} from './durable';

export type ProviderTask =
  | {
      id: string;
      kind: 'text';
      stage: StageName;
      model: string;
      request: Omit<CompleteRequest, 'image'> & { image?: string };
    }
  | {
      id: string;
      kind: 'image';
      request: Omit<DurableImageRequest, 'reference'> & { reference?: string };
    }
  | {
      id: string;
      kind: 'segment';
      request: Omit<DurableSegmentRequest, 'image'> & { image: string };
    }
  | {
      id: string;
      kind: 'image-edit';
      request: Omit<DurableImageEditRequest, 'image' | 'references'> & {
        /** Absent for a picture painted from the words alone. */
        image?: string;
        /** Base64, as `image` is. Absent when none are sent. */
        references?: string[];
      };
    }
  | { id: string; kind: 'music'; request: DurableMusicRequest };
export type ProviderResult =
  | { kind: 'text'; response: CompleteResponse }
  | { kind: 'image'; image: string; imageCount: number }
  | { kind: 'segment'; masks: SegmentationMaskRecord[] }
  /** `costUsd` is what the provider's own answer says the call cost. */
  | { kind: 'image-edit'; image: string; costUsd: number | null }
  | { kind: 'music'; audio: string; costUsd: number | null }
  | { kind: 'error'; message: string; status: number };
export interface PassCheckpoint {
  history?: Array<{ game: GameRow; spec: GameSpec }>;
  state: PipelineState;
  files: Record<string, string>;
}

export interface PassTimings {
  restoreMs: number;
  runMs: number;
  collectMs: number;
  fileCount: number;
}

export function collectFiles(root: string): Record<string, string> {
  const files: Record<string, string> = {};
  const walk = (dir: string, prefix: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const name = prefix + entry.name;
      if (entry.isDirectory()) walk(join(dir, entry.name), name + '/');
      else if (entry.isFile()) files[name] = readFileSync(join(dir, entry.name)).toString('base64');
    }
  };
  walk(root, '');
  return files;
}

/** A value that changes when the game a kiosk would download changes: its
 * spec, or any of its files. Its meta.json is left out, because the running
 * cost in it changes at every step. */
function gameVersion(files: Record<string, string>, gameId: string): string {
  const text = (name: string) =>
    Buffer.from(files[`games/${gameId}/${name}`] ?? '', 'base64').toString('utf8');
  const { assets } = JSON.parse(text('assets/manifest.json')) as GameAssetManifest;
  return createHash('sha256')
    .update(text('game.json'))
    .update(
      assets
        .map((asset) => `${asset.role}:${asset.sha256}`)
        .sort()
        .join('\n'),
    )
    .digest('hex')
    .slice(0, 16);
}

export function restoreFiles(root: string, files: Record<string, string>) {
  for (const [path, data] of Object.entries(files)) {
    if (path.startsWith('/') || path.split('/').some((p) => p === '..' || !p))
      throw new Error('Invalid checkpoint path');
    const dest = join(root, path);
    mkdirSync(dirname(dest), { recursive: true });
    writeFileSync(dest, Buffer.from(data, 'base64'), { mode: 0o600 });
  }
}

/** Run deterministic processing until it needs external work. Missing requests
 * suspend together, allowing independent image calls to become parallel durable
 * steps. Only completed provider responses enter this pass; no network calls or
 * SQLite database are used. Every pass starts in a fresh temporary directory. */
export async function advancePipeline(
  checkpoint: PassCheckpoint,
  responses: Record<string, ProviderResult> | ((id: string) => Promise<ProviderResult | undefined>),
  config: SparkadeConfig,
): Promise<PassCheckpoint & { pending: ProviderTask[]; timings: PassTimings }> {
  const root = mkdtempSync(join(tmpdir(), 'sparkade-pass-'));
  const db = new JobState(structuredClone(checkpoint.state));
  const abort = new AbortController();
  const pending = new Map<string, ProviderTask>();
  const responseReadFailures: unknown[] = [];
  const occurrences = new Map<string, number>();
  let stillToCome: string[] | null = null;
  const request = async (
    task:
      | Omit<Extract<ProviderTask, { kind: 'text' }>, 'id'>
      | Omit<Extract<ProviderTask, { kind: 'image' }>, 'id'>
      | Omit<Extract<ProviderTask, { kind: 'segment' }>, 'id'>
      | Omit<Extract<ProviderTask, { kind: 'image-edit' }>, 'id'>
      | Omit<Extract<ProviderTask, { kind: 'music' }>, 'id'>,
  ) => {
    const base = createHash('sha256').update(JSON.stringify(task)).digest('hex');
    const count = occurrences.get(base) ?? 0;
    occurrences.set(base, count + 1);
    const id = `${base}-${count}`;
    const result =
      typeof responses === 'function'
        ? await responses(id).catch((error: unknown) => {
            responseReadFailures.push(error);
            throw error;
          })
        : responses[id];
    if (result) {
      if (result.kind === 'error') {
        if (result.status === 401 || result.status === 403)
          throw new ProviderAuthError(result.message);
        throw new ProviderHttpError(result.message, result.status, null, '');
      }
      return { id, result };
    }
    pending.set(id, { ...task, id } as ProviderTask);
    // Suspend just this branch. Siblings finish processing and discover their
    // own dependencies before the runner's structured join saves the pass.
    throw new PipelineSuspended();
  };
  try {
    const restoreStart = performance.now();
    restoreFiles(root, checkpoint.files);
    const restoreMs = performance.now() - restoreStart;
    const gameFiles = new GameFiles(root);
    const localSpec = gameFiles.readSpec.bind(gameFiles);
    gameFiles.readSpec = (id) =>
      checkpoint.history?.find((h) => h.game.id === id)?.spec ?? localSpec(id);
    const runner = new GenerationRunner(
      db,
      gameFiles,
      { get: () => config },
      new SseHub(),
      () => checkpoint.history?.map((h) => h.game) ?? [],
      {
        abort,
        suspended: () => pending.size > 0,
        opened: (roles) => {
          stillToCome = roles;
        },
        complete: async (stage, req, model) => {
          const { id, result } = await request({
            kind: 'text',
            stage,
            model,
            request: { ...req, image: req.image?.toString('base64') },
          });
          if (result.kind !== 'text') throw new Error('Unexpected response type');
          return { ...result.response, durableRequestId: `${db.state.job!.attempt}:${id}` };
        },
        image: async (req) => {
          const { id, result } = await request({
            kind: 'image',
            request: { ...req, reference: req.reference?.toString('base64') },
          });
          if (result.kind !== 'image') throw new Error('Unexpected response type');
          return {
            image: Buffer.from(result.image, 'base64'),
            imageCount: result.imageCount,
            durableRequestId: `${db.state.job!.attempt}:${id}`,
          };
        },
        segment: async (req) => {
          const { id, result } = await request({
            kind: 'segment',
            request: { ...req, image: req.image.toString('base64') },
          });
          if (result.kind !== 'segment') throw new Error('Unexpected response type');
          return { masks: result.masks, durableRequestId: `${db.state.job!.attempt}:${id}` };
        },
        imageEdit: async (req) => {
          const { id, result } = await request({
            kind: 'image-edit',
            // `image` keeps its place in the request: a step's id is the hash
            // of it, and a job may outlive an update of its host.
            request: (({ references, ...rest }) => ({
              ...(rest.image
                ? { ...rest, image: rest.image.toString('base64') }
                : (({ image: _none, ...words }) => words)(rest)),
              // Left out when there are none, so a job admitted before
              // references existed asks for exactly the same step.
              ...(references?.length
                ? { references: references.map((picture) => picture.toString('base64')) }
                : {}),
            }))(req),
          });
          if (result.kind !== 'image-edit') throw new Error('Unexpected response type');
          return {
            image: Buffer.from(result.image, 'base64'),
            costUsd: result.costUsd,
            durableRequestId: `${db.state.job!.attempt}:${id}`,
          };
        },
        music: async (req) => {
          const { id, result } = await request({ kind: 'music', request: req });
          if (result.kind !== 'music') throw new Error('Unexpected response type');
          return {
            audio: Buffer.from(result.audio, 'base64'),
            costUsd: result.costUsd,
            durableRequestId: `${db.state.job!.attempt}:${id}`,
          };
        },
      },
    );
    const job = db.state.job;
    if (!job) throw new Error('Missing job');
    const runStart = performance.now();
    await runner.execute(job.id);
    const runMs = performance.now() - runStart;
    // A Blob outage is a failed checkpoint step, not an art rejection. The
    // runner may have caught the error in an optional branch; never persist
    // that branch's fallback or failed state when a saved response was unreadable.
    if (responseReadFailures.length) throw responseReadFailures[0];
    const collectStart = performance.now();
    const files = collectFiles(root);
    if (stillToCome)
      db.state.early = { version: gameVersion(files, job.gameId), pending: stillToCome };
    return {
      history: checkpoint.history,
      state: db.state,
      files,
      pending: [...pending.values()],
      timings: {
        restoreMs,
        runMs,
        collectMs: performance.now() - collectStart,
        fileCount: Object.keys(files).length,
      },
    };
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

import { withProviderRequestPolicy } from '@sparkade/server/providers/request-policy';
import { withJobMetaCredential } from '../kiosk-meta-credentials';
import { MetaBudgetError, MetaCapacityError } from '../kiosk-meta-spend';
import { reviewWebsiteInput } from '../website-content-review';
import { ArcadeError } from '../arcade';
import { websiteSpendPolicy } from '../website-spend';
import { withBodyLibrary } from '../website-platformer2';
import {
  assertWebsiteRunnable,
  stageWebsiteResult,
  releaseWebsiteHold,
} from '../website-generation';
import { getWorkflowMetadata, RetryableError } from 'workflow';
import { put } from '@vercel/blob';
import { defaultConfig } from '@sparkade/server/storage/config';
import {
  advancePipeline,
  type ProviderResult,
  type ProviderTask,
} from '@sparkade/server/pipeline/durable-pass';
import {
  executeProviderTask,
  providerUsageEvent,
} from '@sparkade/server/pipeline/durable-provider';
import { ProviderHttpError, ProviderAuthError } from '@sparkade/server/providers/base';
import type { CloudGameBundle } from '@sparkade/shared';
import { getSql } from '../db';
import { reservePublicGame } from '../public-games';
import {
  getJob,
  scope,
  prefix,
  acquireSlot,
  releaseSlot,
  syncPublicProgress,
  takeSecondCopy,
} from './store';
import { readPrivate, readOptionalPrivate, writePrivate, cleanPrivate } from './storage';
import { readCheckpoint, writeCheckpoint } from './checkpoints';
import {
  autoRetryEligible,
  keepEarlyGame,
  prepareAutoRetry,
  transientProviderDelayMs,
} from './retry';

export async function claimGeneration(id: string, attempt: number) {
  'use step';
  const row = await getJob(id);
  if (
    !row ||
    row.attempt !== attempt ||
    ['done', 'failed', 'canceled', 'review'].includes(row.status)
  )
    return false;
  await assertWebsiteRunnable(row, true);
  const runId = getWorkflowMetadata().workflowRunId;
  const rows = await getSql()`UPDATE generation_jobs SET run_id=${runId}, updated_at=now()
    WHERE id=${id} AND attempt=${attempt} AND (run_id IS NULL OR run_id=${runId}) RETURNING id`;
  return rows.length > 0 && (await reviewWebsiteInput(row));
}
// A weekly billing pause can span several days, including content checks.
claimGeneration.maxRetries = 8640;

interface PassResult {
  done: boolean;
  stopped: boolean;
  pending: string[];
  /** Answered steps the pass has been given. */
  completed?: string[];
  /** Answered steps left for a later pass (`answersHeld` in durable-pass.ts). */
  held?: string[];
}
export async function advanceGeneration(
  id: string,
  attempt: number,
  pass: number,
): Promise<PassResult> {
  'use step';
  const row = await getJob(id);
  if (
    !row ||
    row.attempt !== attempt ||
    ['done', 'failed', 'canceled', 'review'].includes(row.status)
  )
    return { done: false, stopped: true, pending: [] };
  const sql = getSql();
  const prior =
    await sql`SELECT result FROM generation_passes WHERE job_id=${id} AND attempt=${attempt} AND pass=${pass}`;
  if (prior[0]) return prior[0].result as PassResult;
  const readStart = performance.now();
  const checkpoint = await readCheckpoint(row.checkpoint);
  const checkpointReadMs = performance.now() - readStart;
  checkpoint.state = row.state;
  const ledger = await sql`SELECT event FROM generation_usage WHERE job_id=${id}`;
  for (const paid of ledger)
    if (!checkpoint.state.usage.some((u) => u.requestId === paid.event.requestId))
      checkpoint.state.usage.push(paid.event);
  const saved =
    await sql`SELECT request_id, result_url FROM generation_requests WHERE job_id=${id} AND request_id LIKE ${`${attempt}:%`} AND result_url IS NOT NULL`;
  const responseUrls = new Map(
    saved.map((s) => [
      String(s.request_id).slice(String(attempt).length + 1),
      String(s.result_url),
    ]),
  );
  const responses = new Map<string, Promise<ProviderResult>>();
  let responseReadMs = 0;
  // Completed asset branches restore their output directly. Fetch a provider
  // response only if unfinished work actually asks for it during this pass.
  const output = await advancePipeline(
    checkpoint,
    async (requestId) => {
      const url = responseUrls.get(requestId);
      if (!url) return undefined;
      let response = responses.get(requestId);
      if (!response) {
        const started = performance.now();
        response = readPrivate<ProviderResult>(url).finally(() => {
          responseReadMs += performance.now() - started;
        });
        responses.set(requestId, response);
      }
      return response;
    },
    // A platformer2 job draws its hero over the mannequin this deployment ships.
    withBodyLibrary(row.state.config ?? defaultConfig()),
    responseUrls.keys(),
  );
  const writeStart = performance.now();
  const savedCheckpoint = await writeCheckpoint(
    `${prefix(id)}checkpoints/${attempt}-${pass}.json`,
    {
      state: output.state,
      files: output.files,
      history: output.history,
    },
    checkpoint,
  );
  const checkpointWriteMs = performance.now() - writeStart;
  const registered = await sql`SELECT request_id FROM generation_requests WHERE job_id=${id}`;
  const registeredIds = new Set(registered.map((r) => r.request_id));
  const newTasks = output.pending.filter((task) => !registeredIds.has(`${attempt}:${task.id}`));
  for (let offset = 0; offset < newTasks.length; offset += 8) {
    await Promise.all(
      newTasks.slice(offset, offset + 8).map(async (task) => {
        const url = await writePrivate(`${prefix(id)}requests/${attempt}/${task.id}.json`, task);
        await sql`INSERT INTO generation_requests(job_id,request_id,request_url) VALUES(${id},${`${attempt}:${task.id}`},${url})
        ON CONFLICT DO NOTHING`;
      }),
    );
  }
  const failure = output.state.job!.error;
  const retry =
    output.state.job!.status === 'failed' &&
    autoRetryEligible({ ...row, checkpoint: savedCheckpoint.url }, failure?.code);
  if (output.state.job!.status === 'failed' && !retry)
    keepEarlyGame(output.state, failure?.message ?? 'Generation failed');
  const status = output.state.job!.status;
  if (retry)
    prepareAutoRetry(output.state, {
      code: failure?.code ?? 'failed',
      message: failure?.message ?? 'Generation failed',
    });
  const result = {
    done: status === 'done',
    stopped: status === 'failed' || status === 'canceled',
    pending: output.pending.map((task) => task.id),
    completed: [...responseUrls.keys()].filter((requestId) => !output.held.includes(requestId)),
    held: output.held,
    timings: {
      ...output.timings,
      checkpointReadMs,
      checkpointWriteMs,
      // Individual reads overlap; this is cumulative request time, not wall time.
      responseReadMs,
      responseReads: responses.size,
      ...savedCheckpoint.metrics,
    },
  };
  await sql.transaction([
    retry
      ? // The failed attempt is never committed: kiosks and phones go straight
        // to the queued retry, which the kiosk's next sync dispatches.
        sql`UPDATE generation_jobs SET state=${JSON.stringify(output.state)}::jsonb,
        checkpoint=${savedCheckpoint.url},status='queued',attempt=attempt+1,run_id=NULL,updated_at=now()
        WHERE id=${id} AND attempt=${attempt} AND status NOT IN ('canceled','failed','done')`
      : sql`UPDATE generation_jobs SET state=${JSON.stringify(output.state)}::jsonb,
      checkpoint=${savedCheckpoint.url},status=${status === 'done' ? 'publishing' : status}, updated_at=now()
      WHERE id=${id} AND attempt=${attempt} AND status NOT IN ('canceled','failed','done')`,
    sql`INSERT INTO generation_passes(job_id,attempt,pass,result) VALUES(${id},${attempt},${pass},${JSON.stringify(result)}::jsonb)
      ON CONFLICT DO NOTHING`,
  ]);
  if (!retry) await syncPublicProgress(id, attempt);
  if (result.stopped && row.owner.startsWith('website:')) await releaseWebsiteHold(id);
  return result;
}

export async function runProviderRequest(id: string, attempt: number, requestId: string) {
  'use step';
  const row = await getJob(id);
  if (
    !row ||
    row.attempt !== attempt ||
    ['done', 'failed', 'canceled', 'review'].includes(row.status)
  )
    return;
  const sql = getSql();
  const storageId = `${attempt}:${requestId}`;
  const rows =
    await sql`SELECT * FROM generation_requests WHERE job_id=${id} AND request_id=${storageId}`;
  const saved = rows[0];
  if (!saved) throw new Error('Missing generation request');
  if (saved.result_url) return;
  const token = await acquireSlot(row.owner);
  if (!token) throw new RetryableError('Waiting for generation capacity', { retryAfter: '10s' });
  try {
    const task = await readPrivate<ProviderTask>(String(saved.request_url));
    let result = await readOptionalPrivate<ProviderResult>(
      `${prefix(id)}responses/${attempt}/${requestId}.json`,
    );
    if (!result) {
      const count = await sql`UPDATE generation_requests SET provider_attempts=provider_attempts+1
      WHERE job_id=${id} AND request_id=${storageId} RETURNING provider_attempts`;
      try {
        if (Number(count[0]?.provider_attempts) > 4) {
          result = {
            kind: 'error',
            status: 400,
            message: 'Provider request failed after four attempts. Retry the game to continue.',
          };
        } else {
          await assertWebsiteRunnable(row);
          // A painting that is late is ordered once more beside itself. Both
          // orders pass the spending limits below; a second one they refuse
          // leaves the first to come in its own time.
          const execute = () =>
            executeProviderTask(task, row.state.config ?? defaultConfig(), row.state.job!.gameId, {
              secondCopy: () => takeSecondCopy(id, attempt, storageId),
            });
          result = row.owner.startsWith('website:')
            ? await withProviderRequestPolicy(websiteSpendPolicy(row), execute)
            : await withJobMetaCredential(row, execute);
        }
      } catch (error) {
        if (error instanceof MetaBudgetError || error instanceof MetaCapacityError) {
          // Waiting for a key's allowance must not consume the four paid-attempt limit.
          await sql`UPDATE generation_requests SET provider_attempts=GREATEST(0,provider_attempts-1)
            WHERE job_id=${id} AND request_id=${storageId}`;
          await sql`UPDATE generation_jobs SET status='waiting-network',
            state=jsonb_set(jsonb_set(state,'{job,status}','"waiting-network"'::jsonb),'{job,detail}',${JSON.stringify(error.message)}::jsonb),updated_at=now()
            WHERE id=${id} AND attempt=${attempt} AND status IN ('queued','running','waiting-network')`;
          throw new RetryableError(error.message, { retryAfter: error instanceof MetaCapacityError ? '10s' : '5m' });
        }
        if (
          !(error instanceof ArcadeError) &&
          !(error instanceof ProviderAuthError) &&
          (!(error instanceof ProviderHttpError) || error.transient)
        )
          // Timeouts, 429s, 5xx and network faults back off (honoring
          // Retry-After) instead of re-queuing at once, so an event burst or a
          // brief outage does not spend all four paid attempts in seconds.
          throw new RetryableError(error instanceof Error ? error.message : String(error), {
            retryAfter: transientProviderDelayMs(
              Number(count[0]?.provider_attempts) || 1,
              error instanceof ProviderHttpError ? error.retryAfterS : null,
            ),
          });
        result = {
          kind: 'error',
          message: error.message.slice(0, 500),
          status:
            error instanceof ProviderAuthError
              ? 401
              : error instanceof ArcadeError
                ? 403
                : error.status,
        };
      }
    }
    const url = await writePrivate(`${prefix(id)}responses/${attempt}/${requestId}.json`, result);
    await sql`UPDATE generation_jobs SET status='running',
      state=jsonb_set(jsonb_set(state,'{job,status}','"running"'::jsonb),'{job,detail}','"Generating your game…"'::jsonb),updated_at=now()
      WHERE id=${id} AND attempt=${attempt} AND status='waiting-network'`;
    const event = providerUsageEvent(task, result, row.state, attempt);
    await sql.transaction([
      sql`UPDATE generation_requests SET result_url=${url} WHERE job_id=${id} AND request_id=${storageId}`,
      sql`INSERT INTO generation_usage(job_id,request_id,event) VALUES(${id},${event.requestId},${JSON.stringify(event)}::jsonb)
        ON CONFLICT DO NOTHING`,
    ]);
  } finally {
    await releaseSlot(token);
  }
}
// Event bursts can queue many image requests behind the shared slots. Allow
// up to a day of capacity waits; actual paid attempts stay capped at four above.
runProviderRequest.maxRetries = 8640;

export async function publishGeneration(id: string, attempt: number) {
  'use step';
  const row = await getJob(id);
  if (
    !row ||
    row.attempt !== attempt ||
    ['canceled', 'done', 'review', 'failed'].includes(row.status)
  )
    return;
  const gameId = row.state.job!.gameId;
  const base = `games/${gameId}/`;
  const checkpoint = await readCheckpoint(row.checkpoint, (name) => name.startsWith(base));
  const parse = <T>(path: string): T =>
    JSON.parse(Buffer.from(checkpoint.files[base + path]!, 'base64').toString('utf8'));
  const bundle: CloudGameBundle = {
    spec: parse('game.json'),
    meta: parse('meta.json'),
    manifest: parse('assets/manifest.json'),
  };
  // Opened early, and then the work stopped (keepEarlyGame): the file still
  // says it is being finished.
  const { earlyOpen } = bundle.meta;
  if (earlyOpen && earlyOpen.finishedAfterMs === undefined && !earlyOpen.stopped)
    bundle.meta.earlyOpen = { ...earlyOpen, stopped: 'The later art could not be finished' };
  if (row.owner.startsWith('website:')) {
    await stageWebsiteResult(row, checkpoint, bundle);
    return;
  }
  const principal = row.principal;
  const publicGame = await reservePublicGame(`${scope()}:${id}`, {
    id: principal.kioskId,
    name: principal.name,
    defaultFeedVisibility: scope() === 'preview' ? 'unlisted' : principal.defaultFeedVisibility,
  });
  const assets: Record<string, string> = {};
  for (const asset of bundle.manifest.assets) {
    const data = checkpoint.files[base + 'assets/' + asset.filename];
    if (!data) throw new Error('Missing finished asset');
    const blob = await put(
      `public-games/${publicGame.id}/${asset.filename}`,
      Buffer.from(data, 'base64'),
      {
        access: 'public',
        contentType: asset.mimeType,
        addRandomSuffix: false,
        allowOverwrite: true,
      },
    );
    assets[asset.filename] = blob.url;
  }
  const bundleUrl = await writePrivate(`${prefix(id)}final/bundle.json`, { bundle, assets });
  // The job row lock serializes publication with cancellation. The public game
  // and its downloadable bundle become ready in the same transaction.
  const sql = getSql();
  await sql.transaction([
    sql`SELECT id FROM generation_jobs WHERE id=${id} FOR UPDATE`,
    sql`UPDATE public_games SET status='ready',stage='done',message='Ready to play',
      title=${bundle.spec.meta.title},spec_json=${JSON.stringify(bundle.spec)}::jsonb,
      assets_json=${JSON.stringify(assets)}::jsonb,ready_at=COALESCE(ready_at,now()),failed_at=NULL,updated_at=now()
      WHERE id=${publicGame.id} AND source_id=${`${scope()}:${id}`} AND EXISTS
        (SELECT 1 FROM generation_jobs WHERE id=${id} AND attempt=${attempt} AND status='publishing')`,
    sql`UPDATE generation_jobs SET status='done',bundle=${bundleUrl},public_id=${publicGame.id},updated_at=now()
      WHERE id=${id} AND attempt=${attempt} AND status='publishing'`,
  ]);
}

publishGeneration.maxRetries = 8640;

/** Returns 'publish' when the job ends with the game it opened early: the
 * caller publishes that. `keepEarly` off: publishing it is what failed. */
export async function failGeneration(
  id: string,
  attempt: number,
  message: string,
  keepEarly = true,
): Promise<'publish' | void> {
  'use step';
  const row = await getJob(id);
  if (!row || row.attempt !== attempt || ['done', 'canceled', 'review'].includes(row.status))
    return;
  if (row.status !== 'failed' && autoRetryEligible(row, 'cloud-step')) {
    prepareAutoRetry(row.state, { code: 'cloud-step', message });
    await getSql()`UPDATE generation_jobs SET status='queued',attempt=attempt+1,run_id=NULL,
      state=${JSON.stringify(row.state)}::jsonb,updated_at=now()
      WHERE id=${id} AND attempt=${attempt} AND checkpoint<>'' AND status NOT IN ('done','canceled','failed')`;
    return;
  }
  if (keepEarly && row.status !== 'failed' && keepEarlyGame(row.state, message)) {
    const kept = await getSql()`UPDATE generation_jobs SET status='publishing',
      state=${JSON.stringify(row.state)}::jsonb,updated_at=now()
      WHERE id=${id} AND attempt=${attempt} AND status NOT IN ('done','canceled','failed') RETURNING id`;
    if (kept.length) return 'publish';
    return;
  }
  row.state.job!.status = 'failed';
  row.state.job!.stage = 'failed';
  row.state.job!.error = { code: 'cloud-step', message: message.slice(0, 500), stage: 'failed' };
  row.state.game!.status = 'failed';
  row.state.game!.failure = { code: 'cloud-step', message: message.slice(0, 500) };
  await getSql()`UPDATE generation_jobs SET status='failed',state=${JSON.stringify(row.state)}::jsonb,updated_at=now()
    WHERE id=${id} AND attempt=${attempt} AND status NOT IN ('done','canceled')`;
  await syncPublicProgress(id, attempt);
  if (row.owner.startsWith('website:')) await releaseWebsiteHold(id);
}

export async function cleanupGeneration(id: string) {
  'use step';
  if ((await getJob(id))?.status === 'done') await cleanPrivate(prefix(id));
}

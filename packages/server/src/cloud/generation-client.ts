import { Readable } from 'node:stream';
import { existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  ENGINE_VERSION,
  SPEC_VERSION,
  knownGameAssets,
  archetypeRoleProblem,
  type CloudEarlyGame,
  type CloudGameBundle,
  type CloudGenerationSession,
  type CloudGenerationSnapshot,
  type GameAssetManifest,
  type GameMetaFile,
  type JobEvent,
  type JobRecord,
} from '@sparkade/shared';
import type { NewJobInputs } from '../pipeline/runner';
import type { Db } from '../storage/db';
import type { GameFiles } from '../storage/files';
import type { SseHub } from '../pipeline/sse';
import { earlyArchetypeIds, playableArchetypeIds, runtimeArchetypes } from '@sparkade/archetypes';

export interface CloudMirrorState {
  costUsd: number | null;
  eventCursor: number;
  installed?: boolean;
  /** The game is here and can be played, and the cloud is still making its
   * later levels: the version of it that is stored, and what is to come.
   * Absent once the finished game is installed. */
  opened?: CloudEarlyGame;
  deleted?: boolean;
  installError?: string;
  publicGame?: CloudGenerationSnapshot['publicGame'];
  publication?: CloudGenerationSnapshot['publication'];
}
export const mirrorKey = (jobId: string) => `cloud-mirror:${jobId}`;
/** Follow-up interval while one of this cabinet's cloud jobs is still building. */
const CLOUD_POLL_MS = 5000;
/** A version of an unfinished game that would not install is left after this many tries. */
const EARLY_TRIES = 3;
/** An opened game whose finished version would not install is left as it is after this many. */
const FINISH_TRIES = 5;
const FINISHING = 'Ready to play; finishing the later levels';
const NOT_FINISHED = 'Ready to play (some art was not finished)';

/** A stored game that was opened early and whose later art is not all here. */
const unfinished = (meta: GameMetaFile): boolean =>
  !!meta.earlyOpen && meta.earlyOpen.finishedAfterMs === undefined && !meta.earlyOpen.stopped;

export class CloudGenerationError extends Error {
  constructor(
    message: string,
    readonly status = 503,
  ) {
    super(message);
  }
}

export class CloudGenerationClient {
  private session: CloudGenerationSession | null = null;
  private sessionTask: Promise<CloudGenerationSession> | null = null;
  private syncing: Promise<void> | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private started = false;
  private stopped = false;
  private installTail: Promise<void> = Promise.resolve();
  private installing = new Set<string>();
  /** Jobs whose unfinished game is being downloaded. */
  private opening = new Set<string>();
  /** Failed installs: by job for a finished game, by job and version for an unfinished one. */
  private tries = new Map<string, number>();
  private lastStatus = new Map<string, string>();

  constructor(
    private readonly portalOrigin: string,
    private readonly token: () => string | null,
    private readonly db: Db,
    private readonly files: GameFiles,
    private readonly hub: SseHub,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {
    // Recover an installation whose atomic rename completed before its final
    // local DB transaction. Cloud jobs never need local generation recovery.
    // An unfinished game that was opened early still waits for its rest.
    for (const job of db.listJobs()) {
      const state = this.state(job.id);
      const meta = state && !state.deleted ? files.readMeta(job.gameId) : null;
      if (state && meta?.status === 'ready' && !unfinished(meta) && files.readSpec(job.gameId)) {
        this.save(job.id, {
          ...state,
          installed: true,
          opened: undefined,
          installError: undefined,
        });
        db.updateJob(job.id, {
          status: 'done',
          stage: 'done',
          error: null,
          detail: 'Ready to play',
        });
      }
    }
  }

  owns(jobId: string): boolean {
    return this.db.getSetting(mirrorKey(jobId)) !== null;
  }
  state(jobId: string): CloudMirrorState | null {
    return this.db.getSetting(mirrorKey(jobId));
  }
  private save(jobId: string, state: CloudMirrorState): void {
    this.db.setSetting(mirrorKey(jobId), state);
  }

  /** For a game that can be played while the cloud makes the rest of it: the
   * asset roles that may still arrive. Null for every other game. */
  lateArt(gameId: string): { finishing: true; pending: string[] } | null {
    const job = this.db.getJobForGame(gameId);
    const opened = job && job.status === 'running' ? this.state(job.id)?.opened : undefined;
    return opened ? { finishing: true, pending: [...opened.pending] } : null;
  }

  /** Syncs once at startup, then only while a cloud job can still change. Every cloud
   * request wakes Sparkade's database, so an idle cabinet must make none. */
  start(): void {
    this.started = true;
    void this.tick();
  }
  stop(): void {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }
  private async tick(): Promise<void> {
    if (this.stopped) return;
    try {
      if (this.token()) await this.sync();
    } catch (error) {
      // Connectivity never stops playback. A revoked cabinet waits for its next
      // cloud action instead of re-authenticating every poll.
      if (error instanceof CloudGenerationError && error.status === 401) return;
    }
    this.schedule();
  }
  private schedule(): void {
    if (!this.started || this.stopped || this.timer || !this.token()) return;
    if (!this.hasActiveWork()) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.tick();
    }, CLOUD_POLL_MS);
    this.timer.unref();
  }
  /** Cloud jobs that can still change without an action on this cabinet. Finished,
   * failed and canceled jobs only change through a cabinet request. A job waiting to
   * download reads as running and needs one more sync unless its download started. */
  private hasActiveWork(): boolean {
    return this.db.listJobs().some((job) => {
      const state = this.state(job.id);
      return (
        !!state &&
        !state.deleted &&
        !this.installing.has(job.id) &&
        !['done', 'failed', 'canceled'].includes(job.status)
      );
    });
  }

  private async getSession(): Promise<CloudGenerationSession> {
    if (this.session && this.session.expiresAt > Date.now() + 30_000) return this.session;
    if (this.sessionTask) return this.sessionTask;
    this.sessionTask = (async () => {
      const token = this.token();
      if (!token)
        throw new CloudGenerationError('Register this cabinet in Settings before generating.', 401);
      const response = await this.fetchImpl(new URL('/api/generation/session', this.portalOrigin), {
        method: 'POST',
        headers: { authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(10_000),
        redirect: 'error',
      });
      if (!response.ok)
        throw new CloudGenerationError(
          response.status === 401
            ? 'Cabinet registration is no longer valid.'
            : 'Cloud generation is unavailable. Please try again.',
          response.status,
        );
      const session = (await response.json()) as CloudGenerationSession;
      const url = new URL(session.origin);
      if (
        (url.protocol !== 'https:' &&
          !(url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname))) ||
        !session.token ||
        !Number.isFinite(session.expiresAt)
      )
        throw new CloudGenerationError('Invalid cloud generation session');
      this.session = session;
      return session;
    })();
    try {
      return await this.sessionTask;
    } finally {
      this.sessionTask = null;
    }
  }

  async request(path: string, init: RequestInit = {}): Promise<Response> {
    for (let attempt = 0; attempt < 2; attempt++) {
      const session = await this.getSession();
      let response: Response;
      try {
        response = await this.fetchImpl(new URL(path, session.origin), {
          ...init,
          headers: {
            ...Object.fromEntries(new Headers(init.headers)),
            authorization: `Bearer ${session.token}`,
          },
          signal: AbortSignal.timeout(120_000),
          redirect: 'error',
        });
      } catch {
        throw new CloudGenerationError(
          'Cloud connection interrupted. Your submitted games continue generating.',
        );
      }
      if (response.status === 401 && attempt === 0) {
        this.session = null;
        await response.body?.cancel();
        continue;
      }
      if (!response.ok) {
        const body = (await response.json().catch(() => ({}))) as { error?: string };
        throw new CloudGenerationError(
          body.error ?? 'Cloud generation is temporarily unavailable.',
          response.status,
        );
      }
      return response;
    }
    throw new CloudGenerationError('Could not connect to cloud generation');
  }

  async createJob(inputs: NewJobInputs) {
    const { photo, ...input } = inputs;
    const form = new FormData();
    // The cloud may answer with any type named here, so the list is this
    // build's own registry, the one `validateBundle` accepts.
    form.set(
      'input',
      JSON.stringify({
        ...input,
        playableArchetypes: playableArchetypeIds,
        opensEarly: earlyArchetypeIds,
      }),
    );
    if (photo)
      form.set('photo', new Blob([Uint8Array.from(photo)], { type: 'image/jpeg' }), 'photo.jpg');
    const response = await this.request('/v1/jobs', { method: 'POST', body: form });
    const snapshot = (await response.json()) as CloudGenerationSnapshot;
    this.accept(snapshot);
    return {
      jobId: snapshot.job.id,
      gameId: snapshot.game.id,
      ...(snapshot.publicGame ? { publicGame: snapshot.publicGame } : {}),
    };
  }
  async transcribe(audio: Buffer, mime: string) {
    const form = new FormData();
    form.set('audio', new Blob([Uint8Array.from(audio)], { type: mime }), 'recording');
    return (await this.request('/v1/transcribe', { method: 'POST', body: form })).json();
  }
  async retryJob(gameId: string) {
    const job = this.db.getJobForGame(gameId);
    if (!job || !this.owns(job.id)) return null;
    const state = this.state(job.id)!;
    if (state.installError) {
      this.save(job.id, { ...state, installError: undefined });
      await this.sync();
      return { jobId: job.id };
    }
    const response = await this.request(`/v1/jobs/${encodeURIComponent(job.id)}/retry`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ attempt: job.attempt }),
    });
    this.accept((await response.json()) as CloudGenerationSnapshot);
    return { jobId: job.id };
  }
  async cancelForGame(gameId: string): Promise<void> {
    const job = this.db.getJobForGame(gameId);
    if (!job || !this.owns(job.id)) return;
    await this.request(`/v1/jobs/${encodeURIComponent(job.id)}/cancel`, { method: 'POST' });
    this.save(job.id, { ...this.state(job.id)!, deleted: true, opened: undefined });
    this.db.updateJob(job.id, { status: 'canceled' });
    this.files.discardStaging(job.id);
  }

  async sync(): Promise<void> {
    if (this.syncing) return this.syncing;
    this.syncing = (async () => {
      const watching = Object.fromEntries(
        this.db.listJobs().flatMap((job) => {
          const state = this.state(job.id);
          return state &&
            !state.deleted &&
            (!state.installed || state.publication?.status !== 'published')
            ? [[job.id, state.eventCursor]]
            : [];
        }),
      );
      const response = await this.request('/v1/sync', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          cursor: this.db.getSetting<number>('cloud-discovery-cursor') ?? 0,
          watching,
        }),
      });
      const result = (await response.json()) as { cursor: number; jobs: CloudGenerationSnapshot[] };
      for (const snapshot of result.jobs) this.accept(snapshot);
      this.db.setSetting('cloud-discovery-cursor', result.cursor);
    })();
    try {
      await this.syncing;
    } finally {
      this.syncing = null;
    }
  }

  private accept(snapshot: CloudGenerationSnapshot): void {
    const { job, game, events } = snapshot;
    if (
      !/^j-[a-zA-Z0-9_-]+$/.test(job.id) ||
      !/^g-[a-zA-Z0-9_-]+$/.test(game.id) ||
      game.id !== job.gameId
    )
      throw new CloudGenerationError('Invalid cloud job');
    const existing = this.state(job.id);
    if (existing?.deleted) return;
    const stored = existsSync(this.files.gameDir(game.id));
    let installed = !!existing?.installed && stored;
    let opened = !installed && stored ? existing?.opened : undefined;
    // The cloud gave this game up after it was opened: it stays as it is.
    const leftAsIs = !!opened && ['failed', 'canceled'].includes(job.status);
    if (leftAsIs) {
      installed = true;
      opened = undefined;
    }
    // A piece that will not come after all changes nothing but this list.
    if (opened && snapshot.early?.version === opened.version) opened = snapshot.early;
    const state: CloudMirrorState = {
      ...existing,
      installed,
      opened,
      costUsd: job.costSoFarUsd,
      eventCursor: existing?.eventCursor ?? 0,
      publicGame: snapshot.publicGame ?? existing?.publicGame,
      publication: snapshot.publication ?? existing?.publication,
    };
    const waitingInstall = job.status === 'done' && !installed;
    // While an opened game is finished its job runs on, whatever the cloud
    // does with it meanwhile (another attempt, a wait for its download).
    const status = leftAsIs
      ? 'done'
      : opened
        ? 'running'
        : waitingInstall
          ? state.installError
            ? 'failed'
            : 'running'
          : job.status;
    const stage = leftAsIs
      ? 'done'
      : opened
        ? 'building-assets'
        : waitingInstall
          ? state.installError
            ? 'failed'
            : 'building-assets'
          : job.stage;
    const detail = leftAsIs
      ? NOT_FINISHED
      : opened
        ? FINISHING
        : waitingInstall
          ? (state.installError ?? 'Generated in the cloud — downloading to this cabinet')
          : job.detail;
    const feed: JobEvent[] = [];
    this.db.db.transaction(() => {
      this.save(job.id, state);
      if (!this.db.getJob(job.id)) this.db.insertJob({ ...job, status, stage, detail }, {});
      else
        this.db.updateJob(job.id, {
          ...job,
          status,
          stage,
          detail,
          error: state.installError
            ? { code: 'install-failed', message: state.installError, stage: 'failed' }
            : opened || leftAsIs
              ? null
              : (job.error ?? null),
        });
      if (!installed && !opened)
        this.db.upsertGame({
          ...game,
          status: waitingInstall ? (state.installError ? 'failed' : 'generating') : game.status,
        });
      for (const event of events) {
        if (event.id <= state.eventCursor) continue;
        const local = this.db.appendGenerationEvent({
          ...event,
          message:
            event.kind === 'complete'
              ? 'Cloud generation complete — preparing the cabinet download'
              : event.message,
        });
        feed.push({ type: 'feed', jobId: job.id, event: local });
        state.eventCursor = event.id;
      }
      this.save(job.id, state);
    })();
    for (const event of feed) this.hub.emit(event);
    this.emit(this.db.getJob(job.id)!);
    if (leftAsIs && !this.opening.has(job.id)) this.files.discardStaging(job.id);
    if (
      snapshot.early &&
      !installed &&
      !['done', 'failed', 'canceled'].includes(job.status) &&
      opened?.version !== snapshot.early.version
    )
      this.openEarly(job.id, game.id, snapshot.early);
    if (waitingInstall && !state.installError && !this.installing.has(job.id)) {
      this.installing.add(job.id);
      this.installTail = this.installTail.then(async () => {
        if (this.stopped || this.state(job.id)?.deleted) return;
        try {
          await this.install(job.id, game.id);
        } catch (error) {
          const message = error instanceof Error ? error.message : 'Download interrupted';
          const next = this.state(job.id);
          if (next?.opened && !next.deleted) {
            // Being played: it stays ready. The next poll tries again.
            const tries = (this.tries.get(job.id) ?? 0) + 1;
            this.tries.set(job.id, tries);
            console.warn(`could not finish ${game.id} on this cabinet (try ${tries}):`, message);
            if (tries >= FINISH_TRIES) {
              this.save(job.id, { ...next, installed: true, opened: undefined });
              this.db.updateJob(job.id, { status: 'done', stage: 'done', detail: NOT_FINISHED });
              this.files.discardStaging(job.id);
              this.emit(this.db.getJob(job.id)!);
            }
          } else if (next && !next.deleted) {
            this.save(job.id, { ...next, installError: message });
            this.db.updateJob(job.id, {
              status: 'failed',
              stage: 'failed',
              detail: message,
              error: { code: 'install-failed', message, stage: 'failed' },
            });
            this.db.setGameStatus(game.id, 'failed', { code: 'install-failed', message });
            this.emit(this.db.getJob(job.id)!);
          }
        } finally {
          this.installing.delete(job.id);
          this.schedule();
        }
      });
    }
    // A new job or cloud retry resumes polling; a started download does not need it.
    this.schedule();
  }

  /** Fetch an unfinished game that can be played already, or what has been
   * made of it since. One that does not arrive is offered again at the next
   * poll; at worst the finished game is installed, as if none was offered. */
  private openEarly(jobId: string, gameId: string, early: CloudEarlyGame): void {
    const attempt = `${jobId}:${early.version}`;
    if (this.opening.has(jobId) || (this.tries.get(attempt) ?? 0) >= EARLY_TRIES) return;
    this.opening.add(jobId);
    this.installTail = this.installTail.then(async () => {
      try {
        if (this.stopped || this.state(jobId)?.deleted) return;
        await this.install(jobId, gameId, early);
      } catch (error) {
        // Deleted while it came in: its folder went with it.
        if (this.state(jobId)?.deleted) return;
        this.tries.set(attempt, (this.tries.get(attempt) ?? 0) + 1);
        console.warn(
          `could not open ${gameId} early:`,
          error instanceof Error ? error.message : error,
        );
      } finally {
        this.opening.delete(jobId);
      }
    });
  }

  private emit(job: JobRecord): void {
    // A game being finished behind its player is ready, as far as anyone
    // following the job is concerned.
    const finishing = job.status === 'running' && !!this.state(job.id)?.opened;
    const ready = job.status === 'done' || finishing;
    const statusKey = ready
      ? JSON.stringify(['done', finishing, job.attempt])
      : JSON.stringify([job.status, job.stage, job.detail, job.costSoFarUsd, job.attempt]);
    if (this.lastStatus.get(job.id) === statusKey) return;
    this.lastStatus.set(job.id, statusKey);
    const elapsedMs = job.startedAt ? Date.now() - Date.parse(job.startedAt) : 0;
    if (ready)
      this.hub.emit({
        type: 'done',
        jobId: job.id,
        gameId: job.gameId,
        elapsedMs,
        costUsd: job.costSoFarUsd,
        ...(finishing ? { finishing } : {}),
      });
    else if (job.status === 'failed' || job.status === 'canceled')
      this.hub.emit({
        type: 'failed',
        jobId: job.id,
        gameId: job.gameId,
        elapsedMs,
        costSoFarUsd: job.costSoFarUsd,
        code: job.error?.code ?? job.status,
        message: job.error?.message ?? job.detail,
        stage: job.stage,
      });
    else
      this.hub.emit({
        type: 'progress',
        jobId: job.id,
        stage: job.stage,
        detail: job.detail,
        elapsedMs,
        costSoFarUsd: job.costSoFarUsd,
      });
  }

  /** Serial downloads; stream each file to disk with a size cap and checksum.
   * No PNG decode, recompression, or atlas assembly happens on the cabinet.
   * With `early` the game is not finished: staging stays, so the next version
   * and the finished game download only what is new. */
  private async install(jobId: string, gameId: string, early?: CloudEarlyGame): Promise<void> {
    const bundle = validateBundle(
      (await (await this.request(`/v1/jobs/${jobId}/bundle`)).json()) as CloudGameBundle,
      gameId,
    );
    const staging = join(this.files.stagingDir, jobId);
    const assetsDir = join(staging, 'assets');
    await mkdir(assetsDir, { recursive: true });
    for (const asset of bundle.manifest.assets) {
      if (this.stopped || this.state(jobId)?.deleted) return;
      const path = join(assetsDir, asset.filename);
      // Completed files survive disconnects/reboots; only missing ones download.
      try {
        if (
          createHash('sha256')
            .update(await readFile(path))
            .digest('hex') === asset.sha256
        )
          continue;
      } catch {}
      const response = await this.request(
        `/v1/jobs/${jobId}/assets/${encodeURIComponent(asset.filename)}`,
      );
      if (!response.body) throw new Error('Empty asset download');
      const { open } = await import('node:fs/promises');
      const file = await open(`${path}.part`, 'w');
      const hash = createHash('sha256');
      let size = 0;
      try {
        for await (const chunk of Readable.fromWeb(
          response.body as import('node:stream/web').ReadableStream,
        )) {
          size += chunk.length;
          if (size > 16 * 1024 * 1024) throw new Error('Generated asset exceeds download limit');
          hash.update(chunk);
          await file.writeFile(chunk);
        }
      } finally {
        await file.close();
      }
      if (hash.digest('hex') !== asset.sha256) {
        await rm(`${path}.part`, { force: true });
        throw new Error('Asset checksum mismatch; retry download');
      }
      await rename(`${path}.part`, path);
    }
    if (this.stopped || this.state(jobId)?.deleted) return;
    // A version fetched before this one may have had files this one does not.
    const wanted = new Set(['manifest.json', ...bundle.manifest.assets.map((a) => a.filename)]);
    for (const name of await readdir(assetsDir))
      if (!wanted.has(name)) await rm(join(assetsDir, name), { force: true });
    await writeFile(join(assetsDir, 'manifest.json'), JSON.stringify(bundle.manifest));
    await writeFile(join(staging, 'game.json'), JSON.stringify(bundle.spec));
    await writeFile(join(staging, 'meta.json'), JSON.stringify(bundle.meta));
    // A delete can arrive while the final files are being written. The check,
    // rename and DB commit below are synchronous so it cannot resurrect a game.
    if (this.stopped || this.state(jobId)?.deleted) return;
    if (early) this.files.publishCopy(jobId, gameId, { linkAssets: true });
    else this.files.publish(jobId, gameId);
    this.db.db.transaction(() => {
      const row = this.db.getGame(gameId)!;
      this.db.upsertGame({
        ...row,
        status: 'ready',
        failure: null,
        // The cloud may make a type other than the one the job was listed
        // under while it ran (a Platformer request made as platformer2).
        archetype: bundle.meta.archetype,
        title: bundle.meta.title,
        tagline: bundle.meta.tagline,
        // The list no longer takes the cloud's word once a game is opened, and
        // the rest of it still costs something.
        costUsd: bundle.meta.costUsd ?? row.costUsd,
        cover: this.files.coverFor(bundle.spec, gameId),
        engineVersion: bundle.meta.engineVersion,
        archetypeVersion: bundle.meta.archetypeVersion,
      });
      if (early) {
        const here = new Set<string>(bundle.manifest.assets.map((asset) => asset.role));
        this.db.updateJob(jobId, {
          status: 'running',
          stage: 'building-assets',
          detail: FINISHING,
          error: null,
        });
        this.save(jobId, {
          ...this.state(jobId)!,
          opened: { ...early, pending: early.pending.filter((role) => !here.has(role)) },
        });
        return;
      }
      this.db.updateJob(jobId, {
        status: 'done',
        stage: 'done',
        detail: 'Ready to play',
        error: null,
      });
      this.save(jobId, {
        ...this.state(jobId)!,
        installed: true,
        opened: undefined,
        installError: undefined,
      });
    })();
    this.emit(this.db.getJob(jobId)!);
  }

  async settled(): Promise<void> {
    await this.installTail;
  }
}

/** Checks a cloud bundle and returns it with only the asset entries this
 * build knows: entries a newer build added are dropped (and never downloaded)
 * instead of rejecting the game. Any type the engine can run is accepted
 * (`runtimeArchetypes`, which this cabinet names to the cloud with each job),
 * not only the ones the menus offer. */
export function validateBundle(bundle: CloudGameBundle, gameId: string): CloudGameBundle {
  if (
    !bundle?.meta ||
    !bundle.spec ||
    bundle.meta.id !== gameId ||
    bundle.meta.status !== 'ready' ||
    bundle.meta.engineVersion.split('.')[0] !== ENGINE_VERSION.split('.')[0] ||
    bundle.meta.specVersion !== SPEC_VERSION ||
    bundle.spec.specVersion !== SPEC_VERSION ||
    bundle.meta.archetype !== bundle.spec.archetype ||
    !Object.hasOwn(runtimeArchetypes, bundle.spec.archetype) ||
    bundle.meta.archetypeVersion?.split('.')[0] !==
      runtimeArchetypes[bundle.spec.archetype].version.split('.')[0]
  )
    throw new Error('This game requires a cabinet update before installation.');
  const assets = bundle.manifest?.version === 1 ? knownGameAssets(bundle.manifest.assets) : null;
  if (!assets) throw new Error('Invalid generated asset manifest');
  if (
    archetypeRoleProblem(
      bundle.spec.archetype,
      assets.map((asset) => asset.role),
    )
  )
    throw new Error('Invalid generated asset manifest');
  return { ...bundle, manifest: { version: 1, assets } satisfies GameAssetManifest };
}

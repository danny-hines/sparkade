/** Standalone Android adapter. Credentials and network authorization stay native;
 * the shared shell keeps the same API contract as the Pi. */
import {
  ENGINE_VERSION,
  SPEC_VERSION,
  GENERATED_GAME_ASSET_FILES,
  archetypeMayHoldRole,
  archetypeRoleProblem,
  knownGameAssets,
  platformer2TerrainPaintsHazards,
  playerIdea,
  type CloudEarlyGame,
  type CloudGameBundle,
  type CloudGenerationInput,
  type CloudGenerationSnapshot,
  type GameListItem,
  type JobEvent,
  type KioskRegistrationStatus,
  type ScoreRow,
  type WifiStatus,
} from '@sparkade/shared';
import { earlyArchetypeIds, playableArchetypeIds, runtimeArchetypes } from '@sparkade/archetypes';
import type { GameDetail, SettingsPayload } from './api';

/** Follow-up interval while one of this kiosk's games is still building in the cloud. */
const CLOUD_POLL_MS = 5000;
/** A version of an unfinished game that would not install is left after this many tries. */
const EARLY_TRIES = 3;
/** An opened game whose finished version would not install is left as it is after this many. */
const FINISH_TRIES = 5;
/** A failed poll rechecks registration at most this often, so a revoked kiosk stops polling. */
const REGISTRATION_RECHECK_MS = 60_000;

export type NativeCall = <T>(operation: string, args?: Record<string, unknown>) => Promise<T>;
export interface PortalBootstrap {
  version: string;
  buildCommit: string | null;
  settings: SettingsPayload;
  games: GameListItem[];
}
interface StoredGame {
  snapshot: CloudGenerationSnapshot;
  installed?: boolean;
  /** The game is here and can be played, and the cloud is still making its
   * later levels: the version of it that is stored, and what is to come.
   * Absent once the finished game is installed. */
  opened?: CloudEarlyGame;
  deleted?: boolean;
  installError?: string;
}
export interface PortalState {
  version: 1;
  settings: SettingsPayload;
  games: Record<string, StoredGame>;
  scores: Record<string, ScoreRow[]>;
  cursor: number;
}
interface NativeBridge {
  postMessage(message: string): void;
  onmessage: ((event: { data: string }) => void) | null;
}
declare global {
  interface Window {
    SparkadePortalNative?: NativeBridge;
  }
}

function bridgeCall(bridge: NativeBridge): NativeCall {
  const pending = new Map<
    string,
    {
      resolve: (value: never) => void;
      reject: (error: Error) => void;
      timer: ReturnType<typeof setTimeout>;
    }
  >();
  bridge.onmessage = (event) => {
    try {
      const result = JSON.parse(event.data) as { id: string; value: never; error?: string };
      const request = pending.get(result.id);
      if (!request) return;
      pending.delete(result.id);
      clearTimeout(request.timer);
      if (result.error) request.reject(new Error(result.error));
      else request.resolve(result.value);
    } catch {
      /* Ignore malformed native responses. */
    }
  };
  return <T>(operation: string, args: Record<string, unknown> = {}): Promise<T> =>
    new Promise((resolve, reject) => {
      const id = crypto.randomUUID();
      // Asset packs may involve many serial downloads. Each native HTTP operation
      // has its own bounded timeout; a caller timeout doesn't cancel cloud generation.
      const timer = setTimeout(
        () => {
          pending.delete(id);
          reject(new Error('Portal operation timed out. Please retry.'));
        },
        operation === 'game.install' ? 15 * 60_000 : 150_000,
      );
      pending.set(id, { resolve, reject, timer });
      try {
        bridge.postMessage(JSON.stringify({ id, operation, args }));
      } catch (error) {
        pending.delete(id);
        clearTimeout(timer);
        reject(error);
      }
    });
}

/** Checks a downloaded bundle and returns it with only the asset entries
 * this build knows: entries a newer build added are dropped (and never
 * downloaded) instead of rejecting the game. Any type the engine can run is
 * accepted (`runtimeArchetypes`, which this Portal names to the cloud with
 * each job), not only the ones the menus offer. */
export function validatePortalBundle(bundle: CloudGameBundle, gameId: string): CloudGameBundle {
  const version = (value: unknown) => (typeof value === 'string' ? value.split('.')[0] : null);
  if (
    !bundle?.meta ||
    !bundle.spec ||
    bundle.meta.id !== gameId ||
    bundle.meta.status !== 'ready' ||
    version(bundle.meta.engineVersion) !== version(ENGINE_VERSION) ||
    bundle.meta.specVersion !== SPEC_VERSION ||
    bundle.spec.specVersion !== SPEC_VERSION ||
    bundle.meta.archetype !== bundle.spec.archetype ||
    !Object.hasOwn(runtimeArchetypes, bundle.spec.archetype) ||
    version(bundle.meta.archetypeVersion) !==
      version(runtimeArchetypes[bundle.spec.archetype].version)
  ) {
    throw new Error('This game requires a Sparkade app update before installation.');
  }
  const assets = bundle.manifest?.version === 1 ? knownGameAssets(bundle.manifest.assets) : null;
  if (!assets) throw new Error('Invalid game asset manifest');
  if (
    archetypeRoleProblem(
      bundle.spec.archetype,
      assets.map((asset) => asset.role),
    )
  )
    throw new Error('Invalid game asset manifest');
  return { ...bundle, manifest: { version: 1, assets } };
}

export function bundleAssets(bundle: CloudGameBundle): GameDetail['assets'] {
  // As GET /api/games/:id: a V2 type's own roles only for a game of that type.
  const platformer2 = (bundle.spec.archetype as string) === 'platformer2';
  const roles = Object.fromEntries(
    (Object.keys(GENERATED_GAME_ASSET_FILES) as (keyof typeof GENERATED_GAME_ASSET_FILES)[])
      .filter((role) => archetypeMayHoldRole(bundle.spec.archetype, role))
      .map((role) => [role, bundle.manifest.assets.some((asset) => asset.role === role)]),
  ) as GameDetail['assets'];
  const arena = bundle.manifest.assets.find((a) => a.role === 'fighterArenaAtlas');
  return {
    ...roles,
    head12: roles.generatedHead12,
    head12Side: roles.generatedHead12Side,
    head12Back: roles.generatedHead12Back,
    head16: roles.generatedHead16,
    head16Side: roles.generatedHead16Side,
    head16Back: roles.generatedHead16Back,
    portrait: roles.generatedPortrait,
    racingArtRequired: bundle.meta.racingArt?.mode === 'generated',
    fighterArenaPresentationBaked: arena?.promptVersion === 'fighter-arena-sheet-v4',
    ...(platformer2 && platformer2TerrainPaintsHazards(bundle.manifest.assets)
      ? { platformer2TerrainHazards: true }
      : {}),
  };
}

export class PortalRuntime {
  private state!: PortalState;
  private saveTail: Promise<void> = Promise.resolve();
  private syncTask: Promise<void> | null = null;
  private installs = new Set<string>();
  /** Jobs whose unfinished game is being downloaded. */
  private opening = new Set<string>();
  /** Failed installs: by job for a finished game, by job and version for an unfinished one. */
  private tries = new Map<string, number>();
  /** The last game opened early, as installed. The play screen asks for it
   * every few seconds while it is finished, and reading it back would take the
   * whole file over the native bridge, on the thread that draws. */
  private openBundle: { gameId: string; bundle: CloudGameBundle } | null = null;
  private installTail: Promise<void> = Promise.resolve();
  private listeners = new Map<string, Set<(event: JobEvent) => void>>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private started = false;
  private stopped = false;
  private registration: KioskRegistrationStatus | null = null;
  private registrationCheckedAt = 0;
  private readonly instanceId = crypto.randomUUID();

  constructor(
    private readonly native: NativeCall,
    private readonly bootstrap: PortalBootstrap,
    private readonly bundledGame: (id: string) => Promise<GameDetail>,
  ) {}

  async initialize(): Promise<void> {
    const stored = await this.native<PortalState | null>('state.load');
    if (
      stored &&
      (stored.version !== 1 ||
        !stored.settings ||
        !stored.games ||
        !stored.scores ||
        !Number.isSafeInteger(stored.cursor))
    ) {
      throw new Error('Portal storage is incompatible. Update Sparkade without clearing app data.');
    }
    this.state = stored ?? {
      version: 1,
      settings: structuredClone(this.bootstrap.settings),
      games: {},
      scores: {},
      cursor: 0,
    };
    // Merge future read-only defaults while retaining this device's operator settings.
    this.state.settings = {
      ...this.bootstrap.settings,
      ...this.state.settings,
      stages: this.bootstrap.settings.stages,
      pricing: this.bootstrap.settings.pricing,
      imageGeneration: this.bootstrap.settings.imageGeneration,
    };
    // Read before the shell's startup registration check; its native network call
    // holds the registration lock and must not delay the first frame's saved copy.
    // This saved state also decides whether the startup sync runs.
    this.registration = await this.native<KioskRegistrationStatus>('registration.cached').catch(
      () => null,
    );
  }
  /** Syncs once at startup, then only while a game can still change in the cloud. Every
   * cloud request wakes Sparkade's database, so an idle kiosk must make none. */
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
    if (this.stopped || !this.cloudEnabled()) return;
    try {
      await this.sync();
    } catch {
      // Offline play and settings remain available. A revoked credential also fails
      // here; rechecking registration records it and stops the polling.
      await this.recheckRegistration();
    }
    this.schedule();
  }
  private schedule(): void {
    if (!this.started || this.stopped || this.timer || !this.cloudEnabled()) return;
    if (!this.hasActiveWork()) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.tick();
    }, CLOUD_POLL_MS);
  }
  /** `error` means only that the last registration check could not reach Sparkade. */
  private cloudEnabled(): boolean {
    return this.registration?.state === 'registered' || this.registration?.state === 'error';
  }
  private async recheckRegistration(): Promise<void> {
    if (Date.now() - this.registrationCheckedAt < REGISTRATION_RECHECK_MS) return;
    this.registrationCheckedAt = Date.now();
    this.registration = await this.native<KioskRegistrationStatus>('registration.status').catch(
      () => this.registration,
    );
  }
  /** Games that can still change without an action on this kiosk. Finished, failed and
   * canceled jobs only change through a kiosk request, which reports the new snapshot. */
  private hasActiveWork(): boolean {
    return Object.entries(this.state.games).some(([jobId, entry]) => {
      if (entry.deleted) return false;
      const status = entry.snapshot.job.status;
      // A finished job needs one more sync to start its download unless one is running.
      if (status === 'done')
        return !entry.installed && !entry.installError && !this.installs.has(jobId);
      return status !== 'failed' && status !== 'canceled';
    });
  }
  private persist(): Promise<void> {
    const state = structuredClone(this.state);
    const task = this.saveTail
      .catch(() => {})
      .then(() => this.native('state.save', { state }))
      .then(() => {});
    this.saveTail = task;
    return task;
  }
  private async cloud<T>(path: string, method = 'GET', body?: unknown, form?: unknown): Promise<T> {
    const response = await this.native<{ status: number; body: string }>('cloud', {
      path,
      method,
      ...(body !== undefined ? { body } : {}),
      ...(form ? { form } : {}),
    });
    let result: T & { error?: string };
    try {
      result = JSON.parse(response.body) as T & { error?: string };
    } catch {
      throw new Error(`Cloud returned HTTP ${response.status}. Please retry.`);
    }
    if (response.status < 200 || response.status >= 300)
      throw new Error(result.error ?? `Cloud returned HTTP ${response.status}`);
    return result;
  }
  async sync(): Promise<void> {
    if (this.syncTask) return this.syncTask;
    this.syncTask = (async () => {
      const watching = Object.fromEntries(
        Object.entries(this.state.games).flatMap(([jobId, entry]) =>
          !entry.deleted && (!entry.installed || entry.snapshot.publication?.status !== 'published')
            ? [[jobId, Math.max(0, ...entry.snapshot.events.map((e) => e.id))]]
            : [],
        ),
      );
      const result = await this.cloud<{ cursor: number; jobs: CloudGenerationSnapshot[] }>(
        '/v1/sync',
        'POST',
        { cursor: this.state.cursor, watching },
      );
      let changed = result.cursor !== this.state.cursor;
      for (const snapshot of result.jobs) changed = this.accept(snapshot, true) || changed;
      this.state.cursor = result.cursor;
      // Each save sends every stored game through the native bridge, so an idle
      // five-second poll must not repeat it.
      if (changed) await this.persist();
    })();
    try {
      await this.syncTask;
    } finally {
      this.syncTask = null;
    }
  }
  /** Returns whether the stored snapshot changed. A poll re-emits status only then. */
  private accept(snapshot: CloudGenerationSnapshot, poll = false): boolean {
    if (
      !/^j-[A-Za-z0-9_-]+$/.test(snapshot.job.id) ||
      !/^g-[A-Za-z0-9_-]+$/.test(snapshot.game.id) ||
      snapshot.game.id !== snapshot.job.gameId
    )
      throw new Error('Invalid cloud job identity');
    const old = this.state.games[snapshot.job.id];
    if (old?.deleted) return false;
    const cursor = Math.max(0, ...(old?.snapshot.events ?? []).map((e) => e.id));
    const added = snapshot.events.filter((e) => e.id > cursor);
    const summary = (s: CloudGenerationSnapshot) =>
      JSON.stringify([s.job, s.game, s.publicGame, s.publication, s.early]);
    const changed = !old || added.length > 0 || summary(old.snapshot) !== summary(snapshot);
    const entry: StoredGame = {
      ...old,
      snapshot: { ...snapshot, events: [...(old?.snapshot.events ?? []), ...added].slice(-1000) },
    };
    if (entry.opened && ['failed', 'canceled'].includes(snapshot.job.status)) {
      // The cloud gave this game up after it was opened: it stays as it is.
      entry.installed = true;
      entry.opened = undefined;
    } else if (entry.opened && entry.opened.version === snapshot.early?.version)
      // A piece that will not come after all changes nothing but this list.
      entry.opened = snapshot.early;
    this.state.games[snapshot.job.id] = entry;
    for (const event of added)
      this.emit(snapshot.job.id, { type: 'feed', jobId: snapshot.job.id, event });
    // An opened game is ready, whatever its job does: that was said already.
    if ((changed || !poll) && !entry.opened) this.emitStatus(entry);
    if (
      snapshot.early &&
      !entry.installed &&
      !['done', 'failed', 'canceled'].includes(snapshot.job.status) &&
      entry.opened?.version !== snapshot.early.version
    )
      this.openEarly(snapshot.job.id, snapshot.game.id, snapshot.early);
    if (
      snapshot.job.status === 'done' &&
      !entry.installed &&
      !entry.installError &&
      !this.installs.has(snapshot.job.id)
    ) {
      this.installs.add(snapshot.job.id);
      this.installTail = this.installTail
        .catch(() => {})
        .then(async () => {
          try {
            if (entry.deleted || this.state.games[snapshot.job.id]?.deleted || this.stopped) return;
            const current = await this.install(snapshot.job.id, snapshot.game.id);
            if (!current) return;
            current.installed = true;
            current.opened = undefined;
            current.installError = undefined;
            await this.persist();
            this.emitStatus(current);
          } catch (error) {
            const current = this.state.games[snapshot.job.id];
            if (current?.opened && !current.deleted) {
              // Being played: it stays ready. The next poll tries again.
              const tries = (this.tries.get(snapshot.job.id) ?? 0) + 1;
              this.tries.set(snapshot.job.id, tries);
              console.warn(`could not finish ${snapshot.game.id} (try ${tries}):`, error);
              if (tries >= FINISH_TRIES) {
                current.installed = true;
                current.opened = undefined;
                await this.persist();
                this.emitStatus(current);
              }
            } else if (current && !current.deleted) {
              current.installed = false;
              current.installError = (error as Error).message;
              await this.persist();
              this.emitStatus(current);
            }
          } finally {
            this.installs.delete(snapshot.job.id);
            this.schedule();
          }
        });
    }
    // A new job or cloud retry resumes polling; a started download does not need it.
    this.schedule();
    return changed;
  }
  /** Download what the cloud has of a game. Native code skips the files that
   * are here already, and lists the new ones only once all of them are. */
  private async install(jobId: string, gameId: string): Promise<StoredGame | null> {
    const bundle = validatePortalBundle(
      await this.cloud<CloudGameBundle>(`/v1/jobs/${jobId}/bundle`),
      gameId,
    );
    await this.native('game.install', { jobId, gameId, bundle });
    const current = this.state.games[jobId]!;
    if (current.deleted) {
      await this.native('game.remove', { gameId });
      return null;
    }
    if (bundle.meta.earlyOpen) this.openBundle = { gameId, bundle };
    current.snapshot.game = {
      ...current.snapshot.game,
      status: 'ready',
      // The cloud may make a type other than the one the job was listed under
      // while it ran (a Platformer request made as platformer2).
      archetype: bundle.meta.archetype,
      title: bundle.meta.title,
      tagline: bundle.meta.tagline,
    };
    return current;
  }
  /** Fetch an unfinished game that can be played already, or what has been
   * made of it since. One that does not arrive is offered again at the next
   * poll; at worst the finished game is installed, as if none was offered. */
  private openEarly(jobId: string, gameId: string, early: CloudEarlyGame): void {
    const attempt = `${jobId}:${early.version}`;
    if (this.opening.has(jobId) || (this.tries.get(attempt) ?? 0) >= EARLY_TRIES) return;
    this.opening.add(jobId);
    this.installTail = this.installTail
      .catch(() => {})
      .then(async () => {
        try {
          if (this.state.games[jobId]?.deleted || this.stopped) return;
          const current = await this.install(jobId, gameId);
          if (!current) return;
          const first = !current.opened;
          current.opened = early;
          await this.persist();
          if (first) this.emitStatus(current);
        } catch (error) {
          this.tries.set(attempt, (this.tries.get(attempt) ?? 0) + 1);
          console.warn(`could not open ${gameId} early:`, error);
        } finally {
          this.opening.delete(jobId);
        }
      });
  }
  async settled(): Promise<void> {
    await this.installTail;
    await this.saveTail;
  }
  private emit(jobId: string, event: JobEvent): void {
    this.listeners.get(jobId)?.forEach((fn) => fn(event));
  }
  private emitStatus(entry: StoredGame): void {
    const job = entry.snapshot.job,
      elapsedMs = job.startedAt ? Date.now() - Date.parse(job.startedAt) : 0;
    if (entry.installed || entry.opened)
      this.emit(job.id, {
        type: 'done',
        jobId: job.id,
        gameId: job.gameId,
        elapsedMs,
        costUsd: job.costSoFarUsd,
        ...(entry.installed ? {} : { finishing: true }),
      });
    else if (entry.installError || job.status === 'failed' || job.status === 'canceled')
      this.emit(job.id, {
        type: 'failed',
        jobId: job.id,
        gameId: job.gameId,
        elapsedMs,
        costSoFarUsd: job.costSoFarUsd,
        code: entry.installError ? 'install-failed' : (job.error?.code ?? job.status),
        message: entry.installError ?? job.error?.message ?? job.detail,
        stage: entry.installError ? 'failed' : job.stage,
      });
    else
      this.emit(job.id, {
        type: 'progress',
        jobId: job.id,
        elapsedMs,
        costSoFarUsd: job.costSoFarUsd,
        stage: job.status === 'done' ? 'building-assets' : job.stage,
        detail: job.status === 'done' ? 'Downloading game to this Portal' : job.detail,
      });
  }
  subscribe(jobId: string, listener: (event: JobEvent) => void): () => void {
    let listeners = this.listeners.get(jobId);
    if (!listeners) this.listeners.set(jobId, (listeners = new Set()));
    listeners.add(listener);
    queueMicrotask(() => {
      const entry = this.state.games[jobId];
      if (entry && listeners.has(listener)) this.emitStatus(entry);
    });
    return () => {
      listeners.delete(listener);
      if (!listeners.size) this.listeners.delete(jobId);
    };
  }
  private find(gameId: string): StoredGame | undefined {
    return Object.values(this.state.games).find(
      (entry) => entry.snapshot.game.id === gameId && !entry.deleted,
    );
  }
  private item(entry: StoredGame): GameListItem {
    const { game, job } = entry.snapshot;
    const playable = entry.installed || !!entry.opened;
    const idea = playerIdea({ prompt: job.promptText, creationBrief: job.creationBrief });
    return {
      ...game,
      ...(idea ? { idea } : {}),
      status: playable
        ? 'ready'
        : entry.installError
          ? 'failed'
          : game.status === 'ready'
            ? 'generating'
            : game.status,
      failure: entry.installError
        ? { code: 'install-failed', message: entry.installError }
        : playable
          ? undefined
          : (game.failure ?? undefined),
      topScore: this.state.scores[game.id]?.[0] ?? null,
      publication: entry.snapshot.publication,
    };
  }
  private async detail(id: string): Promise<GameDetail> {
    if (this.bootstrap.games.some((g) => g.id === id)) {
      const detail = await this.bundledGame(id);
      return { ...detail, item: { ...detail.item, topScore: this.state.scores[id]?.[0] ?? null } };
    }
    const entry = this.find(id);
    if (!entry) throw new Error('Unknown game');
    const held = this.openBundle?.gameId === id ? this.openBundle.bundle : null;
    const saved =
      held ??
      (entry.installed || entry.opened
        ? await this.native<CloudGameBundle | null>('game.read', { gameId: id })
        : null);
    if (entry.installed && !saved) {
      entry.installed = false;
      entry.installError = 'Saved game files are missing. Retry the download.';
      await this.persist();
    } else if (entry.opened && !saved) {
      // The next poll downloads it again.
      entry.opened = undefined;
      await this.persist();
    }
    const bundle = held ?? (saved ? validatePortalBundle(saved, id) : null);
    const job = { ...entry.snapshot.job };
    if (entry.installed && job.status !== 'done') {
      // Opened early, and then the cloud gave up on the rest.
      job.status = 'done';
      job.stage = 'done';
      job.detail = 'Ready to play (some art was not finished)';
      job.error = undefined;
    } else if (entry.opened) {
      job.status = 'running';
      job.stage = 'building-assets';
      job.detail = 'Ready to play; finishing the later levels';
      job.error = undefined;
    } else if (job.status === 'done' && !entry.installed) {
      job.status = entry.installError ? 'failed' : 'running';
      job.stage = entry.installError ? 'failed' : 'building-assets';
      job.detail = entry.installError ?? 'Downloading game to this Portal';
    }
    return {
      item: this.item(entry),
      spec: bundle?.spec ?? null,
      meta: bundle?.meta ?? null,
      job,
      assets: bundle ? bundleAssets(bundle) : ({} as GameDetail['assets']),
      // As GET /api/games/:id on a cabinet: see late-art.ts.
      ...(bundle?.meta.earlyOpen
        ? {
            lateArt: {
              finishing: !!entry.opened,
              pending: (entry.opened?.pending ?? []).filter(
                (role) => !bundle.manifest.assets.some((asset) => asset.role === role),
              ),
              versions: Object.fromEntries(
                bundle.manifest.assets.map((asset) => [asset.role, asset.sha256.slice(0, 12)]),
              ),
            },
          }
        : {}),
      usage: bundle?.meta.costBreakdown ?? [],
      publicGame: entry.snapshot.publicGame,
      publication: entry.snapshot.publication,
    };
  }
  async handle(path: string, init: RequestInit = {}): Promise<Response> {
    try {
      return Response.json(
        await this.route(new URL(path, 'https://appassets.androidplatform.net'), init),
      );
    } catch (error) {
      return Response.json({ error: (error as Error).message }, { status: 503 });
    }
  }
  private async route(url: URL, init: RequestInit): Promise<unknown> {
    const path = url.pathname,
      method = init.method ?? 'GET';
    const body = () =>
      typeof init.body === 'string' ? (JSON.parse(init.body) as Record<string, unknown>) : {};
    if (path === '/api/settings') {
      if (method === 'PUT') {
        const patch = body() as Partial<SettingsPayload>;
        const settings = this.state.settings;
        for (const key of ['audio', 'input', 'likeness', 'devices'] as const) {
          if (patch[key]) Object.assign(settings, { [key]: { ...settings[key], ...patch[key] } });
        }
        await this.persist();
        return { ok: true };
      }
      return this.state.settings;
    }
    if (path === '/api/cloud/registration' || path === '/api/cloud/registration/pair') {
      if (
        path === '/api/cloud/registration' &&
        url.searchParams.get('cached') === '1' &&
        this.registration
      ) {
        return this.registration;
      }
      const wasEnabled = this.cloudEnabled();
      const operation = path.endsWith('/pair')
        ? 'registration.pair'
        : url.searchParams.get('cached') === '1'
          ? 'registration.cached'
          : 'registration.status';
      if (operation === 'registration.status') this.registrationCheckedAt = Date.now();
      this.registration = await this.native<KioskRegistrationStatus>(operation, {
        force: body().force === true,
      });
      // A newly paired kiosk picks up any games already assigned to it.
      if (this.started && !wasEnabled && this.cloudEnabled()) void this.tick();
      return this.registration;
    }
    if (path === '/api/system/info') {
      const info = await this.native<{
        version: string;
        diskFreeBytes: number;
        diskTotalBytes: number;
      }>('device.info');
      return {
        ...info,
        version: this.bootstrap.version,
        buildCommit: this.bootstrap.buildCommit,
        instanceId: this.instanceId,
        ip: 'Wi-Fi · standalone Portal',
        isPi: false,
        forcedPi: false,
        model: 'Cloud configured',
        imageModel: 'Cloud configured',
        provider: 'Sparkade production',
        lifetimeSpendUsd: Object.values(this.state.games).reduce(
          (sum, entry) => sum + (entry.snapshot.job.costSoFarUsd ?? 0),
          0,
        ),
        dataDir: 'On this Portal',
        gameCount:
          this.bootstrap.games.length +
          Object.values(this.state.games).filter((e) => !e.deleted).length,
      };
    }
    if (path === '/api/system/wifi/status') {
      const wifi = await this.native<{
        connected: boolean;
        ssid: string | null;
        ip: string | null;
        signal: number;
      }>('wifi.status');
      return { ...wifi, mock: false } satisfies WifiStatus;
    }
    if (path === '/api/system/wifi/settings' && method === 'POST')
      return this.native<boolean>('wifi.settings');
    if (path === '/api/generation/estimate') {
      // The types this build can play, as with a job, so a Platformer the
      // cloud would make as a newer type is priced as that type.
      // Written out by hand: the native layer checks this exact text, with
      // plain commas (CloudPolicy.cloudRequest).
      const sent = url.search ? `${url.search}&` : '?';
      return this.cloud(`/v1/estimate${sent}playable=${playableArchetypeIds.join(',')}`);
    }
    if (path === '/api/transcribe' && init.body instanceof FormData) {
      const audio = init.body.get('audio');
      if (!(audio instanceof Blob)) throw new Error('No recording provided');
      return this.cloud('/v1/transcribe', 'POST', undefined, {
        file: await mediaFile('audio', audio),
      });
    }
    if (path === '/api/games' && method === 'POST' && init.body instanceof FormData) {
      const form = init.body;
      const value = (name: string) => String(form.get(name) ?? '').trim();
      const input: CloudGenerationInput = {
        promptText: value('promptText').slice(0, 1200),
        idempotencyKey: value('idempotencyKey'),
        sourceKind: value('sourceKind') as CloudGenerationInput['sourceKind'],
        // The cloud may answer with any type named here, so the list is this
        // build's own registry, the one `validatePortalBundle` accepts.
        playableArchetypes: [...playableArchetypeIds],
        opensEarly: [...earlyArchetypeIds],
      };
      if (!input.promptText || !input.idempotencyKey) throw new Error('A game idea is required');
      if (value('requestedArchetype'))
        input.requestedArchetype = value(
          'requestedArchetype',
        ) as CloudGenerationInput['requestedArchetype'];
      if (value('presetId')) input.presetId = value('presetId');
      const details = value('details') || (input.sourceKind !== 'voice' ? input.promptText : '');
      if (input.requestedArchetype || value('heroName') || details)
        input.creationBrief = {
          version: 1,
          ...(input.requestedArchetype ? { archetype: input.requestedArchetype } : {}),
          ...(value('heroName') ? { heroName: value('heroName').slice(0, 48) } : {}),
          ...(details ? { details: details.slice(0, 1200) } : {}),
        };
      const photo = form.get('photo');
      const snapshot = await this.cloud<CloudGenerationSnapshot>('/v1/jobs', 'POST', undefined, {
        fields: { input: JSON.stringify(input) },
        ...(photo instanceof Blob ? { file: await mediaFile('photo', photo) } : {}),
      });
      this.accept(snapshot);
      await this.persist();
      return { jobId: snapshot.job.id, gameId: snapshot.game.id, publicGame: snapshot.publicGame };
    }
    if (path === '/api/games')
      return [
        ...this.bootstrap.games.map((g) => ({
          ...g,
          topScore: this.state.scores[g.id]?.[0] ?? null,
        })),
        ...Object.values(this.state.games)
          .filter((e) => !e.deleted)
          .map((e) => this.item(e)),
      ].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    const game = /^\/api\/games\/([A-Za-z0-9_-]+)(?:\/(scores|retry|publish|partial))?$/.exec(path);
    if (game) {
      const id = game[1]!,
        action = game[2],
        entry = this.find(id);
      if (action === 'scores') {
        if (method === 'POST') {
          const input = body(),
            score = Number(input.score);
          if (!Number.isFinite(score) || score < 0) throw new Error('Invalid score');
          const initials =
            String(input.initials ?? '')
              .toUpperCase()
              .replace(/[^A-Z0-9]/g, '')
              .slice(0, 3) || 'AAA';
          this.state.scores[id] = [
            ...(this.state.scores[id] ?? []),
            { initials, score: Math.floor(score), at: new Date().toISOString() },
          ]
            .sort((a, b) => b.score - a.score)
            .slice(0, 10);
          await this.persist();
        }
        return this.state.scores[id] ?? [];
      }
      if (action === 'partial') return { partial: null };
      if (method === 'DELETE') {
        if (!entry) throw new Error('Built-in games cannot be deleted');
        if (!['done', 'failed', 'canceled'].includes(entry.snapshot.job.status))
          await this.cloud(`/v1/jobs/${entry.snapshot.job.id}/cancel`, 'POST');
        this.state.games[entry.snapshot.job.id]!.deleted = true;
        if (this.openBundle?.gameId === id) this.openBundle = null;
        await this.persist();
        if (!this.installs.has(entry.snapshot.job.id) && !this.opening.has(entry.snapshot.job.id))
          await this.native('game.remove', { gameId: id });
        return { ok: true };
      }
      if (action === 'retry' && entry) {
        if (entry.installError) {
          entry.installError = undefined;
          await this.persist();
          this.accept(entry.snapshot);
        } else
          this.accept(
            await this.cloud<CloudGenerationSnapshot>(
              `/v1/jobs/${entry.snapshot.job.id}/retry`,
              'POST',
              { attempt: entry.snapshot.job.attempt },
            ),
          );
        await this.persist();
        return { jobId: entry.snapshot.job.id, publicGame: entry.snapshot.publicGame };
      }
      if (action === 'publish') {
        await this.sync();
        return { publication: this.find(id)?.snapshot.publication };
      }
      return this.detail(id);
    }
    const feed = /^\/api\/jobs\/(j-[A-Za-z0-9_-]+)\/feed$/.exec(path);
    if (feed) return { events: this.state.games[feed[1]!]?.snapshot.events ?? [] };
    throw new Error('This feature is not available on standalone Portal.');
  }
}
async function mediaFile(name: string, blob: Blob) {
  if (blob.size > 12 * 1024 * 1024) throw new Error('Recording or photo is too large');
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let text = '';
  for (let i = 0; i < bytes.length; i += 8192)
    text += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return {
    name,
    mime: blob.type || (name === 'audio' ? 'audio/webm' : 'image/jpeg'),
    base64: btoa(text),
  };
}
let runtime: PortalRuntime | null = null;
let portalNative: NativeCall | null = null;
export function reportPortalScreen(screen: string): void {
  void portalNative?.('maintenance.state', { screen }).catch(() => {
    /* Older hosts have no updater. */
  });
}
export function isStandalonePortal(): boolean {
  return runtime !== null;
}
export async function initializePortalRuntime(): Promise<void> {
  if (!window.SparkadePortalNative || location.origin !== 'https://appassets.androidplatform.net')
    return;
  const bootstrap = (await fetch('/portal-bootstrap.json').then((r) =>
    r.json(),
  )) as PortalBootstrap;
  portalNative = bridgeCall(window.SparkadePortalNative);
  runtime = new PortalRuntime(
    portalNative,
    bootstrap,
    (id) =>
      fetch(`/portal-games/${encodeURIComponent(id)}.json`).then((r) =>
        r.json(),
      ) as Promise<GameDetail>,
  );
  await runtime.initialize();
  runtime.start();
}
export function platformFetch(path: string, init?: RequestInit): Promise<Response> {
  return runtime ? runtime.handle(path, init) : fetch(path, init);
}
export function portalJobSubscription(
  jobId: string,
  listener: (event: JobEvent) => void,
): (() => void) | null {
  return runtime?.subscribe(jobId, listener) ?? null;
}

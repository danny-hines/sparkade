// HTTP API. Server binds 127.0.0.1 by default; mutating endpoints enforce
// same-origin (a stray LAN page can't drive privileged localhost APIs).
// Photos and audio never appear in logs.
import { existsSync, statfsSync } from 'node:fs';
import { join } from 'node:path';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { MultipartFile } from '@fastify/multipart';
import { playableArchetypeIds } from '@sparkade/archetypes';
import {
  ARCHETYPE_IDS,
  GENERATED_GAME_ASSET_FILES,
  archetypeMayHoldRole,
  designArchetypeFor,
  PLATFORMER2_TERRAIN_ROLES,
  gameAssetContentType,
  platformer2TerrainPaintsHazards,
  playerIdea,
  type ArchetypeId,
  type GeneratedGameAssetRole,
  type JobEvent,
  type LogicalButton,
  type RuntimeArchetypeId,
  type SystemInfo,
} from '@sparkade/shared';
import {
  GAME_ASSET_MANIFEST_FILE,
  generatedAssetForFilename,
  generatedAssetForRole,
  readGameAssetManifest,
} from '../assets/manifest';
import { fighterArenaPresentationIsBaked } from '../assets/fighter-arena';
import { costOf } from '../pipeline/cost';
import {
  generationEstimate,
  platformer2GenerationEstimate,
  fighter2GenerationEstimate,
  adventure2GenerationEstimate,
  hshooter2GenerationEstimate,
  racing2GenerationEstimate,
  shooter2GenerationEstimate,
} from '../pipeline/generation-estimate';
import { PLATFORMER2_ARCHETYPE } from '../pipeline/platformer2-settings';
import { madeAsV2 } from '../pipeline/v2-archetypes';
import { ProviderHttpError, ProviderNetworkError, stageProvider } from '../providers/index';
import type { GenerationRunner } from '../pipeline/runner';
import type { SseHub } from '../pipeline/sse';
import type { ConfigStore } from '../storage/config';
import type { Db, GameRow } from '../storage/db';
import type { GameFiles } from '../storage/files';
import { connectWifi, listNetworks, wifiStatus } from '../system/wifi';
import { checkForUpdate, getUpdateStatus, startUpdate } from '../system/update';
import { piMode, primaryIp } from '../util';
import { LIKENESS_ASSET_FILES } from '../likeness/likeness';
import { registerDevAssetRoutes } from './dev-assets';
import { registerDevLikenessRoutes } from './dev-likeness';
import { registerDevSpriteRoutes } from './dev-sprite';
import { registerDevFighterPoseRoutes } from './dev-fighter-poses';
import { registerDevPlatformerPoseRoutes } from './dev-platformer-poses';
import { registerDevPlatformerLevelRoutes } from './dev-platformer-levels';
import { devBodyLibraryDir, registerDevBodyLibraryRoutes } from './dev-body-library';
import { isSameHttpOrigin } from './origin';
import type { PublicGamePublisher } from '../cloud/public-games';
import { CloudGenerationError, type CloudGenerationClient } from '../cloud/generation-client';
import { Readable } from 'node:stream';

export interface ApiContext {
  db: Db;
  files: GameFiles;
  configStore: ConfigStore;
  runner: GenerationRunner;
  hub: SseHub;
  publicGames?: PublicGamePublisher | null;
  cloudGeneration?: CloudGenerationClient | null;
  version: string;
  buildCommit?: string | null;
  instanceId: string;
  port: number;
}

const MAX_PHOTO_BYTES = 4 * 1024 * 1024;
const MAX_AUDIO_BYTES = 10 * 1024 * 1024;
const LIKENESS_ASSET_NAMES = new Set<string>(Object.values(LIKENESS_ASSET_FILES));
const isArchetypeId = (value: string): value is ArchetypeId =>
  (ARCHETYPE_IDS as readonly string[]).includes(value);

export function registerRoutes(app: FastifyInstance, ctx: ApiContext): void {
  const { db, files, configStore, runner, hub, publicGames, cloudGeneration } = ctx;
  const cloudForGame = (id: string) => {
    if (!cloudGeneration) return null;
    const job = db.getJobForGame(id);
    return job && cloudGeneration?.owns(job.id) ? cloudGeneration.state(job.id) : null;
  };
  /** A game that can be played while the rest of it is made, here or in the cloud. */
  const lateArtFor = (id: string) => runner.lateArt(id) ?? cloudGeneration?.lateArt(id) ?? null;
  app.setErrorHandler((error, _req, reply) => {
    if (error instanceof CloudGenerationError)
      return reply.code(error.status).send({ error: error.message });
    return reply.send(error);
  });

  // Dev-only asset review gallery + likeness lab (never registered in kiosk/production).
  if (process.env.SPARKADE_DEV === '1') {
    registerDevAssetRoutes(app);
    registerDevLikenessRoutes(app, configStore);
    registerDevSpriteRoutes(app);
    registerDevFighterPoseRoutes(app, configStore, files.dir);
    registerDevPlatformerPoseRoutes(app, configStore, files.dir);
    registerDevPlatformerLevelRoutes(app, configStore, files.dir);
  }
  // Library characters for the dev playtest page's platformer2 hero: in dev, or
  // when a body library is named explicitly (the headless capture's --library).
  const bodyLibrary = devBodyLibraryDir(files.dir);
  if (bodyLibrary) registerDevBodyLibraryRoutes(app, bodyLibrary);

  // ---- same-origin gate on mutating requests ------------------------------
  const isDev = process.env.SPARKADE_DEV === '1';
  const allowedOrigins = new Set<string>([
    `http://127.0.0.1:${ctx.port}`,
    `http://localhost:${ctx.port}`,
  ]);
  // In dev, any localhost origin is fine (Vite may land on 5173, 5174, … and the
  // asset gallery / likeness lab are localhost-only tooling). Prod stays strict.
  const devLocalhost = /^http:\/\/(localhost|127\.0\.0\.1):\d+$/;
  const originAllowed = (origin: string | undefined, host?: string): boolean =>
    !origin ||
    allowedOrigins.has(origin) ||
    // When SPARKADE_BIND exposes the kiosk on the LAN, a browser loaded from
    // http://<pi-ip>:<port> is still same-origin with its API. Compare against
    // the actual Host header so DHCP changes and .local names both work without
    // weakening the protection against a different LAN page driving Sparkade.
    isSameHttpOrigin(origin, host) ||
    (isDev && devLocalhost.test(origin));
  app.addHook('onRequest', async (req: FastifyRequest, reply: FastifyReply) => {
    if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return;
    if (!originAllowed(req.headers.origin, req.headers.host)) {
      await reply.code(403).send({ error: 'cross-origin requests are not allowed' });
    }
  });
  if (isDev) {
    // CORS for the Vite dev origin (any localhost port; prod is same-origin).
    app.addHook('onSend', async (req, reply) => {
      const origin = req.headers.origin;
      if (origin && originAllowed(origin, req.headers.host)) {
        reply.header('access-control-allow-origin', origin);
        reply.header('vary', 'origin');
      }
    });
    app.options('/api/*', async (req, reply) => {
      const origin = req.headers.origin;
      if (origin && originAllowed(origin, req.headers.host)) {
        reply.header('access-control-allow-origin', origin);
        reply.header('access-control-allow-methods', 'GET,POST,PUT,DELETE');
        reply.header('access-control-allow-headers', 'content-type');
      }
      return reply.code(204).send();
    });
  }

  // ---- transcription (before any job — the review screen confirms it) -----
  app.post('/api/transcribe', async (req, reply) => {
    const file = await (
      req as FastifyRequest & { file: () => Promise<MultipartFile | undefined> }
    ).file();
    if (!file) return reply.code(400).send({ error: 'no audio uploaded' });
    const audio = await file.toBuffer();
    if (audio.length > MAX_AUDIO_BYTES) return reply.code(413).send({ error: 'audio too large' });
    if (cloudGeneration) return cloudGeneration.transcribe(audio, file.mimetype || 'audio/webm');
    const config = configStore.get();
    const { provider, providerName, model } = stageProvider(config, 'stt');
    if (!provider.transcribe || !provider.capabilities.audioIn) {
      return reply.code(501).send({
        error: `provider "${providerName}" cannot transcribe audio — point stages.stt at one that can (sparkade config)`,
      });
    }
    try {
      const res = await provider.transcribe(audio, file.mimetype || 'audio/webm', { model });
      const usageModel = res.model ?? model;
      db.insertUsage({
        jobId: 'transcribe',
        gameId: '',
        stage: 'stt',
        model: usageModel,
        provider: providerName,
        inputTokens: res.usage.input,
        outputTokens: res.usage.output,
        cachedTokens: res.usage.cachedInput ?? 0,
        audioSeconds: res.usage.audioSeconds,
        costUsd: costOf(usageModel, res.usage, config.pricing),
        failed: false,
        repair: false,
      });
      if (!res.text)
        return reply
          .code(422)
          .send({ error: 'could not hear anything — try again closer to the mic' });
      return { text: res.text };
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      req.log.warn({ err: e }, 'transcription failed');
      const transient =
        (e instanceof ProviderHttpError && e.transient) || e instanceof ProviderNetworkError;
      if (transient) {
        reply.header('retry-after', '3');
        return reply
          .code(503)
          .send({ error: 'Transcription is temporarily unavailable. Please try again.' });
      }
      return reply.code(502).send({ error: `transcription failed: ${msg.slice(0, 200)}` });
    }
  });

  // ---- games ---------------------------------------------------------------
  app.post('/api/games', async (req, reply) => {
    let promptText = '';
    let idempotencyKey = '';
    let sourceKind: 'voice' | 'preset' | 'surprise' | 'typed' = 'voice';
    let requestedArchetype: string | undefined;
    let heroName: string | undefined;
    let details: string | undefined;
    let presetId: string | undefined;
    let photo: Buffer | undefined;
    if (req.isMultipart()) {
      const parts = req.parts();
      for await (const part of parts) {
        if (part.type === 'file' && part.fieldname === 'photo') {
          photo = await part.toBuffer();
        } else if (part.type === 'field') {
          const v = String(part.value);
          if (part.fieldname === 'promptText') promptText = v;
          else if (part.fieldname === 'idempotencyKey') idempotencyKey = v;
          else if (part.fieldname === 'sourceKind') sourceKind = v as typeof sourceKind;
          else if (part.fieldname === 'requestedArchetype') requestedArchetype = v;
          else if (part.fieldname === 'heroName') heroName = v;
          else if (part.fieldname === 'details') details = v;
          else if (part.fieldname === 'presetId') presetId = v;
        }
      }
    } else {
      const body = req.body as Record<string, string> | null;
      promptText = body?.promptText ?? '';
      idempotencyKey = body?.idempotencyKey ?? '';
      sourceKind = (body?.sourceKind as typeof sourceKind) ?? 'voice';
      requestedArchetype = body?.requestedArchetype;
      heroName = body?.heroName;
      details = body?.details;
      presetId = body?.presetId;
    }
    if (!promptText.trim()) return reply.code(400).send({ error: 'promptText is required' });
    if (!idempotencyKey) return reply.code(400).send({ error: 'idempotencyKey is required' });
    // A V2 type (platformer2, shooter2, ...) is requestable only while its switch is
    // on; otherwise it is as unknown as any other id. With its `replace...`
    // setting on as well, a local request for the type it takes the place of is
    // made as one (cloud generation keeps that request as it is).
    const madeAs =
      cloudGeneration && isArchetypeId(requestedArchetype ?? '')
        ? null
        : madeAsV2(requestedArchetype, () => configStore.get());
    if (requestedArchetype !== undefined && !isArchetypeId(requestedArchetype) && !madeAs) {
      return reply.code(400).send({ error: 'requestedArchetype is invalid' });
    }
    if (madeAs && cloudGeneration) {
      return reply
        .code(400)
        .send({ error: `${madeAs} is only available with local generation, not cloud` });
    }
    if (photo && photo.length > MAX_PHOTO_BYTES)
      return reply.code(413).send({ error: 'photo too large' });
    const cleanHeroName = heroName?.trim().slice(0, 48);
    const cleanDetails = details?.trim().slice(0, 1200);
    const briefDetails =
      cleanDetails ||
      (sourceKind !== 'voice' ? promptText.trim().slice(0, 1200) || undefined : undefined);
    const hasCreationBrief = !!(requestedArchetype || cleanHeroName || briefDetails);
    // The brief is what the design model sees, so a V2 request is briefed as
    // the type it is designed as; the job's requestedArchetype keeps the V2 id.
    const briefArchetype = designArchetypeFor(requestedArchetype as RuntimeArchetypeId | undefined);
    const inputs = {
      promptText: promptText.slice(0, 1200),
      sourceKind,
      ...(requestedArchetype && !madeAs
        ? { requestedArchetype: requestedArchetype as ArchetypeId }
        : {}),
      ...(hasCreationBrief
        ? {
            creationBrief: {
              version: 1 as const,
              ...(cleanHeroName ? { heroName: cleanHeroName } : {}),
              ...(briefArchetype ? { archetype: briefArchetype } : {}),
              ...(briefDetails ? { details: briefDetails } : {}),
            },
          }
        : {}),
      ...(presetId ? { presetId } : {}),
      ...(photo ? { photo } : {}),
      idempotencyKey,
    };
    if (cloudGeneration) return reply.code(202).send(await cloudGeneration.createJob(inputs));
    const res = runner.createJob(madeAs ? { ...inputs, requestedArchetype: madeAs } : inputs);
    const publicGame = await publicGames?.reserveAndTrack(res.jobId, res.gameId);
    return reply.code(202).send({ ...res, ...(publicGame ? { publicGame } : {}) });
  });

  // A game's words never change, and the menu asks for the list every few
  // seconds: its file is read once.
  const ideas = new Map<string, string | null>();
  const ideaOf = (row: GameRow): string | null => {
    const known = ideas.get(row.id);
    if (known !== undefined) return known;
    const job = row.jobId ? db.getJob(row.jobId) : null;
    const meta = job ? null : files.readMeta(row.id);
    const prompt = job?.promptText ?? meta?.sourcePrompt;
    if (prompt === undefined) return null;
    const idea = playerIdea({
      prompt,
      creationBrief: job?.creationBrief ?? meta?.creationBrief,
      golden: row.golden,
    });
    ideas.set(row.id, idea);
    return idea;
  };

  app.get('/api/games', async () => {
    return db.listGames().map((row) => {
      const publication =
        cloudForGame(row.id)?.publication ?? publicGames?.publicationForGame(row.id);
      const idea = ideaOf(row);
      return {
        ...db.listItem(row),
        ...(publication ? { publication } : {}),
        ...(idea ? { idea } : {}),
      };
    });
  });

  app.get('/api/games/:id', async (req, reply) => {
    const { id } = req.params as { id: string };
    const row = db.getGame(id);
    if (!row) return reply.code(404).send({ error: 'unknown game' });
    const spec = files.readSpec(id);
    const meta = files.readMeta(id);
    const job = row.jobId ? db.getJob(row.jobId) : null;
    const assetsDir = join(files.gameDir(id), 'assets');
    const hasAsset = (name: keyof typeof LIKENESS_ASSET_FILES): boolean =>
      existsSync(join(assetsDir, LIKENESS_ASSET_FILES[name]));
    const hasGeneratedManifest = existsSync(join(assetsDir, GAME_ASSET_MANIFEST_FILE));
    // A V2 type's own roles (platformer2's hero, shooter2's art, recorded
    // music) are listed only for a stored game of that type; every other
    // game's detail is exactly as before they existed.
    const platformer2 = (spec?.archetype as string | undefined) === PLATFORMER2_ARCHETYPE;
    const generatedAssets = Object.fromEntries(
      (
        Object.entries(GENERATED_GAME_ASSET_FILES) as Array<
          [GeneratedGameAssetRole, (typeof GENERATED_GAME_ASSET_FILES)[GeneratedGameAssetRole]]
        >
      )
        .filter(([role]) => archetypeMayHoldRole(spec?.archetype ?? '', role))
        .map(([role, filename]) => {
          return [role, generatedAssetForRole(assetsDir, role)?.filename === filename];
        }),
    ) as Record<GeneratedGameAssetRole, boolean>;
    const fighterArenaAsset = generatedAssetForRole(assetsDir, 'fighterArenaAtlas');
    const assets = {
      head12: hasGeneratedManifest ? generatedAssets.generatedHead12 : hasAsset('head12'),
      head12Side: hasGeneratedManifest
        ? generatedAssets.generatedHead12Side
        : hasAsset('head12Side'),
      head12Back: hasGeneratedManifest
        ? generatedAssets.generatedHead12Back
        : hasAsset('head12Back'),
      head16: hasGeneratedManifest ? generatedAssets.generatedHead16 : hasAsset('head16'),
      head16Side: hasGeneratedManifest
        ? generatedAssets.generatedHead16Side
        : hasAsset('head16Side'),
      head16Back: hasGeneratedManifest
        ? generatedAssets.generatedHead16Back
        : hasAsset('head16Back'),
      portrait: hasGeneratedManifest ? generatedAssets.generatedPortrait : hasAsset('portrait'),
      ...generatedAssets,
      racingArtRequired: meta?.racingArt?.mode === 'generated',
      fighterArenaPresentationBaked:
        fighterArenaAsset !== null &&
        fighterArenaPresentationIsBaked(fighterArenaAsset.promptVersion),
      // Listed only when true, so every other game's detail is as before.
      ...(platformer2 &&
      platformer2TerrainPaintsHazards(
        PLATFORMER2_TERRAIN_ROLES.flatMap((role) => generatedAssetForRole(assetsDir, role) ?? []),
      )
        ? { platformer2TerrainHazards: true }
        : {}),
    };
    const publicGame = cloudForGame(id)?.publicGame ?? publicGames?.linkForGame(id);
    const publication = cloudForGame(id)?.publication ?? publicGames?.publicationForGame(id);
    // A platformer2 game opened early (platformer2.openEarly): while its
    // background work runs, the roles still on the way, plus a short content
    // version per stored file so a client can tell new art from old and fetch
    // it past its cache (`?v=`). Absent for every other game.
    const lateArt = meta?.earlyOpen
      ? {
          finishing: !!lateArtFor(id),
          pending: lateArtFor(id)?.pending ?? [],
          versions: Object.fromEntries(
            (readGameAssetManifest(assetsDir)?.assets ?? []).map((asset) => [
              asset.role,
              asset.sha256.slice(0, 12),
            ]),
          ),
        }
      : null;
    return {
      item: publication ? { ...db.listItem(row), publication } : db.listItem(row),
      spec,
      meta,
      job,
      assets,
      ...(lateArt ? { lateArt } : {}),
      usage: cloudForGame(id) && meta ? meta.costBreakdown : db.usageForGame(id),
      ...(publicGame ? { publicGame } : {}),
      ...(publication ? { publication } : {}),
    };
  });

  app.post('/api/games/:id/publish', async (req, reply) => {
    const { id } = req.params as { id: string };
    const row = db.getGame(id);
    if (!row) return reply.code(404).send({ error: 'unknown game' });
    if (row.golden) return reply.code(409).send({ error: 'built-in games cannot be published' });
    if (row.status !== 'ready') return reply.code(409).send({ error: 'game is not ready' });
    const remote = cloudForGame(id);
    if (remote)
      return reply.code(202).send({
        publication: remote.publication ?? { status: 'publishing', link: remote.publicGame },
      });
    if (!publicGames) return reply.code(503).send({ error: 'cloud publishing is not configured' });
    try {
      const publication = await publicGames.publishExisting(id);
      return reply.code(publication.status === 'published' ? 200 : 202).send({ publication });
    } catch (error) {
      req.log.warn({ err: error, gameId: id }, 'could not start cloud publish');
      return reply.code(502).send({ error: 'could not start cloud publish — try again' });
    }
  });

  // Stable pieces built so far (palette/sprites/music), surfaced live during
  // generation. Null once published (staging is gone) or before design lands.
  app.get('/api/games/:id/partial', async (req, reply) => {
    const { id } = req.params as { id: string };
    const row = db.getGame(id);
    if (!row) return reply.code(404).send({ error: 'unknown game' });
    if (row.jobId && cloudGeneration?.owns(row.jobId) && row.status !== 'ready') {
      return (
        await cloudGeneration.request(`/v1/jobs/${encodeURIComponent(row.jobId)}/partial`)
      ).json();
    }
    return { partial: row.jobId ? files.readPartial(row.jobId) : null };
  });

  app.get('/api/games/:id/assets/:name', async (req, reply) => {
    const { id, name } = req.params as { id: string; name: string };
    const assetsDir = join(files.gameDir(id), 'assets');
    const hasGeneratedManifest = existsSync(join(assetsDir, GAME_ASSET_MANIFEST_FILE));
    const generated = generatedAssetForFilename(assetsDir, name);
    const legacy = !hasGeneratedManifest && LIKENESS_ASSET_NAMES.has(name);
    if (!legacy && !generated) {
      return reply.code(404).send({ error: 'unknown asset' });
    }
    const path = join(assetsDir, name);
    if (!existsSync(path)) return reply.code(404).send({ error: 'asset not found' });
    return reply
      .type(generated?.mimeType ?? 'image/png')
      .send(await import('node:fs').then((fs) => fs.createReadStream(path)));
  });

  app.delete('/api/games/:id', async (req, reply) => {
    const { id } = req.params as { id: string };
    const row = db.getGame(id);
    if (!row) return reply.code(404).send({ error: 'unknown game' });
    if (row.jobId && cloudGeneration?.owns(row.jobId)) await cloudGeneration.cancelForGame(id);
    else runner.cancelForGame(id);
    files.deleteGame(id);
    db.deleteGame(id);
    return { ok: true };
  });

  app.post('/api/games/:id/retry', async (req, reply) => {
    const { id } = req.params as { id: string };
    const row = db.getGame(id);
    if (!row) return reply.code(404).send({ error: 'unknown game' });
    if (row.jobId && cloudGeneration?.owns(row.jobId)) {
      const res = await cloudGeneration.retryJob(id);
      return reply.code(202).send(res);
    }
    const res = runner.retryJob(id);
    if (!res) return reply.code(409).send({ error: 'this game has no failed job to retry' });
    const publicGame = await publicGames?.reserveAndTrack(res.jobId, id);
    return reply.code(202).send({ ...res, ...(publicGame ? { publicGame } : {}) });
  });

  // ---- job progress (SSE) ---------------------------------------------------
  app.get('/api/jobs/:jobId/feed', async (req, reply) => {
    const { jobId } = req.params as { jobId: string };
    if (!db.getJob(jobId)) return reply.code(404).send({ error: 'unknown job' });
    return { events: db.generationEventsForJob(jobId) };
  });

  app.get('/api/jobs/:jobId/assets/:name', async (req, reply) => {
    const { jobId, name } = req.params as { jobId: string; name: string };
    const job = db.getJob(jobId);
    if (!job) return reply.code(404).send({ error: 'unknown job' });
    if (cloudGeneration?.owns(jobId) && job.status !== 'done') {
      const response = await cloudGeneration.request(
        `/v1/jobs/${encodeURIComponent(jobId)}/assets/${encodeURIComponent(name)}`,
      );
      // Served as the kind of file it is: music or hero data is never called
      // a picture. (A cloud answer that is not a success throws above.)
      return reply
        .type(gameAssetContentType(name) ?? 'image/png')
        .send(Readable.fromWeb(response.body as import('node:stream/web').ReadableStream));
    }
    const assetsDir =
      job.status === 'done'
        ? join(files.gameDir(job.gameId), 'assets')
        : join(files.stagingDir, jobId, 'assets');
    const asset = generatedAssetForFilename(assetsDir, name);
    if (!asset) return reply.code(404).send({ error: 'unknown asset' });
    const path = join(assetsDir, asset.filename);
    if (!existsSync(path)) return reply.code(404).send({ error: 'asset not found' });
    return reply
      .type(asset.mimeType)
      .send(await import('node:fs').then((fs) => fs.createReadStream(path)));
  });

  app.get('/api/jobs/:jobId/events', (req, reply) => {
    const { jobId } = req.params as { jobId: string };
    const job = db.getJob(jobId);
    if (!job) {
      void reply.code(404).send({ error: 'unknown job' });
      return;
    }
    reply.raw.writeHead(200, {
      'content-type': 'text/event-stream',
      'cache-control': 'no-cache',
      connection: 'keep-alive',
      'x-accel-buffering': 'no',
    });
    const send = (event: JobEvent) => {
      reply.raw.write(`data: ${JSON.stringify(event)}\n\n`);
    };
    // Synthesize current state so reloads instantly reflect reality. A job
    // still finishing a game it opened early counts as done: it is playable.
    const finishing = job.status === 'running' && !!lateArtFor(job.gameId);
    if (job.status === 'done' || finishing) {
      send({
        type: 'done',
        jobId,
        gameId: job.gameId,
        elapsedMs: 0,
        costUsd: db.gameCost(job.gameId),
        ...(finishing ? { finishing } : {}),
      });
    } else if (job.status === 'failed' || job.status === 'canceled') {
      send({
        type: 'failed',
        jobId,
        gameId: job.gameId,
        code: job.error?.code ?? 'failed',
        message: job.error?.message ?? 'Generation failed.',
        stage: job.stage,
        elapsedMs: 0,
        costSoFarUsd: db.gameCost(job.gameId),
      });
    } else {
      send({
        type: 'progress',
        jobId,
        stage: job.stage,
        detail: job.detail,
        elapsedMs: job.startedAt ? Date.now() - Date.parse(job.startedAt) : 0,
        costSoFarUsd: db.gameCost(job.gameId),
      });
    }
    const unsubscribe = hub.subscribe(jobId, send);
    const heartbeat = setInterval(() => reply.raw.write(': ping\n\n'), 15_000);
    req.raw.on('close', () => {
      clearInterval(heartbeat);
      unsubscribe();
    });
  });

  // ---- scores ----------------------------------------------------------------
  app.get('/api/games/:id/scores', async (req, reply) => {
    const { id } = req.params as { id: string };
    if (!db.getGame(id)) return reply.code(404).send({ error: 'unknown game' });
    return db.topScores(id);
  });

  app.post('/api/games/:id/scores', async (req, reply) => {
    const { id } = req.params as { id: string };
    if (!db.getGame(id)) return reply.code(404).send({ error: 'unknown game' });
    const body = req.body as { initials?: string; score?: number } | null;
    const initials = String(body?.initials ?? '').toUpperCase();
    const score = Number(body?.score);
    if (!/^[A-Z0-9.]{3}$/.test(initials))
      return reply.code(400).send({ error: 'initials must be 3 characters' });
    if (!Number.isFinite(score) || score < 0 || score > 99_999_999) {
      return reply.code(400).send({ error: 'invalid score' });
    }
    return db.addScore(id, initials, Math.floor(score));
  });

  // ---- settings ----------------------------------------------------------------
  app.get('/api/settings', async () => {
    const c = configStore.get();
    return {
      audio: c.audio,
      input: c.input,
      likeness: c.likeness,
      devices: c.devices,
      presets: c.presets,
      stages: c.stages, // read-only in the UI; keys never appear here
      pricing: c.pricing,
      imageGeneration: {
        model: c.imageGeneration.model,
        baseUrl: c.imageGeneration.baseUrl,
        pricePerImageUsd: c.imageGeneration.pricePerImageUsd,
      },
    };
  });

  app.put('/api/settings', async (req, reply) => {
    const body = req.body as {
      audio?: { musicVol: number; sfxVol: number; uiVol: number };
      input?: { gamepad?: Record<string, LogicalButton>; keyboard?: Record<string, LogicalButton> };
      likeness?: {
        describeInStory?: boolean;
      };
      devices?: { cameraId?: string; cameraLabel?: string; micId?: string; micLabel?: string };
    } | null;
    if (!body) return reply.code(400).send({ error: 'empty body' });
    configStore.update((c) => {
      if (body.audio) {
        c.audio = {
          musicVol: clamp01(body.audio.musicVol),
          sfxVol: clamp01(body.audio.sfxVol),
          uiVol: clamp01(body.audio.uiVol),
        };
      }
      if (body.input) {
        if (body.input.gamepad) c.input.gamepad = body.input.gamepad;
        if (body.input.keyboard && Object.keys(body.input.keyboard).length > 0)
          c.input.keyboard = body.input.keyboard;
      }
      if (body.likeness) {
        c.likeness = {
          ...c.likeness,
          ...(body.likeness.describeInStory !== undefined
            ? { describeInStory: !!body.likeness.describeInStory }
            : {}),
        };
      }
      if (body.devices) {
        // Store only short strings; empty string clears back to browser default.
        const s = (v: unknown): string | undefined =>
          typeof v === 'string' && v.trim() ? v.slice(0, 200) : undefined;
        c.devices = {
          cameraId: s(body.devices.cameraId),
          cameraLabel: s(body.devices.cameraLabel),
          micId: s(body.devices.micId),
          micLabel: s(body.devices.micLabel),
        };
      }
    });
    return { ok: true };
  });

  // ---- generation cost estimate (review screen) --------------------------------
  app.get('/api/generation/estimate', async (req) => {
    if (cloudGeneration) {
      const query = new URLSearchParams(req.query as Record<string, string>);
      // The types this cabinet can play, as with a job, so a Platformer the
      // cloud would make as a newer type is priced as that type.
      query.set('playable', playableArchetypeIds.join(','));
      return (await cloudGeneration.request(`/v1/estimate?${query}`)).json();
    }
    const c = configStore.get();
    const query = (req.query ?? {}) as { photo?: string; archetype?: string };
    const hasPhoto = query.photo === '1';
    // A V2 id is never offered or accepted here, whatever the setting: it is
    // priced exactly like any unknown id.
    const archetype =
      query.archetype && isArchetypeId(query.archetype) ? query.archetype : undefined;
    // A request that will be made as a V2 game is priced as one.
    const madeAs = madeAsV2(archetype, () => c);
    if (madeAs === 'platformer2')
      return platformer2GenerationEstimate(c, hasPhoto, runner.isBusy());
    if (madeAs === 'shooter2') return shooter2GenerationEstimate(c, hasPhoto, runner.isBusy());
    if (madeAs === 'hshooter2') return hshooter2GenerationEstimate(c, hasPhoto, runner.isBusy());
    if (madeAs === 'fighter2') return fighter2GenerationEstimate(c, hasPhoto, runner.isBusy());
    if (madeAs === 'racing2') return racing2GenerationEstimate(c, hasPhoto, runner.isBusy());
    if (madeAs === 'adventure2') return adventure2GenerationEstimate(c, hasPhoto, runner.isBusy());
    return generationEstimate(c, hasPhoto, archetype, runner.isBusy());
  });

  // ---- cloud registration ------------------------------------------------------
  app.get('/api/cloud/registration', async (req, reply) => {
    reply.header('cache-control', 'no-store');
    if (!publicGames) {
      return {
        state: 'disabled',
        origin: null,
        message: 'Cloud registration is disabled on this build.',
      };
    }
    const query = req.query as { cached?: string };
    return query.cached === '1'
      ? publicGames.registrationStatus()
      : publicGames.refreshRegistration();
  });

  app.post('/api/cloud/registration/pair', async (req) => {
    if (!publicGames) {
      return {
        state: 'disabled',
        origin: null,
        message: 'Cloud registration is disabled on this build.',
      };
    }
    const body = req.body as { force?: boolean } | null;
    return publicGames.startPairing(body?.force === true);
  });

  // ---- system -------------------------------------------------------------------
  app.get('/api/system/info', async (): Promise<SystemInfo> => {
    let diskFreeBytes = 0;
    let diskTotalBytes = 0;
    try {
      const s = statfsSync(files.dir);
      diskFreeBytes = s.bavail * s.bsize;
      diskTotalBytes = s.blocks * s.bsize;
    } catch {
      /* statfs unsupported (some Windows dirs) — report zeros */
    }
    const c = configStore.get();
    return {
      version: ctx.version,
      buildCommit: ctx.buildCommit ?? null,
      instanceId: ctx.instanceId,
      ip: primaryIp(),
      diskFreeBytes,
      diskTotalBytes,
      isPi: piMode(),
      forcedPi: process.env.SPARKADE_FORCE_PI === '1',
      model: process.env.SPARKADE_PROVIDER === 'mock' ? 'mock' : c.stages.design.model,
      imageModel: process.env.SPARKADE_PROVIDER === 'mock' ? 'mock-image' : c.imageGeneration.model,
      provider: process.env.SPARKADE_PROVIDER ?? c.stages.design.provider,
      lifetimeSpendUsd: db.lifetimeSpendUsd(),
      dataDir: files.dir,
      gameCount: db.listGames().length,
    };
  });

  // ---- wifi (Pi only; mock behind SPARKADE_FORCE_PI) ----------------------------
  if (piMode()) {
    app.get('/api/system/wifi/networks', async (_req, reply) => {
      try {
        return await listNetworks();
      } catch (e) {
        return reply.code(502).send({ error: e instanceof Error ? e.message : 'wifi scan failed' });
      }
    });
    app.get('/api/system/wifi/status', async () => wifiStatus());
    app.post('/api/system/wifi/connect', async (req, reply) => {
      const body = req.body as { ssid?: string; psk?: string } | null;
      const ssid = String(body?.ssid ?? '');
      const psk = String(body?.psk ?? '');
      if (!ssid) return reply.code(400).send({ error: 'ssid required' });
      const res = await connectWifi(ssid, psk);
      if (res.ok) return { ok: true, ssid: res.ssid };
      // A rejected password or AP timeout is an expected operation result, not
      // a broken HTTP endpoint. Keeping it 200 also avoids Chromium logging a
      // scary console error for a failure the settings UI handles explicitly.
      return { ok: false, reason: res.reason, error: res.message };
    });

    // ---- self-update (cabinet only) --------------------------------------------
    app.get('/api/system/update/check', async () => checkForUpdate(ctx.version, ctx.buildCommit));
    app.get('/api/system/update/status', async () => getUpdateStatus());
    app.post('/api/system/update', async (_req, reply) => {
      const res = startUpdate(join(files.dir, 'update.log'));
      if (!res.started)
        return reply.code(409).send({ error: res.reason ?? 'update failed to start' });
      return { started: true };
    });
  }
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, Number(v) || 0));
}

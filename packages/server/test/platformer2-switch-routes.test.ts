// "With the platformer2 setting off, the server's responses to every existing
// route are unchanged": the current server (wired exactly as index.ts wires
// it, mock provider, fresh data folder) answers the request list in
// helpers/route-replay.ts, normalised by the same function, and each answer
// is compared with fixtures/routes-at-c2718d6.json, captured from a server
// started from a c2718d6 worktree (see routes-at-c2718d6.README.md).
//
// Differences are never normalised away: with the setting absent or false
// every response equals the fixture; with it on, only the documented
// POST /api/games platformer2 acceptance differs. A stored platformer2 game's
// detail (a game none of the fixture's servers has) lists its hero roles.
//
// One change since the fixture is not platformer2's and is listed by name
// (textModelChange): on 2026-12-20 the default text model became Muse Ember
// 1.1, because Meta stopped serving the Spark Contributor models. Settings
// name the new model and its prices, and each estimate moves by a fraction of
// a cent. Nothing else may differ.
import { createHash, randomUUID } from 'node:crypto';
import { cpSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import multipart from '@fastify/multipart';
import Fastify from 'fastify';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import sharp from 'sharp';
import { archetypes, heroSheetSizeNeeded, toPlatformer2Spec } from '@sparkade/archetypes';
import { loadGolden } from '@sparkade/generation';
import {
  DEFAULT_FALLBACK_MODEL,
  DEFAULT_MODEL,
  DEFAULT_PRICING,
  PLATFORMER2_HERO_ROLES,
  PLATFORMER2_MUSIC_ROLES,
  PLATFORMER2_ONLY_ROLES,
  type PlatformerSpec,
} from '@sparkade/shared';
import { registerRoutes } from '../src/api/routes';
import { writePlatformer2Hero } from '../src/assets/manifest';
import { createPublicGamePublisher } from '../src/cloud/public-games';
import { assertPlatformer2Settings } from '../src/pipeline/platformer2-settings';
import { GenerationRunner } from '../src/pipeline/runner';
import { SseHub } from '../src/pipeline/sse';
import { ConfigStore } from '../src/storage/config';
import { Db } from '../src/storage/db';
import { GameFiles, reconcileGames, seedGoldenGames } from '../src/storage/files';
import { migratePlatformerPresentations } from '../src/storage/presentation-migration';
import { repoRoot } from '../src/util';
import { decodeBody, replayRoutes, type RecordedResponse, type Send } from './helpers/route-replay';

const FIXTURE = JSON.parse(
  readFileSync(join(__dirname, 'fixtures', 'routes-at-c2718d6.json'), 'utf8'),
) as { responses: RecordedResponse[] };

/** One difference between the fixture and the current server. */
interface Difference {
  name: string;
  path: string;
  before: unknown;
  after: unknown;
}

const GOLDEN_IDS = [
  'golden-shooter',
  'golden-racing',
  'golden-platformer',
  'golden-hshooter',
  'golden-fighter',
  'golden-adventure',
];
function differences(fixture: RecordedResponse[], current: RecordedResponse[]): Difference[] {
  const out: Difference[] = [];
  const walk = (name: string, path: string, a: unknown, b: unknown) => {
    if (a === b) return;
    if (
      a &&
      b &&
      typeof a === 'object' &&
      typeof b === 'object' &&
      Array.isArray(a) === Array.isArray(b)
    ) {
      const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
      for (const key of keys)
        walk(
          name,
          `${path}/${key}`,
          (a as Record<string, unknown>)[key],
          (b as Record<string, unknown>)[key],
        );
      return;
    }
    out.push({ name, path, before: a, after: b });
  };
  expect(current.map((r) => `${r.method} ${r.url}`)).toEqual(
    fixture.map((r) => `${r.method} ${r.url}`),
  );
  fixture.forEach((before, i) => walk(before.name, '', before, current[i]));
  return out;
}

const TEXT_STAGE_MODEL = /^\/body\/stages\/(levels|entities|music|repair|review)\/model$/;
/** True for a difference the 2026-12-20 default text model change explains,
 * and for nothing else: the five stage rows, the two Ember price rows, and an
 * estimate's amount (under a cent) with the label that prints it. */
function textModelChange(d: Difference): boolean {
  if (d.name === 'settings') {
    if (TEXT_STAGE_MODEL.test(d.path))
      return d.before === 'muse-spark-1.3-contributor' && d.after === DEFAULT_MODEL;
    const priced = [DEFAULT_MODEL, DEFAULT_FALLBACK_MODEL].find(
      (model) => d.path === `/body/pricing/${model}`,
    );
    return (
      !!priced &&
      d.before === undefined &&
      JSON.stringify(d.after) === JSON.stringify(DEFAULT_PRICING[priced])
    );
  }
  if (!/^estimate( |$)/.test(d.name)) return false;
  if (d.path === '/body/usd')
    return (
      typeof d.before === 'number' &&
      typeof d.after === 'number' &&
      Math.abs(d.after - d.before) < 0.01
    );
  return d.path === '/body/label' && typeof d.before === 'string' && typeof d.after === 'string';
}
/** The responses the text model change does not touch, for the byte check. */
const untouchedByTextModel = (responses: RecordedResponse[]): RecordedResponse[] =>
  responses.filter((r) => r.name !== 'settings' && !/^estimate( |$)/.test(r.name));

const cleanup: (() => void | Promise<void>)[] = [];
beforeEach(() => {
  vi.stubEnv('SPARKADE_PROVIDER', 'mock');
  vi.stubEnv('SPARKADE_MOCK_FAST', '1');
  vi.stubEnv('SPARKADE_PUBLIC_ORIGIN', '');
  vi.stubEnv('SPARKADE_KIOSK_API_KEY', '');
  vi.stubEnv('SPARKADE_GENERATION_MODE', '');
  vi.stubEnv('SPARKADE_BODY_LIBRARY', '');
  // These tests are about the head-on-a-library-body pipeline.
  vi.stubEnv('SPARKADE_PLATFORMER2_HEAD_PIPELINE', 'head-edit');
  // The switch is absent: no environment value at all.
  vi.stubEnv('SPARKADE_PLATFORMER2_GENERATION', undefined);
  // These tests are about the routes; a job they start skips the recorded
  // music (on by default), which is covered in platformer2-recorded-music.
  vi.stubEnv('SPARKADE_PLATFORMER2_MUSIC', 'composed');
});
afterEach(async () => {
  while (cleanup.length) await cleanup.pop()!();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

/** The server as index.ts builds it (local generation, no cloud publisher). */
async function startServer(options: { platformer2?: boolean } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'sparkade-switch-routes-'));
  cleanup.push(() => rmSync(dir, { recursive: true, force: true }));
  const configStore = new ConfigStore(dir);
  if (options.platformer2 !== undefined)
    configStore.update((c) => {
      c.platformer2 = { generation: options.platformer2 };
    });
  assertPlatformer2Settings(configStore.get());
  const db = new Db(dir);
  const files = new GameFiles(dir);
  const hub = new SseHub();
  const runner = new GenerationRunner(db, files, configStore, hub);
  const publicGames = createPublicGamePublisher(
    db,
    hub,
    (gameId) => files.readSpec(gameId),
    (gameId) => files.readPublicAssets(gameId),
    dir,
  );
  expect(publicGames).toBeNull();
  seedGoldenGames(
    files,
    db,
    Object.fromEntries(Object.values(archetypes).map((a) => [a.id, a.version])),
  );
  reconcileGames(files, db);
  migratePlatformerPresentations(files, db.listGames());
  runner.reconcile();
  const app = Fastify({ logger: false, bodyLimit: 1024 * 1024 });
  await app.register(multipart, { limits: { fileSize: 12 * 1024 * 1024, files: 1, fields: 8 } });
  const version = String(
    JSON.parse(readFileSync(join(repoRoot(), 'package.json'), 'utf8')).version ?? '0.0.0',
  );
  registerRoutes(app, {
    db,
    files,
    configStore,
    runner,
    hub,
    publicGames,
    cloudGeneration: null,
    version,
    buildCommit: null,
    instanceId: randomUUID(),
    port: 0,
  });
  await app.ready();
  cleanup.push(async () => {
    // Let accepted mock jobs finish before the folder goes.
    await vi.waitFor(
      () =>
        expect(
          db.listJobs().filter((j) => !['done', 'failed', 'canceled'].includes(j.status)),
        ).toEqual([]),
      { timeout: 120_000, interval: 100 },
    );
    await app.close();
    db.close();
  });
  const send: Send = async (request) => {
    const res = await app.inject({
      method: request.method,
      url: request.url,
      ...(request.body !== undefined && request.body !== null
        ? { payload: JSON.stringify(request.body), headers: { 'content-type': 'application/json' } }
        : {}),
    });
    const contentType = (res.headers['content-type'] as string | undefined) ?? null;
    return {
      status: res.statusCode,
      contentType,
      body: decodeBody(contentType, res.rawPayload, (b) =>
        createHash('sha256').update(b).digest('hex'),
      ),
    };
  };
  const { responses, goldenIds } = await replayRoutes(send, {
    dataDir: dir,
    assetUrl: (ids) =>
      ids.includes('golden-platformer') ? '/api/games/golden-platformer/assets/key-art.png' : null,
  });
  return { responses, goldenIds, db, files, send };
}

describe('routes are unchanged from c2718d6', () => {
  it('the fixture covers the full request list', () => {
    expect(FIXTURE.responses).toHaveLength(70);
    expect(new Set(FIXTURE.responses.map((r) => `${r.method} ${r.url} ${r.name}`)).size).toBe(70);
  });

  it('with the setting absent: every response equals the fixture', async () => {
    const { responses, goldenIds } = await startServer();
    expect(goldenIds).toEqual(GOLDEN_IDS);
    const all = differences(FIXTURE.responses, responses);
    expect(all.filter((d) => !textModelChange(d))).toEqual([]);
    // The text model change, in full: five stage rows, two price rows, and
    // the amount and label of each of the eighteen estimates.
    expect(all.filter(textModelChange)).toHaveLength(5 + 2 + 18 * 2);
    // Byte-identical too, not only equal as values (key order included).
    expect(JSON.stringify(untouchedByTextModel(responses))).toBe(
      JSON.stringify(untouchedByTextModel(FIXTURE.responses)),
    );
  }, 180_000);

  it('with the setting explicitly off: the same', async () => {
    const { responses } = await startServer({ platformer2: false });
    expect(differences(FIXTURE.responses, responses).filter((d) => !textModelChange(d))).toEqual(
      [],
    );
    expect(JSON.stringify(untouchedByTextModel(responses))).toBe(
      JSON.stringify(untouchedByTextModel(FIXTURE.responses)),
    );
  }, 180_000);

  it('with the setting on: the same, except POST /api/games with platformer2 is accepted', async () => {
    const { responses, db } = await startServer({ platformer2: true });
    const accepted = 'create, requestedArchetype platformer2';
    expect(differences(FIXTURE.responses, responses).filter((d) => !textModelChange(d))).toEqual([
      { name: accepted, path: '/status', before: 400, after: 202 },
      {
        name: accepted,
        path: '/body/error',
        before: 'requestedArchetype is invalid',
        after: undefined,
      },
      { name: accepted, path: '/body/jobId', before: undefined, after: '<id>' },
      { name: accepted, path: '/body/gameId', before: undefined, after: '<id>' },
    ]);
    expect(
      db
        .listJobs()
        .map((j) => j.requestedArchetype)
        .sort(),
    ).toEqual([undefined, 'platformer2'].sort());
  }, 180_000);

  it("a stored platformer2 game's detail lists its three hero roles as present (other games list none)", async () => {
    const { files, db, send } = await startServer();
    // A hand-made stored platformer2 game: the golden platformer's folder,
    // its spec stored as platformer2, and a hero written through
    // writePlatformer2Hero (as platformer2-stored-game.test.ts does).
    const id = 'stored-platformer2';
    cpSync(files.gameDir('golden-platformer'), files.gameDir(id), { recursive: true });
    files.writeSpec(id, toPlatformer2Spec(loadGolden('platformer') as PlatformerSpec) as never);
    const meta = files.readMeta('golden-platformer')!;
    files.writeMeta(id, { ...meta, archetype: 'platformer2' as never, golden: false });
    const manifest = {
      version: 1,
      id: 'test-hero',
      frame: { width: 10, height: 12, anchorX: 5, baseline: 11 },
      standingHeight: 10,
      scales: [1, 2],
      animations: {
        idle: { row: 0, frames: 1, frameMs: 1000, loop: true },
        run: { row: 1, frames: 2, frameMs: 80, loop: true },
        jump: { row: 2, frames: 2, frameMs: 200, loop: false },
      },
    };
    const sheets = new Map<number, Buffer>();
    for (const scale of [1, 2]) {
      const size = heroSheetSizeNeeded(manifest as never, scale);
      sheets.set(
        scale,
        await sharp({
          create: { width: size.width, height: size.height, channels: 4, background: '#808080' },
        })
          .png()
          .toBuffer(),
      );
    }
    await writePlatformer2Hero(join(files.gameDir(id), 'assets'), 'platformer2', {
      manifest,
      sheets,
    });
    reconcileGames(files, db);

    const detail = await send({
      name: 'stored platformer2 detail',
      method: 'GET',
      url: `/api/games/${id}`,
    });
    expect(detail.status).toBe(200);
    const assets = (detail.body as { assets: Record<string, boolean> }).assets;
    for (const role of PLATFORMER2_HERO_ROLES) expect(assets[role], role).toBe(true);
    // The recorded music roles are listed too; this game has no track.
    for (const role of Object.values(PLATFORMER2_MUSIC_ROLES))
      expect(assets[role], role).toBe(false);
    // The rest of the roles are listed as for the platformer it was copied from.
    const golden = await send({
      name: 'golden platformer detail',
      method: 'GET',
      url: '/api/games/golden-platformer',
    });
    const goldenAssets = (golden.body as { assets: Record<string, boolean> }).assets;
    for (const role of PLATFORMER2_ONLY_ROLES)
      expect(Object.hasOwn(goldenAssets, role)).toBe(false);
    expect(
      Object.fromEntries(
        Object.entries(assets).filter(
          ([role]) => !(PLATFORMER2_ONLY_ROLES as string[]).includes(role),
        ),
      ),
    ).toEqual(goldenAssets);
  }, 180_000);
});

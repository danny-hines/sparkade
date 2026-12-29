// Every platformer-only rule in the runner and in validation applies to a
// platformer2 job. A platformer2 job is designed, generated, validated and
// repaired as a platformer (the runner only turns the finished spec into
// platformer2 when it stores it), so each scenario below runs the same forced
// problem through a platformer job and a platformer2 job (mock provider,
// platformer2 switch on, separate data folders so neither sees the other as
// history) and checks that the same repair or fallback fired for both and
// that the stored platformer2 spec carries its result.
//
// The problems are forced by tampering with the mock provider's answers (a
// spy around MockProvider.complete); runner.ts is not changed.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  LIB_HEROES_PLATFORMER,
  PLATFORMER_PLAY_STYLES,
  type GameSpec,
  type JobRecord,
  type PlatformerSpec,
} from '@sparkade/shared';
import { archetypes, toPlatformer2Spec } from '@sparkade/archetypes';
import { loadGolden } from '@sparkade/generation';
import { readGameAssetManifest } from '../src/assets/manifest';
import { diagnosticsForSpec } from '../src/pipeline/repair-analysis';
import { GenerationRunner } from '../src/pipeline/runner';
import { SseHub } from '../src/pipeline/sse';
import { MockProvider } from '../src/providers/mock';
import { ConfigStore } from '../src/storage/config';
import { Db } from '../src/storage/db';
import { GameFiles } from '../src/storage/files';

type Complete = MockProvider['complete'];
type Request = Parameters<Complete>[0];
type MockStage = 'design' | 'abilities' | 'levels' | 'entities' | 'music' | 'repair' | 'other';

/** The mock's own stage detection, plus the focused ability-completion call. */
function stageOf(req: Request): MockStage {
  const title = String((req.jsonSchema as { title?: string } | undefined)?.title ?? '');
  const hay = `${title}\n${req.system.slice(0, 400)}`;
  if (/completing one missing field/i.test(hay)) return 'abilities';
  if (/design pass/i.test(hay)) return 'design';
  if (/levels stage/i.test(hay)) return 'levels';
  if (/entities stage/i.test(hay)) return 'entities';
  if (/music stage/i.test(hay)) return 'music';
  if (/JSON Patch|repair/i.test(hay)) return 'repair';
  return 'other';
}

/** Rewrites one answer: gets the parsed payload and how many answers of that
 * stage came before it in this job. */
type Tamper = Partial<Record<MockStage, (payload: unknown, index: number) => unknown>>;

const cleanup: (() => void)[] = [];
let tamper: Tamper = {};
let seen: Record<string, number> = {};
let calls: MockStage[] = [];

beforeEach(() => {
  vi.stubEnv('SPARKADE_PROVIDER', 'mock');
  vi.stubEnv('SPARKADE_MOCK_FAST', '1');
  vi.stubEnv('SPARKADE_PLATFORMER2_GENERATION', '1');
  vi.stubEnv('SPARKADE_BODY_LIBRARY', '');
  // These tests are about the head-on-a-library-body pipeline.
  vi.stubEnv('SPARKADE_PLATFORMER2_HEAD_PIPELINE', 'head-edit');
  vi.stubEnv('SPARKADE_MOCK_HERO_FAIL', '');
  const original = MockProvider.prototype.complete;
  vi.spyOn(MockProvider.prototype, 'complete').mockImplementation(async function (
    this: MockProvider,
    req: Request,
  ) {
    const response = await original.call(this, req);
    const stage = stageOf(req);
    calls.push(stage);
    const index = seen[stage] ?? 0;
    seen[stage] = index + 1;
    const rewrite = tamper[stage];
    if (!rewrite) return response;
    return { ...response, text: JSON.stringify(rewrite(JSON.parse(response.text), index)) };
  });
});
afterEach(() => {
  while (cleanup.length) cleanup.pop()!();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

function tempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  cleanup.push(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

/** A stand-in photo (flat colours, never a real person). */
const photo = () =>
  sharp({ create: { width: 200, height: 240, channels: 3, background: '#7b4d34' } })
    .jpeg()
    .toBuffer();

async function finished(db: Db, jobId: string): Promise<JobRecord> {
  let job: JobRecord | null = null;
  await vi.waitFor(
    () => {
      job = db.getJob(jobId);
      expect(['done', 'failed', 'canceled']).toContain(job?.status);
    },
    { timeout: 120_000, interval: 50 },
  );
  return job!;
}

const PROMPT =
  'A ninja courier races across moonlit rooftops to deliver a secret letter, fighting hand to hand.';

/** One job in a fresh data folder, with `scenario` tampering its answers. */
async function run(
  requestedArchetype: 'platformer' | 'platformer2',
  scenario: Tamper,
  withPhoto = false,
) {
  tamper = scenario;
  seen = {};
  calls = [];
  const root = tempDir(`sparkade-p2-rules-${requestedArchetype}-`);
  const db = new Db(root);
  cleanup.push(() => db.close());
  const files = new GameFiles(root);
  const runner = new GenerationRunner(db, files, new ConfigStore(root), new SseHub());
  const { jobId, gameId } = runner.createJob({
    promptText: PROMPT,
    sourceKind: 'typed',
    requestedArchetype,
    creationBrief: { version: 1, archetype: 'platformer' },
    ...(withPhoto ? { photo: await photo() } : {}),
    idempotencyKey: `rules-${requestedArchetype}`,
  });
  const job = await finished(db, jobId);
  const spec = files.readSpec(gameId) as unknown as Record<string, unknown> | null;
  return {
    job,
    spec,
    calls: [...calls],
    repairs: db.repairEventsForGame(gameId),
    roles:
      readGameAssetManifest(join(files.gameDir(gameId), 'assets'))?.assets.map((a) => a.role) ?? [],
  };
}

/** Both runs of one scenario; the stored platformer2 spec, read back as a
 * platformer, is compared with the platformer's on the fields a rule owns. */
async function both(scenario: Tamper, withPhoto = false) {
  const platformer = await run('platformer', scenario, withPhoto);
  const p2 = await run('platformer2', scenario, withPhoto);
  expect(platformer.job.status, JSON.stringify(platformer.job.error)).toBe('done');
  expect(p2.job.status, JSON.stringify(p2.job.error)).toBe('done');
  expect(platformer.spec?.archetype).toBe('platformer');
  expect(p2.spec?.archetype).toBe('platformer2');
  return { platformer, p2 };
}

/** Same chasm the validate tests carve: 8 empty columns, no springs or moving
 * platforms nearby, so the exit cannot be reached. */
function carveChasm(level: PlatformerSpec['levels'][number], start: number, width = 8): void {
  level.tiles = level.tiles.map(
    (row) => row.slice(0, start) + '.'.repeat(width) + row.slice(start + width),
  );
  level.entities = level.entities.filter(
    (entity) =>
      !(
        entity.x >= start - 5 &&
        entity.x <= start + width + 5 &&
        (entity.type === 'spring' || entity.type === 'movingPlatform')
      ),
  );
}

describe('platformer-only rules apply to a platformer2 job', () => {
  // Route fallback (validateAndRepair in runner.ts): when repair and level
  // regeneration cannot connect a level, a platformer gets one continuous
  // low route laid through it (repairPlatformerExitRoutes, validate.ts).
  //
  // It cannot be forced through a mock job: platformer levels are now only
  // answered as encounter routes (always reachable; a tile-grid answer is
  // refused before validation), so no answer can reach this fallback. The
  // first test shows a platformer2 job goes through validateAndRepair exactly
  // as a platformer (archetype 'platformer', spec still a platformer); the
  // second runs the fallback itself on that spec and stores it as the runner
  // stores a platformer2 game (toPlatformer2Spec + diagnosticsForSpec).
  it('route fallback: a platformer2 job is validated and repaired as a platformer', async () => {
    const seenArgs: { requested: string; archetype: unknown; specArchetype: unknown }[] = [];
    const proto = GenerationRunner.prototype as unknown as {
      validateAndRepair: (spec: GameSpec, archetype: string, ...rest: unknown[]) => unknown;
    };
    const original = proto.validateAndRepair;
    let requested = '';
    vi.spyOn(proto, 'validateAndRepair').mockImplementation(function (
      this: unknown,
      spec: GameSpec,
      archetype: string,
      ...rest: unknown[]
    ) {
      seenArgs.push({ requested, archetype, specArchetype: spec.archetype });
      return original.call(this, spec, archetype, ...rest);
    });
    requested = 'platformer';
    const platformer = await run('platformer', {});
    requested = 'platformer2';
    const p2 = await run('platformer2', {});
    expect(platformer.job.status).toBe('done');
    expect(p2.job.status).toBe('done');
    expect(p2.spec?.archetype).toBe('platformer2');
    expect(seenArgs).toEqual([
      { requested: 'platformer', archetype: 'platformer', specArchetype: 'platformer' },
      { requested: 'platformer2', archetype: 'platformer', specArchetype: 'platformer' },
    ]);
  }, 300_000);

  it('route fallback: the laid route survives into the stored platformer2 spec', async () => {
    const broken = loadGolden('platformer') as PlatformerSpec;
    carveChasm(broken.levels[0]!, 40);
    broken.levels[0]!.entities = broken.levels[0]!.entities.filter(
      (entity) => entity.type !== 'movingPlatform',
    );
    expect(archetypes.platformer.lint(broken).map((e) => e.code)).toContain(
      'PLAT_EXIT_UNREACHABLE',
    );
    const events: { owner: string; action: string; patch?: unknown }[] = [];
    // The same call the runner makes for either job; the repair budget is
    // spent (cost ceiling), so it goes straight to the fallbacks.
    const validate = async () => {
      const runner = Object.create(GenerationRunner.prototype) as GenerationRunner;
      Object.assign(runner, {
        db: {
          usageForGame: () => [{ stage: 'levels', costUsd: 0.25 }],
          insertRepairEvent: (event: never) => events.push(event),
        },
      });
      return (
        runner as unknown as {
          validateAndRepair(...args: unknown[]): Promise<GameSpec>;
        }
      ).validateAndRepair(
        structuredClone(broken),
        'platformer',
        structuredClone(broken),
        async () => {
          throw new Error('no model call after the repair budget is spent');
        },
        () => undefined,
        false,
        undefined,
        { jobId: 'j-route', gameId: 'g-route', attempt: 1 },
      );
    };
    const platformer = (await validate()) as PlatformerSpec;
    const platformerFixes = events.splice(0);
    const p2Validated = (await validate()) as PlatformerSpec;
    const stored = toPlatformer2Spec(p2Validated);
    const routeFixes = (list: typeof events) =>
      list
        .filter((event) => event.owner === 'levels' && event.action === 'fallback')
        .flatMap(
          (event) =>
            (event.patch as { normalizationFixes?: { code: string; path: string }[] } | null)
              ?.normalizationFixes ?? [],
        )
        .filter((fix) => fix.code === 'PLATFORMER_ROUTE_FALLBACK');
    expect(routeFixes(platformerFixes)).toEqual([
      expect.objectContaining({ path: '/levels/0/tiles' }),
    ]);
    expect(routeFixes(events)).toEqual(routeFixes(platformerFixes));
    expect(archetypes.platformer.lint(platformer)).toEqual([]);
    expect(platformer.levels[0]!.tiles).not.toEqual(broken.levels[0]!.tiles);
    expect(stored.archetype).toBe('platformer2');
    expect(stored.levels).toEqual(platformer.levels);
    expect(diagnosticsForSpec(stored)).toEqual([]);
  });

  // Play style check (designOutputDiagnostics + designPass): a design whose
  // playStyle is not a known style fails validation and is redrafted; the
  // validated game must keep the design's style (runner.ts, "must preserve the
  // design-selected platformer play style").
  it('a bad play style: the design is redrafted and the stored style is the same', async () => {
    const badStyle = (payload: unknown, index: number) =>
      index === 0 ? { ...(payload as object), playStyle: 'moonwalk' } : payload;
    const { platformer, p2 } = await both({ design: badStyle });
    expect(platformer.calls.filter((s) => s === 'design')).toHaveLength(2);
    expect(p2.calls.filter((s) => s === 'design')).toHaveLength(2);
    expect(PLATFORMER_PLAY_STYLES).toContain(platformer.spec!.playStyle);
    expect(p2.spec!.playStyle).toBe(platformer.spec!.playStyle);
    expect(p2.spec!.mechanics).toEqual(platformer.spec!.mechanics);
  }, 300_000);

  // A design with no playStyle at all is played as acrobat (assemble and
  // platformerPlayStyle default); both jobs store the same style.
  it('a missing play style: both default the same way', async () => {
    const noStyle = (payload: unknown, index: number) => {
      if (index > 0) return payload;
      const { playStyle: _drop, ...rest } = payload as Record<string, unknown>;
      return rest;
    };
    const { platformer, p2 } = await both({ design: noStyle });
    expect(p2.calls.filter((s) => s === 'design').length).toBe(
      platformer.calls.filter((s) => s === 'design').length,
    );
    expect(p2.spec!.playStyle).toBe(platformer.spec!.playStyle);
    expect(p2.spec!.mechanics).toEqual(platformer.spec!.mechanics);
  }, 300_000);

  // Ability loadout (completeDesignAbilityContract): a platformer design that
  // leaves abilityLoadout out gets one focused "Abilities selected" call
  // instead of a full redraft.
  it('an incomplete ability loadout: the focused completion call fills it the same way', async () => {
    const noAbilities = (payload: unknown, index: number) => {
      if (index > 0) return payload;
      const { abilityLoadout: _drop, ...rest } = payload as Record<string, unknown>;
      return rest;
    };
    const { platformer, p2 } = await both({ design: noAbilities });
    expect(platformer.calls.filter((s) => s === 'abilities')).toHaveLength(1);
    expect(p2.calls.filter((s) => s === 'abilities')).toHaveLength(1);
    expect(p2.calls.filter((s) => s === 'design')).toEqual(
      platformer.calls.filter((s) => s === 'design'),
    );
    expect((platformer.spec!.abilityLoadout as unknown[]).length).toBeGreaterThan(0);
    expect(p2.spec!.abilityLoadout).toEqual(platformer.spec!.abilityLoadout);
  }, 300_000);

  // Hero body (ensureLikenessHeroBody, validate.ts): a photo platformer's
  // sprites.assign.hero must be one of the library bodies that can carry the
  // 16px photo head; any other hero is replaced by one picked by the seed. For platformer2 the
  // played hero is instead the stored hero sheet + manifest
  // (platformer2-hero.json, made by platformer2-hero.ts) and today's player
  // poses are not made. The rule still runs on its spec (it is validated as a
  // platformer), so its stored assign.hero is replaced the same way.
  it('the hero body: a photo game with an unusable hero body gets a usable library body the same way', async () => {
    const wrongHero = (payload: unknown) => {
      const value = payload as { sprites?: GameSpec['sprites'] };
      if (value.sprites?.assign) value.sprites.assign.hero = 'lib:enemy_walker';
      return value;
    };
    const { platformer, p2 } = await both({ entities: wrongHero }, true);
    const hero = (spec: Record<string, unknown> | null) =>
      (spec!.sprites as GameSpec['sprites']).assign['hero'];
    // The rule's replacement is picked by the game's seed (each job has its
    // own), so each job must hold exactly the body the rule picks for its seed.
    const picked = (spec: Record<string, unknown> | null) =>
      `lib:${LIB_HEROES_PLATFORMER[((spec!.seed as number) >>> 0) % LIB_HEROES_PLATFORMER.length]}`;
    expect(hero(platformer.spec)).toBe(picked(platformer.spec));
    expect(hero(p2.spec)).toBe(picked(p2.spec));
    // What replaces it for platformer2: the game's own stored hero.
    expect(p2.roles).toEqual(
      expect.arrayContaining(['platformer2HeroManifest', 'platformer2HeroSheet1x']),
    );
    expect(platformer.roles).not.toContain('platformer2HeroManifest');
  }, 300_000);
});

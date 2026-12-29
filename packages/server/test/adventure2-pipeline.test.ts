// A two-worlds adventure through the whole pipeline on a local server (as a
// cloud host's passes: adventure2-cloud-passes.test.ts). Mock provider
// throughout: its painter draws plain stand-ins, which go through the real
// checks and cutting. Nothing is paid.
import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { checkRoom, hasToolIn, testDungeonKey } from '@sparkade/archetypes';
import {
  ADVENTURE2_ART_ROLE,
  ADVENTURE2_FIGURE_ROLES,
  ADVENTURE2_ONLY_ROLES,
  GENERATED_GAME_ASSET_FILES,
  adventure2GroundRole,
  adventure2List,
  type Adventure2ArtManifest,
  type Adventure2Figure,
  type Adventure2Spec,
} from '@sparkade/shared';
import { readGameAssetManifest } from '../src/assets/manifest';
import { diagnosticsForSpec } from '../src/pipeline/repair-analysis';
import { GenerationRunner } from '../src/pipeline/runner';
import { SseHub } from '../src/pipeline/sse';
import { ConfigStore } from '../src/storage/config';
import { Db } from '../src/storage/db';
import { GameFiles } from '../src/storage/files';

/** What only a game with the hook has. */
const HOOK_ROLES: readonly string[] = ['adventure2HeroHook', 'adventure2GuardianCharge'];

const cleanup: (() => void)[] = [];
beforeEach(() => {
  vi.stubEnv('SPARKADE_PROVIDER', 'mock');
  vi.stubEnv('SPARKADE_MOCK_FAST', '1');
  vi.stubEnv('SPARKADE_ADVENTURE2_GENERATION', '1');
});
afterEach(() => {
  while (cleanup.length) cleanup.pop()!();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

/** Makes a whole game of a player's words. */
async function make(promptText: string, idempotencyKey: string) {
  const root = mkdtempSync(join(tmpdir(), 'sparkade-a2-'));
  cleanup.push(() => rmSync(root, { recursive: true, force: true }));
  const db = new Db(root);
  cleanup.push(() => db.close());
  const files = new GameFiles(root);
  const runner = new GenerationRunner(db, files, new ConfigStore(root), new SseHub());
  const { jobId, gameId } = runner.createJob({
    promptText,
    sourceKind: 'typed',
    requestedArchetype: 'adventure2',
    photo: await sharp({
      create: { width: 200, height: 240, channels: 3, background: '#7b4d34' },
    })
      .jpeg()
      .toBuffer(),
    idempotencyKey,
  });
  await vi.waitFor(
    () => {
      const job = db.getJob(jobId)!;
      if (job.status === 'failed') throw new Error(JSON.stringify(job.error));
      expect(job.status).toBe('done');
    },
    { timeout: 60_000, interval: 100 },
  );
  const spec = files.readSpec(gameId) as unknown as Adventure2Spec;
  expect(spec.archetype).toBe('adventure2');
  expect(diagnosticsForSpec(spec)).toEqual([]);
  expect(files.readMeta(gameId)?.archetype).toBe('adventure2');
  expect(db.getGame(gameId)?.archetype).toBe('adventure2');
  const dir = join(root, 'games', gameId, 'assets');
  const assets = readGameAssetManifest(dir)!.assets;
  for (const { filename } of assets) expect(statSync(join(dir, filename)).size).toBeGreaterThan(0);
  const art = JSON.parse(
    readFileSync(join(dir, GENERATED_GAME_ASSET_FILES[ADVENTURE2_ART_ROLE]), 'utf8'),
  ) as Adventure2ArtManifest;
  // Each picture says what is where in it, as the list of all does: the waiting
  // room shows it as soon as it is there.
  const listed = (role: keyof typeof GENERATED_GAME_ASSET_FILES) =>
    adventure2List(readFileSync(join(dir, GENERATED_GAME_ASSET_FILES[role])));
  for (const name of Object.keys(art.figures) as Adventure2Figure[])
    expect(listed(ADVENTURE2_FIGURE_ROLES[name]).sheet, name).toEqual(art.figures[name]);
  expect(listed('adventure2Props').props).toEqual(art.props);
  const { idea, names, areas } = spec.quest;
  for (const role of ['adventure2RoomWorld1', 'adventure2RoomWorld2'] as const) {
    if (!assets.some((asset) => asset.role === role)) continue;
    const { room } = listed(role);
    expect(room).toEqual({ key: testDungeonKey(idea), glow: room!.glow, names });
    expect(room!.glow).toHaveLength(2);
  }
  expect(areas).toHaveLength(3);
  // The building screen opens the room of the right kind at once.
  const [first] = db.generationEventsForJob(jobId);
  expect(first?.payload).toMatchObject({ makes: 'adventure2', idea });
  // The ledger: every painting once.
  const usage = db.usageForJob(jobId);
  const painted = usage.flatMap(({ stage }) =>
    stage.startsWith('image:') ? [stage.slice('image:'.length)] : [],
  );
  expect(new Set(painted).size).toBe(painted.length);
  return { spec, art, usage, painted, roles: assets.map(({ role }) => role) };
}

describe('an adventure2 job on a local server (mock)', () => {
  it('is designed as an adventure, painted, and stored with its two worlds', async () => {
    // A cover that came after everything else was left out of a real game.
    vi.stubEnv('SPARKADE_MOCK_IMAGE_DELAY', '^adventure2-cover$=18000');
    const { spec, art, usage, painted, roles } = await make(
      'A baker explores a castle that is asleep by day and awake by night.',
      'adventure2-local',
    );
    expect(spec.quest.idea).toBe('worlds');
    const { areas, law, names } = spec.quest;
    expect(areas).toHaveLength(3);
    expect(names[0]).not.toBe(names[1]);
    for (const [n, { rooms }] of areas.entries())
      for (const room of rooms) expect(checkRoom(room, n > 0, law).ok).toBe(true);
    // The stand-in design tells the old adventure's rules; none is left.
    expect(spec.story.intro.join(' ')).not.toMatch(/blocks|plate|captive|X resets/i);
    // What only it has is checked too.
    const broken = structuredClone(spec);
    (broken.quest as { tool?: string }).tool = undefined;
    expect(diagnosticsForSpec(broken)[0]?.path).toMatch(/^\/quest/);

    for (const role of [
      ...ADVENTURE2_ONLY_ROLES.filter((role) => !HOOK_ROLES.includes(role)),
      'keyArt',
      'storyIntro',
      'storyBoss',
      'storyVictory',
      'storyDefeat',
      'generatedPortrait',
      'generatedPortraitDefeat',
    ])
      expect(roles).toContain(role);
    // None of the old adventure's own art.
    expect(roles.filter((role) => /^adventure(?!2)/i.test(role))).toEqual([]);
    for (const role of HOOK_ROLES) expect(roles).not.toContain(role);
    expect(Object.keys(art.figures).sort()).toEqual(
      Object.entries(ADVENTURE2_FIGURE_ROLES)
        .filter(([, role]) => !HOOK_ROLES.includes(role))
        .map(([figure]) => figure)
        .sort(),
    );
    // The hero is painted with the weapon in hand.
    expect(art.figures.heroAct!.hands).toBeUndefined();
    expect(art.grounds).toHaveLength(3);

    // Two of each ground, and no text model asked for levels or a cast nobody
    // would play.
    expect(painted.filter((name) => name.startsWith('adventure2-ground'))).toHaveLength(12);
    expect(painted).toContain('adventure2-cover');
    expect(roles).toContain('keyArt');
    // The portraits are its own as well: one is cut from the hero's sheet.
    expect(painted).toContain('adventure2-sad');
    expect(painted.filter((name) => !name.startsWith('adventure2-'))).toEqual([]);
    const text = usage.map(({ stage }) => stage).filter((stage) => !stage.includes(':'));
    expect(text).toContain('world');
    expect(text).not.toContain('levels');
    expect(text).not.toContain('entities');
  }, 90_000);

  it('is made with the hook when the player asks for one', async () => {
    const { spec, art, painted, roles } = await make(
      'A baker with a grappling hook crosses the rooftops to a stolen oven.',
      'adventure2-hook',
    );
    const { areas, idea, law, names } = spec.quest;
    expect(idea).toBe('hook');
    expect(names).toHaveLength(1);
    for (const [n, { rooms, weather }] of areas.entries()) {
      expect(weather).toHaveLength(1);
      for (const [k, room] of rooms.entries()) {
        expect(room.worlds).toHaveLength(1);
        expect(checkRoom(room, hasToolIn('hook', n, k), law).ok).toBe(true);
      }
    }
    for (const role of HOOK_ROLES) expect(roles).toContain(role);
    expect(roles).not.toContain(adventure2GroundRole(0, 1));
    expect(roles).toContain('adventure2RoomWorld1');
    expect(roles).not.toContain('adventure2RoomWorld2');
    expect(Object.keys(art.figures).sort()).toEqual(Object.keys(ADVENTURE2_FIGURE_ROLES).sort());
    // The line begins in the hand that throws it.
    const { hands, columns, rows } = art.figures.heroHook!;
    expect(hands).toHaveLength(columns * rows);
    expect(Object.keys(art.props)).toEqual(expect.arrayContaining(['post', 'ring', 'tool']));
    expect(art.grounds).toEqual([[true], [true], [true]]);
    // One world to paint: half the grounds, and nothing asked for the other.
    expect(painted.filter((name) => name.startsWith('adventure2-ground'))).toHaveLength(6);
    expect(painted.filter((name) => name.endsWith('there'))).toEqual([]);
  }, 90_000);
});

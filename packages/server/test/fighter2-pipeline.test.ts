// A V2 fighter through the whole pipeline on a local server (as a cloud host's
// passes: fighter2-cloud-passes.test.ts). Mock provider throughout: its painter
// dresses the mannequins in one colour, which go through the real cutting and
// packing. Nothing is paid.
import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  FIGHTER2_ARENA_ROLES,
  FIGHTER2_ART_ROLE,
  FIGHTER2_MUSIC_ROLES,
  FIGHTER2_PLACES,
  FIGHTER2_SHEET_ROLES,
  FIGHTER2_SLOTS,
  GENERATED_GAME_ASSET_FILES,
  sheetList,
  type Fighter2ArtManifest,
  type Fighter2Spec,
} from '@sparkade/shared';
import { missingFrames } from '../src/assets/fighter2-frames';
import { readGameAssetManifest } from '../src/assets/manifest';
import { diagnosticsForSpec } from '../src/pipeline/repair-analysis';
import { GenerationRunner } from '../src/pipeline/runner';
import { SseHub } from '../src/pipeline/sse';
import { ConfigStore } from '../src/storage/config';
import { Db } from '../src/storage/db';
import { GameFiles } from '../src/storage/files';

const cleanup: (() => void)[] = [];
beforeEach(() => {
  vi.stubEnv('SPARKADE_PROVIDER', 'mock');
  vi.stubEnv('SPARKADE_MOCK_FAST', '1');
  vi.stubEnv('SPARKADE_FIGHTER2_GENERATION', '1');
  // A cover that came last was left out of a real game of another type.
  vi.stubEnv('SPARKADE_MOCK_IMAGE_DELAY', '^fighter2-cover$=6000');
});
afterEach(() => {
  while (cleanup.length) cleanup.pop()!();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});
const tempDir = () => {
  const dir = mkdtempSync(join(tmpdir(), 'sparkade-f2-'));
  cleanup.push(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
};
const photo = () =>
  sharp({ create: { width: 200, height: 240, channels: 3, background: '#7b4d34' } })
    .jpeg()
    .toBuffer();
/** The V1 fighter's own art, which a V2 game never has. */
const OLD_ART = /^fighter(?!2)/;

describe('a fighter2 job on a local server (mock)', () => {
  it('is designed as a fighter, painted, and stored as fighter2 with the people painted', async () => {
    const root = tempDir();
    const db = new Db(root);
    cleanup.push(() => db.close());
    const files = new GameFiles(root);
    const runner = new GenerationRunner(db, files, new ConfigStore(root), new SseHub());
    const { jobId, gameId } = runner.createJob({
      promptText: 'A baker enters the harbour town’s midnight boxing tournament.',
      sourceKind: 'typed',
      requestedArchetype: 'fighter2',
      photo: await photo(),
      idempotencyKey: 'fighter2-local',
    });
    await vi.waitFor(
      () => {
        const job = db.getJob(jobId)!;
        if (job.status === 'failed') throw new Error(JSON.stringify(job.error));
        expect(job.status).toBe('done');
      },
      { timeout: 100_000, interval: 100 },
    );

    const spec = files.readSpec(gameId) as unknown as Fighter2Spec;
    expect(spec.archetype).toBe('fighter2');
    expect(diagnosticsForSpec(spec)).toEqual([]);
    expect(files.readMeta(gameId)?.archetype).toBe('fighter2');
    expect(db.getGame(gameId)?.archetype).toBe('fighter2');
    expect(spec.player.build).not.toBe('heavy');

    const dir = join(root, 'games', gameId, 'assets');
    const assets = readGameAssetManifest(dir)!.assets;
    const roles = assets.map(({ role }) => role);
    for (const role of [
      FIGHTER2_ART_ROLE,
      ...Object.values(FIGHTER2_SHEET_ROLES),
      ...Object.values(FIGHTER2_ARENA_ROLES),
      ...Object.values(FIGHTER2_MUSIC_ROLES),
      'keyArt',
      'storyIntro',
      'storyBoss',
      'storyVictory',
      'storyDefeat',
      'generatedPortrait',
      'generatedPortraitDefeat',
    ])
      expect(roles).toContain(role);
    expect(roles.filter((role) => OLD_ART.test(role))).toEqual([]);
    for (const { filename } of assets)
      expect(statSync(join(dir, filename)).size).toBeGreaterThan(0);

    // Everyone has every frame their moves ask for, on a sheet the Pi can hold.
    const art = JSON.parse(
      readFileSync(join(dir, GENERATED_GAME_ASSET_FILES[FIGHTER2_ART_ROLE]), 'utf8'),
    ) as Fighter2ArtManifest;
    for (const slot of FIGHTER2_SLOTS) {
      const { frames, moves, face } = art.fighters[slot];
      expect(missingFrames(moves, frames), slot).toEqual([]);
      const sheet = readFileSync(join(dir, GENERATED_GAME_ASSET_FILES[FIGHTER2_SHEET_ROLES[slot]]));
      // Each says itself what is where in it, for the gym.
      expect(sheetList(sheet), slot).toEqual(art.fighters[slot]);
      const { width, height } = await sharp(sheet).metadata();
      expect(Math.max(width!, height!)).toBeLessThanOrEqual(2048);
      for (const box of [
        ...Object.values(frames).map(({ sx, sy, w, h }) => [sx + w, sy + h]),
        [face.x + face.size, face.y + face.size],
      ]) {
        expect(box[0]).toBeLessThanOrEqual(width!);
        expect(box[1]).toBeLessThanOrEqual(height!);
      }
      // Standing: feet on the ground, about as tall as the mannequin.
      const idle = frames[moves.idle.frames[0]!]!;
      expect(Math.abs(idle.y + idle.h), slot).toBeLessThan(12);
    }
    expect(art.fighters.player.mix.body).toBe('lean');
    for (const place of FIGHTER2_PLACES) {
      const { width, height, floorTop, feet } = art.arenas[place];
      expect([width, height]).toEqual([2048, 640]);
      expect(floorTop).toBeLessThan(feet);
      expect(feet).toBeLessThanOrEqual(592);
    }

    // Every painting is in the ledger once; the old fighter's calls are not.
    const usage = db.usageForJob(jobId);
    const names = usage
      .filter(({ stage }) => stage.startsWith('image:'))
      .map(({ stage }) => stage.slice('image:'.length));
    expect(new Set(names).size).toBe(names.length);
    expect(names.filter((name) => name.endsWith('-sheet'))).toHaveLength(5);
    expect(names).toContain('fighter2-cover');
    expect(names).toContain('fighter2-card-boss');
    expect(names.filter((name) => /-again|-last|-try|-plain/.test(name))).toEqual([]);
    // The portraits are its own as well: one is cut from the model sheet.
    expect(names).toContain('fighter2-sad');
    expect(names.filter((name) => /^(?!fighter2-)/.test(name))).toEqual([]);
    expect(usage.filter(({ stage }) => stage === 'world')).toHaveLength(1);
    // A text model looked at every board once.
    const boards = names.filter((name) => /-(walk|moves\d|flip|fall)$/.test(name));
    expect(usage.filter(({ stage }) => stage === 'painting-check')).toHaveLength(boards.length);
    expect(boards.length).toBeGreaterThanOrEqual(25);
    expect(names.length).toBeLessThanOrEqual(54);
  }, 120_000);
});

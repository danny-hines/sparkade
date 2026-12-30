// A V2 racer through the whole pipeline on a local server (as a cloud host's
// passes: racing2-cloud-passes.test.ts). Mock provider throughout: its painter
// answers with the templates themselves, which go through the real cutting and
// packing. Nothing is paid.
import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  GENERATED_GAME_ASSET_FILES,
  RACING2_ART_ROLE,
  RACING2_MUSIC_ROLES,
  RACING2_PICTURE_ROLES,
  RACING2_RACES,
  RACING2_SKY_ROLES,
  RACING2_WHEELED,
  isRacing2Creatures,
  type Racing2ArtManifest,
  type Racing2Spec,
} from '@sparkade/shared';
import { readGameAssetManifest } from '../src/assets/manifest';
import { OWN_PORTRAITS } from '../src/pipeline/own-portraits';
import { RACING2_PAINTINGS } from '../src/pipeline/racing2-paint';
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
  vi.stubEnv('SPARKADE_RACING2_GENERATION', '1');
  // The first real game's cover came last, and was left out.
  vi.stubEnv('SPARKADE_MOCK_IMAGE_DELAY', '^racing2-cover$=4000');
});
afterEach(() => {
  while (cleanup.length) cleanup.pop()!();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});
const tempDir = () => {
  const dir = mkdtempSync(join(tmpdir(), 'sparkade-r2-'));
  cleanup.push(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
};
const photo = () =>
  sharp({ create: { width: 200, height: 240, channels: 3, background: '#7b4d34' } })
    .jpeg()
    .toBuffer();
/** The V1 racer's own art, which a V2 game never has. */
const OLD_ART = /^racing(?!2)/;

describe('a racing2 job on a local server (mock)', () => {
  it.each([
    [
      // The mock design repeats a request that spells out how it moves.
      'a go-kart cup through the streets of a harbour town. handling: grip, surface: ground, rider: seated, propulsion: motor',
      'kart',
      'city',
      true,
    ],
    ['a jet ski race between ice cliffs', 'jetski', 'land', false],
    // Painted as a city in the air, raced on the track every kiosk knows.
    ['an airplane race above the clouds through a floating city', 'plane', 'clouds', false],
    // Painted angle by angle, and half under water.
    ['an ostrich race over the savanna', 'mount', 'land', false],
    ['riding dolphins through a flooded city', 'swimmer', 'city', false],
  ] as const)(
    '%s: designed as a racer, painted, stored as racing2',
    async (promptText, ride, place, withPhoto) => {
      const root = tempDir();
      const db = new Db(root);
      cleanup.push(() => db.close());
      const files = new GameFiles(root);
      const runner = new GenerationRunner(db, files, new ConfigStore(root), new SseHub());
      const { jobId, gameId } = runner.createJob({
        promptText,
        sourceKind: 'typed',
        requestedArchetype: 'racing2',
        ...(withPhoto ? { photo: await photo() } : {}),
        idempotencyKey: `racing2-${ride}`,
      });
      await vi.waitFor(
        () => {
          const job = db.getJob(jobId)!;
          if (job.status === 'failed') throw new Error(JSON.stringify(job.error));
          expect(job.status).toBe('done');
        },
        { timeout: 60_000, interval: 100 },
      );

      const spec = files.readSpec(gameId) as unknown as Racing2Spec;
      expect(spec.archetype).toBe('racing2');
      expect(diagnosticsForSpec(spec)).toEqual([]);
      expect(files.readMeta(gameId)?.archetype).toBe('racing2');
      expect(files.readMeta(gameId)?.racingArt).toBeUndefined();
      expect(db.getGame(gameId)?.archetype).toBe('racing2');

      const dir = join(root, 'games', gameId, 'assets');
      const assets = readGameAssetManifest(dir)!.assets;
      const roles = assets.map(({ role }) => role);
      const art = JSON.parse(
        readFileSync(join(dir, GENERATED_GAME_ASSET_FILES[RACING2_ART_ROLE]), 'utf8'),
      ) as Racing2ArtManifest;
      expect([art.ride, art.place]).toEqual([ride, place]);
      // Those on the water have it for a road; in a city the others see it too.
      const { road, water, wheels, depths, towers, ...others } = RACING2_PICTURE_ROLES;
      // Its own sheet of things; a city of its own, which stands on towers only
      // where it is in the air.
      const city = place !== 'land';
      const afloat = ride === 'jetski' || ride === 'swimmer';
      expect(art.things!.list.length).toBeGreaterThanOrEqual(4);
      expect(!!art.city).toBe(city);
      expect(roles.includes(towers)).toBe(place === 'clouds');
      // And only what has wheels has a picture of them, or swims one of its depths.
      const wheeled = RACING2_WHEELED.includes(ride);
      const swims = ride === 'swimmer';
      const pictures = {
        ...others,
        ...(wheeled ? { wheels } : {}),
        ...(swims ? { depths } : {}),
      };
      expect(art.wheels).toBe(wheeled ? true : undefined);
      expect(art.depths).toBe(swims ? true : undefined);
      if (!wheeled) expect(roles).not.toContain(wheels);
      if (!swims) expect(roles).not.toContain(depths);
      expect(art.beasts?.length).toBe(isRacing2Creatures(ride) ? 5 : undefined);
      // The one that was asked for.
      if (art.beasts) expect(promptText).toContain(art.beasts[0]);
      for (const role of [
        ...Object.values(pictures),
        ...(afloat ? [water] : place === 'city' ? [road, water] : [road]),
        ...Object.values(RACING2_SKY_ROLES),
        ...Object.values(RACING2_MUSIC_ROLES),
        ...(['keyArt', 'storyIntro', 'storyBoss', 'storyVictory', 'storyDefeat'] as const),
        ...(withPhoto ? (['generatedPortrait', 'generatedPortraitDefeat'] as const) : []),
      ])
        expect(roles).toContain(role);
      if (afloat) expect(roles).not.toContain(road);
      expect(roles.filter((role) => OLD_ART.test(role))).toEqual([]);
      for (const { filename } of assets)
        expect(statSync(join(dir, filename)).size).toBeGreaterThan(0);
      // No picture larger than the Pi can hold.
      for (const role of [...Object.values(pictures), ...Object.values(RACING2_SKY_ROLES)]) {
        const { width, height } = await sharp(
          join(dir, GENERATED_GAME_ASSET_FILES[role]),
        ).metadata();
        expect(Math.max(width!, height!), role).toBeLessThanOrEqual(2048);
      }

      // Five racers, every view inside the sheet and round the middle.
      expect(art.sheet.racers).toHaveLength(5);
      expect(art.colors).toHaveLength(5);
      for (const { blocks } of art.sheet.racers)
        for (const { cuts, turns, hangs, frames } of blocks) {
          expect(cuts).toHaveLength(turns.length * hangs.length * frames);
          for (const [x, y, w, h, left, low, right, high] of cuts!) {
            expect(Math.max(x + w, y + h)).toBeLessThanOrEqual(2048);
            expect(left).toBeLessThan(right);
            expect(low).toBeLessThan(high);
          }
        }
      const seeds = RACING2_RACES.map((race) => art.races[race].seed);
      expect(new Set(seeds).size).toBe(3);
      for (const race of RACING2_RACES) {
        const { haze, light } = art.races[race].sky!;
        for (const v of [...haze, ...light!.sun, ...light!.shade]) {
          expect(v).toBeGreaterThanOrEqual(0);
          expect(v).toBeLessThan(1.5);
        }
      }

      // The waiting room is told what it lays the track with, in good time.
      const told = db.generationEventsForJob(jobId);
      const noteOf = (key: string) => told.findIndex(({ payload }) => payload?.[key]);
      const pictureOf = (role: string) => told.findIndex(({ payload }) => payload?.role === role);
      expect(told[noteOf('racing2')]?.payload?.racing2).toEqual({
        ride,
        place,
        seeds: Object.fromEntries(RACING2_RACES.map((race) => [race, art.races[race].seed])),
        colors: art.colors,
        standIns: place === 'land' ? { inner: 'rock' } : {},
        recorded: true,
        ...(city ? { city: art.city } : {}),
        ...(art.liquid ? { liquid: art.liquid } : {}),
      });
      expect(noteOf('racing2')).toBeLessThan(pictureOf(afloat ? water : road));
      expect(told[noteOf('racing2Sky')]?.payload?.racing2Sky).toEqual(art.races.level1.sky);
      expect(noteOf('racing2Sky')).toBeLessThan(pictureOf(RACING2_ART_ROLE));
      expect(told[noteOf('rivals')]?.payload?.rivals).toHaveLength(4);

      // Every painting is in the ledger once; the old racer's calls are not.
      const usage = db.usageForJob(jobId);
      const names = usage
        .filter(({ stage }) => stage.startsWith('image:'))
        .map(({ stage }) => stage.slice('image:'.length));
      expect(new Set(names).size).toBe(names.length);
      expect(names).toContain('racing2-cover');
      expect(names).toContain('racing2-card-boss');
      expect(names.filter((name) => /-try/.test(name))).toEqual([]);
      // The portraits are its own as well: one is cut from the model sheet.
      expect(names.includes('racing2-sad')).toBe(withPhoto);
      expect(names.filter((name) => /^(?!racing2-)/.test(name))).toEqual([]);
      expect(usage.filter(({ stage }) => stage === 'world')).toHaveLength(1);
      const paintings = names.length - (withPhoto ? OWN_PORTRAITS : 0);
      expect(paintings).toBeGreaterThanOrEqual(17);
      expect(paintings).toBeLessThanOrEqual(RACING2_PAINTINGS);
    },
    90_000,
  );
});

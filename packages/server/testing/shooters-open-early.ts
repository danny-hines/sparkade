// The V2 shooters "open early" (shooter2.openEarly, hshooter2.openEarly): the
// game can be played as soon as level 1 can be flown, over as much of its
// scenery as there is; everything else comes while it is. As a cloud host's
// passes and as a local job. Mock provider throughout: no network, nothing paid.
// Each type has a test file of its own, so that they run at the same time.
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  GENERATED_GAME_ASSET_FILES,
  HSHOOTER2_ART_ROLE,
  HSHOOTER2_MUSIC_ROLES,
  SHOOTER2_ART_ROLE,
  SHOOTER2_MUSIC_ROLES,
  hshooter2WallRoles,
  shooter2GroundRoles,
  type GameMetaFile,
  type HShooter2ArtManifest,
  type PaintedPlace,
  type Shooter2ArtManifest,
  type SparkadeConfig,
} from '@sparkade/shared';
import { readGameAssetManifest } from '../src/assets/manifest';
import type { ProviderTask } from '../src/pipeline/durable-pass';
import { executeProviderTask } from '../src/pipeline/durable-provider';
import { resolvedHShooter2Settings } from '../src/pipeline/hshooter2-settings';
import { GenerationRunner } from '../src/pipeline/runner';
import { resolvedShooter2Settings } from '../src/pipeline/shooter2-settings';
import { SseHub } from '../src/pipeline/sse';
import { ConfigStore, defaultConfig } from '../src/storage/config';
import { Db } from '../src/storage/db';
import { GameFiles } from '../src/storage/files';
import { runCloudPasses, type CloudWatch, type PassOutput } from './cloud-passes';

const cleanup: (() => void)[] = [];
afterEach(() => {
  while (cleanup.length) cleanup.pop()!();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});
const tempDir = () => {
  const dir = mkdtempSync(join(tmpdir(), 'sparkade-s2-early-'));
  cleanup.push(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
};
const photo = () =>
  sharp({ create: { width: 200, height: 240, channels: 3, background: '#7b4d34' } })
    .jpeg()
    .toBuffer();
type About = Shooter2ArtManifest | HShooter2ArtManifest;
const placesOf = (about: About): Partial<Record<string, PaintedPlace>> =>
  'grounds' in about ? about.grounds : about.walls;

export const KINDS = {
  shooter2: {
    type: 'shooter2' as const,
    promptText: 'A beekeeper flies a brass biplane over orchards full of iron wasps.',
    config: (openEarly: boolean): SparkadeConfig => ({
      ...defaultConfig(),
      shooter2: resolvedShooter2Settings({ shooter2: { openEarly } }, {}),
    }),
    artRole: SHOOTER2_ART_ROLE,
    music: SHOOTER2_MUSIC_ROLES,
    pieces: shooter2GroundRoles('Level1') as readonly string[],
    boss: 'shooter2Boss1',
    /** What level 1 does without. */
    later: /ground-level1-[3-9]|ground-level[23]|ground-boss|loop|wreck|roll|cover|card|portrait/,
    delay: 'shooter2-ground-level1-3=5000;shooter2-ground-level2=6000;shooter2-card=6000',
    env: 'SPARKADE_SHOOTER2',
  },
  hshooter2: {
    type: 'hshooter2' as const,
    promptText: 'A lighthouse keeper dives a brass submarine through caves of iron eels.',
    config: (openEarly: boolean): SparkadeConfig => ({
      ...defaultConfig(),
      hshooter2: resolvedHShooter2Settings({ hshooter2: { openEarly } }, {}),
    }),
    artRole: HSHOOTER2_ART_ROLE,
    music: HSHOOTER2_MUSIC_ROLES,
    pieces: hshooter2WallRoles('Level1') as readonly string[],
    boss: 'hshooter2Boss1',
    later: /walls-level1-[3-9]|walls-level[23]|far-level[23]|far-boss|wreck|cover|card|portrait/,
    delay: 'hshooter2-walls-level1-3=5000;hshooter2-walls-level2=6000;hshooter2-card=6000',
    env: 'SPARKADE_HSHOOTER2',
  },
};
const roleOf = (task: ProviderTask): string =>
  task.kind === 'text' ? task.stage : task.request.role;

export const opensEarly = (kind: (typeof KINDS)[keyof typeof KINDS]) =>
  describe(`a ${kind.type} job that opens early (mock)`, () => {
    const { type, promptText, config, artRole, music, later } = kind;
    const inputs = { promptText, sourceKind: 'typed' as const, requestedArchetype: type };
    const holdLater = (task: ProviderTask) =>
      (task.kind !== 'music' && task.kind !== 'text' && later.test(roleOf(task))) ||
      (task.kind === 'music' && roleOf(task) !== 'level1');
    const run = async (openEarly: boolean, watch: CloudWatch = {}, refused?: RegExp) =>
      runCloudPasses(
        config(openEarly),
        { ...inputs, photo: await photo(), idempotencyKey: `${type}-early-${openEarly}` },
        {
          dir: tempDir(),
          watch,
          ...(refused
            ? {
                answer: async (task: ProviderTask, gameId: string) => {
                  if (refused.test(roleOf(task))) throw new Error('refused');
                  return executeProviderTask(task, config(openEarly), gameId);
                },
              }
            : {}),
        },
      );
    /** The stored game as a pass left it. */
    const stored = ({ files, state }: Pick<PassOutput, 'files' | 'state'>) => {
      const read = <T>(name: string): T | null => {
        const raw = files[`games/${state.job!.gameId}/${name}`];
        return raw ? (JSON.parse(Buffer.from(raw, 'base64').toString()) as T) : null;
      };
      return {
        roles: (read<{ assets: { role: string }[] }>('assets/manifest.json')?.assets ?? []).map(
          ({ role }) => role,
        ),
        art: read<About>(`assets/${GENERATED_GAME_ASSET_FILES[artRole]}`),
        meta: read<GameMetaFile>('meta.json'),
      };
    };

    it('offers the game once level 1 can be flown, then with more of it, then finished', async () => {
      const seen: (ReturnType<typeof stored> & { early: PassOutput['state']['early'] })[] = [];
      const { checkpoint, tasks } = await run(true, {
        hold: holdLater,
        onPass: (output) =>
          seen.push({ ...stored(output), early: structuredClone(output.state.early) }),
      });
      const first = seen.findIndex(({ early }) => early);
      expect(first).toBeGreaterThan(0);
      expect(first).toBeLessThan(seen.length - 3);

      const { roles, art, early, meta } = seen[first]!;
      for (const role of [artRole, music.level1, `${type}Cast`, kind.boss, kind.pieces[0]!])
        expect(roles, role).toContain(role);
      expect(roles).not.toContain('keyArt');
      expect(roles).not.toContain(music.level2);
      // Part of its scenery, at the length it will have; a boss that is whole.
      const place = placesOf(art!).Level1!;
      const along = type === 'shooter2' ? place.height : place.width;
      expect(place.painted).toBeGreaterThan(along * 0.3);
      expect(place.painted).toBeLessThan(along);
      expect(art!.boss.stages).toBe(1);
      expect(art!.coming).toEqual(expect.arrayContaining(['Level2', 'Level3']));
      expect(placesOf(art!).Level2).toBeUndefined();
      expect(early!.pending).toEqual(expect.arrayContaining([music.level2, 'storyVictory']));
      expect(meta!.earlyOpen).toBeDefined();
      expect(meta!.earlyOpen!.finishedAfterMs).toBeUndefined();

      // What was there is never taken back, and it is always whole: as many
      // pieces as the list says.
      const offers = seen.slice(first, -1);
      offers.forEach((offer, n) => {
        const before = offers[n - 1];
        for (const role of before?.roles ?? []) expect(offer.roles).toContain(role);
        expect(kind.pieces.filter((role) => offer.roles.includes(role))).toHaveLength(
          placesOf(offer.art!).Level1!.pieces,
        );
        expect((offer.art!.coming ?? []).length).toBeLessThanOrEqual(
          (before?.art!.coming ?? ['', '', '', '']).length,
        );
        const longer = placesOf(offer.art!).Level1!.painted ?? Infinity;
        expect(longer).toBeGreaterThanOrEqual(
          before ? (placesOf(before.art!).Level1!.painted ?? Infinity) : 0,
        );
      });

      // The building screen is told once.
      const { events } = checkpoint.state;
      expect(events.filter(({ message }) => /^Level 1 is ready/.test(message))).toHaveLength(1);
      expect(events.filter(({ kind: of }) => of === 'complete')).toHaveLength(1);
      expect(new Set(tasks.map(({ id }) => id)).size).toBe(tasks.length);

      const last = stored(checkpoint);
      expect(checkpoint.state.job?.status).toBe('done');
      expect(last.art!.coming).toBeUndefined();
      expect(last.art!.boss.stages).toBe(3);
      for (const name of ['Level1', 'Level2', 'Level3', 'Boss']) {
        expect(placesOf(last.art!)[name], name).toBeDefined();
        expect(placesOf(last.art!)[name]!.painted, name).toBeUndefined();
      }
      expect(last.meta!.earlyOpen!.finishedAfterMs).toBeGreaterThanOrEqual(
        last.meta!.earlyOpen!.playableAfterMs,
      );
    }, 150_000);

    it('is the same game, made with the same steps, as one that does not, which is never offered', async () => {
      const made = async (openEarly: boolean) => {
        let offered = false;
        const { checkpoint, tasks } = await run(openEarly, {
          onPass: (output) => (offered ||= !!output.state.early),
        });
        const { roles, art, meta } = stored(checkpoint);
        return {
          offered: offered || !!meta!.earlyOpen,
          game: {
            roles: [...roles].sort(),
            places: Object.keys(placesOf(art!)).sort(),
            stages: art!.boss.stages,
            asked: tasks.map((task) => `${task.kind}:${roleOf(task)}`).sort(),
          },
        };
      };
      const [early, whole] = await Promise.all([made(true), made(false)]);
      expect(whole.offered).toBe(false);
      expect(early.offered).toBe(true);
      expect(early.game).toEqual(whole.game);
    }, 150_000);

    it('keeps level 1 to play when what comes later stops the attempt', async () => {
      let last: PassOutput | null = null;
      // The painter's cards, together and alone, and the older picture in their place.
      await expect(
        run(
          true,
          { hold: holdLater, onPass: (output) => (last = output) },
          /-cards|card-victory|storyVictory/,
        ),
      ).rejects.toThrow(/job failed/);
      const { art, roles } = stored(last!);
      expect(roles).toContain(artRole);
      expect(placesOf(art!).Level1).toBeDefined();
      expect(last!.state.early).toBeDefined();
    }, 150_000);

    it('is playable as a local job while the rest is painted, then gets it', async () => {
      vi.stubEnv('SPARKADE_PROVIDER', 'mock');
      vi.stubEnv('SPARKADE_MOCK_FAST', '1');
      vi.stubEnv(`${kind.env}_GENERATION`, '1');
      vi.stubEnv(`${kind.env}_OPEN_EARLY`, '1');
      vi.stubEnv('SPARKADE_MOCK_IMAGE_DELAY', kind.delay);
      const root = tempDir();
      const db = new Db(root);
      cleanup.push(() => db.close());
      const files = new GameFiles(root);
      const runner = new GenerationRunner(db, files, new ConfigStore(root), new SseHub());
      const { jobId, gameId } = runner.createJob({
        ...inputs,
        photo: await photo(),
        idempotencyKey: `${type}-early-local`,
      });
      const until = (check: () => void) => vi.waitFor(check, { timeout: 60_000, interval: 25 });
      const dir = join(files.gameDir(gameId), 'assets');
      const roles = () => readGameAssetManifest(dir)!.assets.map(({ role }) => role as string);
      const art = () =>
        JSON.parse(readFileSync(join(dir, GENERATED_GAME_ASSET_FILES[artRole]), 'utf8')) as About;

      await until(() => expect(db.getGame(gameId)?.status).toBe('ready'));
      expect(db.getJob(jobId)?.status).toBe('running');
      expect(roles()).toEqual(expect.arrayContaining([artRole, music.level1]));
      expect(placesOf(art()).Level1!.painted).toBeGreaterThan(0);
      expect(art().coming).toContain('Level2');
      expect(runner.lateArt(gameId)?.pending).toContain('storyVictory');

      await until(() => expect(db.getJob(jobId)?.status).toBe('done'));
      expect(runner.lateArt(gameId)).toBeNull();
      expect(art().coming).toBeUndefined();
      expect(placesOf(art()).Level1!.painted).toBeUndefined();
      expect(roles()).toEqual(expect.arrayContaining(['keyArt', ...Object.values(music)]));
      expect(files.readMeta(gameId)?.earlyOpen?.finishedAfterMs).toBeGreaterThan(0);
    }, 90_000);
  });

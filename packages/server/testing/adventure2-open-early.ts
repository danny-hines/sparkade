// adventure2 "open early" (adventure2.openEarly): the game can be played as soon
// as area 1 can be walked through; its foes, the later areas, their songs, the
// cover and the story cards come while it is. As a cloud host's passes and as a
// local job. Mock provider throughout: no network, nothing paid. Each idea has a
// test file of its own, and so have the first versions of pictures, so that they
// run at the same time.
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ADVENTURE2_ART_ROLE,
  ADVENTURE2_FIGURE_ROLES,
  ADVENTURE2_MUSIC_ROLES,
  GENERATED_GAME_ASSET_FILES,
  adventure2GroundRole,
  type Adventure2ArtManifest,
  type Adventure2Idea,
  type Adventure2World,
  type GameMetaFile,
  type GeneratedGameAssetRole,
} from '@sparkade/shared';
import { readGameAssetManifest } from '../src/assets/manifest';
import { boardOf } from '../src/assets/adventure2-boards';
import { GROUND_SIZE } from '../src/assets/adventure2-grounds';
import { adventure2PictureRoles } from '../src/pipeline/adventure2-job';
import { resolvedAdventure2Settings } from '../src/pipeline/adventure2-settings';
import { plainColours } from '../src/pipeline/adventure2-world';
import type { ProviderResult, ProviderTask } from '../src/pipeline/durable-pass';
import { executeProviderTask } from '../src/pipeline/durable-provider';
import { GenerationRunner } from '../src/pipeline/runner';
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
  const dir = mkdtempSync(join(tmpdir(), 'sparkade-a2-early-'));
  cleanup.push(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
};
const photo = () =>
  sharp({ create: { width: 200, height: 240, channels: 3, background: '#7b4d34' } })
    .jpeg()
    .toBuffer();
const inputs = {
  promptText: 'A baker looks for a stolen oven.',
  sourceKind: 'typed' as const,
  requestedArchetype: 'adventure2' as const,
};
const config = (idea: Adventure2Idea, openEarly: boolean) => ({
  ...defaultConfig(),
  adventure2: resolvedAdventure2Settings({ adventure2: { idea, openEarly } }, {}),
});
const roleOf = (task: ProviderTask): string =>
  task.kind === 'text' ? task.stage : task.request.role;
/** What area 1 does without. */
const LATER = /ground[23]-here$|guardian-sheet|hero-hook-down|foe1-sheet|cover|card-victory/;
const holdLater = (task: ProviderTask) =>
  task.kind === 'music'
    ? roleOf(task) !== 'level1'
    : task.kind !== 'text' && LATER.test(roleOf(task));

type Answer = (task: ProviderTask, plain: () => Promise<ProviderResult>) => Promise<ProviderResult>;
/** Two jobs are dealt two stories, and a dungeon follows from its story: these
 * are written the same one, so that what they paint can be held side by side. */
const oneStory = (paint: Answer = (_, plain) => plain()): Answer => {
  const written = new Map<string, Promise<ProviderResult>>();
  return (task, plain) => {
    if (task.kind !== 'text') return paint(task, plain);
    if (!written.has(task.stage)) written.set(task.stage, plain());
    return written.get(task.stage)!;
  };
};
const run = async (
  idea: Adventure2Idea,
  openEarly: boolean,
  watch: CloudWatch = {},
  answer?: Answer,
) =>
  runCloudPasses(
    config(idea, openEarly),
    { ...inputs, photo: await photo(), idempotencyKey: `adventure2-early-${idea}-${openEarly}` },
    {
      dir: tempDir(),
      watch,
      ...(answer
        ? {
            answer: (task: ProviderTask, gameId: string) =>
              answer(task, () => executeProviderTask(task, config(idea, openEarly), gameId)),
          }
        : {}),
    },
  );
/** The stored game as a pass left it. */
const stored = ({ files, state }: Pick<PassOutput, 'files' | 'state'>) => {
  const raw = (name: string): string | undefined => files[`games/${state.job!.gameId}/${name}`];
  const read = <T>(name: string): T | null =>
    raw(name) ? (JSON.parse(Buffer.from(raw(name)!, 'base64').toString()) as T) : null;
  return {
    roles: (read<{ assets: { role: string }[] }>('assets/manifest.json')?.assets ?? []).map(
      ({ role }) => role,
    ),
    art: read<Adventure2ArtManifest>(`assets/${GENERATED_GAME_ASSET_FILES[ADVENTURE2_ART_ROLE]}`),
    meta: read<GameMetaFile>('meta.json'),
    picture: (role: GeneratedGameAssetRole) => raw(`assets/${GENERATED_GAME_ASSET_FILES[role]}`),
  };
};

export const opensEarly = (idea: Adventure2Idea) =>
  describe(`an adventure of the idea ${idea} that opens early (mock)`, () => {
    const sides = idea === 'worlds' ? ([0, 1] as const) : ([0] as const);
    const groundsOf = (area: number) => sides.map((side) => adventure2GroundRole(area, side));
    const all = sides.map(() => true);
    const none = sides.map(() => false);

    it('offers the game once area 1 can be played, then with more of it, then finished', async () => {
      const seen: (ReturnType<typeof stored> & { early: PassOutput['state']['early'] })[] = [];
      const { checkpoint, tasks } = await run(idea, true, {
        hold: holdLater,
        onPass: (output) =>
          seen.push({ ...stored(output), early: structuredClone(output.state.early) }),
      });
      const first = seen.findIndex(({ early }) => early);
      expect(first).toBeGreaterThan(0);
      expect(first).toBeLessThan(seen.length - 3);

      const { roles, art, early, meta } = seen[first]!;
      for (const role of [
        ADVENTURE2_ART_ROLE,
        ADVENTURE2_MUSIC_ROLES.level1,
        'adventure2HeroWalk',
        'adventure2HeroAct',
        'adventure2Props',
        ...groundsOf(0),
      ])
        expect(roles, role).toContain(role);
      for (const role of ['keyArt', ADVENTURE2_MUSIC_ROLES.level2, ...groundsOf(1)])
        expect(roles, role).not.toContain(role);
      expect(art!.grounds).toEqual([all, none, none]);
      expect(art!.coming).toEqual([1, 2]);
      expect(art!.figures.heroWalk).toBeDefined();
      expect(art!.figures.guardian).toBeUndefined();
      expect(early!.pending).toEqual(
        expect.arrayContaining([
          ADVENTURE2_MUSIC_ROLES.level2,
          'storyVictory',
          'adventure2Guardian',
          'adventure2Foe1',
          ...groundsOf(1),
        ]),
      );
      expect(meta!.earlyOpen).toBeDefined();
      expect(meta!.earlyOpen!.finishedAfterMs).toBeUndefined();

      // What was there is never taken back, and what the list names is stored.
      const offers = seen.slice(first, -1);
      offers.forEach((offer, n) => {
        const before = offers[n - 1];
        for (const role of before?.roles ?? []) expect(offer.roles).toContain(role);
        const { figures, grounds, coming } = offer.art!;
        for (const name of Object.keys(figures) as (keyof typeof ADVENTURE2_FIGURE_ROLES)[])
          expect(offer.roles, name).toContain(ADVENTURE2_FIGURE_ROLES[name]);
        grounds.forEach((painted, area) =>
          painted.forEach((is, side) => {
            const role = adventure2GroundRole(area, side as Adventure2World);
            if (is) expect(offer.roles).toContain(role);
          }),
        );
        for (const area of coming ?? [])
          if (before) expect(before.art!.coming, `area ${area + 1}`).toContain(area);
        // Whoever is let into an area finds its ground there, and its foes.
        for (const area of [1, 2])
          if (!coming?.includes(area)) {
            expect(grounds[area]).toEqual(all);
            expect(figures.foe1).toBeDefined();
            if (area === 2) expect(figures.guardian).toBeDefined();
          }
      });

      // The building screen is told once.
      const { events } = checkpoint.state;
      expect(events.filter(({ message }) => /^Level 1 is ready/.test(message))).toHaveLength(1);
      expect(events.filter(({ kind }) => kind === 'complete')).toHaveLength(1);
      expect(new Set(tasks.map(({ id }) => id)).size).toBe(tasks.length);

      const last = stored(checkpoint);
      expect(checkpoint.state.job?.status).toBe('done');
      expect(last.art!.coming).toBeUndefined();
      expect(last.art!.grounds).toEqual([all, all, all]);
      expect(last.roles).toEqual(expect.arrayContaining(adventure2PictureRoles(idea)));
      expect(last.meta!.earlyOpen!.finishedAfterMs).toBeGreaterThanOrEqual(
        last.meta!.earlyOpen!.playableAfterMs,
      );
    }, 150_000);

    it('keeps area 1 to play when what comes later stops the attempt', async () => {
      let last: PassOutput | null = null;
      // Both the painter's card and the older picture in its place.
      await expect(
        run(
          idea,
          true,
          { hold: holdLater, onPass: (output) => (last = output) },
          async (task, plain) => {
            if (/card-victory|storyVictory/.test(roleOf(task))) throw new Error('refused');
            return plain();
          },
        ),
      ).rejects.toThrow(/job failed/);
      const { art, roles } = stored(last!);
      expect(roles).toContain(ADVENTURE2_ART_ROLE);
      expect(art!.grounds[0]).toEqual(all);
      expect(last!.state.early).toBeDefined();
    }, 150_000);

    it('is playable as a local job while the rest is painted, then gets it', async () => {
      vi.stubEnv('SPARKADE_PROVIDER', 'mock');
      vi.stubEnv('SPARKADE_MOCK_FAST', '1');
      vi.stubEnv('SPARKADE_ADVENTURE2_GENERATION', '1');
      vi.stubEnv('SPARKADE_ADVENTURE2_OPEN_EARLY', '1');
      vi.stubEnv('SPARKADE_ADVENTURE2_IDEA', idea);
      vi.stubEnv('SPARKADE_MOCK_IMAGE_DELAY', 'adventure2-guardian=9000');
      const root = tempDir();
      const db = new Db(root);
      cleanup.push(() => db.close());
      const files = new GameFiles(root);
      const runner = new GenerationRunner(db, files, new ConfigStore(root), new SseHub());
      const { jobId, gameId } = runner.createJob({
        ...inputs,
        photo: await photo(),
        idempotencyKey: `adventure2-early-local-${idea}`,
      });
      const until = (check: () => void) => vi.waitFor(check, { timeout: 80_000, interval: 25 });
      const dir = join(files.gameDir(gameId), 'assets');
      const roles = () => readGameAssetManifest(dir)!.assets.map(({ role }) => role as string);
      const art = () =>
        JSON.parse(
          readFileSync(join(dir, GENERATED_GAME_ASSET_FILES[ADVENTURE2_ART_ROLE]), 'utf8'),
        ) as Adventure2ArtManifest;

      await until(() => expect(db.getGame(gameId)?.status).toBe('ready'));
      expect(db.getJob(jobId)?.status).toBe('running');
      expect(roles()).toEqual(
        expect.arrayContaining([
          ADVENTURE2_ART_ROLE,
          ADVENTURE2_MUSIC_ROLES.level1,
          'adventure2HeroWalk',
        ]),
      );
      expect(art().grounds[0]).toEqual(all);
      expect(art().coming).toContain(2);
      expect(runner.lateArt(gameId)?.pending).toContain('adventure2Guardian');

      await until(() => expect(db.getJob(jobId)?.status).toBe('done'));
      expect(runner.lateArt(gameId)).toBeNull();
      expect(art().coming).toBeUndefined();
      expect(art().grounds).toEqual([all, all, all]);
      expect(roles()).toEqual(
        expect.arrayContaining(['keyArt', ...Object.values(ADVENTURE2_MUSIC_ROLES)]),
      );
      expect(files.readMeta(gameId)?.earlyOpen?.finishedAfterMs).toBeGreaterThan(0);
    }, 180_000);
  });

const picture = (result: ProviderResult, change: (image: Buffer) => Promise<Buffer>) =>
  result.kind === 'image-edit'
    ? change(Buffer.from(result.image, 'base64')).then((image) => ({
        ...result,
        image: image.toString('base64'),
      }))
    : result;
/** A board with nobody in its third frame. */
const lacking = async (image: Buffer) => {
  const { columns, cell } = boardOf('hero-act-down');
  const [width, height] = cell;
  return sharp(image)
    .composite([
      {
        input: { create: { width, height, channels: 3, background: '#00ff00' } },
        left: (2 % columns) * width,
        top: Math.floor(2 / columns) * height,
      },
    ])
    .png()
    .toBuffer();
};
/** A ground with a wall across the middle of its first room. */
const walledUp = async (image: Buffer, side: Adventure2World) => {
  const [width, height] = [0.35, 0.7 / 3].map((part, n) =>
    Math.round(part * (n ? GROUND_SIZE.height : GROUND_SIZE.width)),
  ) as [number, number];
  const background = plainColours(0, side ? 'there' : 'here').wall;
  return sharp(image)
    .composite([
      {
        input: { create: { width, height, channels: 3, background } },
        left: Math.round(GROUND_SIZE.width / 4 - width / 2),
        top: Math.round(GROUND_SIZE.height / 6 - height / 2),
      },
    ])
    .png()
    .toBuffer();
};

export const showsFirstVersions = (idea: Adventure2Idea) =>
  it(`opens an adventure of the idea ${idea} on first versions of what is painted again, and ends as the same game made with the same steps as one that does not open early`, async () => {
    const side: Adventure2World = idea === 'worlds' ? 1 : 0;
    const ground = `adventure2-ground1-${side ? 'there' : 'here'}`;
    const again = ['adventure2-hero-act-down-try2', `${ground}-try3`];
    const answer = oneStory(async (task, plain) => {
      const role = roleOf(task);
      if (role === 'adventure2-hero-act-down') return picture(await plain(), lacking);
      if (role === ground || role === `${ground}-try2`)
        return picture(await plain(), (image) => walledUp(image, side));
      return plain();
    });
    const made = async (openEarly: boolean) => {
      const offers: (ReturnType<typeof stored> & { waiting: string[] })[] = [];
      /** For each pass, the answers it was to do without. */
      const without: { roles: string[]; open: boolean; turns: boolean }[] = [];
      const hold = (task: ProviderTask) => again.includes(roleOf(task));
      const onPass = (output: PassOutput) => {
        const { pending, held, state } = output;
        without.push({
          roles: pending.filter(({ id }) => held.includes(id)).map(roleOf),
          open: !!state.early,
          turns: !!state.waiting,
        });
        if (output.state.early)
          offers.push({ ...stored(output), waiting: output.pending.map(roleOf) });
      };
      const { checkpoint, tasks } = await run(idea, openEarly, { hold, onPass }, answer);
      const { roles, art, meta, picture: of } = stored(checkpoint);
      return {
        offers,
        without,
        offered: !!meta!.earlyOpen,
        pictures: adventure2PictureRoles(idea).map(of),
        game: {
          roles: [...roles].sort(),
          art,
          asked: tasks.map((task) => `${task.kind}:${roleOf(task)}`).sort(),
        },
      };
    };
    const [early, whole] = await Promise.all([made(true), made(false)]);

    const [first] = early.offers;
    // Both are still to be painted again when the game is there to play.
    expect(first!.waiting).toEqual(expect.arrayContaining(again));
    for (const role of ['adventure2HeroAct', adventure2GroundRole(0, side)] as const) {
      expect(first!.roles).toContain(role);
      const better = early.pictures[adventure2PictureRoles(idea).indexOf(role)];
      expect(first!.picture(role) === better, role).toBe(false);
    }

    // Until then, what it opens with never had to wait for anything else.
    const waited = early.without.flatMap(({ roles }) => roles);
    expect(waited).toEqual(
      expect.arrayContaining(['adventure2-ground2-here', 'adventure2-guardian-sheet']),
    );
    expect(
      waited.filter((role) => /^level1$|ground1|props|hero-(sheet|run|act)/.test(role)),
    ).toEqual([]);
    const opening = early.without.findIndex(({ open }) => open);
    expect(early.without.slice(opening).some(({ turns }) => turns)).toBe(false);
    expect(early.without.slice(opening + 1).flatMap(({ roles }) => roles)).toEqual([]);
    expect(whole.without.some(({ roles, turns }) => roles.length || turns)).toBe(false);

    expect(early.offered).toBe(true);
    expect(whole.offered).toBe(false);
    expect(whole.offers).toHaveLength(0);
    expect(early.game).toEqual(whole.game);
    expect(early.pictures.every(Boolean)).toBe(true);
    expect(early.pictures.every((one, n) => one === whole.pictures[n])).toBe(true);
  }, 150_000);

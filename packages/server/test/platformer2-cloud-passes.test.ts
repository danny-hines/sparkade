// platformer2 in cloud generation: the job runs as resumable passes
// (pipeline/durable-pass.ts), each on a fresh filesystem, with every paid call
// a step its host runs and saves. The hero's image edits by
// platformer2.heroImageModel and the recorded music clips are steps of their
// own kinds. Mock provider throughout: no network, nothing paid.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  PAINTED_PLATFORM_PART,
  PLATFORMER2_HERO_ROLES,
  PLATFORMER2_MUSIC_ROLES,
  PLATFORMER2_TERRAIN_ROLES,
} from '@sparkade/shared';
import type { GameMetaFile, SparkadeConfig } from '@sparkade/shared';
import type { ProviderTask } from '../src/pipeline/durable-pass';
import { executeProviderTask } from '../src/pipeline/durable-provider';
import { OWN_PORTRAIT_VERSION, sadPrompt } from '../src/pipeline/own-portraits';
import { mockHeroCalls } from '../src/pipeline/platformer2-hero';
import { resolvedPlatformer2Settings } from '../src/pipeline/platformer2-settings';
import { platformer2Turn } from '../src/pipeline/platformer2-turns';
import { generateFalMusic } from '../src/providers/fal-music';
import {
  GOOGLE_IMAGE_URL,
  META_IMAGE_EDIT_URL,
  editImageWith,
  parseImageEditModel,
} from '../src/providers/image-edit';
import {
  CHARACTER_SHEET_LABEL,
  sheetRepaintReferenceWords,
} from '../src/assets/character-pipelines/index';
import { PAINTED_STYLE } from '../src/assets/character-pipelines/prompts';
import {
  withProviderRequestPolicy,
  type ProviderRequestPolicy,
} from '../src/providers/request-policy';
import { defaultConfig } from '../src/storage/config';
import {
  runCloudPasses,
  type CloudAnswer,
  type CloudWatch,
  type PassOutput,
} from '../testing/cloud-passes';
import { COURIER, writeSyntheticLibrary } from './helpers/synthetic-body-library';

const cleanup: Array<() => void> = [];
afterEach(() => {
  while (cleanup.length) cleanup.pop()!();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});
const tempDir = (prefix: string) => {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  cleanup.push(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
};

/** The config a host stores in a platformer2 job: its settings resolved once. */
async function hostConfig(settings: SparkadeConfig['platformer2'] = {}): Promise<SparkadeConfig> {
  // The default hero method redraws a plain mannequin body from the library.
  const library = await writeSyntheticLibrary(tempDir('sparkade-p2-cloud-lib-'), [
    COURIER,
    { id: 'mannequin-01', name: 'Mannequin', keywords: ['mannequin'], outfit: '' },
  ]);
  const base = defaultConfig();
  return {
    ...base,
    platformer2: resolvedPlatformer2Settings(
      { platformer2: { bodyLibrary: library, ...settings } },
      {},
    ),
  };
}

/** A platformer2 job with a photo, run to its end as cloud passes. */
async function runAsCloudPasses(
  config: SparkadeConfig,
  answer?: CloudAnswer,
  withPhoto = true,
  watch: CloudWatch = {},
) {
  const photo = await sharp({
    create: { width: 200, height: 240, channels: 3, background: '#7b4d34' },
  })
    .jpeg()
    .toBuffer();
  return runCloudPasses(
    config,
    {
      promptText: 'A gardener bounces through an overgrown greenhouse, stomping giant weeds.',
      sourceKind: 'typed',
      requestedArchetype: 'platformer2',
      creationBrief: { version: 1, archetype: 'platformer' },
      ...(withPhoto ? { photo } : {}),
      idempotencyKey: 'platformer2-cloud-test',
    },
    { dir: tempDir('sparkade-p2-cloud-'), answer, watch },
  );
}

const roleOf = (task: ProviderTask): string =>
  task.kind === 'text' ? task.stage : task.request.role;

describe('a platformer2 job as cloud passes (mock)', () => {
  it('finishes with the hero drawn by the hero image model and both recorded tracks, every step asked once', async () => {
    const config = await hostConfig({ textModel: 'muse-ember-1.1' });
    const run = await runAsCloudPasses(config);
    expect(run.checkpoint.state.job?.status).toBe('done');

    // The stored game is a platformer2 game with its hero and both tracks.
    expect(run.read<{ archetype: string }>('game.json').archetype).toBe('platformer2');
    const manifest = run.read<{ assets: { role: string; promptVersion?: string }[] }>(
      'assets/manifest.json',
    );
    const roles = manifest.assets.map((asset) => asset.role);
    for (const role of [...PLATFORMER2_HERO_ROLES, ...Object.values(PLATFORMER2_MUSIC_ROLES)])
      expect(roles).toContain(role);
    const meta = run.read<{ platformer2Hero?: { outcome: string } }>('meta.json');
    expect(meta.platformer2Hero?.outcome).toBe('generated');

    // The hero's edits were the host's steps, by the chosen model, and no
    // hero picture went to the host's own image model.
    const painted = run.tasks.filter((task) => task.kind === 'image-edit');
    for (const task of painted)
      expect(task.kind === 'image-edit' && task.request.model).toBe('google:gemini-nano-banana-3');
    const edits = painted.filter((task) => roleOf(task) !== 'portrait-defeat');
    expect(edits.length).toBeGreaterThanOrEqual(2);
    for (const task of edits) expect(roleOf(task)).toMatch(/^hero-/);
    // So is the player's portrait after a defeat, once; the other one is cut
    // from the hero's model sheet, and neither is painted from the photo.
    expect(painted).toHaveLength(edits.length + 1);
    for (const role of ['generatedPortrait', 'generatedPortraitDefeat'])
      expect(manifest.assets.find((asset) => asset.role === role)?.promptVersion, role).toBe(
        OWN_PORTRAIT_VERSION,
      );
    expect(run.tasks.filter((task) => roleOf(task).startsWith('portrait'))).toHaveLength(1);
    expect(
      run.tasks.filter((task) => task.kind === 'image' && /^hero-/.test(task.request.role)),
    ).toEqual([]);
    // One clip a track.
    expect(
      run.tasks
        .filter((task) => task.kind === 'music')
        .map(roleOf)
        .sort(),
    ).toEqual(['boss', 'level']);
    // The text model setting names the model of the three stages it covers.
    for (const stage of ['levels', 'entities', 'music'] as const) {
      const asked = run.tasks.filter((task) => task.kind === 'text' && task.stage === stage);
      expect(asked.length).toBeGreaterThan(0);
      for (const task of asked) expect(task.kind === 'text' && task.model).toBe('muse-ember-1.1');
    }
    expect(run.checkpoint.state.pricing['muse-ember-1.1']).toBeDefined();

    // The ledger: one row for every step, none twice, each under the stage
    // name a local job writes.
    const usage = run.checkpoint.state.usage;
    const ids = usage.flatMap((row) => (row.requestId ? [row.requestId] : []));
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.length).toBe(run.tasks.length);
    expect(usage.filter((row) => !row.requestId && !row.failed)).toEqual([]);
    expect(
      usage
        .filter((row) => row.stage.startsWith('music-track:'))
        .map((r) => r.stage)
        .sort(),
    ).toEqual(['music-track:boss', 'music-track:level']);
    expect(
      usage.filter((row) => row.stage.startsWith('image:hero-')).map((row) => row.model),
    ).toEqual(edits.map(() => 'gemini-nano-banana-3'));

    // What a pass carries forward: the finished hero and the sad portrait (so
    // later passes do not rebuild them) with the slow parts of making the hero,
    // and none of the answered calls, which are the host's.
    const carried = Object.keys(run.checkpoint.files);
    expect(carried.filter((path) => path.includes('platformer2-candidates'))).toEqual([]);
    expect(carried.filter((path) => path.includes('/platformer2-hero/'))).toHaveLength(2);
    const work = carried.filter((path) => path.includes('/platformer2-hero-work/'));
    expect(work.length).toBeGreaterThan(0);
    // The bust and the frames' bounds, then a board and its line-up for each
    // board painted.
    expect(work.length).toBeLessThanOrEqual(2 + 2 * edits.length);
    console.log(
      `platformer2 cloud job: ${run.passes + 1} passes, ${run.tasks.length} steps, slowest pass ${Math.round(Math.max(...run.passMs))} ms`,
    );
  }, 240_000);

  it('sends each pose board with the model sheet and the photo to a hero model that takes further pictures', async () => {
    // No style is set: the model's profile asks for a painted hero.
    const config = await hostConfig({ heroImageModel: 'meta:muse-image-2.0' });
    expect(config.platformer2?.heroStyle).toBe('painted');
    const run = await runAsCloudPasses(config);
    expect(run.checkpoint.state.job?.status).toBe('done');
    const painted = run.tasks.flatMap((task) => (task.kind === 'image-edit' ? [task.request] : []));
    const edits = painted.filter(({ role }) => role !== 'portrait-defeat');
    expect(edits.length).toBeGreaterThanOrEqual(3);
    // The portrait after a defeat is a repaint of the cut one, with nothing else.
    const sad = painted.filter(({ role }) => role === 'portrait-defeat');
    expect(sad).toHaveLength(1);
    expect(sad[0]).toMatchObject({ model: 'meta:muse-image-2.0', prompt: sadPrompt('the game') });
    expect(sad[0]!.references).toBeUndefined();
    for (const request of edits) {
      expect(request.model).toBe('meta:muse-image-2.0');
      expect(request.prompt).toContain(PAINTED_STYLE);
      expect(request.prompt).not.toMatch(/pixel-art|SNES/);
    }
    // The model sheet is drawn from the photo alone; every board then goes
    // with that sheet and the photo, named at the end of its prompt.
    const sheet = edits.filter((request) => request.role === CHARACTER_SHEET_LABEL);
    expect(sheet).toHaveLength(1);
    expect(sheet[0]!.references).toBeUndefined();
    const boards = edits.filter((request) => request.role !== CHARACTER_SHEET_LABEL);
    for (const request of boards) {
      expect(request.references).toHaveLength(2);
      expect(request.prompt.endsWith(sheetRepaintReferenceWords(true))).toBe(true);
      const [sheetPicture, photo] = request.references!.map((p) => Buffer.from(p, 'base64'));
      expect((await sharp(sheetPicture!).metadata()).format).toBe('png');
      expect((await sharp(photo!).metadata()).format).toBe('jpeg');
    }
    // The ledger names the model, and the stored hero what it was asked.
    expect(
      run.checkpoint.state.usage
        .filter((row) => row.stage.startsWith('image:hero-'))
        .map((row) => row.model),
    ).toEqual(edits.map(() => 'muse-image-2.0'));
    const manifest = run.read<{ assets: { role: string; promptVersion?: string }[] }>(
      'assets/manifest.json',
    );
    const hero = manifest.assets.filter((asset) =>
      (PLATFORMER2_HERO_ROLES as readonly string[]).includes(asset.role),
    );
    expect(hero.length).toBeGreaterThan(0);
    for (const asset of hero)
      expect(asset.promptVersion).toBe('platformer2-hero-sheet-repaint-v3+painted+references');
  }, 240_000);

  it('draws the hero with the host image model and keeps the composed music when the two new steps fail', async () => {
    const config = await hostConfig();
    const run = await runAsCloudPasses(config, async (task, gameId) =>
      task.kind === 'image-edit' || task.kind === 'music'
        ? { kind: 'error', message: 'refused', status: 401 }
        : executeProviderTask(task, config, gameId),
    );
    expect(run.checkpoint.state.job?.status).toBe('done');
    const roles = run
      .read<{ assets: { role: string }[] }>('assets/manifest.json')
      .assets.map((asset) => asset.role);
    for (const role of PLATFORMER2_HERO_ROLES) expect(roles).toContain(role);
    for (const role of Object.values(PLATFORMER2_MUSIC_ROLES)) expect(roles).not.toContain(role);
    // One refused edit, then the host's own image model for every hero picture.
    expect(run.tasks.filter((task) => task.kind === 'image-edit')).toHaveLength(1);
    expect(
      run.tasks.filter((task) => task.kind === 'image' && /^hero-/.test(task.request.role)).length,
    ).toBeGreaterThanOrEqual(2);
  }, 240_000);

  it('shapes the ground and paints each horizontal level as one host step when levels are painted', async () => {
    const config = await hostConfig({ shapedGround: true, terrain: 'painted' });
    const run = await runAsCloudPasses(config);
    expect(run.checkpoint.state.job?.status).toBe('done');
    const game = run.read<{
      levels: { tiles: string[]; encounters?: { orientation: string; relief?: number[] } }[];
    }>('game.json');
    const horizontal = game.levels.flatMap((level, index) =>
      level.encounters?.orientation === 'horizontal' ? [index] : [],
    );
    expect(horizontal.length).toBeGreaterThan(0);
    for (const index of horizontal) expect(game.levels[index]!.encounters!.relief).toBeDefined();

    // One paint step a horizontal level, by the terrain model, asked once.
    const paints = run.tasks.filter(
      (task) => task.kind === 'image-edit' && /^platformer2-terrain-/.test(task.request.role),
    );
    // ...and one for the boss arena.
    expect(paints.map(roleOf).sort()).toEqual([
      'platformer2-terrain-boss',
      ...horizontal.map((index) => `platformer2-terrain-level-${index + 1}`),
    ]);
    for (const task of paints)
      expect(task.kind === 'image-edit' && task.request).toMatchObject({
        model: 'google:gemini-nano-banana-3',
        width: 2720,
        height: 1530,
        imageSize: '2K',
      });
    // Each painting is stored, the whole level at a whole number of pixels a tile.
    const manifest = run.read<{ assets: { role: string; width: number; height: number }[] }>(
      'assets/manifest.json',
    );
    for (const index of horizontal) {
      const entry = manifest.assets.find(
        (asset) => asset.role === PLATFORMER2_TERRAIN_ROLES[index],
      )!;
      const tiles = game.levels[index]!.tiles;
      // The whole level at a whole number of pixels a tile (three tiles
      // taller when the level's moving platform was painted with it).
      const tile = entry.width / tiles[0]!.length;
      expect(Number.isInteger(tile)).toBe(true);
      expect([tiles.length, tiles.length + PAINTED_PLATFORM_PART.rows]).toContain(
        entry.height / tile,
      );
    }
    // The ledger still has one row for every step, none twice.
    const usage = run.checkpoint.state.usage;
    const ids = usage.flatMap((row) => (row.requestId ? [row.requestId] : []));
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.length).toBe(run.tasks.length);
    expect(
      usage
        .filter((row) => row.stage.startsWith('image:platformer2-terrain-'))
        .map((row) => row.model),
    ).toEqual(paints.map(() => 'gemini-nano-banana-3'));
  }, 240_000);

  it('orders the cover once, however long it takes', async () => {
    // It is asked for beside the text passes; by the time it is in, the game is
    // validated and a pass asks for it at the asset stage instead.
    const run = await runAsCloudPasses(await hostConfig(), undefined, true, {
      hold: (task) => roleOf(task) === 'keyArt',
    });
    expect(run.checkpoint.state.job?.status).toBe('done');
    expect(run.tasks.filter((task) => roleOf(task) === 'keyArt')).toHaveLength(1);
  }, 240_000);

  it('without a photo draws the hero from the key art, still as the host’s steps', async () => {
    const config = await hostConfig();
    const run = await runAsCloudPasses(config, undefined, false);
    expect(run.checkpoint.state.job?.status).toBe('done');
    expect(run.read<{ archetype: string }>('game.json').archetype).toBe('platformer2');
    const meta = run.read<{ platformer2Hero?: { outcome: string; headReference?: string } }>(
      'meta.json',
    );
    expect(meta.platformer2Hero?.outcome).toBe('generated');
    expect(run.tasks.filter((task) => task.kind === 'image-edit').length).toBeGreaterThanOrEqual(2);
    const ids = run.checkpoint.state.usage.flatMap((row) => (row.requestId ? [row.requestId] : []));
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.length).toBe(run.tasks.length);
  }, 240_000);
});

describe('a platformer2 job as cloud passes that opens early (mock)', () => {
  /** What only the later levels and the endings need. */
  const later = (task: ProviderTask) =>
    /boss|Boss|Level[23]|level-[23]|storyVictory|storyDefeat|PortraitDefeat|portrait-defeat/.test(
      roleOf(task),
    ) && task.kind !== 'music';
  const rolesIn = (output: PassOutput, folder: string) => {
    const raw = output.files[`${folder}/assets/manifest.json`];
    return raw
      ? (
          JSON.parse(Buffer.from(raw, 'base64').toString()) as { assets: { role: string }[] }
        ).assets.map((asset) => asset.role)
      : [];
  };

  it('offers the game once level 1 is whole, then with each later piece, then finished', async () => {
    const config = await hostConfig({ openEarly: true, terrain: 'painted' });
    const seen: Array<{ early: PassOutput['state']['early']; roles: string[]; photo: boolean }> =
      [];
    const run = await runAsCloudPasses(config, undefined, true, {
      hold: later,
      onPass: (output) => {
        const folder = `games/${output.state.job!.gameId}`;
        seen.push({
          early: structuredClone(output.state.early),
          roles: rolesIn(output, folder),
          photo: Object.keys(output.files).some((name) => name === `${folder}/photo.jpg`),
        });
        // Until then nothing says so, and there is no game to fetch.
        if (!output.state.early) expect(rolesIn(output, folder)).toEqual([]);
      },
    });
    const first = seen.findIndex((pass) => pass.early);
    expect(first).toBeGreaterThan(0);
    expect(first).toBeLessThan(seen.length - 2);
    const opened = seen[first]!;
    // All of level 1, with the hero and the music it plays to.
    for (const role of [
      ...PLATFORMER2_HERO_ROLES,
      ...Object.values(PLATFORMER2_MUSIC_ROLES),
      'keyArt',
      'storyIntro',
      'generatedPortrait',
      'platformerBackdropLevel1',
      'platformerEnemyWalker',
      'platformerPropCollectible',
      PLATFORMER2_TERRAIN_ROLES[0]!,
    ])
      expect(opened.roles, role).toContain(role);
    expect(opened.roles).not.toContain('platformerBoss');
    expect(opened.early!.pending).toEqual(
      expect.arrayContaining(['platformerBoss', 'platformerBackdropLevel2', 'storyVictory']),
    );
    expect(opened.early!.pending).not.toContain('platformerBackdropLevel1');
    // The player's photo is never in what a kiosk or the public can fetch.
    expect(seen.some((pass) => pass.photo)).toBe(false);

    // Each later piece is offered: a new version, and it is not awaited any more.
    const offers = seen.slice(first, -1);
    offers.forEach((pass, index) => {
      expect(pass.early!.pending.some((role) => pass.roles.includes(role))).toBe(false);
      const before = offers[index - 1];
      if (before && before.roles.length !== pass.roles.length)
        expect(pass.early!.version).not.toBe(before.early!.version);
    });
    expect(new Set(offers.map((pass) => pass.early!.version)).size).toBeGreaterThan(2);

    // The finished game is the one it would have been.
    expect(run.checkpoint.state.job?.status).toBe('done');
    const roles = rolesIn(run.checkpoint as PassOutput, `games/${run.gameId}`);
    expect(roles).toEqual(expect.arrayContaining(['platformerBoss', 'storyVictory']));
    const meta = run.read<GameMetaFile>('meta.json');
    expect(meta.earlyOpen).toMatchObject({ notReadyAtOpen: [] });
    expect(meta.earlyOpen!.finishedAfterMs).toBeGreaterThanOrEqual(meta.earlyOpen!.playableAfterMs);
    expect(run.read<{ archetype: string }>('game.json').archetype).toBe('platformer2');
    const events = run.checkpoint.state.events;
    expect(events.filter((event) => event.kind === 'complete')).toHaveLength(1);
    expect(events.filter((event) => /^Level 1 is ready/.test(event.message))).toHaveLength(1);
    expect(Object.keys(run.checkpoint.files).some((name) => name.startsWith('staging/'))).toBe(
      false,
    );
  }, 240_000);

  it('opens on the first hero and enemies that will do, and ends as it would have', async () => {
    // One of the hero's boards has to be tried again, and of each enemy there is
    // one painting for a long time.
    const again = (task: ProviderTask) => /\/try-[1-9]/.test(roleOf(task));
    const second = (task: ProviderTask) => /^platformer-enemy-.*2$/.test(roleOf(task));
    const make = async (openEarly: boolean) => {
      const config = await hostConfig({ openEarly });
      const offers: { waits: string[]; art: Record<string, string>; pending: string[] }[] = [];
      const run = await runAsCloudPasses(
        config,
        async (task, gameId) => {
          const answer = await executeProviderTask(task, config, gameId);
          if (answer.kind !== 'image-edit' || !/jump\+idle\/try-0/.test(roleOf(task)))
            return answer;
          const { image, width, height } =
            task.kind === 'image-edit' ? task.request : ({} as never);
          const bad = await mockHeroCalls('first-try').edit({
            label: roleOf(task),
            image: Buffer.from(image!, 'base64'),
            prompt: '',
            width,
            height,
            board: 1,
            attempt: 0,
          });
          return { ...answer, image: bad.toString('base64') };
        },
        true,
        {
          hold: (task) => again(task) || second(task) || later(task),
          onPass: ({ state, files, pending }) => {
            if (!state.early) return;
            const raw = files[`games/${state.job!.gameId}/assets/manifest.json`]!;
            const { assets } = JSON.parse(Buffer.from(raw, 'base64').toString()) as {
              assets: { role: string; sha256: string }[];
            };
            offers.push({
              waits: pending.map(roleOf),
              art: Object.fromEntries(assets.map(({ role, sha256 }) => [role, sha256])),
              pending: state.early.pending,
            });
          },
        },
      );
      const { assets } = run.read<{ assets: { role: string; sha256: string }[] }>(
        'assets/manifest.json',
      );
      return {
        offers,
        meta: run.read<GameMetaFile>('meta.json'),
        art: Object.fromEntries(assets.map(({ role, sha256 }) => [role, sha256])),
        asked: run.tasks.map((task) => `${task.kind}:${roleOf(task)}`).sort(),
      };
    };
    const early = await make(true);
    const [first] = early.offers;
    expect(first!.waits).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/jump\+idle\/try-1/),
        'platformer-enemy-walker-W2',
      ]),
    );
    const hero = 'platformer2HeroSheet1x';
    for (const role of [...PLATFORMER2_HERO_ROLES, 'platformerEnemyWalker'])
      expect(first!.art, role).toHaveProperty(role);
    // Nobody waits for what they can play with already.
    expect(first!.pending).not.toContain('platformerEnemyWalker');
    expect(first!.pending).not.toContain(hero);
    // The retry is worn once it is in, and only then: nothing goes back and forth.
    const worn = [...early.offers.map(({ art }) => art[hero]), early.art[hero]];
    expect(new Set(worn).size).toBe(2);
    expect(worn.lastIndexOf(worn[0]!)).toBeLessThan(worn.indexOf(early.art[hero]!));
    expect(early.meta.platformer2Hero?.retries).toMatchObject({ wanted: 1, made: 1 });

    const whole = await make(false);
    expect(whole.offers).toEqual([]);
    expect(early.asked).toEqual(whole.asked);
    // The rest is painted after the cover, which each game's own seed colours.
    expect(Object.keys(early.art).sort()).toEqual(Object.keys(whole.art).sort());
    for (const role of PLATFORMER2_HERO_ROLES) expect(early.art[role], role).toBe(whole.art[role]);
    expect(early.meta.platformerEnemyArt).toEqual(whole.meta.platformerEnemyArt);
  }, 240_000);

  it('paints while the recorded music is still being made, and opens once it is in', async () => {
    const config = await hostConfig({ openEarly: true });
    const passes: { waits: string[]; early: boolean }[] = [];
    await runAsCloudPasses(config, undefined, true, {
      hold: (task) => task.kind === 'music',
      onPass: (output) =>
        passes.push({
          waits: output.pending.map((task) => `${task.kind}:${roleOf(task)}`),
          early: !!output.state.early,
        }),
    });
    const tracksLate = passes.filter(({ waits }) => waits.some((id) => id.startsWith('music:')));
    const asked = new Set(tracksLate.flatMap(({ waits }) => waits));
    expect([...asked]).toEqual(
      expect.arrayContaining([expect.stringMatching(/keyArt/), expect.stringMatching(/Boss|boss/)]),
    );
    // Every picture was made before the tracks, and the game waited for them.
    expect(tracksLate.at(-1)!.waits.every((id) => id.startsWith('music:'))).toBe(true);
    expect(tracksLate.some(({ early }) => early)).toBe(false);
  }, 240_000);

  it('is made with the same steps as one that does not, which is never offered', async () => {
    const steps = async (openEarly: boolean) => {
      let offered = false;
      const run = await runAsCloudPasses(await hostConfig({ openEarly }), undefined, true, {
        hold: later,
        onPass: (output) => (offered ||= !!output.state.early),
      });
      expect(run.read<GameMetaFile>('meta.json').earlyOpen !== undefined).toBe(openEarly);
      return { offered, asked: run.tasks.map((task) => `${task.kind}:${roleOf(task)}`).sort() };
    };
    const [early, whole] = [await steps(true), await steps(false)];
    expect(early.offered).toBe(true);
    expect(whole.offered).toBe(false);
    expect(early.asked).toEqual(whole.asked);
  }, 240_000);

  it('takes in what level 1 needs before anything else', () => {
    for (const role of [
      'keyArt',
      'level',
      'boss',
      'portrait',
      'storyIntro',
      'hero-repaint:character-sheet',
      'hero-repaint:run/try-1',
      'platformer2-terrain-level-1',
      'platformerBackdropLevel1',
      'platformer-enemy-walker-W1',
      'platformer-prop-board',
      'platformer-fixture-board',
    ])
      expect(platformer2Turn(role), role).toBe(0);
    // The boss is painted after the story's picture of it.
    expect(platformer2Turn('storyBoss')).toBe(1);
    for (const role of [
      'platformer2-terrain-level-2',
      'platformer2-terrain-boss',
      'platformerBackdropLevel3',
      'platformer-boss-B1',
      'portrait-defeat',
      'storyVictory',
    ])
      expect(platformer2Turn(role), role).toBe(2);
  });

  it('leaves the opened game in the checkpoint when a later piece fails the attempt', async () => {
    const config = await hostConfig({ openEarly: true });
    let last: PassOutput | null = null;
    await expect(
      runAsCloudPasses(
        config,
        async (task, gameId) => {
          if (roleOf(task) === 'storyVictory')
            return { kind: 'error', message: 'refused', status: 400 };
          return executeProviderTask(task, config, gameId);
        },
        true,
        { hold: later, onPass: (output) => (last = output) },
      ),
    ).rejects.toThrow(/job failed/);
    const failed = last as unknown as PassOutput;
    expect(failed.state.early).toBeDefined();
    const roles = rolesIn(failed, `games/${failed.state.job!.gameId}`);
    expect(roles).toContain('platformerBackdropLevel1');
    // What the host needs for another attempt is still there too.
    expect(Object.keys(failed.files).some((name) => name.startsWith('staging/'))).toBe(true);
  }, 240_000);
});

describe('the two new providers under a host spend policy', () => {
  const png = sharp({ create: { width: 8, height: 8, channels: 3, background: '#336699' } })
    .png()
    .toBuffer();
  const json = (body: unknown) =>
    new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } });
  /** A policy that records what it is asked and how each request ends. */
  const recording = (refuse = false) => {
    const seen: { url: string; body: unknown; ended: string[]; answer?: unknown }[] = [];
    const policy: ProviderRequestPolicy = async (url, body) => {
      const entry = { url, body: JSON.parse(String(body)) as unknown, ended: [] as string[] };
      seen.push(entry);
      if (refuse) throw new Error('over the limit');
      return Object.assign(
        async (answer: unknown) => {
          Object.assign(entry, { answer });
          entry.ended.push('settled');
        },
        {
          cancel: async () => void entry.ended.push('cancelled'),
          finish: async () => void entry.ended.push('finished'),
        },
      );
    };
    return { seen, policy };
  };

  it('asks the policy before a hero image edit is sent, and tells it the answer', async () => {
    const picture = (await png).toString('base64');
    const fetchImpl = vi.fn(async () =>
      json({
        steps: [{ type: 'model_output', content: [{ type: 'image', data: picture }] }],
        usage: { total_input_tokens: 10, output_tokens_by_modality: [] },
      }),
    ) as unknown as typeof fetch;
    const model = parseImageEditModel('google:gemini-nano-banana-3');
    const request = { prompt: 'p', image: await png, width: 8, height: 8 };
    const env = { GEMINI_API_KEY: 'test-key' };
    const { seen, policy } = recording();
    await withProviderRequestPolicy(policy, () =>
      editImageWith(model, request, { fetchImpl, env }),
    );
    expect(seen).toHaveLength(1);
    expect(seen[0]!.url).toBe(GOOGLE_IMAGE_URL);
    expect((seen[0]!.body as { model: string }).model).toBe('gemini-nano-banana-3');
    expect(seen[0]!.ended).toEqual(['settled', 'finished']);
    expect(seen[0]!.answer).toHaveProperty('usage');

    // A refusal: nothing is sent.
    const refused = recording(true);
    const never = vi.fn() as unknown as typeof fetch;
    await expect(
      withProviderRequestPolicy(refused.policy, () =>
        editImageWith(model, request, { fetchImpl: never, env }),
      ),
    ).rejects.toThrow('over the limit');
    expect(never).not.toHaveBeenCalled();
  });

  it('asks the policy before a hero image edit by a Meta model is sent', async () => {
    const picture = (await png).toString('base64');
    const seen: { url: string; model: unknown; images: number; ended: string[] }[] = [];
    const policy: ProviderRequestPolicy = async (url, body) => {
      const form = body as FormData;
      const entry = {
        url,
        model: form.get('model'),
        images: form.getAll('image').length,
        ended: [] as string[],
      };
      seen.push(entry);
      return Object.assign(async () => void entry.ended.push('settled'), {
        cancel: async () => void entry.ended.push('cancelled'),
        finish: async () => void entry.ended.push('finished'),
      });
    };
    const board = await png;
    vi.stubGlobal('fetch', async () => json({ data: [{ b64_json: picture }] }));
    try {
      await withProviderRequestPolicy(policy, () =>
        editImageWith(
          parseImageEditModel('meta:muse-image-2.0'),
          { prompt: 'p', image: board, width: 8, height: 8, references: [board] },
          { env: { META_API_KEY: 'test-key' } },
        ),
      );
    } finally {
      vi.unstubAllGlobals();
    }
    expect(seen).toEqual([
      {
        url: META_IMAGE_EDIT_URL,
        model: 'muse-image-2.0',
        images: 2,
        ended: ['settled', 'finished'],
      },
    ]);
  });

  it('asks the policy before a music clip is sent, and not for the file it then fetches', async () => {
    const fetchImpl = vi.fn(async (url: string | URL | Request) =>
      String(url).startsWith('https://fal.run/')
        ? json({ audio: { url: 'https://files.example/clip.wav' } })
        : new Response(new Uint8Array([1, 2, 3])),
    ) as unknown as typeof fetch;
    const env = { FAL_KEY: 'test-key' };
    const { seen, policy } = recording();
    const clip = await withProviderRequestPolicy(policy, () =>
      generateFalMusic({ prompt: 'a tune', seconds: 40, fetchImpl, env }),
    );
    expect([...clip]).toEqual([1, 2, 3]);
    expect(seen.map((entry) => entry.url)).toEqual([
      'https://fal.run/fal-ai/stable-audio-3/medium/text-to-audio',
    ]);
    expect(seen[0]!.ended).toEqual(['settled', 'finished']);

    const refused = recording(true);
    const never = vi.fn() as unknown as typeof fetch;
    await expect(
      withProviderRequestPolicy(refused.policy, () =>
        generateFalMusic({ prompt: 'a tune', seconds: 40, fetchImpl: never, env }),
      ),
    ).rejects.toThrow('over the limit');
    expect(never).not.toHaveBeenCalled();
  });
});

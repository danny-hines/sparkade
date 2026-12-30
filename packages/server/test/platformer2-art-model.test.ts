// The image model that makes a painted platformer2 game's cover, story cards,
// backdrops, enemies, boss and items (platformer2.artImageModel), and the
// wording and sizes that come with it. Mock provider throughout: no network,
// nothing paid.
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { GameSpec, SparkadeConfig } from '@sparkade/shared';
import {
  buildKeyArtPolicyFallbackPrompt,
  buildKeyArtPrompt,
  buildStoryArtPrompt,
} from '../src/assets/game-art';
import { buildPaintedPlatformerBackdropPrompt } from '../src/assets/platformer-backdrop';
import type { ProviderTask } from '../src/pipeline/durable-pass';
import { imageModelProfile } from '../src/pipeline/image-model-profiles';
import {
  assertPlatformer2Settings,
  platformer2ArtConfig,
  platformer2ArtImageModel,
  platformer2HeroStyle,
  resolvedPlatformer2Settings,
} from '../src/pipeline/platformer2-settings';
import { defaultConfig } from '../src/storage/config';
import { runCloudPasses } from '../testing/cloud-passes';
import { COURIER, writeSyntheticLibrary } from './helpers/synthetic-body-library';

const cleanup: Array<() => void> = [];
beforeEach(() => {
  for (const name of ['ART_IMAGE_MODEL', 'BACKDROPS', 'SPRITE_STYLE'])
    vi.stubEnv(`SPARKADE_PLATFORMER2_${name}`, '');
});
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

const PAINTED = { backdrops: 'painted', spriteStyle: 'painted' } as const;
const MUSE_2 = 'meta:muse-image-2.0';

/** What the 2.0 wording takes out of each prompt, and what it puts there. */
const COVER = [
  'Keep the player as the clear central focal point.',
  "The player hero is the clear central focal point, large and close to the viewer: standing, running or leaping, the whole figure from hair to shoes fills about three quarters of the picture's height, with the face big enough to read at a glance. Everything else is clearly smaller or farther away.",
] as const;
const CARD = [
  'including in rear views.',
  'including in rear views. Everyone and everything else the key art shows stays what it is there: an animal in it is the same kind of animal here, a prop is the same prop. Add no creature or character that is neither in the key art nor named in the scene below; spoken lines are speech, not a list of things to draw.',
] as const;
const BACKDROP = [
  [
    'Do NOT copy its drawing technique; it is pixel art and this picture is not.',
    'Take nothing else from it.',
  ],
  [
    'The bottom third is mostly hidden behind the ground: let the scenery fade there into simple quiet haze with nothing important in it.',
    "The characters are dark-outlined and stand in front of the lower half of this picture, so that half must be LIGHT, at night and indoors as well: from the middle of the picture down, the scenery dissolves into a pale glowing mist, lit by the place's own light and clearly brighter than the sky above it, with nothing dark and nothing important in it.",
  ],
] as const;
/** What every other game asks the server's own model for. */
const OWN_MODEL_SIZES = [
  '1792x1024',
  '4096x1024',
  '2048x1024',
  '1024x1024',
  '1536x1024',
  '1792x768',
];
const swap = (text: string, [from, to]: readonly [string, string]) => {
  expect(text).toContain(from);
  return text.replace(from, to);
};

describe('the platformer2 art image model', () => {
  it('is Muse Image 2.0 for a painted game and the server’s own for a pixel-art one', () => {
    expect(platformer2ArtImageModel({ platformer2: PAINTED }, {})?.id).toBe(MUSE_2);
    expect(
      platformer2ArtImageModel(
        {},
        {
          SPARKADE_PLATFORMER2_BACKDROPS: 'painted',
          SPARKADE_PLATFORMER2_SPRITE_STYLE: 'painted',
        },
      )?.id,
    ).toBe(MUSE_2);
    // Half painted still asks for pixel art, which that model takes at its word.
    for (const platformer2 of [undefined, { spriteStyle: 'painted' }, { backdrops: 'painted' }])
      expect(platformer2ArtImageModel({ platformer2 } as never, {})).toBeNull();
    expect(resolvedPlatformer2Settings({ platformer2: PAINTED }, {}).artImageModel).toBe(MUSE_2);
    expect(resolvedPlatformer2Settings({}, {}).artImageModel).toBe('server');
  });

  it('is read from the config and overridden by the environment', () => {
    const server = { platformer2: { ...PAINTED, artImageModel: 'server' } };
    expect(platformer2ArtImageModel(server, {})).toBeNull();
    expect(
      platformer2ArtImageModel(server, { SPARKADE_PLATFORMER2_ART_IMAGE_MODEL: MUSE_2 })?.id,
    ).toBe(MUSE_2);
    // Resolved once and read again, as a cloud job's passes do.
    for (const platformer2 of [PAINTED, { ...PAINTED, artImageModel: 'server' }, {}]) {
      const resolved = resolvedPlatformer2Settings({ platformer2 }, {});
      expect(resolvedPlatformer2Settings({ platformer2: resolved }, {})).toEqual(resolved);
    }
  });

  it('gives the hero its own style when no other model draws the hero', () => {
    const server = { ...PAINTED, heroImageModel: 'server' };
    expect(platformer2HeroStyle({ platformer2: server }, {})).toBe('painted');
    expect(platformer2HeroStyle({ platformer2: PAINTED }, {}, null)).toBe('painted');
    expect(platformer2HeroStyle({ platformer2: { ...server, artImageModel: 'server' } }, {})).toBe(
      'pixel',
    );
    // Nano Banana 3 keeps the style that was tuned for it.
    expect(platformer2HeroStyle({ platformer2: PAINTED }, {})).toBe('pixel');
  });

  it('refuses a model it cannot ask for these pictures, at start', () => {
    expect(() =>
      assertPlatformer2Settings(
        {},
        { SPARKADE_PLATFORMER2_ART_IMAGE_MODEL: 'google:gemini-nano-banana-3' },
      ),
    ).toThrow(/SPARKADE_PLATFORMER2_ART_IMAGE_MODEL must be meta:<model id> or "server"/);
    expect(() =>
      assertPlatformer2Settings({ platformer2: { artImageModel: 'meta:' } }, {}),
    ).toThrow(/platformer2\.artImageModel/);
  });

  it('changes the job’s image model and price, and nothing else in its config', () => {
    const base = defaultConfig();
    const painted: SparkadeConfig = { ...base, platformer2: PAINTED };
    const config = platformer2ArtConfig(painted, {});
    expect(config).toEqual({
      ...painted,
      imageGeneration: {
        ...base.imageGeneration,
        model: 'muse-image-2.0',
        pricePerImageUsd: 0.01,
      },
    });
    expect(platformer2ArtConfig(base, {})).toBe(base);
    expect(defaultConfig().imageGeneration.model).toBe('muse-image-1.0');
  });
});

describe('the wording that comes with Muse Image 2.0', () => {
  const spec = JSON.parse(
    readFileSync(join(process.cwd(), 'packages/generation/golden/golden-platformer.json'), 'utf8'),
  ) as GameSpec;
  const backdrop = {
    gameTitle: 'Clockwork Hollow',
    tagline: 'Wind the sleeping city',
    role: 'level2' as const,
    sceneName: 'The Copper Canopy',
    sceneBeat: 'Climb through a forest of mechanical trees.',
    backdrop: 'factory',
    colors: '#10131f, #b66f2f, #f0c35a',
  };

  it('is in its profile alone', () => {
    expect(imageModelProfile(MUSE_2).art.spelledOut).toBe(true);
    for (const model of [null, 'meta:muse-image-1.0', 'google:gemini-nano-banana-3'])
      expect(imageModelProfile(model).art).toEqual({
        spelledOut: false,
        sheets: false,
        sizes: {},
      });
  });

  it('changes the named sentences and no other word', () => {
    const cover = (spelledOut?: boolean) =>
      buildKeyArtPrompt(spec, true, undefined, undefined, 'photo-board', 'painted', spelledOut);
    expect(cover(true)).toBe(swap(cover(), COVER));
    expect(cover(false)).toBe(cover());
    for (const role of ['intro', 'boss', 'victory', 'defeat'] as const) {
      const card = (spelledOut?: boolean) =>
        buildStoryArtPrompt(spec, role, undefined, undefined, false, 'painted', spelledOut);
      expect(card(true)).toBe(swap(card(), CARD));
      expect(card(false)).toBe(card());
    }
    const plate = (spelledOut?: boolean) =>
      buildPaintedPlatformerBackdropPrompt({ ...backdrop, spelledOut });
    expect(plate(true)).toBe(BACKDROP.reduce<string>(swap, plate()));
    expect(plate(false)).toBe(buildPaintedPlatformerBackdropPrompt(backdrop));
  });

  it('asks for a large hero again when the first cover is refused', () => {
    const second = (spelledOut?: boolean) =>
      buildKeyArtPolicyFallbackPrompt(
        spec,
        true,
        undefined,
        undefined,
        'photo-board',
        'painted',
        spelledOut,
      );
    expect(second(true).replace(` ${COVER[1]}`, '')).toBe(second());
    expect(second(true)).toContain(COVER[1]);
  });
});

describe('a platformer job as cloud passes (mock)', () => {
  /** The pictures the host's image steps ask for: size and words by role. */
  const pictures = async (
    requestedArchetype: 'platformer' | 'platformer2',
    artImageModel?: string,
  ) => {
    const library = await writeSyntheticLibrary(tempDir('sparkade-p2-art-lib-'), [
      COURIER,
      { id: 'mannequin-01', name: 'Mannequin', keywords: ['mannequin'], outfit: '' },
    ]);
    const settings = resolvedPlatformer2Settings(
      { platformer2: { ...PAINTED, bodyLibrary: library, artImageModel } },
      {},
    );
    const base: SparkadeConfig = { ...defaultConfig(), platformer2: settings };
    const run = await runCloudPasses(
      requestedArchetype === 'platformer2' ? platformer2ArtConfig(base, {}) : base,
      {
        promptText: 'A gardener bounces through an overgrown greenhouse, stomping giant weeds.',
        sourceKind: 'typed',
        requestedArchetype,
        creationBrief: { version: 1, archetype: 'platformer' },
        idempotencyKey: `platformer2-art-${requestedArchetype}-${artImageModel}`,
      },
      { dir: tempDir('sparkade-p2-art-') },
    );
    expect(run.checkpoint.state.job?.status).toBe('done');
    const asked = run.tasks.filter(
      (task): task is Extract<ProviderTask, { kind: 'image' }> => task.kind === 'image',
    );
    return {
      state: run.checkpoint.state,
      asked: asked.map(({ request }) => ({
        role: request.role,
        size: request.size,
        prompt: request.prompt,
      })),
    };
  };
  const isCard = (role: string) => /^story/.test(role);
  const isSheet = (role: string) => /-sheet(-\d)?$/.test(role);
  const isPlate = (role: string) => /^platformerBackdrop/.test(role);

  it('asks 2.0 for every picture of a painted game, in the tested words and sizes', async () => {
    const { state, asked } = await pictures('platformer2');
    expect(state.imagePricing).toEqual({ model: 'muse-image-2.0', perImageUsd: 0.01 });
    const billed = state.usage.filter(({ stage }) => stage.startsWith('image:'));
    expect(billed.some(({ model }) => model === 'muse-image-2.0')).toBe(true);
    expect(billed.some(({ model }) => model === 'muse-image-1.0')).toBe(false);

    // Cards, enemies, boss and items come several to a picture, each picture as
    // large as it is asked for (platformer2-sheets.test.ts).
    const sheets = asked.filter(({ role }) => isSheet(role));
    expect(sheets).toHaveLength(5);
    const single = asked.filter(({ role }) => !isSheet(role));
    for (const { size } of single) expect(['2016x1152', '4096x1024', '1600x1600']).toContain(size);
    expect(asked.find(({ role }) => role === 'keyArt')?.prompt).toContain(COVER[1]);
    const cards = asked.filter(({ role }) => isCard(role));
    const plates = asked.filter(({ role }) => isPlate(role));
    expect([cards.length, plates.length]).toEqual([1, 4]);
    // The same words, after what a sheet of cards says of the hero and villain.
    for (const { prompt } of cards) expect(prompt).toContain(CARD[1].replace(CARD[0], '').trim());
    for (const { prompt } of plates)
      for (const [from, to] of BACKDROP) {
        expect(prompt).toContain(to);
        expect(prompt).not.toContain(from);
      }
  }, 180_000);

  it.each([
    ['a painted game kept on the server’s own model', 'platformer2', 'server'],
    ['today’s platformer, whatever these settings say', 'platformer', undefined],
  ] as const)(
    'leaves %s as it was',
    async (_name, archetype, model) => {
      const { state, asked } = await pictures(archetype, model);
      expect(state.imagePricing?.model).toBe('muse-image-1.0');
      for (const { size, prompt } of asked) {
        expect(OWN_MODEL_SIZES).toContain(size);
        for (const [, to] of [COVER, CARD, ...BACKDROP]) expect(prompt).not.toContain(to);
      }
      expect(asked.find(({ role }) => role === 'keyArt')?.prompt).toContain(COVER[0]);
    },
    180_000,
  );
});

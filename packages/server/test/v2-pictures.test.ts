// Every picture of a V2 game comes from the model that paints it, those too that
// are made the older way because its own painting could not be used. Mock
// provider throughout: no network, nothing paid.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ARCHETYPE_IDS, type SparkadeConfig } from '@sparkade/shared';
import { buildCharacterArtReference } from '../src/assets/character-reference';
import { resolvedAdventure2Settings } from '../src/pipeline/adventure2-settings';
import type { ProviderTask } from '../src/pipeline/durable-pass';
import { executeProviderTask } from '../src/pipeline/durable-provider';
import { resolvedFighter2Settings } from '../src/pipeline/fighter2-settings';
import { resolvedHShooter2Settings } from '../src/pipeline/hshooter2-settings';
import { resolvedRacing2Settings } from '../src/pipeline/racing2-settings';
import { resolvedShooter2Settings } from '../src/pipeline/shooter2-settings';
import { makesV2, v2ArtConfig } from '../src/pipeline/v2-archetypes';
import { defaultConfig } from '../src/storage/config';
import { runCloudPasses } from '../testing/cloud-passes';

const cleanup: (() => void)[] = [];
afterEach(() => {
  while (cleanup.length) cleanup.pop()!();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const SETTINGS = {
  shooter2: resolvedShooter2Settings,
  hshooter2: resolvedHShooter2Settings,
  fighter2: resolvedFighter2Settings,
  racing2: resolvedRacing2Settings,
  adventure2: resolvedAdventure2Settings,
};
type Painted = keyof typeof SETTINGS;
const PAINTED = Object.keys(SETTINGS) as Painted[];
const settled = (type: Painted): SparkadeConfig => ({
  ...defaultConfig(),
  [type]: SETTINGS[type]({}, {}),
});

describe('the image model of a V2 job', () => {
  it.each(PAINTED)('is the one that paints it (%s)', (type) => {
    const base = settled(type);
    expect(base.imageGeneration.model).toBe('muse-image-1.0');
    expect(v2ArtConfig(type, base, {})).toEqual({
      ...base,
      imageGeneration: {
        ...base.imageGeneration,
        model: 'muse-image-2.0',
        pricePerImageUsd: 0.01,
      },
    });
    expect(makesV2({ requestedArchetype: type })).toBe(true);
  });

  it('is a painted platformer2’s own, and every other game’s is left as it is', () => {
    const base = defaultConfig();
    const platformer = {
      ...base,
      platformer2: { backdrops: 'painted', spriteStyle: 'painted' } as const,
    };
    expect(v2ArtConfig('platformer2', platformer, {}).imageGeneration.model).toBe('muse-image-2.0');
    expect(makesV2({ requestedArchetype: 'platformer2' })).toBe(true);
    for (const type of [...ARCHETYPE_IDS, undefined, 'toString']) {
      expect(v2ArtConfig(type, base, {})).toBe(base);
      expect(makesV2({ requestedArchetype: type })).toBe(false);
    }
  });
});

describe('a V2 job whose cover, cards and portraits cannot be painted (mock)', () => {
  it.each(PAINTED)(
    'has 2.0 make them the older way (%s)',
    async (type) => {
      const config = v2ArtConfig(type, settled(type), {});
      const dir = mkdtempSync(join(tmpdir(), `sparkade-${type}-old-way-`));
      cleanup.push(() => rmSync(dir, { recursive: true, force: true }));
      const run = await runCloudPasses(
        config,
        {
          promptText: 'A lighthouse keeper takes on a fleet of iron moths.',
          sourceKind: 'typed',
          requestedArchetype: type,
          photo: await sharp({
            create: { width: 200, height: 240, channels: 3, background: '#7b4d34' },
          })
            .jpeg()
            .toBuffer(),
          idempotencyKey: `${type}-old-way`,
        },
        {
          dir,
          answer: async (task, gameId) => {
            if (
              task.kind === 'image-edit' &&
              /-(cover|cards?|portrait|sad|bust)\b/.test(task.request.role)
            )
              throw new Error('refused');
            return executeProviderTask(task, config, gameId);
          },
        },
      );
      const { state } = run.checkpoint;
      expect(state.job?.status).toBe('done');
      const asked = run.tasks.filter(
        (task): task is Extract<ProviderTask, { kind: 'image' }> => task.kind === 'image',
      );
      expect(asked.map(({ request }) => request.role)).toContain('keyArt');
      // In the sizes that 2.0 is asked for (image-model-profiles.ts).
      expect(asked.find(({ request }) => request.role === 'keyArt')?.request.size).toBe(
        '2016x1152',
      );
      const models = state.usage
        .filter(({ stage }) => stage.startsWith('image:'))
        .map(({ model }) => model);
      expect(models).toContain('muse-image-2.0');
      expect(models).not.toContain('muse-image-1.0');
      expect(state.imagePricing).toEqual({ model: 'muse-image-2.0', perImageUsd: 0.01 });
      // What the painter of a painted game copies: words above its two pictures.
      for (const { request } of asked) expect(request.prompt).not.toContain('labeled game hero');
    },
    120_000,
  );
});

it('leaves the words off the board of a painted game’s portraits, and nothing else', async () => {
  const plain = (background: string) =>
    sharp({ create: { width: 64, height: 64, channels: 3, background } })
      .png()
      .toBuffer();
  const [cover, photo] = await Promise.all([plain('#446688'), plain('#aa7755')]);
  const labelled = await buildCharacterArtReference(cover, photo);
  const bare = await buildCharacterArtReference(cover, photo, { labels: false });
  const [a, b] = await Promise.all(
    [labelled, bare].map((board) =>
      sharp(board).removeAlpha().raw().toBuffer({ resolveWithObject: true }),
    ),
  );
  expect(b!.info).toEqual(a!.info);
  expect(a!.data.equals(b!.data)).toBe(false);
  const { width, height, channels } = a!.info;
  // The pictures themselves stay where they were.
  const middle = (data: Buffer, x: number) => [
    ...data.subarray((Math.round(height / 2) * width + x) * channels).subarray(0, 3),
  ];
  for (const x of [Math.round(width / 4), Math.round((width * 3) / 4)])
    expect(middle(b!.data, x)).toEqual(middle(a!.data, x));
});

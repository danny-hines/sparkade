// The hshooter2 switches: off by default, each setting read once and refused
// when malformed, and what each lets a request be made as.
import { describe, expect, it } from 'vitest';
import {
  ARCHETYPE_IDS,
  HSHOOTER2_MUSIC_ROLES,
  archetypeMayHoldRole,
  designArchetypeFor,
  hshooter2AssetLabel,
} from '@sparkade/shared';
import {
  hshooter2GenerationEstimate,
  generationEstimate,
} from '../src/pipeline/generation-estimate';
import {
  assertHShooter2Settings,
  resolvedHShooter2Settings,
  hshooter2ForKiosks,
  hshooter2GenerationEnabled,
  hshooter2ReplacesHShooter,
} from '../src/pipeline/hshooter2-settings';
import { madeAsV2 } from '../src/pipeline/v2-archetypes';
import { defaultConfig } from '../src/storage/config';

const KEY = { META_API_KEY: 'test-key' };
const ON = { ...KEY, SPARKADE_HSHOOTER2_GENERATION: '1' };

describe('hshooter2 settings', () => {
  it('is off unless switched on, and never one of the types on offer', () => {
    expect(hshooter2GenerationEnabled({}, {})).toBe(false);
    expect(hshooter2GenerationEnabled({}, ON)).toBe(true);
    expect(hshooter2GenerationEnabled({ hshooter2: { generation: true } }, {})).toBe(true);
    expect(ARCHETYPE_IDS).not.toContain('hshooter2');
    expect(designArchetypeFor('hshooter2')).toBe('hshooter');
  });

  it('takes the place of the hshooter, and reaches kiosks, each by a switch of its own', () => {
    expect(hshooter2ReplacesHShooter({}, ON)).toBe(false);
    expect(hshooter2ForKiosks({}, ON)).toBe(false);
    const replace = { ...ON, SPARKADE_HSHOOTER2_REPLACE_HSHOOTER: '1' };
    expect(hshooter2ReplacesHShooter({}, replace)).toBe(true);
    expect(hshooter2ForKiosks({}, replace)).toBe(false);
    const kiosks = { ...ON, SPARKADE_HSHOOTER2_KIOSKS: '1' };
    expect(hshooter2ForKiosks({}, kiosks)).toBe(true);
    expect(hshooter2ReplacesHShooter({}, kiosks)).toBe(false);
    // Neither without generation on, or without the painter's key.
    for (const env of [
      { ...replace, ...kiosks, SPARKADE_HSHOOTER2_GENERATION: '0' },
      { ...replace, ...kiosks, META_API_KEY: '' },
    ]) {
      expect(hshooter2ReplacesHShooter({}, env)).toBe(false);
      expect(hshooter2ForKiosks({}, env)).toBe(false);
    }
  });

  it('makes a request for the hshooter as one, and no other type', () => {
    const env = { ...ON, SPARKADE_HSHOOTER2_REPLACE_HSHOOTER: '1' };
    const made = (value: string | undefined, e: Record<string, string>) =>
      madeAsV2(value, () => ({}), e);
    expect(made('hshooter', env)).toBe('hshooter2');
    expect(made('hshooter2', env)).toBe('hshooter2');
    expect(made('hshooter', ON)).toBeNull();
    expect(made('hshooter2', KEY)).toBeNull();
    for (const id of [...ARCHETYPE_IDS.filter((id) => id !== 'hshooter'), 'nope', undefined])
      expect(made(id, env), String(id)).toBeNull();
  });

  it('refuses a value it does not understand at start', () => {
    for (const env of [
      { SPARKADE_HSHOOTER2_GENERATION: 'maybe' },
      { SPARKADE_HSHOOTER2_KIOSKS: 'maybe' },
      { SPARKADE_HSHOOTER2_MUSIC: 'loud' },
      { SPARKADE_HSHOOTER2_OPEN_EARLY: 'soon' },
      { SPARKADE_HSHOOTER2_IMAGE_MODEL: 'someone:else' },
    ])
      expect(() => assertHShooter2Settings({}, env), JSON.stringify(env)).toThrow(/SPARKADE_/);
    expect(() => assertHShooter2Settings({}, {})).not.toThrow();
  });

  it('keeps every setting with a job', () => {
    expect(
      resolvedHShooter2Settings({}, { ...ON, SPARKADE_HSHOOTER2_REPLACE_HSHOOTER: '1' }),
    ).toEqual({
      generation: true,
      replaceHshooter: true,
      openEarly: false,
      imageModel: 'meta:muse-image-2.0',
      music: 'generated',
    });
  });

  it('is priced as what it is', () => {
    const v1 = generationEstimate(defaultConfig(), false, 'hshooter', false);
    const v2 = hshooter2GenerationEstimate(defaultConfig(), false, false, ON);
    expect(v2.usd!).toBeGreaterThan(v1.usd!);
    // Four tracks at two tries each and some fifty paintings: under a dollar.
    expect(v2.usd!).toBeLessThan(1);
  });
});

it('keeps each V2 type’s files to its own games, and names them for the build screen', () => {
  expect(archetypeMayHoldRole('hshooter2', 'hshooter2Cast')).toBe(true);
  expect(archetypeMayHoldRole('hshooter2', 'platformer2MusicLevel')).toBe(false);
  for (const id of [...ARCHETYPE_IDS, 'platformer2', 'shooter2'])
    for (const role of ['hshooter2Cast', ...Object.values(HSHOOTER2_MUSIC_ROLES)] as const)
      expect(archetypeMayHoldRole(id, role), `${id} ${role}`).toBe(false);
  expect(hshooter2AssetLabel('hshooter2WallsLevel2Piece1')).toBe('cave of level 2');
  expect(hshooter2AssetLabel('hshooter2BackdropBossPiece1')).toBe('view of the boss fight');
  expect(hshooter2AssetLabel('hshooter2MusicBoss')).toBe('music of the boss fight');
  expect(hshooter2AssetLabel('hshooter2Ship')).toBe('ship');
  expect(hshooter2AssetLabel('keyArt')).toBeNull();
});

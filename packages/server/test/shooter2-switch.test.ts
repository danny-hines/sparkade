// The shooter2 switches: off by default, each setting read once and refused
// when malformed, and what each lets a request be made as.
import { describe, expect, it } from 'vitest';
import {
  ARCHETYPE_IDS,
  SHOOTER2_MUSIC_ROLES,
  archetypeMayHoldRole,
  designArchetypeFor,
  shooter2AssetLabel,
} from '@sparkade/shared';
import {
  shooter2GenerationEstimate,
  generationEstimate,
} from '../src/pipeline/generation-estimate';
import {
  assertShooter2Settings,
  resolvedShooter2Settings,
  shooter2ForKiosks,
  shooter2GenerationEnabled,
  shooter2ReplacesShooter,
} from '../src/pipeline/shooter2-settings';
import { madeAsV2 } from '../src/pipeline/v2-archetypes';
import { defaultConfig } from '../src/storage/config';

const KEY = { META_API_KEY: 'test-key' };
const ON = { ...KEY, SPARKADE_SHOOTER2_GENERATION: '1' };

describe('shooter2 settings', () => {
  it('is off unless switched on, and never one of the types on offer', () => {
    expect(shooter2GenerationEnabled({}, {})).toBe(false);
    expect(shooter2GenerationEnabled({}, ON)).toBe(true);
    expect(shooter2GenerationEnabled({ shooter2: { generation: true } }, {})).toBe(true);
    expect(ARCHETYPE_IDS).not.toContain('shooter2');
    expect(designArchetypeFor('shooter2')).toBe('shooter');
  });

  it('takes the place of the shooter, and reaches kiosks, each by a switch of its own', () => {
    expect(shooter2ReplacesShooter({}, ON)).toBe(false);
    expect(shooter2ForKiosks({}, ON)).toBe(false);
    const replace = { ...ON, SPARKADE_SHOOTER2_REPLACE_SHOOTER: '1' };
    expect(shooter2ReplacesShooter({}, replace)).toBe(true);
    expect(shooter2ForKiosks({}, replace)).toBe(false);
    const kiosks = { ...ON, SPARKADE_SHOOTER2_KIOSKS: '1' };
    expect(shooter2ForKiosks({}, kiosks)).toBe(true);
    expect(shooter2ReplacesShooter({}, kiosks)).toBe(false);
    // Neither without generation on, or without the painter's key.
    for (const env of [
      { ...replace, ...kiosks, SPARKADE_SHOOTER2_GENERATION: '0' },
      { ...replace, ...kiosks, META_API_KEY: '' },
    ]) {
      expect(shooter2ReplacesShooter({}, env)).toBe(false);
      expect(shooter2ForKiosks({}, env)).toBe(false);
    }
  });

  it('makes a request for the shooter as one, and no other type', () => {
    const env = { ...ON, SPARKADE_SHOOTER2_REPLACE_SHOOTER: '1' };
    const made = (value: string | undefined, e: Record<string, string>) =>
      madeAsV2(value, () => ({}), e);
    expect(made('shooter', env)).toBe('shooter2');
    expect(made('shooter2', env)).toBe('shooter2');
    expect(made('shooter', ON)).toBeNull();
    expect(made('shooter2', KEY)).toBeNull();
    for (const id of [...ARCHETYPE_IDS.filter((id) => id !== 'shooter'), 'nope', undefined])
      expect(made(id, env), String(id)).toBeNull();
  });

  it('refuses a value it does not understand at start', () => {
    for (const env of [
      { SPARKADE_SHOOTER2_GENERATION: 'maybe' },
      { SPARKADE_SHOOTER2_KIOSKS: 'maybe' },
      { SPARKADE_SHOOTER2_MUSIC: 'loud' },
      { SPARKADE_SHOOTER2_OPEN_EARLY: 'soon' },
      { SPARKADE_SHOOTER2_IMAGE_MODEL: 'someone:else' },
    ])
      expect(() => assertShooter2Settings({}, env), JSON.stringify(env)).toThrow(/SPARKADE_/);
    expect(() => assertShooter2Settings({}, {})).not.toThrow();
  });

  it('keeps every setting with a job', () => {
    expect(resolvedShooter2Settings({}, { ...ON, SPARKADE_SHOOTER2_REPLACE_SHOOTER: '1' })).toEqual(
      {
        generation: true,
        replaceShooter: true,
        openEarly: false,
        imageModel: 'meta:muse-image-2.0',
        music: 'generated',
      },
    );
  });

  it('is priced as what it is', () => {
    const v1 = generationEstimate(defaultConfig(), false, 'shooter', false);
    const v2 = shooter2GenerationEstimate(defaultConfig(), false, false, ON);
    expect(v2.usd!).toBeGreaterThan(v1.usd!);
    // Four tracks at two tries each and some thirty paintings: under a dollar.
    expect(v2.usd!).toBeLessThan(1);
    // A photo adds two paintings, the portrait and the same one crying.
    const withPhoto = shooter2GenerationEstimate(defaultConfig(), true, false, ON);
    expect(withPhoto.usd! - v2.usd!).toBeCloseTo(0.02, 5);
    expect(withPhoto.imageModel).toBe('muse-image-2.0');
  });
});

it('keeps each V2 type’s files to its own games, and names them for the build screen', () => {
  expect(archetypeMayHoldRole('shooter2', 'shooter2Roll')).toBe(true);
  expect(archetypeMayHoldRole('shooter2', 'platformer2MusicLevel')).toBe(false);
  for (const id of [...ARCHETYPE_IDS, 'platformer2'])
    for (const role of ['shooter2Roll', ...Object.values(SHOOTER2_MUSIC_ROLES)] as const)
      expect(archetypeMayHoldRole(id, role), `${id} ${role}`).toBe(false);
  expect(shooter2AssetLabel('shooter2GroundLevel2Piece1')).toBe('ground of level 2');
  expect(shooter2AssetLabel('shooter2MusicBoss')).toBe('music of the boss fight');
  expect(shooter2AssetLabel('shooter2Ship')).toBe('ship');
  expect(shooter2AssetLabel('shooter2Roll')).toBe('ship in flight');
  expect(shooter2AssetLabel('keyArt')).toBeNull();
});

// The fighter2 switches: off by default, each setting read once and refused
// when malformed, and what each lets a request be made as.
import { describe, expect, it } from 'vitest';
import {
  ARCHETYPE_IDS,
  FIGHTER2_MUSIC_ROLES,
  archetypeMayHoldRole,
  designArchetypeFor,
  fighter2AssetLabel,
} from '@sparkade/shared';
import {
  fighter2GenerationEstimate,
  generationEstimate,
} from '../src/pipeline/generation-estimate';
import {
  assertFighter2Settings,
  resolvedFighter2Settings,
  fighter2ForKiosks,
  fighter2GenerationEnabled,
  fighter2ReplacesFighter,
} from '../src/pipeline/fighter2-settings';
import { madeAsV2 } from '../src/pipeline/v2-archetypes';
import { defaultConfig } from '../src/storage/config';

const KEY = { META_API_KEY: 'test-key' };
const ON = { ...KEY, SPARKADE_FIGHTER2_GENERATION: '1' };

const LABELS = [
  ['fighter2Player', 'your fighter'],
  ['fighter2Opponent2', 'rival 2'],
  ['fighter2Boss', 'champion'],
  ['fighter2ArenaLevel3', 'arena of bout 3'],
  ['fighter2MusicBoss', 'music of the last bout'],
  ['keyArt', null],
] as const;

describe('fighter2 settings', () => {
  it('is off unless switched on, and never one of the types on offer', () => {
    expect(fighter2GenerationEnabled({}, {})).toBe(false);
    expect(fighter2GenerationEnabled({}, ON)).toBe(true);
    expect(fighter2GenerationEnabled({ fighter2: { generation: true } }, {})).toBe(true);
    expect(ARCHETYPE_IDS).not.toContain('fighter2');
    expect(designArchetypeFor('fighter2')).toBe('fighter');
  });

  it('takes the place of the fighter, and reaches kiosks, each by a switch of its own', () => {
    expect(fighter2ReplacesFighter({}, ON)).toBe(false);
    expect(fighter2ForKiosks({}, ON)).toBe(false);
    const replace = { ...ON, SPARKADE_FIGHTER2_REPLACE_FIGHTER: '1' };
    expect(fighter2ReplacesFighter({}, replace)).toBe(true);
    expect(fighter2ForKiosks({}, replace)).toBe(false);
    const kiosks = { ...ON, SPARKADE_FIGHTER2_KIOSKS: '1' };
    expect(fighter2ForKiosks({}, kiosks)).toBe(true);
    expect(fighter2ReplacesFighter({}, kiosks)).toBe(false);
    // Neither without generation on, or without the painter's key.
    for (const env of [
      { ...replace, ...kiosks, SPARKADE_FIGHTER2_GENERATION: '0' },
      { ...replace, ...kiosks, META_API_KEY: '' },
    ]) {
      expect(fighter2ReplacesFighter({}, env)).toBe(false);
      expect(fighter2ForKiosks({}, env)).toBe(false);
    }
  });

  it('makes a request for the fighter as one, and no other type', () => {
    const env = { ...ON, SPARKADE_FIGHTER2_REPLACE_FIGHTER: '1' };
    const made = (value: string | undefined, e: Record<string, string>) =>
      madeAsV2(value, () => ({}), e);
    expect(made('fighter', env)).toBe('fighter2');
    expect(made('fighter2', env)).toBe('fighter2');
    expect(made('fighter', ON)).toBeNull();
    expect(made('fighter2', KEY)).toBeNull();
    for (const id of [...ARCHETYPE_IDS.filter((id) => id !== 'fighter'), 'nope', undefined])
      expect(made(id, env), String(id)).toBeNull();
  });

  it('refuses a value it does not understand at start', () => {
    for (const env of [
      { SPARKADE_FIGHTER2_GENERATION: 'maybe' },
      { SPARKADE_FIGHTER2_KIOSKS: 'maybe' },
      { SPARKADE_FIGHTER2_MUSIC: 'loud' },
      { SPARKADE_FIGHTER2_IMAGE_MODEL: 'someone:else' },
    ])
      expect(() => assertFighter2Settings({}, env), JSON.stringify(env)).toThrow(/SPARKADE_/);
    expect(() => assertFighter2Settings({}, {})).not.toThrow();
  });

  it('keeps every setting with a job', () => {
    expect(resolvedFighter2Settings({}, { ...ON, SPARKADE_FIGHTER2_REPLACE_FIGHTER: '1' })).toEqual(
      {
        generation: true,
        replaceFighter: true,
        imageModel: 'meta:muse-image-2.0',
        music: 'generated',
      },
    );
  });

  it('is priced as what it is', () => {
    const v1 = generationEstimate(defaultConfig(), false, 'fighter', false);
    const v2 = fighter2GenerationEstimate(defaultConfig(), false, false, ON);
    expect(v2.usd!).toBeGreaterThan(v1.usd!);
    // Four tracks at two tries each and some fifty paintings: about a dollar.
    expect(v2.usd!).toBeLessThan(1.05);
    // A photo adds one painting: the portrait after a defeat.
    const own = fighter2GenerationEstimate(defaultConfig(), true, false, ON);
    expect(own.usd! - v2.usd!).toBeCloseTo(0.01);
  });
});

it('keeps each V2 type’s files to its own games, and names them for the build screen', () => {
  expect(archetypeMayHoldRole('fighter2', 'fighter2Boss')).toBe(true);
  expect(archetypeMayHoldRole('fighter2', 'hshooter2Cast')).toBe(false);
  for (const id of [...ARCHETYPE_IDS, 'platformer2', 'shooter2', 'hshooter2'])
    for (const role of ['fighter2Boss', ...Object.values(FIGHTER2_MUSIC_ROLES)] as const)
      expect(archetypeMayHoldRole(id, role), `${id} ${role}`).toBe(false);
  for (const [role, label] of LABELS) expect(fighter2AssetLabel(role), role).toBe(label);
});

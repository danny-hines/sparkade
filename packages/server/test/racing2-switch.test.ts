// The racing2 switches: off by default, each setting read once and refused
// when malformed, and what each lets a request be made as.
import { describe, expect, it } from 'vitest';
import {
  ARCHETYPE_IDS,
  RACING2_MUSIC_ROLES,
  archetypeMayHoldRole,
  designArchetypeFor,
  racing2AssetLabel,
} from '@sparkade/shared';
import { generationEstimate, racing2GenerationEstimate } from '../src/pipeline/generation-estimate';
import {
  assertRacing2Settings,
  racing2ForKiosks,
  racing2GenerationEnabled,
  racing2OpensEarly,
  racing2ReplacesRacing,
  resolvedRacing2Settings,
} from '../src/pipeline/racing2-settings';
import { madeAsV2 } from '../src/pipeline/v2-archetypes';
import { defaultConfig } from '../src/storage/config';

const KEY = { META_API_KEY: 'test-key' };
const ON = { ...KEY, SPARKADE_RACING2_GENERATION: '1' };

describe('racing2 settings', () => {
  it('is off unless switched on, and never one of the types on offer', () => {
    expect(racing2GenerationEnabled({}, {})).toBe(false);
    expect(racing2GenerationEnabled({}, ON)).toBe(true);
    expect(racing2GenerationEnabled({ racing2: { generation: true } }, {})).toBe(true);
    expect(ARCHETYPE_IDS).not.toContain('racing2');
    expect(designArchetypeFor('racing2')).toBe('racing');
  });

  it('takes the place of the racer, and reaches kiosks, each by a switch of its own', () => {
    expect(racing2ReplacesRacing({}, ON)).toBe(false);
    expect(racing2ForKiosks({}, ON)).toBe(false);
    const replace = { ...ON, SPARKADE_RACING2_REPLACE_RACING: '1' };
    expect(racing2ReplacesRacing({}, replace)).toBe(true);
    expect(racing2ForKiosks({}, replace)).toBe(false);
    const kiosks = { ...ON, SPARKADE_RACING2_KIOSKS: '1' };
    expect(racing2ForKiosks({}, kiosks)).toBe(true);
    expect(racing2ReplacesRacing({}, kiosks)).toBe(false);
    // Neither without generation on, or without the painter's key.
    for (const env of [
      { ...replace, ...kiosks, SPARKADE_RACING2_GENERATION: '0' },
      { ...replace, ...kiosks, META_API_KEY: '' },
    ]) {
      expect(racing2ReplacesRacing({}, env)).toBe(false);
      expect(racing2ForKiosks({}, env)).toBe(false);
    }
  });

  it('makes a request for the racer as one, and no other type', () => {
    const env = { ...ON, SPARKADE_RACING2_REPLACE_RACING: '1' };
    const made = (value: string | undefined, e: Record<string, string>) =>
      madeAsV2(value, () => ({}), e);
    expect(made('racing', env)).toBe('racing2');
    expect(made('racing2', env)).toBe('racing2');
    expect(made('racing', ON)).toBeNull();
    expect(made('racing2', KEY)).toBeNull();
    for (const id of [...ARCHETYPE_IDS.filter((id) => id !== 'racing'), 'nope', undefined])
      expect(made(id, env), String(id)).toBeNull();
  });

  it('refuses a value it does not understand at start', () => {
    for (const env of [
      { SPARKADE_RACING2_GENERATION: 'maybe' },
      { SPARKADE_RACING2_KIOSKS: 'maybe' },
      { SPARKADE_RACING2_MUSIC: 'loud' },
      { SPARKADE_RACING2_OPEN_EARLY: 'soon' },
      { SPARKADE_RACING2_IMAGE_MODEL: 'someone:else' },
    ])
      expect(() => assertRacing2Settings({}, env), JSON.stringify(env)).toThrow(/SPARKADE_/);
    expect(() => assertRacing2Settings({}, {})).not.toThrow();
  });

  it('keeps every setting with a job', () => {
    expect(resolvedRacing2Settings({}, { ...ON, SPARKADE_RACING2_REPLACE_RACING: '1' })).toEqual({
      generation: true,
      replaceRacing: true,
      imageModel: 'meta:muse-image-2.0',
      music: 'generated',
      openEarly: false,
    });
  });

  it('opens a game at race 1 only when that is switched on', () => {
    expect(racing2OpensEarly({}, ON)).toBe(false);
    expect(racing2OpensEarly({ racing2: { openEarly: true } }, {})).toBe(true);
    const env = { SPARKADE_RACING2_OPEN_EARLY: '0' };
    expect(racing2OpensEarly({ racing2: { openEarly: true } }, env)).toBe(false);
    expect(resolvedRacing2Settings({}, { SPARKADE_RACING2_OPEN_EARLY: '1' }).openEarly).toBe(true);
  });

  it('is priced as what it is', () => {
    const { usd } = racing2GenerationEstimate(defaultConfig(), false, false, ON);
    expect(usd!).toBeGreaterThan(0.2);
    expect(usd!).toBeLessThan(1);
    expect(generationEstimate(defaultConfig(), false, 'racing', false).usd).not.toBe(usd);
    // A photo adds one painting: the portrait after a defeat.
    const own = racing2GenerationEstimate(defaultConfig(), true, false, ON);
    expect(own.usd! - usd!).toBeCloseTo(0.01);
  });
});

it('keeps each V2 type’s files to its own games, and names them for the build screen', () => {
  expect(archetypeMayHoldRole('racing2', 'racing2Racers')).toBe(true);
  expect(archetypeMayHoldRole('racing2', 'hshooter2Cast')).toBe(false);
  for (const id of [...ARCHETYPE_IDS, 'platformer2', 'shooter2', 'hshooter2'])
    for (const role of ['racing2Racers', ...Object.values(RACING2_MUSIC_ROLES)] as const)
      expect(archetypeMayHoldRole(id, role), `${id} ${role}`).toBe(false);
  for (const [role, label] of [
    ['racing2Racers', 'starting grid'],
    ['racing2Wheels', 'turning wheels'],
    ['racing2Depths', 'waterline'],
    ['racing2SkyLevel3', 'view of race 3'],
    ['racing2MusicBoss', 'music of the last lap'],
    ['keyArt', null],
  ] as const)
    expect(racing2AssetLabel(role), role).toBe(label);
});

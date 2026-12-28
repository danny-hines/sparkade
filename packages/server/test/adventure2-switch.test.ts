// The adventure2 switches: off by default, each setting read once and refused
// when malformed, and what each lets a request be made as.
import { describe, expect, it } from 'vitest';
import {
  ARCHETYPE_IDS,
  ADVENTURE2_MUSIC_ROLES,
  ADVENTURE2_ONLY_ROLES,
  archetypeMayHoldRole,
  designArchetypeFor,
  adventure2AssetLabel,
} from '@sparkade/shared';
import {
  adventure2GenerationEstimate,
  generationEstimate,
} from '../src/pipeline/generation-estimate';
import {
  adventure2IdeaFor,
  assertAdventure2Settings,
  resolvedAdventure2Settings,
  adventure2ForKiosks,
  adventure2GenerationEnabled,
  adventure2OpensEarly,
  adventure2ReplacesAdventure,
} from '../src/pipeline/adventure2-settings';
import { madeAsV2 } from '../src/pipeline/v2-archetypes';
import { defaultConfig } from '../src/storage/config';

const KEY = { META_API_KEY: 'test-key' };
const ON = { ...KEY, SPARKADE_ADVENTURE2_GENERATION: '1' };
const HOW = (idea: string) => ({ SPARKADE_ADVENTURE2_IDEA: idea });

describe('adventure2 settings', () => {
  it('is off unless switched on, and never one of the types on offer', () => {
    expect(adventure2GenerationEnabled({}, {})).toBe(false);
    expect(adventure2GenerationEnabled({}, ON)).toBe(true);
    expect(adventure2GenerationEnabled({ adventure2: { generation: true } }, {})).toBe(true);
    expect(ARCHETYPE_IDS).not.toContain('adventure2');
    expect(designArchetypeFor('adventure2')).toBe('adventure');
  });

  it('takes the place of the adventure, and reaches kiosks, each by a switch of its own', () => {
    expect(adventure2ReplacesAdventure({}, ON)).toBe(false);
    expect(adventure2ForKiosks({}, ON)).toBe(false);
    const replace = { ...ON, SPARKADE_ADVENTURE2_REPLACE_ADVENTURE: '1' };
    expect(adventure2ReplacesAdventure({}, replace)).toBe(true);
    expect(adventure2ForKiosks({}, replace)).toBe(false);
    const kiosks = { ...ON, SPARKADE_ADVENTURE2_KIOSKS: '1' };
    expect(adventure2ForKiosks({}, kiosks)).toBe(true);
    expect(adventure2ReplacesAdventure({}, kiosks)).toBe(false);
    // Neither without generation on, or without the painter's key.
    for (const env of [
      { ...replace, ...kiosks, SPARKADE_ADVENTURE2_GENERATION: '0' },
      { ...replace, ...kiosks, META_API_KEY: '' },
    ]) {
      expect(adventure2ReplacesAdventure({}, env)).toBe(false);
      expect(adventure2ForKiosks({}, env)).toBe(false);
    }
  });

  it('makes a request for the adventure as one, and no other type', () => {
    const env = { ...ON, SPARKADE_ADVENTURE2_REPLACE_ADVENTURE: '1' };
    const made = (value: string | undefined, e: Record<string, string>) =>
      madeAsV2(value, () => ({}), e);
    expect(made('adventure', env)).toBe('adventure2');
    expect(made('adventure2', env)).toBe('adventure2');
    expect(made('adventure', ON)).toBeNull();
    expect(made('adventure2', KEY)).toBeNull();
    for (const id of [...ARCHETYPE_IDS.filter((id) => id !== 'adventure'), 'nope', undefined])
      expect(made(id, env), String(id)).toBeNull();
  });

  it('refuses a value it does not understand at start', () => {
    for (const env of [
      { SPARKADE_ADVENTURE2_GENERATION: 'maybe' },
      { SPARKADE_ADVENTURE2_KIOSKS: 'maybe' },
      { SPARKADE_ADVENTURE2_MUSIC: 'loud' },
      { SPARKADE_ADVENTURE2_OPEN_EARLY: 'soon' },
      { SPARKADE_ADVENTURE2_IMAGE_MODEL: 'someone:else' },
      { SPARKADE_ADVENTURE2_IDEA: 'three-worlds' },
    ])
      expect(() => assertAdventure2Settings({}, env), JSON.stringify(env)).toThrow(/SPARKADE_/);
    expect(() => assertAdventure2Settings({}, {})).not.toThrow();
  });

  it('keeps every setting with a job', () => {
    expect(
      resolvedAdventure2Settings({}, { ...ON, SPARKADE_ADVENTURE2_REPLACE_ADVENTURE: '1' }),
    ).toEqual({
      generation: true,
      replaceAdventure: true,
      imageModel: 'meta:muse-image-2.0',
      music: 'generated',
      idea: 'auto',
      openEarly: false,
    });
    // A job that was made keeps its idea, whatever is set later.
    expect(resolvedAdventure2Settings({ adventure2: { idea: 'hook' } }, {}).idea).toBe('hook');
    expect(adventure2OpensEarly({ adventure2: { openEarly: true } }, {})).toBe(true);
    const env = { SPARKADE_ADVENTURE2_OPEN_EARLY: '0' };
    expect(adventure2OpensEarly({ adventure2: { openEarly: true } }, env)).toBe(false);
    expect(resolvedAdventure2Settings({}, { SPARKADE_ADVENTURE2_OPEN_EARLY: '1' }).openEarly).toBe(
      true,
    );
  });

  it('makes the adventure the player asks for, or else either', () => {
    const idea = (promptText: string, id = 'job', env = {}) =>
      adventure2IdeaFor({ id, promptText }, {}, env);
    for (const words of [
      'A mountaineer with a grappling hook',
      'swing on ropes between rooftops',
      'a harpoon diver',
      'she throws a lasso',
    ])
      expect(idea(words), words).toBe('hook');
    for (const words of [
      'a boy who walks between two worlds',
      'the same house in the past and present',
      'a castle asleep by day and awake by night',
      'a parallel dimension of toys',
    ])
      expect(idea(words), words).toBe('worlds');
    // Neither, or both: a coin, and the same side of it in every pass.
    const words = 'A baker looks for a lost oven';
    const jobs = Array.from({ length: 40 }, (_, n) => idea(words, `job-${n}`));
    expect(jobs).toEqual(Array.from({ length: 40 }, (_, n) => idea(words, `job-${n}`)));
    for (const one of ['hook', 'worlds'] as const) {
      expect(jobs.filter((made) => made === one).length).toBeGreaterThan(8);
      expect(idea('a grappling hook between two worlds', 'job', HOW(one))).toBe(one);
      expect(idea(words, 'job', HOW(one))).toBe(one);
    }
  });

  it('is priced as what it is', () => {
    const v1 = generationEstimate(defaultConfig(), false, 'adventure', false);
    const v2 = adventure2GenerationEstimate(defaultConfig(), false, false, ON);
    expect(v2.usd!).toBeGreaterThan(v1.usd!);
    // Four tracks at two tries each and some thirty paintings: well under a dollar.
    expect(v2.usd!).toBeLessThan(1);
    // A photo adds one painting: the portrait after a defeat.
    const own = adventure2GenerationEstimate(defaultConfig(), true, false, ON);
    expect(own.usd! - v2.usd!).toBeCloseTo(0.01);
  });
});

it('keeps its files to its own games, and names them for the build screen', () => {
  expect(archetypeMayHoldRole('adventure2', 'adventure2HeroWalk')).toBe(true);
  expect(archetypeMayHoldRole('adventure2', 'platformer2MusicLevel')).toBe(false);
  for (const id of [...ARCHETYPE_IDS, 'platformer2', 'shooter2', 'hshooter2'])
    for (const role of ['adventure2Props', ...Object.values(ADVENTURE2_MUSIC_ROLES)] as const)
      expect(archetypeMayHoldRole(id, role), `${id} ${role}`).toBe(false);
  expect(adventure2AssetLabel('keyArt')).toBeNull();
  for (const role of ADVENTURE2_ONLY_ROLES) expect(adventure2AssetLabel(role), role).toBeTruthy();
});

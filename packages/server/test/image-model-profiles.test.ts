// The per-model profiles: choosing an image model brings what was tuned for
// it. Nothing here is sent anywhere.
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_IMAGE_MODEL_PROFILE,
  PROFILED_IMAGE_MODELS,
  imageModelProfile,
} from '../src/pipeline/image-model-profiles';
import {
  platformer2HeroStyle,
  platformer2HeroStyleSetting,
  resolvedPlatformer2Settings,
} from '../src/pipeline/platformer2-settings';
import { parseImageEditModel } from '../src/providers/image-edit';

describe('an image model’s profile', () => {
  it('is the default for a model with none, for the server’s own model and for no model', () => {
    for (const model of ['openrouter:some/model', 'meta:muse-image-9', null, undefined])
      expect(imageModelProfile(model)).toEqual(DEFAULT_IMAGE_MODEL_PROFILE);
    expect(DEFAULT_IMAGE_MODEL_PROFILE).toEqual({
      hero: { style: 'pixel', references: true },
      terrain: { topsHigh64ths: 16, candidates: 1, hazardCandidates: 1, arenaCandidates: 1 },
      art: { spelledOut: false, sheets: false, sizes: {} },
    });
  });

  it('leaves Nano Banana 3 as it was and gives Muse Image 2.0 what was tuned for it', () => {
    expect(imageModelProfile('google:gemini-nano-banana-3')).toEqual(DEFAULT_IMAGE_MODEL_PROFILE);
    expect(imageModelProfile('meta:muse-image-2.0')).toEqual({
      hero: { style: 'painted', references: true },
      terrain: { topsHigh64ths: 40, candidates: 2, hazardCandidates: 5, arenaCandidates: 3 },
      art: {
        spelledOut: true,
        sheets: true,
        // What the server's own model answers these sizes with.
        sizes: {
          '1024x1024': '1600x1600',
          '1536x1024': '1920x1280',
          '1792x1024': '2016x1152',
          '1792x768': '2352x1008',
        },
      },
    });
  });

  it('names only models the image-edit registry can reach', () => {
    for (const model of PROFILED_IMAGE_MODELS) expect(parseImageEditModel(model).id).toBe(model);
  });
});

describe('the hero style with profiles', () => {
  const muse = { platformer2: { heroImageModel: 'meta:muse-image-2.0' } };

  it('follows the hero image model when no style is set', () => {
    expect(platformer2HeroStyleSetting({}, {})).toBeNull();
    expect(platformer2HeroStyle({}, {})).toBe('pixel');
    expect(platformer2HeroStyle(muse, {})).toBe('painted');
    expect(
      platformer2HeroStyle({}, { SPARKADE_PLATFORMER2_HERO_IMAGE_MODEL: 'meta:muse-image-2.0' }),
    ).toBe('painted');
    expect(platformer2HeroStyle({ platformer2: { heroImageModel: 'server' } }, {})).toBe('pixel');
    expect(resolvedPlatformer2Settings(muse, {}).heroStyle).toBe('painted');
    expect(resolvedPlatformer2Settings({}, {}).heroStyle).toBe('pixel');
  });

  it('follows the model that ends up drawing the hero when that is another one', () => {
    // The chosen model's key is missing: the server's own model draws the hero.
    expect(platformer2HeroStyle(muse, {}, null)).toBe('pixel');
    expect(platformer2HeroStyle({}, {}, 'meta:muse-image-2.0')).toBe('painted');
  });

  it('is overruled by a style that was set', () => {
    expect(
      platformer2HeroStyle({ platformer2: { ...muse.platformer2, heroStyle: 'pixel' } }, {}),
    ).toBe('pixel');
    expect(platformer2HeroStyle(muse, { SPARKADE_PLATFORMER2_HERO_STYLE: 'pixel' })).toBe('pixel');
    expect(platformer2HeroStyle({}, { SPARKADE_PLATFORMER2_HERO_STYLE: 'painted' }, null)).toBe(
      'painted',
    );
  });
});

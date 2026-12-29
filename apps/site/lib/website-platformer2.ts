// When a website Platformer request is made as a platformer2 game, and the
// settings that game is made with.
//
// The switch is the local server's own, read from this deployment's
// environment: SPARKADE_PLATFORMER2_GENERATION and
// SPARKADE_PLATFORMER2_REPLACE_PLATFORMER both on. Off (the default), a
// website Platformer game is made exactly as before. Nothing a visitor sends
// or picks changes: the create form still offers "Platformer".
//
// The settings are resolved once, when the job is admitted, and stored in the
// job's own config, so every pass of that job decides the same whatever is
// deployed meanwhile (see resolvedPlatformer2Settings). Two of them are
// fitted to this host first:
//   - a hero image model or recorded music whose key is not set here is
//     switched to the fallback now (the host's own image model, composed
//     music) instead of being asked for and refused at every step;
//   - open early is off: a website game is published whole. (A kiosk game
//     may be opened early: kiosk-platformer2.ts puts the setting back.)
// The body library is not stored: each pass points it at the mannequin
// shipped with this deployment (withBodyLibrary).
//
// Kiosk jobs (the /v1 generation API) have their own switch and are decided
// in kiosk-platformer2.ts, which fits the settings to this host the same way
// (hostedPlatformer2Config).
import type { SparkadeConfig } from '@sparkade/shared';
import { packagedBodyLibrary } from '@sparkade/generation';
import { defaultConfig } from '@sparkade/server/storage/config';
import {
  resolvedPlatformer2Settings,
  SERVER_HERO_IMAGE_MODEL,
  platformer2ArtConfig,
  platformer2HeroStyle,
} from '@sparkade/server/pipeline/platformer2-settings';
import { imageEditKeySet, parseImageEditModel } from '@sparkade/server/providers/image-edit';
import { falMusicKey } from '@sparkade/server/providers/fal-music';

type Env = Record<string, string | undefined>;

type Platformer2Settings = ReturnType<typeof resolvedPlatformer2Settings>;

/** Every platformer2 setting as this deployment resolves it, or null (with
 * the reason logged) when one is not valid: a setting this host does not
 * understand turns platformer2 off for `who` rather than stopping every game
 * from being created. */
export function hostedPlatformer2Settings(
  config: SparkadeConfig,
  env: Env,
  who: 'website games' | 'kiosk games',
): Platformer2Settings | null {
  try {
    return resolvedPlatformer2Settings(config, env);
  } catch (error) {
    console.error(
      `platformer2 is off for ${who}: a setting is not valid:`,
      error instanceof Error ? error.message : error,
    );
    return null;
  }
}

/** The config a platformer2 job is admitted with on this host: the settings
 * fitted to the keys this deployment has, never opening early, and without a
 * stored body library. */
export function hostedPlatformer2Config(
  config: SparkadeConfig,
  settings: Platformer2Settings,
  env: Env,
): SparkadeConfig {
  // With the mock provider (local, no-spend testing) no key is needed.
  const mock = env.SPARKADE_PROVIDER === 'mock';
  const heroImageModel =
    settings.heroImageModel === SERVER_HERO_IMAGE_MODEL ||
    mock ||
    imageEditKeySet(parseImageEditModel(settings.heroImageModel!), env)
      ? settings.heroImageModel
      : SERVER_HERO_IMAGE_MODEL;
  return {
    // Its pictures come from the model its own settings name, whatever a pass
    // or a retry of this job finds deployed later.
    ...platformer2ArtConfig({ ...config, platformer2: settings }, {}),
    platformer2: {
      ...settings,
      openEarly: false,
      music:
        settings.music === 'generated' && (mock || falMusicKey(env)) ? 'generated' : 'composed',
      heroImageModel,
      // The style of the model that will draw the hero here, unless one is set.
      heroStyle: platformer2HeroStyle(
        config,
        env,
        heroImageModel === SERVER_HERO_IMAGE_MODEL ? null : heroImageModel,
      ),
      // Levels are painted only when this deployment can reach the painter.
      terrain:
        settings.terrain === 'painted' &&
        (mock || imageEditKeySet(parseImageEditModel(settings.terrainImageModel!), env))
          ? 'painted'
          : 'tiles',
      bodyLibrary: null,
    },
  };
}

/** The config a website Platformer job runs with when it is made as a
 * platformer2 game, or null when the switch is off. */
export function websitePlatformer2Config(env: Env = process.env): SparkadeConfig | null {
  const config = defaultConfig();
  const settings = hostedPlatformer2Settings(config, env, 'website games');
  if (!settings?.replacePlatformer) return null;
  return hostedPlatformer2Config(config, settings, env);
}

/** A job's config for one pass: a platformer2 job's body library is the one
 * this deployment ships (or SPARKADE_BODY_LIBRARY, for a local run with its
 * own). Every other config is returned as it is. */
export function withBodyLibrary(config: SparkadeConfig, env: Env = process.env): SparkadeConfig {
  if (!config.platformer2?.generation) return config;
  const bodyLibrary = env.SPARKADE_BODY_LIBRARY?.trim() || packagedBodyLibrary();
  return { ...config, platformer2: { ...config.platformer2, bodyLibrary } };
}

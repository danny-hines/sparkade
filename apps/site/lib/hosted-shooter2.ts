// When a Shooter request is made as a shooter2 game on this deployment, and
// the settings that game is made with. It works as platformer2's does
// (website-platformer2.ts, kiosk-platformer2.ts):
//   - a website game when SPARKADE_SHOOTER2_GENERATION and
//     SPARKADE_SHOOTER2_REPLACE_SHOOTER are both on;
//   - a kiosk's game when SPARKADE_SHOOTER2_GENERATION and
//     SPARKADE_SHOOTER2_KIOSKS are both on and the kiosk that sent the job
//     says it can play `shooter2`.
// Off (the default), a Shooter is made exactly as before; nothing a visitor or
// a kiosk sends or shows changes either way.
//
// The settings are resolved once, when the job is admitted, and stored in the
// job's own config, so every pass of it decides the same whatever is deployed
// meanwhile. Without the painter's key there is no shooter2 game at all (its
// ship and enemies are paintings), so the request stays a shooter; without the
// music key the game gets composed music.
import type { CloudGenerationInput, SparkadeConfig } from '@sparkade/shared';
import { defaultConfig } from '@sparkade/server/storage/config';
import {
  SHOOTER2_ARCHETYPE,
  resolvedShooter2Settings,
  shooter2ForKiosks,
  shooter2ReplacesShooter,
} from '@sparkade/server/pipeline/shooter2-settings';
import { falMusicKey } from '@sparkade/server/providers/fal-music';

type Env = Record<string, string | undefined>;

/** The config a shooter2 job is admitted with here when `on` says it is one,
 * or null. A setting this host does not understand is logged and read as off,
 * rather than stopping every game from being created. */
function hostedConfig(
  who: 'website games' | 'kiosk games',
  on: (config: SparkadeConfig, env: Env) => boolean,
  env: Env,
): SparkadeConfig | null {
  const config = defaultConfig();
  try {
    if (!on(config, env)) return null;
    const settings = resolvedShooter2Settings(config, env);
    const music =
      env.SPARKADE_PROVIDER === 'mock' || falMusicKey(env) ? settings.music : 'composed';
    return { ...config, shooter2: { ...settings, music } };
  } catch (error) {
    console.error(
      `shooter2 is off for ${who}: a setting is not valid:`,
      error instanceof Error ? error.message : error,
    );
    return null;
  }
}

/** The config a website Shooter job runs with when it is made as a shooter2
 * game, or null when it is made as a shooter. */
export function websiteShooter2Config(env: Env = process.env): SparkadeConfig | null {
  return hostedConfig('website games', shooter2ReplacesShooter, env);
}

/** The config a kiosk's job runs with when it is made as a shooter2 game, or
 * null when it is made as the type it asked for. */
export function kioskShooter2Config(
  job: Pick<CloudGenerationInput, 'requestedArchetype' | 'playableArchetypes'>,
  env: Env = process.env,
): SparkadeConfig | null {
  if (job.requestedArchetype !== 'shooter') return null;
  if (!job.playableArchetypes?.includes(SHOOTER2_ARCHETYPE)) return null;
  return hostedConfig('kiosk games', shooter2ForKiosks, env);
}

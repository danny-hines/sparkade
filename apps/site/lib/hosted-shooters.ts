// When a Shooter request is made as a shooter2 game on this deployment, an
// H-Shooter request as an hshooter2 game, a Fighter request as a fighter2 game,
// a Racing request as a racing2 game, an Adventure request as an adventure2 game,
// and the settings that game is made with. It works as platformer2's does
// (website-platformer2.ts, kiosk-platformer2.ts), with a set of switches for each
// type (SPARKADE_SHOOTER2_*, SPARKADE_HSHOOTER2_*, SPARKADE_FIGHTER2_*,
// SPARKADE_RACING2_*, SPARKADE_ADVENTURE2_*):
//   - a website game when _GENERATION and _REPLACE_SHOOTER (for hshooter2,
//     _REPLACE_HSHOOTER; for fighter2, _REPLACE_FIGHTER; for racing2,
//     _REPLACE_RACING; for adventure2, _REPLACE_ADVENTURE) are both on;
//   - a kiosk's game when _GENERATION and _KIOSKS are both on and the kiosk
//     that sent the job says it can play the type.
// Off (the default), a game is made exactly as before; nothing a visitor or a
// kiosk sends or shows changes either way.
//
// The settings are resolved once, when the job is admitted, and stored in the
// job's own config, so every pass of it decides the same whatever is deployed
// meanwhile. Without the painter's key there is no such game at all (everything
// in it is a painting), so the request stays what it was; without the
// music key the game gets composed music.
import {
  RACING2_CREATURES,
  RACING2_PLANES,
  RACING2_TAILORED,
  type CloudGenerationInput,
  type SparkadeConfig,
} from '@sparkade/shared';
import { defaultConfig } from '@sparkade/server/storage/config';
import {
  FIGHTER2_ARCHETYPE,
  fighter2ForKiosks,
  fighter2ReplacesFighter,
  resolvedFighter2Settings,
} from '@sparkade/server/pipeline/fighter2-settings';
import {
  ADVENTURE2_ARCHETYPE,
  adventure2ForKiosks,
  adventure2ReplacesAdventure,
  resolvedAdventure2Settings,
} from '@sparkade/server/pipeline/adventure2-settings';
import {
  HSHOOTER2_ARCHETYPE,
  hshooter2ForKiosks,
  hshooter2ReplacesHShooter,
  resolvedHShooter2Settings,
} from '@sparkade/server/pipeline/hshooter2-settings';
import {
  RACING2_ARCHETYPE,
  racing2ForKiosks,
  racing2ReplacesRacing,
  resolvedRacing2Settings,
} from '@sparkade/server/pipeline/racing2-settings';
import {
  SHOOTER2_ARCHETYPE,
  resolvedShooter2Settings,
  shooter2ForKiosks,
  shooter2ReplacesShooter,
} from '@sparkade/server/pipeline/shooter2-settings';
import { v2ArtConfig } from '@sparkade/server/pipeline/v2-archetypes';
import { falMusicKey } from '@sparkade/server/providers/fal-music';

type Env = Record<string, string | undefined>;
type KioskJob = Pick<
  CloudGenerationInput,
  'requestedArchetype' | 'playableArchetypes' | 'opensEarly'
>;
type Switch = (config: SparkadeConfig, env: Env) => boolean;

/** A painted V2 type, the type asked for that it is made of, and its
 * switches. */
const PAINTED = [
  {
    archetype: SHOOTER2_ARCHETYPE,
    of: 'shooter',
    replaces: shooter2ReplacesShooter as Switch,
    forKiosks: shooter2ForKiosks as Switch,
    settings: resolvedShooter2Settings,
  },
  {
    archetype: HSHOOTER2_ARCHETYPE,
    of: 'hshooter',
    replaces: hshooter2ReplacesHShooter as Switch,
    forKiosks: hshooter2ForKiosks as Switch,
    settings: resolvedHShooter2Settings,
  },
  {
    archetype: FIGHTER2_ARCHETYPE,
    of: 'fighter',
    replaces: fighter2ReplacesFighter as Switch,
    forKiosks: fighter2ForKiosks as Switch,
    settings: resolvedFighter2Settings,
  },
  {
    archetype: RACING2_ARCHETYPE,
    of: 'racing',
    replaces: racing2ReplacesRacing as Switch,
    forKiosks: racing2ForKiosks as Switch,
    settings: resolvedRacing2Settings,
  },
  {
    archetype: ADVENTURE2_ARCHETYPE,
    of: 'adventure',
    replaces: adventure2ReplacesAdventure as Switch,
    forKiosks: adventure2ForKiosks as Switch,
    settings: resolvedAdventure2Settings,
  },
] as const;

/** What a job is made as here instead of what it asks for, and the config it
 * is admitted with. */
export interface PaintedHere {
  archetype: (typeof PAINTED)[number]['archetype'];
  config: SparkadeConfig;
}

/** The painted game a request for `asked` is made as when `on` says so, or
 * null. `opensEarly`: the types whoever asks can open before they are finished.
 * A setting this host does not understand is logged and read as off,
 * rather than stopping every game from being created. */
function paintedHere(
  asked: string | undefined,
  who: 'website games' | 'kiosk games',
  on: (painted: (typeof PAINTED)[number]) => Switch | null,
  opensEarly: readonly string[],
  env: Env,
): PaintedHere | null {
  const painted = PAINTED.find(({ of }) => of === asked);
  const enabled = painted && on(painted);
  if (!enabled) return null;
  const { archetype } = painted;
  const config = defaultConfig();
  try {
    if (!enabled(config, env)) return null;
    const settings = painted.settings(config, env);
    const music =
      env.SPARKADE_PROVIDER === 'mock' || falMusicKey(env) ? settings.music : 'composed';
    const early =
      'openEarly' in settings
        ? { openEarly: settings.openEarly && opensEarly.includes(archetype) }
        : {};
    const made = { ...config, [archetype]: { ...settings, music, ...early } };
    // Its pictures all come from its own painter, whatever a pass or a retry of
    // this job finds deployed later.
    return { archetype, config: v2ArtConfig(archetype, made, {}) };
  } catch (error) {
    console.error(
      `${archetype} is off for ${who}: a setting is not valid:`,
      error instanceof Error ? error.message : error,
    );
    return null;
  }
}

/** The painted game a website job is made as, or null when it is made as the
 * type it asked for. The website shows a game once it is finished. */
export const websitePainted = (
  archetype: string | undefined,
  env: Env = process.env,
): PaintedHere | null =>
  paintedHere(archetype, 'website games', ({ replaces }) => replaces, [], env);

/** The painted game a kiosk's job is made as, or null when it is made as the
 * type it asked for. */
export function kioskPainted(job: KioskJob, env: Env = process.env): PaintedHere | null {
  const can = (id: string) => !!job.playableArchetypes?.includes(id);
  const here = paintedHere(
    job.requestedArchetype,
    'kiosk games',
    ({ archetype, forKiosks }) => (can(archetype) ? forKiosks : null),
    job.opensEarly ?? [],
    env,
  );
  if (here?.archetype !== RACING2_ARCHETYPE) return here;
  // A build from before these plays racing2 games all the same.
  const without = {
    ...(can(RACING2_PLANES) ? {} : { planes: false }),
    ...(can(RACING2_TAILORED) ? {} : { tailored: false }),
    ...(can(RACING2_CREATURES) ? {} : { creatures: false }),
  };
  const { config } = here;
  return { ...here, config: { ...config, racing2: { ...config.racing2, ...without } } };
}

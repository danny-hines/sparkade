// When a kiosk's Platformer job is made as a platformer2 game.
//
// Three things must all hold, or the job is made exactly as before:
//   - the job asks for `platformer`;
//   - the kiosk that sent it says it can play `platformer2`
//     (`playableArchetypes`, sent with every job by kiosk builds that can
//     install and play one; an older kiosk sends no list);
//   - this deployment has SPARKADE_PLATFORMER2_GENERATION and
//     SPARKADE_PLATFORMER2_KIOSKS both on.
//
// Nothing the kiosk shows or sends changes: its Platformer card still asks
// for `platformer`, and the bundle that comes back says `platformer2`, which
// that kiosk has already said it can run.
//
// The settings are resolved once, when the job is admitted, and stored in the
// job's own config, fitted to this host as a website game's are
// (website-platformer2.ts): a key this deployment lacks falls back now.
//
// SPARKADE_PLATFORMER2_OPEN_EARLY (off by default) offers the game to the
// kiosk as soon as its first level is whole (snapshot `early`), while the rest
// is still being made. A kiosk build that does not know the offer ignores it
// and installs the finished game as before.
//
// The website's switch (SPARKADE_PLATFORMER2_REPLACE_PLATFORMER) is separate,
// so the website and the kiosks can be turned on one at a time.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { CloudGenerationInput, SparkadeConfig } from '@sparkade/shared';
import { GenerationRunner } from '@sparkade/server/pipeline/runner';
import { JobState, type PipelineState } from '@sparkade/server/pipeline/job-state';
import { collectFiles } from '@sparkade/server/pipeline/durable-pass';
import { isPlayableArchetypeList } from '@sparkade/server/pipeline/cloud-input';
import {
  PLATFORMER2_ARCHETYPE,
  platformer2ForKiosks,
} from '@sparkade/server/pipeline/platformer2-settings';
import { GameFiles } from '@sparkade/server/storage/files';
import { defaultConfig } from '@sparkade/server/storage/config';
import { SseHub } from '@sparkade/server/pipeline/sse';
import { kioskPainted } from './hosted-shooters';
import { hostedPlatformer2Config, hostedPlatformer2Settings } from './website-platformer2';

type Env = Record<string, string | undefined>;

/** The config a kiosk's job runs with when it is made as a platformer2 game,
 * or null when it is made as the type it asked for. A switch value this host
 * does not understand is logged and read as off. */
export function kioskPlatformer2Config(
  job: Pick<CloudGenerationInput, 'requestedArchetype' | 'playableArchetypes'>,
  env: Env = process.env,
): SparkadeConfig | null {
  if (job.requestedArchetype !== 'platformer') return null;
  if (!job.playableArchetypes?.includes(PLATFORMER2_ARCHETYPE)) return null;
  const config = defaultConfig();
  try {
    if (!platformer2ForKiosks(config, env)) return null;
  } catch (error) {
    console.error(
      'platformer2 is off for kiosk games: a setting is not valid:',
      error instanceof Error ? error.message : error,
    );
    return null;
  }
  const settings = hostedPlatformer2Settings(config, env, 'kiosk games');
  if (!settings) return null;
  const hosted = hostedPlatformer2Config(config, settings, env);
  return { ...hosted, platformer2: { ...hosted.platformer2, openEarly: settings.openEarly } };
}

/** The `playable` value of a kiosk's estimate request (its job list, joined
 * with commas) as a list, or undefined when it is absent or malformed. */
export function playableFromQuery(value: string | null): string[] | undefined {
  if (!value) return undefined;
  const list = value.split(',');
  return isPlayableArchetypeList(list) ? list : undefined;
}

/** A kiosk game's job as it is first saved: its state (with the config and
 * prices every pass of it will use) and its files (the photo). No provider
 * work and no database. A Platformer job from a kiosk that can play
 * platformer2 asks for `platformer2` while that switch is on, and a Shooter,
 * H-Shooter, Fighter, Racing or Adventure job for `shooter2`, `hshooter2`,
 * `fighter2`, `racing2` or `adventure2` the same way (hosted-shooters.ts); the
 * creation brief, which is what the design model reads, still says platformer,
 * shooter, hshooter, fighter, racing or adventure. */
export function newKioskJob(
  input: CloudGenerationInput,
  photo?: Buffer,
  env: Env = process.env,
): { state: PipelineState; files: Record<string, string> } {
  const platformer2 = kioskPlatformer2Config(input, env);
  const painted = kioskPainted(input, env);
  const config = platformer2 ?? painted?.config ?? defaultConfig();
  const dir = mkdtempSync(join(tmpdir(), 'sparkade-new-'));
  const db = new JobState();
  db.state.config = config;
  try {
    const runner = new GenerationRunner(
      db,
      new GameFiles(dir),
      { get: () => config },
      new SseHub(),
    );
    runner.createJob(
      {
        ...input,
        ...(platformer2 ? { requestedArchetype: PLATFORMER2_ARCHETYPE } : {}),
        ...(painted ? { requestedArchetype: painted.archetype } : {}),
        photo,
      },
      { defer: true },
    );
    return { state: db.state, files: collectFiles(dir) };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

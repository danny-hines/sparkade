// The shooter2 switch: whether this server makes the V2 vertical shooter, and
// how. Each setting is read through ONE function here so every check (POST
// /api/games, the runner, startup validation, the cloud host) agrees.
//
// | setting              | config.json path        | environment (wins)               | default               |
// | -------------------- | ----------------------- | -------------------------------- | --------------------- |
// | generation on/off    | shooter2.generation     | SPARKADE_SHOOTER2_GENERATION     | off                   |
// | Shooter makes one    | shooter2.replaceShooter | SPARKADE_SHOOTER2_REPLACE_SHOOTER | off                  |
// | kiosks get one (cloud) | none: environment only | SPARKADE_SHOOTER2_KIOSKS        | off                   |
// | painter              | shooter2.imageModel     | SPARKADE_SHOOTER2_IMAGE_MODEL    | meta:muse-image-2.0   |
// | music                | shooter2.music          | SPARKADE_SHOOTER2_MUSIC          | generated             |
//
// They work as platformer2's do (platformer2-settings.ts): with generation off
// `shooter2` is an unknown id everywhere; it never joins ARCHETYPE_IDS, so
// nothing offers it; `replaceShooter` turns a local request for `shooter` into
// one; the website and the kiosks are switched on one at a time.
//
// There is no way to make one without its painter: the ship, the enemies and
// the boss are all paintings. So the switch counts as off while the painter's
// key is missing (`shooter2Ready`), and a Shooter request stays a shooter.
import type { SparkadeConfig } from '@sparkade/shared';
import {
  imageEditKeySet,
  imageEditTakesReferences,
  parseImageEditModel,
  type ImageEditModel,
} from '../providers/image-edit';
import { nonEmpty, onOff } from './platformer2-settings';

type Env = Record<string, string | undefined>;
type Shooter2Config = Pick<SparkadeConfig, 'shooter2'>;

export const SHOOTER2_ARCHETYPE = 'shooter2' as const;

/** Whether this server may generate `shooter2` games. Throws on a value that
 * is neither on nor off. */
export function shooter2GenerationEnabled(config: Shooter2Config, env: Env = process.env): boolean {
  return onOff(
    env.SPARKADE_SHOOTER2_GENERATION,
    'SPARKADE_SHOOTER2_GENERATION',
    config.shooter2?.generation,
    'shooter2.generation',
  );
}

/** Whether generation is on and the painter can be reached. */
export function shooter2Ready(config: Shooter2Config, env: Env = process.env): boolean {
  return (
    shooter2GenerationEnabled(config, env) &&
    (env.SPARKADE_PROVIDER === 'mock' || imageEditKeySet(shooter2ImageModel(config, env), env))
  );
}

/** Whether a request for `shooter` is made as a shooter2 game here. */
export function shooter2ReplacesShooter(config: Shooter2Config, env: Env = process.env): boolean {
  const replace = onOff(
    env.SPARKADE_SHOOTER2_REPLACE_SHOOTER,
    'SPARKADE_SHOOTER2_REPLACE_SHOOTER',
    config.shooter2?.replaceShooter,
    'shooter2.replaceShooter',
  );
  return replace && shooter2Ready(config, env);
}

/** Whether a cloud host makes a kiosk's shooter as a shooter2 game, for a
 * kiosk that says it can play one. */
export function shooter2ForKiosks(config: Shooter2Config, env: Env = process.env): boolean {
  const kiosks = onOff(
    env.SPARKADE_SHOOTER2_KIOSKS,
    'SPARKADE_SHOOTER2_KIOSKS',
    undefined,
    'SPARKADE_SHOOTER2_KIOSKS',
  );
  return kiosks && shooter2Ready(config, env);
}

export const DEFAULT_SHOOTER2_IMAGE_MODEL = 'meta:muse-image-2.0';

/** The model that paints a shooter2 game. The roll sheet, the cards and the
 * wrecks are painted over one picture while looking at another, so it must be
 * one that takes several. */
export function shooter2ImageModel(config: Shooter2Config, env: Env = process.env): ImageEditModel {
  const fromEnv = nonEmpty(env.SPARKADE_SHOOTER2_IMAGE_MODEL);
  const value = fromEnv ?? config.shooter2?.imageModel ?? DEFAULT_SHOOTER2_IMAGE_MODEL;
  const name = fromEnv ? 'SPARKADE_SHOOTER2_IMAGE_MODEL' : 'shooter2.imageModel';
  if (typeof value !== 'string')
    throw new Error(`${name} must be a string (got ${JSON.stringify(value)})`);
  let model: ImageEditModel;
  try {
    model = parseImageEditModel(value);
  } catch (error) {
    throw new Error(`${name}: ${error instanceof Error ? error.message : String(error)}`);
  }
  if (!imageEditTakesReferences(model))
    throw new Error(`${name}: ${model.id} takes one picture at a time; shooter2 needs several`);
  return model;
}

export const SHOOTER2_MUSIC_MODES = ['composed', 'generated'] as const;
export type Shooter2MusicMode = (typeof SHOOTER2_MUSIC_MODES)[number];

/** Whether a shooter2 game gets recorded music. */
export function shooter2Music(config: Shooter2Config, env: Env = process.env): Shooter2MusicMode {
  const fromEnv = nonEmpty(env.SPARKADE_SHOOTER2_MUSIC);
  const value = fromEnv ?? config.shooter2?.music ?? 'generated';
  if (!(SHOOTER2_MUSIC_MODES as readonly unknown[]).includes(value))
    throw new Error(
      `${fromEnv ? 'SPARKADE_SHOOTER2_MUSIC' : 'shooter2.music'} must be one of ${SHOOTER2_MUSIC_MODES.join(', ')} (got ${JSON.stringify(value)})`,
    );
  return value as Shooter2MusicMode;
}

/** Every setting as it stands now, for a job that must decide the same in
 * every pass (a cloud job keeps these in its own config). */
export function resolvedShooter2Settings(
  config: Shooter2Config,
  env: Env = process.env,
): NonNullable<SparkadeConfig['shooter2']> {
  return {
    generation: shooter2GenerationEnabled(config, env),
    replaceShooter: shooter2ReplacesShooter(config, env),
    imageModel: shooter2ImageModel(config, env).id,
    music: shooter2Music(config, env),
  };
}

/** Reads every setting once so a bad value stops the server at start with a
 * clear message instead of failing a request later. */
export function assertShooter2Settings(config: Shooter2Config, env: Env = process.env): void {
  resolvedShooter2Settings(config, env);
  shooter2ForKiosks(config, env);
}

/** True for a job that asked for shooter2: designed as a shooter, then
 * painted, and stored as shooter2. */
export function makesShooter2(job: { requestedArchetype?: string }): boolean {
  return job.requestedArchetype === SHOOTER2_ARCHETYPE;
}

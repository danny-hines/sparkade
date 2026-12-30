// The switches of the painted V2 games: whether this server makes one, and
// how. Each setting is read through ONE function here so every check (POST
// /api/games, the runner, startup validation, the cloud host) agrees. The
// tables of settings are in shooter2-settings.ts, hshooter2-settings.ts and
// fighter2-settings.ts, racing2-settings.ts and adventure2-settings.ts.
//
// They work as platformer2's do (platformer2-settings.ts): with generation off
// the type is an unknown id everywhere; it never joins ARCHETYPE_IDS, so
// nothing offers it; the replace switch turns a local request for the type it
// is designed as into one; the website and the kiosks are switched on one at a
// time.
//
// There is no way to make one without its painter: whoever is in it is a
// painting. So the switch counts as off while the painter's
// key is missing (`ready`), and the request stays what it was. The painter makes
// every picture of one, a backup the older way included (v2ArtConfig in
// v2-archetypes.ts).
import type { SparkadeConfig } from '@sparkade/shared';
import {
  imageEditKeySet,
  imageEditTakesReferences,
  parseImageEditModel,
  type ImageEditModel,
} from '../providers/image-edit';
import { nonEmpty, onOff } from './platformer2-settings';

type Env = Record<string, string | undefined>;
type Painted2 = 'shooter2' | 'hshooter2' | 'fighter2' | 'racing2' | 'adventure2';

export const DEFAULT_PAINTER = 'meta:muse-image-2.0';
export const PAINTED_MUSIC_MODES = ['composed', 'generated'] as const;
export type PaintedMusicMode = (typeof PAINTED_MUSIC_MODES)[number];

export function paintedSettings<
  Id extends Painted2,
  Replace extends keyof NonNullable<SparkadeConfig[Id]> & string,
>(id: Id, replace: Replace, { canOpenEarly = false }: { canOpenEarly?: boolean } = {}) {
  type Config = Pick<SparkadeConfig, Id>;
  type Settings = NonNullable<SparkadeConfig[Id]>;
  const name = id.toUpperCase();
  const names = {
    generation: `SPARKADE_${name}_GENERATION`,
    replace: `SPARKADE_${name}_REPLACE_${replace.replace(/^replace/, '').toUpperCase()}`,
    kiosks: `SPARKADE_${name}_KIOSKS`,
    imageModel: `SPARKADE_${name}_IMAGE_MODEL`,
    music: `SPARKADE_${name}_MUSIC`,
    openEarly: `SPARKADE_${name}_OPEN_EARLY`,
  };
  const given = (config: Config, key: string): unknown =>
    (config[id] as Record<string, unknown> | undefined)?.[key];

  /** Whether this server may generate such games. Throws on a value that is
   * neither on nor off. */
  const generationEnabled = (config: Config, env: Env = process.env): boolean =>
    onOff(
      env[names.generation],
      names.generation,
      given(config, 'generation') as boolean | undefined,
      `${id}.generation`,
    );

  /** The model that paints one. The cards and the wrecks are painted over one
   * picture while looking at another, so it must be one that takes several. */
  const imageModel = (config: Config, env: Env = process.env): ImageEditModel => {
    const fromEnv = nonEmpty(env[names.imageModel]);
    const value = fromEnv ?? given(config, 'imageModel') ?? DEFAULT_PAINTER;
    const from = fromEnv ? names.imageModel : `${id}.imageModel`;
    if (typeof value !== 'string')
      throw new Error(`${from} must be a string (got ${JSON.stringify(value)})`);
    let model: ImageEditModel;
    try {
      model = parseImageEditModel(value);
    } catch (error) {
      throw new Error(`${from}: ${error instanceof Error ? error.message : String(error)}`);
    }
    if (!imageEditTakesReferences(model))
      throw new Error(`${from}: ${model.id} takes one picture at a time; ${id} needs several`);
    return model;
  };

  /** Whether generation is on and the painter can be reached. */
  const ready = (config: Config, env: Env = process.env): boolean =>
    generationEnabled(config, env) &&
    (env.SPARKADE_PROVIDER === 'mock' || imageEditKeySet(imageModel(config, env), env));

  /** Whether a request for the type it is designed as is made as one here. */
  const replaces = (config: Config, env: Env = process.env): boolean =>
    onOff(
      env[names.replace],
      names.replace,
      given(config, replace) as boolean | undefined,
      `${id}.${replace}`,
    ) && ready(config, env);

  /** Whether a cloud host makes a kiosk's request as one, for a kiosk that
   * says it can play it. */
  const forKiosks = (config: Config, env: Env = process.env): boolean =>
    onOff(env[names.kiosks], names.kiosks, undefined, names.kiosks) && ready(config, env);

  /** Whether its games get recorded music. */
  const music = (config: Config, env: Env = process.env): PaintedMusicMode => {
    const fromEnv = nonEmpty(env[names.music]);
    const value = fromEnv ?? given(config, 'music') ?? 'generated';
    if (!(PAINTED_MUSIC_MODES as readonly unknown[]).includes(value))
      throw new Error(
        `${fromEnv ? names.music : `${id}.music`} must be one of ${PAINTED_MUSIC_MODES.join(', ')} (got ${JSON.stringify(value)})`,
      );
    return value as PaintedMusicMode;
  };

  /** Whether its games are marked ready once their first level can be played,
   * with the rest made while it is. A cloud host offers one that way only to a
   * kiosk that says it can open it (`CloudGenerationInput.opensEarly`). */
  const opensEarly = (config: Config, env: Env = process.env): boolean =>
    canOpenEarly &&
    onOff(
      env[names.openEarly],
      names.openEarly,
      given(config, 'openEarly') as boolean | undefined,
      `${id}.openEarly`,
    );

  /** Every setting as it stands now, for a job that must decide the same in
   * every pass (a cloud job keeps these in its own config). */
  const resolved = (config: Config, env: Env = process.env): Settings =>
    ({
      generation: generationEnabled(config, env),
      [replace]: replaces(config, env),
      imageModel: imageModel(config, env).id,
      music: music(config, env),
      ...(canOpenEarly ? { openEarly: opensEarly(config, env) } : {}),
    }) as Settings;

  /** Reads every setting once so a bad value stops the server at start with a
   * clear message instead of failing a request later. */
  const assertValid = (config: Config, env: Env = process.env): void => {
    resolved(config, env);
    forKiosks(config, env);
  };

  return {
    generationEnabled,
    imageModel,
    ready,
    replaces,
    forKiosks,
    music,
    opensEarly,
    resolved,
    assertValid,
  };
}

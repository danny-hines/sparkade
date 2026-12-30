// The platformer2 switch: its server settings, each read through ONE
// function here so every check (POST /api/games, the runner, startup
// validation, scripts/platformer2-hero-lab.mts) agrees. The estimate route
// never accepts the id `platformer2`; it reads only `replacePlatformer`, to
// price a Platformer request as the platformer2 job it will become.
//
// | setting                | config.json path            | environment (wins)                 | default    |
// | ---------------------- | --------------------------- | ---------------------------------- | ---------- |
// | generation on/off      | platformer2.generation      | SPARKADE_PLATFORMER2_GENERATION    | off        |
// | Platformer makes one   | platformer2.replacePlatformer | SPARKADE_PLATFORMER2_REPLACE_PLATFORMER | off   |
// | kiosks get one (cloud) | none: environment only      | SPARKADE_PLATFORMER2_KIOSKS        | off        |
// | open at level 1        | platformer2.openEarly       | SPARKADE_PLATFORMER2_OPEN_EARLY    | off        |
// | music                  | platformer2.music           | SPARKADE_PLATFORMER2_MUSIC         | generated  |
// | text model             | platformer2.textModel       | SPARKADE_PLATFORMER2_TEXT_MODEL    | none       |
// | hero pipeline id       | platformer2.headPipeline    | SPARKADE_PLATFORMER2_HEAD_PIPELINE | sheet-repaint |
// | hero image model       | platformer2.heroImageModel  | SPARKADE_PLATFORMER2_HERO_IMAGE_MODEL | google:gemini-nano-banana-3 |
// | hero style             | platformer2.heroStyle       | SPARKADE_PLATFORMER2_HERO_STYLE    | the model's |
// | player body library    | platformer2.bodyLibrary     | SPARKADE_BODY_LIBRARY              | none       |
// | shaped ground          | platformer2.shapedGround    | SPARKADE_PLATFORMER2_SHAPED_GROUND | off        |
// | terrain                | platformer2.terrain         | SPARKADE_PLATFORMER2_TERRAIN       | tiles      |
// | terrain image model    | platformer2.terrainImageModel | SPARKADE_PLATFORMER2_TERRAIN_IMAGE_MODEL | google:gemini-nano-banana-3 |
// | terrain picture size   | platformer2.terrainImageSize | SPARKADE_PLATFORMER2_TERRAIN_IMAGE_SIZE | 2K   |
// | backdrops              | platformer2.backdrops       | SPARKADE_PLATFORMER2_BACKDROPS     | pixel      |
// | spriteStyle            | platformer2.spriteStyle     | SPARKADE_PLATFORMER2_SPRITE_STYLE  | pixel      |
// | art image model        | platformer2.artImageModel   | SPARKADE_PLATFORMER2_ART_IMAGE_MODEL | meta:muse-image-2.0 when painted |
//
// Like SPARKADE_PROVIDER over `stages.*.provider`, a non-empty environment
// variable overrides the config value; an empty one is ignored. Set the config
// with `sparkade config set platformer2.generation true` and restart.
//
// With generation OFF (the default) `platformer2` is just an unknown archetype
// id everywhere. With it ON, local generation accepts `requestedArchetype=
// platformer2`; a kiosk's request to cloud generation for that id is still
// refused.
// `platformer2` never joins ARCHETYPE_IDS, so the kiosk's menu, "surprise me"
// and the website never offer it.
// With `replacePlatformer` ON as well, a local request for `platformer` (the
// menu's Platformer type, "surprise me" landing on it) is made as a
// platformer2 game; nothing a client sends or shows changes. It does nothing
// while generation is off, and nothing for a kiosk in cloud generation mode.
// The website reads the same two switches from its own environment: with
// both on, a Platformer game created there is made as a platformer2 game by
// cloud generation (apps/site/lib/website-platformer2.ts).
// A cloud host reads one more, from its environment only:
// SPARKADE_PLATFORMER2_KIOSKS. With it and generation on, a kiosk's Platformer
// job is made as a platformer2 game when that kiosk says it can play one
// (`playableArchetypes` on the job, apps/site/lib/kiosk-platformer2.ts). A
// kiosk that sends no list, or a list without `platformer2`, gets a platformer
// as before. It is separate from `replacePlatformer`, so the website and the
// kiosks can be switched on one at a time.
// With `openEarly` ON, a platformer2 game is marked ready as soon as its hero
// and level 1 art exist; the later levels, the boss, the ending pictures and
// any art still missing are finished in the background and copied into the
// stored game as they land (see "open early" in pipeline/runner.ts). A kiosk's
// cloud job does the same when its host has this on: the kiosk installs the
// game once level 1 is whole, with the hero and the enemies as they are by
// then, and each later or better piece as it is made. A website
// game is published whole whatever this says.
// With `music` at `generated` (the default since 2026-12-12), a platformer2
// game also gets a recorded level theme and boss theme from a music model
// (pipeline/platformer2-music.ts, needs FAL_KEY); `composed` plays the spec's
// note data only. Without FAL_KEY the game plays its composed music.
// With `textModel` set to a model id, a platformer2 job writes its levels,
// entities and composed music with that model, on each stage's own provider;
// the design, repair and review stages, and every other job, keep `stages.*`.
//
// How the hero is drawn is two separate choices, each a registry that takes
// new entries without touching the other: `headPipeline` is the approach
// (assets/character-pipelines/index.ts) and `heroImageModel` is the model
// that makes the approach's image edits (providers/image-edit.ts): Nano
// Banana 3 from Google by default since 2026-12-12 (needs GEMINI_API_KEY; the
// player's photo is sent to Google), or `server` for the server's own image
// model, which also draws the hero when the key is missing.
// `meta:muse-image-2.0` (Meta's Model API, META_API_KEY, a cent a picture)
// takes several pictures an edit, so a hero redrawn whole is sent each pose
// board together with its full model sheet and the player's photo; a model
// that takes one picture gets the board alone, as before.
// `heroStyle` is how a hero redrawn whole (`sheet-repaint`) is rendered:
// `pixel` (16-bit pixel art) or `painted` (a hand-painted illustration, to go
// with painted ground and backdrops). Left unset, the hero image model's
// profile decides (pipeline/image-model-profiles.ts): choosing a model brings
// what was tuned for it, and this setting is there to overrule it.
// With `shapedGround` ON, each horizontal level's sections stand at different
// heights (pipeline/platformer2-relief.ts): the same encounters on terraced
// ground instead of one flat floor. It costs nothing and needs no key.
// With `terrain` at `painted`, each horizontal level's ground and platforms
// are also painted as one picture by `terrainImageModel` (one image edit a
// level, pipeline/platformer2-terrain.ts) and drawn in place of the tile art;
// a level whose painting fails its checks, a tower level and the boss arena
// keep their tiles. Without the model's key every level keeps its tiles.
// `terrainImageSize` is the picture asked for: `2K` (about 7 cents a level,
// 36 pixels a tile on a 144-tile level) or `4K` (about 13 cents, 72 pixels).
// With `backdrops` at `painted`, the four background plates are painted (not
// pixel art) as 4:1 panoramas of far scenery by the server's image model, at
// the price of the pixel plates, stored at the painted ground's density; the
// game stretches them, scrolls them over the whole level and does not darken
// them (assets/platformer-backdrop.ts).
import { DEFAULT_IMAGE_MODEL_PROFILE, imageModelProfile } from './image-model-profiles';
import { resolve } from 'node:path';
import type { PriceRow, RuntimeArchetypeId, SparkadeConfig, StageName } from '@sparkade/shared';
import { DEFAULT_PRICING } from '@sparkade/shared';
import {
  CHARACTER_PIPELINE_IDS,
  HERO_STYLES,
  type HeroStyle,
} from '../assets/character-pipelines/index';
import {
  imageEditExpectedCost,
  parseImageEditModel,
  type ImageEditModel,
} from '../providers/image-edit';
import { TERRAIN_SIZE_IDS, type TerrainSize } from './platformer2-terrain';
import { SPRITE_STYLES, type SpriteStyle } from '../assets/sprite-style';

type Env = Record<string, string | undefined>;
type Platformer2Config = Pick<SparkadeConfig, 'platformer2'>;

export const PLATFORMER2_ARCHETYPE = 'platformer2' as const;

/** Known hero head pipeline ids. The registry in
 * `assets/character-pipelines/index.ts` is the source of truth. */
export const HEAD_PIPELINE_IDS: readonly string[] = CHARACTER_PIPELINE_IDS;
/** `sheet-repaint` since 2026-12-08: the hero is drawn once as a model sheet
 * and a plain mannequin body is redrawn as that hero in every frame. The
 * registry's own default (`head-edit`, the player's head on a costumed
 * library body) is what the lab scripts use, and stays selectable here. */
export const DEFAULT_HEAD_PIPELINE: string = 'sheet-repaint';

export const nonEmpty = (value: string | undefined): string | undefined =>
  value !== undefined && value.trim() !== '' ? value.trim() : undefined;

/** One on/off setting: a non-empty environment value (1/0/true/false) wins,
 * else the config value (a boolean), else off. Throws on anything else. */
export function onOff(
  fromEnvRaw: string | undefined,
  envName: string,
  value: unknown,
  configPath: string,
): boolean {
  const fromEnv = nonEmpty(fromEnvRaw);
  if (fromEnv !== undefined) {
    const v = fromEnv.toLowerCase();
    if (v === '1' || v === 'true') return true;
    if (v === '0' || v === 'false') return false;
    throw new Error(`${envName} must be 1, 0, true or false (got "${fromEnv}")`);
  }
  if (value === undefined || value === null) return false;
  if (typeof value !== 'boolean')
    throw new Error(`${configPath} must be true or false (got ${JSON.stringify(value)})`);
  return value;
}

/** Whether this server may generate `platformer2` games. Off unless
 * `SPARKADE_PLATFORMER2_GENERATION` is 1/true, or it is unset and
 * `platformer2.generation` is `true`. Throws on a value that is neither. */
export function platformer2GenerationEnabled(
  config: Platformer2Config,
  env: Env = process.env,
): boolean {
  return onOff(
    env.SPARKADE_PLATFORMER2_GENERATION,
    'SPARKADE_PLATFORMER2_GENERATION',
    config.platformer2?.generation,
    'platformer2.generation',
  );
}

/** Whether a local request for `platformer` is made as a platformer2 game.
 * Needs both `platformer2.replacePlatformer` (env
 * `SPARKADE_PLATFORMER2_REPLACE_PLATFORMER`) and generation on; either one off
 * leaves a Platformer request exactly as it is today. Throws on a bad value
 * of either setting. */
export function platformer2ReplacesPlatformer(
  config: Platformer2Config,
  env: Env = process.env,
): boolean {
  const replace = onOff(
    env.SPARKADE_PLATFORMER2_REPLACE_PLATFORMER,
    'SPARKADE_PLATFORMER2_REPLACE_PLATFORMER',
    config.platformer2?.replacePlatformer,
    'platformer2.replacePlatformer',
  );
  return platformer2GenerationEnabled(config, env) && replace;
}

/** Whether a cloud host makes a kiosk's Platformer job as a platformer2 game
 * when the kiosk can play one. Needs both `SPARKADE_PLATFORMER2_KIOSKS` (the
 * environment only: a kiosk's own config never decides this) and generation
 * on. Throws on a bad value of either. */
export function platformer2ForKiosks(config: Platformer2Config, env: Env = process.env): boolean {
  const kiosks = onOff(
    env.SPARKADE_PLATFORMER2_KIOSKS,
    'SPARKADE_PLATFORMER2_KIOSKS',
    undefined,
    'platformer2.kiosks',
  );
  return platformer2GenerationEnabled(config, env) && kiosks;
}

/** Whether a platformer2 game is marked ready once its hero and level 1 art
 * exist, with the rest finished in the background. `platformer2.openEarly`
 * (env `SPARKADE_PLATFORMER2_OPEN_EARLY`), off by default. Only a platformer2
 * job reads it, so it does nothing while generation is off. */
export function platformer2OpensEarly(config: Platformer2Config, env: Env = process.env): boolean {
  return onOff(
    env.SPARKADE_PLATFORMER2_OPEN_EARLY,
    'SPARKADE_PLATFORMER2_OPEN_EARLY',
    config.platformer2?.openEarly,
    'platformer2.openEarly',
  );
}

export const PLATFORMER2_MUSIC_MODES = ['composed', 'generated'] as const;
export type Platformer2MusicMode = (typeof PLATFORMER2_MUSIC_MODES)[number];

/** `generated` since 2026-12-12, when the recorded tracks were heard in a
 * live game and preferred. */
export const DEFAULT_PLATFORMER2_MUSIC: Platformer2MusicMode = 'generated';

/** Where a platformer2 game's music comes from: `generated` (the default)
 * adds a recorded level theme and boss theme from a music model; `composed`
 * is the spec's note data alone. `SPARKADE_PLATFORMER2_MUSIC`, else
 * `platformer2.music`. Throws on any other value. */
export function platformer2Music(
  config: Platformer2Config,
  env: Env = process.env,
): Platformer2MusicMode {
  const fromEnv = nonEmpty(env.SPARKADE_PLATFORMER2_MUSIC);
  const raw: unknown = fromEnv ?? config.platformer2?.music;
  if (raw === undefined || raw === null) return DEFAULT_PLATFORMER2_MUSIC;
  if (!(PLATFORMER2_MUSIC_MODES as readonly unknown[]).includes(raw))
    throw new Error(
      `${fromEnv !== undefined ? 'SPARKADE_PLATFORMER2_MUSIC' : 'platformer2.music'} ` +
        `must be one of ${PLATFORMER2_MUSIC_MODES.join(', ')} (got ${JSON.stringify(raw)})`,
    );
  return raw as Platformer2MusicMode;
}

/** The text stages `platformer2.textModel` replaces the model of: the three
 * that were measured with a faster model on saved games (scripts/
 * text-model-lab.mts). The design keeps its own model (it writes what the
 * player reads); repair and review were not measured. */
export const PLATFORMER2_TEXT_STAGES: readonly StageName[] = ['levels', 'entities', 'music'];

/** The model id a platformer2 job uses for PLATFORMER2_TEXT_STAGES, or null
 * for each stage's own model. `SPARKADE_PLATFORMER2_TEXT_MODEL`, else
 * `platformer2.textModel`. Throws on a config value that is not a string. */
export function platformer2TextModel(
  config: Platformer2Config,
  env: Env = process.env,
): string | null {
  const fromEnv = nonEmpty(env.SPARKADE_PLATFORMER2_TEXT_MODEL);
  if (fromEnv !== undefined) return fromEnv;
  const raw: unknown = config.platformer2?.textModel;
  if (raw === undefined || raw === null) return null;
  if (typeof raw !== 'string')
    throw new Error(`platformer2.textModel must be a model id (got ${JSON.stringify(raw)})`);
  return raw.trim() || null;
}

/** The config a platformer2 job runs its text stages with: `config` itself
 * when no text model is set, else a copy whose PLATFORMER2_TEXT_STAGES rows
 * name that model (provider and reasoning effort unchanged). */
export function platformer2TextConfig(
  config: SparkadeConfig,
  env: Env = process.env,
): SparkadeConfig {
  const model = platformer2TextModel(config, env);
  if (model === null) return config;
  const stages = { ...config.stages };
  for (const stage of PLATFORMER2_TEXT_STAGES) stages[stage] = { ...stages[stage], model };
  return { ...config, stages };
}

/** Meta's published prices for the models `platformer2.textModel` is expected
 * to name: the shared table's Ember rows (Ember 1.1 is the default text model
 * since 2026-12-20). A platformer2 job with a text model adds them under its
 * own price snapshot, so a job whose config predates those rows is still
 * priced, and a `pricing` row in config.json for the same model wins. */
export const PLATFORMER2_TEXT_PRICING: Readonly<Record<string, PriceRow>> = {
  'muse-ember-1.1': DEFAULT_PRICING['muse-ember-1.1']!,
  'muse-ember-1.0': DEFAULT_PRICING['muse-ember-1.0']!,
};

/** The character pipeline id that makes the platformer2 hero's head.
 * `SPARKADE_PLATFORMER2_HEAD_PIPELINE`, else `platformer2.headPipeline`, else
 * `sheet-repaint`. Throws for an id the registry does not know. */
export function platformer2HeadPipeline(config: Platformer2Config, env: Env = process.env): string {
  const fromEnv = nonEmpty(env.SPARKADE_PLATFORMER2_HEAD_PIPELINE);
  const raw = fromEnv ?? config.platformer2?.headPipeline;
  if (raw === undefined || raw === null) return DEFAULT_HEAD_PIPELINE;
  if (typeof raw !== 'string' || !HEAD_PIPELINE_IDS.includes(raw))
    throw new Error(
      `${fromEnv !== undefined ? 'SPARKADE_PLATFORMER2_HEAD_PIPELINE' : 'platformer2.headPipeline'} ` +
        `must be one of ${HEAD_PIPELINE_IDS.join(', ')} (got ${JSON.stringify(raw)})`,
    );
  return raw;
}

/** Nano Banana 3, called at Google directly, since 2026-12-12: its animation
 * frames held the hero's outfit and face better than the server's own model
 * in live games. */
export const DEFAULT_HERO_IMAGE_MODEL = 'google:gemini-nano-banana-3';
/** The value that keeps the hero on the server's own image model. */
export const SERVER_HERO_IMAGE_MODEL = 'server';

/** The image model that makes the platformer2 hero's image edits, or null
 * for the server's own image model. `SPARKADE_PLATFORMER2_HERO_IMAGE_MODEL`,
 * else `platformer2.heroImageModel`, else DEFAULT_HERO_IMAGE_MODEL; written
 * `<provider>:<model id>`, or `server` for the server's own. Throws for a
 * value that is neither, or a provider the registry does not know. */
export function platformer2HeroImageModel(
  config: Platformer2Config,
  env: Env = process.env,
): ImageEditModel | null {
  const fromEnv = nonEmpty(env.SPARKADE_PLATFORMER2_HERO_IMAGE_MODEL);
  const raw: unknown = fromEnv ?? config.platformer2?.heroImageModel;
  if (raw === undefined || raw === null || raw === '')
    return parseImageEditModel(DEFAULT_HERO_IMAGE_MODEL);
  if (raw === SERVER_HERO_IMAGE_MODEL) return null;
  const name =
    fromEnv !== undefined ? 'SPARKADE_PLATFORMER2_HERO_IMAGE_MODEL' : 'platformer2.heroImageModel';
  if (typeof raw !== 'string')
    throw new Error(
      `${name} must be <provider>:<model id> or "server" (got ${JSON.stringify(raw)})`,
    );
  try {
    return parseImageEditModel(raw);
  } catch (error) {
    throw new Error(`${name}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

export const DEFAULT_HERO_STYLE: HeroStyle = DEFAULT_IMAGE_MODEL_PROFILE.hero.style;

/** The hero style that was set (`SPARKADE_PLATFORMER2_HERO_STYLE`, else
 * `platformer2.heroStyle`), or null when neither is: the hero image model's
 * profile then decides. Throws on a value that is no style. */
export function platformer2HeroStyleSetting(
  config: Platformer2Config,
  env: Env = process.env,
): HeroStyle | null {
  const fromEnv = nonEmpty(env.SPARKADE_PLATFORMER2_HERO_STYLE);
  const raw: unknown = fromEnv ?? config.platformer2?.heroStyle;
  if (raw === undefined || raw === null) return null;
  if (!(HERO_STYLES as readonly unknown[]).includes(raw))
    throw new Error(
      `${fromEnv !== undefined ? 'SPARKADE_PLATFORMER2_HERO_STYLE' : 'platformer2.heroStyle'} ` +
        `must be one of ${HERO_STYLES.join(', ')} (got ${JSON.stringify(raw)})`,
    );
  return raw as HeroStyle;
}

/** How a platformer2 hero redrawn whole from a model sheet is rendered:
 * `pixel` or `painted`. The setting when there is one, else the style in the
 * profile of the model that draws the hero (`heroModel`, `<provider>:<model
 * id>`, or null for the one that makes the game's other pictures,
 * platformer2ArtImageModel; the configured hero image model unless given).
 * Throws on a setting that is no style. */
export function platformer2HeroStyle(
  config: Platformer2Config,
  env: Env = process.env,
  heroModel?: string | null,
): HeroStyle {
  const set = platformer2HeroStyleSetting(config, env);
  if (set) return set;
  const model =
    heroModel === undefined ? (platformer2HeroImageModel(config, env)?.id ?? null) : heroModel;
  return imageModelProfile(model ?? platformer2ArtImageModel(config, env)?.id).hero.style;
}

/** Whether a platformer2 game's horizontal levels get shaped ground: each
 * section raised to its own height. `platformer2.shapedGround` (env
 * `SPARKADE_PLATFORMER2_SHAPED_GROUND`), off by default. */
export function platformer2ShapedGround(
  config: Platformer2Config,
  env: Env = process.env,
): boolean {
  return onOff(
    env.SPARKADE_PLATFORMER2_SHAPED_GROUND,
    'SPARKADE_PLATFORMER2_SHAPED_GROUND',
    config.platformer2?.shapedGround,
    'platformer2.shapedGround',
  );
}

export const PLATFORMER2_TERRAIN_MODES = ['tiles', 'painted'] as const;
export type Platformer2TerrainMode = (typeof PLATFORMER2_TERRAIN_MODES)[number];
export const DEFAULT_PLATFORMER2_TERRAIN: Platformer2TerrainMode = 'tiles';

/** How a platformer2 level's ground and platforms are drawn: `tiles` (the
 * default) from the tile art, `painted` from one picture a level made by
 * `terrainImageModel`. `SPARKADE_PLATFORMER2_TERRAIN`, else
 * `platformer2.terrain`. Throws on any other value. */
export function platformer2Terrain(
  config: Platformer2Config,
  env: Env = process.env,
): Platformer2TerrainMode {
  const fromEnv = nonEmpty(env.SPARKADE_PLATFORMER2_TERRAIN);
  const raw: unknown = fromEnv ?? config.platformer2?.terrain;
  if (raw === undefined || raw === null) return DEFAULT_PLATFORMER2_TERRAIN;
  if (!(PLATFORMER2_TERRAIN_MODES as readonly unknown[]).includes(raw))
    throw new Error(
      `${fromEnv !== undefined ? 'SPARKADE_PLATFORMER2_TERRAIN' : 'platformer2.terrain'} ` +
        `must be one of ${PLATFORMER2_TERRAIN_MODES.join(', ')} (got ${JSON.stringify(raw)})`,
    );
  return raw as Platformer2TerrainMode;
}

export const PLATFORMER2_BACKDROP_MODES = ['pixel', 'painted'] as const;
export type Platformer2BackdropMode = (typeof PLATFORMER2_BACKDROP_MODES)[number];
export const DEFAULT_PLATFORMER2_BACKDROPS: Platformer2BackdropMode = 'pixel';

/** How a platformer2 game's background plates are made: `pixel` (the default)
 * as today's pixel-art plates, `painted` as hazy painted panoramas at the
 * painted ground's density. `SPARKADE_PLATFORMER2_BACKDROPS`, else
 * `platformer2.backdrops`. Throws on any other value. */
export function platformer2Backdrops(
  config: Platformer2Config,
  env: Env = process.env,
): Platformer2BackdropMode {
  const fromEnv = nonEmpty(env.SPARKADE_PLATFORMER2_BACKDROPS);
  const raw: unknown = fromEnv ?? config.platformer2?.backdrops;
  if (raw === undefined || raw === null) return DEFAULT_PLATFORMER2_BACKDROPS;
  if (!(PLATFORMER2_BACKDROP_MODES as readonly unknown[]).includes(raw))
    throw new Error(
      `${fromEnv !== undefined ? 'SPARKADE_PLATFORMER2_BACKDROPS' : 'platformer2.backdrops'} ` +
        `must be one of ${PLATFORMER2_BACKDROP_MODES.join(', ')} (got ${JSON.stringify(raw)})`,
    );
  return raw as Platformer2BackdropMode;
}

export const DEFAULT_PLATFORMER2_SPRITE_STYLE: SpriteStyle = 'pixel';

/** How a platformer2 game's enemies, pickups, projectiles and boss are drawn:
 * `pixel` (the default) as today's pixel art, `painted` as hand-painted art
 * stored smooth and in full colour at twice the size, to sit with painted
 * levels; `painted` also paints the exit gate, checkpoint and spring on one
 * more sheet. `SPARKADE_PLATFORMER2_SPRITE_STYLE`, else
 * `platformer2.spriteStyle`. Throws on any other value. */
export function platformer2SpriteStyle(
  config: Platformer2Config,
  env: Env = process.env,
): SpriteStyle {
  const fromEnv = nonEmpty(env.SPARKADE_PLATFORMER2_SPRITE_STYLE);
  const raw: unknown = fromEnv ?? config.platformer2?.spriteStyle;
  if (raw === undefined || raw === null) return DEFAULT_PLATFORMER2_SPRITE_STYLE;
  if (!(SPRITE_STYLES as readonly unknown[]).includes(raw))
    throw new Error(
      `${fromEnv !== undefined ? 'SPARKADE_PLATFORMER2_SPRITE_STYLE' : 'platformer2.spriteStyle'} ` +
        `must be one of ${SPRITE_STYLES.join(', ')} (got ${JSON.stringify(raw)})`,
    );
  return raw as SpriteStyle;
}

/** Nano Banana 3 from Google: the one model that kept a painting to the
 * level's blocks reliably in the 2026-12-13 trials (one 2K picture a level). */
export const DEFAULT_TERRAIN_IMAGE_MODEL = 'google:gemini-nano-banana-3';

/** The image model that paints a platformer2 level's terrain.
 * `SPARKADE_PLATFORMER2_TERRAIN_IMAGE_MODEL`, else
 * `platformer2.terrainImageModel`, else DEFAULT_TERRAIN_IMAGE_MODEL; written
 * `<provider>:<model id>`. Throws for any other value. */
export function platformer2TerrainImageModel(
  config: Platformer2Config,
  env: Env = process.env,
): ImageEditModel {
  const fromEnv = nonEmpty(env.SPARKADE_PLATFORMER2_TERRAIN_IMAGE_MODEL);
  const raw: unknown = fromEnv ?? config.platformer2?.terrainImageModel;
  if (raw === undefined || raw === null || raw === '')
    return parseImageEditModel(DEFAULT_TERRAIN_IMAGE_MODEL);
  const name =
    fromEnv !== undefined
      ? 'SPARKADE_PLATFORMER2_TERRAIN_IMAGE_MODEL'
      : 'platformer2.terrainImageModel';
  if (typeof raw !== 'string')
    throw new Error(`${name} must be <provider>:<model id> (got ${JSON.stringify(raw)})`);
  try {
    return parseImageEditModel(raw);
  } catch (error) {
    throw new Error(`${name}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

/** 2K: chosen 2026-12-13 for its cost (about 21 cents a three-level game). */
export const DEFAULT_TERRAIN_IMAGE_SIZE: TerrainSize = '2K';

/** The size of the picture a level's terrain is painted in.
 * `SPARKADE_PLATFORMER2_TERRAIN_IMAGE_SIZE`, else
 * `platformer2.terrainImageSize`, else 2K. Throws on any other value. */
export function platformer2TerrainImageSize(
  config: Platformer2Config,
  env: Env = process.env,
): TerrainSize {
  const fromEnv = nonEmpty(env.SPARKADE_PLATFORMER2_TERRAIN_IMAGE_SIZE);
  const raw: unknown = fromEnv ?? config.platformer2?.terrainImageSize;
  if (raw === undefined || raw === null) return DEFAULT_TERRAIN_IMAGE_SIZE;
  if (!(TERRAIN_SIZE_IDS as readonly unknown[]).includes(raw))
    throw new Error(
      `${fromEnv !== undefined ? 'SPARKADE_PLATFORMER2_TERRAIN_IMAGE_SIZE' : 'platformer2.terrainImageSize'} ` +
        `must be one of ${TERRAIN_SIZE_IDS.join(', ')} (got ${JSON.stringify(raw)})`,
    );
  return raw as TerrainSize;
}

/** The player body library folder (absolute), or null for none, in which case
 * generation uses the built-in mannequin. `SPARKADE_BODY_LIBRARY`, else
 * `platformer2.bodyLibrary`, else null. Throws on a non-string config value. */
export function platformer2BodyLibrary(
  config: Platformer2Config,
  env: Env = process.env,
): string | null {
  const fromEnv = nonEmpty(env.SPARKADE_BODY_LIBRARY);
  if (fromEnv !== undefined) return resolve(fromEnv);
  const raw = config.platformer2?.bodyLibrary;
  if (raw === undefined || raw === null) return null;
  if (typeof raw !== 'string')
    throw new Error(`platformer2.bodyLibrary must be a folder path (got ${JSON.stringify(raw)})`);
  return raw.trim() ? resolve(raw.trim()) : null;
}

/** Muse Image 2.0, since 2026-12-28: it made the cover, story cards, backdrops,
 * enemies, boss and items of a painted game better than the server's own model
 * and in a third of the time, for the same cent a picture. */
export const DEFAULT_ART_IMAGE_MODEL = 'meta:muse-image-2.0';

/** The image model that makes every platformer2 picture that is neither the
 * hero nor the ground (the cover, story cards, backdrops, enemies, boss and
 * items), or null for the server's own (`imageGeneration`).
 * `SPARKADE_PLATFORMER2_ART_IMAGE_MODEL`, else `platformer2.artImageModel`,
 * written `meta:<model id>` or `server`. Set to neither, it is
 * DEFAULT_ART_IMAGE_MODEL for a game whose sprites and backdrops are both
 * painted, and the server's own for a pixel-art one: that model takes "pixel
 * art" at its word and draws large blocks. Throws for any other value; these
 * pictures are asked for through Meta's API alone. */
export function platformer2ArtImageModel(
  config: Platformer2Config,
  env: Env = process.env,
): ImageEditModel | null {
  const fromEnv = nonEmpty(env.SPARKADE_PLATFORMER2_ART_IMAGE_MODEL);
  const raw: unknown = fromEnv ?? config.platformer2?.artImageModel;
  if (raw === undefined || raw === null || raw === '')
    return platformer2SpriteStyle(config, env) === 'painted' &&
      platformer2Backdrops(config, env) === 'painted'
      ? parseImageEditModel(DEFAULT_ART_IMAGE_MODEL)
      : null;
  if (raw === SERVER_HERO_IMAGE_MODEL) return null;
  const name =
    fromEnv !== undefined ? 'SPARKADE_PLATFORMER2_ART_IMAGE_MODEL' : 'platformer2.artImageModel';
  if (typeof raw !== 'string' || !raw.startsWith('meta:'))
    throw new Error(`${name} must be meta:<model id> or "server" (got ${JSON.stringify(raw)})`);
  try {
    return parseImageEditModel(raw);
  } catch (error) {
    throw new Error(`${name}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

/** The config a platformer2 job makes its pictures with: `config` itself when
 * they come from the server's own image model, else a copy whose
 * `imageGeneration` names platformer2ArtImageModel at its listed price. */
export function platformer2ArtConfig(
  config: SparkadeConfig,
  env: Env = process.env,
): SparkadeConfig {
  const model = platformer2ArtImageModel(config, env);
  return model === null ? config : withPictureModel(config, model);
}

/** `config` with the pictures that go through its own image model (Meta's API)
 * made by `model`, at that model's listed price; itself when they are already. */
export function withPictureModel(config: SparkadeConfig, model: ImageEditModel): SparkadeConfig {
  if (model.model === config.imageGeneration.model) return config;
  return {
    ...config,
    imageGeneration: {
      ...config.imageGeneration,
      model: model.model,
      pricePerImageUsd: imageEditExpectedCost(model) ?? config.imageGeneration.pricePerImageUsd,
    },
  };
}

/** Every platformer2 setting as this server resolves it now (environment
 * over config over default), written as a `platformer2` config block. A host
 * that runs a job in cloud passes stores this in the job's config when it
 * admits the job: a pass reads the job's config and never the environment, so
 * every pass of that job decides the same whatever is deployed meanwhile.
 * Throws as the single readers do on a value they do not know. */
export function resolvedPlatformer2Settings(
  config: Platformer2Config,
  env: Env = process.env,
): NonNullable<SparkadeConfig['platformer2']> {
  return {
    generation: platformer2GenerationEnabled(config, env),
    replacePlatformer: platformer2ReplacesPlatformer(config, env),
    openEarly: platformer2OpensEarly(config, env),
    music: platformer2Music(config, env),
    textModel: platformer2TextModel(config, env),
    headPipeline: platformer2HeadPipeline(config, env),
    heroImageModel: platformer2HeroImageModel(config, env)?.id ?? SERVER_HERO_IMAGE_MODEL,
    heroStyle: platformer2HeroStyle(config, env),
    bodyLibrary: platformer2BodyLibrary(config, env),
    shapedGround: platformer2ShapedGround(config, env),
    terrain: platformer2Terrain(config, env),
    terrainImageModel: platformer2TerrainImageModel(config, env).id,
    terrainImageSize: platformer2TerrainImageSize(config, env),
    backdrops: platformer2Backdrops(config, env),
    spriteStyle: platformer2SpriteStyle(config, env),
    artImageModel: platformer2ArtImageModel(config, env)?.id ?? SERVER_HERO_IMAGE_MODEL,
  };
}

/** Reads every setting once so a bad value stops the server at start
 * with a clear message instead of failing a request later. */
export function assertPlatformer2Settings(config: Platformer2Config, env: Env = process.env): void {
  platformer2ReplacesPlatformer(config, env);
  platformer2OpensEarly(config, env);
  platformer2Music(config, env);
  platformer2TextModel(config, env);
  platformer2HeadPipeline(config, env);
  platformer2HeroImageModel(config, env);
  platformer2HeroStyle(config, env);
  platformer2BodyLibrary(config, env);
  platformer2ShapedGround(config, env);
  platformer2Terrain(config, env);
  platformer2TerrainImageModel(config, env);
  platformer2TerrainImageSize(config, env);
  platformer2Backdrops(config, env);
  platformer2SpriteStyle(config, env);
  platformer2ArtImageModel(config, env);
}

/** True for a job that asked for platformer2: its hero comes from the player
 * body library (or the built-in mannequin) instead of the generated hero step. */
export function wantsLibraryHero(job: { requestedArchetype?: RuntimeArchetypeId }): boolean {
  return job.requestedArchetype === PLATFORMER2_ARCHETYPE;
}

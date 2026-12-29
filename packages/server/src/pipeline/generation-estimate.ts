import {
  GENERATION,
  PLATFORMER2_TERRAIN_ROLES,
  SHOOTER2_MUSIC_TRACKS,
  type ArchetypeId,
  type SparkadeConfig,
} from '@sparkade/shared';
import { FAL_MUSIC_CLIP_USD, falMusicKey } from '../providers/fal-music';
import {
  imageEditExpectedCost,
  imageEditKeySet,
  terrainPaintExpectedCost,
  type ImageEditModel,
} from '../providers/image-edit';
import { META_SAM_PRICE_PER_IMAGE_USD } from '../providers/meta-sam';
import {
  PLATFORMER2_HEAD_BOARDS,
  estimateGenerationCost,
  estimateImageCount,
  estimatePlatformer2ImageCount,
  PLATFORMER2_SHEETS_SAVE,
  formatUsd,
} from './cost';
import {
  PLATFORMER2_TEXT_PRICING,
  platformer2HeroImageModel,
  platformer2Music,
  platformer2SpriteStyle,
  platformer2Terrain,
  platformer2TerrainImageModel,
  platformer2TerrainImageSize,
  platformer2ArtConfig,
  platformer2TextConfig,
  platformer2TextModel,
} from './platformer2-settings';
import { imageModelProfile } from './image-model-profiles';
import { FIGHTER2_CHECKS, FIGHTER2_PAINTINGS } from './fighter2-paint';
import { fighter2ImageModel, fighter2Music } from './fighter2-settings';
import { ADVENTURE2_PAINTINGS } from './adventure2-paint';
import { adventure2ImageModel, adventure2Music } from './adventure2-settings';
import { HSHOOTER2_PAINTINGS } from './hshooter2-paint';
import { hshooter2ImageModel, hshooter2Music } from './hshooter2-settings';
import { OWN_PORTRAITS } from './own-portraits';
import { RACING2_PAINTINGS } from './racing2-paint';
import { racing2ImageModel, racing2Music } from './racing2-settings';
import { SHOOTER2_PAINTINGS } from './shooter2-paint';
import { shooter2ImageModel, shooter2Music } from './shooter2-settings';

/** One estimate contract for local development and the cloud worker. */
export function generationEstimate(
  c: SparkadeConfig,
  hasPhoto: boolean,
  archetype: ArchetypeId | undefined,
  busy: boolean,
) {
  const model = c.stages.design.model;
  const stageModel = (stage: 'levels' | 'entities' | 'music' | 'review') =>
    (c.stages[stage] ?? c.stages.design).model;
  const models = {
    design: model,
    levels: stageModel('levels'),
    entities: stageModel('entities'),
    music: stageModel('music'),
    review: stageModel('review'),
  };
  const textUsd = estimateGenerationCost(models, c.pricing, {
    platformerPoseJudges: hasPhoto && (archetype === undefined || archetype === 'platformer'),
    platformerBossJudge: archetype === undefined || archetype === 'platformer',
    hshooterBossJudge: archetype === undefined || archetype === 'hshooter',
    hshooterEnemyJudge: archetype === undefined || archetype === 'hshooter',
    shooterBossJudge: archetype === undefined || archetype === 'shooter',
    shooterEnemyJudge: archetype === undefined || archetype === 'shooter',
    platformerEnemyJudge: archetype === undefined || archetype === 'platformer',
    adventurePlayerIdentityJudge: hasPhoto && archetype === 'adventure',
    adventurePlayerSetJudge: archetype === 'adventure',
    adventureBossJudge: archetype === 'adventure',
    adventureEnemyJudge: archetype === 'adventure',
    adventureObjectJudge: archetype === 'adventure',
    racingRosterJudge: archetype === undefined || archetype === 'racing',
  });
  const conservativeUpperBound = hasPhoto && archetype === undefined;
  const happyPathImages = estimateImageCount(hasPhoto, archetype);
  const imageUsd = happyPathImages * Math.max(0, c.imageGeneration.pricePerImageUsd);
  const usd = textUsd === null ? null : textUsd + imageUsd;
  return {
    usd,
    label:
      usd === null
        ? 'cost unavailable'
        : `${conservativeUpperBound ? 'up to' : 'about'} ${formatUsd(usd)} (estimate)`,
    model,
    imageModel: c.imageGeneration.model,
    busy,
    maxRecordingSeconds: GENERATION.maxRecordingSeconds,
  };
}

/** The platformer2 estimate: today's platformer without its generated player
 * art and pose judges, plus the body-choice text call and the head step's
 * image edits and face segmentations, priced with the platformer2 settings
 * as a job would use them (text model, hero image model, recorded music; a
 * setting whose key is missing costs nothing, as in the job). Same shape as
 * `generationEstimate`. */
export function platformer2GenerationEstimate(
  server: SparkadeConfig,
  hasPhoto: boolean,
  busy: boolean,
  env: Record<string, string | undefined> = process.env,
) {
  const mock = env.SPARKADE_PROVIDER === 'mock';
  const c = platformer2ArtConfig(platformer2TextConfig(server, env), env);
  const pricing =
    platformer2TextModel(server, env) === null
      ? c.pricing
      : { ...PLATFORMER2_TEXT_PRICING, ...c.pricing };
  const model = c.stages.design.model;
  const stageModel = (stage: 'levels' | 'entities' | 'music' | 'review') =>
    (c.stages[stage] ?? c.stages.design).model;
  // The hero's edits (its boards and its model sheet) by another image model.
  const heroImage = mock ? null : platformer2HeroImageModel(server, env);
  const heroEdit =
    heroImage && imageEditKeySet(heroImage, env) ? imageEditExpectedCost(heroImage) : null;
  const serverImage = Math.max(0, c.imageGeneration.pricePerImageUsd);
  const heroUsd =
    heroEdit === null
      ? 0
      : (PLATFORMER2_HEAD_BOARDS + 1) * heroEdit - PLATFORMER2_HEAD_BOARDS * serverImage;
  // The player's portraits: one is cut from that sheet and one painted by the
  // hero's painter, in place of two by the server's model.
  const portraitUsd = hasPhoto ? OWN_PORTRAITS * (heroEdit ?? serverImage) - 2 * serverImage : 0;
  const musicUsd =
    !mock && platformer2Music(server, env) === 'generated' && falMusicKey(env)
      ? 2 * FAL_MUSIC_CLIP_USD
      : 0;
  // One painting for each of the three levels and one for the boss arena
  // (`platformer2.terrain: painted`).
  const terrainModel = platformer2TerrainImageModel(server, env);
  const terrainUsd =
    !mock && platformer2Terrain(server, env) === 'painted' && imageEditKeySet(terrainModel, env)
      ? PLATFORMER2_TERRAIN_ROLES.length *
        (terrainPaintExpectedCost(terrainModel, platformer2TerrainImageSize(server, env)) ?? 0)
      : 0;
  const textUsd = estimateGenerationCost(
    {
      design: model,
      levels: stageModel('levels'),
      entities: stageModel('entities'),
      music: stageModel('music'),
      review: stageModel('review'),
    },
    pricing,
    {
      platformerBossJudge: true,
      platformerEnemyJudge: true,
      heroBodyChoice: true,
    },
  );
  // Painted sprites add one sheet: the exit gate, checkpoint and spring.
  const paintedSprites = !mock && platformer2SpriteStyle(server, env) === 'painted';
  const fixtureUsd = paintedSprites ? serverImage : 0;
  const sheets = paintedSprites && imageModelProfile(`meta:${c.imageGeneration.model}`).art.sheets;
  const imageUsd =
    (estimatePlatformer2ImageCount(hasPhoto) - (sheets ? PLATFORMER2_SHEETS_SAVE : 0)) *
      serverImage +
    PLATFORMER2_HEAD_BOARDS * META_SAM_PRICE_PER_IMAGE_USD +
    heroUsd +
    portraitUsd +
    musicUsd +
    terrainUsd +
    fixtureUsd;
  const usd = textUsd === null ? null : textUsd + imageUsd;
  return {
    usd,
    label: usd === null ? 'cost unavailable' : `about ${formatUsd(usd)} (estimate)`,
    model,
    imageModel: c.imageGeneration.model,
    busy,
    maxRecordingSeconds: GENERATION.maxRecordingSeconds,
  };
}

/** What a painted V2 game costs beside its text passes: its painter, how many
 * paintings, how many of them a text model checks, and whether music is
 * recorded. */
interface PaintedCosts {
  painter: ImageEditModel;
  paintings: number;
  checks?: number;
  /** With a photo: how many of its own paintings the player's portraits take;
   * without it they are two pictures by the server's own image model. */
  portraits?: number;
  music: boolean;
  /** Its levels and cast are not asked of a text model. */
  madeRooms?: boolean;
}

export const shooter2GenerationEstimate = (
  c: SparkadeConfig,
  hasPhoto: boolean,
  busy: boolean,
  env: Record<string, string | undefined> = process.env,
) =>
  paintedGenerationEstimate(
    {
      painter: shooter2ImageModel(c, env),
      paintings: SHOOTER2_PAINTINGS,
      music: shooter2Music(c, env) === 'generated',
    },
    c,
    hasPhoto,
    busy,
    env,
  );

export const hshooter2GenerationEstimate = (
  c: SparkadeConfig,
  hasPhoto: boolean,
  busy: boolean,
  env: Record<string, string | undefined> = process.env,
) =>
  paintedGenerationEstimate(
    {
      painter: hshooter2ImageModel(c, env),
      paintings: HSHOOTER2_PAINTINGS,
      music: hshooter2Music(c, env) === 'generated',
    },
    c,
    hasPhoto,
    busy,
    env,
  );

export const fighter2GenerationEstimate = (
  c: SparkadeConfig,
  hasPhoto: boolean,
  busy: boolean,
  env: Record<string, string | undefined> = process.env,
) =>
  paintedGenerationEstimate(
    {
      painter: fighter2ImageModel(c, env),
      paintings: FIGHTER2_PAINTINGS,
      checks: FIGHTER2_CHECKS,
      portraits: OWN_PORTRAITS,
      music: fighter2Music(c, env) === 'generated',
    },
    c,
    hasPhoto,
    busy,
    env,
  );

export const racing2GenerationEstimate = (
  c: SparkadeConfig,
  hasPhoto: boolean,
  busy: boolean,
  env: Record<string, string | undefined> = process.env,
) =>
  paintedGenerationEstimate(
    {
      painter: racing2ImageModel(c, env),
      paintings: RACING2_PAINTINGS,
      portraits: OWN_PORTRAITS,
      music: racing2Music(c, env) === 'generated',
    },
    c,
    hasPhoto,
    busy,
    env,
  );

export const adventure2GenerationEstimate = (
  c: SparkadeConfig,
  hasPhoto: boolean,
  busy: boolean,
  env: Record<string, string | undefined> = process.env,
) =>
  paintedGenerationEstimate(
    {
      painter: adventure2ImageModel(c, env),
      paintings: ADVENTURE2_PAINTINGS,
      portraits: OWN_PORTRAITS,
      music: adventure2Music(c, env) === 'generated',
      madeRooms: true,
    },
    c,
    hasPhoto,
    busy,
    env,
  );

/** The estimate for a painted V2 game: its type's text passes and the one
 * that describes its world, the portraits (with a photo) by the server's own
 * image model unless it makes them itself, every painting, the cover among them, by its own painter, and
 * its music.
 * Same shape as `generationEstimate`. */
function paintedGenerationEstimate(
  { painter, paintings: count, checks, portraits, music, madeRooms }: PaintedCosts,
  c: SparkadeConfig,
  hasPhoto: boolean,
  busy: boolean,
  env: Record<string, string | undefined> = process.env,
) {
  const mock = env.SPARKADE_PROVIDER === 'mock';
  const model = c.stages.design.model;
  const stageModel = (stage: 'levels' | 'entities' | 'music' | 'review') =>
    (c.stages[stage] ?? c.stages.design).model;
  const textUsd = estimateGenerationCost(
    {
      design: model,
      levels: stageModel('levels'),
      entities: stageModel('entities'),
      music: stageModel('music'),
      review: stageModel('review'),
    },
    c.pricing,
    { worldDescription: true, madeRooms, ...(checks ? { paintingChecks: checks } : {}) },
  );
  const paintings = mock ? 0 : imageEditExpectedCost(painter);
  const musicUsd =
    !mock && music && falMusicKey(env) ? SHOOTER2_MUSIC_TRACKS.length * FAL_MUSIC_CLIP_USD : 0;
  const usd =
    textUsd === null || paintings === null
      ? null
      : textUsd +
        paintings * (count + (hasPhoto ? (portraits ?? 0) : 0)) +
        (hasPhoto && portraits === undefined ? 2 : 0) *
          Math.max(0, c.imageGeneration.pricePerImageUsd) +
        musicUsd;
  return {
    usd,
    label: usd === null ? 'cost unavailable' : `about ${formatUsd(usd)} (estimate)`,
    model,
    imageModel: painter.model,
    busy,
    maxRecordingSeconds: GENERATION.maxRecordingSeconds,
  };
}

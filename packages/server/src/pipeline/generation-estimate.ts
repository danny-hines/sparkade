import { GENERATION, type ArchetypeId, type SparkadeConfig } from '@sparkade/shared';
import { META_SAM_PRICE_PER_IMAGE_USD } from '../providers/meta-sam';
import {
  PLATFORMER2_HEAD_BOARDS,
  estimateGenerationCost,
  estimateImageCount,
  estimatePlatformer2ImageCount,
  formatUsd,
} from './cost';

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
 * image edits and face segmentations. Same shape as `generationEstimate`. */
export function platformer2GenerationEstimate(c: SparkadeConfig, hasPhoto: boolean, busy: boolean) {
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
    {
      platformerBossJudge: true,
      platformerEnemyJudge: true,
      heroBodyChoice: true,
    },
  );
  const imageUsd =
    estimatePlatformer2ImageCount(hasPhoto) * Math.max(0, c.imageGeneration.pricePerImageUsd) +
    PLATFORMER2_HEAD_BOARDS * META_SAM_PRICE_PER_IMAGE_USD;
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

import {
  RACING_BASE_ROLES,
  RACING_MOTION_ROLES,
  RACING_LOCOMOTION_VERSION,
  buildRacingLocomotionPrompt,
  buildRacingLocomotionReference,
  buildRacingStrideFramePrompt,
  buildRacingMotionReviewBoard,
  generateOptionalRacingMotion,
  parseRacingMotionTerminalOutcome,
  racingMotionTerminalKey,
  racingLocomotionJudgePrompt,
  racingLocomotionJudgeSchema,
} from '../assets/racing-locomotion';
// The durable generation job runner (one job at a time — this is a 1 GB device).
// Jobs are persisted BEFORE work starts; all output goes to staging/<jobId>/
// and is atomically renamed into games/<gameId>/ only after every gate passes.
// On boot the server reconciles: interrupted jobs become failed-retryable.
import { generatePlatformerActions } from '../assets/platformer-actions';
import { randomInt } from 'node:crypto';
import { alignRacingCast, racingIdentityProblems } from './racing-identity';
import { PipelineSuspended, type DurablePipelineCalls, type PipelineStore } from './durable';
import { settleAll } from './parallel';
import { ArtifactCache } from './artifact-cache';
import {
  RACING_BANK_FALLBACK_REASON,
  RACING_BANK_FALLBACK_VERSION,
  RacingBankFallbackStore,
  racingBankFallbackKey,
  type RacingBankFallback,
} from '../assets/racing-bank-fallback';
import {
  RACING_LEAST_BAD_REAR_REASON,
  buildRacingLeastBadBoard,
  buildRacingLeastBadPrompt,
  buildRacingLeastBadSchema,
  enforceRacingLeastBadBanks,
  isRacingRearOnlySprite,
  normalizeRacingLeastBadChoice,
  racingLeastBadCacheKey,
  type RacingLeastBadCandidate,
  type RacingLeastBadChoice,
  type RacingLeastBadRecord,
} from '../assets/racing-least-bad';
import { compactArtReview } from '../assets/compact-art-review';
import {
  PLATFORMER2_ARCHETYPE,
  platformer2BodyLibrary,
  platformer2HeadPipeline,
  platformer2Music,
  platformer2OpensEarly,
  PLATFORMER2_TEXT_PRICING,
  platformer2HeroImageModel,
  platformer2HeroStyle,
  platformer2ShapedGround,
  platformer2Backdrops,
  platformer2SpriteStyle,
  platformer2Terrain,
  platformer2TerrainImageModel,
  platformer2TerrainImageSize,
  platformer2TextConfig,
  platformer2TextModel,
  wantsLibraryHero,
} from './platformer2-settings';
import { platformer2Turn } from './platformer2-turns';
import { shapePlatformer2Ground } from './platformer2-relief';
import {
  MOCK_TERRAIN_MODEL,
  PLATFORMER2_TERRAIN_PROMPT_VERSION,
  mockTerrainAnswer,
  paintPlatformer2Terrain,
  prepareTerrainPainting,
  terrainCallRole,
} from './platformer2-terrain';
import {
  PLATFORMER2_MUSIC_PROMPT_VERSION,
  makePlatformer2MusicTrack,
  platformer2MusicIdentity,
} from './platformer2-music';
import { FAL_MUSIC_API_KEY_ENV, falMusicKey } from '../providers/fal-music';
import { imageModelProfile } from './image-model-profiles';
import {
  IMAGE_EDIT_PROVIDERS,
  editImageWithRetries,
  imageEditKeySet,
  imageEditTakesReferences,
  type ImageEditModel,
} from '../providers/image-edit';
import {
  HERO_BODY_STAGE,
  HERO_IMAGE_SLOTS,
  choosePlatformer2Body,
  builtinPlainHero,
  heroBodyAskRequest,
  heroBrief,
  DURABLE_HERO_DEADLINE_MS,
  makePlatformer2Hero,
  mockHeroCalls,
  pictureDescription,
  PLATFORMER2_HERO_PROMPT_VERSIONS,
  heroUsageTotals,
  triesSoFar,
  type HeroBodyPick,
  type HeroKit,
  type MockHeroFail,
  type Platformer2Hero,
  type Platformer2HeroDeps,
} from './platformer2-hero';
import { UnusablePaintingError } from '../assets/shooter2-raster';
import { diagnosticsForSpec } from './repair-analysis';
import {
  adventure2DesignNote,
  adventure2Game,
  adventure2Parts,
  adventure2PictureRoles,
  adventure2SpecOf,
} from './adventure2-job';
import {
  adventure2IdeaFor,
  adventure2ImageModel,
  adventure2Music,
  adventure2OpensEarly,
  makesAdventure2,
} from './adventure2-settings';
import type { Adventure2WorldLook } from './adventure2-world';
import { hshooter2Game } from './hshooter2-job';
import {
  hshooter2ImageModel,
  hshooter2Music,
  hshooter2OpensEarly,
  makesHShooter2,
} from './hshooter2-settings';
import { hshooter2Flight } from './hshooter2-stages';
import type { HShooter2World } from './hshooter2-world';
import { FIGHTER2_GAME } from './fighter2-job';
import { fighter2ImageModel, fighter2Music, makesFighter2 } from './fighter2-settings';
import { castInto as castFighter2, type Fighter2World } from './fighter2-world';
import { startPainted, type Painted, type PaintedJob, type PaintedWork } from './painted-job';
import { OWN_PORTRAIT_VERSION, ownPortraits } from './own-portraits';
import type { PaintKit } from './painting';
import { racing2Request } from './racing2-asked';
import { racing2Game } from './racing2-job';
import { racing2Plan, rivalNames, seedsOf } from './racing2-paint';
import {
  makesRacing2,
  racing2ImageModel,
  racing2Music,
  racing2OpensEarly,
  racing2Creatures,
  racing2Planes,
  racing2Tailored,
} from './racing2-settings';
import { castInto as castRacing2, worded, type Racing2World } from './racing2-world';
import { shooter2Game } from './shooter2-job';
import {
  makesShooter2,
  shooter2ImageModel,
  shooter2Music,
  shooter2OpensEarly,
} from './shooter2-settings';
import { makesV2, v2ArtConfig } from './v2-archetypes';
import { shooter2Flight } from './shooter2-stages';
import type { Shooter2World } from './shooter2-world';
import { storyOpening, withoutFaultyPlan, wornWords } from './story-plan';
import {
  DEFAULT_CHARACTER_PIPELINE,
  characterPipeline,
  faceMasksFromSam,
  type FaceMask,
  type FaceSegmentFn,
  type HeadReference,
  type ImageEditFn,
  type HeroStyle,
} from '../assets/character-pipelines/index';
import { loadGolden } from '@sparkade/generation';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { nanoid } from 'nanoid';
import {
  archetypes,
  platformerBossArena,
  runtimeArchetypes,
  toPlatformer2Spec,
  toFighter2Spec,
  asAdventureSpec,
  fighter2,
  lintHShooter2Design,
  plainWalls,
  toHShooter2Spec,
  toRacing2Spec,
  toShooter2Spec,
} from '@sparkade/archetypes';
import {
  designArchetypeFor,
  fighterStyleInWords,
  fighterStylePreference,
  shooterStyleInWords,
  fighter2AssetLabel,
  adventure2AssetLabel,
  ADVENTURE2_ART_ROLE,
  ADVENTURE2_MUSIC_ROLES,
  hshooter2AssetLabel,
  hshooter2BackdropRoles,
  hshooter2WallRoles,
  HSHOOTER2_ART_ROLE,
  HSHOOTER2_MUSIC_ROLES,
  HSHOOTER2_PLACES,
  racing2AssetLabel,
  RACING2_ART_ROLE,
  RACING2_MUSIC_ROLES,
  RACING2_SKY_ROLES,
  shooter2AssetLabel,
  shooter2GroundRoles,
  SHOOTER2_ART_ROLE,
  SHOOTER2_GROUNDS,
  SHOOTER2_MUSIC_ROLES,
  bossRecipePlan,
  isBossRecipeArchetype,
  mechanicalFingerprint,
  selectGenerationHistory,
  platformerMechanics,
  platformerStyleDiagnostics,
  platformerPlayStyle,
  type MechanicalFingerprint,
  ENGINE_VERSION,
  GENERATION,
  nearestMood,
  paletteProblems,
  SPEC_VERSION,
  stageSchema,
  type ArchetypeId,
  type DevArchetypeId,
  type CreationBrief,
  type DesignDoc,
  type FighterCharacter,
  type FighterSpec,
  type GameMetaFile,
  type GeneratedGameAssetRole,
  type RacingMotionRacerStatus,
  type GenerationFeedKind,
  type GameSpec,
  type JobEvent,
  type JobStage,
  type LintError,
  type PartialSpec,
  type PlatformerAbility,
  type PlatformerAbilityKind,
  type PlatformerSpec,
  type SparkadeConfig,
  type StageName,
  type RuntimeArchetypeId,
  type Platformer2Spec,
  type Fighter2Spec,
  type Adventure2Spec,
  type HShooter2Spec,
  type HShooterSpec,
  type Racing2Spec,
  type Shooter2Spec,
  type Platformer2HeroRecord,
  PLATFORMER2_MUSIC_ROLES,
  PLATFORMER2_BOSS_TERRAIN_INDEX,
  PLATFORMER2_TERRAIN_ROLES,
  PLATFORMER2_MUSIC_TRACKS,
  type Platformer2MusicTrack,
} from '@sparkade/shared';
import {
  GENERATED_DEFEAT_PORTRAIT_PROMPT_VERSION,
  GENERATED_PORTRAIT_PROMPT_VERSION,
  describeVisibleTraits,
  generateDefeatPortrait,
  generatePortrait,
  portraitPicture,
  type LikenessImageEdit,
} from '../likeness/portrait-gen';
import {
  buildCharacterArtReference,
  type CharacterReferenceKind,
} from '../assets/character-reference';
import {
  ProviderAuthError,
  ProviderHttpError,
  ProviderNetworkError,
  stageProvider,
} from '../providers/index';
import { MetaImageAdapter, META_IMAGE_DEFAULT_API_KEY_ENV } from '../providers/meta-image';
import { hedged } from '../providers/hedge';
import { bodyReferenceFrame, libraryHeroArt, type LibraryHeroArt } from '../assets/platformer2-art';
import {
  buildKeyArtPrompt,
  buildKeyArtPolicyFallbackPrompt,
  buildStoryArtPrompt,
  buildStorySheetPrompt,
  buildStoryArtPolicyFallbackPrompt,
  KEY_ART_ASPECT_HINT,
  KEY_ART_PROMPT_VERSION,
  mockGeneratedImage,
  normalizeKeyArt,
  normalizeStoryArt,
  prepareImageReference,
  STORY_ART_ASPECT_HINT,
  STORY_ART_PROMPT_VERSION,
  STORY_SHEET_PROMPT_VERSION,
  type StoryArtRole,
} from '../assets/game-art';
import { cutStorySheet, STORY_CARDS, STORY_SHEET } from '../assets/story-sheet';
import {
  BOSS_STANCES,
  ENEMY_SHEETS,
  paintBossSheet,
  paintEnemySheet,
  paintItemSheet,
  type SheetPainter,
} from './platformer2-sheets';
import { fighterArtDirectionPrompt } from '../assets/fighter-art-direction';
import {
  FIGHTER_ARENA_ASSET_ROLE,
  FIGHTER_ARENA_PROMPT_VERSION,
  buildFighterArenaPrompt,
  normalizeFighterArenaAtlas,
} from '../assets/fighter-arena';
import {
  GENERATED_FIGHTER_ATLAS_PROMPT_VERSION,
  GENERATED_FIGHTER_POSES,
  GENERATED_FIGHTER_POSE_PROMPT_VERSION,
  bestAvailableFighterPoseFallback,
  buildFighterIdentityCandidatePrompt,
  buildGeneratedFighterAtlas,
  buildFighterPosePrompt,
  prepareGeneratedFighterReference,
  processGeneratedFighterPose,
  validateGeneratedFighterAtlas,
  type GeneratedFighterPose,
} from '../assets/fighter-pose';
import {
  FIGHTER_POSE_SHEET_GROUPS,
  FIGHTER_POSE_SHEET_PROMPT_VERSION,
  actionPosesFromSheets,
  buildFighterPoseSheetPrompt,
  buildFighterPoseSheetSeed,
  recoverRejectedFighterSheetCells,
  splitGeneratedFighterPoseSheet,
  type FighterPoseSheetCellResult,
  type FighterPoseSheetGroup,
} from '../assets/fighter-pose-sheet';
import {
  FIGHTER_IDENTITY_JUDGE_PROMPT_VERSION,
  FIGHTER_POSE_JUDGE_PROMPT_VERSION,
  FIGHTER_ROSTER_PIPELINE_PROMPT_VERSION,
  FIGHTER_ROSTER_SLOTS,
  bestFighterIdentityCandidateIds,
  bestFighterPoseCandidateIds,
  buildFighterIdentityJudgeBoard,
  buildFighterIdentityJudgePrompt,
  buildFighterIdentityJudgeSchema,
  buildFighterPoseJudgeBoard,
  buildFighterPoseJudgePrompt,
  buildFighterPoseJudgeSchema,
  fighterPosesNeedingRetry,
  normalizeFighterIdentityJudgeDecision,
  normalizeFighterPoseJudgeDecision,
  type FighterIdentityCandidateDescriptor,
  type FighterPoseCandidateDescriptor,
  type FighterRosterSlot,
} from '../assets/fighter-pose-judge';
import {
  GENERATED_PLATFORMER_POSES,
  GENERATED_PLATFORMER_POSE_PROMPT_VERSION,
  alignGeneratedPlatformerPoseCanvases,
  prepareGeneratedPlatformerReference,
  processGeneratedPlatformerPose,
  recoverGeneratedPlatformerGreenPanel,
  validateGeneratedPlatformerPoseSet,
  type GeneratedPlatformerPose,
} from '../assets/platformer-pose';
import {
  PLATFORMER_IDLE_JUDGE_PROMPT_VERSION,
  bestPlatformerIdleCandidateId,
  buildPlatformerIdleCandidatePrompt,
  buildPlatformerIdleJudgeBoard,
  buildPlatformerIdleJudgePrompt,
  buildPlatformerIdleJudgeSchema,
  normalizePlatformerIdleJudgeDecision,
  type PlatformerIdleCandidateDescriptor,
} from '../assets/platformer-idle-judge';
import {
  PLATFORMER_JUMP_JUDGE_PROMPT_VERSION,
  bestPlatformerJumpCandidateId,
  buildPlatformerJumpJudgeBoard,
  buildPlatformerJumpJudgePrompt,
  buildPlatformerJumpJudgeSchema,
  normalizePlatformerJumpJudgeDecision,
  type PlatformerJumpCandidateDescriptor,
} from '../assets/platformer-jump-judge';
import {
  PLATFORMER_PLAYER_PIPELINE_PROMPT_VERSION,
  PLATFORMER_POSE_JUDGE_PROMPT_VERSION,
  bestPlatformerPosePair,
  buildPlatformerPhaseACandidatePrompt,
  buildPlatformerPhaseBCandidatePrompt,
  buildPlatformerJumpCandidatePrompt,
  buildPlatformerPoseJudgeBoard,
  buildPlatformerPoseJudgePrompt,
  buildPlatformerPoseJudgeSchema,
  buildPlatformerSideAnchorPrompt,
  normalizePlatformerPoseJudgeDecision,
  type PlatformerPoseCandidateDescriptor,
} from '../assets/platformer-pose-judge';
import { styledPromptVersion, type SpriteStyle } from '../assets/sprite-style';
import {
  PLATFORMER_BOSS_JUDGE_PROMPT_VERSION,
  PLATFORMER_BOSS_PIPELINE_PROMPT_VERSION,
  PLATFORMER_BOSS_PROMPT_VERSION,
  bestPlatformerBossCandidateId,
  buildPlatformerBossCandidatePrompt,
  buildPlatformerBossJudgeBoard,
  buildPlatformerBossJudgePrompt,
  buildPlatformerBossJudgeSchema,
  normalizePlatformerBossJudgeDecision,
  processGeneratedPlatformerBoss,
  type PlatformerBossCandidateDescriptor,
} from '../assets/platformer-boss';
import {
  GENERATED_PLATFORMER_ENEMIES,
  PLATFORMER_ENEMY_JUDGE_PROMPT_VERSION,
  PLATFORMER_ENEMY_PIPELINE_PROMPT_VERSION,
  PLATFORMER_ENEMY_PROMPT_VERSION,
  buildPlatformerEnemyCandidatePrompt,
  buildPlatformerEnemyJudgeBoard,
  buildPlatformerEnemyJudgePrompt,
  buildPlatformerEnemyJudgeSchema,
  normalizePlatformerEnemyJudgeDecision,
  processGeneratedPlatformerEnemy,
  type GeneratedPlatformerEnemy,
  type PlatformerEnemyCandidateDescriptor,
} from '../assets/platformer-enemy';
import {
  GENERATED_PLATFORMER_BACKDROPS,
  PLATFORMER_BACKDROP_ASPECT_HINT,
  PLATFORMER_BACKDROP_ASSET_ROLES,
  PLATFORMER_BACKDROP_PROMPT_VERSION,
  PLATFORMER_PAINTED_BACKDROP_ASPECT_HINT,
  PLATFORMER_PAINTED_BACKDROP_PROMPT_VERSION,
  buildPaintedPlatformerBackdropPrompt,
  buildPlatformerBackdropPrompt,
  normalizePaintedPlatformerBackdrop,
  normalizePlatformerBackdrop,
  type GeneratedPlatformerBackdrop,
} from '../assets/platformer-backdrop';
import {
  ADVENTURE_ROOM_PLATE_ASPECT_HINT,
  ADVENTURE_ROOM_PLATE_PROMPT_VERSION,
  ADVENTURE_ROOM_PLATE_ROLE,
  buildAdventureRoomPlatePrompt,
  normalizeAdventureRoomPlates,
} from '../assets/adventure-room-plates';
import {
  ADVENTURE_BOSS_JUDGE_PROMPT_VERSION,
  ADVENTURE_BOSS_PIPELINE_PROMPT_VERSION,
  ADVENTURE_BOSS_PROMPT_VERSION,
  ADVENTURE_BOSS_RETRY_PROMPT_VERSION,
  ADVENTURE_BOSS_ROLE,
  bestAdventureBossCandidateId,
  buildAdventureBossBoardPrompt,
  buildAdventureBossJudgeBoard,
  buildAdventureBossJudgePrompt,
  buildAdventureBossJudgeSchema,
  buildAdventureBossRetryPrompt,
  normalizeAdventureBossJudgeDecision,
  processGeneratedAdventureBoss,
  splitGeneratedAdventureBossBoard,
  type AdventureBossCandidate,
} from '../assets/adventure-boss';
import {
  ADVENTURE_ENEMY_ATLAS_ROLE,
  ADVENTURE_ENEMY_BOARD_PROMPT_VERSION,
  ADVENTURE_ENEMY_JUDGE_PROMPT_VERSION,
  ADVENTURE_ENEMY_PIPELINE_PROMPT_VERSION,
  ADVENTURE_ENEMY_REPLACEMENT_PROMPT_VERSION,
  ADVENTURE_ENEMY_REPLACEMENTS_PER_ROLE,
  GENERATED_ADVENTURE_ENEMIES,
  bestAdventureEnemyCandidateId,
  buildAdventureEnemyBoardPrompt,
  buildAdventureEnemyJudgeBoard,
  buildAdventureEnemyJudgePrompt,
  buildAdventureEnemyJudgeSchema,
  buildAdventureEnemyReplacementPrompt,
  buildGeneratedAdventureEnemyAtlas,
  normalizeAdventureEnemyJudgeDecision,
  processAdventureEnemyCandidate,
  splitGeneratedAdventureEnemyBoard,
  validateGeneratedAdventureEnemyAtlas,
  type AdventureEnemyCandidate,
  type GeneratedAdventureEnemy,
} from '../assets/adventure-enemy';
import { ensureAdventureNpc } from '../assets/adventure-npc';
import {
  ADVENTURE_OBJECT_ATLAS_ROLE,
  ADVENTURE_OBJECT_BOARD_PROMPT_VERSION,
  ADVENTURE_OBJECT_JUDGE_PROMPT_VERSION,
  ADVENTURE_OBJECT_PIPELINE_PROMPT_VERSION,
  ADVENTURE_OBJECT_REPLACEMENT_PROMPT_VERSION,
  ADVENTURE_OBJECT_REPLACEMENTS_PER_ROLE,
  GENERATED_ADVENTURE_OBJECTS,
  REPLACEABLE_ADVENTURE_OBJECTS,
  bestAdventureObjectCandidateId,
  buildAdventureObjectBoardPrompt,
  buildAdventureObjectJudgeBoard,
  buildAdventureObjectJudgePrompt,
  buildAdventureObjectJudgeSchema,
  buildAdventureObjectReplacementPrompt,
  buildGeneratedAdventureObjectAtlas,
  normalizeAdventureObjectJudgeDecision,
  processAdventureObject,
  splitGeneratedAdventureObjectBoard,
  validateGeneratedAdventureObjectAtlas,
  type AdventureObjectCandidate,
  type AdventureObjectPromptOptions,
  type GeneratedAdventureObject,
  type ReplaceableAdventureObject,
} from '../assets/adventure-object';
import {
  ADVENTURE_PLAYER_PIPELINE_PROMPT_VERSION,
  ADVENTURE_PLAYER_POSE_PROMPT_VERSION,
  GENERATED_ADVENTURE_PLAYER_POSES,
  buildAdventurePlayerIdentityJudgePrompt,
  buildAdventurePlayerIdentityPrompt,
  buildAdventurePlayerIdentityReference,
  buildAdventurePlayerPosePrompt,
  buildAdventurePortraitIdentityReference,
  buildAdventureStoryIdentityReference,
  prepareGeneratedAdventurePlayerReference,
  processGeneratedAdventurePlayerPose,
  validateGeneratedAdventurePlayerPoseSet,
  adventurePoseOpaqueHeight,
  rescaleAdventurePoseToHeight,
  type GeneratedAdventurePlayerPose,
} from '../assets/adventure-player';
import {
  ADVENTURE_PLAYER_SHEET_GROUPS,
  ADVENTURE_PLAYER_SHEET_PROMPT_VERSION,
  buildAdventurePlayerSheetPrompt,
  buildAdventurePlayerSheetSeed,
  splitGeneratedAdventurePlayerSheet,
  type AdventurePlayerSheetGroup,
} from '../assets/adventure-player-sheet';
import {
  ADVENTURE_PLAYER_SET_JUDGE_PROMPT_VERSION,
  adventurePlayerPosesNeedingRetry,
  adventurePlayerScaleRetryPoses,
  bestAdventurePlayerCandidateIds,
  bestScaleConsistentAdventurePlayerCandidateIds,
  buildAdventurePlayerSetJudgeBoard,
  buildAdventurePlayerSetJudgePrompt,
  buildAdventurePlayerSetJudgeSchema,
  normalizeAdventurePlayerSetJudgeDecision,
  type AdventurePlayerCandidateDescriptor,
  type AdventurePlayerSetJudgeDecision,
} from '../assets/adventure-player-judge';
import {
  PLATFORMER_PROP_PIPELINE_PROMPT_VERSION,
  PLATFORMER_PROP_PROMPT_VERSION,
  buildPlatformerPropPrompt,
  buildPlatformerPropBoardPrompt,
  platformerPropBoardLayout,
  processGeneratedPlatformerProp,
  processGeneratedPlatformerPropBoard,
  type GeneratedPlatformerProp,
} from '../assets/platformer-prop';
import {
  GENERATED_PLATFORMER_FIXTURES,
  PLATFORMER_FIXTURE_BOARD,
  PLATFORMER_FIXTURE_PIPELINE_PROMPT_VERSION,
  PLATFORMER_FIXTURE_PROMPT_VERSION,
  buildPlatformerFixtureBoardPrompt,
  processGeneratedPlatformerFixtureBoard,
  type GeneratedPlatformerFixture,
} from '../assets/platformer-fixture';
import {
  HSHOOTER_CRAFT_PROMPT_VERSION,
  buildHShooterCraftPrompt,
  buildHShooterIdentityReference,
  processGeneratedHShooterCraft,
  processGeneratedHShooterCraftReference,
} from '../assets/hshooter-craft';
import {
  SHOOTER_CRAFT_PROMPT_VERSION,
  buildShooterCraftPrompt,
  processGeneratedShooterCraft,
  processGeneratedShooterCraftReference,
} from '../assets/shooter-craft';
import {
  PLAYER_CRAFT_JUDGE_PROMPT_VERSION,
  bestPlayerCraftCandidateId,
  buildPlayerCraftJudgeBoard,
  buildPlayerCraftJudgePrompt,
  buildPlayerCraftJudgeSchema,
  normalizePlayerCraftJudgeDecision,
  type PlayerCraftCandidateDescriptor,
  type PlayerCraftOrientation,
} from '../assets/player-craft-judge';
import {
  buildRacingIdentityReference,
  processGeneratedRacingCraftStrip,
  processGeneratedRacingCraftStripReference,
} from '../assets/racing-craft';
import { racingArtSubject } from '../assets/racing-traversal-art';
import {
  buildRacingPhotoReviewReference,
  racingPlayerIdentityReview,
} from '../assets/racing-photo-identity';
import {
  buildRacingBankEditReference,
  correctRacingBankPoses,
  extractRacingNeutralCell,
  swapRacingBankCells,
} from '../assets/racing-bank';
import {
  assembleRacingFoundationStrip,
  buildRacingFoundationJudgePrompt,
  buildRacingFoundationJudgeSchema,
  normalizeRacingFoundationDecision,
  processGeneratedRacingFoundation,
} from '../assets/racing-foundation';
import { processGeneratedRacingPanorama } from '../assets/racing-scenery';
import { generateRacingSceneryPack } from '../assets/racing-scenery-pack';
import {
  generateRacingJetskiMaterialsPack,
  processGeneratedRacingMaterials,
} from '../assets/racing-materials';
import {
  RACING_PACK_REQUIRED_ROLES,
  reviewPendingRacingStrips,
  buildRacingPackPlan,
  racingPlayerArtConcept,
  buildRacingRosterJudgeBoard,
  buildRacingRosterJudgePrompt,
  buildRacingRosterJudgeSchema,
  normalizeRacingRosterJudgeDecision,
  racingRosterSlots,
  racingPackDiscipline,
  type RacingPackEntry,
  type RacingRosterSlotDescriptor,
  type RacingSlotCorrectionKind,
} from '../assets/racing-pack';
import {
  GENERATED_HSHOOTER_BACKDROPS,
  HSHOOTER_BACKDROP_ASPECT_HINT,
  HSHOOTER_BACKDROP_ASSET_ROLES,
  HSHOOTER_BACKDROP_PROMPT_VERSION,
  buildHShooterBackdropPrompt,
  normalizeHShooterBackdrop,
  type GeneratedHShooterBackdrop,
} from '../assets/hshooter-backdrop';
import {
  GENERATED_SHOOTER_BACKDROPS,
  SHOOTER_BACKDROP_ASPECT_HINT,
  SHOOTER_BACKDROP_ASSET_ROLES,
  SHOOTER_BACKDROP_PROMPT_VERSION,
  buildShooterBackdropPrompt,
  normalizeShooterBackdrop,
  type GeneratedShooterBackdrop,
} from '../assets/shooter-backdrop';
import {
  HSHOOTER_BOSS_JUDGE_PROMPT_VERSION,
  HSHOOTER_BOSS_PIPELINE_PROMPT_VERSION,
  HSHOOTER_BOSS_PROMPT_VERSION,
  buildHShooterBossCandidatePrompt,
  buildHShooterBossJudgePrompt,
  processGeneratedHShooterBoss,
} from '../assets/hshooter-boss';
import {
  SHOOTER_BOSS_JUDGE_PROMPT_VERSION,
  SHOOTER_BOSS_PIPELINE_PROMPT_VERSION,
  SHOOTER_BOSS_PROMPT_VERSION,
  buildShooterBossCandidatePrompt,
  buildShooterBossJudgePrompt,
  processGeneratedShooterBoss,
} from '../assets/shooter-boss';
import {
  GENERATED_HSHOOTER_ENEMIES,
  HSHOOTER_ENEMY_ATLAS_ROLE,
  HSHOOTER_ENEMY_BOARD_PROMPT_VERSION,
  HSHOOTER_ENEMY_JUDGE_PROMPT_VERSION,
  HSHOOTER_ENEMY_PIPELINE_PROMPT_VERSION,
  HSHOOTER_ENEMY_REPLACEMENT_PROMPT_VERSION,
  bestHShooterEnemyCandidateId,
  buildGeneratedHShooterEnemyAtlas,
  buildHShooterEnemyBoardPrompt,
  buildHShooterEnemyJudgeBoard,
  buildHShooterEnemyJudgePrompt,
  buildHShooterEnemyJudgeSchema,
  buildHShooterEnemyReplacementPrompt,
  normalizeHShooterEnemyJudgeDecision,
  processHShooterEnemyCandidate,
  splitGeneratedHShooterEnemyBoard,
  validateGeneratedHShooterEnemyAtlas,
  type GeneratedHShooterEnemy,
  type HShooterEnemyCandidate,
  type HShooterEnemyNearMiss,
} from '../assets/hshooter-enemy';
import {
  GENERATED_SHOOTER_ENEMIES,
  SHOOTER_ENEMY_ATLAS_ROLE,
  SHOOTER_ENEMY_BOARD_PROMPT_VERSION,
  SHOOTER_ENEMY_JUDGE_PROMPT_VERSION,
  SHOOTER_ENEMY_PIPELINE_PROMPT_VERSION,
  SHOOTER_ENEMY_REPLACEMENT_PROMPT_VERSION,
  bestShooterEnemyCandidateId,
  buildGeneratedShooterEnemyAtlas,
  buildShooterEnemyBoardPrompt,
  buildShooterEnemyJudgeBoard,
  buildShooterEnemyJudgePrompt,
  buildShooterEnemyJudgeSchema,
  buildShooterEnemyReplacementPrompt,
  normalizeShooterEnemyJudgeDecision,
  processShooterEnemyCandidate,
  splitGeneratedShooterEnemyBoard,
  validateGeneratedShooterEnemyAtlas,
  type GeneratedShooterEnemy,
  type ShooterEnemyCandidate,
  type ShooterEnemyNearMiss,
} from '../assets/shooter-enemy';
import {
  GameAssetWorkspace,
  generatedAssetForRole,
  GeneratedAssetStorageError,
  imagePromptHash,
  RACING_MOTION_OUTCOME_ROLES,
  readGameAssetManifest,
  sha256,
  type PrivateGeneratedAssetRole,
} from '../assets/manifest';
import {
  buildRigRunInbetweens,
  decodeRigImage,
  encodeRigImage,
  PLATFORMER_RUN_RIG_VERSION,
  type RunRigSegment,
} from '../assets/platformer-run-rig';
import {
  META_SAM_MODEL,
  META_SAM_PRICE_PER_IMAGE_USD,
  MetaSamAdapter,
} from '../providers/meta-sam';
import type { ConfigStore } from '../storage/config';
import type { GameRow } from '../storage/db';
import type { GameFiles, RawStageName } from '../storage/files';
import {
  detectIncidentRuntime,
  hasSubstantiveRepair,
  IncidentStore,
  type GenerationIncident,
  type IncidentOutcome,
} from '../storage/incidents';
import { costOf, type PriceSnapshot } from './cost';
import { applyPatch, PatchError, type JsonPatchOp } from './patch';
import {
  buildDesignPrompt,
  buildEntitiesPrompt,
  buildLevelRegenerationPrompt,
  buildLevelsPrompt,
  type LevelPromptOptions,
  buildMusicPrompt,
  buildAdventureCombatKitPrompt,
  buildPlatformerAbilityLoadoutPrompt,
  buildRacingIdentityPrompt,
  buildRepairPrompt,
  parseModelJson,
  type RecentUse,
  type BuiltPrompt,
  type RepairOwner,
} from './prompts';
import { plainPlatformer2Ground } from './platformer2-plain-ground';
import { compileTileRunsStage, TileRunsError } from './tile-runs';
import { repairEncounterAdjacency } from './platformer2-level-repair';
import {
  assertPatchTargetsOwner,
  diagnosticOwner,
  diagnosticSignature,
  diagnosticsForOwner,
  failingLevelIndexes,
  groupDiagnostics,
  repairMadeProgress,
  writingCostUsd,
} from './repair-policy';
import type { SseHub } from './sse';
import {
  applySpriteFallbacks,
  applySpriteFallbacksForRepair,
  customBossSpriteDiagnostics,
  ensureLikenessHeroBody,
  ensurePlatformerImageCharacterFallbacks,
  normalizeGeneratedSpec,
  normalizeTileGrids,
  repairPlatformerExitRoutes,
  securityScan,
  tooSimilar,
  validateDesignSchema,
  validateGameSchema,
  validateAgainst,
} from './validate';
import { ensureDir, nowIso, sleep } from '../util';

export class PipelineError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly stage: JobStage = 'failed',
  ) {
    super(message);
  }
}

type PipelineLlmCall = (
  stage: StageName,
  prompt: BuiltPrompt,
  opts: {
    temperature?: number;
    repair?: boolean;
    image?: Buffer;
    reasoningEffort?: 'minimal' | 'low' | 'medium' | 'high';
    checkpoint?: RawStageName;
    /** Optional enhancements skip provider retry/network waits. */
    optional?: boolean;
    /** Usage-row stage name when it differs from the config stage (e.g. `hero-body`). */
    usageStage?: string;
    /** Do not move the job's visible stage (a call alongside other stages). */
    quiet?: boolean;
    label: string;
    stage: JobStage;
  },
) => Promise<unknown>;

/** A stored game's spec for the design history: a V2 game is read as the type
 * it was designed as (its fingerprint, hero, boss and palette). */
export function designedSpecForHistory(
  spec:
    | GameSpec
    | Platformer2Spec
    | Shooter2Spec
    | HShooter2Spec
    | Fighter2Spec
    | Racing2Spec
    | Adventure2Spec
    | null,
): GameSpec | null {
  if (spec?.archetype === 'platformer2') return { ...spec, archetype: 'platformer' };
  if (spec?.archetype === 'shooter2') return { ...spec, archetype: 'shooter' };
  if (spec?.archetype === 'hshooter2') return { ...spec, archetype: 'hshooter' };
  if (spec?.archetype === 'fighter2') return { ...spec, archetype: 'fighter' };
  if (spec?.archetype === 'racing2') return { ...spec, archetype: 'racing' };
  if (spec?.archetype === 'adventure2') return asAdventureSpec(spec);
  return spec;
}

/** The key-art inputs that differ between the provisional spec a platformer2
 * key art was painted from early and the validated spec (empty: none do). */
export function earlyKeyArtChanges(
  early: GameSpec,
  final: GameSpec,
  earlyHeroConcept: string,
  finalHeroConcept: string,
): string[] {
  const fields: [string, (spec: GameSpec) => unknown][] = [
    ['title', (s) => s.meta.title],
    ['tagline', (s) => s.meta.tagline],
    ['story intro', (s) => s.story.intro],
    ['boss intro', (s) => s.story.bossIntro],
    ['boss name', (s) => s.boss?.name],
    ['palette', (s) => s.palette],
  ];
  const changed = fields
    .filter(([, read]) => JSON.stringify(read(early)) !== JSON.stringify(read(final)))
    .map(([name]) => name);
  if (earlyHeroConcept !== finalHeroConcept) changed.push('hero concept');
  return changed;
}

function abilityLoadoutIsOnlyDesignError(candidate: unknown): boolean {
  const errors = designOutputDiagnostics(candidate);
  return (
    errors.length > 0 &&
    errors.every((error) => error.code === 'SCHEMA' && error.path === '/abilityLoadout')
  );
}

/** An adventure design that is whole but for its equipment. */
function combatKitIsOnlyDesignError(candidate: unknown): boolean {
  if (!isRecord(candidate) || candidate.archetype !== 'adventure' || candidate.combatKit)
    return false;
  const errors = designOutputDiagnostics({ abilityLoadout: [], ...candidate });
  return (
    errors.length > 0 &&
    errors.every(
      ({ code, path, message }) =>
        code === 'SCHEMA' && (path === '/combatKit' || /must match "then" schema/.test(message)),
    )
  );
}

async function completeDesignAbilityContract(
  callLlm: PipelineLlmCall,
  candidate: unknown,
  asked: {
    promptText: string;
    creationBrief?: CreationBrief;
    recentMechanics?: MechanicalFingerprint[];
  },
): Promise<unknown> {
  if (!isRecord(candidate)) return candidate;
  if (candidate.archetype !== 'platformer') {
    const complete = Object.prototype.hasOwnProperty.call(candidate, 'abilityLoadout')
      ? candidate
      : { ...candidate, abilityLoadout: [] };
    // Muse Wonder leaves the style field out, and does so again when told
    // (2026-12-23: 5 of 5 shooter designs, the one fighter design).
    if (complete.archetype === 'shooter' && complete.shooterStyle === undefined)
      return { ...complete, shooterStyle: shooterStyleInWords(complete) };
    if (complete.archetype === 'fighter' && complete.fighterStyle === undefined)
      return {
        ...complete,
        fighterStyle: fighterStyleInWords(
          complete,
          `${asked.promptText}\n${asked.creationBrief?.details ?? ''}`,
          fighterStylePreference(asked.recentMechanics ?? []),
        ),
      };
    if (complete.archetype === 'racing' && complete.racingIdentity === undefined) {
      const racingIdentity = await missingDesignField(callLlm, 'racingIdentity', {
        prompt: buildRacingIdentityPrompt(
          complete,
          `${asked.promptText}\n${asked.creationBrief?.details ?? ''}`,
        ),
        label: 'Racers chosen',
      });
      if (isRecord(racingIdentity)) return { ...complete, racingIdentity };
    }
    if (combatKitIsOnlyDesignError(complete)) {
      try {
        const completion = await callLlm('design', buildAdventureCombatKitPrompt(complete), {
          label: 'Equipment selected',
          stage: 'designing',
          repair: true,
          reasoningEffort: 'minimal',
        });
        if (isRecord(completion) && completion.combatKit)
          return { ...complete, combatKit: completion.combatKit };
      } catch (error) {
        if (
          error instanceof PipelineError &&
          ['auth', 'timeout', 'call-timeout', 'provider-unavailable'].includes(error.code)
        ) {
          throw error;
        }
        // The ordinary redraft handles it.
      }
    }
    return complete;
  }
  const design = withKitMovement(candidate);
  if (Array.isArray(design.abilityLoadout) && design.abilityLoadout.length > 0) {
    return design;
  }

  const abilityLoadout = await missingDesignField(callLlm, 'abilityLoadout', {
    prompt: buildPlatformerAbilityLoadoutPrompt(design),
    label: 'Abilities selected',
  });
  return Array.isArray(abilityLoadout) ? { ...design, abilityLoadout } : design;
}

/** A wall-jump kit has only one movement. Muse Wonder writes the old `feel`
 * beside it, and does so again when told (2026-12-29: 2 of 2 designs). */
function withKitMovement(design: Record<string, unknown>): Record<string, unknown> {
  if (platformerMechanics(design as Partial<PlatformerSpec>).traversal !== 'wallJump')
    return design;
  const { feel: _unused, ...rest } = design;
  return { ...rest, movementProfile: 'precision' };
}

/** One field of a design, asked for by itself; undefined when that fails. */
async function missingDesignField(
  callLlm: PipelineLlmCall,
  field: string,
  { prompt, label }: { prompt: BuiltPrompt; label: string },
): Promise<unknown> {
  try {
    const completion = await callLlm('design', prompt, {
      label,
      stage: 'designing',
      repair: true,
      reasoningEffort: 'minimal',
    });
    return isRecord(completion) ? completion[field] : undefined;
  } catch (error) {
    if (
      error instanceof PipelineError &&
      ['auth', 'timeout', 'call-timeout', 'provider-unavailable'].includes(error.code)
    ) {
      throw error;
    }
    // Let the ordinary full-design redraft path handle a malformed focused response.
    return undefined;
  }
}

function isOptionalGeneratedArtProviderFailure(error: unknown): boolean {
  return (
    error instanceof PipelineError &&
    (error.code === 'image-provider-error' || error.code === 'image-content-policy')
  );
}

const STORY_ASSET_ROLES = {
  intro: 'storyIntro',
  boss: 'storyBoss',
  victory: 'storyVictory',
  defeat: 'storyDefeat',
} as const satisfies Record<StoryArtRole, GeneratedGameAssetRole>;

function isImageContentPolicyViolation(error: unknown): boolean {
  return (
    error instanceof ProviderHttpError &&
    error.status === 400 &&
    /content_policy_violation|content management policy/i.test(`${error.body} ${error.message}`)
  );
}

export interface NewJobInputs {
  promptText: string;
  sourceKind: 'voice' | 'preset' | 'surprise' | 'typed';
  presetId?: string;
  /** Explicit engine chosen by the player; authoritative over model classification.
   * `platformer2` only when the platformer2 switch let the request through
   * (platformer2-settings.ts); it is designed as a platformer, see
   * `designArchetypeFor`. `shooter2`, `hshooter2`, `fighter2`, `racing2` and
   * `adventure2` likewise (shooter2-settings.ts, hshooter2-settings.ts,
   * fighter2-settings.ts, racing2-settings.ts, adventure2-settings.ts). */
  requestedArchetype?: RuntimeArchetypeId;
  /** User-approved guided creation inputs. */
  creationBrief?: CreationBrief;
  photo?: Buffer;
  idempotencyKey: string;
}

/** The feed's line when a platformer2 hero is made, by outcome (plain words
 * for the kiosk owner; the outcome id is in the event's data). */
/** How late an image request is before a second copy is sent, and how many
 * second copies may be out at once (see `imageSecondRequestAfterMs`). */
export const IMAGE_SECOND_REQUEST_AFTER_MS = 45_000;
const MAX_SECOND_IMAGE_REQUESTS = 2;
const HERO_READY_MESSAGES: Record<Platformer2HeroRecord['outcome'], string> = {
  generated: 'The hero is ready',
  'plain-head': 'The hero is ready, with a plain head',
  'builtin-plain': 'The hero is ready, as the built-in mannequin',
};

const FIGHTER_ROSTER_ASSET_ROLES = {
  player: 'fighterPlayerAtlas',
  opponent1: 'fighterOpponent1Atlas',
  opponent2: 'fighterOpponent2Atlas',
  opponent3: 'fighterOpponent3Atlas',
  boss: 'fighterBossAtlas',
} as const satisfies Record<FighterRosterSlot, GeneratedGameAssetRole>;

const PLATFORMER_ASSET_ROLES = {
  idle: 'platformerIdle',
  sideIdle: 'platformerSideIdle',
  walk1: 'platformerWalk1',
  walk2: 'platformerWalk2',
  jump: 'platformerJump',
} as const satisfies Record<GeneratedPlatformerPose, GeneratedGameAssetRole>;

const ADVENTURE_PLAYER_ASSET_ROLES = {
  downIdle: 'adventurePlayerDownIdle',
  downWalk: 'adventurePlayerDownWalk',
  upIdle: 'adventurePlayerUpIdle',
  upWalk: 'adventurePlayerUpWalk',
  sideIdle: 'adventurePlayerSideIdle',
  sideWalk: 'adventurePlayerSideWalk',
  downMelee: 'adventurePlayerDownMelee',
  upMelee: 'adventurePlayerUpMelee',
  sideMelee: 'adventurePlayerSideMelee',
  downSecondary: 'adventurePlayerDownSecondary',
  upSecondary: 'adventurePlayerUpSecondary',
  sideSecondary: 'adventurePlayerSideSecondary',
} as const satisfies Record<GeneratedAdventurePlayerPose, GeneratedGameAssetRole>;

/** platformer2 "open early": how long the open waits for level 1 art that is
 * not there once the hero and key art are done, and the pause before late
 * pieces are copied into the stored game. The wait starts about when level
 * 1's image calls do, so it has to cover a call that is asked a second time
 * at 45 s (hedge.ts) and then answered: at 25 s one live game opened with
 * stand-ins for all of level 1, whose art arrived 20 to 51 s after its calls
 * began. */
const openEarlyGraceMs = (): number => {
  const value = Number(process.env.SPARKADE_PLATFORMER2_OPEN_GRACE_MS);
  return Number.isFinite(value) && value >= 0 && process.env.SPARKADE_PLATFORMER2_OPEN_GRACE_MS
    ? value
    : 75_000;
};
const OPEN_EARLY_COPY_PAUSE_MS = 500;

const PLATFORMER_ENEMY_ASSET_ROLES = {
  walker: 'platformerEnemyWalker',
  flyer: 'platformerEnemyFlyer',
  shooter: 'platformerEnemyShooter',
  chaser: 'platformerEnemyChaser',
} as const satisfies Record<GeneratedPlatformerEnemy, GeneratedGameAssetRole>;

const PLATFORMER_PROP_ASSET_ROLES = {
  collectible: 'platformerPropCollectible',
  health: 'platformerPropHealth',
  powerup: 'platformerPropPowerup',
  powerupDoubleJump: 'platformerPropPowerupDoubleJump',
  powerupProjectile: 'platformerPropPowerupProjectile',
  powerupShield: 'platformerPropPowerupShield',
  heroProjectile: 'platformerPropHeroProjectile',
  enemyProjectile: 'platformerPropEnemyProjectile',
} as const satisfies Record<GeneratedPlatformerProp, GeneratedGameAssetRole>;

const PLATFORMER_FIXTURE_ASSET_ROLES = {
  exitGate: 'platformerPropExitGate',
  checkpoint: 'platformerPropCheckpoint',
  spring: 'platformerPropSpring',
} as const satisfies Record<GeneratedPlatformerFixture, GeneratedGameAssetRole>;

const PLATFORMER_ABILITY_PROP_ROLES = {
  doubleJump: 'powerupDoubleJump',
  projectile: 'powerupProjectile',
  shield: 'powerupShield',
} as const satisfies Record<PlatformerAbilityKind, GeneratedPlatformerProp>;

const PLATFORMER_PROP_ABILITY_KINDS: Partial<
  Record<GeneratedPlatformerProp, PlatformerAbilityKind>
> = {
  powerupDoubleJump: 'doubleJump',
  powerupProjectile: 'projectile',
  powerupShield: 'shield',
  heroProjectile: 'projectile',
};

function generatedPlatformerPropRoles(
  spec: PlatformerSpec,
  style: SpriteStyle = 'pixel',
): GeneratedPlatformerProp[] {
  if (!spec.abilityLoadout?.length) {
    return ['collectible', 'health', 'powerup', 'heroProjectile', 'enemyProjectile'];
  }
  // A blaster hero shoots from the start, with or without the pickup: a
  // painted game paints that shot too, so no library pixel shot is left.
  const shoots =
    spec.abilityLoadout.some(({ kind }) => kind === 'projectile') ||
    (style === 'painted' && platformerMechanics(spec).combat === 'blaster');
  return [
    'collectible',
    'health',
    ...spec.abilityLoadout.map(({ kind }) => PLATFORMER_ABILITY_PROP_ROLES[kind]),
    ...(shoots ? (['heroProjectile'] as const) : []),
    'enemyProjectile',
  ];
}

function platformerPropAbility(
  spec: PlatformerSpec,
  role: GeneratedPlatformerProp,
): PlatformerAbility | undefined {
  const kind = PLATFORMER_PROP_ABILITY_KINDS[role];
  return kind ? spec.abilityLoadout?.find((ability) => ability.kind === kind) : undefined;
}

const HSHOOTER_ENEMY_REPLACEMENT_ASSET_ROLES = {
  popcorn: 'hshooterEnemyReplacementPopcorn',
  weaver: 'hshooterEnemyReplacementWeaver',
  tank: 'hshooterEnemyReplacementTank',
  turret: 'hshooterEnemyReplacementTurret',
  kamikaze: 'hshooterEnemyReplacementKamikaze',
} as const satisfies Record<GeneratedHShooterEnemy, PrivateGeneratedAssetRole>;

const SHOOTER_ENEMY_REPLACEMENT_ASSET_ROLES = {
  popcorn: 'shooterEnemyReplacementPopcorn',
  weaver: 'shooterEnemyReplacementWeaver',
  tank: 'shooterEnemyReplacementTank',
  turret: 'shooterEnemyReplacementTurret',
  kamikaze: 'shooterEnemyReplacementKamikaze',
} as const satisfies Record<GeneratedShooterEnemy, PrivateGeneratedAssetRole>;

const ADVENTURE_ENEMY_REPLACEMENT_ASSET_ROLES = {
  walker: ['adventureEnemyReplacementWalker1', 'adventureEnemyReplacementWalker2'],
  flyer: ['adventureEnemyReplacementFlyer1', 'adventureEnemyReplacementFlyer2'],
  shooter: ['adventureEnemyReplacementShooter1', 'adventureEnemyReplacementShooter2'],
  chaser: ['adventureEnemyReplacementChaser1', 'adventureEnemyReplacementChaser2'],
  bruiser: ['adventureEnemyReplacementBruiser1', 'adventureEnemyReplacementBruiser2'],
} as const satisfies Record<GeneratedAdventureEnemy, readonly PrivateGeneratedAssetRole[]>;

const ADVENTURE_OBJECT_REPLACEMENT_ASSET_ROLES = {
  key: ['adventureObjectReplacementKey1', 'adventureObjectReplacementKey2'],
  item: ['adventureObjectReplacementItem1', 'adventureObjectReplacementItem2'],
  secondaryEffect: [
    'adventureObjectReplacementSecondaryEffect1',
    'adventureObjectReplacementSecondaryEffect2',
  ],
  block: ['adventureObjectReplacementBlock1', 'adventureObjectReplacementBlock2'],
} as const satisfies Record<ReplaceableAdventureObject, readonly PrivateGeneratedAssetRole[]>;

/** Board cell rejections as repair diagnostics, so incidents keep the reasons. */
function boardRejectionDiagnostics(
  kind: string,
  failures: readonly { id: string; reason: string }[],
): LintError[] {
  return failures.map(({ id, reason }) => ({
    code: 'GENERATED_ART_CELL_REJECTED',
    path: `/assets/${kind}/${id}`,
    message: reason.slice(0, 300),
  }));
}

/** The player's structured engine choice is authoritative; the design model still gets
 * the instruction, but cannot silently relabel the job by returning another id. */
export function enforceRequestedArchetype(
  design: DesignDoc,
  requestedArchetype?: ArchetypeId,
): DesignDoc {
  return requestedArchetype ? { ...design, archetype: requestedArchetype } : design;
}

function dedupeDiagnostics(diagnostics: readonly LintError[]): LintError[] {
  const seen = new Set<string>();
  return diagnostics.filter((diagnostic) => {
    const key = `${diagnostic.code}\u0000${diagnostic.path}\u0000${diagnostic.message}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** What a job designed as one type is painted as, when that is a V2 type. */
type PaintedAs = Exclude<DevArchetypeId, 'platformer2'> | null;

/** The V2 types whose design answers to other rules than the type it is designed
 * as: an hshooter2 flies through painted caves, and a painted fighter is not
 * told apart by a pixel fighter's colours. */
const DESIGN_LINTS: Partial<Record<NonNullable<PaintedAs>, (spec: GameSpec) => LintError[]>> = {
  hshooter2: (spec) => lintHShooter2Design(spec as HShooterSpec),
  fighter2: (spec) => fighter2.lint(spec),
};

/** An hshooter2's level as it was written, but for its walls, which it has no
 * use for (hshooter2/plain-walls.ts). */
function plainWalledLevel(level: unknown): unknown {
  if (!isRecord(level)) return level;
  const { tileRuns: _tileRuns, ...rest } = level;
  const { scroll, durationS } = rest;
  if (typeof scroll !== 'number' || typeof durationS !== 'number' || !(scroll > 0 && durationS > 0))
    return rest;
  return { ...rest, ...plainWalls({ scroll, durationS }) };
}

function compileGeneratedLevels(
  archetype: ArchetypeId,
  output: unknown,
  paintedAs: PaintedAs,
  requireCompact = false,
): unknown {
  if (paintedAs === 'hshooter2') {
    if (Array.isArray(output)) return output.map(plainWalledLevel);
    if (isRecord(output) && Array.isArray(output['levels']))
      return { ...output, levels: output['levels'].map(plainWalledLevel) };
    throw new TileRunsError('$.levels', 'expected an array');
  }
  if (archetype === 'adventure') {
    const result = structuredClone(output);
    const levels = Array.isArray(result) ? result : isRecord(result) ? result['levels'] : null;
    if (Array.isArray(levels))
      for (const dungeon of levels) {
        if (!isRecord(dungeon) || !Array.isArray(dungeon['rooms'])) continue;
        for (const room of dungeon['rooms'])
          if (isRecord(room) && isRecord(room['puzzle'])) {
            const puzzle = room['puzzle'];
            if (
              ['pushLane', 'cornerTurn', 'splitPlates'].includes(String(puzzle['pattern'])) &&
              [0, 1, 2].includes(Number(puzzle['variant']))
            )
              Object.assign(
                room,
                adventurePuzzleGeometry(
                  puzzle as unknown as import('@sparkade/shared').AdventurePuzzle,
                ),
              );
          }
      }
    return result;
  }
  if (archetype !== 'platformer' && archetype !== 'hshooter') return output;
  if (requireCompact) {
    const levels = Array.isArray(output) ? output : isRecord(output) ? output['levels'] : null;
    if (!Array.isArray(levels)) throw new TileRunsError('$.levels', 'expected an array');
    levels.forEach((level, index) => {
      if (
        !isRecord(level) ||
        !(
          Object.prototype.hasOwnProperty.call(level, 'tileRuns') ||
          (archetype === 'platformer' &&
            (Object.prototype.hasOwnProperty.call(level, 'towerRoute') ||
              Object.prototype.hasOwnProperty.call(level, 'encounterRoute')))
        )
      ) {
        throw new TileRunsError(
          `$.levels[${index}].tileRuns`,
          'compact generation output must include tileRuns (or encounterRoute/towerRoute for platformers) instead of tiles',
        );
      }
    });
  }
  return compileTileRunsStage(archetype, output, { normalizeWidths: true });
}

function compileGeneratedLevel(
  archetype: ArchetypeId,
  level: unknown,
  paintedAs: PaintedAs,
): unknown {
  if (paintedAs === 'hshooter2') return plainWalledLevel(level);
  if (archetype !== 'platformer' && archetype !== 'hshooter') return level;
  if (
    !isRecord(level) ||
    !(
      Object.prototype.hasOwnProperty.call(level, 'tileRuns') ||
      (archetype === 'platformer' &&
        (Object.prototype.hasOwnProperty.call(level, 'towerRoute') ||
          Object.prototype.hasOwnProperty.call(level, 'encounterRoute')))
    )
  ) {
    throw new TileRunsError(
      '$.levels[0].tileRuns',
      'compact generation output must include tileRuns (or encounterRoute/towerRoute for platformers) instead of tiles',
    );
  }
  const compiled = compileTileRunsStage(
    archetype,
    { levels: [level] },
    { normalizeWidths: true },
  ) as { levels: unknown[] };
  return compiled.levels[0];
}

function canonicalLevelsFallback(
  archetype: ArchetypeId,
  output: unknown,
  compactError: TileRunsError,
  paintedAs: PaintedAs,
): unknown {
  const canonical = compileGeneratedLevels(archetype, output, paintedAs);
  const errors = validateAgainst(
    `canonical-fallback:${archetype}:levels`,
    stageSchema(archetype, 'levels'),
    canonical,
  );
  if (errors.length) throw compactError;
  return canonical;
}

/** Faults that `repairPlatformerExitRoutes` mends without asking anybody. */
const ROUTE_CODES = new Set([
  'PLAT_EXIT_UNREACHABLE',
  'PLAT_SOFTLOCK_REGION',
  'PLAT_NO_CHECKPOINT',
]);

/** Whether laying a plain route through the failing levels could be all that is
 * needed. */
function onlyRouteFaults(archetype: ArchetypeId, diagnostics: LintError[]): boolean {
  const indexes = failingLevelIndexes(diagnostics);
  return (
    archetype === 'platformer' &&
    indexes.length > 0 &&
    diagnostics.every(
      ({ code, path }) =>
        ROUTE_CODES.has(code) &&
        indexes.some(
          (index) => path === `/levels/${index}` || path.startsWith(`/levels/${index}/`),
        ),
    )
  );
}

function canonicalLevelFallback(level: unknown, compactError: TileRunsError): unknown {
  if (
    isRecord(level) &&
    Array.isArray(level['tiles']) &&
    !Object.prototype.hasOwnProperty.call(level, 'tileRuns')
  ) {
    return level;
  }
  throw compactError;
}

function tileRunsDiagnostic(error: TileRunsError, levelIndex?: number): LintError {
  let pointer = error.path
    .replace(/^\$\.?/, '/')
    .replace(/\[(\d+)\]/g, '/$1')
    .replace(/\./g, '/')
    .replace(/\/{2,}/g, '/');
  if (levelIndex !== undefined) {
    pointer = pointer.replace(/^\/levels\/0(?=\/|$)/, `/levels/${levelIndex}`);
  }
  return {
    code: 'TILE_RUNS_INVALID',
    path: pointer.startsWith('/') ? pointer : '/levels',
    message: error.message,
  };
}

export function designOutputDiagnostics(raw: unknown): LintError[] {
  const schema = validateDesignSchema(raw);
  if (schema.length || !isRecord(raw)) return schema;
  if (raw.archetype === 'platformer' && Array.isArray(raw.abilityLoadout)) {
    const kinds = raw.abilityLoadout.flatMap((ability) =>
      isRecord(ability) && typeof ability.kind === 'string' ? [ability.kind] : [],
    );
    if (new Set(kinds).size !== kinds.length) {
      return [
        {
          code: 'PLAT_ABILITY_DUPLICATE',
          path: '/abilityLoadout',
          message: 'choose distinct platformer ability behavior kinds',
        },
      ];
    }
  }
  if (raw.archetype === 'platformer') {
    const styleErrors = platformerStyleDiagnostics(raw as unknown as PlatformerSpec);
    if (styleErrors.length) return styleErrors;
  }
  // Reuse the same inert-string scan applied to the assembled game. Supplying
  // an empty sprite roster keeps design fields at their natural JSON paths.
  return securityScan({
    ...raw,
    sprites: { custom: {}, assign: {} },
  } as unknown as GameSpec);
}

/**
 * A JSON parse failure at the model's completion ceiling is usually truncation,
 * not a request that benefits from repeating the same ceiling. Grow only the
 * retry allowance, conservatively and with a hard +4k cap, so a rare malformed
 * response cannot turn into an unbounded generation bill.
 */
export function parseRetryTokenBudget(baseTokens: number, retryAttempt: number): number {
  const base = Number.isFinite(baseTokens) ? Math.max(1, Math.round(baseTokens)) : 1;
  const attempt = Number.isFinite(retryAttempt) ? Math.max(1, Math.floor(retryAttempt)) : 1;
  return Math.min(base + 4000, Math.ceil(base * (1 + attempt * 0.25)));
}

/**
 * Level geometry already gets its creative direction from the design pass.
 * Live Muse runs at temperature 1 spent 10.5k tokens and truncated, while the
 * otherwise identical temperature-0 retries completed in 6.5-7.1k tokens.
 * Keep that heavy structured stage deterministic from its first call; every
 * retry remains deterministic for all stages.
 */
export function generationTemperature(
  stage: StageName,
  retryAttempt: number,
  requested?: number,
): number | undefined {
  return retryAttempt > 0 || stage === 'levels' ? 0 : requested;
}

interface SpecParts {
  player?: unknown;
  levels?: unknown;
  entities?: {
    sprites: unknown;
    boss: unknown;
    sfx?: unknown;
    backdrop?: unknown;
    weather?: unknown;
    lighting?: unknown;
    juice?: unknown;
  };
  music?: unknown;
}

/** One player-strip candidate: gameplay strip plus its HR reference. */
export interface RacingPlayerStripCandidate {
  gameplay: Buffer;
  presentationReference: Buffer;
}

/** Semantic verdict for one player-strip review, in judge vocabulary. */
export interface RacingPlayerStripVerdict {
  accepted: boolean;
  /** Fail-closed category: 'none' on a reject means a full repaint. */
  kind: RacingSlotCorrectionKind;
  guidance: string;
  /** false when a bank cell failed the rear-camera check. */
  banksUsable?: boolean;
}

export type RacingPlayerReviewPhase = 'initial' | 'corrected' | 'verify';

/** The shipped player strip; `leastBad` marks a still-rejected pick, or a
 * `refused` bank edit whose approved neutral ships with engine lean. */
export interface RacingPlayerStripSelection extends RacingPlayerStripCandidate {
  leastBad?: RacingLeastBadChoice & { candidates: number; refused?: true };
}

/**
 * Injected player-strip operations. Every review MUST run the same complete
 * semantic gate; repairBanks MUST preserve the accepted neutral cell and its
 * HR presentation reference (no unrelated story/portrait regeneration).
 * Provider policy refusals propagate out of every op — the sequence never
 * catches them into another repair attempt.
 */
export interface RacingPlayerStripRepairOps {
  generateInitial(): Promise<RacingPlayerStripCandidate>;
  review(gameplay: Buffer, phase: RacingPlayerReviewPhase): Promise<RacingPlayerStripVerdict>;
  repaint(guidance: string): Promise<RacingPlayerStripCandidate>;
  repairBanks(
    current: RacingPlayerStripCandidate,
    guidance: string,
  ): Promise<RacingPlayerStripCandidate>;
  swapBankCells(gameplay: Buffer): Promise<Buffer>;
  onRepair(kind: 'banking' | 'vehicle' | 'swap'): void;
  /** Muse ranks every reviewed candidate once the budget is spent. */
  chooseLeastBad(candidates: RacingLeastBadCandidate[]): Promise<RacingLeastBadChoice>;
}

/**
 * Bounded category-aware player-strip repair BEFORE the reference freezes.
 * Re-reads the CURRENT verdict category every round: at most one full
 * repaint (vehicle verdict) and one two-image bank repair (banking verdict).
 * The bank cell swap runs at most once, only after a bank correction and
 * only while the verdict is still banking. Every candidate — initial,
 * repaint, bank repair, swap — passes the SAME complete semantic gate. A
 * strip still rejected when the budget is spent does not fail the game:
 * Muse picks the least-bad reviewed candidate (optionally rear-only), never
 * a loosened gate or a silent artless fallback. Image budget: 1 initial +
 * 1 repaint + 2 bank edits; reviews: at most 4, plus one ranking call.
 */
export async function runRacingPlayerStripRepair(
  ops: RacingPlayerStripRepairOps,
): Promise<RacingPlayerStripSelection> {
  let candidate = await ops.generateInitial();
  let verdict = await ops.review(candidate.gameplay, 'initial');
  const reviewed: { candidate: RacingPlayerStripCandidate; verdict: RacingPlayerStripVerdict }[] = [
    { candidate, verdict },
  ];
  const review = async (phase: RacingPlayerReviewPhase): Promise<void> => {
    verdict = await ops.review(candidate.gameplay, phase);
    reviewed.push({ candidate, verdict });
  };
  let didRepaint = false;
  let didBankRepair = false;
  let didSwap = false;
  while (!verdict.accepted) {
    const banking = verdict.kind === 'banking';
    if (banking && !didBankRepair) {
      ops.onRepair('banking');
      try {
        candidate = await ops.repairBanks(candidate, verdict.guidance);
      } catch (error) {
        // A banking verdict already approved this neutral. A declined bank
        // edit keeps it with engine lean, as rivals do, without another call.
        if (!(error instanceof PipelineError) || error.code !== 'image-content-policy') throw error;
        return {
          ...candidate,
          leastBad: {
            index: reviewed.length - 1,
            rearOnly: true,
            rationale: RACING_BANK_FALLBACK_REASON,
            candidates: reviewed.length,
            refused: true,
          },
        };
      }
      didBankRepair = true;
      await review('corrected');
    } else if (!banking && !didRepaint) {
      ops.onRepair('vehicle');
      candidate = await ops.repaint(verdict.guidance);
      didRepaint = true;
      await review('corrected');
    } else if (banking && didBankRepair && !didSwap) {
      // Image edits sometimes return correct opposite rolls under the wrong
      // labels. One cell-order repair after the bank correction, then the
      // same complete review; never mirror or waive a verdict.
      ops.onRepair('swap');
      candidate = { ...candidate, gameplay: await ops.swapBankCells(candidate.gameplay) };
      didSwap = true;
      await review('verify');
    } else {
      break;
    }
  }
  if (verdict.accepted) return candidate;
  const choice = await ops.chooseLeastBad(
    reviewed.map((entry) => ({
      png: entry.candidate.gameplay,
      rejection: entry.verdict.guidance,
      ...(entry.verdict.banksUsable === undefined
        ? {}
        : { banksUsable: entry.verdict.banksUsable }),
    })),
  );
  const picked = reviewed[choice.index];
  if (!picked) throw new Error(`Least-bad selection chose unknown candidate ${choice.index}`);
  return { ...picked.candidate, leastBad: { ...choice, candidates: reviewed.length } };
}

/** One rival's correction in a repair round. `exhausted` spends no call. */
export type RacingRivalRepairAction = 'repaint' | 'bank' | 'swap' | 'exhausted';

/** Per-rival repair budgets consumed by the round loop below. */
export interface RacingRivalRepairState {
  didRepaint: boolean;
  didBankRepair: boolean;
  didSwap: boolean;
}

export function freshRacingRivalRepairState(): RacingRivalRepairState {
  return { didRepaint: false, didBankRepair: false, didSwap: false };
}

/** Backstop on correction rounds; natural termination needs at most 4
 * (repaint, bank, swap, then an all-exhausted pass that breaks). */
export const RACING_RIVAL_REPAIR_MAX_ROUNDS = 4;

/**
 * One rival's repair for the CURRENT verdict category: a banking verdict
 * takes the neutral-preserving two-image bank correction, anything else
 * (vehicle, none, unknown — fail-closed) takes one full repaint, and the
 * cell-order swap runs only after a bank correction while the verdict is
 * still banking. Each budget spends once; afterwards the rival is exhausted
 * and must not be retried.
 */
export function planRacingRivalRepair(
  kind: RacingSlotCorrectionKind,
  state: RacingRivalRepairState,
): RacingRivalRepairAction {
  if (kind === 'banking' && !state.didBankRepair) return 'bank';
  if (kind !== 'banking' && !state.didRepaint) return 'repaint';
  if (kind === 'banking' && state.didBankRepair && !state.didSwap) return 'swap';
  return 'exhausted';
}

export interface RacingRivalRoundAction {
  id: string;
  action: RacingRivalRepairAction;
}

/**
 * Pure per-round plan for the rival repair loop. Re-reads the CURRENT
 * rejected ids and categories every round: approved rivals (durable
 * selections riding as reference-only rows) are never redone, and each
 * pending rival gets exactly its planner action — including `exhausted`,
 * which the loop must answer with no call.
 */
export function planRacingRivalRepairRound(
  rejectedIds: readonly string[],
  correctionKinds: Readonly<Record<string, RacingSlotCorrectionKind>>,
  approvedIds: ReadonlySet<string>,
  states: ReadonlyMap<string, RacingRivalRepairState>,
): RacingRivalRoundAction[] {
  const actions: RacingRivalRoundAction[] = [];
  for (const id of rejectedIds) {
    if (approvedIds.has(id)) continue;
    const kind = correctionKinds[id] ?? 'vehicle';
    actions.push({
      id,
      action: planRacingRivalRepair(kind, states.get(id) ?? freshRacingRivalRepairState()),
    });
  }
  return actions;
}

export class GenerationRunner {
  private queue: string[] = [];
  private active = new Set<string>(); // jobs currently running (up to maxConcurrent)
  private readonly maxConcurrent = Math.max(
    1,
    Number(process.env.SPARKADE_GEN_CONCURRENCY) || GENERATION.maxConcurrentJobs,
  );
  private aborts = new Map<string, AbortController>();
  private canceled = new Set<string>();
  private activeImageCalls = 0;
  private readonly maxConcurrentImageCalls = Math.max(
    1,
    Number(process.env.SPARKADE_IMAGE_CONCURRENCY) || GENERATION.maxConcurrentImageCalls,
  );
  private imageCallWaiters: Array<{
    signal: AbortSignal;
    resolve: (release: () => void) => void;
    reject: (error: Error) => void;
    onAbort: () => void;
  }> = [];
  /** The platformer2 hero's lane (its head step's image edits and face
   * segmentations): up to this many hero calls run on slots of their own,
   * above the shared limit, so the head never waits behind a job's bulk art.
   * More hero calls than that take the next free shared slot ahead of every
   * other waiter. With no hero call the shared queue is exactly as before. */
  private activeHeroImageCalls = 0;
  private readonly heroImageSlots = Math.max(
    0,
    Number(process.env.SPARKADE_HERO_IMAGE_SLOTS ?? HERO_IMAGE_SLOTS) || 0,
  );
  private heroImageCallWaiters: typeof this.imageCallWaiters = [];
  /** platformer2 "open early": jobs whose game is already playable while the
   * rest of its art is painted. Their image calls wait behind every job that
   * is still working toward a playable game (the `later` lane). */
  private readonly openedJobs = new Set<string>();
  private laterImageCallWaiters: typeof this.imageCallWaiters = [];
  /** Per opened game: the asset roles that may still arrive or change. */
  private readonly finishing = new Map<string, { pending: string[] }>();
  /** An image request with no answer after this long is sent a second time
   * beside the first (see providers/hedge.ts). 45 s is past 19 in 20 of the
   * requests that do answer, so about one request in twenty costs a second
   * image, and one that hangs costs 45 s instead of its whole time limit.
   * 0 turns it off. */
  private readonly imageSecondRequestAfterMs = Math.max(
    0,
    Number(process.env.SPARKADE_IMAGE_SECOND_REQUEST_MS ?? IMAGE_SECOND_REQUEST_AFTER_MS) || 0,
  );
  /** Second requests in flight, across all jobs. When the provider is slow
   * for everyone, doubling every request would only load it further. */
  private activeSecondImageRequests = 0;
  private readonly incidents: IncidentStore | null;

  constructor(
    private db: PipelineStore,
    private files: GameFiles,
    private configStore: Pick<ConfigStore, 'get'>,
    private hub: SseHub,
    private readonly historyForJob?: (jobId: string) => GameRow[],
    private readonly durable?: DurablePipelineCalls,
  ) {
    // A few pure semaphore tests intentionally provide a minimal file-store
    // double. Incident capture is best-effort telemetry, never a prerequisite
    // for constructing or running the generation machinery.
    this.incidents = typeof files.dir === 'string' ? new IncidentStore(files.dir) : null;
  }

  /** Called at boot: interrupted jobs -> failed-retryable (never stuck "Generating").
   * A job cut off after its game was opened early is closed instead: the game
   * stays playable with the art it has, and its staging (the photo) is dropped. */
  reconcile(): void {
    for (const jobId of this.db.closeInterruptedOpenJobs()) this.files.discardStaging(jobId);
    this.db.reconcileInterruptedJobs();
  }

  isBusy(): boolean {
    return this.active.size > 0;
  }

  /** For a game that was opened early and is still being finished: the asset
   * roles that may still arrive. Null for every other game, including one
   * whose background work has ended (or was cut off by a restart). */
  lateArt(gameId: string): { finishing: true; pending: string[] } | null {
    const state = this.finishing.get(gameId);
    return state ? { finishing: true, pending: [...state.pending] } : null;
  }

  private publishFeed(input: {
    jobId: string;
    gameId: string;
    attempt: number;
    kind: GenerationFeedKind;
    stage?: JobStage;
    message: string;
    payload?: Record<string, unknown>;
  }): void {
    try {
      const event = this.db.appendGenerationEvent(input);
      this.hub.emit({ type: 'feed', jobId: input.jobId, event });
    } catch (error) {
      // The canonical job row remains the source of truth if the optional
      // presentation history cannot be written (for example, a nearly-full disk).
      console.warn('could not append generation feed event:', error);
    }
  }

  /** v2ArtConfig, or the config as it is when a setting it reads was edited to
   * something it does not know since this server started. */
  private v2Pictures(
    { requestedArchetype }: { requestedArchetype?: string },
    config: SparkadeConfig,
    env?: Record<string, string | undefined>,
  ): SparkadeConfig {
    try {
      return v2ArtConfig(requestedArchetype, config, env);
    } catch (error) {
      console.warn(
        `${requestedArchetype} setting ignored:`,
        error instanceof Error ? error.message : error,
      );
      return config;
    }
  }

  createJob(
    inputs: NewJobInputs,
    options: { defer?: boolean } = {},
  ): { jobId: string; gameId: string } {
    const existing = this.db.getJobByIdempotencyKey(inputs.idempotencyKey);
    if (existing) return { jobId: existing.id, gameId: existing.gameId };

    const gameId = `g-${nanoid(10)
      .toLowerCase()
      .replace(/[^a-z0-9]/g, 'x')}`;
    const jobId = `j-${nanoid(12)}`;
    const seed = randomInt(0, 2147483647);
    // A V2 job's pictures have their own model, which its price snapshot names
    // from the start.
    const config = this.v2Pictures(inputs, this.configStore.get());
    // A platformer2 job that writes with platformer2.textModel is priced with
    // that model's rows from the start, so a cloud host's ledger and spend
    // limits (which read the job's price snapshot) know the model too. A
    // `pricing` row in the config still wins.
    const snapshot =
      wantsLibraryHero(inputs) && platformer2TextModel(config) !== null
        ? { ...structuredClone(PLATFORMER2_TEXT_PRICING), ...this.snapshotPricing(config) }
        : this.snapshotPricing(config);
    const title = inputs.promptText.slice(0, 28).trim() || 'New game';

    // Persist BEFORE any work: photo to staging, then job + game rows.
    if (inputs.photo) {
      const dir = this.files.stagingFor(jobId);
      writeFileSync(join(dir, 'photo.jpg'), inputs.photo, { mode: 0o600 });
    }
    this.db.insertJob(
      {
        id: jobId,
        gameId,
        status: 'queued',
        stage: 'queued',
        detail: 'Waiting in line',
        promptText: inputs.promptText,
        sourceKind: inputs.sourceKind,
        ...(inputs.presetId ? { presetId: inputs.presetId } : {}),
        ...(inputs.requestedArchetype ? { requestedArchetype: inputs.requestedArchetype } : {}),
        ...(inputs.creationBrief ? { creationBrief: inputs.creationBrief } : {}),
        seed,
        idempotencyKey: inputs.idempotencyKey,
        hasPhoto: !!inputs.photo,
        createdAt: nowIso(),
        costSoFarUsd: 0,
        attempt: 1,
      },
      snapshot,
      {
        model: config.imageGeneration.model,
        perImageUsd: Number.isFinite(config.imageGeneration.pricePerImageUsd)
          ? Math.max(0, config.imageGeneration.pricePerImageUsd)
          : null,
      },
    );
    this.db.upsertGame({
      id: gameId,
      title,
      tagline: 'Generating…',
      archetype: designArchetypeFor(inputs.requestedArchetype) ?? 'platformer',
      status: 'queued',
      createdAt: nowIso(),
      golden: false,
      jobId,
      costUsd: 0,
      cover: null,
      failure: null,
      engineVersion: ENGINE_VERSION,
      archetypeVersion: '',
    });
    const makes =
      wantsLibraryHero(inputs) ||
      makesShooter2(inputs) ||
      makesHShooter2(inputs) ||
      makesFighter2(inputs) ||
      makesRacing2(inputs) ||
      makesAdventure2(inputs)
        ? inputs.requestedArchetype
        : undefined;
    this.publishFeed({
      jobId,
      gameId,
      attempt: 1,
      kind: 'progress',
      stage: 'queued',
      message: 'Creation brief approved — waiting in line',
      ...(inputs.creationBrief || makes
        ? {
            payload: {
              ...(inputs.creationBrief
                ? {
                    archetype: inputs.creationBrief.archetype ?? null,
                    heroName: inputs.creationBrief.heroName ?? null,
                    details: inputs.creationBrief.details ?? null,
                  }
                : {}),
              // The brief says `platformer` for a platformer2 job too, and
              // `shooter` (or `hshooter`) for a painted one. The building screen opens its
              // waiting room on this.
              ...(makes ? { makes } : {}),
              // An adventure's teaches what the game is built around.
              ...(makesAdventure2(inputs)
                ? {
                    idea: adventure2IdeaFor(
                      { ...inputs, id: jobId },
                      config,
                      this.durable ? {} : process.env,
                    ),
                  }
                : {}),
            },
          }
        : {}),
    });
    if (!options.defer) this.enqueue(jobId);
    return { jobId, gameId };
  }

  /** Cloud ownership and job rows commit together before execution starts. */
  startJob(jobId: string): void {
    if (this.db.getJob(jobId)?.status === 'queued' && !this.active.has(jobId)) this.enqueue(jobId);
  }

  /** A persistent cloud worker recovers queued work and bounded interrupted
   * attempts. Ordinary failed jobs still require an explicit retry. */
  recoverCloudJobs(): void {
    const interrupted = this.db
      .listJobs()
      .filter((job) => ['running', 'waiting-network'].includes(job.status));
    for (const job of interrupted) {
      this.db.updateJob(job.id, {
        status: 'failed',
        stage: 'failed',
        error: {
          code: 'interrupted',
          message: 'The generation worker restarted. Retry to continue.',
          stage: job.stage,
        },
      });
      this.db.setGameStatus(job.gameId, 'failed');
      if (job.attempt < 3) this.retryJob(job.gameId);
    }
    for (const job of this.db.listJobs()) if (job.status === 'queued') this.startJob(job.id);
  }

  /** Re-run failed generation from stored inputs; cost history is preserved. */
  retryJob(gameId: string): { jobId: string } | null {
    const job = this.db.getJobForGame(gameId);
    if (!job || (job.status !== 'failed' && job.status !== 'canceled')) return null;
    this.canceled.delete(job.id);
    try {
      this.incidents?.markRetry(job.id, job.attempt, job.attempt + 1, 'running');
    } catch (error) {
      console.warn('could not update generation incident retry state:', error);
    }
    this.db.updateJob(job.id, {
      status: 'queued',
      stage: 'queued',
      detail: 'Retrying',
      error: null,
      attempt: job.attempt + 1,
    });
    // Clear only the visible preview. Durable raw checkpoints remain available
    // to the next attempt, which validates and restores every healthy completed
    // stage while regenerating the recorded failing owner. The photo and cost
    // history are preserved as before.
    this.db.resetGameForRetry(gameId, job.promptText.slice(0, 28).trim() || 'New game');
    this.files.clearPartial(job.id);
    this.publishFeed({
      jobId: job.id,
      gameId,
      attempt: job.attempt + 1,
      kind: 'progress',
      stage: 'queued',
      message: `Retry ${job.attempt + 1} queued — restoring completed work`,
    });
    this.enqueue(job.id);
    return { jobId: job.id };
  }

  /** Cancel a running/queued job (used by game delete). */
  cancelForGame(gameId: string): void {
    const job = this.db.getJobForGame(gameId);
    if (!job) return;
    this.canceled.add(job.id);
    this.queue = this.queue.filter((j) => j !== job.id);
    this.aborts.get(job.id)?.abort();
    if (job.status === 'queued' || job.status === 'running' || job.status === 'waiting-network') {
      this.db.updateJob(job.id, { status: 'canceled', finishedAt: nowIso() });
    }
    this.files.discardStaging(job.id);
  }

  private enqueue(jobId: string): void {
    if (!this.queue.includes(jobId)) this.queue.push(jobId);
    this.pump();
  }

  /** Start jobs until the concurrency cap is reached. Jobs run independently
   *  (isolated staging + abort + DB rows), so several proceed in parallel and
   *  their model-call waits overlap. */
  private pump(): void {
    while (this.active.size < this.maxConcurrent && this.queue.length > 0) {
      const jobId = this.queue.shift()!;
      this.active.add(jobId);
      void this.runOne(jobId);
    }
  }

  private async runOne(jobId: string): Promise<void> {
    try {
      await this.execute(jobId);
    } finally {
      this.active.delete(jobId);
      this.pump(); // fill the freed slot
    }
  }

  private snapshotPricing(config: SparkadeConfig): PriceSnapshot {
    return structuredClone(config.pricing);
  }

  /** FIFO semaphore shared by every running job. The slot is held only for the
   * provider request itself, never validation, local image work, or backoff. */
  /** One image request, sent again beside itself if it is late. `onSecond`
   * is told when the second request goes out. */
  private secondRequestIfLate<T>(
    signal: AbortSignal,
    call: (signal: AbortSignal) => Promise<T>,
    onSecond?: () => void,
  ): Promise<T> {
    let second = false;
    return hedged(call, {
      afterMs: this.imageSecondRequestAfterMs,
      signal,
      allow: () => this.activeSecondImageRequests < MAX_SECOND_IMAGE_REQUESTS,
      onSecond: () => {
        second = true;
        this.activeSecondImageRequests++;
        onSecond?.();
      },
    }).finally(() => {
      if (second) this.activeSecondImageRequests--;
    });
  }

  private async withImageCallSlot<T>(
    signal: AbortSignal,
    call: () => Promise<T>,
    lane: 'shared' | 'hero' | 'later' = 'shared',
  ): Promise<T> {
    const release = await (lane === 'hero'
      ? this.acquireHeroImageCallSlot(signal)
      : lane === 'later'
        ? this.acquireLaterImageCallSlot(signal)
        : this.acquireImageCallSlot(signal));
    try {
      return await call();
    } finally {
      release();
    }
  }

  private acquireImageCallSlot(signal: AbortSignal): Promise<() => void> {
    if (signal.aborted) return Promise.reject(new Error('image request canceled'));
    if (this.activeImageCalls < this.maxConcurrentImageCalls) {
      this.activeImageCalls++;
      return Promise.resolve(() => this.releaseImageCallSlot());
    }
    return this.waitForImageCallSlot(signal, this.imageCallWaiters);
  }

  /** A call of a job whose game is already playable: a free slot when nobody
   * else is waiting, else behind every hero and shared waiter. */
  private acquireLaterImageCallSlot(signal: AbortSignal): Promise<() => void> {
    if (signal.aborted) return Promise.reject(new Error('image request canceled'));
    if (
      this.activeImageCalls < this.maxConcurrentImageCalls &&
      !this.imageCallWaiters.length &&
      !this.heroImageCallWaiters.length
    ) {
      this.activeImageCalls++;
      return Promise.resolve(() => this.releaseImageCallSlot());
    }
    return this.waitForImageCallSlot(signal, this.laterImageCallWaiters);
  }

  /** A hero call: its own lane first, then a free shared slot, else first in line. */
  private acquireHeroImageCallSlot(signal: AbortSignal): Promise<() => void> {
    if (signal.aborted) return Promise.reject(new Error('image request canceled'));
    if (this.activeHeroImageCalls < this.heroImageSlots) {
      this.activeHeroImageCalls++;
      return Promise.resolve(() => this.releaseHeroImageCallSlot());
    }
    if (this.activeImageCalls < this.maxConcurrentImageCalls) {
      this.activeImageCalls++;
      return Promise.resolve(() => this.releaseImageCallSlot());
    }
    return this.waitForImageCallSlot(signal, this.heroImageCallWaiters);
  }

  private waitForImageCallSlot(
    signal: AbortSignal,
    waiters: typeof this.imageCallWaiters,
  ): Promise<() => void> {
    return new Promise((resolve, reject) => {
      const waiter = {
        signal,
        resolve,
        reject,
        onAbort: () => {
          const index = waiters.indexOf(waiter);
          if (index >= 0) waiters.splice(index, 1);
          signal.removeEventListener('abort', waiter.onAbort);
          reject(new Error('image request canceled'));
        },
      };
      waiters.push(waiter);
      signal.addEventListener('abort', waiter.onAbort, { once: true });
    });
  }

  /** A freed hero-lane slot goes to the next waiting hero call, if any. */
  private releaseHeroImageCallSlot(): void {
    for (;;) {
      const waiter = this.heroImageCallWaiters.shift();
      if (!waiter) {
        this.activeHeroImageCalls--;
        return;
      }
      waiter.signal.removeEventListener('abort', waiter.onAbort);
      if (waiter.signal.aborted) {
        waiter.reject(new Error('image request canceled'));
        continue;
      }
      waiter.resolve(() => this.releaseHeroImageCallSlot());
      return;
    }
  }

  private releaseImageCallSlot(): void {
    for (;;) {
      const waiter =
        this.heroImageCallWaiters.shift() ??
        this.imageCallWaiters.shift() ??
        this.laterImageCallWaiters.shift();
      if (!waiter) {
        this.activeImageCalls--;
        return;
      }
      waiter.signal.removeEventListener('abort', waiter.onAbort);
      if (waiter.signal.aborted) {
        waiter.reject(new Error('image request canceled'));
        continue;
      }
      waiter.resolve(() => this.releaseImageCallSlot());
      return;
    }
  }

  // ------------------------------------------------------------------ execute

  /** Await one execution pass; cloud callers persist its state between steps. */
  async execute(jobId: string): Promise<void> {
    const job = this.db.getJob(jobId);
    if (!job || this.canceled.has(jobId)) return;
    const gameId = job.gameId;
    // The platformer2 settings. A cloud pass reads them from the job's own
    // config alone (its host writes them there when it admits the job), so
    // every pass of a job decides the same; a local job also reads this
    // server's environment.
    const settingsEnv: Record<string, string | undefined> = this.durable ? {} : process.env;
    // platformer2.textModel: a platformer2 job writes its levels, entities
    // and composed music with that model; every other job, and every other
    // stage, reads the stage table as it is.
    const usesTextModel =
      wantsLibraryHero(job) && platformer2TextModel(this.configStore.get(), settingsEnv) !== null;
    const stagesConfig = usesTextModel
      ? platformer2TextConfig(this.configStore.get(), settingsEnv)
      : this.configStore.get();
    // The model of a V2 job's pictures (v2ArtConfig). A cloud job's host wrote
    // it into `imageGeneration` when it admitted the job; one admitted before
    // hosts did is finished by the model it was started with.
    const config = this.durable ? stagesConfig : this.v2Pictures(job, stagesConfig, settingsEnv);
    const snapshot = usesTextModel
      ? { ...PLATFORMER2_TEXT_PRICING, ...this.db.jobPriceSnapshot(jobId) }
      : this.db.jobPriceSnapshot(jobId);
    const imageSnapshot = this.db.jobImagePriceSnapshot(jobId) ?? {
      model: config.imageGeneration.model,
      perImageUsd: Number.isFinite(config.imageGeneration.pricePerImageUsd)
        ? Math.max(0, config.imageGeneration.pricePerImageUsd)
        : null,
    };
    const abort = this.durable?.abort ?? new AbortController();
    this.aborts.set(jobId, abort);
    const startedAt = this.durable && job.startedAt ? Date.parse(job.startedAt) : Date.now();
    let slow = false;
    const softTimer = setTimeout(() => {
      slow = true;
    }, GENERATION.softBudgetMs);
    const hardTimer = setTimeout(() => abort.abort(), GENERATION.hardBudgetMs);
    /** Art and music made beside the text passes. A cloud pass can end with a
     * text step still unanswered, before anything here has joined them. */
    const alongside: Promise<unknown>[] = [];
    const throwIfSuspended = (error?: unknown) => {
      if (error instanceof PipelineSuspended) throw error;
      if (this.durable?.suspended() && abort.signal.aborted)
        throw new PipelineError('suspended', 'Waiting for cloud steps');
    };
    let lastFeedProgress = '';

    const feed = (
      kind: GenerationFeedKind,
      message: string,
      stage?: JobStage,
      payload?: Record<string, unknown>,
    ) =>
      this.publishFeed({
        jobId,
        gameId,
        attempt: job.attempt,
        kind,
        ...(stage ? { stage } : {}),
        message,
        ...(payload ? { payload } : {}),
      });

    const emit = (
      stage: JobStage,
      detail: string,
      extra: Partial<Extract<JobEvent, { type: 'progress' }>> = {},
    ) => {
      this.db.updateJob(jobId, { stage, detail });
      const feedSignature = `${stage}\u0000${detail}`;
      if (feedSignature !== lastFeedProgress) {
        lastFeedProgress = feedSignature;
        feed('progress', detail, stage, {
          ...(extra.unitsDone !== undefined ? { unitsDone: extra.unitsDone } : {}),
          ...(extra.unitsTotal !== undefined ? { unitsTotal: extra.unitsTotal } : {}),
          ...(extra.waitingForNetwork ? { waitingForNetwork: true } : {}),
          ...(slow ? { slow: true } : {}),
        });
      }
      // An opened game's clients have had their `done`; background progress
      // stays in the job row and the feed and is not sent as a live event.
      if (this.openedJobs.has(jobId)) return;
      this.hub.emit({
        type: 'progress',
        jobId,
        stage,
        detail,
        elapsedMs: Date.now() - startedAt,
        costSoFarUsd: this.db.gameCost(gameId),
        slow,
        ...extra,
      });
    };

    // Mock mode only: "<pattern>=<ms>;..." rules hold the matching calls back,
    // to try late work without a paid call. SPARKADE_MOCK_TEXT_DELAY matches a
    // text stage (music, levels, ...), SPARKADE_MOCK_IMAGE_DELAY an image role.
    const mockDelay = async (rules: string | undefined, name: string): Promise<void> => {
      for (const rule of (rules ?? '').split(';')) {
        const at = rule.lastIndexOf('=');
        if (at <= 0 || !new RegExp(rule.slice(0, at)).test(name)) continue;
        await sleep(Number(rule.slice(at + 1)) || 0, abort.signal).catch(() => {});
        return;
      }
    };
    const callLlm: PipelineLlmCall = async (stageName, prompt, opts): Promise<unknown> => {
      const { provider, providerName, model } = stageProvider(config, stageName);
      if (providerName === 'mock') await mockDelay(process.env.SPARKADE_MOCK_TEXT_DELAY, stageName);
      if (opts.image && !provider.capabilities.imageIn) {
        throw new Error(`provider "${providerName}" does not support image input`);
      }
      let attempt = 0;
      let activePrompt =
        opts.image && opts.stage === 'building-assets' ? compactArtReview(prompt) : prompt;
      for (;;) {
        if (abort.signal.aborted)
          throw new PipelineError('timeout', 'generation hit the time limit', opts.stage);
        try {
          const stageCfg = config.stages[stageName];
          const complete: typeof provider.complete = this.durable
            ? (request, options) =>
                this.durable!.complete(stageName, request, options?.model ?? model)
            : provider.complete.bind(provider);
          const res = await complete(
            {
              system: activePrompt.system,
              user: activePrompt.user,
              maxTokens: activePrompt.maxTokens,
              temperature: generationTemperature(stageName, attempt, opts.temperature),
              ...(opts.reasoningEffort
                ? { effort: opts.reasoningEffort }
                : stageCfg?.reasoningEffort
                  ? { effort: stageCfg.reasoningEffort }
                  : {}),
              ...(activePrompt.timeoutMs ? { timeoutMs: activePrompt.timeoutMs } : {}),
              ...(provider.capabilities.structuredOutput
                ? { jsonSchema: activePrompt.jsonSchema }
                : {}),
              ...(opts.image && provider.capabilities.imageIn ? { image: opts.image } : {}),
            },
            { model, signal: abort.signal },
          );
          const servedModel = res.model ?? model;
          this.db.insertUsage({
            jobId,
            gameId,
            stage: opts.usageStage ?? stageName,
            model: servedModel,
            provider: providerName,
            requestId: (res as { durableRequestId?: string }).durableRequestId,
            inputTokens: res.usage.input,
            outputTokens: res.usage.output,
            cachedTokens: res.usage.cachedInput ?? 0,
            costUsd: costOf(servedModel, res.usage, snapshot),
            failed: false,
            repair: opts.repair ?? false,
          });
          if (!opts.quiet) emit(opts.stage, opts.label, {});
          const parsed = parseModelJson(res.text);
          if (opts.checkpoint) {
            try {
              this.files.writeRawStageCheckpoint(jobId, job.attempt, opts.checkpoint, parsed);
            } catch {
              // Checkpointing is evidence/resume infrastructure; a full disk or
              // permissions issue must not turn a valid, already-billed model
              // response into an identical provider retry.
            }
          }
          return parsed;
        } catch (e) {
          throwIfSuspended(e);
          if (abort.signal.aborted)
            throw new PipelineError('timeout', 'generation hit the time limit', opts.stage);
          if (e instanceof ProviderAuthError) {
            throw new PipelineError('auth', e.message, opts.stage);
          }
          if (e instanceof ProviderNetworkError && !opts.optional) {
            // Offline: wait rather than fail. The hard cap still bounds the job.
            this.db.updateJob(jobId, { status: 'waiting-network' });
            emit(opts.stage, 'Waiting for network…', { waitingForNetwork: true });
            await sleep(8000, abort.signal).catch(() => {
              throw new PipelineError('timeout', 'generation hit the time limit', opts.stage);
            });
            this.db.updateJob(jobId, { status: 'running' });
            continue; // network waits don't consume transient-retry budget
          }
          const transient = e instanceof ProviderHttpError && e.transient;
          const parseIssue = e instanceof Error && /JSON|parse/i.test(e.message);
          if (
            opts.optional &&
            !parseIssue &&
            !(e instanceof ProviderHttpError) &&
            !(e instanceof ProviderNetworkError)
          )
            throw e;
          this.db.insertUsage({
            jobId,
            gameId,
            stage: opts.usageStage ?? stageName,
            model,
            provider: providerName,
            inputTokens: 0,
            outputTokens: 0,
            costUsd: 0,
            failed: true,
            repair: opts.repair ?? false,
          });
          if (
            !opts.optional &&
            (transient || parseIssue) &&
            attempt < GENERATION.maxTransientRetriesPerCall
          ) {
            attempt++;
            if (parseIssue) {
              activePrompt = {
                ...prompt,
                user: `${prompt.user}\n\nRETRY NOTE: The previous response was not valid JSON. Return one complete JSON value matching the response schema, with every string escaped and no prose or markdown.`,
                maxTokens: parseRetryTokenBudget(prompt.maxTokens, attempt),
              };
            }
            const retryAfter =
              e instanceof ProviderHttpError && e.retryAfterS ? e.retryAfterS * 1000 : 0;
            const backoff =
              Math.max(retryAfter, 1000 * Math.pow(3, attempt - 1)) + Math.random() * 500;
            emit(opts.stage, `Retrying (${attempt}/${GENERATION.maxTransientRetriesPerCall})…`);
            await sleep(backoff, abort.signal).catch(() => {
              throw new PipelineError('timeout', 'generation hit the time limit', opts.stage);
            });
            continue;
          }
          const timedOut = e instanceof ProviderHttpError && e.status === 408;
          throw new PipelineError(
            timedOut
              ? 'call-timeout'
              : transient || e instanceof ProviderNetworkError
                ? 'provider-unavailable'
                : 'provider-error',
            e instanceof Error ? e.message : String(e),
            opts.stage,
          );
        }
      }
    };

    const mockImages = process.env.SPARKADE_PROVIDER === 'mock';
    const imageConfig = config.imageGeneration;
    const imageModel = mockImages ? 'mock-image' : imageSnapshot.model;
    // Construct lazily inside callImage's guarded try. Invalid live config must
    // become a persisted job failure, not reject execute before its outer
    // failure/finally handling has started.
    let imageAdapter: MetaImageAdapter | null = null;
    const getImageAdapter = (): MetaImageAdapter | null => {
      if (mockImages) return null;
      imageAdapter ??= new MetaImageAdapter({
        baseUrl: imageConfig.baseUrl,
        model: imageModel,
        apiKeyEnv: imageConfig.apiKeyEnv,
        timeoutMs: imageConfig.timeoutMs,
      });
      return imageAdapter;
    };
    const imagePrice = mockImages ? 0 : imageSnapshot.perImageUsd;
    // What was tuned for the model that makes this job's pictures. Only a V2
    // job asks for them its way; every other job's words and sizes are what
    // they were.
    const artProfile = imageModelProfile(makesV2(job) ? `meta:${imageSnapshot.model}` : null).art;
    const pictureSize = (size: string | undefined) => {
      const asked = size ?? imageConfig.size;
      return asked === undefined ? undefined : (artProfile.sizes[asked] ?? asked);
    };
    // Mock mode only: SPARKADE_MOCK_IMAGE_DUMP=<dir> writes each image call's
    // prompt and reference there, to check what the art was asked for.
    let mockImageCalls = 0;
    const dumpMockImageCall = (opts: {
      role: string;
      prompt: string;
      reference?: Buffer;
    }): string => {
      const dir = process.env.SPARKADE_MOCK_IMAGE_DUMP;
      if (dir && mockImages) {
        const name = `${String(++mockImageCalls).padStart(3, '0')}-${opts.role}`;
        mkdirSync(dir, { recursive: true });
        writeFileSync(join(dir, `${name}.txt`), opts.prompt);
        if (opts.reference) writeFileSync(join(dir, `${name}-reference.png`), opts.reference);
      }
      return opts.prompt;
    };
    // Mock mode only: SPARKADE_MOCK_IMAGE_DELAY="<role pattern>=<ms>;..." holds
    // the matching image calls back, to try late art without a paid call.
    const mockImageDelay = (role: string): Promise<void> =>
      mockDelay(process.env.SPARKADE_MOCK_IMAGE_DELAY, role);
    const callImage = async (opts: {
      optional?: boolean;
      role: string;
      label: string;
      prompt: string;
      reference?: Buffer;
      size?: string;
      /** Do not move the job's visible stage (work that runs alongside other stages). */
      quiet?: boolean;
      /** The platformer2 hero's lane in the image queue (see withImageCallSlot). */
      lane?: 'hero';
    }): Promise<Buffer> => {
      let attempt = 0;
      // The request was late and a second copy was sent beside it.
      let sentTwice = false;
      /** The copy that was not used. It was cancelled, and whether the
       * provider charges for a cancelled request is not known: it is counted
       * as paid, so a job's recorded cost is never under what was spent. */
      const recordSecondRequest = () => {
        if (!sentTwice) return;
        sentTwice = false;
        this.db.insertUsage({
          jobId,
          gameId,
          stage: `image:${opts.role}/second-request`,
          model: imageModel,
          provider: 'meta-image',
          inputTokens: 0,
          outputTokens: 0,
          costUsd: imagePrice,
          failed: false,
          repair: false,
        });
      };
      for (;;) {
        if (abort.signal.aborted) {
          throw new PipelineError('timeout', 'generation hit the time limit', 'building-assets');
        }
        try {
          const adapter = getImageAdapter();
          const reference = opts.reference;
          sentTwice = false;
          const localImageCall = () =>
            this.withImageCallSlot(
              abort.signal,
              async () =>
                adapter
                  ? this.secondRequestIfLate(
                      abort.signal,
                      (signal) =>
                        reference
                          ? adapter.edit(
                              {
                                prompt: opts.prompt,
                                image: reference,
                                imageMimeType: 'image/png',
                                imageFilename: 'reference.png',
                                outputFormat: 'png',
                                size: pictureSize(opts.size),
                                user: gameId,
                              },
                              { signal },
                            )
                          : adapter.generate(
                              {
                                prompt: opts.prompt,
                                outputFormat: 'png',
                                size: pictureSize(opts.size),
                                user: gameId,
                              },
                              { signal },
                            ),
                      () => {
                        sentTwice = true;
                        if (!opts.quiet)
                          emit(
                            'building-assets',
                            `Still waiting on ${opts.label.toLowerCase()}; asking a second time…`,
                          );
                      },
                    )
                  : Promise.resolve({
                      image: await mockImageDelay(opts.role).then(() =>
                        mockGeneratedImage(dumpMockImageCall(opts)),
                      ),
                      imageCount: 1,
                    }),
              this.openedJobs.has(jobId) ? 'later' : opts.lane === 'hero' ? 'hero' : 'shared',
            );
          // A step is known by what it asks for (durable-pass.ts). How this job
          // shows the call is no part of that: the platformer2 key art is asked
          // for quietly at first and openly in a later pass, and is one picture.
          const { quiet: _quiet, lane: _lane, ...asked } = opts;
          const result = this.durable
            ? await this.durable.image({ ...asked, size: pictureSize(opts.size) })
            : await localImageCall();
          this.db.insertUsage({
            jobId,
            gameId,
            requestId: (result as { durableRequestId?: string }).durableRequestId,
            stage: `image:${opts.role}`,
            model: imageModel,
            provider: mockImages ? 'mock' : 'meta-image',
            inputTokens: 0,
            outputTokens: 0,
            costUsd:
              mockImages || imagePrice === null
                ? mockImages
                  ? 0
                  : null
                : imagePrice * result.imageCount,
            failed: false,
            repair: false,
          });
          recordSecondRequest();
          if (!opts.quiet) emit('building-assets', opts.label);
          return result.image;
        } catch (error) {
          throwIfSuspended(error);
          recordSecondRequest();
          if (abort.signal.aborted) {
            throw new PipelineError('timeout', 'generation hit the time limit', 'building-assets');
          }
          if (error instanceof ProviderAuthError) {
            throw new PipelineError('auth', error.message, 'building-assets');
          }
          if (error instanceof ProviderNetworkError && !opts.optional) {
            this.db.updateJob(jobId, { status: 'waiting-network' });
            emit('building-assets', 'Waiting for network…', { waitingForNetwork: true });
            await sleep(8000, abort.signal).catch(() => {
              throw new PipelineError(
                'timeout',
                'generation hit the time limit',
                'building-assets',
              );
            });
            this.db.updateJob(jobId, { status: 'running' });
            continue;
          }

          this.db.insertUsage({
            jobId,
            gameId,
            stage: `image:${opts.role}`,
            model: imageModel,
            provider: mockImages ? 'mock' : 'meta-image',
            inputTokens: 0,
            outputTokens: 0,
            costUsd: 0,
            failed: true,
            repair: false,
          });
          const malformed =
            error instanceof Error &&
            /image response|base64|decoded|empty image|JSON|unexpected token|unexpected end/i.test(
              error.message,
            );
          const transient = error instanceof ProviderHttpError && error.transient;
          if (
            opts.optional &&
            !malformed &&
            !(error instanceof ProviderHttpError) &&
            !(error instanceof ProviderNetworkError)
          )
            throw error;
          if (
            !opts.optional &&
            (transient || malformed) &&
            attempt < GENERATION.maxTransientRetriesPerCall
          ) {
            attempt++;
            const rateLimited = error instanceof ProviderHttpError && error.status === 429;
            const retryAfter =
              error instanceof ProviderHttpError && error.retryAfterS
                ? error.retryAfterS * 1000
                : 0;
            const backoff =
              Math.max(retryAfter, 1000 * Math.pow(3, attempt - 1)) + Math.random() * 500;
            if (rateLimited) {
              console.warn(
                `Muse Image rate limited ${opts.role}; retrying in ${Math.ceil(backoff)}ms (${attempt}/${GENERATION.maxTransientRetriesPerCall})`,
              );
            }
            if (!opts.quiet)
              emit(
                'building-assets',
                rateLimited
                  ? `Muse Image rate limited ${opts.label.toLowerCase()}; retrying (${attempt}/${GENERATION.maxTransientRetriesPerCall})…`
                  : `Retrying ${opts.label.toLowerCase()} (${attempt}/${GENERATION.maxTransientRetriesPerCall})…`,
              );
            await sleep(backoff, abort.signal).catch(() => {
              throw new PipelineError(
                'timeout',
                'generation hit the time limit',
                'building-assets',
              );
            });
            continue;
          }
          const timedOut = error instanceof ProviderHttpError && error.status === 408;
          const contentPolicy = isImageContentPolicyViolation(error);
          throw new PipelineError(
            timedOut
              ? 'call-timeout'
              : transient
                ? 'provider-unavailable'
                : contentPolicy
                  ? 'image-content-policy'
                  : 'image-provider-error',
            error instanceof Error ? error.message : String(error),
            'building-assets',
          );
        }
      }
    };
    const recordEarlyRepairEvent = (
      owner: RepairOwner,
      action: string,
      before: readonly LintError[],
      after: readonly LintError[],
      started: number,
      outcome: string,
    ): void => {
      try {
        const pass =
          this.db
            .repairEventsForJob(jobId)
            .filter((event) => event.attempt === job.attempt && event.owner === owner)
            .reduce((max, event) => Math.max(max, event.pass), 0) + 1;
        this.db.insertRepairEvent({
          jobId,
          gameId,
          attempt: job.attempt,
          pass,
          owner,
          action,
          diagnosticsBefore: before,
          diagnosticsAfter: after,
          elapsedMs: Date.now() - started,
          outcome,
        });
      } catch {
        /* telemetry must not fail generation */
      }
    };
    const captureIncident = (
      outcome: IncidentOutcome,
      trigger: { code: string; message: string; stage: JobStage },
      completedSpec?: GameSpec,
    ): GenerationIncident | null => {
      if (!this.incidents) return null;
      try {
        const partial = this.files.readPartial(jobId);
        const game = this.db.getGame(gameId);
        const partialArchetype =
          partial?.archetype && partial.archetype in archetypes
            ? (partial.archetype as ArchetypeId)
            : undefined;
        const archetype: ArchetypeId =
          completedSpec?.archetype ??
          partialArchetype ??
          // A stored platformer2 game row is reported as the platformer it plays as.
          designArchetypeFor(game?.archetype as RuntimeArchetypeId | undefined) ??
          designArchetypeFor(job.requestedArchetype) ??
          'platformer';
        const title =
          completedSpec?.meta.title ??
          partial?.title ??
          (game?.tagline !== 'Generating…' ? game?.title : undefined) ??
          'Untitled generation';
        const repairs = this.db
          .repairEventsForJob(jobId)
          .filter((event) => event.attempt === job.attempt);
        return this.incidents.capture({
          outcome,
          job,
          game: { title, archetype },
          trigger,
          repairs,
          checkpoints: this.files.listRawStageCheckpoints(jobId, job.attempt),
          runtime: detectIncidentRuntime({
            engineVersion: ENGINE_VERSION,
            archetypeVersion: archetypes[archetype].version,
            provider: process.env.SPARKADE_PROVIDER ?? config.stages.design.provider,
            textModel: config.stages.design.model,
            imageModel,
          }),
          cumulativeCostUsd: this.db.gameCost(gameId),
        });
      } catch (error) {
        throwIfSuspended(error);
        console.warn('could not capture generation incident:', error);
        return null;
      }
    };

    try {
      this.db.updateJob(jobId, {
        status: 'running',
        startedAt: this.durable ? (job.startedAt ?? nowIso()) : nowIso(),
      });
      this.db.setGameStatus(gameId, 'generating');

      // Muse Image is mandatory for every newly generated game. Validate its
      // local configuration and credential before incurring any text-model cost.
      if (!mockImages && !this.durable) {
        try {
          getImageAdapter();
        } catch (error) {
          throwIfSuspended(error);
          throw new PipelineError(
            'image-config',
            error instanceof Error ? error.message : String(error),
            'building-assets',
          );
        }
        const imageKeyEnv = imageConfig.apiKeyEnv.trim() || META_IMAGE_DEFAULT_API_KEY_ENV;
        if (!process.env[imageKeyEnv]?.trim()) {
          throw new PipelineError(
            'auth',
            `${imageKeyEnv} is not set (required for Muse Image)`,
            'building-assets',
          );
        }
      }

      emit('designing', 'Dreaming up the design…');

      const photoPath = join(this.files.stagingFor(jobId), 'photo.jpg');
      const photo = job.hasPhoto && existsSync(photoPath) ? readFileSync(photoPath) : undefined;
      const describeInStory = config.likeness.describeInStory;

      // ---- Design pass ---------------------------------------------------
      // The broad window drives premise, cast and palette variety; mechanical
      // preferences also see deeper same-archetype history (a prefix-preserving
      // superset), so a busy cabinet still remembers its last few shooters.
      const historyGames = selectGenerationHistory(
        (this.historyForJob?.(jobId) ?? this.db.listGames())
          .filter((g) => g.status === 'ready' && g.id !== gameId)
          .slice(0, GENERATION.historyScanGames),
        // A stored V2 game counts as the type it was designed as.
        (g) => designArchetypeFor(g.archetype as RuntimeArchetypeId),
      );
      const recentGames = historyGames.slice(0, GENERATION.antiCollisionGames);
      const existingGames: { title: string; tagline: string; boss?: string; opening?: string }[] =
        recentGames.map((g) => ({ title: g.title, tagline: g.tagline }));

      // Body-level anti-collision for the entities stage: premise variety comes
      // from titles/taglines above; cast + palette variety needs the actual picks.
      const recentUse: RecentUse = {
        heroes: [],
        bosses: [],
        backdrops: [],
        weather: [],
      };
      const recentMoods: string[] = [];
      const recentMechanics: MechanicalFingerprint[] = [];
      const told: GameSpec[] = [];
      for (const [i, g] of historyGames.entries()) {
        const s = designedSpecForHistory(this.files.readSpec(g.id));
        if (!s) continue;
        recentMechanics.push(mechanicalFingerprint(s));
        told.push(s);
        if (i >= recentGames.length) continue;
        if (s.boss?.name) existingGames[i]!.boss = s.boss.name;
        const opening = storyOpening(s);
        if (opening) existingGames[i]!.opening = opening;
        const assign = (s.sprites?.assign ?? {}) as Record<string, string>;
        if (assign['hero']?.startsWith('lib:')) recentUse.heroes.push(assign['hero']);
        if (assign['boss']?.startsWith('lib:')) recentUse.bosses.push(assign['boss']);
        if (s.backdrop) recentUse.backdrops.push(s.backdrop);
        if (s.weather && s.weather !== 'none') recentUse.weather!.push(s.weather);
        if (Array.isArray(s.palette) && s.palette.length === 16)
          recentMoods.push(nearestMood(s.palette).name);
      }
      const storyAsk = { seed: job.seed, wornWords: wornWords(told) };

      // A V2 job is designed and generated as the type it is a version of (the
      // design model never sees `platformer2` or any other V2 id); `wantsLibraryHero(job)`
      // (job.requestedArchetype === 'platformer2') is the flag that later
      // swaps the generated hero for a body-library hero.
      const designArchetype = designArchetypeFor(job.requestedArchetype);
      const adventure2Idea = makesAdventure2(job)
        ? adventure2IdeaFor(job, config, settingsEnv)
        : null;
      const requiredArchetypeNote = designArchetype
        ? `REQUIRED ARCHETYPE: ${designArchetype}. Design every level, character, control implication, and story beat for ${designArchetype}; do not choose a different archetype.` +
          (adventure2Idea ? ` ${adventure2DesignNote(adventure2Idea)}` : '')
        : undefined;
      const recordDesignRedraft = (
        before: readonly LintError[],
        after: readonly LintError[],
        started: number,
      ) =>
        recordEarlyRepairEvent(
          'document',
          'design-redraft',
          before,
          after,
          started,
          after.length ? 'failed' : 'fixed',
        );

      const priorAttempt = this.durable ? job.attempt : job.attempt > 1 ? job.attempt - 1 : null;
      const failedOwnersByAttempt = new Map<number, Set<string>>();
      for (const event of priorAttempt ? this.db.repairEventsForJob(jobId) : []) {
        if (
          event.outcome !== 'failed' ||
          (event.action !== 'terminal' && event.action !== 'regenerate')
        ) {
          continue;
        }
        const owners = failedOwnersByAttempt.get(event.attempt) ?? new Set<string>();
        owners.add(event.owner);
        failedOwnersByAttempt.set(event.attempt, owners);
      }
      let priorDesign: unknown;
      let priorDesignAttempt: number | undefined;
      if (priorAttempt) {
        for (let attempt = priorAttempt; attempt >= 1 && priorDesign === undefined; attempt--) {
          const documentFailed = failedOwnersByAttempt.get(attempt)?.has('document') ?? false;
          const candidates = this.files
            .listRawStageCheckpoints(jobId, attempt)
            .filter((checkpoint) => checkpoint.stage === 'design')
            .reverse();
          priorDesign = candidates.find((checkpoint) => {
            const diagnostics = designOutputDiagnostics(checkpoint.document);
            const abilityOnly =
              abilityLoadoutIsOnlyDesignError(checkpoint.document) ||
              combatKitIsOnlyDesignError(checkpoint.document);
            return documentFailed ? abilityOnly : diagnostics.length === 0 || abilityOnly;
          })?.document;
          if (priorDesign !== undefined) priorDesignAttempt = attempt;
          // A terminal document failure still blocks older design revisions;
          // only the narrowly recoverable checkpoint from this attempt may resume.
          if (documentFailed) break;
        }
      }
      let design: DesignDoc;
      if (priorDesign !== undefined) {
        const resumed = await completeDesignAbilityContract(callLlm, structuredClone(priorDesign), {
          promptText: job.promptText,
          creationBrief: job.creationBrief,
          recentMechanics,
        });
        if (designOutputDiagnostics(resumed).length === 0) {
          design = resumed as DesignDoc;
          // Later durable passes replay this attempt's own design; only a retry resumes one.
          if (priorDesignAttempt !== job.attempt)
            emit('designing', 'Resuming the completed design…');
        } else {
          design = await this.designPass(callLlm, {
            promptText: job.promptText,
            hasPhoto: !!photo,
            describeInStory,
            antiCollision: existingGames,
            ...storyAsk,
            recentMoods,
            recentMechanics,
            photo: describeInStory ? photo : undefined,
            creationBrief: job.creationBrief,
            extraNote: requiredArchetypeNote,
            onRepair: recordDesignRedraft,
          });
        }
      } else {
        design = await this.designPass(callLlm, {
          promptText: job.promptText,
          hasPhoto: !!photo,
          describeInStory,
          antiCollision: existingGames,
          ...storyAsk,
          recentMoods,
          recentMechanics,
          photo: describeInStory ? photo : undefined,
          creationBrief: job.creationBrief,
          extraNote: requiredArchetypeNote,
          onRepair: recordDesignRedraft,
        });
      }
      design = enforceRequestedArchetype(design, designArchetype);

      // Similarity gate: too close to an existing game → regenerate the design once.
      const collision = tooSimilar(
        design.title,
        existingGames.map((g) => g.title),
      );
      if (collision) {
        const collisionRepairStarted = Date.now();
        const collisionBefore = [
          {
            code: 'DESIGN_TOO_SIMILAR',
            path: '/title',
            message: `title was too similar to ${collision}`,
          },
        ];
        emit('designing', 'Too similar to an existing game — redesigning…');
        design = await this.designPass(callLlm, {
          promptText: job.promptText,
          hasPhoto: !!photo,
          describeInStory,
          antiCollision: existingGames,
          ...storyAsk,
          recentMoods,
          recentMechanics,
          photo: describeInStory ? photo : undefined,
          creationBrief: job.creationBrief,
          extraNote: [
            requiredArchetypeNote,
            `Your previous title "${design.title}" was too similar to "${collision}". Choose a clearly different title and premise.`,
          ]
            .filter(Boolean)
            .join(' '),
          onRepair: recordDesignRedraft,
        });
        design = enforceRequestedArchetype(design, designArchetype);
        const repeatedCollision = tooSimilar(
          design.title,
          existingGames.map((g) => g.title),
        );
        recordEarlyRepairEvent(
          'document',
          'design-collision-redraft',
          collisionBefore,
          repeatedCollision
            ? [
                {
                  code: 'DESIGN_TOO_SIMILAR',
                  path: '/title',
                  message: `redrafted title was still too similar to ${repeatedCollision}`,
                },
              ]
            : [],
          collisionRepairStarted,
          repeatedCollision ? 'fallback' : 'fixed',
        );
        if (repeatedCollision) {
          design.title = `${design.title.slice(0, 29)} II`;
        }
      }

      // Palette legibility gate: a palette can clear the JSON schema yet be
      // unplayable (hero lost in the background, unreadable text). If the model's
      // palette fails, snap to the nearest curated mood — guaranteed legible and
      // still in the model's intended hue family — rather than shipping it.
      const palProblems = paletteProblems(design.palette);
      if (palProblems.length) {
        const mood = nearestMood(design.palette);
        emit('designing', `Palette adjusted for legibility → ${mood.name}`);
        design = { ...design, palette: [...mood.colors] };
      }
      const designMatchesResumedCheckpoint =
        priorDesign !== undefined && JSON.stringify(design) === JSON.stringify(priorDesign);

      // This revision includes deterministic archetype/palette/collision gates,
      // so retry resume picks up the actual design used by the stage passes.
      try {
        this.files.writeRawStageCheckpoint(jobId, job.attempt, 'design', design);
      } catch {
        /* see callLlm checkpoint note */
      }

      const archetype = design.archetype;
      if (isBossRecipeArchetype(archetype))
        recentUse.bossPlan = bossRecipePlan(archetype, recentMechanics, job.seed);
      this.db.upsertGame({
        id: gameId,
        title: design.title,
        tagline: design.tagline,
        archetype,
        status: 'generating',
        createdAt: job.createdAt,
        golden: false,
        jobId,
        costUsd: this.db.gameCost(gameId),
        cover: null,
        failure: null,
        engineVersion: ENGINE_VERSION,
        archetypeVersion: archetypes[archetype].version,
      });

      // Surface stable pieces to the generation screen the instant each pass
      // lands — palette/title now, sprites and music as they finish — so the
      // wait shows the model's real output instead of a spinner. Best-effort:
      // a failed partial write never derails generation.
      const partial: PartialSpec = {
        archetype,
        title: design.title,
        tagline: design.tagline,
        palette: [...design.palette],
      };
      const pushPartial = (patch: Partial<PartialSpec>) => {
        Object.assign(partial, patch);
        try {
          this.files.writePartial(jobId, partial);
        } catch {
          /* preview is a nicety — never fail generation over it */
        }
      };
      pushPartial({});
      feed('decision', `Muse chose “${design.title}”`, 'designing', {
        title: design.title,
        tagline: design.tagline,
        archetype: design.archetype,
        palette: design.palette,
        heroConcept: design.heroConcept,
        difficulty: design.difficulty,
        levelNames: design.levelPlan.map((level) => level.name),
      });

      // ---- platformer2 hero (platformer2-hero.ts): body choice now, the head
      // as soon as its reference exists. Everything else stays a platformer
      // until the game is stored. A cloud job (durable passes) runs the same
      // steps: its paid calls are the host's resumable steps.
      const libraryHero = wantsLibraryHero(job) && design.archetype === 'platformer';
      // platformer2 levels have plain ground: no ice, no conveyors
      // (platformer2-plain-ground.ts).
      const levelPrompt: LevelPromptOptions = { plainGround: libraryHero };
      // platformer2's `spriteStyle: painted`: the enemies, pickups,
      // projectiles and boss as painted art in place of pixel art (the same
      // calls, other words, and stored smooth at twice the size).
      let spriteStyle: SpriteStyle = 'pixel';
      if (libraryHero) {
        try {
          spriteStyle = platformer2SpriteStyle(config, settingsEnv);
        } catch (error) {
          console.warn(
            'platformer2 setting ignored:',
            error instanceof Error ? error.message : error,
          );
        }
      }
      // platformer2.openEarly: the game opens on first results (see the
      // "open early" section near the end of this method). A cloud job opens
      // at the end of the first pass that has all of level 1, with the hero and
      // the enemies as they are by then: what is still tried again or chosen
      // from takes their place later. It makes no fewer tries for it and never
      // opens on stand-ins.
      const opensEarly = libraryHero && !this.durable && platformer2OpensEarly(config, settingsEnv);
      const opensInCloud =
        libraryHero && !!this.durable && platformer2OpensEarly(config, settingsEnv);
      if (opensInCloud) this.durable?.takesTurns?.(platformer2Turn);
      // The game's asset workspace (staging). A platformer2 job opens it here,
      // before the spec passes, so its early key art can be stored in it;
      // every other job opens it at the asset stage, as before (a job that
      // fails in the spec passes leaves no staging assets/ folder).
      const staging = this.files.stagingFor(jobId);
      // Every role stored in this attempt, and who is waiting for one (the
      // platformer2 "open early" step below reads both).
      const storedRoles = new Set<string>();
      const roleWaiters: Array<{ role: string; resolve: () => void }> = [];
      const roleStored = (role: string): Promise<void> =>
        storedRoles.has(role)
          ? Promise.resolve()
          : new Promise((resolve) => roleWaiters.push({ role, resolve }));
      let onLateAsset: (() => void) | null = null;
      const openAssetWorkspace = () =>
        new GameAssetWorkspace(ensureDir(join(staging, 'assets')), imageModel, (asset, how) => {
          storedRoles.add(asset.role);
          for (const waiter of roleWaiters) if (waiter.role === asset.role) waiter.resolve();
          onLateAsset?.();
          const label =
            shooter2AssetLabel(asset.role) ??
            hshooter2AssetLabel(asset.role) ??
            fighter2AssetLabel(asset.role) ??
            racing2AssetLabel(asset.role) ??
            adventure2AssetLabel(asset.role) ??
            asset.role.replace(/([A-Z])/g, ' $1').toLowerCase();
          const message = how?.early ? `First look at ${label}` : `Finished ${label}`;
          feed('asset', message, 'building-assets', {
            role: asset.role,
            filename: asset.filename,
            width: asset.width,
            height: asset.height,
          });
        });
      // Assigned here for platformer2, at the asset stage otherwise; nothing
      // reads it before then except the platformer2 early key art.
      let assetWorkspace!: GameAssetWorkspace;
      const paintedAs: PaintedAs =
        makesShooter2(job) && design.archetype === 'shooter'
          ? 'shooter2'
          : makesHShooter2(job) && design.archetype === 'hshooter'
            ? 'hshooter2'
            : makesFighter2(job) && design.archetype === 'fighter'
              ? 'fighter2'
              : makesRacing2(job) && design.archetype === 'racing'
                ? 'racing2'
                : makesAdventure2(job) && design.archetype === 'adventure'
                  ? 'adventure2'
                  : null;
      if (libraryHero || paintedAs) assetWorkspace = openAssetWorkspace();
      // shooter2.openEarly, hshooter2.openEarly, racing2.openEarly and
      // adventure2.openEarly: the same for these once their first level can be
      // played.
      const paintedOpensEarly =
        paintedAs === 'shooter2'
          ? shooter2OpensEarly(config, settingsEnv)
          : paintedAs === 'hshooter2'
            ? hshooter2OpensEarly(config, settingsEnv)
            : paintedAs === 'racing2'
              ? racing2OpensEarly(config, settingsEnv)
              : paintedAs === 'adventure2' && adventure2OpensEarly(config, settingsEnv);

      /** Rethrows what must end a painting's branch (see `PaintKit.rethrow`). */
      const rethrowWhatEnds = (error: unknown): void => {
        throwIfSuspended(error);
        if (abort.signal.aborted)
          throw new PipelineError('timeout', 'generation hit the time limit', 'building-assets');
        if (error instanceof ProviderAuthError)
          throw new PipelineError('auth', error.message, 'building-assets');
        if (error instanceof GeneratedAssetStorageError) throw error;
        if (error instanceof PipelineError && ['auth', 'timeout'].includes(error.code)) throw error;
      };
      // ---- shooter2, hshooter2, fighter2, racing2 and adventure2 (painted-job.ts) ---------
      // Its world, paintings and music start now, from the design alone, beside
      // the game that is written as usual. They take the place of that game's
      // own art further down: a shooter's craft, enemies, boss and backgrounds,
      // a fighter's five fighters, arenas and cover, a racer's vehicles, scenery
      // and cover, an adventure's hero, cast, rooms and cover.
      const paintedJob: PaintedJob | null = paintedAs
        ? {
            design,
            openEarly: paintedOpensEarly,
            ...(paintedAs === 'shooter2'
              ? {
                  painter: shooter2ImageModel(config, settingsEnv),
                  music: shooter2Music(config, settingsEnv) === 'generated',
                  ...(photo ? { photo } : {}),
                }
              : paintedAs === 'hshooter2'
                ? {
                    painter: hshooter2ImageModel(config, settingsEnv),
                    music: hshooter2Music(config, settingsEnv) === 'generated',
                    ...(photo ? { photo } : {}),
                  }
                : paintedAs === 'fighter2'
                  ? {
                      painter: fighter2ImageModel(config, settingsEnv),
                      music: fighter2Music(config, settingsEnv) === 'generated',
                      ...(photo ? { photo } : {}),
                      look: (prompt, image) =>
                        callLlm(
                          'review',
                          { ...prompt, maxTokens: 4_000, timeoutMs: 120_000 },
                          {
                            stage: 'building-assets',
                            label: 'Checking a painting…',
                            usageStage: 'painting-check',
                            quiet: true,
                            image,
                            reasoningEffort: 'low',
                          },
                        ),
                    }
                  : paintedAs === 'racing2'
                    ? {
                        painter: racing2ImageModel(config, settingsEnv),
                        music: racing2Music(config, settingsEnv) === 'generated',
                        ...(photo ? { photo } : {}),
                      }
                    : {
                        painter: adventure2ImageModel(config, settingsEnv),
                        music: adventure2Music(config, settingsEnv) === 'generated',
                        ...(photo ? { photo } : {}),
                      }),
            mock: mockImages,
            mockDelay: mockImageDelay,
            durable: this.durable,
            signal: abort.signal,
            timeoutMs: imageConfig.timeoutMs,
            maxRetries: GENERATION.maxTransientRetriesPerCall,
            workspace: assetWorkspace,
            cacheDir: join(this.files.checkpointsDir, jobId, paintedAs),
            // By attempt: a retried job asks for what was refused once more.
            ...(this.durable
              ? {
                  refusalsDir: join(
                    this.files.checkpointsDir,
                    jobId,
                    `${paintedAs}-refused-${job.attempt}`,
                  ),
                }
              : {}),
            // Not on a cloud host, whose passes carry their files with them.
            ...(this.durable || mockImages
              ? {}
              : { refusedDir: join(this.files.checkpointsDir, jobId, `${paintedAs}-refused`) }),
            describe: (prompt) =>
              callLlm(
                'entities',
                { ...prompt, maxTokens: 16_000, timeoutMs: 240_000 },
                {
                  stage: 'writing-spec',
                  label: 'Describing the world…',
                  usageStage: 'world',
                  quiet: true,
                },
              ),
            slot: (call) => this.withImageCallSlot(abort.signal, call),
            waitForNetwork: async () => {
              this.db.updateJob(jobId, { status: 'waiting-network' });
              emit('building-assets', 'Waiting for network…', { waitingForNetwork: true });
              await sleep(8000, abort.signal).catch(() => {});
              this.db.updateJob(jobId, { status: 'running' });
            },
            usage: (row) =>
              this.db.insertUsage({
                jobId,
                gameId,
                inputTokens: 0,
                outputTokens: 0,
                repair: false,
                ...row,
              }),
            note: (message) => feed('progress', message, 'building-assets'),
            rethrow: rethrowWhatEnds,
          }
        : null;
      const shooter2Work: PaintedWork<Shooter2World> | null =
        paintedJob && paintedAs === 'shooter2'
          ? startPainted(paintedJob, shooter2Game(paintedOpensEarly))
          : null;
      const hshooter2Work: PaintedWork<HShooter2World> | null =
        paintedJob && paintedAs === 'hshooter2'
          ? startPainted(paintedJob, hshooter2Game(paintedOpensEarly))
          : null;
      const fighter2Work: PaintedWork<Fighter2World> | null =
        paintedJob && paintedAs === 'fighter2' ? startPainted(paintedJob, FIGHTER2_GAME) : null;
      const racing2Work: PaintedWork<Racing2World> | null =
        paintedJob && paintedAs === 'racing2'
          ? startPainted(
              paintedJob,
              racing2Game(
                design,
                {
                  request: racing2Request(job),
                  planes: racing2Planes(config),
                  tailored: racing2Tailored(config),
                  creatures: racing2Creatures(config),
                },
                (race, sky) => {
                  // The waiting room lights race 1's land by it.
                  if (race === 'level1')
                    feed('progress', 'The light of race 1 is set', 'building-assets', {
                      racing2Sky: sky,
                    });
                },
                paintedOpensEarly,
              ),
            )
          : null;
      if (racing2Work && paintedJob) {
        const { music } = paintedJob;
        racing2Work.world.then(
          (world) =>
            feed('progress', 'Five racers and their world are chosen', 'writing-spec', {
              racing2: racing2Plan(world, seedsOf(design), music),
            }),
          // Whoever needs the world reports that there is none.
          () => {},
        );
      }
      const adventure2Work: PaintedWork<Adventure2WorldLook> | null =
        paintedJob && paintedAs === 'adventure2'
          ? startPainted(paintedJob, adventure2Game(adventure2Idea!, paintedOpensEarly))
          : null;
      const paintedWork =
        shooter2Work ?? hshooter2Work ?? fighter2Work ?? racing2Work ?? adventure2Work;
      if (paintedWork) alongside.push(paintedWork.painted, paintedWork.music);
      // The cover, the portraits and the story scenes look as the game itself
      // does: painted in a game whose own art is, pixel art in the others.
      const artStyle: SpriteStyle = paintedWork ? 'painted' : spriteStyle;
      const { spelledOut } = artProfile;

      // ---- platformer2 recorded music (platformer2.music: generated) -------
      // A level theme and a boss theme from a music model, asked for now, from
      // the design's music brief alone, beside everything else. Each is cut
      // into a loop and stored with the game's assets. The composed music is
      // still written into the spec: a track that cannot be made (no key, a
      // failed call, a clip that will not loop) leaves that song playing from
      // its notes. Resolves true when both tracks are stored; never rejects.
      let recordedMusicTask: Promise<boolean> | null = null;
      if (libraryHero && platformer2Music(config, settingsEnv) === 'generated') {
        // A cloud job asks its host for each clip; a host without a music
        // step, like a local server without the key, makes none.
        const durableMusic = this.durable?.music?.bind(this.durable);
        if (this.durable ? !durableMusic : !mockImages && !falMusicKey()) {
          feed(
            'progress',
            this.durable
              ? 'No recorded music: this host makes none, so this game plays its composed music'
              : `No recorded music: ${FAL_MUSIC_API_KEY_ENV} is not set, so this game plays its composed music`,
            'building-assets',
          );
        } else {
          const brief = design.musicBrief;
          const recordTrack = async (track: Platformer2MusicTrack): Promise<boolean> => {
            const role = PLATFORMER2_MUSIC_ROLES[track];
            const identity = platformer2MusicIdentity(brief, track, mockImages);
            // A track an earlier attempt of this job stored is kept, unpaid.
            const kept = generatedAssetForRole(assetWorkspace.dir, role);
            if (
              kept?.promptVersion === PLATFORMER2_MUSIC_PROMPT_VERSION &&
              kept.promptSha256 === identity.promptSha256
            ) {
              storedRoles.add(role);
              return true;
            }
            // The cloud step that answered the latest clip, for its usage row.
            let clipRequestId: string | undefined;
            const made = await makePlatformer2MusicTrack({
              track,
              brief,
              mock: mockImages,
              signal: abort.signal,
              ...(durableMusic
                ? {
                    generate: async (prompt: string, seconds: number) => {
                      clipRequestId = undefined;
                      const clip = await durableMusic({
                        role: track,
                        model: identity.model,
                        prompt,
                        seconds,
                      });
                      clipRequestId = (clip as { durableRequestId?: string }).durableRequestId;
                      return clip.audio;
                    },
                  }
                : {}),
              onAttempt: (attempt) => {
                // A cloud call that failed outright is in the host's ledger
                // already; a replayed pass must not add it again.
                if (durableMusic && !clipRequestId) return;
                this.db.insertUsage({
                  jobId,
                  gameId,
                  ...(clipRequestId ? { requestId: clipRequestId } : {}),
                  stage: `music-track:${track}`,
                  model: attempt.model,
                  provider: mockImages ? 'mock' : 'fal',
                  inputTokens: 0,
                  outputTokens: 0,
                  costUsd: attempt.costUsd,
                  failed: attempt.failed,
                  repair: false,
                });
              },
            });
            if (!made) {
              feed(
                'progress',
                `No recorded ${track} music: this game plays its composed ${track} music`,
                'building-assets',
              );
              return false;
            }
            await assetWorkspace.storePlatformer2Music(PLATFORMER2_ARCHETYPE, track, {
              wav: made.wav,
              model: made.model,
              promptVersion: PLATFORMER2_MUSIC_PROMPT_VERSION,
              promptSha256: made.promptSha256,
            });
            return true;
          };
          recordedMusicTask = Promise.all(
            PLATFORMER2_MUSIC_TRACKS.map((track) =>
              recordTrack(track).catch((error: unknown) => {
                // A clip the cloud host has not answered yet: this branch waits.
                throwIfSuspended(error);
                if (!abort.signal.aborted)
                  console.warn(`could not make the recorded ${track} music:`, error);
                return false;
              }),
            ),
          ).then((stored) => stored.every(Boolean));
          // Read at the end of the job; a cloud pass that is still waiting
          // for a clip may never get there.
          recordedMusicTask.catch(() => {});
          alongside.push(recordedMusicTask);
        }
      }
      const validationFailure = (role: string): void => {
        this.db.insertUsage({
          jobId,
          gameId,
          stage: `image-validation:${role}`,
          model: imageModel,
          provider: mockImages ? 'mock' : 'meta-image',
          inputTokens: 0,
          outputTokens: 0,
          costUsd: 0,
          failed: true,
          repair: false,
        });
      };

      let heroPickTask: Promise<HeroBodyPick> | null = null;
      /** `first`: first tries only (a retry is answered, unpaid, with the
       * board's first try). `repair`: the whole step again after a `first`
       * one; its first tries come from the job's cache, its retries are made. */
      type HeroPass = 'whole' | 'first' | 'repair';
      let makeHero:
        ((head: HeadReference | null, pass?: HeroPass) => Promise<Platformer2Hero>) | null = null;
      /** A cloud job that opens early: the hero from the tries there are, once
       * only further ones are waited for; null while it cannot be made so. */
      let heroSoFar: (() => Promise<Platformer2Hero | null>) | null = null;
      /** The reference each hero was made from, for its second pass. */
      const heroHeads = new WeakMap<Platformer2Hero, HeadReference | null>();
      let heroFromPhotoTask: Promise<Platformer2Hero> | null = null;
      /** The player's portraits, off the sheet their hero is drawn from; none
       * for a hero without one, whose portraits are painted from the photo. */
      let heroPortraits: Painted['portrait'];
      if (libraryHero) {
        const heroKit: HeroKit = {
          heroConcept: design.heroConcept,
          ...(design.playStyle ? { playStyle: design.playStyle } : {}),
          ...(design.mechanics ? { mechanics: design.mechanics } : {}),
          abilityLoadout: design.abilityLoadout ?? [],
        };
        let library: string | null = null;
        let pipelineId = DEFAULT_CHARACTER_PIPELINE;
        try {
          library = platformer2BodyLibrary(config, settingsEnv);
          pipelineId = platformer2HeadPipeline(config, settingsEnv);
        } catch (error) {
          console.warn(
            'platformer2 setting ignored:',
            error instanceof Error ? error.message : error,
          );
        }
        const failEnv = process.env.SPARKADE_MOCK_HERO_FAIL;
        const mockFail: MockHeroFail | null =
          mockImages && (failEnv === 'head' || failEnv === 'all' || failEnv === 'first-try')
            ? failEnv
            : null;
        // platformer2.heroImageModel: the hero's image edits go to this model
        // instead of the server's own. Without its key the server's own is used.
        let heroImage: ImageEditModel | null = null;
        try {
          heroImage = platformer2HeroImageModel(config, settingsEnv);
        } catch (error) {
          console.warn(
            'platformer2 setting ignored:',
            error instanceof Error ? error.message : error,
          );
        }
        // A cloud job's edits by that model are its host's step; a host
        // without one, like a local server without the key, uses its own.
        const durableEdit = this.durable?.imageEdit?.bind(this.durable);
        if (heroImage && this.durable && !durableEdit) {
          feed(
            'progress',
            `Hero image model ${heroImage.id} not used: this host has no step for it, so its own image model draws the hero`,
            'building-assets',
          );
          heroImage = null;
        } else if (heroImage && !this.durable && !mockImages && !imageEditKeySet(heroImage)) {
          feed(
            'progress',
            `Hero image model ${heroImage.id} not used: ${IMAGE_EDIT_PROVIDERS[heroImage.provider]!.keyEnv} is not set, so the server's image model draws the hero`,
            'building-assets',
          );
          heroImage = null;
        }
        const heroImageModelName = heroImage ? heroImage.model : imageModel;
        // platformer2.heroStyle: how a hero redrawn whole is rendered.
        // Unset, the profile of the model that draws this hero decides.
        const heroProfile = imageModelProfile(heroImage?.id);
        let heroStyle: HeroStyle = heroProfile.hero.style;
        try {
          heroStyle = platformer2HeroStyle(config, settingsEnv, heroImage?.id ?? null);
        } catch (error) {
          console.warn(
            'platformer2 setting ignored:',
            error instanceof Error ? error.message : error,
          );
        }
        const heroOptions = {
          library,
          pipelineId,
          model: heroImageModelName,
          seed: jobId,
          mock: mockImages,
          mockFail,
          style: heroStyle,
          // A model that takes several pictures is sent the model sheet and
          // the photo with every board (see Platformer2HeroOptions.references).
          references:
            !!heroImage && heroProfile.hero.references && imageEditTakesReferences(heroImage),
          // A cloud pass answers from saved steps in no time and may wait any
          // while between passes: the step's clock decides nothing there, so
          // every pass makes the same calls (its call budgets still apply).
          ...(this.durable ? { deadlineMs: DURABLE_HERO_DEADLINE_MS, cloud: true } : {}),
        };
        // Answered paid calls are kept per job, keyed on the call's label and
        // a hash of what was sent, so a retried job never pays for them twice.
        // A cloud job's answered calls are its host's saved steps instead;
        // there this folder keeps only each finished hero (see makeHero), so
        // later passes neither read those answers again nor rebuild it.
        const heroCacheFiles = new ArtifactCache(
          join(this.files.checkpointsDir, jobId, 'platformer2-hero'),
        );
        // What takes longest in making one, for the passes until it is whole.
        const heroWork = new ArtifactCache(
          join(this.files.checkpointsDir, jobId, 'platformer2-hero-work'),
        );
        const heroCache: Pick<ArtifactCache, 'read' | 'write'> = this.durable
          ? { read: () => undefined, write: () => {} }
          : heroCacheFiles;
        // A cloud call that has no answer yet ends its branch of this pass.
        // The hero's own code treats a failed call as a reason to go on
        // without it (no face check, the plain head, the keyword scorer), so
        // once one of its calls is waiting nothing it returns in this pass
        // is kept and it starts no further call.
        let heroCallWaiting = false;
        // With `openEarly`: what this pass was answered, and whether nothing but
        // another try of a board is waited for. Then the hero can be made from
        // the tries there are, for the time being.
        const heroAnswers = new Map<string, Buffer | readonly FaceMask[]>();
        let onlyRetriesWait = true;
        const heroCall = async <T>(call: () => Promise<T>, isRetry = false): Promise<T> => {
          if (heroCallWaiting) throw new PipelineSuspended();
          try {
            return await call();
          } catch (error) {
            if (error instanceof PipelineSuspended) {
              heroCallWaiting = true;
              if (!isRetry) onlyRetriesWait = false;
            }
            throw error;
          }
        };
        const heroKey = (kind: string, label: string, image: Buffer | string, prompt = '') =>
          JSON.stringify([
            'platformer2-hero-v1',
            kind,
            pipelineId,
            label,
            sha256(image),
            sha256(prompt),
            // An answer from one image model is never reused for another.
            ...(heroImage && kind === 'edit' ? [heroImage.id] : []),
          ]);
        const mockCalls = mockImages ? mockHeroCalls(mockFail) : null;
        const heroUsage = (
          stage: string,
          model: string,
          provider: string,
          costUsd: number | null,
          failed = false,
          requestId?: string,
        ) =>
          this.db.insertUsage({
            jobId,
            gameId,
            ...(requestId ? { requestId } : {}),
            stage,
            model,
            provider,
            inputTokens: 0,
            outputTokens: 0,
            costUsd,
            failed,
            repair: false,
          });
        /** The prompt and further pictures of a hero edit sent to a model
         * that takes several: the words that name the pictures go on the end
         * of the prompt. The server's own model is sent the board alone. */
        const withHeroReferences = (request: Parameters<ImageEditFn>[0]) =>
          request.references
            ? {
                prompt: `${request.prompt}\n\n${request.references.words}`,
                references: request.references.pictures,
              }
            : { prompt: request.prompt };
        /** One hero image edit by `platformer2.heroImageModel`, in the hero's
         * place in the image queue, retried as the server's own image calls
         * are, with a usage row for every call. */
        const heroModelEdit = async (
          model: ImageEditModel,
          request: Parameters<ImageEditFn>[0],
        ) => {
          try {
            return await editImageWithRetries(
              model,
              {
                ...withHeroReferences(request),
                image: request.image,
                width: request.width,
                height: request.height,
              },
              {
                signal: abort.signal,
                maxRetries: GENERATION.maxTransientRetriesPerCall,
                timeoutMs: imageConfig.timeoutMs,
                slot: (call) =>
                  this.withImageCallSlot(
                    abort.signal,
                    call,
                    this.openedJobs.has(jobId) ? 'later' : 'hero',
                  ),
                onAttempt: ({ costUsd, failed }) =>
                  heroUsage(
                    `image:${request.label}`,
                    model.model,
                    `${model.provider}-image`,
                    costUsd,
                    failed,
                  ),
              },
            );
          } catch (error) {
            if (abort.signal.aborted)
              throw new PipelineError(
                'timeout',
                'generation hit the time limit',
                'building-assets',
              );
            if (error instanceof ProviderAuthError)
              throw new PipelineError('auth', error.message, 'building-assets');
            throw error;
          }
        };
        /** The same edit by the server's own image model. */
        const serverModelEdit = (request: Parameters<ImageEditFn>[0]) =>
          callImage({
            role: request.label,
            label: 'Drawing the hero’s head',
            prompt: request.prompt,
            reference: request.image,
            size: `${request.width}x${request.height}`,
            quiet: true,
            lane: 'hero',
          });
        /** The same edit as the cloud host's step. */
        const durableModelEdit = async (
          model: ImageEditModel,
          request: Parameters<ImageEditFn>[0],
        ) => {
          const answer = await durableEdit!({
            role: request.label,
            model: model.id,
            ...withHeroReferences(request),
            image: request.image,
            width: request.width,
            height: request.height,
          });
          heroUsage(
            `image:${request.label}`,
            model.model,
            mockImages ? 'mock' : `${model.provider}-image`,
            mockImages ? 0 : answer.costUsd,
            false,
            (answer as { durableRequestId?: string }).durableRequestId,
          );
          return answer.image;
        };
        let heroImageGaveUp = false;
        // The mock provider answers the hero's calls here, except a cloud
        // job's edits by a hero image model: those are its host's steps, as
        // they are with a real provider (a forced mock failure stays here).
        const mockEditsHere = !!mockCalls && !(durableEdit && heroImage && !mockFail);
        const editKey = (request: Parameters<ImageEditFn>[0]) =>
          heroKey('edit', request.label, request.image, request.prompt);
        const edit: ImageEditFn = (request) =>
          heroCall(async () => {
            const key = editKey(request);
            const saved = heroCache.read<Uint8Array>(key);
            if (saved) return Buffer.from(saved);
            let png: Buffer;
            if (mockCalls && mockEditsHere) {
              png = await mockCalls.edit(request);
              // A cloud pass that is replayed must not count the call again.
              if (!this.durable) heroUsage(`image:${request.label}`, heroImageModelName, 'mock', 0);
            } else if (heroImage && !heroImageGaveUp) {
              try {
                png = durableEdit
                  ? await durableModelEdit(heroImage, request)
                  : await heroModelEdit(heroImage, request);
              } catch (error) {
                throwIfSuspended(error);
                if (abort.signal.aborted) throw error;
                // The chosen model could not answer (its retries are spent, or
                // the call was refused): the server's own image model draws
                // this edit and every later one, so the player still gets a hero.
                if (!heroImageGaveUp)
                  feed(
                    'progress',
                    `Hero image model ${heroImage.id} failed (${error instanceof Error ? error.message.slice(0, 160) : String(error)}), so the server's image model draws the hero`,
                    'building-assets',
                  );
                heroImageGaveUp = true;
                png = await serverModelEdit(request);
              }
            } else {
              png = await serverModelEdit(request);
            }
            heroCache.write(key, png);
            if (opensInCloud) heroAnswers.set(key, png);
            return png;
          }, request.attempt > 0);
        let heroSam: MetaSamAdapter | null = null;
        const faceKey = (request: Parameters<FaceSegmentFn>[0]) =>
          heroKey('face', request.label, request.image);
        const segment: FaceSegmentFn = (request) =>
          heroCall(async () => {
            const key = faceKey(request);
            const saved = heroCache.read<FaceMask[]>(key);
            if (saved) return saved;
            const stage = `segment:${request.label}`;
            let masks: FaceMask[];
            if (mockCalls) {
              masks = [...((await mockCalls.segment(request)) ?? [])];
              if (!this.durable) heroUsage(stage, META_SAM_MODEL, 'mock', 0);
            } else if (this.durable) {
              // The cloud host's segmentation step, as the run rig's frames use.
              if (!this.durable.segment) throw new Error('segmentation is unavailable here');
              const answer = await this.durable.segment({
                role: request.label,
                concept: request.concept,
                image: request.image,
              });
              masks = faceMasksFromSam(answer.masks);
              heroUsage(
                stage,
                META_SAM_MODEL,
                'meta-sam',
                META_SAM_PRICE_PER_IMAGE_USD,
                false,
                (answer as { durableRequestId?: string }).durableRequestId,
              );
            } else {
              heroSam ??= new MetaSamAdapter({
                baseUrl: imageConfig.baseUrl,
                apiKeyEnv: imageConfig.apiKeyEnv,
                timeoutMs: imageConfig.timeoutMs,
              });
              const sam = heroSam;
              try {
                const answer = await this.withImageCallSlot(
                  abort.signal,
                  () => sam.segmentImage(request.image, request.concept, { signal: abort.signal }),
                  this.openedJobs.has(jobId) ? 'later' : 'hero',
                );
                masks = faceMasksFromSam(answer.masks);
              } catch (error) {
                heroUsage(stage, META_SAM_MODEL, 'meta-sam', 0, true);
                throw error;
              }
              heroUsage(stage, META_SAM_MODEL, 'meta-sam', META_SAM_PRICE_PER_IMAGE_USD);
            }
            heroCache.write(key, masks);
            if (opensInCloud) heroAnswers.set(key, masks);
            return masks;
          });
        const ask = (prompt: string): Promise<string> =>
          heroCall(async () => {
            const key = heroKey('ask', HERO_BODY_STAGE, prompt);
            const saved = heroCache.read<string>(key);
            if (saved !== undefined) return saved;
            const answer = JSON.stringify(
              await callLlm('review', heroBodyAskRequest(prompt), {
                label: 'Choosing the hero’s body',
                stage: 'designing',
                usageStage: HERO_BODY_STAGE,
                reasoningEffort: 'low',
                optional: true,
                quiet: true,
              }),
            );
            heroCache.write(key, answer);
            return answer;
          });
        const labelPrefix = characterPipeline(pipelineId).labelPrefix;
        const usage = () => heroUsageTotals(this.db.usageForGame(gameId), labelPrefix);
        // The hero's own work begins here (the body choice), whatever the head waits for.
        feed('progress', 'Choosing the hero’s body', undefined, { hero: 'body-start' });
        heroPickTask = choosePlatformer2Body(
          heroBrief(job.promptText, design.heroConcept, heroKit),
          heroOptions,
          mockImages ? {} : { ask },
        ).then((pick) => {
          // Chosen without the answer it asked for: not this job's choice.
          if (heroCallWaiting) throw new PipelineSuspended();
          feed(
            'decision',
            `Hero body: ${pick.entry ? pick.entry.name : 'the built-in mannequin'}`,
            undefined,
            {
              hero: 'body',
              bodyId: pick.entry?.id ?? null,
              method: pick.choice.method,
              fit: pick.choice.fit,
              reason: pick.choice.reason,
              asked: pick.ask.asked,
              askReason: pick.ask.reason,
            },
          );
          return pick;
        });
        const pickTask = heroPickTask;
        // Read later in the job; a cloud pass still waiting for the body
        // choice's answer may never get there.
        pickTask.catch(() => {});
        let showBust!: (bust: Buffer | null) => void;
        const bustShown = new Promise<Buffer | null>((resolve) => (showBust = resolve));
        makeHero = async (head, pass = opensEarly ? 'first' : 'whole') => {
          const pick = await pickTask;
          const repaint = characterPipeline(pipelineId).needs === 'character-sheet';
          const message = !head
            ? 'Making the hero'
            : repaint
              ? head.kind === 'photo'
                ? 'Drawing the hero’s character sheet from the player’s photo'
                : 'Drawing the hero’s character sheet from the key art'
              : head.kind === 'photo'
                ? 'Drawing the player’s head on the hero from their photo'
                : 'Drawing the player’s head on the hero from the key art';
          const again = pass === 'repair';
          // A cloud job keeps each finished hero: a later pass takes it from
          // here instead of reading every answer again and rebuilding it.
          const madeKey = this.durable
            ? JSON.stringify([
                'platformer2-hero-made-v1',
                pipelineId,
                heroImageModelName,
                pick.entry?.id ?? null,
                head ? [head.kind, sha256(head.image)] : null,
                heroKit,
                pass,
              ])
            : null;
          const kept = madeKey ? heroCacheFiles.read<Platformer2Hero>(madeKey) : undefined;
          if (kept) {
            heroHeads.set(kept, head);
            return kept;
          }
          feed('progress', again ? 'Trying the hero’s weaker boards again' : message, undefined, {
            hero: again ? 'repair-start' : 'start',
            bodyId: pick.entry?.id ?? null,
            headReference: head?.kind ?? null,
          });
          const deps: Platformer2HeroDeps = {
            edit,
            segment,
            usage,
            onBust: showBust,
            // Right whatever else is still waiting: it comes from the
            // pictures its key names and nothing else.
            ...(this.durable
              ? { keep: (key, make) => heroWork.getOrCompute(`v1 ${key}`, make) }
              : {}),
          };
          if (opensInCloud)
            heroSoFar = async () => {
              const key = `so far ${madeKey}`;
              const before = heroCacheFiles.read<Platformer2Hero>(key);
              if (before) return before;
              if (!onlyRetriesWait) return null;
              const tries = triesSoFar(heroAnswers, editKey, faceKey);
              const soFar = await makePlatformer2Hero(pick, head, heroKit, heroOptions, {
                ...deps,
                ...tries.calls,
                onBust: () => {},
              }).catch(() => null);
              // While its other boards wait for another try of the first there
              // is none, and one that needs the plain head is not shown.
              if (!tries.whole() || soFar?.record.outcome !== 'generated') return null;
              const hero = { ...soFar, result: null };
              heroCacheFiles.write(key, hero);
              return hero;
            };
          const made = await makePlatformer2Hero(
            pick,
            head,
            heroKit,
            pass === 'first' ? { ...heroOptions, deadlineMs: 0 } : heroOptions,
            deps,
          );
          // Made while one of its calls was still waiting: not this job's hero.
          if (heroCallWaiting) throw new PipelineSuspended();
          // The step's working pictures are for inspection; a cloud job
          // carries only what the game stores.
          const hero: Platformer2Hero = madeKey ? { ...made, result: null } : made;
          if (madeKey) heroCacheFiles.write(madeKey, hero);
          feed(
            'progress',
            again ? 'The hero’s second pass is done' : HERO_READY_MESSAGES[hero.record.outcome],
            undefined,
            {
              hero: again ? 'repair-made' : 'made',
              outcome: hero.record.outcome,
              fallbackReason: hero.record.fallback.reason,
            },
          );
          heroHeads.set(hero, head);
          return hero;
        };
        // With a photo the head needs nothing else: start now, alongside the
        // spec passes. Without one it waits for the key art (assets stage).
        if (photo) {
          heroFromPhotoTask = makeHero({ image: photo, kind: 'photo' });
          // Read at the asset stage; a cloud pass still waiting for one of the
          // hero's calls may never get there.
          heroFromPhotoTask.catch(() => {});
          alongside.push(heroFromPhotoTask);
          if (characterPipeline(pipelineId).needs === 'character-sheet') {
            // A pass that finds the hero made never sees its sheet.
            const bust = Promise.race([
              bustShown,
              heroFromPhotoTask.then((hero) => hero.bust ?? null),
            ]);
            bust.catch(() => {});
            const kit: PaintKit = {
              world: null,
              version: OWN_PORTRAIT_VERSION,
              model: mockImages ? 'mock' : heroImageModelName,
              cache: heroCacheFiles,
              photo,
              rethrow: rethrowWhatEnds,
              note: (message) => feed('progress', message, 'building-assets'),
              // By the hero's own painter, but not as one of the hero's calls:
              // a hero does not wait for it, and it is not counted as one.
              paint: async ({ role, label, prompt, width, height, image }) => {
                const edit = {
                  label: role,
                  prompt,
                  width,
                  height,
                  image: image!,
                  board: -1,
                  attempt: 0,
                };
                if (heroImage && durableEdit) return durableModelEdit(heroImage, edit);
                if (mockImages && !this.durable) {
                  await mockImageDelay(role);
                  heroUsage(`image:${role}`, heroImageModelName, 'mock', 0);
                  return image!;
                }
                if (heroImage) return heroModelEdit(heroImage, edit);
                const size = `${width}x${height}`;
                return callImage({ role, label, prompt, reference: image!, size, quiet: true });
              },
            };
            heroPortraits = ownPortraits(
              kit,
              {
                role: 'portrait-defeat',
                lost: 'the game',
                finish: (cut) => portraitPicture(cut, artStyle),
              },
              () => bust,
            );
          }
        }
      }

      // ---- platformer2 early key art. The key art prompt reads the design
      // (title, tagline, story intro and boss intro, hero concept, palette),
      // the boss's name (entities pass) and the chosen body's outfit; its
      // reference is the photo. Today it is painted only after levels,
      // entities and music are validated; a platformer2 job paints it as soon
      // as the entities answer, from a provisional spec assembled exactly as
      // the final one will be. At the asset stage the final spec's prompt is
      // rebuilt: if it is byte-identical the early picture is the key art; if
      // validation changed a field it used, it is painted again (recorded in
      // the feed) and nothing drawn from the early picture is kept.
      type EarlyKeyArt = {
        provisional: GameSpec;
        heroConcept: string;
        prompt: string;
        fallbackPrompt: string;
        reference: Buffer | undefined;
        image: Promise<Buffer>;
        /** No photo: the head step started from this key art. */
        hero: Promise<Platformer2Hero> | null;
      };
      let earlyKeyArtTask: Promise<EarlyKeyArt> | null = null;
      // platformer2: the hero the art draws is the chosen body (its outfit in
      // the words, its idle frame in the key art's reference) with a bare
      // head; composed locally, no paid call. The body frame is made once
      // (a job's photo, and so the frame's size, never changes).
      let bodyFrameTask: Promise<Buffer> | null = null;
      const libraryHeroArtFor = (
        pick: HeroBodyPick,
        heroConcept: string,
      ): Promise<LibraryHeroArt> =>
        libraryHeroArt({
          entry: pick.entry,
          artDescription: pick.artDescription,
          heroConcept,
          ...(photo ? { photo } : {}),
          ...(design.playStyle ? { playStyle: design.playStyle } : {}),
          frame: (entry, size) => (bodyFrameTask ??= bodyReferenceFrame(entry, size)),
        });
      const startEarlyKeyArt = (entities: unknown): void => {
        if (!libraryHero || !heroPickTask || earlyKeyArtTask || archetype !== 'platformer') return;
        const boss = isRecord(entities) && isRecord(entities['boss']) ? entities['boss'] : null;
        if (typeof boss?.['name'] !== 'string') return;
        const pickTask = heroPickTask;
        const make = makeHero;
        const provisional = this.assemble(
          job.seed,
          archetype,
          design,
          { entities: entities as SpecParts['entities'] },
          !!photo,
        );
        earlyKeyArtTask = (async (): Promise<EarlyKeyArt> => {
          const pick = await pickTask;
          const canonical = provisional.meta.heroConcept ?? design.heroConcept;
          const photoReference = photo ? await prepareImageReference(photo) : undefined;
          const art = await libraryHeroArtFor(pick, canonical);
          const heroConcept = art.heroConcept;
          const reference = art.reference?.image ?? photoReference;
          const kind = art.reference?.kind;
          const prompt = buildKeyArtPrompt(
            provisional,
            !!photo,
            heroConcept,
            undefined,
            kind,
            artStyle,
            spelledOut,
          );
          const fallbackPrompt = buildKeyArtPolicyFallbackPrompt(
            provisional,
            !!photo,
            heroConcept,
            undefined,
            kind,
            artStyle,
            spelledOut,
          );
          feed('progress', 'Painting the key art alongside the spec passes', undefined, {
            keyArt: 'early-start',
          });
          const image = cachedGeneratedAsset({
            role: 'keyArt',
            promptVersion: styledPromptVersion(KEY_ART_PROMPT_VERSION, artStyle),
            prompt,
            policyFallbackPrompt: fallbackPrompt,
            label: 'Key art',
            ...(reference ? { reference } : {}),
            size: KEY_ART_ASPECT_HINT,
            normalize: normalizeKeyArt,
            quiet: true,
          });
          void image.catch(() => {});
          // Without a photo the head's reference is this key art: start it now.
          const hero =
            !photo && make
              ? image.then(
                  (keyArt) =>
                    make({
                      image: keyArt,
                      kind: 'picture',
                      description: pictureDescription(canonical),
                    }),
                  (error: unknown) => {
                    // A cloud pass still waiting for the key art: not a failed one.
                    throwIfSuspended(error);
                    return make(null);
                  },
                )
              : null;
          void hero?.catch(() => {});
          return { provisional, heroConcept, prompt, fallbackPrompt, reference, image, hero };
        })();
        void earlyKeyArtTask.catch(() => {});
        alongside.push(
          earlyKeyArtTask.then(({ image, hero }) => Promise.allSettled([image, hero])),
        );
      };

      let resumedValidatedSpec: GameSpec | undefined;
      let resumedValidatedAttempt: number | undefined;
      if (priorAttempt && designMatchesResumedCheckpoint) {
        for (let attempt = priorAttempt; attempt >= 1; attempt--) {
          const checkpoint = this.files.readValidatedSpecCheckpoint<DesignDoc>(jobId, attempt);
          if (
            !checkpoint ||
            checkpoint.engineVersion !== ENGINE_VERSION ||
            checkpoint.specVersion !== SPEC_VERSION ||
            checkpoint.archetypeVersion !== archetypes[archetype].version ||
            JSON.stringify(checkpoint.design) !== JSON.stringify(design) ||
            checkpoint.spec.archetype !== archetype ||
            checkpoint.spec.seed !== job.seed
          ) {
            continue;
          }
          const candidate = ensureLikenessHeroBody(structuredClone(checkpoint.spec), !!photo);
          if (this.collectDiagnostics(candidate, archetype, paintedAs).length === 0) {
            resumedValidatedSpec = candidate;
            resumedValidatedAttempt = attempt;
            break;
          }
        }
      }

      let spec: GameSpec;
      let musicPending = false;
      // platformer2 (local) only: the art does not wait for the music. When
      // the levels and entities are written first, the game is checked with
      // the built-in song in its place and the art starts; `musicStillComing`
      // is the music pass still running, and `lateMusic` checks the composed
      // music and puts it in the game. The game is not stored (or opened
      // early) before `lateMusic` is done, and a failed music pass fails the
      // job as it always did.
      let musicStillComing: Promise<unknown> | null = null;
      let lateMusic: Promise<void> | null = null;
      if (resumedValidatedSpec) {
        spec = resumedValidatedSpec;
        pushPartial({ sprites: spec.sprites, music: spec.music });
        if (resumedValidatedAttempt !== job.attempt)
          emit('validating', 'Restored the validated game…');
      } else {
        // ---- Spec passes (parallel) --------------------------------------
        emit('writing-spec', 'Writing levels, entities and music…', {
          unitsDone: 0,
          unitsTotal: 3,
        });
        let unitsDone = 0;
        const tick = (what: string) => {
          unitsDone++;
          emit('writing-spec', `${what} done (${unitsDone}/3)`, { unitsDone, unitsTotal: 3 });
        };
        const parts: SpecParts = {};
        // Later durable passes replay this attempt's own stage output; only work
        // carried over from an earlier attempt is announced as restored.
        const restoredStages = new Set<RawStageName>();
        const resumeStage = (stage: Exclude<RawStageName, 'design'>): unknown | undefined => {
          if (!priorAttempt || !designMatchesResumedCheckpoint) return undefined;
          for (let attempt = priorAttempt; attempt >= 1; attempt--) {
            const failedOwners = failedOwnersByAttempt.get(attempt);
            if (failedOwners?.has('document') || failedOwners?.has(stage)) continue;
            const attemptDesign = this.files.readRawStageCheckpoint(
              jobId,
              attempt,
              'design',
            )?.document;
            if (JSON.stringify(attemptDesign) !== JSON.stringify(design)) continue;
            const checkpoints = this.files
              .listRawStageCheckpoints(jobId, attempt)
              .filter((checkpoint) => checkpoint.stage === stage)
              .reverse();
            for (const checkpoint of checkpoints) {
              try {
                const candidate =
                  stage === 'levels'
                    ? compileGeneratedLevels(archetype, checkpoint.document, paintedAs)
                    : structuredClone(checkpoint.document);
                if (
                  validateAgainst(
                    `resume:${archetype}:${stage}`,
                    stageSchema(archetype, stage),
                    candidate,
                  ).length
                ) {
                  continue;
                }
                const restoredFrom = attempt < job.attempt ? attempt : checkpoint.restoredFrom;
                if (restoredFrom !== undefined) restoredStages.add(stage);
                this.files.writeRawStageCheckpoint(
                  jobId,
                  job.attempt,
                  stage,
                  checkpoint.document,
                  restoredFrom,
                );
                return candidate;
              } catch {
                continue;
              }
            }
          }
          return undefined;
        };
        const resumedLevels = resumeStage('levels');
        const resumedEntities = resumeStage('entities');
        const resumedMusic = resumeStage('music');
        // platformer2 only: a levels answer whose encounter routes fail only
        // because neighbouring sections share a pattern is reordered here
        // (platformer2-level-repair.ts) instead of failing the job; the
        // repaired answer is checkpointed so a retried job reuses it. Every
        // other job keeps the correction call and its failure unchanged.
        const repairAdjacentEncounters = (answer: unknown): unknown => {
          if (!libraryHero) return undefined;
          const started = Date.now();
          const repair = repairEncounterAdjacency(answer, {
            playStyle: design.playStyle ?? 'acrobat',
          });
          if (!repair) return undefined;
          let compiled: unknown;
          try {
            compiled = compileGeneratedLevels(archetype, repair.document, paintedAs, true);
          } catch (error) {
            throwIfSuspended(error);
            return undefined;
          }
          try {
            this.files.writeRawStageCheckpoint(jobId, job.attempt, 'levels', repair.document);
          } catch {
            // As in callLlm: a checkpoint failure must not fail a valid answer.
          }
          try {
            const pass =
              this.db
                .repairEventsForJob(jobId)
                .filter((event) => event.attempt === job.attempt && event.owner === 'levels')
                .reduce((max, event) => Math.max(max, event.pass), 0) + 1;
            this.db.insertRepairEvent({
              jobId,
              gameId,
              attempt: job.attempt,
              pass,
              owner: 'levels',
              action: 'encounter-reorder',
              diagnosticsBefore: repair.repairs.map((r) => ({
                code: 'TILE_RUNS_INVALID',
                path: `/levels/${r.level}/encounterRoute`,
                message: `$.levels[${r.level}].encounterRoute: adjacent encounters must use different patterns`,
              })),
              diagnosticsAfter: [],
              patch: {
                repairs: repair.repairs.map((r) => ({
                  level: r.level,
                  kind: r.kind,
                  description: r.description,
                  before: r.before,
                  after: r.after,
                  ...(r.order ? { order: r.order } : {}),
                })),
              },
              elapsedMs: Date.now() - started,
              outcome: 'fixed',
            });
          } catch {
            /* telemetry must not fail generation */
          }
          return compiled;
        };
        const loadLevels = async (): Promise<unknown> => {
          if (resumedLevels !== undefined) return resumedLevels;
          const raw = await callLlm(
            'levels',
            buildLevelsPrompt(archetype, design, [], recentMechanics, levelPrompt),
            {
              stage: 'writing-spec',
              checkpoint: 'levels',
              label: 'Building levels…',
            },
          );
          try {
            return compileGeneratedLevels(archetype, raw, paintedAs, true);
          } catch (error) {
            throwIfSuspended(error);
            if (!(error instanceof TileRunsError)) throw error;
            const repaired = repairAdjacentEncounters(raw);
            if (repaired !== undefined) return repaired;
            const diagnostic = tileRunsDiagnostic(error);
            const retryStarted = Date.now();
            try {
              const retryRaw = await callLlm(
                'levels',
                buildLevelsPrompt(archetype, design, [diagnostic], recentMechanics, levelPrompt),
                {
                  stage: 'writing-spec',
                  checkpoint: 'levels',
                  label: error.path.includes('encounterRoute')
                    ? 'Correcting level encounters…'
                    : 'Correcting compact level rows…',
                  reasoningEffort: 'minimal',
                },
              );
              let compiled: unknown;
              try {
                compiled = compileGeneratedLevels(archetype, retryRaw, paintedAs, true);
              } catch (retryError) {
                throwIfSuspended(retryError);
                if (!(retryError instanceof TileRunsError)) throw retryError;
                compiled =
                  repairAdjacentEncounters(retryRaw) ??
                  canonicalLevelsFallback(archetype, retryRaw, retryError, paintedAs);
              }
              recordEarlyRepairEvent(
                'levels',
                'compile-retry',
                [diagnostic],
                [],
                retryStarted,
                'fixed',
              );
              return compiled;
            } catch (retryError) {
              throwIfSuspended(retryError);
              const after =
                retryError instanceof TileRunsError
                  ? [tileRunsDiagnostic(retryError)]
                  : [diagnostic];
              recordEarlyRepairEvent(
                'levels',
                'compile-retry',
                [diagnostic],
                after,
                retryStarted,
                'failed',
              );
              throw retryError;
            }
          }
        };
        // One shared levels promise: racing entities depend on the canonical
        // circuits (no duplicate level generation), every other archetype
        // keeps full levels/entities/music parallelism.
        // adventure2's rooms are made, not written, and its world description
        // casts it: no text model is asked for either.
        const madeParts = adventure2Work ? adventure2Parts(design) : null;
        const levelsPromise = madeParts ? Promise.resolve<unknown>(madeParts.levels) : loadLevels();
        const canonicalLevelsOf = (canonical: unknown): unknown => {
          const roster = isRecord(canonical) ? canonical : null;
          return roster?.['levels'] ?? canonical;
        };
        const musicBehindArt = libraryHero && !this.durable;
        const musicState: { arrived: boolean; joined: boolean; failure?: { reason: unknown } } = {
          arrived: false,
          joined: false,
        };
        const musicPass = (
          resumedMusic !== undefined
            ? Promise.resolve(resumedMusic)
            : callLlm('music', buildMusicPrompt(archetype, design), {
                stage: 'writing-spec',
                checkpoint: 'music',
                label: 'Composing music…',
                // Composed behind the art, it must not move the visible stage back.
                ...(musicBehindArt ? { quiet: true } : {}),
              })
        ).then((r) => {
          parts.music = isRecord(r) ? (r['music'] ?? r) : r;
          musicState.arrived = true;
          pushPartial({ music: parts.music as PartialSpec['music'] });
          const music = isRecord(parts.music) ? parts.music : {};
          feed(
            'decision',
            restoredStages.has('music') ? 'Restored the composed soundtrack' : 'Theme composed',
            'writing-spec',
            {
              ...(typeof music['key'] === 'string' ? { key: music['key'] } : {}),
              ...(typeof music['bpm'] === 'number' ? { bpm: music['bpm'] } : {}),
            },
          );
          if (!musicState.joined) tick(restoredStages.has('music') ? 'Music restored' : 'Music');
          return parts.music;
        });
        if (musicBehindArt)
          musicPass.catch((reason: unknown) => {
            musicState.failure = { reason };
          });
        const results = await Promise.allSettled([
          levelsPromise.then((canonical) => {
            parts.levels = canonicalLevelsOf(canonical);
            const roster = isRecord(canonical) ? canonical : null;
            if (archetype === 'fighter') parts.player = roster?.['player'];
            if (racing2Work) {
              const rivals = rivalNames(parts.levels);
              if (rivals.length)
                feed('progress', `Racing against ${rivals.join(', ')}`, 'writing-spec', { rivals });
            }
            tick(restoredStages.has('levels') ? 'Levels restored' : 'Levels');
          }),
          (madeParts
            ? Promise.resolve<unknown>({ sprites: madeParts.sprites, boss: madeParts.boss })
            : resumedEntities !== undefined
              ? Promise.resolve(resumedEntities)
              : archetype === 'racing'
                ? levelsPromise.then((canonical) =>
                    callLlm(
                      'entities',
                      buildEntitiesPrompt(
                        archetype,
                        design,
                        !!photo,
                        recentUse,
                        [],
                        canonicalLevelsOf(canonical),
                      ),
                      {
                        stage: 'writing-spec',
                        checkpoint: 'entities',
                        label: 'Casting entities…',
                      },
                    ),
                  )
                : callLlm('entities', buildEntitiesPrompt(archetype, design, !!photo, recentUse), {
                    stage: 'writing-spec',
                    checkpoint: 'entities',
                    label: 'Casting entities…',
                  })
          ).then((r) => {
            parts.entities = r as SpecParts['entities'];
            startEarlyKeyArt(r); // platformer2 only; a no-op for every other job
            pushPartial({ sprites: parts.entities?.sprites as PartialSpec['sprites'] });
            tick(restoredStages.has('entities') ? 'Entities restored' : 'Entities');
          }),
          musicBehindArt ? Promise.resolve() : musicPass,
        ]);
        musicState.joined = true;
        if (
          this.durable &&
          results[0]?.status === 'fulfilled' &&
          results[1]?.status === 'fulfilled' &&
          results[2]?.status === 'rejected' &&
          results[2].reason instanceof PipelineSuspended
        ) {
          musicPending = true;
          parts.music = structuredClone(loadGolden(archetype).music);
        }
        const firstFailure = results.find(
          (r, index): r is PromiseRejectedResult =>
            r.status === 'rejected' && !(musicPending && index === 2),
        );
        if (firstFailure) throw firstFailure.reason;
        if (musicState.failure) throw musicState.failure.reason;
        if (musicBehindArt && !musicState.arrived) {
          parts.music = structuredClone(loadGolden(archetype).music);
          musicStillComing = musicPass;
        }

        // ---- Assemble + validate + repair ----------------------------------
        spec = ensurePlatformerImageCharacterFallbacks(
          ensureLikenessHeroBody(
            this.assemble(job.seed, archetype, design, parts, !!photo),
            !!photo,
          ),
          recentUse.bosses,
        );
        // platformer2.shapedGround: each section of a horizontal level is
        // raised to its own height (platformer2-relief.ts) before the checks
        // run, so they are checks of the shaped game. A level whose shaped
        // form fails a check its flat form passed stays flat.
        let shapedGround = false;
        if (libraryHero && spec.archetype === 'platformer') {
          // Plain ground first: shaping rebuilds a level from its route.
          spec = plainPlatformer2Ground(spec).spec;
          try {
            shapedGround = platformer2ShapedGround(config, settingsEnv);
          } catch (error) {
            console.warn(
              'platformer2 setting ignored:',
              error instanceof Error ? error.message : error,
            );
          }
          if (shapedGround) {
            const ground = shapePlatformer2Ground(spec, job.seed);
            spec = ground.spec;
            if (ground.keptFlat.length)
              feed(
                'progress',
                `Level ${ground.keptFlat.map((index) => index + 1).join(', ')} kept flat ground: its shaped form failed a check`,
                'validating',
              );
          }
        }
        emit('validating', 'Checking every rule…');
        spec = await this.validateAndRepair(
          spec,
          archetype,
          design,
          callLlm,
          emit,
          !!photo,
          recentUse,
          { jobId, gameId, attempt: job.attempt },
          recentMechanics,
          levelPrompt,
          paintedAs,
        );
        // A level a repair rewrote may carry ice or a conveyor again.
        if (libraryHero && spec.archetype === 'platformer')
          spec = plainPlatformer2Ground(spec).spec;
        // A level a repair rewrote comes back flat: shape it now, the way it
        // would have been, or it goes to the painter as a thin floor under
        // an empty sky (measured 2026-12-16: Muse Image 2.0 filled that sky
        // with earth in 7 of 12 paintings of such a level, and in none of 12
        // once it was shaped). Shaping keeps a level only if the game has no
        // more problems for it; the schema is checked here as well.
        if (shapedGround && spec.archetype === 'platformer') {
          const ground = shapePlatformer2Ground(spec, job.seed);
          if (ground.shaped.length && !validateGameSchema(archetype, ground.spec).length) {
            spec = ground.spec;
            feed(
              'progress',
              `Level ${ground.shaped.map((index) => index + 1).join(', ')}: shaped the rebuilt ground`,
              'validating',
            );
          }
        }
        spec = ensureLikenessHeroBody(spec, !!photo);
      }

      spec = ensurePlatformerImageCharacterFallbacks(spec, recentUse.bosses);
      // The spec is whole here: a text step still unanswered throws above. What
      // may still wait is art or music beside it, and the rest of the art does
      // not wait for that: each picture asks for the next as soon as it is in.
      // Repairs may alter geometry, but the committed presentation remains design-owned.
      if (spec.archetype === 'platformer')
        spec.presentationFamily = design.presentationFamily ?? 'arcade';
      if (
        spec.archetype === 'platformer' &&
        (platformerPlayStyle(spec) !== (design.playStyle ?? 'acrobat') ||
          JSON.stringify(platformerMechanics(spec)) !== JSON.stringify(platformerMechanics(design)))
      ) {
        throw new PipelineError(
          'validation-failed',
          'The validated game must preserve the design-selected platformer play style.',
          'validating',
        );
      }

      if (
        spec.archetype === 'fighter' &&
        (spec.fighterStyle !== design.fighterStyle ||
          spec.player.combatProfile !== design.fighterStyle)
      )
        throw new PipelineError(
          'validation-failed',
          'Repair changed the committed Fighter kit',
          'validating',
        );
      if (
        spec.archetype === 'fighter' &&
        [spec.player, ...spec.levels.map((l) => l.opponent), spec.boss].some(
          (c) => c.combatProfile === 'rangedControl' && !c.projectile,
        )
      )
        throw new PipelineError(
          'validation-failed',
          'A newly generated ranged fighter lost its named projectile theme during repair',
          'validating',
        );
      if (spec.archetype === 'shooter' && spec.shooterStyle !== design.shooterStyle) {
        throw new PipelineError(
          'validation-failed',
          'The validated game must preserve the design-selected shooter style.',
          'validating',
        );
      }
      if (
        spec.archetype === 'adventure' &&
        spec.adventureStyle !== (design.adventureStyle ?? 'dungeonExpedition')
      ) {
        throw new PipelineError(
          'validation-failed',
          'The validated game must preserve the design-selected Adventure objective.',
          'validating',
        );
      }

      const identityProblems = racingIdentityProblems(spec, design);
      if (identityProblems.length) {
        throw new PipelineError('validation-failed', identityProblems[0]!.message, 'validating');
      }

      const writeValidatedCheckpoint = (): void => {
        try {
          this.files.writeValidatedSpecCheckpoint(jobId, job.attempt, {
            engineVersion: ENGINE_VERSION,
            specVersion: SPEC_VERSION,
            archetypeVersion: archetypes[archetype].version,
            design,
            spec,
          });
        } catch {
          // A valid in-memory spec can still publish if checkpoint storage is
          // unavailable; a future retry will fall back to raw-stage restoration.
        }
      };
      if (musicStillComing) {
        // The art is painted from this spec object, so only its music changes.
        // Music that passes every check goes straight in (no normalizer
        // touches music); music that does not is repaired or recomposed on a
        // copy, as the spec passes would have done, and only its music is taken.
        const validated = spec;
        const withMusic = (music: unknown): GameSpec => ({ ...validated, music }) as GameSpec;
        lateMusic = (musicStillComing as Promise<unknown>).then(async (music) => {
          let checked = music;
          if (this.collectDiagnostics(withMusic(checked), archetype, paintedAs).length) {
            checked = (
              await this.validateAndRepair(
                withMusic(checked),
                archetype,
                design,
                callLlm,
                (stage, detail) => feed('progress', detail, stage),
                !!photo,
                recentUse,
                { jobId, gameId, attempt: job.attempt },
                recentMechanics,
                levelPrompt,
                paintedAs,
              )
            ).music;
            const problems = this.collectDiagnostics(withMusic(checked), archetype, paintedAs);
            if (problems.length)
              throw new PipelineError(
                'validation-failed',
                `The composed music does not fit the validated game: ${problems[0]!.path} ${problems[0]!.message}`,
                'validating',
              );
          }
          validated.music = checked as GameSpec['music'];
          writeValidatedCheckpoint();
        });
        // Joined before the game is stored; no rejection may go unhandled before then.
        lateMusic.catch(() => {});
      } else if (!musicPending) writeValidatedCheckpoint();

      // ---- Build Muse Image assets + atomic publish -----------------------
      // (A V2 job opened the asset workspace before the spec passes, so it can
      // paint early; see startEarlyKeyArt and startPainted.)
      emit('building-assets', 'Painting the game art…');
      if (!libraryHero && !paintedWork) assetWorkspace = openAssetWorkspace();
      const shooter2World = shooter2Work ? await shooter2Work.world : null;
      const hshooter2World = hshooter2Work ? await hshooter2Work.world : null;
      const fighter2World = fighter2Work ? await fighter2Work.world : null;
      const racing2World = racing2Work ? await racing2Work.world : null;
      const adventure2World = adventure2Work ? await adventure2Work.world : null;
      // The other pictures (the cover, the portraits) name the ship as it was
      // painted.
      const paintedShip = (shooter2World ?? hshooter2World)?.ship;
      if (
        paintedShip &&
        (spec.archetype === 'shooter' || spec.archetype === 'hshooter') &&
        spec.playerCraft
      )
        spec.playerCraft.visualConcept = paintedShip.name;
      // Directional head patches existed only to keep library player bodies
      // usable. They are not part of any generated-player contract now; clear
      // them from interrupted pre-migration attempts before a retry publishes.
      await assetWorkspace.discard([
        'generatedHead12',
        'generatedHead12Side',
        'generatedHead12Back',
        'generatedHead16',
        'generatedHead16Side',
        'generatedHead16Back',
      ]);

      // ---- platformer2 painted terrain (platformer2.terrain: painted) ------
      // Each horizontal level's ground and platforms painted as ONE picture
      // by `platformer2.terrainImageModel` (platformer2-terrain.ts) and stored
      // with the game's assets; the game draws it in place of the tile art.
      // Nothing here fails the game: a level with no painting (the setting
      // off, no key, a tower, a painting that failed its checks twice, a
      // failed call) keeps its tiles. A painting an earlier attempt of this
      // job stored for the same level is kept, unpaid; one for a level that
      // has changed since, or that is no longer wanted, is thrown away, so a
      // painting never sits over a level it was not made from.
      /** The levels whose ground is decided: painted, or keeping its tiles. */
      const terrainDone = new Set<number>();
      const platformer2TerrainTask: Promise<void> = (async () => {
        if (!libraryHero || spec.archetype !== 'platformer') return;
        const game = spec;
        let paint = false;
        let terrainModel: ImageEditModel | null = null;
        let terrainSize: ReturnType<typeof platformer2TerrainImageSize> = '2K';
        try {
          paint = platformer2Terrain(config, settingsEnv) === 'painted';
          terrainModel = platformer2TerrainImageModel(config, settingsEnv);
          terrainSize = platformer2TerrainImageSize(config, settingsEnv);
        } catch (error) {
          console.warn(
            'platformer2 setting ignored:',
            error instanceof Error ? error.message : error,
          );
          paint = false;
        }
        // A cloud job's paintings are its host's step; a host without one,
        // like a local server without the key, paints none.
        const durableEdit = this.durable?.imageEdit?.bind(this.durable);
        if (
          paint &&
          terrainModel &&
          (this.durable ? !durableEdit : !mockImages && !imageEditKeySet(terrainModel))
        ) {
          feed(
            'progress',
            this.durable
              ? 'No painted ground: this host paints none, so the levels keep their tiles'
              : `No painted ground: ${IMAGE_EDIT_PROVIDERS[terrainModel.provider]!.keyEnv} is not set, so the levels keep their tiles`,
            'building-assets',
          );
          paint = false;
        }
        const model = terrainModel;
        const paintLevel = async (
          role: (typeof PLATFORMER2_TERRAIN_ROLES)[number],
          index: number,
        ) => {
          // The entry after the levels is the boss arena: the room the game
          // builds for the fight, with its own look when the design wrote
          // one, else the last level's (the boss waits at its end).
          const arena = index === PLATFORMER2_BOSS_TERRAIN_INDEX;
          const level = arena
            ? { name: 'The boss arena', ...platformerBossArena(game) }
            : game.levels[index];
          const what = arena ? 'The boss arena' : `Level ${index + 1}`;
          const look =
            design.levelPlan[index]?.look ??
            (arena ? design.levelPlan[game.levels.length - 1]?.look : undefined);
          const prepared =
            paint && model && level
              ? await prepareTerrainPainting({
                  level,
                  world: {
                    title: game.meta.title,
                    tagline: game.meta.tagline,
                    ...(look ? { levelLook: look } : {}),
                    ...(game.backdrop ? { backdrop: game.backdrop } : {}),
                    palette: game.palette,
                    ...(arena ? { arena: true } : {}),
                  },
                  size: terrainSize,
                  model: mockImages ? MOCK_TERRAIN_MODEL : model.id,
                  limitsOf: model.id,
                })
              : null;
          const kept = generatedAssetForRole(assetWorkspace.dir, role);
          if (
            prepared &&
            kept?.promptVersion === PLATFORMER2_TERRAIN_PROMPT_VERSION &&
            kept.promptSha256 === prepared.promptSha256
          ) {
            storedRoles.add(role);
            return;
          }
          if (kept) await assetWorkspace.discard([role]);
          if (!prepared || !model) return;
          const callRole = terrainCallRole(index);
          const usage = (costUsd: number | null, failed: boolean, requestId?: string) =>
            this.db.insertUsage({
              jobId,
              gameId,
              ...(requestId ? { requestId } : {}),
              stage: `image:${callRole}`,
              model: mockImages ? MOCK_TERRAIN_MODEL : model.model,
              provider: mockImages ? 'mock' : `${model.provider}-image`,
              inputTokens: 0,
              outputTokens: 0,
              costUsd,
              failed,
              repair: false,
            });
          const painted = await paintPlatformer2Terrain({
            prepared,
            edit: async (request) => {
              if (durableEdit) {
                const answer = await durableEdit({
                  role: callRole,
                  model: model.id,
                  prompt: request.prompt,
                  image: request.image,
                  width: request.width,
                  height: request.height,
                  imageSize: terrainSize,
                });
                usage(
                  mockImages ? 0 : answer.costUsd,
                  false,
                  (answer as { durableRequestId?: string }).durableRequestId,
                );
                return answer.image;
              }
              if (mockImages) {
                usage(0, false);
                return mockTerrainAnswer(request.image);
              }
              return editImageWithRetries(
                model,
                {
                  prompt: request.prompt,
                  image: request.image,
                  width: request.width,
                  height: request.height,
                  imageSize: terrainSize,
                },
                {
                  signal: abort.signal,
                  maxRetries: GENERATION.maxTransientRetriesPerCall,
                  timeoutMs: imageConfig.timeoutMs,
                  onAttempt: ({ costUsd, failed }) => usage(costUsd, failed),
                },
              );
            },
            // A candidate whose call failed is left out while another of
            // its round answers; a cloud step not answered yet stops here.
            onCandidateError: (error) => {
              throwIfSuspended(error);
              if (!abort.signal.aborted)
                console.warn(`a painting of ${what.toLowerCase()}'s ground failed:`, error);
            },
            onRejected: (problem, attempt, refused) => {
              feed(
                'progress',
                `${level!.name}: the painted ground ${problem}${attempt ? `; ${arena ? 'the arena' : 'this level'} keeps its tiles` : '; asking once more'}`,
                'building-assets',
              );
              // The nearest refused painting of each round and its numbers are
              // kept beside the job's checkpoints, to look at afterwards. Not on a
              // cloud host, whose passes carry their files with them.
              if (this.durable || mockImages) return;
              const dir = join(this.files.checkpointsDir, jobId, 'platformer2-terrain-refused');
              void Promise.all(
                refused.slice(0, 1).map(async (painting) => {
                  const name = `${arena ? 'boss' : `level-${index + 1}`}-round-${attempt + 1}`;
                  mkdirSync(dir, { recursive: true });
                  writeFileSync(join(dir, `${name}.png`), painting.answer);
                  writeFileSync(
                    join(dir, `${name}.json`),
                    `${JSON.stringify({ problem: painting.problem, checks: painting.checks }, null, 1)}\n`,
                  );
                }),
              ).catch(() => {
                /* best-effort evidence */
              });
            },
          });
          if (!painted) return;
          await assetWorkspace.storePlatformer2Terrain(
            PLATFORMER2_ARCHETYPE,
            index,
            painted.layer,
            PLATFORMER2_TERRAIN_PROMPT_VERSION,
            painted.promptSha256,
            mockImages ? MOCK_TERRAIN_MODEL : model.model,
          );
        };
        if (paint)
          feed('progress', 'Painting each level’s ground as one picture…', 'building-assets');
        // All of them settle, so a cloud pass never ends while one is still
        // being stored.
        await settleAll(
          PLATFORMER2_TERRAIN_ROLES.map((role, index) =>
            paintLevel(role, index)
              .catch((error: unknown) => {
                // A painting the cloud host has not answered yet: this branch waits.
                throwIfSuspended(error);
                if (error instanceof GeneratedAssetStorageError) throw error;
                if (!abort.signal.aborted) {
                  const what =
                    index === PLATFORMER2_BOSS_TERRAIN_INDEX
                      ? 'The boss arena'
                      : `Level ${index + 1}`;
                  console.warn(`could not paint the ground of ${what.toLowerCase()}:`, error);
                  feed(
                    'progress',
                    `${what} keeps its tiles: its ground could not be painted`,
                    'building-assets',
                  );
                }
              })
              .then(() => terrainDone.add(index)),
          ),
        );
      })();
      // Joined with the other art below; no rejection may go unhandled before then.
      platformer2TerrainTask.catch(() => {});

      // Production personalization deliberately relies on the models' direct
      // view of the photo instead of squeezing identity through the legacy,
      // finite FaceFeatures taxonomy. Muse Image authors the hero; detailed
      // platformers also give the design-stage provider labeled review boards.
      const feat = null;

      const generatedResult = (image: Buffer) => ({
        image,
        usage: undefined,
        outputFormat: 'png' as const,
        imageCount: 1,
      });
      const imageEditFor =
        (role: string, label: string): LikenessImageEdit =>
        async (request) =>
          generatedResult(
            await callImage({
              role,
              label,
              prompt: request.prompt,
              reference: request.image,
              size: request.size,
            }),
          );
      type CachedGeneratedAssetOptions = {
        role: GeneratedGameAssetRole;
        promptVersion: string;
        prompt: string;
        policyFallbackPrompt?: string;
        label: string;
        reference?: Buffer;
        size?: string;
        normalize(image: Buffer): Promise<Buffer>;
        /** Do not move the job's visible stage (the platformer2 early key art). */
        quiet?: boolean;
      };
      type PrivateGeneratedAssetCompanion = {
        role: PrivateGeneratedAssetRole;
        normalize(image: Buffer): Promise<Buffer>;
      };
      type GeneratedAssetWithCompanion = { image: Buffer; companion: Buffer };

      async function cachedGeneratedAsset(
        opts: CachedGeneratedAssetOptions & {
          privateCompanion: PrivateGeneratedAssetCompanion;
        },
      ): Promise<GeneratedAssetWithCompanion>;
      async function cachedGeneratedAsset(opts: CachedGeneratedAssetOptions): Promise<Buffer>;
      async function cachedGeneratedAsset(
        opts: CachedGeneratedAssetOptions & {
          privateCompanion?: PrivateGeneratedAssetCompanion;
        },
      ): Promise<Buffer | GeneratedAssetWithCompanion> {
        const correctionPrompt = (prompt: string) =>
          `${prompt} RETRY CORRECTION: obey every composition, format, and no-text constraint exactly.`;
        const cachePrompts = [
          opts.prompt,
          correctionPrompt(opts.prompt),
          ...(opts.policyFallbackPrompt
            ? [opts.policyFallbackPrompt, correctionPrompt(opts.policyFallbackPrompt)]
            : []),
        ];
        for (const prompt of new Set(cachePrompts)) {
          const cached = assetWorkspace.load(
            opts.role,
            opts.promptVersion,
            imagePromptHash(prompt, opts.reference),
          );
          if (!cached) continue;
          if (!opts.privateCompanion) return cached;
          const companion = assetWorkspace.loadPrivate(
            opts.privateCompanion.role,
            opts.promptVersion,
            imagePromptHash(prompt, opts.reference),
          );
          if (companion) return { image: cached, companion };
        }

        let lastError: unknown;
        let activePrompt = opts.prompt;
        let usedPolicyFallback = false;
        let usedValidationRetry = false;
        for (let attempt = 0; attempt < 3; attempt++) {
          const promptSha = imagePromptHash(activePrompt, opts.reference);
          try {
            const raw = await callImage({
              role: opts.role,
              label: opts.label,
              prompt: activePrompt,
              ...(opts.reference ? { reference: opts.reference } : {}),
              ...(opts.size ? { size: opts.size } : {}),
              ...(opts.quiet ? { quiet: true } : {}),
            });
            const normalized = await opts.normalize(raw);
            const companion = opts.privateCompanion
              ? await opts.privateCompanion.normalize(raw)
              : null;
            if (companion && opts.privateCompanion) {
              // Declare the public runtime asset only after its private
              // presentation source is durable, so retries never fall back to
              // enlarging the tiny gameplay sprite.
              await assetWorkspace.storePrivate(
                opts.privateCompanion.role,
                companion,
                opts.promptVersion,
                promptSha,
              );
            }
            await assetWorkspace.store(opts.role, normalized, opts.promptVersion, promptSha);
            return companion ? { image: normalized, companion } : normalized;
          } catch (error) {
            throwIfSuspended(error);
            if (error instanceof PipelineError) {
              // A refused key art or story scene gets exactly one family-safe
              // rephrase (every archetype, racing included) before failing:
              // a refused image must not end an event attendee's game.
              if (
                error.code === 'image-content-policy' &&
                opts.policyFallbackPrompt &&
                !usedPolicyFallback
              ) {
                lastError = error;
                usedPolicyFallback = true;
                activePrompt = opts.policyFallbackPrompt;
                if (!opts.quiet)
                  emit('building-assets', `Rephrasing ${opts.label.toLowerCase()} safely…`);
                continue;
              }
              throw error;
            }
            if (error instanceof GeneratedAssetStorageError) {
              throw new PipelineError('storage', error.message, 'building-assets');
            }
            lastError = error;
            validationFailure(opts.role);
            if (!usedValidationRetry) {
              usedValidationRetry = true;
              activePrompt = correctionPrompt(activePrompt);
              if (!opts.quiet) emit('building-assets', `Repainting ${opts.label.toLowerCase()}…`);
              continue;
            }
            break;
          }
        }
        throw new PipelineError(
          'image-invalid',
          `${opts.label} failed validation: ${lastError instanceof Error ? lastError.message : String(lastError)}`,
          'building-assets',
        );
      }

      // platformer2 (libraryHero) only: every paid candidate image of a
      // candidate-then-judge batch (enemy C1/C2 candidates, boss B1-B3, the
      // prop sheet and single props) and those batches' judge answers are kept
      // per job as soon as they answer, so a stopped and retried job reuses
      // them. Keyed on the call's stage plus a hash of its prompt, reference
      // and size: a changed prompt is never served a stale picture. They live
      // under checkpoints/<job>/platformer2-candidates (an ArtifactCache, like
      // the hero's calls), never in the asset workspace, so a candidate is
      // never a served asset nor in the manifest. Every other job calls
      // through unchanged.
      // A cloud job's answered calls are its host's saved steps, as for every
      // other cloud job: it calls through too.
      const candidateCache =
        libraryHero && !this.durable
          ? new ArtifactCache(join(this.files.checkpointsDir, jobId, 'platformer2-candidates'))
          : null;
      const candidateImage = async (opts: Parameters<typeof callImage>[0]): Promise<Buffer> => {
        if (!candidateCache) return callImage(opts);
        const key = JSON.stringify([
          'platformer2-candidate-v1',
          'image',
          opts.role,
          sha256(opts.prompt),
          opts.reference ? sha256(opts.reference) : '',
          opts.size ?? '',
        ]);
        const saved = candidateCache.read<Uint8Array>(key);
        if (saved) return Buffer.from(saved);
        const png = await callImage(opts);
        candidateCache.write(key, png);
        return png;
      };
      const candidateJudge = async (
        prompt: Parameters<PipelineLlmCall>[1],
        opts: Parameters<PipelineLlmCall>[2],
      ): Promise<unknown> => {
        if (!candidateCache) return callLlm('review', prompt, opts);
        const key = JSON.stringify([
          'platformer2-candidate-v1',
          'judge',
          opts.label,
          sha256(JSON.stringify(prompt)),
          opts.image ? sha256(opts.image) : '',
        ]);
        const saved = candidateCache.read<{ answer: unknown }>(key);
        if (saved) return saved.answer;
        const answer = await callLlm('review', prompt, opts);
        candidateCache.write(key, { answer });
        return answer;
      };

      // A painted platformer whose painter keeps to its places: its small
      // pictures and its story cards are painted several to a picture.
      const sharesSheets = libraryHero && artStyle === 'painted' && artProfile.sheets;
      const sheetPainter: SheetPainter = { paint: candidateImage, refused: validationFailure };
      /** A sheet that was refused or cannot be cut is made up for by painting
       * what was on it alone; anything else ends the job as it always did. */
      const throwIfSheetIsFatal = (error: unknown): void => {
        throwIfSuspended(error);
        if (
          abort.signal.aborted ||
          error instanceof GeneratedAssetStorageError ||
          (error instanceof PipelineError && !isOptionalGeneratedArtProviderFailure(error))
        )
          throw error;
      };

      /**
       * Repaint board roles whose every cell failed local validation: a few
       * independent full-canvas candidates per role, all in parallel, each
       * corrected with the board's rejection reasons. Raw images persist so a
       * resume never pays twice; a rejected replacement is discarded so an
       * explicit retry repaints it. Provider errors propagate unchanged.
       */
      const replaceMissingBoardRoles = async <Role extends string, Candidate>(opts: {
        kind: string;
        label: string;
        missing: readonly Role[];
        failures: readonly { role: Role; reason: string }[];
        perRole: number;
        promptVersion: string;
        reference: Buffer;
        privateRole: (role: Role, variant: number) => PrivateGeneratedAssetRole;
        prompt: (role: Role, variant: number, correction: string) => string;
        process: (raw: Buffer, role: Role, id: string) => Promise<Candidate>;
      }): Promise<{
        candidates: Candidate[];
        failures: { id: string; role: Role; reason: string }[];
      }> => {
        const attempts = await settleAll(
          opts.missing.flatMap((role) => {
            const correction =
              [
                ...new Set(
                  opts.failures.filter((failure) => failure.role === role).map((f) => f.reason),
                ),
              ].join('; ') || 'Return one complete isolated subject with clean green separation';
            return Array.from(
              { length: opts.perRole },
              async (
                _,
                variant,
              ): Promise<
                | { ok: true; candidate: Candidate }
                | { ok: false; failure: { id: string; role: Role; reason: string } }
              > => {
                const id = `${role}-r${variant + 1}`;
                const privateRole = opts.privateRole(role, variant);
                const prompt = opts.prompt(role, variant, correction);
                const sha = imagePromptHash(prompt, opts.reference);
                let raw = assetWorkspace.loadPrivate(privateRole, opts.promptVersion, sha);
                if (!raw) {
                  raw = await callImage({
                    role: `${opts.kind}-replacement-${role}-${variant + 1}`,
                    label: `${opts.label} ${role} replacement ${variant + 1}`,
                    prompt,
                    reference: opts.reference,
                    size: '1024x1024',
                  });
                  await assetWorkspace.storePrivate(privateRole, raw, opts.promptVersion, sha);
                }
                try {
                  return { ok: true, candidate: await opts.process(raw, role, id) };
                } catch (error) {
                  throwIfSuspended(error);
                  validationFailure(`${opts.kind}-replacement-${role}-${variant + 1}`);
                  await assetWorkspace.discardPrivate(privateRole);
                  return {
                    ok: false,
                    failure: {
                      id,
                      role,
                      reason: error instanceof Error ? error.message : String(error),
                    },
                  };
                }
              },
            );
          }),
        );
        return {
          candidates: attempts.flatMap((a) => (a.ok ? [a.candidate] : [])),
          failures: attempts.flatMap((a) => (a.ok ? [] : [a.failure])),
        };
      };

      const photoReference = photo ? await prepareImageReference(photo) : undefined;
      const canonicalHeroConcept = spec.meta.heroConcept ?? design.heroConcept;
      // platformer2: key art, portraits and story scenes draw the chosen body's
      // outfit (in place of the design's costume) with a bare head, and the
      // key art is shown the body (libraryHeroArt). Every other game's
      // prompts use the hero concept unchanged and its key art the photo.
      const heroPick = heroPickTask ? await heroPickTask : null;
      const libraryArt = heroPick ? await libraryHeroArtFor(heroPick, canonicalHeroConcept) : null;
      const artHeroConcept = libraryArt
        ? libraryArt.heroConcept
        : (adventure2World?.hero ?? canonicalHeroConcept);
      const libraryKeyArtKind = libraryArt?.reference?.kind;
      /** The key art's reference for a game with no craft or racer to show. */
      const keyArtReference = libraryArt?.reference?.image ?? photoReference;
      const assetArtifacts = new ArtifactCache(
        join(this.files.checkpointsDir, jobId, 'asset-processing'),
      );
      const playerCraftIdentity =
        spec.archetype === 'shooter' || spec.archetype === 'hshooter'
          ? spec.playerCraft
          : undefined;
      let hshooterPlayerCraftArtStatus: GameMetaFile['hshooterPlayerCraftArt'];
      let shooterPlayerCraftArtStatus: GameMetaFile['shooterPlayerCraftArt'];
      type PlayerCraftAssets = {
        gameplay: Buffer;
        presentationReference: Buffer;
      };
      const playerCraftTask: Promise<PlayerCraftAssets | null> = paintedWork?.ship
        ? paintedWork.ship.then((ship) => ({ gameplay: ship, presentationReference: ship }))
        : playerCraftIdentity
          ? (async () => {
              const horizontal = spec.archetype === 'hshooter';
              const orientation: PlayerCraftOrientation = horizontal ? 'side-view' : 'top-down';
              const role: GeneratedGameAssetRole = horizontal
                ? 'hshooterPlayerCraft'
                : 'shooterPlayerCraft';
              const privateRole: PrivateGeneratedAssetRole = horizontal
                ? 'hshooterCraftReference'
                : 'shooterCraftReference';
              const craftPromptVersion = horizontal
                ? HSHOOTER_CRAFT_PROMPT_VERSION
                : SHOOTER_CRAFT_PROMPT_VERSION;
              const pipelineFingerprint = JSON.stringify({
                promptVersion: craftPromptVersion,
                judgeVersion: PLAYER_CRAFT_JUDGE_PROMPT_VERSION,
                orientation,
                visualConcept: playerCraftIdentity.visualConcept,
                colors: spec.palette,
              });
              const pipelineSha = imagePromptHash(pipelineFingerprint);
              const cachedGameplay = assetWorkspace.load(
                role,
                PLAYER_CRAFT_JUDGE_PROMPT_VERSION,
                pipelineSha,
              );
              const cachedPresentation = assetWorkspace.loadPrivate(
                privateRole,
                PLAYER_CRAFT_JUDGE_PROMPT_VERSION,
                pipelineSha,
              );
              if (cachedGameplay && cachedPresentation) {
                if (horizontal)
                  hshooterPlayerCraftArtStatus = { mode: 'generated', attempted: true };
                else shooterPlayerCraftArtStatus = { mode: 'generated', attempted: true };
                return { gameplay: cachedGameplay, presentationReference: cachedPresentation };
              }

              interface CraftCandidate {
                id: string;
                gameplay: Buffer;
                presentation: Buffer;
              }
              const generateCandidateUncached = async (
                id: string,
                retryGuidance = '',
              ): Promise<CraftCandidate | null> => {
                const promptOptions = {
                  gameTitle: spec.meta.title,
                  tagline: spec.meta.tagline,
                  visualConcept: playerCraftIdentity.visualConcept,
                  colors: spec.palette.join(', '),
                  candidateId: id,
                  ...(retryGuidance ? { retryGuidance } : {}),
                };
                let raw: Buffer;
                try {
                  raw = await callImage({
                    role: `${horizontal ? 'hshooter' : 'shooter'}-player-craft-${id}`,
                    label: `${horizontal ? 'H-scroll' : 'vertical'} player craft candidate ${id}`,
                    prompt: horizontal
                      ? buildHShooterCraftPrompt(promptOptions)
                      : buildShooterCraftPrompt(promptOptions),
                    size: horizontal ? '1536x1024' : '1024x1536',
                  });
                } catch (error) {
                  throwIfSuspended(error);
                  if (!isOptionalGeneratedArtProviderFailure(error)) throw error;
                  validationFailure(`${horizontal ? 'hshooter' : 'shooter'}-player-craft-${id}`);
                  emit(
                    'building-assets',
                    `Player craft candidate ${id} was unavailable; continuing…`,
                  );
                  return null;
                }
                try {
                  const [gameplay, presentation] = await settleAll([
                    horizontal
                      ? processGeneratedHShooterCraft(raw).then((result) => result.png)
                      : processGeneratedShooterCraft(raw).then((result) => result.png),
                    horizontal
                      ? processGeneratedHShooterCraftReference(raw)
                      : processGeneratedShooterCraftReference(raw),
                  ]);
                  return { id, gameplay, presentation };
                } catch (_error) {
                  throwIfSuspended(_error);
                  validationFailure(`${horizontal ? 'hshooter' : 'shooter'}-player-craft-${id}`);
                  emit('building-assets', `Player craft candidate ${id} was unusable; continuing…`);
                  return null;
                }
              };

              const generateCandidate = (...args: Parameters<typeof generateCandidateUncached>) =>
                assetArtifacts.getOrCompute(
                  JSON.stringify(['craft-candidate-v1', job.attempt, pipelineSha, spec.meta, args]),
                  () => generateCandidateUncached(...args),
                );
              emit('building-assets', 'Painting three player craft candidates…');
              let candidates = (
                await settleAll(['A', 'B', 'C'].map((id) => generateCandidate(id)))
              ).filter((candidate): candidate is CraftCandidate => candidate !== null);
              if (candidates.length === 0) {
                emit('building-assets', 'Repainting the player craft candidate pool…');
                candidates = (
                  await settleAll(
                    ['D', 'E', 'F'].map((id) =>
                      generateCandidate(
                        id,
                        `Return one uncropped craft in strict ${orientation}; emphasize a clean readable silhouette`,
                      ),
                    ),
                  )
                ).filter((candidate): candidate is CraftCandidate => candidate !== null);
              }
              if (candidates.length === 0) {
                throw new PipelineError(
                  'image-invalid',
                  `No mechanically valid generated ${orientation} player craft was available`,
                  'building-assets',
                );
              }
              const descriptors: PlayerCraftCandidateDescriptor[] = candidates.map(({ id }) => ({
                id,
              }));
              const board = await buildPlayerCraftJudgeBoard({
                candidates: candidates.map(({ id, gameplay: processed }) => ({ id, processed })),
                orientation,
              });
              const mockDecision = {
                candidateReviews: descriptors.map(({ id }) => ({
                  id,
                  concept: 5,
                  orientation: 5,
                  silhouette: 5,
                  readability: 5,
                  technical: 5,
                  fatalIssues: [],
                  summary: 'Mock production-ready craft.',
                })),
                selection: {
                  accepted: true,
                  candidateId: descriptors[0]!.id,
                  rationale: 'Mock selection.',
                  retryGuidance: '',
                },
              };
              const rawDecision = mockImages
                ? mockDecision
                : await callLlm(
                    'review',
                    {
                      ...buildPlayerCraftJudgePrompt(descriptors, {
                        orientation,
                        visualConcept: playerCraftIdentity.visualConcept,
                      }),
                      jsonSchema: buildPlayerCraftJudgeSchema(descriptors),
                      maxTokens: 2400,
                      timeoutMs: 120_000,
                    },
                    {
                      stage: 'building-assets',
                      label: 'Muse selected the player craft',
                      image: board,
                      reasoningEffort: 'low',
                    },
                  );
              const decision = normalizePlayerCraftJudgeDecision(rawDecision, descriptors);
              const selectedId = decision.selection.accepted
                ? decision.selection.candidateId
                : bestPlayerCraftCandidateId(decision);
              const selected = candidates.find(({ id }) => id === selectedId)!;
              emit(
                'building-assets',
                decision.selection.accepted
                  ? `Muse selected player craft ${selectedId}`
                  : `Muse selected ${selectedId} as the best available player craft`,
              );
              await assetWorkspace.storePrivate(
                privateRole,
                selected.presentation,
                PLAYER_CRAFT_JUDGE_PROMPT_VERSION,
                pipelineSha,
              );
              await assetWorkspace.store(
                role,
                selected.gameplay,
                PLAYER_CRAFT_JUDGE_PROMPT_VERSION,
                pipelineSha,
              );
              if (horizontal) hshooterPlayerCraftArtStatus = { mode: 'generated', attempted: true };
              else shooterPlayerCraftArtStatus = { mode: 'generated', attempted: true };
              return { gameplay: selected.gameplay, presentationReference: selected.presentation };
            })()
          : Promise.resolve(null);
      // Visible racers establish one costumed character in key art first.
      // Vehicle-only cups still establish the craft before presentation art.
      const racingSpec = spec.archetype === 'racing' ? spec : null;
      // A racing2 game's racers and places are its own paintings: none of the
      // steps that make V1's from the identity run for it.
      const racingIdentity = racing2Work ? undefined : racingSpec?.identity;
      const visibleRacingPlayer =
        !!racingIdentity && racingArtSubject(racingIdentity).rider !== 'none';
      const racingPlayerPhoto = visibleRacingPlayer ? photoReference : undefined;
      const paintKeyArt = (reference: Buffer | undefined, craftBrief?: { visualConcept: string }) =>
        cachedGeneratedAsset({
          role: 'keyArt',
          promptVersion: styledPromptVersion(KEY_ART_PROMPT_VERSION, artStyle),
          prompt: buildKeyArtPrompt(
            spec,
            !!photo,
            artHeroConcept,
            craftBrief,
            libraryKeyArtKind,
            artStyle,
            spelledOut,
          ),
          policyFallbackPrompt: buildKeyArtPolicyFallbackPrompt(
            spec,
            !!photo,
            artHeroConcept,
            craftBrief,
            libraryKeyArtKind,
            artStyle,
            spelledOut,
          ),
          label: 'Key art',
          ...(reference ? { reference } : {}),
          size: KEY_ART_ASPECT_HINT,
          normalize: normalizeKeyArt,
        });
      const racingCharacterArtTask = visibleRacingPlayer
        ? paintKeyArt(photoReference)
        : Promise.resolve(null);
      const racingPlayerReferenceTask = racingCharacterArtTask.then((keyArt) =>
        keyArt ? buildCharacterArtReference(keyArt, racingPlayerPhoto) : undefined,
      );
      const racingAssetFailure = (error: unknown): never => {
        throwIfSuspended(error);
        if (error instanceof PipelineError || error instanceof GeneratedAssetStorageError)
          throw error;
        throw new PipelineError(
          'image-invalid',
          error instanceof Error ? error.message : String(error),
          'building-assets',
        );
      };
      const generatePlayerStrip = async (retryGuidance = ''): Promise<PlayerCraftAssets> => {
        if (!racingSpec) throw new Error('racing pack needs an identity-bearing racing spec');
        const entry = buildRacingPackPlan(racingSpec, !!racingPlayerPhoto).playerStrip;
        const reference = await racingPlayerReferenceTask;
        const result = await cachedGeneratedAsset({
          role: entry.role,
          promptVersion: entry.promptVersion,
          prompt: retryGuidance
            ? `${entry.prompt} ART DIRECTOR CORRECTION: ${retryGuidance.slice(0, 320)}.`
            : entry.prompt,
          label: entry.label,
          ...(entry.size ? { size: entry.size } : {}),
          ...(reference ? { reference } : {}),
          normalize: (raw) => processGeneratedRacingCraftStrip(raw).then((strip) => strip.png),
          privateCompanion: {
            role: 'racingCraftReference',
            normalize: (raw) => processGeneratedRacingCraftStripReference(raw),
          },
        });
        return { gameplay: result.image, presentationReference: result.companion };
      };
      // Review the gameplay character before animation and story references
      // freeze. Visible racers must match the established character artwork,
      // not only the camera or photo. One bounded repaint, then fail clearly.
      const reviewRacingStrips = async (
        buffers: Buffer[],
        reviewSlots: readonly RacingRosterSlotDescriptor[],
        label: string,
        references: readonly { slot: RacingRosterSlotDescriptor; png: Buffer }[] = [],
      ): Promise<ReturnType<typeof normalizeRacingRosterJudgeDecision>> => {
        let board = await buildRacingRosterJudgeBoard([
          ...buffers.map((png, k) => ({ id: reviewSlots[k]!.id, png })),
          ...references.map(({ slot, png }) => ({ id: slot.id, png, referenceOnly: true })),
        ]);
        if (mockImages) {
          return {
            accepted: true,
            rejectedIds: [],
            retryGuidance: '',
            correctionKinds: {},
            slotGuidance: {},
          };
        }
        const reviewIdentity =
          visibleRacingPlayer && reviewSlots.some((slot) => slot.id === 'player');
        const prompt = buildRacingRosterJudgePrompt(
          reviewSlots,
          references.map(({ slot }) => slot),
          racingSpec ? racingPackDiscipline(racingSpec) : 'hover',
          racingSpec?.identity?.traversal,
        );
        if (reviewIdentity) {
          board = await buildRacingPhotoReviewReference((await racingPlayerReferenceTask)!, board);
          prompt.user += ` ${racingPlayerIdentityReview(!!racingPlayerPhoto)}`;
        }
        const rawDecision = await callLlm(
          'review',
          {
            ...prompt,
            jsonSchema: buildRacingRosterJudgeSchema(reviewSlots),
            maxTokens: 1600,
            timeoutMs: 120_000,
          },
          {
            stage: 'building-assets',
            label,
            image: board,
            reasoningEffort: 'low',
          },
        );
        return normalizeRacingRosterJudgeDecision(rawDecision, reviewSlots);
      };
      // Animated cups (authored non-static traversal.motion): the engine
      // owns continuous steering lean, so identity is one approved
      // neutral-rear foundation per racer — never generated bank poses.
      // Static or absent motion keeps the legacy three-pose strips.
      const foundationMotion = racingSpec?.identity?.traversal?.motion;
      const useFoundation = !!foundationMotion && foundationMotion !== 'static';
      const generatePlayerFoundation = async (retryGuidance = ''): Promise<PlayerCraftAssets> => {
        if (!racingSpec) throw new Error('racing pack needs an identity-bearing racing spec');
        const entry = buildRacingPackPlan(racingSpec, !!racingPlayerPhoto).playerStrip;
        const prompt = retryGuidance
          ? `${entry.prompt} ART DIRECTOR CORRECTION: ${retryGuidance.slice(0, 320)}.`
          : entry.prompt;
        const reference = await racingPlayerReferenceTask;
        const result = await cachedGeneratedAsset({
          role: entry.role,
          promptVersion: entry.promptVersion,
          prompt,
          label: entry.label,
          ...(entry.size ? { size: entry.size } : {}),
          ...(reference ? { reference } : {}),
          normalize: async (raw) =>
            assembleRacingFoundationStrip((await processGeneratedRacingFoundation(raw)).png),
          privateCompanion: {
            role: 'racingCraftReference',
            normalize: (raw) =>
              processGeneratedRacingFoundation(raw).then((foundation) => foundation.reference),
          },
        });
        return { gameplay: result.image, presentationReference: result.companion };
      };
      // Bank-free foundation gate over the neutral cells: strips stay
      // strip-shaped end to end (approval stores, restore, locomotion), so
      // only cell 0 is judged — never a bank angle.
      const reviewRacingFoundation = async (
        strips: Buffer[],
        reviewSlots: readonly RacingRosterSlotDescriptor[],
        label: string,
        references: readonly { slot: RacingRosterSlotDescriptor; png: Buffer }[] = [],
      ): Promise<ReturnType<typeof normalizeRacingFoundationDecision>> => {
        const toFoundationSlot = (slot: RacingRosterSlotDescriptor) => ({
          id: slot.id,
          name: slot.name,
          concept: slot.vehicleConcept,
        });
        let board = await buildRacingRosterJudgeBoard([
          ...(await settleAll(
            strips.map(async (png, k) => ({
              id: reviewSlots[k]!.id,
              png: await extractRacingNeutralCell(png),
            })),
          )),
          ...(await settleAll(
            references.map(async ({ slot, png }) => ({
              id: slot.id,
              png: await extractRacingNeutralCell(png),
              referenceOnly: true,
            })),
          )),
        ]);
        if (mockImages) {
          return { accepted: true, rejectedIds: [], retryGuidance: '', slotGuidance: {} };
        }
        const reviewIdentity =
          visibleRacingPlayer && reviewSlots.some((slot) => slot.id === 'player');
        const prompt = buildRacingFoundationJudgePrompt(
          reviewSlots.map(toFoundationSlot),
          references.map(({ slot }) => toFoundationSlot(slot)),
          racingSpec?.identity?.traversal,
        );
        if (reviewIdentity) {
          board = await buildRacingPhotoReviewReference((await racingPlayerReferenceTask)!, board);
          prompt.user += ` ${racingPlayerIdentityReview(!!racingPlayerPhoto)}`;
        }
        const rawDecision = await callLlm(
          'review',
          {
            ...prompt,
            jsonSchema: buildRacingFoundationJudgeSchema(reviewSlots.map(toFoundationSlot)),
            maxTokens: 1600,
            timeoutMs: 120_000,
          },
          {
            stage: 'building-assets',
            label,
            image: board,
            reasoningEffort: 'low',
          },
        );
        return normalizeRacingFoundationDecision(rawDecision, reviewSlots.map(toFoundationSlot));
      };
      // Bounded repairs are spent and the gate still rejects: a rejected
      // racer never fails an otherwise complete game. Muse ranks every
      // reviewed candidate against its own rejection; the gates are never
      // loosened and the pick is recorded in meta.racingArt.leastBad.
      const chooseRacingLeastBad = async (
        slot: RacingRosterSlotDescriptor,
        candidates: readonly RacingLeastBadCandidate[],
        label: string,
      ): Promise<RacingLeastBadChoice> => {
        const banks = !useFoundation;
        if (mockImages) {
          return {
            index: candidates.length - 1,
            rearOnly: banks,
            rationale: 'Mock least-bad pick.',
          };
        }
        let board = await buildRacingLeastBadBoard(
          await settleAll(
            candidates.map(async ({ png }) => (banks ? png : await extractRacingNeutralCell(png))),
          ),
        );
        const playerReference = visibleRacingPlayer && slot.id === 'player';
        const prompt = buildRacingLeastBadPrompt({
          racerName: slot.name,
          concept: slot.vehicleConcept,
          rejections: candidates.map(({ rejection }) => rejection),
          banks,
          ...(playerReference ? { playerReference: racingPlayerPhoto ? 'photo' : 'artwork' } : {}),
        });
        if (playerReference) {
          board = await buildRacingPhotoReviewReference((await racingPlayerReferenceTask)!, board);
        }
        const raw = await callLlm(
          'review',
          {
            ...prompt,
            jsonSchema: buildRacingLeastBadSchema(candidates.length, banks),
            maxTokens: 400,
            timeoutMs: 120_000,
          },
          { stage: 'building-assets', label, image: board, reasoningEffort: 'low' },
        );
        const choice = enforceRacingLeastBadBanks(
          normalizeRacingLeastBadChoice(raw, candidates.length, banks),
          candidates,
        );
        // Player-facing feed copy; the least-bad record lives in meta.
        emit(
          'building-assets',
          choice.rearOnly
            ? `Muse picked ${slot.name}'s best rear view; steering lean runs in-game`
            : `Muse picked ${slot.name}'s best vehicle take`,
        );
        return choice;
      };
      const racingPlayerStripTask: Promise<
        (PlayerCraftAssets & { leastBad?: RacingLeastBadRecord }) | null
      > = racingIdentity
        ? (async () => {
            if (!racingSpec) throw new Error('racing pack needs an identity-bearing racing spec');
            // Persist the reviewed selection under the immutable design key.
            // A correction prompt changes the candidate hash; without this
            // selection checkpoint, retrying unrelated scenery repaints the
            // player and invalidates every dependent story image.
            const entry = buildRacingPackPlan(racingSpec, !!racingPlayerPhoto).playerStrip;
            const acceptedVersion = `${entry.promptVersion}-approved-v1`;
            const acceptedHash = imagePromptHash(entry.prompt, await racingPlayerReferenceTask);
            const acceptedImage =
              assetWorkspace.load(entry.role, acceptedVersion, acceptedHash) ??
              assetWorkspace.loadPrivate(RACING_BASE_ROLES[0], acceptedVersion, acceptedHash);
            const acceptedReference = assetWorkspace.loadPrivate(
              'racingCraftReference',
              acceptedVersion,
              acceptedHash,
            );
            if (acceptedImage && acceptedReference) {
              emit('building-assets', 'Restored the reviewed player vehicle');
              const leastBad = assetArtifacts.read<RacingLeastBadRecord>(
                racingLeastBadCacheKey(entry.role, acceptedHash),
              );
              // A rear-only least-bad pick publishes one 64px cell; boards and
              // locomotion keep the strip-shaped scaffold.
              const gameplay = (await isRacingRearOnlySprite(acceptedImage))
                ? await assembleRacingFoundationStrip(acceptedImage)
                : acceptedImage;
              return {
                gameplay,
                presentationReference: acceptedReference,
                ...(leastBad ? { leastBad } : {}),
              };
            }
            emit(
              'building-assets',
              useFoundation
                ? 'Painting the player foundation…'
                : 'Painting the player vehicle strip…',
            );
            const playerSlots = racingRosterSlots(racingSpec).slice(0, 1);
            // Foundation cups: one approved neutral rear, bank-free gate,
            // at most one identity repaint — bank correction never runs,
            // even on a malformed banking verdict. A still-rejected rear
            // ships Muse's least-bad reviewed foundation.
            const strip: RacingPlayerStripSelection = useFoundation
              ? await (async () => {
                  const rejection = (verdict: {
                    retryGuidance: string;
                    slotGuidance: Record<string, string>;
                  }) =>
                    verdict.slotGuidance['player'] ||
                    verdict.retryGuidance ||
                    'Correct the rejected player rear identity to match its concept and rear camera.';
                  let foundation = await generatePlayerFoundation();
                  let verdict = await reviewRacingFoundation(
                    [foundation.gameplay],
                    playerSlots,
                    'Muse reviews the player foundation',
                  );
                  const reviewed = [{ foundation, rejection: rejection(verdict) }];
                  if (!verdict.accepted) {
                    emit('building-assets', 'Repainting the player foundation…');
                    foundation = await generatePlayerFoundation(rejection(verdict)).catch(
                      racingAssetFailure,
                    );
                    verdict = await reviewRacingFoundation(
                      [foundation.gameplay],
                      playerSlots,
                      'Muse re-reviews the player foundation',
                    );
                    reviewed.push({ foundation, rejection: rejection(verdict) });
                  }
                  if (verdict.accepted) return foundation;
                  const choice = await chooseRacingLeastBad(
                    playerSlots[0]!,
                    reviewed.map((entry) => ({
                      png: entry.foundation.gameplay,
                      rejection: entry.rejection,
                    })),
                    'Muse compares the player takes',
                  );
                  return {
                    ...reviewed[choice.index]!.foundation,
                    leastBad: { ...choice, candidates: reviewed.length },
                  };
                })()
              : // Bounded category-aware repair BEFORE the reference freezes:
                // the CURRENT verdict picks a full repaint (vehicle) or the
                // neutral-preserving two-image bank repair (banking), at most
                // one of each, then at most one cell-order swap after a bank
                // correction. Every candidate faces the same complete review.
                await runRacingPlayerStripRepair({
                  generateInitial: () => generatePlayerStrip(),
                  review: async (gameplay, phase) =>
                    reviewRacingStrips(
                      [gameplay],
                      playerSlots,
                      phase === 'initial'
                        ? 'Muse reviews the player vehicle'
                        : phase === 'verify'
                          ? 'Muse verifies the player bank order'
                          : 'Muse re-reviews the player vehicle',
                    ).then((reviewed) => ({
                      accepted: reviewed.accepted,
                      kind: reviewed.correctionKinds['player'] ?? 'vehicle',
                      guidance:
                        reviewed.slotGuidance['player'] ||
                        reviewed.retryGuidance ||
                        'Correct the rejected player vehicle to match its concept and rear camera.',
                      ...(reviewed.bankCamerasValid
                        ? { banksUsable: reviewed.bankCamerasValid['player'] === true }
                        : {}),
                    })),
                  repaint: (guidance) => generatePlayerStrip(guidance).catch(racingAssetFailure),
                  repairBanks: async (current, guidance) => {
                    // Banking keeps the accepted neutral cell and its HR
                    // presentation reference; only the two banks are remade
                    // while key/story art can still render from the reference.
                    const playerIdentity = racingSpec.identity!;
                    const correctedPlayer = await correctRacingBankPoses({
                      strip: current.gameplay,
                      vehicleName: playerSlots[0]!.name,
                      artDirection: playerIdentity.artDirection,
                      colors: racingSpec.palette.join(', '),
                      retryGuidance: guidance,
                      discipline: racingPackDiscipline(racingSpec),
                      traversal: playerIdentity.traversal,
                      rolePrefix: 'racing-craft-player',
                      generate: (prompt, pose, posedReference) =>
                        callImage({
                          role: `racing-craft-player-bank-${pose}`,
                          label: `Player bank ${pose === 'bankLeft' ? 'left' : 'right'} correction`,
                          prompt,
                          reference: posedReference ?? current.presentationReference,
                          size: '1024x1024',
                        }),
                      checkActive: throwIfSuspended,
                      validationFailure,
                    }).catch(racingAssetFailure);
                    return {
                      gameplay: correctedPlayer,
                      presentationReference: current.presentationReference,
                    };
                  },
                  swapBankCells: (gameplay) => swapRacingBankCells(gameplay),
                  onRepair: (kind) => {
                    if (kind === 'banking')
                      emit('building-assets', 'Correcting the player banking poses…');
                    else if (kind === 'vehicle')
                      emit('building-assets', 'Repainting the player vehicle strip…');
                  },
                  chooseLeastBad: (candidates) =>
                    chooseRacingLeastBad(
                      playerSlots[0]!,
                      candidates,
                      'Muse compares the player vehicle takes',
                    ),
                });
            const leastBad: RacingLeastBadRecord | undefined = strip.leastBad && {
              racer: playerSlots[0]!.id,
              candidate: strip.leastBad.index,
              candidates: strip.leastBad.candidates,
              rearOnly: strip.leastBad.rearOnly,
              rationale: strip.leastBad.rationale,
              ...(strip.leastBad.refused ? { refused: true as const } : {}),
            };
            // Rear-only publishes the chosen neutral as one 64px cell with
            // engine steering lean; boards, locomotion and restores keep the
            // strip-shaped scaffold. The choice is saved before its approval
            // so a restored player still reports it in meta.
            const neutral = leastBad?.rearOnly
              ? await extractRacingNeutralCell(strip.gameplay)
              : null;
            await assetWorkspace.storePrivate(
              'racingCraftReference',
              strip.presentationReference,
              acceptedVersion,
              acceptedHash,
            );
            if (leastBad)
              assetArtifacts.write(racingLeastBadCacheKey(entry.role, acceptedHash), leastBad);
            await assetWorkspace.store(
              entry.role,
              neutral ?? strip.gameplay,
              acceptedVersion,
              acceptedHash,
            );
            return {
              gameplay: neutral ? await assembleRacingFoundationStrip(neutral) : strip.gameplay,
              presentationReference: strip.presentationReference,
              ...(leastBad ? { leastBad } : {}),
            };
          })()
        : Promise.resolve(null);
      // platformer2: keep the early key art only when the validated spec asks
      // for exactly the picture it is (same prompts, same reference).
      const earlyKeyArtCheck: Promise<{ early: EarlyKeyArt; kept: boolean } | null> | null =
        earlyKeyArtTask
          ? (earlyKeyArtTask as Promise<EarlyKeyArt>).then(
              (early) => {
                const kept =
                  early.prompt ===
                    buildKeyArtPrompt(
                      spec,
                      !!photo,
                      artHeroConcept,
                      undefined,
                      libraryKeyArtKind,
                      artStyle,
                      spelledOut,
                    ) &&
                  early.fallbackPrompt ===
                    buildKeyArtPolicyFallbackPrompt(
                      spec,
                      !!photo,
                      artHeroConcept,
                      undefined,
                      libraryKeyArtKind,
                      artStyle,
                      spelledOut,
                    ) &&
                  (early.reference && keyArtReference
                    ? early.reference.equals(keyArtReference)
                    : !early.reference && !keyArtReference);
                const changed = kept
                  ? []
                  : earlyKeyArtChanges(early.provisional, spec, early.heroConcept, artHeroConcept);
                feed(
                  'decision',
                  kept
                    ? 'The key art painted early is the game’s key art'
                    : `Validation changed what the key art shows (${changed.join(', ') || 'its reference'}); painting it again`,
                  'building-assets',
                  { keyArt: kept ? 'early-kept' : 'early-replaced', changed },
                );
                return { early, kept };
              },
              () => null,
            )
          : null;
      /** The cover of a painted game that made none itself, or of an older one. */
      const paintKeyArtOfCraft = async (): Promise<Buffer> => {
        const [craftAssets, racingCraft] = await settleAll([
          playerCraftTask,
          racingPlayerStripTask,
        ] as const);
        const craftBrief = craftAssets
          ? playerCraftIdentity
          : racingCraft && racingIdentity
            ? { visualConcept: racingIdentity.playerCraftConcept }
            : undefined;
        const reference = craftAssets
          ? await buildHShooterIdentityReference(photoReference, craftAssets.presentationReference)
          : racingCraft
            ? await buildRacingIdentityReference(photoReference, racingCraft.presentationReference)
            : keyArtReference;
        return paintKeyArt(reference, craftBrief);
      };
      const keyArtTask: Promise<Buffer> = visibleRacingPlayer
        ? racingCharacterArtTask.then((keyArt) => keyArt!)
        : earlyKeyArtCheck
          ? earlyKeyArtCheck.then(async (check) => {
              if (check?.kept) return check.early.image;
              // Let the early picture finish storing first, so the repaint is
              // the one left in the workspace.
              if (check) await check.early.image.catch(() => {});
              return paintKeyArt(keyArtReference);
            })
          : paintedWork
            ? // Painted from the game's own figures or ship, and the player's photo.
              paintedWork.cover().then((cover) => cover ?? paintKeyArtOfCraft())
            : paintKeyArtOfCraft();

      // One visual identity feeds gameplay foundations and both portrait expressions.
      // Racing establishes this before its gameplay work; other genres share keyArtTask.
      const characterArtReferenceTask: Promise<Buffer> = visibleRacingPlayer
        ? racingPlayerReferenceTask.then((reference) => reference!)
        : keyArtTask.then((keyArt) =>
            // Muse Image 2.0 paints words it is shown into its picture.
            buildCharacterArtReference(keyArt, photoReference, { labels: artStyle !== 'painted' }),
          );
      const characterReferenceKind: CharacterReferenceKind = photoReference
        ? 'character-art'
        : 'key-art';
      void characterArtReferenceTask.catch(() => {});

      let resolveAdventurePortraitReference!: (reference: Buffer) => void;
      let rejectAdventurePortraitReference!: (error: unknown) => void;
      const adventurePortraitReferenceTask = new Promise<Buffer>((resolve, reject) => {
        resolveAdventurePortraitReference = resolve;
        rejectAdventurePortraitReference = reject;
      });
      // adventure2's hero has no five poses to show beside the cover.
      const showsAdventurePlayer = spec.archetype === 'adventure' && !adventure2Work;
      const portraitReferenceLayout = showsAdventurePlayer
        ? ('adventure-hero-board' as const)
        : ('game-hero-board' as const);
      // Share one likeness/style board between expressions. This reuses key art
      // already required by the scenes; it introduces no new model call.
      const portraitReferenceTask = photo
        ? showsAdventurePlayer
          ? adventurePortraitReferenceTask
          : characterArtReferenceTask
        : Promise.resolve(null);
      const portraitVersion = styledPromptVersion(GENERATED_PORTRAIT_PROMPT_VERSION, artStyle);
      const defeatPortraitVersion = styledPromptVersion(
        GENERATED_DEFEAT_PORTRAIT_PROMPT_VERSION,
        artStyle,
      );
      const identityKey = JSON.stringify({
        portraitVersion,
        defeatPortraitVersion,
        features: feat,
        heroConcept: artHeroConcept,
      });
      /** A V2 game's, cut from what its player is painted from, and stored; null
       * when it has none of its own. */
      const ownPortrait = async (mood: 'calm' | 'sad'): Promise<Buffer | null> => {
        if (paintedWork) return paintedWork.portrait(mood);
        const portrait = (await heroPortraits?.(mood)) ?? null;
        if (portrait)
          await assetWorkspace.store(
            mood === 'calm' ? 'generatedPortrait' : 'generatedPortraitDefeat',
            portrait,
            OWN_PORTRAIT_VERSION,
            sha256(portrait),
          );
        return portrait;
      };
      const portraitTask: Promise<Buffer | null> = photo
        ? (async () => {
            const own = await ownPortrait('calm');
            if (own) return own;
            const reference = (await portraitReferenceTask)!;
            const portraitSha = imagePromptHash(
              `${portraitVersion}:${identityKey}:${portraitReferenceLayout}`,
              reference,
            );
            let portrait = assetWorkspace.load('generatedPortrait', portraitVersion, portraitSha);
            if (!portrait) {
              let lastError: unknown;
              for (let pass = 0; pass < 2 && !portrait; pass++) {
                try {
                  portrait = await generatePortrait(
                    reference,
                    feat,
                    imageEditFor('portrait', 'Player portrait'),
                    {
                      size: '1024x1024',
                      user: gameId,
                      heroConcept: artHeroConcept,
                      referenceLayout: portraitReferenceLayout,
                      style: artStyle,
                    },
                  );
                } catch (error) {
                  throwIfSuspended(error);
                  if (error instanceof PipelineError) throw error;
                  lastError = error;
                  validationFailure('portrait');
                  emit('building-assets', 'Repainting the player portrait…');
                }
              }
              if (!portrait) {
                throw new PipelineError(
                  'image-invalid',
                  `Player portrait failed validation: ${lastError instanceof Error ? lastError.message : String(lastError)}`,
                  'building-assets',
                );
              }
              await assetWorkspace.store(
                'generatedPortrait',
                portrait,
                portraitVersion,
                portraitSha,
              );
            }
            return portrait;
          })()
        : Promise.resolve(null);

      const portraitDefeatTask: Promise<Buffer | null> = photo
        ? (async () => {
            const own = await ownPortrait('sad');
            if (own) return own;
            const reference = (await portraitReferenceTask)!;
            const defeatContext = [
              `${spec.meta.title} is a ${spec.archetype} game.`,
              spec.story.defeat.join(' '),
            ].join(' ');
            const defeatPortraitSha = imagePromptHash(
              `${defeatPortraitVersion}:${identityKey}:${defeatContext}`,
              reference,
            );
            let portraitDefeat = assetWorkspace.load(
              'generatedPortraitDefeat',
              defeatPortraitVersion,
              defeatPortraitSha,
            );
            if (!portraitDefeat) {
              let lastError: unknown;
              for (let pass = 0; pass < 2 && !portraitDefeat; pass++) {
                try {
                  portraitDefeat = await generateDefeatPortrait(
                    reference,
                    feat,
                    defeatContext,
                    imageEditFor('portrait-defeat', 'Defeat portrait'),
                    {
                      size: '1024x1024',
                      user: gameId,
                      heroConcept: artHeroConcept,
                      referenceLayout: portraitReferenceLayout,
                      style: artStyle,
                    },
                  );
                } catch (error) {
                  throwIfSuspended(error);
                  if (error instanceof PipelineError) throw error;
                  lastError = error;
                  validationFailure('portrait-defeat');
                  emit('building-assets', 'Repainting the defeat portrait…');
                }
              }
              if (!portraitDefeat) {
                throw new PipelineError(
                  'image-invalid',
                  `Defeat portrait failed validation: ${lastError instanceof Error ? lastError.message : String(lastError)}`,
                  'building-assets',
                );
              }
              await assetWorkspace.store(
                'generatedPortraitDefeat',
                portraitDefeat,
                defeatPortraitVersion,
                defeatPortraitSha,
              );
            }
            return portraitDefeat;
          })()
        : Promise.resolve(null);

      let adventurePlayerArtStatus: GameMetaFile['adventurePlayerArt'];
      let resolveAdventureIdentity!: (image: Buffer | null) => void;
      let rejectAdventureIdentity!: (error: unknown) => void;
      const adventureIdentityTask = new Promise<Buffer | null>((resolve, reject) => {
        resolveAdventureIdentity = resolve;
        rejectAdventureIdentity = reject;
      });
      // Observe early failures until story/portrait branches attach below.
      void adventureIdentityTask.catch(() => {});
      const adventurePlayerTask: Promise<Buffer | null> =
        spec.archetype === 'adventure' && !adventure2Work
          ? keyArtTask.then(async (keyArt): Promise<Buffer | null> => {
              const colors = spec.palette
                .filter((hex) => {
                  const r = Number.parseInt(hex.slice(1, 3), 16);
                  const g = Number.parseInt(hex.slice(3, 5), 16);
                  const b = Number.parseInt(hex.slice(5, 7), 16);
                  return !(g > r * 1.15 && g > b * 1.15);
                })
                .join(', ');
              try {
                const identityReference = await buildAdventurePlayerIdentityReference(
                  keyArt,
                  photoReference,
                );
                const pipelineFingerprint = JSON.stringify({
                  promptVersions: {
                    pose: ADVENTURE_PLAYER_POSE_PROMPT_VERSION,
                    sheet: ADVENTURE_PLAYER_SHEET_PROMPT_VERSION,
                    setJudge: ADVENTURE_PLAYER_SET_JUDGE_PROMPT_VERSION,
                  },
                  heroConcept: canonicalHeroConcept,
                  colors,
                  combatKit: spec.combatKit,
                  hasPhoto: !!photoReference,
                });
                const pipelineSha = imagePromptHash(pipelineFingerprint, identityReference);
                const adventureArtifacts = new ArtifactCache(
                  join(this.files.checkpointsDir, jobId, 'adventure'),
                );
                const cached = Object.fromEntries(
                  GENERATED_ADVENTURE_PLAYER_POSES.map((pose) => [
                    pose,
                    assetWorkspace.load(
                      ADVENTURE_PLAYER_ASSET_ROLES[pose],
                      ADVENTURE_PLAYER_PIPELINE_PROMPT_VERSION,
                      pipelineSha,
                    ),
                  ]),
                ) as Record<GeneratedAdventurePlayerPose, Buffer | null>;
                const poseSetHash = (poses: Record<GeneratedAdventurePlayerPose, Buffer>) =>
                  imagePromptHash(
                    'adventure-reviewed-set-v1',
                    Buffer.concat(GENERATED_ADVENTURE_PLAYER_POSES.map((pose) => poses[pose])),
                  );
                const poseCandidateKey = (pose: GeneratedAdventurePlayerPose, png: Buffer) =>
                  `pose:${pipelineSha}:${pose}:${sha256(png)}`;
                const cachedScaleGuidance = new Map<GeneratedAdventurePlayerPose, string>();
                if (GENERATED_ADVENTURE_PLAYER_POSES.every((pose) => cached[pose])) {
                  const restored = cached as Record<GeneratedAdventurePlayerPose, Buffer>;
                  try {
                    // A set this pipeline already shipped (including a least-bad
                    // rescale) keeps every structural check but not the height window.
                    const reviewed =
                      adventureArtifacts.read<string>(`reviewed-set:${pipelineSha}`) ===
                      poseSetHash(restored);
                    await validateGeneratedAdventurePlayerPoseSet(
                      restored,
                      reviewed ? { maxHeightDelta: Infinity } : {},
                    );
                    if (reviewed) {
                      adventurePlayerArtStatus = { mode: 'generated', attempted: true };
                      emit('building-assets', 'Restored the reviewed Adventure player');
                      resolveAdventureIdentity(restored.downIdle);
                      return restored.downIdle;
                    }
                  } catch (error) {
                    throwIfSuspended(error);
                    const repairs =
                      error instanceof Error && error.message.includes('change character height')
                        ? await adventurePlayerScaleRetryPoses(
                            GENERATED_ADVENTURE_PLAYER_POSES.map((pose) => ({
                              id: pose,
                              pose,
                              processed: restored[pose],
                            })),
                          )
                        : [];
                    const discarded = repairs.length
                      ? repairs.map(({ pose }) => pose)
                      : GENERATED_ADVENTURE_PLAYER_POSES;
                    await assetWorkspace.discard(
                      discarded.map((pose) => ADVENTURE_PLAYER_ASSET_ROLES[pose]),
                    );
                    for (const pose of discarded) cached[pose] = null;
                    for (const { pose, guidance } of repairs)
                      cachedScaleGuidance.set(pose, guidance);
                    emit(
                      'building-assets',
                      `Discarded ${discarded.length} inconsistent Adventure pose checkpoints (${error instanceof Error ? error.message.slice(0, 140) : 'set validation failed'})`,
                    );
                  }
                }

                interface Candidate {
                  id: string;
                  reference: Buffer;
                  png: Buffer;
                }
                interface PoseCandidate extends Candidate {
                  pose: GeneratedAdventurePlayerPose;
                }
                const checkpointed = { ...cached };
                const checkpointPose = async (candidate: PoseCandidate): Promise<void> => {
                  if (checkpointed[candidate.pose]?.equals(candidate.png)) return;
                  await assetWorkspace.store(
                    ADVENTURE_PLAYER_ASSET_ROLES[candidate.pose],
                    candidate.png,
                    ADVENTURE_PLAYER_PIPELINE_PROMPT_VERSION,
                    pipelineSha,
                  );
                  adventureArtifacts.write(
                    poseCandidateKey(candidate.pose, candidate.png),
                    candidate,
                  );
                  checkpointed[candidate.pose] = candidate.png;
                };
                const resumedWithPoseCheckpoints = GENERATED_ADVENTURE_PLAYER_POSES.some(
                  (pose) => pose !== 'downIdle' && cached[pose] !== null,
                );
                const generateCandidateUncached = async (
                  id: string,
                  label: string,
                  prompt: string,
                  reference: Buffer,
                ): Promise<Candidate | null> => {
                  let raw: Buffer;
                  try {
                    raw = await callImage({
                      role: `adventure-player-${id}`,
                      label,
                      prompt,
                      reference,
                      size: '1024x1024',
                    });
                  } catch (error) {
                    throwIfSuspended(error);
                    if (!isOptionalGeneratedArtProviderFailure(error)) throw error;
                    validationFailure(`adventure-player-${id}`);
                    emit('building-assets', `${label} was rejected; continuing…`);
                    return null;
                  }
                  try {
                    let normalizedReference = raw;
                    let png: Buffer;
                    try {
                      png = await processGeneratedAdventurePlayerPose(raw);
                    } catch (initialError) {
                      throwIfSuspended(initialError);
                      const recovery = await recoverGeneratedPlatformerGreenPanel(raw);
                      if (!recovery.recovered) throw initialError;
                      normalizedReference = recovery.image;
                      png = await processGeneratedAdventurePlayerPose(normalizedReference);
                    }
                    return { id, reference: normalizedReference, png };
                  } catch (error) {
                    throwIfSuspended(error);
                    validationFailure(`adventure-player-${id}`);
                    const reason =
                      error instanceof Error
                        ? error.message.replace(/\s+/g, ' ').slice(0, 160)
                        : '';
                    emit(
                      'building-assets',
                      `${label} failed local sprite validation${reason ? ` (${reason})` : ''}`,
                    );
                    return null;
                  }
                };

                const generateCandidate = (...args: Parameters<typeof generateCandidateUncached>) =>
                  adventureArtifacts.getOrCompute(
                    imagePromptHash(
                      JSON.stringify(['candidate', job.attempt, pipelineSha, args[0], args[2]]),
                      args[3],
                    ),
                    () => generateCandidateUncached(...args),
                  );
                let downIdle: Candidate | null = cached.downIdle
                  ? (adventureArtifacts.read<Candidate>(
                      poseCandidateKey('downIdle', cached.downIdle),
                    ) ?? {
                      id: 'checkpoint-downIdle',
                      reference: cached.downIdle,
                      png: cached.downIdle,
                    })
                  : null;
                let identityApproved =
                  !!downIdle &&
                  adventureArtifacts.read<string>(`approved-identity:${pipelineSha}`) ===
                    sha256(downIdle.png);
                let retryGuidance = '';
                if (downIdle) {
                  emit('building-assets', 'Restored the Adventure player identity checkpoint');
                }
                for (let round = 1; round <= 2 && !downIdle; round++) {
                  emit(
                    'building-assets',
                    round === 1
                      ? 'Painting three Adventure player identity foundations…'
                      : 'Repainting the Adventure player identity with Muse guidance…',
                  );
                  const offset = (round - 1) * 3;
                  const candidates = (
                    await settleAll(
                      [1, 2, 3].map((index) => {
                        const id = `I${offset + index}`;
                        return generateCandidate(
                          id,
                          `Adventure player identity candidate ${id}`,
                          buildAdventurePlayerIdentityPrompt(id, {
                            hasPhoto: !!photoReference,
                            heroConcept: canonicalHeroConcept,
                            colors,
                            combatKit: spec.combatKit,
                            ...(retryGuidance ? { retryGuidance } : {}),
                          }),
                          identityReference,
                        );
                      }),
                    )
                  ).filter((candidate): candidate is Candidate => candidate !== null);
                  if (candidates.length === 0) {
                    retryGuidance =
                      'Return exactly one centered, uncropped adult in a down-facing top-down three-quarter idle on flat green';
                    continue;
                  }
                  const descriptors: PlatformerIdleCandidateDescriptor[] = candidates.map(
                    ({ id }) => ({ id }),
                  );
                  const board = await buildPlatformerIdleJudgeBoard({
                    source: photoReference ?? keyArt,
                    candidates: candidates.map(({ id, reference: raw, png: processed }) => ({
                      id,
                      raw,
                      processed,
                    })),
                  });
                  const mockDecision = {
                    sourceReview: { eyewear: 'uncertain', summary: 'Mock source identity.' },
                    candidateReviews: descriptors.map(({ id }) => ({
                      id,
                      eyewear: 'absent',
                      eyewearMatch: true,
                      scores: {
                        identity: 5,
                        faceAndHair: 5,
                        accessories: 5,
                        costume: 5,
                        proportions: 5,
                        pose: 5,
                        technical: 5,
                      },
                      fatalIssues: [],
                      summary: 'Mock identity-safe Adventure foundation.',
                    })),
                    selection: {
                      accepted: true,
                      candidateId: descriptors[0]!.id,
                      confidence: 1,
                      rationale: 'Mock selection.',
                      retryGuidance: '',
                    },
                  };
                  const rawDecision = mockImages
                    ? mockDecision
                    : await callLlm(
                        'review',
                        {
                          ...buildAdventurePlayerIdentityJudgePrompt(
                            descriptors,
                            canonicalHeroConcept,
                            spec.combatKit,
                            photoReference ? 'photo' : 'key-art',
                          ),
                          jsonSchema: buildPlatformerIdleJudgeSchema(descriptors),
                          maxTokens: 2600,
                          timeoutMs: 120_000,
                        },
                        {
                          stage: 'building-assets',
                          label: 'Muse selected the Adventure player identity',
                          image: board,
                          reasoningEffort: 'low',
                        },
                      );
                  const decision = normalizePlatformerIdleJudgeDecision(rawDecision, descriptors);
                  const selectedId = decision.selection.accepted
                    ? decision.selection.candidateId
                    : bestPlatformerIdleCandidateId(decision);
                  downIdle = candidates.find(({ id }) => id === selectedId) ?? null;
                  identityApproved = decision.selection.accepted && !!downIdle;
                  retryGuidance = decision.selection.retryGuidance;
                }
                if (!downIdle) {
                  throw new Error('no identity-safe Adventure player foundation was available');
                }

                const downIdlePose: PoseCandidate = { ...downIdle, pose: 'downIdle' };
                await checkpointPose(downIdlePose);
                if (identityApproved) {
                  adventureArtifacts.write(
                    `approved-identity:${pipelineSha}`,
                    sha256(downIdle.png),
                  );
                  emit('building-assets', 'Adventure player identity ready');
                  resolveAdventureIdentity(downIdle.png);
                }
                const downReference = await prepareGeneratedAdventurePlayerReference(
                  downIdle.reference,
                );
                const sheetSeed = await buildAdventurePlayerSheetSeed(downIdle.png);
                const generateSheetUncached = async (
                  group: AdventurePlayerSheetGroup,
                ): Promise<PoseCandidate[]> => {
                  let raw: Buffer;
                  try {
                    raw = await callImage({
                      role: `adventure-player-sheet-${group.id}`,
                      label: `Adventure player ${group.id} sheet`,
                      prompt: buildAdventurePlayerSheetPrompt(group, {
                        heroConcept: canonicalHeroConcept,
                        colors,
                        combatKit: spec.combatKit,
                      }),
                      reference: sheetSeed,
                      size: '1024x1024',
                    });
                  } catch (error) {
                    throwIfSuspended(error);
                    if (!isOptionalGeneratedArtProviderFailure(error)) throw error;
                    validationFailure(`adventure-player-sheet-${group.id}`);
                    emit(
                      'building-assets',
                      `Adventure player ${group.id} sheet was unavailable; recovering its poses individually…`,
                    );
                    return [];
                  }
                  let cells;
                  try {
                    cells = await splitGeneratedAdventurePlayerSheet(raw, group);
                  } catch (_error) {
                    throwIfSuspended(_error);
                    validationFailure(`adventure-player-sheet-${group.id}`);
                    emit(
                      'building-assets',
                      `Adventure player ${group.id} sheet could not be segmented`,
                    );
                    return [];
                  }
                  const candidates: PoseCandidate[] = [];
                  for (const cell of cells) {
                    if (cell.pose === 'downIdle' || cached[cell.pose]) continue;
                    if (!cell.processed) {
                      validationFailure(`adventure-player-${cell.pose}-sheet-${group.id}`);
                      emit(
                        'building-assets',
                        `Adventure player ${cell.pose} from the ${group.id} sheet failed local validation${cell.error ? ` (${cell.error.replace(/\s+/g, ' ').slice(0, 160)})` : ''}`,
                      );
                      continue;
                    }
                    const candidate: PoseCandidate = {
                      id: cell.id,
                      pose: cell.pose,
                      reference: cell.raw,
                      png: cell.processed,
                    };
                    await checkpointPose(candidate);
                    candidates.push(candidate);
                  }
                  return candidates;
                };

                const sheetAttemptKey = (group: AdventurePlayerSheetGroup) =>
                  `sheet-attempt:${pipelineSha}:${group.id}`;
                const generateSheet = (group: AdventurePlayerSheetGroup) => {
                  adventureArtifacts.write(sheetAttemptKey(group), job.attempt);
                  return adventureArtifacts.getOrCompute(
                    imagePromptHash(
                      JSON.stringify(['sheet-v1', job.attempt, pipelineSha, group.id]),
                      sheetSeed,
                    ),
                    () => generateSheetUncached(group),
                  );
                };
                const restoredPoseCandidates = GENERATED_ADVENTURE_PLAYER_POSES.flatMap(
                  (pose): PoseCandidate[] => {
                    const png = cached[pose];
                    return png
                      ? [
                          adventureArtifacts.read<PoseCandidate>(poseCandidateKey(pose, png)) ?? {
                            id: `checkpoint-${pose}`,
                            pose,
                            reference: png,
                            png,
                          },
                        ]
                      : [];
                  },
                ).filter((candidate) => candidate.pose !== 'downIdle');
                emit(
                  'building-assets',
                  resumedWithPoseCheckpoints
                    ? `Restored ${restoredPoseCandidates.length + 1} healthy Adventure player pose checkpoints`
                    : 'Painting Adventure movement and combat pose sheets…',
                );
                const poseCandidates: PoseCandidate[] = [
                  downIdlePose,
                  ...restoredPoseCandidates,
                  ...(
                    await settleAll(
                      ADVENTURE_PLAYER_SHEET_GROUPS.filter(
                        (group) =>
                          // Resume an in-flight sheet within this attempt. An
                          // explicit retry repairs only the missing saved poses.
                          (!resumedWithPoseCheckpoints ||
                            adventureArtifacts.read<number>(sheetAttemptKey(group)) ===
                              job.attempt) &&
                          group.poses.some(
                            (pose) =>
                              pose !== 'downIdle' &&
                              !cached[pose] &&
                              !cachedScaleGuidance.has(pose),
                          ),
                      ).map((group) => generateSheet(group)),
                    )
                  )
                    .flat()
                    .filter((candidate) => !cached[candidate.pose]),
                ];

                const generateIsolatedPose = async (
                  pose: Exclude<GeneratedAdventurePlayerPose, 'downIdle'>,
                  suffix: string,
                  guidance: string,
                  reference: Buffer,
                ): Promise<PoseCandidate | null> => {
                  const correction = guidance
                    ? ` RETRY CORRECTION FROM THE ART DIRECTOR: ${guidance}. Preserve every other identity, accessory, wardrobe, scale, camera, and ground-line detail.`
                    : '';
                  const candidate = await generateCandidate(
                    `${pose}-${suffix}`,
                    `Adventure player ${pose} ${suffix}`,
                    `${buildAdventurePlayerPosePrompt(pose, {
                      heroConcept: canonicalHeroConcept,
                      colors,
                      combatKit: spec.combatKit,
                    })}${correction}`,
                    reference,
                  );
                  if (!candidate) return null;
                  const poseCandidate: PoseCandidate = { ...candidate, pose };
                  await checkpointPose(poseCandidate);
                  return poseCandidate;
                };

                const missingAfterSheets = GENERATED_ADVENTURE_PLAYER_POSES.filter(
                  (pose): pose is Exclude<GeneratedAdventurePlayerPose, 'downIdle'> =>
                    pose !== 'downIdle' &&
                    !poseCandidates.some((candidate) => candidate.pose === pose),
                );
                if (missingAfterSheets.length > 0) {
                  emit(
                    'building-assets',
                    `Recovering ${missingAfterSheets.length} Adventure poses missing from both sheets…`,
                  );
                  const recoveries = await settleAll(
                    missingAfterSheets.map(async (pose) => {
                      for (let attempt = 1; attempt <= 2; attempt++) {
                        const candidate = await generateIsolatedPose(
                          pose,
                          `sheet-recovery-${attempt}`,
                          cachedScaleGuidance.get(pose) ??
                            'Both grouped-sheet cells failed extraction. Return one complete uncropped silhouette on perfectly flat #00ff00 and make the requested direction and motion unmistakable',
                          downReference,
                        );
                        if (candidate) return candidate;
                      }
                      return null;
                    }),
                  );
                  for (const candidate of recoveries) {
                    if (candidate) poseCandidates.push(candidate);
                  }
                }
                const stillMissing = GENERATED_ADVENTURE_PLAYER_POSES.filter(
                  (pose) => !poseCandidates.some((candidate) => candidate.pose === pose),
                );
                if (stillMissing.length > 0) {
                  throw new Error(
                    `no locally valid Adventure candidate was available for ${stillMissing.join(', ')}`,
                  );
                }

                // A finished repair can replace a pose checkpoint while its
                // sibling is still pending. Keep the original review pool so
                // resume reuses that review and its exact repair requests.
                const reviewPoolKey = `review-pool-v1:${job.attempt}:${pipelineSha}`;
                const savedReviewPool = adventureArtifacts.read<PoseCandidate[]>(reviewPoolKey);
                if (savedReviewPool) {
                  poseCandidates.splice(0, poseCandidates.length, ...savedReviewPool);
                } else {
                  adventureArtifacts.write(reviewPoolKey, poseCandidates);
                }

                const reviewPoseSet = async (
                  pool: readonly PoseCandidate[],
                ): Promise<AdventurePlayerSetJudgeDecision> => {
                  const descriptors: AdventurePlayerCandidateDescriptor[] = pool.map(
                    ({ id, pose }) => ({ id, pose }),
                  );
                  const board = await buildAdventurePlayerSetJudgeBoard({
                    anchor: downIdle.png,
                    candidates: pool.map(({ id, pose, png: processed }) => ({
                      id,
                      pose,
                      processed,
                    })),
                  });
                  const firstByPose = Object.fromEntries(
                    GENERATED_ADVENTURE_PLAYER_POSES.map((pose) => [
                      pose,
                      descriptors.find((candidate) => candidate.pose === pose)!,
                    ]),
                  ) as Record<GeneratedAdventurePlayerPose, AdventurePlayerCandidateDescriptor>;
                  const mockDecision = {
                    candidateReviews: descriptors.map(({ id, pose }) => ({
                      id,
                      pose,
                      scores: {
                        identity: 5,
                        accessories: 5,
                        costume: 5,
                        orientation: 5,
                        motion: 5,
                        equipment: 5,
                        technical: 5,
                      },
                      fatalIssues: [],
                      summary: 'Mock identity-consistent Adventure pose.',
                    })),
                    selections: GENERATED_ADVENTURE_PLAYER_POSES.map((pose) => ({
                      pose,
                      candidateId: firstByPose[pose].id,
                      rationale: 'Mock selection.',
                    })),
                    setReview: {
                      accepted: true,
                      identityConsistency: 5,
                      accessoryConsistency: 5,
                      costumeConsistency: 5,
                      directionReadability: 5,
                      motionReadability: 5,
                      equipmentConsistency: 5,
                      scaleConsistency: 5,
                      fatalIssues: [],
                      summary: 'Mock complete movement and combat set.',
                    },
                    retryPoses: [],
                  };
                  const rawDecision = mockImages
                    ? mockDecision
                    : await callLlm(
                        'review',
                        {
                          ...buildAdventurePlayerSetJudgePrompt(
                            descriptors,
                            canonicalHeroConcept,
                            spec.combatKit,
                          ),
                          jsonSchema: buildAdventurePlayerSetJudgeSchema(descriptors),
                          maxTokens: 7000,
                          timeoutMs: 120_000,
                        },
                        {
                          stage: 'building-assets',
                          label: 'Muse reviewed the complete Adventure player set',
                          image: board,
                          reasoningEffort: 'low',
                        },
                      );
                  return normalizeAdventurePlayerSetJudgeDecision(rawDecision, descriptors);
                };

                let setDecision = await reviewPoseSet(poseCandidates);
                if (!setDecision.setReview.accepted) {
                  const retryPoses = adventurePlayerPosesNeedingRetry(setDecision, 3);
                  if (retryPoses.length > 0) {
                    emit(
                      'building-assets',
                      `Repainting ${retryPoses.length} weak Adventure poses with Muse guidance…`,
                    );
                    const selectedIds = bestAdventurePlayerCandidateIds(setDecision);
                    const alternatives = (
                      await settleAll(
                        retryPoses.flatMap(({ pose, guidance }) => {
                          if (pose === 'downIdle') return [];
                          const directionAnchorPose =
                            pose === 'upWalk' || pose === 'upMelee' || pose === 'upSecondary'
                              ? 'upIdle'
                              : pose === 'sideWalk' ||
                                  pose === 'sideMelee' ||
                                  pose === 'sideSecondary'
                                ? 'sideIdle'
                                : 'downIdle';
                          const directionAnchor = poseCandidates.find(
                            (candidate) =>
                              candidate.pose === directionAnchorPose &&
                              candidate.id === selectedIds[directionAnchorPose],
                          );
                          const referenceTask = directionAnchor
                            ? prepareGeneratedAdventurePlayerReference(directionAnchor.reference)
                            : Promise.resolve(downReference);
                          return ['R1', 'R2'].map(async (suffix) =>
                            generateIsolatedPose(pose, suffix, guidance, await referenceTask),
                          );
                        }),
                      )
                    ).filter((candidate): candidate is PoseCandidate => candidate !== null);
                    poseCandidates.push(...alternatives);
                    setDecision = await reviewPoseSet(poseCandidates);
                  }
                }
                if (!setDecision.setReview.accepted) {
                  emit(
                    'building-assets',
                    'Muse selected the best locally valid Adventure pose combination below the ideal quality bar',
                  );
                }
                let selectedIds = await bestScaleConsistentAdventurePlayerCandidateIds(
                  setDecision,
                  poseCandidates.map(({ id, pose, png }) => ({ id, pose, processed: png })),
                );
                if (!selectedIds) {
                  const repairs = await adventurePlayerScaleRetryPoses(
                    poseCandidates.map(({ id, pose, png }) => ({ id, pose, processed: png })),
                  );
                  if (repairs.length) {
                    emit(
                      'building-assets',
                      `Repainting ${repairs.length} Adventure poses to match the hero's scale…`,
                    );
                    const alternatives = await settleAll(
                      repairs.map(async ({ pose, guidance }) => {
                        const anchorPose = pose.startsWith('side')
                          ? 'sideIdle'
                          : pose.startsWith('up')
                            ? 'upIdle'
                            : 'downIdle';
                        const anchor = poseCandidates.find(
                          (candidate) => candidate.pose === anchorPose,
                        );
                        const reference = anchor
                          ? await prepareGeneratedAdventurePlayerReference(anchor.reference)
                          : downReference;
                        return generateIsolatedPose(pose, 'scale-recovery', guidance, reference);
                      }),
                    );
                    poseCandidates.push(
                      ...alternatives.filter(
                        (candidate): candidate is PoseCandidate => candidate !== null,
                      ),
                    );
                    setDecision = await reviewPoseSet(poseCandidates);
                    selectedIds = await bestScaleConsistentAdventurePlayerCandidateIds(
                      setDecision,
                      poseCandidates.map(({ id, pose, png }) => ({ id, pose, processed: png })),
                    );
                  }
                }
                // Spent scale repairs: ship Muse's best-ranked pose per direction,
                // each rescaled to the frozen idle's height, rather than fail the
                // game over a few pixels of scale.
                const leastBadScale = !selectedIds;
                if (leastBadScale) {
                  const ranked = bestAdventurePlayerCandidateIds(setDecision);
                  // The frozen idle stays the identity truth story art rendered from.
                  const frozenIdle = poseCandidates.find(
                    (c) => c.pose === 'downIdle' && c.png.equals(downIdle.png),
                  );
                  selectedIds = Object.fromEntries(
                    GENERATED_ADVENTURE_PLAYER_POSES.map((pose) => [
                      pose,
                      pose === 'downIdle' && frozenIdle
                        ? frozenIdle.id
                        : poseCandidates.some((c) => c.pose === pose && c.id === ranked[pose])
                          ? ranked[pose]!
                          : (poseCandidates.find((c) => c.pose === pose)?.id ?? ''),
                    ]),
                  ) as Record<GeneratedAdventurePlayerPose, string>;
                  emit(
                    'building-assets',
                    "Muse kept the closest Adventure poses at the hero's scale",
                  );
                }
                const chosenIds = selectedIds!;
                const idleHeight = leastBadScale
                  ? await adventurePoseOpaqueHeight(
                      poseCandidates.find(
                        (c) => c.pose === 'downIdle' && c.id === chosenIds.downIdle,
                      )?.png ?? downIdle.png,
                    )
                  : 0;
                const chosen = Object.fromEntries(
                  await settleAll(
                    GENERATED_ADVENTURE_PLAYER_POSES.map(async (pose) => {
                      const selected = poseCandidates.find(
                        (candidate) => candidate.pose === pose && candidate.id === chosenIds[pose],
                      );
                      if (!selected) throw new Error(`Muse did not select Adventure ${pose}`);
                      // The idle is identity truth and never rescales.
                      return [
                        pose,
                        leastBadScale && pose !== 'downIdle'
                          ? {
                              ...selected,
                              png: await rescaleAdventurePoseToHeight(selected.png, idleHeight),
                            }
                          : selected,
                      ] as const;
                    }),
                  ),
                ) as Record<GeneratedAdventurePlayerPose, PoseCandidate>;
                const generated = Object.fromEntries(
                  GENERATED_ADVENTURE_PLAYER_POSES.map((pose) => [pose, chosen[pose].png]),
                ) as Record<GeneratedAdventurePlayerPose, Buffer>;
                await validateGeneratedAdventurePlayerPoseSet(
                  generated,
                  leastBadScale ? { maxHeightDelta: Infinity } : {},
                );
                if (identityApproved && !generated.downIdle.equals(downIdle.png))
                  throw new Error('Adventure foundation changed after story identity was frozen');
                await settleAll(
                  GENERATED_ADVENTURE_PLAYER_POSES.map((pose) => checkpointPose(chosen[pose])),
                );
                adventureArtifacts.write(`reviewed-set:${pipelineSha}`, poseSetHash(generated));
                adventurePlayerArtStatus = { mode: 'generated', attempted: true };
                emit('building-assets', 'Finished the generated Adventure player');
                return generated.downIdle;
              } catch (error) {
                throwIfSuspended(error);
                if (abort.signal.aborted) throw error;
                const reason =
                  error instanceof Error
                    ? error.message.slice(0, 240)
                    : 'Generated Adventure player set failed validation';
                emit(
                  'building-assets',
                  `Adventure player generation failed without a mechanically valid complete set (${reason.slice(0, 120)})`,
                );
                if (error instanceof PipelineError || error instanceof GeneratedAssetStorageError) {
                  throw error;
                }
                throw new PipelineError('image-invalid', reason, 'building-assets');
              }
            })
          : Promise.resolve(null);

      void adventurePlayerTask.then(resolveAdventureIdentity, rejectAdventureIdentity);
      if (showsAdventurePlayer && photo) {
        void settleAll([keyArtTask, adventureIdentityTask])
          .then(async ([keyArt, adventurePlayer]) => {
            if (!adventurePlayer) {
              throw new Error('Adventure portrait requires the selected gameplay hero');
            }
            return buildAdventurePortraitIdentityReference(
              photoReference ?? photo,
              keyArt,
              adventurePlayer,
            );
          })
          .then(resolveAdventurePortraitReference, rejectAdventurePortraitReference);
      }

      const paintStory = (role: StoryArtRole, assetRole: GeneratedGameAssetRole): Promise<Buffer> =>
        settleAll([keyArtTask, playerCraftTask, racingPlayerStripTask, adventureIdentityTask]).then(
          async ([keyArt, craftAssets, racingCraft, adventurePlayer]) => {
            const craftBrief = craftAssets
              ? playerCraftIdentity
              : racingCraft && racingIdentity
                ? { visualConcept: racingIdentity.playerCraftConcept }
                : undefined;
            const adventureReference = adventurePlayer
              ? await buildAdventureStoryIdentityReference(keyArt, adventurePlayer)
              : null;
            const storyReference = adventureReference
              ? adventureReference
              : craftAssets
                ? await buildHShooterIdentityReference(keyArt, craftAssets.presentationReference)
                : racingCraft
                  ? await buildRacingIdentityReference(keyArt, racingCraft.presentationReference)
                  : keyArt;
            const reference = storyReference;
            return cachedGeneratedAsset({
              role: assetRole,
              promptVersion: styledPromptVersion(STORY_ART_PROMPT_VERSION, artStyle),
              prompt: buildStoryArtPrompt(
                spec,
                role,
                artHeroConcept,
                craftBrief,
                !!adventureReference,
                artStyle,
                spelledOut,
              ),
              policyFallbackPrompt: buildStoryArtPolicyFallbackPrompt(
                spec,
                role,
                artHeroConcept,
                craftBrief,
                !!adventureReference,
                artStyle,
              ),
              label: `${role} scene`,
              reference,
              size: STORY_ART_ASPECT_HINT,
              normalize: (image) => normalizeStoryArt(image, artStyle),
            });
          },
        );
      /** A painted V2 game: the scene painted from its own ship and flagship, or
       * its own fighters, racers or hero; one that could not be is painted as in every other game. */
      const flownStoryTask = async (
        { card }: PaintedWork,
        role: StoryArtRole,
        assetRole: GeneratedGameAssetRole,
      ): Promise<Buffer> => {
        return (
          (await card(
            role,
            assetRole,
            role === 'boss' || fighter2Work || racing2Work || adventure2Work
              ? null
              : await keyArtTask,
          )) ?? paintStory(role, assetRole)
        );
      };
      /** A painted platformer: the four cards of one painting, cut apart. Null
       * when they could not be had that way: each is then painted alone. */
      const storySheetTask: Promise<Record<StoryArtRole, Buffer> | null> = sharesSheets
        ? keyArtTask.then(async (keyArt) => {
            const prompt = buildStorySheetPrompt(spec, artHeroConcept, spelledOut);
            const promptSha = imagePromptHash(prompt, keyArt);
            const kept = STORY_CARDS.map((role) =>
              assetWorkspace.load(STORY_ASSET_ROLES[role], STORY_SHEET_PROMPT_VERSION, promptSha),
            );
            if (kept.every((card) => card !== null))
              return Object.fromEntries(STORY_CARDS.map((role, n) => [role, kept[n]!])) as Record<
                StoryArtRole,
                Buffer
              >;
            try {
              const cut = await cutStorySheet(
                await candidateImage({
                  role: 'story-sheet',
                  label: 'Story scenes',
                  prompt,
                  reference: keyArt,
                  size: `${STORY_SHEET.width}x${STORY_SHEET.height}`,
                }),
              );
              const cards = await settleAll(
                STORY_CARDS.map(async (role) => {
                  const card = await normalizeStoryArt(cut[role], artStyle);
                  await assetWorkspace.store(
                    STORY_ASSET_ROLES[role],
                    card,
                    STORY_SHEET_PROMPT_VERSION,
                    promptSha,
                  );
                  return [role, card] as const;
                }),
              );
              return Object.fromEntries(cards) as Record<StoryArtRole, Buffer>;
            } catch (error) {
              throwIfSheetIsFatal(error);
              validationFailure('story-sheet');
              emit('building-assets', 'Painting the story scenes one by one…');
              return null;
            }
          })
        : Promise.resolve(null);
      const storyAssetTask = (role: StoryArtRole, assetRole: GeneratedGameAssetRole) =>
        paintedWork
          ? flownStoryTask(paintedWork, role, assetRole)
          : storySheetTask.then((cards) => cards?.[role] ?? paintStory(role, assetRole));
      const storyAssets = {
        intro: storyAssetTask('intro', STORY_ASSET_ROLES.intro),
        boss: storyAssetTask('boss', STORY_ASSET_ROLES.boss),
        victory: storyAssetTask('victory', STORY_ASSET_ROLES.victory),
        defeat: storyAssetTask('defeat', STORY_ASSET_ROLES.defeat),
      } satisfies Record<StoryArtRole, Promise<Buffer>>;
      const storyTask = settleAll(Object.values(storyAssets)).then(() => undefined);

      // Racing world + roster pack. Required for identity-bearing cups: every
      // one of the ten roles must validate, and the five-strip roster must
      // pass one semantic review (with a single bounded correction) before
      // the job can go ready. Nothing degrades to generic art silently.
      let racingArtStatus: GameMetaFile['racingArt'];
      const racingPackTask: Promise<void> = racingIdentity
        ? settleAll([keyArtTask, racingPlayerStripTask]).then(async ([keyArt, playerStrip]) => {
            if (!playerStrip) {
              throw new PipelineError(
                'image-invalid',
                'Player vehicle strip did not complete',
                'building-assets',
              );
            }
            if (!racingSpec) throw new Error('racing pack needs an identity-bearing racing spec');
            const plan = buildRacingPackPlan(racingSpec, !!racingPlayerPhoto);
            const slots = racingRosterSlots(racingSpec);
            const bankFallbackStore = new RacingBankFallbackStore(
              join(this.files.checkpointsDir, jobId, 'racing-bank-fallbacks'),
            );
            const bankFallbacks = new Map<string, RacingBankFallback>();
            const leastBadRecords: RacingLeastBadRecord[] = playerStrip.leastBad
              ? [playerStrip.leastBad]
              : [];
            const bankKey = (entry: RacingPackEntry) => racingBankFallbackKey(entry, imageModel);
            const generateStrip = async (entry: RacingPackEntry): Promise<Buffer> => {
              if (!useFoundation) {
                const fallback = await bankFallbackStore.load(bankKey(entry));
                if (fallback) {
                  bankFallbacks.set(entry.role, fallback);
                  if (fallback.neutral) return assembleRacingFoundationStrip(fallback.neutral);
                }
              }
              const approved = assetWorkspace.load(
                entry.role,
                `${entry.promptVersion}-approved-v1`,
                imagePromptHash(entry.prompt),
              );
              const baseIndex = plan.rivalStrips.indexOf(entry) + 1;
              const savedBase = assetWorkspace.loadPrivate(
                RACING_BASE_ROLES[baseIndex]!,
                `${entry.promptVersion}-approved-v1`,
                imagePromptHash(entry.prompt),
              );
              if (approved || savedBase) return (approved ?? savedBase)!;
              if (bankFallbacks.has(entry.role)) {
                const base =
                  assetWorkspace.load(
                    entry.role,
                    entry.promptVersion,
                    imagePromptHash(entry.prompt),
                  ) ??
                  assetWorkspace.load(
                    entry.role,
                    entry.promptVersion,
                    imagePromptHash(
                      `${entry.prompt} RETRY CORRECTION: obey every composition, format, and no-text constraint exactly.`,
                    ),
                  );
                if (!base) {
                  throw new PipelineError(
                    'image-invalid',
                    `${entry.label}: saved neutral source is unavailable after a banking refusal`,
                    'building-assets',
                  );
                }
                return base;
              }
              return cachedGeneratedAsset({
                role: entry.role,
                promptVersion: entry.promptVersion,
                prompt: entry.prompt,
                label: entry.label,
                ...(entry.size ? { size: entry.size } : {}),
                normalize: useFoundation
                  ? async (raw) =>
                      assembleRacingFoundationStrip(
                        (await processGeneratedRacingFoundation(raw)).png,
                      )
                  : (raw) => processGeneratedRacingCraftStrip(raw).then((strip) => strip.png),
              });
            };
            const generateEntry = (
              entry: RacingPackEntry,
              normalize: (raw: Buffer) => Promise<Buffer>,
              reference?: Buffer,
            ): Promise<Buffer> =>
              cachedGeneratedAsset({
                role: entry.role,
                promptVersion: entry.promptVersion,
                prompt: entry.prompt,
                label: entry.label,
                ...(entry.size ? { size: entry.size } : {}),
                ...(reference ? { reference } : {}),
                normalize,
              });
            emit('building-assets', 'Painting rival strips, panoramas, and the world pack…');
            const plannedRoles = [
              plan.playerStrip.role,
              ...plan.rivalStrips.map((entry) => entry.role),
              ...plan.panoramas.map((entry) => entry.role),
              plan.scenery.role,
              plan.materials.role,
            ];
            if (!RACING_PACK_REQUIRED_ROLES.every((role) => plannedRoles.includes(role))) {
              throw new Error('racing pack plan does not cover the ten-file contract');
            }
            // Drain every started image call before reporting failure, so
            // retries cannot overlap old writes or omit their usage receipts.
            const drain = async <T>(tasks: Promise<T>[]): Promise<T[]> => {
              const outcomes = await Promise.allSettled(tasks);
              const failed = outcomes.find((result) => result.status === 'rejected');
              if (failed?.status === 'rejected') throw failed.reason;
              return outcomes.map((result) => (result as PromiseFulfilledResult<T>).value);
            };
            const worldTask = drain<Buffer[]>([
              drain(
                plan.panoramas.map((entry) =>
                  generateEntry(
                    entry,
                    (raw) => processGeneratedRacingPanorama(raw, racingPackDiscipline(racingSpec)),
                    entry.reference === 'keyArt' ? keyArt : undefined,
                  ),
                ),
              ),
              generateRacingSceneryPack({
                spec: racingSpec,
                workspace: assetWorkspace,
                reference: keyArt,
                generate: (prompt, slot) =>
                  callImage({
                    role: `racing-scenery-object-${slot + 1}`,
                    label: `Roadside object ${slot + 1} of 6`,
                    prompt,
                    reference: keyArt,
                    size: '1024x1024',
                  }),
                checkActive: throwIfSuspended,
                validationFailure,
              })
                .catch(racingAssetFailure)
                .then((image) => [image]),
              (racingPackDiscipline(racingSpec) === 'jetski'
                ? generateRacingJetskiMaterialsPack({
                    spec: racingSpec,
                    workspace: assetWorkspace,
                    generate: (prompt, slot) =>
                      callImage({
                        role: `racing-material-tile-${slot + 1}`,
                        label: `Water material ${slot + 1} of 4`,
                        prompt,
                        size: '1024x1024',
                      }),
                    checkActive: throwIfSuspended,
                    validationFailure,
                  }).catch(racingAssetFailure)
                : generateEntry(plan.materials, (raw) => processGeneratedRacingMaterials(raw))
              ).then((image) => [image]),
            ]);
            // Review and repair the roster as soon as its strips are ready.
            // Scenery is independent, but both branches must drain before checkpointing.
            const rosterTask = (async () => {
              const rivalBuffers = await drain(
                plan.rivalStrips.map((entry) => generateStrip(entry)),
              );
              // Rival-only review: the player strip was already reviewed
              // before its reference froze into key/story art, so it rides
              // the board as a reference-only row and can never receive a
              // new random verdict. Only rival targets can reject here.
              const buffers = [playerStrip.gameplay, ...rivalBuffers!];
              const approvedIds = new Set(['player']);
              for (const [index, entry] of plan.rivalStrips.entries()) {
                if (
                  bankFallbacks.get(entry.role)?.neutral ||
                  assetWorkspace.load(
                    entry.role,
                    `${entry.promptVersion}-approved-v1`,
                    imagePromptHash(entry.prompt),
                  ) ||
                  assetWorkspace.loadPrivate(
                    RACING_BASE_ROLES[index + 1]!,
                    `${entry.promptVersion}-approved-v1`,
                    imagePromptHash(entry.prompt),
                  )
                ) {
                  approvedIds.add(slots[index + 1]!.id);
                  const restored = assetArtifacts.read<RacingLeastBadRecord>(
                    racingLeastBadCacheKey(entry.role, imagePromptHash(entry.prompt)),
                  );
                  if (restored) leastBadRecords.push(restored);
                }
              }
              // Called only after the roster gate accepts the entire strip or
              // explicitly classifies its neutral as valid (banking-only defect).
              const keepApprovedNeutral = async (index: number): Promise<void> => {
                const entry = plan.rivalStrips[index - 1]!;
                const neutral = await extractRacingNeutralCell(buffers[index]!);
                const fallback = await bankFallbackStore.approveNeutral(bankKey(entry), neutral);
                bankFallbacks.set(entry.role, fallback);
                // Review boards still use the strip-shaped identity scaffold.
                // Only the explicit 64px neutral is published, never fake banks.
                buffers[index] = await assembleRacingFoundationStrip(neutral);
                approvedIds.add(slots[index]!.id);
                emit(
                  'building-assets',
                  `${slots[index]!.name} keeps the approved rear; steering lean runs in-game`,
                );
              };
              const reviewPending = (label: string) =>
                reviewPendingRacingStrips({
                  slots,
                  buffers,
                  approvedIds,
                  review: async (pending, targets, references) => {
                    if (!useFoundation)
                      return reviewRacingStrips(pending, targets, label, references);
                    // Foundation rejects are always identity rejects (the gate
                    // has no banking vocabulary), so every pending rival maps to
                    // a full repaint. The existing round planner then gives at
                    // most one repaint and never a bank correction or swap —
                    // even a malformed banking verdict cannot occur here.
                    const verdict = await reviewRacingFoundation(
                      pending,
                      targets,
                      label,
                      references,
                    );
                    return {
                      ...verdict,
                      correctionKinds: Object.fromEntries(
                        targets.map((target) => [target.id, 'vehicle' as const]),
                      ),
                    };
                  },
                  approve: async (id, png) => {
                    const index = slots.findIndex((slot) => slot.id === id);
                    const entry = plan.rivalStrips[index - 1]!;
                    if (bankFallbacks.has(entry.role)) {
                      await keepApprovedNeutral(index);
                      return;
                    }
                    await assetWorkspace.store(
                      entry.role,
                      png,
                      `${entry.promptVersion}-approved-v1`,
                      imagePromptHash(entry.prompt),
                    );
                    approvedIds.add(id);
                  },
                });
              // Rejected ids still pending after a review (never the frozen player).
              const pendingRivalIds = (reviewed: { rejectedIds: string[] }): string[] =>
                (reviewed.rejectedIds.length
                  ? reviewed.rejectedIds
                  : slots.map((slot) => slot.id)
                ).filter((id) => !approvedIds.has(id));
              // Every distinct rejected candidate with the gate's own wording,
              // for the least-bad pick once the repair budget is spent.
              const rivalCandidates = new Map<string, RacingLeastBadCandidate[]>();
              const recordRejected = (
                reviewed: Awaited<ReturnType<typeof reviewPending>>,
              ): void => {
                for (const id of pendingRivalIds(reviewed)) {
                  const k = slots.findIndex((slot) => slot.id === id);
                  if (k <= 0) continue;
                  const seen = rivalCandidates.get(id) ?? [];
                  if (seen.at(-1)?.png.equals(buffers[k]!)) continue;
                  seen.push({
                    png: buffers[k]!,
                    rejection: reviewed.slotGuidance[id] || reviewed.retryGuidance,
                    ...(reviewed.bankCamerasValid
                      ? { banksUsable: reviewed.bankCamerasValid[id] === true }
                      : {}),
                  });
                  rivalCandidates.set(id, seen);
                }
              };
              let decision = await reviewPending('Muse reviews the vehicle roster');
              recordRejected(decision);
              // Bounded category-aware rival repair. The CURRENT rejected ids
              // and categories are re-read every round: per rival at most one
              // full repaint (vehicle verdict — bad neutral identity, the
              // distinctness case, or any doubt) and one two-image bank
              // correction (banking verdict, neutral cell preserved), then at
              // most one cell-order swap after a bank correction. No exhausted
              // category is ever retried. Approvals persist immediately inside
              // reviewPending, so approved rivals ride as reference-only rows
              // and are never redone; every round re-runs the same full
              // pending-vs-approved reference gate. Guidance is always the
              // judge's own slot wording — never a new invented theme.
              // A refused rival banking edit retains its neutral and never
              // triggers another image generation or repair. Rivals still
              // rejected once the budget is spent ship Muse's least-bad pick.
              const rivalRepairStates = new Map<string, RacingRivalRepairState>();
              for (
                let round = 0;
                round < RACING_RIVAL_REPAIR_MAX_ROUNDS && !decision.accepted;
                round++
              ) {
                if (decision.rejectedIds.includes(slots[0]!.id)) {
                  throw new PipelineError(
                    'image-invalid',
                    'Vehicle roster review rejected the frozen player strip; key and story art already rendered from it',
                    'building-assets',
                  );
                }
                const retryIds = decision.rejectedIds.length
                  ? decision.rejectedIds
                  : slots.filter((slot) => !approvedIds.has(slot.id)).map((slot) => slot.id);
                const roundActions = planRacingRivalRepairRound(
                  retryIds,
                  decision.correctionKinds,
                  approvedIds,
                  rivalRepairStates,
                ).filter(
                  ({ id, action }) =>
                    action !== 'exhausted' &&
                    // A refused banking edit is never repainted around; its
                    // retained rear goes to the least-bad pick instead.
                    !(
                      action === 'repaint' &&
                      bankFallbacks.has(
                        plan.rivalStrips[slots.findIndex((slot) => slot.id === id) - 1]?.role ?? '',
                      )
                    ),
                );
                if (!roundActions.length) break;
                emit(
                  'building-assets',
                  roundActions.every(
                    ({ id }) => (decision.correctionKinds[id] ?? 'vehicle') === 'banking',
                  )
                    ? 'Correcting rejected rival banking poses…'
                    : 'Correcting rejected rival vehicles…',
                );
                let swapsOnly = true;
                await settleAll(
                  roundActions.map(async ({ id, action }) => {
                    const k = slots.findIndex((slot) => slot.id === id);
                    if (k <= 0) {
                      throw new PipelineError(
                        'image-invalid',
                        'Vehicle roster review rejected the frozen player strip; key and story art already rendered from it',
                        'building-assets',
                      );
                    }
                    const state = rivalRepairStates.get(id) ?? freshRacingRivalRepairState();
                    rivalRepairStates.set(id, state);
                    const entry = plan.rivalStrips[k - 1]!;
                    const slot = slots[k]!;
                    const guidance =
                      decision.slotGuidance[id] ||
                      decision.retryGuidance ||
                      'Correct this rejected vehicle to match its concept, rear camera and distinct silhouette.';
                    if (action === 'repaint') {
                      // One full-strip regeneration with the slot-specific
                      // distinctness guidance, cached under the correction
                      // hash by cachedGeneratedAsset.
                      buffers[k] = await cachedGeneratedAsset({
                        role: entry.role,
                        promptVersion: entry.promptVersion,
                        prompt: `${entry.prompt} ART DIRECTOR VEHICLE CORRECTION: ${guidance.slice(0, 320)}.`,
                        label: entry.label,
                        ...(entry.size ? { size: entry.size } : {}),
                        normalize: useFoundation
                          ? async (raw) =>
                              assembleRacingFoundationStrip(
                                (await processGeneratedRacingFoundation(raw)).png,
                              )
                          : (raw) =>
                              processGeneratedRacingCraftStrip(raw).then((strip) => strip.png),
                      }).catch(racingAssetFailure);
                      await assetWorkspace.store(
                        entry.role,
                        buffers[k]!,
                        entry.promptVersion,
                        imagePromptHash(entry.prompt),
                      );
                      state.didRepaint = true;
                      swapsOnly = false;
                      return;
                    }
                    if (action === 'bank') {
                      if (bankFallbacks.has(entry.role)) {
                        await keepApprovedNeutral(k);
                        swapsOnly = false;
                        return;
                      }
                      // Targeted banking correction: preserve the accepted
                      // neutral cell, regenerate only the two banks as
                      // single-object edits of the enlarged rear cell. The
                      // corrected strip persists under the correction hash so an
                      // unrelated later retry reuses the approved selection.
                      const correctedPrompt = `${entry.prompt} ART DIRECTOR BANKING CORRECTION: ${guidance.slice(0, 320)}.`;
                      const correctedHash = imagePromptHash(correctedPrompt);
                      const cachedCorrected = assetWorkspace.load(
                        entry.role,
                        entry.promptVersion,
                        correctedHash,
                      );
                      if (cachedCorrected) {
                        buffers[k] = cachedCorrected;
                      } else {
                        const bankReference = await buildRacingBankEditReference(
                          await extractRacingNeutralCell(buffers[k]!),
                        );
                        const rivalIdentity = racingSpec.identity!;
                        const corrected = await correctRacingBankPoses({
                          strip: buffers[k]!,
                          vehicleName: slot.name,
                          artDirection: rivalIdentity.artDirection,
                          colors: racingSpec.palette.join(', '),
                          retryGuidance: guidance,
                          discipline: racingPackDiscipline(racingSpec),
                          traversal: rivalIdentity.traversal,
                          rolePrefix: `racing-craft-${slot.id}`,
                          generate: async (prompt, pose, posedReference) => {
                            try {
                              return await callImage({
                                role: `racing-craft-${slot.id}-bank-${pose}`,
                                label: `${slot.name} bank ${pose === 'bankLeft' ? 'left' : 'right'} correction`,
                                prompt,
                                reference: posedReference ?? bankReference,
                                size: '1024x1024',
                              });
                            } catch (error) {
                              throwIfSuspended(error);
                              if (abort.signal.aborted) throw error;
                              if (
                                error instanceof PipelineError &&
                                error.code === 'image-content-policy'
                              ) {
                                await bankFallbackStore.recordRefusal(
                                  bankKey(entry),
                                  error.message,
                                );
                              }
                              throw error;
                            }
                          },
                          checkActive: throwIfSuspended,
                          validationFailure,
                        }).catch(async (error) => {
                          throwIfSuspended(error);
                          if (abort.signal.aborted) throw error;
                          if (
                            error instanceof PipelineError &&
                            error.code === 'image-content-policy'
                          ) {
                            await keepApprovedNeutral(k);
                            return null;
                          }
                          return racingAssetFailure(error);
                        });
                        if (!corrected) {
                          swapsOnly = false;
                          return;
                        }
                        await assetWorkspace.store(
                          entry.role,
                          corrected,
                          entry.promptVersion,
                          correctedHash,
                        );
                        buffers[k] = corrected;
                        await assetWorkspace.store(
                          entry.role,
                          corrected,
                          entry.promptVersion,
                          imagePromptHash(entry.prompt),
                        );
                      }
                      state.didBankRepair = true;
                      swapsOnly = false;
                      return;
                    }
                    // Image edits sometimes return correct opposite rolls under
                    // the wrong labels. One cell-order repair after the bank
                    // correction, then the same complete review; never mirror
                    // or waive a verdict.
                    buffers[k] = await swapRacingBankCells(buffers[k]!);
                    state.didSwap = true;
                  }),
                );
                // Each approval is already durable. Only remaining rejected
                // candidates are targets; all unchanged slots are references.
                decision = await reviewPending(
                  swapsOnly
                    ? 'Muse verifies the rival bank order'
                    : 'Muse re-reviews the corrected vehicles',
                );
                recordRejected(decision);
              }
              if (!decision.accepted) {
                if (decision.rejectedIds.includes(slots[0]!.id)) {
                  throw new PipelineError(
                    'image-invalid',
                    'Vehicle roster review rejected the frozen player strip; key and story art already rendered from it',
                    'building-assets',
                  );
                }
                // The budget is spent: each still-rejected rival ships Muse's
                // least-bad reviewed candidate, approved under the same keys a
                // passing strip uses so an unrelated retry never re-picks it.
                await settleAll(
                  pendingRivalIds(decision).map(async (id) => {
                    const k = slots.findIndex((slot) => slot.id === id);
                    const entry = plan.rivalStrips[k - 1]!;
                    const slot = slots[k]!;
                    const candidates = rivalCandidates.get(id) ?? [
                      {
                        png: buffers[k]!,
                        rejection: decision.slotGuidance[id] || decision.retryGuidance,
                      },
                    ];
                    const cacheKey = racingLeastBadCacheKey(
                      entry.role,
                      imagePromptHash(entry.prompt),
                    );
                    if (bankFallbacks.has(entry.role)) {
                      // A refused banking edit leaves only its retained rear.
                      const record: RacingLeastBadRecord = {
                        racer: id,
                        candidate: candidates.length - 1,
                        candidates: candidates.length,
                        rearOnly: true,
                        rationale:
                          'Only the retained rear remains after the provider declined its banking correction.',
                      };
                      assetArtifacts.write(cacheKey, record);
                      await keepApprovedNeutral(k);
                      leastBadRecords.push(record);
                      return;
                    }
                    const choice = await chooseRacingLeastBad(
                      slot,
                      candidates,
                      `Muse compares ${slot.name}'s vehicle takes`,
                    );
                    const picked = candidates[choice.index]!.png;
                    const record: RacingLeastBadRecord = {
                      racer: id,
                      candidate: choice.index,
                      candidates: candidates.length,
                      rearOnly: choice.rearOnly,
                      rationale: choice.rationale,
                    };
                    assetArtifacts.write(cacheKey, record);
                    if (choice.rearOnly) {
                      const neutral = await extractRacingNeutralCell(picked);
                      bankFallbacks.set(
                        entry.role,
                        await bankFallbackStore.chooseNeutral(
                          bankKey(entry),
                          neutral,
                          RACING_LEAST_BAD_REAR_REASON,
                        ),
                      );
                      buffers[k] = await assembleRacingFoundationStrip(neutral);
                    } else {
                      buffers[k] = picked;
                      await assetWorkspace.store(
                        entry.role,
                        picked,
                        `${entry.promptVersion}-approved-v1`,
                        imagePromptHash(entry.prompt),
                      );
                    }
                    approvedIds.add(id);
                    leastBadRecords.push(record);
                  }),
                );
              }
              // Store the reviewed selection under its immutable design key;
              // arbitrary correction text must not force another repaint on retry.
              for (const [index, entry] of plan.rivalStrips.entries()) {
                const fallback = bankFallbacks.get(entry.role);
                await assetWorkspace.store(
                  entry.role,
                  fallback?.neutral ?? buffers[index + 1]!,
                  fallback?.neutral
                    ? RACING_BANK_FALLBACK_VERSION
                    : `${entry.promptVersion}-approved-v1`,
                  fallback?.neutral ? bankKey(entry) : imagePromptHash(entry.prompt),
                );
              }
              const motion = racingIdentity.traversal?.motion;
              const motionStatuses: RacingMotionRacerStatus[] = [];
              if (motion && motion !== 'static') {
                const entries = [plan.playerStrip, ...plan.rivalStrips];
                if (
                  entries.length !== RACING_BASE_ROLES.length ||
                  buffers.length !== entries.length
                )
                  throw new PipelineError(
                    'image-invalid',
                    'Locomotion requires one player and four approved rivals',
                    'building-assets',
                  );
                // Keep approved identity strips private before publishing expanded atlases.
                // A later unrelated retry restores both identity and animation without repainting.
                for (let i = 0; i < entries.length; i++) {
                  const entry = entries[i]!;
                  await assetWorkspace.storePrivate(
                    RACING_BASE_ROLES[i]!,
                    buffers[i]!,
                    `${entry.promptVersion}-approved-v1`,
                    imagePromptHash(
                      entry.prompt,
                      i === 0 ? await racingPlayerReferenceTask : undefined,
                    ),
                  );
                }
                // Motion publishes as a 192x192 atlas. The on-foot player
                // requires a valid stride; other racers can retain the approved
                // neutral with a recorded optional-motion outcome. Required-art,
                // suspension, cancellation, storage, and programming errors
                // always fail the job.
                const outcomes = await settleAll(
                  entries.map(async (entry, i): Promise<RacingMotionRacerStatus> => {
                    const concept =
                      i === 0
                        ? racingPlayerArtConcept(racingSpec)
                        : racingIdentity.rivalCrafts[i - 1]!.vehicleConcept;
                    const prompt = buildRacingLocomotionPrompt(
                      racingIdentity.traversal!,
                      concept,
                      racingIdentity.artDirection,
                    );
                    const hash = imagePromptHash(prompt, buffers[i]!);
                    const version = `${RACING_LOCOMOTION_VERSION}-approved`;
                    const outcomeRole = RACING_MOTION_OUTCOME_ROLES[i]!;
                    const key = racingMotionTerminalKey(buffers[i]!, prompt);
                    const approved = assetWorkspace.loadPrivate(
                      RACING_MOTION_ROLES[i]!,
                      version,
                      hash,
                    );
                    if (approved) {
                      await assetWorkspace.store(entry.role, approved, version, hash);
                      return { racer: slots[i]!.id, status: 'animated' };
                    }
                    const terminal = parseRacingMotionTerminalOutcome(
                      assetWorkspace.loadMotionOutcome(outcomeRole),
                      key,
                    );
                    if (!terminal)
                      emit('building-assets', `Animating ${slots[i]!.name}: ${motion} cycle…`);
                    const reference =
                      i === 0
                        ? playerStrip.presentationReference
                        : await buildRacingBankEditReference(
                            await extractRacingNeutralCell(buffers[i]!),
                          );
                    const result = await generateOptionalRacingMotion({
                      base: buffers[i]!,
                      prompt,
                      motion,
                      terminal,
                      generate: async (candidatePrompt, correction) => {
                        const activeReference = correction
                          ? await buildRacingLocomotionReference(buffers[i]!)
                          : reference;
                        const candidate = await callImage({
                          role: `racing-motion-${i}`,
                          optional: true,
                          label: `${slots[i]!.name} locomotion${correction ? ' correction' : ''}`,
                          prompt: candidatePrompt,
                          reference: activeReference,
                          size: '1536x1024',
                        });
                        // Preserve the latest sheet for failed-job diagnosis;
                        // this private, unapproved version is never restored
                        // as an accepted atlas or copied into a ready game.
                        await assetWorkspace.storePrivate(
                          RACING_MOTION_ROLES[i]!,
                          candidate,
                          `${RACING_LOCOMOTION_VERSION}-candidate`,
                          imagePromptHash(candidatePrompt, activeReference),
                        );
                        return candidate;
                      },
                      ...(i === 0 &&
                      motion === 'stride' &&
                      racingIdentity.traversal?.rider === 'onFoot'
                        ? {
                            generateFrames: async () => {
                              emit(
                                'building-assets',
                                'Recovering the player run cycle with six individual poses…',
                              );
                              // Cache each completed edit during durable resumes. A rejected
                              // set can be repainted on an explicit new job attempt.
                              return settleAll(
                                Array.from({ length: 6 }, (_, frame) => {
                                  const framePrompt = buildRacingStrideFramePrompt(
                                    concept,
                                    racingIdentity.artDirection,
                                    frame,
                                  );
                                  const frameKey = `racing-stride:${job.attempt}:${imagePromptHash(framePrompt, reference)}`;
                                  return assetArtifacts.getOrCompute(frameKey, async () => {
                                    const result = await callImage({
                                      role: `racing-motion-${i}-frame-${frame}`,
                                      optional: true,
                                      label: `${slots[i]!.name} run pose ${frame + 1}/6`,
                                      prompt: framePrompt,
                                      reference,
                                      size: '1024x1024',
                                    });
                                    return result;
                                  });
                                }),
                              );
                            },
                          }
                        : {}),
                      review: async (candidate) =>
                        mockImages
                          ? { accepted: true }
                          : callLlm(
                              'review',
                              {
                                system: racingLocomotionJudgePrompt(motion),
                                user: `Subject: ${concept}. Art direction: ${racingIdentity.artDirection}.`,
                                jsonSchema: racingLocomotionJudgeSchema,
                                maxTokens: 700,
                                timeoutMs: 120_000,
                              },
                              {
                                stage: 'building-assets',
                                label: `Muse reviews ${slots[i]!.name} locomotion`,
                                image: await buildRacingMotionReviewBoard(candidate),
                                reasoningEffort: 'low',
                                optional: true,
                              },
                            ),
                      checkActive: throwIfSuspended,
                      isCancelled: () => abort.signal.aborted,
                    });
                    if (result.kind === 'animated') {
                      await assetWorkspace.storePrivate(
                        RACING_MOTION_ROLES[i]!,
                        result.atlas,
                        version,
                        hash,
                      );
                      await assetWorkspace.store(entry.role, result.atlas, version, hash);
                      return { racer: slots[i]!.id, status: 'animated' };
                    } else {
                      if (
                        i === 0 &&
                        motion === 'stride' &&
                        racingIdentity.traversal?.rider === 'onFoot'
                      ) {
                        // Running is the player's core motion, not decoration. Never
                        // publish a frozen runner as a successfully animated game.
                        throw new PipelineError(
                          result.outcome === 'refused' ? 'image-content-policy' : 'image-invalid',
                          `Player run cycle did not pass; retry can recover it. ${result.reason}`,
                          'building-assets',
                        );
                      }
                      // Terminal for this base+prompt: an unrelated later retry
                      // restores the recorded outcome instead of rerolling it.
                      if (!terminal)
                        await assetWorkspace.storeMotionOutcome(
                          outcomeRole,
                          JSON.stringify({
                            version: RACING_LOCOMOTION_VERSION,
                            key,
                            outcome: result.outcome,
                            reason: result.reason,
                          }),
                        );
                      const neutral = await extractRacingNeutralCell(buffers[i]!).catch(
                        racingAssetFailure,
                      );
                      await assetWorkspace.store(entry.role, neutral, version, hash);
                      validationFailure(`racing-motion-${i}`);
                      emit(
                        'building-assets',
                        `${slots[i]!.name} keeps the approved rear (${result.outcome})`,
                      );
                      return { racer: slots[i]!.id, status: 'neutral', reason: result.reason };
                    }
                  }),
                );
                motionStatuses.push(...outcomes);
              }
              return motionStatuses;
            })();
            const [motionStatuses] = await settleAll([rosterTask, worldTask]);
            // A rear-only player pick publishes its 64px neutral only on static
            // cups; animated cups report through motion instead.
            const playerBanking =
              playerStrip.leastBad?.rearOnly && !useFoundation
                ? [
                    {
                      racer: slots[0]!.id,
                      status: 'neutral' as const,
                      reason: playerStrip.leastBad.refused
                        ? RACING_BANK_FALLBACK_REASON
                        : RACING_LEAST_BAD_REAR_REASON,
                    },
                  ]
                : [];
            const rivalBanking = plan.rivalStrips.flatMap((entry, index) => {
              const fallback = bankFallbacks.get(entry.role);
              return fallback?.neutral
                ? [
                    {
                      racer: slots[index + 1]!.id,
                      status: 'neutral' as const,
                      reason: fallback.reason,
                    },
                  ]
                : [];
            });
            racingArtStatus = {
              mode: 'generated',
              attempted: true,
              ...(motionStatuses.length ? { motion: motionStatuses } : {}),
              ...(playerBanking.length || rivalBanking.length
                ? { banking: [...playerBanking, ...rivalBanking] }
                : {}),
              ...(leastBadRecords.length ? { leastBad: leastBadRecords } : {}),
            };
            emit('building-assets', 'Finished the generated racing world and roster');
          })
        : Promise.resolve();

      let platformerBackdropArtStatus: GameMetaFile['platformerBackdropArt'] =
        spec.archetype === 'platformer'
          ? {
              mode: 'procedural',
              attempted: true,
              reason: 'Generated platformer backgrounds did not complete',
            }
          : undefined;
      const platformerBackdropTask =
        spec.archetype === 'platformer'
          ? keyArtTask.then(async (keyArt): Promise<void> => {
              const generationStarted = Date.now();
              const generated = new Set<GeneratedPlatformerBackdrop>();
              const colors = spec.palette.join(', ');
              // platformer2's `backdrops: painted`: hazy painted panoramas in
              // place of the pixel-art plates, from the same image model.
              let painted = false;
              if (libraryHero) {
                try {
                  painted = platformer2Backdrops(config, settingsEnv) === 'painted';
                } catch (error) {
                  console.warn(
                    'platformer2 setting ignored:',
                    error instanceof Error ? error.message : error,
                  );
                }
              }
              const sceneFor = (role: GeneratedPlatformerBackdrop) => {
                if (role === 'boss') {
                  return {
                    sceneName: 'Final arena',
                    sceneBeat: spec.meta.tagline,
                  };
                }
                const index = Number.parseInt(role.slice(-1), 10) - 1;
                return {
                  sceneName: spec.levels[index]?.name ?? `Level ${index + 1}`,
                  sceneBeat: spec.story.levelIntros[index] ?? spec.meta.tagline,
                };
              };

              emit('building-assets', 'Painting four panoramic level backgrounds in parallel…');
              await settleAll(
                GENERATED_PLATFORMER_BACKDROPS.map(async (role) => {
                  const scene = sceneFor(role);
                  const prompt = (
                    painted ? buildPaintedPlatformerBackdropPrompt : buildPlatformerBackdropPrompt
                  )({
                    gameTitle: spec.meta.title,
                    tagline: spec.meta.tagline,
                    role,
                    ...scene,
                    backdrop: spec.backdrop ?? 'the game-specific environment shown in the key art',
                    colors,
                    spelledOut,
                  });
                  try {
                    await cachedGeneratedAsset({
                      role: PLATFORMER_BACKDROP_ASSET_ROLES[role],
                      promptVersion: painted
                        ? PLATFORMER_PAINTED_BACKDROP_PROMPT_VERSION
                        : PLATFORMER_BACKDROP_PROMPT_VERSION,
                      prompt,
                      label:
                        role === 'boss' ? 'Boss arena background' : `${scene.sceneName} background`,
                      reference: keyArt,
                      size: painted
                        ? PLATFORMER_PAINTED_BACKDROP_ASPECT_HINT
                        : PLATFORMER_BACKDROP_ASPECT_HINT,
                      normalize: painted
                        ? normalizePaintedPlatformerBackdrop
                        : normalizePlatformerBackdrop,
                    });
                    generated.add(role);
                  } catch (error) {
                    throwIfSuspended(error);
                    if (
                      abort.signal.aborted ||
                      error instanceof GeneratedAssetStorageError ||
                      (error instanceof PipelineError && error.code === 'storage')
                    ) {
                      throw error;
                    }
                    validationFailure(`platformer-backdrop-${role}`);
                    emit(
                      'building-assets',
                      `${scene.sceneName} background was unavailable; keeping its procedural scene`,
                    );
                  }
                }),
              );

              const generatedRoles = GENERATED_PLATFORMER_BACKDROPS.filter((role) =>
                generated.has(role),
              );
              const missingRoles = GENERATED_PLATFORMER_BACKDROPS.filter(
                (role) => !generated.has(role),
              );
              if (missingRoles.length === 0) {
                platformerBackdropArtStatus = {
                  mode: 'generated',
                  attempted: true,
                  generatedRoles,
                };
                emit('building-assets', 'Finished the panoramic platformer backgrounds');
                return;
              }

              const reason = `No valid generated background for ${missingRoles.join(', ')}`;
              platformerBackdropArtStatus = {
                mode: generatedRoles.length ? 'partial' : 'procedural',
                attempted: true,
                ...(generatedRoles.length ? { generatedRoles } : {}),
                reason,
              };
              recordEarlyRepairEvent(
                'entities',
                'platformer-backdrop-art-fallback',
                missingRoles.map((role) => ({
                  code: 'PLATFORMER_BACKDROP_ART_FALLBACK',
                  path: `/assets/platformer-backdrop/${role}`,
                  message: reason,
                })),
                [],
                generationStarted,
                'downgraded',
              );
            })
          : Promise.resolve();

      let hshooterBackdropArtStatus: GameMetaFile['hshooterBackdropArt'] =
        spec.archetype === 'hshooter' && !hshooter2Work
          ? {
              mode: 'procedural',
              attempted: true,
              reason: 'Generated H-scroll backgrounds did not complete',
            }
          : undefined;
      const hshooterBackdropTask =
        spec.archetype === 'hshooter' && !hshooter2Work
          ? keyArtTask.then(async (keyArt): Promise<void> => {
              const generationStarted = Date.now();
              const generated = new Set<GeneratedHShooterBackdrop>();
              const colors = spec.palette.join(', ');
              const sceneFor = (role: GeneratedHShooterBackdrop) => {
                if (role === 'boss') {
                  return {
                    sceneName: 'Final flight arena',
                    sceneBeat: spec.meta.tagline,
                  };
                }
                const index = Number.parseInt(role.slice(-1), 10) - 1;
                return {
                  sceneName: spec.levels[index]?.name ?? `Flight stage ${index + 1}`,
                  sceneBeat: spec.story.levelIntros[index] ?? spec.meta.tagline,
                };
              };

              emit('building-assets', 'Painting four panoramic H-scroll backgrounds in parallel…');
              await settleAll(
                GENERATED_HSHOOTER_BACKDROPS.map(async (role) => {
                  const scene = sceneFor(role);
                  const prompt = buildHShooterBackdropPrompt({
                    gameTitle: spec.meta.title,
                    tagline: spec.meta.tagline,
                    role,
                    ...scene,
                    backdrop: spec.backdrop ?? 'the game-specific environment shown in the key art',
                    colors,
                  });
                  try {
                    await cachedGeneratedAsset({
                      role: HSHOOTER_BACKDROP_ASSET_ROLES[role],
                      promptVersion: HSHOOTER_BACKDROP_PROMPT_VERSION,
                      prompt,
                      label:
                        role === 'boss'
                          ? 'H-scroll boss arena background'
                          : `${scene.sceneName} background`,
                      reference: keyArt,
                      size: HSHOOTER_BACKDROP_ASPECT_HINT,
                      normalize: normalizeHShooterBackdrop,
                    });
                    generated.add(role);
                  } catch (error) {
                    throwIfSuspended(error);
                    if (
                      abort.signal.aborted ||
                      error instanceof GeneratedAssetStorageError ||
                      (error instanceof PipelineError &&
                        error.code !== 'image-invalid' &&
                        !isOptionalGeneratedArtProviderFailure(error))
                    ) {
                      throw error;
                    }
                    validationFailure(`hshooter-backdrop-${role}`);
                    emit(
                      'building-assets',
                      `${scene.sceneName} background was unavailable; keeping its procedural scene`,
                    );
                  }
                }),
              );

              const generatedRoles = GENERATED_HSHOOTER_BACKDROPS.filter((role) =>
                generated.has(role),
              );
              const missingRoles = GENERATED_HSHOOTER_BACKDROPS.filter(
                (role) => !generated.has(role),
              );
              if (missingRoles.length === 0) {
                hshooterBackdropArtStatus = {
                  mode: 'generated',
                  attempted: true,
                  generatedRoles,
                };
                emit('building-assets', 'Finished the panoramic H-scroll backgrounds');
                return;
              }

              const reason = `No valid generated background for ${missingRoles.join(', ')}`;
              hshooterBackdropArtStatus = {
                mode: generatedRoles.length ? 'partial' : 'procedural',
                attempted: true,
                ...(generatedRoles.length ? { generatedRoles } : {}),
                reason,
              };
              recordEarlyRepairEvent(
                'entities',
                'hshooter-backdrop-art-fallback',
                missingRoles.map((role) => ({
                  code: 'HSHOOTER_BACKDROP_ART_FALLBACK',
                  path: `/assets/hshooter-backdrop/${role}`,
                  message: reason,
                })),
                [],
                generationStarted,
                'downgraded',
              );
            })
          : Promise.resolve();

      let shooterBackdropArtStatus: GameMetaFile['shooterBackdropArt'] =
        spec.archetype === 'shooter' && !shooter2Work
          ? {
              mode: 'procedural',
              attempted: true,
              reason: 'Generated vertical-shooter backgrounds did not complete',
            }
          : undefined;
      const shooterBackdropTask =
        spec.archetype === 'shooter' && !shooter2Work
          ? keyArtTask.then(async (keyArt): Promise<void> => {
              const generationStarted = Date.now();
              const generated = new Set<GeneratedShooterBackdrop>();
              const colors = spec.palette.join(', ');
              const sceneFor = (role: GeneratedShooterBackdrop) => {
                if (role === 'boss') {
                  return { sceneName: 'Final flyover arena', sceneBeat: spec.meta.tagline };
                }
                const index = Number.parseInt(role.slice(-1), 10) - 1;
                return {
                  sceneName: spec.levels[index]?.name ?? `Flight stage ${index + 1}`,
                  sceneBeat: spec.story.levelIntros[index] ?? spec.meta.tagline,
                };
              };

              emit('building-assets', 'Painting four vertical flyover backgrounds in parallel…');
              await settleAll(
                GENERATED_SHOOTER_BACKDROPS.map(async (role) => {
                  const scene = sceneFor(role);
                  const prompt = buildShooterBackdropPrompt({
                    gameTitle: spec.meta.title,
                    tagline: spec.meta.tagline,
                    role,
                    ...scene,
                    backdrop: spec.backdrop ?? 'the game-specific environment shown in the key art',
                    colors,
                  });
                  try {
                    await cachedGeneratedAsset({
                      role: SHOOTER_BACKDROP_ASSET_ROLES[role],
                      promptVersion: SHOOTER_BACKDROP_PROMPT_VERSION,
                      prompt,
                      label:
                        role === 'boss'
                          ? 'Vertical shooter boss flyover background'
                          : `${scene.sceneName} flyover background`,
                      reference: keyArt,
                      size: SHOOTER_BACKDROP_ASPECT_HINT,
                      normalize: normalizeShooterBackdrop,
                    });
                    generated.add(role);
                  } catch (error) {
                    throwIfSuspended(error);
                    if (
                      abort.signal.aborted ||
                      error instanceof GeneratedAssetStorageError ||
                      (error instanceof PipelineError &&
                        error.code !== 'image-invalid' &&
                        !isOptionalGeneratedArtProviderFailure(error))
                    ) {
                      throw error;
                    }
                    validationFailure(`shooter-backdrop-${role}`);
                    emit(
                      'building-assets',
                      `${scene.sceneName} flyover was unavailable; keeping procedural depth`,
                    );
                  }
                }),
              );

              const generatedRoles = GENERATED_SHOOTER_BACKDROPS.filter((role) =>
                generated.has(role),
              );
              const missingRoles = GENERATED_SHOOTER_BACKDROPS.filter(
                (role) => !generated.has(role),
              );
              if (missingRoles.length === 0) {
                shooterBackdropArtStatus = { mode: 'generated', attempted: true, generatedRoles };
                emit('building-assets', 'Finished the vertical flyover backgrounds');
                return;
              }
              const reason = `No valid generated background for ${missingRoles.join(', ')}`;
              shooterBackdropArtStatus = {
                mode: generatedRoles.length ? 'partial' : 'procedural',
                attempted: true,
                ...(generatedRoles.length ? { generatedRoles } : {}),
                reason,
              };
              recordEarlyRepairEvent(
                'entities',
                'shooter-backdrop-art-fallback',
                missingRoles.map((role) => ({
                  code: 'SHOOTER_BACKDROP_ART_FALLBACK',
                  path: `/assets/shooter-backdrop/${role}`,
                  message: reason,
                })),
                [],
                generationStarted,
                'downgraded',
              );
            })
          : Promise.resolve();

      let adventureRoomPlateArtStatus: GameMetaFile['adventureRoomPlateArt'] =
        spec.archetype === 'adventure' && !adventure2Work
          ? {
              mode: 'procedural',
              attempted: true,
              reason: 'Generated Adventure room surfaces did not complete',
            }
          : undefined;
      const adventureRoomPlateTask =
        spec.archetype === 'adventure' && !adventure2Work
          ? keyArtTask.then(async (keyArt): Promise<void> => {
              const generationStarted = Date.now();
              try {
                emit('building-assets', 'Painting the Adventure room surfaces…');
                await cachedGeneratedAsset({
                  role: ADVENTURE_ROOM_PLATE_ROLE,
                  promptVersion: ADVENTURE_ROOM_PLATE_PROMPT_VERSION,
                  prompt: buildAdventureRoomPlatePrompt({
                    gameTitle: spec.meta.title,
                    tagline: spec.meta.tagline,
                    backdrop: spec.backdrop ?? 'the game-specific environment shown in the key art',
                    colors: spec.palette.join(', '),
                  }),
                  label: 'Adventure room-surface atlas',
                  reference: keyArt,
                  size: ADVENTURE_ROOM_PLATE_ASPECT_HINT,
                  normalize: normalizeAdventureRoomPlates,
                });
                adventureRoomPlateArtStatus = { mode: 'generated', attempted: true };
                emit('building-assets', 'Finished the Adventure room surfaces');
              } catch (error) {
                throwIfSuspended(error);
                if (
                  abort.signal.aborted ||
                  error instanceof GeneratedAssetStorageError ||
                  (error instanceof PipelineError &&
                    error.code !== 'image-invalid' &&
                    !isOptionalGeneratedArtProviderFailure(error))
                ) {
                  throw error;
                }
                await assetWorkspace.discard([ADVENTURE_ROOM_PLATE_ROLE]);
                const reason =
                  error instanceof Error
                    ? error.message.slice(0, 240)
                    : 'Generated Adventure room surfaces failed validation';
                adventureRoomPlateArtStatus = {
                  mode: 'procedural',
                  attempted: true,
                  reason,
                };
                recordEarlyRepairEvent(
                  'entities',
                  'adventure-room-plate-art-fallback',
                  [
                    {
                      code: 'ADVENTURE_ROOM_PLATE_ART_FALLBACK',
                      path: '/assets/adventure-room-plates',
                      message: reason,
                    },
                  ],
                  [],
                  generationStarted,
                  'downgraded',
                );
                emit(
                  'building-assets',
                  `Adventure room surfaces were unavailable; using the compact floor (${reason.slice(0, 120)})`,
                );
              }
            })
          : Promise.resolve();

      let adventureEnemyArtStatus: GameMetaFile['adventureEnemyArt'];
      const adventureEnemyTask =
        spec.archetype === 'adventure' && !adventure2Work
          ? keyArtTask.then(async (keyArt): Promise<void> => {
              const colors = spec.palette
                .filter((hex) => {
                  const r = Number.parseInt(hex.slice(1, 3), 16);
                  const g = Number.parseInt(hex.slice(3, 5), 16);
                  const b = Number.parseInt(hex.slice(5, 7), 16);
                  return !(g > r * 1.15 && g > b * 1.15);
                })
                .join(', ');
              const fallbackConcepts: Record<GeneratedAdventureEnemy, string> = {
                walker: 'a grounded patrol enemy native to this world',
                flyer: 'an airborne nuisance native to this world',
                shooter: 'a premise-specific ranged attacker',
                chaser: 'a fast aggressive pursuer',
                bruiser: 'a large armored or physically powerful elite enemy',
              };
              const concepts = Object.fromEntries(
                GENERATED_ADVENTURE_ENEMIES.map((role) => [
                  role,
                  design.cast.find((member) => member.role === role)?.concept ??
                    fallbackConcepts[role],
                ]),
              ) as Record<GeneratedAdventureEnemy, string>;
              const boardPrompt = buildAdventureEnemyBoardPrompt({
                gameTitle: spec.meta.title,
                tagline: spec.meta.tagline,
                concepts,
                colors,
              });
              const pipelineFingerprint = JSON.stringify({
                promptVersions: {
                  board: ADVENTURE_ENEMY_BOARD_PROMPT_VERSION,
                  judge: ADVENTURE_ENEMY_JUDGE_PROMPT_VERSION,
                },
                concepts,
                colors,
              });
              const pipelineSha = imagePromptHash(pipelineFingerprint, keyArt);
              const cached = assetWorkspace.load(
                ADVENTURE_ENEMY_ATLAS_ROLE,
                ADVENTURE_ENEMY_PIPELINE_PROMPT_VERSION,
                pipelineSha,
              );
              if (cached) {
                try {
                  await validateGeneratedAdventureEnemyAtlas(cached);
                  adventureEnemyArtStatus = {
                    mode: 'generated',
                    attempted: true,
                    roles: [...GENERATED_ADVENTURE_ENEMIES],
                  };
                  emit('building-assets', 'Restored the generated Adventure enemy cast');
                  return;
                } catch {
                  await assetWorkspace.discard([ADVENTURE_ENEMY_ATLAS_ROLE]);
                }
              }

              try {
                let rawBoard = assetWorkspace.loadPrivate(
                  'adventureEnemyBoard',
                  ADVENTURE_ENEMY_BOARD_PROMPT_VERSION,
                  pipelineSha,
                );
                if (rawBoard) {
                  emit('building-assets', 'Resuming the Adventure enemy cast review');
                } else {
                  emit(
                    'building-assets',
                    'Painting two candidates for all five Adventure enemies in one board…',
                  );
                  rawBoard = await callImage({
                    role: 'adventure-enemy-board',
                    label: 'Adventure enemy candidate board',
                    prompt: boardPrompt,
                    reference: keyArt,
                    size: '1024x1024',
                  });
                  await assetWorkspace.storePrivate(
                    'adventureEnemyBoard',
                    rawBoard,
                    ADVENTURE_ENEMY_BOARD_PROMPT_VERSION,
                    pipelineSha,
                  );
                }

                const split = await splitGeneratedAdventureEnemyBoard(rawBoard);
                split.failures.forEach(({ id }) =>
                  validationFailure(`adventure-enemy-board-${id}`),
                );
                const candidates: AdventureEnemyCandidate[] = [...split.candidates];
                const missingRoles = GENERATED_ADVENTURE_ENEMIES.filter(
                  (role) => !candidates.some((candidate) => candidate.role === role),
                );
                const repairStarted = Date.now();
                let replacementFailures: { id: string; reason: string }[] = [];
                if (missingRoles.length) {
                  emit(
                    'building-assets',
                    `Repainting ${missingRoles.join(', ')} as ${ADVENTURE_ENEMY_REPLACEMENTS_PER_ROLE} isolated candidates each…`,
                  );
                  const replaced = await replaceMissingBoardRoles({
                    kind: 'adventure-enemy',
                    label: 'Adventure enemy',
                    missing: missingRoles,
                    failures: split.failures,
                    perRole: ADVENTURE_ENEMY_REPLACEMENTS_PER_ROLE,
                    promptVersion: ADVENTURE_ENEMY_REPLACEMENT_PROMPT_VERSION,
                    reference: keyArt,
                    privateRole: (role, variant) =>
                      ADVENTURE_ENEMY_REPLACEMENT_ASSET_ROLES[role][variant]!,
                    prompt: (role, variant, correction) =>
                      buildAdventureEnemyReplacementPrompt({
                        gameTitle: spec.meta.title,
                        tagline: spec.meta.tagline,
                        concepts,
                        colors,
                        role,
                        variant,
                        correction,
                      }),
                    process: async (raw, role, id): Promise<AdventureEnemyCandidate> => {
                      const processed = await processAdventureEnemyCandidate(raw, role);
                      return { id, role, png: processed.png, metrics: processed.metrics };
                    },
                  });
                  candidates.push(...replaced.candidates);
                  replacementFailures = replaced.failures;
                }
                const unresolved = GENERATED_ADVENTURE_ENEMIES.filter(
                  (role) => !candidates.some((candidate) => candidate.role === role),
                );
                if (split.failures.length || missingRoles.length) {
                  recordEarlyRepairEvent(
                    'entities',
                    missingRoles.length
                      ? 'adventure-enemy-role-replacement'
                      : 'adventure-enemy-cell-rejects',
                    boardRejectionDiagnostics('adventure-enemy', split.failures),
                    boardRejectionDiagnostics('adventure-enemy', replacementFailures),
                    repairStarted,
                    unresolved.length ? 'failed' : missingRoles.length ? 'fixed' : 'noted',
                  );
                }
                if (unresolved.length) {
                  await assetWorkspace.discardPrivate('adventureEnemyBoard');
                  throw new PipelineError(
                    'image-invalid',
                    `Adventure enemy cast has no valid ${unresolved.join(', ')} after ${ADVENTURE_ENEMY_REPLACEMENTS_PER_ROLE} isolated replacements`,
                    'building-assets',
                  );
                }

                const descriptors = candidates.map(({ id, role }) => ({ id, role }));
                const reviewBoard = await buildAdventureEnemyJudgeBoard({
                  keyArt,
                  candidates,
                });
                const mockDecision = {
                  candidateReviews: descriptors.map(({ id, role }) => ({
                    id,
                    role,
                    scores: {
                      conceptMatch: 5,
                      castCohesion: 5,
                      silhouette: 5,
                      roleReadability: 5,
                      technical: 5,
                    },
                    issues: [],
                    summary: 'Mock coherent Adventure enemy candidate.',
                  })),
                  selections: GENERATED_ADVENTURE_ENEMIES.map((role) => ({
                    role,
                    candidateId: descriptors.find((candidate) => candidate.role === role)!.id,
                    confidence: 1,
                    rationale: 'Mock selection.',
                  })),
                  castSummary: 'Mock coherent cast.',
                };
                let rawDecision: unknown = mockDecision;
                if (!mockImages) {
                  rawDecision = await callLlm(
                    'review',
                    {
                      ...buildAdventureEnemyJudgePrompt(descriptors, concepts),
                      jsonSchema: buildAdventureEnemyJudgeSchema(descriptors),
                      maxTokens: 2800,
                      timeoutMs: 120_000,
                    },
                    {
                      stage: 'building-assets',
                      label: 'Muse selected the Adventure enemy cast',
                      image: reviewBoard,
                      reasoningEffort: 'low',
                    },
                  );
                }
                const decision = normalizeAdventureEnemyJudgeDecision(rawDecision, descriptors);
                const selected = Object.fromEntries(
                  GENERATED_ADVENTURE_ENEMIES.map((role) => {
                    const requested = decision.selections.find(
                      (selection) => selection.role === role,
                    )?.candidateId;
                    const id =
                      requested ?? bestAdventureEnemyCandidateId(role, decision) ?? undefined;
                    const candidate = candidates.find(
                      (entry) => entry.role === role && entry.id === id,
                    );
                    if (!candidate) {
                      throw new Error(`Muse did not select a valid ${role} candidate`);
                    }
                    return [role, candidate.png];
                  }),
                ) as Record<GeneratedAdventureEnemy, Buffer>;
                const atlas = await buildGeneratedAdventureEnemyAtlas(selected);
                await assetWorkspace.store(
                  ADVENTURE_ENEMY_ATLAS_ROLE,
                  atlas,
                  ADVENTURE_ENEMY_PIPELINE_PROMPT_VERSION,
                  pipelineSha,
                );
                await assetWorkspace.discardPrivate('adventureEnemyBoard');
                adventureEnemyArtStatus = {
                  mode: 'generated',
                  attempted: true,
                  roles: [...GENERATED_ADVENTURE_ENEMIES],
                };
                emit('building-assets', 'Finished the generated Adventure enemy cast');
              } catch (error) {
                throwIfSuspended(error);
                if (
                  abort.signal.aborted ||
                  error instanceof PipelineError ||
                  error instanceof GeneratedAssetStorageError
                ) {
                  throw error;
                }
                throw new PipelineError(
                  'image-invalid',
                  `Adventure enemy cast failed validation: ${error instanceof Error ? error.message.slice(0, 240) : String(error).slice(0, 240)}`,
                  'building-assets',
                );
              }
            })
          : Promise.resolve();

      let adventureObjectArtStatus: GameMetaFile['adventureObjectArt'];
      const adventureObjectTask =
        spec.archetype === 'adventure' && !adventure2Work
          ? keyArtTask.then(async (keyArt): Promise<void> => {
              const colors = spec.palette
                .filter((hex) => {
                  const r = Number.parseInt(hex.slice(1, 3), 16);
                  const g = Number.parseInt(hex.slice(3, 5), 16);
                  const b = Number.parseInt(hex.slice(5, 7), 16);
                  return !(g > r * 1.15 && g > b * 1.15);
                })
                .join(', ');
              const promptOptions: AdventureObjectPromptOptions = {
                gameTitle: spec.meta.title,
                tagline: spec.meta.tagline,
                keyConcept:
                  design.cast.find((member) => member.role === 'key')?.concept ??
                  `a signature gate-opening relic or credential specific to ${spec.meta.title}`,
                itemName: spec.combatKit.secondary.name,
                itemConcept: spec.combatKit.secondary.visualConcept,
                npcConcept:
                  design.cast.find((member) => member.role === 'npc')?.concept ??
                  'a friendly guide, keeper, survivor, technician, or witness native to this world',
                secondaryBehavior: spec.combatKit.secondary.behavior,
                colors,
              };
              const boardPrompt = buildAdventureObjectBoardPrompt(promptOptions);
              const pipelineFingerprint = JSON.stringify({
                promptVersions: {
                  board: ADVENTURE_OBJECT_BOARD_PROMPT_VERSION,
                  judge: ADVENTURE_OBJECT_JUDGE_PROMPT_VERSION,
                },
                promptOptions,
              });
              const pipelineSha = imagePromptHash(pipelineFingerprint, keyArt);
              const cached = assetWorkspace.load(
                ADVENTURE_OBJECT_ATLAS_ROLE,
                ADVENTURE_OBJECT_PIPELINE_PROMPT_VERSION,
                pipelineSha,
              );
              if (cached) {
                try {
                  await validateGeneratedAdventureObjectAtlas(cached);
                  adventureObjectArtStatus = {
                    mode: 'generated',
                    attempted: true,
                    roles: [...GENERATED_ADVENTURE_OBJECTS],
                  };
                  emit('building-assets', 'Restored the themed Adventure gameplay objects');
                  return;
                } catch {
                  await assetWorkspace.discard([ADVENTURE_OBJECT_ATLAS_ROLE]);
                }
              }

              try {
                let rawBoard = assetWorkspace.loadPrivate(
                  'adventureObjectBoard',
                  ADVENTURE_OBJECT_BOARD_PROMPT_VERSION,
                  pipelineSha,
                );
                if (rawBoard) {
                  emit('building-assets', 'Resuming the Adventure gameplay-object review');
                } else {
                  emit(
                    'building-assets',
                    'Painting themed keys, equipment, NPCs, fixtures, and active-item candidates in one board…',
                  );
                  rawBoard = await callImage({
                    role: 'adventure-object-board',
                    label: 'Adventure themed gameplay-object board',
                    prompt: boardPrompt,
                    reference: keyArt,
                    size: '1024x1024',
                  });
                  await assetWorkspace.storePrivate(
                    'adventureObjectBoard',
                    rawBoard,
                    ADVENTURE_OBJECT_BOARD_PROMPT_VERSION,
                    pipelineSha,
                  );
                }

                const split = await splitGeneratedAdventureObjectBoard(rawBoard);
                split.failures.forEach(({ id }) =>
                  validationFailure(`adventure-object-board-${id}`),
                );
                const candidates: AdventureObjectCandidate[] = [...split.candidates];
                const isMissing = (role: GeneratedAdventureObject) =>
                  role !== 'npc' && !candidates.some((candidate) => candidate.role === role);
                const replaceable = REPLACEABLE_ADVENTURE_OBJECTS.filter(isMissing);
                const repairStarted = Date.now();
                let replacementFailures: { id: string; reason: string }[] = [];
                if (replaceable.length) {
                  emit(
                    'building-assets',
                    `Repainting ${replaceable.join(', ')} as ${ADVENTURE_OBJECT_REPLACEMENTS_PER_ROLE} isolated candidates each…`,
                  );
                  const replaced = await replaceMissingBoardRoles({
                    kind: 'adventure-object',
                    label: 'Adventure object',
                    missing: replaceable,
                    failures: split.failures.filter(
                      (failure): failure is typeof failure & { role: ReplaceableAdventureObject } =>
                        (REPLACEABLE_ADVENTURE_OBJECTS as readonly string[]).includes(failure.role),
                    ),
                    perRole: ADVENTURE_OBJECT_REPLACEMENTS_PER_ROLE,
                    promptVersion: ADVENTURE_OBJECT_REPLACEMENT_PROMPT_VERSION,
                    reference: keyArt,
                    privateRole: (role, variant) =>
                      ADVENTURE_OBJECT_REPLACEMENT_ASSET_ROLES[role][variant]!,
                    prompt: (role, variant, correction) =>
                      buildAdventureObjectReplacementPrompt({
                        ...promptOptions,
                        role,
                        variant,
                        correction,
                      }),
                    process: async (raw, role, id): Promise<AdventureObjectCandidate> => {
                      const processed = await processAdventureObject(raw, role);
                      return { id, role, png: processed.png, metrics: processed.metrics };
                    },
                  });
                  candidates.push(...replaced.candidates);
                  replacementFailures = replaced.failures;
                }
                // Pressure-plate states stay a matched pair from one board, so a
                // missing state still fails rather than pairing mismatched art.
                const unresolved = GENERATED_ADVENTURE_OBJECTS.filter(isMissing);
                if (split.failures.length || replaceable.length) {
                  recordEarlyRepairEvent(
                    'entities',
                    replaceable.length
                      ? 'adventure-object-role-replacement'
                      : 'adventure-object-cell-rejects',
                    boardRejectionDiagnostics('adventure-object', split.failures),
                    boardRejectionDiagnostics('adventure-object', replacementFailures),
                    repairStarted,
                    unresolved.length ? 'failed' : replaceable.length ? 'fixed' : 'noted',
                  );
                }
                if (unresolved.length) {
                  await assetWorkspace.discardPrivate('adventureObjectBoard');
                  throw new PipelineError(
                    'image-invalid',
                    `Adventure gameplay objects have no valid ${unresolved.join(', ')}`,
                    'building-assets',
                  );
                }

                const hero = await adventureIdentityTask;
                if (!hero) throw new Error('NPC review requires the selected Adventure hero');
                const descriptors = candidates.map(({ id, role }) => ({ id, role }));
                const reviewBoard = await buildAdventureObjectJudgeBoard({
                  keyArt,
                  hero,
                  candidates,
                });
                const mockDecision = {
                  candidateReviews: descriptors.map(({ id, role }) => ({
                    id,
                    role,
                    scores: {
                      conceptMatch: 5,
                      worldStyle: 5,
                      silhouette: 5,
                      gameplayReadability: 5,
                      technical: 5,
                    },
                    npcComplete: role === 'npc' ? true : null,
                    issues: [],
                    summary: 'Mock themed Adventure gameplay object.',
                  })),
                  selections: GENERATED_ADVENTURE_OBJECTS.map((role) => ({
                    role,
                    candidateId: descriptors.find((candidate) => candidate.role === role)?.id ?? '',
                    confidence: 1,
                    rationale: 'Mock selection.',
                  })),
                  setSummary: 'Mock coherent gameplay-object set.',
                };
                let rawDecision: unknown = mockDecision;
                if (!mockImages) {
                  rawDecision = await callLlm(
                    'review',
                    {
                      ...buildAdventureObjectJudgePrompt(descriptors, promptOptions),
                      jsonSchema: buildAdventureObjectJudgeSchema(descriptors),
                      maxTokens: 3200,
                      timeoutMs: 120_000,
                    },
                    {
                      stage: 'building-assets',
                      label: 'Muse selected the themed Adventure gameplay objects',
                      image: reviewBoard,
                      reasoningEffort: 'low',
                    },
                  );
                }
                const decision = normalizeAdventureObjectJudgeDecision(rawDecision, descriptors);
                const npc = await ensureAdventureNpc({
                  candidates,
                  decision,
                  keyArt,
                  hero,
                  promptOptions,
                  cache: new ArtifactCache(join(this.files.checkpointsDir, jobId, 'adventure-npc')),
                  attempt: job.attempt,
                  generate: (id, prompt, reference) => {
                    emit(
                      'building-assets',
                      'Repainting the NPC as a complete standing world character…',
                    );
                    return callImage({
                      role: `adventure-${id}`,
                      label: 'Adventure NPC full-body repair',
                      prompt,
                      reference,
                      size: '1024x1024',
                    });
                  },
                  review: (prompt, jsonSchema, image) =>
                    callLlm(
                      'review',
                      { ...prompt, jsonSchema, maxTokens: 1500, timeoutMs: 120_000 },
                      {
                        stage: 'building-assets',
                        label: 'Checking NPC body, camera and world style',
                        image,
                        reasoningEffort: 'low',
                      },
                    ),
                  leastBad: () => emit('building-assets', 'Muse kept the closest NPC design'),
                });
                const selected = Object.fromEntries(
                  GENERATED_ADVENTURE_OBJECTS.map((role) => {
                    if (role === 'npc') return [role, npc];
                    const requested = decision.selections.find(
                      (selection) => selection.role === role,
                    )?.candidateId;
                    const id =
                      requested ?? bestAdventureObjectCandidateId(role, decision) ?? undefined;
                    const candidate = candidates.find(
                      (entry) => entry.role === role && entry.id === id,
                    );
                    if (!candidate) {
                      throw new Error(`Muse did not select a valid ${role} candidate`);
                    }
                    return [role, candidate.png];
                  }),
                ) as Record<GeneratedAdventureObject, Buffer>;
                const atlas = await buildGeneratedAdventureObjectAtlas(selected);
                await assetWorkspace.store(
                  ADVENTURE_OBJECT_ATLAS_ROLE,
                  atlas,
                  ADVENTURE_OBJECT_PIPELINE_PROMPT_VERSION,
                  pipelineSha,
                );
                await assetWorkspace.discardPrivate('adventureObjectBoard');
                adventureObjectArtStatus = {
                  mode: 'generated',
                  attempted: true,
                  roles: [...GENERATED_ADVENTURE_OBJECTS],
                };
                emit('building-assets', 'Finished the themed Adventure gameplay objects');
              } catch (error) {
                throwIfSuspended(error);
                if (
                  abort.signal.aborted ||
                  error instanceof PipelineError ||
                  error instanceof GeneratedAssetStorageError
                ) {
                  throw error;
                }
                throw new PipelineError(
                  'image-invalid',
                  `Adventure gameplay-object set failed validation: ${error instanceof Error ? error.message.slice(0, 240) : String(error).slice(0, 240)}`,
                  'building-assets',
                );
              }
            })
          : Promise.resolve();

      let adventureBossArtStatus: GameMetaFile['adventureBossArt'] =
        spec.archetype === 'adventure' && !adventure2Work
          ? {
              mode: 'procedural',
              attempted: true,
              reason: 'Generated Adventure boss art did not complete',
            }
          : undefined;
      const adventureBossTask =
        spec.archetype === 'adventure' && !adventure2Work
          ? storyAssets.boss.then(async (storyBoss): Promise<void> => {
              const generationStarted = Date.now();
              const colors = spec.palette
                .filter((hex) => {
                  const r = Number.parseInt(hex.slice(1, 3), 16);
                  const g = Number.parseInt(hex.slice(3, 5), 16);
                  const b = Number.parseInt(hex.slice(5, 7), 16);
                  return !(g > r * 1.15 && g > b * 1.15);
                })
                .join(', ');
              try {
                const pipelineFingerprint = JSON.stringify({
                  promptVersions: {
                    board: ADVENTURE_BOSS_PROMPT_VERSION,
                    retry: ADVENTURE_BOSS_RETRY_PROMPT_VERSION,
                    judge: ADVENTURE_BOSS_JUDGE_PROMPT_VERSION,
                  },
                  bossName: spec.boss.name,
                  bossIntro: spec.story.bossIntro,
                  colors,
                });
                const pipelineSha = imagePromptHash(pipelineFingerprint, storyBoss);
                const cached = assetWorkspace.load(
                  ADVENTURE_BOSS_ROLE,
                  ADVENTURE_BOSS_PIPELINE_PROMPT_VERSION,
                  pipelineSha,
                );
                if (cached) {
                  adventureBossArtStatus = { mode: 'generated', attempted: true };
                  emit('building-assets', 'Restored the selected Adventure boss');
                  return;
                }

                emit('building-assets', 'Painting four Adventure boss candidates in one board…');
                const rawBoard = await callImage({
                  role: 'adventure-boss-board',
                  label: 'Adventure boss candidate board',
                  prompt: buildAdventureBossBoardPrompt({
                    bossName: spec.boss.name,
                    bossIntro: spec.story.bossIntro,
                    colors,
                  }),
                  reference: storyBoss,
                  size: '1024x1024',
                });
                let candidates: AdventureBossCandidate[] = [];
                let failures: Awaited<
                  ReturnType<typeof splitGeneratedAdventureBossBoard>
                >['failures'] = [];
                try {
                  const split = await splitGeneratedAdventureBossBoard(rawBoard);
                  candidates = split.candidates;
                  failures = split.failures;
                } catch (error) {
                  throwIfSuspended(error);
                  failures = [
                    {
                      id: 'B1',
                      reason: error instanceof Error ? error.message : String(error),
                    },
                  ];
                }
                failures.forEach(({ id }) => validationFailure(`adventure-boss-board-${id}`));

                if (candidates.length === 0) {
                  emit(
                    'building-assets',
                    'The Adventure boss board had no usable cells; repainting one isolated candidate…',
                  );
                  const retryRaw = await callImage({
                    role: 'adventure-boss-retry',
                    label: 'Adventure boss isolated retry',
                    prompt: buildAdventureBossRetryPrompt({
                      bossName: spec.boss.name,
                      bossIntro: spec.story.bossIntro,
                      colors,
                      failures,
                    }),
                    reference: storyBoss,
                    size: '1024x1024',
                  });
                  try {
                    let processed;
                    try {
                      processed = await processGeneratedAdventureBoss(retryRaw);
                    } catch (initialError) {
                      throwIfSuspended(initialError);
                      const recovery = await recoverGeneratedPlatformerGreenPanel(retryRaw);
                      if (!recovery.recovered) throw initialError;
                      processed = await processGeneratedAdventureBoss(recovery.image);
                    }
                    candidates.push({ id: 'R1', png: processed.png, metrics: processed.metrics });
                  } catch (error) {
                    throwIfSuspended(error);
                    validationFailure('adventure-boss-retry');
                    throw new Error(
                      `isolated Adventure boss retry failed validation: ${error instanceof Error ? error.message : String(error)}`,
                    );
                  }
                }

                const descriptors = candidates.map(({ id }) => ({ id }));
                const reviewBoard = await buildAdventureBossJudgeBoard({
                  storyBoss,
                  candidates,
                });
                const judgePrompt = buildAdventureBossJudgePrompt(descriptors);
                const mockDecision = {
                  candidateReviews: descriptors.map(({ id }) => ({
                    id,
                    scores: {
                      villainMatch: 5,
                      silhouette: 5,
                      camera: 5,
                      technical: 5,
                      gameplayReadability: 5,
                    },
                    issues: [],
                    summary: 'Mock story-faithful Adventure boss candidate.',
                  })),
                  selection: {
                    candidateId: descriptors[0]!.id,
                    confidence: 1,
                    rationale: 'Mock selection.',
                  },
                };
                let rawDecision: unknown = mockDecision;
                if (!mockImages) {
                  try {
                    rawDecision = await callLlm(
                      'review',
                      {
                        ...judgePrompt,
                        jsonSchema: buildAdventureBossJudgeSchema(descriptors),
                        maxTokens: 1800,
                        timeoutMs: 120_000,
                      },
                      {
                        stage: 'building-assets',
                        label: 'Muse selected the Adventure finale boss',
                        image: reviewBoard,
                        reasoningEffort: 'low',
                      },
                    );
                  } catch (error) {
                    throwIfSuspended(error);
                    if (abort.signal.aborted) throw error;
                    throw new Error(
                      `Adventure boss art review failed: ${error instanceof Error ? error.message : String(error)}`,
                    );
                  }
                }
                const decision = normalizeAdventureBossJudgeDecision(rawDecision, descriptors);
                const selectedId =
                  decision.selection.candidateId || bestAdventureBossCandidateId(decision);
                const selected = candidates.find(({ id }) => id === selectedId) ?? candidates[0]!;
                await assetWorkspace.store(
                  ADVENTURE_BOSS_ROLE,
                  selected.png,
                  ADVENTURE_BOSS_PIPELINE_PROMPT_VERSION,
                  pipelineSha,
                );
                adventureBossArtStatus = { mode: 'generated', attempted: true };
                emit(
                  'building-assets',
                  `Muse selected ${selected.id} as the Adventure finale boss`,
                );
              } catch (error) {
                throwIfSuspended(error);
                if (
                  abort.signal.aborted ||
                  error instanceof GeneratedAssetStorageError ||
                  (error instanceof PipelineError && !isOptionalGeneratedArtProviderFailure(error))
                ) {
                  throw error;
                }
                await assetWorkspace.discard([ADVENTURE_BOSS_ROLE]);
                const reason =
                  error instanceof Error
                    ? error.message.slice(0, 240)
                    : 'Generated Adventure boss failed validation';
                adventureBossArtStatus = { mode: 'procedural', attempted: true, reason };
                recordEarlyRepairEvent(
                  'entities',
                  'adventure-boss-art-fallback',
                  [
                    {
                      code: 'ADVENTURE_BOSS_ART_FALLBACK',
                      path: '/assets/adventure-boss',
                      message: reason,
                    },
                  ],
                  [],
                  generationStarted,
                  'downgraded',
                );
                emit(
                  'building-assets',
                  `Generated Adventure boss was unavailable; using the library boss (${reason.slice(0, 120)})`,
                );
              }
            })
          : Promise.resolve();

      let hshooterBossArtStatus: GameMetaFile['hshooterBossArt'];
      const hshooterBossTask =
        spec.archetype === 'hshooter' && !hshooter2Work
          ? storyAssets.boss.then(async (storyBoss): Promise<void> => {
              const colors = spec.palette
                .filter((hex) => {
                  const r = Number.parseInt(hex.slice(1, 3), 16);
                  const g = Number.parseInt(hex.slice(3, 5), 16);
                  const b = Number.parseInt(hex.slice(5, 7), 16);
                  return !(g > r * 1.15 && g > b * 1.15);
                })
                .join(', ');
              try {
                const pipelineFingerprint = JSON.stringify({
                  promptVersions: {
                    candidate: HSHOOTER_BOSS_PROMPT_VERSION,
                    judge: HSHOOTER_BOSS_JUDGE_PROMPT_VERSION,
                  },
                  bossName: spec.boss.name,
                  bossIntro: spec.story.bossIntro,
                  colors,
                });
                const pipelineSha = imagePromptHash(pipelineFingerprint, storyBoss);
                const cached = assetWorkspace.load(
                  'hshooterBoss',
                  HSHOOTER_BOSS_PIPELINE_PROMPT_VERSION,
                  pipelineSha,
                );
                if (cached) {
                  hshooterBossArtStatus = { mode: 'generated', attempted: true };
                  emit('building-assets', 'Restored the selected H-scroll boss');
                  return;
                }

                interface BossCandidate {
                  id: string;
                  png: Buffer;
                }
                const generateBossCandidateUncached = async (
                  index: number,
                  retryGuidance = '',
                ): Promise<BossCandidate | null> => {
                  const id = `B${index}`;
                  let raw: Buffer;
                  try {
                    raw = await callImage({
                      role: `hshooter-boss-${id}`,
                      label: `H-scroll boss candidate ${id}`,
                      prompt: buildHShooterBossCandidatePrompt({
                        bossName: spec.boss.name,
                        bossIntro: spec.story.bossIntro,
                        colors,
                        candidateId: id,
                        ...(retryGuidance ? { retryGuidance } : {}),
                      }),
                      reference: storyBoss,
                      size: '1536x1024',
                    });
                  } catch (error) {
                    throwIfSuspended(error);
                    if (!isOptionalGeneratedArtProviderFailure(error)) throw error;
                    validationFailure(`hshooter-boss-${id}`);
                    emit(
                      'building-assets',
                      `H-scroll boss candidate ${id} was unavailable; continuing…`,
                    );
                    return null;
                  }
                  try {
                    const processed = await processGeneratedHShooterBoss(raw);
                    return { id, png: processed.png };
                  } catch {
                    validationFailure(`hshooter-boss-${id}`);
                    emit(
                      'building-assets',
                      `H-scroll boss candidate ${id} failed local sprite validation`,
                    );
                    return null;
                  }
                };
                const generateBossCandidate = (
                  ...args: Parameters<typeof generateBossCandidateUncached>
                ) =>
                  assetArtifacts.getOrCompute(
                    JSON.stringify(['hshooter-boss-candidate-v1', job.attempt, pipelineSha, args]),
                    () => generateBossCandidateUncached(...args),
                  );
                emit('building-assets', 'Painting three H-scroll boss candidates…');
                let candidates = (
                  await settleAll([1, 2, 3].map((index) => generateBossCandidate(index)))
                ).filter((candidate): candidate is BossCandidate => candidate !== null);
                if (candidates.length === 0) {
                  emit(
                    'building-assets',
                    'The first boss pool was mechanically unusable; painting three replacements…',
                  );
                  candidates = (
                    await settleAll(
                      [4, 5, 6].map((index) =>
                        generateBossCandidate(
                          index,
                          'Return one complete, uncropped, broad LEFT-facing boss with a single cohesive body and a perfectly flat green background',
                        ),
                      ),
                    )
                  ).filter((candidate): candidate is BossCandidate => candidate !== null);
                }
                if (candidates.length === 0) {
                  throw new Error(
                    'both generated H-scroll boss candidate pools failed mechanical validation',
                  );
                }

                const descriptors: PlatformerBossCandidateDescriptor[] = candidates.map(
                  ({ id }) => ({ id }),
                );
                const board = await buildPlatformerBossJudgeBoard({
                  storyBoss,
                  candidates: candidates.map(({ id, png: processed }) => ({ id, processed })),
                });
                const mockDecision = {
                  candidateReviews: descriptors.map(({ id }) => ({
                    id,
                    scores: {
                      villainMatch: 5,
                      silhouette: 5,
                      pose: 5,
                      technical: 5,
                      gameplayReadability: 5,
                    },
                    issues: [],
                    summary: 'Mock story-faithful H-scroll boss candidate.',
                  })),
                  selection: {
                    candidateId: descriptors[0]!.id,
                    confidence: 1,
                    rationale: 'Mock selection.',
                  },
                };
                let rawDecision: unknown = mockDecision;
                if (!mockImages) {
                  try {
                    rawDecision = await callLlm(
                      'review',
                      {
                        ...buildHShooterBossJudgePrompt(descriptors.map(({ id }) => id)),
                        jsonSchema: buildPlatformerBossJudgeSchema(descriptors),
                        maxTokens: 2200,
                        timeoutMs: 120_000,
                      },
                      {
                        stage: 'building-assets',
                        label: 'Muse selected the signature H-scroll boss',
                        image: board,
                        reasoningEffort: 'low',
                      },
                    );
                  } catch (error) {
                    throwIfSuspended(error);
                    if (abort.signal.aborted) throw error;
                    throw new Error(
                      `H-scroll boss art review failed: ${error instanceof Error ? error.message : String(error)}`,
                    );
                  }
                }
                const decision = normalizePlatformerBossJudgeDecision(rawDecision, descriptors);
                const selectedId =
                  decision.selection.candidateId || bestPlatformerBossCandidateId(decision);
                const selected = candidates.find(({ id }) => id === selectedId) ?? candidates[0]!;
                await assetWorkspace.store(
                  'hshooterBoss',
                  selected.png,
                  HSHOOTER_BOSS_PIPELINE_PROMPT_VERSION,
                  pipelineSha,
                );
                hshooterBossArtStatus = { mode: 'generated', attempted: true };
                emit('building-assets', `Muse selected ${selected.id} as the H-scroll boss`);
              } catch (error) {
                throwIfSuspended(error);
                if (
                  abort.signal.aborted ||
                  error instanceof GeneratedAssetStorageError ||
                  (error instanceof PipelineError && !isOptionalGeneratedArtProviderFailure(error))
                ) {
                  throw error;
                }
                await assetWorkspace.discard(['hshooterBoss']);
                const reason =
                  error instanceof Error
                    ? error.message.slice(0, 240)
                    : 'Generated H-scroll boss failed validation';
                emit(
                  'building-assets',
                  `Required H-scroll boss art did not pass; stopping generation (${reason.slice(0, 120)})`,
                );
                throw new PipelineError(
                  'image-invalid',
                  `Required H-scroll boss art failed: ${reason}`,
                  'building-assets',
                );
              }
            })
          : Promise.resolve();

      let hshooterEnemyArtStatus: GameMetaFile['hshooterEnemyArt'];
      const hshooterEnemyTask =
        spec.archetype === 'hshooter' && !hshooter2Work
          ? keyArtTask.then(async (keyArt): Promise<void> => {
              const colors = spec.palette
                .filter((hex) => {
                  const r = Number.parseInt(hex.slice(1, 3), 16);
                  const g = Number.parseInt(hex.slice(3, 5), 16);
                  const b = Number.parseInt(hex.slice(5, 7), 16);
                  return !(g > r * 1.15 && g > b * 1.15);
                })
                .join(', ');
              const fallbackConcepts: Record<GeneratedHShooterEnemy, string> = {
                popcorn: 'a small disposable scout native to the hostile faction',
                weaver: 'a slim agile enemy that darts through the flight lane',
                tank: 'a broad slow armored ordinary war machine or creature',
                turret: 'a surface-mounted gun native to the stage architecture',
                kamikaze: 'a pointed high-speed impact attacker',
              };
              const concepts = Object.fromEntries(
                GENERATED_HSHOOTER_ENEMIES.map((role) => [
                  role,
                  design.cast.find((member) => member.role === role)?.concept ??
                    fallbackConcepts[role],
                ]),
              ) as Record<GeneratedHShooterEnemy, string>;
              const promptOptions = {
                gameTitle: spec.meta.title,
                tagline: spec.meta.tagline,
                concepts,
                colors,
              };
              const boardPrompt = buildHShooterEnemyBoardPrompt(promptOptions);
              const pipelineFingerprint = JSON.stringify({
                promptVersions: {
                  board: HSHOOTER_ENEMY_BOARD_PROMPT_VERSION,
                  replacement: HSHOOTER_ENEMY_REPLACEMENT_PROMPT_VERSION,
                  judge: HSHOOTER_ENEMY_JUDGE_PROMPT_VERSION,
                },
                concepts,
                colors,
              });
              const pipelineSha = imagePromptHash(pipelineFingerprint, keyArt);
              const cached = assetWorkspace.load(
                HSHOOTER_ENEMY_ATLAS_ROLE,
                HSHOOTER_ENEMY_PIPELINE_PROMPT_VERSION,
                pipelineSha,
              );
              if (cached) {
                try {
                  await validateGeneratedHShooterEnemyAtlas(cached);
                  spec.hshooterEnemyArtVersion = 1;
                  hshooterEnemyArtStatus = {
                    mode: 'generated',
                    attempted: true,
                    roles: [...GENERATED_HSHOOTER_ENEMIES],
                  };
                  emit('building-assets', 'Restored the generated H-scroll enemy cast');
                  return;
                } catch {
                  await assetWorkspace.discard([HSHOOTER_ENEMY_ATLAS_ROLE]);
                }
              }

              try {
                let rawBoard = assetWorkspace.loadPrivate(
                  'hshooterEnemyBoard',
                  HSHOOTER_ENEMY_BOARD_PROMPT_VERSION,
                  pipelineSha,
                );
                if (rawBoard) {
                  emit('building-assets', 'Resuming the H-scroll enemy cast review');
                } else {
                  emit(
                    'building-assets',
                    'Painting two candidates for all five H-scroll enemies in one board…',
                  );
                  rawBoard = await callImage({
                    role: 'hshooter-enemy-board',
                    label: 'H-scroll enemy candidate board',
                    prompt: boardPrompt,
                    reference: keyArt,
                    size: '1024x1024',
                  });
                  await assetWorkspace.storePrivate(
                    'hshooterEnemyBoard',
                    rawBoard,
                    HSHOOTER_ENEMY_BOARD_PROMPT_VERSION,
                    pipelineSha,
                  );
                }

                const split = await assetArtifacts.getOrCompute(
                  imagePromptHash(`hshooter-enemy-split-v2:${pipelineSha}`, rawBoard),
                  () => splitGeneratedHShooterEnemyBoard(rawBoard!),
                );
                split.failures.forEach(({ id }) => validationFailure(`hshooter-enemy-board-${id}`));
                const candidates: HShooterEnemyCandidate[] = [...split.candidates];
                // Shape-only misses stay available: once a role's one replacement
                // is spent, the cast judge picks the least bad of them.
                const nearMisses: HShooterEnemyNearMiss[] = [...split.nearMisses];
                const missingRoles = GENERATED_HSHOOTER_ENEMIES.filter(
                  (role) => !candidates.some((candidate) => candidate.role === role),
                );
                if (missingRoles.length) {
                  emit(
                    'building-assets',
                    `Repairing ${missingRoles.join(', ')} with one bounded role-specific replacement each…`,
                  );
                }
                const replacements = await settleAll(
                  missingRoles.map(async (role) => {
                    const privateRole = HSHOOTER_ENEMY_REPLACEMENT_ASSET_ROLES[role];
                    const roleFailures = split.failures
                      .filter((failure) => failure.role === role)
                      .map((failure) => failure.reason)
                      .join('; ');
                    const replacementPrompt = buildHShooterEnemyReplacementPrompt({
                      ...promptOptions,
                      role,
                      correction:
                        roleFailures ||
                        'Return one complete broad silhouette with clean separation from the green background',
                    });
                    const replacementSha = imagePromptHash(replacementPrompt, keyArt);
                    let rawReplacement = assetWorkspace.loadPrivate(
                      privateRole,
                      HSHOOTER_ENEMY_REPLACEMENT_PROMPT_VERSION,
                      replacementSha,
                    );
                    if (!rawReplacement) {
                      rawReplacement = await callImage({
                        role: `hshooter-enemy-replacement-${role}`,
                        label: `H-scroll ${role} replacement`,
                        prompt: replacementPrompt,
                        reference: keyArt,
                        size: '1024x1024',
                      });
                      await assetWorkspace.storePrivate(
                        privateRole,
                        rawReplacement,
                        HSHOOTER_ENEMY_REPLACEMENT_PROMPT_VERSION,
                        replacementSha,
                      );
                    }
                    let replacement: Awaited<ReturnType<typeof processHShooterEnemyCandidate>>;
                    try {
                      replacement = await assetArtifacts.getOrCompute(
                        imagePromptHash(
                          `hshooter-enemy-replacement-v2:${pipelineSha}:${role}`,
                          rawReplacement,
                        ),
                        () => processHShooterEnemyCandidate(rawReplacement!, role),
                      );
                    } catch (error) {
                      throwIfSuspended(error);
                      validationFailure(`hshooter-enemy-replacement-${role}`);
                      if (nearMisses.some((miss) => miss.role === role)) return null;
                      await assetWorkspace.discardPrivate(privateRole);
                      throw new PipelineError(
                        'image-invalid',
                        `Required H-scroll ${role} replacement failed validation: ${error instanceof Error ? error.message : String(error)}`,
                        'building-assets',
                      );
                    }
                    const candidate = {
                      id: `${role}-replacement`,
                      role,
                      png: replacement.processed.png,
                      metrics: replacement.processed.metrics,
                    };
                    if (!replacement.issue) return candidate;
                    validationFailure(`hshooter-enemy-replacement-${role}`);
                    nearMisses.push({ ...candidate, issue: replacement.issue });
                    return null;
                  }),
                );
                candidates.push(
                  ...replacements.filter(
                    (candidate): candidate is HShooterEnemyCandidate => candidate !== null,
                  ),
                );

                // A role's repairs are spent: rather than fail the game, its
                // shape-only misses go to the cast judge, which picks the least bad.
                const leastBadRoles = GENERATED_HSHOOTER_ENEMIES.filter(
                  (role) =>
                    !candidates.some((candidate) => candidate.role === role) &&
                    nearMisses.some((miss) => miss.role === role),
                );
                candidates.push(...nearMisses.filter((miss) => leastBadRoles.includes(miss.role)));
                if (leastBadRoles.length)
                  emit(
                    'building-assets',
                    `Muse is picking the closest ${leastBadRoles.join(', ')} design…`,
                  );
                const unresolved = GENERATED_HSHOOTER_ENEMIES.filter(
                  (role) => !candidates.some((candidate) => candidate.role === role),
                );
                if (unresolved.length) {
                  throw new PipelineError(
                    'image-invalid',
                    `H-scroll enemy cast has no mechanically valid ${unresolved.join(', ')}`,
                    'building-assets',
                  );
                }

                const descriptors = candidates.map(({ id, role }) => ({ id, role }));
                const reviewBoard = await buildHShooterEnemyJudgeBoard({ keyArt, candidates });
                const mockDecision = {
                  candidateReviews: descriptors.map(({ id, role }) => ({
                    id,
                    role,
                    scores: {
                      conceptMatch: 5,
                      castCohesion: 5,
                      silhouette: 5,
                      roleReadability: 5,
                      technical: 5,
                    },
                    issues: [],
                    summary: 'Mock coherent H-scroll enemy candidate.',
                  })),
                  selections: GENERATED_HSHOOTER_ENEMIES.map((role) => ({
                    role,
                    candidateId: descriptors.find((candidate) => candidate.role === role)!.id,
                    confidence: 1,
                    rationale: 'Mock selection.',
                  })),
                  castSummary: 'Mock coherent H-scroll cast.',
                };
                const rawDecision = mockImages
                  ? mockDecision
                  : await callLlm(
                      'review',
                      {
                        ...buildHShooterEnemyJudgePrompt(descriptors, concepts),
                        jsonSchema: buildHShooterEnemyJudgeSchema(descriptors),
                        maxTokens: 2800,
                        timeoutMs: 120_000,
                      },
                      {
                        stage: 'building-assets',
                        label: 'Muse selected the H-scroll enemy cast',
                        image: reviewBoard,
                        reasoningEffort: 'low',
                      },
                    );
                const decision = normalizeHShooterEnemyJudgeDecision(rawDecision, descriptors);
                const selected = Object.fromEntries(
                  GENERATED_HSHOOTER_ENEMIES.map((role) => {
                    const requested = decision.selections.find(
                      (selection) => selection.role === role,
                    )?.candidateId;
                    const id =
                      requested ?? bestHShooterEnemyCandidateId(role, decision) ?? undefined;
                    const candidate = candidates.find(
                      (entry) => entry.role === role && entry.id === id,
                    );
                    if (!candidate)
                      throw new Error(`Muse did not select a valid ${role} candidate`);
                    return [role, candidate.png];
                  }),
                ) as Record<GeneratedHShooterEnemy, Buffer>;
                const atlas = await buildGeneratedHShooterEnemyAtlas(selected);
                await assetWorkspace.store(
                  HSHOOTER_ENEMY_ATLAS_ROLE,
                  atlas,
                  HSHOOTER_ENEMY_PIPELINE_PROMPT_VERSION,
                  pipelineSha,
                );
                await settleAll([
                  assetWorkspace.discardPrivate('hshooterEnemyBoard'),
                  ...GENERATED_HSHOOTER_ENEMIES.map((role) =>
                    assetWorkspace.discardPrivate(HSHOOTER_ENEMY_REPLACEMENT_ASSET_ROLES[role]),
                  ),
                ]);
                spec.hshooterEnemyArtVersion = 1;
                hshooterEnemyArtStatus = {
                  mode: 'generated',
                  attempted: true,
                  roles: [...GENERATED_HSHOOTER_ENEMIES],
                };
                emit('building-assets', 'Finished the generated H-scroll enemy cast');
              } catch (error) {
                throwIfSuspended(error);
                if (
                  abort.signal.aborted ||
                  error instanceof PipelineError ||
                  error instanceof GeneratedAssetStorageError
                ) {
                  throw error;
                }
                throw new PipelineError(
                  'image-invalid',
                  `Required H-scroll enemy cast failed validation: ${error instanceof Error ? error.message.slice(0, 240) : String(error).slice(0, 240)}`,
                  'building-assets',
                );
              }
            })
          : Promise.resolve();

      let shooterBossArtStatus: GameMetaFile['shooterBossArt'];
      const shooterBossTask =
        spec.archetype === 'shooter' && !shooter2Work
          ? storyAssets.boss.then(async (storyBoss): Promise<void> => {
              const colors = spec.palette
                .filter((hex) => {
                  const r = Number.parseInt(hex.slice(1, 3), 16);
                  const g = Number.parseInt(hex.slice(3, 5), 16);
                  const b = Number.parseInt(hex.slice(5, 7), 16);
                  return !(g > r * 1.15 && g > b * 1.15);
                })
                .join(', ');
              try {
                const pipelineFingerprint = JSON.stringify({
                  promptVersions: {
                    candidate: SHOOTER_BOSS_PROMPT_VERSION,
                    judge: SHOOTER_BOSS_JUDGE_PROMPT_VERSION,
                  },
                  bossName: spec.boss.name,
                  bossIntro: spec.story.bossIntro,
                  colors,
                });
                const pipelineSha = imagePromptHash(pipelineFingerprint, storyBoss);
                const cached = assetWorkspace.load(
                  'shooterBoss',
                  SHOOTER_BOSS_PIPELINE_PROMPT_VERSION,
                  pipelineSha,
                );
                if (cached) {
                  shooterBossArtStatus = { mode: 'generated', attempted: true };
                  emit('building-assets', 'Restored the selected vertical-shooter boss');
                  return;
                }

                interface BossCandidate {
                  id: string;
                  png: Buffer;
                }
                const generateBossCandidateUncached = async (
                  index: number,
                  retryGuidance = '',
                ): Promise<BossCandidate | null> => {
                  const id = `B${index}`;
                  let raw: Buffer;
                  try {
                    raw = await callImage({
                      role: `shooter-boss-${id}`,
                      label: `Vertical-shooter boss candidate ${id}`,
                      prompt: buildShooterBossCandidatePrompt({
                        bossName: spec.boss.name,
                        bossIntro: spec.story.bossIntro,
                        colors,
                        candidateId: id,
                        ...(retryGuidance ? { retryGuidance } : {}),
                      }),
                      reference: storyBoss,
                      size: '1024x1536',
                    });
                  } catch (error) {
                    throwIfSuspended(error);
                    if (!isOptionalGeneratedArtProviderFailure(error)) throw error;
                    validationFailure(`shooter-boss-${id}`);
                    emit(
                      'building-assets',
                      `Vertical-shooter boss candidate ${id} was unavailable; continuing…`,
                    );
                    return null;
                  }
                  try {
                    const processed = await processGeneratedShooterBoss(raw);
                    return { id, png: processed.png };
                  } catch {
                    validationFailure(`shooter-boss-${id}`);
                    emit(
                      'building-assets',
                      `Vertical-shooter boss candidate ${id} failed local silhouette validation`,
                    );
                    return null;
                  }
                };
                const generateBossCandidate = (
                  ...args: Parameters<typeof generateBossCandidateUncached>
                ) =>
                  assetArtifacts.getOrCompute(
                    JSON.stringify(['shooter-boss-candidate-v1', job.attempt, pipelineSha, args]),
                    () => generateBossCandidateUncached(...args),
                  );

                emit('building-assets', 'Painting three vertical-shooter boss candidates…');
                let candidates = (
                  await settleAll([1, 2, 3].map((index) => generateBossCandidate(index)))
                ).filter((candidate): candidate is BossCandidate => candidate !== null);
                if (candidates.length === 0) {
                  emit(
                    'building-assets',
                    'The first vertical boss pool was unusable; painting one corrective pool…',
                  );
                  candidates = (
                    await settleAll(
                      [4, 5, 6].map((index) =>
                        generateBossCandidate(
                          index,
                          'Return one complete uncropped tall TOP-DOWN boss with its attack end pointing DOWN and a perfectly flat green background',
                        ),
                      ),
                    )
                  ).filter((candidate): candidate is BossCandidate => candidate !== null);
                }
                if (candidates.length === 0) {
                  throw new Error(
                    'both generated vertical-shooter boss pools failed mechanical validation',
                  );
                }

                const descriptors: PlatformerBossCandidateDescriptor[] = candidates.map(
                  ({ id }) => ({ id }),
                );
                const board = await buildPlatformerBossJudgeBoard({
                  storyBoss,
                  candidates: candidates.map(({ id, png: processed }) => ({ id, processed })),
                });
                const mockDecision = {
                  candidateReviews: descriptors.map(({ id }) => ({
                    id,
                    scores: {
                      villainMatch: 5,
                      silhouette: 5,
                      pose: 5,
                      technical: 5,
                      gameplayReadability: 5,
                    },
                    issues: [],
                    summary: 'Mock story-faithful vertical boss candidate.',
                  })),
                  selection: {
                    candidateId: descriptors[0]!.id,
                    confidence: 1,
                    rationale: 'Mock selection.',
                  },
                };
                const rawDecision = mockImages
                  ? mockDecision
                  : await callLlm(
                      'review',
                      {
                        ...buildShooterBossJudgePrompt(descriptors.map(({ id }) => id)),
                        jsonSchema: buildPlatformerBossJudgeSchema(descriptors),
                        maxTokens: 2200,
                        timeoutMs: 120_000,
                      },
                      {
                        stage: 'building-assets',
                        label: 'Muse selected the signature vertical-shooter boss',
                        image: board,
                        reasoningEffort: 'low',
                      },
                    );
                const decision = normalizePlatformerBossJudgeDecision(rawDecision, descriptors);
                const selectedId =
                  decision.selection.candidateId || bestPlatformerBossCandidateId(decision);
                const selected = candidates.find(({ id }) => id === selectedId) ?? candidates[0]!;
                await assetWorkspace.store(
                  'shooterBoss',
                  selected.png,
                  SHOOTER_BOSS_PIPELINE_PROMPT_VERSION,
                  pipelineSha,
                );
                shooterBossArtStatus = { mode: 'generated', attempted: true };
                emit('building-assets', `Muse selected ${selected.id} as the vertical boss`);
              } catch (error) {
                throwIfSuspended(error);
                if (
                  abort.signal.aborted ||
                  error instanceof GeneratedAssetStorageError ||
                  (error instanceof PipelineError && !isOptionalGeneratedArtProviderFailure(error))
                ) {
                  throw error;
                }
                await assetWorkspace.discard(['shooterBoss']);
                const reason =
                  error instanceof Error
                    ? error.message.slice(0, 240)
                    : 'Generated vertical-shooter boss failed validation';
                throw new PipelineError(
                  'image-invalid',
                  `Required vertical-shooter boss art failed: ${reason}`,
                  'building-assets',
                );
              }
            })
          : Promise.resolve();

      let shooterEnemyArtStatus: GameMetaFile['shooterEnemyArt'];
      const shooterEnemyTask =
        spec.archetype === 'shooter' && !shooter2Work
          ? keyArtTask.then(async (keyArt): Promise<void> => {
              const colors = spec.palette
                .filter((hex) => {
                  const r = Number.parseInt(hex.slice(1, 3), 16);
                  const g = Number.parseInt(hex.slice(3, 5), 16);
                  const b = Number.parseInt(hex.slice(5, 7), 16);
                  return !(g > r * 1.15 && g > b * 1.15);
                })
                .join(', ');
              const fallbackConcepts: Record<GeneratedShooterEnemy, string> = {
                popcorn: 'a small disposable scout native to the hostile faction',
                weaver: 'a slim agile enemy that darts laterally across the flight field',
                tank: 'a broad slow armored ordinary war machine or creature',
                turret: 'a stable free-flying gun platform native to the hostile faction',
                kamikaze: 'a pointed high-speed impact attacker',
              };
              const concepts = Object.fromEntries(
                GENERATED_SHOOTER_ENEMIES.map((role) => [
                  role,
                  design.cast.find((member) => member.role === role)?.concept ??
                    fallbackConcepts[role],
                ]),
              ) as Record<GeneratedShooterEnemy, string>;
              const promptOptions = {
                gameTitle: spec.meta.title,
                tagline: spec.meta.tagline,
                concepts,
                colors,
              };
              const boardPrompt = buildShooterEnemyBoardPrompt(promptOptions);
              const pipelineFingerprint = JSON.stringify({
                promptVersions: {
                  board: SHOOTER_ENEMY_BOARD_PROMPT_VERSION,
                  replacement: SHOOTER_ENEMY_REPLACEMENT_PROMPT_VERSION,
                  judge: SHOOTER_ENEMY_JUDGE_PROMPT_VERSION,
                },
                concepts,
                colors,
              });
              const pipelineSha = imagePromptHash(pipelineFingerprint, keyArt);
              const cached = assetWorkspace.load(
                SHOOTER_ENEMY_ATLAS_ROLE,
                SHOOTER_ENEMY_PIPELINE_PROMPT_VERSION,
                pipelineSha,
              );
              if (cached) {
                try {
                  await validateGeneratedShooterEnemyAtlas(cached);
                  spec.shooterGameplayArtVersion = 1;
                  shooterEnemyArtStatus = {
                    mode: 'generated',
                    attempted: true,
                    roles: [...GENERATED_SHOOTER_ENEMIES],
                  };
                  emit('building-assets', 'Restored the generated vertical enemy cast');
                  return;
                } catch {
                  await assetWorkspace.discard([SHOOTER_ENEMY_ATLAS_ROLE]);
                }
              }

              try {
                let rawBoard = assetWorkspace.loadPrivate(
                  'shooterEnemyBoard',
                  SHOOTER_ENEMY_BOARD_PROMPT_VERSION,
                  pipelineSha,
                );
                if (!rawBoard) {
                  emit(
                    'building-assets',
                    'Painting two candidates for all five vertical-shooter enemies in one board…',
                  );
                  rawBoard = await callImage({
                    role: 'shooter-enemy-board',
                    label: 'Vertical-shooter enemy candidate board',
                    prompt: boardPrompt,
                    reference: keyArt,
                    size: '1024x1024',
                  });
                  await assetWorkspace.storePrivate(
                    'shooterEnemyBoard',
                    rawBoard,
                    SHOOTER_ENEMY_BOARD_PROMPT_VERSION,
                    pipelineSha,
                  );
                }

                const split = await assetArtifacts.getOrCompute(
                  imagePromptHash(`shooter-enemy-split-v2:${pipelineSha}`, rawBoard),
                  () => splitGeneratedShooterEnemyBoard(rawBoard!),
                );
                split.failures.forEach(({ id }) => validationFailure(`shooter-enemy-board-${id}`));
                const candidates: ShooterEnemyCandidate[] = [...split.candidates];
                // Shape-only misses stay available: once a role's one replacement
                // is spent, the cast judge picks the least bad of them.
                const nearMisses: ShooterEnemyNearMiss[] = [...split.nearMisses];
                const missingRoles = GENERATED_SHOOTER_ENEMIES.filter(
                  (role) => !candidates.some((candidate) => candidate.role === role),
                );
                if (missingRoles.length) {
                  emit(
                    'building-assets',
                    `Repairing ${missingRoles.join(', ')} with one bounded role-specific call each…`,
                  );
                }
                const replacements = await settleAll(
                  missingRoles.map(async (role) => {
                    const privateRole = SHOOTER_ENEMY_REPLACEMENT_ASSET_ROLES[role];
                    const correction =
                      split.failures
                        .filter((failure) => failure.role === role)
                        .map((failure) => failure.reason)
                        .join('; ') ||
                      'Return one complete top-down silhouette cleanly separated from the green background';
                    const replacementPrompt = buildShooterEnemyReplacementPrompt({
                      ...promptOptions,
                      role,
                      correction,
                    });
                    const replacementSha = imagePromptHash(replacementPrompt, keyArt);
                    let rawReplacement = assetWorkspace.loadPrivate(
                      privateRole,
                      SHOOTER_ENEMY_REPLACEMENT_PROMPT_VERSION,
                      replacementSha,
                    );
                    if (!rawReplacement) {
                      rawReplacement = await callImage({
                        role: `shooter-enemy-replacement-${role}`,
                        label: `Vertical-shooter ${role} replacement`,
                        prompt: replacementPrompt,
                        reference: keyArt,
                        size: '1024x1024',
                      });
                      await assetWorkspace.storePrivate(
                        privateRole,
                        rawReplacement,
                        SHOOTER_ENEMY_REPLACEMENT_PROMPT_VERSION,
                        replacementSha,
                      );
                    }
                    let replacement: Awaited<ReturnType<typeof processShooterEnemyCandidate>>;
                    try {
                      replacement = await assetArtifacts.getOrCompute(
                        imagePromptHash(
                          `shooter-enemy-replacement-v2:${pipelineSha}:${role}`,
                          rawReplacement,
                        ),
                        () => processShooterEnemyCandidate(rawReplacement!, role),
                      );
                    } catch (error) {
                      throwIfSuspended(error);
                      validationFailure(`shooter-enemy-replacement-${role}`);
                      if (nearMisses.some((miss) => miss.role === role)) return null;
                      await assetWorkspace.discardPrivate(privateRole);
                      throw new PipelineError(
                        'image-invalid',
                        `Required vertical ${role} replacement failed validation: ${error instanceof Error ? error.message : String(error)}`,
                        'building-assets',
                      );
                    }
                    const candidate = {
                      id: `${role}-replacement`,
                      role,
                      png: replacement.processed.png,
                      metrics: replacement.processed.metrics,
                    };
                    if (!replacement.issue) return candidate;
                    validationFailure(`shooter-enemy-replacement-${role}`);
                    nearMisses.push({ ...candidate, issue: replacement.issue });
                    return null;
                  }),
                );
                candidates.push(
                  ...replacements.filter(
                    (candidate): candidate is ShooterEnemyCandidate => candidate !== null,
                  ),
                );

                // A role's repairs are spent: rather than fail the game, its
                // shape-only misses go to the cast judge, which picks the least bad.
                const leastBadRoles = GENERATED_SHOOTER_ENEMIES.filter(
                  (role) =>
                    !candidates.some((candidate) => candidate.role === role) &&
                    nearMisses.some((miss) => miss.role === role),
                );
                candidates.push(...nearMisses.filter((miss) => leastBadRoles.includes(miss.role)));
                if (leastBadRoles.length)
                  emit(
                    'building-assets',
                    `Muse is picking the closest ${leastBadRoles.join(', ')} design…`,
                  );
                const unresolved = GENERATED_SHOOTER_ENEMIES.filter(
                  (role) => !candidates.some((candidate) => candidate.role === role),
                );
                if (unresolved.length) {
                  throw new PipelineError(
                    'image-invalid',
                    `Vertical enemy cast has no mechanically valid ${unresolved.join(', ')}`,
                    'building-assets',
                  );
                }

                const descriptors = candidates.map(({ id, role }) => ({ id, role }));
                const reviewBoard = await buildShooterEnemyJudgeBoard({ keyArt, candidates });
                const mockDecision = {
                  candidateReviews: descriptors.map(({ id, role }) => ({
                    id,
                    role,
                    scores: {
                      conceptMatch: 5,
                      castCohesion: 5,
                      silhouette: 5,
                      roleReadability: 5,
                      technical: 5,
                    },
                    issues: [],
                    summary: 'Mock coherent vertical enemy candidate.',
                  })),
                  selections: GENERATED_SHOOTER_ENEMIES.map((role) => ({
                    role,
                    candidateId: descriptors.find((candidate) => candidate.role === role)!.id,
                    confidence: 1,
                    rationale: 'Mock selection.',
                  })),
                  castSummary: 'Mock coherent vertical cast.',
                };
                const rawDecision = mockImages
                  ? mockDecision
                  : await callLlm(
                      'review',
                      {
                        ...buildShooterEnemyJudgePrompt(descriptors, concepts),
                        jsonSchema: buildShooterEnemyJudgeSchema(descriptors),
                        maxTokens: 2800,
                        timeoutMs: 120_000,
                      },
                      {
                        stage: 'building-assets',
                        label: 'Muse selected the vertical-shooter enemy cast',
                        image: reviewBoard,
                        reasoningEffort: 'low',
                      },
                    );
                const decision = normalizeShooterEnemyJudgeDecision(rawDecision, descriptors);
                const selected = Object.fromEntries(
                  GENERATED_SHOOTER_ENEMIES.map((role) => {
                    const requested = decision.selections.find(
                      (selection) => selection.role === role,
                    )?.candidateId;
                    const id =
                      requested ?? bestShooterEnemyCandidateId(role, decision) ?? undefined;
                    const candidate = candidates.find(
                      (entry) => entry.role === role && entry.id === id,
                    );
                    if (!candidate) throw new Error(`Muse did not select a valid ${role}`);
                    return [role, candidate.png];
                  }),
                ) as Record<GeneratedShooterEnemy, Buffer>;
                const atlas = await buildGeneratedShooterEnemyAtlas(selected);
                await assetWorkspace.store(
                  SHOOTER_ENEMY_ATLAS_ROLE,
                  atlas,
                  SHOOTER_ENEMY_PIPELINE_PROMPT_VERSION,
                  pipelineSha,
                );
                await settleAll([
                  assetWorkspace.discardPrivate('shooterEnemyBoard'),
                  ...GENERATED_SHOOTER_ENEMIES.map((role) =>
                    assetWorkspace.discardPrivate(SHOOTER_ENEMY_REPLACEMENT_ASSET_ROLES[role]),
                  ),
                ]);
                spec.shooterGameplayArtVersion = 1;
                shooterEnemyArtStatus = {
                  mode: 'generated',
                  attempted: true,
                  roles: [...GENERATED_SHOOTER_ENEMIES],
                };
                emit('building-assets', 'Finished the generated vertical enemy cast');
              } catch (error) {
                throwIfSuspended(error);
                if (
                  abort.signal.aborted ||
                  error instanceof PipelineError ||
                  error instanceof GeneratedAssetStorageError
                ) {
                  throw error;
                }
                throw new PipelineError(
                  'image-invalid',
                  `Required vertical enemy cast failed validation: ${error instanceof Error ? error.message.slice(0, 240) : String(error).slice(0, 240)}`,
                  'building-assets',
                );
              }
            })
          : Promise.resolve();

      let platformerBossArtStatus: GameMetaFile['platformerBossArt'] =
        spec.archetype === 'platformer'
          ? {
              mode: 'procedural',
              attempted: true,
              reason: 'Generated platformer boss art did not complete',
            }
          : undefined;
      const platformerBossTask =
        spec.archetype === 'platformer'
          ? storyAssets.boss.then(async (storyBoss): Promise<void> => {
              const generationStarted = Date.now();
              const colors = spec.palette
                .filter((hex) => {
                  const r = Number.parseInt(hex.slice(1, 3), 16);
                  const g = Number.parseInt(hex.slice(3, 5), 16);
                  const b = Number.parseInt(hex.slice(5, 7), 16);
                  return !(g > r * 1.15 && g > b * 1.15);
                })
                .join(', ');
              try {
                const pipelineFingerprint = JSON.stringify({
                  promptVersions: {
                    candidate: styledPromptVersion(PLATFORMER_BOSS_PROMPT_VERSION, spriteStyle),
                    judge: PLATFORMER_BOSS_JUDGE_PROMPT_VERSION,
                  },
                  bossName: spec.boss.name,
                  bossIntro: spec.story.bossIntro,
                  colors,
                });
                const pipelineSha = imagePromptHash(pipelineFingerprint, storyBoss);
                const cached = assetWorkspace.load(
                  'platformerBoss',
                  PLATFORMER_BOSS_PIPELINE_PROMPT_VERSION,
                  pipelineSha,
                );
                if (cached) {
                  platformerBossArtStatus = { mode: 'generated', attempted: true };
                  emit('building-assets', 'Restored the selected platformer boss');
                  return;
                }

                interface BossCandidate {
                  id: string;
                  png: Buffer;
                }
                emit('building-assets', 'Painting three signature boss candidates…');
                const stances = sharesSheets
                  ? await paintBossSheet(sheetPainter, storyBoss, {
                      bossName: spec.boss.name,
                      bossIntro: spec.story.bossIntro,
                      colors,
                    }).catch((error: unknown) => {
                      throwIfSheetIsFatal(error);
                      validationFailure('platformer-boss-sheet');
                      return null;
                    })
                  : null;
                const posed = BOSS_STANCES.flatMap((id): BossCandidate[] => {
                  const png = stances?.[id];
                  return png ? [{ id, png }] : [];
                });
                const candidates = (
                  await settleAll(
                    (posed.length ? [] : [1, 2, 3]).map(
                      async (index): Promise<BossCandidate | null> => {
                        const id = `B${index}`;
                        let raw: Buffer;
                        try {
                          raw = await candidateImage({
                            role: `platformer-boss-${id}`,
                            label: `Boss candidate ${id}`,
                            prompt: buildPlatformerBossCandidatePrompt({
                              bossName: spec.boss.name,
                              bossIntro: spec.story.bossIntro,
                              colors,
                              candidateId: id,
                              style: spriteStyle,
                            }),
                            reference: storyBoss,
                            size: '1024x1024',
                          });
                        } catch (error) {
                          throwIfSuspended(error);
                          if (!isOptionalGeneratedArtProviderFailure(error)) throw error;
                          validationFailure(`platformer-boss-${id}`);
                          emit(
                            'building-assets',
                            `Boss candidate ${id} was rejected; continuing the candidate pool…`,
                          );
                          return null;
                        }
                        try {
                          let processed;
                          try {
                            processed = await processGeneratedPlatformerBoss(raw, spriteStyle);
                          } catch (initialError) {
                            throwIfSuspended(initialError);
                            const recovery = await recoverGeneratedPlatformerGreenPanel(raw);
                            if (!recovery.recovered) throw initialError;
                            processed = await processGeneratedPlatformerBoss(
                              recovery.image,
                              spriteStyle,
                            );
                          }
                          return { id, png: processed.png };
                        } catch {
                          validationFailure(`platformer-boss-${id}`);
                          emit(
                            'building-assets',
                            `Boss candidate ${id} failed local sprite validation`,
                          );
                          return null;
                        }
                      },
                    ),
                  )
                )
                  .filter((candidate): candidate is BossCandidate => candidate !== null)
                  .concat(posed);
                if (candidates.length === 0) {
                  throw new Error('no locally valid platformer boss candidate was available');
                }

                const descriptors: PlatformerBossCandidateDescriptor[] = candidates.map(
                  ({ id }) => ({ id }),
                );
                const board = await buildPlatformerBossJudgeBoard({
                  storyBoss,
                  candidates: candidates.map(({ id, png: processed }) => ({ id, processed })),
                });
                const judgePrompt = buildPlatformerBossJudgePrompt(descriptors, spriteStyle);
                const mockDecision = {
                  candidateReviews: descriptors.map(({ id }) => ({
                    id,
                    scores: {
                      villainMatch: 5,
                      silhouette: 5,
                      pose: 5,
                      technical: 5,
                      gameplayReadability: 5,
                    },
                    issues: [],
                    summary: 'Mock story-faithful boss candidate.',
                  })),
                  selection: {
                    candidateId: descriptors[0]!.id,
                    confidence: 1,
                    rationale: 'Mock selection.',
                  },
                };
                let rawDecision: unknown = mockDecision;
                if (!mockImages) {
                  try {
                    rawDecision = await candidateJudge(
                      {
                        ...judgePrompt,
                        jsonSchema: buildPlatformerBossJudgeSchema(descriptors),
                        maxTokens: 2200,
                        timeoutMs: 120_000,
                      },
                      {
                        stage: 'building-assets',
                        label: 'Muse selected the signature boss',
                        image: board,
                        reasoningEffort: 'low',
                      },
                    );
                  } catch (error) {
                    throwIfSuspended(error);
                    if (abort.signal.aborted) throw error;
                    throw new Error(
                      `platformer boss art review failed: ${error instanceof Error ? error.message : String(error)}`,
                    );
                  }
                }
                const decision = normalizePlatformerBossJudgeDecision(rawDecision, descriptors);
                const selectedId =
                  decision.selection.candidateId || bestPlatformerBossCandidateId(decision);
                const selected = candidates.find(({ id }) => id === selectedId) ?? candidates[0]!;
                await assetWorkspace.store(
                  'platformerBoss',
                  selected.png,
                  PLATFORMER_BOSS_PIPELINE_PROMPT_VERSION,
                  pipelineSha,
                );
                platformerBossArtStatus = { mode: 'generated', attempted: true };
                emit('building-assets', `Muse selected ${selected.id} as the signature boss`);
              } catch (error) {
                throwIfSuspended(error);
                if (
                  abort.signal.aborted ||
                  error instanceof GeneratedAssetStorageError ||
                  (error instanceof PipelineError && !isOptionalGeneratedArtProviderFailure(error))
                ) {
                  throw error;
                }
                await assetWorkspace.discard(['platformerBoss']);
                const reason =
                  error instanceof Error
                    ? error.message.slice(0, 240)
                    : 'Generated platformer boss failed validation';
                platformerBossArtStatus = {
                  mode: 'procedural',
                  attempted: true,
                  reason,
                };
                recordEarlyRepairEvent(
                  'entities',
                  'platformer-boss-art-fallback',
                  [
                    {
                      code: 'PLATFORMER_BOSS_ART_FALLBACK',
                      path: '/assets/platformer-boss',
                      message: reason,
                    },
                  ],
                  [],
                  generationStarted,
                  'downgraded',
                );
                emit(
                  'building-assets',
                  `Generated boss was unavailable; using the stable library boss (${reason.slice(0, 120)})`,
                );
              }
            })
          : Promise.resolve();

      let platformerEnemyArtStatus: GameMetaFile['platformerEnemyArt'] =
        spec.archetype === 'platformer'
          ? {
              mode: 'procedural',
              attempted: true,
              reason: 'Generated platformer enemy art did not complete',
            }
          : undefined;
      /** A cloud job that opens early: each enemy as the first of its paintings
       * that will do, to be met until the review of all of them has chosen. */
      const showFirstEnemies = async (
        painting: readonly Promise<{ role: GeneratedPlatformerEnemy; png: Buffer } | null>[],
        promptHashes: Record<GeneratedPlatformerEnemy, string>,
      ): Promise<void> => {
        const painted = (await Promise.allSettled(painting)).flatMap((result) =>
          result.status === 'fulfilled' && result.value ? [result.value] : [],
        );
        await settleAll(
          GENERATED_PLATFORMER_ENEMIES.map(async (role) => {
            const first = painted.find((candidate) => candidate.role === role);
            const asset = PLATFORMER_ENEMY_ASSET_ROLES[role];
            if (!first || generatedAssetForRole(assetWorkspace.dir, asset)) return;
            await assetWorkspace.store(
              asset,
              first.png,
              PLATFORMER_ENEMY_PIPELINE_PROMPT_VERSION,
              sha256(`first of ${promptHashes[role]}`),
              { early: true },
            );
          }),
        );
      };
      const platformerEnemyTask =
        spec.archetype === 'platformer'
          ? keyArtTask.then(async (keyArt): Promise<void> => {
              const generationStarted = Date.now();
              const colors = spec.palette
                .filter((hex) => {
                  const r = Number.parseInt(hex.slice(1, 3), 16);
                  const g = Number.parseInt(hex.slice(3, 5), 16);
                  const b = Number.parseInt(hex.slice(5, 7), 16);
                  return !(g > r * 1.15 && g > b * 1.15);
                })
                .join(', ');
              const concepts = Object.fromEntries(
                GENERATED_PLATFORMER_ENEMIES.map((role) => [
                  role,
                  design.cast.find((member) => member.role === role)?.concept ??
                    `A distinctive ${role} enemy from ${spec.meta.title}`,
                ]),
              ) as Record<GeneratedPlatformerEnemy, string>;
              const promptHashes = Object.fromEntries(
                GENERATED_PLATFORMER_ENEMIES.map((role) => [
                  role,
                  imagePromptHash(
                    JSON.stringify({
                      promptVersions: {
                        candidate: styledPromptVersion(
                          PLATFORMER_ENEMY_PROMPT_VERSION,
                          spriteStyle,
                        ),
                        judge: PLATFORMER_ENEMY_JUDGE_PROMPT_VERSION,
                      },
                      gameTitle: spec.meta.title,
                      tagline: spec.meta.tagline,
                      role,
                      concept: concepts[role],
                      colors,
                    }),
                    keyArt,
                  ),
                ]),
              ) as Record<GeneratedPlatformerEnemy, string>;
              const generated = new Set<GeneratedPlatformerEnemy>();
              try {
                for (const role of GENERATED_PLATFORMER_ENEMIES) {
                  if (
                    assetWorkspace.load(
                      PLATFORMER_ENEMY_ASSET_ROLES[role],
                      PLATFORMER_ENEMY_PIPELINE_PROMPT_VERSION,
                      promptHashes[role],
                    )
                  ) {
                    generated.add(role);
                  }
                }
                if (generated.size === GENERATED_PLATFORMER_ENEMIES.length) {
                  platformerEnemyArtStatus = {
                    mode: 'generated',
                    attempted: true,
                    generatedRoles: [...GENERATED_PLATFORMER_ENEMIES],
                  };
                  emit('building-assets', 'Restored the selected platformer enemy cast');
                  return;
                }

                interface EnemyCandidate extends PlatformerEnemyCandidateDescriptor {
                  png: Buffer;
                }
                const missing = GENERATED_PLATFORMER_ENEMIES.filter((role) => !generated.has(role));
                emit(
                  'building-assets',
                  sharesSheets
                    ? 'Painting the enemy cast twice to choose from…'
                    : `Painting ${missing.length * 2} enemy candidates in parallel…`,
                );
                const casts = (sharesSheets ? ENEMY_SHEETS : []).map((version) =>
                  paintEnemySheet(sheetPainter, keyArt, {
                    gameTitle: spec.meta.title,
                    tagline: spec.meta.tagline,
                    concepts,
                    colors,
                    version,
                  }).catch((error: unknown) => {
                    throwIfSheetIsFatal(error);
                    validationFailure(`platformer-enemy-sheet-${version}`);
                    return {} as Partial<Record<GeneratedPlatformerEnemy, Buffer>>;
                  }),
                );
                const painting = missing.flatMap((role) =>
                  [1, 2].map(async (index): Promise<EnemyCandidate | null> => {
                    const id = `${role[0]!.toUpperCase()}${index}`;
                    if (casts.length) {
                      const png = (await casts[index - 1]!)[role];
                      if (png) return { id, role, concept: concepts[role], png };
                      // On neither sheet: painted alone, once.
                      if (index > 1 || (await casts[1]!)[role]) return null;
                    }
                    let raw: Buffer;
                    try {
                      raw = await candidateImage({
                        role: `platformer-enemy-${role}-${id}`,
                        label: `${role} candidate ${id}`,
                        prompt: buildPlatformerEnemyCandidatePrompt({
                          gameTitle: spec.meta.title,
                          tagline: spec.meta.tagline,
                          role,
                          concept: concepts[role],
                          colors,
                          candidateId: id,
                          style: spriteStyle,
                        }),
                        reference: keyArt,
                        size: '1024x1024',
                      });
                    } catch (error) {
                      throwIfSuspended(error);
                      if (abort.signal.aborted) throw error;
                      if (!(error instanceof PipelineError)) throw error;
                      validationFailure(`platformer-enemy-${role}-${id}`);
                      emit(
                        'building-assets',
                        `${role} candidate ${id} was unavailable; continuing the cast…`,
                      );
                      return null;
                    }
                    try {
                      let processed;
                      try {
                        processed = await processGeneratedPlatformerEnemy(raw, role, spriteStyle);
                      } catch (initialError) {
                        throwIfSuspended(initialError);
                        const recovery = await recoverGeneratedPlatformerGreenPanel(raw);
                        if (!recovery.recovered) throw initialError;
                        processed = await processGeneratedPlatformerEnemy(
                          recovery.image,
                          role,
                          spriteStyle,
                        );
                      }
                      return {
                        id,
                        role,
                        concept: concepts[role],
                        png: processed.png,
                      };
                    } catch {
                      validationFailure(`platformer-enemy-${role}-${id}`);
                      emit(
                        'building-assets',
                        `${role} candidate ${id} failed local sprite validation`,
                      );
                      return null;
                    }
                  }),
                );
                if (opensInCloud) await showFirstEnemies(painting, promptHashes);
                const candidates = (await settleAll(painting)).filter(
                  (candidate): candidate is EnemyCandidate => candidate !== null,
                );

                if (candidates.length > 0) {
                  const descriptors: PlatformerEnemyCandidateDescriptor[] = candidates.map(
                    ({ id, role, concept }) => ({ id, role, concept }),
                  );
                  const board = await buildPlatformerEnemyJudgeBoard({
                    keyArt,
                    candidates: candidates.map(({ id, role, concept, png: processed }) => ({
                      id,
                      role,
                      concept,
                      processed,
                    })),
                  });
                  const judgePrompt = buildPlatformerEnemyJudgePrompt(descriptors, spriteStyle);
                  const localDecision = {
                    candidateReviews: descriptors.map(({ id, role }) => ({
                      id,
                      role,
                      scores: {
                        conceptMatch: 5,
                        worldStyle: 5,
                        silhouette: 5,
                        roleReadability: 5,
                        technical: 5,
                      },
                      issues: [],
                      summary: 'Locally valid enemy candidate.',
                    })),
                    selections: GENERATED_PLATFORMER_ENEMIES.flatMap((role) => {
                      const candidate = descriptors.find((item) => item.role === role);
                      return candidate
                        ? [
                            {
                              role,
                              candidateId: candidate.id,
                              confidence: mockImages ? 1 : 0,
                              rationale: mockImages
                                ? 'Mock selection.'
                                : 'Muse review was unavailable; retained a locally valid candidate.',
                            },
                          ]
                        : [];
                    }),
                  };
                  let rawDecision: unknown = localDecision;
                  // Open early: each role's first valid candidate is stored
                  // now, so level 1 has its enemies without waiting for the
                  // judge; where the judge prefers the other one it is stored
                  // over it below.
                  const storedFirst = new Map<string, string>();
                  if (opensEarly) {
                    await settleAll(
                      localDecision.selections.map(async ({ role, candidateId }) => {
                        const first = candidates.find(
                          (candidate) => candidate.role === role && candidate.id === candidateId,
                        );
                        if (!first) return;
                        await assetWorkspace.store(
                          PLATFORMER_ENEMY_ASSET_ROLES[role],
                          first.png,
                          PLATFORMER_ENEMY_PIPELINE_PROMPT_VERSION,
                          promptHashes[role],
                        );
                        storedFirst.set(role, candidateId);
                        generated.add(role);
                      }),
                    );
                    if (mockImages) await mockImageDelay('platformer-enemy-judge');
                  }
                  if (!mockImages) {
                    try {
                      rawDecision = await candidateJudge(
                        {
                          ...judgePrompt,
                          jsonSchema: buildPlatformerEnemyJudgeSchema(descriptors),
                          maxTokens: 3600,
                          timeoutMs: 120_000,
                        },
                        {
                          stage: 'building-assets',
                          label: 'Muse selected the platformer enemy cast',
                          image: board,
                          reasoningEffort: 'low',
                        },
                      );
                    } catch (error) {
                      throwIfSuspended(error);
                      if (abort.signal.aborted) throw error;
                      emit(
                        'building-assets',
                        'Enemy art review was unavailable; retaining locally valid candidates',
                      );
                    }
                  }
                  const decision = normalizePlatformerEnemyJudgeDecision(rawDecision, descriptors);
                  await settleAll(
                    decision.selections.map(async ({ role, candidateId }) => {
                      const selected = candidates.find(
                        (candidate) => candidate.role === role && candidate.id === candidateId,
                      );
                      if (!selected) return;
                      if (storedFirst.get(role) === candidateId) return;
                      await assetWorkspace.store(
                        PLATFORMER_ENEMY_ASSET_ROLES[role],
                        selected.png,
                        PLATFORMER_ENEMY_PIPELINE_PROMPT_VERSION,
                        promptHashes[role],
                      );
                      generated.add(role);
                    }),
                  );
                }

                const generatedRoles = GENERATED_PLATFORMER_ENEMIES.filter((role) =>
                  generated.has(role),
                );
                const missingRoles = GENERATED_PLATFORMER_ENEMIES.filter(
                  (role) => !generated.has(role),
                );
                if (missingRoles.length === 0) {
                  platformerEnemyArtStatus = {
                    mode: 'generated',
                    attempted: true,
                    generatedRoles,
                  };
                  emit('building-assets', 'Muse selected the complete platformer enemy cast');
                  return;
                }

                const reason = `No valid generated art for ${missingRoles.join(', ')}`;
                platformerEnemyArtStatus = {
                  mode: generatedRoles.length ? 'partial' : 'procedural',
                  attempted: true,
                  ...(generatedRoles.length ? { generatedRoles } : {}),
                  reason,
                };
                recordEarlyRepairEvent(
                  'entities',
                  'platformer-enemy-art-fallback',
                  missingRoles.map((role) => ({
                    code: 'PLATFORMER_ENEMY_ART_FALLBACK',
                    path: `/assets/platformer-enemy-${role}`,
                    message: reason,
                  })),
                  [],
                  generationStarted,
                  'downgraded',
                );
                emit(
                  'building-assets',
                  `Using stable library art for ${missingRoles.join(', ')}; the remaining enemies are generated`,
                );
              } catch (error) {
                throwIfSuspended(error);
                if (
                  abort.signal.aborted ||
                  error instanceof GeneratedAssetStorageError ||
                  (error instanceof PipelineError && error.code === 'storage')
                ) {
                  throw error;
                }
                const generatedRoles = GENERATED_PLATFORMER_ENEMIES.filter((role) =>
                  generated.has(role),
                );
                const reason =
                  error instanceof Error
                    ? error.message.slice(0, 240)
                    : 'Generated platformer enemy art failed';
                platformerEnemyArtStatus = {
                  mode: generatedRoles.length ? 'partial' : 'procedural',
                  attempted: true,
                  ...(generatedRoles.length ? { generatedRoles } : {}),
                  reason,
                };
                recordEarlyRepairEvent(
                  'entities',
                  'platformer-enemy-art-fallback',
                  [
                    {
                      code: 'PLATFORMER_ENEMY_ART_FALLBACK',
                      path: '/assets/platformer-enemies',
                      message: reason,
                    },
                  ],
                  [],
                  generationStarted,
                  'downgraded',
                );
                emit(
                  'building-assets',
                  `Generated enemy cast was incomplete; using stable fallbacks where needed (${reason.slice(0, 120)})`,
                );
              }
            })
          : Promise.resolve();

      let platformerPropArtStatus: GameMetaFile['platformerPropArt'] =
        spec.archetype === 'platformer'
          ? {
              mode: 'procedural',
              attempted: true,
              reason: 'Generated platformer prop art did not complete',
            }
          : undefined;
      /** Everything small on one painting, asked for by whichever of the two
       * tasks below first misses something. Null when it could not be had:
       * each task then paints its own board, as without sheets. */
      let itemSheet: Promise<Awaited<ReturnType<typeof paintItemSheet>> | null> | null = null;
      const itemsOf = (keyArt: Buffer, premise: string, colors: string) =>
        (itemSheet ??= paintItemSheet(
          sheetPainter,
          keyArt,
          generatedPlatformerPropRoles(spec as PlatformerSpec, spriteStyle).map((role) => ({
            gameTitle: spec.meta.title,
            tagline: spec.meta.tagline,
            premise,
            role,
            ability: platformerPropAbility(spec as PlatformerSpec, role),
            colors,
            style: spriteStyle,
          })),
        ).catch((error: unknown) => {
          throwIfSheetIsFatal(error);
          validationFailure('platformer-item-sheet');
          return null;
        }));
      const platformerPropSetTask =
        spec.archetype === 'platformer'
          ? keyArtTask.then(async (keyArt): Promise<void> => {
              const platformerSpec = spec as PlatformerSpec;
              const propRoles = generatedPlatformerPropRoles(platformerSpec, spriteStyle);
              const generationStarted = Date.now();
              const colors = spec.palette
                .filter((hex) => {
                  const r = Number.parseInt(hex.slice(1, 3), 16);
                  const g = Number.parseInt(hex.slice(3, 5), 16);
                  const b = Number.parseInt(hex.slice(5, 7), 16);
                  return !(g > r * 1.15 && g > b * 1.15);
                })
                .join(', ');
              const premise = [spec.meta.tagline, ...spec.story.intro].join(' ');
              const promptHashes = Object.fromEntries(
                propRoles.map((role) => [
                  role,
                  imagePromptHash(
                    JSON.stringify({
                      promptVersion: styledPromptVersion(
                        PLATFORMER_PROP_PROMPT_VERSION,
                        spriteStyle,
                      ),
                      gameTitle: spec.meta.title,
                      tagline: spec.meta.tagline,
                      premise,
                      role,
                      ability: platformerPropAbility(platformerSpec, role),
                      colors,
                    }),
                    keyArt,
                  ),
                ]),
              ) as Record<GeneratedPlatformerProp, string>;
              const generated = new Set<GeneratedPlatformerProp>();

              for (const role of propRoles) {
                if (
                  assetWorkspace.load(
                    PLATFORMER_PROP_ASSET_ROLES[role],
                    PLATFORMER_PROP_PIPELINE_PROMPT_VERSION,
                    promptHashes[role],
                  )
                ) {
                  generated.add(role);
                }
              }
              const missing = propRoles.filter((role) => !generated.has(role));
              if (missing.length === 0) {
                platformerPropArtStatus = {
                  mode: 'generated',
                  attempted: true,
                  generatedRoles: [...propRoles],
                };
                emit('building-assets', 'Restored the generated platformer gameplay props');
                return;
              }

              if (missing.length > 1) {
                emit(
                  'building-assets',
                  `Painting ${propRoles.length} gameplay props on one sheet…`,
                );
                try {
                  const items = sharesSheets ? await itemsOf(keyArt, premise, colors) : null;
                  const paintBoard = async () => {
                    const layout = platformerPropBoardLayout(propRoles.length);
                    const raw = await candidateImage({
                      role: 'platformer-prop-board',
                      label: 'Gameplay prop sheet',
                      prompt: buildPlatformerPropBoardPrompt(
                        propRoles.map((role) => ({
                          gameTitle: spec.meta.title,
                          tagline: spec.meta.tagline,
                          premise,
                          role,
                          ability: platformerPropAbility(platformerSpec, role),
                          colors,
                          style: spriteStyle,
                        })),
                      ),
                      reference: keyArt,
                      size: `${layout.width}x${layout.height}`,
                    });
                    return processGeneratedPlatformerPropBoard(raw, propRoles, spriteStyle);
                  };
                  const cells = items
                    ? propRoles.map((role) => ({ role, png: items[role] }))
                    : await paintBoard();
                  await settleAll(
                    cells.map(async (cell) => {
                      if (!cell.png || generated.has(cell.role)) return;
                      await assetWorkspace.store(
                        PLATFORMER_PROP_ASSET_ROLES[cell.role],
                        cell.png,
                        PLATFORMER_PROP_PIPELINE_PROMPT_VERSION,
                        promptHashes[cell.role],
                      );
                      generated.add(cell.role);
                    }),
                  );
                } catch (error) {
                  throwIfSuspended(error);
                  if (
                    abort.signal.aborted ||
                    error instanceof GeneratedAssetStorageError ||
                    (error instanceof PipelineError &&
                      !isOptionalGeneratedArtProviderFailure(error))
                  )
                    throw error;
                  validationFailure('platformer-prop-board');
                }
              }
              const individual = propRoles.filter((role) => !generated.has(role));
              if (individual.length)
                emit(
                  'building-assets',
                  `Painting ${individual.length} remaining gameplay props individually…`,
                );
              await settleAll(
                individual.map(async (role) => {
                  try {
                    const raw = await candidateImage({
                      role: `platformer-prop-${role}`,
                      label: `${role} gameplay prop`,
                      prompt: buildPlatformerPropPrompt({
                        gameTitle: spec.meta.title,
                        tagline: spec.meta.tagline,
                        premise,
                        role,
                        ability: platformerPropAbility(platformerSpec, role),
                        colors,
                        style: spriteStyle,
                      }),
                      reference: keyArt,
                      size: '1024x1024',
                    });
                    let processed;
                    try {
                      processed = await processGeneratedPlatformerProp(raw, role, spriteStyle);
                    } catch (initialError) {
                      throwIfSuspended(initialError);
                      const recovery = await recoverGeneratedPlatformerGreenPanel(raw);
                      if (!recovery.recovered) throw initialError;
                      processed = await processGeneratedPlatformerProp(
                        recovery.image,
                        role,
                        spriteStyle,
                      );
                    }
                    await assetWorkspace.store(
                      PLATFORMER_PROP_ASSET_ROLES[role],
                      processed.png,
                      PLATFORMER_PROP_PIPELINE_PROMPT_VERSION,
                      promptHashes[role],
                    );
                    generated.add(role);
                  } catch (error) {
                    throwIfSuspended(error);
                    if (
                      abort.signal.aborted ||
                      error instanceof GeneratedAssetStorageError ||
                      (error instanceof PipelineError && error.code === 'storage')
                    ) {
                      throw error;
                    }
                    validationFailure(`platformer-prop-${role}`);
                    emit(
                      'building-assets',
                      `${role} prop was unavailable; keeping its stable library fallback`,
                    );
                  }
                }),
              );

              const generatedRoles = propRoles.filter((role) => generated.has(role));
              const missingRoles = propRoles.filter((role) => !generated.has(role));
              if (missingRoles.length === 0) {
                platformerPropArtStatus = {
                  mode: 'generated',
                  attempted: true,
                  generatedRoles,
                };
                emit('building-assets', 'Generated the complete platformer gameplay prop set');
                return;
              }

              const reason = `No valid generated art for ${missingRoles.join(', ')}`;
              platformerPropArtStatus = {
                mode: generatedRoles.length ? 'partial' : 'procedural',
                attempted: true,
                ...(generatedRoles.length ? { generatedRoles } : {}),
                reason,
              };
              recordEarlyRepairEvent(
                'entities',
                'platformer-prop-art-fallback',
                missingRoles.map((role) => ({
                  code: 'PLATFORMER_PROP_ART_FALLBACK',
                  path: `/assets/platformer-prop-${role}`,
                  message: reason,
                })),
                [],
                generationStarted,
                'downgraded',
              );
            })
          : Promise.resolve();

      // The exit gate, checkpoint and spring: painted on one sheet when the
      // game's sprites are painted. Each one that fails keeps its library piece.
      const platformerFixtureTask =
        spec.archetype === 'platformer' && spriteStyle === 'painted'
          ? keyArtTask.then(async (keyArt): Promise<void> => {
              const colors = spec.palette
                .filter((hex) => {
                  const r = Number.parseInt(hex.slice(1, 3), 16);
                  const g = Number.parseInt(hex.slice(3, 5), 16);
                  const b = Number.parseInt(hex.slice(5, 7), 16);
                  return !(g > r * 1.15 && g > b * 1.15);
                })
                .join(', ');
              const premise = [spec.meta.tagline, ...spec.story.intro].join(' ');
              const promptHash = (role: GeneratedPlatformerFixture): string =>
                imagePromptHash(
                  JSON.stringify({
                    promptVersion: PLATFORMER_FIXTURE_PROMPT_VERSION,
                    gameTitle: spec.meta.title,
                    tagline: spec.meta.tagline,
                    premise,
                    role,
                    colors,
                  }),
                  keyArt,
                );
              const missing = GENERATED_PLATFORMER_FIXTURES.filter(
                (role) =>
                  !assetWorkspace.load(
                    PLATFORMER_FIXTURE_ASSET_ROLES[role],
                    PLATFORMER_FIXTURE_PIPELINE_PROMPT_VERSION,
                    promptHash(role),
                  ),
              );
              if (missing.length === 0) {
                emit('building-assets', 'Restored the painted gate, checkpoint and spring');
                return;
              }
              emit('building-assets', 'Painting the exit gate, checkpoint and spring…');
              try {
                const items = sharesSheets ? await itemsOf(keyArt, premise, colors) : null;
                const paintBoard = async () => {
                  const raw = await candidateImage({
                    role: 'platformer-fixture-board',
                    label: 'Gate, checkpoint and spring sheet',
                    prompt: buildPlatformerFixtureBoardPrompt({
                      gameTitle: spec.meta.title,
                      tagline: spec.meta.tagline,
                      premise,
                      colors,
                    }),
                    reference: keyArt,
                    size: `${PLATFORMER_FIXTURE_BOARD.width}x${PLATFORMER_FIXTURE_BOARD.height}`,
                  });
                  return processGeneratedPlatformerFixtureBoard(raw);
                };
                const cells = items
                  ? GENERATED_PLATFORMER_FIXTURES.map((role) => ({ role, png: items[role] }))
                  : await paintBoard();
                await settleAll(
                  cells.map(async (cell) => {
                    if (!cell.png) {
                      emit(
                        'building-assets',
                        `${cell.role} was unavailable; keeping its library piece`,
                      );
                      return;
                    }
                    if (!missing.includes(cell.role)) return;
                    await assetWorkspace.store(
                      PLATFORMER_FIXTURE_ASSET_ROLES[cell.role],
                      cell.png,
                      PLATFORMER_FIXTURE_PIPELINE_PROMPT_VERSION,
                      promptHash(cell.role),
                    );
                  }),
                );
              } catch (error) {
                throwIfSuspended(error);
                if (
                  abort.signal.aborted ||
                  error instanceof GeneratedAssetStorageError ||
                  (error instanceof PipelineError && !isOptionalGeneratedArtProviderFailure(error))
                )
                  throw error;
                validationFailure('platformer-fixture-board');
                emit(
                  'building-assets',
                  'The gate, checkpoint and spring sheet was unavailable; keeping the library pieces',
                );
              }
            })
          : Promise.resolve();
      const platformerPropTask: Promise<void> = settleAll([
        platformerPropSetTask,
        platformerFixtureTask,
      ]).then(() => undefined);
      // Both parts are awaited through the joined task; a rejection is reported there.
      platformerPropTask.catch(() => undefined);

      let fighterArtStatus: GameMetaFile['fighterArt'];
      let fighterArenaArtStatus: GameMetaFile['fighterArenaArt'] =
        spec.archetype === 'fighter' && !fighter2Work
          ? {
              mode: 'procedural',
              attempted: true,
              reason: 'Generated Fighter arenas did not complete',
            }
          : undefined;
      const fighterArenaTask =
        spec.archetype === 'fighter' && !fighter2Work
          ? keyArtTask.then(async (keyArt): Promise<void> => {
              const fighterSpec = spec as FighterSpec;
              try {
                await cachedGeneratedAsset({
                  role: FIGHTER_ARENA_ASSET_ROLE,
                  promptVersion: FIGHTER_ARENA_PROMPT_VERSION,
                  prompt: buildFighterArenaPrompt(fighterSpec),
                  label: 'Fighter ladder and boss arenas',
                  reference: keyArt,
                  size: '1024x1024',
                  normalize: normalizeFighterArenaAtlas,
                });
                fighterArenaArtStatus = { mode: 'generated', attempted: true };
                emit('building-assets', 'Finished the generated ladder and boss arenas');
              } catch (error) {
                throwIfSuspended(error);
                if (
                  abort.signal.aborted ||
                  error instanceof GeneratedAssetStorageError ||
                  (error instanceof PipelineError && !isOptionalGeneratedArtProviderFailure(error))
                ) {
                  throw error;
                }
                await assetWorkspace.discard([FIGHTER_ARENA_ASSET_ROLE]);
                const reason =
                  error instanceof Error
                    ? error.message.slice(0, 240)
                    : 'Generated Fighter arenas failed validation';
                fighterArenaArtStatus = { mode: 'procedural', attempted: true, reason };
                emit(
                  'building-assets',
                  `Generated arenas did not pass; using the stable stage backdrop (${reason.slice(0, 120)})`,
                );
              }
            })
          : Promise.resolve();

      const fighterTask =
        spec.archetype === 'fighter' && !fighter2Work
          ? (async (): Promise<void> => {
              const fighterSpec = spec as FighterSpec;
              const keyArt = await keyArtTask;
              const player: FighterCharacter = fighterSpec.player;
              const boss: FighterCharacter = {
                name: fighterSpec.boss.name,
                visualConcept: fighterSpec.boss.visualConcept,
                build: fighterSpec.boss.build,
                outfit: fighterSpec.boss.outfit,
                colorSlot: fighterSpec.boss.colorSlot,
                hp: fighterSpec.boss.hp,
                speedScale: fighterSpec.boss.speedScale,
                powerScale: fighterSpec.boss.powerScale,
                combatProfile: fighterSpec.boss.combatProfile,
                projectile: fighterSpec.boss.projectile,
              };
              interface RosterEntry {
                slot: FighterRosterSlot;
                character: FighterCharacter;
                source: Buffer | Promise<Buffer>;
                sourceKind: 'photo' | 'key-art' | 'boss-art' | 'character-art';
                photoIdentity: boolean;
              }
              const roster: RosterEntry[] = [
                {
                  slot: 'player',
                  character: player,
                  source: characterArtReferenceTask,
                  sourceKind: 'character-art',
                  photoIdentity: !!photoReference,
                },
                ...fighterSpec.levels.map((level, index): RosterEntry => ({
                  slot: `opponent${index + 1}` as FighterRosterSlot,
                  character: level.opponent,
                  source: keyArt,
                  sourceKind: 'key-art',
                  photoIdentity: false,
                })),
                {
                  slot: 'boss',
                  character: boss,
                  source: storyAssets.boss,
                  sourceKind: 'boss-art',
                  photoIdentity: false,
                },
              ];
              if (
                roster.length !== FIGHTER_ROSTER_SLOTS.length ||
                !FIGHTER_ROSTER_SLOTS.every((slot, index) => roster[index]?.slot === slot)
              ) {
                throw new Error('fighter roster does not match the five-slot atlas contract');
              }

              const conceptFor = (character: FighterCharacter): string =>
                [
                  character.visualConcept,
                  ...(character.projectile
                    ? [
                        `The character releases ${character.projectile.name} (${character.projectile.kind}); its power source fits the costume and story, but the blast itself is drawn by the runtime.`,
                      ]
                    : []),
                  character.combatProfile === 'rushdown'
                    ? 'Combat kit: crisp compact low-punch, high-punch and high-kick silhouettes form a readable short chain.'
                    : character.combatProfile === 'counter'
                      ? 'Combat kit: a clearly braced blocking pose and decisive high-punch retaliation.'
                      : character.combatProfile === 'rangedControl'
                        ? 'Combat kit: the high-punch pose also releases an engine-drawn energy pulse from the forward fist. Keep that fist visible and uncropped. Paint only the fighter, with no projectile, glow or particles.'
                        : '',
                ]
                  .filter(Boolean)
                  .join(' ');
              const colorsFor = (character: FighterCharacter): string =>
                [
                  fighterSpec.palette[character.colorSlot],
                  fighterSpec.palette[Math.max(5, character.colorSlot - 1)],
                  fighterSpec.palette[13],
                  fighterSpec.palette[14],
                  fighterSpec.palette[15],
                ]
                  .filter((color): color is string => !!color)
                  .filter((hex) => {
                    const r = Number.parseInt(hex.slice(1, 3), 16);
                    const g = Number.parseInt(hex.slice(3, 5), 16);
                    const b = Number.parseInt(hex.slice(5, 7), 16);
                    return !(g > r * 1.15 && g > b * 1.15);
                  })
                  .join(', ');
              const identity = photoReference ? describeVisibleTraits(feat) : undefined;
              const artDirection = fighterArtDirectionPrompt(fighterSpec.artDirection);
              const pipelineFingerprint = JSON.stringify({
                promptVersions: {
                  identity: GENERATED_FIGHTER_POSE_PROMPT_VERSION,
                  poseSheet: FIGHTER_POSE_SHEET_PROMPT_VERSION,
                  atlas: GENERATED_FIGHTER_ATLAS_PROMPT_VERSION,
                  identityJudge: FIGHTER_IDENTITY_JUDGE_PROMPT_VERSION,
                  poseJudge: FIGHTER_POSE_JUDGE_PROMPT_VERSION,
                  pipeline: FIGHTER_ROSTER_PIPELINE_PROMPT_VERSION,
                },
                roster: roster.map(({ slot, character, photoIdentity }) => ({
                  slot,
                  character,
                  photoIdentity,
                })),
                artDirection: fighterSpec.artDirection,
                keyArt: sha256(keyArt),
                photo: photoReference ? sha256(photoReference) : null,
              });
              const pipelineHashes = new Map<FighterRosterSlot, string>();
              const cached: Partial<Record<FighterRosterSlot, Buffer>> = {};
              const fighterArtifacts = new ArtifactCache(
                join(this.files.checkpointsDir, jobId, 'fighter'),
              );

              interface IdentityCandidate extends FighterIdentityCandidateDescriptor {
                raw: Buffer;
                processed: Buffer;
              }
              interface PoseCandidate extends FighterPoseCandidateDescriptor {
                processed: Buffer;
              }
              const generatedCandidateUncached = async (opts: {
                role: string;
                label: string;
                prompt: string;
                reference: Buffer;
              }): Promise<{ raw: Buffer; processed: Buffer } | null> => {
                let raw: Buffer;
                try {
                  raw = await callImage({
                    role: opts.role,
                    label: opts.label,
                    prompt: opts.prompt,
                    reference: opts.reference,
                    size: '1024x1024',
                  });
                } catch (error) {
                  throwIfSuspended(error);
                  if (abort.signal.aborted) throw error;
                  if (!isOptionalGeneratedArtProviderFailure(error)) throw error;
                  validationFailure(opts.role);
                  emit('building-assets', `${opts.label} was unavailable; continuing the pool…`);
                  return null;
                }
                try {
                  const processed = await processGeneratedFighterPose(raw, {
                    removeGreenSpill: true,
                  });
                  return { raw, processed: processed.png };
                } catch {
                  validationFailure(opts.role);
                  emit('building-assets', `${opts.label} failed local sprite validation`);
                  return null;
                }
              };

              const generatedCandidate = (opts: Parameters<typeof generatedCandidateUncached>[0]) =>
                fighterArtifacts.getOrCompute(
                  imagePromptHash(
                    JSON.stringify([
                      'candidate-v1',
                      job.attempt,
                      GENERATED_FIGHTER_POSE_PROMPT_VERSION,
                      opts.role,
                      opts.prompt,
                    ]),
                    opts.reference,
                  ),
                  () => generatedCandidateUncached(opts),
                );
              emit('building-assets', 'Preparing unfinished fighter identity foundations…');
              // Each character starts when its own source is ready. The boss's
              // story illustration must not hold up the other four identities.
              const identityPools = await settleAll(
                roster.map(async (entry) => {
                  const source = await entry.source;
                  const hash = imagePromptHash(pipelineFingerprint, source);
                  pipelineHashes.set(entry.slot, hash);
                  const atlas = assetWorkspace.load(
                    FIGHTER_ROSTER_ASSET_ROLES[entry.slot],
                    FIGHTER_ROSTER_PIPELINE_PROMPT_VERSION,
                    hash,
                  );
                  if (atlas) {
                    try {
                      await validateGeneratedFighterAtlas(atlas);
                      cached[entry.slot] = atlas;
                      return [];
                    } catch {
                      await assetWorkspace.discard([FIGHTER_ROSTER_ASSET_ROLES[entry.slot]]);
                    }
                  }
                  return settleAll(
                    [1, 2, 3].map(async (index): Promise<IdentityCandidate | null> => {
                      const id = `${entry.slot}-I${index}`;
                      const result = await generatedCandidate({
                        role: `fighter-${id}`,
                        label: `${entry.character.name} identity ${index}`,
                        prompt: buildFighterIdentityCandidatePrompt({
                          candidateId: id,
                          name: entry.character.name,
                          visualConcept: conceptFor(entry.character),
                          build: entry.character.build,
                          outfit: entry.character.outfit,
                          artDirection,
                          colors: colorsFor(entry.character),
                          source: entry.sourceKind,
                          hasPhoto: entry.photoIdentity,
                          ...(entry.photoIdentity && identity ? { identity } : {}),
                        }),
                        reference: source,
                      });
                      return result
                        ? {
                            id,
                            slot: entry.slot,
                            name: entry.character.name,
                            visualConcept: conceptFor(entry.character),
                            photoIdentity: entry.photoIdentity,
                            ...result,
                          }
                        : null;
                    }),
                  );
                }),
              );
              const pendingRoster = roster.filter((entry) => !cached[entry.slot]);
              const restoredCount = roster.length - pendingRoster.length;
              if (restoredCount)
                emit(
                  'building-assets',
                  `Restored ${restoredCount}/5 completed fighter atlases; generating only the unfinished roster slots`,
                );
              if (!pendingRoster.length) {
                fighterArtStatus = { mode: 'generated', attempted: true };
                return;
              }
              const bossArt = await storyAssets.boss;
              const identityCandidates = identityPools
                .flat()
                .filter((candidate): candidate is IdentityCandidate => candidate !== null);
              for (const entry of pendingRoster) {
                if (!identityCandidates.some((candidate) => candidate.slot === entry.slot)) {
                  throw new Error(
                    `${entry.character.name} has no locally valid identity foundation`,
                  );
                }
              }

              // A completed atlas must not change the already-approved identity
              // selection for unfinished fighters and trigger another cast review.
              const selectionKey = imagePromptHash(
                JSON.stringify([
                  'fighter-identity-selection-v1',
                  job.attempt,
                  pipelineFingerprint,
                  FIGHTER_ROSTER_SLOTS.map((slot) => pipelineHashes.get(slot)),
                ]),
              );
              const selectedIdentityIds = await fighterArtifacts.getOrCompute(
                selectionKey,
                async () => {
                  const identityDescriptors: FighterIdentityCandidateDescriptor[] =
                    identityCandidates.map(({ id, slot, name, visualConcept, photoIdentity }) => ({
                      id,
                      slot,
                      name,
                      visualConcept,
                      photoIdentity,
                    }));
                  const identityBoard = await buildFighterIdentityJudgeBoard({
                    ...(photoReference ? { sourcePhoto: photoReference } : {}),
                    keyArt,
                    bossArt,
                    candidates: identityCandidates,
                  });
                  const firstIdentityBySlot = Object.fromEntries(
                    pendingRoster.map(({ slot }) => [
                      slot,
                      identityDescriptors.find((candidate) => candidate.slot === slot)!,
                    ]),
                  ) as Partial<Record<FighterRosterSlot, FighterIdentityCandidateDescriptor>>;
                  const mockIdentityDecision = {
                    candidateReviews: identityDescriptors.map(({ id, slot }) => ({
                      id,
                      slot,
                      scores: { identity: 5, concept: 5, costume: 5, silhouette: 5, technical: 5 },
                      fatalIssues: [],
                      summary: 'Mock identity-safe roster foundation.',
                    })),
                    selections: pendingRoster.map(({ slot }) => ({
                      slot,
                      accepted: true,
                      candidateId: firstIdentityBySlot[slot]!.id,
                      confidence: 1,
                      rationale: 'Mock selection.',
                      retryGuidance: '',
                    })),
                    castReview: {
                      distinctiveness: 5,
                      styleConsistency: 5,
                      fatalIssues: [],
                      summary: 'Mock coherent and distinct cast.',
                    },
                  };
                  let rawIdentityDecision: unknown = mockIdentityDecision;
                  if (!mockImages) {
                    const prompt = buildFighterIdentityJudgePrompt(
                      identityDescriptors,
                      fighterSpec.artDirection,
                    );
                    rawIdentityDecision = await callLlm(
                      'review',
                      {
                        ...prompt,
                        jsonSchema: buildFighterIdentityJudgeSchema(identityDescriptors),
                        maxTokens: 5200,
                        timeoutMs: 120_000,
                      },
                      {
                        stage: 'building-assets',
                        label: 'Muse selected the fighter identity foundations',
                        image: identityBoard,
                        reasoningEffort: 'low',
                      },
                    );
                  }
                  const identityDecision = normalizeFighterIdentityJudgeDecision(
                    rawIdentityDecision,
                    identityDescriptors,
                  );
                  const selectedIds = bestFighterIdentityCandidateIds(identityDecision);
                  for (const { slot } of pendingRoster)
                    if (
                      !identityCandidates.some(
                        (candidate) =>
                          candidate.slot === slot && candidate.id === selectedIds[slot],
                      )
                    )
                      throw new Error(`Muse did not select a ${slot} identity`);
                  return selectedIds;
                },
              );
              const selectedFoundations = Object.fromEntries(
                pendingRoster.map(({ slot }) => {
                  const selected = identityCandidates.find(
                    (candidate) =>
                      candidate.slot === slot && candidate.id === selectedIdentityIds[slot],
                  );
                  if (!selected) throw new Error(`Muse did not select a ${slot} identity`);
                  return [slot, selected];
                }),
              ) as Partial<Record<FighterRosterSlot, IdentityCandidate>>;
              emit(
                'building-assets',
                `Muse selected ${pendingRoster.length} fighter identit${pendingRoster.length === 1 ? 'y' : 'ies'}`,
              );

              const actionPoses = actionPosesFromSheets();
              const atlasResults = await Promise.allSettled(
                pendingRoster.map(async (entry): Promise<readonly [FighterRosterSlot, Buffer]> => {
                  const foundation = selectedFoundations[entry.slot]!;
                  const anchor = await prepareGeneratedFighterReference(foundation.raw);
                  const generatePoseCandidate = async (
                    pose: GeneratedFighterPose,
                    suffix: string,
                    retryGuidance?: string,
                  ): Promise<PoseCandidate | null> => {
                    const id = `${entry.slot}-${pose}-${suffix}`;
                    const result = await generatedCandidate({
                      role: `fighter-${id}`,
                      label: `${entry.character.name} ${pose} ${suffix}`,
                      prompt: buildFighterPosePrompt(pose, {
                        artDirection,
                        outfit: conceptFor(entry.character),
                        colors: colorsFor(entry.character),
                        candidateId: id,
                        ...(entry.photoIdentity && identity ? { identity } : {}),
                        ...(retryGuidance ? { retryGuidance } : {}),
                      }),
                      reference: anchor,
                    });
                    return result ? { id, pose, processed: result.processed } : null;
                  };

                  const sheetSeed = await buildFighterPoseSheetSeed(anchor);
                  const generatePoseSheetUncached = async (
                    group: FighterPoseSheetGroup,
                  ): Promise<PoseCandidate[]> => {
                    const id = `${entry.slot}-sheet-${group.id}`;
                    let raw: Buffer;
                    try {
                      raw = await callImage({
                        role: `fighter-${id}`,
                        label: `${entry.character.name} ${group.label.toLowerCase()} sheet`,
                        prompt: buildFighterPoseSheetPrompt(group, {
                          artDirection,
                          outfit: conceptFor(entry.character),
                          colors: colorsFor(entry.character),
                          candidateId: id,
                          ...(entry.photoIdentity && identity ? { identity } : {}),
                        }),
                        reference: sheetSeed,
                        size: '1024x1024',
                      });
                    } catch (error) {
                      throwIfSuspended(error);
                      if (abort.signal.aborted) throw error;
                      if (!isOptionalGeneratedArtProviderFailure(error)) throw error;
                      validationFailure(`fighter-${id}`);
                      emit(
                        'building-assets',
                        `${entry.character.name}'s ${group.id} sheet was unavailable; recovering its poses individually…`,
                      );
                      return [];
                    }

                    let cells: FighterPoseSheetCellResult[];
                    try {
                      cells = await splitGeneratedFighterPoseSheet(raw, group);
                    } catch {
                      validationFailure(`fighter-${id}`);
                      emit(
                        'building-assets',
                        `${entry.character.name}'s ${group.id} sheet could not be split; recovering its poses individually…`,
                      );
                      return [];
                    }
                    const valid = cells.flatMap((cell): PoseCandidate[] => {
                      if (!cell.processed) {
                        validationFailure(`fighter-${entry.slot}-${cell.pose}-sheet-cell`);
                        emit(
                          'building-assets',
                          `${entry.character.name}'s ${cell.pose} sheet cell failed local validation`,
                        );
                        return [];
                      }
                      return [
                        {
                          id: `${entry.slot}-${cell.pose}-S`,
                          pose: cell.pose,
                          processed: cell.processed,
                        },
                      ];
                    });
                    const reclaimed = cells.reduce(
                      (total, cell) => total + cell.segmentation.reclaimedBleedPixels,
                      0,
                    );
                    const excluded = cells.reduce(
                      (total, cell) => total + cell.segmentation.excludedNeighborPixels,
                      0,
                    );
                    emit(
                      'building-assets',
                      `${entry.character.name}'s ${group.id} sheet yielded ${valid.length}/6 poses${reclaimed || excluded ? ` (${reclaimed} bleed pixels reclaimed, ${excluded} neighbor pixels reassigned)` : ''}`,
                    );
                    return valid;
                  };

                  const generatePoseSheet = (group: FighterPoseSheetGroup) =>
                    fighterArtifacts.getOrCompute(
                      imagePromptHash(
                        JSON.stringify([
                          'sheet-v1',
                          job.attempt,
                          FIGHTER_POSE_SHEET_PROMPT_VERSION,
                          pipelineHashes.get(entry.slot),
                          group.id,
                        ]),
                        sheetSeed,
                      ),
                      () => generatePoseSheetUncached(group),
                    );
                  const candidates = (
                    await settleAll(
                      FIGHTER_POSE_SHEET_GROUPS.map((group) => generatePoseSheet(group)),
                    )
                  ).flat();
                  const missing = actionPoses.filter(
                    (pose) => !candidates.some((candidate) => candidate.pose === pose),
                  );
                  if (missing.length > 0) {
                    emit(
                      'building-assets',
                      `Repainting ${missing.length} rejected ${entry.character.name} sheet cells individually, with one bounded second attempt if needed…`,
                    );
                    const recoveries = await recoverRejectedFighterSheetCells(
                      missing,
                      generatePoseCandidate,
                    );
                    candidates.push(...recoveries);
                  }
                  const unrecovered = actionPoses.filter(
                    (pose) => !candidates.some((candidate) => candidate.pose === pose),
                  );
                  const availablePoses = new Set<GeneratedFighterPose>([
                    'idle',
                    ...candidates.map(({ pose }) => pose),
                  ]);
                  const mechanicalFallbacks: Array<{
                    pose: GeneratedFighterPose;
                    sourcePose: GeneratedFighterPose;
                  }> = [];
                  for (const pose of unrecovered) {
                    const sourcePose = bestAvailableFighterPoseFallback(pose, availablePoses);
                    const processed =
                      sourcePose === 'idle'
                        ? foundation.processed
                        : candidates.find((candidate) => candidate.pose === sourcePose)?.processed;
                    if (!sourcePose || !processed) {
                      throw new Error(
                        `${entry.character.name} has no mechanically valid fallback for ${pose}`,
                      );
                    }
                    candidates.push({
                      id: `${entry.slot}-${pose}-F-${sourcePose}`,
                      pose,
                      processed,
                    });
                    mechanicalFallbacks.push({ pose, sourcePose });
                  }
                  if (mechanicalFallbacks.length > 0) {
                    emit(
                      'building-assets',
                      `${entry.character.name} kept playable fallback states after bounded recovery: ${mechanicalFallbacks.map(({ pose, sourcePose }) => `${pose}←${sourcePose}`).join(', ')}`,
                    );
                  }

                  const review = async (
                    pool: readonly PoseCandidate[],
                  ): Promise<ReturnType<typeof normalizeFighterPoseJudgeDecision>> => {
                    const descriptors: FighterPoseCandidateDescriptor[] = pool.map(
                      ({ id, pose }) => ({ id, pose }),
                    );
                    const board = await buildFighterPoseJudgeBoard({
                      fighterName: entry.character.name,
                      anchor: foundation.processed,
                      candidates: pool,
                    });
                    const firstByPose = Object.fromEntries(
                      actionPoses.map((pose) => [
                        pose,
                        descriptors.find((candidate) => candidate.pose === pose)!,
                      ]),
                    ) as Record<GeneratedFighterPose, FighterPoseCandidateDescriptor>;
                    const mockDecision = {
                      candidateReviews: descriptors.map(({ id, pose }) => ({
                        id,
                        pose,
                        scores: { identity: 5, costume: 5, pose: 5, technical: 5 },
                        fatalIssues: [],
                        summary: 'Mock identity-consistent pose.',
                      })),
                      selections: actionPoses.map((pose) => ({
                        pose,
                        candidateId: firstByPose[pose].id,
                        rationale: 'Mock selection.',
                      })),
                      setReview: {
                        accepted: true,
                        identityConsistency: 5,
                        costumeConsistency: 5,
                        scaleConsistency: 5,
                        poseReadability: 5,
                        fatalIssues: [],
                        summary: 'Mock complete pose set.',
                      },
                      retryPoses: [],
                    };
                    let rawDecision: unknown = mockDecision;
                    if (!mockImages) {
                      const prompt = buildFighterPoseJudgePrompt(
                        entry.character.name,
                        descriptors,
                        actionPoses,
                        fighterSpec.artDirection,
                      );
                      rawDecision = await callLlm(
                        'review',
                        {
                          ...prompt,
                          jsonSchema: buildFighterPoseJudgeSchema(descriptors, actionPoses),
                          maxTokens: 6200,
                          timeoutMs: 120_000,
                        },
                        {
                          stage: 'building-assets',
                          label: `Muse reviewed ${entry.character.name}'s complete pose set`,
                          image: board,
                          reasoningEffort: 'low',
                        },
                      );
                    }
                    return normalizeFighterPoseJudgeDecision(rawDecision, descriptors, actionPoses);
                  };

                  let decision = await review(candidates);
                  if (!decision.setReview.accepted) {
                    const retryPoses = fighterPosesNeedingRetry(decision, actionPoses, 4);
                    if (retryPoses.length > 0) {
                      emit(
                        'building-assets',
                        `Repainting ${retryPoses.length} weak ${entry.character.name} poses with Muse guidance…`,
                      );
                      const alternatives = (
                        await settleAll(
                          retryPoses.flatMap(({ pose, guidance }) => [
                            generatePoseCandidate(pose, 'B', guidance),
                            generatePoseCandidate(pose, 'C', guidance),
                          ]),
                        )
                      ).filter((candidate): candidate is PoseCandidate => candidate !== null);
                      candidates.push(...alternatives);
                      decision = await review(candidates);
                    }
                  }
                  if (!decision.setReview.accepted) {
                    emit(
                      'building-assets',
                      `Muse still rejected ${entry.character.name}'s pose set after the bounded retry; using its highest-scoring locally valid combination`,
                    );
                  }
                  const selectedIds = bestFighterPoseCandidateIds(decision, actionPoses);
                  const selectedPoses = { idle: foundation.processed } as Record<
                    GeneratedFighterPose,
                    Buffer
                  >;
                  for (const pose of actionPoses) {
                    const selected = candidates.find(
                      (candidate) => candidate.pose === pose && candidate.id === selectedIds[pose],
                    );
                    if (!selected)
                      throw new Error(`Muse did not select ${entry.character.name} ${pose}`);
                    selectedPoses[pose] = selected.processed;
                  }
                  if (
                    mechanicalFallbacks.length === 0 &&
                    new Set(GENERATED_FIGHTER_POSES.map((pose) => sha256(selectedPoses[pose])))
                      .size !== GENERATED_FIGHTER_POSES.length
                  ) {
                    throw new Error(`${entry.character.name} pose set contained duplicate states`);
                  }
                  const atlas = await buildGeneratedFighterAtlas(selectedPoses);
                  await validateGeneratedFighterAtlas(atlas);
                  await assetWorkspace.store(
                    FIGHTER_ROSTER_ASSET_ROLES[entry.slot],
                    atlas,
                    FIGHTER_ROSTER_PIPELINE_PROMPT_VERSION,
                    pipelineHashes.get(entry.slot)!,
                  );
                  return [entry.slot, atlas] as const;
                }),
              );
              for (const result of atlasResults) {
                if (result.status === 'rejected') throw result.reason;
              }
              fighterArtStatus = { mode: 'generated', attempted: true };
            })()
          : Promise.resolve();

      let platformerPlayerArtStatus: GameMetaFile['platformerPlayerArt'];
      const platformerLeastBadActions: NonNullable<
        NonNullable<GameMetaFile['platformerPlayerArt']>['leastBadActions']
      > = [];

      type PlatformerIdentityFrames = { idle: Buffer; sideIdle: Buffer };
      let resolvePlatformerIdentity!: (frames: PlatformerIdentityFrames) => void;
      let rejectPlatformerIdentity!: (reason: unknown) => void;
      const platformerIdentityTask = new Promise<PlatformerIdentityFrames>((resolve, reject) => {
        resolvePlatformerIdentity = resolve;
        rejectPlatformerIdentity = reject;
      });
      void platformerIdentityTask.catch(() => {});
      const platformerPlayerSource = characterArtReferenceTask;
      // A platformer2 game's hero is the library body (platformer2HeroTask):
      // none of the generated player art, its judges or its failure apply.
      const platformerPlayerTask =
        spec.archetype === 'platformer' && !libraryHero
          ? platformerPlayerSource.then(async (playerReference): Promise<void> => {
              const colors = spec.palette
                .filter((hex) => {
                  const r = Number.parseInt(hex.slice(1, 3), 16);
                  const g = Number.parseInt(hex.slice(3, 5), 16);
                  const b = Number.parseInt(hex.slice(5, 7), 16);
                  return !(g > r * 1.15 && g > b * 1.15);
                })
                .join(', ');
              try {
                const pipelineFingerprint = JSON.stringify({
                  promptVersions: {
                    pose: GENERATED_PLATFORMER_POSE_PROMPT_VERSION,
                    idleJudge: PLATFORMER_IDLE_JUDGE_PROMPT_VERSION,
                    poseJudge: PLATFORMER_POSE_JUDGE_PROMPT_VERSION,
                    jumpJudge: PLATFORMER_JUMP_JUDGE_PROMPT_VERSION,
                  },
                  heroConcept: canonicalHeroConcept,
                  colors,
                  sourceKind: characterReferenceKind,
                });
                const pipelineSha = imagePromptHash(pipelineFingerprint, playerReference);
                const identityFrameCache = new ArtifactCache(
                  join(this.files.checkpointsDir, jobId, 'platformer-identity'),
                );
                const cached = Object.fromEntries(
                  GENERATED_PLATFORMER_POSES.map((pose) => [
                    pose,
                    assetWorkspace.load(
                      PLATFORMER_ASSET_ROLES[pose],
                      PLATFORMER_PLAYER_PIPELINE_PROMPT_VERSION,
                      pipelineSha,
                    ),
                  ]),
                ) as Record<GeneratedPlatformerPose, Buffer | null>;
                if (GENERATED_PLATFORMER_POSES.every((pose) => cached[pose])) {
                  const restored = cached as Record<GeneratedPlatformerPose, Buffer>;
                  await validateGeneratedPlatformerPoseSet(restored, { strictMotion: false });
                  resolvePlatformerIdentity(
                    identityFrameCache.read<PlatformerIdentityFrames>(pipelineSha) ?? {
                      idle: restored.idle,
                      sideIdle: restored.sideIdle,
                    },
                  );
                  emit('building-assets', 'Restored the selected platformer player animation');
                  platformerPlayerArtStatus = { mode: 'generated', attempted: true };
                  return;
                }

                type CandidateKind = 'idle' | 'side-anchor' | 'phase-a' | 'phase-b' | 'jump';
                interface Candidate {
                  id: string;
                  kind: CandidateKind;
                  reference: Buffer;
                  png: Buffer;
                }
                const generateCandidateUncached = async (
                  id: string,
                  kind: CandidateKind,
                  label: string,
                  prompt: string,
                  reference: Buffer,
                ): Promise<Candidate | null> => {
                  let raw: Buffer;
                  try {
                    raw = await callImage({
                      role: `platformer-${id}`,
                      label,
                      prompt,
                      reference,
                      size: '1024x1024',
                    });
                  } catch (error) {
                    throwIfSuspended(error);
                    if (!isOptionalGeneratedArtProviderFailure(error)) throw error;
                    validationFailure(`platformer-${id}`);
                    emit(
                      'building-assets',
                      `${label} was rejected; continuing the candidate pool…`,
                    );
                    return null;
                  }
                  try {
                    let normalizedReference = raw;
                    let processed;
                    try {
                      processed = await processGeneratedPlatformerPose(raw);
                    } catch (initialError) {
                      throwIfSuspended(initialError);
                      const recovery = await recoverGeneratedPlatformerGreenPanel(raw);
                      if (!recovery.recovered) throw initialError;
                      normalizedReference = recovery.image;
                      processed = await processGeneratedPlatformerPose(normalizedReference);
                    }
                    return {
                      id,
                      kind,
                      png: processed.png,
                      // Only identity foundations are used as future model
                      // references. Keep animation cache entries tiny.
                      reference:
                        kind === 'idle' || kind === 'side-anchor'
                          ? normalizedReference
                          : processed.png,
                    };
                  } catch (error) {
                    throwIfSuspended(error);
                    validationFailure(`platformer-${id}`);
                    feed(
                      'decision',
                      `${label} could not fit the sprite constraints`,
                      'building-assets',
                      {
                        category: 'sprite-validation',
                        candidateId: id,
                        reason: (error instanceof Error ? error.message : String(error)).slice(
                          0,
                          500,
                        ),
                      },
                    );
                    emit('building-assets', `${label} failed local sprite validation`);
                    return null;
                  }
                };

                const candidateCache = new ArtifactCache(
                  join(this.files.checkpointsDir, jobId, 'artifacts'),
                );
                const generateCandidate = (...args: Parameters<typeof generateCandidateUncached>) =>
                  candidateCache.getOrCompute(
                    imagePromptHash(
                      JSON.stringify([
                        'platformer-candidate-v1',
                        job.attempt,
                        GENERATED_PLATFORMER_POSE_PROMPT_VERSION,
                        args[0],
                        args[1],
                        args[3],
                      ]),
                      args[4],
                    ),
                    () => generateCandidateUncached(...args),
                  );

                const judge = async (
                  prompt: { system: string; user: string },
                  jsonSchema: Record<string, unknown>,
                  image: Buffer,
                  maxTokens: number,
                  label: string,
                  mockDecision: unknown,
                ): Promise<unknown> => {
                  if (mockImages) return mockDecision;
                  try {
                    return await callLlm(
                      'review',
                      {
                        ...prompt,
                        jsonSchema,
                        maxTokens,
                        timeoutMs: 120_000,
                      },
                      {
                        stage: 'building-assets',
                        label,
                        image,
                        reasoningEffort: 'low',
                      },
                    );
                  } catch (error) {
                    throwIfSuspended(error);
                    if (abort.signal.aborted) throw error;
                    throw new Error(
                      `platformer art review failed: ${error instanceof Error ? error.message : String(error)}`,
                    );
                  }
                };

                let idle: Candidate | undefined;
                let retryGuidance = '';
                let idleRetried = false;
                const idleRetryStarted = Date.now();
                for (let round = 1; round <= 2 && !idle; round++) {
                  emit(
                    'building-assets',
                    round === 1
                      ? 'Painting three player identity foundations…'
                      : 'Repainting the player identity foundations with Muse guidance…',
                  );
                  const offset = (round - 1) * 3;
                  const idleCandidates = (
                    await settleAll(
                      [1, 2, 3].map((index) => {
                        const id = `I${offset + index}`;
                        return generateCandidate(
                          id,
                          'idle',
                          `Player identity candidate ${id}`,
                          buildPlatformerIdleCandidatePrompt(id, {
                            sourceKind: characterReferenceKind,
                            heroConcept: canonicalHeroConcept,
                            colors,
                            ...(retryGuidance ? { retryGuidance } : {}),
                          }),
                          playerReference,
                        );
                      }),
                    )
                  ).filter((candidate): candidate is Candidate => candidate !== null);
                  if (idleCandidates.length === 0) {
                    idleRetried = true;
                    retryGuidance =
                      'Return exactly one centered, uncropped adult character on a completely flat #00ff00 background.';
                    continue;
                  }
                  const descriptors: PlatformerIdleCandidateDescriptor[] = idleCandidates.map(
                    ({ id }) => ({ id }),
                  );
                  const board = await buildPlatformerIdleJudgeBoard({
                    source: playerReference,
                    sourceKind: characterReferenceKind,
                    candidates: idleCandidates.map(({ id, reference: raw, png: processed }) => ({
                      id,
                      raw,
                      processed,
                    })),
                  });
                  const judgePrompt = buildPlatformerIdleJudgePrompt(descriptors, {
                    heroConcept: canonicalHeroConcept,
                    sourceKind: characterReferenceKind,
                  });
                  const mockDecision = {
                    sourceReview: { eyewear: 'absent', summary: 'Mock source identity.' },
                    candidateReviews: descriptors.map(({ id }) => ({
                      id,
                      eyewear: 'absent',
                      eyewearMatch: true,
                      scores: {
                        identity: 5,
                        faceAndHair: 5,
                        accessories: 5,
                        costume: 5,
                        proportions: 5,
                        pose: 5,
                        technical: 5,
                      },
                      fatalIssues: [],
                      summary: 'Mock identity-safe foundation.',
                    })),
                    selection: {
                      accepted: true,
                      candidateId: descriptors[0]!.id,
                      confidence: 1,
                      rationale: 'Mock selection.',
                      retryGuidance: '',
                    },
                  };
                  const decision = normalizePlatformerIdleJudgeDecision(
                    await judge(
                      judgePrompt,
                      buildPlatformerIdleJudgeSchema(descriptors),
                      board,
                      2600,
                      'Muse selected the player identity foundation',
                      mockDecision,
                    ),
                    descriptors,
                  );
                  const selectedId = decision.selection.accepted
                    ? decision.selection.candidateId
                    : bestPlatformerIdleCandidateId(decision);
                  idle = idleCandidates.find(({ id }) => id === selectedId);
                  emit(
                    'building-assets',
                    decision.selection.accepted
                      ? `Muse selected ${selectedId} as the player identity foundation`
                      : `Muse selected ${selectedId} as the best available player identity foundation`,
                  );
                }
                if (!idle) {
                  throw new Error('no locally valid front-idle identity foundation was available');
                }
                if (idleRetried) {
                  recordEarlyRepairEvent(
                    'entities',
                    'platformer-idle-candidate-retry',
                    [
                      {
                        code: 'PLATFORMER_IDLE_FOUNDATION_REJECTED',
                        path: '/assets/platformer-player/idle',
                        message: retryGuidance.slice(0, 240),
                      },
                    ],
                    [],
                    idleRetryStarted,
                    'fixed',
                  );
                }
                const idleReference = await prepareGeneratedPlatformerReference(idle.reference);

                const sideAnchor = await generateCandidate(
                  'side-anchor',
                  'side-anchor',
                  'Player neutral side identity anchor',
                  buildPlatformerSideAnchorPrompt({ colors }),
                  idleReference,
                );
                if (!sideAnchor) {
                  throw new Error('the neutral side identity anchor failed local validation');
                }
                const identityFrames = { idle: idle.png, sideIdle: sideAnchor.png };
                identityFrameCache.write(pipelineSha, identityFrames);
                resolvePlatformerIdentity(identityFrames);
                const sideReference = await prepareGeneratedPlatformerReference(
                  sideAnchor.reference,
                );

                emit('building-assets', 'Painting six run candidates and three jump poses…');
                const runTasks: Array<Promise<Candidate | null>> = [];
                for (let index = 1; index <= 3; index++) {
                  runTasks.push(
                    generateCandidate(
                      `A${index}`,
                      'phase-a',
                      `Player run Phase A candidate ${index}`,
                      buildPlatformerPhaseACandidatePrompt(index, { colors }),
                      sideReference,
                    ),
                    generateCandidate(
                      `B${index}`,
                      'phase-b',
                      `Player run Phase B candidate ${index}`,
                      buildPlatformerPhaseBCandidatePrompt(index, { colors }),
                      sideReference,
                    ),
                  );
                }
                const [runResults, jumpResults] = await settleAll([
                  settleAll(runTasks),
                  settleAll(
                    [1, 2, 3].map((index) =>
                      generateCandidate(
                        `J${index}`,
                        'jump',
                        `Player jump candidate ${index}`,
                        buildPlatformerJumpCandidatePrompt(index, {
                          heroConcept: canonicalHeroConcept,
                          colors,
                        }),
                        sideReference,
                      ),
                    ),
                  ),
                ]);
                const sourceKind = characterReferenceKind;
                const selectJump = async () => {
                  const jumpCandidates = jumpResults.filter(
                    (candidate): candidate is Candidate => candidate !== null,
                  );
                  const reviewJumpCandidates = async (candidates: Candidate[]) => {
                    const jumpDescriptors: PlatformerJumpCandidateDescriptor[] = candidates.map(
                      ({ id }) => ({ id }),
                    );
                    const board = await buildPlatformerJumpJudgeBoard({
                      source: playerReference,
                      sourceKind,
                      idle: idle.png,
                      sideAnchor: sideAnchor.png,
                      candidates: candidates.map(({ id, png: processed }) => ({ id, processed })),
                    });
                    const mockDecision = {
                      candidateReviews: jumpDescriptors.map(({ id }) => ({
                        id,
                        scores: { identity: 5, costume: 5, pose: 5, technical: 5 },
                        fatalIssues: [],
                        summary: 'Mock identity-safe jump candidate.',
                      })),
                      selection: {
                        accepted: true,
                        candidateId: jumpDescriptors[0]!.id,
                        confidence: 1,
                        rationale: 'Mock selection.',
                        retryGuidance: '',
                      },
                    };
                    return normalizePlatformerJumpJudgeDecision(
                      await judge(
                        buildPlatformerJumpJudgePrompt(jumpDescriptors, {
                          heroConcept: canonicalHeroConcept,
                          sourceKind,
                        }),
                        buildPlatformerJumpJudgeSchema(jumpDescriptors),
                        board,
                        2400,
                        'Muse selected the player jump pose',
                        mockDecision,
                      ),
                      jumpDescriptors,
                    );
                  };

                  let jumpDecision =
                    jumpCandidates.length > 0
                      ? await reviewJumpCandidates(jumpCandidates)
                      : undefined;
                  const initialJumpGuidance =
                    jumpDecision?.selection.retryGuidance ||
                    'Return the same complete canonical costume and adult identity in a clear RIGHT-facing airborne jump.';
                  let jumpRetried = false;
                  const jumpRetryStarted = Date.now();
                  if (!jumpDecision?.selection.accepted) {
                    jumpRetried = true;
                    emit(
                      'building-assets',
                      'Repainting three jump poses with Muse wardrobe guidance…',
                    );
                    const retryResults = await settleAll(
                      [4, 5, 6].map((index) =>
                        generateCandidate(
                          `J${index}`,
                          'jump',
                          `Player jump retry candidate ${index}`,
                          buildPlatformerJumpCandidatePrompt(index, {
                            heroConcept: canonicalHeroConcept,
                            colors,
                            retryGuidance: initialJumpGuidance,
                          }),
                          sideReference,
                        ),
                      ),
                    );
                    const retryCandidates = retryResults.filter(
                      (candidate): candidate is Candidate => candidate !== null,
                    );
                    jumpCandidates.push(...retryCandidates);
                    if (retryCandidates.length > 0) {
                      jumpDecision = await reviewJumpCandidates(jumpCandidates);
                    }
                  }
                  const selectedJumpId = jumpDecision?.selection.accepted
                    ? jumpDecision.selection.candidateId
                    : jumpDecision
                      ? bestPlatformerJumpCandidateId(jumpDecision)
                      : null;
                  const selectedJump = jumpCandidates.find(({ id }) => id === selectedJumpId);
                  const jump = selectedJump?.png ?? sideAnchor.png;
                  if (selectedJump) {
                    emit(
                      'building-assets',
                      jumpDecision?.selection.accepted
                        ? `Muse selected ${selectedJump.id} for the player jump pose`
                        : `Muse selected ${selectedJump.id} as the best available player jump pose`,
                    );
                  } else {
                    emit(
                      'building-assets',
                      'Jump candidates were unusable; keeping the generated side pose for jumping',
                    );
                  }
                  if (jumpRetried) {
                    recordEarlyRepairEvent(
                      'entities',
                      'platformer-jump-candidate-retry',
                      [
                        {
                          code: 'PLATFORMER_JUMP_CONTINUITY_REJECTED',
                          path: '/assets/platformer-player/jump',
                          message: initialJumpGuidance.slice(0, 240),
                        },
                      ],
                      [],
                      jumpRetryStarted,
                      jumpDecision?.selection.accepted ? 'fixed' : 'downgraded',
                    );
                  }
                  return jump;
                };
                const selectRun = async () => {
                  const runCandidates = runResults.filter(
                    (candidate): candidate is Candidate & { kind: 'phase-a' | 'phase-b' } =>
                      candidate?.kind === 'phase-a' || candidate?.kind === 'phase-b',
                  );
                  const descriptors: PlatformerPoseCandidateDescriptor[] = runCandidates.map(
                    ({ id, kind }) => ({ id, kind }),
                  );
                  if (!descriptors.some(({ kind }) => kind === 'phase-a')) {
                    throw new Error('all Phase A run candidates failed local validation');
                  }
                  if (!descriptors.some(({ kind }) => kind === 'phase-b')) {
                    throw new Error('all Phase B run candidates failed local validation');
                  }
                  const pairBoard = await buildPlatformerPoseJudgeBoard({
                    source: playerReference,
                    sourceKind: characterReferenceKind,
                    idle: idle.png,
                    sideAnchor: sideAnchor.png,
                    candidates: runCandidates.map(({ id, kind, png: processed }) => ({
                      id,
                      kind,
                      processed,
                    })),
                  });
                  const pairPrompt = buildPlatformerPoseJudgePrompt(
                    descriptors,
                    characterReferenceKind,
                  );
                  const firstA = descriptors.find(({ kind }) => kind === 'phase-a')!.id;
                  const firstB = descriptors.find(({ kind }) => kind === 'phase-b')!.id;
                  const mockPairDecision = {
                    anchorReview: {
                      identity: 5,
                      sideView: 5,
                      costume: 5,
                      fatalIssues: [],
                      summary: 'Mock side anchor.',
                    },
                    candidateReviews: descriptors.map(({ id, kind }) => ({
                      id,
                      kind,
                      scores: { identity: 5, costume: 5, pose: 5, technical: 5 },
                      fatalIssues: [],
                      summary: 'Mock usable run candidate.',
                    })),
                    pairReviews: descriptors
                      .filter(({ kind }) => kind === 'phase-a')
                      .flatMap(({ id: phaseAId }) =>
                        descriptors
                          .filter(({ kind }) => kind === 'phase-b')
                          .map(({ id: phaseBId }) => ({
                            phaseAId,
                            phaseBId,
                            legAlternation: 5,
                            armAlternation: 5,
                            pairConsistency: 5,
                            fatalIssues: [],
                            summary: 'Mock visibly alternating pair.',
                          })),
                      ),
                    selection: {
                      accepted: true,
                      phaseAId: firstA,
                      phaseBId: firstB,
                      confidence: 1,
                      rationale: 'Mock selection.',
                      retryGuidance: '',
                    },
                  };
                  const pairDecision = normalizePlatformerPoseJudgeDecision(
                    await judge(
                      pairPrompt,
                      buildPlatformerPoseJudgeSchema(descriptors),
                      pairBoard,
                      4000,
                      'Muse selected the player run animation',
                      mockPairDecision,
                    ),
                    descriptors,
                  );
                  const selectedPair = pairDecision.selection.accepted
                    ? pairDecision.selection
                    : bestPlatformerPosePair(pairDecision);
                  if (!selectedPair) throw new Error('Muse did not return any run-pair reviews');
                  const walk1 = runCandidates.find(({ id }) => id === selectedPair.phaseAId)!;
                  const walk2 = runCandidates.find(({ id }) => id === selectedPair.phaseBId)!;
                  emit(
                    'building-assets',
                    pairDecision.selection.accepted
                      ? `Muse selected ${walk1.id} + ${walk2.id} for the player run animation`
                      : `Muse selected ${walk1.id} + ${walk2.id} as the best available run animation`,
                  );

                  return { walk1, walk2 };
                };
                const [jump, { walk1, walk2 }] = await settleAll([selectJump(), selectRun()]);

                const generated = await alignGeneratedPlatformerPoseCanvases({
                  idle: idle.png,
                  sideIdle: sideAnchor.png,
                  walk1: walk1.png,
                  walk2: walk2.png,
                  jump,
                });
                await validateGeneratedPlatformerPoseSet(generated, { strictMotion: false });
                await settleAll(
                  GENERATED_PLATFORMER_POSES.map((pose) =>
                    assetWorkspace.store(
                      PLATFORMER_ASSET_ROLES[pose],
                      generated[pose],
                      PLATFORMER_PLAYER_PIPELINE_PROMPT_VERSION,
                      pipelineSha,
                    ),
                  ),
                );
                platformerPlayerArtStatus = { mode: 'generated', attempted: true };
              } catch (error) {
                throwIfSuspended(error);
                if (abort.signal.aborted) throw error;
                await settleAll([
                  assetWorkspace.discard(Object.values(PLATFORMER_ASSET_ROLES)),
                  assetWorkspace.discardPrivate('platformerReference'),
                  assetWorkspace.discardPrivate('platformerSideReference'),
                ]);
                const reason =
                  error instanceof Error
                    ? error.message.slice(0, 240)
                    : 'Generated platformer pose set failed validation';
                emit(
                  'building-assets',
                  `Platformer player generation failed without a mechanically valid complete set (${reason.slice(0, 120)})`,
                );
                if (error instanceof PipelineError || error instanceof GeneratedAssetStorageError) {
                  throw error;
                }
                throw new PipelineError('image-invalid', reason, 'building-assets');
              }
            })
          : Promise.resolve();

      void platformerPlayerTask.catch(rejectPlatformerIdentity);
      const platformerActionsTask =
        spec.archetype === 'platformer' && !libraryHero && spec.actionPoseVersion === 1
          ? platformerIdentityTask.then(async (base) => {
              try {
                await generatePlatformerActions({
                  cache: new ArtifactCache(join(this.files.checkpointsDir, jobId, 'actions')),
                  attempt: job.attempt,
                  spec,
                  base,
                  referenceMode: 'identity',
                  source: await characterArtReferenceTask,
                  sourceKind: characterReferenceKind,
                  wardrobe: {
                    heroConcept: canonicalHeroConcept,
                    colors: spec.palette
                      .filter((hex) => {
                        const r = parseInt(hex.slice(1, 3), 16),
                          g = parseInt(hex.slice(3, 5), 16),
                          b = parseInt(hex.slice(5, 7), 16);
                        return !(g > r * 1.15 && g > b * 1.15);
                      })
                      .join(', '),
                  },
                  workspace: assetWorkspace,
                  generate: (pose, prompt, reference) =>
                    callImage({
                      role: `platformer-action-${pose}`,
                      label: `Painting player ${pose}`,
                      prompt,
                      reference,
                      size: '1024x1024',
                    }),
                  judge: async (prompt, jsonSchema, image, mockDecision) =>
                    mockImages
                      ? mockDecision
                      : callLlm(
                          'review',
                          { ...prompt, jsonSchema, maxTokens: 3000, timeoutMs: 120_000 },
                          {
                            stage: 'building-assets',
                            label: 'Reviewing player action poses',
                            image,
                            reasoningEffort: 'low',
                          },
                        ),
                  report: (message) => emit('building-assets', message),
                  rejected: (pose) => validationFailure(`platformer-action-${pose}`),
                  leastBad: (pose, source) => {
                    platformerLeastBadActions.push({ pose, source });
                    emit('building-assets', `Muse kept the closest ${pose} pose`);
                  },
                });
              } catch (error) {
                throwIfSuspended(error);
                if (
                  abort.signal.aborted ||
                  error instanceof PipelineError ||
                  error instanceof GeneratedAssetStorageError
                )
                  throw error;
                throw new PipelineError(
                  'image-invalid',
                  error instanceof Error ? error.message : String(error),
                  'building-assets',
                );
              }
            })
          : Promise.resolve();

      // Rigid-limb run in-betweens from SAM 3.1 (see platformer-run-rig.ts).
      // Off until every kiosk can read the two new assets; never fails a game:
      // without them the player computes pixel-shift in-betweens itself.
      const platformerRunRigTask =
        spec.archetype === 'platformer' &&
        !libraryHero &&
        process.env.SPARKADE_PLATFORMER_RUN_RIG === '1'
          ? platformerPlayerTask.then(async () => {
              const read = (role: 'platformerWalk1' | 'platformerSideIdle' | 'platformerWalk2') => {
                const entry = generatedAssetForRole(assetWorkspace.dir, role);
                return entry ? readFileSync(join(assetWorkspace.dir, entry.filename)) : null;
              };
              const walk1 = read('platformerWalk1');
              const sideIdle = read('platformerSideIdle');
              const walk2 = read('platformerWalk2');
              if (!walk1 || !sideIdle || !walk2) return;
              const fingerprint = sha256(Buffer.concat([walk1, sideIdle, walk2]));
              const decisions = new ArtifactCache(
                join(this.files.checkpointsDir, jobId, 'run-rig'),
              );
              const decisionKey = `${PLATFORMER_RUN_RIG_VERSION}:${fingerprint}`;
              if (
                decisions.read<'pixel shift'>(decisionKey) ||
                (assetWorkspace.load(
                  'platformerRunMid1',
                  PLATFORMER_RUN_RIG_VERSION,
                  fingerprint,
                ) &&
                  assetWorkspace.load('platformerRunMid2', PLATFORMER_RUN_RIG_VERSION, fingerprint))
              )
                return;
              let sam: MetaSamAdapter | null = null;
              const segment: RunRigSegment = async (png, concept) => {
                const role = 'platformer-run-rig';
                let requestId: string | undefined;
                let masks: Awaited<ReturnType<RunRigSegment>>['masks'];
                if (this.durable) {
                  if (!this.durable.segment) throw new Error('segmentation is unavailable here');
                  const result = await this.durable.segment({ role, concept, image: png });
                  masks = result.masks;
                  requestId = (result as { durableRequestId?: string }).durableRequestId;
                } else if (mockImages) {
                  masks = [];
                } else {
                  sam ??= new MetaSamAdapter({
                    baseUrl: imageConfig.baseUrl,
                    apiKeyEnv: imageConfig.apiKeyEnv,
                    timeoutMs: imageConfig.timeoutMs,
                  });
                  const adapter = sam;
                  masks = [
                    ...(
                      await this.withImageCallSlot(abort.signal, () =>
                        adapter.segmentImage(png, concept, { signal: abort.signal }),
                      )
                    ).masks,
                  ];
                }
                this.db.insertUsage({
                  jobId,
                  gameId,
                  requestId,
                  stage: `segment:${role}`,
                  model: META_SAM_MODEL,
                  provider: mockImages ? 'mock' : 'meta-sam',
                  inputTokens: 0,
                  outputTokens: 0,
                  costUsd: mockImages ? 0 : META_SAM_PRICE_PER_IMAGE_USD,
                  failed: false,
                  repair: false,
                });
                return { masks };
              };
              try {
                const rig = await buildRigRunInbetweens(
                  {
                    walk1: await decodeRigImage(walk1),
                    sideIdle: await decodeRigImage(sideIdle),
                    walk2: await decodeRigImage(walk2),
                  },
                  segment,
                );
                if (rig.runMid1.method === 'pixel shift' && rig.runMid2.method === 'pixel shift') {
                  // The player computes these itself; remember not to ask SAM again.
                  decisions.write(decisionKey, 'pixel shift');
                  return;
                }
                await settleAll(
                  (['runMid1', 'runMid2'] as const).map(async (key) =>
                    assetWorkspace.store(
                      key === 'runMid1' ? 'platformerRunMid1' : 'platformerRunMid2',
                      await encodeRigImage(rig[key].image),
                      PLATFORMER_RUN_RIG_VERSION,
                      fingerprint,
                    ),
                  ),
                );
                emit('building-assets', 'Added in-between frames to the hero’s run');
              } catch (error) {
                throwIfSuspended(error);
                if (abort.signal.aborted) throw error;
                await assetWorkspace
                  .discard(['platformerRunMid1', 'platformerRunMid2'])
                  .catch(() => {});
              }
            })
          : Promise.resolve();

      // platformer2: the hero made from the photo (started after the design)
      // or, without one, from the key art; stored as the game's own sheets.
      let platformer2HeroRecord: Platformer2HeroRecord | undefined;
      /** Open early: the tries the first pass left out, made after it is stored. */
      let platformer2HeroRepair: (() => Promise<void>) | null = null;
      /** A cloud job that opens early: stores the hero from the tries there
       * are, once, to be played until its last tries are in. */
      const showHeroSoFar = async (): Promise<void> => {
        const hero = await heroSoFar?.();
        if (!hero) return;
        try {
          if (!generatedAssetForRole(assetWorkspace.dir, 'platformer2HeroManifest'))
            await assetWorkspace.storePlatformer2Hero(PLATFORMER2_ARCHETYPE, hero, { early: true });
          platformer2HeroRecord = hero.record;
        } catch (error) {
          console.warn('the hero so far was not kept:', error);
        }
      };
      const platformer2HeroTask: Promise<void> = makeHero
        ? (async () => {
            const make = makeHero;
            const fromKeyArt = () =>
              keyArtTask.then(
                (keyArt) =>
                  make({
                    image: keyArt,
                    kind: 'picture',
                    description: pictureDescription(canonicalHeroConcept),
                  }),
                (error: unknown) => {
                  // A cloud pass still waiting for the key art: not a failed one.
                  throwIfSuspended(error);
                  return make(null);
                },
              );
            // No photo: the head started from the early key art is kept only
            // with that key art; a repainted key art gets its own head.
            let hero = await (
              heroFromPhotoTask ??
              (earlyKeyArtCheck
                ? earlyKeyArtCheck.then((check) =>
                    check?.kept && check.early.hero ? check.early.hero : fromKeyArt(),
                  )
                : fromKeyArt())
            ).catch(async (error: unknown) => {
              if (error instanceof PipelineSuspended) await showHeroSoFar();
              throw error;
            });
            // Open early made first tries only. A hero those cannot make (it
            // fell back to the plain head) is made whole now, as without the
            // setting. One they can make is stored as it is, and the tries
            // it left out are made after it (platformer2HeroRepairTask).
            if (opensEarly && hero.record.retries.skippedForTime > 0) {
              const head = heroHeads.get(hero) ?? null;
              if (hero.record.outcome !== 'generated') hero = await make(head, 'whole');
              else
                platformer2HeroRepair = async () => {
                  try {
                    const whole = await make(head, 'repair');
                    if (whole.record.outcome !== 'generated' || !whole.record.retries.made) return;
                    await assetWorkspace.storePlatformer2Hero(PLATFORMER2_ARCHETYPE, whole);
                    platformer2HeroRecord = whole.record;
                    feed(
                      'asset',
                      'Wrote the hero sheet again after its second pass',
                      'building-assets',
                      {
                        hero: 'rewritten',
                        outcome: whole.record.outcome,
                        bodyId: whole.record.body.id,
                      },
                    );
                  } catch (error) {
                    if (!abort.signal.aborted)
                      console.warn('the hero’s second pass was not kept:', error);
                  }
                };
            }
            let record = hero.record;
            try {
              await assetWorkspace.storePlatformer2Hero(PLATFORMER2_ARCHETYPE, hero);
            } catch (error) {
              throwIfSuspended(error);
              if (error instanceof GeneratedAssetStorageError) throw error;
              // A sheet the store refuses: the built-in plain mannequin instead.
              const reason = `The hero sheet could not be stored (${error instanceof Error ? error.message.slice(0, 200) : String(error)}).`;
              await assetWorkspace.storePlatformer2Hero(PLATFORMER2_ARCHETYPE, {
                ...builtinPlainHero(),
                promptVersion: PLATFORMER2_HERO_PROMPT_VERSIONS['builtin-plain'],
              });
              record = {
                ...record,
                outcome: 'builtin-plain',
                fallback: {
                  used: true,
                  reason: [record.fallback.reason, reason].filter(Boolean).join(' '),
                },
              };
            }
            platformer2HeroRecord = record;
            feed('asset', 'Wrote the hero sheet', 'building-assets', {
              hero: 'written',
              outcome: record.outcome,
              bodyId: record.body.id,
            });
          })()
        : Promise.resolve();

      const platformer2HeroRepairTask: Promise<void> = platformer2HeroTask.then(
        () => platformer2HeroRepair?.(),
        () => {},
      );

      const finishingTasks: Promise<unknown>[] = [
        platformer2HeroTask,
        platformer2HeroRepairTask,
        platformer2TerrainTask,
        storyTask,
        racingPackTask,
        platformerBackdropTask,
        hshooterBackdropTask,
        shooterBackdropTask,
        hshooterBossTask,
        hshooterEnemyTask,
        shooterBossTask,
        shooterEnemyTask,
        adventureRoomPlateTask,
        adventureEnemyTask,
        adventureObjectTask,
        adventureBossTask,
        platformerBossTask,
        platformerEnemyTask,
        platformerPropTask,
        fighterArenaTask,
        fighterTask,
        platformerPlayerTask,
        platformerActionsTask,
        platformerRunRigTask,
        adventurePlayerTask,
        portraitTask,
        portraitDefeatTask,
        playerCraftTask,
        ...(paintedWork ? [paintedWork.painted, paintedWork.music] : []),
        // The other games' story cards wait for the cover; these games' do not
        // (`flownStoryTask`). One that could not be painted is no reason to lose
        // the game.
        ...(fighter2Work || racing2Work || adventure2Work
          ? [
              keyArtTask.catch((error: unknown) => {
                throwIfSuspended(error);
                if (abort.signal.aborted) throw error;
                console.warn('the cover could not be painted:', error);
              }),
            ]
          : []),
      ];

      // Write the game as it stands into staging: game.json, mechanics.json
      // and meta.json. Called once for an ordinary job; a platformer2 game
      // that opens early is written at the open, after each late piece, and
      // once more at the end.
      const storeGame = (earlyOpen?: GameMetaFile['earlyOpen']) => {
        // A V2 game is stored as its own type (game.json, meta, row); it was
        // designed, validated and painted as the type it is a version of.
        const storedSpec:
          | GameSpec
          | Platformer2Spec
          | Shooter2Spec
          | HShooter2Spec
          | Fighter2Spec
          | Racing2Spec
          | Adventure2Spec =
          libraryHero && spec.archetype === 'platformer'
            ? toPlatformer2Spec(spec)
            : shooter2World && spec.archetype === 'shooter'
              ? toShooter2Spec(spec, shooter2Flight(spec, shooter2World))
              : hshooter2World && spec.archetype === 'hshooter'
                ? toHShooter2Spec(spec, hshooter2Flight(spec, hshooter2World))
                : fighter2World && spec.archetype === 'fighter'
                  ? toFighter2Spec(castFighter2(spec, fighter2World))
                  : racing2World && spec.archetype === 'racing'
                    ? toRacing2Spec(castRacing2(worded(spec), racing2World))
                    : adventure2World && spec.archetype === 'adventure'
                      ? adventure2SpecOf(spec, adventure2World)
                      : spec;
        const storedArchetype = storedSpec.archetype as ArchetypeId;
        const storedArchetypeVersion = runtimeArchetypes[storedSpec.archetype].version;
        if (storedSpec !== spec) {
          const problems = diagnosticsForSpec(storedSpec);
          if (problems.length)
            throw new PipelineError(
              'validation-failed',
              `The stored ${storedArchetype} game does not validate: ${problems[0]!.path} ${problems[0]!.message}`,
              'validating',
            );
          if (libraryHero && !platformer2HeroRecord)
            throw new PipelineError(
              'internal',
              'The platformer2 hero was not stored',
              'building-assets',
            );
        }
        writeFileSync(join(staging, 'game.json'), JSON.stringify(storedSpec, null, 1));
        writeFileSync(
          join(staging, 'mechanics.json'),
          JSON.stringify(mechanicalFingerprint(spec), null, 2),
        );
        const stageCfg = config.stages.design;
        const meta: GameMetaFile = {
          id: gameId,
          status: 'ready',
          createdAt: job.createdAt,
          archetype: storedArchetype,
          seed: job.seed,
          engineVersion: ENGINE_VERSION,
          archetypeVersion: storedArchetypeVersion,
          specVersion: SPEC_VERSION,
          title: spec.meta.title,
          tagline: spec.meta.tagline,
          sourcePrompt: job.promptText,
          sourceKind: job.sourceKind,
          ...(job.presetId ? { presetId: job.presetId } : {}),
          // The V2 types are not in ArchetypeId on purpose.
          ...(job.requestedArchetype
            ? { requestedArchetype: job.requestedArchetype as ArchetypeId }
            : {}),
          ...(job.creationBrief ? { creationBrief: job.creationBrief } : {}),
          hadPhoto: !!photo,
          model: stageCfg.model,
          provider: process.env.SPARKADE_PROVIDER ?? stageCfg.provider,
          costUsd: this.db.gameCost(gameId),
          costBreakdown: this.db.usageForGame(gameId),
          priceSnapshot: snapshot,
          imagePriceSnapshot: {
            model: imageModel,
            perImageUsd: mockImages ? 0 : imagePrice,
          },
          ...(fighterArtStatus ? { fighterArt: fighterArtStatus } : {}),
          ...(racingArtStatus ? { racingArt: racingArtStatus } : {}),
          ...(fighterArenaArtStatus ? { fighterArenaArt: fighterArenaArtStatus } : {}),
          ...(platformerPlayerArtStatus
            ? {
                platformerPlayerArt: {
                  ...platformerPlayerArtStatus,
                  ...(platformerLeastBadActions.length
                    ? { leastBadActions: platformerLeastBadActions }
                    : {}),
                },
              }
            : {}),
          ...(platformerBossArtStatus ? { platformerBossArt: platformerBossArtStatus } : {}),
          ...(platformerEnemyArtStatus ? { platformerEnemyArt: platformerEnemyArtStatus } : {}),
          ...(platformerPropArtStatus ? { platformerPropArt: platformerPropArtStatus } : {}),
          ...(platformerBackdropArtStatus
            ? { platformerBackdropArt: platformerBackdropArtStatus }
            : {}),
          ...(hshooterBackdropArtStatus ? { hshooterBackdropArt: hshooterBackdropArtStatus } : {}),
          ...(shooterBackdropArtStatus ? { shooterBackdropArt: shooterBackdropArtStatus } : {}),
          ...(hshooterBossArtStatus ? { hshooterBossArt: hshooterBossArtStatus } : {}),
          ...(hshooterEnemyArtStatus ? { hshooterEnemyArt: hshooterEnemyArtStatus } : {}),
          ...(shooterBossArtStatus ? { shooterBossArt: shooterBossArtStatus } : {}),
          ...(shooterEnemyArtStatus ? { shooterEnemyArt: shooterEnemyArtStatus } : {}),
          ...(adventureRoomPlateArtStatus
            ? { adventureRoomPlateArt: adventureRoomPlateArtStatus }
            : {}),
          ...(adventurePlayerArtStatus ? { adventurePlayerArt: adventurePlayerArtStatus } : {}),
          ...(adventureBossArtStatus ? { adventureBossArt: adventureBossArtStatus } : {}),
          ...(adventureEnemyArtStatus ? { adventureEnemyArt: adventureEnemyArtStatus } : {}),
          ...(adventureObjectArtStatus ? { adventureObjectArt: adventureObjectArtStatus } : {}),
          ...(hshooterPlayerCraftArtStatus
            ? { hshooterPlayerCraftArt: hshooterPlayerCraftArtStatus }
            : {}),
          ...(shooterPlayerCraftArtStatus
            ? { shooterPlayerCraftArt: shooterPlayerCraftArtStatus }
            : {}),
          ...(platformer2HeroRecord
            ? {
                platformer2Hero: {
                  ...platformer2HeroRecord,
                  ...heroUsageTotals(
                    this.db.usageForGame(gameId),
                    characterPipeline(platformer2HeroRecord.pipeline).labelPrefix,
                  ),
                },
              }
            : {}),
          ...(earlyOpen ? { earlyOpen } : {}),
        };
        writeFileSync(join(staging, 'meta.json'), JSON.stringify(meta, null, 2));
        return { meta, storedArchetype, storedArchetypeVersion };
      };

      // ---- "open early" (platformer2.openEarly, racing2.openEarly and so on) --
      // The game is copied into place and marked ready as soon as its hero and
      // key art are done and the rest of level 1's art (level 1 background,
      // opening picture, enemies, props, portrait) has either settled or is
      // more than a grace period late; a late piece opens with the stand-in
      // the game already draws when that art is missing. Everything else (the
      // later backgrounds, boss, ending pictures) keeps painting in staging.
      // Each piece that lands is copied into the stored game with one more
      // whole-folder swap, and the roles still on the way are kept in
      // `finishing` for GET /api/games/:id. After the open nothing fails the
      // game: work that cannot finish leaves the stand-in it already has.
      //
      // A cloud job (opensInCloud) has no background: each pass runs until
      // everything left waits for its host. The first pass that ends with all
      // of level 1 made puts the game in place, every later one puts it there
      // again with what has landed since, and the host offers it to the kiosk
      // from its checkpoint (durable-pass.ts, `early`). There is no grace
      // period, so level 1 never opens with stand-ins: a piece of it that is
      // late only makes the game open later, at worst when it is finished. A
      // failure after the open is the host's to settle (lib/generation/steps.ts
      // in apps/site): it tries again, then keeps the game as it was opened.
      //
      // A racing2, shooter2, hshooter2 or adventure2 game opens by the same
      // steps, in fewer: in both places it opens once its first level can be
      // played, which is when the file it reads its pictures by is written
      // (`racing2Art` and so on), and has its song. Its cover, its story cards
      // and the other levels come later.
      const opensNow = opensEarly || (paintedOpensEarly && !this.durable);
      const opensInPasses = opensInCloud || (paintedOpensEarly && !!this.durable);
      const [firstLevel, laterLevels] = racing2Work
        ? (['Race 1', 'races'] as const)
        : (['Level 1', 'levels'] as const);
      const openedBy = !paintedOpensEarly
        ? null
        : shooter2Work
          ? {
              work: shooter2Work,
              art: SHOOTER2_ART_ROLE,
              pictures: SHOOTER2_GROUNDS.flatMap(shooter2GroundRoles),
              music: SHOOTER2_MUSIC_ROLES,
            }
          : hshooter2Work
            ? {
                work: hshooter2Work,
                art: HSHOOTER2_ART_ROLE,
                pictures: HSHOOTER2_PLACES.flatMap((place) => [
                  ...hshooter2WallRoles(place),
                  ...hshooter2BackdropRoles(place),
                ]),
                music: HSHOOTER2_MUSIC_ROLES,
              }
            : racing2Work
              ? {
                  work: racing2Work,
                  art: RACING2_ART_ROLE,
                  pictures: Object.values(RACING2_SKY_ROLES),
                  music: RACING2_MUSIC_ROLES,
                }
              : adventure2Work
                ? {
                    work: adventure2Work,
                    art: ADVENTURE2_ART_ROLE,
                    pictures: adventure2PictureRoles(adventure2Idea!),
                    music: ADVENTURE2_MUSIC_ROLES,
                  }
                : null;
      let opened: { playableAfterMs: number; notReadyAtOpen: string[] } | null =
        (opensInPasses && this.files.readMeta(gameId)?.earlyOpen) || null;
      const storyRoles = ['storyIntro', 'storyBoss', 'storyVictory', 'storyDefeat'];
      const lateArt: ReadonlyArray<readonly [Promise<unknown>, readonly string[]]> = openedBy
        ? [
            [keyArtTask, ['keyArt']],
            [storyTask, storyRoles],
            [openedBy.work.painted, openedBy.pictures],
            [openedBy.work.music, Object.values(openedBy.music)],
            [portraitTask, ['generatedPortrait']],
            [portraitDefeatTask, ['generatedPortraitDefeat']],
          ]
        : [
            [platformerBackdropTask, Object.values(PLATFORMER_BACKDROP_ASSET_ROLES)],
            [storyTask, storyRoles],
            [platformerBossTask, ['platformerBoss']],
            [platformerEnemyTask, Object.values(PLATFORMER_ENEMY_ASSET_ROLES)],
            [
              platformerPropTask,
              [
                ...Object.values(PLATFORMER_PROP_ASSET_ROLES),
                ...Object.values(PLATFORMER_FIXTURE_ASSET_ROLES),
              ],
            ],
            [portraitTask, ['generatedPortrait']],
            [portraitDefeatTask, ['generatedPortraitDefeat']],
            [platformer2HeroRepairTask, []],
            [platformer2TerrainTask, PLATFORMER2_TERRAIN_ROLES],
          ];
      let syncing: Promise<void> = Promise.resolve();
      let syncQueued = false;
      let stopSyncing = false;
      const lateWork: Array<{ roles: readonly string[]; settled: boolean }> = [];
      const pendingRoles = (): string[] =>
        [...new Set(lateWork.filter((work) => !work.settled).flatMap((work) => work.roles))].filter(
          (role) => !storedRoles.has(role),
        );
      const scheduleSync = (): void => {
        if (!opened || stopSyncing || syncQueued) return;
        syncQueued = true;
        syncing = syncing.then(async () => {
          // A short pause so pieces that land together are copied together.
          await sleep(OPEN_EARLY_COPY_PAUSE_MS, abort.signal).catch(() => {});
          syncQueued = false;
          if (!opened || stopSyncing || abort.signal.aborted || this.canceled.has(jobId)) return;
          try {
            storeGame(opened);
            const pending = pendingRoles();
            await assetWorkspace.whileQuiet(() => this.files.publishCopy(jobId, gameId));
            this.finishing.set(gameId, { pending });
            this.db.setGameCost(gameId, this.db.gameCost(gameId));
          } catch (error) {
            console.warn('could not copy late art into the opened game:', error);
          }
        });
      };
      if (opensNow) {
        // The job may now stop waiting before the final join, so no task may
        // be left without a rejection handler.
        const settled = (task: Promise<unknown>): Promise<void> =>
          task.then(
            () => {},
            () => {},
          );
        for (const task of finishingTasks) void settled(task);
        for (const [task, roles] of lateArt) {
          const work = { roles, settled: false };
          lateWork.push(work);
          void settled(task).then(() => {
            work.settled = true;
            scheduleSync();
          });
        }
        const level1Art = openedBy
          ? []
          : [
              {
                name: 'level 1 background',
                done: Promise.race([
                  roleStored(PLATFORMER_BACKDROP_ASSET_ROLES.level1),
                  settled(platformerBackdropTask),
                ]),
              },
              {
                name: 'level 1 ground',
                done: Promise.race([
                  roleStored(PLATFORMER2_TERRAIN_ROLES[0]),
                  settled(platformer2TerrainTask),
                ]),
              },
              { name: 'opening picture', done: settled(storyAssets.intro) },
              {
                name: 'enemies',
                done: Promise.race([
                  Promise.all(Object.values(PLATFORMER_ENEMY_ASSET_ROLES).map(roleStored)),
                  settled(platformerEnemyTask),
                ]),
              },
              { name: 'props', done: settled(platformerPropTask) },
              { name: 'portrait', done: settled(portraitTask) },
            ];
        const arrived = new Set<string>();
        for (const art of level1Art) void art.done.then(() => arrived.add(art.name));
        // A failed hero or key art, or whatever stops a painted game's first
        // level, fails the job exactly as before, at the join below.
        const canOpen = await (
          openedBy
            ? Promise.all([
                Promise.race([roleStored(openedBy.art), openedBy.work.painted]),
                Promise.race([roleStored(openedBy.music.level1), openedBy.work.music]),
              ])
            : Promise.all([platformer2HeroTask, keyArtTask])
        ).then(
          () => true,
          () => false,
        );
        if (canOpen) {
          const [, musicReady] = await Promise.all([
            Promise.race([
              Promise.all(level1Art.map((art) => art.done)),
              sleep(openEarlyGraceMs(), abort.signal).catch(() => {}),
            ]),
            // A game opens with its own music: a song still being composed is
            // waited for (its failure fails the job at the join below), unless
            // both recorded tracks are stored. Then the game opens with the
            // built-in notes underneath and the composed music joins the
            // stored game when it is written.
            (async (): Promise<boolean> => {
              if (recordedMusicTask && (await recordedMusicTask)) return true;
              return lateMusic
                ? (lateMusic as Promise<void>).then(
                    () => true,
                    () => false,
                  )
                : true;
            })(),
          ]);
          if (musicReady && !abort.signal.aborted && !this.canceled.has(jobId)) {
            const opening = {
              playableAfterMs: Date.now() - startedAt,
              notReadyAtOpen: level1Art
                .filter((art) => !arrived.has(art.name))
                .map((art) => art.name),
            };
            const stored = storeGame(opening);
            const pending = pendingRoles();
            await assetWorkspace.whileQuiet(() => this.files.publishCopy(jobId, gameId));
            this.db.upsertGame({
              id: gameId,
              title: spec.meta.title,
              tagline: spec.meta.tagline,
              archetype: stored.storedArchetype,
              status: 'ready',
              createdAt: job.createdAt,
              golden: false,
              jobId,
              costUsd: stored.meta.costUsd,
              cover: this.files.coverFor(spec, gameId),
              failure: null,
              engineVersion: ENGINE_VERSION,
              archetypeVersion: stored.storedArchetypeVersion,
            });
            this.finishing.set(gameId, { pending });
            this.db.updateJob(jobId, {
              detail: `Ready to play; finishing the later ${laterLevels}`,
            });
            feed('complete', `${spec.meta.title} is ready to play`, 'done', {
              title: spec.meta.title,
              tagline: spec.meta.tagline,
              archetype: stored.storedArchetype,
              costUsd: stored.meta.costUsd,
              elapsedMs: opening.playableAfterMs,
              finishing: true,
              notReadyAtOpen: opening.notReadyAtOpen,
            });
            this.hub.emit({
              type: 'done',
              jobId,
              gameId,
              elapsedMs: opening.playableAfterMs,
              costUsd: stored.meta.costUsd,
              finishing: true,
            });
            this.openedJobs.add(jobId);
            opened = opening;
            onLateAsset = scheduleSync;
            scheduleSync();
          }
        }
      }

      /** The pictures of the enemies that are met in a platformer's level 1. */
      const level1Enemies = () => {
        const met = spec.archetype === 'platformer' ? spec.levels[0]!.entities : [];
        return GENERATED_PLATFORMER_ENEMIES.filter((role) =>
          met.some(({ type }) => type === role),
        ).map((role) => PLATFORMER_ENEMY_ASSET_ROLES[role]);
      };

      /** The end of a cloud pass with work still to come: put the game in
       * place if level 1 is whole, or again if it already is. */
      const openInCloud = async (): Promise<void> => {
        const outcomes = new Map<Promise<unknown>, PromiseSettledResult<unknown>>();
        const tasks = [...finishingTasks, keyArtTask, storyAssets.intro, recordedMusicTask];
        for (const task of tasks)
          if (task) outcomes.set(task, (await Promise.allSettled([task]))[0]!);
        const made = (task: Promise<unknown> | null): boolean =>
          !task || outcomes.get(task)?.status === 'fulfilled';
        const waiting = (task: Promise<unknown>): boolean => {
          const outcome = outcomes.get(task);
          return outcome?.status === 'rejected' && outcome.reason instanceof PipelineSuspended;
        };
        // A piece that failed for good fails the attempt once the rest is in.
        if (finishingTasks.some((task) => !made(task) && !waiting(task))) return;
        const stored = new Set<string>(
          readGameAssetManifest(assetWorkspace.dir)?.assets.map((asset) => asset.role),
        );
        const level1IsWhole = openedBy
          ? stored.has(openedBy.art) &&
            (made(openedBy.work.music) || stored.has(openedBy.music.level1))
          : (made(platformer2HeroTask) || !!platformer2HeroRecord) &&
            made(keyArtTask) &&
            (made(platformerBackdropTask) || stored.has(PLATFORMER_BACKDROP_ASSET_ROLES.level1)) &&
            (made(platformer2TerrainTask) || terrainDone.has(0)) &&
            made(storyAssets.intro) &&
            (made(platformerEnemyTask) || level1Enemies().every((role) => stored.has(role))) &&
            made(platformerPropTask) &&
            made(portraitTask) &&
            // A game opens with its own music (the composed music is in: this
            // is not called while it is pending).
            made(recordedMusicTask);
        if (!level1IsWhole) return;
        const opening = opened ?? {
          playableAfterMs: Date.now() - startedAt,
          notReadyAtOpen: [],
        };
        const game = storeGame(opening);
        await assetWorkspace.whileQuiet(() => this.files.publishCopy(jobId, gameId));
        this.db.upsertGame({
          ...this.db.getGame(gameId)!,
          title: spec.meta.title,
          tagline: spec.meta.tagline,
          archetype: game.storedArchetype,
          costUsd: game.meta.costUsd,
          cover: this.files.coverFor(spec, gameId),
          engineVersion: ENGINE_VERSION,
          archetypeVersion: game.storedArchetypeVersion,
        });
        if (!opened)
          feed('progress', `${firstLevel} is ready to play; making the rest`, 'building-assets', {
            finishing: true,
            elapsedMs: opening.playableAfterMs,
          });
        this.durable?.opened?.(
          lateArt
            .filter(([task]) => waiting(task))
            .flatMap(([, roles]) => roles)
            .filter((role) => !stored.has(role)),
        );
      };

      const finishingAssets = await Promise.allSettled(finishingTasks);
      if (this.durable?.suspended()) {
        if (opensInPasses && !musicPending) {
          try {
            await openInCloud();
          } catch (error) {
            // The kiosk gets this game, or this much more of it, later.
            console.warn(`could not open ${gameId} early:`, error);
          }
        }
        return;
      }
      const finishingFailure = finishingAssets.find(
        (result): result is PromiseRejectedResult => result.status === 'rejected',
      );
      if (this.canceled.has(jobId)) throw new PipelineError('canceled', 'canceled', 'failed');
      // A cloud job fails here even when its game is open: its host tries
      // again, and in the end keeps the opened game as it stands.
      if (finishingFailure && (!opened || this.durable)) throw finishingFailure.reason;
      // Music composed behind the art is in the game before it is stored. A
      // game that opened on its recorded tracks alone keeps the built-in
      // notes if the composed music then fails: nothing fails an opened game.
      if (lateMusic) await (opened ? (lateMusic as Promise<void>).catch(() => {}) : lateMusic);
      if (recordedMusicTask) await recordedMusicTask;
      if (opened) {
        // No more copies from the background; wait out one that is running.
        stopSyncing = true;
        onLateAsset = null;
        await syncing;
      }
      const { meta, storedArchetype, storedArchetypeVersion } = storeGame(
        opened
          ? {
              ...opened,
              ...(finishingFailure
                ? {
                    stopped: (finishingFailure.reason instanceof Error
                      ? finishingFailure.reason.message
                      : String(finishingFailure.reason)
                    ).slice(0, 300),
                  }
                : { finishedAfterMs: Date.now() - startedAt }),
            }
          : undefined,
      );

      if (this.canceled.has(jobId)) throw new PipelineError('canceled', 'canceled', 'failed');
      if (opened) {
        await assetWorkspace.whileQuiet(() => this.files.publishCopy(jobId, gameId));
        this.finishing.delete(gameId);
        this.files.discardStaging(jobId);
      } else this.files.publish(jobId, gameId);

      this.db.upsertGame({
        id: gameId,
        title: spec.meta.title,
        tagline: spec.meta.tagline,
        archetype: storedArchetype,
        status: 'ready',
        createdAt: job.createdAt,
        golden: false,
        jobId,
        costUsd: meta.costUsd,
        cover: this.files.coverFor(spec, gameId),
        failure: null,
        engineVersion: ENGINE_VERSION,
        archetypeVersion: storedArchetypeVersion,
      });
      this.db.updateJob(jobId, {
        status: 'done',
        stage: 'done',
        detail: 'Ready to play',
        finishedAt: nowIso(),
      });
      const completedRepairs = this.db
        .repairEventsForJob(jobId)
        .filter((event) => event.attempt === job.attempt);
      const recoveredIncident = hasSubstantiveRepair(completedRepairs)
        ? captureIncident(
            'recovered',
            {
              code: 'repaired-generation',
              message: `generation published after ${completedRepairs.filter((event) => event.action !== 'normalize').length} repair action(s)`,
              stage: 'validating',
            },
            spec,
          )
        : null;
      if (job.attempt > 1) {
        try {
          this.incidents?.markRetry(
            jobId,
            job.attempt - 1,
            job.attempt,
            'succeeded',
            recoveredIncident?.id,
          );
        } catch (error) {
          throwIfSuspended(error);
          console.warn('could not update generation incident retry outcome:', error);
        }
      }
      // A cloud job's last event stays `complete`: its host and kiosks wait for it.
      if (opened && !this.durable)
        feed(
          'progress',
          finishingFailure
            ? 'Some of the later art could not be finished; the game keeps what it has'
            : 'All the art is finished',
          'done',
          { costUsd: meta.costUsd, elapsedMs: Date.now() - startedAt, finishing: false },
        );
      else
        feed('complete', `${spec.meta.title} is ready to play`, 'done', {
          title: spec.meta.title,
          tagline: spec.meta.tagline,
          archetype: storedArchetype,
          costUsd: meta.costUsd,
          elapsedMs: Date.now() - startedAt,
        });
      this.hub.emit({
        type: 'done',
        jobId,
        gameId,
        elapsedMs: Date.now() - startedAt,
        costUsd: meta.costUsd,
      });
    } catch (e) {
      // Suspending for a durable provider step is not a failed attempt.
      if (this.durable?.suspended()) return;
      if (this.canceled.has(jobId)) {
        this.db.updateJob(jobId, { status: 'canceled', finishedAt: nowIso() });
        return;
      }
      if (this.openedJobs.has(jobId)) {
        // The game was opened early and is playable: whatever stopped the
        // background work, it keeps the art it has and is not marked failed.
        const reason = (e instanceof Error ? e.message : String(e)).slice(0, 300);
        console.warn(`background art for ${gameId} stopped early:`, e);
        try {
          const stored = this.files.readMeta(gameId);
          if (stored?.earlyOpen)
            this.files.writeMeta(gameId, {
              ...stored,
              costUsd: this.db.gameCost(gameId),
              earlyOpen: { ...stored.earlyOpen, stopped: reason },
            });
        } catch (error) {
          console.warn('could not record why background art stopped:', error);
        }
        this.db.updateJob(jobId, {
          status: 'done',
          stage: 'done',
          detail: 'Ready to play (some art was not finished)',
          finishedAt: nowIso(),
        });
        this.db.setGameCost(gameId, this.db.gameCost(gameId));
        feed(
          'progress',
          'Some of the later art could not be finished; the game keeps what it has',
          'done',
          { finishing: false, elapsedMs: Date.now() - startedAt },
        );
        this.files.discardStaging(jobId);
        this.hub.emit({
          type: 'done',
          jobId,
          gameId,
          elapsedMs: Date.now() - startedAt,
          costUsd: this.db.gameCost(gameId),
        });
        return;
      }
      const err =
        e instanceof PipelineError
          ? e
          : e instanceof TileRunsError
            ? new PipelineError('validation-failed', e.message, 'writing-spec')
            : e instanceof UnusablePaintingError
              ? new PipelineError('image-invalid', e.message, 'building-assets')
              : e instanceof GeneratedAssetStorageError
                ? new PipelineError('storage', e.message, 'building-assets')
                : new PipelineError('internal', e instanceof Error ? e.message : String(e));
      const friendly = {
        code: err.code,
        message: err.message.slice(0, 500),
        stage: err.stage,
      };
      this.db.updateJob(jobId, {
        status: 'failed',
        stage: 'failed',
        error: friendly,
        finishedAt: nowIso(),
      });
      this.db.setGameStatus(gameId, 'failed', { code: friendly.code, message: friendly.message });
      this.db.setGameCost(gameId, this.db.gameCost(gameId));
      const failedIncident = captureIncident('failed', friendly);
      if (job.attempt > 1) {
        try {
          this.incidents?.markRetry(
            jobId,
            job.attempt - 1,
            job.attempt,
            'failed',
            failedIncident?.id,
          );
        } catch (error) {
          throwIfSuspended(error);
          console.warn('could not update generation incident retry outcome:', error);
        }
      }
      feed('failure', friendly.message, err.stage, {
        code: friendly.code,
        costSoFarUsd: this.db.gameCost(gameId),
        elapsedMs: Date.now() - startedAt,
      });
      this.hub.emit({
        type: 'failed',
        jobId,
        gameId,
        code: friendly.code,
        message: friendly.message,
        stage: err.stage,
        elapsedMs: Date.now() - startedAt,
        costSoFarUsd: this.db.gameCost(gameId),
      });
    } finally {
      // The pass is saved as it is now: whatever is still being cut from an
      // answer that is in would be lost, and cut again by the next pass.
      if (this.durable?.suspended()) await Promise.allSettled(alongside);
      clearTimeout(softTimer);
      clearTimeout(hardTimer);
      this.aborts.delete(jobId);
      this.openedJobs.delete(jobId);
      this.finishing.delete(gameId);
    }
  }

  private async designPass(
    callLlm: PipelineLlmCall,
    opts: {
      promptText: string;
      hasPhoto: boolean;
      describeInStory: boolean;
      antiCollision: { title: string; tagline: string; boss?: string; opening?: string }[];
      recentMoods?: string[];
      recentMechanics?: MechanicalFingerprint[];
      seed?: number;
      wornWords?: readonly string[];
      photo?: Buffer;
      creationBrief?: CreationBrief;
      extraNote?: string;
      onRepair?: (
        before: readonly LintError[],
        after: readonly LintError[],
        started: number,
      ) => void;
    },
  ): Promise<DesignDoc> {
    const prompt = buildDesignPrompt(opts);
    let raw = await completeDesignAbilityContract(
      callLlm,
      await callLlm('design', prompt, {
        label: 'Design drafted',
        stage: 'designing',
        checkpoint: 'design',
        ...(opts.photo ? { image: opts.photo } : {}),
      }),
      opts,
    );
    raw = withoutFaultyPlan(raw, designOutputDiagnostics);
    let errors = designOutputDiagnostics(raw);
    if (errors.length) {
      const before = errors;
      const repairStarted = Date.now();
      const retryPrompt = buildDesignPrompt({
        ...opts,
        extraNote: [
          opts.extraNote,
          `Your previous output failed validation: ${errors
            .slice(0, 8)
            .map((e) => `${e.path}: ${e.message}`)
            .join('; ')}. Fix these and follow the schema exactly.`,
        ]
          .filter(Boolean)
          .join(' '),
      });
      raw = await completeDesignAbilityContract(
        callLlm,
        await callLlm('design', retryPrompt, {
          label: 'Design redrafted',
          stage: 'designing',
          checkpoint: 'design',
          ...(opts.photo ? { image: opts.photo } : {}),
        }),
        opts,
      );
      raw = withoutFaultyPlan(raw, designOutputDiagnostics);
      errors = designOutputDiagnostics(raw);
      opts.onRepair?.(before, errors, repairStarted);
      if (errors.length) {
        throw new PipelineError(
          'design-invalid',
          `the design pass failed validation twice (${errors[0]!.path}: ${errors[0]!.message})`,
          'designing',
        );
      }
    }
    return raw as DesignDoc;
  }

  private assemble(
    seed: number,
    archetype: ArchetypeId,
    design: DesignDoc,
    parts: SpecParts,
    hasPhoto: boolean,
  ): GameSpec {
    const authoredFighterPlayer =
      archetype === 'fighter' ? (parts.player as FighterCharacter | undefined) : undefined;
    const fighterPlayer = authoredFighterPlayer
      ? { ...authoredFighterPlayer, visualConcept: design.heroConcept }
      : undefined;
    const canonicalHeroConcept = design.heroConcept;
    return alignRacingCast({
      specVersion: 1,
      archetype,
      seed,
      meta: {
        title: design.title,
        tagline: design.tagline,
        heroConcept: canonicalHeroConcept,
      },
      ...(archetype === 'adventure' && design.combatKit
        ? { combatKit: structuredClone(design.combatKit) }
        : {}),
      ...(archetype === 'adventure'
        ? { adventureStyle: design.adventureStyle ?? 'dungeonExpedition' }
        : {}),
      ...((archetype === 'hshooter' || archetype === 'shooter') && design.vehicleConcept
        ? { playerCraft: { visualConcept: design.vehicleConcept } }
        : {}),
      ...(archetype === 'fighter' ? { fighterStyle: design.fighterStyle ?? 'rushdown' } : {}),
      ...(archetype === 'fighter' && design.fighterArtDirection
        ? { artDirection: design.fighterArtDirection }
        : {}),
      // Racing identity flows design → spec verbatim (levels/entities/music
      // never author it, so repair of those regions cannot disturb it).
      ...(archetype === 'racing' && design.racingIdentity
        ? { identity: structuredClone(design.racingIdentity) }
        : {}),
      palette: design.palette,
      story: design.story,
      sprites: (parts.entities?.sprites ?? { custom: {}, assign: {} }) as GameSpec['sprites'],
      ...(archetype === 'fighter' && fighterPlayer ? { player: fighterPlayer } : {}),
      levels: (parts.levels ?? []) as never,
      boss: (parts.entities?.boss ?? {}) as never,
      music: (parts.music ?? {}) as never,
      ...(parts.entities?.sfx ? { sfx: parts.entities.sfx as GameSpec['sfx'] } : {}),
      ...(parts.entities?.backdrop
        ? { backdrop: parts.entities.backdrop as GameSpec['backdrop'] }
        : {}),
      ...(parts.entities?.weather
        ? { weather: parts.entities.weather as GameSpec['weather'] }
        : {}),
      ...(parts.entities?.lighting
        ? { lighting: parts.entities.lighting as GameSpec['lighting'] }
        : {}),
      ...(parts.entities?.juice !== undefined
        ? { juice: parts.entities.juice as GameSpec['juice'] }
        : {}),
      ...(design.difficulty ? { difficulty: design.difficulty } : {}),
      ...(archetype === 'platformer'
        ? {
            playStyle: design.playStyle ?? ('acrobat' as const),
            presentationFamily: design.presentationFamily ?? ('arcade' as const),
            mechanics: platformerMechanics(design),
            actionPoseVersion: 1 as const,
            ...((parts.levels as PlatformerSpec['levels'] | undefined)?.some(
              (level) => level.encounters,
            )
              ? { encounterVersion: 1 as const }
              : {}),
            ...(design.chargeShot ? { chargeShot: design.chargeShot } : {}),
            playerHeightTiles: 2 as const,
            platformerScale: design.platformerScale ?? ('heroic' as const),
            platformerArtDensity:
              design.platformerArtDensity ??
              (hasPhoto ? ('detailed' as const) : ('chunky' as const)),
            movementProfile: design.movementProfile ?? ('balanced' as const),
            ...(design.abilityLoadout
              ? { abilityLoadout: structuredClone(design.abilityLoadout) }
              : {}),
          }
        : {}),
      ...(archetype === 'shooter'
        ? { shooterStyle: design.shooterStyle ?? ('chargeSpecialist' as const) }
        : {}),
      ...(archetype === 'hshooter' ? { hshooterArtDensity: 'detailed' as const } : {}),
      ...(archetype === 'platformer' && design.feel ? { feel: design.feel } : {}),
      scoring: design.scoring,
    } as GameSpec);
  }

  private collectDiagnostics(
    spec: GameSpec,
    archetype: ArchetypeId,
    paintedAs: PaintedAs,
  ): LintError[] {
    const schemaErrors = validateGameSchema(archetype, spec);
    const scan = securityScan(spec);
    // Semantic linters assume schema-valid input, but independent security
    // findings should not be hidden behind a schema failure. Once schema-safe,
    // collect every independent diagnostic in one pass so a malformed custom
    // boss cannot mask a broken level until the next paid repair call.
    if (schemaErrors.length) return dedupeDiagnostics([...schemaErrors, ...scan]);
    const bossSpriteErrors = customBossSpriteDiagnostics(spec);
    const lint = (paintedAs && DESIGN_LINTS[paintedAs]) ?? archetypes[archetype].lint;
    return dedupeDiagnostics([...scan, ...bossSpriteErrors, ...lint(spec)]);
  }

  /**
   * Normalize deterministic defects, then repair independently-owned document
   * regions. A stalled/no-op owner immediately advances to regeneration rather
   * than spending the same prompt twice. Only failed levels are regenerated.
   */
  private async validateAndRepair(
    input: GameSpec,
    archetype: ArchetypeId,
    design: DesignDoc,
    callLlm: (
      stage: StageName,
      prompt: BuiltPrompt,
      opts: {
        temperature?: number;
        repair?: boolean;
        reasoningEffort?: 'minimal' | 'low' | 'medium' | 'high';
        checkpoint?: RawStageName;
        /** Optional enhancements skip provider retry/network waits. */
        optional?: boolean;
        label: string;
        stage: JobStage;
      },
    ) => Promise<unknown>,
    emit: (stage: JobStage, detail: string) => void,
    hasPhoto: boolean,
    recentUse?: RecentUse,
    repairContext?: { jobId: string; gameId: string; attempt: number },
    recentMechanics: readonly MechanicalFingerprint[] = [],
    levelPrompt: LevelPromptOptions = {},
    paintedAs: PaintedAs = null,
  ): Promise<GameSpec> {
    const fallbackOptions = { recentBosses: recentUse?.bosses };
    const passByOwner = new Map<string, number>();
    if (repairContext) {
      try {
        for (const event of this.db.repairEventsForJob(repairContext.jobId)) {
          if (event.attempt !== repairContext.attempt) continue;
          passByOwner.set(event.owner, Math.max(passByOwner.get(event.owner) ?? 0, event.pass));
        }
      } catch {
        /* telemetry continuity is best-effort */
      }
    }
    const nextPass = (owner: string): number => {
      const pass = (passByOwner.get(owner) ?? 0) + 1;
      passByOwner.set(owner, pass);
      return pass;
    };
    const outcomeOf = (before: readonly LintError[], after: readonly LintError[]): string =>
      after.length === 0
        ? 'fixed'
        : after.length < before.length
          ? 'improved'
          : diagnosticSignature(after) === diagnosticSignature(before)
            ? 'unchanged'
            : after.length > before.length
              ? 'worsened'
              : 'changed';
    const record = (
      owner: string,
      action: string,
      before: readonly LintError[],
      after: readonly LintError[],
      patch: unknown,
      startedAt: number,
      outcome = outcomeOf(before, after),
    ): void => {
      if (!repairContext) return;
      try {
        this.db.insertRepairEvent({
          ...repairContext,
          pass: nextPass(owner),
          owner,
          action,
          diagnosticsBefore: before,
          diagnosticsAfter: after,
          patch,
          elapsedMs: Date.now() - startedAt,
          outcome,
        });
      } catch {
        // Telemetry must never make a playable spec fail validation.
      }
    };
    const prepareForRepair = (
      candidate: GameSpec,
    ): { spec: GameSpec; fixes: ReturnType<typeof normalizeGeneratedSpec>['fixes'] } => {
      // Normalizers intentionally operate on the richer GameSpec types, while
      // this boundary also receives schema-invalid model output. Never let a
      // missing nested array/object bypass the diagnostics and repair path by
      // throwing from a deterministic cleanup first.
      let normalized: ReturnType<typeof normalizeGeneratedSpec>;
      try {
        normalized = normalizeGeneratedSpec(candidate);
      } catch {
        normalized = { spec: candidate, fixes: [] };
      }
      try {
        return {
          spec: applySpriteFallbacksForRepair(normalized.spec, fallbackOptions),
          fixes: normalized.fixes,
        };
      } catch {
        return normalized;
      }
    };
    const applyFallbacksSafely = (candidate: GameSpec): ReturnType<typeof applySpriteFallbacks> => {
      try {
        return applySpriteFallbacks(normalizeTileGrids(candidate), fallbackOptions);
      } catch {
        // A schema-invalid owner must reach owner regeneration. Sprite/grid
        // downgrade helpers are opportunistic and cannot assume it is valid.
        return { spec: candidate, downgraded: [] };
      }
    };

    const initialDiagnostics = this.collectDiagnostics(input, archetype, paintedAs);
    const initialPrepareStarted = Date.now();
    const prepared = prepareForRepair(input);
    let spec = prepared.spec;
    let diagnostics = this.collectDiagnostics(spec, archetype, paintedAs);
    if (prepared.fixes.length || JSON.stringify(spec) !== JSON.stringify(input)) {
      const owners = new Set<RepairOwner>(
        prepared.fixes.map((fix) =>
          diagnosticOwner({ code: fix.code, path: fix.path, message: fix.message }),
        ),
      );
      const ownersToRecord: RepairOwner[] = owners.size ? [...owners] : ['entities'];
      for (const owner of ownersToRecord) {
        record(
          owner,
          'normalize',
          diagnosticsForOwner(initialDiagnostics, owner),
          diagnosticsForOwner(diagnostics, owner),
          prepared.fixes.filter(
            (fix) =>
              diagnosticsForOwner([{ code: fix.code, path: fix.path, message: fix.message }], owner)
                .length > 0,
          ),
          initialPrepareStarted,
        );
      }
    }
    if (!diagnostics.length) return spec;

    const stalledRepairOwners = new Set<RepairOwner>();
    let modelRepairCalls = 0;
    // Owner fairness without an unbounded 4 owners × 2 passes × cleanup bill.
    // Regeneration remains available after this surgical-call ceiling.
    const maxModelRepairCalls = GENERATION.maxRepairCallsPerAttempt;
    const repairBudgetAvailable = (): boolean => {
      if (!repairContext) return true;
      try {
        return (
          writingCostUsd(this.db.usageForGame(repairContext.gameId)) <
          GENERATION.repairCostBudgetUsd
        );
      } catch {
        // A telemetry read must not disable validation recovery.
        return true;
      }
    };
    const tryOwnerRepairs = async (owner: RepairOwner, budget: number): Promise<void> => {
      if (stalledRepairOwners.has(owner)) return;
      for (
        let i = 0;
        i < budget && modelRepairCalls < maxModelRepairCalls && repairBudgetAvailable();
        i++
      ) {
        const before = diagnosticsForOwner(diagnostics, owner);
        if (!before.length) return;
        emit('repairing', `Repairing ${owner} (${i + 1}/${budget}) — ${before.length} issue(s)…`);
        const prompt = buildRepairPrompt(archetype, spec, before, owner);
        const started = Date.now();
        try {
          modelRepairCalls++;
          const patch = (await callLlm('repair', prompt, {
            temperature: 0,
            repair: true,
            reasoningEffort: 'minimal',
            label: 'Patch applied',
            stage: 'repairing',
          })) as JsonPatchOp[];
          assertPatchTargetsOwner(patch, owner, before);
          const patched = applyPatch(spec, patch);
          if (JSON.stringify(patched) === JSON.stringify(spec)) {
            record(owner, 'model-repair', before, before, patch, started, 'unchanged');
            stalledRepairOwners.add(owner);
            return;
          }
          const nextPrepared = prepareForRepair(patched);
          const nextDiagnostics = this.collectDiagnostics(nextPrepared.spec, archetype, paintedAs);
          const after = diagnosticsForOwner(nextDiagnostics, owner);
          const progress = repairMadeProgress(before, after);
          record(
            owner,
            'model-repair',
            before,
            after,
            { operations: patch, normalizationFixes: nextPrepared.fixes },
            started,
            outcomeOf(before, after),
          );
          if (after.length === 0 || progress) {
            spec = nextPrepared.spec;
            diagnostics = nextDiagnostics;
          }
          if (after.length === 0) return;
          if (!progress) {
            stalledRepairOwners.add(owner);
            return;
          }
        } catch (e) {
          if (this.durable?.suspended() && this.durable.abort.signal.aborted) throw e;
          const recoverableProviderFailure =
            e instanceof PipelineError && ['provider-error', 'call-timeout'].includes(e.code);
          if (e instanceof PatchError || recoverableProviderFailure) {
            record(owner, 'model-repair', before, before, null, started, 'failed');
            stalledRepairOwners.add(owner);
            return;
          }
          throw e;
        }
      }
    };
    const repairOwners = async (budget: number): Promise<void> => {
      const priority: RepairOwner[] = ['document', 'entities', 'music', 'levels'];
      for (
        let round = 0;
        round < budget && modelRepairCalls < maxModelRepairCalls && repairBudgetAvailable();
        round++
      ) {
        for (const owner of priority) {
          if (modelRepairCalls >= maxModelRepairCalls || !repairBudgetAvailable()) return;
          await tryOwnerRepairs(owner, 1);
        }
      }
    };

    await repairOwners(GENERATION.maxRepairAttemptsPerStage);
    if (!diagnostics.length) return spec;

    // Authored sprite problems have now had a surgical repair opportunity.
    // Downgrade only the still-invalid art before spending on regeneration.
    const fallbackBefore = diagnostics;
    const fallbackStarted = Date.now();
    let fallbackResult = applyFallbacksSafely(spec);
    spec = fallbackResult.spec;
    diagnostics = this.collectDiagnostics(spec, archetype, paintedAs);
    if (fallbackResult.downgraded.length) {
      record(
        'entities',
        'fallback',
        diagnosticsForOwner(fallbackBefore, 'entities'),
        diagnosticsForOwner(diagnostics, 'entities'),
        fallbackResult.downgraded,
        fallbackStarted,
      );
    }
    const bossDowngrade = fallbackResult.downgraded.find((message) =>
      message.startsWith('assign.boss fell back'),
    );
    if (bossDowngrade) emit('validating', `Authored boss could not be repaired; ${bossDowngrade}.`);
    if (!diagnostics.length) return spec;

    // Recompute after every stage: fixing a schema-invalid owner can uncover
    // semantic diagnostics in another owner that the linter could not safely
    // inspect before. Each owner gets at most one regeneration in this pass.
    const regeneratedOwners = new Set<RepairOwner>();
    for (;;) {
      if (!repairBudgetAvailable()) break;
      const owner = (['levels', 'entities', 'music'] as const).find(
        (candidate) =>
          !regeneratedOwners.has(candidate) &&
          diagnosticsForOwner(diagnostics, candidate).length > 0,
      );
      if (!owner) break;
      regeneratedOwners.add(owner);
      const before = diagnosticsForOwner(diagnostics, owner);
      emit('writing-spec', `Regenerating ${owner}…`);
      const started = Date.now();
      try {
        if (owner === 'levels') {
          const levelCount = Array.isArray(spec.levels) ? spec.levels.length : 0;
          const indexes = failingLevelIndexes(before).filter((index) => index < levelCount);
          const onlyIndexedFailures =
            indexes.length > 0 &&
            before.every((diagnostic) =>
              indexes.some((index) => diagnostic.path.startsWith(`/levels/${index}`)),
            );
          if (onlyIndexedFailures) {
            const currentLevels = structuredClone(spec.levels) as unknown[];
            const replacements = await settleAll(
              indexes.map(async (index) => {
                const levelDiagnostics = before.filter((diagnostic) =>
                  diagnostic.path.startsWith(`/levels/${index}`),
                );
                const requestReplacement = (issues: readonly LintError[], label: string) =>
                  callLlm(
                    'levels',
                    buildLevelRegenerationPrompt(
                      archetype,
                      design,
                      index,
                      currentLevels,
                      issues,
                      recentMechanics,
                      levelPrompt,
                    ),
                    { label, stage: 'writing-spec', reasoningEffort: 'minimal' },
                  );
                const checkpointReplacement = (document: unknown): void => {
                  try {
                    if (repairContext) {
                      this.files.writeRawStageCheckpoint(
                        repairContext.jobId,
                        repairContext.attempt,
                        'levels',
                        document,
                      );
                    }
                  } catch {
                    /* best-effort raw evidence */
                  }
                };
                let raw = await requestReplacement(levelDiagnostics, `Level ${index + 1} rebuilt`);
                checkpointReplacement(raw);
                try {
                  const level = isRecord(raw) ? (raw['level'] ?? raw) : raw;
                  return [index, compileGeneratedLevel(archetype, level, paintedAs)] as const;
                } catch (error) {
                  if (this.durable?.suspended() && this.durable.abort.signal.aborted) throw error;
                  if (!(error instanceof TileRunsError)) throw error;
                  const compileDiagnostic = tileRunsDiagnostic(error, index);
                  const retryStarted = Date.now();
                  raw = await requestReplacement(
                    [...levelDiagnostics, compileDiagnostic],
                    `Level ${index + 1} rows corrected`,
                  );
                  checkpointReplacement(raw);
                  const level = isRecord(raw) ? (raw['level'] ?? raw) : raw;
                  let replacement: unknown;
                  try {
                    replacement = compileGeneratedLevel(archetype, level, paintedAs);
                  } catch (retryError) {
                    if (this.durable?.suspended() && this.durable.abort.signal.aborted)
                      throw retryError;
                    if (!(retryError instanceof TileRunsError)) throw retryError;
                    replacement = canonicalLevelFallback(level, retryError);
                  }
                  record(
                    'levels',
                    'compile-retry',
                    [compileDiagnostic],
                    [],
                    null,
                    retryStarted,
                    'fixed',
                  );
                  return [index, replacement] as const;
                }
              }),
            );
            const levels = structuredClone(spec.levels) as unknown[];
            for (const [index, replacement] of replacements) levels[index] = replacement;
            spec = { ...spec, levels: levels as never };
            try {
              if (repairContext) {
                this.files.writeRawStageCheckpoint(
                  repairContext.jobId,
                  repairContext.attempt,
                  'levels',
                  {
                    ...(archetype === 'fighter' && 'player' in spec ? { player: spec.player } : {}),
                    levels,
                  },
                );
              }
            } catch {
              /* best-effort canonical checkpoint */
            }
          } else {
            let raw = await callLlm(
              'levels',
              buildLevelsPrompt(archetype, design, before, recentMechanics, levelPrompt),
              {
                label: 'Levels rebuilt',
                stage: 'writing-spec',
                checkpoint: 'levels',
                reasoningEffort: 'minimal',
              },
            );
            let canonical: unknown;
            try {
              canonical = compileGeneratedLevels(archetype, raw, paintedAs, true);
            } catch (error) {
              if (this.durable?.suspended() && this.durable.abort.signal.aborted) throw error;
              if (!(error instanceof TileRunsError)) throw error;
              const compileDiagnostic = tileRunsDiagnostic(error);
              const retryStarted = Date.now();
              raw = await callLlm(
                'levels',
                buildLevelsPrompt(
                  archetype,
                  design,
                  [...before, compileDiagnostic],
                  recentMechanics,
                  levelPrompt,
                ),
                {
                  label: 'Correcting rebuilt level rows…',
                  stage: 'writing-spec',
                  checkpoint: 'levels',
                  reasoningEffort: 'minimal',
                },
              );
              try {
                canonical = compileGeneratedLevels(archetype, raw, paintedAs, true);
              } catch (retryError) {
                if (this.durable?.suspended() && this.durable.abort.signal.aborted)
                  throw retryError;
                if (!(retryError instanceof TileRunsError)) throw retryError;
                canonical = canonicalLevelsFallback(archetype, raw, retryError, paintedAs);
              }
              record(
                'levels',
                'compile-retry',
                [compileDiagnostic],
                [],
                null,
                retryStarted,
                'fixed',
              );
            }
            const roster = isRecord(canonical) ? canonical : null;
            spec = {
              ...spec,
              ...(archetype === 'fighter' && roster?.['player']
                ? { player: roster['player'] as never }
                : {}),
              levels: (roster?.['levels'] ?? canonical) as never,
            };
          }
        } else if (owner === 'entities') {
          const raw = await callLlm(
            'entities',
            buildEntitiesPrompt(
              archetype,
              design,
              hasPhoto,
              recentUse,
              before,
              // Repair re-casts against the current spec's circuits, so the
              // boss keeps copying the established finale rival verbatim.
              archetype === 'racing' ? (spec as { levels?: unknown }).levels : undefined,
            ),
            {
              label: 'Entities recast',
              stage: 'writing-spec',
              checkpoint: 'entities',
              reasoningEffort: 'minimal',
            },
          );
          const r = isRecord(raw) ? raw : {};
          const {
            sprites: _sprites,
            boss: _boss,
            sfx: _sfx,
            backdrop: _backdrop,
            weather: _weather,
            lighting: _lighting,
            juice: _juice,
            ...unowned
          } = spec;
          spec = {
            ...unowned,
            sprites: r['sprites'] as GameSpec['sprites'],
            boss: r['boss'] as never,
            ...(r['sfx'] ? { sfx: r['sfx'] as GameSpec['sfx'] } : {}),
            ...(r['backdrop'] ? { backdrop: r['backdrop'] as never } : {}),
            ...(r['weather'] ? { weather: r['weather'] as GameSpec['weather'] } : {}),
            ...(r['lighting'] ? { lighting: r['lighting'] as GameSpec['lighting'] } : {}),
            ...(r['juice'] !== undefined ? { juice: r['juice'] as GameSpec['juice'] } : {}),
          };
        } else {
          const raw = await callLlm('music', buildMusicPrompt(archetype, design, before), {
            label: 'Music recomposed',
            stage: 'writing-spec',
            checkpoint: 'music',
            reasoningEffort: 'minimal',
          });
          spec = { ...spec, music: (isRecord(raw) ? (raw['music'] ?? raw) : raw) as never };
        }
        const regenerated = prepareForRepair(spec);
        spec = regenerated.spec;
        diagnostics = this.collectDiagnostics(spec, archetype, paintedAs);
        record(
          owner,
          'regenerate',
          before,
          diagnosticsForOwner(diagnostics, owner),
          { normalizationFixes: regenerated.fixes },
          started,
        );
        stalledRepairOwners.delete(owner);
      } catch (error) {
        if (this.durable?.suspended() && this.durable.abort.signal.aborted) throw error;
        record(
          owner,
          'regenerate',
          before,
          before,
          { error: error instanceof Error ? error.message : String(error) },
          started,
          'failed',
        );
        // The levels as they were can still be mended below, for nothing.
        const noAnswer =
          error instanceof TileRunsError ||
          (error instanceof PipelineError &&
            ['provider-error', 'call-timeout'].includes(error.code));
        if (noAnswer && onlyRouteFaults(archetype, diagnostics)) break;
        throw error;
      }
    }
    if (!diagnostics.length) return spec;

    // A fresh stage gets the normal repair allowance. Productive patches keep
    // going; tryOwnerRepairs stops immediately on a no-op/stall, while the
    // per-attempt call cap and cumulative cost ceiling bound the work.
    await repairOwners(GENERATION.maxRepairAttemptsPerStage);
    if (!diagnostics.length) return spec;

    const finalFallbackBefore = diagnostics;
    const finalFallbackStarted = Date.now();
    fallbackResult = applyFallbacksSafely(spec);
    spec = fallbackResult.spec;
    diagnostics = this.collectDiagnostics(spec, archetype, paintedAs);
    if (fallbackResult.downgraded.length) {
      record(
        'entities',
        'fallback',
        diagnosticsForOwner(finalFallbackBefore, 'entities'),
        diagnosticsForOwner(diagnostics, 'entities'),
        fallbackResult.downgraded,
        finalFallbackStarted,
      );
    }
    const regeneratedBossDowngrade = fallbackResult.downgraded.find((message) =>
      message.startsWith('assign.boss fell back'),
    );
    if (regeneratedBossDowngrade) {
      emit('validating', `Authored boss could not be repaired; ${regeneratedBossDowngrade}.`);
    }
    if (!diagnostics.length) return spec;

    // Generated platformer topology is uniquely amenable to a safe mechanical
    // fallback: if the document is otherwise valid, lay one continuous low
    // route through each still-disconnected level. This is preferable to
    // throwing away the complete game (and all of its later image work) over a
    // map-model mistake that repeated repair prompts could not localize.
    if (onlyRouteFaults(archetype, diagnostics)) {
      const routeIndexes = failingLevelIndexes(diagnostics);
      const before = diagnostics;
      const started = Date.now();
      const routeFallback = repairPlatformerExitRoutes(spec, routeIndexes);
      if (routeFallback.fixes.length) {
        const preparedRoute = prepareForRepair(routeFallback.spec);
        spec = preparedRoute.spec;
        diagnostics = this.collectDiagnostics(spec, archetype, paintedAs);
        record(
          'levels',
          'fallback',
          diagnosticsForOwner(before, 'levels'),
          diagnosticsForOwner(diagnostics, 'levels'),
          { normalizationFixes: [...routeFallback.fixes, ...preparedRoute.fixes] },
          started,
        );
        emit('validating', 'Connected the remaining unreachable platformer route(s).');
      }
    }
    if (!diagnostics.length) return spec;

    for (const [owner, ownerDiagnostics] of groupDiagnostics(diagnostics)) {
      record(owner, 'terminal', ownerDiagnostics, ownerDiagnostics, null, Date.now(), 'failed');
    }

    const summary = diagnostics
      .slice(0, 5)
      .map((d) => `[${d.code}] ${d.path}: ${d.message}`)
      .join('; ');
    throw new PipelineError(
      'validation-failed',
      `the generated game kept failing validation: ${summary}`,
      'validating',
    );
  }
}
import { adventurePuzzleGeometry } from '@sparkade/shared';

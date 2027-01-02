// Archetype registry — layer 2 of the three-layer architecture.
import {
  RACING2_CREATURES,
  RACING2_PLANES,
  RACING2_TAILORED,
  type ArchetypeId,
  type RuntimeArchetypeId,
} from '@sparkade/shared';
import type { Archetype } from './types';
import { platformer } from './platformer/index';
import { shooter } from './shooter/index';
import { adventure } from './adventure/index';
import { hshooter } from './hshooter/index';
import { fighter } from './fighter/index';
import { racing } from './racing/index';
import { platformer2 } from './platformer2/index';
import { shooter2 } from './shooter2/index';
import { hshooter2 } from './hshooter2/index';
import { fighter2 } from './fighter2/index';
import { racing2 } from './racing2/index';
import { adventure2 } from './adventure2/index';

export const archetypes: Record<ArchetypeId, Archetype> = {
  platformer,
  shooter,
  adventure,
  hshooter,
  fighter,
  racing,
};

/** Everything the engine can run: the archetypes above plus ones nothing
 * offers (DEV_ARCHETYPE_IDS), booted by the dev playtest page and by stored
 * platformer2, shooter2, hshooter2, fighter2, racing2 and adventure2 games (play screen, library
 * demo). Kept apart from `archetypes`, which the server, the pipeline and the menus read. */
export const runtimeArchetypes: Record<RuntimeArchetypeId, Archetype> = {
  ...archetypes,
  platformer2,
  shooter2,
  hshooter2,
  fighter2,
  racing2,
  adventure2,
};

/** The game types this build can install and play, as a kiosk tells the cloud
 * with each job (`CloudGenerationInput.playableArchetypes`). Read from the
 * same registry the kiosks' bundle checks use, so the two cannot disagree.
 * After them, what was added to a type since kiosks first played it. */
export const playableArchetypeIds: readonly string[] = [
  ...Object.keys(runtimeArchetypes),
  RACING2_PLANES,
  RACING2_TAILORED,
  RACING2_CREATURES,
];

/** The game types this build can open once their first level is made, and keep
 * up to date while they are played (`CloudGenerationInput.opensEarly`): their
 * loader takes art that comes later, and the game has something to do for a
 * player who gets to a level before it is there. */
export const earlyArchetypeIds: readonly string[] = [
  'platformer2',
  'shooter2',
  'hshooter2',
  'racing2',
  'adventure2',
];

export type { Archetype } from './types';
export { platformerStyleExample, towerExampleLevel } from './platformer/examples';
export {
  choosePlatformerRelief,
  compilePlatformerEncounterRoute,
  lintPlatformerEncounters,
} from './platformer/encounters';
export {
  analyzePlatformerTraversal,
  lintPlatformer,
  estimatePlatformerDurationS,
  platformerEntityReachabilityIssue,
  platformerReachabilityBlockage,
  reachableCells,
} from './platformer/lint';
export {
  inferSolidInnerRef,
  PlatformerSolidAutotiles,
  solidNeighborMask,
  solidTileVariant,
  terrainAtlasFrame,
} from './platformer/autotile';
export { lintShooter, estimateShooterDurationS } from './shooter/lint';
export { createShooterGame, type ShooterV2Art } from './shooter/game';
export {
  castMoves,
  fighter2,
  fighter2Archetype,
  FIGHT_SOUND_MARK_S,
  type FightBlow,
  type FightCry,
  type FightSoundBank,
  movesOf,
  MOVE_SLOTS,
  standingAs,
  statureOf,
  toFighter2Spec,
  temperOf,
  versionName,
  versionsOf,
  type CastMember,
  type FighterTemper,
  type MannequinBody,
  type MoveMix,
  type MoveSlot,
  type PaintedArena,
  type PaintedFighter,
  type PaintedFightArt,
} from './fighter2/index';
export { ROLL_FRAMES, type ShooterRollSheet } from './shooter/flight';
export type { ShooterFlyover } from './shooter/flyover';
export type { CastFrame, ShooterCastArt } from './shooter/cast';
export { CRAFT_SIZE } from './shooter/stages';
export { shooter2, shooter2Archetype, toShooter2Spec, type Shooter2Art } from './shooter2/index';
export {
  hshooter2,
  hshooter2Archetype,
  lintHShooter2Design,
  toHShooter2Spec,
  type HShooter2Art,
} from './hshooter2/index';
export {
  adventure2,
  adventure2Archetype,
  asAdventureSpec,
  checkRoom,
  hasToolIn,
  dungeonSeconds,
  makeDungeon,
  toAdventure2Spec,
  type Adventure2Art,
} from './adventure2/index';
export {
  CAVE_H,
  CAVE_STYLES,
  CaveWalls,
  caveProblem,
  caveShape,
  chamberShape,
  packRock,
  shapeRock,
  type CavePoint,
  type CaveShape,
  type CaveStyle,
} from './hshooter2/cave';
export { plainWalls } from './hshooter2/plain-walls';
export { WALL_FORMS, type WallForm } from './hshooter2/wall-forms';
export { STRIP_BLEED, STRIP_SCALE, type SideStrip } from './hshooter2/strip';
export { type SideShip } from './hshooter2/ship';
export { lintHShooter, estimateHShooterDurationS } from './hshooter/lint';
export {
  analyzeHShooterRoute,
  HSHOOTER_PLAYER_HITBOX,
  HSHOOTER_PLAYER_MAX_SCREEN_X,
  HSHOOTER_PLAYER_MIN_SCREEN_X,
  HSHOOTER_PLAYER_SPEED_HIGH,
  HSHOOTER_PLAYER_SPEED_LOW,
  HSHOOTER_ROUTE_REACTION_S,
  type HShooterRouteAnalysis,
} from './hshooter/traversal';
export { lintFighter, estimateFighterDurationS } from './fighter/lint';
export { FIGHTER_POSES, type FighterPose } from '@sparkade/shared';
export {
  lintAdventure,
  estimateAdventureDurationS,
  buildGraph,
  checkKeyTopology,
  reconcileDoors,
  safelyReachableRoomCells,
} from './adventure/lint';
export {
  ADVENTURE_ENCOUNTER_MIN_SPREAD_CELLS,
  ADVENTURE_SHOOTER_MIN_LANE_CELLS,
  adventureBossArenaRequirements,
  adventureCellIsCalmFloor,
  adventureCellIsSafe,
  adventureDoorReactionCells,
  adventureEnemyEncounterSpread,
  adventureInteractionCells,
  adventureInteractionSpaceClear,
  adventureProjectileLineClear,
  adventureRoomTileKind,
  adventureShooterHasClearLane,
  analyzeAdventureBossArena,
  type AdventureBossArenaAnalysis,
  type AdventureBossArenaRequirements,
  type AdventureBossPattern,
  type AdventureCell,
} from './adventure/encounters';

export { shooterStyleExample } from './shooter/examples';
export { adventureStyleExample } from './adventure/examples';
export { racing, lintRacing, estimateRacingDurationS } from './racing/index';
export { createRacingGame, RACING_CONTROLS } from './racing/index';
export {
  racing2,
  racing2Archetype,
  racing2Controls,
  toRacing2Spec,
  type Racing2Art,
} from './racing2/index';
export { Race, type RaceOptions } from './racing2/race';
export type { SceneArt, SkyArt } from './racing2/scene';
export { CreatureSound } from './racing2/creature-sound';
export { HOVER_SHEET, STRIDES, type CraftSheet } from './racing2/sheet';
export { COURSE_STYLES, courseFor, makeCourse } from './racing2/course';
export { SETTINGS, SETTING_IDS, type SettingId } from './racing2/settings';
export { WAYS, WAY_IDS, type WayId } from './racing2/ways';
export type {
  RaceState,
  RacerInput,
  RacerState,
  RacingDevSnapshot,
  RacingDevHandle,
} from './racing/index';
export {
  BUILTIN_PLAIN_HERO,
  builtinHeroCharacter,
  checkHeroSheetSize,
  chooseHeroSheetScale,
  createPlatformer2Game,
  heroLayerPaths,
  heroManifestFromBody,
  heroSheetSizeNeeded,
  loadBuiltinPlainHero,
  loadHeroImage,
  loadHeroOrBuiltin,
  loadHeroSheet,
  parseHeroManifest,
  platformer2,
  platformer2Archetype,
  platformer2HeroTargetPixels,
  toPlatformer2Spec,
  type HeroCharacter,
  type HeroManifest,
} from './platformer2/index';
export { HERO_ANIMATIONS, heroAnimationSpec, type HeroAnimation } from './platformer2/index';
export {
  PAINTED_TERRAIN_SLICE_PX,
  drawPaintedTerrain,
  fitPaintedTerrain,
  paintedTerrainCuts,
  paintedTerrainPixelsPerTile,
  type PaintedTerrain,
  type PaintedTerrainPicture,
  type PaintedTerrainSource,
} from './platformer/painted-terrain';
export { platformerBossArena, platformerDefaultArenaTiles } from './platformer/arena';
export { createHangar, type Hangar, type HangarOptions } from './hangar/room';
export {
  ARM_PART_NAMES,
  TARGET_KINDS,
  type ArmPartName,
  type HangarArt,
  type SideHangarArt,
} from './hangar/art';
export { HangarState, type HangarNews, type HangarView } from './hangar/state';
export { createGym, type Gym, type GymOptions } from './gym/room';
export { letGo, type GymArt, type GymRobot, type ScrapPiece } from './gym/art';
export { GATE as GYM_GATE } from './gym/layout';
export { SLOT_ARENA } from './gym/monitor';
export { ROBOTS as GYM_ROBOTS, type RobotName } from './gym/sparring';
export { CARD_SLOTS, GymState, type CardSlot, type GymNews } from './gym/state';
export { createLoadingRoom, type LoadingRoom, type LoadingRoomOptions } from './loading-room/room';
export {
  ROOM_PROPS,
  cutRoomPlate,
  type RoomArt,
  type RoomPicture,
  type RoomProp,
} from './loading-room/art';
export {
  LoadingRoomState,
  TANK_SHOWS,
  type RoomPiece,
  type RoomPieceLook,
} from './loading-room/state';
export { createTestTrack, type TestTrack, type TestTrackOptions } from './test-track/room';
export type { TestTrackArt } from './test-track/art';
export {
  buffersOf,
  layRoomLand,
  raceMap,
  type LandAsk,
  type MapAsk,
  type RaceMap,
} from './test-track/course';
export { FACES as TRACK_BOARDS } from './test-track/boards';
export { lookCut, racerCut, type Cut, type LookName } from './test-track/looks';
export { STOPS, TrackState, type Stop, type Work } from './test-track/state';
export {
  createTestDungeon,
  type PaintedRooms,
  type TestDungeon,
  type TestDungeonOptions,
} from './test-dungeon/dungeon';
export type { TestDungeonArt } from './test-dungeon/art';
export { TEST_DUNGEON_ROWS, testDungeonKey, testDungeonRooms } from './test-dungeon/rooms';
export { DungeonState, type Piece as DungeonPiece } from './test-dungeon/state';
export { CARD_PICTURE } from './test-dungeon/status';

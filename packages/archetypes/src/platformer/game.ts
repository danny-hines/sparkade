// Platformer gameplay (Mario-like). Controls per SNES convention:
// d-pad move/duck, A jump, X/Y run (+ throw with the projectile powerup),
// B spin jump, START pause (host-owned).
import {
  aabbOverlap,
  BossDeath,
  cellsUnder,
  createSilhouetteAura,
  drawTileLayer,
  LIBRARY,
  makeBackdrop,
  generatedBackdropIsStretched,
  makeGeneratedBackdrop,
  moveAABB,
  whiteSilhouette,
  platformerHdMovingPlatformRef,
  platformerHdSpringRef,
  platformerHdTileRef,
  type Backdrop,
  type EngineContext,
  type GameInstance,
  type GameResult,
  type HeldButtons,
  type HudState,
  type InputSnapshot,
  type ResolvedSprite,
  type SilhouetteAura,
  type SilhouetteAuraBand,
  type Solidity,
} from '@sparkade/engine';
import {
  platformerPlayStyle,
  platformerBossPacing,
  platformerChargeShot,
  PLATFORMER_CHARGED_SHOT,
  platformerMechanics,
  platformerTowerLevel,
  requiredPlatformerActionPoses,
  RUN_INBETWEEN_POSES,
  type PlatformerActionPose,
  type PlatformerPose,
  type RunInbetweenPose,
  DISPLAY_SCALE,
  FEEL,
  INTERNAL_HEIGHT,
  INTERNAL_WIDTH,
  LIB_BOSSES_PLATFORMER,
  PLATFORMER2_BOSS_TERRAIN_INDEX,
  TILE_SIZE,
  difficultyScale,
  resolvePlatformerMovement,
  type DifficultyScale,
  type Coord,
  type PlatformerEntity,
  type PlatformerAbilityKind,
  type PlatformerLevel,
  type PlatformerSpec,
  type PlatformerTileType,
  type ResolvedPlatformerMovement,
} from '@sparkade/shared';
import {
  platformerActionFrame,
  platformerBlasterFacing,
  platformerPoseBounds,
  platformerSpriteBounds,
  platformerWallDrawX,
  type PlatformerPoseBounds,
  type PlatformerSpriteBounds,
} from './poses';
import { platformerBossArena } from './arena';
import { decorationVariantIndex, surfaceDecorations } from './decor';
import { BonusRun, Trail } from './bonus-run';
import { PlatformerPilot } from './pilot';
import { drawPixelCharge, drawPixelStrike, drawSoftCharge, drawSoftStrike } from './effects';
import { stepTowerMotion, TOWER_MOTION, type TowerMotion } from './tower-motion';
import {
  isSolidInnerLibraryId,
  platformNeighborMask,
  PlatformerPlatformAutotiles,
  PlatformerSolidAutotiles,
  resolveSolidInnerRef,
  solidNeighborMask,
  terrainAtlasFrame,
} from './autotile';
import {
  MOVING_PLATFORM_BODY,
  platformerDoorRect,
  platformerHeroPresentation,
  platformerMovingPlatformOutlineRect,
  platformerPlayerBody,
  platformerProjectileTargetRect,
  platformerWorldScale,
} from './geometry';
import { estimatePlatformerDurationS } from './lint';
import {
  createPaintedGlow,
  drawGeneratedSprite,
  drawPaintedGlow,
  drawSmoothed,
  isPaintedSprite,
  PAINTED_PROJECTILE_SIZE,
  drawPaintedCoin,
  paintedCoinTurn,
  paintedShade,
  paintedFixtureRect,
  paintedSpringStretch,
  paintedUndersideShare,
  standPaintedFixture,
  type GeneratedSpriteKind,
  type PaintedGlow,
} from './painted-sprites';
import {
  drawPaintedMovingPlatform,
  drawPaintedTerrain,
  fitPaintedTerrain,
  type PaintedTerrain,
  type PaintedTerrainSource,
} from './painted-terrain';

const GRAV = 860;
const MAX_FALL = 330;
const WALK = 88;
const RUN = 142;
const ACCEL = 950;
const JUMP_V = -302;
const JUMP_RELEASE_V = -80;
const SPRING_V = -488;
const STOMP_BOUNCE = -230;
const SPIN_BOUNCE = -280;
const CONVEYOR_SPEED = 42;
const PLAYER_FRONT_IDLE_DELAY_S = 1;

export function platformerStrikeBox(
  player: { x: number; y: number; w: number; h: number },
  facing: number,
) {
  return {
    x: facing > 0 ? player.x + player.w / 2 : player.x + player.w / 2 - 34,
    y: player.y + 3,
    w: 34,
    h: player.h - 6,
  };
}

export type PlatformerSurfaceMaterial = 'normal' | 'ice' | 'conveyorLeft' | 'conveyorRight';

function isPlatformerFullSolid(kind: PlatformerTileType): boolean {
  return kind === 'solid' || kind === 'ice' || kind === 'conveyorLeft' || kind === 'conveyorRight';
}

/** Resolve a stable material when the player's feet overlap two support cells.
 * A directional conveyor wins over ice; opposing conveyors cancel rather than
 * making the player jitter at their seam. */
export function platformerSurfaceMaterial(
  supports: readonly PlatformerTileType[],
): PlatformerSurfaceMaterial {
  const left = supports.includes('conveyorLeft');
  const right = supports.includes('conveyorRight');
  if (left !== right) return left ? 'conveyorLeft' : 'conveyorRight';
  return supports.includes('ice') ? 'ice' : 'normal';
}

/** Only compact legacy saves need terrain repainted in front of oversized
 * generated hero art. Current two-tile players use their full visual body for
 * collision, so repainting terrain would incorrectly cover both the hero and
 * any semantic surface cues drawn on top of the tile. */
export function shouldMaskLegacyPlatformerForeground(
  playerHeightTiles: PlatformerSpec['playerHeightTiles'],
  appliedPresentation: string,
  playerHeight: number,
  spriteHeight: number,
): boolean {
  return (
    playerHeightTiles !== 2 &&
    appliedPresentation === 'tall-humanoid' &&
    playerHeight !== spriteHeight
  );
}

export type GeneratedPlatformerGroundAnimation = 'idle' | 'sideIdle' | 'walk';

/** Ground animation follows player intent rather than residual velocity. A
 * coasting hero keeps the side silhouette, then turns toward the camera only
 * after both stopping and spending a beat without directional input. */
export function generatedPlatformerGroundAnimation(
  horizontalIntent: number,
  horizontalVelocity: number,
  noHorizontalInputTime: number,
): GeneratedPlatformerGroundAnimation {
  if (horizontalIntent !== 0 && Math.abs(horizontalVelocity) > 8) return 'walk';
  if (Math.abs(horizontalVelocity) > 8 || noHorizontalInputTime < PLAYER_FRONT_IDLE_DELAY_S) {
    return 'sideIdle';
  }
  return 'idle';
}

/** One horizontal-control step, exported so profile behavior stays testable
 * without needing to boot the canvas runtime. Balanced reproduces the original
 * single acceleration value on the ground and its 0.65 air-control multiplier. */
export function stepPlatformerHorizontalVelocity(
  velocity: number,
  direction: number,
  maxSpeed: number,
  dt: number,
  onGround: boolean,
  movement: ResolvedPlatformerMovement,
  surface: PlatformerSurfaceMaterial = 'normal',
): number {
  const normalizedDirection = Math.max(-1, Math.min(1, direction));
  const reversing =
    normalizedDirection !== 0 && velocity !== 0 && Math.sign(velocity) !== normalizedDirection;
  const control = onGround
    ? normalizedDirection === 0 || reversing
      ? movement.groundBraking
      : movement.groundAcceleration
    : normalizedDirection === 0
      ? movement.airBraking
      : movement.airControl;
  const surfaceControl =
    onGround && surface === 'ice'
      ? normalizedDirection === 0
        ? 0.12
        : reversing
          ? 0.18
          : 0.32
      : 1;
  const conveyorSpeed =
    onGround && surface === 'conveyorLeft'
      ? -CONVEYOR_SPEED
      : onGround && surface === 'conveyorRight'
        ? CONVEYOR_SPEED
        : 0;
  const target = normalizedDirection * maxSpeed + conveyorSpeed;
  const delta = target - velocity;
  const step = ACCEL * control * surfaceControl * dt;
  return velocity + (Math.abs(delta) <= step ? delta : Math.sign(delta) * step);
}

type TileKind = PlatformerTileType;

interface Ent {
  active: boolean;
  type: PlatformerEntity['type'];
  x: number;
  y: number;
  vx: number;
  vy: number;
  w: number;
  h: number;
  homeX: number;
  homeY: number;
  dir: number;
  t: number;
  hp: number;
  fireT: number;
  props: NonNullable<PlatformerEntity['props']>;
  onGround: boolean;
}

interface Proj {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  friendly: boolean;
  grav: boolean;
  t: number;
  trailT: number;
  damage: number;
  hitsLeft: number;
}

interface OutlinedMovingPlatformFrame {
  image: HTMLCanvasElement;
  padX: number;
  padY: number;
}

interface BossAttackState {
  name: 'stomp' | 'charge' | 'spread' | 'summon' | 'idle';
  t: number;
  telegraph: number;
}

const PLATFORMER_PLAYER_POSES = ['idle', 'sideIdle', 'walk1', 'walk2', 'jump'] as const;
type PlatformerPlayerPose = (typeof PLATFORMER_PLAYER_POSES)[number];
type GeneratedPlatformerPoses = Readonly<
  Record<PlatformerPlayerPose, CanvasImageSource> &
    Partial<Record<PlatformerActionPose, CanvasImageSource>>
>;
const GENERATED_PLAYER_FALLBACK_DRAW_W = 24;
const GENERATED_PLAYER_FALLBACK_DRAW_H = 32;
const GENERATED_PLAYER_GROUND_OVERLAP = 2;
const GENERATED_PLAYER_GAIT_SPEEDUP = 1.12;
const LEGACY_GENERATED_PLAYER_WIDTH = 56;
const LEGACY_GENERATED_PLAYER_HEIGHT = 64;
const LEGACY_GENERATED_PLAYER_DENSITY = 2;
const DETAILED_GENERATED_PLAYER_WIDTH = 112;
const DETAILED_GENERATED_PLAYER_HEIGHT = 128;
const DETAILED_GENERATED_PLAYER_DENSITY = 4;
const GENERATED_BOSS_DRAW_W = 48;
const GENERATED_BOSS_DRAW_H = 48;
const GENERATED_BOSS_GROUND_OVERLAP = 2;
const GENERATED_ENEMY_GROUND_OVERLAP = 1;
const ABILITY_NOTICE_DURATION_S = 1.8;
const ABILITY_NOTICE_RISE_PX = 18;
export const GENERATED_PLATFORMER_BACKDROP_DIM_ALPHA = 0.22;

/** `input` with every button up: what the hero is given while the boss dies. */
function idleInput(input: InputSnapshot): InputSnapshot {
  const idle = {} as InputSnapshot;
  for (const button of Object.keys(input) as Array<keyof InputSnapshot>)
    idle[button] = { held: false, pressed: false, released: false };
  return idle;
}
/** How long the next level's art may be awaited before a bonus run starts. */
const BONUS_RUN_DELAY_S = 0.4;

/** Screen-space motion for the world-anchored ability pickup announcement. */
export function platformerAbilityNoticeFrame(
  elapsed: number,
  duration = ABILITY_NOTICE_DURATION_S,
): { alpha: number; rise: number } {
  const progress = Math.max(0, Math.min(1, elapsed / Math.max(0.001, duration)));
  const fadeStart = 0.55;
  return {
    alpha: progress <= fadeStart ? 1 : (1 - progress) / (1 - fadeStart),
    rise: ABILITY_NOTICE_RISE_PX * (1 - (1 - progress) ** 2),
  };
}

const GENERATED_ENEMY_DRAW_SIZE = {
  walker: { w: 24, h: 24 },
  flyer: { w: 26, h: 22 },
  shooter: { w: 24, h: 24 },
  chaser: { w: 22, h: 22 },
} as const;

type GeneratedPlatformerEnemyRole = keyof typeof GENERATED_ENEMY_DRAW_SIZE;

function isGeneratedPlatformerEnemyRole(
  role: PlatformerEntity['type'],
): role is GeneratedPlatformerEnemyRole {
  return Object.prototype.hasOwnProperty.call(GENERATED_ENEMY_DRAW_SIZE, role);
}

export function generatedPlatformerGaitRate(speed: number): number {
  // The six timing beats below preserve the old four-beat cycle duration while
  // holding each contact twice as long as its neutral side separator. The small
  // multiplier keeps the runtime cadence close to the pose lab's balanced timing.
  return Math.max(6, Math.min(13.5, Math.abs(speed) / 12)) * GENERATED_PLAYER_GAIT_SPEEDUP;
}

export interface GeneratedPlatformerGaitFrame {
  /** Frame to draw. In-betweens stand in for their contact's base pose. */
  pose: 'sideIdle' | 'walk1' | 'walk2' | RunInbetweenPose;
  /** Movement pose that action frames (firing while running) are chosen from. */
  base: 'sideIdle' | 'walk1' | 'walk2';
  /** One world pixel of squash on the beat after a foot lands. */
  compression: 0 | 1;
  /** World pixels the body rises on the passing and push-off beats. */
  bob: 0 | 1;
  runContact: 1 | 2;
}

type GaitBeat = Pick<GeneratedPlatformerGaitFrame, 'pose' | 'base' | 'compression' | 'bob'>;

// Six beats per cycle: each contact held twice (the second squashed), with
// the side idle as a raised passing frame between them.
const THREE_FRAME_GAIT: readonly GaitBeat[] = [
  { pose: 'walk1', base: 'walk1', compression: 0, bob: 0 },
  { pose: 'walk1', base: 'walk1', compression: 1, bob: 0 },
  { pose: 'sideIdle', base: 'sideIdle', compression: 0, bob: 1 },
  { pose: 'walk2', base: 'walk2', compression: 0, bob: 0 },
  { pose: 'walk2', base: 'walk2', compression: 1, bob: 0 },
  { pose: 'sideIdle', base: 'sideIdle', compression: 0, bob: 1 },
];
// Eight beats in the same cycle time: contact, down, passing, and up for each
// leg, where down and up are the in-between leaning from that leg's contact.
const IN_BETWEEN_GAIT: readonly GaitBeat[] = [
  { pose: 'walk1', base: 'walk1', compression: 0, bob: 0 },
  { pose: 'runMid1', base: 'walk1', compression: 1, bob: 0 },
  { pose: 'sideIdle', base: 'sideIdle', compression: 0, bob: 1 },
  { pose: 'runMid2', base: 'walk2', compression: 0, bob: 1 },
  { pose: 'walk2', base: 'walk2', compression: 0, bob: 0 },
  { pose: 'runMid2', base: 'walk2', compression: 1, bob: 0 },
  { pose: 'sideIdle', base: 'sideIdle', compression: 0, bob: 1 },
  { pose: 'runMid1', base: 'walk1', compression: 0, bob: 1 },
];

/** True when a gait step lands a foot: contacts sit on phases 0 and 3 of
 * every six-beat cycle, with or without in-betweens. */
export function generatedPlatformerFootLanded(before: number, after: number): boolean {
  const beat = Math.floor(after);
  return beat !== Math.floor(before) && beat % 3 === 0;
}

/** The run frame for a gait phase measured in six-beat units. With
 * in-betweens the same cycle time is split into eight beats; foot contacts
 * stay on phases 0 and 3 either way. */
export function generatedPlatformerGaitFrame(
  phase: number,
  options: { inbetweens?: boolean } = {},
): GeneratedPlatformerGaitFrame {
  const sequence = options.inbetweens ? IN_BETWEEN_GAIT : THREE_FRAME_GAIT;
  const index = Math.floor((phase * sequence.length) / 6);
  const beat = sequence[((index % sequence.length) + sequence.length) % sequence.length]!;
  return { ...beat, runContact: beat.pose === 'walk2' || beat.pose === 'runMid2' ? 2 : 1 };
}

export function generatedPlatformerPoseDrawSize(
  sourceWidth: number,
  sourceHeight: number,
): { w: number; h: number } {
  const density =
    sourceWidth >= DETAILED_GENERATED_PLAYER_WIDTH &&
    sourceHeight >= DETAILED_GENERATED_PLAYER_HEIGHT
      ? DETAILED_GENERATED_PLAYER_DENSITY
      : LEGACY_GENERATED_PLAYER_DENSITY;
  return {
    w:
      Number.isFinite(sourceWidth) && sourceWidth > 0
        ? sourceWidth / density
        : LEGACY_GENERATED_PLAYER_WIDTH / LEGACY_GENERATED_PLAYER_DENSITY,
    h:
      Number.isFinite(sourceHeight) && sourceHeight > 0
        ? sourceHeight / density
        : LEGACY_GENERATED_PLAYER_HEIGHT / LEGACY_GENERATED_PLAYER_DENSITY,
  };
}

function generatedImageDrawSize(image: CanvasImageSource): { w: number; h: number } {
  const dimensions = image as unknown as {
    naturalWidth?: number;
    naturalHeight?: number;
    width?: number;
    height?: number;
  };
  return generatedPlatformerPoseDrawSize(
    dimensions.naturalWidth || dimensions.width || GENERATED_PLAYER_FALLBACK_DRAW_W * 2,
    dimensions.naturalHeight || dimensions.height || GENERATED_PLAYER_FALLBACK_DRAW_H * 2,
  );
}

/** Generated art overlaps the collision floor by two world pixels because the
 * visible tile cap begins two pixels below its solid edge. This is presentation-only:
 * physics continues to use the inset player body. */
export function generatedPlatformerPlayerDrawRect(
  playerX: number,
  playerY: number,
  playerW: number,
  playerH: number,
  drawW = GENERATED_PLAYER_FALLBACK_DRAW_W,
  drawH = GENERATED_PLAYER_FALLBACK_DRAW_H,
  compression: 0 | 1 = 0,
): { x: number; y: number; w: number; h: number } {
  const renderedHeight = drawH - compression;
  return {
    x: playerX - (drawW - playerW) / 2,
    y: playerY + playerH + GENERATED_PLAYER_GROUND_OVERLAP - renderedHeight,
    w: drawW,
    h: renderedHeight,
  };
}

export function generatedPlatformerBossDrawRect(
  bossX: number,
  bossY: number,
  bossW: number,
  bossH: number,
): { x: number; y: number; w: number; h: number } {
  return {
    x: bossX - (GENERATED_BOSS_DRAW_W - bossW) / 2,
    y: bossY + bossH + GENERATED_BOSS_GROUND_OVERLAP - GENERATED_BOSS_DRAW_H,
    w: GENERATED_BOSS_DRAW_W,
    h: GENERATED_BOSS_DRAW_H,
  };
}

export function generatedPlatformerEnemyDrawRect(
  role: GeneratedPlatformerEnemyRole,
  enemyX: number,
  enemyY: number,
  enemyW: number,
  enemyH: number,
): { x: number; y: number; w: number; h: number } {
  const size = GENERATED_ENEMY_DRAW_SIZE[role];
  return {
    x: enemyX - (size.w - enemyW) / 2,
    y: enemyY + enemyH + GENERATED_ENEMY_GROUND_OVERLAP - size.h,
    w: size.w,
    h: size.h,
  };
}

export function platformerShooterFacingDirection(
  playerCenterX: number,
  enemyCenterX: number,
  currentDirection: number,
): -1 | 1 {
  const delta = playerCenterX - enemyCenterX;
  if (Math.abs(delta) < 0.5) return currentDirection < 0 ? -1 : 1;
  return delta < 0 ? -1 : 1;
}

export function platformerShooterMuzzlePoint(
  drawRect: { x: number; y: number; w: number; h: number },
  direction: number,
): { x: number; y: number } {
  const inset = Math.max(1, Math.min(3, drawRect.w * 0.12));
  return {
    x: direction < 0 ? drawRect.x + inset : drawRect.x + drawRect.w - inset,
    y: drawRect.y + drawRect.h / 2,
  };
}

export function platformerBossTelegraphAuraBands(
  attackTime: number,
  telegraphDuration: number,
  maxRadius: number,
): SilhouetteAuraBand[] {
  const duration = Math.max(0.001, telegraphDuration);
  const readiness = Math.max(0, Math.min(1, attackTime / duration));
  const radiusLimit = Math.max(1, Math.round(maxRadius));
  const phase = (attackTime * (2.3 + readiness * 2.2)) % 1;
  return [
    { radius: 1, alpha: 0.45 + readiness * 0.28 },
    {
      radius: 1 + Math.floor(phase * radiusLimit),
      alpha: (0.92 - readiness * 0.12) * (1 - phase),
    },
  ];
}

/** Density-four spring art retains the original one-tile world footprint. */
export function platformerSpringDrawRect(
  springX: number,
  springY: number,
  springW: number,
  springH: number,
): { x: number; y: number; w: number; h: number } {
  return {
    x: springX - (TILE_SIZE - springW) / 2,
    y: springY - (TILE_SIZE - springH),
    w: TILE_SIZE,
    h: TILE_SIZE,
  };
}

export function generatedPlatformerPropDrawRect(
  role: 'coin' | 'heart' | 'powerup',
  x: number,
  y: number,
  width: number,
  height: number,
  time: number,
): { x: number; y: number; w: number; h: number } {
  const wave = Math.sin(time * (role === 'coin' ? 5.5 : 4));
  const bob = role === 'powerup' ? -1.5 - wave * 1.25 : -0.75 - wave * 0.75;
  const scaleX = role === 'coin' ? 0.55 + Math.abs(Math.cos(time * 5.5)) * 0.45 : 1;
  const scaleY = role === 'coin' ? 1 : 1 + wave * (role === 'heart' ? 0.08 : 0.1);
  const drawW = width * scaleX;
  const drawH = height * scaleY;
  return {
    x: x + (width - drawW) / 2,
    y: y + bob + (height - drawH) / 2,
    w: drawW,
    h: drawH,
  };
}

/** Generated player art is atomic so animation can never switch identities or
 * pixel densities when one asset is missing or fails to load. */
export function completeGeneratedPlatformerPoses(
  poses: Readonly<Record<string, CanvasImageSource>> | null,
  requiredActions: readonly PlatformerActionPose[] = [],
): GeneratedPlatformerPoses | null {
  if (!poses) return null;
  const complete = { ...poses } as Record<PlatformerPlayerPose, CanvasImageSource>;
  for (const pose of [...PLATFORMER_PLAYER_POSES, ...requiredActions]) {
    const image = poses[pose];
    if (!image) return null;
    // The spread preserves optional action poses on older saves.
  }
  return complete;
}

const ROLE_FALLBACK: Record<string, string> = {
  hero: 'lib:hero_squire',
  walker: 'lib:enemy_walker',
  flyer: 'lib:enemy_flyer',
  shooter: 'lib:enemy_shooter',
  chaser: 'lib:enemy_chaser',
  boss: 'lib:boss_knight',
  coin: 'lib:pickup_coin',
  heart: 'lib:pickup_heart',
  powerup: 'lib:pickup_power',
  projectile: 'lib:proj_orb',
  enemy_projectile: 'lib:proj_pellet',
  obj_platform: 'lib:obj_platform',
  obj_spring: 'lib:obj_spring',
};

function generatedAbilityPropRole(kind: PlatformerAbilityKind): string {
  switch (kind) {
    case 'doubleJump':
      return 'powerupDoubleJump';
    case 'projectile':
      return 'powerupProjectile';
    case 'shield':
      return 'powerupShield';
  }
}

/** What an alternative hero renderer is told about the player. World units. */
export interface PlatformerHeroState {
  /** Middle of the hitbox, and where the feet meet the visible ground. */
  feetX: number;
  feetY: number;
  /** Hitbox height plus the ground overlap: today's hero is drawn about this tall. */
  standingHeight: number;
  vx: number;
  vy: number;
  onGround: boolean;
  /** Today's ground animation would show the run cycle. */
  moving: boolean;
  /** Direction the hero is drawn facing, with attack and shot facing applied. */
  facing: number;
  meleeT: number;
  shotPoseT: number;
  charge: number;
  /** Canvas pixels per world unit. */
  pixelsPerWorld: number;
  /** Gravity on the hero, world units per second squared. */
  gravity?: number;
  /** Feet to the nearest tile top below that would stop a fall, world units
   * (looking a few tiles down; Infinity when none is that close). */
  groundBelow?: number;
  /** The direction held on the controls this step, -1, 0 or 1, before any
   * attack lock: the way the game will move the hero once nothing holds it
   * still. Only on the state given to `step` and `muzzle` (undefined
   * elsewhere). */
  readonly heldDirection?: number;
}

/** The only seam between the platformer and a hero drawn some other way.
 * `step` runs once per fixed game step; `draw` replaces the hero draw call. */
export interface PlatformerHeroRenderer {
  step(state: PlatformerHeroState, dt: number): void;
  draw(ctx: CanvasRenderingContext2D, state: PlatformerHeroState, camX: number, camY: number): void;
  /** Optional: where a shot fired this step leaves from, in world units: the
   * fist of the frame that `step(state, dt)` would show next (the shot is
   * fired before this step's `step`, with `state` already in the shot pose).
   * Must not change the renderer. null (or no method): the game's own point. */
  muzzle?(state: PlatformerHeroState, dt: number): { x: number; y: number } | null;
  /** Optional: called at each level start. A renderer whose art can be
   * replaced while the game runs takes up the newest here. */
  refresh?(): void;
}

/** Seconds the shot pose shows after a shot or throw. */
const SHOT_POSE_S = 0.18;

/** A level that is a place and not a stage (the loading room): it draws its
 * own walls, ground and scenery, and has no exit gate, no enemies and no boss.
 * Its pickups and springs are painted. So the game builds none of its tiles
 * and sprites for it, which a slow kiosk needs half a second for. World units,
 * inside the game's own world transform. */
export interface PlatformerRoom {
  /** In place of the backdrop and the tiles, behind everything that moves. */
  drawBehind(ctx: CanvasRenderingContext2D, camX: number, camY: number): void;
  /** In front of the hero. */
  drawFront(ctx: CanvasRenderingContext2D, camX: number, camY: number): void;
  /** Its moving platforms, by the top left corner of the platform's body. */
  drawPlatform(ctx: CanvasRenderingContext2D, x: number, y: number): void;
}

export interface PlatformerGameOptions {
  /** Omitted: today's generated pose drawing, unchanged. */
  hero?: PlatformerHeroRenderer;
  /** Omitted: every level draws its ground and platforms from tile art. */
  terrain?: PaintedTerrainSource;
  /** Omitted: every level is an ordinary stage with an exit. */
  room?: PlatformerRoom;
}

export function createPlatformerGame(
  engine: EngineContext,
  spec: PlatformerSpec,
  options: PlatformerGameOptions = {},
): GameInstance {
  return new PlatformerGame(
    engine,
    spec,
    options.hero ?? null,
    options.terrain ?? null,
    options.room ?? null,
  );
}

class PlatformerGame implements GameInstance {
  hud: HudState = {
    score: 0,
    lives: 3,
    health: 3,
    maxHealth: 3,
    keys: 0,
    bombs: 0,
    collectibles: 0,
  };
  result: GameResult | null = null;

  private phase: 'cards' | 'play' | 'over' = 'cards';
  /** The boss's death playing out, from the final blow to the victory cards. */
  private bossDeath: BossDeath | null = null;
  /** The level whose art is waited for (only with `engine.lateArt`), and for how
   * long so far. Past a moment the player has a bonus run meanwhile. */
  private awaited: { level: number; coming: Promise<void>; t: number } | null = null;
  private bonusRun: BonusRun | null = null;
  /** The way the player went through this level, for a bonus run. */
  private trail = new Trail();
  private disposed = false;
  private levelIndex = 0; // 0..2 levels, 3 = boss arena
  private level!: PlatformerLevel;
  private grid!: { cols: number; rows: number; kind(x: number, y: number): TileKind };
  private tileCanvases = new Map<string, CanvasImageSource[]>();
  private objectiveAuras = new Map<'checkpoint' | 'exit', SilhouetteAura[]>();
  private outlinedMovingPlatforms = new Map<CanvasImageSource, OutlinedMovingPlatformFrame>();
  private platformAutotiles: PlatformerPlatformAutotiles | null = null;
  private solidAutotiles: PlatformerSolidAutotiles | null = null;
  /** This level's ground and platforms as one painting; null draws tiles. */
  private paintedTerrain: PaintedTerrain | null = null;
  private highDensitySolidTerrain = false;
  private decorations: Coord[] = [];
  private backdrop!: Backdrop;
  private ents: Ent[] = [];
  private projs: Proj[] = Array.from({ length: 16 }, () => ({
    active: false,
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    friendly: false,
    grav: false,
    t: 0,
    trailT: 0,
    damage: 1,
    hitsLeft: 1,
  }));

  // player
  private px = 0;
  private py = 0;
  private playerW = 10;
  private playerH = 14;
  private worldScale: 1 | 2 = 1;
  private viewW = INTERNAL_WIDTH;
  private viewH = INTERNAL_HEIGHT;
  private pvx = 0;
  private pvy = 0;
  private facing = 1;
  private onGround = false;
  private coyoteT = 0;
  private jumpBufT = 0;
  private spinning = false;
  private airJumpUsed = false;
  private invulnT = 0;
  private throwCooldown = 0;
  private charge = 0;
  private shotPoseT = 0;
  private aimUp = false;
  private shotUp = false;
  private shotFacing = 1;
  private meleeT = 0;
  private meleeActiveStarted = false;
  private meleeHits = new Set<Ent>();
  private meleeFacing = 1;
  private towerMotion: TowerMotion | null = null;

  private get playStyle() {
    return platformerPlayStyle(this.spec);
  }
  private get kit() {
    return platformerMechanics(this.spec);
  }
  private get blasterFacing() {
    return platformerBlasterFacing(this.facing, this.onGround, this.towerMotion?.wall ?? 0);
  }
  private get canStomp() {
    return this.kit.combat === 'stomp';
  }
  private get meleeActive() {
    return this.kit.combat === 'melee' && this.meleeT <= 0.36 && this.meleeT > 0.2;
  }

  private power = { doubleJump: false, projectile: false, shield: false };
  private checkpoint: { x: number; y: number } | null = null;
  private animT = 0;
  private generatedGaitT = 0;
  private horizontalIntent = 0;
  private noHorizontalInputT = 0;
  private playT = 0;
  private abilityNotice: { text: string; x: number; y: number; elapsed: number } | null = null;

  // boss
  private boss:
    (Ent & { attack: BossAttackState; phaseIx: number; invulnT: number; maxHp: number }) | null =
    null;

  private sprites: Record<string, ResolvedSprite> = {};
  private generatedPlayerPoses: GeneratedPlatformerPoses;
  private poseBounds: Partial<Record<PlatformerPose, PlatformerPoseBounds>> = {};
  private playerAuras: Readonly<Record<PlatformerPose, SilhouetteAura>>;
  /** Run in-betweens and their shield auras, once the device has made them. */
  private runInbetweens: Partial<Record<RunInbetweenPose, CanvasImageSource>> = {};
  private runInbetweenAuras: Partial<Record<RunInbetweenPose, SilhouetteAura>> = {};
  private bossAuras = new Map<CanvasImageSource, SilhouetteAura>();
  private generatedBoss: CanvasImageSource | null = null;
  private generatedEnemies: Readonly<Record<string, CanvasImageSource>> | null = null;
  private projectileSpriteBounds: Partial<Record<string, PlatformerSpriteBounds>> = {};
  private generatedProps: Readonly<Record<string, CanvasImageSource>> | null = null;
  private generatedBackdrops: Readonly<Record<string, CanvasImageSource>> | null = null;
  private generatedBackdropDimmed = false;
  /** This level is drawn as painted art (a painted level, or painted sprites):
   * its effects are then drawn soft too, with nothing on the pixel grid. */
  private paintedLook = false;
  private paintedSprites = false;
  /** Soft halos of painted sprites, made on first use (see `paintedGlow`). */
  private paintedGlows = new Map<string, PaintedGlow | null>();
  private checkpointTiles: { x: number; y: number }[] = [];
  private diff!: DifficultyScale;
  // Per-game movement is selected from bounded engine-owned profiles. Omitted
  // profiles remain byte-identical to the original physics, while legacy feel
  // values continue to overlay their original gravity/jump/speed multipliers.
  private movement!: ResolvedPlatformerMovement;
  private grav = GRAV;
  private jumpV = JUMP_V;
  private run = RUN;
  private walk = WALK;
  private maxFall = MAX_FALL;
  private jumpReleaseV = JUMP_RELEASE_V;

  constructor(
    private engine: EngineContext,
    private spec: PlatformerSpec,
    private hero: PlatformerHeroRenderer | null = null,
    private terrainSource: PaintedTerrainSource | null = null,
    private room: PlatformerRoom | null = null,
  ) {
    this.diff = difficultyScale(this.spec.difficulty);
    this.movement = resolvePlatformerMovement(this.spec.movementProfile, this.spec.feel);
    this.grav = GRAV * this.movement.gravity;
    this.jumpV = JUMP_V * this.movement.jump;
    this.run = RUN * this.movement.speed;
    this.walk = WALK * this.movement.speed;
    this.maxFall = MAX_FALL * this.movement.terminalVelocity;
    this.jumpReleaseV = JUMP_RELEASE_V * this.movement.jumpCutoff;
    const bossFallback = `lib:${
      LIB_BOSSES_PLATFORMER[(this.spec.seed >>> 0) % LIB_BOSSES_PLATFORMER.length]!
    }`;
    for (const role of this.room ? [] : Object.keys(ROLE_FALLBACK)) {
      this.sprites[role] = engine.sprites.byRole(
        role,
        role === 'boss' ? bossFallback : ROLE_FALLBACK[role]!,
        role === 'hero'
          ? { presentation: platformerHeroPresentation(this.spec.playerHeightTiles) }
          : role === 'obj_platform'
            ? { bob: false, anchorOpaqueTop: true }
            : role === 'obj_spring'
              ? { bob: false }
              : {},
      );
    }
    this.worldScale = platformerWorldScale(this.spec.playerHeightTiles, this.spec.platformerScale);
    this.viewW = INTERNAL_WIDTH / this.worldScale;
    this.viewH = INTERNAL_HEIGHT / this.worldScale;
    const body = platformerPlayerBody(this.spec.playerHeightTiles, this.spec.platformerScale);
    this.playerW = body.w;
    this.playerH = body.h;
    const generatedPlayerPoses = completeGeneratedPlatformerPoses(
      this.engine.platformerPoses,
      this.spec.actionPoseVersion === 1 ? requiredPlatformerActionPoses(this.spec) : [],
    );
    // A sheet hero (platformer2) draws the player itself; only today's
    // platformer needs the generated pose set.
    if (!generatedPlayerPoses && !this.hero) {
      throw new Error('Platformer games require a complete generated player pose set');
    }
    this.generatedPlayerPoses = generatedPlayerPoses ?? ({} as GeneratedPlatformerPoses);
    this.poseBounds = Object.fromEntries(
      Object.entries(this.generatedPlayerPoses).map(([pose, image]) => [
        pose,
        platformerPoseBounds(image),
      ]),
    );
    const shieldColor = this.spec.palette[14] ?? '#94e7ff';
    this.playerAuras = Object.fromEntries(
      Object.entries(this.generatedPlayerPoses).map(([pose, image]) => {
        const size = generatedImageDrawSize(image);
        return [pose, createSilhouetteAura(image, size.w, size.h, shieldColor, 3)];
      }),
    ) as unknown as Readonly<Record<PlatformerPose, SilhouetteAura>>;
    // A background worker makes the in-betweens; the run keeps its original
    // three frames until (and unless) they arrive.
    void this.engine.platformerRunInbetweens
      ?.then((frames) => {
        if (!frames || RUN_INBETWEEN_POSES.some((pose) => !frames[pose])) return;
        for (const pose of RUN_INBETWEEN_POSES) {
          const size = generatedImageDrawSize(frames[pose]!);
          this.runInbetweenAuras[pose] = createSilhouetteAura(
            frames[pose]!,
            size.w,
            size.h,
            shieldColor,
            3,
          );
        }
        this.runInbetweens = { runMid1: frames.runMid1!, runMid2: frames.runMid2! };
      })
      .catch(() => undefined);
    this.adoptGeneratedArt();
    if (this.spec.abilityLoadout?.length) {
      this.hud.abilities = this.spec.abilityLoadout.map(({ kind, name }) => ({
        kind,
        name,
        active: false,
      }));
    }
  }

  get worldZoom() {
    if (this.worldScale === 1) return undefined;
    return { scale: this.worldScale };
  }

  /**
   * Take the generated boss, enemies, props and backgrounds from the engine
   * context. Once, in the constructor, for every ordinary game; a game whose
   * later art was still being made when play started (`engine.lateArt`)
   * calls it again at each level start, so art that has arrived since is
   * drawn from that level on.
   */
  private adoptGeneratedArt(): void {
    this.hero?.refresh?.();
    this.bossAuras.clear();
    this.generatedBoss = this.engine.platformerBoss;
    const bossSprite = this.sprites['boss'];
    const bossAuraColor = this.spec.palette[11] ?? '#ef7d57';
    if (this.generatedBoss) {
      this.bossAuras.set(
        this.generatedBoss,
        createSilhouetteAura(
          this.generatedBoss,
          GENERATED_BOSS_DRAW_W,
          GENERATED_BOSS_DRAW_H,
          bossAuraColor,
          4,
        ),
      );
    } else if (bossSprite) {
      for (const frame of bossSprite.frames) {
        this.bossAuras.set(
          frame,
          createSilhouetteAura(frame, bossSprite.w, bossSprite.h, bossAuraColor, 4),
        );
      }
    }
    this.generatedEnemies = this.engine.platformerEnemies;
    for (const [role, image] of Object.entries(this.generatedEnemies ?? {}))
      this.projectileSpriteBounds[role] = platformerSpriteBounds(image);
    if (this.generatedBoss)
      this.projectileSpriteBounds.boss = platformerSpriteBounds(this.generatedBoss);
    this.generatedProps = this.engine.platformerProps;
    this.generatedBackdrops = this.engine.platformerBackdrops;
    const painted = (image: CanvasImageSource | undefined, kind: GeneratedSpriteKind): boolean =>
      image !== undefined && isPaintedSprite(image, kind);
    const props = this.generatedProps ?? {};
    this.paintedSprites =
      Object.values(this.generatedEnemies ?? {}).some((image) => painted(image, 'enemy')) ||
      (this.generatedBoss ? painted(this.generatedBoss, 'boss') : false) ||
      Object.entries(props).some(([role, image]) =>
        painted(image, role.endsWith('Projectile') ? 'projectile' : 'pickup'),
      );
    this.paintedGlows.clear();
    this.syncPaintedLook();
  }

  /** Painted levels and painted sprites bring soft effects with them. */
  private syncPaintedLook(): void {
    this.paintedLook = this.paintedSprites || this.paintedTerrain !== null;
    this.engine.particles.soft = this.paintedLook;
  }

  /** The soft halo of one painted sprite in one colour, made once. */
  private paintedGlow(key: string, sprite: CanvasImageSource, color: string): PaintedGlow | null {
    const id = `${key}:${color}`;
    let glow = this.paintedGlows.get(id);
    if (glow === undefined) {
      glow = createPaintedGlow(sprite, color);
      this.paintedGlows.set(id, glow);
    }
    return glow;
  }

  start(): void {
    const s = this.spec.story;
    const cards = s.intro.map((line) => ({
      title: this.spec.meta.title,
      lines: [line],
      portrait: this.engine.portrait,
      artRole: 'intro' as const,
    }));
    this.engine.cards.show(cards, () => this.enterLevel(0));
  }

  restart(): void {
    // Pause-menu Restart: current level from its start, full health, score/lives kept.
    this.checkpoint = null;
    if (this.bonusRun) return this.startLap(this.bonusRun);
    if (this.levelIndex >= 3) this.enterBoss(false);
    else this.loadLevel(this.levelIndex);
    this.hud.health = this.hud.maxHealth;
  }

  private bot: PlatformerPilot | null = null;

  /** Plays the game by itself (see `GameInstance.pilot`). */
  pilot(): HeldButtons | null {
    if (this.phase !== 'play' || this.bossDeath || this.room) return {};
    this.bot ??= new PlatformerPilot();
    return this.bot.think({
      level: this.levelIndex < 3 ? this.level : null,
      heightTiles: this.spec.playerHeightTiles ?? 1,
      grid: this.grid,
      x: this.px,
      y: this.py,
      w: this.playerW,
      h: this.playerH,
      vx: this.pvx,
      vy: this.pvy,
      onGround: this.onGround,
      safeT: this.invulnT,
      coyoteT: this.coyoteT,
      airJump: !this.power.doubleJump ? 'none' : this.airJumpUsed ? 'used' : 'ready',
      tower: this.towerMotion,
      physics: {
        run: this.run,
        jumpV: this.jumpV,
        gravity: this.grav,
        maxFall: this.maxFall,
        cutV: this.jumpReleaseV,
      },
      movement: this.movement,
      velocity: stepPlatformerHorizontalVelocity,
      surface: platformerSurfaceMaterial,
      kit: this.kit,
      canStomp: this.canStomp,
      canThrow: this.power.projectile,
      springV: SPRING_V,
      creatures: this.ents,
      shots: this.projs,
      boss: this.boss?.active ? this.boss : null,
    });
  }

  dispose(): void {
    this.disposed = true;
    this.engine.music.stopSong();
  }

  /** True while the next level's art is still on its way (see `enterLevel`):
   * the host does not count a bonus run as play. */
  get waitingForArt(): boolean {
    return this.awaited !== null || this.bonusRun !== null;
  }

  // -------------------------------------------------------------- level flow

  private enterLevel(ix: number): void {
    // A game whose later art was still being made when play started asks the
    // shell first. Art that is already here is adopted at once; for the rest
    // the shell says when it is in (or that it has given up, and the stand-in
    // is drawn).
    const coming = this.engine.lateArt?.prepareLevel(ix);
    if (coming) {
      const awaited = { level: ix, coming, t: 0 };
      this.awaited = awaited;
      const done = () => {
        if (this.disposed || this.awaited !== awaited) return;
        this.awaited = null;
        this.arriveAt(ix);
      };
      void coming.then(done, done);
      return;
    }
    this.arriveAt(ix);
  }

  private arriveAt(ix: number): void {
    if (this.engine.lateArt) this.adoptGeneratedArt();
    this.beginLevel(ix);
  }

  /** The next level is a while off: this one again, with coins to take. */
  private startBonusRun(next: number, coming: Promise<void>): void {
    this.awaited = null;
    this.bonusRun = new BonusRun(next, coming, this.trail.spots);
    this.startLap(this.bonusRun);
    this.engine.music.playSong(this.level.musicSong);
    this.phase = 'play';
  }

  private startLap(run: BonusRun): void {
    run.again();
    const { spots } = run;
    // The level's own coins only for want of a way through it.
    const kept = ['spring', 'movingPlatform', ...(spots.length ? [] : ['coin'])];
    this.ents = [
      ...this.level.entities.filter((e) => kept.includes(e.type)),
      ...spots.map((spot): PlatformerEntity => ({ type: 'coin', ...spot })),
    ].map((e) => this.makeEnt(e));
    for (const p of this.projs) p.active = false;
    this.placeAtStart();
  }

  private updateBonusRun(dt: number, run: BonusRun): void {
    run.step(dt);
    if (!run.done) return;
    this.bonusRun = null;
    this.engine.music.stopSong();
    this.phase = 'cards';
    this.arriveAt(run.next);
  }

  private beginLevel(ix: number): void {
    this.levelIndex = ix;
    if (ix >= 3) {
      this.enterBoss(true);
      return;
    }
    this.engine.music.playJingle('levelIntro');
    this.engine.cards.show(
      [
        {
          title: this.spec.levels[ix]!.name,
          stage: { index: ix + 1, total: this.spec.levels.length },
          illustration: this.generatedBackdrops?.[`level${ix + 1}`],
          lines: [this.spec.story.levelIntros[ix] ?? '...'],
          portrait: this.engine.portrait,
        },
      ],
      () => {
        this.loadLevel(ix);
        this.engine.music.playSong(this.spec.levels[ix]!.musicSong);
        this.phase = 'play';
      },
    );
  }

  /** A generated plate as this game draws it, and whether it is darkened.
   * Today's platformer: the centered drift, hard pixels, darkened so the tile
   * art stands out. platformer2 travels the whole plate over `travel` world
   * units (the level's width less one screen), so the scenery never stops
   * moving partway. A stretched plate (platformer2's painted backdrops, stored
   * at the painted ground's density) is also drawn smoothed and is not
   * darkened: it is painted hazy and pale so the ground stands out by itself. */
  private generatedBackdropFor(image: CanvasImageSource, travel: number): Backdrop {
    const painted = !!this.hero && generatedBackdropIsStretched(image);
    this.generatedBackdropDimmed = !painted;
    return makeGeneratedBackdrop(
      image,
      this.viewW,
      this.viewH,
      this.hero ? { ...(travel > 0 ? { panAcrossDistance: travel } : {}), smooth: painted } : {},
    );
  }

  private loadLevel(ix: number): void {
    this.hud.stage = { index: ix + 1, total: this.spec.levels.length };
    const level = this.spec.levels[ix]!;
    this.level = level;
    this.buildGrid(level.tiles, level.legend);
    this.paintedTerrain = fitPaintedTerrain(
      this.terrainSource?.(ix) ?? null,
      this.grid.cols,
      this.grid.rows,
    );
    this.syncPaintedLook();
    // A painting carries its own surface detail.
    this.decorations =
      this.paintedTerrain || this.room
        ? []
        : surfaceDecorations(level, this.spec.seed + ix * 101 + 0xdec0);
    const generatedBackdrop = this.generatedBackdrops?.[`level${ix + 1}`];
    this.generatedBackdropDimmed = false;
    if (!this.room)
      this.backdrop = generatedBackdrop
        ? this.generatedBackdropFor(generatedBackdrop, this.grid.cols * TILE_SIZE - this.viewW)
        : makeBackdrop(this.spec.palette, this.spec.seed + ix * 101, this.spec.backdrop);
    this.ents = level.entities.map((e) => this.makeEnt(e));
    this.boss = null;
    for (const p of this.projs) p.active = false;
    this.checkpoint = null;
    this.trail = new Trail();
    this.placeAtStart();
  }

  private placeAtStart(): void {
    this.spawnPlayer(this.level.playerSpawn.x, this.level.playerSpawn.y);
    this.engine.camera.snap(
      Math.max(0, this.playerCenterX() - this.viewW / 2),
      Math.max(0, this.playerCenterY() - this.viewH / 2),
    );
  }

  private enterBoss(withCard: boolean): void {
    this.levelIndex = 3;
    const build = () => {
      this.buildBossArena();
      this.engine.music.playSong('boss');
      this.phase = 'play';
    };
    if (withCard) {
      this.engine.cards.show(
        [
          {
            title: this.spec.boss.name,
            lines: [this.spec.story.bossIntro],
            portrait: this.engine.portrait,
            artRole: 'boss',
          },
        ],
        build,
      );
    } else build();
  }

  private buildBossArena(): void {
    // Use the model's custom arena when it authored one, else the default. The
    // arena lint guarantees side walls + a solid bottom-two-rows floor, so the
    // fixed player/boss spawns below stay valid; the spawn also self-lifts out
    // of solid as a safety net.
    const { tiles, legend } = platformerBossArena(this.spec);
    const rows = tiles.length;
    const cols = tiles[0]?.length ?? 34;
    this.buildGrid(tiles, legend);
    // The arena's own painting (PLATFORMER2_BOSS_TERRAIN_INDEX), when the
    // game has one that fits this room; else its tiles, as before.
    this.paintedTerrain = fitPaintedTerrain(
      this.terrainSource?.(PLATFORMER2_BOSS_TERRAIN_INDEX) ?? null,
      this.grid.cols,
      this.grid.rows,
    );
    this.syncPaintedLook();
    this.decorations = [];
    // Boss arena keeps its 'caves' fallback (matching pre-backdrop-field behavior) so
    // published games without a `backdrop` field render identically; an explicit spec
    // backdrop now carries into the boss fight too. Do NOT drop the fallback to match
    // loadLevel — that would repaint every legacy game's boss arena.
    const generatedBackdrop = this.generatedBackdrops?.boss;
    this.generatedBackdropDimmed = false;
    this.backdrop = generatedBackdrop
      ? this.generatedBackdropFor(generatedBackdrop, 0)
      : makeBackdrop(this.spec.palette, this.spec.seed + 777, this.spec.backdrop ?? 'caves');
    this.ents = [];
    for (const p of this.projs) p.active = false;
    this.checkpoint = null;
    this.spawnPlayer(3, rows - 3);
    const bossSprite = this.sprites['boss']!;
    this.boss = {
      active: true,
      type: 'walker',
      x: (cols - 6) * TILE_SIZE,
      y: (rows - 2) * TILE_SIZE - bossSprite.h,
      vx: 0,
      vy: 0,
      w: bossSprite.w - 6,
      h: bossSprite.h - 2,
      homeX: 0,
      homeY: 0,
      dir: -1,
      t: 0,
      hp: this.spec.boss.hp,
      maxHp: this.spec.boss.hp,
      fireT: 0,
      props: {},
      onGround: true,
      attack: { name: 'idle', t: 0, telegraph: 0 },
      phaseIx: 0,
      invulnT: 0,
    };
    this.hud.boss = { hp: this.boss.hp, maxHp: this.boss.maxHp, name: this.spec.boss.name };
    this.engine.camera.snap(0, rows * TILE_SIZE - this.viewH);
  }

  private buildGrid(tiles: string[], legend: Record<string, string>): void {
    const rows = tiles.length;
    const cols = tiles[0]?.length ?? 0;
    const kinds: TileKind[] = new Array(cols * rows).fill('empty');
    for (let y = 0; y < rows; y++) {
      const row = tiles[y]!;
      for (let x = 0; x < cols; x++) {
        const ch = row[x] ?? '.';
        const authored = ch === '.' ? 'empty' : ((legend[ch] as TileKind | undefined) ?? 'empty');
        // Exit placement and decoration are engine-owned. Treat legacy/model
        // grid markers as empty so they cannot create duplicate doors or
        // floating scenery; deterministic surface decor is drawn separately.
        kinds[y * cols + x] = authored === 'exit' || authored === 'decoration' ? 'empty' : authored;
      }
    }
    this.grid = {
      cols,
      rows,
      kind: (x, y) => (x < 0 || y < 0 || x >= cols || y >= rows ? 'empty' : kinds[y * cols + x]!),
    };
    this.checkpointTiles = [];
    kinds.forEach((kind, index) => {
      if (kind === 'checkpoint')
        this.checkpointTiles.push({ x: index % cols, y: Math.floor(index / cols) });
    });
    if (this.room) return;
    // Pre-resolve tile art per kind. Solid terrain additionally has a visual
    // cap/body split selected from its neighbours; collision remains one
    // square `solid` kind regardless of the selected canvas.
    const art: Record<string, string> = {
      platform: 'lib:tile_platform',
      hazard: 'lib:tile_hazard',
      checkpoint: 'lib:tile_checkpoint',
      exit: 'lib:tile_exit',
      decoration: 'lib:tile_deco',
    };
    this.tileCanvases.clear();
    for (const [kind, ref] of Object.entries(art)) {
      // Reskinnable terrain: assign role = the default lib id (e.g. "tile_solid":
      // "lib:ice_solid" or a custom 16x16). bob:false keeps tiles still.
      const role = ref.slice(4);
      const assigned = this.spec.sprites.assign[role] ?? ref;
      this.tileCanvases.set(
        kind,
        this.engine.sprites.byRef(platformerHdTileRef(assigned), false, { bob: false }).frames,
      );
    }
    const objectiveColor = this.spec.palette[13] ?? '#ffd75e';
    this.objectiveAuras.clear();
    for (const [kind, size] of [
      ['checkpoint', { w: TILE_SIZE, h: TILE_SIZE }],
      ['exit', { w: TILE_SIZE, h: TILE_SIZE * 2 }],
    ] as const) {
      const frames = this.tileCanvases.get(kind) ?? [];
      this.objectiveAuras.set(
        kind,
        frames.map((frame) => createSilhouetteAura(frame, size.w, size.h, objectiveColor, 4)),
      );
    }

    const capRef = this.spec.sprites.assign['tile_solid'] ?? 'lib:tile_solid';
    const cap = this.engine.sprites.byRef(platformerHdTileRef(capRef), false, { bob: false });
    const refExists = (ref: string): boolean => {
      const [kind, id] = ref.split(':', 2);
      if (!id) return false;
      if (kind === 'lib') {
        const entry = LIBRARY[id];
        return (
          isSolidInnerLibraryId(id) &&
          entry !== undefined &&
          entry.frames.every((frame) => frame.w === TILE_SIZE && frame.h === TILE_SIZE)
        );
      }
      if (kind === 'custom') {
        const sprite = this.spec.sprites.custom[id];
        const rowsAreOpaque = (rows: readonly string[]): boolean =>
          rows.length === TILE_SIZE &&
          rows.every((row) => row.length === TILE_SIZE && !/[.0]/.test(row));
        return (
          sprite?.w === TILE_SIZE &&
          sprite.h === TILE_SIZE &&
          rowsAreOpaque(sprite.rows) &&
          (sprite.frames?.every(rowsAreOpaque) ?? true)
        );
      }
      return false;
    };
    const innerRef = resolveSolidInnerRef(
      capRef,
      this.spec.sprites.assign['tile_solid_inner'],
      refExists,
    );
    const inner = innerRef
      ? this.engine.sprites.byRef(platformerHdTileRef(innerRef), false, { bob: false })
      : cap;
    this.highDensitySolidTerrain =
      (cap.frames[0]?.width ?? TILE_SIZE) > TILE_SIZE &&
      (inner.frames[0]?.width ?? TILE_SIZE) > TILE_SIZE;
    this.solidAutotiles = new PlatformerSolidAutotiles(
      cap.frames,
      inner.frames,
      this.spec.palette[1] ?? '#111111',
      true,
    );
    this.platformAutotiles = new PlatformerPlatformAutotiles(
      this.tileCanvases.get('platform') ?? [],
      this.spec.palette[1] ?? '#111111',
    );
    const movingPlatformRef = platformerHdMovingPlatformRef(capRef);
    if (movingPlatformRef) {
      this.sprites['obj_platform'] = this.engine.sprites.byRef(movingPlatformRef, false, {
        bob: false,
        anchorOpaqueTop: true,
      });
    }
    this.outlinedMovingPlatforms.clear();
    const movingPlatformSprite = this.sprites['obj_platform'];
    const terrainOutlineColor = this.spec.palette[1] ?? '#111111';
    for (const frame of [
      ...(movingPlatformSprite?.frames ?? []),
      ...(movingPlatformSprite?.flipped ?? []),
    ]) {
      const densityX = frame.width / MOVING_PLATFORM_BODY.w;
      const densityY = frame.height / MOVING_PLATFORM_BODY.h;
      const radius = Math.max(1, Math.round(Math.min(densityX, densityY) / 2));
      const outline = createSilhouetteAura(
        frame,
        frame.width,
        frame.height,
        terrainOutlineColor,
        radius,
      );
      const image = document.createElement('canvas');
      image.width = frame.width + radius * 2;
      image.height = frame.height + radius * 2;
      const context = image.getContext('2d')!;
      context.imageSmoothingEnabled = false;
      for (const ring of outline.rings) context.drawImage(ring, 0, 0);
      context.drawImage(frame, radius, radius);
      this.outlinedMovingPlatforms.set(frame, {
        image,
        padX: radius / densityX,
        padY: radius / densityY,
      });
    }
    const springRef = platformerHdSpringRef(capRef);
    if (springRef) {
      this.sprites['obj_spring'] = this.engine.sprites.byRef(springRef, false, { bob: false });
    }
  }

  /** One visual lookup shared by the main terrain and foreground mask passes. */
  private tileCanvasAt(tx: number, ty: number, frameIx: number): CanvasImageSource | null {
    const kind = this.grid.kind(tx, ty);
    if (kind === 'empty') return null;
    // The painting stands in for the ground and platform tiles.
    if (this.paintedTerrain && (isPlatformerFullSolid(kind) || kind === 'platform')) return null;
    // ...and for the hazards, when it was painted with them.
    if (this.paintedTerrain?.hazards && kind === 'hazard') return null;
    // A painted checkpoint is drawn on its own, larger than the tile.
    if (kind === 'checkpoint' && this.generatedProps?.checkpoint) return null;
    if (isPlatformerFullSolid(kind)) {
      const mask = solidNeighborMask((x, y) => isPlatformerFullSolid(this.grid.kind(x, y)), tx, ty);
      return (
        this.solidAutotiles?.frame(
          mask,
          this.highDensitySolidTerrain ? terrainAtlasFrame(tx, ty) : frameIx,
        ) ?? null
      );
    }
    if (kind === 'platform') {
      const mask = platformNeighborMask((x, y) => this.grid.kind(x, y) === 'platform', tx, ty);
      return this.platformAutotiles?.frame(mask, frameIx) ?? null;
    }
    const frames = this.tileCanvases.get(kind);
    if (!frames?.length) return null;
    return frames[frameIx % frames.length] ?? frames[0] ?? null;
  }

  /**
   * Climb a tile coordinate up out of any `solid` tiles. The model authors the
   * terrain (ASCII grid) and the entity/spawn coordinates ({x,y}) as two
   * independent representations that nothing reconciles, so they occasionally
   * collide — a pickup or the player dropped inside solid terrain is unreachable
   * (moveAABB never lets the player enter a solid cell) or immovable. Lifting to
   * the nearest open cell above keeps the game playable regardless of the spec.
   * Platforms are one-way (passable), so they never trap and aren't lifted past.
   */
  private liftOutOfSolid(tx: number, ty: number): number {
    let y = ty;
    while (y > 0 && isPlatformerFullSolid(this.grid.kind(tx, y))) y--;
    return y;
  }

  private playerCellOpen(tx: number, ty: number): boolean {
    const kind = this.grid.kind(tx, ty);
    return !isPlatformerFullSolid(kind) && kind !== 'platform' && kind !== 'hazard';
  }

  /** Lift a marked 16x32 player until both occupied tile rows are clear. */
  private liftPlayerOutOfTerrain(tx: number, footTy: number): number {
    if (this.playerH <= TILE_SIZE) return this.liftOutOfSolid(tx, footTy);
    let y = footTy;
    while (y > 0 && (!this.playerCellOpen(tx, y) || !this.playerCellOpen(tx, y - 1))) y--;
    return y;
  }

  private playerBox(): { x: number; y: number; w: number; h: number } {
    return { x: this.px, y: this.py, w: this.playerW, h: this.playerH };
  }

  private playerCenterX(): number {
    return this.px + this.playerW / 2;
  }

  private playerCenterY(): number {
    return this.py + this.playerH / 2;
  }

  private playerBottom(): number {
    return this.py + this.playerH;
  }

  private makeEnt(e: PlatformerEntity): Ent {
    const small = e.type === 'coin' || e.type === 'heart' || e.type === 'powerup';
    const movingPlatform = e.type === 'movingPlatform';
    const ey = this.liftOutOfSolid(e.x, e.y);
    const inset = small ? 2 : movingPlatform ? 0 : 1;
    return {
      active: true,
      type: e.type,
      x: e.x * TILE_SIZE + inset,
      y: ey * TILE_SIZE + inset,
      vx: 0,
      vy: 0,
      w: movingPlatform ? MOVING_PLATFORM_BODY.w : small ? 12 : 14,
      h: movingPlatform ? MOVING_PLATFORM_BODY.h : small ? 12 : 14,
      homeX: e.x * TILE_SIZE,
      homeY: ey * TILE_SIZE,
      dir: e.props?.dir ?? -1,
      t: 0,
      hp: 1,
      fireT: 0,
      props: e.props ?? {},
      onGround: false,
    };
  }

  private spawnPlayer(tx: number, ty: number): void {
    this.trail.lost();
    // Coordinates identify the lower/feet cell. Lift invalid placements out
    // of terrain, then bottom-align the two-tile body to its supporting cell.
    const sy = this.liftPlayerOutOfTerrain(tx, ty);
    if (this.playerH > TILE_SIZE) {
      this.px = tx * TILE_SIZE + (TILE_SIZE - this.playerW) / 2;
      this.py = (sy + 1) * TILE_SIZE - this.playerH;
    } else {
      // Preserve saved one-tile-body games' initial placement exactly.
      this.px = tx * TILE_SIZE + 3;
      this.py = sy * TILE_SIZE + 1;
    }
    this.pvx = 0;
    this.pvy = 0;
    this.onGround = false;
    this.spinning = false;
    this.generatedGaitT = 0;
    this.horizontalIntent = 0;
    this.noHorizontalInputT = 0;
    this.invulnT = 0;
    this.abilityNotice = null;
    this.charge = 0;
    this.meleeT = 0;
    this.meleeHits.clear();
    this.shotPoseT = 0;
    this.throwCooldown = 0;
    this.towerMotion = null;
    if (this.kit.combat === 'blaster') this.setAbilityActive('projectile', true);
  }

  // ----------------------------------------------------------------- update

  update(dt: number, input: InputSnapshot): void {
    const { awaited } = this;
    // Art that is a fraction of a second away starts no bonus run.
    if (awaited && (awaited.t += dt) > BONUS_RUN_DELAY_S)
      this.startBonusRun(awaited.level, awaited.coming);
    if (this.phase !== 'play') return;
    // Time spent waiting for a level is not held against the time bonus.
    if (!this.bonusRun) this.playT += dt;
    this.animT += dt;
    if (this.abilityNotice) {
      this.abilityNotice.elapsed += dt;
      if (this.abilityNotice.elapsed >= ABILITY_NOTICE_DURATION_S) this.abilityNotice = null;
    }
    const dying = this.bossDeath;
    if (dying) {
      // The fight is won: the hero takes no orders and no harm, and only
      // settles where they are while the boss goes up.
      input = idleInput(input);
      this.invulnT = 0;
    }
    this.updatePlayer(dt, input);
    if (!dying) this.updateEntities(dt);
    if (this.boss && !dying) this.updateBoss(dt);
    this.updateProjectiles(dt);
    if (this.hero) this.hero.step(this.heroState(input), dt);
    if (dying) this.updateBossDeath(dying, dt);
    if (this.bonusRun) this.updateBonusRun(dt, this.bonusRun);
    if (this.phase !== 'play') return;

    const bounds = { w: this.grid.cols * TILE_SIZE, h: this.grid.rows * TILE_SIZE };
    // While the boss dies the view holds on the hero, drawn toward the boss.
    const watch = dying && this.boss ? this.boss : null;
    const followX = watch
      ? (this.playerCenterX() + watch.x + watch.w / 2) / 2
      : this.playerCenterX();
    const followY = watch
      ? (this.playerCenterY() + watch.y + watch.h / 2) / 2
      : this.playerCenterY();
    this.engine.camera.follow(followX, followY, watch ? 0 : this.facing, bounds, dt, {
      w: this.viewW,
      h: this.viewH,
      lookahead: 40 / this.worldScale,
    });
  }

  private heroState(input?: InputSnapshot): PlatformerHeroState {
    return {
      feetX: this.px + this.playerW / 2,
      feetY: this.py + this.playerH + GENERATED_PLAYER_GROUND_OVERLAP,
      standingHeight: this.playerH + GENERATED_PLAYER_GROUND_OVERLAP,
      vx: this.pvx,
      vy: this.pvy,
      onGround: this.onGround,
      moving:
        generatedPlatformerGroundAnimation(
          this.horizontalIntent,
          this.pvx,
          this.noHorizontalInputT,
        ) === 'walk',
      facing:
        this.meleeT > 0
          ? this.meleeFacing
          : this.charge > 0
            ? this.blasterFacing
            : this.shotPoseT > 0
              ? this.shotFacing
              : this.facing,
      meleeT: this.meleeT,
      shotPoseT: this.shotPoseT,
      charge: this.charge,
      pixelsPerWorld: DISPLAY_SCALE * this.worldScale,
      gravity: this.grav,
      groundBelow: this.heroGroundBelow(),
      heldDirection: input ? (input.LEFT.held ? -1 : 0) + (input.RIGHT.held ? 1 : 0) : undefined,
    };
  }

  /** For a hero renderer only (never read by play): how far the feet are
   * above the top of the nearest tile below that would stop a fall, looking
   * a few tiles down; Infinity when there is none that close. */
  private heroGroundBelow(): number {
    const eps = 0.001;
    const bottom = this.playerBottom();
    const tx0 = Math.max(0, Math.floor((this.px + eps) / TILE_SIZE));
    const tx1 = Math.min(
      this.grid.cols - 1,
      Math.floor((this.px + this.playerW - eps) / TILE_SIZE),
    );
    const first = Math.max(0, Math.floor((bottom - eps) / TILE_SIZE) + 1);
    const last = Math.min(this.grid.rows - 1, first + 2);
    for (let ty = first; ty <= last; ty++)
      for (let tx = tx0; tx <= tx1; tx++)
        if (this.solidity(tx, ty) !== 'empty') return ty * TILE_SIZE - bottom;
    return Infinity;
  }

  private solidity(tx: number, ty: number): Solidity {
    const k = this.grid.kind(tx, ty);
    return isPlatformerFullSolid(k) ? 'solid' : k === 'platform' ? 'platform' : 'empty';
  }

  private playerSurfaceMaterial(): PlatformerSurfaceMaterial {
    if (!this.onGround) return 'normal';
    const supportY = Math.floor((this.playerBottom() + 1) / TILE_SIZE);
    const minX = Math.floor((this.px + 1) / TILE_SIZE);
    const maxX = Math.floor((this.px + this.playerW - 1) / TILE_SIZE);
    const supports: TileKind[] = [];
    for (let x = minX; x <= maxX; x++) supports.push(this.grid.kind(x, supportY));
    return platformerSurfaceMaterial(supports);
  }

  private updatePlayer(dt: number, input: InputSnapshot): void {
    const style = this.playStyle;
    const kit = this.kit;
    const combat = kit.combat !== 'stomp';
    this.aimUp = input.UP.held;
    const run = combat ? input.B.held : input.X.held || input.Y.held;
    const target =
      kit.combat === 'melee' && this.meleeT > 0 && this.onGround
        ? 0
        : (input.LEFT.held ? -1 : 0) + (input.RIGHT.held ? 1 : 0);
    const jumpPressed = input.A.pressed || (!combat && input.B.pressed);
    this.shotPoseT = Math.max(0, this.shotPoseT - dt);
    this.meleeT = Math.max(0, this.meleeT - dt);
    this.horizontalIntent = target;
    this.noHorizontalInputT = target === 0 ? this.noHorizontalInputT + dt : 0;
    if (target !== 0 && !(kit.combat === 'melee' && this.meleeT > 0)) this.facing = target;
    if (kit.traversal === 'wallJump') {
      const previous = this.towerMotion ?? { wall: 0, lock: 0, coyote: 0, buffer: 0 };
      const beforeVy = this.pvy;
      this.towerMotion = stepTowerMotion(
        {
          cols: this.grid.cols,
          rows: this.grid.rows,
          tileSize: TILE_SIZE,
          solidityAt: (x, y) => this.solidity(x, y),
        },
        {
          ...previous,
          x: this.px,
          y: this.py,
          w: this.playerW,
          h: this.playerH,
          vx: this.pvx,
          vy: this.pvy,
          grounded: this.onGround,
        },
        {
          direction: target,
          run,
          jump: jumpPressed,
          release: input.A.released || (!combat && input.B.released),
          drop: input.DOWN.held && jumpPressed,
        },
        dt,
        this.ents.filter((entity) => entity.active && entity.type === 'movingPlatform'),
      );
      const moved = this.towerMotion;
      this.px = moved.x;
      this.py = moved.y;
      this.pvx = moved.vx;
      this.pvy = moved.vy;
      this.onGround = moved.grounded;
      this.spinning = false;
      if (moved.vy < beforeVy - 100) this.engine.sfx.play('jump');
    } else {
      const maxSpeed = run ? this.run : this.walk;
      const surface = this.playerSurfaceMaterial();
      this.pvx = stepPlatformerHorizontalVelocity(
        this.pvx,
        target,
        maxSpeed,
        dt,
        this.onGround,
        this.movement,
        surface,
      );

      // jump buffering + coyote time
      this.coyoteT = this.onGround ? FEEL.coyoteMs / 1000 : Math.max(0, this.coyoteT - dt);
      this.jumpBufT = Math.max(0, this.jumpBufT - dt);
      if (jumpPressed) this.jumpBufT = FEEL.jumpBufferMs / 1000;
      if (this.jumpBufT > 0 && (this.onGround || this.coyoteT > 0)) {
        this.pvy = this.jumpV;
        this.spinning = !combat && (input.B.pressed || (input.B.held && !input.A.held));
        this.jumpBufT = 0;
        this.coyoteT = 0;
        this.airJumpUsed = false;
        this.engine.sfx.play('jump');
      } else if (
        this.jumpBufT > 0 &&
        this.power.doubleJump &&
        !this.airJumpUsed &&
        !this.onGround
      ) {
        this.pvy = this.jumpV * 0.92;
        this.airJumpUsed = true;
        this.jumpBufT = 0;
        this.spinning = true;
        this.engine.sfx.play('jump');
        this.engine.particles.burst(this.playerCenterX(), this.playerBottom(), 6, {
          color: this.spec.palette[7],
          gravity: 40,
          speed: 50,
        });
      }
      // variable jump height
      if ((input.A.released || (!combat && input.B.released)) && this.pvy < this.jumpReleaseV) {
        this.pvy = this.jumpReleaseV;
      }

      this.pvy = Math.min(this.maxFall, this.pvy + this.grav * dt);

      const drop = input.DOWN.held && jumpPressed;
      const grid = {
        cols: this.grid.cols,
        rows: this.grid.rows,
        tileSize: TILE_SIZE,
        solidityAt: (x: number, y: number) => this.solidity(x, y),
      };
      const box = this.playerBox();
      const moved = moveAABB(grid, box, this.pvx * dt, this.pvy * dt, { dropThrough: drop });
      this.px = moved.x;
      this.py = moved.y;
      if (moved.hitX) this.pvx = 0;
      if (moved.hitY && this.pvy > 0) this.pvy = 0;
      if (moved.hitY && this.pvy < 0) this.pvy = 0;
      if (!this.onGround && moved.onGround) this.spinning = false;
      this.onGround = moved.onGround;
    }
    if (this.onGround) this.airJumpUsed = false;
    if (this.onGround && target !== 0 && Math.abs(this.pvx) > 8) {
      const before = this.generatedGaitT;
      this.generatedGaitT += dt * generatedPlatformerGaitRate(this.pvx);
      // A small puff kicks back from the trailing foot as each foot lands.
      if (generatedPlatformerFootLanded(before, this.generatedGaitT)) {
        this.engine.particles.burst(
          this.playerCenterX() - this.facing * 4,
          this.playerBottom() - 1,
          2,
          {
            color: this.spec.palette[7],
            speed: 22,
            gravity: 30,
            life: 0.35,
            angle: this.facing > 0 ? Math.PI + 0.35 : -0.35,
            spread: Math.PI / 4,
          },
        );
      }
    } else {
      this.generatedGaitT = 0;
    }

    // tile interactions
    for (const c of cellsUnder(this.playerBox(), TILE_SIZE)) {
      const k = this.grid.kind(c.tx, c.ty);
      if (k === 'hazard') {
        if (this.bonusRun) return this.putBack();
        this.hurtPlayer();
      } else if (k === 'checkpoint' && !this.bonusRun) {
        if (!this.checkpoint || this.checkpoint.x !== c.tx || this.checkpoint.y !== c.ty) {
          this.checkpoint = { x: c.tx, y: c.ty };
          this.engine.sfx.play('powerup');
          this.engine.particles.burst(c.tx * TILE_SIZE + 8, c.ty * TILE_SIZE + 4, 10, {
            color: this.spec.palette[13],
            gravity: -30,
            speed: 40,
          });
        }
      }
    }

    // exit (levels only; a room has none)
    if (this.levelIndex < 3 && !this.room) {
      if (aabbOverlap(this.playerBox(), platformerDoorRect(this.level.exit))) {
        if (this.bonusRun) this.startLap(this.bonusRun);
        else this.levelClear();
        return;
      }
    }

    // fell out of the world
    if (this.playerBottom() > this.grid.rows * TILE_SIZE + 48) {
      if (this.bonusRun) return this.putBack();
      this.killPlayer();
    }
    if (this.engine.lateArt && this.levelIndex < 3) this.followTrail();

    this.throwCooldown = Math.max(0, this.throwCooldown - dt);
    if (kit.combat === 'blaster') {
      const canCharge = platformerChargeShot(this.spec) !== 'none';
      if (canCharge && input.X.held)
        this.charge = Math.min(1, this.charge + dt / PLATFORMER_CHARGED_SHOT.chargeSeconds);
      if (canCharge && input.X.released) {
        if (this.charge > 0 && this.throwCooldown === 0)
          this.shootBlaster(input.UP.held, this.charge >= 1, dt, input);
        this.charge = 0;
      }
      if (
        (input.Y.held || (!canCharge && input.X.held)) &&
        !(canCharge && input.X.held) &&
        this.throwCooldown === 0
      )
        this.shootBlaster(input.UP.held, false, dt, input);
    } else if (kit.combat === 'melee') {
      if (input.Y.pressed && this.meleeT === 0) {
        this.meleeT = 0.48;
        this.meleeActiveStarted = false;
        this.meleeHits.clear();
        this.meleeFacing = this.facing;
      }
      if (this.meleeActive) {
        if (!this.meleeActiveStarted) this.engine.sfx.play('shoot');
        this.meleeActiveStarted = true;
        this.strike();
      }
    } else if (
      this.power.projectile &&
      (input.X.pressed || input.Y.pressed) &&
      this.throwCooldown <= 0
    ) {
      const from = this.heroShotOrigin(
        dt,
        this.facing,
        { x: this.playerCenterX(), y: this.playerCenterY() },
        input,
      );
      if (this.fireProj(from.x, from.y, this.facing * 230, -30, true, true)) {
        this.throwCooldown = 0.35;
        this.shotPoseT = SHOT_POSE_S;
        this.shotUp = false;
        this.shotFacing = this.facing;
        this.engine.sfx.play('shoot');
      }
    }
    // The header shows a move only while it has something live to report: a
    // charge, a strike's timing, a climb's height. A fixed name for the kit
    // ("ACROBAT JUMP / BOUNCE") says nothing, and its place goes to the stage.
    const liveMechanic =
      style === 'towerClimber' ||
      kit.combat === 'melee' ||
      (kit.combat === 'blaster' && platformerChargeShot(this.spec) !== 'none');
    this.hud.mechanic =
      this.spec.playStyle && liveMechanic
        ? {
            label:
              kit.combat === 'blaster'
                ? platformerChargeShot(this.spec) === 'none'
                  ? 'BLASTER'
                  : kit.traversal === 'wallJump'
                    ? 'WALL / CHARGE'
                    : 'CHARGE'
                : style === 'towerClimber'
                  ? this.boss
                    ? 'WALL JUMP'
                    : 'ASCENT'
                  : kit.combat === 'melee'
                    ? 'MELEE'
                    : 'ACROBAT',
            value:
              style === 'towerClimber'
                ? this.boss
                  ? 'CLIMB TO DODGE'
                  : `${Math.max(0, Math.round(((this.level.playerSpawn.y + 1) * TILE_SIZE - this.py - this.playerH) / TILE_SIZE))}m`
                : kit.combat === 'melee'
                  ? this.meleeT > 0.36
                    ? 'WINDUP'
                    : this.meleeT > 0.2
                      ? 'STRIKE'
                      : this.meleeT > 0
                        ? 'RECOVERY'
                        : 'READY'
                  : kit.combat === 'blaster'
                    ? platformerChargeShot(this.spec) === 'none'
                      ? 'FIRE'
                      : this.charge >= 1
                        ? 'READY'
                        : `${Math.round(this.charge * 100)}%`
                    : 'JUMP / BOUNCE',
            progress:
              kit.combat === 'blaster'
                ? platformerChargeShot(this.spec) === 'none'
                  ? undefined
                  : this.charge
                : kit.combat === 'melee'
                  ? 1 - this.meleeT / 0.48
                  : undefined,
          }
        : undefined;

    this.invulnT = Math.max(0, this.invulnT - dt);
  }

  private followTrail(): void {
    const x = Math.floor(this.playerCenterX() / TILE_SIZE);
    const y = Math.floor((this.playerBottom() - 1) / TILE_SIZE);
    const ground = this.onGround && this.solidity(x, y + 1) !== 'empty';
    this.trail.step(
      this.playerCenterX(),
      this.playerCenterY(),
      this.onGround,
      ground ? { x, y } : null,
    );
  }

  /** Out of a pit or off the spikes in a bonus run, at no cost. */
  private putBack(): void {
    const { x, y } = this.trail.safe ?? this.level.playerSpawn;
    this.engine.sfx.play('hurt');
    this.spawnPlayer(x, y);
  }

  private levelClear(): void {
    this.hud.score += this.spec.scoring.events.levelClear;
    this.engine.sfx.play('win');
    this.phase = 'cards';
    this.engine.music.stopSong();
    this.enterLevel(this.levelIndex + 1);
  }

  private attackLineClear(x: number, y: number): boolean {
    const fromX = this.playerCenterX();
    const fromY = this.playerCenterY();
    const steps = Math.max(1, Math.ceil(Math.hypot(x - fromX, y - fromY) / 4));
    for (let i = 1; i <= steps; i++) {
      if (
        this.solidity(
          Math.floor((fromX + ((x - fromX) * i) / steps) / TILE_SIZE),
          Math.floor((fromY + ((y - fromY) * i) / steps) / TILE_SIZE),
        ) === 'solid'
      )
        return false;
    }
    return true;
  }

  private playerPoseImage(pose: PlatformerPose | RunInbetweenPose): CanvasImageSource {
    return pose === 'runMid1' || pose === 'runMid2'
      ? this.runInbetweens[pose]!
      : this.generatedPlayerPoses[pose]!;
  }

  private playerPoseDrawRect(
    pose: PlatformerPose | RunInbetweenPose,
    flip: boolean,
    compression: 0 | 1 = 0,
  ) {
    const image = this.playerPoseImage(pose);
    const size = generatedImageDrawSize(image);
    const rect = generatedPlatformerPlayerDrawRect(
      this.px,
      this.py,
      this.playerW,
      this.playerH,
      size.w,
      size.h,
      compression,
    );
    const drawW = rect.w;
    let heroWorldX = rect.x;
    if (this.kit.traversal === 'wallJump' && !this.onGround) {
      let leftWall = -Infinity,
        rightWall = Infinity;
      for (
        let ty = Math.floor((this.py + 2) / TILE_SIZE);
        ty <= Math.floor((this.py + this.playerH - 2) / TILE_SIZE);
        ty++
      ) {
        for (
          let tx = Math.floor((this.px - drawW) / TILE_SIZE);
          tx <= Math.floor((this.px + this.playerW + drawW) / TILE_SIZE);
          tx++
        ) {
          const kind = this.solidity(tx, ty);
          const height =
            kind === 'solid'
              ? TILE_SIZE
              : kind === 'platform'
                ? TOWER_MOTION.platformSideHeight
                : 0;
          if (!height || ty * TILE_SIZE + height <= this.py + 2) continue;
          if ((tx + 1) * TILE_SIZE <= this.px + 0.01)
            leftWall = Math.max(leftWall, (tx + 1) * TILE_SIZE);
          if (tx * TILE_SIZE >= this.px + this.playerW - 0.01)
            rightWall = Math.min(rightWall, tx * TILE_SIZE);
        }
      }
      for (const platform of this.ents) {
        if (
          !platform.active ||
          platform.type !== 'movingPlatform' ||
          platform.y + platform.h <= this.py + 2 ||
          platform.y >= this.py + this.playerH - 2
        )
          continue;
        if (platform.x + platform.w <= this.px + 0.01)
          leftWall = Math.max(leftWall, platform.x + platform.w);
        if (platform.x >= this.px + this.playerW - 0.01)
          rightWall = Math.min(rightWall, platform.x);
      }
      heroWorldX = platformerWallDrawX(
        heroWorldX,
        drawW,
        (pose === 'runMid1' || pose === 'runMid2' ? undefined : this.poseBounds[pose]) ?? {
          left: 0,
          right: 1,
        },
        flip,
        leftWall,
        rightWall,
      );
    }
    return { ...rect, x: heroWorldX };
  }

  private blasterMuzzle(up: boolean): { x: number; y: number } {
    const wall = !this.onGround ? (this.towerMotion?.wall ?? 0) : 0;
    const pose: PlatformerPose = wall
      ? up
        ? 'wallShootUp'
        : 'wallShoot'
      : !this.onGround
        ? up
          ? 'jumpShootUp'
          : 'jumpShoot'
        : up
          ? 'shootUp'
          : 'shoot';
    const facing = this.blasterFacing;
    if (!this.generatedPlayerPoses[pose])
      return {
        x: this.playerCenterX() + (up ? 0 : facing * 12),
        y: this.playerCenterY() - (up ? 12 : 0),
      };
    const flip = wall ? wall < 0 : facing < 0;
    const rect = this.playerPoseDrawRect(pose, flip);
    const bounds = this.poseBounds[pose] ?? { left: 0, right: 1 };
    const left = rect.x + rect.w * (flip ? 1 - bounds.right : bounds.left);
    const right = rect.x + rect.w * (flip ? 1 - bounds.left : bounds.right);
    return up
      ? { x: this.playerCenterX() - wall * 6, y: rect.y + 6 }
      : // Waist-height fire intersects a one-tile ground enemy even when its
        // generated silhouette is short. Keep the ray level with the held weapon.
        { x: facing < 0 ? left - 1 : right + 1, y: this.playerCenterY() };
  }

  /** Where a shot fired this step starts: the hero renderer's muzzle point
   * (the fist of the frame drawn this step) when it has one and the line to
   * it is clear of walls, else `fallback`, the point used without one. */
  private heroShotOrigin(
    dt: number,
    shotFacing: number,
    fallback: { x: number; y: number },
    input: InputSnapshot,
  ): { x: number; y: number } {
    if (!this.hero?.muzzle) return fallback;
    // With the held direction, as the step after this one tells the hero.
    const state = this.heroState(input);
    const point = this.hero.muzzle(
      {
        ...state,
        // As heroState() will report it once the shot has fired.
        shotPoseT: SHOT_POSE_S,
        facing: this.meleeT > 0 || this.charge > 0 ? state.facing : shotFacing,
      },
      dt,
    );
    return point && this.attackLineClear(point.x, point.y) ? point : fallback;
  }

  private shootBlaster(up: boolean, charged: boolean, dt: number, input: InputSnapshot): void {
    const facing = this.blasterFacing;
    const muzzle = this.blasterMuzzle(up);
    if (!this.attackLineClear(muzzle.x, muzzle.y)) return;
    const { x, y } = this.heroShotOrigin(dt, facing, muzzle, input);
    if (
      this.fireProj(
        x,
        y,
        up ? 0 : facing * 280,
        up ? -280 : 0,
        true,
        false,
        charged ? PLATFORMER_CHARGED_SHOT.damage : 1,
      )
    ) {
      this.throwCooldown = charged ? 0.35 : 0.18;
      this.shotPoseT = SHOT_POSE_S;
      this.shotUp = up;
      this.shotFacing = facing;
      this.engine.sfx.play('shoot');
      this.engine.particles.burst(x, y, charged ? 10 : 3, {
        color: this.spec.palette[13],
        speed: charged ? 75 : 30,
        life: 0.16,
        gravity: 0,
      });
    }
  }

  private strike(): void {
    for (const enemy of this.ents) {
      if (!enemy.active || !['walker', 'flyer', 'shooter', 'chaser'].includes(enemy.type)) continue;
      this.tryMeleeHit(enemy);
    }
    if (this.boss) this.tryMeleeHit(this.boss);
  }

  /** Check throughout the active window, including targets that move into it.
   * A descending strike covers the feet; ordinary jumps never gain this hitbox. */
  private tryMeleeHit(enemy: Ent): boolean {
    if (!this.meleeActive || !enemy.active) return false;
    const landing =
      !this.onGround &&
      this.pvy > 0 &&
      this.playerBottom() <= enemy.y + 10 &&
      aabbOverlap(
        { x: this.px - 4, y: this.playerBottom() - 5, w: this.playerW + 8, h: 11 },
        enemy,
      );
    const previouslyHit = this.meleeHits.has(enemy);
    if (
      !previouslyHit &&
      ((!landing && !aabbOverlap(platformerStrikeBox(this.playerBox(), this.meleeFacing), enemy)) ||
        !this.attackLineClear(enemy.x + enemy.w / 2, enemy.y + enemy.h / 2))
    )
      return false;

    if (landing) {
      this.py = Math.min(this.py, enemy.y - this.playerH - 0.01);
      this.pvy = STOMP_BOUNCE;
      this.onGround = false;
      this.airJumpUsed = false;
    }
    // The same swing cannot damage a boss again, or trade contact damage after
    // landing its hit. Boss invulnerability still blocks additional HP damage.
    if (previouslyHit) return true;
    this.meleeHits.add(enemy);
    const b = this.boss;
    if (enemy === b) {
      if (b.invulnT <= 0) {
        b.hp -= 2;
        b.invulnT = 0.3;
        this.hud.score += this.spec.scoring.events.bossHit;
        this.engine.sfx.play('hit');
        this.engine.hitStop(65);
        this.engine.shake(100, 2);
      }
    } else {
      enemy.active = false;
      this.hud.score += this.spec.scoring.events.enemyKill;
      this.burstEnemyDefeat(enemy);
      this.engine.sfx.play('hit');
      this.engine.hitStop(45);
    }
    return true;
  }

  /** Palette-bound energy core and inward sparks; no extra generated asset required. */
  private drawChargeOrb(x: number, y: number, amount: number, time: number, flying: boolean): void {
    (this.paintedLook ? drawSoftCharge : drawPixelCharge)(
      this.engine.renderer.ctx,
      x,
      y,
      amount,
      time,
      flying,
      platformerChargeShot(this.spec) === 'arcane',
      this.spec.palette,
    );
  }

  private drawSignatureEffects(): void {
    const { renderer: r, camera: cam } = this.engine;
    const x = this.playerCenterX() - cam.x;
    const y = this.playerCenterY() - cam.y;
    const ctx = r.ctx;
    ctx.save();
    ctx.fillStyle = this.spec.palette[14]!;
    if (this.kit.combat === 'blaster' && this.charge > 0) {
      const muzzle = this.blasterMuzzle(this.aimUp);
      this.drawChargeOrb(muzzle.x - cam.x, muzzle.y - cam.y, this.charge, this.animT, false);
    }
    if (this.kit.combat === 'melee' && this.meleeT > 0.2) {
      (this.paintedLook ? drawSoftStrike : drawPixelStrike)(
        ctx,
        x,
        y,
        this.playerBottom() - cam.y,
        this.meleeFacing,
        this.meleeT,
        !this.onGround && this.pvy > 0,
        this.spec.palette,
      );
    }
    if (this.kit.traversal === 'wallJump' && this.towerMotion?.wall && !this.onGround) {
      const wallX = x + this.towerMotion.wall * (this.playerW / 2 + 1);
      for (let i = 0; i < 3; i++) {
        const dustY = y + ((this.animT * 35 + i * 7) % 20) - 6;
        if (this.paintedLook) {
          ctx.globalAlpha = 0.8;
          ctx.beginPath();
          ctx.ellipse(wallX + 1, dustY + 1.5, 1, 1.5, 0, 0, Math.PI * 2);
          ctx.fill();
        } else ctx.fillRect(wallX, dustY, 2, 3);
      }
    }
    ctx.restore();
  }

  private hurtPlayer(): void {
    if (this.invulnT > 0 || this.bossDeath) return;
    if (this.power.shield) {
      this.setAbilityActive('shield', false);
      this.invulnT = 1;
      this.engine.sfx.play('hit');
      this.engine.particles.burst(this.playerCenterX(), this.playerCenterY(), 10, {
        color: this.spec.palette[4],
        gravity: 0,
        speed: 70,
      });
      return;
    }
    this.charge = 0;
    this.meleeT = 0;
    this.hud.health--;
    this.invulnT = FEEL.invulnMs / 1000;
    this.pvy = -170;
    this.pvx = -this.facing * 120;
    this.engine.sfx.play('hurt');
    this.engine.shake(FEEL.screenShakeMs, 3);
    this.engine.hitStop(FEEL.hitStopMs);
    if (this.hud.health <= 0) this.killPlayer();
  }

  private setAbilityActive(kind: PlatformerAbilityKind, active: boolean): void {
    this.power[kind] = active;
    const ability = this.hud.abilities?.find((entry) => entry.kind === kind);
    if (ability) ability.active = active;
  }

  private showAbilityNotice(kind: PlatformerAbilityKind): void {
    const name =
      this.hud.abilities?.find((ability) => ability.kind === kind)?.name ??
      kind.replace(/([a-z])([A-Z])/g, '$1 $2');
    this.abilityNotice = {
      text: `ABILITY: ${name}`.toUpperCase(),
      x: this.playerCenterX(),
      y: this.py,
      elapsed: 0,
    };
  }

  private killPlayer(): void {
    if (this.bossDeath) return;
    this.hud.lives--;
    this.engine.sfx.play('die');
    this.engine.particles.burst(this.playerCenterX(), this.playerCenterY(), 18, {
      color: this.spec.palette[5],
      speed: 120,
    });
    if (this.hud.lives < 0) {
      this.phase = 'cards';
      this.engine.music.stopSong();
      this.engine.cards.show(
        this.spec.story.defeat.map((line) => ({
          lines: [line],
          portrait: this.engine.portraitDefeat,
          artRole: 'defeat' as const,
        })),
        () => {
          this.result = { outcome: 'lost', score: this.hud.score, timeBonusSeconds: 0 };
        },
      );
      return;
    }
    this.hud.health = this.hud.maxHealth;
    if (this.levelIndex >= 3) {
      // boss retry: reset positions, boss keeps current phase HP
      const b = this.boss;
      this.spawnPlayer(3, this.grid.rows - 3);
      if (b) {
        b.attack = { name: 'idle', t: 0, telegraph: 0 };
        b.x = (this.grid.cols - 6) * TILE_SIZE;
      }
      for (const p of this.projs) p.active = false;
    } else if (this.checkpoint) {
      this.spawnPlayer(this.checkpoint.x, this.checkpoint.y);
    } else {
      this.spawnPlayer(this.level.playerSpawn.x, this.level.playerSpawn.y);
    }
    this.invulnT = 1.5;
  }

  // ---------------------------------------------------------------- enemies

  private shooterInterval(e: Ent): number {
    const interval = (e.props.fireIntervalMs ?? 2200) / 1000 / this.diff.fire;
    return this.spec.encounterVersion === 1 ? Math.max(1.8, interval) : interval;
  }

  private shooterDrawRect(e: Ent) {
    const sprite = this.sprites['shooter']!;
    return this.generatedEnemies?.shooter
      ? generatedPlatformerEnemyDrawRect('shooter', e.x, e.y, e.w, e.h)
      : { x: e.x - (sprite.w - e.w) / 2, y: e.y - (sprite.h - e.h), w: sprite.w, h: sprite.h };
  }

  private updateEntities(dt: number): void {
    const camX = this.engine.camera.x;
    const camY = this.engine.camera.y;
    for (const e of this.ents) {
      if (!e.active) continue;
      // New encounters never bank an unseen turret shot. Re-entering the
      // viewport gives the full interval again, even after camera backtracking.
      if (this.spec.encounterVersion === 1 && e.type === 'shooter') {
        // Use the visible sprite, not its smaller collision box: a clipped
        // head/muzzle must not charge a shot while only the feet are visible.
        const rect = this.shooterDrawRect(e);
        if (
          rect.x < camX ||
          rect.x + rect.w > camX + this.viewW ||
          rect.y < camY ||
          rect.y + rect.h > camY + this.viewH
        ) {
          e.fireT = 0;
          continue;
        }
      }
      // Activate only near the camera (budget); keep updating once seen.
      if (e.x > camX + this.viewW + 64 || e.x < camX - 96) continue;
      if (
        platformerTowerLevel(this.spec, this.level) &&
        (e.y > camY + this.viewH + 64 || e.y + e.h < camY - 64)
      )
        continue;
      e.t += dt;
      switch (e.type) {
        case 'walker':
        case 'chaser': {
          // A chaser above a climb must leave the landing clear until the
          // player approaches its elevation. Keep gravity active while waiting.
          const waitingForApproach =
            this.spec.encounterVersion === 1 &&
            e.type === 'chaser' &&
            Math.abs(this.playerCenterY() - (e.y + e.h / 2)) > TILE_SIZE * 2;
          const speed = waitingForApproach
            ? 0
            : (e.props.speed ?? 1) * (e.type === 'chaser' ? 60 : 34);
          let dir = e.dir;
          if (
            e.type === 'chaser' &&
            Math.abs(this.playerCenterX() - (e.x + e.w / 2)) < TILE_SIZE * 8
          ) {
            dir = Math.sign(this.playerCenterX() - (e.x + e.w / 2)) || dir;
          }
          const range = (e.props.range ?? 6) * TILE_SIZE;
          if (e.type === 'walker' && Math.abs(e.x - e.homeX) > range)
            dir = Math.sign(e.homeX - e.x);
          // turn at walls/edges
          const aheadX = dir > 0 ? e.x + e.w + 1 : e.x - 1;
          const footY = Math.floor((e.y + e.h + 2) / TILE_SIZE);
          const wall =
            this.solidity(
              Math.floor(aheadX / TILE_SIZE),
              Math.floor((e.y + e.h / 2) / TILE_SIZE),
            ) === 'solid';
          const cliff =
            this.solidity(Math.floor(aheadX / TILE_SIZE), footY) === 'empty' &&
            this.solidity(Math.floor(aheadX / TILE_SIZE), footY) !== 'platform';
          if (wall || (e.type === 'walker' && cliff)) dir = -dir;
          e.dir = dir;
          e.vy = Math.min(MAX_FALL, e.vy + GRAV * dt);
          const grid = {
            cols: this.grid.cols,
            rows: this.grid.rows,
            tileSize: TILE_SIZE,
            solidityAt: (x: number, y: number) => this.solidity(x, y),
          };
          const moved = moveAABB(grid, e, dir * speed * dt, e.vy * dt);
          e.x = moved.x;
          e.y = moved.y;
          if (moved.hitY) e.vy = 0;
          e.onGround = moved.onGround;
          break;
        }
        case 'flyer': {
          const amp = (e.props.amplitude ?? 1.5) * TILE_SIZE;
          const period = (e.props.periodMs ?? 2400) / 1000;
          e.x = e.homeX + Math.cos((e.t / period) * Math.PI * 2) * amp * 1.4;
          e.y = e.homeY + Math.sin((e.t / period) * Math.PI * 2) * amp;
          e.dir = Math.cos((e.t / period) * Math.PI * 2 + Math.PI / 2) > 0 ? 1 : -1;
          break;
        }
        case 'shooter': {
          e.fireT += dt;
          const enemyCenterX = e.x + e.w / 2;
          e.dir = platformerShooterFacingDirection(this.playerCenterX(), enemyCenterX, e.dir);
          const interval = this.shooterInterval(e);
          if (
            e.fireT >= interval &&
            Math.abs(this.playerCenterX() - enemyCenterX) < this.viewW * 0.6
          ) {
            e.fireT = 0;
            const muzzle = platformerShooterMuzzlePoint(this.shooterDrawRect(e), e.dir);
            if (e.props.aim === 'arc') {
              this.fireProj(muzzle.x, muzzle.y, e.dir * 80, -190, false, true);
            } else {
              const dx = this.playerCenterX() - muzzle.x;
              const dy = this.playerCenterY() - muzzle.y;
              const len = Math.max(1, Math.hypot(dx, dy));
              this.fireProj(muzzle.x, muzzle.y, (dx / len) * 120, (dy / len) * 120, false, false);
            }
            this.engine.sfx.play('shoot');
          }
          break;
        }
        case 'movingPlatform': {
          const period = (e.props.periodMs ?? 3000) / 1000;
          const ph = (Math.sin((e.t / period) * Math.PI * 2) + 1) / 2;
          const nx = e.homeX + (e.props.dx ?? 3) * TILE_SIZE * ph;
          const ny = e.homeY + (e.props.dy ?? 0) * TILE_SIZE * ph;
          const dxm = nx - e.x;
          const dym = ny - e.y;
          // carry the player when standing on it
          const onTop =
            this.playerBottom() >= e.y - 2 &&
            this.playerBottom() <= e.y + 6 &&
            this.px + this.playerW > e.x &&
            this.px < e.x + e.w &&
            this.pvy >= 0;
          if (onTop) {
            this.px += dxm;
            this.py = e.y + dym - this.playerH - 0.01;
            this.pvy = 0;
            this.onGround = true;
          }
          e.x = nx;
          e.y = ny;
          break;
        }
        case 'spring':
        case 'coin':
        case 'heart':
        case 'powerup':
          break;
      }

      // player interaction
      if (['walker', 'flyer', 'shooter', 'chaser'].includes(e.type) && this.tryMeleeHit(e))
        continue;
      if (!aabbOverlap(this.playerBox(), e)) continue;
      switch (e.type) {
        case 'coin':
          e.active = false;
          if (this.bonusRun) this.bonusRun.count++;
          else {
            this.hud.collectibles = (this.hud.collectibles ?? 0) + 1;
            this.hud.score += this.spec.scoring.events.pickup;
          }
          this.engine.sfx.play('pickup');
          this.engine.particles.burst(e.x + 6, e.y + 6, 5, {
            color: this.spec.palette[13],
            gravity: 60,
            speed: 45,
          });
          break;
        case 'heart':
          e.active = false;
          this.hud.health = Math.min(this.hud.maxHealth, this.hud.health + 1);
          this.hud.score += this.spec.scoring.events.pickup;
          this.engine.sfx.play('pickup');
          this.engine.particles.burst(e.x + 6, e.y + 6, 9, {
            color: this.spec.palette[11],
            gravity: -15,
            speed: 50,
            life: 0.55,
          });
          break;
        case 'powerup': {
          e.active = false;
          const kind = e.props.kind ?? 'doubleJump';
          this.setAbilityActive(kind, true);
          if (kind === 'projectile' && this.kit.combat === 'blaster')
            this.hud.health = Math.min(this.hud.maxHealth, this.hud.health + 1);
          this.showAbilityNotice(kind);
          this.hud.score += this.spec.scoring.events.pickup;
          this.engine.sfx.play('powerup');
          this.engine.particles.burst(e.x + 6, e.y + 6, 14, {
            color: this.spec.palette[7],
            gravity: -20,
            speed: 60,
          });
          break;
        }
        case 'spring':
          if (this.pvy > -40) {
            this.pvy = SPRING_V;
            this.spinning = true;
            e.t = 0.01; // triggers extended anim frame
            this.engine.sfx.play('jump');
            this.engine.particles.burst(e.x + e.w / 2, e.y + 2, 8, {
              color: this.spec.palette[13],
              gravity: 40,
              speed: 55,
              life: 0.4,
              angle: -Math.PI / 2,
              spread: Math.PI / 2,
            });
          }
          break;
        case 'movingPlatform':
          break;
        default: {
          // enemy contact: stomp vs hurt
          const falling = this.pvy > 40;
          const above = this.playerBottom() - e.y < 8;
          if (this.canStomp && falling && above) {
            e.active = false;
            this.pvy = this.spinning ? SPIN_BOUNCE : STOMP_BOUNCE;
            this.hud.score += this.spec.scoring.events.enemyKill;
            this.engine.sfx.play('hit');
            this.engine.hitStop(40);
            this.burstEnemyDefeat(e);
          } else {
            this.hurtPlayer();
          }
        }
      }
    }
  }

  private burstEnemyDefeat(e: Ent): void {
    const x = e.x + e.w / 2;
    const y = e.y + e.h / 2;
    this.engine.particles.burst(x, y, 12, {
      color: this.spec.palette[8],
      speed: 95,
      life: 0.55,
      gravity: 80,
    });
    this.engine.particles.burst(x, y, 5, {
      color: this.spec.palette[13],
      speed: 55,
      life: 0.35,
      size: 3,
      gravity: 20,
    });
  }

  // ------------------------------------------------------------------- boss

  private updateBoss(dt: number): void {
    const b = this.boss!;
    if (!b.active) return;
    b.t += dt;
    b.invulnT = Math.max(0, b.invulnT - dt);
    const phaseCount = this.spec.boss.phases.length;
    const phaseIx = Math.min(phaseCount - 1, Math.floor((1 - b.hp / b.maxHp) * phaseCount));
    if (phaseIx !== b.phaseIx) {
      b.phaseIx = phaseIx;
      this.engine.shake(300, 4);
      this.engine.particles.burst(b.x + b.w / 2, b.y + b.h / 2, 20, {
        color: this.spec.palette[11],
        speed: 130,
      });
    }
    const phase = this.spec.boss.phases[b.phaseIx]!;
    const pacing =
      this.spec.encounterVersion === 1
        ? platformerBossPacing(platformerMechanics(this.spec).combat)
        : null;
    const tempo = pacing ? Math.min(phase.tempo, pacing.maxTempo) : phase.tempo;
    const grid = {
      cols: this.grid.cols,
      rows: this.grid.rows,
      tileSize: TILE_SIZE,
      solidityAt: (x: number, y: number) => this.solidity(x, y),
    };

    const atk = b.attack;
    atk.t += dt;
    switch (atk.name) {
      case 'idle': {
        // face the player; pick next attack after a beat
        b.dir = Math.sign(this.playerCenterX() - (b.x + b.w / 2)) || -1;
        const interval = Math.max(1.6 / tempo, pacing?.recovery ?? 0);
        if (atk.t >= interval) {
          const list = phase.attacks;
          const next = list[Math.floor(this.engine.rng.next() * list.length)]!;
          b.attack = {
            name: next,
            t: 0,
            telegraph: Math.max(0.45 / tempo, pacing?.telegraph ?? 0),
          };
        }
        break;
      }
      case 'stomp': {
        if (atk.t < atk.telegraph) break; // crouch telegraph
        if (b.onGround && atk.t < atk.telegraph + 0.05) {
          b.vy = -360;
          b.vx = Math.sign(this.playerCenterX() - (b.x + b.w / 2)) * 90 * tempo;
          b.onGround = false;
        }
        b.vy = Math.min(MAX_FALL, b.vy + GRAV * dt);
        const moved = moveAABB(grid, b, b.vx * dt, b.vy * dt);
        b.x = moved.x;
        b.y = moved.y;
        if (moved.onGround && b.vy > 0) {
          b.vy = 0;
          b.onGround = true;
          this.engine.shake(250, 4);
          this.engine.sfx.play('hit');
          this.engine.particles.burst(b.x + b.w / 2, b.y + b.h, 18, {
            color: this.spec.palette[8],
            speed: 120,
            life: 0.55,
            gravity: 120,
            angle: -Math.PI / 2,
            spread: Math.PI * 0.85,
          });
          // ground shockwaves both directions
          this.fireProj(b.x + b.w / 2 - 8, b.y + b.h - 8, -110 * tempo, 0, false, false);
          this.fireProj(b.x + b.w / 2 + 8, b.y + b.h - 8, 110 * tempo, 0, false, false);
          b.attack = { name: 'idle', t: 0, telegraph: 0 };
        }
        break;
      }
      case 'charge': {
        if (atk.t < atk.telegraph) break; // flash telegraph
        const speed = 240 * tempo;
        const moved = moveAABB(grid, b, b.dir * speed * dt, 0);
        b.x = moved.x;
        if (moved.hitX || atk.t > atk.telegraph + 2.2) {
          if (moved.hitX) this.engine.shake(200, 3);
          b.attack = { name: 'idle', t: 0, telegraph: 0 };
        }
        break;
      }
      case 'spread': {
        if (atk.t < atk.telegraph) break;
        const n = Math.min(3 + b.phaseIx, pacing?.spreadCount ?? Infinity);
        for (let i = 0; i < n; i++) {
          const a =
            Math.atan2(
              this.playerCenterY() - (b.y + b.h / 2),
              this.playerCenterX() - (b.x + b.w / 2),
            ) +
            ((i - (n - 1) / 2) * Math.PI) / 10;
          this.fireProj(
            b.x + b.w / 2,
            b.y + b.h / 2,
            Math.cos(a) * 130 * tempo,
            Math.sin(a) * 130 * tempo,
            false,
            false,
          );
        }
        this.engine.sfx.play('shoot');
        b.attack = { name: 'idle', t: 0, telegraph: 0 };
        break;
      }
      case 'summon': {
        if (atk.t < atk.telegraph) break;
        const minions = this.ents.filter((e) => e.active && e.type === 'walker').length;
        if (minions < 3) {
          const m = this.makeEnt({
            type: 'walker',
            x: Math.round(b.x / TILE_SIZE) - 2,
            y: Math.round(b.y / TILE_SIZE),
            props: { speed: 1.4 },
          });
          this.ents.push(m);
          this.engine.particles.burst(m.x + 7, m.y + 7, 8, {
            color: this.spec.palette[10],
            speed: 70,
          });
        }
        b.attack = { name: 'idle', t: 0, telegraph: 0 };
        break;
      }
    }

    // gravity when idle-ish
    if (atk.name !== 'stomp') {
      b.vy = Math.min(MAX_FALL, b.vy + GRAV * dt);
      const moved = moveAABB(grid, b, 0, b.vy * dt);
      b.y = moved.y;
      if (moved.onGround) {
        b.vy = 0;
        b.onGround = true;
      }
    }

    // boss vs player
    const pbox = this.playerBox();
    const meleeConnected = this.tryMeleeHit(b);
    if (aabbOverlap(pbox, b) && !meleeConnected) {
      const falling = this.pvy > 40;
      const above = this.playerBottom() - b.y < 10;
      if (this.canStomp && falling && above && b.invulnT <= 0) {
        b.hp--;
        b.invulnT = 0.5;
        this.pvy = this.spinning ? SPIN_BOUNCE : STOMP_BOUNCE;
        this.hud.score += this.spec.scoring.events.bossHit;
        this.engine.sfx.play('hit');
        this.engine.hitStop(70);
        this.engine.shake(150, 2);
        this.engine.particles.burst(b.x + b.w / 2, b.y + 4, 12, {
          color: this.spec.palette[9],
          speed: 100,
        });
      } else if (!this.canStomp || !falling || !above) {
        this.hurtPlayer();
      }
    }
    this.hud.boss = { hp: Math.max(0, b.hp), maxHp: b.maxHp, name: this.spec.boss.name };

    if (b.hp <= 0) this.startBossDeath(b);
  }

  /** The final blow: the boss stops, and its death plays out before the
   * victory cards. */
  private startBossDeath(b: Ent): void {
    b.active = false;
    // The boss's name stays up over an empty bar until it has blown up.
    this.hud.boss = { hp: 0, maxHp: Math.max(1, this.spec.boss.hp), name: this.spec.boss.name };
    this.hud.score += this.spec.scoring.events.levelClear;
    for (const p of this.projs) if (!p.friendly) p.active = false;
    this.charge = 0;
    this.meleeT = 0;
    this.bossDeath = new BossDeath(this.bossDrawRect(b), () => this.engine.rng.next());
    this.engine.particles.burst(b.x + b.w / 2, b.y + b.h / 2, 18, {
      color: this.spec.palette[15] ?? '#ffffff',
      speed: 130,
      life: 0.6,
      size: 2,
    });
    this.engine.sfx.play('hit');
    this.engine.hitStop(140);
    this.engine.shake(260, 4);
    this.engine.music.stopSong();
  }

  private updateBossDeath(death: BossDeath, dt: number): void {
    const events = death.step(dt);
    for (const pop of events.pops) {
      this.engine.particles.burst(pop.x, pop.y, pop.big ? 14 : 8, {
        color: this.spec.palette[pop.big ? 12 : 14] ?? '#ffcd75',
        speed: pop.big ? 150 : 95,
        life: pop.big ? 0.65 : 0.45,
        gravity: 120,
        size: pop.big ? 3 : 2,
      });
      this.engine.sfx.play('hit', { gain: pop.big ? 0.8 : 0.5 });
      if (pop.big) this.engine.shake(120, 2.5);
    }
    if (events.blast && this.boss) {
      const b = this.boss;
      const cx = b.x + b.w / 2;
      const cy = b.y + b.h / 2;
      for (const [slot, speed, size] of [
        [15, 240, 4],
        [12, 190, 3],
        [14, 130, 3],
      ] as const)
        this.engine.particles.burst(cx, cy, 22, {
          color: this.spec.palette[slot] ?? '#ffffff',
          speed,
          life: 1.1,
          gravity: 160,
          size,
        });
      this.engine.sfx.play('hit');
      this.engine.sfx.play('die', { gain: 0.7 });
      this.engine.hitStop(110);
      this.engine.shake(750, 7);
    }
    if (events.done) {
      this.bossDeath = null;
      this.hud.boss = undefined;
      this.showVictoryCards();
    }
  }

  private showVictoryCards(): void {
    this.engine.sfx.play('win');
    this.phase = 'cards';
    this.engine.cards.show(
      this.spec.story.victory.map((line) => ({
        lines: [line],
        portrait: this.engine.portrait,
        artRole: 'victory' as const,
      })),
      () => {
        const par = estimatePlatformerDurationS(this.spec) * 1.35;
        this.result = {
          outcome: 'won',
          score: this.hud.score,
          timeBonusSeconds: Math.max(0, Math.round(par - this.playT)),
        };
      },
    );
  }

  /** Where the boss's picture is drawn, in world units. */
  private bossDrawRect(b: Ent): { x: number; y: number; w: number; h: number } {
    if (this.generatedBoss) return generatedPlatformerBossDrawRect(b.x, b.y, b.w, b.h);
    const sprite = this.sprites['boss']!;
    return { x: b.x - (sprite.w - b.w) / 2, y: b.y - (sprite.h - b.h), w: sprite.w, h: sprite.h };
  }

  // ------------------------------------------------------------- projectiles

  private projectileTarget(e: Ent) {
    const boss = e === this.boss;
    const bounds = this.projectileSpriteBounds[boss ? 'boss' : e.type];
    if (!bounds || (!boss && !isGeneratedPlatformerEnemyRole(e.type))) return e;
    const draw = boss
      ? generatedPlatformerBossDrawRect(e.x, e.y, e.w, e.h)
      : generatedPlatformerEnemyDrawRect(
          e.type as GeneratedPlatformerEnemyRole,
          e.x,
          e.y,
          e.w,
          e.h,
        );
    return platformerProjectileTargetRect(e, draw, bounds, e.dir > 0);
  }

  private fireProj(
    x: number,
    y: number,
    vx: number,
    vy: number,
    friendly: boolean,
    grav: boolean,
    damage = 1,
  ): boolean {
    for (const p of this.projs) {
      if (p.active) continue;
      p.active = true;
      p.x = x;
      p.y = y;
      p.vx = vx;
      p.vy = vy;
      p.friendly = friendly;
      p.grav = grav;
      p.t = 0;
      p.trailT = 0;
      p.damage = damage;
      p.hitsLeft = friendly && damage > 1 ? PLATFORMER_CHARGED_SHOT.enemyHits : 1;
      return true;
    }
    return false;
  }

  private updateProjectiles(dt: number): void {
    const pbox = this.playerBox();
    for (const p of this.projs) {
      if (!p.active) continue;
      p.t += dt;
      if (p.grav) p.vy += 400 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.trailT -= dt;
      if (p.trailT <= 0) {
        p.trailT = 0.045;
        this.engine.particles.burst(p.x, p.y, 1, {
          color: this.spec.palette[p.friendly ? 13 : 11],
          speed: 12,
          life: 0.24,
          size: 2,
          gravity: 0,
          angle: Math.atan2(-p.vy, -p.vx),
          spread: 0.35,
        });
      }
      if (p.t > 4 || p.y > this.grid.rows * TILE_SIZE + 32) {
        p.active = false;
        continue;
      }
      const radius = p.friendly && p.damage > 1 ? PLATFORMER_CHARGED_SHOT.radius : 3;
      const box = { x: p.x - radius, y: p.y - radius, w: radius * 2, h: radius * 2 };
      if (
        p.friendly &&
        p.damage > 1 &&
        cellsUnder(box, TILE_SIZE).some((cell) => this.solidity(cell.tx, cell.ty) === 'solid')
      ) {
        p.active = false;
        this.engine.particles.burst(p.x, p.y, 10, {
          color: this.spec.palette[5],
          speed: 65,
          life: 0.25,
          gravity: 0,
        });
        continue;
      }
      const tx = Math.floor(p.x / TILE_SIZE);
      const ty = Math.floor(p.y / TILE_SIZE);
      if (this.solidity(tx, ty) === 'solid' && !(p.grav && p.vy < 0)) {
        // ground shockwaves slide along the floor; others break on walls
        if (!(!p.friendly && Math.abs(p.vy) < 1 && this.solidity(tx, ty - 1) === 'empty')) {
          this.engine.particles.burst(p.x, p.y, 4, {
            color: this.spec.palette[p.friendly ? 13 : 11],
            speed: 45,
            life: 0.3,
            gravity: 30,
          });
          p.active = false;
          continue;
        }
      }
      if (p.friendly) {
        for (const e of this.ents) {
          if (
            !e.active ||
            e.type === 'coin' ||
            e.type === 'heart' ||
            e.type === 'powerup' ||
            e.type === 'spring' ||
            e.type === 'movingPlatform'
          )
            continue;
          if (aabbOverlap(box, this.projectileTarget(e))) {
            e.active = false;
            p.hitsLeft--;
            p.active = p.hitsLeft > 0;
            this.hud.score += this.spec.scoring.events.enemyKill;
            this.engine.sfx.play('hit');
            this.burstEnemyDefeat(e);
            if (!p.active) break;
          }
        }
        const b = this.boss;
        if (
          p.active &&
          b &&
          b.active &&
          b.invulnT <= 0 &&
          aabbOverlap(box, this.projectileTarget(b))
        ) {
          b.hp -= p.damage;
          b.invulnT = 0.3;
          p.active = false;
          this.hud.score += this.spec.scoring.events.bossHit;
          this.engine.sfx.play('hit');
          this.engine.hitStop(55);
          this.engine.shake(110, 2);
          this.engine.particles.burst(p.x, p.y, 14, {
            color: this.spec.palette[13],
            speed: 105,
            life: 0.5,
            gravity: 45,
          });
        }
      } else if (aabbOverlap(box, pbox)) {
        p.active = false;
        this.hurtPlayer();
      }
    }
  }

  // ------------------------------------------------------------------ render

  private drawSurfaceMaterialCues(camX: number, camY: number): void {
    const ctx = this.engine.renderer.ctx;
    const minX = Math.max(0, Math.floor(camX / TILE_SIZE) - 1);
    const maxX = Math.min(this.grid.cols - 1, Math.ceil((camX + this.viewW) / TILE_SIZE) + 1);
    const minY = Math.max(0, Math.floor(camY / TILE_SIZE) - 1);
    const maxY = Math.min(this.grid.rows - 1, Math.ceil((camY + this.viewH) / TILE_SIZE) + 1);
    const iceColor = this.spec.palette[14] ?? '#b8f3ff';
    const conveyorColor = this.spec.palette[13] ?? '#ffd75e';
    const conveyorPhase = Math.floor(this.animT * 8) % 4;
    const sparklePhase = Math.floor(this.animT * 5);

    ctx.save();
    for (let ty = minY; ty <= maxY; ty++) {
      for (let tx = minX; tx <= maxX; tx++) {
        const kind = this.grid.kind(tx, ty);
        if (kind !== 'ice' && kind !== 'conveyorLeft' && kind !== 'conveyorRight') continue;
        // Material semantics only live on exposed tops. If malformed authored
        // data buries a material tile, keep collision correct without drawing
        // a cue through the full-solid cell above it.
        if (isPlatformerFullSolid(this.grid.kind(tx, ty - 1))) continue;
        const x = tx * TILE_SIZE - camX;
        const y = ty * TILE_SIZE - camY;
        if (kind === 'ice') {
          // Give pale ice marks contrast even on bright generated ground art.
          ctx.globalAlpha = 0.56;
          ctx.fillStyle = '#111111';
          ctx.fillRect(Math.round(x), Math.round(y + 2), TILE_SIZE, 4);
          ctx.globalAlpha = 0.95;
          ctx.fillStyle = iceColor;
          ctx.fillRect(Math.round(x), Math.round(y), TILE_SIZE, 2);
          const glintX = 2 + ((tx * 5 + ty * 3 + sparklePhase) % 11);
          ctx.fillRect(Math.round(x + glintX), Math.round(y + 3), 3, 1);
          ctx.fillRect(Math.round(x + glintX + 1), Math.round(y + 2), 1, 3);
          continue;
        }

        const dir = kind === 'conveyorRight' ? 1 : -1;
        ctx.globalAlpha = 0.56;
        ctx.fillStyle = '#111111';
        ctx.fillRect(Math.round(x), Math.round(y + 1), TILE_SIZE, 5);
        ctx.globalAlpha = 0.9;
        ctx.fillStyle = conveyorColor;
        for (let slot = 0; slot < 2; slot++) {
          const forward = 3 + slot * 8 + conveyorPhase;
          const center = dir > 0 ? forward : TILE_SIZE - 1 - forward;
          ctx.fillRect(Math.round(x + center - dir * 2), Math.round(y + 3), 3, 1);
          ctx.fillRect(Math.round(x + center), Math.round(y + 2), 1, 3);
        }
      }
    }
    ctx.restore();
  }

  render(): void {
    const r = this.engine.renderer;
    const cam = this.engine.camera;
    r.clear(this.spec.palette[2]);
    if (this.phase === 'cards' && !this.level && !this.boss) return; // pre-first-level intro
    if (!this.grid) return;
    const frameIx = Math.floor(this.animT * 4) % 2;
    if (this.room) this.room.drawBehind(r.ctx, cam.x, cam.y);
    else {
      this.backdrop.draw(r.ctx, cam.x, cam.y);
      if (this.generatedBackdropDimmed) {
        r.rect(
          0,
          0,
          this.viewW,
          this.viewH,
          `rgba(0, 0, 0, ${GENERATED_PLATFORMER_BACKDROP_DIM_ALPHA})`,
        );
      }
      if (this.paintedTerrain)
        drawPaintedTerrain(r.ctx, this.paintedTerrain, cam.x, cam.y, this.viewW);
      drawTileLayer(r, cam, this.grid.cols, this.grid.rows, TILE_SIZE, (tx, ty) => {
        return this.tileCanvasAt(tx, ty, frameIx);
      });
      this.drawSurfaceMaterialCues(cam.x, cam.y);
    }

    const paintedCheckpoint = this.generatedProps?.checkpoint;
    if (paintedCheckpoint) {
      const objectiveColor = this.spec.palette[13] ?? '#ffd75e';
      for (const tile of this.checkpointTiles) {
        const rect = standPaintedFixture(
          paintedFixtureRect(
            {
              x: tile.x * TILE_SIZE - cam.x,
              y: tile.y * TILE_SIZE - cam.y,
              w: TILE_SIZE,
              h: TILE_SIZE,
            },
            1,
            1.5,
          ),
          paintedUndersideShare(paintedCheckpoint),
        );
        if (rect.x > this.viewW || rect.x + rect.w < 0) continue;
        const reached = this.checkpoint?.x === tile.x && this.checkpoint.y === tile.y;
        if (reached) {
          const glow = this.paintedGlow('checkpoint', paintedCheckpoint, objectiveColor);
          const breath = (Math.sin(this.animT * 5.6) + 1) / 2;
          if (glow) drawPaintedGlow(r.ctx, glow, rect, 0.55 + breath * 0.45);
        }
        drawSmoothed(r.ctx, () =>
          r.ctx.drawImage(paintedCheckpoint, rect.x, rect.y, rect.w, rect.h),
        );
      }
    } else if (this.checkpoint) {
      const x = this.checkpoint.x * TILE_SIZE - cam.x;
      const y = this.checkpoint.y * TILE_SIZE - cam.y;
      const auraFrames = this.objectiveAuras.get('checkpoint');
      const aura = auraFrames?.[frameIx % auraFrames.length] ?? auraFrames?.[0];
      if (aura) {
        const phase = (this.animT * 0.9) % 1;
        const waveRadius = 1 + Math.floor(phase * aura.padding);
        r.drawSilhouetteAura(aura, x, y, TILE_SIZE, TILE_SIZE, [
          { radius: 1, alpha: 0.42 },
          { radius: waveRadius, alpha: 0.78 * (1 - phase) },
        ]);
      }
    }

    const decorationFrames = this.tileCanvases.get('decoration');
    if (decorationFrames?.length) {
      for (const decoration of this.decorations) {
        const variant = decorationVariantIndex(
          this.spec.seed + this.levelIndex * 101,
          decoration.x,
          decoration.y,
          decorationFrames.length,
        );
        r.drawScaled(
          decorationFrames[variant]!,
          decoration.x * TILE_SIZE - cam.x,
          decoration.y * TILE_SIZE - cam.y,
          TILE_SIZE,
          TILE_SIZE,
        );
      }
    }

    // exit marker
    if (this.levelIndex < 3 && this.level && !this.room) {
      const exitFrames = this.tileCanvases.get('exit')!;
      const door = platformerDoorRect(this.level.exit);
      const distance = Math.abs(this.playerCenterX() - (door.x + door.w / 2));
      const near = distance < TILE_SIZE * 6;
      const paintedGate = this.generatedProps?.exitGate;
      const auraFrames = paintedGate ? undefined : this.objectiveAuras.get('exit');
      const aura = auraFrames?.[frameIx % auraFrames.length] ?? auraFrames?.[0];
      if (paintedGate) {
        const rect = standPaintedFixture(
          paintedFixtureRect({ x: door.x - cam.x, y: door.y - cam.y, w: door.w, h: door.h }, 1.5),
          paintedUndersideShare(paintedGate),
        );
        const glow = this.paintedGlow('exitGate', paintedGate, this.spec.palette[13] ?? '#ffd75e');
        const breath = (Math.sin(this.animT * (near ? 7.8 : 4.4)) + 1) / 2;
        if (glow)
          drawPaintedGlow(r.ctx, glow, rect, (near ? 0.6 : 0.3) + breath * (near ? 0.4 : 0.3));
        drawSmoothed(r.ctx, () => r.ctx.drawImage(paintedGate, rect.x, rect.y, rect.w, rect.h));
      }
      if (aura) {
        const phase = (this.animT * (near ? 1.25 : 0.7)) % 1;
        const waveRadius = 1 + Math.floor(phase * aura.padding);
        r.drawSilhouetteAura(aura, door.x - cam.x, door.y - cam.y, door.w, door.h, [
          { radius: 1, alpha: near ? 0.58 : 0.3 },
          { radius: waveRadius, alpha: (near ? 0.9 : 0.58) * (1 - phase) },
        ]);
      }
      if (!paintedGate)
        r.drawScaled(
          exitFrames[frameIx % exitFrames.length]!,
          door.x - cam.x,
          door.y - cam.y,
          door.w,
          door.h,
        );
    }

    // entities
    for (const e of this.ents) {
      if (!e.active) continue;
      if (e.x - cam.x < -32 || e.x - cam.x > this.viewW + 32) continue;
      const generatedEnemyRole = isGeneratedPlatformerEnemyRole(e.type) ? e.type : null;
      const generatedEnemy = generatedEnemyRole
        ? this.generatedEnemies?.[generatedEnemyRole]
        : null;
      if (
        this.spec.encounterVersion === 1 &&
        e.type === 'shooter' &&
        e.fireT >= this.shooterInterval(e) - 0.55
      ) {
        const muzzle = platformerShooterMuzzlePoint(this.shooterDrawRect(e), e.dir);
        const x = Math.round(muzzle.x - cam.x),
          y = Math.round(muzzle.y - cam.y);
        r.ctx.fillStyle = this.spec.palette[10]!;
        // Sparse pixels keep the warning in the same visual language as attacks.
        const pulse = Math.floor(e.fireT * 12) % 2;
        for (const [dx, dy] of [
          [-3 - pulse, 0],
          [3 + pulse, 0],
          [0, -3 - pulse],
          [0, 3 + pulse],
        ]) {
          if (this.paintedLook) {
            r.ctx.beginPath();
            r.ctx.arc(x + dx! + 0.5, y + dy! + 0.5, 0.8, 0, Math.PI * 2);
            r.ctx.fill();
          } else r.ctx.fillRect(x + dx!, y + dy!, 1, 1);
        }
      }
      if (generatedEnemy && generatedEnemyRole) {
        const rect = generatedPlatformerEnemyDrawRect(generatedEnemyRole, e.x, e.y, e.w, e.h);
        drawGeneratedSprite(r.ctx, generatedEnemy, 'enemy', () =>
          r.drawScaledFlipped(
            generatedEnemy,
            rect.x - cam.x,
            rect.y - cam.y,
            rect.w,
            rect.h,
            e.dir > 0,
          ),
        );
        continue;
      }
      const generatedPropRole =
        e.type === 'coin'
          ? 'collectible'
          : e.type === 'heart'
            ? 'health'
            : e.type === 'powerup'
              ? generatedAbilityPropRole(e.props.kind ?? 'doubleJump')
              : null;
      const generatedProp = generatedPropRole
        ? (this.generatedProps?.[generatedPropRole] ??
          (e.type === 'powerup' ? this.generatedProps?.powerup : null))
        : null;
      if (generatedProp) {
        const rect = generatedPlatformerPropDrawRect(
          e.type as 'coin' | 'heart' | 'powerup',
          e.x,
          e.y,
          e.w,
          e.h,
          e.t,
        );
        if (e.type === 'coin' && isPaintedSprite(generatedProp, 'pickup')) {
          // A painted coin turns right round, with a rim for a body.
          drawSmoothed(r.ctx, () =>
            drawPaintedCoin(
              r.ctx,
              generatedProp,
              paintedShade(generatedProp),
              { x: e.x - cam.x, y: rect.y - cam.y, w: e.w, h: rect.h },
              paintedCoinTurn(e.t),
            ),
          );
          continue;
        }
        drawGeneratedSprite(r.ctx, generatedProp, 'pickup', () =>
          r.drawScaled(generatedProp, rect.x - cam.x, rect.y - cam.y, rect.w, rect.h),
        );
        continue;
      }
      const paintedSpring = e.type === 'spring' ? this.generatedProps?.spring : undefined;
      if (paintedSpring) {
        const base = platformerSpringDrawRect(e.x, e.y, e.w, e.h);
        const rest = standPaintedFixture(
          paintedFixtureRect({ ...base, x: base.x - cam.x, y: base.y - cam.y }),
          paintedUndersideShare(paintedSpring),
        );
        const stretch = paintedSpringStretch(e.t);
        const w = rest.w * stretch.x;
        const h = rest.h * stretch.y;
        drawSmoothed(r.ctx, () =>
          r.ctx.drawImage(paintedSpring, rest.x + (rest.w - w) / 2, rest.y + rest.h - h, w, h),
        );
        continue;
      }
      if (e.type === 'movingPlatform' && this.room) {
        this.room.drawPlatform(r.ctx, e.x - cam.x, e.y - cam.y);
        continue;
      }
      const sprite = this.entitySprite(e);
      if (!sprite) continue;
      const anim = e.type === 'spring' ? (e.t > 0 && e.t < 0.25 ? 'bounce' : 'idle') : 'walk';
      const img = this.engine.sprites.frame(sprite, anim, e.t + this.animT, e.dir > 0);
      if (e.type === 'movingPlatform') {
        // A painted level brings its own picture of the platform.
        const paintedPlatform = this.paintedTerrain?.movingPlatform;
        if (paintedPlatform) {
          const snapped = platformerMovingPlatformOutlineRect(
            e.x - cam.x,
            e.y - cam.y,
            0,
            0,
            this.worldScale,
          );
          drawPaintedMovingPlatform(r.ctx, paintedPlatform, snapped.x, snapped.y);
          continue;
        }
        const outlined = this.outlinedMovingPlatforms.get(img);
        if (outlined) {
          const rect = platformerMovingPlatformOutlineRect(
            e.x - cam.x,
            e.y - cam.y,
            outlined.padX,
            outlined.padY,
            this.worldScale,
          );
          r.ctx.drawImage(outlined.image, rect.x, rect.y, rect.w, rect.h);
        } else {
          r.drawScaled(
            img,
            e.x - cam.x,
            e.y - cam.y,
            MOVING_PLATFORM_BODY.w,
            MOVING_PLATFORM_BODY.h,
          );
        }
        continue;
      }
      if (e.type === 'spring') {
        // Curated springs are density-four 64px sources, but keep the same
        // 16px world footprint and collider as the original library spring.
        const rect = platformerSpringDrawRect(e.x, e.y, e.w, e.h);
        r.drawScaled(img, rect.x - cam.x, rect.y - cam.y, rect.w, rect.h);
        continue;
      }
      const drawX = e.x - cam.x - (sprite.w - e.w) / 2;
      const drawY = e.y - cam.y - (sprite.h - e.h);
      r.draw(img, drawX, drawY);
    }

    // boss
    const b = this.boss;
    const dying = this.bossDeath?.bossVisible ? this.bossDeath : null;
    if (b && (b.active || dying)) {
      const sprite = this.sprites['boss']!;
      const anim = dying
        ? 'hurt'
        : b.attack.name !== 'idle' && b.attack.t < b.attack.telegraph + 0.3
          ? 'attack'
          : b.invulnT > 0
            ? 'hurt'
            : 'idle';
      const telegraphing = !dying && b.attack.name !== 'idle' && b.attack.t < b.attack.telegraph;
      const bossImage = this.generatedBoss
        ? this.generatedBoss
        : this.engine.sprites.frame(sprite, anim, this.animT);
      const bossRect = this.bossDrawRect(b);
      if (dying) {
        // A dying boss shakes harder and harder where it stands.
        const shake = dying.shake(3 / this.worldScale + 1.5);
        bossRect.x += shake.x;
        bossRect.y += shake.y;
      }
      const paintedBoss =
        this.generatedBoss && isPaintedSprite(this.generatedBoss, 'boss')
          ? this.generatedBoss
          : null;
      if (telegraphing && paintedBoss) {
        // A painted boss warns with a soft halo that swells as the attack nears.
        const glow = this.paintedGlow('boss', paintedBoss, this.spec.palette[11] ?? '#ef7d57');
        const readiness = Math.max(
          0,
          Math.min(1, b.attack.t / Math.max(0.001, b.attack.telegraph)),
        );
        const beat = (Math.sin(b.attack.t * (14 + readiness * 14)) + 1) / 2;
        if (glow)
          drawPaintedGlow(
            r.ctx,
            glow,
            { x: bossRect.x - cam.x, y: bossRect.y - cam.y, w: bossRect.w, h: bossRect.h },
            0.45 + readiness * 0.3 + beat * 0.25,
            b.dir > 0,
          );
      } else if (telegraphing) {
        const aura = this.bossAuras.get(bossImage) ?? this.bossAuras.values().next().value;
        if (aura) {
          r.drawSilhouetteAura(
            aura,
            bossRect.x - cam.x,
            bossRect.y - cam.y,
            bossRect.w,
            bossRect.h,
            platformerBossTelegraphAuraBands(b.attack.t, b.attack.telegraph, aura.padding),
            b.dir > 0,
          );
        }
      }
      if (this.generatedBoss) {
        // The generated foundation is intentionally one excellent signature
        // silhouette. Movement, telegraphs, particles, hit-stop, and a brief
        // damage flicker provide animation without risking identity drift.
        if (dying || b.invulnT <= 0 || Math.floor(this.animT * 16) % 2 === 0) {
          drawGeneratedSprite(r.ctx, bossImage, 'boss', () =>
            r.drawScaledFlipped(
              bossImage,
              bossRect.x - cam.x,
              bossRect.y - cam.y,
              bossRect.w,
              bossRect.h,
              b.dir > 0,
            ),
          );
        }
      } else {
        r.drawScaledFlipped(
          bossImage,
          bossRect.x - cam.x,
          bossRect.y - cam.y,
          bossRect.w,
          bossRect.h,
          b.dir > 0,
        );
      }
      const white = dying ? whiteSilhouette(bossImage) : null;
      if (dying && white && dying.white > 0) {
        // The blink: the boss's own shape in white, laid over it.
        r.ctx.save();
        r.ctx.globalAlpha *= dying.white;
        // Placed as `drawScaledFlipped` places the boss: on whole units.
        const x = Math.round(bossRect.x - cam.x);
        const y = Math.round(bossRect.y - cam.y);
        if (b.dir > 0) {
          r.ctx.translate(x * 2 + bossRect.w, 0);
          r.ctx.scale(-1, 1);
        }
        r.ctx.drawImage(white, x, y, bossRect.w, bossRect.h);
        r.ctx.restore();
      }
    }

    // projectiles (friendly and hostile can be cast separately)
    for (const p of this.projs) {
      if (!p.active) continue;
      const generatedProjectile =
        this.generatedProps?.[p.friendly ? 'heroProjectile' : 'enemyProjectile'];
      const charged = p.friendly && p.damage > 1;
      if (charged) this.drawChargeOrb(p.x - cam.x, p.y - cam.y, 1, p.t, true);
      if (generatedProjectile) {
        // A painted shot is drawn half again as large as the pixel one: at
        // eight units its paint is lost.
        const size = charged
          ? PLATFORMER_CHARGED_SHOT.drawSize
          : isPaintedSprite(generatedProjectile, 'projectile')
            ? PAINTED_PROJECTILE_SIZE
            : 8;
        drawGeneratedSprite(r.ctx, generatedProjectile, 'projectile', () =>
          r.drawScaledFlipped(
            generatedProjectile,
            p.x - cam.x - size / 2,
            p.y - cam.y - size / 2,
            size,
            size,
            p.friendly ? p.vx < 0 : p.vx > 0,
          ),
        );
        continue;
      }
      const projSprite = this.sprites[p.friendly ? 'projectile' : 'enemy_projectile']!;
      const img = this.engine.sprites.frame(projSprite, 'idle', p.t, p.vx < 0);
      r.draw(img, p.x - cam.x - 4, p.y - cam.y - 4);
    }

    this.drawSignatureEffects();

    // player (invulnerability flicker)
    if (this.hero) {
      if (this.invulnT <= 0 || Math.floor(this.animT * 12) % 2 === 0)
        this.hero.draw(r.ctx, this.heroState(), cam.x, cam.y);
    } else if (this.invulnT <= 0 || Math.floor(this.animT * 12) % 2 === 0) {
      const hero = this.sprites['hero']!;
      const groundAnim = generatedPlatformerGroundAnimation(
        this.horizontalIntent,
        this.pvx,
        this.noHorizontalInputT,
      );
      const gait =
        this.onGround && groundAnim === 'walk'
          ? generatedPlatformerGaitFrame(this.generatedGaitT, {
              inbetweens: Boolean(this.runInbetweens.runMid1),
            })
          : null;
      const base: PlatformerPlayerPose = !this.onGround
        ? 'jump'
        : groundAnim === 'walk'
          ? gait!.base
          : groundAnim;
      const action = platformerActionFrame({
        grounded: this.onGround,
        base,
        runContact: gait?.runContact ?? 1,
        facing: this.facing,
        wall: this.towerMotion?.wall ?? 0,
        firing: this.charge > 0 || this.shotPoseT > 0,
        aimUp: this.charge > 0 ? this.aimUp : this.shotUp,
        attackFacing:
          this.meleeT > 0
            ? this.meleeFacing
            : this.charge > 0
              ? this.blasterFacing
              : this.shotFacing,
        meleeT: this.meleeT,
      });
      // Old saves keep their original five-frame set. New saves require every action at load.
      const actionPose = this.generatedPlayerPoses[action.pose] ? action.pose : base;
      // An in-between stands in for its contact frame unless an action frame shows.
      const generatedPose: PlatformerPose | RunInbetweenPose =
        gait && actionPose === base ? gait.pose : actionPose;
      const generatedImage = this.playerPoseImage(generatedPose);
      let flip = action.pose === generatedPose ? action.flip : base !== 'idle' && this.facing < 0;
      const img: CanvasImageSource = generatedImage;
      if (this.spinning && !this.onGround && generatedPose === 'jump') {
        flip = Math.floor(this.animT * 12) % 2 === 0;
      }
      const generatedRect = this.playerPoseDrawRect(generatedPose, flip, gait?.compression ?? 0);
      const drawW = generatedRect.w;
      const drawH = generatedRect.h;
      const heroWorldX = generatedRect.x;
      const heroWorldY = generatedRect.y - (gait?.bob ?? 0);
      const heroX = heroWorldX - cam.x;
      const heroY = heroWorldY - cam.y;
      if (this.power.shield) {
        const breath = (Math.sin(this.animT * 4.5) + 1) / 2;
        r.drawSilhouetteAura(
          generatedPose === 'runMid1' || generatedPose === 'runMid2'
            ? this.runInbetweenAuras[generatedPose]!
            : this.playerAuras[generatedPose],
          heroX,
          heroY,
          drawW,
          drawH,
          [
            { radius: 1, alpha: 0.76 + breath * 0.14 },
            { radius: 2, alpha: 0.36 + breath * 0.1 },
            { radius: 3, alpha: 0.12 + breath * 0.06 },
          ],
          flip,
        );
      }
      r.drawScaledFlipped(img, heroX, heroY, drawW, drawH, flip);

      // Saved games without the two-tile layout marker retain their compact
      // collider. Keep their old foreground masking for one-tile passages;
      // marked games use the actual 16x32 visual as the collision body.
      if (
        shouldMaskLegacyPlatformerForeground(
          this.spec.playerHeightTiles,
          hero.appliedPresentation,
          this.playerH,
          hero.h,
        )
      ) {
        const minTx = Math.floor(heroWorldX / TILE_SIZE);
        const maxTx = Math.ceil((heroWorldX + drawW) / TILE_SIZE) - 1;
        const minTy = Math.floor(heroWorldY / TILE_SIZE);
        const maxTy = Math.ceil((heroWorldY + drawH) / TILE_SIZE) - 1;
        for (let ty = minTy; ty <= maxTy; ty++) {
          for (let tx = minTx; tx <= maxTx; tx++) {
            const solidity = this.solidity(tx, ty);
            if (solidity !== 'solid' && solidity !== 'platform') continue;
            const tile = this.tileCanvasAt(tx, ty, frameIx);
            if (!tile) continue;
            r.drawScaled(
              tile,
              tx * TILE_SIZE - cam.x,
              ty * TILE_SIZE - cam.y,
              TILE_SIZE,
              TILE_SIZE,
            );
          }
        }
      }
    }

    if (this.bossDeath)
      this.bossDeath.draw(
        r.ctx,
        cam.x,
        cam.y,
        { hot: this.spec.palette[12] ?? '#ffa300', core: '#ffffff' },
        Math.max(this.viewW, this.viewH) * 0.75,
      );

    // Close foreground scenery, drawn in front of gameplay (parallax > 1) for depth.
    if (this.room) this.room.drawFront(r.ctx, cam.x, cam.y);
    else this.backdrop.drawForeground(r.ctx, cam.x, cam.y);

    const blastFlash = this.bossDeath?.flash ?? 0;
    if (blastFlash > 0) r.rect(0, 0, this.viewW, this.viewH, `rgba(255, 255, 255, ${blastFlash})`);

    if (this.abilityNotice) {
      const notice = this.abilityNotice;
      const { alpha, rise } = platformerAbilityNoticeFrame(notice.elapsed);
      const scale = 1 / this.worldScale;
      const textWidth = r.textWidth(notice.text, scale);
      const halfWidth = textWidth / 2;
      const x = Math.max(
        halfWidth + 2 / this.worldScale,
        Math.min(this.viewW - halfWidth - 2 / this.worldScale, notice.x - cam.x),
      );
      const y = Math.max(2 / this.worldScale, notice.y - cam.y - (12 + rise) / this.worldScale);
      r.ctx.save();
      r.ctx.globalAlpha = alpha;
      r.text(notice.text, x + 1 / this.worldScale, y + 1 / this.worldScale, r.theme.panelBg, {
        align: 'center',
        scale,
      });
      r.text(notice.text, x, y, r.theme.heading, { align: 'center', scale });
      r.ctx.restore();
    }

    this.bonusRun?.draw(r, this.spec.levels.length, {
      w: this.viewW,
      h: this.viewH,
      scale: 1 / this.worldScale,
    });
  }

  private entitySprite(e: Ent): ResolvedSprite | null {
    switch (e.type) {
      case 'walker':
      case 'flyer':
      case 'shooter':
      case 'chaser':
        return this.sprites[e.type] ?? null;
      case 'coin':
        return this.sprites['coin'] ?? null;
      case 'heart':
        return this.sprites['heart'] ?? null;
      case 'powerup':
        return this.sprites['powerup'] ?? null;
      case 'spring':
        return this.sprites['obj_spring'] ?? null;
      case 'movingPlatform':
        return this.sprites['obj_platform'] ?? null;
    }
  }
}

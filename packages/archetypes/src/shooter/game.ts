// Shooter gameplay (vertical scroller, Gradius/1943-like). Controls per SNES
// convention: d-pad move, Y fire (hold = autofire), X hold-then-release charge
// shot, B bomb, A speed toggle, START pause (host-owned).
import {
  createSilhouetteAura,
  makeGeneratedBackdrop,
  makeScrollBackdrop,
  pickScrollVariant,
  type EngineContext,
  type Backdrop,
  type GameInstance,
  type GameResult,
  type HeldButtons,
  type HudState,
  type InputSnapshot,
  type ResolvedSprite,
  type ScrollBackdrop,
  type ScrollBackdropVariant,
  type SilhouetteAura,
  type RecordedTrackName,
} from '@sparkade/engine';
import {
  shooterPlayStyle,
  DISPLAY_SCALE,
  FEEL,
  INTERNAL_HEIGHT,
  INTERNAL_WIDTH,
  difficultyScale,
  type DifficultyScale,
  type ShooterEnemyType,
  type ShooterLevel,
  type ShooterBossPattern,
  type ShooterPath,
  type ShooterPickupType,
  type ShooterSpec,
  type WeatherKind,
} from '@sparkade/shared';
import {
  ShooterLocks,
  SHOOTER_LOCK_TIME_S,
  shooterBossOpening,
  type ShooterTarget,
} from './weapons';
import { estimateShooterDurationS } from './lint';
import { FlierPilot, type FlierThing } from './pilot';
import {
  SHOOTER_SPAWN_MARGIN_PX,
  planShooterWaveCenterX,
  shooterFormationBounds,
  shooterFormationOffsets,
} from './encounters';
import { ROLL_FRAMES, ShooterFlight, drawRollFrame, type ShooterRollSheet } from './flight';
import { BonusWaves } from './bonus';
import { carriesOn, drawFlyover, flyoverTravel, type ShooterFlyover } from './flyover';
import {
  ShooterCast,
  bossFace,
  bossStage,
  castFormationSpread,
  flatCopy,
  resizeCast,
  resizeRoll,
  type ShooterCastArt,
} from './cast';
import {
  LANCE,
  MINE_BLAST,
  MINE_FUSE_S,
  MINE_RING,
  MineField,
  STRIKE_HALF,
  STRIKE_S,
  STRIKE_WARN_S,
  StrikeField,
  craftSizes,
  lanceStep,
  type CraftSizes,
  type Mine,
  type ShooterStage,
  type StageFoe,
  type StageWave,
} from './stages';

const W = INTERNAL_WIDTH;
const H = INTERNAL_HEIGHT;
const SPEED_LOW = 110;
const SPEED_HIGH = 170;
const MIN_Y = 30;
const MAX_Y = 290;
/** How much higher a V2 ship stays: it is taller, and its flame must show. */
const V2_FLOOR = 24;
/** A story card draws its portrait in this many screen pixels. */
const CARD_PORTRAIT = 64 * DISPLAY_SCALE;
// A painted boss is nearly four times as wide as the old one, so it is hit far
// more often: it has more to lose, and its wings are armour.
const V2_BOSS_Y = 88;
const V2_BOSS_HP = 2.2;
const V2_BOSS_ARMOUR = 1 / 3;
/** Half the width of the hull, where a shot does its full damage. */
const V2_BOSS_HULL = 44;
const V2_BOSS_SWAY = 46;
const V2_BOSS_DEFEAT_S = 3.4;
const V2_FOE_SHOWN_Y = 16;
/** What a V2 ship can be hit on, at the size it is painted: its hull. Shots
 * pass its wings, as before. */
const V2_HURT = { w: 9, h: 23 } as const;
const FIRE_RATE = 8; // shots/s held
const RAPID_RATE = 12; // with the rapid pickup
const PLAYER_SHOT_SPEED = 340;
const MAX_NORMAL_SHOTS = 6; // autofire cap; the pool keeps 2 spare slots for charge shots
const CHARGE_TIME = 0.8;
const CHARGE_SHOT_SPEED = 300;
const CHARGE_DMG = 4;
const ENEMY_SHOT_SPEED = 110;
const BOSS_SHOT_SPEED = 90;
const START_BOMBS = 2;
const MAX_BOMBS = 4;
const BOMB_DMG = 3;
const PICKUP_FALL = 40;
const POD_FIRE_INTERVAL = 1.6;
const BOSS_ENTRANCE_S = 2;
const BOSS_DEFEAT_DURATION_S = 1.55;
const BOSS_DEFEAT_BURST_INTERVAL_S = 0.16;
const BOSS_DEFEAT_FINALE_LEAD_S = 0.3;
const BOSS_Y = 70;
const KAMIKAZE_TRIGGER_Y = 120;
// enemy states
const ST_APPROACH = 0;
const ST_HOLD = 1;
const ST_LEAVE = 2;
const ST_HOMING = 3;
/** A V2 lancer, in place above the player. */
const ST_LANCE = 4;
/** How white a painted enemy is `left` seconds before its hit flash ends. */
const hitWhite = (left: number) => Math.max(0, Math.min(1, left / 0.1)) * 0.7;
/** Where a lancer keeps, how fast it follows, and how far apart two come in
 * and stay. The second of two is this much later, so they fire in turn. */
const LANCER_Y = 62;
const LANCER_SPEED = 95;
const LANCER_GAP = 120;
const LANCER_NEAR = 58;
const LANCER_TURN_S = 1.3;
/** What a mine and a lightning strike do to an enemy. */
const MINE_DMG = 6;
const STRIKE_DMG = 8;
/** Seconds between the mines a layer drops, and its speed across the screen. */
const LAYER_DROP_S = 0.95;
const LAYER_SPEED = 78;
const MINE_SHOT_SPEED = 78;

export const SHOOTER_GENERATED_BACKDROP_ALPHA = 1;
export const SHOOTER_PROCEDURAL_BACKDROP_ALPHA = 0.34;
export const GENERATED_SHOOTER_PLAYER_DRAW_SIZE = { w: 26, h: 36 } as const;
export const GENERATED_SHOOTER_BOSS_DRAW_SIZE = { w: 64, h: 92 } as const;
export const GENERATED_SHOOTER_BOSS_HIT_SIZE = { w: 46, h: 66 } as const;
export const GENERATED_SHOOTER_ENEMY_ATLAS_CELL_SIZE = 96;
export const GENERATED_SHOOTER_ENEMY_ROLES = [
  'popcorn',
  'weaver',
  'tank',
  'turret',
  'kamikaze',
] as const satisfies readonly ShooterEnemyType[];
export type ShooterGeneratedAtmosphere = 'clouds' | 'asteroids' | 'deepspace';

/** Generated plates own terrain and world identity. Collapse legacy complete
 * scenes into one of three transparent motion layers. */
export function shooterGeneratedAtmosphere(
  backdrop: ShooterSpec['backdrop'],
): ShooterGeneratedAtmosphere {
  if (backdrop === 'asteroids') return 'asteroids';
  if (backdrop === 'deepspace' || backdrop === 'nebula') return 'deepspace';
  return 'clouds';
}
export const GENERATED_SHOOTER_ENEMY_DRAW_SIZE: Record<ShooterEnemyType, { w: number; h: number }> =
  {
    popcorn: { w: 20, h: 28 },
    weaver: { w: 24, h: 34 },
    tank: { w: 36, h: 44 },
    turret: { w: 30, h: 34 },
    kamikaze: { w: 20, h: 32 },
  };
export const GENERATED_SHOOTER_ENEMY_HIT_SIZE: Record<ShooterEnemyType, { w: number; h: number }> =
  {
    popcorn: { w: 12, h: 17 },
    weaver: { w: 15, h: 21 },
    tank: { w: 24, h: 30 },
    turret: { w: 20, h: 23 },
    kamikaze: { w: 12, h: 19 },
  };

export interface ShooterCraftAnchors {
  rear: { x: number; y: number };
  muzzle: { x: number; y: number };
}

interface Foe {
  spawnId: number;
  active: boolean;
  type: StageFoe;
  path: ShooterPath;
  x: number; // center
  y: number;
  vx: number;
  vy: number;
  baseX: number; // sine anchor
  t: number;
  hp: number;
  fireRate: number;
  fireT: number;
  state: number;
  holdY: number;
  holdT: number;
  holdDur: number;
  savedVx: number;
  savedVy: number;
  phase: number;
  speedMul: number;
  flashT: number;
  chargeSeq: number;
  /** -1 to 1: how hard it flies sideways, for a V2 craft's lean. */
  bank: number;
  /** Seconds at its own work: a lancer's rounds, a mine layer's next drop. */
  workT: number;
}

interface PShot {
  missile: boolean;
  targetKey: string | null;
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  dmg: number;
  pierce: boolean;
  seq: number;
  t: number;
}

interface EShot {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  dmg: number;
  t: number;
}

interface Pick {
  active: boolean;
  type: ShooterPickupType;
  x: number;
  y: number;
  baseX: number;
  t: number;
}

interface Pod {
  alive: boolean;
  hp: number;
  ox: number;
  oy: number;
  fireT: number;
  flashT: number;
  chargeSeq: number;
}

interface BossState {
  active: boolean;
  x: number;
  y: number;
  t: number;
  hp: number;
  maxHp: number;
  phaseIx: number;
  entranceT: number;
  fireT: number;
  burstLeft: number;
  burstT: number;
  spiralAngle: number;
  flashT: number;
  chargeSeq: number;
  telegraphPrepared: boolean;
  telegraphAimAngle: number;
  telegraphTargetX: number;
  telegraphTargetY: number;
  telegraphGapX: number;
  /** Seconds it has spent swaying: a V2 boss stops and goes on from there. */
  swayT: number;
}

const ROLE_FALLBACK: Record<string, string> = {
  hero: 'lib:ship_dart',
  popcorn: 'lib:foe_popcorn',
  weaver: 'lib:foe_weaver',
  tank: 'lib:foe_tank',
  turret: 'lib:foe_turret',
  pod: 'lib:foe_turret',
  kamikaze: 'lib:foe_kamikaze',
  boss: 'lib:boss_leviathan',
  projectile: 'lib:proj_bolt',
  enemy_shot: 'lib:proj_pellet',
};

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function fallbackShooterCraftAnchors(): ShooterCraftAnchors {
  return {
    rear: { x: 0, y: GENERATED_SHOOTER_PLAYER_DRAW_SIZE.h / 2 },
    muzzle: { x: 0, y: -GENERATED_SHOOTER_PLAYER_DRAW_SIZE.h / 2 },
  };
}

/** Derive exhaust and weapon attachment points from the real opaque top-down craft. */
export function shooterCraftAnchorsFromRgba(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  drawn: { w: number; h: number } = GENERATED_SHOOTER_PLAYER_DRAW_SIZE,
): ShooterCraftAnchors {
  const w = Math.max(0, Math.floor(width));
  const h = Math.max(0, Math.floor(height));
  if (w === 0 || h === 0 || rgba.length < w * h * 4) return fallbackShooterCraftAnchors();
  const rowCounts = new Uint16Array(h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (rgba[(y * w + x) * 4 + 3]! >= 48) rowCounts[y] = rowCounts[y]! + 1;
    }
  }
  const stablePixels = Math.max(2, Math.ceil(w * 0.02));
  const minY = rowCounts.findIndex((count) => count >= stablePixels);
  let maxY = -1;
  for (let y = h - 1; y >= 0; y--) {
    if (rowCounts[y]! >= stablePixels) {
      maxY = y;
      break;
    }
  }
  if (minY < 0 || maxY < 0) return fallbackShooterCraftAnchors();
  const band = Math.max(1, Math.round(h * 0.04));
  const averageX = (fromY: number, toY: number): number => {
    let total = 0;
    let count = 0;
    for (let y = Math.max(0, fromY); y <= Math.min(h - 1, toY); y++) {
      for (let x = 0; x < w; x++) {
        if (rgba[(y * w + x) * 4 + 3]! < 48) continue;
        total += x + 0.5;
        count++;
      }
    }
    return count > 0 ? total / count : w / 2;
  };
  const localX = (x: number) => (x / w - 0.5) * drawn.w;
  const localY = (y: number) => ((y + 0.5) / h - 0.5) * drawn.h;
  return {
    muzzle: { x: localX(averageX(minY, minY + band)), y: localY(minY) },
    rear: { x: localX(averageX(maxY - band, maxY)), y: localY(maxY) },
  };
}

/** The level frame of a V2 ship's sheet, as a picture of its own. */
function levelShip(sheet: ShooterRollSheet): CanvasImageSource {
  const canvas = document.createElement('canvas');
  canvas.width = sheet.frameWidth;
  canvas.height = sheet.frameHeight;
  canvas.getContext('2d')?.drawImage(sheet.image, 0, 0);
  return canvas;
}

function generatedShooterCraftAnchors(
  source: CanvasImageSource,
  drawn: { w: number; h: number } = GENERATED_SHOOTER_PLAYER_DRAW_SIZE,
): ShooterCraftAnchors {
  try {
    const sized = source as {
      naturalWidth?: number;
      naturalHeight?: number;
      videoWidth?: number;
      videoHeight?: number;
      width?: number;
      height?: number;
    };
    const width = Math.round(sized.naturalWidth ?? sized.videoWidth ?? sized.width ?? 0);
    const height = Math.round(sized.naturalHeight ?? sized.videoHeight ?? sized.height ?? 0);
    if (width < 1 || height < 1) return fallbackShooterCraftAnchors();
    const raster = document.createElement('canvas');
    raster.width = width;
    raster.height = height;
    const ctx = raster.getContext('2d');
    if (!ctx) return fallbackShooterCraftAnchors();
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(source, 0, 0, width, height);
    return shooterCraftAnchorsFromRgba(
      ctx.getImageData(0, 0, width, height).data,
      width,
      height,
      drawn,
    );
  } catch {
    return fallbackShooterCraftAnchors();
  }
}

/** Native generated enemies point down at rest. */
export function shooterEnemyTravelRotation(vx: number, vy: number): number {
  if (Math.hypot(vx, vy) < 0.01) return 0;
  let rotation = Math.atan2(vy, vx) - Math.PI / 2;
  while (rotation > Math.PI) rotation -= Math.PI * 2;
  while (rotation < -Math.PI) rotation += Math.PI * 2;
  return rotation;
}

export function shooterBossAttackCadenceS(
  pattern: ShooterBossPattern,
  fireIntervalMs: number,
): number {
  const intervalS = Math.max(0.12, fireIntervalMs / 1000);
  return pattern === 'spiral' ? intervalS / 3 : intervalS;
}

export function shooterBossTelegraphDurationS(
  pattern: ShooterBossPattern,
  fireIntervalMs: number,
): number {
  const cadenceS = shooterBossAttackCadenceS(pattern, fireIntervalMs);
  const preferred = pattern === 'walls' ? 0.58 : pattern === 'aimed' ? 0.48 : 0.4;
  return Math.min(cadenceS * 0.72, Math.max(0.14, preferred));
}

export function shooterBossTelegraphProgress(
  fireT: number,
  pattern: ShooterBossPattern,
  fireIntervalMs: number,
): number {
  const cadenceS = shooterBossAttackCadenceS(pattern, fireIntervalMs);
  const telegraphS = shooterBossTelegraphDurationS(pattern, fireIntervalMs);
  return clamp((fireT - (cadenceS - telegraphS)) / Math.max(0.001, telegraphS), 0, 1);
}

export function shooterBackdropTravelDistance(level: {
  scroll: number;
  durationS: number;
}): number {
  return Math.max(1, level.scroll * level.durationS);
}

export function generatedShooterEnemyAtlasX(role: ShooterEnemyType): number {
  return GENERATED_SHOOTER_ENEMY_ROLES.indexOf(role) * GENERATED_SHOOTER_ENEMY_ATLAS_CELL_SIZE;
}

function hitDims(s: ResolvedSprite): { w: number; h: number } {
  return { w: Math.max(8, s.w - 4), h: Math.max(8, s.h - 4) };
}

/** What a V2 game adds: a ship that leans and rolls, and painted ground to fly
 * over. Without it the game is exactly today's shooter. A game that is played
 * while the rest of it is painted (`shooter2.openEarly`) shares these records
 * with whoever loads it: a ship or a boss that changed is flown from the next
 * level on, the ground of a level as soon as it can be. */
export interface ShooterV2Art {
  ship: ShooterRollSheet;
  /** By level role (`level1`...); a level with none keeps its backdrop. */
  flyovers: Readonly<Record<string, ShooterFlyover>>;
  /** Painted enemies, shots, pickups, blasts and boss; without it, the old ones. */
  cast?: ShooterCastArt;
  /** How each level plays, by level role; a level with none plays as the spec
   * has it. Needs `cast`. */
  stages?: Readonly<Record<string, ShooterStage>>;
  /** The weather of the boss fight, for a game with `stages`. */
  bossWeather?: WeatherKind;
  /** How large the ship and the enemies are drawn; the usual size without it. */
  sizes?: Partial<CraftSizes>;
  /** Trials: the level to begin at, 0 the first, the number of levels the boss. */
  startAt?: number;
}

export function createShooterGame(
  engine: EngineContext,
  spec: ShooterSpec,
  v2: ShooterV2Art | null = null,
): GameInstance {
  return new ShooterGame(engine, spec, v2);
}

class ShooterGame implements GameInstance {
  hud: HudState = { score: 0, lives: 3, health: 3, maxHealth: 3, keys: 0, bombs: START_BOMBS };
  result: GameResult | null = null;

  private phase: 'cards' | 'play' = 'cards';
  private levelIndex = 0; // 0..2 levels, spec.levels.length = boss
  private level!: Omit<ShooterLevel, 'waves' | 'pickups'> & {
    waves: readonly StageWave[];
    pickups: ShooterStage['pickups'];
  };
  private stage: ShooterStage | null = null;
  private mines = new MineField();
  private strikes: StrikeField | null = null;
  /** A strike lights the ground up, 1 down to 0. */
  private litT = 0;
  weather: WeatherKind | undefined;
  private backdrop!: ScrollBackdrop;
  private generatedBackdrop: Backdrop | null = null;
  /** One vertical-scroll scene for the whole game (levels vary only the seed, so
   *  layout differs but the theme stays consistent). Model-picked, else seeded. */
  private bgVariant: ScrollBackdropVariant;
  private scrollY = 0;
  private clock = 0;
  private lastWaveT = 0;
  private waveFired: boolean[] = [];
  private pickupFired: boolean[] = [];

  // pools (allocated once; BUDGET.maxActiveEntities = 24 enemies)
  private foes: Foe[] = Array.from({ length: 24 }, () => ({
    active: false,
    spawnId: 0,
    type: 'popcorn',
    path: 'dive',
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    baseX: 0,
    t: 0,
    hp: 1,
    fireRate: 0,
    fireT: 0,
    state: ST_APPROACH,
    holdY: 0,
    holdT: 0,
    holdDur: 0,
    savedVx: 0,
    savedVy: 0,
    phase: 0,
    speedMul: 1,
    flashT: 0,
    chargeSeq: 0,
    bank: 0,
    workT: 0,
  }));
  private pshots: PShot[] = Array.from({ length: 8 }, () => ({
    missile: false,
    targetKey: null,
    active: false,
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    dmg: 1,
    pierce: false,
    seq: 0,
    t: 0,
  }));
  private eshots: EShot[] = Array.from({ length: 48 }, () => ({
    active: false,
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    dmg: 1,
    t: 0,
  }));
  private picks: Pick[] = Array.from({ length: 8 }, () => ({
    active: false,
    type: 'spread',
    x: 0,
    y: 0,
    baseX: 0,
    t: 0,
  }));

  // player (center-based; 4x4 hurt box)
  private px = W / 2;
  private py = MAX_Y - 20;
  private pvx = 0;
  private fast = false;
  private fireCd = 0;
  private weaponMode: 'focus' | 'spread' = 'focus';
  private locks = new ShooterLocks();
  private targeting = false;
  private salvoCd = 0;
  private spawnSerial = 0;
  private opening = false;
  private chargeT = 0;
  private chargeReady = false;
  private glowT = 0;
  private thrustT = 0;
  private invulnT = 0;
  private spread = false;
  private rapid = false;
  private shieldUp = false;
  private chargeSeqCounter = 0;
  private animT = 0;
  private playT = 0;
  private bombFlashT = 0;
  private quakeT = 0;
  private quakeS = 1;
  private quakeSize = 0;
  private bossDefeatT = 0;
  private bossDefeatBurstT = 0;
  private bossDefeatBurstIndex = 0;
  private bossDefeatFinaleFired = false;

  // boss
  private boss: BossState | null = null;
  private pods: Pod[] = [];

  private sprites: Record<string, ResolvedSprite> = {};
  private generatedPlayerCraft!: CanvasImageSource;
  private generatedBoss: CanvasImageSource | null;
  private generatedEnemyAtlas: CanvasImageSource | null;
  private generatedBackdrops: Readonly<Record<string, CanvasImageSource>> | null;
  private playerCraftAnchors!: ShooterCraftAnchors;
  private playerShieldAura!: SilhouetteAura;
  /** The ship's drawn size in world units. */
  private craftSize!: { w: number; h: number };
  private flight: ShooterFlight | null;
  /** The pictures the ship and the boss were made of. */
  private shipFrom: CanvasImageSource | null = null;
  private bossFrom: ShooterCastArt['boss'] | null = null;
  private sizes: CraftSizes;
  /** Flown until the next level is there. */
  private bonus: BonusWaves | null = null;
  private flyover: ShooterFlyover | null = null;
  private cast: ShooterCast | null;
  private pickupSprites: Record<ShooterPickupType, ResolvedSprite>;
  private foeDims: Record<StageFoe, { w: number; h: number }>;
  private ship: ShooterRollSheet | null = null;
  private bossDims: { w: number; h: number };
  private podHit: { w: number; h: number };
  private hurt: { w: number; h: number };
  /** The ship's nine frames in one flat light colour: its shield. */
  private shieldSheet: ShooterRollSheet | null = null;

  private diff!: DifficultyScale;

  constructor(
    private engine: EngineContext,
    private spec: ShooterSpec,
    private v2: ShooterV2Art | null,
  ) {
    this.diff = difficultyScale(this.spec.difficulty);
    if (!v2 && !engine.shooterPlayerCraft) {
      throw new Error('Vertical-shooter games require a generated player craft');
    }
    this.flight = v2 ? new ShooterFlight() : null;
    this.sizes = craftSizes(v2?.sizes);
    const { sizes } = this;
    if (v2?.cast) engine.particles.soft = true;
    this.cast = this.newestCast();
    this.takeShip();
    this.generatedBoss = engine.shooterBoss;
    this.generatedEnemyAtlas = engine.shooterEnemyAtlas;
    this.generatedBackdrops = engine.shooterBackdrops;
    if (
      spec.shooterGameplayArtVersion === 1 &&
      !v2?.cast &&
      (!this.generatedBoss || !this.generatedEnemyAtlas)
    ) {
      throw new Error(
        'This vertical-shooter game requires its generated boss and complete enemy cast',
      );
    }
    this.bgVariant = pickScrollVariant(this.spec.palette, this.spec.seed, this.spec.backdrop);
    for (const role of Object.keys(ROLE_FALLBACK)) {
      this.sprites[role] = engine.sprites.byRole(role, ROLE_FALLBACK[role]!);
    }
    this.pickupSprites = {
      spread: engine.sprites.byRole('pickup_spread', 'lib:pickup_spread'),
      rapid: engine.sprites.byRole('pickup_rapid', 'lib:pickup_rapid'),
      shield: engine.sprites.byRole('pickup_shield', 'lib:pickup_shield'),
      bomb: engine.sprites.byRole('pickup_bomb', 'lib:pickup_bomb'),
    };
    const none = { minelayer: { w: 0, h: 0 }, lancer: { w: 0, h: 0 } };
    this.foeDims = this.generatedEnemyAtlas
      ? { ...GENERATED_SHOOTER_ENEMY_HIT_SIZE, ...none }
      : {
          ...none,
          popcorn: hitDims(this.sprites['popcorn']!),
          weaver: hitDims(this.sprites['weaver']!),
          tank: hitDims(this.sprites['tank']!),
          turret: hitDims(this.sprites['turret']!),
          kamikaze: hitDims(this.sprites['kamikaze']!),
        };
    this.callFleet('');
    const bossSprite = this.sprites['boss']!;
    this.bossDims = this.generatedBoss
      ? GENERATED_SHOOTER_BOSS_HIT_SIZE
      : { w: bossSprite.w - 8, h: bossSprite.h - 8 };
    this.podHit = this.cast?.hit('pod') ?? { w: 12, h: 12 };
    this.hurt = this.cast
      ? { w: V2_HURT.w * sizes.ship, h: V2_HURT.h * sizes.ship }
      : { w: 4, h: 4 };
  }

  /** The ship as it is painted now. */
  private takeShip(): void {
    const { v2 } = this;
    const from = v2?.ship.image ?? this.engine.shooterPlayerCraft;
    if (from === this.shipFrom) return;
    this.shipFrom = from;
    this.ship = v2 ? resizeRoll({ ...v2.ship }, this.sizes.ship) : null;
    this.generatedPlayerCraft = this.ship ? levelShip(this.ship) : this.engine.shooterPlayerCraft!;
    this.craftSize = this.ship
      ? { w: this.ship.frameWidth / DISPLAY_SCALE, h: this.ship.frameHeight / DISPLAY_SCALE }
      : GENERATED_SHOOTER_PLAYER_DRAW_SIZE;
    if (v2?.cast && this.ship) {
      const { image, frameWidth, frameHeight } = this.ship;
      this.shieldSheet = {
        image: flatCopy(image, frameWidth * ROLL_FRAMES, frameHeight, 1, v2.cast.glow.player),
        frameWidth,
        frameHeight,
      };
    }
    this.playerCraftAnchors = generatedShooterCraftAnchors(
      this.generatedPlayerCraft,
      this.craftSize,
    );
    this.playerShieldAura = createSilhouetteAura(
      this.generatedPlayerCraft,
      this.craftSize.w,
      this.craftSize.h,
      this.spec.palette[14] ?? '#94e7ff',
      4,
    );
  }

  /** The cast with the boss as it is painted now. */
  private newestCast(): ShooterCast | null {
    const art = this.v2?.cast;
    if (!art) return null;
    this.bossFrom = art.boss;
    return new ShooterCast(resizeCast({ ...art }, this.sizes.enemies), DISPLAY_SCALE);
  }

  /** The craft that fly from here on: a level's own, where it has any. */
  private callFleet(level: string): void {
    const { cast } = this;
    if (!cast) return;
    cast.fleet = level;
    const hit = (name: StageFoe) => (cast.has(name) ? cast.hit(name) : { w: 0, h: 0 });
    this.foeDims = {
      popcorn: hit('popcorn'),
      weaver: hit('weaver'),
      tank: hit('tank'),
      turret: hit('turret'),
      kamikaze: hit('kamikaze'),
      minelayer: hit('minelayer'),
      lancer: hit('lancer'),
    };
  }

  start(): void {
    const s = this.spec.story;
    const cards = s.intro.map((line) => ({
      title: this.spec.meta.title,
      lines: [line],
      portrait: this.engine.portrait,
      artRole: 'intro' as const,
    }));
    this.engine.cards.show(cards, () => this.enterLevel(this.v2?.startAt ?? 0));
  }

  restart(): void {
    // Pause-menu Restart: current level from its start, full health, score/lives kept.
    this.endBonus();
    if (this.isBoss()) this.enterBoss(false);
    else this.loadLevel(this.levelIndex);
    this.hud.health = this.hud.maxHealth;
  }

  private bot: FlierPilot | null = null;

  /** Plays the game by itself (see `GameInstance.pilot`). */
  pilot(): HeldButtons {
    if (this.phase !== 'play') return {};
    this.bot ??= new FlierPilot();
    const threats: FlierThing[] = [];
    const targets: FlierThing[] = [];
    for (const s of this.eshots) {
      if (!s.active) continue;
      const reach = this.cast ? (s.dmg > 1 ? 10 : 7) : 5;
      threats.push({ x: s.x, y: s.y, vx: s.vx, vy: s.vy, w: reach, h: reach });
    }
    for (const e of this.foes) {
      if (!e.active) continue;
      const foe = { x: e.x, y: e.y, vx: e.vx, vy: e.vy, ...this.foeDims[e.type] };
      threats.push(foe);
      if (e.y > (this.cast ? V2_FOE_SHOWN_Y : 0)) targets.push(foe);
      if (e.type !== 'lancer' || e.state !== ST_LANCE) continue;
      const { step, part } = lanceStep(e.workT);
      if (step !== 'warn' && step !== 'fire') continue;
      threats.push({
        x: e.x,
        y: e.y + H / 2,
        vx: 0,
        vy: 0,
        w: LANCE.half * 2,
        h: H,
        from: step === 'warn' ? (1 - part) * LANCE.warn : 0,
      });
    }
    for (const m of this.mines.mines) {
      if (!m.active) continue;
      const mine = { x: m.x, y: m.y, vx: 0, vy: 30, w: 26, h: 26 };
      threats.push(mine);
      targets.push(mine);
    }
    for (const s of this.strikes?.strikes ?? [])
      threats.push({
        x: s.x,
        y: H / 2,
        vx: 0,
        vy: 0,
        w: STRIKE_HALF * 2,
        h: H,
        from: STRIKE_WARN_S - s.t,
        until: STRIKE_WARN_S - s.t + 0.1,
      });
    const b = this.boss;
    if (b?.active) {
      const boss = { x: b.x, y: b.y, vx: 0, vy: 0, ...this.bossDims };
      threats.push(boss);
      targets.push(boss);
    }
    const style = shooterPlayStyle(this.spec);
    return this.bot.think({
      fires: 'up',
      x: this.px,
      y: this.py,
      w: this.hurt.w,
      h: this.hurt.h,
      speed: this.fast ? SPEED_HIGH : SPEED_LOW,
      drift: 0,
      bounds: { left: 14, top: 110, right: W - 14, bottom: MAX_Y - (this.flight ? V2_FLOOR : 0) },
      safe: this.untouchable(),
      threats,
      targets,
      loot: this.picks
        .filter((p) => p.active)
        .map((p) => ({ x: p.x, y: p.y, vx: 0, vy: 45, w: 12, h: 12 })),
      arm: style === 'lockOnStriker' ? 'lock' : style === 'weaponSwitch' ? 'switch' : 'charge',
      fast: this.fast,
      bombs: this.hud.bombs,
      rolls: this.flight !== null,
    });
  }

  dispose(): void {
    this.engine.music.stopSong();
  }

  private isBoss(): boolean {
    return this.levelIndex >= this.spec.levels.length;
  }

  // -------------------------------------------------------------- level flow

  private enterLevel(ix: number): void {
    this.levelIndex = ix;
    if (ix >= this.spec.levels.length) {
      this.enterBoss(true);
      return;
    }
    this.engine.music.playJingle('levelIntro');
    this.engine.cards.show(
      [
        {
          title: this.spec.levels[ix]!.name,
          lines: [this.spec.story.levelIntros[ix] ?? '...'],
          portrait: this.engine.portrait,
        },
      ],
      () => {
        this.loadLevel(ix);
        this.engine.music.playSong(this.spec.levels[ix]!.musicSong, this.levelTrack(ix));
        this.phase = 'play';
      },
    );
  }

  /** The recording a V2 level asks for: its own. */
  private levelTrack(ix: number): RecordedTrackName | undefined {
    return this.v2 ? (['level1', 'level2', 'level3'] as const)[ix] : undefined;
  }

  private loadLevel(ix: number): void {
    this.takeShip();
    const role = `level${ix + 1}`;
    this.stage = (this.cast && this.v2?.stages?.[role]) || null;
    const level = this.stage ? { ...this.spec.levels[ix]!, ...this.stage } : this.spec.levels[ix]!;
    this.level = level;
    this.callFleet(role);
    this.weather = this.stage?.weather;
    this.strikes = this.stage?.strikes
      ? new StrikeField(this.stage.strikes, level.durationS, () => this.engine.rng.next())
      : null;
    this.flyover = this.v2?.flyovers[`level${ix + 1}`] ?? null;
    const generatedBackdrop = this.generatedBackdrops?.[`level${ix + 1}`];
    const usesGeneratedPresentation = this.spec.shooterGameplayArtVersion === 1;
    this.backdrop = makeScrollBackdrop(
      this.spec.palette,
      this.spec.seed + ix * 101,
      usesGeneratedPresentation ? shooterGeneratedAtmosphere(this.spec.backdrop) : this.bgVariant,
      { transparent: Boolean(generatedBackdrop) },
    );
    this.generatedBackdrop = generatedBackdrop
      ? makeGeneratedBackdrop(generatedBackdrop, W, H, {
          panAcrossDistance: shooterBackdropTravelDistance(level),
          panAxis: 'vertical',
        })
      : null;
    this.scrollY = 0;
    this.clock = 0;
    this.lastWaveT = 0;
    this.waveFired = level.waves.map(() => false);
    this.pickupFired = level.pickups.map(() => false);
    this.clearPools();
    this.boss = null;
    this.pods = [];
    this.hud.boss = undefined;
    this.spawnPlayer();
    this.engine.camera.snap(0, 0);
  }

  private enterBoss(withCard: boolean): void {
    this.levelIndex = this.spec.levels.length;
    this.flyover = this.v2?.cast?.bossGround ?? null;
    this.stage = null;
    this.strikes = null;
    if (this.v2?.stages) this.weather = this.v2.bossWeather;
    this.callFleet('');
    const build = () => {
      this.buildBoss();
      this.engine.music.playSong('boss');
      this.phase = 'play';
    };
    if (withCard) {
      const boss = this.v2?.cast?.boss;
      this.engine.cards.show(
        [
          {
            title: this.spec.boss.name,
            lines: [this.spec.story.bossIntro],
            // The boss speaks on its own card, so it is what is seen beside the words.
            portrait: boss ? bossFace(boss, CARD_PORTRAIT) : this.engine.portrait,
            artRole: 'boss',
          },
        ],
        build,
      );
    } else build();
  }

  private buildBoss(): void {
    this.takeShip();
    if (this.v2?.cast && this.v2.cast.boss !== this.bossFrom) {
      this.cast = this.newestCast();
      this.callFleet('');
    }
    const generatedBackdrop = this.generatedBackdrops?.boss;
    const usesGeneratedPresentation = this.spec.shooterGameplayArtVersion === 1;
    this.backdrop = makeScrollBackdrop(
      this.spec.palette,
      this.spec.seed + 777,
      usesGeneratedPresentation ? shooterGeneratedAtmosphere(this.spec.backdrop) : this.bgVariant,
      { transparent: Boolean(generatedBackdrop) },
    );
    this.clearPools();
    this.spawnPlayer();
    const b = this.spec.boss;
    const hp = this.cast ? Math.round(b.hp * V2_BOSS_HP) : b.hp;
    this.scrollY = this.flyover ? 0 : this.scrollY;
    this.boss = {
      active: true,
      x: W / 2,
      y: this.bossStartY(),
      t: 0,
      hp,
      maxHp: hp,
      phaseIx: 0,
      entranceT: 0,
      fireT: 0,
      burstLeft: 0,
      burstT: 0,
      spiralAngle: 0,
      flashT: 0,
      chargeSeq: 0,
      telegraphPrepared: false,
      telegraphAimAngle: Math.PI / 2,
      telegraphTargetX: this.px,
      telegraphTargetY: this.py,
      telegraphGapX: W / 2 - 24,
      swayT: 0,
    };
    this.generatedBackdrop = generatedBackdrop
      ? makeGeneratedBackdrop(generatedBackdrop, W, H, {
          panAcrossDistance: 1200,
          panAxis: 'vertical',
        })
      : null;
    const bossSprite = this.sprites['boss']!;
    const bossVisualWidth = this.generatedBoss ? GENERATED_SHOOTER_BOSS_DRAW_SIZE.w : bossSprite.w;
    this.pods = [];
    for (let i = 0; i < b.pods; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const rank = Math.floor(i / 2) + 1;
      this.pods.push({
        alive: true,
        hp: b.podHp,
        ox: this.cast
          ? side * this.castPodX(65, rank - 1)
          : side * (bossVisualWidth / 2 + 8 + (rank - 1) * 24),
        oy: this.cast ? 34 + (rank - 1) * 38 : 8 + (rank - 1) * 10,
        fireT: i * 0.4,
        flashT: 0,
        chargeSeq: 0,
      });
    }
    this.hud.boss = { hp, maxHp: hp, name: b.name };
    this.engine.camera.snap(0, 0);
  }

  /** Where the boss waits, above the screen. */
  private bossStartY(): number {
    return this.cast ? -this.cast.boss.h / 2 - 12 : -60;
  }

  /** How far from the middle of a painted boss a pod keeps, from the distance
   * the old, narrower boss had it at. */
  private castPodX(distance: number, rank: number): number {
    const wing = this.cast!.boss.w / GENERATED_SHOOTER_BOSS_DRAW_SIZE.w;
    return Math.min(W / 2 - V2_BOSS_SWAY - 20, distance * wing * 0.58 + rank * 30);
  }

  private clearPools(): void {
    for (const f of this.foes) f.active = false;
    for (const p of this.pshots) p.active = false;
    for (const s of this.eshots) s.active = false;
    for (const p of this.picks) p.active = false;
    this.mines.clear();
    this.strikes?.clear();
    this.litT = 0;
    this.cast?.clearBlasts();
  }

  private spawnPlayer(): void {
    this.px = W / 2;
    this.py = MAX_Y - 20 - (this.flight ? V2_FLOOR : 0);
    this.pvx = 0;
    this.fireCd = 0;
    this.chargeT = 0;
    this.chargeReady = false;
    this.invulnT = 0;
    this.flight?.reset();
    this.locks.clear();
    this.targeting = false;
    this.salvoCd = 0;
    this.weaponMode = 'focus';
    this.opening = false;
    this.updateWeaponHud();
  }

  // ----------------------------------------------------------------- update

  update(dt: number, input: InputSnapshot): void {
    if (this.phase !== 'play') return;
    if (!this.bonus) this.playT += dt;
    this.animT += dt;
    this.bombFlashT = Math.max(0, this.bombFlashT - dt);
    this.cast?.step(dt);
    this.quakeT = Math.max(0, this.quakeT - dt);
    this.scrollY += (this.isBoss() ? 40 : this.level.scroll) * dt;
    this.takeGround();

    if (this.bossDefeatT > 0) {
      this.updateBossDefeat(dt);
      return;
    }

    this.updatePlayer(dt, input);
    if (this.phase !== 'play') return;
    if (this.bonus) this.updateBonus(dt, this.bonus);
    else if (!this.isBoss()) this.updateTimeline(dt);
    if (this.phase !== 'play') return;
    this.updateFoes(dt);
    if (this.phase !== 'play') return;
    if (this.stage) this.updateHazards(dt);
    if (this.phase !== 'play') return;
    if (this.boss) this.updateBoss(dt);
    if (this.phase !== 'play') return;
    this.updatePlayerShots(dt);
    if (this.phase !== 'play') return;
    this.updateEnemyShots(dt);
    if (this.phase !== 'play') return;
    this.updatePickups(dt);
    this.updateWeaponHud();
    if (!this.isBoss() && !this.bonus) this.checkLevelEnd();
  }

  /** How far the ground has moved, in canvas pixels. */
  private travel({ width, height, loops }: ShooterFlyover): number {
    if (loops) return this.scrollY * DISPLAY_SCALE * 1.4;
    // Time flown, not the wave clock: that one steps back after a lost life.
    const flown = this.scrollY / Math.max(1, this.level.scroll);
    const ground = { width, height };
    return flyoverTravel(ground, W * DISPLAY_SCALE, H * DISPLAY_SCALE, flown, this.level.durationS);
  }

  /** More of the level's ground was painted while it is flown over. */
  private takeGround(): void {
    const { flyover } = this;
    if (!flyover?.painted || this.isBoss()) return;
    const next = this.v2?.flyovers[`level${this.levelIndex + 1}`];
    if (!next || next === flyover) return;
    const view = [W * DISPLAY_SCALE, H * DISPLAY_SCALE] as const;
    if (carriesOn(flyover, next, ...view, this.travel(flyover))) this.flyover = next;
  }

  /** Shakes the screen. A painted world shakes behind a steady score bar, and
   * has ground to show past its edges. */
  private quake(ms: number, strength: number): void {
    if (!this.cast) {
      this.engine.shake(ms, strength);
      return;
    }
    if (strength < this.quakeSize * (this.quakeT / this.quakeS)) return;
    this.quakeS = ms / 1000;
    this.quakeT = this.quakeS;
    this.quakeSize = strength * this.engine.renderer.juice;
  }

  private startRoll(dir: number): void {
    this.engine.sfx.play('jump');
    this.engine.particles.burst(this.px - dir * 14, this.py + 4, 8, {
      color: this.spec.palette[15],
      speed: 70,
      life: 0.28,
      gravity: 0,
      angle: dir > 0 ? Math.PI : 0,
      spread: 0.9,
    });
  }

  /** Whether shots and enemies pass the ship by now: after a hit, or rolling. */
  private untouchable(): boolean {
    return this.bonus !== null || this.invulnT > 0 || (this.flight?.rolling ?? 0) !== 0;
  }

  private playerCraftBank(): number {
    // A V2 ship leans by turning over, not by swinging on the screen.
    if (this.flight) return 0;
    return clamp(this.pvx / SPEED_HIGH, -1, 1) * 0.14;
  }

  private playerCraftAnchorAt(anchor: { x: number; y: number }): { x: number; y: number } {
    const bank = this.playerCraftBank();
    const cos = Math.cos(bank);
    const sin = Math.sin(bank);
    return {
      x: this.px + anchor.x * cos - anchor.y * sin,
      y: this.py + anchor.x * sin + anchor.y * cos,
    };
  }

  private playerMuzzleAt(): { x: number; y: number } {
    return this.playerCraftAnchorAt(this.playerCraftAnchors.muzzle);
  }

  private playerRearAt(): { x: number; y: number } {
    return this.playerCraftAnchorAt(this.playerCraftAnchors.rear);
  }

  private updatePlayer(dt: number, input: InputSnapshot): void {
    // d-pad move, clamped to the screen
    const ax = (input.LEFT.held ? -1 : 0) + (input.RIGHT.held ? 1 : 0);
    const ay = (input.UP.held ? -1 : 0) + (input.DOWN.held ? 1 : 0);
    const style = shooterPlayStyle(this.spec);
    const committed = style !== 'weaponSwitch' && input.X.held;
    const speed = (this.fast ? SPEED_HIGH : SPEED_LOW) * (committed ? 0.65 : 1);
    this.salvoCd = Math.max(0, this.salvoCd - dt);
    if (style === 'weaponSwitch' && input.X.pressed) {
      this.weaponMode = this.weaponMode === 'focus' ? 'spread' : 'focus';
      this.engine.sfx.play('uiSelect');
    }
    const norm = ax !== 0 && ay !== 0 ? 0.7071 : 1;
    if (this.flight) {
      const rolled = this.flight.step(dt, input);
      if (rolled) this.startRoll(rolled);
    }
    const rolling = (this.flight?.rolling ?? 0) !== 0;
    this.pvx = rolling ? this.flight!.rollSpeed : ax * speed * norm;
    this.px = clamp(this.px + this.pvx * dt, 10, W - 10);
    this.py = clamp(this.py + ay * speed * norm * dt, MIN_Y, MAX_Y - (this.flight ? V2_FLOOR : 0));

    // engine thruster puffs
    this.thrustT += dt;
    if (this.thrustT >= 0.07) {
      this.thrustT = 0;
      const rear = this.playerRearAt();
      this.engine.particles.burst(rear.x, rear.y, this.fast ? 2 : 1, {
        color: this.spec.palette[12],
        speed: 30,
        life: 0.22,
        gravity: 90,
        size: 2,
        angle: Math.PI / 2,
        spread: 0.6,
      });
    }

    // A: speed toggle
    if (input.A.pressed) {
      this.fast = !this.fast;
      this.engine.sfx.play('jump');
      this.engine.particles.burst(this.px, this.py + 6, 6, {
        color: this.spec.palette[this.fast ? 14 : 4],
        speed: 60,
        life: 0.3,
        gravity: 0,
      });
    }

    // Y: autofire
    this.fireCd = Math.max(0, this.fireCd - dt);
    if (input.Y.held && !committed && !rolling && this.fireCd <= 0) {
      const muzzle = this.playerMuzzleAt();
      if (this.fireNormalShot(muzzle.x, muzzle.y, 0, -PLAYER_SHOT_SPEED)) {
        if (style === 'weaponSwitch' ? this.weaponMode === 'spread' : this.spread) {
          const spreadSpeed = style === 'weaponSwitch' ? 120 : 70;
          this.fireNormalShot(muzzle.x - 5, muzzle.y + 2, -spreadSpeed, -PLAYER_SHOT_SPEED * 0.92);
          this.fireNormalShot(muzzle.x + 5, muzzle.y + 2, spreadSpeed, -PLAYER_SHOT_SPEED * 0.92);
        }
        this.fireCd =
          1 /
          (style === 'weaponSwitch' && this.weaponMode === 'spread'
            ? this.rapid
              ? 7
              : 5
            : this.rapid
              ? RAPID_RATE
              : FIRE_RATE);
        this.engine.sfx.play('shoot');
      }
    }

    // X: charge shot (hold >= 0.8s, release to fire a big piercing bolt)
    if (style === 'chargeSpecialist' && input.X.held) {
      this.chargeT += dt;
      if (this.chargeT >= CHARGE_TIME && !this.chargeReady) {
        this.chargeReady = true;
        this.engine.sfx.play('powerup');
      }
      this.glowT += dt;
      if (this.glowT >= 0.05) {
        this.glowT = 0;
        const muzzle = this.playerMuzzleAt();
        this.engine.particles.burst(muzzle.x, muzzle.y, this.chargeReady ? 2 : 1, {
          color: this.spec.palette[this.chargeReady ? 15 : 7],
          speed: 26,
          life: 0.25,
          gravity: -70,
          size: this.chargeReady ? 3 : 2,
        });
      }
    } else if (this.chargeT > 0) {
      if (this.chargeT >= CHARGE_TIME) {
        this.chargeSeqCounter++;
        const muzzle = this.playerMuzzleAt();
        if (this.fireChargeShot(muzzle.x, muzzle.y, 0, -CHARGE_SHOT_SPEED)) {
          this.engine.sfx.play('shoot');
          this.quake(80, 1);
          this.engine.particles.burst(muzzle.x, muzzle.y - 2, 10, {
            color: this.spec.palette[15],
            speed: 90,
            life: 0.3,
            gravity: 0,
          });
        }
      } else {
        this.engine.particles.burst(this.px, this.py - 8, 3, {
          color: this.spec.palette[3],
          speed: 30,
          life: 0.2,
          gravity: 0,
        });
      }
      this.chargeT = 0;
      this.chargeReady = false;
    }

    if (style === 'lockOnStriker') {
      if (input.X.held && this.salvoCd <= 0 && !this.pshots.some((p) => p.active && p.missile)) {
        this.targeting = true;
        const before = this.locks.keys.length;
        this.locks.update(dt, this.targets(), this.px, this.py);
        if (this.locks.keys.length > before) this.engine.sfx.play('uiMove');
      } else if (!input.X.held && this.targeting) {
        const muzzle = this.playerMuzzleAt();
        let launched = 0;
        for (const [index, key] of this.locks.keys.entries()) {
          if (!this.targets().some((target) => target.key === key)) continue;
          if (
            this.claimPShot(
              muzzle.x,
              muzzle.y,
              (index % 2 ? 1 : -1) * (70 + index * 15),
              -160,
              3,
              false,
              0,
              key,
            )
          )
            launched++;
        }
        if (launched) {
          this.engine.sfx.play('shoot');
          this.salvoCd = 0.65;
        }
        this.targeting = false;
        this.locks.clear();
      }
    }
    this.updateWeaponHud();

    // B: bomb
    if (input.B.pressed && this.hud.bombs > 0) this.detonateBomb();

    this.invulnT = Math.max(0, this.invulnT - dt);
  }

  private targets(): ShooterTarget[] {
    const targets: ShooterTarget[] = this.foes
      .filter((f) => f.active && f.y > 8 && f.y < H - 8)
      .map((f) => ({ key: `foe:${f.spawnId}`, x: f.x, y: f.y }));
    const boss = this.boss;
    if (boss?.active && boss.entranceT >= BOSS_ENTRANCE_S) {
      targets.push({ key: 'boss', x: boss.x, y: boss.y + (this.cast?.boss.core.y ?? 0) });
      for (const [index, pod] of this.pods.entries()) {
        if (pod.alive)
          targets.push({ key: `pod:${index}`, x: boss.x + pod.ox, y: boss.y + pod.oy });
      }
    }
    return targets;
  }

  private updateWeaponHud(): void {
    const opening = this.opening && this.boss?.active;
    const x = this.engine.renderer.button('X');
    switch (shooterPlayStyle(this.spec)) {
      case 'weaponSwitch':
        this.hud.mechanic = {
          label: this.weaponMode === 'focus' ? 'FOCUS' : 'SPREAD',
          value: opening ? 'CORE OPEN' : `${x} SWITCH`,
        };
        break;
      case 'chargeSpecialist':
        this.hud.mechanic = {
          label: 'CHARGE',
          value: this.chargeReady ? 'RELEASE!' : opening ? 'CORE EXPOSED' : `HOLD ${x}`,
          progress: Math.min(1, this.chargeT / CHARGE_TIME),
        };
        break;
      case 'lockOnStriker': {
        const flying = this.pshots.some((p) => p.active && p.missile);
        this.hud.mechanic = {
          label: `LOCK ${this.locks.keys.length}/4`,
          value: flying
            ? 'SALVO AWAY'
            : this.salvoCd > 0
              ? 'RELOADING'
              : this.targeting
                ? this.locks.keys.length
                  ? 'RELEASE!'
                  : 'ACQUIRING'
                : opening
                  ? 'PODS EXPOSED'
                  : `HOLD ${x}`,
          progress: this.locks.keys.length / 4 + this.locks.progress / SHOOTER_LOCK_TIME_S / 4,
        };
        break;
      }
    }
  }

  private drawTargetLocks(): void {
    if (!this.targeting) return;
    const ctx = this.engine.renderer.ctx;
    ctx.save();
    ctx.fillStyle = this.spec.palette[14] ?? '#8df5e5';
    ctx.globalAlpha = 0.4;
    for (let distance = 28; distance <= 248; distance += 18) {
      const half = Math.min(160, 50 + distance * 0.55);
      for (const side of [-1, 1])
        ctx.fillRect(Math.round(this.px + side * half), Math.round(this.py - distance), 2, 2);
    }
    ctx.globalAlpha = 1;
    for (const target of this.targets()) {
      const count = this.locks.keys.filter((key) => key === target.key).length;
      if (!count) continue;
      const radius = (this.cast ? 20 : 12) + Math.round(Math.sin(this.animT * 12));
      for (const dx of [-1, 1])
        for (const dy of [-1, 1]) {
          const x = Math.round(target.x + dx * radius),
            y = Math.round(target.y + dy * radius);
          ctx.fillRect(x - (dx > 0 ? 4 : 0), y, 5, 1);
          ctx.fillRect(x, y - (dy > 0 ? 4 : 0), 1, 5);
        }
      for (let i = 0; i < count; i++)
        ctx.fillRect(Math.round(target.x - count * 2 + i * 4), Math.round(target.y - 17), 2, 2);
    }
    ctx.restore();
  }

  private detonateBomb(): void {
    this.hud.bombs--;
    this.bombFlashT = 0.45;
    // clear every enemy bullet
    for (const s of this.eshots) {
      if (!s.active) continue;
      s.active = false;
      this.engine.particles.burst(s.x, s.y, 2, {
        color: this.spec.palette[14],
        speed: 50,
        life: 0.3,
        gravity: 0,
      });
    }
    // 3 damage to every enemy on screen
    for (const e of this.foes) {
      if (!e.active) continue;
      e.hp -= BOMB_DMG;
      e.flashT = 0.15;
      this.engine.particles.burst(e.x, e.y, 4, {
        color: this.spec.palette[11],
        speed: 70,
        life: 0.35,
      });
      if (e.hp <= 0) this.killFoe(e);
    }
    for (const mine of this.mines.mines) if (mine.active) this.mines.hit(mine, BOMB_DMG);
    const b = this.boss;
    if (b && b.active && b.entranceT >= BOSS_ENTRANCE_S) {
      b.hp -= BOMB_DMG;
      b.flashT = 0.15;
      this.hud.score += this.spec.scoring.events.bossHit;
      for (const pod of this.pods) {
        if (!pod.alive) continue;
        pod.hp -= BOMB_DMG;
        pod.flashT = 0.15;
        if (pod.hp <= 0) this.killPod(pod, b);
      }
    }
    this.engine.sfx.play('hit');
    this.quake(400, 5);
    this.engine.hitStop(60);
    this.engine.particles.burst(this.px, this.py - 20, 24, {
      color: this.spec.palette[12],
      speed: 190,
      life: 0.6,
      gravity: 0,
      size: 3,
    });
  }

  // ------------------------------------------------------------- wave timeline

  private updateTimeline(dt: number): void {
    this.clock += dt;
    const level = this.level;
    for (let i = 0; i < level.waves.length; i++) {
      if (this.waveFired[i]) continue;
      const w = level.waves[i]!;
      if (this.clock >= w.t) {
        this.waveFired[i] = true;
        this.lastWaveT = Math.max(this.lastWaveT, w.t);
        this.spawnWave(w);
      }
    }
    for (let i = 0; i < level.pickups.length; i++) {
      if (this.pickupFired[i]) continue;
      const p = level.pickups[i]!;
      if (this.clock >= p.t) {
        this.pickupFired[i] = true;
        this.spawnPickup(p.type, p.x);
      }
    }
  }

  /** A V2 mine layer or lancer comes in its own way, not in a formation. */
  private spawnSpecial(w: StageWave, side: number): void {
    const pace = this.stage?.pace ?? 1;
    for (let i = 0; i < w.count; i++) {
      const e = this.claimFoe();
      if (!e) return;
      const layer = w.enemyType === 'minelayer';
      const { h } = this.cast!.size(w.enemyType);
      const from = i % 2 === 0 ? side : -side;
      const place = (i - (w.count - 1) / 2) * LANCER_GAP;
      Object.assign(e, {
        spawnId: ++this.spawnSerial,
        type: w.enemyType,
        path: w.path,
        x: layer ? W / 2 - from * (W / 2 + 34) : W / 2 + place,
        y: layer ? 58 + i * 46 : -h / 2 - 4,
        vx: layer ? from * LAYER_SPEED * pace : 0,
        vy: layer ? 0 : 80 * pace,
        baseX: 0,
        t: 0,
        hp: Math.max(1, Math.round(w.hp * this.diff.hp)),
        fireRate: 0,
        fireT: 0,
        state: ST_APPROACH,
        holdY: -9999,
        holdT: 0,
        holdDur: 0,
        phase: 0,
        speedMul: pace,
        flashT: 0,
        chargeSeq: 0,
        bank: 0,
        workT: layer ? LAYER_DROP_S * 0.4 : -i * LANCER_TURN_S,
      } satisfies Partial<Foe>);
    }
  }

  private spawnWave(w: StageWave): void {
    const rng = this.engine.rng;
    if (w.enemyType === 'minelayer' || w.enemyType === 'lancer') {
      if (this.cast?.has(w.enemyType)) this.spawnSpecial(w, rng.chance(0.5) ? 1 : -1);
      return;
    }
    const sweepDir = rng.chance(0.5) ? 1 : -1;
    const preferredCenterX =
      w.path === 'sweep' ? (sweepDir > 0 ? 80 : W - 80) : rng.range(120, W - 120);
    let centerX = planShooterWaveCenterX(w, w.centerX ?? preferredCenterX);
    if (centerX === null) return;
    const offsets = shooterFormationOffsets(w);
    const castSize = this.cast?.size(w.enemyType);
    if (castSize) {
      // Larger craft keep a wider formation, still wholly on the screen.
      const { width } = shooterFormationBounds(w);
      const room = W - 2 * SHOOTER_SPAWN_MARGIN_PX;
      const spread = castFormationSpread(castSize.w, castSize.h, width, room);
      for (const offset of offsets) {
        offset.x *= spread.x;
        offset.y *= spread.y;
      }
      const half = (width * spread.x) / 2 + SHOOTER_SPAWN_MARGIN_PX;
      centerX = clamp(centerX, Math.min(half, W / 2), Math.max(W - half, W / 2));
    }
    for (let i = 0; i < w.count; i++) {
      const e = this.claimFoe();
      if (!e) break; // budget: skip spawns beyond the 24-entity cap
      const { x: ox, y: oy } = offsets[i]!;
      e.spawnId = ++this.spawnSerial;
      e.type = w.enemyType;
      e.path = w.path;
      e.x = centerX + ox;
      e.y = (castSize ? -castSize.h / 2 - 4 : -16) + oy;
      e.bank = 0;
      e.baseX = e.x;
      e.t = 0;
      e.hp = Math.max(1, Math.round(w.hp * this.diff.hp));
      e.fireRate = w.fireRate * this.diff.fire;
      e.fireT = -rng.range(0, 0.8); // stagger the first volley
      e.state = ST_APPROACH;
      e.holdT = 0;
      e.phase = rng.range(0, Math.PI * 2);
      e.flashT = 0;
      e.chargeSeq = 0;
      e.speedMul =
        (e.type === 'popcorn' ? 1.2 : e.type === 'tank' ? 0.6 : 1) * (this.stage?.pace ?? 1);
      switch (w.path) {
        case 'dive':
          e.vx = 0;
          e.vy = 70 * e.speedMul;
          break;
        case 'sweep':
          e.vx = sweepDir * 65 * e.speedMul;
          e.vy = 55 * e.speedMul;
          break;
        case 'sine':
          e.vx = 0;
          e.vy = 55 * e.speedMul;
          break;
        case 'hold':
          e.vx = 0;
          e.vy = 70 * e.speedMul;
          break;
      }
      // hold points: 'hold' path parks around y~90; turrets pause even on other paths
      if (w.path === 'hold') {
        e.holdY = 90 + rng.range(-14, 14);
        e.holdDur = 4;
      } else if (e.type === 'turret') {
        e.holdY = rng.range(60, 120);
        e.holdDur = 1.5;
      } else {
        e.holdY = -9999; // never triggers
        e.holdDur = 0;
      }
    }
  }

  private claimFoe(): Foe | null {
    for (const e of this.foes)
      if (!e.active) {
        e.active = true;
        return e;
      }
    return null;
  }

  private spawnPickup(type: ShooterPickupType, authoredX?: number): void {
    for (const p of this.picks) {
      if (p.active) continue;
      p.active = true;
      p.type = type;
      p.baseX = clamp(authoredX ?? this.engine.rng.range(50, W - 50), 40, W - 40);
      p.x = p.baseX;
      p.y = -10;
      p.t = 0;
      return;
    }
  }

  // ---------------------------------------------------------------- enemies

  private updateFoes(dt: number): void {
    for (const e of this.foes) {
      if (!e.active) continue;
      const prevT = e.t;
      const prevX = e.x;
      e.t += dt;
      e.flashT = Math.max(0, e.flashT - dt);

      // kamikaze: below the trigger line, accelerate at the player
      if (e.type === 'kamikaze' && e.state === ST_APPROACH && e.y > KAMIKAZE_TRIGGER_Y) {
        e.state = ST_HOMING;
      }

      if (e.type === 'minelayer') this.flyLayer(e, dt);
      else if (e.type === 'lancer') this.flyLancer(e, dt);
      else if (e.state === ST_HOLD) {
        e.holdT += dt;
        if (e.holdT >= e.holdDur) {
          e.state = ST_LEAVE;
          if (e.path === 'hold') {
            e.vx = 0;
            e.vy = 90 * e.speedMul;
          } else {
            e.vx = e.savedVx;
            e.vy = e.savedVy;
          }
        }
      } else if (e.state === ST_HOMING) {
        const dx = this.px - e.x;
        const dy = this.py - e.y;
        const len = Math.max(1, Math.hypot(dx, dy));
        e.vx += (dx / len) * 240 * dt;
        e.vy += (dy / len) * 240 * dt;
        const sp = Math.hypot(e.vx, e.vy);
        const max = 220 * e.speedMul;
        if (sp > max) {
          e.vx = (e.vx / sp) * max;
          e.vy = (e.vy / sp) * max;
        }
        e.x += e.vx * dt;
        e.y += e.vy * dt;
      } else {
        // approach / leave movement
        if (e.path === 'sine' && e.state === ST_APPROACH) {
          e.x = e.baseX + Math.sin(e.t * 2.4 + e.phase) * 42;
          e.y += e.vy * dt;
        } else {
          e.x += e.vx * dt;
          e.y += e.vy * dt;
        }
        // weaver: extra wobble on any path (bounded incremental offset — no drift)
        if (e.type === 'weaver') {
          e.x += (Math.sin(e.t * 6 + e.phase) - Math.sin(prevT * 6 + e.phase)) * 14;
        }
        // reach the hold point?
        if (e.state === ST_APPROACH && e.y >= e.holdY && e.holdDur > 0) {
          e.state = ST_HOLD;
          e.holdT = 0;
          e.savedVx = e.vx;
          e.savedVy = e.vy;
        }
      }

      if (this.cast)
        e.bank +=
          (clamp((e.x - prevX) / Math.max(0.001, dt) / 130, -1, 1) - e.bank) * Math.min(1, dt * 9);

      // fire aimed shots at the player
      if (e.fireRate > 0) {
        const onScreen = e.y > 12 && e.y < 264 && e.x > 8 && e.x < W - 8;
        const gated = (e.type === 'turret' || e.path === 'hold') && e.state !== ST_HOLD;
        if (onScreen && !gated) {
          e.fireT += dt;
          const interval = 1 / e.fireRate;
          if (e.fireT >= interval) {
            e.fireT -= interval;
            this.fireEnemyAimed(
              e.x,
              e.y + this.foeMuzzle(e.type),
              ENEMY_SHOT_SPEED * (this.stage?.pace ?? 1),
              e.type === 'tank' ? 2 : 1,
              e.type === 'turret' ? this.stage?.volley : 1,
            );
            this.engine.sfx.play('shoot');
          }
        }
      }

      // off-screen culling (below / sides; spawns above are still inbound)
      if (e.y > H + (this.cast ? 40 : 28) || e.x < -48 || e.x > W + 48) {
        e.active = false;
        continue;
      }

      // contact with the player
      const d = this.foeDims[e.type];
      if (
        (this.bonus || !this.untouchable()) &&
        this.overlap(e.x, e.y, d.w, d.h, this.px, this.py, this.hurt.w, this.hurt.h)
      ) {
        if (this.bonus) {
          this.killFoe(e);
          continue;
        }
        this.hurtPlayer(1);
        if (e.type === 'popcorn' || e.type === 'weaver') {
          e.active = false;
          this.cast?.blast(e.x, e.y, 50, 0, 5, e.type);
          this.engine.particles.burst(e.x, e.y, 8, {
            color: this.spec.palette[8],
            speed: 80,
            life: 0.4,
          });
        }
        if (this.phase !== 'play') return;
      }
    }
  }

  /** Across the screen and out, a mine dropped every so often. */
  private flyLayer(e: Foe, dt: number): void {
    e.x += e.vx * dt;
    e.y += Math.sin(e.t * 2) * 5 * dt;
    e.workT += dt;
    if (e.workT < LAYER_DROP_S) return;
    e.workT -= LAYER_DROP_S;
    if (e.x < 26 || e.x > W - 26) return;
    this.mines.drop(e.x, e.y + 6);
    this.engine.sfx.play('uiMove');
  }

  /** Down to its place, then rounds of follow, warn and fire, then away. */
  private flyLancer(e: Foe, dt: number): void {
    if (e.state === ST_APPROACH) {
      e.y += e.vy * dt;
      if (e.y >= LANCER_Y) e.state = ST_LANCE;
      return;
    }
    if (e.state === ST_LEAVE) {
      e.vy += 160 * dt;
      e.y += e.vy * dt;
      return;
    }
    const before = lanceStep(e.workT).step;
    e.workT += dt;
    const { step } = lanceStep(e.workT);
    if (step === 'done') {
      e.state = ST_LEAVE;
      e.vy = 20;
      return;
    }
    if (step === 'follow') {
      let at = this.px;
      const other = this.foes.find(
        (f) => f !== e && f.active && f.state === ST_LANCE && f.spawnId < e.spawnId,
      );
      if (other && Math.abs(at - other.x) < LANCER_NEAR)
        at = other.x + (e.x < other.x ? -LANCER_NEAR : LANCER_NEAR);
      at = clamp(at, 24, W - 24);
      e.x += clamp(at - e.x, -LANCER_SPEED * e.speedMul * dt, LANCER_SPEED * e.speedMul * dt);
    } else if (step === 'fire') {
      if (before !== 'fire') {
        this.engine.sfx.play('hit');
        this.quake(200, 1.6);
      }
      const reach = LANCE.half + this.hurt.w / 2;
      if (this.py > e.y && Math.abs(this.px - e.x) < reach) this.hurtPlayer(1);
      for (const mine of this.mines.mines)
        if (mine.active && mine.y > e.y && Math.abs(mine.x - e.x) < 16) this.mines.hit(mine, 9);
    }
  }

  // ---------------------------------------------------------------- hazards

  /** Mines and lightning: what a V2 level's own place throws in. */
  private updateHazards(dt: number): void {
    this.litT = Math.max(0, this.litT - dt * 2.6);
    for (const mine of this.mines.step(dt, this.px, this.py, H)) {
      this.breakMine(mine);
      if (this.phase !== 'play') return;
    }
    for (const mine of this.mines.mines) {
      if (!mine.active || this.untouchable()) continue;
      if (!this.overlap(mine.x, mine.y, 16, 16, this.px, this.py, this.hurt.w, this.hurt.h))
        continue;
      mine.active = false;
      this.cast!.blast(mine.x, mine.y, 70, 0, 5, 'mine');
      this.hurtPlayer(1);
      if (this.phase !== 'play') return;
    }
    for (const strike of this.strikes?.step(dt, this.clock, this.px, W) ?? []) {
      this.litT = 1;
      this.engine.sfx.play('hit');
      this.quake(260, 3);
      for (const e of this.foes)
        if (
          e.active &&
          e.y > 0 &&
          Math.abs(e.x - strike.x) < STRIKE_HALF + this.foeDims[e.type].w / 2
        )
          this.wound(e, STRIKE_DMG);
      for (const mine of this.mines.mines)
        if (mine.active && Math.abs(mine.x - strike.x) < STRIKE_HALF + 10) this.mines.hit(mine, 9);
      if (Math.abs(this.px - strike.x) < STRIKE_HALF - 2 + this.hurt.w / 2) this.hurtPlayer(1);
      if (this.phase !== 'play') return;
    }
  }

  /** A mine goes off: one that was shot takes what is near it along, one that
   * was left alone throws a ring of shots. */
  private breakMine(mine: Mine): void {
    this.cast!.blast(mine.x, mine.y, mine.shot ? MINE_BLAST * 2 : 60, 0, 5, 'mine');
    this.engine.sfx.play('hit');
    if (!mine.shot) {
      const speed = MINE_SHOT_SPEED * (this.stage?.pace ?? 1);
      for (let n = 0; n < MINE_RING; n++) {
        const angle = ((n + 0.5) / MINE_RING) * Math.PI * 2;
        this.fireEnemyShot(mine.x, mine.y, Math.cos(angle) * speed, Math.sin(angle) * speed, 1);
      }
      return;
    }
    this.quake(120, 1.6);
    this.mines.chain(mine.x, mine.y);
    for (const shot of this.eshots)
      if (shot.active && Math.hypot(shot.x - mine.x, shot.y - mine.y) < MINE_BLAST)
        shot.active = false;
    for (const e of this.foes)
      if (
        e.active &&
        Math.hypot(e.x - mine.x, e.y - mine.y) < MINE_BLAST + this.foeDims[e.type].w / 2
      )
        this.wound(e, MINE_DMG);
  }

  private wound(e: Foe, damage: number): void {
    e.hp -= damage;
    e.flashT = 0.1;
    if (e.hp <= 0) this.killFoe(e);
  }

  private killFoe(e: Foe): void {
    e.active = false;
    if (this.bonus) this.bonus.count++;
    else this.hud.score += this.spec.scoring.events.enemyKill;
    this.engine.sfx.play('hit');
    const heavy = !['popcorn', 'weaver', 'kamikaze'].includes(e.type);
    if (this.cast) {
      this.breakFoe(e, heavy);
      return;
    }
    this.engine.particles.burst(e.x, e.y, heavy ? 15 : 10, {
      color: this.spec.palette[8],
      speed: heavy ? 120 : 95,
      life: heavy ? 0.62 : 0.45,
      gravity: 30,
      size: heavy ? 3 : 2,
    });
    this.engine.particles.burst(e.x, e.y, heavy ? 7 : 4, {
      color: this.spec.palette[14],
      speed: heavy ? 65 : 48,
      life: heavy ? 0.45 : 0.3,
      gravity: 0,
      size: 2,
    });
    if (heavy) this.quake(110, 1.5);
    if (e.type === 'tank') this.engine.hitStop(24);
  }

  /** How far below its middle an enemy fires from. */
  private foeMuzzle(type: StageFoe): number {
    return this.cast ? this.cast.size(type).h / 2 - 3 : 6;
  }

  /** A painted enemy blows up, and bits of it fly on. */
  private breakFoe(e: Foe, heavy: boolean): void {
    const cast = this.cast!;
    const { w, h } = cast.size(e.type);
    const size = Math.sqrt(w * h);
    cast.blast(e.x, e.y, size * (heavy ? 1.7 : 1.45), 0, heavy ? 8 : 5, e.type);
    if (e.type === 'tank') {
      cast.blast(e.x - 14, e.y + 12, size, 0.09);
      cast.blast(e.x + 13, e.y - 10, size, 0.16);
    }
    if (heavy) this.quake(130, 2);
    if (e.type === 'tank') this.engine.hitStop(30);
  }

  // ------------------------------------------------------------------- boss

  /** Whether a shot or ship of this size touches the boss. */
  private touchesBoss(b: BossState, x: number, y: number, w: number, h: number): boolean {
    if (!this.cast) return this.overlap(x, y, w, h, b.x, b.y, this.bossDims.w, this.bossDims.h);
    const { solid } = this.cast;
    return [-h / 2, 0, h / 2].some((dy) => solid.at(x - b.x, y + dy - b.y));
  }

  private bossMuzzleY(b: BossState, inset = 6): number {
    if (this.cast) {
      // Sprays come out of the core, rows from the wings, aimed bursts off the prow.
      const pattern = this.spec.boss.phases[b.phaseIx]?.pattern;
      if (pattern === 'fan' || pattern === 'spiral') return b.y + this.cast.boss.core.y;
      return pattern === 'walls' ? b.y + 22 : b.y + this.cast.boss.h / 2 - 8;
    }
    return this.generatedBoss ? b.y + GENERATED_SHOOTER_BOSS_DRAW_SIZE.h / 2 - inset : b.y + inset;
  }

  private prepareBossTelegraph(
    b: BossState,
    pattern: ShooterBossPattern,
    cadenceS: number,
    telegraphS: number,
  ): void {
    if (b.telegraphPrepared || b.burstLeft > 0 || b.fireT < cadenceS - telegraphS) return;
    b.telegraphPrepared = true;
    b.telegraphTargetX = this.px;
    b.telegraphTargetY = this.py;
    b.telegraphAimAngle =
      pattern === 'spiral'
        ? b.spiralAngle + (25 * Math.PI) / 180
        : Math.atan2(this.py - this.bossMuzzleY(b), this.px - b.x);
    if (pattern === 'walls') b.telegraphGapX = this.engine.rng.range(30, W - 78);
    this.engine.particles.burst(b.x, this.bossMuzzleY(b), pattern === 'walls' ? 7 : 4, {
      color: this.spec.palette[10],
      speed: 34,
      life: telegraphS,
      gravity: 0,
      size: 2,
    });
  }

  private finishBossAttack(b: BossState, cadenceS: number): void {
    b.fireT = Math.max(0, b.fireT - cadenceS);
    b.telegraphPrepared = false;
    this.engine.particles.burst(b.x, this.bossMuzzleY(b), 5, {
      color: this.spec.palette[15],
      speed: 55,
      life: 0.22,
      gravity: 0,
      size: 2,
      angle: Math.PI / 2,
      spread: 0.8,
    });
  }

  private updateBoss(dt: number): void {
    const b = this.boss!;
    if (!b.active) return;
    b.t += dt;
    b.flashT = Math.max(0, b.flashT - dt);
    // slow entrance from the top; invulnerable until parked
    if (b.entranceT < BOSS_ENTRANCE_S) {
      b.entranceT = Math.min(BOSS_ENTRANCE_S, b.entranceT + dt);
      const arrived = b.entranceT / BOSS_ENTRANCE_S;
      if (this.cast) {
        const from = this.bossStartY();
        b.y = from + (V2_BOSS_Y - from) * (1 - (1 - arrived) ** 3);
      } else b.y = -60 + (BOSS_Y + 60) * arrived;
      b.x = W / 2;
      this.hud.boss = { hp: Math.max(0, b.hp), maxHp: b.maxHp, name: this.spec.boss.name };
      return;
    }
    this.opening = shooterBossOpening(b.t, this.spec.shooterStyle !== undefined);
    if (this.cast) {
      if (!this.opening) b.swayT += dt;
      b.x = W / 2 + Math.sin(b.swayT * 0.8) * V2_BOSS_SWAY;
    } else if (!this.opening) b.x = W / 2 + Math.sin(b.t * 0.9) * 30;
    if (this.spec.shooterStyle) {
      const style = shooterPlayStyle(this.spec);
      for (const [index, pod] of this.pods.entries()) {
        const rank = Math.floor(index / 2);
        const distance =
          style === 'weaponSwitch'
            ? this.opening
              ? 24
              : 65
            : style === 'lockOnStriker'
              ? this.opening
                ? 84
                : 48
              : 48;
        const reach = this.cast ? this.castPodX(distance, rank) : distance + rank * 22;
        const target = (index % 2 === 0 ? -1 : 1) * reach;
        pod.ox += (target - pod.ox) * Math.min(1, dt * 4);
        if (this.cast) {
          // Drawn in, they fly before the wings, beside the prow.
          const oy = (reach < this.cast.boss.w / 3 ? 62 : 34) + rank * 38;
          pod.oy += (oy - pod.oy) * Math.min(1, dt * 4);
        }
      }
    }

    // phases by hp fraction (equal fractions)
    const phases = this.spec.boss.phases;
    const phaseIx = Math.min(phases.length - 1, Math.floor((1 - b.hp / b.maxHp) * phases.length));
    if (phaseIx !== b.phaseIx) {
      b.phaseIx = phaseIx;
      b.fireT = 0;
      b.burstLeft = 0;
      b.telegraphPrepared = false;
      this.quake(300, 4);
      if (this.cast) this.breakBoss(b);
      else
        this.engine.particles.burst(b.x, b.y, 20, {
          color: this.spec.palette[11],
          speed: 130,
          life: 0.6,
        });
    }
    const phase = phases[b.phaseIx]!;
    const cadenceS = shooterBossAttackCadenceS(phase.pattern, phase.fireIntervalMs);
    const telegraphS = shooterBossTelegraphDurationS(phase.pattern, phase.fireIntervalMs);
    const spd = BOSS_SHOT_SPEED * phase.bulletSpeed;
    if (!this.opening) {
      b.fireT += dt;
      this.prepareBossTelegraph(b, phase.pattern, cadenceS, telegraphS);

      switch (phase.pattern) {
        case 'fan': {
          // 5-7 bullet arc aimed at the player
          if (b.fireT >= cadenceS) {
            const n = 5 + this.engine.rng.int(0, 2);
            const aim = b.telegraphPrepared
              ? b.telegraphAimAngle
              : Math.atan2(this.py - b.y, this.px - b.x);
            for (let i = 0; i < n; i++) {
              const a = aim + ((i - (n - 1) / 2) * Math.PI) / 12;
              this.fireEnemyShot(b.x, this.bossMuzzleY(b), Math.cos(a) * spd, Math.sin(a) * spd, 1);
            }
            this.finishBossAttack(b, cadenceS);
            this.engine.sfx.play('shoot');
          }
          break;
        }
        case 'spiral': {
          // continuous rotating emitter: one bullet each interval/3, +25° each
          if (b.fireT >= cadenceS) {
            b.spiralAngle = b.telegraphPrepared
              ? b.telegraphAimAngle
              : b.spiralAngle + (25 * Math.PI) / 180;
            this.fireEnemyShot(
              b.x,
              this.bossMuzzleY(b),
              Math.cos(b.spiralAngle) * spd,
              Math.sin(b.spiralAngle) * spd,
              1,
            );
            this.finishBossAttack(b, cadenceS);
            this.engine.sfx.play('shoot');
          }
          break;
        }
        case 'walls': {
          // horizontal bullet row with a 48px random gap
          if (b.fireT >= cadenceS) {
            const gapX = b.telegraphPrepared ? b.telegraphGapX : this.engine.rng.range(30, W - 78);
            for (let bx = 14; bx < W; bx += 26) {
              if (bx > gapX && bx < gapX + 48) continue;
              this.fireEnemyShot(bx, this.bossMuzzleY(b, 2), 0, spd, 1);
            }
            this.finishBossAttack(b, cadenceS);
            this.engine.sfx.play('shoot');
          }
          break;
        }
        case 'aimed': {
          // 3-shot burst straight at the player
          if (b.burstLeft > 0) {
            b.burstT += dt;
            if (b.burstT >= 0.09) {
              b.burstT -= 0.09;
              b.burstLeft--;
              const aim = Math.atan2(
                b.telegraphTargetY - this.bossMuzzleY(b),
                b.telegraphTargetX - b.x,
              );
              this.fireEnemyShot(
                b.x,
                this.bossMuzzleY(b),
                Math.cos(aim) * spd * 1.15,
                Math.sin(aim) * spd * 1.15,
                1,
              );
            }
          } else if (b.fireT >= cadenceS) {
            b.burstLeft = 3;
            b.burstT = 0.09;
            this.finishBossAttack(b, cadenceS);
            this.engine.sfx.play('shoot');
          }
          break;
        }
      }

      // pods: aimed shots every 1.6s until destroyed
      for (const pod of this.pods) {
        if (!pod.alive) continue;
        pod.flashT = Math.max(0, pod.flashT - dt);
        pod.fireT += dt;
        if (pod.fireT >= POD_FIRE_INTERVAL) {
          pod.fireT -= POD_FIRE_INTERVAL;
          const muzzle = b.y + pod.oy + (this.cast ? 12 : 6);
          this.fireEnemyAimed(b.x + pod.ox, muzzle, ENEMY_SHOT_SPEED, 1);
          this.engine.particles.burst(b.x + pod.ox, muzzle, 3, {
            color: this.cast?.art.glow.enemy ?? this.spec.palette[14],
            speed: 38,
            life: 0.2,
            gravity: 0,
            angle: Math.PI / 2,
            spread: 0.5,
          });
        }
      }
    } else {
      b.fireT = 0;
      b.burstLeft = 0;
      b.telegraphPrepared = false;
      for (const pod of this.pods) {
        pod.fireT = 0;
        pod.flashT = Math.max(0, pod.flashT - dt);
      }
    }

    // ramming the boss hurts
    if (!this.untouchable() && this.touchesBoss(b, this.px, this.py, this.hurt.w, this.hurt.h)) {
      this.hurtPlayer(1);
      if (this.phase !== 'play') return;
    }

    this.hud.boss = { hp: Math.max(0, b.hp), maxHp: b.maxHp, name: this.spec.boss.name };
    if (b.hp <= 0) this.defeatBoss(b);
  }

  /** A painted boss loses a phase: blasts run along its wings, under which the
   * next, more broken picture takes over. */
  private breakBoss(b: BossState): void {
    const { w } = this.cast!.boss;
    for (let n = 0; n < 9; n++) {
      const side = n % 2 === 0 ? -1 : 1;
      this.cast!.blast(
        b.x + side * (0.1 + n * 0.045) * w,
        b.y + this.engine.rng.range(-28, 30),
        this.engine.rng.range(60, 100),
        n * 0.05,
        n % 3 === 0 ? 5 : 0,
      );
    }
    this.engine.hitStop(70);
    this.engine.sfx.play('hit');
  }

  private killPod(pod: Pod, b: BossState): void {
    pod.alive = false;
    this.cast?.blast(b.x + pod.ox, b.y + pod.oy, 70, 0, 7, 'pod');
    this.hud.score += this.spec.scoring.events.bossHit;
    this.engine.sfx.play('hit');
    this.quake(150, 2);
    this.engine.particles.burst(b.x + pod.ox, b.y + pod.oy, 14, {
      color: this.spec.palette[9],
      speed: 110,
      life: 0.5,
    });
  }

  private defeatBoss(b: BossState): void {
    b.active = false;
    b.telegraphPrepared = false;
    this.hud.boss = undefined;
    this.hud.score += this.spec.scoring.events.levelClear;
    this.bossDefeatT = this.cast ? V2_BOSS_DEFEAT_S : BOSS_DEFEAT_DURATION_S;
    this.bossDefeatBurstT = 0;
    this.bossDefeatBurstIndex = 0;
    this.bossDefeatFinaleFired = false;
    for (const shot of this.pshots) shot.active = false;
    for (const shot of this.eshots) shot.active = false;
    for (const pod of this.pods) pod.alive = false;
    if (this.cast) this.breakBoss(b);
    else
      this.engine.particles.burst(b.x, b.y, 22, {
        color: this.spec.palette[15],
        speed: 125,
        life: 0.7,
        size: 3,
      });
    this.quake(260, 4);
    this.engine.hitStop(80);
    this.engine.sfx.play('hit');
    this.engine.music.stopSong();
  }

  /** Seconds before the end that the last blast goes off: a painted one is
   * watched to its end. */
  private bossFinaleLead(): number {
    return this.cast ? 1.1 : BOSS_DEFEAT_FINALE_LEAD_S;
  }

  private updateBossDefeat(dt: number): void {
    const b = this.boss;
    if (!b) return;
    this.bossDefeatT = Math.max(0, this.bossDefeatT - dt);
    this.bossDefeatBurstT += dt;
    while (
      this.bossDefeatBurstT >= BOSS_DEFEAT_BURST_INTERVAL_S &&
      this.bossDefeatT > this.bossFinaleLead()
    ) {
      this.bossDefeatBurstT -= BOSS_DEFEAT_BURST_INTERVAL_S;
      this.bossDefeatBurstIndex++;
      const wide = this.bossDefeatBurstIndex % 3 === 0;
      if (this.cast) {
        this.cast.blast(
          b.x + this.engine.rng.range(-0.4, 0.4) * this.cast.boss.w,
          b.y + this.engine.rng.range(-0.34, 0.34) * this.cast.boss.h,
          wide ? 120 : 74,
          0,
          wide ? 5 : 2,
        );
        if (wide) {
          this.quake(130, 3);
          this.engine.sfx.play('hit');
        }
        continue;
      }
      this.engine.particles.burst(
        b.x +
          this.engine.rng.range(
            -GENERATED_SHOOTER_BOSS_DRAW_SIZE.w * 0.42,
            GENERATED_SHOOTER_BOSS_DRAW_SIZE.w * 0.42,
          ),
        b.y +
          this.engine.rng.range(
            -GENERATED_SHOOTER_BOSS_DRAW_SIZE.h * 0.42,
            GENERATED_SHOOTER_BOSS_DRAW_SIZE.h * 0.42,
          ),
        wide ? 15 : 9,
        {
          color: this.spec.palette[this.bossDefeatBurstIndex % 2 === 0 ? 12 : 14],
          speed: wide ? 155 : 95,
          life: wide ? 0.7 : 0.48,
          gravity: 0,
          size: wide ? 3 : 2,
        },
      );
      if (wide) this.quake(110, 2.5);
    }
    if (!this.bossDefeatFinaleFired && this.bossDefeatT <= this.bossFinaleLead()) {
      this.bossDefeatFinaleFired = true;
      if (this.cast) {
        this.cast.blast(b.x, b.y, 300, 0, 16);
        this.cast.blast(b.x - 66, b.y + 8, 170, 0.06, 7);
        this.cast.blast(b.x + 66, b.y - 4, 170, 0.1, 7);
      } else
        this.engine.particles.burst(b.x, b.y, 36, {
          color: this.spec.palette[15],
          speed: 210,
          life: 1,
          gravity: 0,
          size: 4,
        });
      this.quake(650, 7);
      this.engine.hitStop(100);
      this.engine.sfx.play('hit');
    }
    if (this.bossDefeatT > 0) return;
    this.showVictoryCards();
  }

  private showVictoryCards(): void {
    this.phase = 'cards';
    this.engine.cards.show(
      this.spec.story.victory.map((line) => ({
        lines: [line],
        portrait: this.engine.portrait,
        artRole: 'victory' as const,
      })),
      () => {
        const par = estimateShooterDurationS(this.spec) * 1.35;
        this.result = {
          outcome: 'won',
          score: this.hud.score,
          timeBonusSeconds: Math.max(0, Math.round(par - this.playT)),
        };
      },
    );
  }

  // ------------------------------------------------------------- projectiles

  /** Autofire shot, capped at MAX_NORMAL_SHOTS in flight. */
  private fireNormalShot(x: number, y: number, vx: number, vy: number): boolean {
    let normal = 0;
    for (const p of this.pshots) if (p.active && !p.pierce && !p.missile) normal++;
    const style = shooterPlayStyle(this.spec);
    if (normal >= (style === 'lockOnStriker' ? 4 : MAX_NORMAL_SHOTS)) return false;
    const damage = style === 'weaponSwitch' && this.weaponMode === 'focus' ? 2 : 1;
    return this.claimPShot(x, y, vx, vy, damage, false, 0);
  }

  private fireChargeShot(x: number, y: number, vx: number, vy: number): boolean {
    return this.claimPShot(
      x,
      y,
      vx,
      vy,
      this.spec.shooterStyle === 'chargeSpecialist' ? 6 : CHARGE_DMG,
      true,
      this.chargeSeqCounter,
    );
  }

  private claimPShot(
    x: number,
    y: number,
    vx: number,
    vy: number,
    dmg: number,
    pierce: boolean,
    seq: number,
    targetKey: string | null = null,
  ): boolean {
    for (const p of this.pshots) {
      if (p.active) continue;
      p.active = true;
      p.x = x;
      p.y = y;
      p.vx = vx;
      p.vy = vy;
      p.missile = targetKey !== null;
      p.targetKey = targetKey;
      p.dmg = dmg;
      p.pierce = pierce;
      p.seq = seq;
      p.t = 0;
      return true;
    }
    return false;
  }

  private fireEnemyShot(x: number, y: number, vx: number, vy: number, dmg: number): boolean {
    for (const s of this.eshots) {
      if (s.active) continue;
      s.active = true;
      s.x = x;
      s.y = y;
      s.vx = vx;
      s.vy = vy;
      s.dmg = dmg;
      s.t = 0;
      return true;
    }
    return false;
  }

  private fireEnemyAimed(x: number, y: number, speed: number, dmg: number, volley = 1): void {
    const dx = this.px - x;
    const dy = this.py - y;
    const len = Math.max(1, Math.hypot(dx, dy));
    this.fireEnemyShot(x, y, (dx / len) * speed, (dy / len) * speed, dmg);
    // The rest of a volley goes to both sides of the one that is aimed.
    const aim = Math.atan2(dy, dx);
    for (let n = 1; n < volley; n++) {
      const angle = aim + Math.ceil(n / 2) * (n % 2 ? 0.3 : -0.3);
      this.fireEnemyShot(x, y, Math.cos(angle) * speed, Math.sin(angle) * speed, dmg);
    }
  }

  private updatePlayerShots(dt: number): void {
    const b = this.boss;
    for (const p of this.pshots) {
      if (!p.active) continue;
      p.t += dt;
      if (p.missile) {
        const target = this.targets().find((candidate) => candidate.key === p.targetKey);
        if (target) {
          const dx = target.x - p.x,
            dy = target.y - p.y;
          const distance = Math.max(1, Math.hypot(dx, dy));
          const turn = Math.min(1, dt * 9);
          p.vx += ((dx / distance) * 260 - p.vx) * turn;
          p.vy += ((dy / distance) * 260 - p.vy) * turn;
        }
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      if (p.y < -16 || p.y > H + 16 || p.x < -16 || p.x > W + 16 || (p.missile && p.t > 2.6)) {
        p.active = false;
        continue;
      }
      const pw = p.pierce ? 12 : 6;
      const ph = p.pierce ? 16 : 10;

      // vs enemies
      for (const e of this.foes) {
        if (!e.active) continue;
        if (p.pierce && e.chargeSeq === p.seq) continue;
        // A painted enemy cannot be shot down before it has come out from
        // behind the score bar.
        if (this.cast && e.y < V2_FOE_SHOWN_Y) continue;
        const d = this.foeDims[e.type];
        if (!this.overlap(p.x, p.y, pw, ph, e.x, e.y, d.w, d.h)) continue;
        e.hp -= p.dmg;
        e.flashT = 0.1;
        if (p.pierce) e.chargeSeq = p.seq;
        else p.active = false;
        if (e.hp <= 0) this.killFoe(e);
        else this.engine.sfx.play('hit');
        if (!p.active) break;
      }

      // vs mines
      for (const mine of this.mines.mines) {
        if (!p.active) break;
        if (!mine.active || mine.y < V2_FOE_SHOWN_Y) continue;
        if (!this.overlap(p.x, p.y, pw, ph, mine.x, mine.y, 20, 20)) continue;
        this.mines.hit(mine, p.dmg);
        if (!p.pierce) p.active = false;
        this.engine.sfx.play('hit');
      }

      // vs boss pods, then boss body (boss takes damage anytime after its entrance)
      if (p.active && b && b.active && b.entranceT >= BOSS_ENTRANCE_S) {
        for (const pod of this.pods) {
          if (!pod.alive) continue;
          if (p.pierce && pod.chargeSeq === p.seq) continue;
          const { w: podW, h: podH } = this.podHit;
          if (!this.overlap(p.x, p.y, pw, ph, b.x + pod.ox, b.y + pod.oy, podW, podH)) continue;
          pod.hp -= p.dmg;
          pod.flashT = 0.1;
          if (p.pierce) pod.chargeSeq = p.seq;
          else p.active = false;
          if (pod.hp <= 0) this.killPod(pod, b);
          else this.engine.sfx.play('hit');
          if (!p.active) break;
        }
        if (
          p.active &&
          !(p.pierce && b.chargeSeq === p.seq) &&
          this.touchesBoss(b, p.x, p.y, pw, ph)
        ) {
          const armoured = this.cast !== null && Math.abs(p.x - b.x) > V2_BOSS_HULL;
          b.hp -=
            p.dmg *
            (armoured ? V2_BOSS_ARMOUR : 1) *
            (this.opening && p.pierce && this.spec.shooterStyle === 'chargeSpecialist' ? 2 : 1);
          if (!this.cast) b.flashT = 0.12;
          else if (!armoured) this.cast.spark(p.x, p.y - 6);
          this.hud.score += this.spec.scoring.events.bossHit;
          this.engine.sfx.play('hit');
          this.engine.particles.burst(p.x, p.y, armoured ? 2 : 5, {
            color: this.cast?.art.glow.player ?? this.spec.palette[9],
            speed: 70,
            life: 0.3,
          });
          if (p.pierce) b.chargeSeq = p.seq;
          else p.active = false;
        }
      }
    }
  }

  private updateEnemyShots(dt: number): void {
    for (const s of this.eshots) {
      if (!s.active) continue;
      s.t += dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      if (s.y > H + 16 || s.y < -16 || s.x < -16 || s.x > W + 16) {
        s.active = false;
        continue;
      }
      const reach = this.cast ? (s.dmg > 1 ? 10 : 7) : 5;
      if (
        !this.untouchable() &&
        this.overlap(s.x, s.y, reach, reach, this.px, this.py, this.hurt.w, this.hurt.h)
      ) {
        s.active = false;
        this.hurtPlayer(s.dmg);
        if (this.phase !== 'play') return;
      }
    }
  }

  // ---------------------------------------------------------------- pickups

  private updatePickups(dt: number): void {
    for (const p of this.picks) {
      if (!p.active) continue;
      p.t += dt;
      p.y += PICKUP_FALL * dt;
      p.x = p.baseX + Math.sin(p.t * 2) * 24;
      if (p.y > H + 16) {
        p.active = false;
        continue;
      }
      const reach = this.cast ? 22 : 12;
      if (!this.overlap(p.x, p.y, reach, reach, this.px, this.py, 14, 14)) continue;
      p.active = false;
      this.hud.score += this.spec.scoring.events.pickup;
      switch (p.type) {
        case 'spread':
          if (shooterPlayStyle(this.spec) === 'weaponSwitch') this.rapid = true;
          else this.spread = true;
          this.engine.sfx.play('powerup');
          break;
        case 'rapid':
          this.rapid = true;
          this.engine.sfx.play('powerup');
          break;
        case 'shield':
          this.shieldUp = true;
          this.engine.sfx.play('powerup');
          break;
        case 'bomb':
          this.hud.bombs = Math.min(MAX_BOMBS, this.hud.bombs + 1);
          this.engine.sfx.play('pickup');
          break;
      }
      this.engine.particles.burst(p.x, p.y, 10, {
        color: this.spec.palette[13],
        speed: 60,
        life: 0.4,
        gravity: -20,
      });
    }
  }

  // ------------------------------------------------------------ damage/death

  private hurtPlayer(dmg: number): void {
    if (this.untouchable()) return;
    if (this.shieldUp) {
      // the shield absorbs one hit entirely
      this.shieldUp = false;
      this.invulnT = 0.8;
      this.engine.sfx.play('hit');
      this.engine.particles.burst(this.px, this.py, 12, {
        color: this.spec.palette[4],
        speed: 80,
        life: 0.4,
        gravity: 0,
      });
      return;
    }
    this.hud.health -= dmg;
    this.invulnT = FEEL.invulnMs / 1000;
    this.engine.sfx.play('hurt');
    this.cast?.blast(this.px, this.py - 8, 44);
    this.quake(FEEL.screenShakeMs, 3);
    this.engine.hitStop(FEEL.hitStopMs);
    if (this.hud.health <= 0) this.killPlayer();
  }

  private killPlayer(): void {
    this.hud.lives--;
    this.engine.sfx.play('die');
    this.cast?.blast(this.px, this.py, 120);
    this.engine.particles.burst(this.px, this.py, 20, {
      color: this.spec.palette[5],
      speed: 130,
      life: 0.7,
    });
    // death always clears every bullet in flight
    for (const p of this.pshots) p.active = false;
    for (const s of this.eshots) s.active = false;
    this.chargeT = 0;
    this.chargeReady = false;
    this.locks.clear();
    this.targeting = false;
    this.salvoCd = 0;

    if (this.hud.lives < 0) {
      this.phase = 'cards';
      this.hud.boss = undefined;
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
    if (this.isBoss()) {
      // boss retry: boss keeps its hp; its patterns re-arm
      const b = this.boss;
      if (b) {
        b.fireT = 0;
        b.burstLeft = 0;
      }
    } else {
      this.mines.clear();
      this.strikes?.clear();
      // rewind to the last wave group: despawn enemies, re-arm waves at t >= that time
      for (const e of this.foes) e.active = false;
      this.clock = this.lastWaveT;
      const waves = this.level.waves;
      for (let i = 0; i < waves.length; i++) {
        if (waves[i]!.t >= this.lastWaveT) this.waveFired[i] = false;
      }
    }
    this.spawnPlayer();
    this.invulnT = 2;
  }

  // -------------------------------------------------------------- level end

  private checkLevelEnd(): void {
    if (this.clock <= this.level.durationS) return;
    for (const e of this.foes) if (e.active) return;
    for (const s of this.eshots) if (s.active) return;
    this.hud.score += this.spec.scoring.events.levelClear;
    this.engine.sfx.play('win');
    this.engine.music.stopSong();
    const next = this.levelIndex + 1;
    const coming = this.cast && this.engine.lateArt?.prepareLevel(next);
    if (coming) {
      this.startBonus(next, coming);
      return;
    }
    this.phase = 'cards';
    this.enterLevel(next);
  }

  /** The next level is not there yet: this one's ground once more, with waves to
   * shoot at until it is. */
  private startBonus(next: number, coming: Promise<void>): void {
    this.bonus = new BonusWaves(next, coming, this.hud.bombs);
    this.clearPools();
    this.strikes = null;
    this.flyAgain(this.bonus);
    const ix = this.levelIndex;
    this.engine.music.playSong(this.spec.levels[ix]!.musicSong, this.levelTrack(ix));
  }

  private flyAgain(bonus: BonusWaves): void {
    this.flyover = this.v2?.flyovers[`level${this.levelIndex + 1}`] ?? null;
    this.scrollY = 0;
    bonus.again();
  }

  private updateBonus(dt: number, bonus: BonusWaves): void {
    if (this.scrollY > this.level.scroll * this.level.durationS) this.flyAgain(bonus);
    const wave = bonus.step(dt);
    if (wave) this.spawnWave(wave);
    if (!bonus.done) return;
    this.endBonus();
    this.engine.music.stopSong();
    this.phase = 'cards';
    this.enterLevel(bonus.next);
  }

  private endBonus(): void {
    if (!this.bonus) return;
    this.hud.bombs = this.bonus.bombs;
    this.bonus = null;
  }

  /** The host does not count these waves as play. */
  get waitingForArt(): boolean {
    return this.bonus !== null;
  }

  // ---------------------------------------------------------------- helpers

  /** Center-based AABB overlap — no per-frame allocations. */
  private overlap(
    ax: number,
    ay: number,
    aw: number,
    ah: number,
    bx: number,
    by: number,
    bw: number,
    bh: number,
  ): boolean {
    return Math.abs(ax - bx) * 2 < aw + bw && Math.abs(ay - by) * 2 < ah + bh;
  }

  private strokeLine(
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    color: string,
    width: number,
    alpha: number,
    dash: readonly number[] = [],
  ): void {
    const ctx = this.engine.renderer.ctx;
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.globalAlpha = alpha;
    ctx.setLineDash([...dash]);
    ctx.beginPath();
    ctx.moveTo(Math.round(x1), Math.round(y1));
    ctx.lineTo(Math.round(x2), Math.round(y2));
    ctx.stroke();
    ctx.restore();
  }

  private strokeRing(
    x: number,
    y: number,
    radius: number,
    color: string,
    width: number,
    alpha: number,
  ): void {
    const ctx = this.engine.renderer.ctx;
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.globalAlpha = alpha;
    ctx.beginPath();
    ctx.arc(Math.round(x), Math.round(y), Math.max(1, radius), 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  private drawVelocityTrail(
    x: number,
    y: number,
    vx: number,
    vy: number,
    length: number,
    color: string,
    width: number,
    alpha: number,
  ): void {
    const speed = Math.max(1, Math.hypot(vx, vy));
    this.strokeLine(
      x,
      y,
      x - (vx / speed) * length,
      y - (vy / speed) * length,
      color,
      width,
      alpha,
    );
  }

  private drawPixelGuide(
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    color: string,
    alpha: number,
  ): void {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const steps = Math.max(2, Math.floor(Math.hypot(dx, dy) / 14));
    const ctx = this.engine.renderer.ctx;
    ctx.save();
    ctx.fillStyle = color;
    ctx.globalAlpha = alpha;
    for (let index = 1; index < steps; index++) {
      if ((index + Math.floor(this.animT * 12)) % 3 === 0) continue;
      const progress = index / steps;
      const size = progress > 0.72 ? 2 : 1;
      ctx.fillRect(
        Math.round(x1 + dx * progress - size / 2),
        Math.round(y1 + dy * progress - size / 2),
        size,
        size,
      );
    }
    ctx.restore();
  }

  private drawFoeMuzzleWarning(enemy: Foe): void {
    if (enemy.fireRate <= 0) return;
    const gated = (enemy.type === 'turret' || enemy.path === 'hold') && enemy.state !== ST_HOLD;
    if (gated) return;
    const interval = 1 / enemy.fireRate;
    const warningS = Math.min(0.26, interval * 0.4);
    const progress = clamp((enemy.fireT - (interval - warningS)) / Math.max(0.01, warningS), 0, 1);
    if (progress <= 0) return;
    if (this.cast) {
      const { ctx } = this.engine.renderer;
      const at = enemy.y + this.foeMuzzle(enemy.type);
      this.cast.glow(ctx, 'enemy', enemy.x, at, 5 + progress * 12, 0.3 + progress * 0.7);
      return;
    }
    const y = enemy.y + GENERATED_SHOOTER_ENEMY_DRAW_SIZE[enemy.type as ShooterEnemyType].h / 2 - 3;
    this.strokeRing(
      enemy.x,
      y,
      2 + progress * 4 + Math.sin(this.animT * 22) * 0.8,
      this.spec.palette[enemy.type === 'tank' ? 15 : 14] ?? '#ffec6e',
      progress > 0.7 ? 2 : 1,
      0.35 + progress * 0.6,
    );
  }

  private drawPodMuzzleWarning(boss: BossState, pod: Pod): void {
    const progress = clamp((pod.fireT - (POD_FIRE_INTERVAL - 0.28)) / 0.28, 0, 1);
    if (progress <= 0) return;
    if (this.cast) {
      const { ctx } = this.engine.renderer;
      this.cast.glow(ctx, 'enemy', boss.x + pod.ox, boss.y + pod.oy, 8 + progress * 14, progress);
      return;
    }
    this.strokeRing(
      boss.x + pod.ox,
      boss.y + pod.oy + 6,
      2 + progress * 5,
      this.spec.palette[14] ?? '#ffec6e',
      progress > 0.75 ? 2 : 1,
      0.35 + progress * 0.6,
    );
  }

  private drawBossTelegraph(boss: BossState): void {
    if (!boss.telegraphPrepared) return;
    const phase = this.spec.boss.phases[boss.phaseIx];
    if (!phase) return;
    const progress = shooterBossTelegraphProgress(boss.fireT, phase.pattern, phase.fireIntervalMs);
    if (progress <= 0) return;
    const muzzleY = this.bossMuzzleY(boss);
    const color = this.cast?.art.glow.enemy ?? this.spec.palette[10] ?? '#ff5c5c';
    const bright = this.cast ? '#ffe4f4' : (this.spec.palette[15] ?? '#fff1a8');
    const alpha = 0.45 + progress * 0.5;
    this.cast?.glow(this.engine.renderer.ctx, 'enemy', boss.x, muzzleY, 8 + progress * 22, alpha);
    switch (phase.pattern) {
      case 'fan':
        for (const offset of [-Math.PI / 6, 0, Math.PI / 6]) {
          const angle = boss.telegraphAimAngle + offset;
          this.strokeLine(
            boss.x,
            muzzleY,
            boss.x + Math.cos(angle) * 170,
            muzzleY + Math.sin(angle) * 170,
            color,
            offset === 0 ? 2 : 1,
            alpha,
            [6, 5],
          );
        }
        break;
      case 'spiral': {
        const radius = 9 + progress * 10;
        this.strokeRing(boss.x, muzzleY, radius, color, 2, alpha);
        this.strokeLine(
          boss.x,
          muzzleY,
          boss.x + Math.cos(boss.telegraphAimAngle) * (radius + 18),
          muzzleY + Math.sin(boss.telegraphAimAngle) * (radius + 18),
          bright,
          2,
          alpha,
        );
        break;
      }
      case 'walls':
        for (let x = 14; x < W; x += 26) {
          if (x > boss.telegraphGapX && x < boss.telegraphGapX + 48) continue;
          this.strokeLine(
            x,
            muzzleY,
            x,
            muzzleY + 70,
            color,
            progress > 0.75 ? 3 : 2,
            alpha,
            [5, 4],
          );
        }
        this.strokeLine(
          boss.telegraphGapX,
          muzzleY + 8,
          boss.telegraphGapX,
          muzzleY + 82,
          bright,
          1,
          alpha,
        );
        this.strokeLine(
          boss.telegraphGapX + 48,
          muzzleY + 8,
          boss.telegraphGapX + 48,
          muzzleY + 82,
          bright,
          1,
          alpha,
        );
        break;
      case 'aimed':
        this.drawPixelGuide(
          boss.x,
          muzzleY,
          boss.telegraphTargetX,
          boss.telegraphTargetY,
          progress > 0.78 ? bright : color,
          alpha,
        );
        break;
    }
    this.strokeRing(boss.x, muzzleY, 4 + progress * 5, bright, progress > 0.8 ? 3 : 2, alpha);
  }

  private drawPlayerShield(): void {
    const renderer = this.engine.renderer;
    const ctx = renderer.ctx;
    const breath = (Math.sin(this.animT * 4.5) + 1) / 2;
    if (this.cast && this.shieldSheet && this.flight) {
      // Its light follows the ship's own outline as it leans.
      const { degrees } = this.flight;
      this.cast.glow(ctx, 'player', this.px, this.py, this.craftSize.h * 0.55 + breath * 4, 0.45);
      ctx.save();
      ctx.imageSmoothingEnabled = true;
      for (const [grow, alpha] of [
        [1.3 + breath * 0.04, 0.22],
        [1.18 + breath * 0.02, 0.4],
        [1.08, 0.9],
      ] as const) {
        ctx.globalAlpha = alpha;
        drawRollFrame(ctx, this.shieldSheet, degrees, this.px, this.py, DISPLAY_SCALE, grow);
      }
      ctx.restore();
      return;
    }
    ctx.save();
    ctx.translate(Math.round(this.px), Math.round(this.py));
    ctx.rotate(this.playerCraftBank());
    ctx.translate(-Math.round(this.px), -Math.round(this.py));
    renderer.drawSilhouetteAura(
      this.playerShieldAura,
      this.px - this.craftSize.w / 2,
      this.py - this.craftSize.h / 2,
      this.craftSize.w,
      this.craftSize.h,
      [
        { radius: 1, alpha: 0.76 + breath * 0.14 },
        { radius: 3, alpha: 0.3 + breath * 0.1 },
        { radius: 4, alpha: 0.1 + breath * 0.06 },
      ],
    );
    ctx.restore();
  }

  private drawPlayerExhaust(): void {
    const rear = this.playerRearAt();
    const pulse = (Math.sin(this.animT * (this.fast ? 34 : 24)) + 1) * 0.5;
    if (this.cast) {
      const tall = (this.fast ? 0.95 : 0.66) + pulse * 0.2;
      const { w, h } = this.cast.size('flame');
      const { ctx } = this.engine.renderer;
      // As wide as the ship is, whatever size it is drawn.
      const wide = (this.craftSize.w * 0.225) / w;
      this.cast.draw(ctx, 'flame', rear.x, rear.y - 3 + (h * tall) / 2, 0, wide, tall);
      return;
    }
    const length = (this.fast ? 15 : 9) + pulse * (this.fast ? 6 : 4);
    const ctx = this.engine.renderer.ctx;
    ctx.save();
    ctx.translate(Math.round(rear.x), Math.round(rear.y));
    ctx.rotate(this.playerCraftBank());
    ctx.globalAlpha = 0.8;
    ctx.fillStyle = this.spec.palette[this.fast ? 15 : 12] ?? '#ffec6e';
    ctx.beginPath();
    ctx.moveTo(-2, 0);
    ctx.lineTo(0, Math.round(length));
    ctx.lineTo(2, 0);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  private drawPlayerCharge(): void {
    const muzzle = this.playerMuzzleAt();
    const progress = Math.min(1, this.chargeT / CHARGE_TIME);
    const ctx = this.engine.renderer.ctx;
    if (this.cast) {
      const beat = this.chargeReady ? Math.sin(this.animT * 24) * 3 : 0;
      this.cast.glow(ctx, 'player', muzzle.x, muzzle.y, 6 + progress * 18 + beat, 0.95);
      return;
    }
    const radius =
      2 + Math.round(progress * 5 + (this.chargeReady ? Math.sin(this.animT * 24) : 0));
    ctx.save();
    for (let lane = 0; lane < 8; lane++) {
      const angle = (lane * Math.PI) / 4 + this.animT;
      const distance = 8 + ((lane / 8 + this.animT * 1.8) % 1) * 17 * (1 - progress * 0.5);
      ctx.fillStyle = this.spec.palette[14] ?? '#8df5e5';
      ctx.globalAlpha = 0.6;
      ctx.fillRect(
        Math.round(muzzle.x + Math.cos(angle) * distance),
        Math.round(muzzle.y + Math.sin(angle) * distance),
        2,
        2,
      );
    }
    ctx.globalAlpha = 1;
    for (let y = -radius; y <= radius; y += 2)
      for (let x = -radius; x <= radius; x += 2) {
        const distance = Math.abs(x) + Math.abs(y);
        if (distance > radius * 1.35) continue;
        ctx.fillStyle = this.spec.palette[distance < radius * 0.55 ? 15 : 14] ?? '#e6ffff';
        ctx.fillRect(Math.round(muzzle.x + x), Math.round(muzzle.y + y), 2, 2);
      }
    ctx.restore();
  }

  private drawGeneratedEnemy(enemy: Foe): void {
    if (!this.generatedEnemyAtlas) return;
    const type = enemy.type as ShooterEnemyType;
    const size = GENERATED_SHOOTER_ENEMY_DRAW_SIZE[type];
    const ctx = this.engine.renderer.ctx;
    ctx.save();
    ctx.translate(Math.round(enemy.x), Math.round(enemy.y));
    if (enemy.type === 'kamikaze' && enemy.state === ST_HOMING) {
      ctx.rotate(shooterEnemyTravelRotation(enemy.vx, enemy.vy));
    }
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(
      this.generatedEnemyAtlas,
      generatedShooterEnemyAtlasX(type),
      0,
      GENERATED_SHOOTER_ENEMY_ATLAS_CELL_SIZE,
      GENERATED_SHOOTER_ENEMY_ATLAS_CELL_SIZE,
      -size.w / 2,
      -size.h / 2,
      size.w,
      size.h,
    );
    ctx.restore();
  }

  // ------------------------------------------------------------------ render

  render(): void {
    const r = this.engine.renderer;
    r.clear(this.spec.palette[2]);
    if (!this.backdrop) return; // pre-first-level intro cards

    if (this.cast && this.quakeT > 0) {
      const reach = Math.min(7, this.quakeSize * (this.quakeT / this.quakeS)) * DISPLAY_SCALE;
      r.ctx.translate(
        Math.round(Math.sin(this.animT * 97) * reach) / DISPLAY_SCALE,
        Math.round(Math.cos(this.animT * 83) * reach) / DISPLAY_SCALE,
      );
    }

    // Generated art owns the world. Only a restrained transparent atmosphere
    // remains procedural; complete legacy terrain scenes never cover the plate.
    if (this.flyover) {
      const view = { w: W * DISPLAY_SCALE, h: H * DISPLAY_SCALE };
      const travel = this.travel(this.flyover);
      drawFlyover(r.ctx, this.flyover, view.w, view.h, travel, DISPLAY_SCALE);
      if (this.litT > 0) {
        // Lightning shows the ground for a moment as bright as by day. Added to
        // itself: a blend that looks at what is under it, such as soft light,
        // takes a Pi 3 a tenth of a second a frame.
        r.ctx.save();
        r.ctx.globalCompositeOperation = 'lighter';
        r.ctx.globalAlpha = this.litT * 0.6;
        drawFlyover(r.ctx, this.flyover, view.w, view.h, travel, DISPLAY_SCALE);
        r.ctx.restore();
      }
      if (this.cast && this.stage?.cloud) this.drawCloud(this.cast, this.stage.cloud);
    } else if (this.generatedBackdrop) {
      r.ctx.save();
      r.ctx.globalAlpha = SHOOTER_GENERATED_BACKDROP_ALPHA;
      this.generatedBackdrop.draw(r.ctx, 0, this.scrollY);
      r.ctx.restore();
      r.rect(0, 0, W, H, 'rgba(0, 0, 0, 0.12)');
      r.ctx.save();
      r.ctx.globalAlpha = SHOOTER_PROCEDURAL_BACKDROP_ALPHA;
      this.backdrop.draw(r.ctx, this.scrollY);
      r.ctx.restore();
    } else {
      this.backdrop.draw(r.ctx, this.scrollY);
    }

    if (this.cast) {
      this.drawCast(this.cast);
      this.drawPlayer();
      this.bonus?.draw(r, this.spec.levels.length);
      return;
    }

    // pickups
    for (const p of this.picks) {
      if (!p.active) continue;
      const sprite = this.pickupSprites[p.type];
      const img = this.engine.sprites.frame(sprite, 'idle', p.t);
      r.draw(img, p.x - sprite.w / 2, p.y - sprite.h / 2);
    }

    // player shots (under enemies)
    const projSprite = this.sprites['projectile']!;
    for (const p of this.pshots) {
      if (!p.active) continue;
      const img = this.engine.sprites.frame(projSprite, 'idle', p.t);
      if (p.missile || p.pierce) {
        const ctx = this.engine.renderer.ctx;
        ctx.save();
        const speed = Math.max(1, Math.hypot(p.vx, p.vy));
        const size = p.pierce ? 4 : 2;
        for (let i = 0; i < 7; i++) {
          ctx.fillStyle = this.spec.palette[i < 2 ? 15 : 14] ?? '#e6ffff';
          ctx.globalAlpha = 1 - i * 0.1;
          ctx.fillRect(
            Math.round(p.x - (p.vx / speed) * i * 3 - size / 2),
            Math.round(p.y - (p.vy / speed) * i * 3),
            size,
            size + 2,
          );
        }
        ctx.restore();
        if (p.missile) continue;
      }
      if (p.pierce) {
        r.drawScaled(
          img,
          p.x - projSprite.w,
          p.y - projSprite.h,
          projSprite.w * 2,
          projSprite.h * 2,
        );
      } else {
        r.draw(img, p.x - projSprite.w / 2, p.y - projSprite.h / 2);
      }
    }

    // enemies
    for (const e of this.foes) {
      if (!e.active) continue;
      if (this.generatedEnemyAtlas) {
        if (e.flashT <= 0 || Math.floor(this.animT * 24) % 2 === 0) {
          this.drawGeneratedEnemy(e);
        }
        this.drawFoeMuzzleWarning(e);
        continue;
      }
      const sprite = this.sprites[e.type]!;
      const img =
        e.flashT > 0 ? sprite.flash[0]! : this.engine.sprites.frame(sprite, 'fly', e.t, e.vx < 0);
      r.draw(img, e.x - sprite.w / 2, e.y - sprite.h / 2);
      this.drawFoeMuzzleWarning(e);
    }

    // boss + pods
    const b = this.boss;
    if (b && (b.active || this.bossDefeatT > 0)) {
      if (b.active && b.entranceT >= BOSS_ENTRANCE_S) this.drawBossTelegraph(b);
      const ctx = r.ctx;
      ctx.save();
      if (!b.active) {
        const remaining = this.bossDefeatT / BOSS_DEFEAT_DURATION_S;
        ctx.globalAlpha = 0.35 + remaining * 0.5;
        const pulse = 1 + (1 - remaining) * 0.12 + Math.sin(this.animT * 38) * 0.025;
        ctx.translate(Math.round(b.x), Math.round(b.y));
        ctx.scale(pulse, pulse);
        ctx.translate(-Math.round(b.x), -Math.round(b.y));
      }
      if (this.generatedBoss) {
        if (b.flashT <= 0 || Math.floor(this.animT * 24) % 2 === 0) {
          r.drawScaled(
            this.generatedBoss,
            b.x - GENERATED_SHOOTER_BOSS_DRAW_SIZE.w / 2,
            b.y - GENERATED_SHOOTER_BOSS_DRAW_SIZE.h / 2,
            GENERATED_SHOOTER_BOSS_DRAW_SIZE.w,
            GENERATED_SHOOTER_BOSS_DRAW_SIZE.h,
          );
        }
      } else {
        const sprite = this.sprites['boss']!;
        const img =
          b.flashT > 0 ? sprite.flash[0]! : this.engine.sprites.frame(sprite, 'idle', this.animT);
        r.draw(img, b.x - sprite.w / 2, b.y - sprite.h / 2);
      }
      ctx.restore();
      if (b.active && this.opening) {
        const radius = 17 + Math.round(Math.sin(this.animT * 8));
        for (const dx of [-1, 1])
          for (const dy of [-1, 1]) {
            const x = Math.round(b.x + dx * radius),
              y = Math.round(b.y + dy * 22);
            r.rect(x - (dx > 0 ? 4 : 0), y, 5, 2, this.spec.palette[15]!);
            r.rect(x, y - (dy > 0 ? 4 : 0), 2, 5, this.spec.palette[14]!);
          }
      }
      const podSprite = this.sprites['pod']!;
      for (const pod of this.pods) {
        if (!pod.alive) continue;
        const pimg =
          pod.flashT > 0
            ? podSprite.flash[0]!
            : this.engine.sprites.frame(podSprite, 'fly', this.animT);
        r.draw(pimg, b.x + pod.ox - podSprite.w / 2, b.y + pod.oy - podSprite.h / 2);
        this.drawPodMuzzleWarning(b, pod);
      }
    }

    // enemy bullets on top for readability
    const shotSprite = this.sprites['enemy_shot']!;
    for (const sh of this.eshots) {
      if (!sh.active) continue;
      const img = this.engine.sprites.frame(shotSprite, 'idle', sh.t);
      this.drawVelocityTrail(
        sh.x,
        sh.y,
        sh.vx,
        sh.vy,
        sh.dmg > 1 ? 15 : 9,
        this.spec.palette[sh.dmg > 1 ? 8 : 10] ?? '#ff5c5c',
        sh.dmg > 1 ? 3 : 2,
        0.72,
      );
      r.draw(img, sh.x - shotSprite.w / 2, sh.y - shotSprite.h / 2);
    }

    this.drawPlayer();
  }

  /** The player's ship and what it shows, over everything else. */
  private drawPlayer(): void {
    const r = this.engine.renderer;
    // Required generated craft with a small runtime banking transform.
    const rolling = (this.flight?.rolling ?? 0) !== 0;
    if (this.invulnT <= 0 || Math.floor(this.animT * 12) % 2 === 0) {
      if (!rolling) this.drawPlayerExhaust();
      if (this.shieldUp && !this.flight?.rolling) this.drawPlayerShield();
      this.drawGeneratedPlayerCraft();
      if ((this.spread || this.rapid) && !rolling && !this.cast) {
        const muzzle = this.playerMuzzleAt();
        const size = this.spread ? 4 : 3;
        r.rect(
          muzzle.x - size / 2,
          muzzle.y - size / 2,
          size,
          size,
          this.spec.palette[this.rapid ? 15 : 14] ?? '#fff1a8',
        );
      }
      if (this.chargeT > 0.15) this.drawPlayerCharge();
      this.drawTargetLocks();
    }

    if (this.bombFlashT > 0) {
      const progress = 1 - this.bombFlashT / 0.45;
      const radius = 18 + progress * Math.hypot(W, H);
      this.strokeRing(
        this.px,
        this.py,
        radius,
        this.spec.palette[15] ?? '#ffffff',
        progress < 0.2 ? 6 : 3,
        0.9 * (1 - progress),
      );
      r.rect(0, 0, W, H, `rgba(255, 255, 255, ${Math.max(0, 0.16 - progress * 0.16)})`);
    }
  }

  /** Low cloud between the ground and the fight, passing faster than the one
   * and slower than the other. */
  private drawCloud(cast: ShooterCast, strength: number): void {
    if (!cast.has('wisp0')) return;
    const { ctx } = this.engine.renderer;
    const { w, h } = cast.size('wisp0');
    const flown = this.animT * 95 * (this.stage?.pace ?? 1);
    const span = H + h * 6;
    ctx.save();
    for (let n = 0; n < 4; n++) {
      const way = flown + (n * span) / 4;
      const lap = Math.floor(way / span);
      const grow = 2.2 + ((n * 7 + lap * 3) % 5) * 0.32;
      const x = (((n * 197 + lap * 131) % 100) / 100) * (W + w) - w / 2;
      ctx.globalAlpha = strength * (0.75 + ((n + lap) % 3) * 0.12);
      cast.draw(ctx, `wisp${(n + lap) % 2}`, x, (way % span) - h * 3, 0, grow, grow);
    }
    ctx.restore();
  }

  private drawMines(cast: ShooterCast): void {
    const { ctx } = this.engine.renderer;
    for (const mine of this.mines.mines) {
      if (!mine.active) continue;
      const lit = mine.fuse !== Infinity && !mine.shot;
      const part = lit ? 1 - mine.fuse / MINE_FUSE_S : 0;
      const beat = lit ? (Math.sin(mine.t * 34) + 1) / 2 : (Math.sin(mine.t * 4) + 1) / 2;
      cast.glow(
        ctx,
        'enemy',
        mine.x,
        mine.y,
        20 + part * 14,
        lit ? 0.6 + beat * 0.4 : 0.45 + beat * 0.2,
      );
      const white = mine.flashT > 0 ? hitWhite(mine.flashT) : lit ? beat * part * 0.7 : 0;
      // A pale rim: a mine is black, and so are some grounds.
      ctx.save();
      ctx.globalAlpha = 0.55;
      cast.draw(ctx, 'mine', mine.x, mine.y, mine.t * 0.6, 1.13, 1.13, 1);
      ctx.restore();
      cast.draw(ctx, 'mine', mine.x, mine.y, mine.t * 0.6, 1, 1, white);
      if (lit) this.strokeRing(mine.x, mine.y, 30 - part * 14, '#ffe4f4', 1.5, 0.4 + part * 0.5);
    }
  }

  /** A lancer's thin line as it warns, then its beam. */
  private drawLance(e: Foe): void {
    if (e.state !== ST_LANCE) return;
    const { step, part } = lanceStep(e.workT);
    const { ctx } = this.engine.renderer;
    const cast = this.cast!;
    const top = e.y + cast.size('lancer').h * 0.34;
    const colour = cast.art.glow.enemy;
    if (step === 'follow') this.strokeLine(e.x, top, e.x, H + 8, colour, 1, 0.12 + part * 0.2);
    if (step === 'warn') {
      const beat = (Math.sin(this.animT * 40) + 1) / 2;
      this.strokeLine(e.x, top, e.x, H + 8, colour, 2, 0.45 + beat * 0.4);
      cast.glow(ctx, 'enemy', e.x, top - 8, 8 + part * 16, 0.5 + part * 0.5);
    }
    if (step !== 'fire') return;
    // Opens at once, holds, and thins out over its last third.
    const wide = Math.min(1, part * 9, (1 - part) * 3);
    const beat = 1 + Math.sin(this.animT * 70) * 0.08;
    ctx.save();
    for (const [half, fill, alpha] of [
      [LANCE.half * 2.1, colour, 0.22],
      [LANCE.half * 1.35, colour, 0.55],
      [LANCE.half * 0.62, '#fff2fa', 0.95],
    ] as const) {
      const w = half * wide * beat;
      ctx.globalAlpha = alpha;
      ctx.fillStyle = fill;
      ctx.fillRect(e.x - w, top - 6, w * 2, H + 16 - top);
    }
    ctx.restore();
    cast.glow(ctx, 'enemy', e.x, top - 4, 22 * wide, 1);
  }

  /** Lightning's marked column, then the bolt. */
  private drawStrikes(cast: ShooterCast): void {
    const { ctx } = this.engine.renderer;
    for (const strike of this.strikes?.strikes ?? []) {
      const { x } = strike;
      if (!strike.struck) {
        const part = strike.t / STRIKE_WARN_S;
        const beat = (Math.sin(strike.t * (10 + part * 26)) + 1) / 2;
        ctx.save();
        ctx.fillStyle = '#bfe4ff';
        ctx.globalAlpha = 0.07 + part * 0.1 + beat * 0.07;
        ctx.fillRect(x - STRIKE_HALF, -8, STRIKE_HALF * 2, H + 16);
        ctx.globalAlpha = 0.35 + part * 0.45;
        for (const side of [-1, 1]) {
          // The edges close in on the middle as it is about to strike.
          const edge = x + side * STRIKE_HALF * (1.6 - part * 0.6);
          ctx.fillRect(edge - 0.5, -8, 1, H + 16);
        }
        ctx.restore();
        continue;
      }
      const left = 1 - (strike.t - STRIKE_WARN_S) / STRIKE_S;
      ctx.save();
      ctx.globalAlpha = left > 0.55 ? 1 : Math.max(0, left / 0.55);
      // Two shapes one after the other: it jumps as it burns.
      const look = (strike.look + (left > 0.6 ? 0 : 1)) % 3;
      if (cast.has(`strike${look}`))
        cast.draw(ctx, `strike${look}`, x, H / 2, 0, strike.look % 2 ? 1 : -1, 1.02);
      ctx.restore();
    }
  }

  /** Everything painted but the player, from the ground up: shadows, pickups,
   * the player's shots, enemies, boss, blasts, and enemy shots on top. */
  private drawCast(cast: ShooterCast): void {
    const { ctx } = this.engine.renderer;
    const b = this.boss;
    const bossShown = b && (b.active || this.bossDefeatT > this.bossFinaleLead() - 0.12);
    const dying = b && !b.active ? 1 - this.bossDefeatT / V2_BOSS_DEFEAT_S : 0;

    if (b && bossShown) cast.drawBossShadow(ctx, b.x, b.y, 1 - dying * 0.5);
    for (const e of this.foes) if (e.active) cast.shadow(ctx, e.type, e.x, e.y, this.foeTurn(e));
    if (b?.active)
      for (const pod of this.pods)
        if (pod.alive) cast.shadow(ctx, 'pod', b.x + pod.ox, b.y + pod.oy);

    this.drawMines(cast);
    for (const p of this.picks) {
      if (!p.active) continue;
      const beat = 1 + Math.sin(p.t * 5) * 0.05;
      cast.glow(ctx, 'player', p.x, p.y, 24 * beat, 0.4);
      cast.draw(ctx, p.type, p.x, p.y);
    }

    for (const p of this.pshots) {
      if (!p.active) continue;
      const turn = Math.atan2(p.vy, p.vx) + Math.PI / 2;
      if (p.missile) {
        cast.glow(ctx, 'player', p.x - p.vx * 0.04, p.y - p.vy * 0.04, 11, 0.8);
        cast.draw(ctx, 'missile', p.x, p.y, turn);
      } else if (p.pierce) {
        cast.glow(ctx, 'player', p.x, p.y + 6, 26, 0.6);
        cast.draw(ctx, 'wave', p.x, p.y);
      } else {
        const light = shooterPlayStyle(this.spec) === 'weaponSwitch' && p.dmg === 1;
        cast.draw(ctx, light || p.vx !== 0 ? 'drop' : 'bolt', p.x, p.y, turn);
      }
    }

    for (const e of this.foes) {
      if (!e.active) continue;
      // Fades within the hit, so steady fire flickers and does not hide it.
      const white = hitWhite(e.flashT);
      const lean = Math.abs(e.bank) < 0.04 ? 1 : 1 - Math.abs(e.bank) * 0.26;
      if (e.type === 'lancer') this.drawLance(e);
      cast.draw(ctx, e.type, e.x, e.y, this.foeTurn(e), lean, 1, white);
      this.drawFoeMuzzleWarning(e);
    }

    if (b && bossShown) {
      const stage = b.active
        ? bossStage(b.phaseIx, this.spec.boss.phases.length, cast.art.boss.stages.length)
        : cast.art.boss.stages.length - 1;
      const { core } = cast.boss;
      ctx.save();
      if (dying > 0) {
        // It heels over and sinks away as it burns.
        ctx.translate(b.x, b.y);
        ctx.rotate(dying * 0.14);
        ctx.scale(1 - dying * 0.12, 1 - dying * 0.12);
        ctx.translate(-b.x, -b.y);
      }
      cast.drawBoss(ctx, stage, b.x, b.y, b.active && b.flashT > 0 ? 0.22 : 0);
      if (b.active) {
        const beat = (Math.sin(this.animT * (this.opening ? 11 : 4)) + 1) / 2;
        const radius = this.opening ? 30 + beat * 9 : 16 + beat * 4;
        cast.glow(ctx, 'enemy', b.x + core.x, b.y + core.y, radius, this.opening ? 0.95 : 0.4);
        if (this.opening)
          this.strokeRing(b.x + core.x, b.y + core.y, 24 + beat * 6, '#ffffff', 2, 0.85);
      }
      ctx.restore();
      if (b.active && b.entranceT >= BOSS_ENTRANCE_S) this.drawBossTelegraph(b);
      for (const pod of this.pods) {
        if (!pod.alive) continue;
        const flash = hitWhite(pod.flashT);
        cast.draw(ctx, 'pod', b.x + pod.ox, b.y + pod.oy, 0, 1, 1, flash);
        this.drawPodMuzzleWarning(b, pod);
      }
    }

    cast.drawBlasts(ctx);
    this.drawStrikes(cast);

    for (const shot of this.eshots) {
      if (!shot.active) continue;
      const beat = 1 + Math.sin(shot.t * 22) * 0.07;
      cast.draw(ctx, shot.dmg > 1 ? 'heavy' : 'shot', shot.x, shot.y, 0, beat, beat);
    }
  }

  /** A painted enemy points where it rams, or tips a little into its turn. */
  private foeTurn(e: Foe): number {
    if (e.type === 'kamikaze' && e.state === ST_HOMING)
      return shooterEnemyTravelRotation(e.vx, e.vy);
    // A mine layer crosses level; a lancer points where its beam will go.
    if (e.type === 'minelayer' || e.type === 'lancer') return 0;
    return Math.abs(e.bank) < 0.04 ? 0 : -e.bank * 0.22;
  }

  private drawGeneratedPlayerCraft(): void {
    const ctx = this.engine.renderer.ctx;
    if (this.ship && this.flight) {
      drawRollFrame(ctx, this.ship, this.flight.degrees, this.px, this.py, DISPLAY_SCALE);
      return;
    }
    const { w: width, h: height } = this.craftSize;
    const bank = this.playerCraftBank();
    ctx.save();
    ctx.translate(Math.round(this.px), Math.round(this.py));
    ctx.rotate(bank);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(this.generatedPlayerCraft, -width / 2, -height / 2, width, height);
    ctx.restore();
  }
}

// Adventure gameplay (Zelda-like: a top-down single dungeon of one-screen rooms).
// Controls per SNES convention: d-pad 4-way move, B primary melee, Y secondary item,
// A interact/talk, SELECT dungeon map, START pause (host-owned).
import {
  aabbOverlap,
  adventureHdTileRef,
  drawTileLayer,
  moveAABB,
  outlineCanvas,
  solidNeighborMask,
  terrainAtlasFrame,
  TopDownConnectedAutotiles,
  type AABB,
  type EngineContext,
  type GameInstance,
  type GameResult,
  type HeldButtons,
  type HudState,
  type InputSnapshot,
  type ResolvedSprite,
  type Solidity,
  type TileGrid,
} from '@sparkade/engine';
import {
  BUDGET,
  ADVENTURE_ROOM_COLUMNS,
  ADVENTURE_ROOM_HEIGHT,
  ADVENTURE_ROOM_ROWS,
  ADVENTURE_ROOM_WIDTH,
  FEEL,
  DISPLAY_SCALE,
  INTERNAL_HEIGHT,
  INTERNAL_WIDTH,
  TILE_SIZE,
  difficultyScale,
  adventurePlayStyle,
  ADVENTURE_STYLE_CATALOG,
  type AdventureDoor,
  type AdventureCombatKit,
  type AdventureDungeon,
  type AdventureEntity,
  type AdventureEntityType,
  type AdventureRoom,
  type AdventureMeleeProfile,
  type AdventureSpec,
  type DifficultyScale,
} from '@sparkade/shared';
import { estimateAdventureDurationS } from './lint';
import { AdventurePilot, type PilotBeing, type PilotDoor } from './pilot';

const COLS = ADVENTURE_ROOM_COLUMNS;
const ROWS = ADVENTURE_ROOM_ROWS;
const ROOM_W = ADVENTURE_ROOM_WIDTH;
const ROOM_H = ADVENTURE_ROOM_HEIGHT;
const ROOM_CENTER_TX = COLS / 2;
const ROOM_CENTER_TY = ROWS / 2;
const DOOR_LEFT_TX = ROOM_CENTER_TX - 1;
const DOOR_RIGHT_TX = ROOM_CENTER_TX;
const DOOR_TOP_TY = ROOM_CENTER_TY - 1;
const DOOR_BOTTOM_TY = ROOM_CENTER_TY;
const VIEW_X = Math.floor((INTERNAL_WIDTH - ROOM_W) / 2);
const VIEW_Y = Math.max(20, Math.floor((INTERNAL_HEIGHT - ROOM_H) / 2) + 2);
const ROOM_PLATE_COLUMNS = 2;
const ROOM_PLATE_ROWS = 2;

const PLAYER_SPEED = 84;
const PLAYER_W = 12;
const PLAYER_H = 12;
const GENERATED_PLAYER_DRAW_W = 28;
const GENERATED_PLAYER_DRAW_H = 32;
const GENERATED_PLAYER_OUTLINE = '#090c18';
const GENERATED_BOSS_DRAW_W = 48;
const GENERATED_BOSS_DRAW_H = 56;
const GENERATED_BOSS_OUTLINE = '#090c18';
const GENERATED_ENEMY_ATLAS_CELL_SIZE = 96;
const GENERATED_ENEMY_OUTLINE = '#090c18';
const GENERATED_ENEMY_ROLES = ['walker', 'flyer', 'shooter', 'chaser', 'bruiser'] as const;
type GeneratedEnemyRole = (typeof GENERATED_ENEMY_ROLES)[number];
const GENERATED_ENEMY_DRAW_SIZE: Record<GeneratedEnemyRole, { width: number; height: number }> = {
  walker: { width: 24, height: 24 },
  flyer: { width: 26, height: 24 },
  shooter: { width: 26, height: 26 },
  chaser: { width: 24, height: 24 },
  bruiser: { width: 30, height: 30 },
};
const GENERATED_OBJECT_ATLAS_CELL_WIDTH = 96;
const GENERATED_OBJECT_ATLAS_CELL_HEIGHT = 112;
const GENERATED_OBJECT_OUTLINE = '#090c18';
const GENERATED_OBJECT_ROLES = [
  'key',
  'item',
  'npc',
  'secondaryEffect',
  'block',
  'switchRaised',
  'switchPressed',
] as const;
type GeneratedObjectRole = (typeof GENERATED_OBJECT_ROLES)[number];
const GENERATED_OBJECT_DRAW_SIZE: Record<GeneratedObjectRole, { width: number; height: number }> = {
  key: { width: 18, height: 21 },
  item: { width: 20, height: 23 },
  npc: { width: 24, height: 28 },
  secondaryEffect: { width: 16, height: 19 },
  block: { width: 18, height: 20 },
  switchRaised: { width: 16, height: 16 },
  switchPressed: { width: 16, height: 16 },
};
const BOSS_HURTBOX_X_PAD = 8;
const BOSS_HURTBOX_TOP_PAD = 8;
const BOSS_HURTBOX_BOTTOM_PAD = 8;
const PLAYER_KB = 90; // player knockback distance, px
const ARROW_SPEED = 200;
const BOW_COOLDOWN = 0.55;
const MAX_ARROWS = 2;
const BOMB_FUSE = 1.1;
const BOMB_RADIUS = 28;
const BOMB_COOLDOWN = 1.6;
const BOOM_SPEED = 190;
const BOOM_RETURN_SPEED = 220;
const BOOM_RANGE = 4 * TILE_SIZE;
const ENEMY_SHOT_SPEED = 90;
const BOSS_SHOT_SPEED = 70;
export const ADVENTURE_BLOCK_SLIDE_SPEED = 64; // px/s: one tile in 250ms
export const ADVENTURE_PUSH_DELAY = 0.08; // brief intent gate without a sluggish hold

type TileKind =
  | 'floor'
  | 'wall'
  | 'hazard'
  | 'pit'
  | 'switch'
  | 'decoration'
  | 'doorOpen'
  | 'doorLocked'
  | 'doorBoss';

type Dir = 'n' | 's' | 'e' | 'w';
type Facing = 'up' | 'down' | 'left' | 'right';
type DoorVisualKind = 'doorOpen' | 'doorLocked' | 'doorBoss';
type PlayerAction = 'melee' | 'secondary' | null;

export interface AdventureMeleeTuning {
  activeS: number;
  cooldownS: number;
  reach: number;
  thickness: number;
  knockback: number;
}

export interface AdventureMeleeTrailSegment {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  width: number;
  alpha: number;
}

/** Engine-owned combat shapes. Generated fiction can rename and redraw these,
 * but cannot invent arbitrary balance or hitbox behavior. */
export function adventureMeleeTuning(profile: AdventureMeleeProfile): AdventureMeleeTuning {
  switch (profile) {
    case 'close':
      return { activeS: 0.24, cooldownS: 0.3, reach: 14, thickness: 12, knockback: 72 };
    case 'sweep':
      return { activeS: 0.3, cooldownS: 0.38, reach: 18, thickness: 22, knockback: 60 };
    case 'reach':
      return { activeS: 0.34, cooldownS: 0.42, reach: 26, thickness: 10, knockback: 54 };
  }
}

function facingAngle(facing: Facing): number {
  if (facing === 'right') return 0;
  if (facing === 'down') return Math.PI / 2;
  if (facing === 'left') return Math.PI;
  return -Math.PI / 2;
}

/** A fiction-neutral motion trail driven by the engine-owned melee profile.
 * The generated contact pose supplies the actual weapon; this only communicates
 * direction, timing, and range, so no detached generic weapon can appear. */
export function adventureMeleeTrailSegments(
  profile: AdventureMeleeProfile,
  facing: Facing,
  progress: number,
): AdventureMeleeTrailSegment[] {
  const tuning = adventureMeleeTuning(profile);
  const attackProgress = Math.max(0, Math.min(1, progress));
  const baseAngle = facingAngle(facing);
  const fade = 1 - attackProgress * 0.55;

  if (profile === 'reach') {
    const extension = Math.sin(Math.PI * Math.min(1, attackProgress * 0.9 + 0.08));
    const near = PLAYER_W / 2 + 2;
    const far = near + tuning.reach * Math.max(0.3, extension);
    const perpendicular = baseAngle + Math.PI / 2;
    return [0, 1, 2].map((trailIndex) => {
      const lag = trailIndex * 2;
      const offset = (trailIndex - 1) * 1.5;
      const ox = Math.cos(perpendicular) * offset;
      const oy = Math.sin(perpendicular) * offset;
      return {
        x1: Math.round(Math.cos(baseAngle) * near + ox),
        y1: Math.round(Math.sin(baseAngle) * near + oy),
        x2: Math.round(Math.cos(baseAngle) * Math.max(near, far - lag) + ox),
        y2: Math.round(Math.sin(baseAngle) * Math.max(near, far - lag) + oy),
        width: trailIndex === 0 ? 3 : 2,
        alpha: fade * (0.78 - trailIndex * 0.2),
      };
    });
  }

  const sweepRadians = profile === 'sweep' ? Math.PI * 0.9 : Math.PI * 0.48;
  const trailCount = profile === 'sweep' ? 5 : 3;
  const outerRadius = PLAYER_W / 2 + tuning.reach;
  const innerRadius = Math.max(PLAYER_W / 2 + 2, outerRadius - tuning.thickness * 0.48);
  return Array.from({ length: trailCount }, (_, trailIndex) => {
    const delayedProgress = Math.max(0, attackProgress - trailIndex * 0.09);
    const angle = baseAngle - sweepRadians / 2 + sweepRadians * delayedProgress;
    return {
      x1: Math.round(Math.cos(angle) * innerRadius),
      y1: Math.round(Math.sin(angle) * innerRadius),
      x2: Math.round(Math.cos(angle) * outerRadius),
      y2: Math.round(Math.sin(angle) * outerRadius),
      width: trailIndex === 0 ? 3 : 2,
      alpha: fade * (0.86 - (trailIndex / trailCount) * 0.62),
    };
  });
}

export function adventureShooterFacingDirection(
  playerCenterX: number,
  shooterCenterX: number,
  previousDirection: number,
): -1 | 1 {
  if (Math.abs(playerCenterX - shooterCenterX) < 0.5) return previousDirection < 0 ? -1 : 1;
  return playerCenterX < shooterCenterX ? -1 : 1;
}

export function adventureShooterMuzzlePoint(
  shooter: Pick<AABB, 'x' | 'y' | 'w' | 'h'>,
  direction: number,
): { x: number; y: number } {
  return {
    x: direction < 0 ? shooter.x - 2 : shooter.x + shooter.w + 2,
    y: shooter.y + shooter.h * 0.48,
  };
}

export function adventurePlayerPoseName(
  facing: Facing,
  moving: boolean,
  animationTime = 0,
  action: PlayerAction = null,
): string {
  const direction = facing === 'down' ? 'down' : facing === 'up' ? 'up' : 'side';
  if (action === 'melee') return `${direction}Melee`;
  if (action === 'secondary') return `${direction}Secondary`;
  const walkContact = moving && Math.floor(animationTime * 6) % 2 === 1;
  return `${direction}${walkContact ? 'Walk' : 'Idle'}`;
}

/** A forgiving damage target around the boss's grounded body. The generated
 * art is deliberately larger than its movement collider, so combat must not
 * require the player to guess at the tiny engine-owned footprint. */
export function setAdventureBossHurtbox(out: AABB, boss: AABB): AABB {
  out.x = boss.x - BOSS_HURTBOX_X_PAD;
  out.y = boss.y - BOSS_HURTBOX_TOP_PAD;
  out.w = boss.w + BOSS_HURTBOX_X_PAD * 2;
  out.h = boss.h + BOSS_HURTBOX_TOP_PAD + BOSS_HURTBOX_BOTTOM_PAD;
  return out;
}

export function adventureBossFightHint(combatKit: AdventureCombatKit): string {
  return `(B) ${combatKit.primary.name.toUpperCase()}  (Y) ${combatKit.secondary.name.toUpperCase()}`;
}

export function adventureBossGateHint(hasItem: boolean, itemName: string): string | null {
  return hasItem ? null : `(find ${itemName} first)`;
}

interface DoorGeom {
  dir: Dir;
  dx: number;
  dy: number;
  cells: readonly { tx: number; ty: number }[];
}

const DOOR_GEOM: readonly DoorGeom[] = [
  {
    dir: 'n',
    dx: 0,
    dy: -1,
    cells: [
      { tx: DOOR_LEFT_TX, ty: 0 },
      { tx: DOOR_RIGHT_TX, ty: 0 },
    ],
  },
  {
    dir: 's',
    dx: 0,
    dy: 1,
    cells: [
      { tx: DOOR_LEFT_TX, ty: ROWS - 1 },
      { tx: DOOR_RIGHT_TX, ty: ROWS - 1 },
    ],
  },
  {
    dir: 'e',
    dx: 1,
    dy: 0,
    cells: [
      { tx: COLS - 1, ty: DOOR_TOP_TY },
      { tx: COLS - 1, ty: DOOR_BOTTOM_TY },
    ],
  },
  {
    dir: 'w',
    dx: -1,
    dy: 0,
    cells: [
      { tx: 0, ty: DOOR_TOP_TY },
      { tx: 0, ty: DOOR_BOTTOM_TY },
    ],
  },
];

function orientDoorCanvas(source: HTMLCanvasElement, dir: Dir): HTMLCanvasElement {
  if (dir === 'n') return source;
  const vertical = dir === 'e' || dir === 'w';
  const canvas = document.createElement('canvas');
  canvas.width = vertical ? source.height : source.width;
  canvas.height = vertical ? source.width : source.height;
  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingEnabled = false;
  if (dir === 's') {
    ctx.translate(0, source.height);
    ctx.scale(1, -1);
  } else if (dir === 'e') {
    ctx.translate(source.height, 0);
    ctx.rotate(Math.PI / 2);
  } else {
    ctx.translate(0, source.width);
    ctx.rotate(-Math.PI / 2);
  }
  ctx.drawImage(source, 0, 0);
  return canvas;
}

interface DoorInfo {
  dir: Dir;
  kind: AdventureDoor;
  neighbor: number; // room index, -1 if missing
  cells: readonly { tx: number; ty: number }[];
}

interface Ent {
  active: boolean;
  type: AdventureEntityType;
  specIx: number; // index into room.entities; -1 drop, -2 boss summon
  x: number;
  y: number;
  w: number;
  h: number;
  dirX: number;
  dirY: number;
  t: number;
  hp: number;
  fireT: number;
  stunT: number;
  hitT: number;
  kbT: number;
  kbX: number;
  kbY: number;
  wanderT: number;
  chaseT: number;
  pauseT: number;
  lastSwing: number;
  props: NonNullable<AdventureEntity['props']>;
}

interface Proj {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  friendly: boolean;
  arrow: boolean;
  t: number;
}

interface Bomb {
  active: boolean;
  x: number;
  y: number;
  fuseT: number;
}

interface BlockObj {
  active: boolean;
  x: number;
  y: number;
  tx: number;
  ty: number;
  toTx: number;
  toTy: number;
  sliding: boolean;
}

type BossMode = 'idle' | 'telegraph' | 'charge' | 'vanish' | 'spiral';

interface BossState {
  active: boolean;
  visible: boolean;
  x: number;
  y: number;
  w: number;
  h: number;
  hp: number;
  maxHp: number;
  phaseIx: number;
  invulnT: number;
  dirX: number;
  mode: BossMode;
  t: number;
  vx: number;
  vy: number;
  angle: number;
  emitT: number;
  emits: number;
}

type AdventureDepthKind = 'decoration' | 'block' | 'bomb' | 'entity' | 'boss' | 'player';

export interface AdventureDepthKey {
  groundY: number;
  depthOrder: number;
  stableOrder: number;
}

type AdventureDepthItem = AdventureDepthKey &
  (
    | { kind: 'decoration'; cell: { tx: number; ty: number } }
    | { kind: 'block'; block: BlockObj }
    | { kind: 'bomb'; bomb: Bomb }
    | { kind: 'entity'; entity: Ent }
    | { kind: 'boss'; boss: BossState }
    | { kind: 'player' }
  );

const ADVENTURE_DEPTH_ORDER: Record<AdventureDepthKind, number> = {
  decoration: 0,
  block: 1,
  bomb: 2,
  entity: 3,
  boss: 4,
  player: 5,
};

const ROLE_FALLBACK: Record<string, string> = {
  hero: 'lib:hero_wander',
  boss: 'lib:boss_warden',
  heart: 'lib:pickup_heart',
  enemy_shot: 'lib:proj_pellet',
};

function isEnemyType(t: AdventureEntityType): t is GeneratedEnemyRole {
  return t === 'walker' || t === 'flyer' || t === 'shooter' || t === 'chaser' || t === 'bruiser';
}

function isGeneratedObjectEntity(
  type: AdventureEntityType,
): type is Extract<GeneratedObjectRole, AdventureEntityType> {
  return type === 'key' || type === 'item' || type === 'npc';
}

/** Density-four material packs expose a 4×4 spatial atlas. Compact/custom art
 * keeps its authored animation behavior instead of being treated as an atlas. */
export function adventureTerrainFrameIndex(
  tx: number,
  ty: number,
  frameCount: number,
  animatedFrameIx: number,
  roomGridX = 0,
  roomGridY = 0,
): number {
  if (frameCount >= 16) {
    return terrainAtlasFrame(tx + roomGridX, ty + roomGridY);
  }
  const count = Math.max(1, Math.trunc(frameCount));
  return ((Math.trunc(animatedFrameIx) % count) + count) % count;
}

/** Stable spatial fixture selection, independent from animation time. */
export function adventureFixtureVariantIndex(
  tx: number,
  ty: number,
  frameCount: number,
  roomGridX = 0,
  roomGridY = 0,
  salt = 0,
): number {
  const count = Math.max(1, Math.trunc(frameCount));
  const x = Math.trunc(tx) + Math.trunc(roomGridX) * COLS;
  const y = Math.trunc(ty) + Math.trunc(roomGridY) * ROWS;
  let hash = Math.imul(x ^ 0x51ed270b, 0x85ebca6b);
  hash ^= Math.imul(y ^ 0x165667b1, 0xc2b2ae35);
  hash ^= Math.imul(Math.trunc(salt), 0x27d4eb2f);
  hash ^= hash >>> 16;
  return (hash >>> 0) % count;
}

/** Multi-height fixture atlases keep tall silhouettes intentionally sparse so
 * authored decoration clusters remain readable and traversable. */
export function adventureDecorationFrameIndex(
  tx: number,
  ty: number,
  frameCount: number,
  roomGridX = 0,
  roomGridY = 0,
): number {
  if (frameCount < 8) {
    return adventureFixtureVariantIndex(tx, ty, frameCount, roomGridX, roomGridY, 17);
  }
  const variantsPerHeight = Math.floor(frameCount / 2);
  const variant = adventureFixtureVariantIndex(tx, ty, variantsPerHeight, roomGridX, roomGridY, 17);
  const tall = adventureFixtureVariantIndex(tx, ty, 5, roomGridX, roomGridY, 71) === 0;
  return variant + (tall ? variantsPerHeight : 0);
}

/** Ground-contact Y is authoritative; the remaining keys make ties deterministic. */
export function compareAdventureDepth(a: AdventureDepthKey, b: AdventureDepthKey): number {
  return a.groundY - b.groundY || a.depthOrder - b.depthOrder || a.stableOrder - b.stableOrder;
}

/** Stable environmental progression for the four generated atlas panels:
 * entrance, ordinary, deep, finale. Room art never changes with visit order. */
export function adventureRoomPlateIndex(
  roomIx: number,
  startIx: number,
  bossIx: number,
  depthFromStart: number,
  maxDepth: number,
): number {
  if (roomIx === startIx) return 0;
  if (roomIx === bossIx) return 3;
  const deepThreshold = Math.max(2, Math.ceil(Math.max(1, maxDepth) * 0.6));
  return depthFromStart >= deepThreshold ? 2 : 1;
}

function canvasImageSize(
  source: CanvasImageSource | null,
): { width: number; height: number } | null {
  if (!source) return null;
  const sized = source as {
    naturalWidth?: number;
    naturalHeight?: number;
    videoWidth?: number;
    videoHeight?: number;
    width?: number;
    height?: number;
  };
  const width = sized.naturalWidth ?? sized.videoWidth ?? sized.width ?? 0;
  const height = sized.naturalHeight ?? sized.videoHeight ?? sized.height ?? 0;
  return Number.isFinite(width) && Number.isFinite(height) && width >= 2 && height >= 2
    ? { width, height }
    : null;
}

/** Cache one generated pose at its exact physical gameplay size, then add a
 * single physical-pixel contour. The cached canvas renders 1:1 under the
 * engine's display transform, so the keyline stays crisp instead of scaling
 * into a chunky logical-pixel border. */
function prepareAdventurePlayerPose(source: CanvasImageSource): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = GENERATED_PLAYER_DRAW_W * DISPLAY_SCALE;
  canvas.height = GENERATED_PLAYER_DRAW_H * DISPLAY_SCALE;
  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
  return outlineCanvas(canvas, GENERATED_PLAYER_OUTLINE);
}

/** Normalize the selected boss once at exact physical display density. The
 * runtime keeps the small collision body and anchors this larger visual at its
 * feet, so generated art cannot alter boss movement or attacks. */
function prepareAdventureBoss(source: CanvasImageSource): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = GENERATED_BOSS_DRAW_W * DISPLAY_SCALE;
  canvas.height = GENERATED_BOSS_DRAW_H * DISPLAY_SCALE;
  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
  return outlineCanvas(canvas, GENERATED_BOSS_OUTLINE);
}

/** Split the atomic cast atlas once, cache every role at exact physical display
 * density, and add the same one-physical-pixel gameplay contour as the hero. */
function prepareAdventureEnemyCast(
  source: CanvasImageSource,
): Record<GeneratedEnemyRole, HTMLCanvasElement> {
  return Object.fromEntries(
    GENERATED_ENEMY_ROLES.map((role, index) => {
      const size = GENERATED_ENEMY_DRAW_SIZE[role];
      const canvas = document.createElement('canvas');
      canvas.width = size.width * DISPLAY_SCALE;
      canvas.height = size.height * DISPLAY_SCALE;
      const ctx = canvas.getContext('2d')!;
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(
        source,
        index * GENERATED_ENEMY_ATLAS_CELL_SIZE,
        0,
        GENERATED_ENEMY_ATLAS_CELL_SIZE,
        GENERATED_ENEMY_ATLAS_CELL_SIZE,
        0,
        0,
        canvas.width,
        canvas.height,
      );
      return [role, outlineCanvas(canvas, GENERATED_ENEMY_OUTLINE)];
    }),
  ) as Record<GeneratedEnemyRole, HTMLCanvasElement>;
}

/** Split the themed-object atlas into role-specific exact-density canvases.
 * Visual size remains independent from every pickup, NPC, and projectile hitbox. */
function prepareAdventureObjects(
  source: CanvasImageSource,
): Record<GeneratedObjectRole, HTMLCanvasElement> {
  return Object.fromEntries(
    GENERATED_OBJECT_ROLES.map((role, index) => {
      const size = GENERATED_OBJECT_DRAW_SIZE[role];
      const canvas = document.createElement('canvas');
      canvas.width = size.width * DISPLAY_SCALE;
      canvas.height = size.height * DISPLAY_SCALE;
      const ctx = canvas.getContext('2d')!;
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(
        source,
        index * GENERATED_OBJECT_ATLAS_CELL_WIDTH,
        0,
        GENERATED_OBJECT_ATLAS_CELL_WIDTH,
        GENERATED_OBJECT_ATLAS_CELL_HEIGHT,
        0,
        0,
        canvas.width,
        canvas.height,
      );
      return [role, outlineCanvas(canvas, GENERATED_OBJECT_OUTLINE)];
    }),
  ) as Record<GeneratedObjectRole, HTMLCanvasElement>;
}

export function createAdventureGame(engine: EngineContext, spec: AdventureSpec): GameInstance {
  return new AdventureGame(engine, spec);
}

class AdventureGame implements GameInstance {
  hud: HudState = { score: 0, lives: 3, health: 5, maxHealth: 5, keys: 0, bombs: 0 };
  result: GameResult | null = null;

  private phase: 'cards' | 'play' = 'cards';
  private dungeon: AdventureDungeon;
  private room!: AdventureRoom;
  private roomIx = 0;
  private roomReady = false;
  private roomEpoch = 0;
  private startIx = 0;
  private bossIx = 0;
  private posIndex = new Map<string, number>();
  private tileFrames: Record<string, HTMLCanvasElement[]> = {};
  private depthItems: AdventureDepthItem[] = [];
  private wallAutotiles: TopDownConnectedAutotiles;
  private pitAutotiles: TopDownConnectedAutotiles;
  private doorArt = {} as Record<DoorVisualKind, Record<Dir, HTMLCanvasElement>>;
  private roomPlate: CanvasImageSource | null;
  private roomPlateSize: { width: number; height: number } | null;
  private roomDepths: number[] = [];
  private maxRoomDepth = 1;

  // room state (rebuilt on every room entry)
  private kinds: TileKind[] = new Array<TileKind>(COLS * ROWS).fill('floor');
  private doors: DoorInfo[] = [];
  private hazardCells: { tx: number; ty: number }[] = [];
  private switchCells: { tx: number; ty: number; pressed: boolean }[] = [];
  private decoCells: { tx: number; ty: number }[] = [];
  private hazardsActive = true;
  private sealed = false;

  // persistent dungeon state
  private visited = new Set<number>();
  private collected = new Set<string>(); // `${roomIx}:${entIx}` keys/hearts/items
  private openedDoors = new Set<string>(); // canonical room-id pairs
  private keys = 0;
  private hasItem = false;
  private bossDefeated = false;
  private rescued = new Set<string>();
  private solvedPuzzles = new Map<number, { tx: number; ty: number }[]>();
  private bossIntroShown = false;
  private beat1Shown = false;
  private beat2Shown = false;
  private checkpoint = { roomIx: 0, x: 0, y: 0 };

  // player
  private px = 0;
  private py = 0;
  private facing: Facing = 'down';
  private lastAxis: 'h' | 'v' = 'v';
  private moving = false;
  private invulnT = 0;
  private kbT = 0;
  private kbVX = 0;
  private kbVY = 0;
  private meleeT = 0;
  private meleeCd = 0;
  private secondaryT = 0;
  private swingId = 0;
  private bowCd = 0;
  private bombCd = 0;
  private bumpCd = 0;
  private pushT = 0;
  private pushDX = 0;
  private pushDY = 0;
  private animT = 0;
  private playT = 0;

  // map overlay
  private mapOpen = false;
  private mapT = 0;
  private gMinX = 0;
  private gMinY = 0;
  private gMaxX = 0;
  private gMaxY = 0;

  // floating text
  private floatText = '';
  private floatT = 0;
  private floatX = 0;
  private floatY = 0;

  // pools (allocated once)
  private ents: Ent[];
  private projs: Proj[];
  private bombs: Bomb[];
  private blocks: BlockObj[];
  private boom = { active: false, x: 0, y: 0, vx: 0, vy: 0, sx: 0, sy: 0, back: false, t: 0 };
  private boss: BossState = {
    active: false,
    visible: true,
    x: 0,
    y: 0,
    w: 24,
    h: 24,
    hp: 1,
    maxHp: 1,
    phaseIx: 0,
    invulnT: 0,
    dirX: -1,
    mode: 'idle',
    t: 0,
    vx: 0,
    vy: 0,
    angle: 0,
    emitT: 0,
    emits: 0,
  };

  // reusable scratch boxes (no per-frame allocation)
  private pbox: AABB = { x: 0, y: 0, w: PLAYER_W, h: PLAYER_H };
  private meleeBox: AABB = { x: 0, y: 0, w: 16, h: 14 };
  private bossHurtbox: AABB = { x: 0, y: 0, w: 40, h: 40 };
  private projBox: AABB = { x: 0, y: 0, w: 6, h: 6 };
  private boomBox: AABB = { x: 0, y: 0, w: 10, h: 10 };
  private tmpBox: AABB = { x: 0, y: 0, w: TILE_SIZE, h: TILE_SIZE };

  private playerGrid: TileGrid;
  private entGrid: TileGrid;

  private sprites: Record<string, ResolvedSprite> = {};
  private generatedPlayerPoses: Readonly<Record<string, CanvasImageSource>>;
  private generatedBoss: CanvasImageSource | null;
  private generatedEnemyCast: Record<GeneratedEnemyRole, HTMLCanvasElement>;
  private generatedObjects: Record<GeneratedObjectRole, HTMLCanvasElement>;
  private diff!: DifficultyScale;
  private meleeTuning: AdventureMeleeTuning;

  constructor(
    private engine: EngineContext,
    private spec: AdventureSpec,
  ) {
    this.diff = difficultyScale(spec.difficulty);
    this.meleeTuning = adventureMeleeTuning(spec.combatKit.primary.profile);
    this.dungeon = spec.levels[0]!;
    for (const role of Object.keys(ROLE_FALLBACK)) {
      this.sprites[role] = engine.sprites.byRole(role, ROLE_FALLBACK[role]!);
    }
    if (!engine.adventurePlayerPoses) {
      throw new Error('Adventure games require a complete generated player pose set');
    }
    this.generatedPlayerPoses = Object.fromEntries(
      Object.entries(engine.adventurePlayerPoses).map(([pose, source]) => [
        pose,
        prepareAdventurePlayerPose(source),
      ]),
    );
    this.generatedBoss = engine.adventureBoss ? prepareAdventureBoss(engine.adventureBoss) : null;
    if (!engine.adventureEnemyAtlas) {
      throw new Error('Adventure games require a complete generated enemy cast');
    }
    this.generatedEnemyCast = prepareAdventureEnemyCast(engine.adventureEnemyAtlas);
    if (!engine.adventureObjectAtlas) {
      throw new Error('Adventure games require a complete generated gameplay-object set');
    }
    this.generatedObjects = prepareAdventureObjects(engine.adventureObjectAtlas);

    const tileArt: Record<string, string> = {
      floor: 'lib:tile_floor',
      wall: 'lib:tile_wall',
      hazard: 'lib:tile_hazard',
      block: 'lib:tile_block',
      pit: 'lib:tile_pit',
      switch: 'lib:tile_switch',
      deco: 'lib:tile_deco',
      doorLocked: 'lib:tile_door_locked',
      doorBoss: 'lib:tile_door_boss',
      doorOpen: 'lib:tile_door_open',
    };
    for (const [name, ref] of Object.entries(tileArt)) {
      // Reskinnable terrain: assign role = the default lib id (e.g. "tile_wall":
      // "lib:castle_wall" or a custom 16x16). bob:false keeps tiles still.
      const assigned = this.spec.sprites.assign[ref.slice(4)] ?? ref;
      const resolved = name === 'floor' ? assigned : adventureHdTileRef(assigned);
      this.tileFrames[name] = engine.sprites.byRef(resolved, false, {
        bob: false,
      }).frames;
    }
    this.wallAutotiles = new TopDownConnectedAutotiles(this.tileFrames['wall']!, 'raised');
    this.pitAutotiles = new TopDownConnectedAutotiles(this.tileFrames['pit']!, 'recessed');
    for (const kind of ['doorOpen', 'doorLocked', 'doorBoss'] as const) {
      const source = this.tileFrames[kind]![0]!;
      this.doorArt[kind] = {
        n: orientDoorCanvas(source, 'n'),
        s: orientDoorCanvas(source, 's'),
        e: orientDoorCanvas(source, 'e'),
        w: orientDoorCanvas(source, 'w'),
      };
    }
    this.roomPlate = engine.adventureRoomPlates;
    this.roomPlateSize = canvasImageSize(this.roomPlate);
    if (!this.roomPlateSize) this.roomPlate = null;

    this.dungeon.rooms.forEach((room, i) => {
      this.posIndex.set(`${room.gridPos.x},${room.gridPos.y}`, i);
      if (room.id === this.dungeon.startRoom) this.startIx = i;
      if (room.id === this.dungeon.bossRoom) this.bossIx = i;
      if (i === 0) {
        this.gMinX = this.gMaxX = room.gridPos.x;
        this.gMinY = this.gMaxY = room.gridPos.y;
      } else {
        this.gMinX = Math.min(this.gMinX, room.gridPos.x);
        this.gMaxX = Math.max(this.gMaxX, room.gridPos.x);
        this.gMinY = Math.min(this.gMinY, room.gridPos.y);
        this.gMaxY = Math.max(this.gMaxY, room.gridPos.y);
      }
    });
    this.measureRoomDepths();

    this.ents = Array.from({ length: BUDGET.maxActiveEntities }, () => ({
      active: false,
      type: 'walker' as AdventureEntityType,
      specIx: -1,
      x: 0,
      y: 0,
      w: 12,
      h: 12,
      dirX: 1,
      dirY: 0,
      t: 0,
      hp: 1,
      fireT: 0,
      stunT: 0,
      hitT: 0,
      kbT: 0,
      kbX: 0,
      kbY: 0,
      wanderT: 0,
      chaseT: 0,
      pauseT: 0,
      lastSwing: -1,
      props: {},
    }));
    this.projs = Array.from({ length: 32 }, () => ({
      active: false,
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      friendly: false,
      arrow: false,
      t: 0,
    }));
    this.bombs = Array.from({ length: 3 }, () => ({ active: false, x: 0, y: 0, fuseT: 0 }));
    this.blocks = Array.from({ length: 16 }, () => ({
      active: false,
      x: 0,
      y: 0,
      tx: 0,
      ty: 0,
      toTx: 0,
      toTy: 0,
      sliding: false,
    }));

    this.playerGrid = {
      cols: COLS,
      rows: ROWS,
      tileSize: TILE_SIZE,
      solidityAt: (tx, ty) => this.solidity(tx, ty, false),
    };
    this.entGrid = {
      cols: COLS,
      rows: ROWS,
      tileSize: TILE_SIZE,
      solidityAt: (tx, ty) => this.solidity(tx, ty, true),
    };
  }

  start(): void {
    const cards = this.spec.story.intro.map((line) => ({
      title: this.spec.meta.title,
      lines: [line],
      portrait: this.engine.portrait,
      artRole: 'intro' as const,
    }));
    this.engine.cards.show(cards, () => this.enterDungeon());
  }

  restart(): void {
    // Pause-menu Restart: back to the last checkpoint (room entry), full health,
    // score/lives/keys/opened-doors kept. A boss fight restarts fresh.
    if (!this.roomReady) return;
    this.hud.health = this.hud.maxHealth;
    this.enterRoom(this.checkpoint.roomIx, this.checkpoint.x, this.checkpoint.y);
    this.invulnT = 1;
  }

  private bot: AdventurePilot | null = null;

  /** Plays the game by itself (see `GameInstance.pilot`). */
  pilot(): HeldButtons | null {
    if (this.phase !== 'play' || !this.roomReady || this.mapOpen) return {};
    this.bot ??= new AdventurePilot();
    const beings: PilotBeing[] = [];
    for (const e of this.ents) {
      if (!e.active) continue;
      const { x, y, w, h } = e;
      if (!isEnemyType(e.type)) {
        if (e.type !== 'npc') beings.push({ kind: 'loot', x, y, w, h, speed: 0 });
        else if (e.props.rescue) beings.push({ kind: 'captive', x, y, w, h, speed: 0 });
        continue;
      }
      const pace = e.props.speed ?? 1;
      const speed = e.type === 'chaser' ? 70 * pace : e.type === 'bruiser' ? 30 * pace : 40 * pace;
      if (e.type === 'walker')
        beings.push({
          kind: 'foe',
          x,
          y,
          w,
          h,
          speed,
          vx: e.dirX * speed,
          vy: e.dirY * speed,
        });
      else beings.push({ kind: 'foe', x, y, w, h, speed: e.type === 'shooter' ? 0 : speed });
    }
    const b = this.boss;
    if (b.active && b.visible) {
      const { x, y, w, h } = b;
      const charging = b.mode === 'charge';
      beings.push({
        kind: 'boss',
        x,
        y,
        w,
        h,
        speed: 0,
        vx: charging ? b.vx : 0,
        vy: charging ? b.vy : 0,
      });
    }
    const opens = (from: number, door: AdventureDoor, to: number): boolean =>
      to >= 0 &&
      (door === 'open' ||
        this.openedDoors.has(this.pairKey(from, to)) ||
        (this.keys > 0 &&
          (door === 'locked' ||
            (this.hasItem && adventurePlayStyle(this.spec) === 'dungeonExpedition'))));
    const doorsOf = (ix: number): PilotDoor[] => {
      const room = this.dungeon.rooms[ix]!;
      return DOOR_GEOM.filter((g) => room.doors[g.dir] !== 'none').map((g) => {
        const neighbor =
          this.posIndex.get(`${room.gridPos.x + g.dx},${room.gridPos.y + g.dy}`) ?? -1;
        return {
          dir: g.dir,
          neighbor,
          cells: g.cells,
          opens: opens(ix, room.doors[g.dir], neighbor),
        };
      });
    };
    return this.bot.think({
      room: this.roomIx,
      cols: COLS,
      rows: ROWS,
      cell: (tx, ty) =>
        this.solidity(tx, ty, false) === 'solid'
          ? 'solid'
          : this.hazardsActive && this.kindAt(tx, ty) === 'hazard'
            ? 'pain'
            : 'free',
      player: { x: this.px, y: this.py, w: PLAYER_W, h: PLAYER_H },
      speed: PLAYER_SPEED,
      safe: this.invulnT > 0.3,
      swingIn: this.meleeCd,
      reach: this.meleeTuning.reach,
      thickness: this.meleeTuning.thickness,
      secondary: this.hasItem ? this.spec.combatKit.secondary.behavior : null,
      beings,
      shots: this.projs.filter((p) => p.active && !p.friendly),
      doors: this.sealed ? [] : doorsOf(this.roomIx),
      nextTo: (ix) =>
        doorsOf(ix)
          .filter((door) => door.opens)
          .map((door) => door.neighbor),
      seen: (ix) => this.visited.has(ix),
    });
  }

  dispose(): void {
    this.engine.music.stopSong();
  }

  // ---------------------------------------------------------------- room flow

  private enterDungeon(): void {
    this.engine.music.playJingle('levelIntro');
    this.engine.cards.show(
      [
        {
          title: this.spec.meta.title,
          lines: [
            this.spec.story.levelIntros[0] ?? '...',
            ADVENTURE_STYLE_CATALOG[adventurePlayStyle(this.spec)].objective,
            `(B) ${this.spec.combatKit.primary.name.toUpperCase()}`,
            `(Y) ${this.spec.combatKit.secondary.name.toUpperCase()}  (A) INTERACT`,
          ],
          portrait: this.engine.portrait,
        },
      ],
      () => this.enterRoom(this.startIx, null, null),
    );
  }

  private enterRoom(ix: number, x: number | null, y: number | null): void {
    this.roomIx = ix;
    this.buildRoom(ix);
    this.roomReady = true;
    if (x === null || y === null) {
      const cell = this.findSpawnCell(ROOM_CENTER_TX, ROOM_CENTER_TY);
      x = cell.tx * TILE_SIZE + 2;
      y = cell.ty * TILE_SIZE + 2;
    }
    this.px = x;
    this.py = y;
    this.checkpoint.roomIx = ix;
    this.checkpoint.x = x;
    this.checkpoint.y = y;
    this.resetTransient();
    this.engine.camera.snap(-VIEW_X, -VIEW_Y);
    this.visited.add(ix);

    if (ix === this.bossIx && adventurePlayStyle(this.spec) === 'puzzleQuest') {
      this.sealed = false;
      this.boss.active = false;
      this.hud.boss = undefined;
      this.engine.music.playSong('boss');
      this.phase = 'play';
      this.showFloat('FINAL SEAL - HOLD EVERY PLATE WITH BLOCKS', 3);
      return;
    }

    if (ix === this.bossIx && !this.bossDefeated) {
      this.sealed = true;
      this.spawnBoss();
      if (!this.bossIntroShown) {
        this.bossIntroShown = true;
        this.phase = 'cards';
        this.engine.music.stopSong();
        this.engine.cards.show(
          [
            {
              title: this.spec.boss.name,
              lines: [
                this.spec.story.bossIntro,
                adventureBossFightHint(this.spec.combatKit),
                'HIT THE BOSS WHILE IT IS VISIBLE.',
              ],
              portrait: this.engine.portrait,
              artRole: 'boss',
            },
          ],
          () => {
            this.engine.music.playSong('boss');
            this.phase = 'play';
            this.showFloat(`(B) ${this.spec.combatKit.primary.name.toUpperCase()} - HIT!`, 3.5);
          },
        );
      } else {
        this.engine.music.playSong('boss');
        this.phase = 'play';
      }
      return;
    }

    this.sealed = false;
    this.boss.active = false;
    this.hud.boss = undefined;
    this.engine.music.playSong('theme');

    // Progress beats at 1/3 and 2/3 of rooms visited.
    const n = this.dungeon.rooms.length;
    const beat1 = this.spec.story.levelIntros[1];
    const beat2 = this.spec.story.levelIntros[2];
    if (!this.beat1Shown && beat1 !== undefined && this.visited.size >= Math.ceil(n / 3)) {
      this.beat1Shown = true;
      this.showBeatCard(beat1);
      return;
    }
    if (!this.beat2Shown && beat2 !== undefined && this.visited.size >= Math.ceil((2 * n) / 3)) {
      this.beat2Shown = true;
      this.showBeatCard(beat2);
      return;
    }
    this.phase = 'play';
  }

  private measureRoomDepths(): void {
    this.roomDepths = new Array<number>(this.dungeon.rooms.length).fill(-1);
    this.roomDepths[this.startIx] = 0;
    const queue = [this.startIx];
    const directions = [
      ['n', 0, -1],
      ['s', 0, 1],
      ['e', 1, 0],
      ['w', -1, 0],
    ] as const;
    for (let head = 0; head < queue.length; head++) {
      const ix = queue[head]!;
      const room = this.dungeon.rooms[ix]!;
      for (const [dir, dx, dy] of directions) {
        if (room.doors[dir] === 'none') continue;
        const neighbor = this.posIndex.get(`${room.gridPos.x + dx},${room.gridPos.y + dy}`);
        if (neighbor === undefined || this.roomDepths[neighbor] !== -1) continue;
        this.roomDepths[neighbor] = this.roomDepths[ix]! + 1;
        queue.push(neighbor);
      }
    }
    for (let ix = 0; ix < this.roomDepths.length; ix++) {
      if ((this.roomDepths[ix] ?? -1) >= 0) continue;
      const room = this.dungeon.rooms[ix]!;
      const start = this.dungeon.rooms[this.startIx]!;
      this.roomDepths[ix] =
        Math.abs(room.gridPos.x - start.gridPos.x) + Math.abs(room.gridPos.y - start.gridPos.y);
    }
    this.maxRoomDepth = Math.max(1, ...this.roomDepths);
  }

  private showBeatCard(line: string): void {
    this.phase = 'cards';
    this.engine.music.playJingle('levelIntro');
    this.engine.cards.show(
      [{ title: this.spec.meta.title, lines: [line], portrait: this.engine.portrait }],
      () => {
        this.phase = 'play';
      },
    );
  }

  private buildRoom(ix: number): void {
    const room = this.dungeon.rooms[ix]!;
    this.room = room;
    this.roomEpoch++;

    for (const b of this.blocks) b.active = false;
    this.hazardCells.length = 0;
    this.switchCells.length = 0;
    this.decoCells.length = 0;

    for (let ty = 0; ty < ROWS; ty++) {
      const rowStr = room.tiles[ty] ?? '';
      for (let tx = 0; tx < COLS; tx++) {
        const ch = rowStr[tx] ?? '.';
        const t = ch === '.' ? 'floor' : (room.legend[ch] ?? 'floor');
        if (t === 'block') {
          this.kinds[ty * COLS + tx] = 'floor';
          for (const b of this.blocks) {
            if (b.active) continue;
            b.active = true;
            b.x = tx * TILE_SIZE;
            b.y = ty * TILE_SIZE;
            b.tx = tx;
            b.ty = ty;
            b.toTx = tx;
            b.toTy = ty;
            b.sliding = false;
            break;
          }
        } else {
          this.kinds[ty * COLS + tx] = t;
          if (t === 'hazard') this.hazardCells.push({ tx, ty });
          else if (t === 'switch') this.switchCells.push({ tx, ty, pressed: false });
          else if (t === 'decoration') this.decoCells.push({ tx, ty });
        }
      }
    }

    // Doors: carve 2-tile openings mid-wall.
    this.doors.length = 0;
    for (const g of DOOR_GEOM) {
      const kind = room.doors[g.dir];
      if (kind === 'none') continue;
      const nIx = this.posIndex.get(`${room.gridPos.x + g.dx},${room.gridPos.y + g.dy}`) ?? -1;
      const opened = kind === 'open' || (nIx >= 0 && this.openedDoors.has(this.pairKey(ix, nIx)));
      const tileKind: TileKind = opened
        ? 'doorOpen'
        : kind === 'locked'
          ? 'doorLocked'
          : 'doorBoss';
      for (const c of g.cells) this.kinds[c.ty * COLS + c.tx] = tileKind;
      this.doors.push({ dir: g.dir, kind, neighbor: nIx, cells: g.cells });
    }

    // Keep each doorway's landing walkable. The opening is carved above, but the
    // tiles the player lands on just inside are author-controlled and can hold a
    // hazard (damage on entry) or a wall/pit (blocked in the doorway). Clear
    // those in the 2 cells inward of every open doorway so entry is always safe.
    for (const g of DOOR_GEOM) {
      if (room.doors[g.dir] === 'none') continue;
      for (const c of g.cells) {
        for (let d = 1; d <= 2; d++) {
          const tx = c.tx - g.dx * d;
          const ty = c.ty - g.dy * d;
          if (tx < 0 || ty < 0 || tx >= COLS || ty >= ROWS) continue;
          const idx = ty * COLS + tx;
          const tk = this.kinds[idx];
          if (tk === 'wall' || tk === 'pit' || tk === 'hazard') {
            this.kinds[idx] = 'floor';
            if (tk === 'hazard') {
              const hi = this.hazardCells.findIndex((h) => h.tx === tx && h.ty === ty);
              if (hi >= 0) this.hazardCells.splice(hi, 1);
            }
          }
        }
      }
    }

    // Entities (respawn on re-entry except collected keys/hearts/items).
    for (const e of this.ents) e.active = false;
    room.entities.forEach((es, i) => {
      if (es.type === 'npc' && this.rescued.has(`${ix}:${i}`)) return;
      const persistent = es.type === 'key' || es.type === 'heart' || es.type === 'item';
      if (persistent && this.collected.has(`${ix}:${i}`)) return;
      this.spawnEnt(es.type, es.x * TILE_SIZE + 8, es.y * TILE_SIZE + 8, i, es.props ?? {});
    });

    const solved = this.solvedPuzzles.get(ix);
    if (solved) {
      this.blocks
        .filter((b) => b.active)
        .forEach((b, i) => {
          const cell = solved[i];
          if (!cell) return;
          b.tx = b.toTx = cell.tx;
          b.ty = b.toTy = cell.ty;
          b.x = cell.tx * TILE_SIZE;
          b.y = cell.ty * TILE_SIZE;
          b.sliding = false;
        });
      this.switchCells.forEach((s) => {
        s.pressed = true;
      });
    }
    this.hazardsActive = !solved;
  }

  private resetTransient(): void {
    for (const p of this.projs) p.active = false;
    for (const bm of this.bombs) bm.active = false;
    this.boom.active = false;
    this.meleeT = 0;
    this.secondaryT = 0;
    this.kbT = 0;
    this.pushT = 0;
    this.floatT = 0;
    this.mapOpen = false;
  }

  private pairKey(a: number, b: number): string {
    const ida = this.dungeon.rooms[a]?.id ?? String(a);
    const idb = this.dungeon.rooms[b]?.id ?? String(b);
    return ida < idb ? `${ida}|${idb}` : `${idb}|${ida}`;
  }

  private spawnEnt(
    type: AdventureEntityType,
    cx: number,
    cy: number,
    specIx: number,
    props: NonNullable<AdventureEntity['props']>,
  ): Ent | null {
    for (const e of this.ents) {
      if (e.active) continue;
      const size = type === 'bruiser' ? 14 : 12;
      e.active = true;
      e.type = type;
      e.specIx = specIx;
      e.w = size;
      e.h = size;
      e.x = cx - size / 2;
      e.y = cy - size / 2;
      e.dirX = this.engine.rng.chance(0.5) ? 1 : -1;
      e.dirY = 0;
      e.t = 0;
      e.hp = Math.max(1, Math.round((type === 'bruiser' ? 3 : 1) * this.diff.hp));
      e.fireT = 0;
      e.stunT = 0;
      e.hitT = 0;
      e.kbT = 0;
      e.kbX = 0;
      e.kbY = 0;
      e.wanderT = 0;
      e.chaseT = 0;
      e.pauseT = 0;
      e.lastSwing = -1;
      e.props = props;
      return e;
    }
    return null;
  }

  // -------------------------------------------------------------- tile logic

  private kindAt(tx: number, ty: number): TileKind {
    if (tx < 0 || ty < 0 || tx >= COLS || ty >= ROWS) return 'wall';
    return this.kinds[ty * COLS + tx]!;
  }

  private blockAt(tx: number, ty: number): BlockObj | null {
    for (const b of this.blocks) {
      if (!b.active) continue;
      if (b.tx === tx && b.ty === ty) return b;
      if (b.sliding && b.toTx === tx && b.toTy === ty) return b;
    }
    return null;
  }

  private solidity(tx: number, ty: number, forEnemy: boolean): Solidity {
    const k = this.kindAt(tx, ty);
    if (k === 'wall' || k === 'pit' || k === 'doorLocked' || k === 'doorBoss') return 'solid';
    if (k === 'doorOpen' && (forEnemy || this.sealed)) return 'solid';
    if (this.blockAt(tx, ty)) return 'solid';
    return 'empty';
  }

  private projBlockedAt(x: number, y: number): boolean {
    const tx = Math.floor(x / TILE_SIZE);
    const ty = Math.floor(y / TILE_SIZE);
    const k = this.kindAt(tx, ty);
    if (k === 'wall' || k === 'doorLocked' || k === 'doorBoss') return true;
    if (k === 'doorOpen' && this.sealed) return true;
    return this.blockAt(tx, ty) !== null;
  }

  private findSpawnCell(targetTx: number, targetTy: number): { tx: number; ty: number } {
    let bestTx = ROOM_CENTER_TX;
    let bestTy = ROOM_CENTER_TY;
    let bestD = Infinity;
    for (let ty = 1; ty < ROWS - 1; ty++) {
      for (let tx = 1; tx < COLS - 1; tx++) {
        const k = this.kindAt(tx, ty);
        if (k !== 'floor' && k !== 'decoration' && k !== 'switch') continue;
        if (this.blockAt(tx, ty)) continue;
        let occupied = false;
        for (const e of this.ents) {
          if (!e.active) continue;
          if (
            Math.floor((e.x + e.w / 2) / TILE_SIZE) === tx &&
            Math.floor((e.y + e.h / 2) / TILE_SIZE) === ty
          ) {
            occupied = true;
            break;
          }
        }
        if (occupied) continue;
        const d = (tx - targetTx) * (tx - targetTx) + (ty - targetTy) * (ty - targetTy);
        if (d < bestD) {
          bestD = d;
          bestTx = tx;
          bestTy = ty;
        }
      }
    }
    return { tx: bestTx, ty: bestTy };
  }

  // ----------------------------------------------------------------- update

  update(dt: number, input: InputSnapshot): void {
    if (this.phase !== 'play' || !this.roomReady) return;

    // Dungeon map overlay pauses gameplay and consumes input.
    if (this.mapOpen) {
      this.mapT += dt;
      if (input.SELECT.pressed || input.B.pressed) {
        this.mapOpen = false;
        this.engine.sfx.play('uiBack');
      }
      return;
    }
    if (input.SELECT.pressed) {
      this.mapOpen = true;
      this.mapT = 0;
      this.engine.sfx.play('uiSelect');
      return;
    }
    if (input.X.pressed && this.room.puzzle && !this.solvedPuzzles.has(this.roomIx)) {
      this.enterRoom(this.roomIx, this.checkpoint.x, this.checkpoint.y);
      this.showFloat('PUZZLE RESET', 1.5);
      this.engine.sfx.play('uiBack');
      return;
    }

    this.playT += dt;
    this.animT += dt;
    this.floatT = Math.max(0, this.floatT - dt);

    const epoch = this.roomEpoch;
    this.updatePlayer(dt, input);
    if (this.phase !== 'play' || epoch !== this.roomEpoch) return;
    this.updateBlocks(dt);
    this.updateSwitches();
    if (this.phase !== 'play') return;
    this.updateEnemies(dt);
    if (this.phase !== 'play' || epoch !== this.roomEpoch) return;
    if (this.boss.active) this.updateBoss(dt);
    if (this.phase !== 'play' || epoch !== this.roomEpoch) return;
    this.updateProjectiles(dt);
    if (this.phase !== 'play' || epoch !== this.roomEpoch) return;
    this.updateBombs(dt);
    if (this.phase !== 'play' || epoch !== this.roomEpoch) return;
    this.updateBoomerang(dt);
  }

  // ----------------------------------------------------------------- player

  private updatePlayer(dt: number, input: InputSnapshot): void {
    const epoch = this.roomEpoch;
    this.invulnT = Math.max(0, this.invulnT - dt);
    this.meleeT = Math.max(0, this.meleeT - dt);
    this.meleeCd = Math.max(0, this.meleeCd - dt);
    this.secondaryT = Math.max(0, this.secondaryT - dt);
    this.bowCd = Math.max(0, this.bowCd - dt);
    this.bombCd = Math.max(0, this.bombCd - dt);
    this.bumpCd = Math.max(0, this.bumpCd - dt);

    let mvx = 0;
    let mvy = 0;
    if (this.kbT > 0) {
      this.kbT -= dt;
      mvx = this.kbVX * dt;
      mvy = this.kbVY * dt;
      this.moving = false;
    } else {
      const h = (input.LEFT.held ? -1 : 0) + (input.RIGHT.held ? 1 : 0);
      const v = (input.UP.held ? -1 : 0) + (input.DOWN.held ? 1 : 0);
      if (input.LEFT.pressed || input.RIGHT.pressed) this.lastAxis = 'h';
      if (input.UP.pressed || input.DOWN.pressed) this.lastAxis = 'v';
      let dx = 0;
      let dy = 0;
      if (h !== 0 && v !== 0) {
        if (this.lastAxis === 'h') dx = h;
        else dy = v;
      } else {
        dx = h;
        dy = v;
      }
      if (dx !== 0) this.facing = dx > 0 ? 'right' : 'left';
      else if (dy !== 0) this.facing = dy > 0 ? 'down' : 'up';
      this.moving = dx !== 0 || dy !== 0;
      mvx = dx * PLAYER_SPEED * dt;
      mvy = dy * PLAYER_SPEED * dt;

      if (input.B.pressed && this.meleeCd <= 0) {
        this.meleeT = this.meleeTuning.activeS;
        this.meleeCd = this.meleeTuning.cooldownS;
        this.swingId++;
        this.engine.sfx.play('shoot');
      }
      if (input.Y.pressed && this.useSecondary()) this.secondaryT = 0.24;
      if (input.A.pressed) this.tryInteract();
    }
    if (this.phase !== 'play') return;

    this.pbox.x = this.px;
    this.pbox.y = this.py;
    const moved = moveAABB(this.playerGrid, this.pbox, mvx, mvy);
    this.px = moved.x;
    this.py = moved.y;

    if (this.tryRoomTransition()) return;
    this.px = Math.max(0, Math.min(ROOM_W - PLAYER_W, this.px));
    this.py = Math.max(0, Math.min(ROOM_H - PLAYER_H, this.py));
    this.pbox.x = this.px;
    this.pbox.y = this.py;

    // Bumping into locked doors / pushable blocks.
    if (this.kbT <= 0 && (moved.hitX || moved.hitY) && (mvx !== 0 || mvy !== 0)) {
      const dx = moved.hitX ? Math.sign(mvx) : 0;
      const dy = !moved.hitX && moved.hitY ? Math.sign(mvy) : 0;
      if (dx !== 0 || dy !== 0) {
        const probeX = this.px + PLAYER_W / 2 + dx * (PLAYER_W / 2 + 3);
        const probeY = this.py + PLAYER_H / 2 + dy * (PLAYER_H / 2 + 3);
        const tx = Math.floor(probeX / TILE_SIZE);
        const ty = Math.floor(probeY / TILE_SIZE);
        const k = this.kindAt(tx, ty);
        if (k === 'doorLocked' || k === 'doorBoss') {
          if (this.bumpCd <= 0) this.tryUnlock(tx, ty);
          this.pushT = 0;
        } else {
          const blk = this.blockAt(tx, ty);
          if (blk && !blk.sliding) {
            if (this.pushDX === dx && this.pushDY === dy) this.pushT += dt;
            else {
              this.pushT = dt;
              this.pushDX = dx;
              this.pushDY = dy;
            }
            if (this.pushT >= ADVENTURE_PUSH_DELAY) {
              this.tryPushBlock(blk, dx, dy);
              this.pushT = 0;
            }
          } else {
            this.pushT = 0;
          }
        }
      }
    } else {
      this.pushT = 0;
    }

    // Hazard tiles (deactivated while all switches are pressed).
    if (this.hazardsActive && this.invulnT <= 0) {
      const ctx = Math.floor((this.px + PLAYER_W / 2) / TILE_SIZE);
      const cty = Math.floor((this.py + PLAYER_H / 2) / TILE_SIZE);
      if (this.kindAt(ctx, cty) === 'hazard') {
        this.hurtPlayer(ctx * TILE_SIZE + 8, cty * TILE_SIZE + 8, PLAYER_KB);
        if (this.roomEpoch !== epoch || this.phase !== 'play') return;
      }
    }

    if (this.meleeT > 0) this.updateMeleeHits();
  }

  private tryRoomTransition(): boolean {
    if (this.sealed) return false;
    const cx = this.px + PLAYER_W / 2;
    const cy = this.py + PLAYER_H / 2;
    const inNS = cx >= DOOR_LEFT_TX * TILE_SIZE && cx < (DOOR_RIGHT_TX + 1) * TILE_SIZE;
    const inEW = cy >= DOOR_TOP_TY * TILE_SIZE && cy < (DOOR_BOTTOM_TY + 1) * TILE_SIZE;
    if (this.py < 2 && inNS && this.doorIsOpen('n')) return this.goThrough('n');
    if (this.py + PLAYER_H > ROOM_H - 2 && inNS && this.doorIsOpen('s')) return this.goThrough('s');
    if (this.px + PLAYER_W > ROOM_W - 2 && inEW && this.doorIsOpen('e')) return this.goThrough('e');
    if (this.px < 2 && inEW && this.doorIsOpen('w')) return this.goThrough('w');
    return false;
  }

  private doorIsOpen(dir: Dir): boolean {
    for (const d of this.doors) {
      if (d.dir !== dir) continue;
      const c = d.cells[0]!;
      return this.kindAt(c.tx, c.ty) === 'doorOpen' && d.neighbor >= 0;
    }
    return false;
  }

  private goThrough(dir: Dir): boolean {
    let neighbor = -1;
    for (const d of this.doors) if (d.dir === dir) neighbor = d.neighbor;
    if (neighbor < 0) return false;
    const midX = ROOM_CENTER_TX * TILE_SIZE - PLAYER_W / 2;
    const midY = ROOM_CENTER_TY * TILE_SIZE - PLAYER_H / 2;
    let x = midX;
    let y = midY;
    if (dir === 'n') {
      x = midX;
      y = ROOM_H - TILE_SIZE - PLAYER_H - 2; // just inside the south door
    } else if (dir === 's') {
      x = midX;
      y = TILE_SIZE + 2;
    } else if (dir === 'e') {
      x = TILE_SIZE + 2;
      y = midY;
    } else {
      x = ROOM_W - TILE_SIZE - PLAYER_W - 2;
      y = midY;
    }
    this.enterRoom(neighbor, x, y);
    return true;
  }

  private tryUnlock(tx: number, ty: number): void {
    for (const d of this.doors) {
      let hit = false;
      for (const c of d.cells) if (c.tx === tx && c.ty === ty) hit = true;
      if (!hit) continue;
      const k = this.kindAt(tx, ty);
      if (k !== 'doorLocked' && k !== 'doorBoss') return;
      this.bumpCd = 0.6;
      const itemGateHint =
        k === 'doorBoss'
          ? adventureBossGateHint(this.hasItem, this.spec.combatKit.secondary.name)
          : null;
      if (k === 'doorBoss') {
        const style = adventurePlayStyle(this.spec);
        const needed =
          style === 'puzzleQuest'
            ? this.dungeon.rooms.filter((room) => room.puzzle && room.id !== this.dungeon.bossRoom)
                .length - this.solvedPuzzles.size
            : style === 'rescueRaid'
              ? (this.dungeon.rescueTarget ?? 3) - this.rescued.size
              : 0;
        if (needed > 0) {
          this.showFloat(
            style === 'puzzleQuest'
              ? `SOLVE ${needed} MORE SEALS`
              : `RESCUE ${needed} MORE CAPTIVES`,
            1.8,
          );
          this.engine.sfx.play('uiBack');
          return;
        }
      }
      if (itemGateHint) {
        this.showFloat(itemGateHint, 1.8);
        this.engine.sfx.play('uiBack');
        return;
      }
      if (this.keys > 0) {
        this.keys--;
        this.hud.keys = this.keys;
        if (d.neighbor >= 0) this.openedDoors.add(this.pairKey(this.roomIx, d.neighbor));
        for (const c of d.cells) this.kinds[c.ty * COLS + c.tx] = 'doorOpen';
        this.engine.sfx.play('powerup');
        const c0 = d.cells[0]!;
        this.engine.particles.burst(c0.tx * TILE_SIZE + 16, c0.ty * TILE_SIZE + 8, 14, {
          color: this.spec.palette[13] ?? '#ffd75e',
          speed: 60,
          gravity: 20,
        });
      } else {
        this.showFloat('(need a key)');
        this.engine.sfx.play('uiBack');
      }
      return;
    }
  }

  private tryPushBlock(b: BlockObj, dx: number, dy: number): void {
    if (this.solvedPuzzles.has(this.roomIx)) return;
    const nx = b.tx + dx;
    const ny = b.ty + dy;
    if (nx < 1 || nx > COLS - 2 || ny < 1 || ny > ROWS - 2) return;
    const k = this.kindAt(nx, ny);
    if (k !== 'floor' && k !== 'switch') return;
    if (this.blockAt(nx, ny)) return;
    this.tmpBox.x = nx * TILE_SIZE;
    this.tmpBox.y = ny * TILE_SIZE;
    this.tmpBox.w = TILE_SIZE;
    this.tmpBox.h = TILE_SIZE;
    for (const e of this.ents) {
      if (e.active && aabbOverlap(this.tmpBox, e)) return;
    }
    if (aabbOverlap(this.tmpBox, this.pbox)) return;
    b.toTx = nx;
    b.toTy = ny;
    b.sliding = true;
  }

  private updateBlocks(dt: number): void {
    for (const b of this.blocks) {
      if (!b.active || !b.sliding) continue;
      const gx = b.toTx * TILE_SIZE;
      const gy = b.toTy * TILE_SIZE;
      const step = ADVENTURE_BLOCK_SLIDE_SPEED * dt;
      const dx = gx - b.x;
      const dy = gy - b.y;
      if (Math.abs(dx) <= step && Math.abs(dy) <= step) {
        b.x = gx;
        b.y = gy;
        b.tx = b.toTx;
        b.ty = b.toTy;
        b.sliding = false;
      } else {
        b.x += Math.sign(dx) * Math.min(step, Math.abs(dx));
        b.y += Math.sign(dy) * Math.min(step, Math.abs(dy));
      }
    }
  }

  private updateSwitches(): void {
    if (this.solvedPuzzles.has(this.roomIx)) return;
    if (this.switchCells.length === 0) {
      this.hazardsActive = true;
      return;
    }
    const hazardsWereActive = this.hazardsActive;
    let pressed = 0;
    let newlyPressed = false;
    const pcx = Math.floor((this.px + PLAYER_W / 2) / TILE_SIZE);
    const pcy = Math.floor((this.py + PLAYER_H / 2) / TILE_SIZE);
    for (const s of this.switchCells) {
      let on = pcx === s.tx && pcy === s.ty;
      if (!on) {
        for (const b of this.blocks) {
          if (!b.active) continue;
          if (
            Math.floor((b.x + 8) / TILE_SIZE) === s.tx &&
            Math.floor((b.y + 8) / TILE_SIZE) === s.ty
          ) {
            on = true;
            break;
          }
        }
      }
      if (on && !s.pressed) {
        this.engine.sfx.play('uiSelect');
        newlyPressed = true;
      }
      s.pressed = on;
      if (on) pressed++;
    }
    this.hazardsActive = pressed < this.switchCells.length;
    if (
      this.room.puzzle &&
      this.switchCells.every((s) =>
        this.blocks.some((b) => b.active && !b.sliding && b.tx === s.tx && b.ty === s.ty),
      )
    ) {
      this.solvedPuzzles.set(
        this.roomIx,
        this.blocks.filter((b) => b.active).map((b) => ({ tx: b.tx, ty: b.ty })),
      );
      this.hazardsActive = false;
      this.hud.score += this.spec.scoring.events.levelClear;
      this.engine.sfx.play('powerup');
      this.showFloat(
        `SEAL SOLVED ${this.solvedPuzzles.size}/${this.dungeon.rooms.filter((room) => room.puzzle).length}`,
        2,
      );
      if (
        this.roomIx === this.bossIx &&
        this.solvedPuzzles.size === this.dungeon.rooms.filter((room) => room.puzzle).length
      )
        this.finishQuest();
      return;
    }
    if (hazardsWereActive !== this.hazardsActive) {
      this.showFloat(this.hazardsActive ? 'HAZARDS REARMED' : 'HAZARDS RETRACTED', 1.4);
    } else if (newlyPressed) {
      this.showFloat(`PLATES ${pressed}/${this.switchCells.length}`, 1.1);
    }
  }

  // ------------------------------------------------------ primary & secondary

  private setMeleeBox(): void {
    const b = this.meleeBox;
    const reach = this.meleeTuning.reach;
    const thickness = this.meleeTuning.thickness;
    if (this.facing === 'right') {
      b.x = this.px + PLAYER_W;
      b.y = this.py + PLAYER_H / 2 - thickness / 2;
      b.w = reach;
      b.h = thickness;
    } else if (this.facing === 'left') {
      b.x = this.px - reach;
      b.y = this.py + PLAYER_H / 2 - thickness / 2;
      b.w = reach;
      b.h = thickness;
    } else if (this.facing === 'up') {
      b.x = this.px + PLAYER_W / 2 - thickness / 2;
      b.y = this.py - reach;
      b.w = thickness;
      b.h = reach;
    } else {
      b.x = this.px + PLAYER_W / 2 - thickness / 2;
      b.y = this.py + PLAYER_H;
      b.w = thickness;
      b.h = reach;
    }
  }

  private updateMeleeHits(): void {
    this.setMeleeBox();
    for (const e of this.ents) {
      if (!e.active || !isEnemyType(e.type)) continue;
      if (e.lastSwing === this.swingId) continue;
      if (!aabbOverlap(this.meleeBox, e)) continue;
      e.lastSwing = this.swingId;
      this.damageEnemy(e, 1, this.meleeTuning.knockback);
    }
    const b = this.boss;
    if (
      b.active &&
      b.visible &&
      b.invulnT <= 0 &&
      aabbOverlap(this.meleeBox, setAdventureBossHurtbox(this.bossHurtbox, b))
    ) {
      this.damageBoss(1);
    }
  }

  private useSecondary(): boolean {
    if (!this.hasItem) {
      this.engine.sfx.play('uiBack');
      this.showFloat(`(find ${this.spec.combatKit.secondary.name})`);
      return false;
    }
    const fx = this.facing === 'left' ? -1 : this.facing === 'right' ? 1 : 0;
    const fy = this.facing === 'up' ? -1 : this.facing === 'down' ? 1 : 0;
    const cx = this.px + PLAYER_W / 2;
    const cy = this.py + PLAYER_H / 2;
    switch (this.spec.combatKit.secondary.behavior) {
      case 'returning': {
        if (this.boom.active) return false;
        this.boom.active = true;
        this.boom.back = false;
        this.boom.t = 0;
        this.boom.x = cx;
        this.boom.y = cy;
        this.boom.sx = cx;
        this.boom.sy = cy;
        this.boom.vx = fx * BOOM_SPEED;
        this.boom.vy = fy * BOOM_SPEED;
        this.engine.sfx.play('shoot');
        return true;
      }
      case 'blast': {
        if (this.bombCd > 0) return false;
        for (const bm of this.bombs) {
          if (bm.active) continue;
          bm.active = true;
          bm.x = cx;
          bm.y = cy;
          bm.fuseT = BOMB_FUSE;
          this.bombCd = BOMB_COOLDOWN;
          this.engine.sfx.play('uiSelect');
          return true;
        }
        return false;
      }
      case 'shot': {
        if (this.bowCd > 0) return false;
        let airborne = 0;
        for (const p of this.projs) if (p.active && p.friendly && p.arrow) airborne++;
        if (airborne >= MAX_ARROWS) return false;
        if (
          this.fireProj(cx + fx * 10, cy + fy * 10, fx * ARROW_SPEED, fy * ARROW_SPEED, true, true)
        ) {
          this.bowCd = BOW_COOLDOWN;
          this.engine.sfx.play('shoot');
          return true;
        }
        return false;
      }
    }
  }

  private tryInteract(): void {
    const cx = this.px + PLAYER_W / 2;
    const cy = this.py + PLAYER_H / 2;
    if (
      adventurePlayStyle(this.spec) === 'rescueRaid' &&
      this.roomIx === this.startIx &&
      Math.hypot(cx - ROOM_W / 2, cy - ROOM_H / 2) <= 28
    ) {
      if (this.rescued.size >= (this.dungeon.rescueTarget ?? 3) && this.bossDefeated)
        this.finishQuest();
      else
        this.showFloat(
          this.bossDefeated ? 'RESCUE MORE CAPTIVES' : 'RESCUE CAPTIVES AND DEFEAT THE GUARDIAN',
          2,
        );
      return;
    }
    for (const e of this.ents) {
      if (!e.active || e.type !== 'npc') continue;
      const dx = e.x + e.w / 2 - cx;
      const dy = e.y + e.h / 2 - cy;
      if (Math.hypot(dx, dy) > 20) continue;
      if (adventurePlayStyle(this.spec) === 'rescueRaid' && e.props.rescue) {
        this.rescued.add(`${this.roomIx}:${e.specIx}`);
        e.active = false;
        this.hud.score += this.spec.scoring.events.pickup * 5;
        this.engine.sfx.play('powerup');
        this.showFloat(`RESCUED ${this.rescued.size}/${this.dungeon.rescueTarget ?? 3}`, 2);
        this.engine.cards.show([
          { title: 'RESCUED', lines: [e.props.dialog ?? 'Thank you!'], portrait: null },
        ]);
        return;
      }
      this.engine.cards.show([
        { title: 'KEEPER', lines: [e.props.dialog ?? '...'], portrait: null },
      ]);
      return;
    }
  }

  private showFloat(text: string, duration = 1): void {
    this.floatText = text;
    this.floatT = duration;
    this.floatX = this.px + PLAYER_W / 2;
    this.floatY = this.py;
  }

  // ------------------------------------------------------------- hurt & death

  private hurtPlayer(srcX: number, srcY: number, kbPx: number): void {
    if (this.invulnT > 0) return;
    this.hud.health--;
    this.invulnT = FEEL.invulnMs / 1000;
    const dx = this.px + PLAYER_W / 2 - srcX;
    const dy = this.py + PLAYER_H / 2 - srcY;
    const len = Math.max(1, Math.hypot(dx, dy));
    this.kbT = 0.25;
    this.kbVX = (dx / len) * (kbPx / 0.25);
    this.kbVY = (dy / len) * (kbPx / 0.25);
    this.engine.sfx.play('hurt');
    this.engine.shake(FEEL.screenShakeMs, 3);
    this.engine.hitStop(FEEL.hitStopMs);
    if (this.hud.health <= 0) this.killPlayer();
  }

  private killPlayer(): void {
    this.hud.lives--;
    this.engine.sfx.play('die');
    this.engine.particles.burst(this.px + PLAYER_W / 2, this.py + PLAYER_H / 2, 18, {
      color: this.spec.palette[5] ?? '#38b764',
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
    this.hud.health = Math.min(3, this.hud.maxHealth);
    if (this.boss.active && this.roomIx === this.bossIx) {
      // Boss retry in place: boss keeps its HP, everyone repositions.
      this.roomEpoch++;
      this.px = this.checkpoint.x;
      this.py = this.checkpoint.y;
      this.resetTransient();
      const b = this.boss;
      b.mode = 'idle';
      b.t = 0;
      b.visible = true;
      this.placeBoss();
    } else {
      this.enterRoom(this.checkpoint.roomIx, this.checkpoint.x, this.checkpoint.y);
    }
    this.invulnT = 1.5;
  }

  // ---------------------------------------------------------------- entities

  private updateEnemies(dt: number): void {
    const epoch = this.roomEpoch;
    for (const e of this.ents) {
      if (!e.active) continue;
      e.t += dt;
      e.hitT = Math.max(0, e.hitT - dt);
      if (!isEnemyType(e.type)) {
        if (e.type !== 'npc' && aabbOverlap(this.pbox, e)) this.collect(e);
        continue;
      }

      if (e.kbT > 0) {
        e.kbT -= dt;
        const m = moveAABB(this.entGrid, e, e.kbX * dt, e.kbY * dt);
        e.x = m.x;
        e.y = m.y;
      } else if (e.stunT > 0) {
        e.stunT -= dt;
      } else {
        this.runEnemyAI(e, dt);
      }

      if (this.invulnT <= 0 && aabbOverlap(this.pbox, e)) {
        this.hurtPlayer(e.x + e.w / 2, e.y + e.h / 2, e.type === 'bruiser' ? 130 : PLAYER_KB);
        if (this.roomEpoch !== epoch || this.phase !== 'play') return;
      }
    }
  }

  private runEnemyAI(e: Ent, dt: number): void {
    const pcx = this.px + PLAYER_W / 2;
    const pcy = this.py + PLAYER_H / 2;
    const ecx = e.x + e.w / 2;
    const ecy = e.y + e.h / 2;
    switch (e.type) {
      case 'walker': {
        const speed = 40 * (e.props.speed ?? 1);
        e.wanderT -= dt;
        if (e.wanderT <= 0) this.pickWanderDir(e);
        const m = moveAABB(this.entGrid, e, e.dirX * speed * dt, e.dirY * speed * dt);
        e.x = m.x;
        e.y = m.y;
        if (m.hitX || m.hitY) this.pickWanderDir(e);
        break;
      }
      case 'flyer': {
        const speed = 40 * (e.props.speed ?? 1);
        if (e.pauseT > 0) {
          e.pauseT -= dt;
        } else {
          e.chaseT += dt;
          const dx = pcx - ecx;
          const dy = pcy - ecy;
          const len = Math.max(1, Math.hypot(dx, dy));
          e.x += (dx / len) * speed * dt;
          e.y += (dy / len) * speed * dt;
          e.dirX = dx >= 0 ? 1 : -1;
          if (e.chaseT >= 2) {
            e.chaseT = 0;
            e.pauseT = 0.5;
          }
        }
        e.x = Math.max(TILE_SIZE, Math.min(ROOM_W - TILE_SIZE - e.w, e.x));
        e.y = Math.max(TILE_SIZE, Math.min(ROOM_H - TILE_SIZE - e.h, e.y));
        break;
      }
      case 'shooter': {
        e.fireT += dt;
        e.dirX = adventureShooterFacingDirection(pcx, ecx, e.dirX);
        if (e.fireT >= 2.2 / this.diff.fire) {
          e.fireT = 0;
          const muzzle = adventureShooterMuzzlePoint(e, e.dirX);
          const dx = pcx - muzzle.x;
          const dy = pcy - muzzle.y;
          const len = Math.max(1, Math.hypot(dx, dy));
          this.fireProj(
            muzzle.x,
            muzzle.y,
            (dx / len) * ENEMY_SHOT_SPEED,
            (dy / len) * ENEMY_SHOT_SPEED,
            false,
            false,
          );
          this.engine.sfx.play('shoot');
        }
        break;
      }
      case 'chaser':
      case 'bruiser': {
        const speed = (e.type === 'chaser' ? 70 : 30) * (e.props.speed ?? 1);
        const dx = pcx - ecx;
        const dy = pcy - ecy;
        const len = Math.max(1, Math.hypot(dx, dy));
        const m = moveAABB(this.entGrid, e, (dx / len) * speed * dt, (dy / len) * speed * dt);
        e.x = m.x;
        e.y = m.y;
        e.dirX = dx >= 0 ? 1 : -1;
        break;
      }
      case 'npc':
      case 'key':
      case 'heart':
      case 'item':
        break;
    }
  }

  private pickWanderDir(e: Ent): void {
    const r = this.engine.rng.int(0, 3);
    e.dirX = r === 0 ? 1 : r === 1 ? -1 : 0;
    e.dirY = r === 2 ? 1 : r === 3 ? -1 : 0;
    e.wanderT = this.engine.rng.range(0.7, 1.8);
  }

  private damageEnemy(e: Ent, dmg: number, kbPx: number): void {
    e.hp -= dmg;
    e.hitT = 0.3;
    const dx = e.x + e.w / 2 - (this.px + PLAYER_W / 2);
    const dy = e.y + e.h / 2 - (this.py + PLAYER_H / 2);
    const len = Math.max(1, Math.hypot(dx, dy));
    e.kbT = 0.2;
    e.kbX = (dx / len) * (kbPx / 0.2);
    e.kbY = (dy / len) * (kbPx / 0.2);
    this.engine.sfx.play('hit');
    this.engine.particles.burst(e.x + e.w / 2, e.y + e.h / 2, 5, {
      color: this.spec.palette[8] ?? '#b13e53',
      speed: 70,
    });
    if (e.hp <= 0) this.killEnemy(e);
  }

  private killEnemy(e: Ent): void {
    e.active = false;
    this.hud.score += this.spec.scoring.events.enemyKill;
    this.engine.hitStop(40);
    this.engine.particles.burst(e.x + e.w / 2, e.y + e.h / 2, 12, {
      color: this.spec.palette[8] ?? '#b13e53',
      speed: 90,
    });
    if (this.engine.rng.chance(0.15)) {
      this.spawnEnt('heart', e.x + e.w / 2, e.y + e.h / 2, -1, {});
    }
  }

  private collect(e: Ent): void {
    e.active = false;
    if (e.specIx >= 0) this.collected.add(`${this.roomIx}:${e.specIx}`);
    switch (e.type) {
      case 'key':
        this.keys++;
        this.hud.keys = this.keys;
        this.hud.score += this.spec.scoring.events.pickup;
        this.engine.sfx.play('pickup');
        this.engine.particles.burst(e.x + e.w / 2, e.y + e.h / 2, 6, {
          color: this.spec.palette[13] ?? '#ffd75e',
          speed: 45,
          gravity: 60,
        });
        break;
      case 'heart':
        this.hud.health = Math.min(this.hud.maxHealth, this.hud.health + 1);
        this.hud.score += this.spec.scoring.events.pickup;
        this.engine.sfx.play('pickup');
        break;
      case 'item':
        this.hasItem = true;
        this.hud.score += this.spec.scoring.events.pickup;
        this.engine.sfx.play('powerup');
        this.engine.particles.burst(e.x + e.w / 2, e.y + e.h / 2, 16, {
          color: this.spec.palette[7] ?? '#ffcd75',
          speed: 60,
          gravity: -20,
        });
        this.showFloat(`GOT ${this.spec.combatKit.secondary.name.toUpperCase()}!`);
        break;
      default:
        break;
    }
  }

  // -------------------------------------------------------------------- boss

  private spawnBoss(): void {
    const b = this.boss;
    b.active = true;
    b.visible = true;
    b.hp = this.spec.boss.hp;
    b.maxHp = this.spec.boss.hp;
    b.phaseIx = 0;
    b.invulnT = 0;
    b.mode = 'idle';
    b.t = 0;
    b.vx = 0;
    b.vy = 0;
    b.angle = 0;
    b.emitT = 0;
    b.emits = 0;
    this.placeBoss();
    this.hud.boss = { hp: b.hp, maxHp: b.maxHp, name: this.spec.boss.name };
  }

  private placeBoss(): void {
    const cell = this.findSpawnCell(ROOM_CENTER_TX, Math.floor(ROWS / 3));
    this.boss.x = cell.tx * TILE_SIZE + 8 - this.boss.w / 2;
    this.boss.y = cell.ty * TILE_SIZE + 8 - this.boss.h / 2;
  }

  private bossFitsAt(x: number, y: number): boolean {
    if (
      x < TILE_SIZE ||
      y < TILE_SIZE ||
      x + 24 > ROOM_W - TILE_SIZE ||
      y + 24 > ROOM_H - TILE_SIZE
    )
      return false;
    const pts = 23;
    for (let iy = 0; iy <= 1; iy++) {
      for (let ix = 0; ix <= 1; ix++) {
        const tx = Math.floor((x + 1 + ix * pts) / TILE_SIZE);
        const ty = Math.floor((y + 1 + iy * pts) / TILE_SIZE);
        if (this.solidity(tx, ty, true) === 'solid') return false;
      }
    }
    return true;
  }

  private updateBoss(dt: number): void {
    const b = this.boss;
    b.t += dt;
    b.invulnT = Math.max(0, b.invulnT - dt);
    const phases = this.spec.boss.phases;
    const phaseIx = Math.min(phases.length - 1, Math.floor((1 - b.hp / b.maxHp) * phases.length));
    if (phaseIx !== b.phaseIx) {
      b.phaseIx = phaseIx;
      this.engine.shake(300, 4);
      this.engine.particles.burst(b.x + b.w / 2, b.y + b.h / 2, 20, {
        color: this.spec.palette[11] ?? '#e04040',
        speed: 130,
      });
    }
    const phase = phases[b.phaseIx]!;
    const tempo = phase.tempo;
    if (b.mode !== 'charge') b.dirX = this.px >= b.x ? 1 : -1;

    switch (b.mode) {
      case 'idle': {
        if (b.t >= 1.2 / tempo) this.startBossPattern(phase.pattern);
        break;
      }
      case 'telegraph': {
        if (b.t >= 0.5) {
          const dx = this.px + PLAYER_W / 2 - (b.x + b.w / 2);
          const dy = this.py + PLAYER_H / 2 - (b.y + b.h / 2);
          const len = Math.max(1, Math.hypot(dx, dy));
          b.vx = (dx / len) * 200 * tempo;
          b.vy = (dy / len) * 200 * tempo;
          b.mode = 'charge';
          b.t = 0;
        }
        break;
      }
      case 'charge': {
        const m = moveAABB(this.entGrid, b, b.vx * dt, b.vy * dt);
        b.x = m.x;
        b.y = m.y;
        if (m.hitX) {
          b.vx = -b.vx;
          this.engine.shake(120, 2);
        }
        if (m.hitY) {
          b.vy = -b.vy;
          this.engine.shake(120, 2);
        }
        if (b.t >= 2.2) {
          b.mode = 'idle';
          b.t = 0;
        }
        break;
      }
      case 'vanish': {
        if (b.t >= 0.6) {
          this.teleportBoss();
          for (let i = 0; i < 4; i++) {
            const a = (i * Math.PI) / 2 + Math.PI / 4;
            this.fireProj(
              b.x + b.w / 2,
              b.y + b.h / 2,
              Math.cos(a) * BOSS_SHOT_SPEED,
              Math.sin(a) * BOSS_SHOT_SPEED,
              false,
              false,
            );
          }
          this.engine.sfx.play('shoot');
          b.visible = true;
          b.mode = 'idle';
          b.t = 0;
        }
        break;
      }
      case 'spiral': {
        b.emitT += dt;
        const interval = 0.5 / tempo;
        if (b.emitT >= interval) {
          b.emitT -= interval;
          for (let i = 0; i < 4; i++) {
            const a = b.angle + (i * Math.PI) / 2;
            this.fireProj(
              b.x + b.w / 2,
              b.y + b.h / 2,
              Math.cos(a) * BOSS_SHOT_SPEED,
              Math.sin(a) * BOSS_SHOT_SPEED,
              false,
              false,
            );
          }
          b.angle += Math.PI / 6; // 30 degrees per emission
          b.emits++;
          this.engine.sfx.play('shoot');
          if (b.emits >= 6) {
            b.mode = 'idle';
            b.t = 0;
          }
        }
        break;
      }
    }

    if (b.visible && this.invulnT <= 0 && aabbOverlap(this.pbox, b)) {
      this.hurtPlayer(b.x + b.w / 2, b.y + b.h / 2, 110);
    }
    if (b.active)
      this.hud.boss = { hp: Math.max(0, b.hp), maxHp: b.maxHp, name: this.spec.boss.name };
  }

  private startBossPattern(pattern: 'charge' | 'teleport' | 'spiral' | 'summon'): void {
    const b = this.boss;
    b.t = 0;
    switch (pattern) {
      case 'charge':
        b.mode = 'telegraph';
        break;
      case 'teleport':
        b.mode = 'vanish';
        b.visible = false;
        this.engine.particles.burst(b.x + b.w / 2, b.y + b.h / 2, 10, {
          color: this.spec.palette[10] ?? '#5d275d',
          speed: 60,
          gravity: 0,
        });
        break;
      case 'spiral':
        b.mode = 'spiral';
        b.emitT = 0;
        b.emits = 0;
        break;
      case 'summon': {
        let summons = 0;
        for (const e of this.ents)
          if (e.active && e.type === 'walker' && e.specIx === -2) summons++;
        for (let i = summons; i < 2; i++) {
          const cell = this.findSpawnCell(
            Math.floor((b.x + b.w / 2) / TILE_SIZE) - 2 + i * 4,
            Math.floor((b.y + b.h / 2) / TILE_SIZE) + 1,
          );
          const m = this.spawnEnt('walker', cell.tx * TILE_SIZE + 8, cell.ty * TILE_SIZE + 8, -2, {
            speed: 1.2,
          });
          if (m) {
            this.engine.particles.burst(m.x + m.w / 2, m.y + m.h / 2, 8, {
              color: this.spec.palette[10] ?? '#5d275d',
              speed: 70,
            });
          }
        }
        b.mode = 'idle';
        break;
      }
    }
  }

  private teleportBoss(): void {
    const b = this.boss;
    for (let attempt = 0; attempt < 10; attempt++) {
      const a = this.engine.rng.range(0, Math.PI * 2);
      const x = this.px + PLAYER_W / 2 + Math.cos(a) * 3 * TILE_SIZE - b.w / 2;
      const y = this.py + PLAYER_H / 2 + Math.sin(a) * 3 * TILE_SIZE - b.h / 2;
      if (this.bossFitsAt(x, y)) {
        b.x = x;
        b.y = y;
        this.engine.particles.burst(x + b.w / 2, y + b.h / 2, 10, {
          color: this.spec.palette[10] ?? '#5d275d',
          speed: 60,
          gravity: 0,
        });
        return;
      }
    }
    this.placeBoss();
  }

  private damageBoss(dmg: number): void {
    const b = this.boss;
    if (!b.active || !b.visible || b.invulnT > 0) return;
    b.hp -= dmg;
    b.invulnT = 0.4;
    this.hud.score += this.spec.scoring.events.bossHit;
    this.engine.sfx.play('hit');
    this.engine.hitStop(FEEL.hitStopMs);
    this.engine.shake(150, 2);
    this.engine.particles.burst(b.x + b.w / 2, b.y + 4, 12, {
      color: this.spec.palette[9] ?? '#ef7d57',
      speed: 100,
    });
    if (b.hp <= 0) this.defeatBoss();
  }

  private defeatBoss(): void {
    const b = this.boss;
    b.active = false;
    this.sealed = false;
    this.bossDefeated = true;
    this.hud.boss = undefined;
    this.hud.score += this.spec.scoring.events.levelClear;
    this.engine.particles.burst(b.x + b.w / 2, b.y + b.h / 2, 40, {
      color: this.spec.palette[12] ?? '#ffa300',
      speed: 160,
      life: 1,
    });
    this.engine.shake(500, 5);
    if (adventurePlayStyle(this.spec) === 'rescueRaid') {
      this.resetTransient();
      this.engine.music.playSong('theme');
      this.showFloat('RETURN TO THE ENTRANCE - (A) EXTRACT', 4);
      return;
    }
    this.finishQuest();
  }

  private finishQuest(): void {
    if (this.phase !== 'play' || this.result) return;
    this.engine.music.stopSong();
    this.phase = 'cards';
    this.engine.cards.show(
      this.spec.story.victory.map((line) => ({
        lines: [line],
        portrait: this.engine.portrait,
        artRole: 'victory' as const,
      })),
      () => {
        const par = estimateAdventureDurationS(this.spec) * 1.35;
        this.result = {
          outcome: 'won',
          score: this.hud.score,
          timeBonusSeconds: Math.max(0, Math.round(par - this.playT)),
        };
      },
    );
  }

  // ------------------------------------------------------------- projectiles

  private fireProj(
    x: number,
    y: number,
    vx: number,
    vy: number,
    friendly: boolean,
    arrow: boolean,
  ): boolean {
    for (const p of this.projs) {
      if (p.active) continue;
      p.active = true;
      p.x = x;
      p.y = y;
      p.vx = vx;
      p.vy = vy;
      p.friendly = friendly;
      p.arrow = arrow;
      p.t = 0;
      return true;
    }
    return false;
  }

  private updateProjectiles(dt: number): void {
    const epoch = this.roomEpoch;
    for (const p of this.projs) {
      if (!p.active) continue;
      p.t += dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      if (p.t > 6 || p.x < 0 || p.y < 0 || p.x > ROOM_W || p.y > ROOM_H) {
        p.active = false;
        continue;
      }
      if (this.projBlockedAt(p.x, p.y)) {
        p.active = false;
        if (p.arrow) {
          this.engine.particles.burst(p.x, p.y, 4, {
            color: this.spec.palette[14] ?? '#94b0c2',
            speed: 40,
          });
        }
        continue;
      }
      this.projBox.x = p.x - 3;
      this.projBox.y = p.y - 3;
      if (p.friendly) {
        for (const e of this.ents) {
          if (!e.active || !isEnemyType(e.type)) continue;
          if (!aabbOverlap(this.projBox, e)) continue;
          p.active = false;
          this.damageEnemy(e, 1, 40);
          break;
        }
        const b = this.boss;
        if (
          p.active &&
          b.active &&
          b.visible &&
          b.invulnT <= 0 &&
          aabbOverlap(this.projBox, setAdventureBossHurtbox(this.bossHurtbox, b))
        ) {
          p.active = false;
          this.damageBoss(1);
        }
      } else if (this.invulnT <= 0 && aabbOverlap(this.projBox, this.pbox)) {
        p.active = false;
        this.hurtPlayer(p.x, p.y, PLAYER_KB);
        if (this.roomEpoch !== epoch || this.phase !== 'play') return;
      }
    }
  }

  private updateBombs(dt: number): void {
    for (const bm of this.bombs) {
      if (!bm.active) continue;
      bm.fuseT -= dt;
      if (bm.fuseT <= 0) {
        bm.active = false;
        this.explode(bm.x, bm.y);
        if (this.phase !== 'play') return;
      }
    }
  }

  private explode(x: number, y: number): void {
    this.engine.sfx.play('hit');
    this.engine.shake(250, 4);
    this.engine.particles.burst(x, y, 24, {
      color: this.spec.palette[12] ?? '#ffa300',
      speed: 140,
      life: 0.6,
      gravity: 40,
    });
    for (const e of this.ents) {
      if (!e.active || !isEnemyType(e.type)) continue;
      const d = Math.hypot(e.x + e.w / 2 - x, e.y + e.h / 2 - y);
      if (d <= BOMB_RADIUS + 6) this.damageEnemy(e, 2, 80);
    }
    const b = this.boss;
    if (b.active && b.visible && b.invulnT <= 0) {
      const d = Math.hypot(b.x + b.w / 2 - x, b.y + b.h / 2 - y);
      if (d <= BOMB_RADIUS + 12) this.damageBoss(2);
    }
    const pd = Math.hypot(this.px + PLAYER_W / 2 - x, this.py + PLAYER_H / 2 - y);
    if (pd <= BOMB_RADIUS) this.hurtPlayer(x, y, PLAYER_KB);
  }

  private updateBoomerang(dt: number): void {
    const bm = this.boom;
    if (!bm.active) return;
    bm.t += dt;
    if (!bm.back) {
      bm.x += bm.vx * dt;
      bm.y += bm.vy * dt;
      const d = Math.hypot(bm.x - bm.sx, bm.y - bm.sy);
      if (d >= BOOM_RANGE || bm.x < 8 || bm.y < 8 || bm.x > ROOM_W - 8 || bm.y > ROOM_H - 8) {
        bm.back = true;
      }
    } else {
      const dx = this.px + PLAYER_W / 2 - bm.x;
      const dy = this.py + PLAYER_H / 2 - bm.y;
      const len = Math.hypot(dx, dy);
      if (len < 10) {
        bm.active = false;
        return;
      }
      bm.x += (dx / len) * BOOM_RETURN_SPEED * dt;
      bm.y += (dy / len) * BOOM_RETURN_SPEED * dt;
    }
    this.boomBox.x = bm.x - 5;
    this.boomBox.y = bm.y - 5;
    for (const e of this.ents) {
      if (!e.active) continue;
      if (!aabbOverlap(this.boomBox, e)) continue;
      if (isEnemyType(e.type)) {
        if (e.stunT <= 0) {
          e.stunT = 2;
          e.hitT = 0.2;
          this.engine.sfx.play('hit');
          this.engine.particles.burst(e.x + e.w / 2, e.y, 4, {
            color: this.spec.palette[14] ?? '#94b0c2',
            speed: 40,
            gravity: -20,
          });
        }
      } else if (e.type === 'key' || e.type === 'heart') {
        this.collect(e);
      }
    }
    const b = this.boss;
    if (
      b.active &&
      b.visible &&
      b.invulnT <= 0 &&
      aabbOverlap(this.boomBox, setAdventureBossHurtbox(this.bossHurtbox, b))
    ) {
      this.damageBoss(1);
    }
  }

  // ------------------------------------------------------------------ render

  private visualWallAt(tx: number, ty: number): boolean {
    const kind = this.kindAt(tx, ty);
    return (
      kind === 'wall' ||
      (this.sealed && (kind === 'doorOpen' || kind === 'doorLocked' || kind === 'doorBoss'))
    );
  }

  private terrainFrameIndex(
    frames: readonly CanvasImageSource[],
    tx: number,
    ty: number,
    animatedFrameIx: number,
  ): number {
    return adventureTerrainFrameIndex(
      tx,
      ty,
      frames.length,
      animatedFrameIx,
      this.room.gridPos.x,
      this.room.gridPos.y,
    );
  }

  private terrainCanvasAt(
    tx: number,
    ty: number,
    animatedFrameIx: number,
  ): CanvasImageSource | null {
    if (this.visualWallAt(tx, ty)) {
      const frames = this.tileFrames['wall']!;
      const mask = solidNeighborMask((x, y) => this.visualWallAt(x, y), tx, ty);
      return this.wallAutotiles.frame(
        mask,
        this.terrainFrameIndex(frames, tx, ty, animatedFrameIx),
      );
    }
    if (this.kindAt(tx, ty) === 'pit') {
      const frames = this.tileFrames['pit']!;
      const mask = solidNeighborMask((x, y) => this.kindAt(x, y) === 'pit', tx, ty);
      return this.pitAutotiles.frame(mask, this.terrainFrameIndex(frames, tx, ty, animatedFrameIx));
    }
    if (this.roomPlate) return null;
    const frames = this.tileFrames['floor']!;
    return frames[this.terrainFrameIndex(frames, tx, ty, animatedFrameIx)] ?? frames[0] ?? null;
  }

  private drawRoomPlate(): void {
    if (!this.roomPlate || !this.roomPlateSize) return;
    const plate = adventureRoomPlateIndex(
      this.roomIx,
      this.startIx,
      this.bossIx,
      this.roomDepths[this.roomIx] ?? 0,
      this.maxRoomDepth,
    );
    const sourceWidth = this.roomPlateSize.width / ROOM_PLATE_COLUMNS;
    const sourceHeight = this.roomPlateSize.height / ROOM_PLATE_ROWS;
    const sx = (plate % ROOM_PLATE_COLUMNS) * sourceWidth;
    const sy = Math.floor(plate / ROOM_PLATE_COLUMNS) * sourceHeight;
    const ctx = this.engine.renderer.ctx;
    const cam = this.engine.camera;
    const roomX = -cam.x;
    const roomY = -cam.y;
    ctx.save();
    // A generated atlas is allowed to be imperfect at its panel seams, but it
    // must never paint beyond the authoritative playable-room footprint.
    ctx.beginPath();
    ctx.rect(roomX, roomY, ROOM_W, ROOM_H);
    ctx.clip();
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(this.roomPlate, sx, sy, sourceWidth, sourceHeight, roomX, roomY, ROOM_W, ROOM_H);
    ctx.restore();
  }

  private drawGroundShadow(centerX: number, groundY: number, width: number, alpha = 0.2): void {
    const ctx = this.engine.renderer.ctx;
    const cam = this.engine.camera;
    ctx.save();
    ctx.fillStyle = `rgba(0,0,0,${alpha})`;
    ctx.beginPath();
    ctx.ellipse(
      Math.round(centerX - cam.x),
      Math.round(groundY - cam.y - 1),
      Math.max(2, width * 0.38),
      Math.max(1, width * 0.13),
      0,
      0,
      Math.PI * 2,
    );
    ctx.fill();
    ctx.restore();
  }

  private drawMeleeTrail(): void {
    const profile = this.spec.combatKit.primary.profile;
    const progress = 1 - this.meleeT / this.meleeTuning.activeS;
    const segments = adventureMeleeTrailSegments(profile, this.facing, progress);
    const cam = this.engine.camera;
    const centerX = Math.round(this.px + PLAYER_W / 2 - cam.x);
    const centerY = Math.round(this.py + PLAYER_H / 2 - cam.y);
    const trailColor = this.spec.palette[13] ?? '#ffd75e';
    const edgeColor = this.spec.palette[15] ?? '#fff4d2';
    const ctx = this.engine.renderer.ctx;
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    ctx.lineCap = 'butt';
    for (const segment of [...segments].reverse()) {
      ctx.globalAlpha = Math.max(0, Math.min(1, segment.alpha * 0.58));
      ctx.strokeStyle = GENERATED_PLAYER_OUTLINE;
      ctx.lineWidth = segment.width + 2;
      ctx.beginPath();
      ctx.moveTo(centerX + segment.x1, centerY + segment.y1);
      ctx.lineTo(centerX + segment.x2, centerY + segment.y2);
      ctx.stroke();

      ctx.globalAlpha = Math.max(0, Math.min(1, segment.alpha));
      ctx.strokeStyle = segment.width >= 3 ? edgeColor : trailColor;
      ctx.lineWidth = segment.width;
      ctx.beginPath();
      ctx.moveTo(centerX + segment.x1, centerY + segment.y1);
      ctx.lineTo(centerX + segment.x2, centerY + segment.y2);
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawGeneratedSecondaryEffect(x: number, y: number, angle: number, alpha = 1): void {
    const image = this.generatedObjects.secondaryEffect;
    const size = GENERATED_OBJECT_DRAW_SIZE.secondaryEffect;
    const cam = this.engine.camera;
    const ctx = this.engine.renderer.ctx;
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    ctx.globalAlpha = alpha;
    ctx.translate(Math.round(x - cam.x), Math.round(y - cam.y));
    ctx.rotate(angle);
    ctx.drawImage(image, -size.width / 2, -size.height / 2, size.width, size.height);
    ctx.restore();
  }

  private drawDepthItem(item: AdventureDepthItem): void {
    const r = this.engine.renderer;
    const cam = this.engine.camera;
    if (item.kind === 'decoration') {
      const frames = this.tileFrames['deco']!;
      const frame = adventureDecorationFrameIndex(
        item.cell.tx,
        item.cell.ty,
        frames.length,
        this.room.gridPos.x,
        this.room.gridPos.y,
      );
      const image = frames[frame] ?? frames[0]!;
      const logicalHeight = Math.max(
        TILE_SIZE,
        Math.round((TILE_SIZE * image.height) / image.width),
      );
      if (frames.length >= 8 && frame >= frames.length / 2) {
        this.drawGroundShadow(item.cell.tx * TILE_SIZE + TILE_SIZE / 2, item.groundY, 12, 0.18);
      }
      r.drawScaled(
        image,
        item.cell.tx * TILE_SIZE - cam.x,
        item.groundY - logicalHeight - cam.y,
        TILE_SIZE,
        logicalHeight,
      );
      return;
    }

    if (item.kind === 'block') {
      const image = this.generatedObjects.block;
      const size = GENERATED_OBJECT_DRAW_SIZE.block;
      const centerX = item.block.x + TILE_SIZE / 2;
      this.drawGroundShadow(centerX, item.groundY, 15, 0.24);
      r.drawScaled(
        image,
        Math.round(centerX - size.width / 2 - cam.x),
        Math.round(item.groundY - size.height - cam.y),
        size.width,
        size.height,
      );
      return;
    }

    if (item.kind === 'bomb') {
      const blink = item.bomb.fuseT < 0.35 && Math.floor(this.animT * 16) % 2 === 0;
      this.drawGroundShadow(item.bomb.x, item.groundY, 8, 0.16);
      this.drawGeneratedSecondaryEffect(item.bomb.x, item.bomb.y, 0, blink ? 0.45 : 1);
      return;
    }

    if (item.kind === 'entity') {
      const e = item.entity;
      const flicker =
        (e.hitT > 0 && Math.floor(this.animT * 20) % 2 === 0) ||
        (e.stunT > 0 && Math.floor(this.animT * 10) % 2 === 0);
      if (isEnemyType(e.type)) {
        const image = this.generatedEnemyCast[e.type];
        const size = GENERATED_ENEMY_DRAW_SIZE[e.type];
        const hover = e.type === 'flyer' ? Math.sin(e.t * 5) * 1.5 - 2 : 0;
        const x = Math.round(e.x + e.w / 2 - size.width / 2 - cam.x);
        const y = Math.round(e.y + e.h - size.height - cam.y + hover);
        this.drawGroundShadow(
          e.x + e.w / 2,
          item.groundY,
          e.type === 'bruiser' ? 20 : e.w,
          e.type === 'flyer' ? 0.13 : 0.22,
        );
        if (flicker) return;
        if (e.type === 'shooter' && e.dirX < 0) {
          const ctx = r.ctx;
          ctx.save();
          ctx.imageSmoothingEnabled = false;
          ctx.translate(x + size.width, y);
          ctx.scale(-1, 1);
          ctx.drawImage(image, 0, 0, size.width, size.height);
          ctx.restore();
        } else {
          r.drawScaled(image, x, y, size.width, size.height);
        }
        return;
      }
      if (isGeneratedObjectEntity(e.type)) {
        const image = this.generatedObjects[e.type];
        const size = GENERATED_OBJECT_DRAW_SIZE[e.type];
        const pickup = e.type === 'key' || e.type === 'item';
        const bob = pickup ? Math.sin(e.t * 4) * 1.5 : 0;
        this.drawGroundShadow(
          e.x + e.w / 2,
          item.groundY,
          e.type === 'npc' ? 12 : 8,
          e.type === 'npc' ? 0.18 : 0.11,
        );
        r.drawScaled(
          image,
          Math.round(e.x + e.w / 2 - size.width / 2 - cam.x),
          Math.round(e.y + e.h - size.height - cam.y + bob),
          size.width,
          size.height,
        );
        return;
      }
      const sprite = this.sprites[e.type];
      if (!sprite) return;
      const pickup = e.type === 'heart';
      this.drawGroundShadow(e.x + e.w / 2, item.groundY, pickup ? 7 : e.w, pickup ? 0.1 : 0.2);
      if (flicker) return;
      const bob = pickup ? Math.sin(e.t * 4) * 1.5 : 0;
      const image = this.engine.sprites.frame(sprite, 'idle', e.t, e.dirX > 0);
      r.draw(image, e.x - cam.x - (sprite.w - e.w) / 2, e.y - cam.y - (sprite.h - e.h) + bob);
      return;
    }

    if (item.kind === 'boss') {
      const b = item.boss;
      if (this.generatedBoss) {
        let x = Math.round(b.x + b.w / 2 - GENERATED_BOSS_DRAW_W / 2 - cam.x);
        const y = Math.round(b.y + b.h - GENERATED_BOSS_DRAW_H - cam.y);
        if (b.mode === 'telegraph') x += Math.round(Math.sin(this.animT * 60) * 2);
        this.drawGroundShadow(b.x + b.w / 2, item.groundY, 34, 0.31);
        const ctx = r.ctx;
        ctx.save();
        ctx.imageSmoothingEnabled = false;
        if (b.invulnT > 0 && Math.floor(this.animT * 16) % 2 === 0) ctx.globalAlpha = 0.55;
        ctx.drawImage(this.generatedBoss, x, y, GENERATED_BOSS_DRAW_W, GENERATED_BOSS_DRAW_H);
        ctx.restore();
        return;
      }
      const sprite = this.sprites['boss']!;
      let x = b.x - cam.x - (sprite.w - b.w) / 2;
      const y = b.y - cam.y - (sprite.h - b.h);
      if (b.mode === 'telegraph') x += Math.sin(this.animT * 60) * 2;
      const anim =
        b.mode === 'telegraph' || b.mode === 'charge' ? 'attack' : b.invulnT > 0 ? 'hurt' : 'idle';
      const image = this.engine.sprites.frame(sprite, anim, this.animT, b.dirX > 0);
      this.drawGroundShadow(b.x + b.w / 2, item.groundY, b.w, 0.24);
      r.draw(image, x, y);
      return;
    }

    this.drawGroundShadow(this.px + PLAYER_W / 2, item.groundY, 22, 0.34);
    if (this.invulnT <= 0 || Math.floor(this.animT * 12) % 2 === 0) {
      const generated =
        this.generatedPlayerPoses[
          adventurePlayerPoseName(
            this.facing,
            this.moving,
            this.animT,
            this.secondaryT > 0 ? 'secondary' : this.meleeT > 0 ? 'melee' : null,
          )
        ];
      if (!generated) {
        throw new Error('Adventure generated player pose set is incomplete');
      }
      {
        const drawW = GENERATED_PLAYER_DRAW_W;
        const drawH = GENERATED_PLAYER_DRAW_H;
        const x = Math.round(this.px + PLAYER_W / 2 - drawW / 2 - cam.x);
        const y = Math.round(this.py + PLAYER_H - drawH - cam.y);
        if (this.facing === 'left') {
          const ctx = r.ctx;
          ctx.save();
          ctx.imageSmoothingEnabled = false;
          ctx.translate(x + drawW, y);
          ctx.scale(-1, 1);
          ctx.drawImage(generated, 0, 0, drawW, drawH);
          ctx.restore();
        } else {
          r.drawScaled(generated, x, y, drawW, drawH);
        }
      }
    }
    if (this.meleeT > 0) {
      this.drawMeleeTrail();
    }
  }

  render(): void {
    const r = this.engine.renderer;
    const cam = this.engine.camera;
    r.clear(this.spec.palette[2] ?? '#1a1c2c');
    if (!this.roomReady) return;

    this.drawRoomPlate();
    // Keep the room edge above the generated plate even if the atlas contains
    // high-contrast pixels at the exact panel boundary.
    r.frame(VIEW_X, VIEW_Y, ROOM_W, ROOM_H, this.spec.palette[1] ?? '#10122b', 2);

    const frameIx = Math.floor(this.animT * 4) % 2;
    drawTileLayer(r, cam, COLS, ROWS, TILE_SIZE, (tx, ty) => {
      return this.terrainCanvasAt(tx, ty, frameIx);
    });

    // Floor-bound switches and hazards sit below the Y-sorted object layer.
    for (const s of this.switchCells) {
      const role = s.pressed ? 'switchPressed' : 'switchRaised';
      const image = this.generatedObjects[role];
      const size = GENERATED_OBJECT_DRAW_SIZE[role];
      r.drawScaled(
        image,
        s.tx * TILE_SIZE + (TILE_SIZE - size.width) / 2 - cam.x,
        s.ty * TILE_SIZE + TILE_SIZE - size.height - cam.y,
        size.width,
        size.height,
      );
    }
    const hazardFrames = this.tileFrames['hazard']!;
    for (const c of this.hazardCells) {
      const x = c.tx * TILE_SIZE - cam.x;
      const y = c.ty * TILE_SIZE - cam.y;
      r.drawScaled(
        hazardFrames[frameIx % hazardFrames.length] ?? hazardFrames[0]!,
        x,
        y,
        TILE_SIZE,
        TILE_SIZE,
      );
      if (!this.hazardsActive) r.rect(x, y, TILE_SIZE, TILE_SIZE, 'rgba(0,0,0,0.55)');
    }

    // Doors (sealed boss-room doors draw as walls).
    for (const d of this.doors) {
      if (this.sealed) continue;
      const first = d.cells[0]!;
      const tileKind = this.kinds[first.ty * COLS + first.tx]!;
      const visualKind: DoorVisualKind =
        tileKind === 'doorLocked'
          ? 'doorLocked'
          : tileKind === 'doorBoss'
            ? 'doorBoss'
            : 'doorOpen';
      const source = this.tileFrames[visualKind]![0]!;
      if (source.width >= source.height * 1.5) {
        const left = Math.min(...d.cells.map((cell) => cell.tx)) * TILE_SIZE;
        const top = Math.min(...d.cells.map((cell) => cell.ty)) * TILE_SIZE;
        const vertical = d.dir === 'e' || d.dir === 'w';
        r.drawScaled(
          this.doorArt[visualKind][d.dir],
          left - cam.x,
          top - cam.y,
          vertical ? TILE_SIZE : TILE_SIZE * 2,
          vertical ? TILE_SIZE * 2 : TILE_SIZE,
        );
        continue;
      }
      for (const c of d.cells) {
        const x = c.tx * TILE_SIZE - cam.x;
        const y = c.ty * TILE_SIZE - cam.y;
        r.drawScaled(source, x, y, TILE_SIZE, TILE_SIZE);
      }
    }

    // Every object with a ground contact shares one stable depth axis.
    this.depthItems.length = 0;
    let stableOrder = 0;
    for (const cell of this.decoCells) {
      this.depthItems.push({
        kind: 'decoration',
        cell,
        groundY: (cell.ty + 1) * TILE_SIZE,
        depthOrder: ADVENTURE_DEPTH_ORDER.decoration,
        stableOrder: stableOrder++,
      });
    }
    for (const block of this.blocks) {
      if (!block.active) continue;
      this.depthItems.push({
        kind: 'block',
        block,
        groundY: block.y + TILE_SIZE,
        depthOrder: ADVENTURE_DEPTH_ORDER.block,
        stableOrder: stableOrder++,
      });
    }
    for (const bomb of this.bombs) {
      if (!bomb.active) continue;
      this.depthItems.push({
        kind: 'bomb',
        bomb,
        groundY:
          bomb.y + Math.min(TILE_SIZE / 2, GENERATED_OBJECT_DRAW_SIZE.secondaryEffect.height / 2),
        depthOrder: ADVENTURE_DEPTH_ORDER.bomb,
        stableOrder: stableOrder++,
      });
    }
    for (const entity of this.ents) {
      if (!entity.active) continue;
      this.depthItems.push({
        kind: 'entity',
        entity,
        groundY: entity.y + entity.h,
        depthOrder: ADVENTURE_DEPTH_ORDER.entity,
        stableOrder: stableOrder++,
      });
    }
    if (this.boss.active && this.boss.visible) {
      this.depthItems.push({
        kind: 'boss',
        boss: this.boss,
        groundY: this.boss.y + this.boss.h,
        depthOrder: ADVENTURE_DEPTH_ORDER.boss,
        stableOrder: stableOrder++,
      });
    }
    this.depthItems.push({
      kind: 'player',
      groundY: this.py + PLAYER_H,
      depthOrder: ADVENTURE_DEPTH_ORDER.player,
      stableOrder,
    });
    this.depthItems.sort(compareAdventureDepth);
    for (const item of this.depthItems) this.drawDepthItem(item);

    // Projectiles.
    const pelletSprite = this.sprites['enemy_shot']!;
    for (const p of this.projs) {
      if (!p.active) continue;
      if (p.arrow) {
        this.drawGeneratedSecondaryEffect(p.x, p.y, Math.atan2(p.vy, p.vx));
      } else {
        const img = this.engine.sprites.frame(pelletSprite, 'idle', p.t, p.vx < 0);
        r.draw(img, p.x - cam.x - pelletSprite.w / 2, p.y - cam.y - pelletSprite.h / 2);
      }
    }

    // Returning equipment rotates continuously while preserving its generated identity.
    if (this.boom.active) {
      this.drawGeneratedSecondaryEffect(this.boom.x, this.boom.y, this.boom.t * 10);
    }

    // Floating hint text.
    if (this.floatT > 0) {
      const rise = (1 - Math.min(1, this.floatT)) * 10;
      r.text(this.floatText, this.floatX - cam.x, this.floatY - cam.y - 12 - rise, '#f4f4f4', {
        align: 'center',
      });
    }

    if (this.spec.adventureStyle) {
      const style = adventurePlayStyle(this.spec);
      const label =
        style === 'puzzleQuest'
          ? `SEALS ${this.solvedPuzzles.size}/${this.dungeon.rooms.filter((room) => room.puzzle).length}  ${this.room.puzzle ? (this.solvedPuzzles.has(this.roomIx) ? 'SEAL COMPLETE' : '(X) RESET PUZZLE') : 'FIND THE NEXT SEAL'}`
          : style === 'rescueRaid'
            ? `RESCUED ${this.rescued.size}/${this.dungeon.rescueTarget ?? 3}  ${this.bossDefeated ? 'RETURN TO ENTRANCE - (A) EXTRACT' : this.rescued.size >= (this.dungeon.rescueTarget ?? 3) ? 'DEFEAT THE GUARDIAN' : '(A) RESCUE CAPTIVES'}`
            : `EXPLORED ${this.visited.size}/${this.dungeon.rooms.length}  ${this.hasItem ? 'UNLOCK THE GUARDIAN' : 'FIND THE SECONDARY TOOL'}`;
      r.rect(0, INTERNAL_HEIGHT - 20, INTERNAL_WIDTH, 20, '#090c18');
      r.text(label, 8, INTERNAL_HEIGHT - 14, '#ffd75e');
      for (const e of this.ents) {
        if (e.active && e.type === 'npc' && e.props.rescue) {
          const x = Math.round(e.x + e.w / 2 - cam.x);
          const y = Math.round(e.y + e.h - GENERATED_OBJECT_DRAW_SIZE.npc.height - cam.y - 12);
          r.rect(x - 6, y - 2, 12, 12, '#090c18');
          r.text('A', x, y, '#ffd75e', { align: 'center' });
        }
      }
      if (style === 'rescueRaid' && this.roomIx === this.startIx) {
        const x = ROOM_W / 2 - cam.x,
          y = ROOM_H / 2 - cam.y;
        r.frame(x - 18, y - 18, 36, 36, this.bossDefeated ? '#a7f070' : '#94b0c2');
        const labelWidth = r.textWidth('EXTRACT') + 8;
        r.rect(x - labelWidth / 2, y + 20, labelWidth, 12, '#090c18');
        r.text('EXTRACT', x, y + 22, '#ffd75e', { align: 'center' });
      }
    }
    if (this.mapOpen) this.renderMap();
  }

  private roomKnown(ix: number): boolean {
    if (this.visited.has(ix)) return true;
    const room = this.dungeon.rooms[ix]!;
    for (const g of DOOR_GEOM) {
      if (room.doors[g.dir] === 'none') continue;
      const n = this.posIndex.get(`${room.gridPos.x + g.dx},${room.gridPos.y + g.dy}`);
      if (n !== undefined && this.visited.has(n)) return true;
    }
    return false;
  }

  private renderMap(): void {
    const r = this.engine.renderer;
    r.dim(0.75);
    const cw = 30;
    const ch = 20;
    const gap = 4;
    const gw = this.gMaxX - this.gMinX + 1;
    const gh = this.gMaxY - this.gMinY + 1;
    const totalW = gw * (cw + gap) - gap;
    const totalH = gh * (ch + gap) - gap;
    const ox = Math.round((INTERNAL_WIDTH - totalW) / 2);
    const oy = Math.round((INTERNAL_HEIGHT - totalH) / 2) + 6;
    r.text('MAP', INTERNAL_WIDTH / 2, oy - 26, '#ffd75e', { align: 'center' });
    for (let i = 0; i < this.dungeon.rooms.length; i++) {
      const room = this.dungeon.rooms[i]!;
      const visited = this.visited.has(i);
      if (!visited && !this.roomKnown(i)) continue;
      const x = ox + (room.gridPos.x - this.gMinX) * (cw + gap);
      const y = oy + (room.gridPos.y - this.gMinY) * (ch + gap);
      if (visited) {
        r.rect(x, y, cw, ch, this.spec.palette[3] ?? '#29366f');
        r.frame(x, y, cw, ch, this.spec.palette[4] ?? '#41a6f6');
      } else {
        r.rect(x, y, cw, ch, '#181a2a');
        r.frame(x, y, cw, ch, '#2a2c44');
      }
      const marker =
        i === this.startIx && adventurePlayStyle(this.spec) === 'rescueRaid'
          ? 'E'
          : room.puzzle
            ? this.solvedPuzzles.has(i)
              ? '+'
              : '?'
            : i === this.bossIx
              ? 'B'
              : visited &&
                  room.entities.some((e, ei) => e.props?.rescue && !this.rescued.has(`${i}:${ei}`))
                ? 'R'
                : '';
      if (marker) r.text(marker, x + cw / 2, y + ch / 2 - 4, '#ffd75e', { align: 'center' });
      if (i === this.roomIx && Math.floor(this.mapT * 2) % 2 === 0) {
        r.frame(x - 2, y - 2, cw + 4, ch + 4, '#f4f4f4');
      }
    }
    r.text('(B / SELECT: close)', INTERNAL_WIDTH / 2, oy + totalH + 14, '#94b0c2', {
      align: 'center',
    });
  }
}

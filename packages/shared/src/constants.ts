// Sparkade shared constants — the numbers and names that form contracts between
// engine, archetypes, generation prompts, server validators and the shell.
import type { Fighter2Place, Fighter2Slot } from './fighter2';
import type { Racing2Race } from './racing2';
import type { PriceRow } from './types';

/** Version of the hand-written engine substrate. Recorded in every game's meta.json. */
export const ENGINE_VERSION = '1.0.0';

/** game.json contract version (section 7 of the design doc). */
export const SPEC_VERSION = 1;

// ---------------------------------------------------------------------------
// Rendering
// ---------------------------------------------------------------------------

/** Internal render resolution; blitted once per frame at 2x integer scale to 1024x600. */
export const INTERNAL_WIDTH = 512;
export const INTERNAL_HEIGHT = 300;
export const DISPLAY_SCALE = 2;
export const TILE_SIZE = 16;

/** Adventure rooms remain single-screen, but fill most of the cabinet viewport.
 * These dimensions are shared by generation, validation, asset processing, and
 * runtime rendering so a room cannot silently target the legacy 24×12 grid. */
export const ADVENTURE_ROOM_COLUMNS = 32;
export const ADVENTURE_ROOM_ROWS = 16;
export const ADVENTURE_ROOM_WIDTH = ADVENTURE_ROOM_COLUMNS * TILE_SIZE;
export const ADVENTURE_ROOM_HEIGHT = ADVENTURE_ROOM_ROWS * TILE_SIZE;

/** Bounded platformer framing modes. Raw tile/camera scale is never model-authored. */
export const PLATFORMER_SCALES = ['compact', 'heroic'] as const;
export type PlatformerScale = (typeof PLATFORMER_SCALES)[number];

/** Source-art resolution, independent from an archetype's camera framing. */
export const GAMEPLAY_ART_DENSITIES = ['chunky', 'detailed'] as const;
export type GameplayArtDensity = (typeof GAMEPLAY_ART_DENSITIES)[number];

/** Compatibility name retained for the original platformer contract. */
export const PLATFORMER_ART_DENSITIES = GAMEPLAY_ART_DENSITIES;
export type PlatformerArtDensity = GameplayArtDensity;

// ---------------------------------------------------------------------------
// Performance budgets (validators reject specs that exceed them; engine enforces at runtime)
// ---------------------------------------------------------------------------

export const BUDGET = {
  maxActiveEntities: 24,
  maxParticles: 120,
  maxLevelWidthTiles: 256,
  maxAudioVoices: 8,
} as const;

// ---------------------------------------------------------------------------
// Input
// ---------------------------------------------------------------------------

export const LOGICAL_BUTTONS = [
  'UP',
  'DOWN',
  'LEFT',
  'RIGHT',
  'A',
  'B',
  'X',
  'Y',
  'L',
  'R',
  'START',
  'SELECT',
] as const;
export type LogicalButton = (typeof LOGICAL_BUTTONS)[number];

/** Default keyboard map (KeyboardEvent.code → logical button). Arrows = d-pad, X=A, Z=B, A=X, S=Y, Q=L, W=R, Enter=START, RShift=SELECT. */
export const DEFAULT_KEYBOARD_MAP: Record<string, LogicalButton> = {
  ArrowUp: 'UP',
  ArrowDown: 'DOWN',
  ArrowLeft: 'LEFT',
  ArrowRight: 'RIGHT',
  KeyX: 'A',
  KeyZ: 'B',
  KeyA: 'X',
  KeyS: 'Y',
  KeyQ: 'L',
  KeyW: 'R',
  Enter: 'START',
  ShiftRight: 'SELECT',
};

/** A button name as prompts print it: a logical button, or the whole d-pad. */
export type PromptButton = LogicalButton | 'D-PAD';

/** On-screen names for prompt buttons; missing entries show the logical name. */
export type ButtonLabels = Partial<Record<PromptButton, string>>;

const KEY_CODE_LABELS: Record<string, string> = { Enter: 'ENTER', ShiftRight: 'SHIFT' };

/**
 * Keyboard key names for the face/shoulder/system buttons, derived from
 * DEFAULT_KEYBOARD_MAP so prompts can't drift from the real bindings. Single
 * arrows keep "UP"/"LEFT", which already read correctly on a keyboard.
 */
export const KEYBOARD_BUTTON_LABELS: ButtonLabels = {
  ...Object.fromEntries(
    Object.entries(DEFAULT_KEYBOARD_MAP)
      .filter(([code]) => !code.startsWith('Arrow'))
      .map(([code, button]) => [button, KEY_CODE_LABELS[code] ?? code.replace(/^Key/, '')]),
  ),
  'D-PAD': 'ARROWS',
};

/**
 * Default gamepad map (button index → logical button) assuming the W3C "standard"
 * layout. Zero Delay encoders rarely report a standard mapping — the first-boot
 * remap wizard exists precisely for them; this is only the shipping guess.
 */
export const DEFAULT_GAMEPAD_MAP: Record<number, LogicalButton> = {
  0: 'B', // bottom face — SNES B position
  1: 'A',
  2: 'Y',
  3: 'X',
  4: 'L',
  5: 'R',
  8: 'SELECT',
  9: 'START',
  12: 'UP',
  13: 'DOWN',
  14: 'LEFT',
  15: 'RIGHT',
};

/** Menu auto-repeat: first repeat after 350 ms, then every 100 ms. */
export const MENU_REPEAT_DELAY_MS = 350;
export const MENU_REPEAT_INTERVAL_MS = 100;

/** Hold any single input this long from a shell menu to open the remap wizard. */
export const REMAP_HOLD_MS = 5000;
export const REMAP_HINT_MS = 2000;

/** Hold START this long in-game for the guaranteed shell escape. */
export const ESCAPE_HOLD_MS = 2000;

/** Hold A this long to confirm a game delete. */
export const DELETE_HOLD_MS = 3000;

/** Menu screens idle back to Attract after this long (never during generation/gameplay). */
export const ATTRACT_IDLE_MS = 5 * 60 * 1000;

// ---------------------------------------------------------------------------
// Game feel (baked into the substrate so every generated game inherits it)
// ---------------------------------------------------------------------------

export const FEEL = {
  coyoteMs: 80,
  jumpBufferMs: 100,
  hitStopMs: 60,
  screenShakeMs: 180,
  invulnMs: 1200,
  damageFlashMs: 100,
} as const;

// Difficulty: the design stage picks one; archetypes scale enemy aggression from
// it. Deliberately conservative and geometry-neutral — it only touches enemy hp
// and fire cadence, never level layout, entity counts, or the jump kernel, so it
// can't make a validated level unsolvable.
export const DIFFICULTIES = ['chill', 'standard', 'spicy'] as const;
export type Difficulty = (typeof DIFFICULTIES)[number];
export interface DifficultyScale {
  /** enemy hp multiplier (clamp to ≥1 after rounding at the call site) */
  hp: number;
  /** enemy fire-cadence multiplier: >1 = faster (more shots/sec / shorter interval) */
  fire: number;
}
export function difficultyScale(d: Difficulty | undefined): DifficultyScale {
  switch (d) {
    case 'chill':
      return { hp: 0.8, fire: 0.8 };
    case 'spicy':
      return { hp: 1.3, fire: 1.3 };
    default:
      return { hp: 1, fire: 1 };
  }
}

// Hero feel (platformer): per-game movement character. Deliberately one-sided —
// the knobs only ever make the hero float / jump / run MORE than baseline, never
// less, so the reachability lint's fixed jump kernel (4 across, 3 up) stays a
// lower bound and any level it passes remains solvable at runtime. resolveHeroFeel
// clamps to the safe ranges in the engine, so an out-of-range or hand-edited spec
// can't shrink reach below the kernel.
export interface HeroFeel {
  gravityScale?: number; // 0.72–1.0 — lower = floatier, more airtime
  jumpScale?: number; // 1.0–1.25 — higher = taller jump
  speedScale?: number; // 1.0–1.3 — higher = faster run
}
export function resolveHeroFeel(f: HeroFeel | undefined): {
  gravity: number;
  jump: number;
  speed: number;
} {
  const clamp = (v: number | undefined, lo: number, hi: number) =>
    Math.max(lo, Math.min(hi, v ?? 1));
  return {
    gravity: clamp(f?.gravityScale, 0.72, 1.0),
    jump: clamp(f?.jumpScale, 1.0, 1.25),
    speed: clamp(f?.speedScale, 1.0, 1.3),
  };
}

/**
 * Authored platformer movement styles. The model chooses a name instead of
 * tuning physics numbers directly; the engine owns the bounded values below.
 */
export const PLATFORMER_MOVEMENT_PROFILES = [
  'balanced',
  'precision',
  'momentum',
  'floaty',
  'heavy',
] as const;
export type PlatformerMovementProfile = (typeof PLATFORMER_MOVEMENT_PROFILES)[number];

export interface ResolvedPlatformerMovement {
  /** Multipliers applied to the platformer's baseline movement constants. */
  gravity: number;
  jump: number;
  speed: number;
  groundAcceleration: number;
  groundBraking: number;
  airControl: number;
  airBraking: number;
  terminalVelocity: number;
  jumpCutoff: number;
}

const PLATFORMER_MOVEMENT_VALUES: Record<PlatformerMovementProfile, ResolvedPlatformerMovement> = {
  balanced: {
    gravity: 1,
    jump: 1,
    speed: 1,
    groundAcceleration: 1,
    groundBraking: 1,
    airControl: 0.65,
    airBraking: 0.65,
    terminalVelocity: 1,
    jumpCutoff: 1,
  },
  precision: {
    gravity: 1,
    jump: 1,
    speed: 1.03,
    groundAcceleration: 1.45,
    groundBraking: 1.8,
    airControl: 0.95,
    airBraking: 1.05,
    terminalVelocity: 1,
    jumpCutoff: 0.78,
  },
  momentum: {
    gravity: 0.92,
    jump: 1.05,
    speed: 1.16,
    groundAcceleration: 1,
    groundBraking: 0.35,
    airControl: 0.5,
    airBraking: 0.12,
    terminalVelocity: 1,
    jumpCutoff: 1.1,
  },
  floaty: {
    gravity: 0.74,
    jump: 1.08,
    speed: 1,
    groundAcceleration: 1.08,
    groundBraking: 1,
    airControl: 0.9,
    airBraking: 0.3,
    terminalVelocity: 0.78,
    jumpCutoff: 0.72,
  },
  heavy: {
    gravity: 1.1,
    jump: 1.1,
    speed: 1.1,
    groundAcceleration: 1.35,
    groundBraking: 1.55,
    airControl: 0.65,
    airBraking: 0.7,
    terminalVelocity: 1.2,
    jumpCutoff: 0.85,
  },
};

/**
 * Resolve model-authored movement into engine-owned physics. Legacy `feel`
 * remains a safe, one-sided overlay so existing saved games keep their exact
 * movement while new games can use the richer named profiles.
 */
export function resolvePlatformerMovement(
  profile: PlatformerMovementProfile | undefined,
  legacyFeel?: HeroFeel,
): ResolvedPlatformerMovement {
  const base = PLATFORMER_MOVEMENT_VALUES[profile ?? 'balanced'];
  const legacy = resolveHeroFeel(legacyFeel);
  return {
    gravity: base.gravity * legacy.gravity,
    jump: base.jump * legacy.jump,
    speed: base.speed * legacy.speed,
    groundAcceleration: base.groundAcceleration * legacy.speed,
    groundBraking: base.groundBraking * legacy.speed,
    airControl: base.airControl * legacy.speed,
    airBraking: base.airBraking * legacy.speed,
    terminalVelocity: base.terminalVelocity,
    jumpCutoff: base.jumpCutoff,
  };
}

// ---------------------------------------------------------------------------
// Audio
// ---------------------------------------------------------------------------

/** Canonical SFX event names every game uses. Engine ships defaults; specs may override any. */
export const SFX_EVENTS = [
  'jump',
  'shoot',
  'hit',
  'hurt',
  'die',
  'pickup',
  'powerup',
  'uiMove',
  'uiSelect',
  'uiBack',
  'win',
  'lose',
] as const;
export type SfxEvent = (typeof SFX_EVENTS)[number];

/** Music ducks to this fraction while a jingle plays. */
export const JINGLE_DUCK = 0.3;

// ---------------------------------------------------------------------------
// Archetypes
// ---------------------------------------------------------------------------

export const ARCHETYPE_IDS = [
  'platformer',
  'shooter',
  'adventure',
  'hshooter',
  'fighter',
  'racing',
] as const;
export type ArchetypeId = (typeof ARCHETYPE_IDS)[number];

/** Archetypes the engine can run that nothing offers. They are kept out of
 * `ARCHETYPE_IDS` on purpose: that list is what the pipeline, the kiosk menus
 * and the website offer. A local server generates platformer2 only while its
 * platformer2 generation setting is on (README, "platformer2 generation"), and
 * a game stored as platformer2 plays on its cabinet (docs/platformer2-hero-manifest.md, "Stored platformer2
 * games"). The website makes and plays one only while the same setting is on
 * in its environment. A kiosk request to the cloud still cannot ask for one.
 * A kiosk build with `playableArchetypeIds` installs and plays a platformer2
 * bundle and names the type to the cloud with each job; builds before it
 * refuse the bundle. The cloud makes a kiosk's Platformer job as platformer2
 * only for a job that names the type, and only while its kiosk switch is on
 * (apps/site/lib/kiosk-platformer2.ts). shooter2, the V2 vertical shooter,
 * hshooter2, the V2 horizontal one, fighter2, the V2 fighter, racing2, the V2
 * racer, and adventure2, the V2 adventure, are kept out and switched on the same
 * way, each by settings of its own (README, "shooter2 generation", "hshooter2
 * generation", "fighter2 generation", "racing2 generation" and "adventure2
 * generation"). */
export const DEV_ARCHETYPE_IDS = [
  'platformer2',
  'shooter2',
  'hshooter2',
  'fighter2',
  'racing2',
  'adventure2',
] as const;
export type DevArchetypeId = (typeof DEV_ARCHETYPE_IDS)[number];
/** Every archetype id the engine registry holds. */
export type RuntimeArchetypeId = ArchetypeId | DevArchetypeId;

/** The type each V2 one is a version of: what it is designed as (the design
 * model never sees a V2 id), and what it is called wherever a player sees it. */
const DESIGNED_AS: Readonly<Record<DevArchetypeId, ArchetypeId>> = {
  platformer2: 'platformer',
  shooter2: 'shooter',
  hshooter2: 'hshooter',
  fighter2: 'fighter',
  racing2: 'racing',
  adventure2: 'adventure',
};
export function designArchetypeFor(id: RuntimeArchetypeId): ArchetypeId;
export function designArchetypeFor(id: RuntimeArchetypeId | undefined): ArchetypeId | undefined;
export function designArchetypeFor(id: RuntimeArchetypeId | undefined): ArchetypeId | undefined {
  return id && id in DESIGNED_AS
    ? DESIGNED_AS[id as DevArchetypeId]
    : (id as ArchetypeId | undefined);
}

/** Today's platformer and its library-hero variant (platformer2) share gameplay,
 * HUD and level format. */
export function isPlatformerFamily(archetype: string): archetype is 'platformer' | 'platformer2' {
  return archetype === 'platformer' || archetype === 'platformer2';
}

/** Today's vertical shooter and its painted variant (shooter2) share controls,
 * HUD and level format. */
export function isShooterFamily(archetype: string): archetype is 'shooter' | 'shooter2' {
  return archetype === 'shooter' || archetype === 'shooter2';
}

/** Today's horizontal shooter and its painted variant (hshooter2) share
 * controls and HUD. */
export function isHShooterFamily(archetype: string): archetype is 'hshooter' | 'hshooter2' {
  return archetype === 'hshooter' || archetype === 'hshooter2';
}

/** Today's fighter and its painted variant (fighter2) share rules, controls
 * and spec. */
export function isFighterFamily(archetype: string): archetype is 'fighter' | 'fighter2' {
  return archetype === 'fighter' || archetype === 'fighter2';
}
/** Today's racer and its 3D variant (racing2) share spec and cup rules. */
export function isRacingFamily(archetype: string): archetype is 'racing' | 'racing2' {
  return archetype === 'racing' || archetype === 'racing2';
}
/** Today's adventure and its two-worlds variant (adventure2) are both called
 * an adventure. They share story and boss, not rooms, controls or HUD. */
export function isAdventureFamily(archetype: string): archetype is 'adventure' | 'adventure2' {
  return archetype === 'adventure' || archetype === 'adventure2';
}

/** Minimum estimated interactive play time (seconds) — the five-minute rule. */
export const MIN_DURATION_S = 300;

// ---------------------------------------------------------------------------
// Likeness pipeline
// ---------------------------------------------------------------------------

export const HEAD_SPRITE_SIZES = [12, 16] as const;
export const PORTRAIT_SIZE = 64;
export const MAX_PHOTO_DIM = 512;

/**
 * The face-framing oval, as fractions of the captured SQUARE photo. The
 * wizard's on-screen guide and the server's likeness crop both derive from
 * these numbers — they must never drift apart, or players frame one region
 * and the bake grabs another. Slightly taller than wide (ry/rx ≈ 1.27): the
 * fill-resize to a square head rounds the face a touch, chibi-style.
 */
export const LIKENESS_OVAL = { cx: 0.5, cy: 0.45, rx: 0.22, ry: 0.28 } as const;

// ---------------------------------------------------------------------------
// Generation pipeline
// ---------------------------------------------------------------------------

export const GENERATION = {
  perCallTimeoutMs: 90_000,
  softBudgetMs: 6 * 60 * 1000, // "taking longer than usual"
  hardBudgetMs: 12 * 60 * 1000, // image-aware fail timeout (retryable)
  maxRepairAttemptsPerStage: 2,
  /** Surgical patches are cheap on the default text model. Keep following useful
   * progress, but cap both calls and what writing the game has cost (not its
   * pictures or recorded music) before falling back. */
  maxRepairCallsPerAttempt: 8,
  repairCostBudgetUsd: 0.25,
  maxTransientRetriesPerCall: 2,
  maxRecordingSeconds: 45,
  /** Anti-collision block includes the last N local games. */
  antiCollisionGames: 10,
  /** Recency preferences also look back this many games of each archetype. */
  archetypeHistoryGames: 5,
  /** How far back to scan for that same-archetype history. */
  historyScanGames: 40,
  /** How many generation jobs run at once. Generation is network-bound (waiting
   *  on the model), so a few in parallel overlap those waits; kept small to stay
   *  gentle on the cabinet + the API. Override with SPARKADE_GEN_CONCURRENCY. */
  maxConcurrentJobs: 3,
  /** Shared across jobs. The default allows substantial parallelism without
   * making stress-test values the cabinet baseline; override with
   * SPARKADE_IMAGE_CONCURRENCY when testing provider limits. */
  maxConcurrentImageCalls: 16,
} as const;

/** `design` authors the game design document; `review` makes the vision and
 * content judgements that pick among generated candidates. */
export const STAGE_NAMES = [
  'design',
  'levels',
  'entities',
  'music',
  'repair',
  'review',
  'stt',
] as const;
export type StageName = (typeof STAGE_NAMES)[number];

/** Job progress stages, in display order (shown honestly in the UI). */
export const JOB_STAGES = [
  'queued',
  'designing',
  'writing-spec',
  'validating',
  'repairing',
  'building-assets',
  'done',
  'failed',
] as const;
export type JobStage = (typeof JOB_STAGES)[number];

/** Published Meta Model API pricing (token rates are USD per million tokens).
 *  Keep historical rows so existing game ledgers remain interpretable. */
export const DEFAULT_PRICING: Record<string, PriceRow> = {
  'muse-spark-1.1': { inputPerM: 1.25, outputPerM: 4.25, cachedInputPerM: 0.15 },
  'muse-spark-1.2-contributor': { inputPerM: 0.1, outputPerM: 0.2, cachedInputPerM: 0.002 },
  'muse-spark-1.3-contributor': { inputPerM: 0.1, outputPerM: 0.2, cachedInputPerM: 0.002 },
  'muse-wonder-1.0': { inputPerM: 4, outputPerM: 20, cachedInputPerM: 0.2 },
  // List prices, 2026-12-12. Ember 1.0's is for requests up to 200K input
  // tokens (every pipeline prompt is far below that).
  'muse-ember-1.1': { inputPerM: 0.07, outputPerM: 0.35, cachedInputPerM: 0.002 },
  'muse-ember-1.0': { inputPerM: 0.1, outputPerM: 0.5, cachedInputPerM: 0.004 },
  'muse-voice-transcribe-1.0': { audioPerHour: 0.18 },
};

/** Every text stage but the design: levels, entities, music, repair, review.
 * Muse Ember 1.1 since 2026-12-20, when Meta's API stopped serving the Spark
 * Contributor models that held this place (`model_not_found` for both
 * `muse-spark-1.3-contributor` and `muse-spark-1.2-contributor`). Ember takes
 * the same requests: structured output, pictures and audio (checked live). */
export const DEFAULT_MODEL = 'muse-ember-1.1';
/** Tried when the default is missing, timed out or unhealthy. */
export const DEFAULT_FALLBACK_MODEL = 'muse-ember-1.0';
/** Text models that were once a default and that Meta no longer serves. A
 * saved config still naming one is moved to the default. */
export const RETIRED_DEFAULT_TEXT_MODELS: readonly string[] = [
  'muse-spark-1.2-contributor',
  'muse-spark-1.3-contributor',
];
/** The design pass writes the title, story, cast and art direction players
 * see. A blind A/B (2026-10-12) preferred Muse Wonder there over Spark, which
 * ran every other stage then; Wonder showed no gain there for 40-100x the
 * price. */
export const DEFAULT_DESIGN_MODEL = 'muse-wonder-1.0';
export const DEFAULT_STT_MODEL = 'muse-voice-transcribe-1.0';

// ---------------------------------------------------------------------------
// Server
// ---------------------------------------------------------------------------

export const DEFAULT_PORT = 8080;
export const DEFAULT_BIND = '127.0.0.1';

// The painted ground of a shooter2 level is far taller than a graphics chip
// takes in one picture, so it is stored in pieces, the first (the bottom of
// the painting, where the level starts) numbered 1.
export const SHOOTER2_GROUNDS = ['Level1', 'Level2', 'Level3', 'Boss'] as const;
export type Shooter2Ground = (typeof SHOOTER2_GROUNDS)[number];
const SHOOTER2_PIECES = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16] as const;
/** The most pieces one ground may have. */
export const SHOOTER2_GROUND_PIECES = SHOOTER2_PIECES.length;
type Shooter2GroundRole = `shooter2Ground${Shooter2Ground}Piece${(typeof SHOOTER2_PIECES)[number]}`;
const SHOOTER2_GROUND_FILES = Object.fromEntries(
  SHOOTER2_GROUNDS.flatMap((ground) =>
    SHOOTER2_PIECES.map((n) => [
      `shooter2Ground${ground}Piece${n}`,
      `shooter2-ground-${ground.toLowerCase().replace(/(\d)/, '-$1')}-piece-${n}.webp`,
    ]),
  ),
) as Readonly<Record<Shooter2GroundRole, string>>;

// The painted cave of an hshooter2 level is far wider than a graphics chip
// takes in one picture, and so is what lies behind it: both are stored in
// pieces, the first (where the level starts) numbered 1.
export const HSHOOTER2_PLACES = ['Level1', 'Level2', 'Level3', 'Boss'] as const;
export type HShooter2Place = (typeof HSHOOTER2_PLACES)[number];
const HSHOOTER2_WALL_PIECES = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] as const;
const HSHOOTER2_BACKDROP_PIECES = [1, 2, 3, 4, 5] as const;
/** The most pieces a cave, and what lies behind it, may have. */
export const HSHOOTER2_MOST_PIECES = {
  walls: HSHOOTER2_WALL_PIECES.length,
  backdrop: HSHOOTER2_BACKDROP_PIECES.length,
} as const;
type HShooter2PlaceRole =
  | `hshooter2Walls${HShooter2Place}Piece${(typeof HSHOOTER2_WALL_PIECES)[number]}`
  | `hshooter2Backdrop${HShooter2Place}Piece${(typeof HSHOOTER2_BACKDROP_PIECES)[number]}`;
const HSHOOTER2_PLACE_FILES = Object.fromEntries(
  HSHOOTER2_PLACES.flatMap((place) => {
    const at = place.toLowerCase().replace(/(\d)/, '-$1');
    return [
      ...HSHOOTER2_WALL_PIECES.map((n) => [
        `hshooter2Walls${place}Piece${n}`,
        `hshooter2-walls-${at}-piece-${n}.webp`,
      ]),
      ...HSHOOTER2_BACKDROP_PIECES.map((n) => [
        `hshooter2Backdrop${place}Piece${n}`,
        `hshooter2-backdrop-${at}-piece-${n}.webp`,
      ]),
    ];
  }),
) as Readonly<Record<HShooter2PlaceRole, string>>;

// Each area of an adventure2 game is painted as one picture for each of its two
// worlds.
const ADVENTURE2_AREA_NUMBERS = [1, 2, 3] as const;
const ADVENTURE2_WORLD_NUMBERS = [1, 2] as const;
type Adventure2GroundRole =
  `adventure2GroundArea${(typeof ADVENTURE2_AREA_NUMBERS)[number]}World${(typeof ADVENTURE2_WORLD_NUMBERS)[number]}`;
const ADVENTURE2_GROUND_FILES = Object.fromEntries(
  ADVENTURE2_AREA_NUMBERS.flatMap((area) =>
    ADVENTURE2_WORLD_NUMBERS.map((world) => [
      `adventure2GroundArea${area}World${world}`,
      `adventure2-ground-area-${area}-world-${world}.webp`,
    ]),
  ),
) as Readonly<Record<Adventure2GroundRole, string>>;

/** Stable filenames for image-model-authored game art. These names are also the
 * HTTP allowlist; a manifest can never escape a game's assets directory. */
export const GENERATED_GAME_ASSET_FILES = {
  generatedPortrait: 'portrait.png',
  generatedPortraitDefeat: 'portrait-defeat.png',
  generatedHead12: 'head12.png',
  generatedHead12Side: 'head12-side.png',
  generatedHead12Back: 'head12-back.png',
  generatedHead16: 'head16.png',
  generatedHead16Side: 'head16-side.png',
  generatedHead16Back: 'head16-back.png',
  keyArt: 'key-art.png',
  storyIntro: 'story-intro.png',
  storyBoss: 'story-boss.png',
  storyVictory: 'story-victory.png',
  storyDefeat: 'story-defeat.png',
  hshooterPlayerCraft: 'hshooter-player-craft.png',
  hshooterBoss: 'hshooter-boss.png',
  hshooterEnemyAtlas: 'hshooter-enemy-atlas.png',
  shooterPlayerCraft: 'shooter-player-craft.png',
  shooterBoss: 'shooter-boss.png',
  shooterEnemyAtlas: 'shooter-enemy-atlas.png',
  fighterPlayerAtlas: 'fighter-player-atlas.png',
  fighterOpponent1Atlas: 'fighter-opponent-1-atlas.png',
  fighterOpponent2Atlas: 'fighter-opponent-2-atlas.png',
  fighterOpponent3Atlas: 'fighter-opponent-3-atlas.png',
  fighterBossAtlas: 'fighter-boss-atlas.png',
  fighterArenaAtlas: 'fighter-arena-atlas.png',
  platformerIdle: 'platformer-player-idle.png',
  platformerSideIdle: 'platformer-player-side-idle.png',
  platformerWalk1: 'platformer-player-walk-1.png',
  platformerWalk2: 'platformer-player-walk-2.png',
  platformerJump: 'platformer-player-jump.png',
  /** Optional run in-betweens computed at generation time (SAM rig); without
   * them the client computes pixel-shift in-betweens itself. */
  platformerRunMid1: 'platformer-player-run-mid-1.png',
  platformerRunMid2: 'platformer-player-run-mid-2.png',
  platformerShoot: 'platformer-player-shoot.png',
  platformerShootUp: 'platformer-player-shoot-up.png',
  platformerRunShoot1: 'platformer-player-run-shoot1.png',
  platformerRunShoot2: 'platformer-player-run-shoot2.png',
  platformerRunShootUp1: 'platformer-player-run-shoot-up1.png',
  platformerRunShootUp2: 'platformer-player-run-shoot-up2.png',
  platformerJumpShoot: 'platformer-player-jump-shoot.png',
  platformerJumpShootUp: 'platformer-player-jump-shoot-up.png',
  platformerWallSlide: 'platformer-player-wall-slide.png',
  platformerWallShoot: 'platformer-player-wall-shoot.png',
  platformerWallShootUp: 'platformer-player-wall-shoot-up.png',
  platformerMeleeWindup: 'platformer-player-melee-windup.png',
  platformerMeleeStrike: 'platformer-player-melee-strike.png',
  platformerJumpMeleeWindup: 'platformer-player-jump-melee-windup.png',
  platformerJumpMeleeStrike: 'platformer-player-jump-melee-strike.png',
  platformerBoss: 'platformer-boss.png',
  platformerEnemyWalker: 'platformer-enemy-walker.png',
  platformerEnemyFlyer: 'platformer-enemy-flyer.png',
  platformerEnemyShooter: 'platformer-enemy-shooter.png',
  platformerEnemyChaser: 'platformer-enemy-chaser.png',
  platformerPropCollectible: 'platformer-prop-collectible.png',
  platformerPropHealth: 'platformer-prop-health.png',
  platformerPropPowerup: 'platformer-prop-powerup.png',
  platformerPropPowerupDoubleJump: 'platformer-prop-powerup-double-jump.png',
  platformerPropPowerupProjectile: 'platformer-prop-powerup-projectile.png',
  platformerPropPowerupShield: 'platformer-prop-powerup-shield.png',
  platformerPropHeroProjectile: 'platformer-prop-hero-projectile.png',
  platformerPropEnemyProjectile: 'platformer-prop-enemy-projectile.png',
  // Painted stand-ins for the library exit gate, checkpoint and spring
  // (platformer2 `spriteStyle: painted` only).
  platformerPropExitGate: 'platformer-prop-exit-gate.png',
  platformerPropCheckpoint: 'platformer-prop-checkpoint.png',
  platformerPropSpring: 'platformer-prop-spring.png',
  platformerBackdropLevel1: 'platformer-backdrop-level-1.png',
  platformerBackdropLevel2: 'platformer-backdrop-level-2.png',
  platformerBackdropLevel3: 'platformer-backdrop-level-3.png',
  platformerBackdropBoss: 'platformer-backdrop-boss.png',
  hshooterBackdropLevel1: 'hshooter-backdrop-level-1.png',
  hshooterBackdropLevel2: 'hshooter-backdrop-level-2.png',
  hshooterBackdropLevel3: 'hshooter-backdrop-level-3.png',
  hshooterBackdropBoss: 'hshooter-backdrop-boss.png',
  shooterBackdropLevel1: 'shooter-backdrop-level-1.png',
  shooterBackdropLevel2: 'shooter-backdrop-level-2.png',
  shooterBackdropLevel3: 'shooter-backdrop-level-3.png',
  shooterBackdropBoss: 'shooter-backdrop-boss.png',
  adventureRoomPlates: 'adventure-room-plates.png',
  adventureBoss: 'adventure-boss.png',
  adventureEnemyAtlas: 'adventure-enemy-atlas.png',
  adventureObjectAtlas: 'adventure-object-atlas.png',
  adventurePlayerDownIdle: 'adventure-player-down-idle.png',
  adventurePlayerDownWalk: 'adventure-player-down-walk.png',
  adventurePlayerUpIdle: 'adventure-player-up-idle.png',
  adventurePlayerUpWalk: 'adventure-player-up-walk.png',
  adventurePlayerSideIdle: 'adventure-player-side-idle.png',
  adventurePlayerSideWalk: 'adventure-player-side-walk.png',
  adventurePlayerDownMelee: 'adventure-player-down-melee.png',
  adventurePlayerUpMelee: 'adventure-player-up-melee.png',
  adventurePlayerSideMelee: 'adventure-player-side-melee.png',
  adventurePlayerDownSecondary: 'adventure-player-down-secondary.png',
  adventurePlayerUpSecondary: 'adventure-player-up-secondary.png',
  adventurePlayerSideSecondary: 'adventure-player-side-secondary.png',
  racingPanorama1: 'racing-panorama-1.png',
  racingPanorama2: 'racing-panorama-2.png',
  racingPanorama3: 'racing-panorama-3.png',
  racingSceneryAtlas: 'racing-scenery-atlas.png',
  racingCraftPlayer: 'racing-craft-player.png',
  racingCraftRival1: 'racing-craft-rival-1.png',
  racingCraftRival2: 'racing-craft-rival-2.png',
  racingCraftRival3: 'racing-craft-rival-3.png',
  racingCraftRival4: 'racing-craft-rival-4.png',
  racingMaterialAtlas: 'racing-material-atlas.png',
  // platformer2 only (PLATFORMER2_HERO_ROLES): the hero's manifest (JSON, the
  // one non-PNG role) and its flat sheet per scale. Never written into a game
  // of another archetype: kiosk builds that predate these roles drop a game's
  // whole art when its manifest lists a role they do not know.
  platformer2HeroManifest: 'platformer2-hero.json',
  platformer2HeroSheet1x: 'platformer2-hero-sheet-1x.png',
  platformer2HeroSheet2x: 'platformer2-hero-sheet-2x.png',
  // platformer2 only (PLATFORMER2_MUSIC_ROLES): recorded music from a music
  // model, each a 16-bit mono WAV that loops end to start (the two non-image
  // roles besides the hero manifest). Stored only with `platformer2.music`
  // set to `generated`; the same kiosk rule as the hero roles applies.
  platformer2MusicLevel: 'platformer2-music-level.wav',
  platformer2MusicBoss: 'platformer2-music-boss.wav',
  // platformer2 only (PLATFORMER2_TERRAIN_ROLES): a level's ground and
  // platforms as one painting, a PNG of the whole level (columns x rows of
  // tiles at any whole number of pixels a tile), transparent where there is
  // no terrain. A level without one draws its tiles. Made only with
  // `platformer2.terrain` set to `painted`; the same kiosk rule as the hero
  // roles applies. The boss role is the boss arena's room, painted the same
  // way (its floor, walls and ledges).
  platformer2TerrainLevel1: 'platformer2-terrain-level-1.png',
  platformer2TerrainLevel2: 'platformer2-terrain-level-2.png',
  platformer2TerrainLevel3: 'platformer2-terrain-level-3.png',
  platformer2TerrainBoss: 'platformer2-terrain-boss.png',
  // shooter2 only (SHOOTER2_ONLY_ROLES): the painted ship by itself (stored as
  // soon as it is painted, for the building screen's hangar; the game does not
  // read it), its roll frames, the cast's one atlas, the boss whole and then broken, the grounds flown over,
  // the JSON that says what is where in them, and a recorded track a level
  // and one for the boss. The pictures are WebP: a game holds some fifty
  // painted pieces, which as PNG would be a download three times the size.
  shooter2Art: 'shooter2-art.json',
  shooter2Ship: 'shooter2-ship.webp',
  shooter2Roll: 'shooter2-roll.webp',
  shooter2Cast: 'shooter2-cast.webp',
  shooter2Boss1: 'shooter2-boss-1.webp',
  shooter2Boss2: 'shooter2-boss-2.webp',
  shooter2Boss3: 'shooter2-boss-3.webp',
  shooter2MusicLevel1: 'shooter2-music-level-1.wav',
  shooter2MusicLevel2: 'shooter2-music-level-2.wav',
  shooter2MusicLevel3: 'shooter2-music-level-3.wav',
  shooter2MusicBoss: 'shooter2-music-boss.wav',
  ...SHOOTER2_GROUND_FILES,
  // hshooter2 only (HSHOOTER2_ONLY_ROLES): the painted ship in profile (the
  // game and the building screen's hangar both read it), the cast's one atlas,
  // the boss whole and then broken, the caves and what lies behind them, the
  // JSON that says what is where in them and where the rock is, and a recorded
  // track a level and one for the boss.
  hshooter2Art: 'hshooter2-art.json',
  hshooter2Ship: 'hshooter2-ship.webp',
  hshooter2Cast: 'hshooter2-cast.webp',
  hshooter2Boss1: 'hshooter2-boss-1.webp',
  hshooter2Boss2: 'hshooter2-boss-2.webp',
  hshooter2Boss3: 'hshooter2-boss-3.webp',
  hshooter2MusicLevel1: 'hshooter2-music-level-1.wav',
  hshooter2MusicLevel2: 'hshooter2-music-level-2.wav',
  hshooter2MusicLevel3: 'hshooter2-music-level-3.wav',
  hshooter2MusicBoss: 'hshooter2-music-boss.wav',
  ...HSHOOTER2_PLACE_FILES,
  // fighter2 only (FIGHTER2_ONLY_ROLES): a sheet of painted frames a fighter,
  // a wide arena an opponent, the JSON that says what is where in them and how
  // each fighter moves, and a recorded track a bout.
  fighter2Art: 'fighter2-art.json',
  fighter2Player: 'fighter2-player.webp',
  fighter2Opponent1: 'fighter2-opponent-1.webp',
  fighter2Opponent2: 'fighter2-opponent-2.webp',
  fighter2Opponent3: 'fighter2-opponent-3.webp',
  fighter2Boss: 'fighter2-boss.webp',
  fighter2ArenaLevel1: 'fighter2-arena-level-1.webp',
  fighter2ArenaLevel2: 'fighter2-arena-level-2.webp',
  fighter2ArenaLevel3: 'fighter2-arena-level-3.webp',
  fighter2ArenaBoss: 'fighter2-arena-boss.webp',
  fighter2MusicLevel1: 'fighter2-music-level-1.wav',
  fighter2MusicLevel2: 'fighter2-music-level-2.wav',
  fighter2MusicLevel3: 'fighter2-music-level-3.wav',
  fighter2MusicBoss: 'fighter2-music-boss.wav',
  // racing2 only (RACING2_ONLY_ROLES): the racers from behind on one sheet,
  // the pictures the 3D world is papered with, a far view a race, the JSON that
  // says what is where in them and how it is raced, and a recorded track a race
  // and one for the last lap of the cup.
  racing2Art: 'racing2-art.json',
  racing2Racers: 'racing2-racers.webp',
  racing2Wheels: 'racing2-wheels.webp',
  racing2Depths: 'racing2-depths.webp',
  racing2Road: 'racing2-road.webp',
  racing2Ground: 'racing2-ground.webp',
  racing2Rock: 'racing2-rock.webp',
  racing2Inner: 'racing2-inner.webp',
  racing2Water: 'racing2-water.webp',
  racing2Props: 'racing2-props.webp',
  racing2Towers: 'racing2-towers.webp',
  racing2Things: 'racing2-things.webp',
  racing2Bits: 'racing2-bits.webp',
  racing2Pad: 'racing2-pad.webp',
  racing2SkyLevel1: 'racing2-sky-level-1.webp',
  racing2SkyLevel2: 'racing2-sky-level-2.webp',
  racing2SkyLevel3: 'racing2-sky-level-3.webp',
  racing2MusicLevel1: 'racing2-music-level-1.wav',
  racing2MusicLevel2: 'racing2-music-level-2.wav',
  racing2MusicLevel3: 'racing2-music-level-3.wav',
  racing2MusicBoss: 'racing2-music-boss.wav',
  // adventure2 only (ADVENTURE2_ONLY_ROLES): the hero's sheets, the two kinds of
  // foe, the guardian, the things that stand about, every area in each of its
  // worlds, the JSON that says what is where in them, and a recorded track an
  // area and one for the guardian. A game of the hook has two sheets more, and
  // one world.
  adventure2Art: 'adventure2-art.json',
  adventure2HeroWalk: 'adventure2-hero-walk.webp',
  adventure2HeroAct: 'adventure2-hero-act.webp',
  adventure2HeroHook: 'adventure2-hero-hook.webp',
  adventure2Foe1: 'adventure2-foe-1.webp',
  adventure2Foe2: 'adventure2-foe-2.webp',
  adventure2Guardian: 'adventure2-guardian.webp',
  adventure2GuardianCharge: 'adventure2-guardian-charge.webp',
  adventure2Props: 'adventure2-props.webp',
  // Its waiting room's own rooms, painted in this game's look (each world).
  adventure2RoomWorld1: 'adventure2-room-world-1.webp',
  adventure2RoomWorld2: 'adventure2-room-world-2.webp',
  adventure2MusicLevel1: 'adventure2-music-level-1.wav',
  adventure2MusicLevel2: 'adventure2-music-level-2.wav',
  adventure2MusicLevel3: 'adventure2-music-level-3.wav',
  adventure2MusicBoss: 'adventure2-music-boss.wav',
  ...ADVENTURE2_GROUND_FILES,
  // Legacy, read-only compatibility: an experimental pipeline emitted these
  // files for a small number of saved games. New generations no longer create
  // them and the runtime intentionally ignores them in favor of curated packs,
  // but retaining the allowlist entries keeps the rest of those manifests valid.
  platformerTerrainCheckpoint: 'platformer-terrain-checkpoint.png',
  platformerTerrainDecoration: 'platformer-terrain-decoration.png',
  platformerTerrainExit: 'platformer-terrain-exit.png',
  platformerTerrainHazard: 'platformer-terrain-hazard.png',
  platformerTerrainMovingPlatform: 'platformer-terrain-moving-platform.png',
  platformerTerrainPlatform: 'platformer-terrain-platform.png',
  platformerTerrainSolidCap: 'platformer-terrain-solid-cap.png',
  platformerTerrainSolidInner: 'platformer-terrain-solid-inner.png',
} as const;

export type GeneratedGameAssetRole = keyof typeof GENERATED_GAME_ASSET_FILES;

/** A stored platformer2 game's hero: its `HeroManifest` as JSON, and one flat
 * sheet per scale the manifest lists (docs/platformer2-hero-manifest.md). */
export const PLATFORMER2_HERO_MANIFEST_ROLE = 'platformer2HeroManifest' as const;
export const PLATFORMER2_HERO_SHEET_ROLES: Readonly<Record<number, GeneratedGameAssetRole>> = {
  1: 'platformer2HeroSheet1x',
  2: 'platformer2HeroSheet2x',
};
/** The hero's roles: every stored platformer2 game holds all of them. */
export const PLATFORMER2_HERO_ROLES: readonly GeneratedGameAssetRole[] = [
  PLATFORMER2_HERO_MANIFEST_ROLE,
  ...Object.values(PLATFORMER2_HERO_SHEET_ROLES),
];
/** A stored platformer2 game's recorded music, when it has any: `level` plays
 * for every song but `boss`, `boss` for the boss song. A game without a track
 * plays that song from its spec's note data, as every other game does. */
export const PLATFORMER2_MUSIC_ROLES = {
  level: 'platformer2MusicLevel',
  boss: 'platformer2MusicBoss',
} as const satisfies Record<string, GeneratedGameAssetRole>;
export type Platformer2MusicTrack = keyof typeof PLATFORMER2_MUSIC_ROLES;
export const PLATFORMER2_MUSIC_TRACKS = Object.keys(
  PLATFORMER2_MUSIC_ROLES,
) as Platformer2MusicTrack[];
/** A stored platformer2 game's painted terrain, by level (0-based), when it
 * has any: drawn in place of that level's ground and platform tiles. The
 * entry after the three levels (PLATFORMER2_BOSS_TERRAIN_INDEX, the game's
 * own number for the boss arena) is the boss arena's room. */
export const PLATFORMER2_TERRAIN_ROLES = [
  'platformer2TerrainLevel1',
  'platformer2TerrainLevel2',
  'platformer2TerrainLevel3',
  'platformer2TerrainBoss',
] as const satisfies readonly GeneratedGameAssetRole[];
/** Where the boss arena's painting sits in PLATFORMER2_TERRAIN_ROLES. */
export const PLATFORMER2_BOSS_TERRAIN_INDEX = 3;
/** A level's painting may carry the picture of its moving platforms in a band
 * under the level: PAINTED_PLATFORM_PART.rows more tiles of height, with the
 * picture at the band's left, PAINTED_PLATFORM_PART.cols tiles wide. The
 * platform was painted with the level as a ledge `bodyCols` tiles wide whose
 * top left corner is `inset` tiles in from the picture's; the room around it
 * holds what the painter drew past its edges (snow on top, the underside). */
export const PAINTED_PLATFORM_PART = { cols: 4, rows: 3, bodyCols: 2, inset: 1 } as const;
/** The painted exit gate, checkpoint and spring of a platformer2 game whose
 * sprites are painted (`spriteStyle: painted`). */
export const PLATFORMER2_FIXTURE_ROLES = [
  'platformerPropExitGate',
  'platformerPropCheckpoint',
  'platformerPropSpring',
] as const satisfies readonly GeneratedGameAssetRole[];
/** Roles only a platformer2 game may hold: the hero's, the recorded music,
 * the painted terrain and the painted fixtures. */
export const PLATFORMER2_ONLY_ROLES: readonly GeneratedGameAssetRole[] = [
  ...PLATFORMER2_HERO_ROLES,
  ...Object.values(PLATFORMER2_MUSIC_ROLES),
  ...PLATFORMER2_TERRAIN_ROLES,
  ...PLATFORMER2_FIXTURE_ROLES,
];

/** A stored shooter2 game's art description (`Shooter2ArtManifest`). */
export const SHOOTER2_ART_ROLE = 'shooter2Art' as const;
/** The boss, whole first, then more and more broken. */
export const SHOOTER2_BOSS_ROLES = [
  'shooter2Boss1',
  'shooter2Boss2',
  'shooter2Boss3',
] as const satisfies readonly GeneratedGameAssetRole[];
/** What a build screen calls one of a shooter2 game's files, or null for a
 * file any game may have. Files stored together are named by their first. */
export function shooter2AssetLabel(role: string): string | null {
  const name = role.startsWith('shooter2') ? role.slice('shooter2'.length) : '';
  const place = /^(Ground|Music)(Level(\d)|Boss)/.exec(name);
  if (place) {
    const [, what, , level] = place;
    return `${what!.toLowerCase()} of ${level ? `level ${level}` : 'the boss fight'}`;
  }
  const labels: Record<string, string> = {
    Ship: 'ship',
    Roll: 'ship in flight',
    Cast: 'enemy fleet',
    Boss1: 'flagship',
    Art: 'list of pictures',
  };
  return labels[name] ?? null;
}

/** The roles of a ground's pieces, the start of the level first. */
export function shooter2GroundRoles(ground: Shooter2Ground): GeneratedGameAssetRole[] {
  return SHOOTER2_PIECES.map((n) => `shooter2Ground${ground}Piece${n}` as const);
}
/** A stored shooter2 game's recorded music, when it has any. A song without a
 * track plays from the spec's note data, as in every other game. */
export const SHOOTER2_MUSIC_ROLES = {
  level1: 'shooter2MusicLevel1',
  level2: 'shooter2MusicLevel2',
  level3: 'shooter2MusicLevel3',
  boss: 'shooter2MusicBoss',
} as const satisfies Record<string, GeneratedGameAssetRole>;
export type Shooter2MusicTrack = keyof typeof SHOOTER2_MUSIC_ROLES;
export const SHOOTER2_MUSIC_TRACKS = Object.keys(SHOOTER2_MUSIC_ROLES) as Shooter2MusicTrack[];
/** Roles only a shooter2 game may hold. */
export const SHOOTER2_ONLY_ROLES: readonly GeneratedGameAssetRole[] = [
  SHOOTER2_ART_ROLE,
  'shooter2Ship',
  'shooter2Roll',
  'shooter2Cast',
  ...SHOOTER2_BOSS_ROLES,
  ...Object.values(SHOOTER2_MUSIC_ROLES),
  ...SHOOTER2_GROUNDS.flatMap(shooter2GroundRoles),
];
/** A stored hshooter2 game's art description (`HShooter2ArtManifest`). */
export const HSHOOTER2_ART_ROLE = 'hshooter2Art' as const;
/** The boss, whole first, then more and more broken. */
export const HSHOOTER2_BOSS_ROLES = [
  'hshooter2Boss1',
  'hshooter2Boss2',
  'hshooter2Boss3',
] as const satisfies readonly GeneratedGameAssetRole[];
/** The roles of a cave's pieces, the start of the level first. */
export function hshooter2WallRoles(place: HShooter2Place): GeneratedGameAssetRole[] {
  return HSHOOTER2_WALL_PIECES.map((n) => `hshooter2Walls${place}Piece${n}` as const);
}
/** The roles of the pieces of what lies behind a cave. */
export function hshooter2BackdropRoles(place: HShooter2Place): GeneratedGameAssetRole[] {
  return HSHOOTER2_BACKDROP_PIECES.map((n) => `hshooter2Backdrop${place}Piece${n}` as const);
}
/** What a build screen calls one of an hshooter2 game's files, or null for a
 * file any game may have. Files stored together are named by their first. */
export function hshooter2AssetLabel(role: string): string | null {
  const name = role.startsWith('hshooter2') ? role.slice('hshooter2'.length) : '';
  const place = /^(Walls|Backdrop|Music)(Level(\d)|Boss)/.exec(name);
  if (place) {
    const [, what, , level] = place;
    const called = { Walls: 'cave', Backdrop: 'view', Music: 'music' }[what!];
    return `${called} of ${level ? `level ${level}` : 'the boss fight'}`;
  }
  const labels: Record<string, string> = {
    Ship: 'ship',
    Cast: 'enemy fleet',
    Boss1: 'flagship',
    Art: 'list of pictures',
  };
  return labels[name] ?? null;
}
/** A stored hshooter2 game's recorded music, when it has any. */
export const HSHOOTER2_MUSIC_ROLES = {
  level1: 'hshooter2MusicLevel1',
  level2: 'hshooter2MusicLevel2',
  level3: 'hshooter2MusicLevel3',
  boss: 'hshooter2MusicBoss',
} as const satisfies Record<Shooter2MusicTrack, GeneratedGameAssetRole>;
/** Roles only an hshooter2 game may hold. */
export const HSHOOTER2_ONLY_ROLES: readonly GeneratedGameAssetRole[] = [
  HSHOOTER2_ART_ROLE,
  'hshooter2Ship',
  'hshooter2Cast',
  ...HSHOOTER2_BOSS_ROLES,
  ...Object.values(HSHOOTER2_MUSIC_ROLES),
  ...HSHOOTER2_PLACES.flatMap(hshooter2WallRoles),
  ...HSHOOTER2_PLACES.flatMap(hshooter2BackdropRoles),
];
/** A stored fighter2 game's art description (`Fighter2ArtManifest`). */
export const FIGHTER2_ART_ROLE = 'fighter2Art' as const;
/** Each fighter's sheet of painted frames. */
export const FIGHTER2_SHEET_ROLES = {
  player: 'fighter2Player',
  opponent1: 'fighter2Opponent1',
  opponent2: 'fighter2Opponent2',
  opponent3: 'fighter2Opponent3',
  boss: 'fighter2Boss',
} as const satisfies Record<Fighter2Slot, GeneratedGameAssetRole>;
/** The arena each opponent waits in. */
export const FIGHTER2_ARENA_ROLES = {
  level1: 'fighter2ArenaLevel1',
  level2: 'fighter2ArenaLevel2',
  level3: 'fighter2ArenaLevel3',
  boss: 'fighter2ArenaBoss',
} as const satisfies Record<Fighter2Place, GeneratedGameAssetRole>;
/** A stored fighter2 game's recorded music, when it has any. */
export const FIGHTER2_MUSIC_ROLES = {
  level1: 'fighter2MusicLevel1',
  level2: 'fighter2MusicLevel2',
  level3: 'fighter2MusicLevel3',
  boss: 'fighter2MusicBoss',
} as const satisfies Record<Shooter2MusicTrack, GeneratedGameAssetRole>;
/** What a build screen calls one of a fighter2 game's files, or null for a
 * file any game may have. */
export function fighter2AssetLabel(role: string): string | null {
  const name = role.startsWith('fighter2') ? role.slice('fighter2'.length) : '';
  const place = /^(Arena|Music)(?:Level(\d)|Boss)/.exec(name);
  if (place) {
    const [, what, bout] = place;
    return `${what!.toLowerCase()} of ${bout ? `bout ${bout}` : 'the last bout'}`;
  }
  const rival = /^Opponent(\d)$/.exec(name);
  if (rival) return `rival ${rival[1]}`;
  const labels: Record<string, string> = {
    Player: 'your fighter',
    Boss: 'champion',
    Art: 'list of pictures',
  };
  return labels[name] ?? null;
}
/** Roles only a fighter2 game may hold. */
export const FIGHTER2_ONLY_ROLES: readonly GeneratedGameAssetRole[] = [
  FIGHTER2_ART_ROLE,
  ...Object.values(FIGHTER2_SHEET_ROLES),
  ...Object.values(FIGHTER2_ARENA_ROLES),
  ...Object.values(FIGHTER2_MUSIC_ROLES),
];
/** A stored racing2 game's art description (`Racing2ArtManifest`). */
export const RACING2_ART_ROLE = 'racing2Art' as const;
/** What its 3D world is papered with, by what each picture covers: the racers
 * and where their wheels are, if they have any that turn, or how deep each point
 * of them lies, if they swim, the track, the land,
 * what stands beside the track, the other kind of place on the lap, water, the
 * things standing about, the walls of a city's towers, a sheet of many more
 * things, and the small pieces every race needs. */
export const RACING2_PICTURE_ROLES = {
  racers: 'racing2Racers',
  wheels: 'racing2Wheels',
  depths: 'racing2Depths',
  road: 'racing2Road',
  ground: 'racing2Ground',
  rock: 'racing2Rock',
  inner: 'racing2Inner',
  water: 'racing2Water',
  props: 'racing2Props',
  towers: 'racing2Towers',
  things: 'racing2Things',
  bits: 'racing2Bits',
  pad: 'racing2Pad',
} as const satisfies Record<string, GeneratedGameAssetRole>;
export type Racing2Picture = keyof typeof RACING2_PICTURE_ROLES;
/** The far view of each race. */
export const RACING2_SKY_ROLES = {
  level1: 'racing2SkyLevel1',
  level2: 'racing2SkyLevel2',
  level3: 'racing2SkyLevel3',
} as const satisfies Record<Racing2Race, GeneratedGameAssetRole>;
/** A stored racing2 game's recorded music, when it has any: a track a race, and
 * the one the last lap of the last race is raced to. */
export const RACING2_MUSIC_ROLES = {
  level1: 'racing2MusicLevel1',
  level2: 'racing2MusicLevel2',
  level3: 'racing2MusicLevel3',
  boss: 'racing2MusicBoss',
} as const satisfies Record<Shooter2MusicTrack, GeneratedGameAssetRole>;
/** What a build screen calls one of a racing2 game's files, or null for a file
 * any game may have. */
export function racing2AssetLabel(role: string): string | null {
  const name = role.startsWith('racing2') ? role.slice('racing2'.length) : '';
  const race = /^(Sky|Music)(?:Level(\d)|Boss)/.exec(name);
  if (race) {
    const [, what, n] = race;
    return `${what === 'Sky' ? 'view' : 'music'} of ${n ? `race ${n}` : 'the last lap'}`;
  }
  const labels: Record<string, string> = {
    Racers: 'starting grid',
    Wheels: 'turning wheels',
    Depths: 'waterline',
    Road: 'track',
    Ground: 'ground',
    Rock: 'trackside',
    Inner: 'tunnel',
    Water: 'water',
    Props: 'scenery',
    Towers: 'skyscrapers',
    Things: 'sights along the track',
    Bits: 'dust and spray',
    Pad: 'boost pad',
  };
  return labels[name] ?? null;
}
/** A stored adventure2 game's art description (`Adventure2ArtManifest`). */
export const ADVENTURE2_ART_ROLE = 'adventure2Art' as const;
/** The figures of an adventure2 game, a sheet of frames each. */
export const ADVENTURE2_FIGURE_ROLES = {
  heroWalk: 'adventure2HeroWalk',
  heroAct: 'adventure2HeroAct',
  foe1: 'adventure2Foe1',
  foe2: 'adventure2Foe2',
  guardian: 'adventure2Guardian',
  /** In a game of the hook only: throwing it, and flying after it. */
  heroHook: 'adventure2HeroHook',
  charge: 'adventure2GuardianCharge',
} as const satisfies Record<string, GeneratedGameAssetRole>;
export type Adventure2Figure = keyof typeof ADVENTURE2_FIGURE_ROLES;
/** What stands about in the rooms, cut from one picture. The last two only in a
 * game of the hook, where `pool` is the hatch a dead end leads back by, `stone`
 * a crate and `tool` the hook. */
export const ADVENTURE2_PROPS = [
  'pool',
  'stone',
  'tool',
  'shard',
  'shield',
  'post',
  'ring',
] as const;
export type Adventure2Prop = (typeof ADVENTURE2_PROPS)[number];
/** The painting of area `area` (from 0) in one of its two worlds. */
export function adventure2GroundRole(area: number, world: 0 | 1): GeneratedGameAssetRole {
  return `adventure2GroundArea${ADVENTURE2_AREA_NUMBERS[area]!}World${ADVENTURE2_WORLD_NUMBERS[world]}`;
}
/** The waiting room of an adventure2 game, painted in that game's look, in each
 * world there is. The game itself does not use them. */
export const ADVENTURE2_ROOM_ROLES = [
  'adventure2RoomWorld1',
  'adventure2RoomWorld2',
] as const satisfies readonly GeneratedGameAssetRole[];
/** What a build screen calls one of an adventure2 game's files, or null for a
 * file any game may have. Files stored together are named by their first. */
export function adventure2AssetLabel(role: string): string | null {
  const name = role.startsWith('adventure2') ? role.slice('adventure2'.length) : '';
  const ground = /^GroundArea(\d)World(\d)$/.exec(name);
  if (ground) return `area ${ground[1]}${ground[2] === '1' ? '' : ' in the other world'}`;
  const music = /^Music(?:Level(\d)|Boss)$/.exec(name);
  if (music) return `music of ${music[1] ? `area ${music[1]}` : 'the guardian'}`;
  const labels: Record<string, string> = {
    HeroWalk: 'hero on the move',
    HeroAct: 'hero in a fight',
    Foe1: 'first band of foes',
    Foe2: 'second band of foes',
    HeroHook: 'hero throwing the hook',
    Guardian: 'guardian',
    GuardianCharge: 'guardian charging',
    Props: 'gear of the dungeon',
    RoomWorld1: 'test dungeon',
    RoomWorld2: 'test dungeon in the other world',
    Art: 'list of pictures',
  };
  return labels[name] ?? null;
}
/** Roles only a racing2 game may hold. */
export const RACING2_ONLY_ROLES: readonly GeneratedGameAssetRole[] = [
  RACING2_ART_ROLE,
  ...Object.values(RACING2_PICTURE_ROLES),
  ...Object.values(RACING2_SKY_ROLES),
  ...Object.values(RACING2_MUSIC_ROLES),
];
/** A stored adventure2 game's recorded music, when it has any: a track an area
 * and one for the guardian. */
export const ADVENTURE2_MUSIC_ROLES = {
  level1: 'adventure2MusicLevel1',
  level2: 'adventure2MusicLevel2',
  level3: 'adventure2MusicLevel3',
  boss: 'adventure2MusicBoss',
} as const satisfies Record<Shooter2MusicTrack, GeneratedGameAssetRole>;
/** Roles only an adventure2 game may hold. */
export const ADVENTURE2_ONLY_ROLES: readonly GeneratedGameAssetRole[] = [
  ADVENTURE2_ART_ROLE,
  ...Object.values(ADVENTURE2_FIGURE_ROLES),
  'adventure2Props',
  ...ADVENTURE2_ROOM_ROLES,
  ...Object.values(ADVENTURE2_MUSIC_ROLES),
  ...(Object.keys(ADVENTURE2_GROUND_FILES) as Adventure2GroundRole[]),
];
/** The roles kept to one V2 game type, by that type: listed for, and stored
 * in, no other game. */
export const ARCHETYPE_ONLY_ROLES: Readonly<
  Record<DevArchetypeId, readonly GeneratedGameAssetRole[]>
> = {
  platformer2: PLATFORMER2_ONLY_ROLES,
  shooter2: SHOOTER2_ONLY_ROLES,
  hshooter2: HSHOOTER2_ONLY_ROLES,
  fighter2: FIGHTER2_ONLY_ROLES,
  racing2: RACING2_ONLY_ROLES,
  adventure2: ADVENTURE2_ONLY_ROLES,
};
/** Whether a game of `archetype` may hold `role`. */
export function archetypeMayHoldRole(archetype: string, role: string): boolean {
  return Object.entries(ARCHETYPE_ONLY_ROLES).every(
    ([owner, roles]) => owner === archetype || !(roles as readonly string[]).includes(role),
  );
}

/** Runtime and generation contract for each generated Fighter roster atlas. */
export const GENERATED_FIGHTER_ATLAS_CELL_SIZE = 96;
export const GENERATED_FIGHTER_ATLAS_COLUMNS = 4;
export const GENERATED_FIGHTER_ROSTER_SIZE = 5;
export const GENERATED_FIGHTER_ARENA_WIDTH = 512;
export const GENERATED_FIGHTER_ARENA_HEIGHT = 300;
export const GENERATED_FIGHTER_ARENA_PANELS = 2;
/** Stable presentation treatment shared by server-baked and legacy runtime arenas. */
export const GENERATED_FIGHTER_ARENA_BRIGHTNESS = 0.82;
export const GENERATED_FIGHTER_ARENA_SATURATION = 0.85;
export const FIGHTER_POSES = [
  'idle',
  'walk',
  'crouch',
  'jump',
  'punchHigh',
  'punchLow',
  'kickHigh',
  'kickLow',
  'airPunch',
  'airKick',
  'block',
  'hit',
  'ko',
] as const;

/** Whether a level painting made with this prompt version holds the level's
 * hazards as well as its ground and platforms (`platformer2-terrain-v5` on).
 * The game draws no hazard tile over such a painting; over an older one it
 * still draws its own. */
export function paintedTerrainHasHazards(promptVersion: string | undefined): boolean {
  const version = /^platformer2-terrain-v(\d+)$/.exec(promptVersion ?? '');
  return !!version && Number(version[1]) >= 5;
}

/** Whether every level painting among a game's listed assets holds its
 * hazards (false when it has no painting). */
export function platformer2TerrainPaintsHazards(
  assets: readonly { role: string; promptVersion?: string }[],
): boolean {
  const paintings = assets.filter((asset) =>
    (PLATFORMER2_TERRAIN_ROLES as readonly string[]).includes(asset.role),
  );
  return (
    paintings.length > 0 &&
    paintings.every((asset) => paintedTerrainHasHazards(asset.promptVersion))
  );
}
export type FighterPose = (typeof FIGHTER_POSES)[number];

// ---------------------------------------------------------------------------
// Built-in sprite library ids (the contract between engine art, schemas,
// prompts and golden games — `lib:<id>` references must come from this list;
// the engine unit tests assert its library implements every id).
// ---------------------------------------------------------------------------

export const LIB_HEROES_PLATFORMER = [
  'hero_squire',
  'hero_gadget',
  'hero_ranger',
  'hero_miner',
  'hero_astro',
  'hero_ninja',
] as const;
export const LIB_HEROES_ADVENTURE = [
  'hero_wander',
  'hero_scout',
  'hero_sage',
  'hero_paladin',
  'hero_druid',
  'hero_tinker',
] as const;
export const LIB_SHIPS = [
  'ship_dart',
  'ship_falcon',
  'ship_bloom',
  'ship_saucer',
  'ship_manta',
  'ship_hammer',
] as const;

export const LIB_ENEMIES_GROUND = [
  'enemy_walker',
  'enemy_flyer',
  'enemy_shooter',
  'enemy_chaser',
  'enemy_bruiser',
  'enemy_slime',
  'enemy_beetle',
  'enemy_wisp',
] as const;

export const LIB_FOES_SHOOTER = [
  'foe_popcorn',
  'foe_weaver',
  'foe_tank',
  'foe_turret',
  'foe_kamikaze',
  'foe_drone',
  'foe_ray',
  'foe_orbiter',
] as const;

// Bosses split by SILHOUETTE, not just orientation. The 8 creature/humanoid
// bosses read as front-facing figures, so they work both side-view (platformer)
// and top-down 3/4 (adventure) — both archetypes draw from the same pool, which
// doubles boss variety from existing art. The 4 vehicle bosses are top-down
// craft for the shmups. (boss_titan is intentionally LAST — it was the reflexive
// default pick that made every platformer boss look the same.)
export const LIB_BOSSES_CREATURE = [
  'boss_knight',
  'boss_drake',
  'boss_minotaur',
  'boss_thorn',
  'boss_lich',
  'boss_warden',
  'boss_spider',
  'boss_kraken',
  'boss_wraith',
  'boss_ooze',
  'boss_automaton',
  'boss_cyclops',
  'boss_toad',
  'boss_treant',
  'boss_beholder',
  'boss_demon',
  'boss_hydra',
  'boss_pharaoh',
  'boss_yeti',
  'boss_scorpion',
  'boss_gorgon',
  'boss_titan',
] as const;
export const LIB_BOSSES_SHOOTER = [
  'boss_leviathan',
  'boss_fortress',
  'boss_hive',
  'boss_prism',
  'boss_saucer',
  'boss_core',
  'boss_dreadnought',
  'boss_mecha',
  'boss_wasp',
  'boss_bomber',
] as const;
export const LIB_BOSSES_PLATFORMER = LIB_BOSSES_CREATURE;
export const LIB_BOSSES_ADVENTURE = LIB_BOSSES_CREATURE;

export const LIB_BOSSES: readonly string[] = [...LIB_BOSSES_CREATURE, ...LIB_BOSSES_SHOOTER];

export const LIB_PROJECTILES = [
  'proj_pellet',
  'proj_orb',
  'proj_arrow',
  'proj_bolt',
  'proj_bomb',
  'proj_wave',
] as const;

export const LIB_PICKUPS = [
  'pickup_coin',
  'pickup_heart',
  'pickup_key',
  'pickup_power',
  'pickup_gem',
  'pickup_bomb',
  'pickup_shield',
  'pickup_spread',
  'pickup_rapid',
  'pickup_star',
] as const;

export const LIB_ITEMS = ['item_boomerang', 'item_bombs', 'item_bow'] as const;

export const LIB_NPCS = [
  'npc_keeper',
  'npc_elder',
  'npc_merchant',
  'npc_ghost',
  'npc_tinker',
] as const;

export const LIB_OBJECTS = ['obj_spring', 'obj_platform'] as const;

export const LIB_TILE_KINDS = [
  'solid',
  'solid_inner',
  'platform',
  'hazard',
  'checkpoint',
  'exit',
  'deco',
  'wall',
  'floor',
  'block',
  'pit',
  'switch',
  'door_locked',
  'door_boss',
  'door_open',
] as const;

export const LIB_TILES = LIB_TILE_KINDS.map((k) => `tile_${k}`);

/**
 * Core themed tile families available to every tiled archetype. Legacy art
 * uses semantic game colors; platformers transparently upgrade these refs to
 * source-authored, game-harmonized HD art. A spec reskins terrain via sprites.assign, e.g.
 * `"tile_solid": "lib:castle_solid"` (or a custom 16×16 sprite).
 */
export const LIB_TILE_THEMES = [
  'castle',
  'cave',
  'wasteland',
  'alien',
  'ice',
  'desert',
  'clockwork',
  'candy',
  'coral',
  'garden',
] as const;

/** Additional Muse-authored terrain families beyond the original core set. */
export const LIB_HD_TILE_THEMES = [
  'city',
  'circuitry',
  'volcano',
  'jungle',
  'spaceship',
  'haunted',
  'sky',
  'industrial',
] as const;

/** Compatibility name retained for existing platformer authoring tools. */
export const LIB_PLATFORMER_ONLY_TILE_THEMES = LIB_HD_TILE_THEMES;

export const LIB_PLATFORMER_TILE_THEMES = [...LIB_TILE_THEMES, ...LIB_HD_TILE_THEMES] as const;

export const LIB_PLATFORMER_TILE_KINDS = [
  'solid',
  'solid_inner',
  'platform',
  'hazard',
  'checkpoint',
  'exit',
  'deco',
] as const;

export const LIB_THEMED_TILES: readonly string[] = LIB_TILE_THEMES.flatMap((theme) =>
  LIB_TILE_KINDS.map((k) => `${theme}_${k}`),
);

export const LIB_PLATFORMER_ONLY_TILES: readonly string[] = LIB_PLATFORMER_ONLY_TILE_THEMES.flatMap(
  (theme) => LIB_PLATFORMER_TILE_KINDS.map((kind) => `${theme}_${kind}`),
);

export const LIB_SPRITE_IDS: readonly string[] = [
  ...LIB_HEROES_PLATFORMER,
  ...LIB_HEROES_ADVENTURE,
  ...LIB_SHIPS,
  ...LIB_ENEMIES_GROUND,
  ...LIB_FOES_SHOOTER,
  ...LIB_BOSSES,
  ...LIB_PROJECTILES,
  ...LIB_PICKUPS,
  ...LIB_ITEMS,
  ...LIB_NPCS,
  ...LIB_OBJECTS,
  ...LIB_TILES,
  ...LIB_THEMED_TILES,
  ...LIB_PLATFORMER_ONLY_TILES,
];

/**
 * Procedural backdrop variants (engine `makeBackdrop`). Source of truth shared
 * with the archetype schemas' optional `backdrop` field (a unit test enforces
 * the enums match) so the model can pick a variant that fits the theme.
 */
export const BACKDROP_VARIANTS = [
  'starfield',
  'hills',
  'clouds',
  'caves',
  'mountains',
  'candy',
  'city',
  'ruins',
  'pyramids',
  'circuit',
  'factory',
] as const;

export type BackdropVariantId = (typeof BACKDROP_VARIANTS)[number];

/**
 * VERTICAL-scroll backdrop variants for the shooter archetype (engine
 * `makeScrollBackdrop`). The shared BACKDROP_VARIANTS above are all horizontal,
 * horizon-anchored side-scroll scenes — wrong for a top-down vertical shmup, so
 * a space shooter could only ever pick 'starfield'. These are top-down /
 * fly-through scenes that tile VERTICALLY. Source of truth shared with
 * shooter.schema.json's `backdrop` enum (a unit test enforces the match).
 * Grouped: space · aerial/terrestrial · hazard/exotic.
 */
export const SHOOTER_BACKDROP_VARIANTS = [
  'deepspace',
  'clouds',
  'nebula',
  'asteroids',
  'ocean',
  'metropolis',
  'canyon',
  'swamp',
  'tundra',
] as const;

export type ShooterBackdropId = (typeof SHOOTER_BACKDROP_VARIANTS)[number];

/**
 * Procedural weather / ambient-particle overlays (engine `makeWeather`), drawn
 * over gameplay and under the HUD in the game's palette colors. Source of truth
 * shared with the archetype schemas' optional `weather` field (a unit test
 * enforces the enums match). Default is 'none' — purely additive, so games
 * without the field render exactly as before.
 */
export const WEATHER_KINDS = [
  'none',
  'rain',
  'storm',
  'snow',
  'embers',
  'ash',
  'leaves',
  'petals',
  'fog',
  'bubbles',
  'fireflies',
  'dust',
] as const;

export type WeatherKind = (typeof WEATHER_KINDS)[number];

/**
 * Per-game lighting mood: a translucent color wash over the scene (drawn under
 * the weather + HUD so they stay legible), for day/night/sunset variety.
 * 'none' = untinted. The enum in all three archetype schema JSONs must
 * byte-match this list (enforced by schemas.test.ts).
 */
export const LIGHTING_MODES = ['none', 'dawn', 'dusk', 'night', 'gloom'] as const;

export type LightingMode = (typeof LIGHTING_MODES)[number];

/**
 * Palette slot conventions. Library art and prompt templates agree on these
 * semantics so any generated 16-color palette recolors everything coherently.
 */
export const PALETTE_SLOTS = [
  'transparent', // 0 — always treated as transparent when drawing sprites
  'outline', // 1 — darkest; sprite outlines
  'bg-dark', // 2
  'bg-mid', // 3
  'bg-light', // 4
  'hero-primary', // 5
  'hero-secondary', // 6
  'hero-accent', // 7
  'enemy-primary', // 8
  'enemy-secondary', // 9
  'enemy-accent', // a
  'hazard', // b
  'accent-warm', // c
  'gold', // d
  'light', // e
  'white', // f
] as const;

// ---------------------------------------------------------------------------
// Built-in idea cards (six, family-friendly, two per archetype)
// ---------------------------------------------------------------------------

export interface IdeaCard {
  id: string;
  title: string;
  archetype: ArchetypeId;
  premise: string;
  tone: string;
}

export const IDEA_CARDS: readonly IdeaCard[] = [
  {
    id: 'gearheart-foundry',
    title: 'Gearheart Foundry',
    archetype: 'platformer',
    premise:
      'A wind-up hero re-lights the furnaces of a sleeping robot city, hopping across conveyor rooftops and gear towers.',
    tone: 'bright and plucky',
  },
  {
    id: 'marshmallow-mountain',
    title: 'Marshmallow Mountain',
    archetype: 'platformer',
    premise:
      'A campfire spirit bounces up a dessert peak of toasted cliffs and cocoa falls before sunrise melts the trail.',
    tone: 'cozy and warm',
  },
  {
    id: 'museum-of-lost-sounds',
    title: 'The Museum of Lost Sounds',
    archetype: 'adventure',
    premise:
      'After closing time, a junior curator must return escaped echoes to their exhibits in a museum where sound has gone missing.',
    tone: 'gentle-spooky',
  },
  {
    id: 'tidepool-kingdom',
    title: 'Tidepool Kingdom',
    archetype: 'adventure',
    premise:
      'A hermit-crab knight quests through coral halls to reclaim stolen shells from a smug seagull baron.',
    tone: 'playful and salty',
  },
  {
    id: 'static-storm',
    title: 'Static Storm',
    archetype: 'shooter',
    premise:
      'Pilot a paper plane through a thundercloud arcade, weaving between neon bolts to unplug the storm king.',
    tone: 'energetic and electric',
  },
  {
    id: 'garden-defense-orbit',
    title: 'Garden Defense Orbit',
    archetype: 'shooter',
    premise:
      'Protect a floating greenhouse from meteor-riding weeds with seed-shot volleys and sunflower shields.',
    tone: 'cheerful and green',
  },
];

// ---------------------------------------------------------------------------
// Deferred archetypes (post-MVP) — canonical control maps recorded so they
// don't get lost. See docs/EXTENDING.md for the extension interface.
// ---------------------------------------------------------------------------

/** Canonical cabinet control map for the supported racing hover cup. */
export const RACING_CONTROL_MAP = {
  B: 'accelerate',
  Y: 'brake',
  A: 'boost / continue',
  L: 'drift',
  R: 'drift',
} as const;

/** Maximum bytes accepted by the public game asset upload endpoint. */
export const PUBLIC_GAME_ASSET_MAX_BYTES = 4 * 1024 * 1024;

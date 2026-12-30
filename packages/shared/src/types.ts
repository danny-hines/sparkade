// Sparkade shared types. These mirror the JSON Schemas in ./schemas exactly —
// the schemas are the contract (embedded verbatim in LLM prompts); these types
// are the compile-time view of the same shapes.

import type { Adventure2Idea, Adventure2Quest } from './adventure2';
import type {
  Adventure2Figure,
  Adventure2Prop,
  ArchetypeId,
  BackdropVariantId,
  Difficulty,
  GeneratedGameAssetRole,
  GameplayArtDensity,
  HShooter2Place,
  HeroFeel,
  JobStage,
  LightingMode,
  LogicalButton,
  PlatformerArtDensity,
  PlatformerMovementProfile,
  PlatformerScale,
  SfxEvent,
  Shooter2Ground,
  ShooterBackdropId,
  StageName,
  WeatherKind,
} from './constants';

// ---------------------------------------------------------------------------
// Sprites
// ---------------------------------------------------------------------------

/** Palette-indexed pixel art: chars 0–f index the game palette, '.' = transparent. */
export interface SpriteData {
  w: number;
  h: number;
  rows: string[];
  /** Optional extra animation frames (same w×h as `rows`); the engine cycles
   *  [rows, ...frames] as an idle/walk animation instead of the auto-bob. */
  frames?: string[][];
  /** Heroes only: where the baked likeness head is composited onto this sprite
   *  (top-left in sprite pixels + which baked size). Lets a custom hero body
   *  still wear the player's face. */
  headSlot?: { x: number; y: number; size: 12 | 16 };
}

/** `lib:<id>` (built-in library) or `custom:<id>` (defined in sprites.custom). */
export type SpriteRef = string;

export interface SpritesBlock {
  custom: Record<string, SpriteData>;
  /** role → sprite ref. `hero` and `boss` are always present. */
  assign: Record<string, SpriteRef>;
}

/** Stable pieces surfaced to the generation screen as they finish, ahead of the
 *  atomic publish: the palette/title land at design time, sprites when the
 *  entities pass returns, music when the composer pass returns. Everything after
 *  `palette` is optional — the client shows whatever is present. */
export interface PartialSpec {
  archetype: string;
  title: string;
  tagline: string;
  palette: string[];
  sprites?: SpritesBlock;
  music?: MusicBlock;
}

// ---------------------------------------------------------------------------
// Story / meta / scoring
// ---------------------------------------------------------------------------

export interface GameMetaBlock {
  title: string;
  tagline: string;
  /** Canonical player visual/wardrobe brief retained with the published game
   * so regenerated presentation assets use the same character design. */
  heroConcept?: string;
}

export interface StoryBlock {
  intro: string[];
  levelIntros: string[];
  bossIntro: string;
  victory: string[];
  defeat: string[];
}

/** A story in plain sentences, settled before its cards are written. */
export interface StoryPlan {
  kind: string;
  hero: string;
  want: string;
  against: string;
  turns: string[];
  ending: string;
  retold: string;
}

export interface ScoringBlock {
  events: {
    enemyKill: number;
    pickup: number;
    bossHit: number;
    levelClear: number;
  };
  timeBonusPerSecond: number;
}

// ---------------------------------------------------------------------------
// Music
// ---------------------------------------------------------------------------

export interface PulseInstrument {
  duty: 0.125 | 0.25 | 0.5;
  vol: number;
  decay: number;
}
export interface BassInstrument {
  vol: number;
  decay: number;
}
export interface DrumInstrument {
  vol: number;
}

export interface InstrumentsBlock {
  pulse1: PulseInstrument;
  pulse2: PulseInstrument;
  bass: BassInstrument;
  drums: DrumInstrument;
}

/**
 * A pattern is exactly 16 steps per channel.
 * Note steps: `"<note><octave>:<duration-in-16ths>"` (e.g. `"C4:2"`, `"Eb3:4"`) or `"-"` rest.
 * Drum steps: `"K" | "S" | "H" | "-"`.
 */
export interface MusicPattern {
  pulse1?: string[];
  pulse2?: string[];
  bass?: string[];
  drums?: string[];
}

export interface MusicBlock {
  bpm: number;
  key: string;
  instruments: InstrumentsBlock;
  patterns: Record<string, MusicPattern>;
  /** Ordered pattern references. `theme` and `boss` always exist. */
  songs: Record<string, string[]>;
  jingles: {
    victory: MusicPattern;
    gameover: MusicPattern;
    levelIntro: MusicPattern;
  };
}

// ---------------------------------------------------------------------------
// SFX (jsfxr-style synthesis parameters)
// ---------------------------------------------------------------------------

export interface SfxParams {
  wave: 'square' | 'saw' | 'sine' | 'noise' | 'triangle';
  /** Start frequency, Hz. */
  freq: number;
  /** Semitones per second of pitch slide. */
  freqSlide?: number;
  attack?: number;
  sustain?: number;
  decay: number;
  duty?: 0.125 | 0.25 | 0.5;
  vol?: number;
  vibratoDepth?: number;
  vibratoSpeed?: number;
  arpSemitones?: number;
  arpTime?: number;
  lowpass?: number;
}

export type SfxBlock = Partial<Record<SfxEvent, SfxParams>>;

// ---------------------------------------------------------------------------
// Platformer spec
// ---------------------------------------------------------------------------

export type PlatformerTileType =
  | 'empty'
  | 'solid'
  | 'ice'
  | 'conveyorLeft'
  | 'conveyorRight'
  | 'platform'
  | 'hazard'
  | 'checkpoint'
  | 'exit'
  | 'decoration';

export type PlatformerEntityType =
  | 'walker'
  | 'flyer'
  | 'shooter'
  | 'chaser'
  | 'spring'
  | 'movingPlatform'
  | 'coin'
  | 'heart'
  | 'powerup';

export const PLATFORMER_ABILITY_KINDS = ['doubleJump', 'projectile', 'shield'] as const;

export type PlatformerAbilityKind = (typeof PLATFORMER_ABILITY_KINDS)[number];

/** Story-specific presentation layered over one bounded platformer behavior. */
export interface PlatformerAbility {
  kind: PlatformerAbilityKind;
  name: string;
  visualConcept: string;
}

export interface PlatformerEntityProps {
  dir?: -1 | 1;
  speed?: number;
  range?: number;
  amplitude?: number;
  periodMs?: number;
  fireIntervalMs?: number;
  aim?: 'aimed' | 'arc';
  dx?: number;
  dy?: number;
  kind?: PlatformerAbilityKind;
}

export interface PlatformerEntity {
  type: PlatformerEntityType;
  x: number;
  y: number;
  props?: PlatformerEntityProps;
}

export interface Coord {
  x: number;
  y: number;
}

export interface PlatformerLevel {
  /** Compiler provenance, validated against the final geometry after repair. */
  encounters?: import('./platformer-encounters').PlatformerEncounterPlan;
  name: string;
  musicSong: string;
  tiles: string[];
  legend: Record<string, PlatformerTileType>;
  entities: PlatformerEntity[];
  playerSpawn: Coord;
  exit: Coord;
}

export type PlatformerBossAttack = 'stomp' | 'charge' | 'spread' | 'summon';

export interface PlatformerBoss {
  name: string;
  hp: number;
  phases: { attacks: PlatformerBossAttack[]; tempo: number }[];
  /** Optional custom boss-fight arena (same tile format as levels). Omit → the
   *  engine's default walled arena. Must have solid side walls and a solid floor
   *  across the bottom two rows so the player and boss have a floor to fight on. */
  arena?: { tiles: string[]; legend: Record<string, PlatformerTileType> };
}

// ---------------------------------------------------------------------------
// Shooter spec
// ---------------------------------------------------------------------------

export type ShooterEnemyType = 'popcorn' | 'weaver' | 'tank' | 'turret' | 'kamikaze';
export type ShooterFormation = 'line' | 'vee' | 'column' | 'arc';
export type ShooterPath = 'dive' | 'sweep' | 'sine' | 'hold';
export type ShooterPickupType = 'spread' | 'rapid' | 'shield' | 'bomb';

export interface ShooterWave {
  /** Vertical shooter only: authored formation center, clamped as a group. */
  centerX?: number;
  t: number;
  enemyType: ShooterEnemyType;
  count: number;
  formation: ShooterFormation;
  path: ShooterPath;
  hp: number;
  fireRate: number;
}

export interface ShooterLevel {
  name: string;
  musicSong: string;
  scroll: number;
  durationS: number;
  waves: ShooterWave[];
  pickups: { t: number; type: ShooterPickupType; x?: number }[];
}

export type ShooterBossPattern = 'fan' | 'spiral' | 'walls' | 'aimed';

export interface ShooterBoss {
  name: string;
  hp: number;
  pods: number;
  podHp: number;
  phases: { pattern: ShooterBossPattern; bulletSpeed: number; fireIntervalMs: number }[];
}

// ---------------------------------------------------------------------------
// Horizontal shooter spec (R-Type-like: flies left→right through a tile stage)
// ---------------------------------------------------------------------------

/** Tile kinds for the auto-scrolling stage (same idea as the platformer): the
 *  ship AND enemies collide with `solid`; `hazard` damages on contact. */
export type HShooterTileType = 'empty' | 'solid' | 'hazard' | 'decoration';

export interface HShooterLevel {
  name: string;
  musicSong: string;
  scroll: number;
  durationS: number;
  /** ASCII tile grid (rows). Top/bottom rows are the ceiling/floor; solids in
   *  the middle are obstacles to weave through. Must be wide enough to scroll
   *  for the whole level (cols*16 ≥ scroll*durationS + a screen). */
  tiles: string[];
  legend: Record<string, HShooterTileType>;
  waves: ShooterWave[];
  pickups: { t: number; type: ShooterPickupType }[];
}

// ---------------------------------------------------------------------------
// Fighter spec (1v1 arcade-ladder fighting game)
// ---------------------------------------------------------------------------

/** A generated fighter's body silhouette. The move set and frame data remain
 * hand-authored and identical for every character. */
export type FighterBuild = 'nimble' | 'balanced' | 'heavy';

/** Broad costume family used to direct generated character art. */
export type FighterOutfit = 'gi' | 'boxer' | 'wrestler' | 'street' | 'robe' | 'armor';

/** One immutable visual-language contract selected during the design pass and
 * reused by presentation art, every roster identity, combat poses, and arenas. */
/** Honest per-racer optional-motion outcome for a generated racing pack. */
export interface RacingMotionRacerStatus {
  /** Roster slot id in pack order (`player`, `rival1` … `rival4`). */
  racer: string;
  /** `animated` publishes the approved six-frame atlas; `neutral` publishes
   * the explicit approved rear cell. */
  status: 'animated' | 'neutral';
  /** Present exactly when status is `neutral`: why this racer has no cycle. */
  reason?: string;
}

export interface FighterArtDirection {
  aesthetic: 'cartoon' | 'stylized' | 'semi-realistic';
  /** Concrete head-to-body scale and anatomy rules shared by the whole cast. */
  proportions: string;
  /** Concrete pixel clustering, outline, lighting, and shading treatment. */
  rendering: string;
}

export interface FighterCharacter {
  combatProfile?: import('./fighter-styles').FighterCombatProfile;
  projectile?: import('./fighter-styles').FighterProjectile;
  name: string;
  /** Concrete head-to-toe art direction used to establish generated identity. */
  visualConcept: string;
  build: FighterBuild;
  /** Broad costume family used by the image-generation prompt. */
  outfit: FighterOutfit;
  /** Palette slot (5-a) used to guide the generated costume colors. */
  colorSlot: number;
  hp: number;
  /** Light, clamped stat leans (0.85-1.15); balance is guaranteed by clamping. */
  speedScale?: number;
  powerScale?: number;
}

export interface FighterLevel {
  /** Bout / arena name (e.g. "The Salt Pier"). */
  name: string;
  musicSong: string;
  opponent: FighterCharacter;
}

/** Boss aggression tier, entered at descending HP fractions (rage as it's hurt). */
export interface FighterPhase {
  aggression: number;
}

export interface FighterBoss {
  combatProfile?: import('./fighter-styles').FighterCombatProfile;
  projectile?: import('./fighter-styles').FighterProjectile;
  name: string;
  /** Concrete head-to-toe art direction used to establish generated identity. */
  visualConcept: string;
  build: FighterBuild;
  /** Broad costume family used by the image-generation prompt. */
  outfit: FighterOutfit;
  colorSlot: number;
  hp: number;
  speedScale?: number;
  powerScale?: number;
  phases: FighterPhase[];
}

export interface FighterSpec extends GameSpecBase {
  archetype: 'fighter';
  fighterStyle?: import('./fighter-styles').FighterCombatProfile;
  /** Roster-wide visual language authored once during the story/design pass. */
  artDirection: FighterArtDirection;
  /** Backdrop behind the arena (horizontal scene); omitted → seed pick. */
  backdrop?: BackdropVariantId;
  /** The generated player's authored identity and gameplay attributes. */
  player: FighterCharacter;
  /** Ladder rungs (AI opponents), fought in order; boss is the final rung. */
  levels: FighterLevel[];
  boss: FighterBoss;
}

// ---------------------------------------------------------------------------
// Adventure spec
// ---------------------------------------------------------------------------

export type AdventureTileType =
  'floor' | 'wall' | 'hazard' | 'block' | 'pit' | 'switch' | 'decoration';

export type AdventureEntityType =
  'walker' | 'flyer' | 'shooter' | 'chaser' | 'bruiser' | 'npc' | 'key' | 'heart' | 'item';

export type AdventureMeleeProfile = 'close' | 'sweep' | 'reach';
export type AdventureSecondaryBehavior = 'shot' | 'returning' | 'blast';
export type AdventureSecondaryItem = AdventureSecondaryBehavior;
export type AdventureDoor = 'none' | 'open' | 'locked' | 'boss';

export interface AdventureCombatKit {
  primary: {
    /** Engine-owned reach/cadence profile; fiction remains in name/visualConcept. */
    profile: AdventureMeleeProfile;
    name: string;
    visualConcept: string;
    /** True for punches, kicks, or another weaponless close attack. */
    unarmed: boolean;
  };
  secondary: {
    /** Engine-owned projectile behavior; fiction remains in name/visualConcept. */
    behavior: AdventureSecondaryBehavior;
    name: string;
    visualConcept: string;
  };
}

export interface PlayerCraftIdentity {
  /** Likeness-independent vehicle silhouette, materials, propulsion, canopy, and markings. */
  visualConcept: string;
}

export interface AdventureEntity {
  type: AdventureEntityType;
  x: number;
  y: number;
  props?: {
    /** Rescue-raid captive, interacted with once using A. Uses the generated NPC art. */
    rescue?: boolean;
    dialog?: string;
    speed?: number;
    item?: AdventureSecondaryItem;
  };
}

export interface AdventureRoom {
  puzzle?: import('./adventure-styles').AdventurePuzzle;
  id: string;
  gridPos: Coord;
  tiles: string[];
  legend: Record<string, AdventureTileType>;
  entities: AdventureEntity[];
  doors: { n: AdventureDoor; s: AdventureDoor; e: AdventureDoor; w: AdventureDoor };
}

export interface AdventureDungeon {
  /** Rescue quota; additional marked NPCs are optional score opportunities. */
  rescueTarget?: number;
  rooms: AdventureRoom[];
  items: { secondary: AdventureSecondaryItem };
  bossRoom: string;
  startRoom: string;
}

export type AdventureBossPattern = 'charge' | 'teleport' | 'spiral' | 'summon';

export interface AdventureBoss {
  name: string;
  hp: number;
  phases: { pattern: AdventureBossPattern; tempo: number }[];
}

// ---------------------------------------------------------------------------
// The full game spec (game.json)
// ---------------------------------------------------------------------------

export interface GameSpecBase {
  specVersion: 1;
  archetype: ArchetypeId;
  /** Server-assigned; drives procedural backdrops + SFX pitch variation. */
  seed: number;
  meta: GameMetaBlock;
  /** Exactly 16 hex colors; index 0 is treated as transparent. */
  palette: string[];
  story: StoryBlock;
  sprites: SpritesBlock;
  /** Procedural parallax backdrop scene; omitted → mood-based pick from the seed.
   *  Platformer/adventure use BackdropVariantId (horizontal); shooter narrows
   *  this to ShooterBackdropId (vertical) — see the per-spec override below. */
  backdrop?: BackdropVariantId | ShooterBackdropId;
  /** Ambient weather/particle overlay; omitted → 'none' (clear). */
  weather?: WeatherKind;
  /** Lighting mood wash over the scene; omitted → 'none' (untinted). */
  lighting?: LightingMode;
  /** VFX intensity multiplier for screen-shake (0–1.5); omitted → 1 (default). */
  juice?: number;
  /** Enemy-aggression tier from the design stage; omitted → 'standard'. */
  difficulty?: Difficulty;
  /** Legacy platformer-only movement overlay; named movementProfile is preferred. */
  feel?: HeroFeel;
  music: MusicBlock;
  sfx?: SfxBlock;
  scoring: ScoringBlock;
}

export interface PlatformerSpec extends GameSpecBase {
  /** Independent visual/audio family. Omission retains the original shell. */
  presentationFamily?: import('./presentation').PresentationFamily;
  archetype: 'platformer';
  /** Bounded encounter composition and readable combat timing. Legacy games omit it. */
  encounterVersion?: 1;
  /** Released gameplay package. Omitted saves preserve the original acrobat controls. */
  playStyle?: import('./play-styles').PlatformerPlayStyle;
  mechanics?: import('./play-styles').PlatformerMechanics;
  /** New games require the complete mechanic-specific action set; legacy saves omit this. */
  actionPoseVersion?: 1;
  /** Charging is a weapon choice: conventional weapons use none. */
  chargeShot?: import('./platformer-weapons').PlatformerChargeShot;
  /** Collision/layout version for the 16x32 likeness hero; omitted means legacy 10x14 physics. */
  playerHeightTiles?: 2;
  /** Camera framing for platformer gameplay; omitted preserves the original wide view. */
  platformerScale?: PlatformerScale;
  /** Source-art resolution; omitted saved games retain the original chunky sprites. */
  platformerArtDensity?: PlatformerArtDensity;
  /** Bounded engine-owned movement style; omitted saved games remain balanced. */
  movementProfile?: PlatformerMovementProfile;
  /** Story-specific identities for one or two bounded engine-owned abilities. */
  abilityLoadout?: PlatformerAbility[];
  /** Horizontal side-scroll scene; omitted → seed-varied pick. */
  backdrop?: BackdropVariantId;
  levels: PlatformerLevel[];
  boss: PlatformerBoss;
}

export interface ShooterSpec extends GameSpecBase {
  shooterStyle?: import('./shooter-styles').ShooterPlayStyle;
  archetype: 'shooter';
  /** Published with the required generated boss and five-role enemy cast. */
  shooterGameplayArtVersion?: 1;
  /** Required likeness-independent top-down player vehicle identity. */
  playerCraft: PlayerCraftIdentity;
  /** Vertical-scroll scene (top-down / fly-through); omitted → seed-varied pick. */
  backdrop?: ShooterBackdropId;
  levels: ShooterLevel[];
  boss: ShooterBoss;
}

export interface AdventureSpec extends GameSpecBase {
  adventureStyle?: import('./adventure-styles').AdventurePlayStyle;
  archetype: 'adventure';
  /** Story-specific presentation layered over bounded engine combat behaviors. */
  combatKit: AdventureCombatKit;
  /** Semantic environment-family hint for generated room surfaces. */
  backdrop?: BackdropVariantId;
  levels: AdventureDungeon[];
  boss: AdventureBoss;
}

export interface HShooterSpec extends GameSpecBase {
  archetype: 'hshooter';
  /** Source-authored terrain detail; omitted saved games retain legacy tiles. */
  hshooterArtDensity?: GameplayArtDensity;
  /** Published with required generated enemy art; omitted pre-migration games use library foes. */
  hshooterEnemyArtVersion?: 1;
  /** Required likeness-independent side-view player vehicle identity. */
  playerCraft: PlayerCraftIdentity;
  /** Far backdrop behind the terrain (horizontal scene); omitted → seed pick. */
  backdrop?: BackdropVariantId;
  levels: HShooterLevel[];
  boss: ShooterBoss;
}

// ---------------------------------------------------------------------------
// Racing spec (hover cup: exactly 3 proven circuits, 4 AI rivals, a named
// final-rival finale with no combat — geometry always comes from templates)
// ---------------------------------------------------------------------------

/** Proven closed-circuit template id (matches the archetype's RACE_CIRCUITS). */
export type RacingTemplateId = 'ember' | 'coral' | 'ratchet';
/**
 * Bounded jump-ramp layout id for a racing circuit. Optional everywhere
 * authoring touches it — omission (or 'none') means legacy flat racing with
 * byte-for-byte legacy behavior (no ramp zones, no airborne state). 'ramps'
 * compiles 1-2 deterministic centered ramp zones (see jumps.ts); the renderer
 * draws them from themed ramp/wave markers, no image assets.
 */
export type RacingJumps = 'none' | 'ramps';
/**
 * Bounded fork-split layout id for a racing circuit. Optional everywhere
 * authoring touches it — omission (or 'none') means the legacy single road
 * with byte-for-byte legacy behavior (no split zone, no island, no fork
 * commitment). 'split' compiles at most one deterministic two-corridor fork
 * on a safe quiet interval (see forks.ts); both lanes share the same
 * centerline s, so lap gates, positions, and records never split per route.
 */
export type RacingForks = 'none' | 'split';
/**
 * Bounded elevation profile id for a racing circuit. Optional everywhere
 * authoring touches it — omission (or 'flat') means legacy flat geometry
 * with byte-for-byte legacy behavior. Rolling/ridge profiles are periodic
 * analytic height over lap progress with bounded grade (see elevation.ts).
 */
export type RacingElevation = 'flat' | 'rolling' | 'ridge';
/** Roadside dressing variant per circuit. */
export type RacingScenery = 'posts' | 'pines' | 'crystals';

/** Optional per-circuit theme override; omitted fields keep template art. */
export interface RacingThemeOverride {
  scenery?: RacingScenery;
  skyTop?: string;
  skyBottom?: string;
  sun?: string;
  ridgeFar?: string;
  ridgeNear?: string;
  ground?: string;
  accent?: string;
}

/** One AI rival: display name plus bounded top-speed scale (≤ player pace). */
export interface RacingRival {
  name: string;
  topScale: number;
}

/** Authored player-craft silhouette (procedural originals only). */
export type RacingCraftShape = 'dart' | 'twinpod' | 'wedge';

export interface RacingCircuitSpec {
  name: string;
  template: RacingTemplateId;
  laps: 3;
  /** Key of music.songs, played while this race runs. */
  musicSong: string;
  /** Exactly the 4 AI rivals, in grid order. */
  rivals: RacingRival[];
  theme?: RacingThemeOverride;
  /** Race clock limit (s); omitted → template default. */
  timeoutS?: number;
  /** Lap length in units (2800-3600); omitted → template length. */
  length?: number;
  /** Mirror the template (reverses turn direction); omitted → false. */
  mirror?: boolean;
  /** Optional elevation profile (periodic bounded height over the lap);
   *  omitted → flat (legacy geometry and arithmetic exactly). */
  elevation?: RacingElevation;
  /** Optional jump-ramp layout (1-2 deterministic centered ramp zones);
   *  omitted → 'none' (no ramps, legacy behavior exactly). */
  jumps?: RacingJumps;
  /** Optional fork split (at most one deterministic two-corridor zone);
   *  omitted → 'none' (single road, legacy behavior exactly). */
  forks?: RacingForks;
  /** Player-craft silhouette; omitted → twinpod. */
  craftShape?: RacingCraftShape;
  /** Free-text environment visual concept for this circuit (world dressing,
   *  panorama/scenery generation input for a later milestone). Omitted →
   *  template dressing. Never geometry. */
  envConcept?: string;
  /** Authored track-material colors; omitted fields keep the template theme.
   *  Consumed by the pack renderer (road/ground/curb/edge/pad). */
  materials?: RacingTrackMaterials;
}

/** Final-rival metadata only: no HP, phases, or attacks — an honest race. */
export interface RacingBoss {
  /** Must match the finale-circuit rival at rivalIndex (same driver all cup). */
  name: string;
  /** Separate display title for the finale (e.g. VEX becomes VEX PRIME). */
  title: string;
  /** Which finale-circuit rival (1-4, never the player) carries name+pace. */
  rivalIndex: number;
  topScale: number;
  titleQuote?: string;
}

// ---------------------------------------------------------------------------
// Racing identity (M1 authored contract for generated racing games)
// ---------------------------------------------------------------------------

/** The one primary boost supply for a cup: pads, banked pickups, or none. */
export type RacingBoostMode = 'pads' | 'pickups' | 'none';

/**
 * Runtime movement discipline: hover craft vs jet-ski. Optional everywhere
 * authoring touches it — omission means 'hover' with byte-for-byte legacy
 * behavior. Movement presentation (art/audio) stays separate; this only
 * selects the physics profile the simulation steps.
 */
export type RacingDiscipline = 'hover' | 'jetski';

/** Bounded engine-voice family for the later audio milestone. Stored only. */
export type RacingEngineFamily = 'electric' | 'combustion' | 'arcane';

/** Stored engine-voice profile. Not consumed by the runtime until M3. */
export interface RacingEngineProfile {
  family: RacingEngineFamily;
  /** Timbre brightness 0..1; omitted → 0.5. Stored only. */
  tone?: number;
  /** Pitch offset in semitones (-12..+12); omitted → 0. Stored only. */
  pitch?: number;
}

/** Cup-wide boost supply: exactly one primary source, with its in-world
 *  display name and concrete appearance concept. */
export interface RacingBoostSupply {
  mode: RacingBoostMode;
  /** In-world display name (e.g. "Surge Pads", "Ember Cells"). */
  displayName: string;
  /** Concrete appearance concept for the source in the world. */
  appearanceConcept: string;
}

/** One rival's vehicle concept, in stable cast order (slot i matches every
 *  circuit's rivals[i]). Names must match the cup cast. */
export interface RacingRivalCraft {
  name: string;
  /** Concrete rear-view vehicle art direction for this rival. */
  vehicleConcept: string;
}

/** Authored track-material styling (hex colors). The pack renderer consumes
 *  these; without a pack the template theme renders. */
export interface RacingTrackMaterials {
  road: string;
  ground: string;
  curb: string;
  edge: string;
  pad: string;
}

/**
 * Authored identity contract for a generated racing game. Optional and
 * backwards-compatible: omitted on every legacy spec and fixture, which
 * keep legacy pads, procedural craft, and the shared soundscape. Only new
 * generated racing designs author this; non-racing outputs must not carry it.
 */
export interface RacingIdentity {
  /** The player's pilot display name. */
  pilotName: string;
  /** Shared visual/art direction across world, craft, and later key art. */
  artDirection: string;
  /** Free-text world concept: what this racing world is. */
  worldConcept: string;
  /** Player vehicle concept (likeness-independent rear-view craft brief). */
  playerCraftConcept: string;
  /** Exactly the 4 rival vehicle concepts, in stable cast order. */
  rivalCrafts: RacingRivalCraft[];
  /** Sound identity. Stored now; the audio milestone consumes it. */
  sound: { engine: RacingEngineProfile };
  /** The cup's one primary boost supply. */
  boost: RacingBoostSupply;
  /** Movement discipline for the whole cup. Omitted → 'hover' (legacy). */
  discipline?: RacingDiscipline;
  /**
   * Composable traversal contract (P1). Omitted → legacy hover/jetski
   * behavior exactly. When present, (handling, surface) resolve physics
   * through the shared bounded tables; label/rider/propulsion are
   * presentation only and never drive code.
   */
  traversal?: import('./racing-traversal').RacingTraversal;
}

export interface RacingSpec extends GameSpecBase {
  archetype: 'racing';
  /** The cup: exactly the 3 circuits in race order. */
  levels: RacingCircuitSpec[];
  boss: RacingBoss;
  /** Authored identity contract; omitted → legacy pads/procedural look. */
  identity?: RacingIdentity;
}

export type GameSpec =
  PlatformerSpec | ShooterSpec | AdventureSpec | HShooterSpec | FighterSpec | RacingSpec;

/** Today's platformer, with its hero drawn from one character sheet. Same
 * fields as a platformer. It is deliberately not part of `GameSpec`: nothing
 * offers one, only a local server with the platformer2 generation setting on
 * generates one (as a platformer, stored as platformer2), and code that reads a stored game's spec handles a
 * stored platformer2 game explicitly (docs/platformer2-hero-manifest.md). */
export interface Platformer2Spec extends Omit<PlatformerSpec, 'archetype'> {
  archetype: 'platformer2';
}

/** A foe of a shooter2 stage: the shooter's five, and two the later levels
 * bring (packages/archetypes/src/shooter/stages.ts). */
export type StageFoe = ShooterEnemyType | 'minelayer' | 'lancer';
export type StageWave = Omit<ShooterWave, 'enemyType'> & { enemyType: StageFoe };

/** How one shooter2 level plays, in place of the level's own waves. */
export interface ShooterStage {
  durationS: number;
  waves: readonly StageWave[];
  pickups: readonly { t: number; type: ShooterPickupType; x?: number }[];
  /** How fast enemies and their shots fly, 1 being the first level. */
  pace: number;
  /** Shots a gun platform fires at once. */
  volley: number;
  /** Lightning, from `fromS` on: a strike every so many seconds, the longer
   * gaps early in the level and the shorter ones at its end. */
  strikes?: { fromS: number; everyS: readonly [long: number, short: number] };
  /** Low cloud blown past between the ground and the fight, 0 to 1. */
  cloud?: number;
  weather?: WeatherKind;
}

/** How large a game draws the ship and the enemies, as a part of the size they
 * are painted at. For the design to choose, within limits (`CRAFT_SIZE`). */
export interface CraftSizes {
  ship: number;
  enemies: number;
}

/** Today's vertical shooter with a painted ship that leans and rolls, painted
 * ground to fly over, a painted cast, and levels that each play their own way.
 * A shooter's fields, plus `flight`. Kept out of `GameSpec` for the same reason
 * as Platformer2Spec: nothing offers one; it is designed as a shooter and
 * stored as shooter2. */
export interface Shooter2Spec extends Omit<ShooterSpec, 'archetype'> {
  archetype: 'shooter2';
  flight: {
    sizes: CraftSizes;
    stages: Record<'level1' | 'level2' | 'level3', ShooterStage>;
    /** Over the boss fight. */
    bossWeather: WeatherKind;
  };
}

/** A stored shooter2 game's art description (the `shooter2Art` file): what is
 * where in its pictures. */
export interface Shooter2ArtManifest {
  version: 1;
  /** Nine frames side by side: level, then rolled further to upside down. */
  roll: { frameWidth: number; frameHeight: number };
  cast: {
    /** By name, in the atlas's pixels. `level2/tank` stands in for `tank`
     * there. */
    frames: Record<string, { x: number; y: number; w: number; h: number }>;
    /** The light of enemy shots and of the player's (hex). */
    glow: { enemy: string; player: string };
  };
  /** `stages` pictures of one size, whole first; the core is its weak point. */
  boss: { w: number; h: number; core: { x: number; y: number }; stages: number };
  /** Size of each painted ground, and how many pieces it is stored in. A
   * level that could not be painted has none. */
  grounds: Partial<Record<Shooter2Ground, PaintedPlace>>;
  /** The places that are still being painted, in a game that is played
   * meanwhile (`shooter2.openEarly`). A finished game has none. */
  coming?: readonly Shooter2Ground[];
}

/** Where a level is flown, as it is stored: its size in pixels, in so many
 * pieces from where the level starts on. */
export interface PaintedPlace {
  width: number;
  height: number;
  pieces: number;
  /** How much of its length, from where the level starts, is painted, in a game
   * that is played while the rest of it is. That much stays as it is; what
   * follows is its mirror image until there is more. */
  painted?: number;
}

/** How one hshooter2 level plays, in place of the level's own waves and tiles:
 * a shooter2 stage flown sideways through a painted cave. A lightning strike
 * here is whatever bursts between the cave's floor and its roof. */
export interface HShooterStage extends ShooterStage {
  /** World units the cave moves past in a second. */
  scroll: number;
}

/** Today's horizontal shooter with a painted ship in profile, painted caves
 * whose rock is what the ship runs into, a painted cast, and levels that each
 * play their own way. A horizontal shooter's fields, plus `flight`. Its levels
 * keep the tiles they were designed with, which only a game whose paintings
 * cannot be loaded is played on. Kept out of `GameSpec` like Shooter2Spec. */
export interface HShooter2Spec extends Omit<HShooterSpec, 'archetype'> {
  archetype: 'hshooter2';
  flight: {
    sizes: CraftSizes;
    stages: Record<'level1' | 'level2' | 'level3', HShooterStage>;
    /** Over the boss fight. */
    bossWeather: WeatherKind;
  };
}

/** Where a painted cave is solid: its columns from left to right, `cell` world
 * units wide each, every one as the heights of rock and open air by turns from
 * the top down (rock first, 0 where there is none), adding up to the height of
 * the screen. */
export interface CaveRock {
  cell: number;
  runs: readonly number[];
}

/** A stored hshooter2 game's art description (the `hshooter2Art` file): what is
 * where in its pictures, which are drawn at two pixels to a world unit. */
export interface HShooter2ArtManifest {
  version: 1;
  /** The ship in profile, nose to the right, at more than the size it flies. */
  ship: { width: number; height: number };
  cast: Shooter2ArtManifest['cast'];
  boss: Shooter2ArtManifest['boss'];
  /** A cave is `width` pixels long; the boss fight's comes round again. Every
   * place has one but those that are still `coming`. */
  walls: Partial<Record<HShooter2Place, PaintedPlace & { rock: CaveRock }>>;
  /** What lies behind them. A place that could not be painted has none. */
  backdrops: Partial<Record<HShooter2Place, PaintedPlace>>;
  /** The places that are still being painted, in a game that is played
   * meanwhile (`hshooter2.openEarly`). A finished game has none. */
  coming?: readonly HShooter2Place[];
}

/** An adventure built around one idea: two worlds the hero crosses between, or a
 * hook that pulls them across the drops. An adventure's fields, plus `quest`,
 * which holds the idea and the rooms that are played: `levels` only keeps the
 * shape of the adventure it was designed as.
 * Kept out of `GameSpec` like Shooter2Spec. */
export interface Adventure2Spec extends Omit<AdventureSpec, 'archetype'> {
  archetype: 'adventure2';
  quest: Adventure2Quest;
}

/** A painted sheet of one figure's frames, drawn with its feet at a spot. */
export interface Adventure2Sheet {
  /** Frames lie in reading order. A hero's sheet has as many for each of the
   * three ways to face (toward, to the right, away), in that order. */
  columns: number;
  rows: number;
  /** A frame, in world units, and where in it the feet are. */
  cell: readonly [w: number, h: number];
  foot: readonly [x: number, y: number];
  /** Where a hand is in each frame, in units from the feet, and how far toward
   * the camera (one behind the body is below 0). Of a hero painted with empty
   * hands it is the right one, and the game draws the weapon there; without this
   * the weapon is in the painting. Of `heroHook` it is the one that throws, where
   * the line begins. */
  hands?: readonly (readonly [x: number, y: number, near: number])[];
}

/** A stored adventure2 game's art description (the `adventure2Art` file). What
 * it leaves out could not be painted, and the game draws it plainly. */
export interface Adventure2ArtManifest {
  version: 1;
  /** The light of each world (hex), for what crosses over; with the hook, its
   * own, twice. */
  glow: readonly [string, string];
  figures: Partial<Record<Adventure2Figure, Adventure2Sheet>>;
  /** Cut from the one picture of them, in its pixels. */
  props: Partial<Record<Adventure2Prop, { x: number; y: number; w: number; h: number }>>;
  /** For each area, whether each of the worlds there are is painted. */
  grounds: readonly (readonly boolean[])[];
  /** The areas (from 0) something is still being painted for: of a game that is
   * played meanwhile (`adventure2.openEarly`). A finished game has none. */
  coming?: readonly number[];
}

/** What the engine can run: every stored game, plus dev-only archetypes. */
export type RuntimeGameSpec =
  | GameSpec
  | Platformer2Spec
  | Shooter2Spec
  | HShooter2Spec
  | import('./fighter2').Fighter2Spec
  | import('./racing2').Racing2Spec
  | Adventure2Spec;

// ---------------------------------------------------------------------------
// Design doc (output of the design pass; design.schema.json)
// ---------------------------------------------------------------------------

export interface DesignDoc {
  adventureStyle?: import('./adventure-styles').AdventurePlayStyle;
  shooterStyle?: import('./shooter-styles').ShooterPlayStyle;
  presentationFamily?: import('./presentation').PresentationFamily;
  chargeShot?: import('./platformer-weapons').PlatformerChargeShot;
  title: string;
  tagline: string;
  archetype: ArchetypeId;
  /** Platformer gameplay package, selected before authoring levels and assets. */
  playStyle?: import('./play-styles').PlatformerPlayStyle;
  mechanics?: import('./play-styles').PlatformerMechanics;
  palette: string[];
  /** Canonical player visual brief. With a photo, this directs the story-specific
   * wardrobe below the neck while the photo remains truth for head identity. */
  heroConcept: string;
  /** Adventure-only primary and secondary equipment identity. */
  combatKit?: AdventureCombatKit;
  /** Shooter vehicle identity, authored independently from player likeness. */
  vehicleConcept?: string;
  /** Fighter-only player kit, required for new generation. */
  fighterStyle?: import('./fighter-styles').FighterCombatProfile;
  /** Fighter-only roster-wide visual language. Required by the design schema. */
  fighterArtDirection?: FighterArtDirection;
  /** Racing-only authored identity contract. Required for new racing
   *  generation; absent on legacy designs and every other archetype. */
  racingIdentity?: RacingIdentity;
  /** What the story is made from, for the passes after this one; no game stores
   * it. Absent on older designs. */
  storyPlan?: StoryPlan;
  story: StoryBlock;
  /** `look` (platformer): what the level's ground and platforms are made of,
   * for the painter of its terrain. Absent on older designs. */
  levelPlan: { name: string; summary: string; look?: string }[];
  cast: { role: string; concept: string }[];
  musicBrief: { key: string; bpm: number; themeMood: string; bossMood: string };
  scoring: ScoringBlock;
  difficulty: 'chill' | 'standard' | 'spicy';
  /** Platformer-only camera framing; heroic is the default for newly generated games. */
  platformerScale?: PlatformerScale;
  /** Platformer-only source-art detail, independent from camera framing. */
  platformerArtDensity?: PlatformerArtDensity;
  /** Platformer-only bounded movement style; omitted checkpoints default to balanced. */
  movementProfile?: PlatformerMovementProfile;
  /** Platformer ability identities; empty for every other archetype. */
  abilityLoadout: PlatformerAbility[];
  /** Legacy platformer-only movement overlay; new designs should use movementProfile. */
  feel?: HeroFeel;
}

// ---------------------------------------------------------------------------
// Validation / lint
// ---------------------------------------------------------------------------

export interface LintError {
  code: string;
  path: string;
  message: string;
}

export interface ContentFloors {
  levels: number;
  enemyTypes: number;
  bossPhases: number;
  /** Human-readable extras enforced by lint (e.g. "≥ 12 pickups"). */
  extras: string[];
}

export interface ControlLabel {
  button: LogicalButton;
  label: string;
}

// ---------------------------------------------------------------------------
// Server-owned metadata (meta.json — never model-authored)
// ---------------------------------------------------------------------------

export type GameStatus = 'queued' | 'generating' | 'ready' | 'failed' | 'needs-migration';

/** Provider pricing. A model is billed either by tokens or processed audio time. */
export type PriceRow =
  | {
      /** USD per million tokens. */
      inputPerM: number;
      /** USD per million tokens. */
      outputPerM: number;
      /** Defaults to inputPerM when absent (conservative). */
      cachedInputPerM?: number;
      audioPerHour?: never;
    }
  | {
      /** USD per hour of audio processed. */
      audioPerHour: number;
      inputPerM?: never;
      outputPerM?: never;
      cachedInputPerM?: never;
    };

export interface CostBreakdownEntry {
  stage: string;
  model: string;
  inputTokens: number;
  outputTokens: number;
  /** Portion of inputTokens billed at the cached rate. */
  cachedTokens: number;
  /** Provider-billed processed audio time, when this is a speech request. */
  audioSeconds?: number;
  costUsd: number | null;
  failed: boolean;
  repair: boolean;
  at: string;
}

export interface GameMetaFile {
  id: string;
  status: GameStatus;
  createdAt: string;
  archetype: ArchetypeId;
  seed: number;
  engineVersion: string;
  archetypeVersion: string;
  specVersion: number;
  title: string;
  tagline: string;
  /** The confirmed prompt text the player approved (or preset/surprise text). */
  sourcePrompt: string;
  sourceKind: 'voice' | 'preset' | 'surprise' | 'typed';
  /** Explicit engine selected by the player; absent on legacy automatic jobs. */
  requestedArchetype?: ArchetypeId;
  /** Structured guided-creation inputs retained for provenance and retries. */
  creationBrief?: CreationBrief;
  presetId?: string;
  hadPhoto: boolean;
  model: string;
  provider: string;
  costUsd: number | null;
  costBreakdown: CostBreakdownEntry[];
  priceSnapshot: Record<string, PriceRow>;
  /** Fixed image price captured by this run (separate from token pricing). */
  imagePriceSnapshot?: { model: string; perImageUsd: number | null };
  /** Confirms that the required generated Fighter roster was published. */
  fighterArt?: {
    mode: 'generated';
    attempted: true;
  };
  /** Confirms that the required ten-file generated racing pack was published. */
  racingArt?: {
    mode: 'generated';
    attempted: true;
    /**
     * Per-racer optional-motion outcome, present only when an authored
     * non-static motion ran. `animated` racers publish approved six-frame
     * atlases; `neutral` racers publish their explicit approved rear with
     * the honest reason (quality rejection, provider refusal/failure, or a
     * retained terminal outcome from an earlier attempt).
     */
    motion?: RacingMotionRacerStatus[];
    /** Racers publishing only their 64px neutral with continuous runtime
     * steering lean: a rival banking correction declined by the provider, or
     * Muse's least-bad pick of a rear over still-rejected banks. */
    banking?: { racer: string; status: 'neutral'; reason: string }[];
    /**
     * Racers whose bounded repairs ended still rejected. Muse picked the
     * least-bad reviewed candidate (index into that racer's reviewed list)
     * instead of failing the game; the gates themselves are unchanged.
     */
    leastBad?: {
      racer: string;
      candidate: number;
      candidates: number;
      rearOnly: boolean;
      rationale: string;
      /** The provider declined the player's banking edit; its approved rear ships. */
      refused?: true;
    }[];
  };
  /** QA/readiness signal for the one-call ladder/boss Fighter arena sheet. */
  fighterArenaArt?: {
    mode: 'generated' | 'procedural';
    attempted: boolean;
    /** Present when the stable procedural backdrop remains active. */
    reason?: string;
  };
  /** QA/readiness signal for the generated high-density platformer player. */
  platformerPlayerArt?: {
    mode: 'generated';
    attempted: true;
    /**
     * Required action poses whose four candidates were all rejected. Each ships
     * Muse's best-scoring rejected frame, or its related base frame when no
     * candidate could be processed, instead of failing the game.
     */
    leastBadActions?: { pose: string; source: 'rejected' | 'reference' }[];
  };
  /** QA/readiness signal for the image-generated platformer finale boss. */
  platformerBossArt?: {
    mode: 'generated' | 'procedural';
    attempted: boolean;
    /** Present when every generated candidate was unavailable or unusable. */
    reason?: string;
  };
  /** QA/readiness signal for the four image-generated platformer enemy roles. */
  platformerEnemyArt?: {
    mode: 'generated' | 'partial' | 'procedural';
    attempted: boolean;
    /** Roles whose generated art passed local processing and was published. */
    generatedRoles?: Array<'walker' | 'flyer' | 'shooter' | 'chaser'>;
    /** Present when at least one role retained its stable library fallback. */
    reason?: string;
  };
  /** QA/readiness signal for small, independently generated gameplay props. */
  platformerPropArt?: {
    mode: 'generated' | 'partial' | 'procedural';
    attempted: boolean;
    /** Prop roles whose generated art passed local processing and was published. */
    generatedRoles?: Array<
      | 'collectible'
      | 'health'
      | 'powerup'
      | 'powerupDoubleJump'
      | 'powerupProjectile'
      | 'powerupShield'
      | 'heroProjectile'
      | 'enemyProjectile'
    >;
    /** Present when at least one role retained its stable library fallback. */
    reason?: string;
  };
  /** QA/readiness signal for the four image-generated platformer stage plates. */
  platformerBackdropArt?: {
    mode: 'generated' | 'partial' | 'procedural';
    attempted: boolean;
    /** Stage plates whose generated art was published. */
    generatedRoles?: Array<'level1' | 'level2' | 'level3' | 'boss'>;
    /** Present when at least one stage retained its procedural backdrop. */
    reason?: string;
  };
  /** QA/readiness signal for the four image-generated H-scroll stage plates. */
  hshooterBackdropArt?: {
    mode: 'generated' | 'partial' | 'procedural';
    attempted: boolean;
    /** Stage plates whose generated art was published. */
    generatedRoles?: Array<'level1' | 'level2' | 'level3' | 'boss'>;
    /** Present when at least one stage retained its procedural backdrop. */
    reason?: string;
  };
  /** QA/readiness signal for the four generated vertical flyover plates. */
  shooterBackdropArt?: {
    mode: 'generated' | 'partial' | 'procedural';
    attempted: boolean;
    generatedRoles?: Array<'level1' | 'level2' | 'level3' | 'boss'>;
    reason?: string;
  };
  /** QA/readiness signal for the story-art-derived H-scroll finale boss. */
  hshooterBossArt?: {
    mode: 'generated';
    attempted: true;
  };
  /** QA/readiness signal for the required five-role generated H-scroll enemy cast. */
  hshooterEnemyArt?: {
    mode: 'generated';
    attempted: true;
    roles: Array<'popcorn' | 'weaver' | 'tank' | 'turret' | 'kamikaze'>;
  };
  /** QA/readiness signal for the required top-down vertical-shooter finale boss. */
  shooterBossArt?: {
    mode: 'generated';
    attempted: true;
  };
  /** QA/readiness signal for the required five-role generated vertical cast. */
  shooterEnemyArt?: {
    mode: 'generated';
    attempted: true;
    roles: Array<'popcorn' | 'weaver' | 'tank' | 'turret' | 'kamikaze'>;
  };
  /** QA/readiness signal for the one-call Adventure room-surface atlas. */
  adventureRoomPlateArt?: {
    mode: 'generated' | 'procedural';
    attempted: boolean;
    /** Present when the stable compact-floor fallback remains active. */
    reason?: string;
  };
  /** QA/readiness signal for the atomic twelve-pose Adventure player set. */
  adventurePlayerArt?: {
    mode: 'generated';
    attempted: true;
  };
  /** QA/readiness signal for the story-art-derived Adventure finale boss. */
  adventureBossArt?: {
    mode: 'generated' | 'procedural';
    attempted: boolean;
    /** Present when the library boss remains active. */
    reason?: string;
  };
  /** QA/readiness signal for the required five-role generated Adventure enemy cast. */
  adventureEnemyArt?: {
    mode: 'generated';
    attempted: true;
    roles: Array<'walker' | 'flyer' | 'shooter' | 'chaser' | 'bruiser'>;
  };
  /** QA/readiness signal for required themed Adventure gameplay objects. */
  adventureObjectArt?: {
    mode: 'generated';
    attempted: true;
    roles: Array<
      'key' | 'item' | 'npc' | 'secondaryEffect' | 'block' | 'switchRaised' | 'switchPressed'
    >;
  };
  /** QA/readiness signal for the likeness-independent H-scroll player craft. */
  hshooterPlayerCraftArt?: {
    mode: 'generated';
    attempted: true;
  };
  /** Required likeness-independent vertical-shooter player craft. */
  shooterPlayerCraftArt?: {
    mode: 'generated';
    attempted: true;
  };
  /** Present only on a generated platformer2 game: how its hero was made
   * (packages/server/src/pipeline/platformer2-hero.ts). */
  platformer2Hero?: Platformer2HeroRecord;
  /** Present only on a V2 game that was opened early (`platformer2.openEarly`,
   * `shooter2.openEarly` and so on): how long after the job started it became
   * playable, how long until all its art was finished (absent while the
   * background work is still running, or when it was cut short), and the
   * level 1 pieces that had not arrived when it opened. */
  earlyOpen?: {
    playableAfterMs: number;
    finishedAfterMs?: number;
    notReadyAtOpen: string[];
    /** Why the background work stopped before finishing, when it did. */
    stopped?: string;
  };
  golden?: boolean;
  failure?: { code: string; message: string; stage: string };
}

/** Provenance of a generated platformer2 game's hero (meta.json). */
export interface Platformer2HeroRecord {
  /** Character pipeline that drew the head (`head-edit`, ...). */
  pipeline: string;
  body: {
    /** Library body id, or null for the built-in plain mannequin. */
    id: string | null;
    name: string | null;
    reason: string;
    method: string;
    fit: 'good' | 'poor';
    /** Every library body considered, best first. */
    candidates: { bodyId: string; score: number; missing: string[] }[];
    /** The library folder read, or null when none is configured. */
    library: string | null;
    /** Why the model's answer was not used, when one was asked for. */
    modelError?: string;
    /** Whether the body-choice text call was made, and why (it is skipped
     * when the keyword scorer's own choice is a good, untied fit). */
    ask?: { asked: boolean; reason: string };
  };
  /** The outfit sentence added to the key art, portrait and story prompts. */
  artDescription: string | null;
  /** What the head was drawn from; null when no head step ran. */
  headReference: 'photo' | 'picture' | null;
  /** With a key-art reference: how the head and shoulders were cut from it. */
  headReferenceCrop?: Platformer2HeadReferenceCrop;
  /** A hero redrawn whole from a model sheet (`sheet-repaint`): how many
   * views were found on the sheet (3: front, side and back were cut out; any
   * other number: the whole sheet was the reference). */
  characterSheet?: { views: number };
  /** Each board of the head step: tries made and the kept one. */
  boards: { label: string; tries: number; chosen: number }[];
  /** Frames the head step's checks still flagged on the kept tries. */
  flaggedFrames: { animation: string; sourceFrame: number; faults: string[] }[];
  /** Why the head step was not ok (empty when it was, or did not run). */
  reasons: string[];
  /** What the stored hero is: the generated head, the chosen body with a
   * plain head, or the built-in plain mannequin. */
  outcome: 'generated' | 'plain-head' | 'builtin-plain';
  fallback: { used: boolean; reason: string | null };
  /** Animations the play style and abilities use, and what plays for each
   * one the hero lacks. */
  animations: {
    available: string[];
    needed: string[];
    fallbacks: Record<string, string>;
  };
  /** When the hero's own work began (the body choice started). */
  startedAt: string;
  /** When the body was chosen. */
  bodyChosenAt?: string;
  /** When the head step was given its reference (photo, or the key art). */
  headStartedAt?: string;
  finishedAt: string;
  /** Usage rows of the hero's own calls (body choice, head edits, face
   * segmentations), every attempt of the job. */
  paidCalls: number;
  costUsd: number | null;
  /** Whether the game goes to the website: never from a local server, whose
   * platformer2 games stay on their cabinet; true for a game cloud generation
   * made, which its host publishes. */
  website: { published: boolean; reason: string };
  /** The head step's retries (absent on games stored by older builds). */
  retries?: Platformer2HeroRetries;
  /** Frames of a generated hero carrying another frame's head (empty with a
   * fallback; absent on games stored by older builds). */
  borrowedHeads?: Platformer2HeroBorrowedHead[];
}

/** Retries of the platformer2 head step: asked for by its checks, made, not
 * made because the call budget could not cover them, and not made because of
 * the time limit. */
export interface Platformer2HeroRetries {
  wanted: number;
  made: number;
  skippedForBudget: number;
  skippedForTime: number;
}

/** A frame of the platformer2 hero carrying another frame's head (the model
 * drew none usable for it); see the server's character-pipelines engine.ts
 * `chooseHeadDonors`. */
export interface Platformer2HeroBorrowedHead {
  animation: string;
  frame: number;
  fromAnimation: string;
  fromFrame: number;
  why: string;
}

/** How the platformer2 head step's key-art reference was cut, so a wrong
 * crop can be seen afterwards. `outfit`: the head found on top of the hero's
 * suit; `outfit+face`: a face found there too, used for its centre; `face`:
 * no suit found, a face patch with a wider crop; `whole`: nothing found, the
 * whole picture. Boxes in picture pixels. */
export interface Platformer2HeadReferenceCrop {
  method: 'outfit' | 'outfit+face' | 'face' | 'whole';
  picture: { width: number; height: number } | null;
  crop: { left: number; top: number; width: number; height: number } | null;
  head: { x: number; y: number; size: number } | null;
  figure: { left: number; top: number; width: number; height: number } | null;
}

// ---------------------------------------------------------------------------
// Jobs & SSE
// ---------------------------------------------------------------------------

export type JobStatus = 'queued' | 'running' | 'waiting-network' | 'done' | 'failed' | 'canceled';

/** Versioned, user-approved inputs from the guided creation flow. Keeping this
 * separate from promptText lets retries preserve exact choices while legacy
 * voice, preset, and Surprise jobs continue to work without a brief. */
export interface CreationBrief {
  version: 1;
  /** Exact character name supplied by the player. Omitted when Muse should invent one. */
  heroName?: string;
  /** Explicit engine choice; omitted when Muse should classify the request. */
  archetype?: ArchetypeId;
  /** Story, enemies, setting, and aesthetic direction; omitted when Muse should invent them. */
  details?: string;
}

export interface JobRecord {
  id: string;
  gameId: string;
  status: JobStatus;
  stage: JobStage;
  detail: string;
  promptText: string;
  sourceKind: 'voice' | 'preset' | 'surprise' | 'typed';
  /** Explicit engine selected by the player; survives retries. `platformer2`
   * (and `shooter2`, `hshooter2` and `adventure2`, each its own switch) only on a local server with the platformer2 generation switch on (see
   * packages/server/src/pipeline/platformer2-settings.ts). */
  requestedArchetype?: import('./constants').RuntimeArchetypeId;
  /** Structured guided-creation inputs. Absent on legacy jobs. */
  creationBrief?: CreationBrief;
  presetId?: string;
  seed: number;
  idempotencyKey: string;
  hasPhoto: boolean;
  createdAt: string;
  startedAt?: string;
  finishedAt?: string;
  costSoFarUsd: number | null;
  error?: { code: string; message: string; stage: string };
  attempt: number;
}

export type GenerationFeedKind = 'progress' | 'decision' | 'asset' | 'complete' | 'failure';

/** One durable, ordered card in the generation screen. Payloads are deliberately
 * small display facts; generated bytes remain behind manifest-verified URLs. */
export interface GenerationFeedEvent {
  id: number;
  jobId: string;
  gameId: string;
  attempt: number;
  kind: GenerationFeedKind;
  stage?: JobStage;
  message: string;
  payload?: Record<string, unknown>;
  at: string;
}

export type JobEvent =
  | {
      type: 'progress';
      jobId: string;
      stage: JobStage;
      detail: string;
      elapsedMs: number;
      costSoFarUsd: number | null;
      /** Completed work units / total, only when backed by real work units. */
      unitsDone?: number;
      unitsTotal?: number;
      waitingForNetwork?: boolean;
      slow?: boolean;
    }
  | {
      type: 'done';
      jobId: string;
      gameId: string;
      elapsedMs: number;
      costUsd: number | null;
      /** The game can be played, and its later levels are still being made
       * (a platformer2 game opened early). Absent when all of it is made. */
      finishing?: boolean;
    }
  | {
      type: 'failed';
      jobId: string;
      gameId: string;
      code: string;
      message: string;
      stage: JobStage;
      elapsedMs: number;
      costSoFarUsd: number | null;
    }
  | { type: 'feed'; jobId: string; event: GenerationFeedEvent };

// ---------------------------------------------------------------------------
// API DTOs
// ---------------------------------------------------------------------------

/**
 * Everything the shell needs to render a library-card cover live: the game's
 * palette plus its most distinctive art — hero (with likeness head overlay
 * when the game has one), a showcase enemy (custom art preferred), and the
 * boss looming behind.
 */
export interface CoverData {
  palette: string[];
  hero: SpriteData | null;
  /** Original hero ref (`lib:...`) so the client can find the head slot. */
  heroRef?: string;
  enemy?: SpriteData | null;
  boss?: SpriteData | null;
  /** True when baked likeness head sprites exist for this game. */
  hasLikeness?: boolean;
  /** True when Muse Image authored a dedicated library-card cover. */
  hasKeyArt?: boolean;
}

/** Provenance and integrity data for one generated binary asset. */
export interface GeneratedGameAsset {
  role: GeneratedGameAssetRole;
  filename: string;
  /** A PNG but for a V2 game's own files (`generatedGameAssetMimeType`): the
   * platformer2 hero manifest and the shooter2, hshooter2 and adventure2 art
   * descriptions are JSON, the recorded music WAV, and those types' pictures WebP. For the platformer2
   * manifest `width` and `height` are the scale-1 sheet size it describes, for
   * the shooter2 one a roll frame's size; for a music track `width` is its
   * length in milliseconds and `height` its sample rate in Hz. */
  mimeType: 'image/png' | 'image/webp' | 'application/json' | 'audio/wav';
  width: number;
  height: number;
  model: string;
  promptVersion: string;
  /** Hash of the complete prompt + reference identity, used for retry reuse. */
  promptSha256: string;
  sha256: string;
}

/** Stored beside generated images as assets/manifest.json. */
export interface GameAssetManifest {
  version: 1;
  assets: GeneratedGameAsset[];
}

/** Stable public address reserved by the cloud for a cabinet game. */
export interface PublicGameLink {
  id: string;
  url: string;
}

export type PublicGamePublicationStatus = 'publishing' | 'published' | 'failed';

/** Cabinet-side truth about whether the complete playable game reached the cloud. */
export interface PublicGamePublication {
  status: PublicGamePublicationStatus;
  link: PublicGameLink;
}

export type KioskFeedVisibility = 'listed' | 'unlisted';

export interface KioskDisplayCopy {
  title: string;
  tagline: string;
}

export type KioskRegistrationState =
  'disabled' | 'unregistered' | 'pairing' | 'registered' | 'expired' | 'revoked' | 'error';

/** Safe registration state exposed to the cabinet UI. The device credential is never included. */
export interface KioskRegistrationStatus {
  state: KioskRegistrationState;
  origin: string | null;
  name?: string;
  pairingCode?: string;
  expiresAt?: string;
  defaultFeedVisibility?: KioskFeedVisibility;
  displayCopy?: KioskDisplayCopy;
  message?: string;
  legacy?: boolean;
}

export interface GameListItem {
  id: string;
  title: string;
  tagline: string;
  archetype: ArchetypeId;
  status: GameStatus;
  createdAt: string;
  topScore: { initials: string; score: number } | null;
  costUsd: number | null;
  golden: boolean;
  jobId: string | null;
  /** For rendering the card cover live (no stored images). */
  cover: CoverData | null;
  /** Omitted until this cabinet has reserved a public copy. */
  publication?: PublicGamePublication;
  failure?: { code: string; message: string };
  /** What the player asked for, in their own words (`playerIdea`). Absent when
   * they left it to the model, for a built-in game and from an older server. */
  idea?: string;
}

export interface ScoreRow {
  initials: string;
  score: number;
  at: string;
}

export interface SystemInfo {
  version: string;
  /** Commit embedded in the running server build, not the current checkout. */
  buildCommit?: string | null;
  /** Random per-server-process id; changes on every restart so the kiosk can
   *  hard-reload after an update (the version string alone is static). */
  instanceId: string;
  ip: string;
  diskFreeBytes: number;
  diskTotalBytes: number;
  isPi: boolean;
  forcedPi: boolean;
  model: string;
  /** Image model used for key, story, and player art. */
  imageModel: string;
  provider: string;
  lifetimeSpendUsd: number;
  dataDir: string;
  gameCount: number;
}

export type SoftwareUpdateStatus =
  | { state: 'idle' }
  | { state: 'running' }
  | { state: 'succeeded' }
  | { state: 'failed'; message: string };

export interface WifiNetwork {
  ssid: string;
  signal: number;
  /** NetworkManager's human-readable security flags, or null for an open network. */
  security: string | null;
  secured: boolean;
  requiresPassword: boolean;
  /** False for enterprise/EAP networks that need credentials beyond one PSK. */
  supported: boolean;
  current: boolean;
}

export interface WifiStatus {
  connected: boolean;
  ssid: string | null;
  ip: string | null;
  mock: boolean;
  /** Portal only: 0-4 bars for the current network. */
  signal?: number;
}

export interface CostEstimate {
  usd: number | null;
  label: string;
}

// ---------------------------------------------------------------------------
// Config (config.json in the data dir)
// ---------------------------------------------------------------------------

export type ProviderKind = 'meta' | 'openai-compatible' | 'anthropic' | 'mock';

export interface ProviderCapabilities {
  structuredOutput: boolean;
  audioIn: boolean;
  imageIn: boolean;
}

export interface ProviderConfig {
  kind: ProviderKind;
  baseUrl?: string;
  apiKeyEnv?: string;
  capabilities?: ProviderCapabilities;
  /** Reasoning models only (meta): internal thinking budget. Default "low". */
  reasoningEffort?: 'minimal' | 'low' | 'medium' | 'high';
}

export interface StageConfig {
  provider: string;
  model: string;
  /** Reasoning models: thinking budget for this stage (default: the provider's setting). */
  reasoningEffort?: 'minimal' | 'low' | 'medium' | 'high';
}

export interface ImageGenerationConfig {
  baseUrl: string;
  model: string;
  apiKeyEnv: string;
  /** Fixed public price for each successfully returned Muse image. */
  pricePerImageUsd: number;
  /** Provider request size/aspect-ratio hint before local normalization. */
  size?: string;
  timeoutMs?: number;
}

export interface SparkadeConfig {
  providers: Record<string, ProviderConfig>;
  stages: Record<StageName, StageConfig>;
  pricing: Record<string, PriceRow>;
  imageGeneration: ImageGenerationConfig;
  likeness: {
    describeInStory: boolean;
  };
  presets: { id: string; title: string; archetype: ArchetypeId; premise: string; tone: string }[];
  audio: { musicVol: number; sfxVol: number; uiVol: number };
  input: {
    gamepad: Record<string, LogicalButton>;
    keyboard: Record<string, LogicalButton>;
  };
  /** Preferred capture devices (empty → browser default). Chosen in Settings →
   * Camera & Mic; label kept for display + fallback if the deviceId changes. */
  devices: {
    cameraId?: string;
    cameraLabel?: string;
    micId?: string;
    micLabel?: string;
  };
  /** Server-only platformer2 generation settings; absent means all defaults.
   * Read ONLY through packages/server/src/pipeline/platformer2-settings.ts,
   * which also applies the environment overrides and validates values. */
  platformer2?: {
    /** Accept `requestedArchetype=platformer2` (local generation only). Default false. */
    generation?: boolean;
    /** With `generation` on, make a local request for `platformer` as a
     * platformer2 game. Default false. */
    replacePlatformer?: boolean;
    /** Mark a platformer2 game ready once its hero and level 1 art exist and
     * finish the rest in the background. Default false. */
    openEarly?: boolean;
    /** `generated` (the default) asks a music model for a recorded level
     * theme and boss theme; `composed` plays the spec's note data only. */
    music?: 'composed' | 'generated';
    /** A model id that writes a platformer2 game's levels, entities and
     * composed music in place of those stages' own models. Default none. */
    textModel?: string | null;
    /** The image model that draws a platformer2 hero, as `<provider>:<model
     * id>`. Default `google:gemini-nano-banana-3`; `server` keeps the hero
     * on the server's own image model (`imageGeneration`). */
    heroImageModel?: string | null;
    /** Character pipeline id for the hero's head. Default `sheet-repaint`. */
    headPipeline?: string;
    /** How a hero redrawn whole is rendered: `pixel` (the default, 16-bit
     * pixel art) or `painted` (a hand-painted illustration). */
    heroStyle?: 'pixel' | 'painted';
    /** Player body library folder. Default none (built-in mannequin). */
    bodyLibrary?: string | null;
    /** Raise each section of a horizontal level to its own height instead of
     * one flat floor. Default false. */
    shapedGround?: boolean;
    /** `painted` draws each horizontal level's ground and platforms from one
     * picture made by `terrainImageModel`; `tiles` (the default) from tile art. */
    terrain?: 'tiles' | 'painted';
    /** The image model that paints a level's terrain, as `<provider>:<model
     * id>`. Default `google:gemini-nano-banana-3`. */
    terrainImageModel?: string | null;
    /** The size of the picture a level's terrain is painted in. Default `2K`. */
    terrainImageSize?: '2K' | '4K';
    /** `painted` makes the background plates hazy painted panoramas at the
     * painted ground's density; `pixel` (the default) today's pixel-art plates. */
    backdrops?: 'pixel' | 'painted';
    /** `painted` makes the enemies, pickups, projectiles and boss hand-painted
     * art, stored smooth at twice the size; `pixel` (the default) today's
     * pixel art. */
    spriteStyle?: 'pixel' | 'painted';
    /** The image model that makes the cover, story cards, backdrops, enemies,
     * boss and items, as `meta:<model id>`, or `server` for `imageGeneration`'s.
     * Default `meta:muse-image-2.0` when sprites and backdrops are both
     * painted, else `server`. */
    artImageModel?: string | null;
  };
  /** Server-only shooter2 generation settings; absent means all defaults.
   * Read ONLY through packages/server/src/pipeline/shooter2-settings.ts. */
  shooter2?: {
    /** Accept `requestedArchetype=shooter2` (local generation only). Default false. */
    generation?: boolean;
    /** With `generation` on, make a local request for `shooter` as a shooter2
     * game. Default false. */
    replaceShooter?: boolean;
    /** The image model that paints it, as `<provider>:<model id>`; it must take
     * reference pictures. Default `meta:muse-image-2.0`. */
    imageModel?: string | null;
    /** `generated` (the default) asks a music model for a recorded track a
     * level and one for the boss; `composed` plays the spec's note data only. */
    music?: 'composed' | 'generated';
    /** Mark the game ready once level 1 can be flown, and make the rest while
     * it is played. Default false. */
    openEarly?: boolean;
  };
  /** Server-only hshooter2 generation settings; absent means all defaults.
   * Read ONLY through packages/server/src/pipeline/hshooter2-settings.ts. */
  hshooter2?: {
    /** Accept `requestedArchetype=hshooter2` (local generation only). Default false. */
    generation?: boolean;
    /** With `generation` on, make a local request for `hshooter` as an
     * hshooter2 game. Default false. */
    replaceHshooter?: boolean;
    /** The image model that paints it, as `<provider>:<model id>`; it must take
     * reference pictures. Default `meta:muse-image-2.0`. */
    imageModel?: string | null;
    /** `generated` (the default) asks a music model for a recorded track a
     * level and one for the boss; `composed` plays the spec's note data only. */
    music?: 'composed' | 'generated';
    /** Mark the game ready once level 1 can be flown, and make the rest while
     * it is played. Default false. */
    openEarly?: boolean;
  };
  /** Server-only fighter2 generation settings; absent means all defaults.
   * Read ONLY through packages/server/src/pipeline/fighter2-settings.ts. */
  fighter2?: {
    /** Accept `requestedArchetype=fighter2` (local generation only). Default false. */
    generation?: boolean;
    /** With `generation` on, make a local request for `fighter` as a
     * fighter2 game. Default false. */
    replaceFighter?: boolean;
    /** The image model that paints it, as `<provider>:<model id>`; it must take
     * reference pictures. Default `meta:muse-image-2.0`. */
    imageModel?: string | null;
    /** `generated` (the default) asks a music model for a recorded track a
     * level and one for the boss; `composed` plays the spec's note data only. */
    music?: 'composed' | 'generated';
  };
  /** Server-only racing2 generation settings; absent means all defaults.
   * Read ONLY through packages/server/src/pipeline/racing2-settings.ts. */
  racing2?: {
    /** Accept `requestedArchetype=racing2` (local generation only). Default false. */
    generation?: boolean;
    /** With `generation` on, make a local request for `racing` as a racing2
     * game. Default false. */
    replaceRacing?: boolean;
    /** The image model that paints it, as `<provider>:<model id>`; it must take
     * reference pictures. Default `meta:muse-image-2.0`. */
    imageModel?: string | null;
    /** `generated` (the default) asks a music model for a recorded track a race
     * and one for the last lap; `composed` plays the spec's note data only. */
    music?: 'composed' | 'generated';
    /** Mark the game ready once race 1 can be raced, and make the rest while it
     * is played. Default false. */
    openEarly?: boolean;
    /** Whether whoever plays its games can fly planes. Absent means yes; a
     * cloud host writes false for the job of a kiosk that does not say so
     * (`RACING2_PLANES`). */
    planes?: boolean;
    /** The same for a game with a city, a sheet of things and a liquid of its
     * own (`RACING2_TAILORED`). */
    tailored?: boolean;
    /** The same for a game raced on the backs of animals (`RACING2_CREATURES`). */
    creatures?: boolean;
  };
  /** Server-only adventure2 generation settings; absent means all defaults.
   * Read ONLY through packages/server/src/pipeline/adventure2-settings.ts. */
  adventure2?: {
    /** Accept `requestedArchetype=adventure2` (local generation only). Default false. */
    generation?: boolean;
    /** With `generation` on, make a local request for `adventure` as an
     * adventure2 game. Default false. */
    replaceAdventure?: boolean;
    /** The image model that paints it, as `<provider>:<model id>`; it must take
     * reference pictures. Default `meta:muse-image-2.0`. */
    imageModel?: string | null;
    /** `generated` (the default) asks a music model for a recorded track an
     * area and one for the guardian; `composed` plays the spec's note data only. */
    music?: 'composed' | 'generated';
    /** What its games are built around: `worlds`, `hook`, or `auto` (the
     * default): what the player's words ask for, else either one. */
    idea?: Adventure2Idea | 'auto';
    /** Mark the game ready once level 1 can be played, and make the rest while
     * it is. Default false. */
    openEarly?: boolean;
  };
}

// ---------------------------------------------------------------------------
// Provider interface (implemented by every adapter in packages/server/src/providers)
// ---------------------------------------------------------------------------

export interface ProviderUsage {
  input: number;
  output: number;
  /** Portion of `input` served from the provider's prompt cache (billed cheaper). */
  cachedInput?: number;
  /** Provider-billed processed audio time, rounded according to its pricing policy. */
  audioSeconds?: number;
}

export interface CompleteRequest {
  system: string;
  user: string;
  maxTokens: number;
  temperature?: number;
  /** Passed through the provider's native structured-output mechanism when capabilities.structuredOutput. */
  jsonSchema?: object;
  image?: Buffer;
  /** Reasoning models: per-call thinking budget (overrides the provider default). */
  effort?: 'minimal' | 'low' | 'medium' | 'high';
  /** Per-call timeout override (ms). Default: GENERATION.perCallTimeoutMs. */
  timeoutMs?: number;
}

export interface CompleteResponse {
  text: string;
  usage: ProviderUsage;
  /** The model that actually served the request when a provider used a fallback. */
  model?: string;
}

export interface TranscriptionResult {
  text: string;
  usage: ProviderUsage;
  /** The model that actually served the request when a provider used a fallback. */
  model?: string;
}

export interface Provider {
  readonly name: string;
  readonly kind: ProviderKind;
  readonly capabilities: ProviderCapabilities;
  complete(
    req: CompleteRequest,
    opts?: { model?: string; signal?: AbortSignal },
  ): Promise<CompleteResponse>;
  transcribe?(
    audio: Buffer,
    mime: string,
    opts?: { model?: string; signal?: AbortSignal },
  ): Promise<TranscriptionResult>;
}

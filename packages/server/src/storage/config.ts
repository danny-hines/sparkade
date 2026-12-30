// config.json management. Created with commented defaults on first run
// (JSON with a sibling .md explainer since JSON can't hold comments), then
// read/merged with defaults so upgrades add new keys safely.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  DEFAULT_DESIGN_MODEL,
  DEFAULT_KEYBOARD_MAP,
  DEFAULT_MODEL,
  DEFAULT_PRICING,
  DEFAULT_STT_MODEL,
  IDEA_CARDS,
  RETIRED_DEFAULT_TEXT_MODELS,
  STAGE_NAMES,
  type SparkadeConfig,
  type StageName,
} from '@sparkade/shared';
import { atomicWriteFile, ensureDir } from '../util';

export function defaultConfig(): SparkadeConfig {
  const stages = {} as Record<
    StageName,
    { provider: string; model: string; reasoningEffort?: 'minimal' | 'low' | 'medium' | 'high' }
  >;
  for (const s of STAGE_NAMES) stages[s] = { provider: 'meta', model: DEFAULT_MODEL };
  stages.design.model = DEFAULT_DESIGN_MODEL;
  stages.stt = { provider: 'meta', model: DEFAULT_STT_MODEL };
  // Levels are the slowest call; validators guard their quality, so spend the
  // model's time writing tiles instead of deliberating about them.
  stages.levels.reasoningEffort = 'minimal';
  return {
    providers: {
      meta: {
        kind: 'meta',
        baseUrl: 'https://api.meta.ai/v1',
        apiKeyEnv: 'META_API_KEY',
        capabilities: { structuredOutput: true, audioIn: true, imageIn: true },
        reasoningEffort: 'low',
      },
      compat: {
        kind: 'openai-compatible',
        baseUrl: '',
        apiKeyEnv: 'COMPAT_API_KEY',
        capabilities: { structuredOutput: false, audioIn: false, imageIn: false },
      },
      anthropic: {
        kind: 'anthropic',
        apiKeyEnv: 'ANTHROPIC_API_KEY',
        capabilities: { structuredOutput: false, audioIn: false, imageIn: true },
      },
      mock: { kind: 'mock' },
    },
    stages,
    pricing: { ...DEFAULT_PRICING },
    imageGeneration: {
      baseUrl: 'https://api.meta.ai/v1',
      model: 'muse-image-1.0',
      apiKeyEnv: 'META_API_KEY',
      pricePerImageUsd: 0.01,
      size: '1536x1024',
      timeoutMs: 120_000,
    },
    likeness: {
      describeInStory: false,
    },
    presets: IDEA_CARDS.map((c) => ({ ...c })),
    audio: { musicVol: 0.7, sfxVol: 0.8, uiVol: 0.4 },
    input: { gamepad: {}, keyboard: { ...DEFAULT_KEYBOARD_MAP } },
    devices: {},
  };
}

const CONFIG_EXPLAINER = `# config.json
Edit with \`sparkade config edit\` (or any editor; restart the service after).

- providers: adapter definitions. "kind": meta | openai-compatible | anthropic | mock.
  API keys are NEVER stored here — set the env var named by apiKeyEnv in /etc/sparkade/env (Pi) or .env (dev).
  capabilities tell the pipeline what to send: structuredOutput (native JSON-Schema mode), audioIn (native transcription), imageIn.
  reasoningEffort (meta only): Muse Spark is a reasoning model; "low" is fast and cheap,
  "medium"/"high" think longer per call (better designs, more output-priced tokens).
- stages: which provider+model runs each pipeline stage (design/levels/entities/music/repair/review/stt).
  design (the game design document: title, story, cast, art direction) defaults to muse-wonder-1.0.
  levels/entities/music/repair and review (art-candidate and content judgements) default to
  muse-ember-1.1; stt defaults to muse-voice-transcribe-1.0. A saved row still naming a Spark
  Contributor model, which Meta no longer serves, is moved to that default.
- pricing: token models use USD per million tokens; speech models use USD per processed audio hour.
  Jobs snapshot these rows; editing prices never rewrites history.
  A model missing from this table shows "cost unavailable" (never $0.00).
- imageGeneration: Muse Image configuration used by every generated game but the V2 types below,
  whose pictures all come from their own painter (muse-image-2.0 unless set). The default is
  muse-image-1.0 through Meta's Model API at $0.01 per returned image. It authors library key art,
  intro/boss/victory/defeat scenes, and—when a photo is supplied—the neutral and defeat-expression
  portraits plus player sprites.
  There is intentionally no kiosk toggle or pixel-photo fallback: photo games require the generated
  portrait/player head to pass validation. Fighter art is a required five-character quality gate;
  an incomplete roster fails the job and remains retryable.
- likeness.describeInStory: when true, the design stage may see the player's photo to reference
  appearance in the story (observable features only). Ships OFF. The default hero-generation flow
  still sends an accepted photo to Meta's APIs, as disclosed where the photo is taken.
- presets: the six idea cards shown in the New Game wizard.
- audio: shell + engine volumes (also editable in Settings).
- input: saved control mappings (managed by the remap wizard; keys are KeyboardEvent codes or b<n>/a<n>+/-).
- platformer2 (optional, absent by default): experimental library-hero platformer. generation
  (default false; env SPARKADE_PLATFORMER2_GENERATION wins) lets local generation accept it;
  replacePlatformer (default false; env SPARKADE_PLATFORMER2_REPLACE_PLATFORMER) makes a local
  Platformer request a platformer2 game while generation is on;
  openEarly (default false; env SPARKADE_PLATFORMER2_OPEN_EARLY) marks a platformer2 game ready once
  its hero and level 1 art exist and finishes the rest in the background;
  music (default "generated"; also "composed"; env SPARKADE_PLATFORMER2_MUSIC): "generated" adds a
  recorded level theme and boss theme from a music model on fal.ai (needs FAL_KEY; without the key
  the game plays its composed music);
  textModel (default none; env SPARKADE_PLATFORMER2_TEXT_MODEL): a model id, such as
  muse-ember-1.1, that writes a platformer2 game's levels, entities and composed music in place of
  those stages' models (same provider);
  headPipeline (default "sheet-repaint"; also "head-edit"; env SPARKADE_PLATFORMER2_HEAD_PIPELINE);
  heroImageModel (default google:gemini-nano-banana-3; env SPARKADE_PLATFORMER2_HERO_IMAGE_MODEL):
  the image model that draws the hero, as <provider>:<model id>: google:<id> (needs GEMINI_API_KEY),
  openrouter:<id> (needs OPENROUTER_API_KEY), meta:<id> (such as meta:muse-image-2.0, a cent a
  picture, needs META_API_KEY; it is also sent the hero's whole model sheet and the photo with every
  pose picture), or "server" for the server's own image model, which also draws the hero when the
  key is missing; the player's photo is sent to that provider;
  heroStyle ("pixel" or "painted"; unset, the hero image model's profile decides; env SPARKADE_PLATFORMER2_HERO_STYLE): "painted" draws
  a sheet-repaint hero as a hand-painted illustration instead of 16-bit pixel art; bodyLibrary
  (default none = built-in mannequin; env SPARKADE_BODY_LIBRARY);
  shapedGround (default false; env SPARKADE_PLATFORMER2_SHAPED_GROUND) raises each section of a
  horizontal level to its own height instead of one flat floor;
  terrain (default "tiles"; also "painted"; env SPARKADE_PLATFORMER2_TERRAIN): "painted" has
  terrainImageModel (default google:gemini-nano-banana-3; env SPARKADE_PLATFORMER2_TERRAIN_IMAGE_MODEL)
  paint each horizontal level's ground and platforms as one picture, at terrainImageSize (default
  "2K", about 7 cents a level; also "4K", about 13; env SPARKADE_PLATFORMER2_TERRAIN_IMAGE_SIZE);
  only the level's block shapes, title, tagline and level name are sent; a level whose painting
  fails its checks keeps its tiles;
  backdrops (default "pixel"; also "painted"; env SPARKADE_PLATFORMER2_BACKDROPS): "painted" makes
  the four background plates hazy painted panoramas of far scenery (same image model and price),
  stretched to the painted ground's density and scrolled over the whole level;
  spriteStyle (default "pixel"; also "painted"; env SPARKADE_PLATFORMER2_SPRITE_STYLE): "painted"
  makes the enemies, pickups, projectiles and boss hand-painted art (same image model and price),
  stored smooth and in full colour at twice the pixel-art size and drawn smoothed by the game.
  It also adds one image call that paints the exit gate, checkpoint and spring on one sheet, and
  the game draws its particles and attack effects soft instead of on the pixel grid;
  artImageModel (env SPARKADE_PLATFORMER2_ART_IMAGE_MODEL): the image model that makes the cover,
  story cards, backdrops, enemies, boss and items, as meta:<id>, or "server" for imageGeneration's.
  Unset, it is meta:muse-image-2.0 (same key, a cent a picture) when backdrops and spriteStyle are
  both "painted", and imageGeneration's otherwise.
  See README "platformer2 generation".
- shooter2 (optional, absent by default): experimental painted vertical shooter. generation
  (default false; env SPARKADE_SHOOTER2_GENERATION) lets local generation accept it, and needs the
  painter's key; replaceShooter (default false; env SPARKADE_SHOOTER2_REPLACE_SHOOTER) makes a
  Shooter request a shooter2 game while generation is on;
  imageModel (default meta:muse-image-2.0; env SPARKADE_SHOOTER2_IMAGE_MODEL): the painter, as
  <provider>:<model id>, about thirty pictures a game;
  music (default "generated"; also "composed"; env SPARKADE_SHOOTER2_MUSIC): "generated" adds a
  recorded track for each level and the boss (needs FAL_KEY);
  openEarly (default false; env SPARKADE_SHOOTER2_OPEN_EARLY) marks the game ready once level 1 can
  be flown and makes the rest while it is played.
  See README "shooter2 generation".
- hshooter2 (optional, absent by default): experimental painted horizontal shooter, with the same
  settings: generation (env SPARKADE_HSHOOTER2_GENERATION), replaceHshooter (makes an H-Shooter
  request one; env SPARKADE_HSHOOTER2_REPLACE_HSHOOTER), imageModel (about fifty pictures a game;
  env SPARKADE_HSHOOTER2_IMAGE_MODEL), music (env SPARKADE_HSHOOTER2_MUSIC) and openEarly (env
  SPARKADE_HSHOOTER2_OPEN_EARLY).
  See README "hshooter2 generation".
- fighter2 (optional, absent by default): experimental painted fighter, with the same settings:
  generation (env SPARKADE_FIGHTER2_GENERATION), replaceFighter (makes a Fighter request one;
  env SPARKADE_FIGHTER2_REPLACE_FIGHTER), imageModel (some fifty pictures a game; env
  SPARKADE_FIGHTER2_IMAGE_MODEL) and music (env SPARKADE_FIGHTER2_MUSIC).
  See README "fighter2 generation".
- racing2 (optional, absent by default): experimental painted 3D racer, with the same settings:
  generation (env SPARKADE_RACING2_GENERATION), replaceRacing (makes a Racing request one; env
  SPARKADE_RACING2_REPLACE_RACING), imageModel (about twenty pictures a game; env
  SPARKADE_RACING2_IMAGE_MODEL) and music (env SPARKADE_RACING2_MUSIC); openEarly (default false;
  env SPARKADE_RACING2_OPEN_EARLY) marks the game ready once race 1 can be raced and makes the rest
  while it is played.
  See README "racing2 generation".
- adventure2 (optional, absent by default): experimental painted adventure built around one idea,
  with the same settings: generation (env SPARKADE_ADVENTURE2_GENERATION), replaceAdventure (makes an
  Adventure request one; env SPARKADE_ADVENTURE2_REPLACE_ADVENTURE), imageModel (about 39 pictures
  a game; env SPARKADE_ADVENTURE2_IMAGE_MODEL), music (env SPARKADE_ADVENTURE2_MUSIC) and
  idea (default "auto"; also "worlds", "hook"; env SPARKADE_ADVENTURE2_IDEA): two worlds the hero
  crosses between, or a hook that pulls them across drops; "auto" goes by the player's words.
  openEarly (default false; env SPARKADE_ADVENTURE2_OPEN_EARLY) marks the game ready once area 1 can
  be played and makes the rest while it is played.
  See README "adventure2 generation".
`;

const HISTORICAL_DEFAULT_TEXT_MODELS = new Set(['muse-spark-1.1', ...RETIRED_DEFAULT_TEXT_MODELS]);

/** Upgrade only known historical Meta defaults. Models on another provider
 * and unrecognized Meta model ids are intentional customizations. */
function migrateDefaultStages(onDisk: Partial<SparkadeConfig>): boolean {
  let changed = false;
  // Review calls used the design stage before it had its own row. Keep a
  // customized design provider/model judging as before; a stock design row
  // is upgraded below and its copy follows the text default.
  const design = onDisk.stages?.design;
  if (onDisk.stages && design && !onDisk.stages.review) {
    onDisk.stages.review = { ...design };
    changed = true;
  }
  for (const stage of STAGE_NAMES) {
    if (stage === 'stt') continue;
    const row = onDisk.stages?.[stage];
    if (row?.provider !== 'meta') continue;
    if (
      stage === 'design' &&
      (row.model === DEFAULT_MODEL || HISTORICAL_DEFAULT_TEXT_MODELS.has(row.model))
    ) {
      row.model = DEFAULT_DESIGN_MODEL;
      changed = true;
    } else if (stage !== 'design' && HISTORICAL_DEFAULT_TEXT_MODELS.has(row.model)) {
      row.model = DEFAULT_MODEL;
      changed = true;
    }
  }
  // Sparkade used the general reasoning model for STT before Meta shipped its
  // dedicated voice model. Upgrade only the untouched Meta default; custom
  // providers and model ids remain authoritative.
  const stt = onDisk.stages?.stt;
  if (
    stt?.provider === 'meta' &&
    (stt.model === DEFAULT_MODEL || HISTORICAL_DEFAULT_TEXT_MODELS.has(stt.model))
  ) {
    stt.model = DEFAULT_STT_MODEL;
    changed = true;
  }
  return changed;
}

export class ConfigStore {
  private config: SparkadeConfig;
  private path: string;

  constructor(private dir: string) {
    ensureDir(dir);
    this.path = join(dir, 'config.json');
    if (!existsSync(this.path)) {
      this.config = defaultConfig();
      atomicWriteFile(this.path, JSON.stringify(this.config, null, 2));
      writeFileSync(join(dir, 'config.explained.md'), CONFIG_EXPLAINER);
    } else {
      const onDisk = JSON.parse(readFileSync(this.path, 'utf8')) as Partial<SparkadeConfig>;
      if (migrateDefaultStages(onDisk)) {
        // Persist the narrowly migrated source config, not the merged defaults,
        // so an upgrade does not rewrite any unrelated user-owned settings.
        atomicWriteFile(this.path, JSON.stringify(onDisk, null, 2));
      }
      this.config = mergeConfig(defaultConfig(), onDisk);
    }
  }

  get(): SparkadeConfig {
    return this.config;
  }

  /** Shallow-path update ("audio.musicVol", "stages.design.model", …) + persist. */
  set(path: string, value: unknown): void {
    const parts = path.split('.');
    let target: Record<string, unknown> = this.config as unknown as Record<string, unknown>;
    for (const part of parts.slice(0, -1)) {
      const next = target[part];
      if (typeof next !== 'object' || next === null)
        throw new Error(`config path not found: ${path}`);
      target = next as Record<string, unknown>;
    }
    target[parts[parts.length - 1]!] = value;
    this.save();
  }

  update(mutate: (c: SparkadeConfig) => void): void {
    mutate(this.config);
    this.save();
  }

  save(): void {
    atomicWriteFile(this.path, JSON.stringify(this.config, null, 2));
  }
}

function mergeConfig(defaults: SparkadeConfig, onDisk: Partial<SparkadeConfig>): SparkadeConfig {
  // Provider/pricing rows deep-merge per key: user edits win, but NEW default
  // fields (e.g. cachedInputPerM, reasoningEffort added after install) flow
  // into existing configs instead of being lost to a whole-row overwrite.
  const mergeRows = <T extends Record<string, object>>(def: T, disk?: Partial<T>): T => {
    const out: Record<string, object> = { ...def };
    for (const [key, row] of Object.entries(disk ?? {})) {
      out[key] = { ...(def[key] ?? {}), ...(row as object) };
    }
    return out as T;
  };
  const merged: SparkadeConfig = {
    ...defaults,
    ...onDisk,
    providers: mergeRows(defaults.providers, onDisk.providers),
    stages: mergeRows(defaults.stages, onDisk.stages),
    pricing: mergeRows(defaults.pricing, onDisk.pricing),
    imageGeneration: {
      ...defaults.imageGeneration,
      ...(onDisk.imageGeneration ?? {}),
    },
    // Deliberately discard retired smart/style/portraitGen keys from the live
    // config. Existing files remain readable without reviving old fallbacks.
    likeness: {
      describeInStory: onDisk.likeness?.describeInStory ?? defaults.likeness.describeInStory,
    },
    presets: onDisk.presets ?? defaults.presets,
    audio: { ...defaults.audio, ...(onDisk.audio ?? {}) },
    input: {
      gamepad: onDisk.input?.gamepad ?? defaults.input.gamepad,
      keyboard: onDisk.input?.keyboard ?? defaults.input.keyboard,
    },
    devices: { ...defaults.devices, ...(onDisk.devices ?? {}) },
  };
  return merged;
}

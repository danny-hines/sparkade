import { createHash } from 'node:crypto';
import { existsSync, readFileSync, rmSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';
import { heroSheetSizeNeeded, parseHeroManifest } from '@sparkade/archetypes';
import {
  GENERATED_GAME_ASSET_FILES,
  PLATFORMER2_HERO_MANIFEST_ROLE,
  PLATFORMER2_HERO_ROLES,
  PLATFORMER2_HERO_SHEET_ROLES,
  PLATFORMER2_MUSIC_ROLES,
  PLATFORMER2_FIXTURE_ROLES,
  PLATFORMER2_ONLY_ROLES,
  PLATFORMER2_TERRAIN_ROLES,
  FIGHTER2_ONLY_ROLES,
  ADVENTURE2_ONLY_ROLES,
  HSHOOTER2_ONLY_ROLES,
  RACING2_ONLY_ROLES,
  SHOOTER2_ONLY_ROLES,
  type Platformer2MusicTrack,
  generatedGameAssetMimeType,
  isForeignGameAsset,
  isGeneratedGameAsset,
  knownGameAssets,
  archetypeRoleProblem,
  type GameAssetManifest,
  type GeneratedGameAsset,
  type GeneratedGameAssetRole,
} from '@sparkade/shared';
import { atomicWriteFile, ensureDir, readJson } from '../util';
import { storedTrackInfo } from './music-loop';

export const GAME_ASSET_MANIFEST_FILE = 'manifest.json';
const PRIVATE_GENERATED_ASSET_FILES = {
  platformerReference: '.platformer-player-reference.png',
  platformerSideReference: '.platformer-player-side-reference.png',
  hshooterCraftReference: '.hshooter-craft-reference.png',
  shooterCraftReference: '.shooter-craft-reference.png',
  racingCraftReference: '.racing-craft-reference.png',
  racingBase0: '.racing-base-0.png',
  racingBase1: '.racing-base-1.png',
  racingBase2: '.racing-base-2.png',
  racingBase3: '.racing-base-3.png',
  racingBase4: '.racing-base-4.png',
  racingMotion0: '.racing-motion-0.png',
  racingMotion1: '.racing-motion-1.png',
  racingMotion2: '.racing-motion-2.png',
  racingMotion3: '.racing-motion-3.png',
  racingMotion4: '.racing-motion-4.png',
  racingLandmarkFar: '.racing-landmark-far.png',
  racingLandmarkNear: '.racing-landmark-near.png',
  racingDressingA: '.racing-dressing-a.png',
  racingDressingB: '.racing-dressing-b.png',
  racingDressingC: '.racing-dressing-c.png',
  racingBoostObject: '.racing-boost-object.png',
  adventureEnemyBoard: '.adventure-enemy-board.png',
  adventureObjectBoard: '.adventure-object-board.png',
  adventureEnemyReplacementWalker1: '.adventure-enemy-replacement-walker-1.png',
  adventureEnemyReplacementWalker2: '.adventure-enemy-replacement-walker-2.png',
  adventureEnemyReplacementFlyer1: '.adventure-enemy-replacement-flyer-1.png',
  adventureEnemyReplacementFlyer2: '.adventure-enemy-replacement-flyer-2.png',
  adventureEnemyReplacementShooter1: '.adventure-enemy-replacement-shooter-1.png',
  adventureEnemyReplacementShooter2: '.adventure-enemy-replacement-shooter-2.png',
  adventureEnemyReplacementChaser1: '.adventure-enemy-replacement-chaser-1.png',
  adventureEnemyReplacementChaser2: '.adventure-enemy-replacement-chaser-2.png',
  adventureEnemyReplacementBruiser1: '.adventure-enemy-replacement-bruiser-1.png',
  adventureEnemyReplacementBruiser2: '.adventure-enemy-replacement-bruiser-2.png',
  adventureObjectReplacementKey1: '.adventure-object-replacement-key-1.png',
  adventureObjectReplacementKey2: '.adventure-object-replacement-key-2.png',
  adventureObjectReplacementItem1: '.adventure-object-replacement-item-1.png',
  adventureObjectReplacementItem2: '.adventure-object-replacement-item-2.png',
  adventureObjectReplacementSecondaryEffect1:
    '.adventure-object-replacement-secondary-effect-1.png',
  adventureObjectReplacementSecondaryEffect2:
    '.adventure-object-replacement-secondary-effect-2.png',
  adventureObjectReplacementBlock1: '.adventure-object-replacement-block-1.png',
  adventureObjectReplacementBlock2: '.adventure-object-replacement-block-2.png',
  hshooterEnemyBoard: '.hshooter-enemy-board.png',
  hshooterEnemyReplacementPopcorn: '.hshooter-enemy-replacement-popcorn.png',
  hshooterEnemyReplacementWeaver: '.hshooter-enemy-replacement-weaver.png',
  hshooterEnemyReplacementTank: '.hshooter-enemy-replacement-tank.png',
  hshooterEnemyReplacementTurret: '.hshooter-enemy-replacement-turret.png',
  hshooterEnemyReplacementKamikaze: '.hshooter-enemy-replacement-kamikaze.png',
  shooterEnemyBoard: '.shooter-enemy-board.png',
  shooterEnemyReplacementPopcorn: '.shooter-enemy-replacement-popcorn.png',
  shooterEnemyReplacementWeaver: '.shooter-enemy-replacement-weaver.png',
  shooterEnemyReplacementTank: '.shooter-enemy-replacement-tank.png',
  shooterEnemyReplacementTurret: '.shooter-enemy-replacement-turret.png',
  shooterEnemyReplacementKamikaze: '.shooter-enemy-replacement-kamikaze.png',
} as const;
export const PRIVATE_GENERATED_ASSET_FILENAMES = Object.freeze(
  Object.values(PRIVATE_GENERATED_ASSET_FILES),
);
export type PrivateGeneratedAssetRole = keyof typeof PRIVATE_GENERATED_ASSET_FILES;

/**
 * Retry-only terminal outcomes for optional per-racer racing motion, keyed
 * to the approved base plus prompt and locomotion version. A later unrelated
 * retry restores the recorded refusal/failure instead of rerolling the
 * animation. Never part of the public manifest; scrubbed at publication.
 */
const PRIVATE_MOTION_OUTCOME_FILES = {
  racingMotionOutcome0: '.racing-motion-0.terminal.json',
  racingMotionOutcome1: '.racing-motion-1.terminal.json',
  racingMotionOutcome2: '.racing-motion-2.terminal.json',
  racingMotionOutcome3: '.racing-motion-3.terminal.json',
  racingMotionOutcome4: '.racing-motion-4.terminal.json',
} as const;
export type PrivateMotionOutcomeRole = keyof typeof PRIVATE_MOTION_OUTCOME_FILES;
export const PRIVATE_MOTION_OUTCOME_FILENAMES = Object.freeze(
  Object.values(PRIVATE_MOTION_OUTCOME_FILES),
);
export const RACING_MOTION_OUTCOME_ROLES: readonly PrivateMotionOutcomeRole[] = [
  'racingMotionOutcome0',
  'racingMotionOutcome1',
  'racingMotionOutcome2',
  'racingMotionOutcome3',
  'racingMotionOutcome4',
];

interface PrivateGeneratedAssetMeta {
  model: string;
  promptVersion: string;
  promptSha256: string;
  sha256: string;
}

export class GeneratedAssetStorageError extends Error {
  constructor(
    message: string,
    readonly storageCause?: unknown,
  ) {
    super(message);
    this.name = 'GeneratedAssetStorageError';
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export { isGeneratedGameAsset };

export function sha256(value: string | Buffer): string {
  return createHash('sha256').update(value).digest('hex');
}

/** Hash both the authored instruction and its image reference (when any). */
export function imagePromptHash(prompt: string, reference?: Buffer): string {
  const hash = createHash('sha256').update(prompt).update('\0');
  if (reference) hash.update(reference);
  return hash.digest('hex');
}

/** The manifest's entries for roles this build knows. Entries a newer build
 * added are skipped (see `knownGameAssets`); a malformed entry still voids the
 * manifest. */
export function readGameAssetManifest(assetsDir: string): GameAssetManifest | null {
  const manifest = readJson<unknown>(join(assetsDir, GAME_ASSET_MANIFEST_FILE));
  if (!isRecord(manifest) || manifest.version !== 1) return null;
  const assets = knownGameAssets(manifest.assets);
  return assets ? { version: 1, assets } : null;
}

/** Entries a newer build added, kept verbatim whenever this build rewrites
 * the manifest so updating later restores them. */
function foreignManifestEntries(assetsDir: string): unknown[] {
  const manifest = readJson<unknown>(join(assetsDir, GAME_ASSET_MANIFEST_FILE));
  return isRecord(manifest) && Array.isArray(manifest.assets)
    ? manifest.assets.filter(isForeignGameAsset)
    : [];
}

/**
 * Durable per-job image workspace. Every successful image is written before its
 * manifest entry, so an interrupted or retried job can reuse only complete,
 * integrity-checked output and never pay for the same image twice.
 */
export class GameAssetWorkspace {
  readonly dir: string;
  private writeTail: Promise<void> = Promise.resolve();

  constructor(
    assetsDir: string,
    private readonly model: string,
    /** `early`: a first version, which another takes the place of later. */
    private readonly onStored?: (asset: GeneratedGameAsset, how?: { early?: boolean }) => void,
  ) {
    this.dir = ensureDir(assetsDir);
  }

  load(role: GeneratedGameAssetRole, promptVersion: string, promptSha256: string): Buffer | null {
    const expectedFilename = GENERATED_GAME_ASSET_FILES[role];
    const entry = readGameAssetManifest(this.dir)?.assets.find(
      (asset) =>
        asset.role === role &&
        asset.filename === expectedFilename &&
        asset.model === this.model &&
        asset.promptVersion === promptVersion &&
        asset.promptSha256 === promptSha256,
    );
    if (!entry) return null;
    const path = join(this.dir, expectedFilename);
    if (!existsSync(path)) return null;
    const image = readFileSync(path);
    return sha256(image) === entry.sha256 ? image : null;
  }

  /** Load a retry-only generated artifact that must never enter the public
   * delivery allowlist. */
  loadPrivate(
    role: PrivateGeneratedAssetRole,
    promptVersion: string,
    promptSha256: string,
  ): Buffer | null {
    const filename = PRIVATE_GENERATED_ASSET_FILES[role];
    const meta = readJson<PrivateGeneratedAssetMeta>(join(this.dir, `${filename}.json`));
    if (
      !meta ||
      meta.model !== this.model ||
      meta.promptVersion !== promptVersion ||
      meta.promptSha256 !== promptSha256
    ) {
      return null;
    }
    const path = join(this.dir, filename);
    if (!existsSync(path)) return null;
    const image = readFileSync(path);
    return sha256(image) === meta.sha256 ? image : null;
  }

  async storePrivate(
    role: PrivateGeneratedAssetRole,
    image: Buffer,
    promptVersion: string,
    promptSha256: string,
  ): Promise<void> {
    const metadata = await sharp(image).metadata();
    if (metadata.format !== 'png' || !metadata.width || !metadata.height) {
      throw new Error(`private generated asset ${role} must be a decodable PNG`);
    }
    const filename = PRIVATE_GENERATED_ASSET_FILES[role];
    const meta: PrivateGeneratedAssetMeta = {
      model: this.model,
      promptVersion,
      promptSha256,
      sha256: sha256(image),
    };
    const commit = async (): Promise<void> => {
      atomicWriteFile(join(this.dir, filename), image);
      atomicWriteFile(join(this.dir, `${filename}.json`), `${JSON.stringify(meta, null, 2)}\n`);
    };
    const pending = this.writeTail.then(commit, commit);
    this.writeTail = pending.catch(() => {});
    try {
      await pending;
    } catch (error) {
      throw new GeneratedAssetStorageError(
        `could not persist private generated asset ${role}: ${error instanceof Error ? error.message : String(error)}`,
        error,
      );
    }
  }

  /** Load a terminal optional-motion outcome recorded by an earlier attempt. */
  loadMotionOutcome(role: PrivateMotionOutcomeRole): string | null {
    const path = join(this.dir, PRIVATE_MOTION_OUTCOME_FILES[role]);
    if (!existsSync(path)) return null;
    try {
      return readFileSync(path, 'utf8');
    } catch (error) {
      throw new GeneratedAssetStorageError(`could not read private motion outcome ${role}`, error);
    }
  }

  /** Persist a terminal optional-motion outcome for later unrelated retries. */
  async storeMotionOutcome(role: PrivateMotionOutcomeRole, document: string): Promise<void> {
    const filename = PRIVATE_MOTION_OUTCOME_FILES[role];
    const commit = async (): Promise<void> => {
      atomicWriteFile(join(this.dir, filename), document);
    };
    const pending = this.writeTail.then(commit, commit);
    this.writeTail = pending.catch(() => {});
    try {
      await pending;
    } catch (error) {
      throw new GeneratedAssetStorageError(
        `could not persist private motion outcome ${role}: ${error instanceof Error ? error.message : String(error)}`,
        error,
      );
    }
  }

  /** Remove a private retry artifact after a set-level validation failure. */
  async discardPrivate(role: PrivateGeneratedAssetRole): Promise<void> {
    const filename = PRIVATE_GENERATED_ASSET_FILES[role];
    const commit = async (): Promise<void> => {
      const metaPath = join(this.dir, `${filename}.json`);
      if (existsSync(metaPath)) unlinkSync(metaPath);
      const imagePath = join(this.dir, filename);
      if (existsSync(imagePath)) unlinkSync(imagePath);
    };
    const pending = this.writeTail.then(commit, commit);
    this.writeTail = pending.catch(() => {});
    try {
      await pending;
    } catch (error) {
      throw new GeneratedAssetStorageError(
        `could not discard private generated asset ${role}: ${error instanceof Error ? error.message : String(error)}`,
        error,
      );
    }
  }

  /**
   * Run `work` while no asset commit is in flight, so a copy of this folder
   * is never taken between a file landing and its manifest entry. `work` must
   * not call back into this workspace.
   */
  async whileQuiet<T>(work: () => T): Promise<T> {
    const run = async (): Promise<T> => work();
    const pending = this.writeTail.then(run, run);
    this.writeTail = pending.then(
      () => {},
      () => {},
    );
    return pending;
  }

  /** Atomically stop declaring a rejected generated set before deleting bytes. */
  async discard(roles: readonly GeneratedGameAssetRole[]): Promise<void> {
    const roleSet = new Set(roles);
    const commit = async (): Promise<void> => {
      const current = readGameAssetManifest(this.dir) ?? { version: 1 as const, assets: [] };
      const assets = current.assets.filter((asset) => !roleSet.has(asset.role));
      atomicWriteFile(
        join(this.dir, GAME_ASSET_MANIFEST_FILE),
        `${JSON.stringify({ version: 1, assets: [...assets, ...foreignManifestEntries(this.dir)] }, null, 2)}\n`,
      );
      for (const role of roles) {
        const path = join(this.dir, GENERATED_GAME_ASSET_FILES[role]);
        if (existsSync(path)) unlinkSync(path);
      }
    };
    const pending = this.writeTail.then(commit, commit);
    this.writeTail = pending.catch(() => {});
    try {
      await pending;
    } catch (error) {
      throw new GeneratedAssetStorageError(
        `could not discard rejected generated assets: ${error instanceof Error ? error.message : String(error)}`,
        error,
      );
    }
  }

  async store(
    role: GeneratedGameAssetRole,
    image: Buffer,
    promptVersion: string,
    promptSha256: string,
    how?: { early?: boolean },
  ): Promise<GeneratedGameAsset> {
    // The painted fixtures are plain pictures like any prop: only the hero,
    // music and terrain have their own writers.
    if (
      (PLATFORMER2_ONLY_ROLES as readonly string[]).includes(role) &&
      !(PLATFORMER2_FIXTURE_ROLES as readonly string[]).includes(role)
    )
      throw new Error(
        `${role} is written only with storePlatformer2Hero, storePlatformer2Music or storePlatformer2Terrain`,
      );
    if (
      [
        SHOOTER2_ONLY_ROLES,
        HSHOOTER2_ONLY_ROLES,
        FIGHTER2_ONLY_ROLES,
        RACING2_ONLY_ROLES,
        ADVENTURE2_ONLY_ROLES,
      ].some((own) => own.includes(role))
    )
      throw new Error(`${role} is written only with storePainted or storePaintedMusic`);
    return this.storePng(role, image, promptVersion, promptSha256, this.model, how);
  }

  /**
   * Write the painted terrain of one level (0-based) of a platformer2 game and
   * its entry in the asset manifest (an earlier painting of that level is
   * replaced). The terrain roles are refused for every archetype but
   * platformer2. The picture must be a PNG of the whole level; the game checks
   * its shape against the level when it loads and draws tiles if it is wrong.
   */
  async storePlatformer2Terrain(
    archetype: string,
    levelIndex: number,
    image: Buffer,
    promptVersion: string,
    promptSha256: string,
    /** The model that painted it, when not this workspace's own. */
    model?: string,
  ): Promise<GeneratedGameAsset> {
    const role = PLATFORMER2_TERRAIN_ROLES[levelIndex];
    if (!role) throw new Error(`No painted terrain role for level ${levelIndex + 1}`);
    const problem = archetypeRoleProblem(archetype, [role]);
    if (problem) throw new Error(problem);
    return this.storePng(role, image, promptVersion, promptSha256, model);
  }

  private async storePng(
    role: GeneratedGameAssetRole,
    image: Buffer,
    promptVersion: string,
    promptSha256: string,
    model: string = this.model,
    how?: { early?: boolean },
  ): Promise<GeneratedGameAsset> {
    const metadata = await sharp(image).metadata();
    if (metadata.format !== 'png' || !metadata.width || !metadata.height) {
      throw new Error(`generated asset ${role} must be a decodable PNG`);
    }
    const filename = GENERATED_GAME_ASSET_FILES[role];
    const entry: GeneratedGameAsset = {
      role,
      filename,
      mimeType: 'image/png',
      width: metadata.width,
      height: metadata.height,
      model,
      promptVersion,
      promptSha256,
      sha256: sha256(image),
    };
    await this.commit([{ entry, bytes: image }], `generated asset ${role}`);
    this.onStored?.(entry, how);
    return entry;
  }

  /** Writes files and their manifest entries (each in place of the role's
   * earlier one). Image calls finish concurrently; only this small commit is
   * serialized, so two manifest read-modify-writes cannot drop one another's
   * entries. `what` names them in an error. */
  private async commit(
    files: readonly { entry: GeneratedGameAsset; bytes: Buffer | string }[],
    what: string,
  ): Promise<void> {
    const roles = new Set<string>(files.map(({ entry }) => entry.role));
    const write = async (): Promise<void> => {
      // The binaries land first. A crash before the atomic manifest update
      // leaves unreferenced files, which are safe and are simply made again.
      for (const { entry, bytes } of files) atomicWriteFile(join(this.dir, entry.filename), bytes);
      const current = readGameAssetManifest(this.dir) ?? { version: 1 as const, assets: [] };
      const assets = [
        ...current.assets.filter((asset) => !roles.has(asset.role)),
        ...files.map(({ entry }) => entry),
      ].sort((a, b) => a.role.localeCompare(b.role));
      atomicWriteFile(
        join(this.dir, GAME_ASSET_MANIFEST_FILE),
        `${JSON.stringify({ version: 1, assets: [...assets, ...foreignManifestEntries(this.dir)] }, null, 2)}\n`,
      );
    };
    const pending = this.writeTail.then(write, write);
    this.writeTail = pending.catch(() => {});
    try {
      await pending;
    } catch (error) {
      throw new GeneratedAssetStorageError(
        `could not persist ${what}: ${error instanceof Error ? error.message : String(error)}`,
        error,
      );
    }
  }

  /**
   * Write a platformer2 game's hero: one flat sheet per scale the manifest
   * lists, the manifest as JSON, and their entries in the asset manifest (any
   * earlier hero entries and files are replaced). `archetype` is the game's:
   * the hero roles are refused for every archetype but platformer2. The
   * manifest must pass `parseHeroManifest`; `sheets` must hold exactly its
   * scales, each a PNG at least `heroSheetSizeNeeded` for that scale. Nothing
   * is written unless every check passes.
   */
  async storePlatformer2Hero(
    archetype: string,
    hero: Platformer2HeroInput,
    how?: { early?: boolean },
  ): Promise<GeneratedGameAsset[]> {
    const problem = archetypeRoleProblem(archetype, PLATFORMER2_HERO_ROLES);
    if (problem) throw new Error(problem);
    const manifest = parseHeroManifest(hero.manifest);
    const given = [...hero.sheets.keys()].sort((a, b) => a - b);
    if (given.join() !== manifest.scales.join())
      throw new Error(
        `Hero ${manifest.id}: sheets given for scales [${given.join(', ')}] but the manifest ` +
          `lists [${manifest.scales.join(', ')}]`,
      );
    const document = `${JSON.stringify(manifest, null, 2)}\n`;
    const identity = sha256(document);
    const promptVersion = hero.promptVersion ?? PLATFORMER2_HERO_VERSION;
    const entry = (
      role: GeneratedGameAssetRole,
      bytes: Buffer | string,
      size: { width: number; height: number },
    ): GeneratedGameAsset => ({
      role,
      filename: GENERATED_GAME_ASSET_FILES[role],
      mimeType: generatedGameAssetMimeType(role),
      width: size.width,
      height: size.height,
      model: this.model,
      promptVersion,
      promptSha256: identity,
      sha256: sha256(bytes),
    });
    const files: { entry: GeneratedGameAsset; bytes: Buffer | string }[] = [];
    for (const scale of manifest.scales) {
      const role = PLATFORMER2_HERO_SHEET_ROLES[scale];
      if (!role) throw new Error(`Hero ${manifest.id}: scale ${scale} has no stored sheet role`);
      const image = hero.sheets.get(scale)!;
      const metadata = await sharp(image)
        .metadata()
        .catch(() => null);
      if (metadata?.format !== 'png' || !metadata.width || !metadata.height)
        throw new Error(`Hero ${manifest.id}: the scale ${scale} sheet is not a decodable PNG`);
      const needed = heroSheetSizeNeeded(manifest, scale);
      if (metadata.width < needed.width || metadata.height < needed.height)
        throw new Error(
          `Hero sheet ${GENERATED_GAME_ASSET_FILES[role]} is ${metadata.width}x${metadata.height} ` +
            `but hero ${manifest.id} at scale ${scale} needs at least ${needed.width}x${needed.height}`,
        );
      files.push({
        entry: entry(role, image, metadata as { width: number; height: number }),
        bytes: image,
      });
    }
    files.push({
      entry: entry(PLATFORMER2_HERO_MANIFEST_ROLE, document, heroSheetSizeNeeded(manifest, 1)),
      bytes: document,
    });

    const commit = async (): Promise<void> => {
      // Files first, then one atomic manifest update, as in store().
      for (const file of files) atomicWriteFile(join(this.dir, file.entry.filename), file.bytes);
      const heroRoles = new Set<string>(PLATFORMER2_HERO_ROLES);
      const current = readGameAssetManifest(this.dir) ?? { version: 1 as const, assets: [] };
      const assets = [
        ...current.assets.filter((asset) => !heroRoles.has(asset.role)),
        ...files.map((file) => file.entry),
      ].sort((a, b) => a.role.localeCompare(b.role));
      atomicWriteFile(
        join(this.dir, GAME_ASSET_MANIFEST_FILE),
        `${JSON.stringify({ version: 1, assets: [...assets, ...foreignManifestEntries(this.dir)] }, null, 2)}\n`,
      );
      // A sheet from an earlier hero at a scale this one lacks is no longer listed.
      const written = new Set(files.map((file) => file.entry.filename));
      for (const role of PLATFORMER2_HERO_ROLES) {
        const filename = GENERATED_GAME_ASSET_FILES[role];
        if (!written.has(filename)) rmSync(join(this.dir, filename), { force: true });
      }
    };
    const pending = this.writeTail.then(commit, commit);
    this.writeTail = pending.catch(() => {});
    try {
      await pending;
    } catch (error) {
      throw new GeneratedAssetStorageError(
        `could not persist the platformer2 hero: ${error instanceof Error ? error.message : String(error)}`,
        error,
      );
    }
    const entries = files.map((file) => file.entry);
    for (const stored of entries) this.onStored?.(stored, how);
    return entries;
  }

  /**
   * Write one of a platformer2 game's recorded music tracks and its entry in
   * the asset manifest (an earlier track of the same name is replaced). The
   * music roles are refused for every archetype but platformer2, and the
   * file must be a 16-bit mono WAV of at least a second. The entry's `width`
   * is the track's length in milliseconds and its `height` the sample rate.
   */
  async storePlatformer2Music(
    archetype: string,
    track: Platformer2MusicTrack,
    music: RecordedMusicInput,
  ): Promise<GeneratedGameAsset> {
    return this.storeMusic(archetype, PLATFORMER2_MUSIC_ROLES[track], music);
  }

  /** The same for one of a painted V2 shooter's four tracks. */
  async storePaintedMusic(
    archetype: string,
    role: GeneratedGameAssetRole,
    music: RecordedMusicInput,
  ): Promise<GeneratedGameAsset> {
    return this.storeMusic(archetype, role, music);
  }

  private async storeMusic(
    archetype: string,
    role: GeneratedGameAssetRole,
    music: RecordedMusicInput,
  ): Promise<GeneratedGameAsset> {
    const problem = archetypeRoleProblem(archetype, [role]);
    if (problem) throw new Error(problem);
    const info = storedTrackInfo(music.wav);
    if (!info || info.seconds < 1)
      throw new Error(`Music track ${role} must be a 16-bit mono WAV of at least a second`);
    const entry: GeneratedGameAsset = {
      role,
      filename: GENERATED_GAME_ASSET_FILES[role],
      mimeType: generatedGameAssetMimeType(role),
      width: Math.round(info.seconds * 1000),
      height: info.sampleRate,
      model: music.model,
      promptVersion: music.promptVersion,
      promptSha256: music.promptSha256,
      sha256: sha256(music.wav),
    };
    await this.commit([{ entry, bytes: music.wav }], `music track ${role}`);
    this.onStored?.(entry);
    return entry;
  }

  /**
   * Write some of a painted V2 shooter's files, together: a ground's pieces,
   * the boss's looks, a story card, or the JSON that says what is where in
   * them. The build screen hears of the first of them only, as one thing made,
   * and of nothing when they are stored already (a cloud job's next pass).
   */
  async storePainted(
    archetype: string,
    files: readonly { role: GeneratedGameAssetRole; bytes: Buffer }[],
    about: { model: string; promptVersion: string },
    how?: { early?: boolean },
  ): Promise<void> {
    const problem = archetypeRoleProblem(
      archetype,
      files.map(({ role }) => role),
    );
    if (problem) throw new Error(problem);
    const entries = await Promise.all(
      files.map(async ({ role, bytes }) => {
        const mimeType = generatedGameAssetMimeType(role);
        // The JSON has no size, and the manifest's entries must have one.
        const { format, width, height } = mimeType.startsWith('image/')
          ? await sharp(bytes).metadata()
          : { format: null, width: 1, height: 1 };
        if (!width || !height || (format && `image/${format}` !== mimeType))
          throw new Error(`${role} must be a picture of type ${mimeType}`);
        const hash = sha256(bytes);
        return {
          bytes,
          entry: {
            role,
            filename: GENERATED_GAME_ASSET_FILES[role],
            mimeType,
            width,
            height,
            ...about,
            // Many paintings go into a file; it stands for itself.
            promptSha256: hash,
            sha256: hash,
          },
        };
      }),
    );
    const stored = readGameAssetManifest(this.dir)?.assets ?? [];
    if (
      entries.every(({ entry }) =>
        stored.some(
          (asset) =>
            asset.role === entry.role &&
            asset.sha256 === entry.sha256 &&
            existsSync(join(this.dir, asset.filename)),
        ),
      )
    )
      return;
    await this.commit(entries, `the painted art (${files[0]?.role})`);
    if (entries[0]) this.onStored?.(entries[0].entry, how);
  }
}

/** What the generation step hands over for one recorded music track. */
export interface RecordedMusicInput {
  /** A looping 16-bit mono WAV, as `loopTrackFromWav` writes it. */
  wav: Buffer;
  /** The music model that made it. */
  model: string;
  promptVersion: string;
  promptSha256: string;
}

/** promptVersion recorded on hero entries unless the writer gives its own. */
export const PLATFORMER2_HERO_VERSION = 'platformer2-hero-v1';

/** What the generation step hands over for a platformer2 hero. */
export interface Platformer2HeroInput {
  /** A `HeroManifest` (checked with `parseHeroManifest`). */
  manifest: unknown;
  /** One flat PNG sheet per scale in `manifest.scales`, keyed by scale. */
  sheets: ReadonlyMap<number, Buffer>;
  /** Recorded as the entries' promptVersion (PLATFORMER2_HERO_VERSION if omitted). */
  promptVersion?: string;
}

/**
 * Write a platformer2 hero into a game's (or a job staging folder's) assets
 * directory: see `GameAssetWorkspace.storePlatformer2Hero`. `model` is recorded
 * as the entries' model (what made the sheets). Use the job's own workspace
 * instead when one is open, so its manifest writes stay serialized.
 */
export function writePlatformer2Hero(
  assetsDir: string,
  archetype: string,
  hero: Platformer2HeroInput,
  model = 'sharp-composite',
): Promise<GeneratedGameAsset[]> {
  return new GameAssetWorkspace(assetsDir, model).storePlatformer2Hero(archetype, hero);
}

/** Why the assets in `assetsDir` may not belong to a game of `archetype`, or
 * null (see `archetypeRoleProblem`). */
export function gameAssetsArchetypeProblem(assetsDir: string, archetype: string): string | null {
  const manifest = readGameAssetManifest(assetsDir);
  return manifest
    ? archetypeRoleProblem(
        archetype,
        manifest.assets.map((asset) => asset.role),
      )
    : null;
}

/** Read one exact manifest-declared asset and verify its published bytes. */
export function generatedAssetForRole(
  assetsDir: string,
  role: GeneratedGameAssetRole,
): GeneratedGameAsset | null {
  const filename = GENERATED_GAME_ASSET_FILES[role];
  const entry = readGameAssetManifest(assetsDir)?.assets.find(
    (asset) => asset.role === role && asset.filename === filename,
  );
  if (!entry) return null;
  const path = join(assetsDir, filename);
  if (!existsSync(path)) return null;
  return sha256(readFileSync(path)) === entry.sha256 ? entry : null;
}

/** Resolve and verify only the requested public filename (the serving hot path). */
export function generatedAssetForFilename(
  assetsDir: string,
  filename: string,
): GeneratedGameAsset | null {
  const match = (
    Object.entries(GENERATED_GAME_ASSET_FILES) as Array<
      [GeneratedGameAssetRole, (typeof GENERATED_GAME_ASSET_FILES)[GeneratedGameAssetRole]]
    >
  ).find(([, expected]) => expected === filename);
  return match ? generatedAssetForRole(assetsDir, match[0]) : null;
}

/** Only exact, integrity-checked generated filenames can be served. */
export function generatedAssetNames(assetsDir: string): Set<string> {
  return new Set(
    (Object.keys(GENERATED_GAME_ASSET_FILES) as GeneratedGameAssetRole[])
      .map((role) => generatedAssetForRole(assetsDir, role)?.filename)
      .filter((filename): filename is string => !!filename),
  );
}

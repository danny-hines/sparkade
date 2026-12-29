// Data-directory layout, staging, atomic publish, golden-game seeding and
// boot-time reconciliation between DB and filesystem. A power cut can never
// publish a partial game: everything is written to staging/<jobId>/ and
// renamed into games/<gameId>/ in one atomic operation only after every gate
// passes.
import {
  cpSync,
  existsSync,
  linkSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
} from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { LIBRARY } from '@sparkade/engine';
import {
  ENGINE_VERSION,
  GENERATED_GAME_ASSET_FILES,
  type CoverData,
  type GameMetaFile,
  type GameSpec,
  type GeneratedGameAssetRole,
  type PartialSpec,
  type SpriteData,
} from '@sparkade/shared';
import {
  GAME_ASSET_MANIFEST_FILE,
  gameAssetsArchetypeProblem,
  generatedAssetForRole,
  PRIVATE_GENERATED_ASSET_FILENAMES,
  PRIVATE_MOTION_OUTCOME_FILENAMES,
  readGameAssetManifest,
} from '../assets/manifest';
import { atomicWriteFile, ensureDir, nowIso, readJson, repoRoot } from '../util';
import type { Db, GameRow } from './db';

export interface PublicGameAsset {
  filename: string;
  content: Buffer;
}

export class GameFiles {
  readonly gamesDir: string;
  readonly stagingDir: string;
  /**
   * Raw model responses live outside staging so a failed attempt, retry,
   * successful publish, or staging cleanup cannot erase the evidence needed
   * for resume and repair analysis. Photos are never written here.
   */
  readonly checkpointsDir: string;

  constructor(readonly dir: string) {
    this.gamesDir = ensureDir(join(dir, 'games'));
    this.stagingDir = ensureDir(join(dir, 'staging'));
    this.checkpointsDir = ensureDir(join(dir, 'checkpoints'));
  }

  gameDir(gameId: string): string {
    return join(this.gamesDir, gameId);
  }

  stagingFor(jobId: string): string {
    return ensureDir(join(this.stagingDir, jobId));
  }

  readSpec(gameId: string): GameSpec | null {
    return readJson<GameSpec>(join(this.gameDir(gameId), 'game.json'));
  }

  /** Integrity-checked generated assets that are safe to publish outside the cabinet. */
  readPublicAssets(gameId: string): PublicGameAsset[] {
    const assetsDir = join(this.gameDir(gameId), 'assets');
    const manifest = readGameAssetManifest(assetsDir);
    if (!manifest) return [];
    return manifest.assets.flatMap((asset) => {
      if (!generatedAssetForRole(assetsDir, asset.role)) return [];
      return [
        {
          filename: asset.filename,
          content: readFileSync(join(assetsDir, asset.filename)),
        },
      ];
    });
  }

  /** Replace a published game spec without exposing a partially-written JSON file. */
  writeSpec(gameId: string, spec: GameSpec): void {
    atomicWriteFile(join(this.gameDir(gameId), 'game.json'), `${JSON.stringify(spec, null, 2)}\n`);
  }

  readMeta(gameId: string): GameMetaFile | null {
    return readJson<GameMetaFile>(join(this.gameDir(gameId), 'meta.json'));
  }

  writeMeta(gameId: string, meta: GameMetaFile): void {
    atomicWriteFile(join(this.gameDir(gameId), 'meta.json'), JSON.stringify(meta, null, 2));
  }

  /** Snapshot of the stable pieces built so far, surfaced to the generation
   *  screen ahead of publish. Lives in staging and is discarded with it. */
  writePartial(jobId: string, partial: PartialSpec): void {
    atomicWriteFile(join(this.stagingFor(jobId), 'partial.json'), JSON.stringify(partial));
  }

  readPartial(jobId: string): PartialSpec | null {
    return readJson<PartialSpec>(join(this.stagingDir, jobId, 'partial.json'));
  }

  /** Drop the preview snapshot without touching the rest of staging (e.g. the
   *  photo), so a retry doesn't surface last run's sprites/music. */
  clearPartial(jobId: string): void {
    rmSync(join(this.stagingDir, jobId, 'partial.json'), { force: true });
  }

  /**
   * Append a parsed, otherwise-unmodified model stage response. Repeated
   * writes for a stage create revisions rather than overwriting the response
   * that led to a repair or regeneration.
   */
  writeRawStageCheckpoint<T>(
    jobId: string,
    attempt: number,
    stage: RawStageName,
    document: T,
    restoredFrom?: number,
  ): RawStageCheckpoint<T> {
    const dir = this.rawCheckpointAttemptDir(jobId, attempt);
    const revision = this.rawCheckpointRevisions(dir, stage).at(-1)?.revision ?? -1;
    const checkpoint: RawStageCheckpoint<T> = {
      jobId,
      attempt,
      stage,
      revision: revision + 1,
      at: nowIso(),
      ...(restoredFrom !== undefined ? { restoredFrom } : {}),
      document,
    };
    const json = JSON.stringify(checkpoint, null, 2);
    if (json === undefined) throw new TypeError('raw stage checkpoint must be JSON-serializable');
    atomicWriteFile(join(dir, rawCheckpointFilename(stage, checkpoint.revision)), `${json}\n`);
    return checkpoint;
  }

  /** Read one revision, or the newest revision when omitted. */
  readRawStageCheckpoint<T = unknown>(
    jobId: string,
    attempt: number,
    stage: RawStageName,
    revision?: number,
  ): RawStageCheckpoint<T> | null {
    const dir = this.rawCheckpointAttemptDir(jobId, attempt, false);
    if (!dir) return null;
    const selected =
      revision === undefined
        ? this.rawCheckpointRevisions(dir, stage).at(-1)
        : { revision, filename: rawCheckpointFilename(stage, revision) };
    if (!selected) return null;
    return readJson<RawStageCheckpoint<T>>(join(dir, selected.filename));
  }

  /** Persist the canonical spec after every validation and repair gate passes. */
  writeValidatedSpecCheckpoint<TDesign>(
    jobId: string,
    attempt: number,
    checkpoint: Omit<ValidatedSpecCheckpoint<TDesign>, 'jobId' | 'attempt' | 'at'>,
  ): ValidatedSpecCheckpoint<TDesign> {
    const stored: ValidatedSpecCheckpoint<TDesign> = {
      jobId,
      attempt,
      at: nowIso(),
      ...checkpoint,
    };
    const json = JSON.stringify(stored, null, 2);
    if (json === undefined) {
      throw new TypeError('validated spec checkpoint must be JSON-serializable');
    }
    atomicWriteFile(
      join(this.rawCheckpointAttemptDir(jobId, attempt), 'validated-spec.json'),
      `${json}\n`,
    );
    return stored;
  }

  readValidatedSpecCheckpoint<TDesign = unknown>(
    jobId: string,
    attempt: number,
  ): ValidatedSpecCheckpoint<TDesign> | null {
    const dir = this.rawCheckpointAttemptDir(jobId, attempt, false);
    if (!dir) return null;
    return readJson<ValidatedSpecCheckpoint<TDesign>>(join(dir, 'validated-spec.json'));
  }

  /** All raw responses for an attempt, ordered by write time. */
  listRawStageCheckpoints(jobId: string, attempt: number): RawStageCheckpoint[] {
    const dir = this.rawCheckpointAttemptDir(jobId, attempt, false);
    if (!dir) return [];
    const checkpoints: RawStageCheckpoint[] = [];
    for (const stage of RAW_STAGE_NAMES) {
      for (const item of this.rawCheckpointRevisions(dir, stage)) {
        const checkpoint = readJson<RawStageCheckpoint>(join(dir, item.filename));
        if (checkpoint) checkpoints.push(checkpoint);
      }
    }
    return checkpoints.sort((a, b) => a.at.localeCompare(b.at));
  }

  private rawCheckpointAttemptDir(jobId: string, attempt: number): string;
  private rawCheckpointAttemptDir(jobId: string, attempt: number, create: true): string;
  private rawCheckpointAttemptDir(jobId: string, attempt: number, create: false): string | null;
  private rawCheckpointAttemptDir(jobId: string, attempt: number, create = true): string | null {
    assertSafeCheckpointJobId(jobId);
    assertCheckpointAttempt(attempt);
    const dir = join(this.checkpointsDir, jobId, `attempt-${attempt}`);
    if (create) return ensureDir(dir);
    return existsSync(dir) ? dir : null;
  }

  private rawCheckpointRevisions(
    dir: string,
    stage: RawStageName,
  ): { revision: number; filename: string }[] {
    assertRawStageName(stage);
    const pattern = new RegExp(`^${stage}-(\\d+)\\.json$`);
    return readdirSync(dir)
      .map((filename) => {
        const match = pattern.exec(filename);
        return match ? { revision: Number(match[1]), filename } : null;
      })
      .filter((item): item is { revision: number; filename: string } => item !== null)
      .sort((a, b) => a.revision - b.revision);
  }

  /**
   * Atomic publish: staging/<jobId> (which must contain game.json + meta.json +
   * assets/) becomes games/<gameId>. The raw photo is deleted first — it never
   * reaches the published game dir. Retry-only generated references remain in
   * staging through the atomic rename, then are scrubbed from published output.
   */
  publish(jobId: string, gameId: string): void {
    const staging = join(this.stagingDir, jobId);
    // The platformer2 hero roles may only ever be published in a platformer2 game.
    const archetype = readJson<{ archetype?: unknown }>(join(staging, 'game.json'))?.archetype;
    const misplaced = gameAssetsArchetypeProblem(join(staging, 'assets'), String(archetype));
    if (misplaced) throw new Error(misplaced);
    rmSync(join(staging, 'photo.jpg'), { force: true });
    rmSync(join(staging, 'audio.webm'), { force: true });
    const target = this.gameDir(gameId);
    rmSync(target, { recursive: true, force: true });
    renameSync(staging, target);
    for (const filename of [
      ...PRIVATE_GENERATED_ASSET_FILENAMES,
      ...PRIVATE_MOTION_OUTCOME_FILENAMES,
    ]) {
      for (const privatePath of [
        join(target, 'assets', filename),
        join(target, 'assets', `${filename}.json`),
      ]) {
        try {
          rmSync(privatePath, { force: true });
        } catch (error) {
          // Publishing has already completed atomically. Do not turn a ready
          // game into a failed retry with no staging directory; these dotfiles
          // are also excluded from the generated-asset serving allowlist.
          console.warn(`could not scrub private generated asset ${filename}:`, error);
        }
      }
    }
  }

  /**
   * Publish a COPY of staging/<jobId> as games/<gameId> and leave staging in
   * place, so a job can keep painting after its game is playable (platformer2
   * "open early") and call this again as more art lands. Same checks and the
   * same private-file rules as `publish`. The copy is built beside staging
   * and swapped in with two renames, so the stored game is always one whole
   * snapshot; a game folder that is already there is replaced.
   *
   * `linkAssets`: share the asset files with staging instead of writing them
   * to disk again. Only for a staging folder whose assets are replaced whole
   * (renamed into place), never written over.
   */
  publishCopy(jobId: string, gameId: string, options: { linkAssets?: boolean } = {}): void {
    const staging = join(this.stagingDir, jobId);
    const archetype = readJson<{ archetype?: unknown }>(join(staging, 'game.json'))?.archetype;
    const misplaced = gameAssetsArchetypeProblem(join(staging, 'assets'), String(archetype));
    if (misplaced) throw new Error(misplaced);
    const next = join(this.stagingDir, `${jobId}.next`);
    const previous = join(this.stagingDir, `${jobId}.previous`);
    rmSync(next, { recursive: true, force: true });
    rmSync(previous, { recursive: true, force: true });
    const leftOut = new Set([
      join(staging, 'photo.jpg'),
      join(staging, 'audio.webm'),
      join(staging, 'partial.json'),
      ...[...PRIVATE_GENERATED_ASSET_FILENAMES, ...PRIVATE_MOTION_OUTCOME_FILENAMES].flatMap(
        (filename) => [
          join(staging, 'assets', filename),
          join(staging, 'assets', `${filename}.json`),
        ],
      ),
    ]);
    const assets = join(staging, 'assets');
    cpSync(staging, next, {
      recursive: true,
      filter: (source, target) => {
        if (leftOut.has(source)) return false;
        if (
          !options.linkAssets ||
          dirname(source) !== assets ||
          basename(source) === GAME_ASSET_MANIFEST_FILE
        )
          return true;
        try {
          linkSync(source, target);
          return false;
        } catch {
          // A file system without links: copied like the rest.
          return true;
        }
      },
    });
    const target = this.gameDir(gameId);
    if (existsSync(target)) renameSync(target, previous);
    renameSync(next, target);
    rmSync(previous, { recursive: true, force: true });
  }

  discardStaging(jobId: string): void {
    rmSync(join(this.stagingDir, jobId), { recursive: true, force: true });
  }

  deleteGame(gameId: string): void {
    rmSync(this.gameDir(gameId), { recursive: true, force: true });
  }

  /**
   * Cover art for library cards (server-side pixel data, no canvas): hero,
   * boss, and the game's most distinctive enemy — custom sprites first, since
   * they're unique to this game.
   */
  coverFor(spec: GameSpec, gameId?: string): CoverData {
    const resolve = (ref: string | undefined): SpriteData | null => {
      if (!ref) return null;
      const [kind, id] = ref.split(':', 2);
      if (kind === 'custom' && id) return spec.sprites.custom[id] ?? null;
      if (kind === 'lib' && id) return LIBRARY[id]?.frames[0] ?? null;
      return null;
    };
    const heroRef = spec.sprites.assign['hero'] ?? '';
    const others = Object.entries(spec.sprites.assign).filter(
      ([role]) => role !== 'hero' && role !== 'boss',
    );
    const showcase = others.find(([, ref]) => ref.startsWith('custom:')) ?? others[0];
    const hasLikeness = gameId
      ? existsSync(join(this.gameDir(gameId), 'assets', 'head12.png'))
      : false;
    const hasKeyArt = gameId
      ? existsSync(join(this.gameDir(gameId), 'assets', GENERATED_GAME_ASSET_FILES.keyArt))
      : false;
    return {
      palette: spec.palette,
      hero: resolve(heroRef),
      heroRef,
      enemy: resolve(showcase?.[1]),
      boss: resolve(spec.sprites.assign['boss']),
      hasLikeness,
      hasKeyArt,
    };
  }
}

export const RAW_STAGE_NAMES = ['design', 'levels', 'entities', 'music'] as const;
export type RawStageName = (typeof RAW_STAGE_NAMES)[number];

export interface RawStageCheckpoint<T = unknown> {
  jobId: string;
  attempt: number;
  stage: RawStageName;
  /** Zero-based revision within this job attempt and stage. */
  revision: number;
  at: string;
  /** Earlier attempt a retry copied this revision from. */
  restoredFrom?: number;
  document: T;
}

export interface ValidatedSpecCheckpoint<TDesign = unknown> {
  jobId: string;
  attempt: number;
  at: string;
  engineVersion: string;
  specVersion: number;
  archetypeVersion: string;
  design: TDesign;
  spec: GameSpec;
}

function rawCheckpointFilename(stage: RawStageName, revision: number): string {
  if (!Number.isInteger(revision) || revision < 0)
    throw new RangeError('checkpoint revision must be >= 0');
  return `${stage}-${String(revision).padStart(3, '0')}.json`;
}

function assertSafeCheckpointJobId(jobId: string): void {
  if (!/^[A-Za-z0-9_-]+$/.test(jobId)) throw new TypeError('invalid checkpoint job id');
}

function assertCheckpointAttempt(attempt: number): void {
  if (!Number.isInteger(attempt) || attempt < 1)
    throw new RangeError('checkpoint attempt must be >= 1');
}

function assertRawStageName(stage: string): asserts stage is RawStageName {
  if (!(RAW_STAGE_NAMES as readonly string[]).includes(stage)) {
    throw new TypeError(`invalid raw checkpoint stage: ${stage}`);
  }
}

const REQUIRED_FIGHTER_GOLDEN_ASSETS = [
  'fighterPlayerAtlas',
  'fighterOpponent1Atlas',
  'fighterOpponent2Atlas',
  'fighterOpponent3Atlas',
  'fighterBossAtlas',
] as const satisfies readonly GeneratedGameAssetRole[];

/** Whether the installed art is the source's: the same list of files, each as
 * long as the source's. This runs at every start, over about 67 MB of built-in
 * art that a Pi 3 would take seconds to read, so the bytes themselves are
 * checked where they matter: the source's before they are copied, and a file's
 * each time it is served. */
function goldenAssetsMatch(sourceAssets: string, storedAssets: string): boolean {
  const sourceManifest = readGameAssetManifest(sourceAssets);
  const storedManifest = readGameAssetManifest(storedAssets);
  if (!sourceManifest) return storedManifest === null;
  if (!storedManifest || JSON.stringify(storedManifest) !== JSON.stringify(sourceManifest)) {
    return false;
  }
  const size = (dir: string, filename: string) =>
    statSync(join(dir, filename), { throwIfNoEntry: false })?.size;
  return sourceManifest.assets.every(({ filename }) => {
    const stored = size(storedAssets, filename);
    return stored !== undefined && stored === size(sourceAssets, filename);
  });
}

/** Whether every file a source game's manifest lists is there and whole (a
 * game may also have no art of its own). */
function sourceAssetsWhole(sourceAssets: string): boolean {
  if (!existsSync(sourceAssets)) return true;
  const manifest = readGameAssetManifest(sourceAssets);
  return (
    !!manifest && manifest.assets.every(({ role }) => generatedAssetForRole(sourceAssets, role))
  );
}

/** Install the games of one source folder, `<id>.json` with its art beside it
 * as `<id>.assets/`, and return their ids. An installed game always matches
 * its source; a player's game that shares an id is never touched. */
function installSourceGames(
  sourceDir: string,
  files: GameFiles,
  db: Db,
  archetypeVersions: Record<string, string>,
): string[] {
  if (!existsSync(sourceDir)) return [];
  const ids: string[] = [];
  for (const file of readdirSync(sourceDir).sort()) {
    if (!file.endsWith('.json')) continue;
    const id = file.replace(/\.json$/, '');
    const srcPath = join(sourceDir, file);
    const spec = readJson<GameSpec>(srcPath);
    if (!spec) {
      ids.push(id); // a damaged source file: whatever is installed stays
      continue;
    }
    const existing = db.getGame(id);
    const sourceAssets = join(sourceDir, `${id}.assets`);
    if (
      spec.archetype === 'fighter' &&
      !REQUIRED_FIGHTER_GOLDEN_ASSETS.every((role) => generatedAssetForRole(sourceAssets, role))
    ) {
      // A Fighter spec without its complete integrity-checked roster is useful
      // as a fixture, but must never be published as a playable golden.
      if (existing?.golden) {
        files.deleteGame(id);
        db.deleteGame(id);
      }
      continue;
    }
    ids.push(id);
    if (existing) {
      // Built-in games must always match their source file. Skip only if the
      // stored copy is the same; otherwise fall through to RE-SEED (the source
      // was edited, e.g. an archetype's level format changed).
      if (!existing.golden) continue; // never touch a user game that shares the id
      const storedPath = join(files.gameDir(id), 'game.json');
      try {
        if (
          existsSync(storedPath) &&
          readFileSync(storedPath, 'utf8') === readFileSync(srcPath, 'utf8') &&
          goldenAssetsMatch(sourceAssets, join(files.gameDir(id), 'assets'))
        )
          continue;
      } catch {
        continue;
      }
    }
    if (!sourceAssetsWhole(sourceAssets)) {
      console.warn(`Built-in game ${id} was not installed: its art is damaged or incomplete.`);
      continue;
    }
    const dir = files.gameDir(id);
    const assetsDir = join(dir, 'assets');
    try {
      rmSync(assetsDir, { recursive: true, force: true });
      ensureDir(assetsDir);
      if (existsSync(sourceAssets)) cpSync(sourceAssets, assetsDir, { recursive: true });
      cpSync(srcPath, join(dir, 'game.json'));
    } catch (error) {
      // A full disk must not keep the cabinet from starting. The next start tries again.
      console.warn(`Built-in game ${id} was not installed: ${(error as Error).message}`);
      files.deleteGame(id);
      db.deleteGame(id);
      continue;
    }
    const meta: GameMetaFile = {
      id,
      status: 'ready',
      createdAt: existing?.createdAt ?? nowIso(),
      archetype: spec.archetype,
      seed: spec.seed,
      engineVersion: ENGINE_VERSION,
      archetypeVersion: archetypeVersions[spec.archetype] ?? '1.0.0',
      specVersion: spec.specVersion,
      title: spec.meta.title,
      tagline: spec.meta.tagline,
      sourcePrompt: 'Built-in golden game',
      sourceKind: 'preset',
      hadPhoto: false,
      model: 'hand-authored',
      provider: 'none',
      costUsd: 0,
      costBreakdown: [],
      priceSnapshot: {},
      golden: true,
    };
    files.writeMeta(id, meta);
    db.upsertGame({
      id,
      title: spec.meta.title,
      tagline: spec.meta.tagline,
      archetype: spec.archetype,
      status: 'ready',
      createdAt: meta.createdAt,
      golden: true,
      jobId: null,
      costUsd: 0,
      cover: files.coverFor(spec, id),
      failure: null,
      engineVersion: ENGINE_VERSION,
      archetypeVersion: meta.archetypeVersion,
    });
  }
  return ids;
}

const generationDir = (name: string) => join(repoRoot(), 'packages', 'generation', name);

/** Install the example games (packages/generation/golden): one game of each
 * type as it was first made, which the prompts, the mock provider, the tests
 * and the dev pages use. No kiosk installs them. */
export function seedGoldenGames(
  files: GameFiles,
  db: Db,
  archetypeVersions: Record<string, string>,
): string[] {
  return installSourceGames(generationDir('golden'), files, db, archetypeVersions);
}

/**
 * Install the built-in games every kiosk ships with
 * (packages/generation/built-ins) and take away the ones it shipped with
 * before, scores and all. `examples` keeps the example games installed too
 * (SPARKADE_EXAMPLE_GAMES=1), for the dev pages and the browser tests. Only
 * games this function's own installs marked as built in are ever taken away.
 */
export function seedBuiltInGames(
  files: GameFiles,
  db: Db,
  archetypeVersions: Record<string, string>,
  {
    examples = false,
    source = generationDir('built-ins'),
  }: { examples?: boolean; /** Another source folder, for tests. */ source?: string } = {},
): void {
  const kept = new Set(installSourceGames(source, files, db, archetypeVersions));
  // With none of them installed (no source folder, a full disk) the games that
  // are there are all a player has: leave them.
  if (![...kept].some((id) => db.getGame(id)?.golden)) return;
  if (examples) for (const id of seedGoldenGames(files, db, archetypeVersions)) kept.add(id);
  const builtIn = new Set(
    db
      .listGames()
      .filter((row) => row.golden)
      .map((row) => row.id),
  );
  // One whose row was lost would come back from its folder (reconcileGames).
  if (existsSync(files.gamesDir))
    for (const entry of readdirSync(files.gamesDir, { withFileTypes: true }))
      if (entry.isDirectory() && !db.getGame(entry.name) && files.readMeta(entry.name)?.golden)
        builtIn.add(entry.name);
  for (const id of builtIn) {
    if (kept.has(id)) continue;
    files.deleteGame(id);
    db.deleteGame(id);
  }
}

/**
 * Boot reconciliation: index every valid on-disk game the DB doesn't know,
 * drop DB rows whose files vanished, and flag engine/archetype major-version
 * mismatches as needs-migration instead of silently reinterpreting old games.
 */
export function reconcileGames(files: GameFiles, db: Db): void {
  const onDisk = new Set(
    existsSync(files.gamesDir)
      ? readdirSync(files.gamesDir, { withFileTypes: true })
          .filter((d) => d.isDirectory())
          .map((d) => d.name)
      : [],
  );

  for (const row of db.listGames()) {
    if ((row.status === 'ready' || row.status === 'needs-migration') && !onDisk.has(row.id)) {
      db.deleteGame(row.id);
    }
  }

  for (const id of onDisk) {
    const meta = files.readMeta(id);
    const spec = files.readSpec(id);
    if (!meta || !spec) continue; // half-written dirs are never publishable (publish is atomic)
    const majorOf = (v: string) => v.split('.')[0] ?? '0';
    const incompatible =
      majorOf(meta.engineVersion) !== majorOf(ENGINE_VERSION) ||
      meta.specVersion !== spec.specVersion;
    const existing = db.getGame(id);
    const status = incompatible ? 'needs-migration' : (existing?.status ?? 'ready');
    const row: GameRow = {
      id,
      title: meta.title,
      tagline: meta.tagline,
      archetype: meta.archetype,
      status: status === 'queued' || status === 'generating' ? 'ready' : status,
      createdAt: meta.createdAt,
      golden: meta.golden ?? false,
      jobId: existing?.jobId ?? null,
      costUsd: meta.costUsd,
      cover: files.coverFor(spec, id),
      failure: existing?.failure ?? null,
      engineVersion: meta.engineVersion,
      archetypeVersion: meta.archetypeVersion,
    };
    db.upsertGame(row);
    if (incompatible && existing?.status !== 'needs-migration') {
      db.setGameStatus(id, 'needs-migration');
    }
  }

  // Staging dirs belonging to no live job get cleaned by the runner at boot.
}

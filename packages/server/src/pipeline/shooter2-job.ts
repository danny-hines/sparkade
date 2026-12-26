// A V2 vertical shooter's own part of a generation job: its world, its
// paintings and its music, made beside the shooter it is designed as and
// stored with the game's assets. The job (runner.ts) lends what a job has: a
// text model, the ledger, the build screen, a place in the image queue, and,
// on a cloud host, that host's paid steps.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  SHOOTER2_ART_ROLE,
  SHOOTER2_BOSS_ROLES,
  SHOOTER2_MUSIC_ROLES,
  SHOOTER2_MUSIC_TRACKS,
  shooter2GroundRoles,
  type DesignDoc,
  type GeneratedGameAssetRole,
  type Shooter2MusicTrack,
} from '@sparkade/shared';
import type { StoryArtRole } from '../assets/game-art';
import { generatedAssetForRole, type GameAssetWorkspace } from '../assets/manifest';
import { ProviderNetworkError } from '../providers/base';
import { FAL_MUSIC_API_KEY_ENV, falMusicKey } from '../providers/fal-music';
import { editImageWithRetries, type ImageEditModel } from '../providers/image-edit';
import { ArtifactCache } from './artifact-cache';
import type { DurablePipelineCalls } from './durable';
import { settleAll } from './parallel';
import { makeMusicTrack, type MadeMusicTrack, type MusicTrackAttempt } from './platformer2-music';
import { SHOOTER2_MUSIC_PROMPT_VERSION, levelTracks, shooter2MusicAsk } from './shooter2-music';
import {
  mockShooter2Painting,
  paintShooter2,
  shooter2Manifest,
  type PaintAsk,
  type Shooter2Kit,
  type Shooter2Paintings,
} from './shooter2-paint';
import { SHOOTER2_ART_VERSION } from './shooter2-prompts';
import { SHOOTER2_ARCHETYPE } from './shooter2-settings';
import {
  SHOOTER2_WORLD_SCHEMA,
  SHOOTER2_WORLD_VERSION,
  settledWorld,
  shooter2WorldPrompt,
  worldFromDesign,
  type Shooter2World,
} from './shooter2-world';

const MOCK_PAINTER = 'mock-image-edit';

/** One line of the job's ledger. */
export interface Shooter2Usage {
  stage: string;
  model: string;
  provider: string;
  costUsd: number | null;
  failed: boolean;
  requestId?: string;
}

export interface Shooter2Job {
  design: DesignDoc;
  painter: ImageEditModel;
  /** Recorded music is wanted. */
  music: boolean;
  mock: boolean;
  /** Mock mode only: how long a painting takes (SPARKADE_MOCK_IMAGE_DELAY). */
  mockDelay?(role: string): Promise<void>;
  durable?: DurablePipelineCalls;
  signal: AbortSignal;
  timeoutMs?: number;
  maxRetries: number;
  workspace: GameAssetWorkspace;
  /** What each step made, kept for a retry or a cloud job's next pass. */
  cacheDir: string;
  /** Where refused paintings are put, to look at afterwards. */
  refusedDir?: string;
  /** The text model's answer to the world prompt. */
  describe(prompt: {
    system: string;
    user: string;
    jsonSchema: Record<string, unknown>;
  }): Promise<unknown>;
  /** Runs a local paid call in the image queue. */
  slot<T>(call: () => Promise<T>): Promise<T>;
  /** Shows that the network is down, and waits a while. */
  waitForNetwork(): Promise<void>;
  usage(row: Shooter2Usage): void;
  note(message: string): void;
  /** Rethrows what must end the branch (see `Shooter2Kit.rethrow`). */
  rethrow(error: unknown): void;
}

export interface Shooter2Work {
  world: Promise<Shooter2World>;
  /** The ship as it flies, cut out (PNG): what the cover shows. */
  ship: Promise<Buffer>;
  /** A story card of the ship and the flagship as they fly, stored under
   * `assetRole`; null when it could not be painted. */
  card(
    role: StoryArtRole,
    assetRole: GeneratedGameAssetRole,
    pilot: Buffer | null,
  ): Promise<Buffer | null>;
  /** Every painting is stored, with the file the game reads them by. */
  painted: Promise<void>;
  /** The recorded music is stored, as far as it could be made. */
  music: Promise<void>;
}

/** Starts all of it. Nothing here goes unhandled while nobody waits for it. */
export function startShooter2(job: Shooter2Job): Shooter2Work {
  const cache = new ArtifactCache(job.cacheDir);
  const world = describeWorld(job, cache);
  const paintings = world.then((made) => paintShooter2(paintKit(job, cache, made)));
  const work = {
    world,
    ship: paintings.then(async ({ ship }) => (await ship).picture),
    painted: paintings.then((made) => storePaintings(job, made)),
    music: job.music ? world.then((made) => recordMusic(job, made)) : Promise.resolve(),
  };
  for (const part of Object.values(work)) (part as Promise<unknown>).catch(() => {});
  return {
    ...work,
    card: async (role, assetRole, pilot) => {
      const card = await (await paintings).card(role, pilot);
      if (card) await store(job, [assetRole], [card]);
      return card;
    },
  };
}

function store(
  job: Shooter2Job,
  roles: readonly GeneratedGameAssetRole[],
  files: readonly Buffer[],
): Promise<void> {
  return job.workspace.storeShooter2(
    SHOOTER2_ARCHETYPE,
    files.map((bytes, n) => ({ role: roles[n]!, bytes })),
    { model: job.mock ? MOCK_PAINTER : job.painter.model, promptVersion: SHOOTER2_ART_VERSION },
  );
}

function describeWorld(job: Shooter2Job, cache: ArtifactCache): Promise<Shooter2World> {
  const { design } = job;
  return cache
    .getOrCompute<Shooter2World | null>(
      JSON.stringify([SHOOTER2_WORLD_VERSION, design]),
      async () => {
        try {
          const answer = await job.describe({
            ...shooter2WorldPrompt(design),
            jsonSchema: SHOOTER2_WORLD_SCHEMA,
          });
          return settledWorld(answer, design);
        } catch (error) {
          job.rethrow(error);
          job.note('The world could not be described in detail: it is painted from the design');
          return null;
        }
      },
    )
    .then((made) => made ?? worldFromDesign(design));
}

function paintKit(job: Shooter2Job, cache: ArtifactCache, world: Shooter2World): Shooter2Kit {
  const { painter, mock } = job;
  const usage = (
    { role }: PaintAsk,
    answer: { costUsd: number | null; failed: boolean; requestId?: string },
  ) =>
    job.usage({
      stage: `image:${role}`,
      model: mock ? MOCK_PAINTER : painter.model,
      provider: mock ? 'mock' : `${painter.provider}-image`,
      ...answer,
    });
  // A cloud job's paintings are its host's step.
  const durableEdit = job.durable?.imageEdit?.bind(job.durable);
  const paint = async (ask: PaintAsk): Promise<Buffer> => {
    const { role, prompt, width, height, image, references } = ask;
    const request = {
      prompt,
      ...(image ? { image } : {}),
      width,
      height,
      ...(references ? { references } : {}),
    };
    if (job.durable) {
      if (!durableEdit) throw new Error('This host has no painter');
      const answer = await durableEdit({ role, model: painter.id, ...request });
      usage(ask, {
        costUsd: mock ? 0 : answer.costUsd,
        failed: false,
        requestId: (answer as { durableRequestId?: string }).durableRequestId,
      });
      return answer.image;
    }
    if (mock) {
      await job.mockDelay?.(role);
      usage(ask, { costUsd: 0, failed: false });
      const painting = await mockShooter2Painting(role, image);
      if (!painting) throw new Error(`The mock painter has no picture for ${role}`);
      return painting;
    }
    for (;;) {
      try {
        return await editImageWithRetries(painter, request, {
          signal: job.signal,
          maxRetries: job.maxRetries,
          ...(job.timeoutMs ? { timeoutMs: job.timeoutMs } : {}),
          slot: job.slot,
          onAttempt: (attempt) => usage(ask, attempt),
        });
      } catch (error) {
        if (!(error instanceof ProviderNetworkError) || job.signal.aborted) throw error;
        await job.waitForNetwork();
      }
    }
  };
  return {
    world,
    model: mock ? MOCK_PAINTER : painter.id,
    paint: async (ask) => {
      try {
        return await paint(ask);
      } catch (error) {
        job.rethrow(error);
        console.warn(`the painting ${ask.role} failed:`, error);
        throw error;
      }
    },
    cache,
    rethrow: job.rethrow,
    note: job.note,
    refused: (ask, painting, reason) => {
      if (!job.refusedDir) return;
      try {
        mkdirSync(job.refusedDir, { recursive: true });
        writeFileSync(join(job.refusedDir, `${ask.role}.png`), painting);
        writeFileSync(join(job.refusedDir, `${ask.role}.txt`), `${reason}\n`);
      } catch {
        /* best-effort evidence */
      }
    },
  };
}

/** Each part is stored as it is done, so the build screen can show it; the
 * file the game reads them by comes last. */
async function storePaintings(job: Shooter2Job, paintings: Shooter2Paintings): Promise<void> {
  const stored = async <T>(
    made: Promise<T>,
    roles: readonly GeneratedGameAssetRole[],
    files: (made: T) => readonly Buffer[],
  ): Promise<T> => {
    const value = await made;
    const pictures = files(value);
    if (pictures.length) await store(job, roles, pictures);
    return value;
  };
  const { grounds } = paintings;
  const ground = (place: keyof typeof grounds, name: 'Level1' | 'Level2' | 'Level3' | 'Boss') =>
    stored(grounds[place], shooter2GroundRoles(name), (made) => made?.pieces ?? []);
  const [roll, cast, boss, level1, level2, level3, bossGround] = await settleAll([
    stored(paintings.roll, ['shooter2Roll'], (made) => [made.webp]),
    stored(paintings.cast, ['shooter2Cast'], (made) => [made.webp]),
    stored(paintings.boss, SHOOTER2_BOSS_ROLES, (made) => made.webps),
    ground('level1', 'Level1'),
    ground('level2', 'Level2'),
    ground('level3', 'Level3'),
    ground('boss', 'Boss'),
    // First of all of them: the player sees their ship while its roll is still
    // being painted.
    stored(paintings.ship, ['shooter2Ship'], (made) => [made.standing]),
  ] as const);
  const manifest = shooter2Manifest(roll, cast, boss, { level1, level2, level3, boss: bossGround });
  await store(job, [SHOOTER2_ART_ROLE], [Buffer.from(JSON.stringify(manifest))]);
}

/** A theme for each level and one for the boss. A track that cannot be made
 * leaves that song playing from the notes written into the game. */
async function recordMusic(job: Shooter2Job, { music }: Shooter2World): Promise<void> {
  const { mock, durable } = job;
  const durableMusic = durable?.music?.bind(durable);
  if (durable ? !durableMusic : !mock && !falMusicKey()) {
    job.note(
      durable
        ? 'No recorded music: this host makes none, so this game plays its composed music'
        : `No recorded music: ${FAL_MUSIC_API_KEY_ENV} is not set, so this game plays its composed music`,
    );
    return;
  }
  const { workspace } = job;
  const make = async (track: Shooter2MusicTrack): Promise<MadeMusicTrack | null> => {
    const ask = shooter2MusicAsk(music, track, mock);
    // The cloud step that answered the latest clip, for its usage row.
    let requestId: string | undefined;
    const usage = (attempt: MusicTrackAttempt) => {
      // A cloud call that failed outright is in the host's ledger already; a
      // replayed pass must not add it again.
      if (durableMusic && !requestId) return;
      job.usage({
        stage: `music-track:${track}`,
        model: attempt.model,
        provider: mock ? 'mock' : 'fal',
        costUsd: attempt.costUsd,
        failed: attempt.failed,
        ...(requestId ? { requestId } : {}),
      });
    };
    try {
      const made = await makeMusicTrack({
        ask,
        mock,
        signal: job.signal,
        onAttempt: usage,
        ...(durableMusic
          ? {
              generate: async (prompt: string, seconds: number) => {
                requestId = undefined;
                const clip = await durableMusic({ role: track, model: ask.model, prompt, seconds });
                requestId = (clip as { durableRequestId?: string }).durableRequestId;
                return clip.audio;
              },
            }
          : {}),
      });
      if (!made) job.note(`No recorded music for ${track}: it plays its composed music`);
      return made;
    } catch (error) {
      job.rethrow(error);
      console.warn(`could not make the recorded music of ${track}:`, error);
      return null;
    }
  };
  // Levelled to one another, so they are stored together: all of them are
  // there, or the ones there are levelled again with the missing ones.
  const kept = (track: Shooter2MusicTrack): Buffer | null => {
    const entry = generatedAssetForRole(workspace.dir, SHOOTER2_MUSIC_ROLES[track]);
    return entry?.promptVersion === SHOOTER2_MUSIC_PROMPT_VERSION &&
      entry.promptSha256 === shooter2MusicAsk(music, track, mock).promptSha256
      ? readFileSync(join(workspace.dir, entry.filename))
      : null;
  };
  const before = SHOOTER2_MUSIC_TRACKS.map(kept);
  if (before.every((wav) => wav !== null)) return;
  const made = await settleAll(
    SHOOTER2_MUSIC_TRACKS.map(async (track, n) => ({
      track,
      wav: before[n] ?? (await make(track))?.wav,
    })),
  );
  const heard = made.flatMap(({ track, wav }) => (wav ? [{ track, wav }] : []));
  for (const { track, wav } of levelTracks(heard)) {
    const { model, promptSha256 } = shooter2MusicAsk(music, track, mock);
    await workspace.storeShooter2Music(SHOOTER2_ARCHETYPE, track, {
      wav,
      model,
      promptVersion: SHOOTER2_MUSIC_PROMPT_VERSION,
      promptSha256,
    });
  }
}

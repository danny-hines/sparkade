// A painted V2 game's own part of a generation job: its world, its
// paintings and its music, made beside the game it is designed as and stored
// with that game's assets. The job (runner.ts) lends what a job has: a text
// model, the ledger, the build screen, a place in the image queue, and, on a
// cloud host, that host's paid steps. What is described and painted is the game
// type's (`PaintedGame`: shooter2-job.ts, hshooter2-job.ts, fighter2-job.ts,
// racing2-job.ts, adventure2-job.ts).
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  SHOOTER2_MUSIC_TRACKS,
  type DesignDoc,
  type DevArchetypeId,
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
import type { PaintAsk, PaintKit } from './painting';
import {
  SHOOTER2_MUSIC_PROMPT_VERSION,
  levelTracks,
  shooter2MusicAsk,
  type MusicFor,
} from './shooter2-music';

const MOCK_PAINTER = 'mock-image-edit';

/** What every such game's world has, whatever else is in it. */
export interface PaintedWorld {
  music: Record<Shooter2MusicTrack, { mood: string; bpm: number; key: string }>;
}

/** `early`: a first version, which the finished one replaces. */
export type PaintedStore = (
  roles: readonly GeneratedGameAssetRole[],
  files: readonly Buffer[],
  how?: { early?: boolean },
) => Promise<void>;

/** One of the painted game types. */
export interface PaintedGame<World extends PaintedWorld, Paintings extends Painted> {
  archetype: DevArchetypeId;
  /** What kind of game it is, for the composer. */
  musicFor: MusicFor;
  musicRoles: Readonly<Record<Shooter2MusicTrack, GeneratedGameAssetRole>>;
  /** The player flies something, which the cover and the job's other pictures show. */
  hasShip: boolean;
  artVersion: string;
  worldVersion: string;
  worldSchema: Record<string, unknown>;
  /** `photo`: the player's is there, and says what is above the neck. */
  worldPrompt(design: DesignDoc, photo: boolean): { system: string; user: string };
  /** The text model's answer, with whatever it lacks filled from the design. */
  settledWorld(answer: unknown, design: DesignDoc): World;
  worldFromDesign(design: DesignDoc): World;
  paint(kit: PaintKit<World>): Paintings;
  /** For a game that is opened before it is finished: how soon a cloud job works
   * on the answer to a step, by its role: on those of turn 0, which the game is
   * opened with, before all others (`DurablePipelineCalls.takesTurns`). */
  turn?(role: string): number;
  /** The mock provider's answer to one of its paintings, by the call's role. */
  mockPainting(role: string, image?: Buffer, prompt?: string): Promise<Buffer | null>;
  /** Stores each part as it is done, so the build screen can show it; the file
   * the game reads them by comes last. `has`: whether there is a file for that
   * role already, from a try or a cloud job's pass before this one.
   * `inPasses`: see `PaintKit.inPasses`. */
  store(
    paintings: Paintings,
    store: PaintedStore,
    has: (role: GeneratedGameAssetRole) => boolean,
    inPasses?: boolean,
  ): Promise<void>;
}

/** What the rest of the job needs of a game's paintings. */
export interface Painted {
  /** The ship as it flies, cut out (PNG), in a game that has one. */
  ship?: Promise<{ picture: Buffer }>;
  /** The game's cover, or null: for a game whose cover is a painting of its
   * own and not the usual one. */
  cover?(): Promise<Buffer | null>;
  /** A story card, at the size the game draws it, or null. `pilot`: the
   * game's cover, for a game whose pilot is the player. */
  card(role: StoryArtRole, pilot: Buffer | null): Promise<Buffer | null>;
  /** The player's portrait as the cards show it, and after a defeat (PNG), or
   * null: for a game that has them of its own and not from the usual painter. */
  portrait?(mood: PortraitMood): Promise<Buffer | null>;
}
export type PortraitMood = 'calm' | 'sad';

/** One line of the job's ledger. */
export interface PaintedUsage {
  stage: string;
  model: string;
  provider: string;
  costUsd: number | null;
  failed: boolean;
  requestId?: string;
}

export interface PaintedJob {
  design: DesignDoc;
  /** The player's photo, when there is one. */
  photo?: Buffer;
  painter: ImageEditModel;
  /** Recorded music is wanted. */
  music: boolean;
  /** The game is played before all of it is made: the first level's track is
   * stored without waiting for one that has to be recorded again. */
  openEarly?: boolean;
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
  /** Where a cloud job's next pass finds which paintings were not used. */
  refusalsDir?: string;
  /** Where refused paintings are put, to look at afterwards. */
  refusedDir?: string;
  /** The text model's answer to the world prompt. */
  describe(prompt: {
    system: string;
    user: string;
    jsonSchema: Record<string, unknown>;
  }): Promise<unknown>;
  /** A text model's answer about a picture (JPEG). */
  look?(
    prompt: { system: string; user: string; jsonSchema: Record<string, unknown> },
    image: Buffer,
  ): Promise<unknown>;
  /** Runs a local paid call in the image queue. */
  slot<T>(call: () => Promise<T>): Promise<T>;
  /** Shows that the network is down, and waits a while. */
  waitForNetwork(): Promise<void>;
  usage(row: PaintedUsage): void;
  note(message: string): void;
  /** Rethrows what must end the branch (see `PaintKit.rethrow`). */
  rethrow(error: unknown): void;
}

export interface PaintedWork<World extends PaintedWorld = PaintedWorld> {
  world: Promise<World>;
  /** The ship as it flies, cut out (PNG): what the cover shows. Null in a game
   * without one. */
  ship: Promise<Buffer> | null;
  /** The cover this game paints itself, stored; null when it leaves that to
   * the job, or could not. */
  cover(): Promise<Buffer | null>;
  /** A story card of the ship and the flagship as they fly, stored under
   * `assetRole`; null when it could not be painted. */
  card(
    role: StoryArtRole,
    assetRole: GeneratedGameAssetRole,
    pilot: Buffer | null,
  ): Promise<Buffer | null>;
  /** The player's portrait, stored; null when this game leaves that to the job. */
  portrait(mood: PortraitMood): Promise<Buffer | null>;
  /** Every painting is stored, with the file the game reads them by. */
  painted: Promise<void>;
  /** The recorded music is stored, as far as it could be made. */
  music: Promise<void>;
}

/** Stores the files of each part once it is made. */
export const storedAsMade =
  (store: PaintedStore) =>
  async <T>(
    made: Promise<T>,
    roles: readonly GeneratedGameAssetRole[],
    files: (made: T) => readonly Buffer[],
  ): Promise<T> => {
    const value = await made;
    const pictures = files(value);
    if (pictures.length) await store(roles, pictures);
    return value;
  };

/** Starts all of it. Nothing here goes unhandled while nobody waits for it. */
export function startPainted<World extends PaintedWorld, Paintings extends Painted>(
  job: PaintedJob,
  game: PaintedGame<World, Paintings>,
): PaintedWork<World> {
  const cache = new ArtifactCache(job.cacheDir);
  if (job.openEarly && game.turn) job.durable?.takesTurns?.(game.turn);
  const world = describeWorld(job, game, cache);
  const paintings = world.then((made) => game.paint(paintKit(job, game, cache, made)));
  const store: PaintedStore = (roles, files, how) =>
    job.workspace.storePainted(
      game.archetype,
      files.map((bytes, n) => ({ role: roles[n]!, bytes })),
      { model: job.mock ? MOCK_PAINTER : job.painter.model, promptVersion: game.artVersion },
      how,
    );
  const has = (role: GeneratedGameAssetRole) => !!generatedAssetForRole(job.workspace.dir, role);
  const work = {
    world,
    ship: game.hasShip ? paintings.then(async ({ ship }) => (await ship!).picture) : null,
    painted: paintings.then((made) => game.store(made, store, has, !!job.durable)),
    music: job.music ? world.then((made) => recordMusic(job, game, made)) : Promise.resolve(),
  };
  for (const part of Object.values(work)) (part as Promise<unknown> | null)?.catch(() => {});
  return {
    ...work,
    cover: async () => {
      const cover = (await (await paintings).cover?.()) ?? null;
      if (cover) await store(['keyArt'], [cover]);
      return cover;
    },
    card: async (role, assetRole, pilot) => {
      const card = await (await paintings).card(role, pilot);
      if (card) await store([assetRole], [card]);
      return card;
    },
    portrait: async (mood) => {
      const portrait = (await (await paintings).portrait?.(mood)) ?? null;
      if (portrait)
        await store(
          [mood === 'calm' ? 'generatedPortrait' : 'generatedPortraitDefeat'],
          [portrait],
        );
      return portrait;
    },
  };
}

type AnyGame<World extends PaintedWorld> = Omit<PaintedGame<World, Painted>, 'paint' | 'store'>;

function describeWorld<World extends PaintedWorld>(
  job: PaintedJob,
  game: AnyGame<World>,
  cache: ArtifactCache,
): Promise<World> {
  const { design } = job;
  return cache
    .getOrCompute<World | null>(JSON.stringify([game.worldVersion, design]), async () => {
      try {
        const answer = await job.describe({
          ...game.worldPrompt(design, !!job.photo),
          jsonSchema: game.worldSchema,
        });
        return game.settledWorld(answer, design);
      } catch (error) {
        job.rethrow(error);
        job.note('The world could not be described in detail: it is painted from the design');
        return null;
      }
    })
    .then((made) => made ?? game.worldFromDesign(design));
}

function paintKit<World extends PaintedWorld>(
  job: PaintedJob,
  game: AnyGame<World>,
  cache: ArtifactCache,
  world: World,
): PaintKit<World> {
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
      const painting = await game.mockPainting(role, image, prompt);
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
    version: game.artVersion,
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
    ...(job.refusalsDir ? { refusals: new ArtifactCache(job.refusalsDir) } : {}),
    ...(job.photo ? { photo: job.photo } : {}),
    ...(job.durable ? { inPasses: true } : {}),
    ...(job.look
      ? {
          look: async ({ image, ...prompt }) => {
            try {
              return await job.look!(prompt, image);
            } catch (error) {
              job.rethrow(error);
              console.warn('a painting could not be looked at:', error);
              return null;
            }
          },
        }
      : {}),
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

/** A theme for each level and one for the boss. A track that cannot be made
 * leaves that song playing from the notes written into the game. */
async function recordMusic<World extends PaintedWorld>(
  job: PaintedJob,
  { archetype, musicRoles, musicFor }: AnyGame<World>,
  { music }: World,
): Promise<void> {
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
    const ask = shooter2MusicAsk(music, track, mock, musicFor);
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
    const entry = generatedAssetForRole(workspace.dir, musicRoles[track]);
    return entry?.promptVersion === SHOOTER2_MUSIC_PROMPT_VERSION &&
      entry.promptSha256 === shooter2MusicAsk(music, track, mock, musicFor).promptSha256
      ? readFileSync(join(workspace.dir, entry.filename))
      : null;
  };
  const before = SHOOTER2_MUSIC_TRACKS.map(kept);
  if (before.every((wav) => wav !== null)) return;
  const there = new Map<Shooter2MusicTrack, Buffer>();
  const made = SHOOTER2_MUSIC_TRACKS.map(async (track, n) => {
    const wav = before[n] ?? (await make(track))?.wav;
    if (wav) there.set(track, wav);
  });
  /** As stored now, so that a track is not stored again as it is. */
  const asStored = new Map(SHOOTER2_MUSIC_TRACKS.map((track, n) => [track, before[n]]));
  const keep = async (): Promise<void> => {
    const heard = SHOOTER2_MUSIC_TRACKS.flatMap((track) => {
      const wav = there.get(track);
      return wav ? [{ track, wav }] : [];
    });
    for (const { track, wav } of levelTracks(heard)) {
      if (asStored.get(track)?.equals(wav)) continue;
      const { model, promptSha256 } = shooter2MusicAsk(music, track, mock, musicFor);
      await workspace.storePaintedMusic(archetype, musicRoles[track], {
        wav,
        model,
        promptVersion: SHOOTER2_MUSIC_PROMPT_VERSION,
        promptSha256,
      });
      asStored.set(track, wav);
    }
  };
  if (job.openEarly) {
    // In a cloud job's pass every track has come, or will not in this one; here
    // the others are still on their way when the first level's is in.
    await Promise.allSettled(durable ? made : made.slice(0, 1));
    if (there.has('level1')) await keep();
  }
  await settleAll(made);
  await keep();
}

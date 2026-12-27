// platformer2 recorded music (`platformer2.music: generated`): a level theme
// and a boss theme asked of a music model from the design's own music brief,
// each cut into a loop (assets/music-loop.ts) and stored with the game's
// assets. The spec's composed music is untouched: a track that cannot be made
// leaves that song playing from its note data, as in every other game.
import { createHash } from 'node:crypto';
import type { DesignDoc, Platformer2MusicTrack } from '@sparkade/shared';
import { fadedTrackFromWav, loopTrackFromWav, type LoopedTrack } from '../assets/music-loop';
import { PipelineSuspended } from './durable';
import {
  FAL_MUSIC_CLIP_USD,
  FAL_MUSIC_DEFAULT_MODEL,
  FalMusicError,
  generateFalMusic,
  mockMusicWav,
} from '../providers/fal-music';

export const PLATFORMER2_MUSIC_PROMPT_VERSION = 'platformer2-music-v1';
/** Asked of the model. A clip costs the same at any length, and 40 seconds
 * leaves room for a sixteen-bar loop at most tempos. */
export const PLATFORMER2_MUSIC_SECONDS = 40;
/** Model calls per track: a failed call or a clip that will not loop is tried
 * once more, then the track is given up. */
export const PLATFORMER2_MUSIC_TRIES = 2;
export const MOCK_MUSIC_MODEL = 'mock-music';

type MusicBrief = DesignDoc['musicBrief'];

/** The text sent to the music model: the brief's mood, tempo and key, and the
 * sound and shape every track needs. Nothing the player typed is in it. */
export function platformer2MusicPrompt(brief: MusicBrief, track: Platformer2MusicTrack): string {
  const boss = track === 'boss';
  return [
    boss
      ? 'Instrumental boss battle theme for a 16-bit Super Nintendo era side-scrolling video game.'
      : 'Instrumental level theme for a 16-bit Super Nintendo era side-scrolling video game.',
    `Mood: ${(boss ? brief.bossMood : brief.themeMood) || (boss ? 'tense showdown' : 'upbeat adventure')}.`,
    brief.bpm ? `${brief.bpm} BPM.` : '',
    brief.key ? `Key of ${brief.key}.` : '',
    boss
      ? 'Retro game console sound: urgent sampled synth leads, driving bass and hard drums.'
      : 'Retro game console sound: bright sampled synth leads, punchy bass and simple drums, a catchy melody.',
    'Steady rhythm from the first beat to the last, no intro, no ending, no fade out, so it can loop.',
    'No vocals, no speech, no sound effects.',
  ]
    .filter(Boolean)
    .join(' ');
}

/** What a track is made from. A stored track with the same `promptSha256`
 * (model and prompt) is the same track, so a retried job keeps it. */
export function platformer2MusicIdentity(
  brief: MusicBrief,
  track: Platformer2MusicTrack,
  mock: boolean,
): { prompt: string; model: string; promptSha256: string } {
  const prompt = platformer2MusicPrompt(brief, track);
  const model = mock ? MOCK_MUSIC_MODEL : FAL_MUSIC_DEFAULT_MODEL;
  return {
    prompt,
    model,
    promptSha256: createHash('sha256').update(`${model}\n${prompt}`).digest('hex'),
  };
}

export interface MusicTrackAttempt {
  track: string;
  model: string;
  /** What this call cost, whether or not its clip was kept. */
  costUsd: number;
  failed: boolean;
  /** Why a failed attempt failed. */
  reason?: string;
}

/** A track to make: what the model is asked for, and what that identifies. */
export interface MusicTrackAsk {
  track: string;
  prompt: string;
  model: string;
  promptSha256: string;
  seconds: number;
  /** Where the loop's length is looked for. */
  bpm?: number;
  /** When no try loops cleanly: the loosest loop that will do, by its `match`
   * (0 is no rhythm in common, music-loop.ts wants 0.45). Without it a track
   * that never loops cleanly is not made. */
  settle?: number;
  /** A clip with no loop even so fades out and starts again. */
  fades?: true;
}

export interface MadeMusicTrack extends LoopedTrack {
  track: string;
  model: string;
  prompt: string;
  promptSha256: string;
}

/**
 * Make one track: ask the model (the mock provider synthesises its own clip),
 * cut the clip into a loop, and try once more when either step fails.
 * `onAttempt` is told of every model call, for the cost ledger. Returns null
 * when no try gave a loop (nor, with `settle`, a loose one, nor, with `fades`, a
 * clip at all); throws only when `signal` aborts.
 */
export async function makeMusicTrack(opts: {
  ask: MusicTrackAsk;
  mock: boolean;
  signal?: AbortSignal;
  onAttempt?: (attempt: MusicTrackAttempt) => void;
  /** Stands in for the model call: a cloud host's step, or a test's. */
  generate?: (prompt: string, seconds: number) => Promise<Buffer>;
}): Promise<MadeMusicTrack | null> {
  const { track, prompt, model, promptSha256, seconds, bpm, settle, fades } = opts.ask;
  let loose: LoopedTrack | null = null;
  let faded: LoopedTrack | null = null;
  const costUsd = opts.mock ? 0 : FAL_MUSIC_CLIP_USD;
  const generate =
    opts.generate ??
    (opts.mock
      ? async (text: string, length: number) => mockMusicWav(text, length)
      : (text: string, length: number) =>
          generateFalMusic({ prompt: text, seconds: length, signal: opts.signal }));
  for (let attempt = 1; attempt <= PLATFORMER2_MUSIC_TRIES; attempt++) {
    let clip: Buffer;
    try {
      clip = await generate(prompt, seconds);
    } catch (error) {
      if (opts.signal?.aborted) throw error;
      // A cloud job's clip that has no answer yet: not a failed call.
      if (error instanceof PipelineSuspended) throw error;
      const reason = error instanceof Error ? error.message : String(error);
      // A refused call is not billed.
      opts.onAttempt?.({ track, model, costUsd: 0, failed: true, reason });
      if (error instanceof FalMusicError && error.auth) return null;
      continue;
    }
    let loop: LoopedTrack | null = null;
    let reason = 'the clip has no point where its rhythm lines up with its start';
    try {
      loop = loopTrackFromWav(clip, bpm || undefined);
      const other = !loop && settle ? loopTrackFromWav(clip, bpm || undefined, settle) : null;
      if (other && other.match > (loose?.match ?? 0)) loose = other;
      if (!loop && fades) faded ??= fadedTrackFromWav(clip);
    } catch (error) {
      reason = error instanceof Error ? error.message : String(error);
    }
    opts.onAttempt?.({ track, model, costUsd, failed: !loop, ...(loop ? {} : { reason }) });
    if (loop) return { ...loop, track, model, prompt, promptSha256 };
  }
  const kept = loose ?? faded;
  return kept && { ...kept, track, model, prompt, promptSha256 };
}

/** The same for one of a platformer2 game's two tracks. */
export async function makePlatformer2MusicTrack({
  track,
  brief,
  ...opts
}: Omit<Parameters<typeof makeMusicTrack>[0], 'ask'> & {
  track: Platformer2MusicTrack;
  brief: MusicBrief;
}): Promise<MadeMusicTrack | null> {
  return makeMusicTrack({
    ...opts,
    ask: {
      track,
      ...platformer2MusicIdentity(brief, track, opts.mock),
      seconds: PLATFORMER2_MUSIC_SECONDS,
      bpm: brief.bpm,
    },
  });
}

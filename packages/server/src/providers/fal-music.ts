// Music generation through fal.ai: one text prompt in, one WAV out.
//
// Kept apart from the text and image providers: a music call has its own
// request shape, flat per-clip billing and a binary result. Only the
// platformer2 `music: generated` setting uses it (pipeline/platformer2-music.ts).
// The request carries the prompt alone: no player text, photo or game id.

import { providerRequestPolicy } from './request-policy';

export const FAL_MUSIC_API_KEY_ENV = 'FAL_KEY';
export const FAL_MUSIC_BASE_URL = 'https://fal.run';
/** Stable Audio 3 Medium: 3 to 4 seconds a clip in the 2026-12-12 trial, and
 * the one model there that kept its rhythm to the last second. */
export const FAL_MUSIC_DEFAULT_MODEL = 'fal-ai/stable-audio-3/medium/text-to-audio';
/** USD for one clip of any length (fal's pricing API, 2026-12-12). */
export const FAL_MUSIC_CLIP_USD = 0.0376;

export class FalMusicError extends Error {
  constructor(
    message: string,
    /** True when the key is missing or refused: trying again cannot help. */
    readonly auth = false,
  ) {
    super(message);
    this.name = 'FalMusicError';
  }
}

export const falMusicKey = (env: Record<string, string | undefined> = process.env): string | null =>
  env[FAL_MUSIC_API_KEY_ENV]?.trim() || null;

export interface FalMusicRequest {
  prompt: string;
  /** Length to ask for, in seconds. */
  seconds: number;
  model?: string;
  signal?: AbortSignal;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
  env?: Record<string, string | undefined>;
}

/** The audio file's address in a fal answer: `{ audio: { url } }`. */
function audioUrl(body: unknown): string | null {
  const audio = (body as { audio?: unknown } | null)?.audio;
  const url = typeof audio === 'string' ? audio : (audio as { url?: unknown } | null)?.url;
  return typeof url === 'string' && /^(https:\/\/|data:audio\/)/.test(url) ? url : null;
}

/** Ask the model for `seconds` of music as a WAV file. */
export async function generateFalMusic(request: FalMusicRequest): Promise<Buffer> {
  const key = falMusicKey(request.env);
  if (!key) throw new FalMusicError(`${FAL_MUSIC_API_KEY_ENV} is not set`, true);
  const fetchImpl = request.fetchImpl ?? fetch;
  const timeoutMs = request.timeoutMs ?? 90_000;
  const timeout = AbortSignal.timeout(timeoutMs);
  const signal = request.signal ? AbortSignal.any([request.signal, timeout]) : timeout;
  const model = request.model ?? FAL_MUSIC_DEFAULT_MODEL;
  const endpoint = `${FAL_MUSIC_BASE_URL}/${model}`;
  const payload = JSON.stringify({
    prompt: request.prompt,
    duration: request.seconds,
    output_format: 'wav',
  });
  // A host's spend policy (cloud generation) sees the billed request like any
  // other provider call: it may refuse it before anything is sent. Fetching
  // the finished file below is not billed.
  const settle = await providerRequestPolicy.getStore()?.(endpoint, payload, { timeoutMs });
  let sent = false;
  let body: unknown;
  try {
    sent = true;
    const response = await fetchImpl(endpoint, {
      method: 'POST',
      headers: { Authorization: `Key ${key}`, 'Content-Type': 'application/json' },
      body: payload,
      signal,
    });
    body = await response.json().catch(() => null);
    // An account that ran out of money is refused like a wrong key: fal says
    // which it was.
    if (response.status === 401 || response.status === 403)
      throw new FalMusicError(
        `fal refused ${FAL_MUSIC_API_KEY_ENV} (HTTP ${response.status}): ${JSON.stringify(body).slice(0, 200)}`,
        true,
      );
    if (!response.ok)
      throw new FalMusicError(
        `fal music call failed (HTTP ${response.status}): ${JSON.stringify(body).slice(0, 200)}`,
      );
    await settle?.(body);
  } finally {
    await (sent ? settle?.finish?.() : settle?.cancel?.());
  }
  const url = audioUrl(body);
  if (!url) throw new FalMusicError('fal music answer has no audio file');
  if (url.startsWith('data:')) return Buffer.from(url.slice(url.indexOf(',') + 1), 'base64');
  const file = await fetchImpl(url, { signal });
  if (!file.ok)
    throw new FalMusicError(`fal music file could not be fetched (HTTP ${file.status})`);
  return Buffer.from(await file.arrayBuffer());
}

/**
 * The mock provider's music: a steady four-bar pattern (kick, off-beat hat,
 * square-wave tune picked from the prompt's hash) at the prompt's "<n> BPM",
 * as a 22.05 kHz stereo 16-bit WAV. It never thins out or changes tempo, so
 * the loop cutter always finds a bar-aligned loop in it.
 */
export function mockMusicWav(prompt: string, seconds: number): Buffer {
  const sampleRate = 22050;
  const bpm = Math.min(200, Math.max(60, Number(/(\d+(?:\.\d+)?) BPM/.exec(prompt)?.[1]) || 120));
  const beat = 60 / bpm;
  const frames = Math.floor(seconds * sampleRate);
  let seed = 2166136261;
  for (let i = 0; i < prompt.length; i++) seed = Math.imul(seed ^ prompt.charCodeAt(i), 16777619);
  const next = (): number => {
    seed = Math.imul(seed ^ (seed >>> 15), 2246822507) + 0x9e3779b9;
    return ((seed >>> 0) % 1000) / 1000;
  };
  const scale = [0, 2, 4, 7, 9, 12, 14, 16];
  const tune = Array.from({ length: 32 }, () => scale[Math.floor(next() * scale.length)]!);
  const noise = Float32Array.from({ length: 4096 }, () => next() * 2 - 1);
  const bytes = Buffer.alloc(44 + frames * 4);
  bytes.write('RIFF', 0, 'latin1');
  bytes.writeUInt32LE(36 + frames * 4, 4);
  bytes.write('WAVEfmt ', 8, 'latin1');
  bytes.writeUInt32LE(16, 16);
  bytes.writeUInt16LE(1, 20);
  bytes.writeUInt16LE(2, 22);
  bytes.writeUInt32LE(sampleRate, 24);
  bytes.writeUInt32LE(sampleRate * 4, 28);
  bytes.writeUInt16LE(4, 32);
  bytes.writeUInt16LE(16, 34);
  bytes.write('data', 36, 'latin1');
  bytes.writeUInt32LE(frames * 4, 40);
  for (let i = 0; i < frames; i++) {
    const t = i / sampleRate;
    const inBeat = (t % beat) / beat;
    const half = Math.floor(t / (beat / 2));
    const inHalf = (t % (beat / 2)) / (beat / 2);
    const kick =
      Math.sin(2 * Math.PI * (55 + 90 * Math.exp(-inBeat * 18)) * inBeat * beat) *
      Math.exp(-inBeat * 9);
    const hat = half % 2 === 1 ? noise[i % noise.length]! * Math.exp(-inHalf * 14) * 0.35 : 0;
    const note = 220 * 2 ** (tune[half % tune.length]! / 12);
    const lead = (Math.sin(2 * Math.PI * note * t) > 0 ? 0.2 : -0.2) * Math.exp(-inHalf * 2.5);
    const left = Math.round(Math.max(-1, Math.min(1, kick * 0.6 + hat + lead)) * 30000);
    const right = Math.round(Math.max(-1, Math.min(1, kick * 0.6 + hat * 0.6 + lead)) * 30000);
    bytes.writeInt16LE(left, 44 + i * 4);
    bytes.writeInt16LE(right, 46 + i * 4);
  }
  return bytes;
}

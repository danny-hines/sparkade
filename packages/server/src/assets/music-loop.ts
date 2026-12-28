// Turns a generated music track into a loop a game can play end to start.
//
// Music models have no loop setting: they return some seconds of steady music.
// `cutLoop` finds the length at which the track's rhythm lines up with its own
// beginning (the lag where the onset pattern repeats best), keeps that much,
// and blends the audio that followed the cut into the first few milliseconds,
// so the last sample runs into the first without a click or a stumble.
//
// Everything here is plain arithmetic on PCM: no ffmpeg, no native decoder.
// Input is a WAV file (what the music model is asked for); output is a 16-bit
// mono WAV, which every browser decodes sample-exactly (MP3 and AAC pad the
// ends, which would put a gap in the loop).

export interface Pcm {
  sampleRate: number;
  /** One Float32Array per channel, samples in -1..1. */
  channels: Float32Array[];
}

/** Sample rate of a stored track: the SNES's own, and half the size of 44.1 kHz. */
export const MUSIC_TRACK_SAMPLE_RATE = 32000;

const fourCc = (bytes: Buffer, at: number): string => bytes.toString('latin1', at, at + 4);

/** Decode a RIFF/WAVE file: integer PCM (8, 16, 24 or 32 bit) or 32/64-bit
 * float, plain or WAVE_FORMAT_EXTENSIBLE. Throws on anything else. */
export function decodeWav(bytes: Buffer): Pcm {
  if (bytes.length < 44 || fourCc(bytes, 0) !== 'RIFF' || fourCc(bytes, 8) !== 'WAVE')
    throw new Error('not a WAV file');
  let format = 0;
  let channelCount = 0;
  let sampleRate = 0;
  let bits = 0;
  let data: Buffer | null = null;
  for (let at = 12; at + 8 <= bytes.length;) {
    const id = fourCc(bytes, at);
    const declared = bytes.readUInt32LE(at + 4);
    const start = at + 8;
    // A streamed WAV may declare 0 or 0xFFFFFFFF for its data size.
    const size = Math.min(declared, bytes.length - start);
    if (id === 'fmt ' && size >= 16) {
      format = bytes.readUInt16LE(start);
      channelCount = bytes.readUInt16LE(start + 2);
      sampleRate = bytes.readUInt32LE(start + 4);
      bits = bytes.readUInt16LE(start + 14);
      if (format === 0xfffe && size >= 26) format = bytes.readUInt16LE(start + 24);
    } else if (id === 'data') {
      data = bytes.subarray(start, declared === 0 ? bytes.length : start + size);
      break;
    }
    at = start + size + (size % 2);
  }
  if (!data || !channelCount || !sampleRate) throw new Error('WAV file has no audio');
  const float = format === 3;
  if (!float && format !== 1) throw new Error(`WAV format ${format} is not PCM`);
  if (float ? bits !== 32 && bits !== 64 : ![8, 16, 24, 32].includes(bits))
    throw new Error(`WAV sample size ${bits} is not supported`);
  const width = bits / 8;
  const frames = Math.floor(data.length / (width * channelCount));
  if (!frames) throw new Error('WAV file has no audio');
  const channels = Array.from({ length: channelCount }, () => new Float32Array(frames));
  for (let frame = 0, at = 0; frame < frames; frame++) {
    for (let channel = 0; channel < channelCount; channel++, at += width) {
      let value: number;
      if (float) value = bits === 32 ? data.readFloatLE(at) : data.readDoubleLE(at);
      else if (bits === 8) value = (data[at]! - 128) / 128;
      else if (bits === 16) value = data.readInt16LE(at) / 32768;
      else if (bits === 24) value = data.readIntLE(at, 3) / 8388608;
      else value = data.readInt32LE(at) / 2147483648;
      channels[channel]![frame] = value;
    }
  }
  return { sampleRate, channels };
}

/** A 16-bit mono WAV file. */
export function encodeWav16(samples: Float32Array, sampleRate: number): Buffer {
  const bytes = Buffer.alloc(44 + samples.length * 2);
  bytes.write('RIFF', 0, 'latin1');
  bytes.writeUInt32LE(36 + samples.length * 2, 4);
  bytes.write('WAVEfmt ', 8, 'latin1');
  bytes.writeUInt32LE(16, 16);
  bytes.writeUInt16LE(1, 20); // PCM
  bytes.writeUInt16LE(1, 22); // mono
  bytes.writeUInt32LE(sampleRate, 24);
  bytes.writeUInt32LE(sampleRate * 2, 28);
  bytes.writeUInt16LE(2, 32);
  bytes.writeUInt16LE(16, 34);
  bytes.write('data', 36, 'latin1');
  bytes.writeUInt32LE(samples.length * 2, 40);
  for (let i = 0; i < samples.length; i++) {
    const value = Math.max(-1, Math.min(1, samples[i]!));
    bytes.writeInt16LE(Math.round(value * 32767), 44 + i * 2);
  }
  return bytes;
}

/** The sample rate and length of a WAV this module wrote (`encodeWav16`), read
 * from its header; null for any other file. */
export function storedTrackInfo(bytes: Buffer): { sampleRate: number; seconds: number } | null {
  if (
    bytes.length <= 44 ||
    fourCc(bytes, 0) !== 'RIFF' ||
    fourCc(bytes, 8) !== 'WAVE' ||
    fourCc(bytes, 12) !== 'fmt ' ||
    fourCc(bytes, 36) !== 'data' ||
    bytes.readUInt16LE(20) !== 1 ||
    bytes.readUInt16LE(22) !== 1 ||
    bytes.readUInt16LE(34) !== 16 ||
    bytes.readUInt32LE(40) !== bytes.length - 44
  )
    return null;
  const sampleRate = bytes.readUInt32LE(24);
  if (!sampleRate) return null;
  return { sampleRate, seconds: (bytes.length - 44) / 2 / sampleRate };
}

/** Average the channels into one. */
export function toMono(pcm: Pcm): Float32Array {
  if (pcm.channels.length === 1) return pcm.channels[0]!;
  const out = new Float32Array(pcm.channels[0]!.length);
  for (const channel of pcm.channels) for (let i = 0; i < out.length; i++) out[i]! += channel[i]!;
  for (let i = 0; i < out.length; i++) out[i]! /= pcm.channels.length;
  return out;
}

const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);

/** Band-limited resampling (Hann-windowed sinc, 16 zero crossings a side). */
export function resample(samples: Float32Array, from: number, to: number): Float32Array {
  if (from === to) return samples;
  const ratio = to / from;
  // Cut below the lower of the two Nyquist rates so nothing aliases.
  const cutoff = Math.min(1, ratio) * 0.94;
  const half = Math.ceil(16 / cutoff);
  const out = new Float32Array(Math.floor(samples.length * ratio));
  // An output sample falls at one of `up` places between two input samples, so
  // the filter is worked out once for each of them, not once for each sample.
  const shared = gcd(from, to);
  const [up, down] = [to / shared, from / shared];
  const taps = 2 * half + 1;
  const filters = new Float64Array(up * taps);
  for (let place = 0; place < up; place++)
    for (let tap = 0; tap < taps; tap++) {
      const x = tap - half - place / up;
      if (Math.abs(x) > half) continue;
      const phase = Math.PI * cutoff * x;
      const sinc = Math.abs(x) < 1e-9 ? 1 : Math.sin(phase) / phase;
      filters[place * taps + tap] = sinc * (0.5 + 0.5 * Math.cos((Math.PI * x) / half)) * cutoff;
    }
  for (let n = 0; n < out.length; n++) {
    const at = n * down;
    const first = Math.floor(at / up) - half;
    const filter = (at % up) * taps;
    const end = Math.min(taps, samples.length - first);
    let sum = 0;
    for (let tap = Math.max(0, -first); tap < end; tap++)
      sum += samples[first + tap]! * filters[filter + tap]!;
    out[n] = sum;
  }
  return out;
}

export interface LoopCut {
  /** The loop: playing it end to start is seamless. */
  samples: Float32Array;
  sampleRate: number;
  seconds: number;
  /** Tempo heard in the track, or null when no steady beat was found. */
  bpm: number | null;
  /** Whole bars of four beats in the loop at that tempo, or null. */
  bars: number | null;
  /** 0..1: how well the rhythm after the cut matches the rhythm at the start. */
  match: number;
}

const HOP_SECONDS = 0.005;
/** The blend at the head of the loop. */
const BLEND_SECONDS = 0.04;
/** Audio the cut must leave unused at the end: models often thin out there. */
const TAIL_SECONDS = 0.35;
/** The least audio after the cut that the match is judged on. */
const EVIDENCE_SECONDS = 2;
/** A loop shorter than this repeats too soon to be a level theme. */
const MIN_LOOP_SECONDS = 8;
/** A longer loop is not worth its size (64 kB a second). */
const MAX_LOOP_SECONDS = 32;
/** Below this the rhythm at the cut does not line up with the start. */
export const MIN_LOOP_MATCH = 0.45;

/** Onset strength per hop in three bands (bass, middle, top): the rise in each
 * band's level from one hop to the next, with falls ignored. */
function onsetBands(samples: Float32Array, sampleRate: number): Float32Array[] {
  const hop = Math.max(1, Math.round(sampleRate * HOP_SECONDS));
  const frames = Math.floor(samples.length / hop);
  const levels = [new Float32Array(frames), new Float32Array(frames), new Float32Array(frames)];
  // One-pole low-passes at about 200 Hz and 2.5 kHz split the three bands.
  const a1 = 1 - Math.exp((-2 * Math.PI * 200) / sampleRate);
  const a2 = 1 - Math.exp((-2 * Math.PI * 2500) / sampleRate);
  let low = 0;
  let mid = 0;
  for (let frame = 0; frame < frames; frame++) {
    let e0 = 0;
    let e1 = 0;
    let e2 = 0;
    for (let i = frame * hop, end = i + hop; i < end; i++) {
      const x = samples[i]!;
      low += a1 * (x - low);
      mid += a2 * (x - mid);
      e0 += low * low;
      e1 += (mid - low) * (mid - low);
      e2 += (x - mid) * (x - mid);
    }
    levels[0]![frame] = Math.log1p((1000 * e0) / hop);
    levels[1]![frame] = Math.log1p((1000 * e1) / hop);
    levels[2]![frame] = Math.log1p((1000 * e2) / hop);
  }
  return levels.map((level) => {
    const onset = new Float32Array(frames);
    for (let i = 1; i < frames; i++) onset[i] = Math.max(0, level[i]! - level[i - 1]!);
    // Spread each onset over its neighbours (about 15 ms either side), so a
    // beat that falls between two hops still matches itself one loop later.
    let smooth = onset;
    for (let pass = 0; pass < 3; pass++) {
      const next = new Float32Array(frames);
      for (let i = 0; i < frames; i++)
        next[i] = 0.25 * (smooth[i - 1] ?? 0) + 0.5 * smooth[i]! + 0.25 * (smooth[i + 1] ?? 0);
      smooth = next;
    }
    // Remove the mean so silence and a steady drone both score zero.
    let mean = 0;
    for (const value of smooth) mean += value;
    mean /= frames || 1;
    for (let i = 0; i < frames; i++) smooth[i]! -= mean;
    return smooth;
  });
}

/** Normalised correlation of each band with itself `lag` hops later, over the
 * first `span` hops, averaged over the bands that carry any signal. */
function matchAt(bands: Float32Array[], lag: number, span: number): number {
  let total = 0;
  let counted = 0;
  for (const band of bands) {
    let dot = 0;
    let a = 0;
    let b = 0;
    for (let i = 0; i < span; i++) {
      const x = band[i]!;
      const y = band[i + lag]!;
      dot += x * y;
      a += x * x;
      b += y * y;
    }
    if (a < 1e-9 || b < 1e-9) continue;
    total += dot / Math.sqrt(a * b);
    counted++;
  }
  return counted ? total / counted : 0;
}

/** The tempo the onsets repeat at, 60 to 200 BPM, preferring one near `hint`. */
function findBpm(bands: Float32Array[], hint?: number): number | null {
  const frames = bands[0]!.length;
  const lagFor = (bpm: number): number => 60 / bpm / HOP_SECONDS;
  const span = Math.floor(frames - lagFor(60) * 4);
  if (span < lagFor(60) * 4) return null;
  let best = { score: 0, lag: 0 };
  for (let lag = Math.floor(lagFor(200)); lag <= Math.ceil(lagFor(60)); lag++) {
    // A beat also repeats two and four beats later; a wrong lag rarely does.
    let score =
      (matchAt(bands, lag, span) + matchAt(bands, lag * 2, span) + matchAt(bands, lag * 4, span)) /
      3;
    if (hint) {
      const octaves = Math.log2(60 / (lag * HOP_SECONDS) / hint);
      score *= 0.6 + 0.4 * Math.exp(-(octaves * octaves) / (2 * 0.12 * 0.12));
    }
    if (score > best.score) best = { score, lag };
  }
  if (best.score < 0.08) return null;
  // Sharpen the hop-sized estimate on sixteen beats, where a hop is 1/16 the error.
  let fine = { score: -1, lag: best.lag * 16 };
  for (let lag = best.lag * 16 - 16; lag <= best.lag * 16 + 16; lag++) {
    if (lag + 1 >= frames) break;
    const score = matchAt(bands, lag, Math.min(span, frames - lag));
    if (score > fine.score) fine = { score, lag };
  }
  return 60 / ((fine.lag / 16) * HOP_SECONDS);
}

/**
 * Cut `mono` into a seamless loop, or return null when the track has no
 * length at which its rhythm lines up with its start (`MIN_LOOP_MATCH`).
 * `hintBpm` is the tempo the model was asked for; it only steers the reported
 * tempo, the cut itself is measured from the audio.
 */
export function cutLoop(
  mono: Float32Array,
  sampleRate: number,
  hintBpm?: number,
  minMatch = MIN_LOOP_MATCH,
): LoopCut | null {
  const hop = Math.max(1, Math.round(sampleRate * HOP_SECONDS));
  const bands = onsetBands(mono, sampleRate);
  const frames = bands[0]!.length;
  const usable = frames - Math.ceil((TAIL_SECONDS + BLEND_SECONDS) / HOP_SECONDS);
  const evidence = Math.ceil(EVIDENCE_SECONDS / HOP_SECONDS);
  const longest = Math.min(usable - evidence, Math.floor(MAX_LOOP_SECONDS / HOP_SECONDS));
  const shortest = Math.max(
    Math.ceil(MIN_LOOP_SECONDS / HOP_SECONDS),
    Math.floor(Math.min(usable, longest / 0.8) * 0.55),
  );
  if (longest <= shortest) return null;

  const bpm = findBpm(bands, hintBpm);
  const barHops = bpm ? 240 / bpm / HOP_SECONDS : null;
  let best = { score: -Infinity, match: 0, lag: 0 };
  for (let lag = shortest; lag <= longest; lag++) {
    const match = matchAt(bands, lag, usable - lag);
    // Between two cuts that match about as well, keep the longer loop, and
    // one that ends on a bar line (better still, on a four-bar phrase).
    let score = match + 0.04 * ((lag - shortest) / (longest - shortest));
    if (barHops) {
      const bars = lag / barHops;
      if (Math.abs(bars - Math.round(bars)) * barHops <= 3) {
        score += 0.04;
        if (Math.round(bars) % 4 === 0) score += 0.04;
      }
    }
    if (score > best.score) best = { score, match, lag };
  }
  if (best.match < minMatch) return null;

  const length = best.lag * hop;
  const blend = Math.round(sampleRate * BLEND_SECONDS);
  const samples = mono.slice(0, length);
  // Equal-power blend from what followed the cut into the start of the loop:
  // at the wrap the music simply carries on, then becomes the start again.
  for (let i = 0; i < blend && length + i < mono.length; i++) {
    const t = (i + 0.5) / blend;
    samples[i] =
      mono[length + i]! * Math.cos((t * Math.PI) / 2) + mono[i]! * Math.sin((t * Math.PI) / 2);
  }
  const bars = barHops ? best.lag / barHops : null;
  return {
    samples,
    sampleRate,
    seconds: length / sampleRate,
    bpm: bpm ? Math.round(bpm * 10) / 10 : null,
    bars: bars !== null && Math.abs(bars - Math.round(bars)) < 0.06 ? Math.round(bars) : null,
    match: Math.round(Math.max(0, Math.min(1, best.match)) * 1000) / 1000,
  };
}

/** Scale to a steady loudness (about -17 dBFS RMS) without clipping a peak. */
export function normalizeLoudness(samples: Float32Array): Float32Array {
  let peak = 0;
  let squares = 0;
  for (const value of samples) {
    peak = Math.max(peak, Math.abs(value));
    squares += value * value;
  }
  const rms = Math.sqrt(squares / (samples.length || 1));
  if (peak < 1e-6 || rms < 1e-6) return samples;
  const gain = Math.min(0.14 / rms, 0.9 / peak);
  const out = new Float32Array(samples.length);
  for (let i = 0; i < samples.length; i++) out[i] = samples[i]! * gain;
  return out;
}

export interface LoopedTrack {
  /** 16-bit mono WAV at `MUSIC_TRACK_SAMPLE_RATE`. */
  wav: Buffer;
  seconds: number;
  bpm: number | null;
  bars: number | null;
  match: number;
}

const FADE_SECONDS = 3;
/** For a clip that never comes back to where it was: the first half minute of it,
 * which fades out and then starts again. */
export function fadedTrackFromWav(source: Buffer): LoopedTrack | null {
  const pcm = decodeWav(source);
  const mono = resample(toMono(pcm), pcm.sampleRate, MUSIC_TRACK_SAMPLE_RATE);
  const length = Math.min(mono.length, (MAX_LOOP_SECONDS - 1) * MUSIC_TRACK_SAMPLE_RATE);
  const fade = FADE_SECONDS * MUSIC_TRACK_SAMPLE_RATE;
  if (length < MIN_LOOP_SECONDS * MUSIC_TRACK_SAMPLE_RATE + fade) return null;
  // Nothing to be heard on it.
  if (mono.reduce((most, v) => Math.max(most, Math.abs(v)), 0) < 0.01) return null;
  // A short breath of silence before it starts again.
  const samples = new Float32Array(length + Math.round(0.4 * MUSIC_TRACK_SAMPLE_RATE));
  samples.set(mono.subarray(0, length));
  for (let i = 0; i < fade; i++) samples[length - 1 - i]! *= Math.sin(((i / fade) * Math.PI) / 2);
  return {
    wav: encodeWav16(normalizeLoudness(samples), MUSIC_TRACK_SAMPLE_RATE),
    seconds: samples.length / MUSIC_TRACK_SAMPLE_RATE,
    bpm: null,
    bars: null,
    match: 0,
  };
}

/** A model's WAV as a stored, looping track; null when it will not loop. */
export function loopTrackFromWav(
  source: Buffer,
  hintBpm?: number,
  minMatch = MIN_LOOP_MATCH,
): LoopedTrack | null {
  const pcm = decodeWav(source);
  const mono = resample(toMono(pcm), pcm.sampleRate, MUSIC_TRACK_SAMPLE_RATE);
  const cut = cutLoop(mono, MUSIC_TRACK_SAMPLE_RATE, hintBpm, minMatch);
  if (!cut) return null;
  return {
    wav: encodeWav16(normalizeLoudness(cut.samples), MUSIC_TRACK_SAMPLE_RATE),
    seconds: cut.seconds,
    bpm: cut.bpm,
    bars: cut.bars,
    match: cut.match,
  };
}

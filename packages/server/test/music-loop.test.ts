// The loop cutter (assets/music-loop.ts): WAV in, a seamless looping WAV out.
import { describe, expect, it } from 'vitest';
import {
  MIN_LOOP_MATCH,
  MUSIC_TRACK_SAMPLE_RATE,
  cutLoop,
  decodeWav,
  encodeWav16,
  loopTrackFromWav,
  resample,
  storedTrackInfo,
  toMono,
} from '../src/assets/music-loop';
import { mockMusicWav } from '../src/providers/fal-music';

const prompt = (bpm: number) => `Level theme. Mood: bright. ${bpm} BPM. Key of G major.`;

describe('WAV reading and writing', () => {
  it('round-trips 16-bit mono audio and reads its own header', () => {
    const samples = Float32Array.from({ length: 4000 }, (_, i) => Math.sin(i / 7) * 0.5);
    const wav = encodeWav16(samples, 32000);
    expect(storedTrackInfo(wav)).toEqual({ sampleRate: 32000, seconds: 0.125 });
    const pcm = decodeWav(wav);
    expect(pcm.sampleRate).toBe(32000);
    expect(pcm.channels).toHaveLength(1);
    expect(pcm.channels[0]).toHaveLength(4000);
    expect(Math.abs(pcm.channels[0]![1234]! - samples[1234]!)).toBeLessThan(1 / 30000);
  });

  it('reads stereo and averages it to mono', () => {
    const pcm = decodeWav(mockMusicWav(prompt(120), 2));
    expect(pcm.channels).toHaveLength(2);
    expect(pcm.sampleRate).toBe(22050);
    expect(toMono(pcm)).toHaveLength(pcm.channels[0]!.length);
  });

  it('refuses a file that is not a WAV, and a truncated or stereo stored track', () => {
    expect(() =>
      decodeWav(Buffer.from('ID3 not a wave file at all, just some bytes....')),
    ).toThrow();
    expect(storedTrackInfo(mockMusicWav(prompt(120), 2))).toBeNull(); // stereo
    const wav = encodeWav16(new Float32Array(4000), 32000);
    expect(storedTrackInfo(wav.subarray(0, wav.length - 10))).toBeNull();
  });

  it('resamples to the requested rate without changing the pitch', () => {
    const from = 44100;
    const tone = Float32Array.from({ length: from }, (_, i) =>
      Math.sin((2 * Math.PI * 440 * i) / from),
    );
    const out = resample(tone, from, 32000);
    expect(out).toHaveLength(32000);
    // 440 upward zero crossings a second at either rate.
    let crossings = 0;
    for (let i = 1000; i < 31000; i++) if (out[i - 1]! < 0 && out[i]! >= 0) crossings++;
    expect(Math.abs(crossings - 440 * (30000 / 32000))).toBeLessThanOrEqual(1);
  });
});

describe('the resampling filter', () => {
  /** The filter written out for one output sample. */
  const direct = (samples: Float32Array, from: number, to: number, n: number) => {
    const cutoff = Math.min(1, to / from) * 0.94;
    const half = Math.ceil(16 / cutoff);
    const center = (n * from) / to;
    let sum = 0;
    for (let k = 0; k < samples.length; k++) {
      const x = k - center;
      if (Math.abs(x) > half) continue;
      const phase = Math.PI * cutoff * x;
      const sinc = Math.abs(x) < 1e-9 ? 1 : Math.sin(phase) / phase;
      sum += samples[k]! * sinc * (0.5 + 0.5 * Math.cos((Math.PI * x) / half));
    }
    return sum * cutoff;
  };
  for (const [from, to] of [
    [44100, 32000],
    [48000, 32000],
    [22050, 32000],
  ] as const)
    it(`gives the filter's own values from ${from} to ${to}, ends included`, () => {
      const noise = Float32Array.from({ length: 600 }, (_, i) => Math.sin(i * i * 0.37) * 0.8);
      const out = resample(noise, from, to);
      expect(out).toHaveLength(Math.floor((600 * to) / from));
      out.forEach((value, n) =>
        expect(Math.abs(value - direct(noise, from, to, n))).toBeLessThan(1e-6),
      );
    });
});

describe('cutting a loop', () => {
  for (const bpm of [96, 126, 138, 172]) {
    it(`cuts a steady ${bpm} BPM track on a bar line`, () => {
      const loop = loopTrackFromWav(mockMusicWav(prompt(bpm), 40), bpm);
      expect(loop).not.toBeNull();
      expect(loop!.match).toBeGreaterThan(0.8);
      expect(Math.abs(loop!.bpm! - bpm)).toBeLessThan(0.5);
      expect(loop!.bars).not.toBeNull();
      // Whole bars of four beats, to within the cutter's 5 ms step.
      expect(Math.abs(loop!.seconds - (loop!.bars! * 240) / bpm)).toBeLessThan(0.01);
      expect(loop!.seconds).toBeGreaterThanOrEqual(8);
      expect(loop!.seconds).toBeLessThanOrEqual(32);
      const info = storedTrackInfo(loop!.wav);
      expect(info?.sampleRate).toBe(MUSIC_TRACK_SAMPLE_RATE);
      expect(Math.abs(info!.seconds - loop!.seconds)).toBeLessThan(0.001);
    });
  }

  it('makes the end run into the start: no jump at the wrap', () => {
    const pcm = decodeWav(mockMusicWav(prompt(120), 40));
    const mono = resample(toMono(pcm), pcm.sampleRate, MUSIC_TRACK_SAMPLE_RATE);
    const cut = cutLoop(mono, MUSIC_TRACK_SAMPLE_RATE, 120)!;
    const length = cut.samples.length;
    // The first sample of the loop is what followed its last sample in the track.
    expect(Math.abs(cut.samples[0]! - mono[length]!)).toBeLessThan(0.02);
    // After the short blend the loop is the track's own start again.
    expect(cut.samples[4000]).toBe(mono[4000]);
  });

  it('finds no loop in noise, in silence or in a clip that is too short', () => {
    let seed = 7;
    const noise = Float32Array.from({ length: MUSIC_TRACK_SAMPLE_RATE * 30 }, () => {
      // mulberry32: no short cycle, unlike a float-truncated LCG.
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return (((t ^ (t >>> 14)) >>> 0) / 4294967296) * 2 - 1;
    });
    expect(cutLoop(noise, MUSIC_TRACK_SAMPLE_RATE)).toBeNull();
    expect(
      cutLoop(new Float32Array(MUSIC_TRACK_SAMPLE_RATE * 30), MUSIC_TRACK_SAMPLE_RATE),
    ).toBeNull();
    expect(loopTrackFromWav(mockMusicWav(prompt(120), 6), 120)).toBeNull();
    expect(MIN_LOOP_MATCH).toBeGreaterThan(0.3);
  });

  it('rejects a track whose tempo drifts', () => {
    // The same pattern, slowing by a fifth over the clip: nothing lines up.
    const pcm = decodeWav(mockMusicWav(prompt(120), 40));
    const mono = toMono(pcm);
    const drifting = new Float32Array(mono.length);
    for (let i = 0; i < drifting.length; i++) {
      const at = i * (1 - (0.2 * i) / drifting.length / 2);
      drifting[i] = mono[Math.floor(at)] ?? 0;
    }
    const cut = cutLoop(resample(drifting, pcm.sampleRate, MUSIC_TRACK_SAMPLE_RATE), 32000, 120);
    expect(cut).toBeNull();
  });
});

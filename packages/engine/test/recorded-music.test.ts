// The music player with recorded loops (`setRecordedTrack`): `boss` stands in
// for the boss song, `level` for every other song; a song without a recording
// still plays from its notes. Run against a stand-in WebAudio graph that
// records what was created and started.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ChiptunePlayer, recordedTrackFor, type AudioSys } from '@sparkade/engine';
import type { MusicBlock } from '@sparkade/shared';

function makeMusic(): MusicBlock {
  const bar = new Array(16).fill('-') as string[];
  return {
    bpm: 120,
    key: 'C minor',
    instruments: {
      pulse1: { duty: 0.25, vol: 0.5, decay: 0.2 },
      pulse2: { duty: 0.5, vol: 0.3, decay: 0.2 },
      bass: { vol: 0.5, decay: 0.3 },
      drums: { vol: 0.6 },
    },
    patterns: { pA: { pulse1: ['C4:4', ...bar.slice(1)] } },
    songs: { theme: ['pA'], boss: ['pA'] },
    jingles: {
      victory: { pulse1: ['C5:2', ...bar.slice(1)] },
      gameover: { pulse1: ['C3:4', ...bar.slice(1)] },
      levelIntro: { pulse1: ['G4:2', ...bar.slice(1)] },
    },
  };
}

interface FakeSource {
  buffer: unknown;
  loop: boolean;
  started: number | null;
  stopped: number | null;
  connectedTo: unknown;
}

function fakeAudio() {
  const sources: FakeSource[] = [];
  const oscillators: { started: boolean }[] = [];
  const param = () => ({
    value: 1,
    setValueAtTime: vi.fn(),
    linearRampToValueAtTime: vi.fn(),
    cancelScheduledValues: vi.fn(),
    setTargetAtTime: vi.fn(),
  });
  const node = () => ({ connect: vi.fn(), disconnect: vi.fn() });
  const musicBus = { ...node(), gain: param(), name: 'musicBus' };
  const ctx = {
    currentTime: 10,
    createGain: () => {
      const gain = { ...node(), gain: param(), to: null as unknown };
      gain.connect = vi.fn((target: unknown) => {
        gain.to = target;
      });
      return gain;
    },
    createBufferSource: () => {
      const source: FakeSource & Record<string, unknown> = {
        buffer: null,
        loop: false,
        started: null,
        stopped: null,
        connectedTo: null,
        playbackRate: param(),
        onended: null,
        connect(target: unknown) {
          source.connectedTo = target;
        },
        disconnect: vi.fn(),
        start(at = 0) {
          source.started = at;
        },
        stop(at = 0) {
          source.stopped = at;
        },
      };
      sources.push(source);
      return source;
    },
    createOscillator: () => {
      const osc = { ...node(), started: false, type: 'sine', frequency: param(), onended: null };
      oscillators.push(osc);
      return {
        ...osc,
        setPeriodicWave: vi.fn(),
        start: () => {
          osc.started = true;
        },
        stop: vi.fn(),
      };
    },
    createPeriodicWave: () => ({}),
    createBuffer: () => ({ copyToChannel: vi.fn() }),
  };
  let voices = 0;
  const audio = {
    context: () => ctx,
    musicBus,
    jingleBus: { ...node(), gain: param() },
    duckGain: { ...node(), gain: param() },
    claimVoice: () => {
      voices++;
      return true;
    },
    releaseVoice: () => {
      voices--;
    },
  };
  return {
    audio: audio as unknown as AudioSys,
    sources,
    oscillators,
    voices: () => voices,
    musicBus,
  };
}

const loop = (name: string) => ({ name }) as unknown as AudioBuffer;
/** Recorded loops are the looping sources (drum hits are one-shot sources). */
const loops = (sources: FakeSource[]) => sources.filter((source) => source.loop);

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('recorded music', () => {
  it('maps the boss song to the boss track and every other song to the level track', () => {
    expect(recordedTrackFor('boss')).toBe('boss');
    expect(recordedTrackFor('theme')).toBe('level');
    expect(recordedTrackFor('theme2')).toBe('level');
  });

  it('plays a recorded loop on the music bus in place of the notes', () => {
    const fake = fakeAudio();
    const player = new ChiptunePlayer(fake.audio, makeMusic());
    player.setRecordedTrack('level', loop('level'));
    player.playSong('theme');
    expect(player.currentSong()).toBe('theme');
    expect(player.playingRecorded()).toBe(true);
    const [source] = loops(fake.sources);
    expect(source!.buffer).toEqual({ name: 'level' });
    expect(source!.started).not.toBeNull();
    expect((source!.connectedTo as { to: unknown }).to).toBe(fake.musicBus);
    expect(fake.oscillators).toHaveLength(0); // no notes scheduled
    expect(fake.voices()).toBe(1);
    // Asking for the song that is playing does not restart it.
    player.playSong('theme');
    expect(loops(fake.sources)).toHaveLength(1);
    player.dispose();
  });

  it('switches loops between the level and the boss, and stops cleanly', () => {
    const fake = fakeAudio();
    const player = new ChiptunePlayer(fake.audio, makeMusic());
    player.setRecordedTrack('level', loop('level'));
    player.setRecordedTrack('boss', loop('boss'));
    player.playSong('theme');
    player.playSong('boss');
    const [level, boss] = loops(fake.sources);
    expect(level!.stopped).not.toBeNull();
    expect(boss!.buffer).toEqual({ name: 'boss' });
    expect(boss!.stopped).toBeNull();
    expect(fake.voices()).toBe(1);
    player.stopSong();
    expect(boss!.stopped).not.toBeNull();
    expect(player.currentSong()).toBeNull();
    expect(player.playingRecorded()).toBe(false);
    expect(fake.voices()).toBe(0);
  });

  it('plays a song without a recording from its notes', () => {
    const fake = fakeAudio();
    const player = new ChiptunePlayer(fake.audio, makeMusic());
    player.setRecordedTrack('boss', loop('boss'));
    player.playSong('theme');
    expect(player.playingRecorded()).toBe(false);
    expect(loops(fake.sources)).toHaveLength(0);
    expect(fake.oscillators.length).toBeGreaterThan(0);
    player.dispose();
  });

  it('moves a song already playing from its notes onto a recording that arrives late', () => {
    const fake = fakeAudio();
    const player = new ChiptunePlayer(fake.audio, makeMusic());
    player.playSong('theme');
    expect(player.playingRecorded()).toBe(false);
    // The boss track arriving does not disturb the level song...
    player.setRecordedTrack('boss', loop('boss'));
    expect(player.playingRecorded()).toBe(false);
    // ...the level track does.
    player.setRecordedTrack('level', loop('level'));
    expect(player.playingRecorded()).toBe(true);
    expect(player.currentSong()).toBe('theme');
    expect(loops(fake.sources)).toHaveLength(1);
    player.dispose();
  });

  it('gives a level its own recording, and the shared one where it has none', () => {
    const fake = fakeAudio();
    const player = new ChiptunePlayer(fake.audio, makeMusic());
    player.setRecordedTrack('level', loop('level'));
    player.setRecordedTrack('level1', loop('level1'));
    player.playSong('theme', 'level1');
    player.playSong('theme', 'level1'); // already playing: no restart
    player.playSong('theme', 'level2');
    expect(loops(fake.sources).map((source) => source.buffer)).toEqual([
      { name: 'level1' },
      { name: 'level' },
    ]);
    // Level 2's own arrives late and takes over; level 3's changes nothing.
    player.setRecordedTrack('level2', loop('level2'));
    player.setRecordedTrack('level3', loop('level3'));
    expect(loops(fake.sources).map((source) => source.buffer)).toEqual([
      { name: 'level1' },
      { name: 'level' },
      { name: 'level2' },
    ]);
    expect(fake.voices()).toBe(1);
    player.dispose();
  });
});

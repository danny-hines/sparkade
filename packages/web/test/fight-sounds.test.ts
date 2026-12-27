// Loading the fight's sounds: each is cut out of its file where the file's own
// click says it is, and a fight goes on without what cannot be had. Unpacking
// is a stub (the test environment is node).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { addVoice, loadFightSounds } from '../src/fight-sounds/load';
import list from '../src/fight-sounds/sounds.json';

/** How late the browser's decoder begins the file, in seconds. */
let late = 0;
let missing = '';
let asked: string[] = [];

class StubBuffer {
  data: Float32Array;
  constructor({ length, sampleRate }: { length: number; sampleRate: number }) {
    this.data = new Float32Array(length);
    this.sampleRate = sampleRate;
  }
  sampleRate: number;
  get length() {
    return this.data.length;
  }
  copyToChannel(from: Float32Array) {
    this.data.set(from);
  }
}

beforeEach(() => {
  late = 0;
  missing = '';
  asked = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      asked.push(url.replace(/.*\//, ''));
      return new Response('mp3', { status: missing && url.includes(missing) ? 404 : 200 });
    }),
  );
  vi.stubGlobal('AudioBuffer', StubBuffer);
  vi.stubGlobal(
    'OfflineAudioContext',
    class {
      constructor(
        _channels: number,
        _length: number,
        private rate: number,
      ) {}
      async decodeAudioData() {
        // Every sample says how many seconds after the click it is.
        const click = Math.round((0.04 + late) * this.rate);
        const samples = Float32Array.from({ length: 45 * this.rate }, (_, n) =>
          n < click ? 0 : (n - click) / this.rate / 100,
        );
        samples[click] = 0.95;
        return { getChannelData: () => samples };
      }
    },
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const began = (sound: unknown) => (sound as StubBuffer).data[1]! * 100;

describe('the fight’s sounds', () => {
  it('cuts every sound out where it is, however late the file begins', async () => {
    for (late of [0, 0.035, 0.07]) {
      const bank = (await loadFightSounds(['man', 'robot', 'man']))!;
      expect(Object.keys(bank.voices)).toEqual(['man', 'robot']);
      expect(bank.blows.hit).toHaveLength(list.blows.hit.length);
      list.blows.hit.forEach(([start, length], n) => {
        expect(began(bank.blows.hit[n])).toBeCloseTo(start!, 2);
        expect(bank.blows.hit[n]!.length).toBe(Math.round(length! * 32000));
      });
      expect(began(bank.voices.man!.ko[0])).toBeCloseTo(list.voices.man.ko[0]![0]!, 2);
    }
  });

  it('adds a voice to a bank in use, once', async () => {
    const bank = (await loadFightSounds([]))!;
    await addVoice(bank, 'giant');
    await addVoice(bank, 'giant');
    expect(asked).toEqual(['blows.mp3', 'giant.mp3']);
  });

  it('goes without a voice that is missing, and without any when the blows are', async () => {
    const warned = vi.spyOn(console, 'warn').mockImplementation(() => {});
    missing = 'giant';
    const bank = (await loadFightSounds(['giant', 'woman']))!;
    expect(Object.keys(bank.voices)).toEqual(['woman']);
    missing = 'blows';
    expect(await loadFightSounds(['woman'])).toBeNull();
    expect(warned).toHaveBeenCalledTimes(2);
  });
});

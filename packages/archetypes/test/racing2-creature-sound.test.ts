// What an animal sounds like in the V2 racer. Fake audio: which sources are
// started, when, and whether every voice is given back.
import { describe, expect, it } from 'vitest';
import { RACING2_BEASTS } from '@sparkade/shared';
import type { HoverEngineCaps } from '../src/racing/audio';
import { CreatureSound } from '../src/racing2/creature-sound';
import type { Cue, Race } from '../src/racing2/race';

function fakeAudio(voices = 24) {
  const param = () => ({
    value: 0,
    setTargetAtTime() {},
    setValueAtTime() {},
    exponentialRampToValueAtTime() {},
  });
  const started: { kind: string; stopped: boolean; onended?: () => void }[] = [];
  const node = () => ({
    gain: param(),
    frequency: param(),
    Q: param(),
    connect() {},
    disconnect() {},
  });
  const source = (kind: string) => {
    const one = {
      ...node(),
      kind,
      stopped: false,
      onended: undefined as (() => void) | undefined,
      start: () => void started.push(one),
      stop: () => void (one.stopped = true),
    };
    return one;
  };
  let used = 0;
  const caps = {
    context: () => ({
      currentTime: 1,
      sampleRate: 100,
      createGain: node,
      createBiquadFilter: node,
      createBuffer: (_: number, length: number) => ({
        getChannelData: () => new Float32Array(length),
      }),
      createBufferSource: () => source('noise'),
      createOscillator: () => source('tone'),
    }),
    sfxBus: {},
    claimVoice: () => used < voices && ++used > 0,
    releaseVoice: () => void used--,
  } as unknown as HoverEngineCaps;
  return { caps, started, used: () => used };
}
const race = (
  id: string,
  stride: number,
  more: { y?: number; cues?: Cue[]; speed?: number } = {},
) =>
  ({
    race: { racers: [{ speed: more.speed ?? 50 }] },
    bodies: [{ stride, y: more.y ?? 0, landed: 1 }],
    way: { id, top: 70 },
    cues: more.cues ?? [],
  }) as unknown as Race;

describe('the sound of an animal', () => {
  it.each(RACING2_BEASTS.mount)('has the feet of a %s fall in every stride', (beast) => {
    const { caps, started } = fakeAudio(1000);
    const sound = new CreatureSound(beast);
    sound.attach(caps);
    sound.update(race('mount', 0.98));
    const falls = () => started.filter(({ kind }) => kind === 'tone').length;
    const before = falls();
    for (let n = 0; n < 100; n++) sound.update(race('mount', n / 100));
    const once = falls() - before;
    expect(once).toBeGreaterThanOrEqual(2);
    for (let n = 0; n < 100; n++) sound.update(race('mount', n / 100));
    // The same number in the next one.
    expect(falls() - before).toBe(2 * once);
  });

  it('is only the wind in the air or at a standstill', () => {
    const { caps, started } = fakeAudio();
    const sound = new CreatureSound('horse');
    sound.attach(caps);
    for (let n = 0; n < 50; n++) sound.update(race('mount', n / 50, { y: 1 }));
    sound.attach(caps);
    for (let n = 0; n < 50; n++) sound.update(race('mount', n / 50, { speed: 0 }));
    expect(started.filter(({ kind }) => kind === 'tone')).toHaveLength(0);
  });

  it('leaps and splashes in the water, in place of the noises of the others', () => {
    const { caps, started } = fakeAudio();
    const sound = new CreatureSound('dolphin');
    sound.attach(caps);
    sound.update(race('swimmer', 0.1));
    expect(started).toHaveLength(1);
    sound.update(race('swimmer', 0.2, { cues: ['jump'] }));
    expect(started).toHaveLength(2);
    sound.update(race('swimmer', 0.3, { cues: ['splash'] }));
    expect(started).toHaveLength(4);
    expect(CreatureSound.has('jump') && CreatureSound.has('splash')).toBe(true);
    expect(CreatureSound.has('place')).toBe(false);
  });

  it('gives every voice back, and starts again after a pause', () => {
    const { caps, started, used } = fakeAudio();
    const sound = new CreatureSound('horse');
    sound.attach(caps);
    for (let n = 0; n < 30; n++) sound.update(race('mount', n / 30));
    sound.stop();
    for (const one of started) one.onended?.();
    expect(used()).toBe(0);
    expect(started[0]!.stopped).toBe(true);
    sound.stop();
    expect(used()).toBe(0);
    sound.update(race('mount', 0.99));
    expect(used()).toBe(1);
  });

  it('stays quiet when all voices are in use, or there is no audio', () => {
    const { caps, started } = fakeAudio(0);
    const sound = new CreatureSound('dino');
    sound.attach(caps);
    for (let n = 0; n < 30; n++) sound.update(race('mount', n / 30));
    expect(started).toHaveLength(0);
    sound.attach(null);
    expect(() => sound.update(race('mount', 0.5))).not.toThrow();
  });
});

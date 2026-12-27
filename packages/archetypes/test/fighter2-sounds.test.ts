// The recorded sounds of a painted fight: which take plays, who gives way when
// there are too many at once, and that every sound the game asks for ships.
import { readFileSync, statSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import type { EngineContext } from '@sparkade/engine';
import { FIGHTER_VOICES } from '@sparkade/shared';
import {
  FightSounds,
  type FightBlow,
  type FightCry,
  type FightSoundBank,
} from '../src/fighter2/sounds';

const BLOWS: FightBlow[] = [
  'swing',
  'swingHeavy',
  'hit',
  'hitHeavy',
  'block',
  'parry',
  'land',
  'fall',
  'ko',
  'throw',
  'blast',
  'gong',
  'victory',
  'defeat',
  'clang',
  'scrap',
];
const CRIES: FightCry[] = ['effort', 'shout', 'pain', 'ko', 'won'];

/** Takes are told apart by name; nothing sounds. */
const take = (name: string) => ({ name }) as unknown as AudioBuffer;
const bank = (): FightSoundBank => ({
  blows: Object.fromEntries(
    BLOWS.map((blow) => [blow, [take(`${blow}0`), take(`${blow}1`), take(`${blow}2`)]]),
  ) as unknown as FightSoundBank['blows'],
  voices: {
    man: Object.fromEntries(CRIES.map((cry) => [cry, [take(`man-${cry}`)]])) as never,
  },
});

interface Source {
  buffer: { name: string };
  stopped: boolean;
  onended: (() => void) | null;
}
function desk(voices = 8) {
  const played: Source[] = [];
  let inUse = 0;
  const node = () => ({ connect: vi.fn(), disconnect: vi.fn() });
  const param = () => ({
    value: 1,
    setValueAtTime: vi.fn(),
    linearRampToValueAtTime: vi.fn(),
  });
  const ctx = {
    currentTime: 0,
    createGain: () => ({ ...node(), gain: param() }),
    createBufferSource: () => {
      const source = {
        ...node(),
        buffer: null,
        playbackRate: { value: 1 },
        stopped: false,
        onended: null,
        start: vi.fn(),
        stop() {
          this.stopped = true;
        },
      };
      played.push(source as never);
      return source;
    },
  };
  const audio = {
    context: () => ctx,
    sfxBus: node(),
    claimVoice: () => (inUse < voices ? (inUse++, true) : false),
    releaseVoice: () => void inUse--,
  };
  return {
    engine: { audio } as unknown as EngineContext,
    clock: ctx,
    played,
    names: () => played.map(({ buffer }) => buffer.name),
    inUse: () => inUse,
  };
}

describe('the recorded sounds of a fight', () => {
  it('never plays the same take twice running', () => {
    const { engine, played, names } = desk();
    const sounds = new FightSounds(engine, bank());
    for (let n = 0; n < 60; n++) {
      sounds.blow('hit');
      played.at(-1)!.onended!();
    }
    const all = names();
    expect(all.some((name, n) => n > 0 && name === all[n - 1])).toBe(false);
    expect(new Set(all).size).toBe(3);
  });

  it('lets a swing give way to a hit, and nothing to a swing', () => {
    const { engine, played, names, inUse } = desk(2);
    const sounds = new FightSounds(engine, bank());
    sounds.blow('swing');
    sounds.blow('fall');
    sounds.blow('swing');
    expect(played).toHaveLength(2);
    sounds.blow('ko');
    expect(played[0]!.stopped).toBe(true);
    expect(names().at(-1)).toMatch(/^ko/);
    sounds.blow('blast');
    expect(played).toHaveLength(3);
    // The one cut short ends later: it was given back already.
    played.forEach((source) => source.onended?.());
    expect(inUse()).toBe(0);
  });

  it('gives a fighter one mouth, and one without a voice none', () => {
    const { engine, played, inUse } = desk();
    const sounds = new FightSounds(engine, bank());
    sounds.cry('p', undefined, 'pain');
    sounds.cry('p', 'giant', 'pain');
    expect(played).toHaveLength(0);
    sounds.cry('p', 'man', 'effort');
    sounds.cry('o', 'man', 'effort');
    sounds.cry('p', 'man', 'pain');
    expect(played.map(({ stopped }) => stopped)).toEqual([true, false, false]);
    expect(inUse()).toBe(2);
  });

  it('gives a mouth time to breathe, but never holds back a last cry', () => {
    const { engine, played, clock } = desk();
    const sounds = new FightSounds(engine, bank());
    sounds.cry('p', 'man', 'effort');
    clock.currentTime = 0.5;
    sounds.cry('p', 'man', 'effort');
    expect(played).toHaveLength(1);
    sounds.cry('p', 'man', 'pain');
    sounds.cry('p', 'man', 'ko');
    sounds.cry('o', 'man', 'effort');
    expect(played).toHaveLength(4);
    clock.currentTime = 1.1;
    sounds.cry('p', 'man', 'effort');
    expect(played).toHaveLength(5);
  });
});

describe('the sounds that ship', () => {
  const dir = new URL('../../web/src/fight-sounds/', import.meta.url);
  const list = JSON.parse(readFileSync(new URL('sounds.json', dir), 'utf8')) as {
    blows: Record<string, [number, number][]>;
    voices: Record<string, Record<string, [number, number][]>>;
  };

  it('has every blow, and every cry of every voice', () => {
    expect(Object.keys(list.blows).sort()).toEqual([...BLOWS].sort());
    expect(Object.keys(list.voices).sort()).toEqual([...FIGHTER_VOICES].sort());
    for (const voice of Object.values(list.voices))
      expect(Object.keys(voice).sort()).toEqual([...CRIES].sort());
    // What is heard all the time has takes to spare.
    for (const often of ['swing', 'hit', 'hitHeavy', 'block', 'clang'])
      expect(list.blows[often]!.length).toBeGreaterThanOrEqual(4);
    for (const { effort, pain } of Object.values(list.voices)) {
      expect(effort!.length).toBeGreaterThanOrEqual(4);
      expect(pain!.length).toBeGreaterThanOrEqual(4);
    }
  });

  it('is small, and no sound runs into the next', () => {
    const files = { blows: list.blows, ...list.voices };
    let bytes = 0;
    for (const [name, sounds] of Object.entries(files)) {
      bytes += statSync(new URL(`${name}.mp3`, dir)).size;
      const places = Object.values(sounds)
        .flat()
        .sort((a, b) => a[0] - b[0]);
      places.forEach(([start, length], n) => {
        expect(length).toBeGreaterThan(0.05);
        if (n) expect(start).toBeGreaterThan(places[n - 1]![0] + places[n - 1]![1] + 0.05);
      });
    }
    expect(bytes).toBeLessThan(1_300_000);
  });
});

// The sound of a painted fight: recorded blows and voices in place of the
// synthesizer's (engine/src/audio/sfx.ts). Every fighter2 game shares them; the
// shell loads them (packages/web/src/fight-sounds) and hands them over with the
// art. Without them a fight sounds as the pixel fighter does.
import type { EngineContext } from '@sparkade/engine';
import type { FighterVoice } from '@sparkade/shared';
import type { FighterSide } from '../fighter/look';

/** What is struck, swung or rung. */
export type FightBlow =
  | 'swing'
  | 'swingHeavy'
  | 'hit'
  | 'hitHeavy'
  | 'block'
  | 'parry'
  | 'land'
  /** A body meets the floor. */
  | 'fall'
  /** Under the blow that ends a round. */
  | 'ko'
  /** What a fighter throws, as it leaves and as it lands. */
  | 'throw'
  | 'blast'
  | 'gong'
  | 'victory'
  | 'defeat'
  /** A robot is struck, and falls apart. */
  | 'clang'
  | 'scrap';
/** What a fighter cries out: with a blow, with a great one, when struck, when
 * beaten, and having won. */
export type FightCry = 'effort' | 'shout' | 'pain' | 'ko' | 'won';

/** Several takes of each, so that two blows never sound the same. */
export type Takes = readonly AudioBuffer[];
export interface FightSoundBank {
  blows: Readonly<Record<FightBlow, Takes>>;
  /** The voices that are here so far; more may come while a fight is on. */
  voices: Partial<Record<FighterVoice, Readonly<Record<FightCry, Takes>>>>;
}

/** The files open with a silence this long, and a click in it that times are
 * counted from (scripts/fight-sounds.mts writes them). */
export const FIGHT_SOUND_MARK_S = 0.2;

export interface SoundOptions {
  gain?: number;
  rate?: number;
  /** Seconds from now. */
  after?: number;
}

interface Playing {
  end(fadeS: number): void;
  /** Gives way when there are too many sounds at once. */
  small: boolean;
}

/** All of them together: a great blow over loud music stays within what a
 * loudspeaker can do. */
const LEVEL = 0.76;
/** How much a blow's pitch wanders from one time to the next, and a voice's. */
const WANDER = { blow: 0.07, cry: 0.025 } as const;
/** Seconds before a mouth cries out like this again: whoever comments on every
 * punch is soon tiresome. */
const BREATH: Partial<Record<FightCry, number>> = { effort: 1, shout: 1.2, pain: 0.35 };
/** Blows that are over before the ear could follow give way first. */
const SMALL: ReadonlySet<FightBlow> = new Set(['swing', 'swingHeavy', 'land', 'block']);

export class FightSounds {
  private last = new Map<Takes, number>();
  private playing = new Set<Playing>();
  private crying: Partial<Record<FighterSide, Playing | null>> = {};
  /** When each side last cried out, and like what. */
  private cried: Partial<Record<`${FighterSide}${FightCry}`, number>> = {};

  constructor(
    private engine: EngineContext,
    private bank: FightSoundBank,
  ) {}

  blow(blow: FightBlow, { gain = 1, rate = 1, after = 0 }: SoundOptions = {}): void {
    const wander = 1 + (Math.random() * 2 - 1) * WANDER.blow;
    // A gong is one gong: only what is struck many times a minute wanders.
    const same = blow === 'gong' || blow === 'victory' || blow === 'defeat';
    this.start(this.bank.blows[blow], gain, same ? rate : rate * wander, after, SMALL.has(blow));
  }

  /** One mouth, one cry: a new one cuts that side's last one short. */
  cry(
    side: FighterSide,
    voice: FighterVoice | undefined,
    cry: FightCry,
    { gain = 1, rate = 1, after = 0 }: SoundOptions = {},
  ): void {
    const cries = voice && this.bank.voices[voice];
    if (!cries) return;
    const now = this.engine.audio.context().currentTime;
    const last = this.cried[`${side}${cry}`];
    if (last !== undefined && now - last < (BREATH[cry] ?? 0)) return;
    this.cried[`${side}${cry}`] = now;
    this.crying[side]?.end(0.04);
    const wander = 1 + (Math.random() * 2 - 1) * WANDER.cry;
    this.crying[side] = this.start(cries[cry], gain, rate * wander, after, cry === 'effort');
  }

  private start(
    takes: Takes,
    gain: number,
    rate: number,
    after: number,
    small: boolean,
  ): Playing | null {
    const { audio } = this.engine;
    if (!takes.length) return null;
    if (!audio.claimVoice()) {
      const least = small ? null : [...this.playing].find((sound) => sound.small);
      if (!least) return null;
      least.end(0.02);
      if (!audio.claimVoice()) return null;
    }
    const ctx = audio.context();
    const source = ctx.createBufferSource();
    source.buffer = takes[this.pick(takes)]!;
    source.playbackRate.value = rate;
    const level = ctx.createGain();
    level.gain.value = gain * LEVEL;
    source.connect(level);
    level.connect(audio.sfxBus);
    let over = false;
    const done = () => {
      if (over) return;
      over = true;
      this.playing.delete(sound);
      audio.releaseVoice();
    };
    const sound: Playing = {
      small,
      end(fadeS) {
        if (over) return;
        const now = ctx.currentTime;
        level.gain.setValueAtTime(gain * LEVEL, now);
        level.gain.linearRampToValueAtTime(0, now + fadeS);
        source.stop(now + fadeS);
        done();
      },
    };
    source.onended = () => {
      source.disconnect();
      level.disconnect();
      done();
    };
    source.start(after > 0 ? ctx.currentTime + after : 0);
    this.playing.add(sound);
    return sound;
  }

  /** Any take but the last one. */
  private pick(takes: Takes): number {
    const last = this.last.get(takes);
    let n = Math.floor(Math.random() * (takes.length - (last === undefined ? 0 : 1)));
    if (last !== undefined && n >= last) n++;
    n = Math.min(n, takes.length - 1);
    this.last.set(takes, n);
    return n;
  }
}

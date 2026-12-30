// What an animal that is raced on sounds like, worked out from noise and a few
// tones: feet in time with the stride that is on the screen, water rushing past,
// leaps and splashes. It takes the place of an engine.
import type { Racing2Beast } from '@sparkade/shared';
import { PLAYER_INDEX } from '../racing/simulation';
import type { HoverEngineCaps } from '../racing/audio';
import type { Cue, Race } from './race';

/** When in a stride a foot falls and how heavily, and what that sounds like:
 * the pitch of the ground, of the foot, and how much of the first. */
interface Gait {
  falls: ReadonlyArray<readonly [at: number, loud: number]>;
  thump: number;
  click: number;
  body: number;
}
const GAITS: Partial<Record<Racing2Beast, Gait>> = {
  // A gallop: two and two, and a moment in the air.
  horse: {
    falls: [
      [0, 0.8],
      [0.11, 0.7],
      [0.44, 0.85],
      [0.56, 1],
    ],
    thump: 92,
    click: 1500,
    body: 1,
  },
  ostrich: {
    falls: [
      [0, 0.8],
      [0.5, 0.8],
    ],
    thump: 110,
    click: 900,
    body: 0.8,
  },
  hamster: {
    falls: [
      [0, 0.5],
      [0.25, 0.4],
      [0.5, 0.5],
      [0.75, 0.4],
    ],
    thump: 130,
    click: 500,
    body: 0.6,
  },
  beetle: {
    falls: [
      [0, 0.5],
      [0.17, 0.4],
      [0.33, 0.45],
      [0.5, 0.5],
      [0.67, 0.4],
      [0.83, 0.45],
    ],
    thump: 260,
    click: 3400,
    body: 0.45,
  },
  dino: {
    falls: [
      [0, 1],
      [0.5, 1],
    ],
    thump: 58,
    click: 420,
    body: 1.5,
  },
};
/** Of the noises these take the place of. */
const OWN: ReadonlySet<Cue> = new Set<Cue>(['jump', 'splash']);
const LOUD = 0.75;
/** Higher than this over the ground or the water it is in the air. */
const ALOFT = 0.15;

export class CreatureSound {
  private caps: HoverEngineCaps | null = null;
  private out: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  /** The air, or the water, that rushes past; it holds one of the voices. */
  private rush: { source: AudioBufferSourceNode; gain: GainNode; tone: BiquadFilterNode } | null =
    null;
  private stride = 0;
  private wasAloft = false;

  constructor(private beast: Racing2Beast) {}

  /** Whether it makes the noise of this itself. */
  static has(cue: Cue): boolean {
    return OWN.has(cue);
  }

  attach(caps: HoverEngineCaps | null | undefined): void {
    this.stop();
    this.caps = caps ?? null;
    this.out = this.noise = null;
  }

  private start(): void {
    const { caps } = this;
    if (!caps || this.rush) return;
    const ctx = caps.context();
    if (!this.out) {
      this.out = ctx.createGain();
      this.out.gain.value = LOUD;
      this.out.connect(caps.sfxBus);
      this.noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
      const data = this.noise.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    }
    if (!caps.claimVoice()) return;
    const [source, tone, gain] = [
      ctx.createBufferSource(),
      ctx.createBiquadFilter(),
      ctx.createGain(),
    ];
    source.buffer = this.noise;
    source.loop = true;
    tone.type = 'lowpass';
    tone.frequency.value = 600;
    gain.gain.value = 0;
    source.connect(tone);
    tone.connect(gain);
    gain.connect(this.out);
    source.start();
    this.rush = { source, gain, tone };
  }

  /** Silent until the next step. */
  stop(): void {
    const { rush, caps } = this;
    this.wasAloft = false;
    if (!rush) return;
    rush.source.stop();
    rush.gain.disconnect();
    this.rush = null;
    caps?.releaseVoice();
  }

  /** A source that gives its voice back when it is over; none when all are in
   * use. */
  private voice<T extends AudioScheduledSourceNode>(make: (ctx: AudioContext) => T): T | null {
    const { caps } = this;
    if (!caps?.claimVoice()) return null;
    const source = make(caps.context());
    source.onended = () => caps.releaseVoice();
    return source;
  }
  private burst(
    type: BiquadFilterType,
    [from, to]: readonly [number, number],
    loud: number,
    long: number,
    q = 0.8,
  ): void {
    const source = this.voice((ctx) => ctx.createBufferSource());
    if (!source) return;
    const ctx = this.caps!.context();
    const t = ctx.currentTime;
    const [filter, gain] = [ctx.createBiquadFilter(), ctx.createGain()];
    source.buffer = this.noise;
    filter.type = type;
    filter.Q.value = q;
    filter.frequency.setValueAtTime(from, t);
    filter.frequency.exponentialRampToValueAtTime(to, t + long);
    gain.gain.setValueAtTime(loud, t);
    gain.gain.exponentialRampToValueAtTime(0.0008, t + long);
    source.connect(filter);
    filter.connect(gain);
    gain.connect(this.out!);
    source.start(t, Math.random() * 1.5, long + 0.02);
  }
  private tone(from: number, to: number, loud: number, long: number): void {
    const source = this.voice((ctx) => ctx.createOscillator());
    if (!source) return;
    const ctx = this.caps!.context();
    const t = ctx.currentTime;
    const gain = ctx.createGain();
    source.frequency.setValueAtTime(from, t);
    source.frequency.exponentialRampToValueAtTime(to, t + long);
    gain.gain.setValueAtTime(loud, t);
    gain.gain.exponentialRampToValueAtTime(0.0008, t + long);
    source.connect(gain);
    gain.connect(this.out!);
    source.start(t);
    source.stop(t + long + 0.02);
  }
  private foot({ thump, click, body }: Gait, loud: number): void {
    this.tone(thump * 1.7, thump * 0.7, 0.5 * loud * body, 0.09);
    this.burst('bandpass', [click, click * 0.6], 0.32 * loud, 0.045, 1.6);
  }

  /** After each step of the race. */
  update(race: Race): void {
    this.start();
    const { caps, rush } = this;
    if (!caps || !this.out) return;
    const me = race.race.racers[PLAYER_INDEX]!;
    const body = race.bodies[PLAYER_INDEX]!;
    const t = caps.context().currentTime;
    const fast = me.speed / (race.way?.top ?? 70);
    const swims = race.way?.id === 'swimmer';
    const aloft = body.y > ALOFT;
    const gait = GAITS[this.beast];
    if (swims) {
      // Louder on each stroke; from under it, dull and near.
      const beat = 0.75 + 0.35 * Math.sin(body.stride * Math.PI * 2);
      rush?.gain.gain.setTargetAtTime(aloft ? 0.03 : Math.min(1.2, fast) * 0.34 * beat, t, 0.05);
      rush?.tone.frequency.setTargetAtTime(body.y < -0.7 ? 260 : 700 + fast * 1500, t, 0.06);
    } else {
      rush?.gain.gain.setTargetAtTime(Math.min(1.4, fast) * 0.05, t, 0.1);
      rush?.tone.frequency.setTargetAtTime(500 + fast * 700, t, 0.1);
      const [from, to] = [this.stride, body.stride];
      if (gait && !aloft && me.speed > 3 && from !== to)
        for (const [at, loud] of gait.falls)
          if (from <= to ? at > from && at <= to : at > from || at <= to)
            this.foot(gait, loud * (0.45 + 0.4 * fast));
      if (gait && this.wasAloft && !aloft) for (const k of [0.9, 0.7]) this.foot(gait, k * 1.3);
    }
    this.stride = body.stride;
    this.wasAloft = aloft;
    if (race.cues.includes('jump')) {
      if (swims) this.burst('bandpass', [900, 3800], 0.5, 0.42);
      else this.burst('bandpass', [500, 1500], 0.16, 0.24);
    }
    if (race.cues.includes('splash')) {
      this.burst('lowpass', [5200, 420], 0.75 * body.landed + 0.15, 0.62);
      this.tone(150, 48, 0.4, 0.2);
    }
  }
}

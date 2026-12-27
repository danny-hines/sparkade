// SFX synthesizer: renders parameter sets offline into cached AudioBuffers at
// game load. Spec overrides merge over engine defaults; the seed drives subtle
// per-play pitch variation on gameplay events (never UI events).
import type { SfxBlock, SfxEvent, SfxParams } from '@sparkade/shared';
import type { Rng } from '../rng';
import type { AudioSys } from './audio';
import { DEFAULT_SFX, renderSfx, SFX_SAMPLE_RATE } from './sfx-render';

const UI_EVENTS: ReadonlySet<string> = new Set(['uiMove', 'uiSelect', 'uiBack']);

/** Every sound rendered so far, by its parameters. A sound always renders the
 * same, and most games use the defaults: a Pi 3 takes a quarter of a second
 * for the full set. A game's own sounds go when its spec does. */
const rendered = new WeakMap<SfxParams, AudioBuffer>();

function renderedBuffer(ctx: AudioContext, params: SfxParams): AudioBuffer {
  let buf = rendered.get(params);
  if (!buf) {
    const samples = renderSfx(params, SFX_SAMPLE_RATE);
    buf = ctx.createBuffer(1, samples.length, SFX_SAMPLE_RATE);
    buf.copyToChannel(samples as Float32Array<ArrayBuffer>, 0);
    rendered.set(params, buf);
  }
  return buf;
}

export class SfxSynth {
  private buffers = new Map<string, AudioBuffer>();
  private own: Readonly<Record<string, SfxParams>> = {};

  constructor(
    private audio: AudioSys,
    private overrides: SfxBlock = {},
    private rng: Rng | null = null,
  ) {}

  /** Render every event's buffer up front (call at game load). */
  bake(): void {
    if (this.audio.silent) return;
    for (const event of Object.keys(DEFAULT_SFX)) this.load(event);
  }

  /** `bake` ahead of time, one sound between frames: the menus stay smooth,
   * and a game that uses these sounds starts sooner. */
  async bakeInBackground(): Promise<void> {
    for (const event of Object.keys(DEFAULT_SFX)) {
      if (this.buffers.has(event)) continue;
      this.load(event);
      await new Promise((resolve) => setTimeout(resolve, 30));
    }
  }

  /** Takes on a game type's own sounds, by names no shared one has, and renders
   * them between frames. */
  async add(sounds: Readonly<Record<string, SfxParams>>): Promise<void> {
    this.own = { ...this.own, ...sounds };
    for (const event of Object.keys(sounds)) {
      if (!this.buffers.has(event)) this.load(event);
      await new Promise((resolve) => setTimeout(resolve, 30));
    }
  }

  private load(event: string): AudioBuffer | null {
    const params = this.overrides[event as SfxEvent] ?? DEFAULT_SFX[event] ?? this.own[event];
    if (!params) return null;
    const buf = renderedBuffer(this.audio.context(), params);
    this.buffers.set(event, buf);
    return buf;
  }

  play(event: SfxEvent | string, opts: { gain?: number } = {}): void {
    if (this.audio.silent) return;
    // Loaded on first use when nothing baked it (e.g. shell UI blips before
    // any game loads).
    const buf = this.buffers.get(event) ?? this.load(event);
    if (!buf) return;
    const isUi = UI_EVENTS.has(event);
    let rate = 1;
    if (!isUi && this.rng) {
      // ±60 cents of seed-driven variation keeps repeated SFX lively.
      rate = Math.pow(2, this.rng.range(-0.6, 0.6) / 12);
    }
    this.audio.playBuffer(buf, isUi ? this.audio.uiBus : this.audio.sfxBus, {
      playbackRate: rate,
      gain: opts.gain,
    });
  }
}

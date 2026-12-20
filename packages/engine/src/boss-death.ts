// A boss's death, played out before the victory screen: it staggers under a
// white flash, then blinks and shakes harder and harder while small explosions
// go off over its body, then goes up in one blast (a screen flash, a shockwave
// ring) and leaves a moment of embers before the game moves on.
//
// This holds the timing and the explosion art only. The game draws its own
// boss (asking here for the shake and the blink), fires its own particles,
// sounds and screen shakes from the events `step` returns, and decides what
// the hero may do meanwhile.

/** Seconds the boss stands stunned under the first flash. */
export const BOSS_DEATH_STAGGER_S = 0.35;
/** Seconds of blinking, shaking and small explosions. */
export const BOSS_DEATH_CRUMBLE_S = 1.65;
/** Seconds between the blast and the game moving on. */
export const BOSS_DEATH_AFTERMATH_S = 1.1;
/** When the boss blows up, in seconds from the final blow. */
export const BOSS_DEATH_BLAST_AT_S = BOSS_DEATH_STAGGER_S + BOSS_DEATH_CRUMBLE_S;
/** The whole sequence, in seconds. */
export const BOSS_DEATH_DURATION_S = BOSS_DEATH_BLAST_AT_S + BOSS_DEATH_AFTERMATH_S;

const POP_INTERVAL_FIRST_S = 0.3;
const POP_INTERVAL_LAST_S = 0.08;
const PUFF_LIFE_S = 0.34;
const FLASH_S = 0.45;
const RING_S = 0.6;

export interface BossDeathRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** One small explosion on the boss's body, in the rect's own units. */
export interface BossDeathPop {
  x: number;
  y: number;
  /** Every third is a larger one. */
  big: boolean;
}

/** What happened during one `step`. */
export interface BossDeathEvents {
  pops: BossDeathPop[];
  /** The boss blew up during this step. */
  blast: boolean;
  /** The sequence ended during this step. */
  done: boolean;
}

export interface BossDeathColors {
  /** The fireball's body. */
  hot: string;
  /** Its bright core, and the shockwave. */
  core: string;
}

interface Puff {
  x: number;
  y: number;
  age: number;
  radius: number;
}

export class BossDeath {
  /** Seconds since the final blow. */
  t = 0;
  private nextPopAt = BOSS_DEATH_STAGGER_S;
  private popCount = 0;
  private blasted = false;
  private finished = false;
  private readonly puffs: Puff[] = [];

  /** `rect` is where the boss is drawn, which stays put while it dies.
   * `random` returns 0 to 1 and places the explosions. */
  constructor(
    private readonly rect: BossDeathRect,
    private readonly random: () => number,
  ) {}

  /** 0 at the end of the stagger, 1 at the blast. */
  get crumble(): number {
    return Math.max(0, Math.min(1, (this.t - BOSS_DEATH_STAGGER_S) / BOSS_DEATH_CRUMBLE_S));
  }

  /** Whether the boss is still there to draw. */
  get bossVisible(): boolean {
    return !this.blasted;
  }

  get done(): boolean {
    return this.finished;
  }

  /** How strongly to lay the boss's white silhouette over it, 0 to 1. The
   * first flash fades through the stagger; after it the boss blinks, faster
   * as the blast nears. */
  get white(): number {
    if (this.blasted) return 0;
    if (this.t < BOSS_DEATH_STAGGER_S) return 1 - this.t / BOSS_DEATH_STAGGER_S;
    const since = this.t - BOSS_DEATH_STAGGER_S;
    // Blinks so far: 6 a second at first, 26 a second by the blast.
    const blinks = 6 * since + (10 / BOSS_DEATH_CRUMBLE_S) * since * since;
    return blinks % 1 < 0.5 ? 0.85 : 0;
  }

  /** Where to draw the boss, as an offset from its place. The shake grows
   * from a tremor to `reach` (in the rect's units) by the blast. */
  shake(reach = 3): { x: number; y: number } {
    if (this.blasted || this.t < BOSS_DEATH_STAGGER_S) return { x: 0, y: 0 };
    const amount = reach * (0.2 + 0.8 * this.crumble);
    return {
      x: Math.sin(this.t * 97) * amount,
      y: Math.sin(this.t * 71 + 1.3) * amount * 0.35,
    };
  }

  /** How white the whole view is after the blast, 0 to 1. */
  get flash(): number {
    if (!this.blasted) return 0;
    const since = this.t - BOSS_DEATH_BLAST_AT_S;
    return since < FLASH_S ? 0.85 * (1 - since / FLASH_S) ** 2 : 0;
  }

  step(dt: number): BossDeathEvents {
    const events: BossDeathEvents = { pops: [], blast: false, done: false };
    if (this.finished) return events;
    this.t += dt;
    for (const puff of this.puffs) puff.age += dt / PUFF_LIFE_S;
    while (this.puffs.length && this.puffs[0]!.age >= 1) this.puffs.shift();

    while (!this.blasted && this.nextPopAt <= this.t && this.nextPopAt < BOSS_DEATH_BLAST_AT_S) {
      this.popCount++;
      const big = this.popCount % 3 === 0;
      const pop = {
        x: this.rect.x + this.rect.w * (0.12 + 0.76 * this.random()),
        y: this.rect.y + this.rect.h * (0.12 + 0.76 * this.random()),
        big,
      };
      events.pops.push(pop);
      const size = Math.min(this.rect.w, this.rect.h);
      this.puffs.push({ x: pop.x, y: pop.y, age: 0, radius: size * (big ? 0.3 : 0.18) });
      const at = (this.nextPopAt - BOSS_DEATH_STAGGER_S) / BOSS_DEATH_CRUMBLE_S;
      this.nextPopAt +=
        POP_INTERVAL_FIRST_S + (POP_INTERVAL_LAST_S - POP_INTERVAL_FIRST_S) * Math.min(1, at);
    }

    if (!this.blasted && this.t >= BOSS_DEATH_BLAST_AT_S) {
      this.blasted = true;
      events.blast = true;
      const cx = this.rect.x + this.rect.w / 2;
      const cy = this.rect.y + this.rect.h / 2;
      const size = Math.max(this.rect.w, this.rect.h);
      this.puffs.push({ x: cx, y: cy, age: -0.15, radius: size * 0.75 });
      for (let i = 0; i < 5; i++) {
        const angle = (i / 5) * Math.PI * 2 + this.random();
        this.puffs.push({
          x: cx + Math.cos(angle) * size * 0.4,
          y: cy + Math.sin(angle) * size * 0.3,
          age: -0.25 * this.random(),
          radius: size * (0.3 + 0.15 * this.random()),
        });
      }
    }
    if (this.t >= BOSS_DEATH_DURATION_S) {
      this.finished = true;
      events.done = true;
    }
    return events;
  }

  /** Draw the explosions and the shockwave over the scene. `ctx` draws in the
   * rect's units; `camX` and `camY` are the view's corner in them. */
  draw(
    ctx: CanvasRenderingContext2D,
    camX: number,
    camY: number,
    colors: BossDeathColors,
    viewReach: number,
  ): void {
    ctx.save();
    for (const puff of this.puffs) {
      if (puff.age < 0 || puff.age >= 1) continue;
      const grown = 1 - (1 - puff.age) ** 2;
      const radius = puff.radius * (0.35 + 0.65 * grown);
      const x = puff.x - camX;
      const y = puff.y - camY;
      ctx.globalAlpha = (1 - puff.age) ** 1.5;
      ctx.fillStyle = colors.hot;
      ctx.beginPath();
      ctx.arc(x, y, radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = colors.core;
      ctx.beginPath();
      ctx.arc(x, y, radius * 0.62 * (1 - puff.age), 0, Math.PI * 2);
      ctx.fill();
    }
    if (this.blasted) {
      const since = (this.t - BOSS_DEATH_BLAST_AT_S) / RING_S;
      if (since < 1) {
        const start = Math.max(this.rect.w, this.rect.h) * 0.4;
        ctx.globalAlpha = 0.8 * (1 - since);
        ctx.strokeStyle = colors.core;
        ctx.lineWidth = 0.75 + 3 * (1 - since);
        ctx.beginPath();
        ctx.arc(
          this.rect.x + this.rect.w / 2 - camX,
          this.rect.y + this.rect.h / 2 - camY,
          start + (viewReach - start) * (1 - (1 - since) ** 2),
          0,
          Math.PI * 2,
        );
        ctx.stroke();
      }
    }
    ctx.restore();
  }
}

const whiteSilhouettes = new WeakMap<object, CanvasImageSource | null>();

/** A sprite's shape in solid white, made once and remembered: laid over the
 * sprite it makes it flash. Null where there is no canvas to make it on. */
export function whiteSilhouette(sprite: CanvasImageSource): CanvasImageSource | null {
  const known = whiteSilhouettes.get(sprite as object);
  if (known !== undefined) return known;
  let white: CanvasImageSource | null = null;
  const width = (sprite as { width?: number }).width ?? 0;
  const height = (sprite as { height?: number }).height ?? 0;
  if (width && height && typeof document !== 'undefined') {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.drawImage(sprite, 0, 0);
      ctx.globalCompositeOperation = 'source-in';
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, width, height);
      white = canvas;
    }
  }
  whiteSilhouettes.set(sprite as object, white);
  return white;
}

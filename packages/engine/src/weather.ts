// Procedural weather / ambient-particle overlays. A small, bounded, screen-space
// particle field (worst case ~144 draw primitives/frame — storm; a unit test
// enforces ≤160), zero allocation after construction, drawn OVER gameplay and
// UNDER the HUD, colored from the game palette so it recolors coherently per
// game. Deterministic from the seed. 'none' is a no-op. Cheap for the Pi 3B+.
import { INTERNAL_HEIGHT, INTERNAL_WIDTH, WEATHER_KINDS, type WeatherKind } from '@sparkade/shared';
import { Rng } from './rng';

export { WEATHER_KINDS };
export type { WeatherKind };

/** How a field is drawn. `pixel` (every game but platformer2): flat squares
 * and one-unit lines on the world's pixel grid. `painted` (platformer2, whose
 * world is drawn at four canvas pixels a unit): the same particles as soft
 * shapes at the canvas's own resolution, moving between grid positions, so
 * the weather sits with painted ground and backdrops instead of over them as
 * big blocks. Same simulation, counts and colors either way. */
export type WeatherStyle = 'pixel' | 'painted';

/** Ambient overlay: advance with fixed dt, then draw (scroll enables parallax;
 * `zoom` is the world's scale, 1 when the world is not zoomed). */
export interface Weather {
  update(dt: number): void;
  draw(ctx: CanvasRenderingContext2D, scrollX: number, scrollY: number, zoom?: number): void;
}

const W = INTERNAL_WIDTH; // 512
const H = INTERNAL_HEIGHT; // 300

function clampByte(v: number): number {
  return Math.max(0, Math.min(255, Math.round(v)));
}
/** Multiply an #rgb or #rrggbb hex by a factor → an rgb() string. */
function shade(hex: string, f: number): string {
  const b = hex.slice(1);
  const h = b.length === 3 ? b[0]! + b[0]! + b[1]! + b[1]! + b[2]! + b[2]! : b;
  return `rgb(${clampByte(parseInt(h.slice(0, 2), 16) * f)},${clampByte(parseInt(h.slice(2, 4), 16) * f)},${clampByte(parseInt(h.slice(4, 6), 16) * f)})`;
}

interface P {
  x: number;
  y: number;
  vx: number;
  vy: number;
  s: number; // size
  ph: number; // phase (flicker/sway/wobble)
  c: string; // baked color
}

type Recycle = 'down' | 'up' | 'wrap';

interface Kind {
  count: number;
  alpha: number;
  parallax: number; // fraction of camera scroll applied to x (depth); ~1 = world-anchored
  flash?: boolean; // periodic full-screen lightning flash over the scene (storm)
  recycle: Recycle;
  colors: (pal: string[]) => string[];
  spawn: (p: P, rng: Rng, cols: string[]) => void;
  step: (p: P, dt: number, t: number) => void;
  render: (ctx: CanvasRenderingContext2D, p: P, t: number) => void;
  /** The `painted` style's drawing of one particle. Positions are in the
   * field's own units (the whole field is the screen); `k` is how many of
   * those make one world unit, so a size times `k` is in world units. */
  paint: (ctx: CanvasRenderingContext2D, p: P, t: number, k: number) => void;
}

const TAU = Math.PI * 2;

/** A soft round mark: a solid core fading out through two fainter rings. */
function softDot(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  radius: number,
  color: string,
  halo = 0.3,
): void {
  const base = ctx.globalAlpha;
  ctx.fillStyle = color;
  for (const [reach, strength] of [
    [1, halo * 0.5],
    [0.72, halo],
    [0.45, 1],
  ] as const) {
    ctx.globalAlpha = base * strength;
    ctx.beginPath();
    ctx.arc(x, y, radius * reach, 0, TAU);
    ctx.fill();
  }
  ctx.globalAlpha = base;
}

/** A thin slanted streak with round ends, for rain. */
function streak(ctx: CanvasRenderingContext2D, p: P, width: number, k: number): void {
  ctx.strokeStyle = p.c;
  ctx.lineWidth = width * k;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(p.x, p.y);
  ctx.lineTo(p.x - p.vx * 0.02 * k, p.y - p.s * k);
  ctx.stroke();
}

/** A pointed leaf or a rounder petal, turned to `angle` and seen at `face`
 * (1 flat on, near 0 edge on), so it reads as tumbling. */
function blade(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  length: number,
  width: number,
  angle: number,
  face: number,
  color: string,
): void {
  const half = length / 2;
  const bulge = Math.max(0.12, Math.abs(face)) * width;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(-half, 0);
  ctx.quadraticCurveTo(0, -bulge, half, 0);
  ctx.quadraticCurveTo(0, bulge, -half, 0);
  ctx.fill();
  ctx.restore();
}

const dot = (ctx: CanvasRenderingContext2D, p: P): void => {
  ctx.fillStyle = p.c;
  ctx.fillRect(Math.round(p.x), Math.round(p.y), p.s, p.s);
};

const KINDS: Partial<Record<WeatherKind, Kind>> = {
  rain: {
    count: 60,
    alpha: 0.55,
    parallax: 0.1,
    recycle: 'down',
    colors: (pal) => [shade(pal[4] ?? '#8fd', 1.1), pal[14] ?? '#cde', pal[15] ?? '#eef'],
    spawn: (p, rng, cols) => {
      p.x = rng.int(0, W);
      p.y = rng.int(-H, H);
      p.vx = 40;
      p.vy = rng.int(420, 560);
      p.s = rng.int(5, 9); // streak length
      p.ph = 0;
      p.c = cols[rng.int(0, cols.length - 1)]!;
    },
    step: (p, dt) => {
      p.x += p.vx * dt;
      p.y += p.vy * dt;
    },
    render: (ctx, p) => {
      ctx.strokeStyle = p.c;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(Math.round(p.x), Math.round(p.y));
      ctx.lineTo(Math.round(p.x - p.vx * 0.02), Math.round(p.y - p.s));
      ctx.stroke();
    },
    paint: (ctx, p, _t, k) => streak(ctx, p, 0.4, k),
  },
  storm: {
    count: 72,
    alpha: 0.6,
    parallax: 0.15,
    flash: true,
    recycle: 'down',
    colors: (pal) => [pal[14] ?? '#cde', shade(pal[4] ?? '#8fd', 1.1)],
    spawn: (p, rng, cols) => {
      p.x = rng.int(-40, W);
      p.y = rng.int(-H, H);
      p.vx = 150;
      p.vy = rng.int(560, 720);
      p.s = rng.int(8, 14);
      p.ph = 0;
      p.c = cols[rng.int(0, cols.length - 1)]!;
    },
    step: (p, dt) => {
      p.x += p.vx * dt;
      p.y += p.vy * dt;
    },
    render: (ctx, p) => {
      ctx.strokeStyle = p.c;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(Math.round(p.x), Math.round(p.y));
      ctx.lineTo(Math.round(p.x - p.vx * 0.02), Math.round(p.y - p.s));
      ctx.stroke();
    },
    paint: (ctx, p, _t, k) => streak(ctx, p, 0.5, k),
  },
  snow: {
    count: 90,
    alpha: 0.9,
    parallax: 0.2,
    recycle: 'down',
    colors: (pal) => [pal[15] ?? '#fff', pal[15] ?? '#fff', pal[14] ?? '#dde'],
    spawn: (p, rng, cols) => {
      p.x = rng.int(0, W);
      p.y = rng.int(-H, H);
      p.vx = 0;
      p.vy = rng.int(22, 50);
      p.s = rng.int(2, 3);
      p.ph = rng.range(0, Math.PI * 2);
      p.c = cols[rng.int(0, cols.length - 1)]!;
    },
    step: (p, dt, t) => {
      p.y += p.vy * dt;
      p.x += Math.sin(t * 1.5 + p.ph) * 16 * dt;
    },
    render: dot,
    paint: (ctx, p, _t, k) => softDot(ctx, p.x, p.y, p.s * 0.6 * k, p.c, 0.35),
  },
  embers: {
    count: 72,
    alpha: 0.95,
    parallax: 0.65, // embers drift up from world fires — anchor them
    recycle: 'up',
    // hot spark: orange-forward with white-hot tips (reads apart from gold fireflies)
    colors: (pal) => [pal[12] ?? '#fa0', pal[12] ?? '#fa0', pal[13] ?? '#fd5', pal[15] ?? '#fff'],
    spawn: (p, rng, cols) => {
      p.x = rng.int(0, W);
      p.y = rng.int(0, 2 * H);
      p.vx = 0;
      p.vy = -rng.int(32, 74);
      p.s = rng.int(2, 3);
      p.ph = rng.range(0, Math.PI * 2);
      p.c = cols[rng.int(0, cols.length - 1)]!;
    },
    step: (p, dt, t) => {
      p.y += p.vy * dt;
      p.x += Math.sin(t * 3 + p.ph) * 22 * dt;
    },
    render: (ctx, p, t) => {
      ctx.globalAlpha *= 0.6 + 0.4 * Math.sin(t * 8 + p.ph); // flicker, never fully out
      dot(ctx, p);
    },
    paint: (ctx, p, t, k) => {
      ctx.globalAlpha *= 0.6 + 0.4 * Math.sin(t * 8 + p.ph);
      softDot(ctx, p.x, p.y, p.s * 0.7 * k, p.c, 0.25); // a glow around a hot core
    },
  },
  ash: {
    count: 80,
    alpha: 0.65,
    parallax: 0.12,
    recycle: 'down',
    // grey flecks: light-grey slot + a darker grey, so it reads as ash not colour
    colors: (pal) => [pal[14] ?? '#99a', shade(pal[14] ?? '#99a', 0.72), pal[14] ?? '#99a'],
    spawn: (p, rng, cols) => {
      p.x = rng.int(0, W);
      p.y = rng.int(-H, H);
      p.vx = 0;
      p.vy = rng.int(16, 38);
      p.s = rng.int(1, 2);
      p.ph = rng.range(0, Math.PI * 2);
      p.c = cols[rng.int(0, cols.length - 1)]!;
    },
    step: (p, dt, t) => {
      p.y += p.vy * dt;
      p.x += Math.sin(t + p.ph) * 9 * dt;
    },
    render: dot,
    paint: (ctx, p, t, k) =>
      blade(
        ctx,
        p.x,
        p.y,
        (p.s * 0.9 + 0.6) * k,
        0.8 * k,
        t * 0.7 + p.ph,
        Math.sin(t * 1.3 + p.ph),
        p.c,
      ),
  },
  leaves: {
    count: 30,
    alpha: 0.85,
    parallax: 0.5, // leaves fall through the world — anchor them a bit
    recycle: 'down',
    colors: (pal) => [pal[6] ?? '#7d4', pal[13] ?? '#fd5', pal[12] ?? '#fa0'],
    spawn: (p, rng, cols) => {
      p.x = rng.int(0, W);
      p.y = rng.int(-H, H);
      p.vx = rng.int(-10, 30);
      p.vy = rng.int(30, 60);
      p.s = rng.int(2, 4);
      p.ph = rng.range(0, Math.PI * 2);
      p.c = cols[rng.int(0, cols.length - 1)]!;
    },
    step: (p, dt, t) => {
      p.y += p.vy * dt;
      p.x += (p.vx + Math.sin(t * 2 + p.ph) * 40) * dt;
    },
    render: (ctx, p, t) => {
      // tumble: width pulses so the flake reads as spinning
      const w = 1 + Math.round((0.5 + 0.5 * Math.abs(Math.sin(t * 4 + p.ph))) * p.s);
      ctx.fillStyle = p.c;
      ctx.fillRect(Math.round(p.x), Math.round(p.y), w, p.s);
    },
    paint: (ctx, p, t, k) =>
      // turns as it falls and flips face to edge
      blade(ctx, p.x, p.y, (p.s + 2.5) * k, 2.4 * k, t * 1.4 + p.ph, Math.sin(t * 4 + p.ph), p.c),
  },
  petals: {
    count: 48,
    alpha: 0.88,
    parallax: 0.5, // petals drift through the world — anchor them a bit
    recycle: 'down',
    colors: (pal) => [pal[15] ?? '#fff', pal[15] ?? '#fff', pal[6] ?? '#f9c', pal[14] ?? '#ecd'],
    spawn: (p, rng, cols) => {
      p.x = rng.int(0, W);
      p.y = rng.int(-H, H);
      p.vx = rng.int(-8, 24);
      p.vy = rng.int(22, 44);
      p.s = rng.int(2, 4);
      p.ph = rng.range(0, Math.PI * 2);
      p.c = cols[rng.int(0, cols.length - 1)]!;
    },
    step: (p, dt, t) => {
      p.y += p.vy * dt;
      p.x += (p.vx + Math.sin(t * 1.8 + p.ph) * 34) * dt;
    },
    render: (ctx, p, t) => {
      // softer tumble than leaves: pulses width but keeps a rounder 2px-ish body
      const w = 1 + Math.round((0.5 + 0.5 * Math.abs(Math.sin(t * 3 + p.ph))) * p.s);
      ctx.fillStyle = p.c;
      ctx.fillRect(Math.round(p.x), Math.round(p.y), w, Math.max(2, p.s - 1));
    },
    paint: (ctx, p, t, k) =>
      // shorter and rounder than a leaf, with a gentler turn
      blade(
        ctx,
        p.x,
        p.y,
        (p.s * 0.6 + 1.4) * k,
        2 * k,
        t * 0.9 + p.ph,
        Math.sin(t * 3 + p.ph),
        p.c,
      ),
  },
  fog: {
    count: 5,
    alpha: 0.2,
    parallax: 0.05,
    recycle: 'wrap',
    // light slots so a band reads over both the dark top and the light band
    colors: (pal) => [pal[14] ?? '#99a', shade(pal[4] ?? '#446', 1.4)],
    spawn: (p, rng, cols) => {
      p.x = rng.int(-W, W);
      p.y = rng.int(40, H - 40);
      p.vx = rng.chance(0.5) ? rng.int(6, 16) : -rng.int(6, 16);
      p.vy = 0;
      p.s = rng.int(70, 150); // band width
      p.ph = rng.int(24, 42); // band height
      p.c = cols[rng.int(0, cols.length - 1)]!;
    },
    step: (p, dt) => {
      p.x += p.vx * dt;
    },
    render: (ctx, p) => {
      const x = Math.round(p.x);
      const y = Math.round(p.y);
      const bw = p.s;
      const h3 = Math.max(2, Math.round(p.ph / 3));
      const base = ctx.globalAlpha;
      ctx.fillStyle = p.c;
      // faint / solid / faint strips give the band soft top & bottom edges
      for (let k = 0; k < 3; k++) {
        ctx.globalAlpha = base * (k === 1 ? 1 : 0.45);
        ctx.fillRect(x, y + k * h3, bw, h3);
        ctx.fillRect(x - W, y + k * h3, bw, h3); // wrap seam
      }
      ctx.globalAlpha = base;
    },
    paint: (ctx, p) => {
      // a bank with no edges: nested ovals, each fainter and wider
      const base = ctx.globalAlpha;
      ctx.fillStyle = p.c;
      for (const x of [p.x, p.x - W]) {
        for (let k = 0; k < 4; k++) {
          ctx.globalAlpha = base * 0.3;
          ctx.beginPath();
          ctx.ellipse(
            x + p.s / 2,
            p.y + p.ph / 2,
            (p.s / 2) * (1 - k * 0.2),
            (p.ph / 2) * (1 - k * 0.2),
            0,
            0,
            TAU,
          );
          ctx.fill();
        }
      }
      ctx.globalAlpha = base;
    },
  },
  bubbles: {
    count: 34,
    alpha: 0.5,
    parallax: 0.85, // bubbles rise from the world, not the camera — anchor them
    recycle: 'up',
    colors: (pal) => [pal[14] ?? '#adf', pal[15] ?? '#fff'],
    spawn: (p, rng, cols) => {
      p.x = rng.int(0, W);
      p.y = rng.int(0, 2 * H);
      p.vx = 0;
      p.vy = -rng.int(24, 54);
      p.s = rng.int(2, 5);
      p.ph = rng.range(0, Math.PI * 2);
      p.c = cols[rng.int(0, cols.length - 1)]!;
    },
    step: (p, dt, t) => {
      p.y += p.vy * dt;
      p.x += Math.sin(t * 2 + p.ph) * 12 * dt;
    },
    render: (ctx, p) => {
      ctx.strokeStyle = p.c;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(Math.round(p.x), Math.round(p.y), p.s, 0, Math.PI * 2);
      ctx.stroke();
    },
    paint: (ctx, p, _t, k) => {
      const r = p.s * 0.8 * k;
      ctx.strokeStyle = p.c;
      ctx.lineWidth = 0.35 * k;
      ctx.beginPath();
      ctx.arc(p.x, p.y, r, 0, TAU);
      ctx.stroke();
      // a glint at the upper left
      ctx.fillStyle = p.c;
      ctx.beginPath();
      ctx.arc(p.x - r * 0.38, p.y - r * 0.38, r * 0.18, 0, TAU);
      ctx.fill();
    },
  },
  fireflies: {
    count: 40,
    alpha: 1,
    parallax: 0.7, // fireflies hover in the world — anchor them
    recycle: 'wrap',
    // classic yellow-green glow: gold + green, no orange, to read apart from embers
    colors: (pal) => [pal[13] ?? '#fd5', pal[13] ?? '#fd5', pal[6] ?? '#af6', pal[6] ?? '#af6'],
    spawn: (p, rng, cols) => {
      p.x = rng.int(0, W);
      p.y = rng.int(0, H);
      p.vx = rng.int(-16, 16);
      p.vy = rng.int(-10, 10);
      p.s = rng.int(2, 3);
      p.ph = rng.range(0, Math.PI * 2);
      p.c = cols[rng.int(0, cols.length - 1)]!;
    },
    step: (p, dt, t) => {
      p.x += (p.vx + Math.sin(t + p.ph) * 12) * dt;
      p.y += (p.vy + Math.cos(t * 0.8 + p.ph) * 10) * dt;
    },
    render: (ctx, p, t) => {
      const g = 0.5 + 0.5 * Math.sin(t * 4 + p.ph);
      ctx.globalAlpha *= 0.15 + 0.85 * g * g; // pulse, but a faint glow always lingers
      const s = p.s + (g > 0.8 ? 1 : 0); // brightest glints swell to a clear glint
      ctx.fillStyle = p.c;
      ctx.fillRect(Math.round(p.x), Math.round(p.y), s, s);
    },
    paint: (ctx, p, t, k) => {
      const g = 0.5 + 0.5 * Math.sin(t * 4 + p.ph);
      ctx.globalAlpha *= 0.15 + 0.85 * g * g;
      softDot(ctx, p.x, p.y, (p.s * 0.6 + g * 0.6) * k, p.c, 0.3);
    },
  },
  dust: {
    count: 68,
    alpha: 0.5,
    parallax: 0.14,
    recycle: 'wrap',
    colors: (pal) => [pal[14] ?? '#ccb', pal[14] ?? '#ccb', shade(pal[4] ?? '#987', 1.3)],
    spawn: (p, rng, cols) => {
      p.x = rng.int(0, W);
      p.y = rng.int(0, H);
      p.vx = rng.int(8, 26);
      p.vy = rng.int(-4, 6);
      p.s = rng.chance(0.3) ? 2 : 1; // mostly fine motes, a few slightly larger
      p.ph = rng.range(0, Math.PI * 2);
      p.c = cols[rng.int(0, cols.length - 1)]!;
    },
    step: (p, dt, t) => {
      p.x += p.vx * dt;
      p.y += (p.vy + Math.sin(t * 0.6 + p.ph) * 6) * dt;
    },
    render: dot,
    paint: (ctx, p, _t, k) => softDot(ctx, p.x, p.y, p.s * 0.5 * k, p.c, 0.4),
  },
};

class NoWeather implements Weather {
  update(): void {}
  draw(): void {}
}

// Lightning flash envelope: a bright attack that flickers and decays over ~0.24s,
// so a storm periodically lights the whole scene white. Drawn over gameplay (but
// under the HUD/particles), a full-screen wash that reads as a distant strike.
const FLASH_DUR = 0.24;
const FLASH_COLOR = '#eef2ff';
function flashAlpha(t: number): number {
  const decay = Math.exp(-t * 13);
  const flicker = 0.6 + 0.4 * Math.sin(t * 85);
  return Math.max(0, Math.min(0.6, 0.6 * decay * flicker));
}

/** How far past the top or bottom edge a particle goes before it comes round. */
const RECYCLE_MARGIN = 24;

class Field implements Weather {
  private ps: P[];
  private t = 0;
  private flashT = -1; // elapsed time within the current flash, or <0 when idle
  private nextFlash = 0;
  private flashRng: Rng;
  constructor(
    private kind: Kind,
    seed: number,
    palette: string[],
    private style: WeatherStyle,
  ) {
    const rng = new Rng(seed ^ 0x77ea731);
    this.flashRng = new Rng(seed ^ 0x1ee7);
    this.nextFlash = this.flashRng.range(1.2, 3.2);
    const cols = kind.colors(palette);
    this.ps = Array.from({ length: kind.count }, () => {
      const p: P = { x: 0, y: 0, vx: 0, vy: 0, s: 1, ph: 0, c: '#fff' };
      kind.spawn(p, rng, cols);
      return p;
    });
  }

  update(dt: number): void {
    this.t += dt;
    if (this.kind.flash) {
      if (this.flashT >= 0) {
        this.flashT += dt;
        if (this.flashT > FLASH_DUR) this.flashT = -1;
      } else if (this.t >= this.nextFlash) {
        this.flashT = 0;
        this.nextFlash = this.t + this.flashRng.range(2.5, 6.5);
      }
    }
    const m = RECYCLE_MARGIN;
    for (const p of this.ps) {
      this.kind.step(p, dt, this.t);
      // recycle off-screen so the field is endless without reallocation
      if (this.kind.recycle === 'down' && p.y > H + m) {
        p.y = -m;
        p.x = ((p.x % W) + W) % W;
      } else if (this.kind.recycle === 'up' && p.y < -m) {
        p.y = H + m;
        p.x = ((p.x % W) + W) % W;
      } else if (this.kind.recycle === 'wrap') {
        p.x = ((p.x % W) + W) % W;
        p.y = ((p.y % H) + H) % H;
      }
    }
  }

  draw(ctx: CanvasRenderingContext2D, scrollX: number, scrollY = 0, zoom = 1): void {
    const base = this.kind.alpha;
    ctx.save();
    if (this.style === 'painted') this.paintField(ctx, scrollX, scrollY, Math.max(1, zoom));
    else {
      const ox = this.kind.parallax ? -Math.round(scrollX * this.kind.parallax) : 0;
      for (const p of this.ps) {
        const realX = p.x;
        p.x = (((realX + ox) % W) + W) % W; // apply parallax without allocating
        ctx.globalAlpha = base; // reset per particle (render may multiply for flicker)
        this.kind.render(ctx, p, this.t);
        p.x = realX;
      }
    }
    if (this.kind.flash && this.flashT >= 0) {
      const a = flashAlpha(this.flashT);
      if (a > 0.02) {
        ctx.globalAlpha = a;
        ctx.fillStyle = FLASH_COLOR;
        ctx.fillRect(0, 0, W, H);
      }
    }
    ctx.restore();
  }

  /** The painted style. The field is one 512 by 300 screen: a zoomed world
   * shows a fraction of that many units, so the pixel style shows only that
   * corner of the field (a zoom of 2: a quarter of the particles, each twice
   * the size) while this fits the whole field to the screen and keeps its
   * sizes in world units (`k` field units to a world unit).
   *
   * The weather is drawn in front of the game, so it must pass at least as
   * fast as the ground does: anything slower seems to travel with the hero.
   * Each particle has a depth of its own, from level with the ground (passes
   * at the ground's speed) to well in front of it (passes 1.4 times as fast
   * and is drawn larger), both ways the camera moves. A kind's `parallax`,
   * which is under 1 for every kind, is for the pixel style only. */
  private paintField(
    ctx: CanvasRenderingContext2D,
    scrollX: number,
    scrollY: number,
    k: number,
  ): void {
    const base = this.kind.alpha;
    const wraps = this.kind.recycle === 'wrap';
    const margin = wraps ? 0 : RECYCLE_MARGIN;
    const span = H + 2 * margin;
    if (k !== 1) ctx.scale(1 / k, 1 / k);
    for (let i = 0; i < this.ps.length; i++) {
      const p = this.ps[i]!;
      const depth = (i * 0.618034) % 1; // spread evenly, the same every frame
      const pass = (1 + 0.4 * depth) * k;
      const realX = p.x;
      const realY = p.y;
      p.x = (((realX - scrollX * pass) % W) + W) % W;
      p.y = ((((realY - scrollY * pass + margin) % span) + span) % span) - margin;
      ctx.globalAlpha = base;
      this.kind.paint(ctx, p, this.t, k * (0.8 + 0.45 * depth));
      p.x = realX;
      p.y = realY;
    }
  }
}

export function makeWeather(
  kind: WeatherKind,
  palette: string[],
  seed: number,
  style: WeatherStyle = 'pixel',
): Weather {
  const k = KINDS[kind];
  return k ? new Field(k, seed, palette, style) : new NoWeather();
}

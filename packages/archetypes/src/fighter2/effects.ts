// The painted fight's sparks and dust: soft pictures made once and drawn big
// for a few frames. Places are screen pixels along the arena, not the screen.

import type { FighterProjectileKind } from '@sparkade/shared';

export type FightEffectKind = 'spark' | 'heavySpark' | 'guard' | 'parry' | 'dust';

interface FightEffect {
  kind: FightEffectKind;
  x: number;
  y: number;
  t: number;
  lasts: number;
  turn: number;
  size: number;
}

const LASTS: Record<FightEffectKind, number> = {
  spark: 0.2,
  heavySpark: 0.28,
  guard: 0.18,
  parry: 0.36,
  dust: 0.45,
};

function picture(size: number, paint: (ctx: CanvasRenderingContext2D) => void): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.translate(size / 2, size / 2);
  paint(ctx);
  return canvas;
}

function star(ctx: CanvasRenderingContext2D, points: number, outer: number, inner: number): void {
  ctx.beginPath();
  for (let i = 0; i < points * 2; i++) {
    // Uneven points: an even star looks like a badge.
    const reach = i % 2 ? inner : outer * (i % 4 ? 0.62 : 1);
    const at = (i / (points * 2)) * Math.PI * 2;
    ctx.lineTo(Math.cos(at) * reach, Math.sin(at) * reach);
  }
  ctx.closePath();
  ctx.fill();
}

function glow(ctx: CanvasRenderingContext2D, radius: number, stops: [number, string][]): void {
  const fill = ctx.createRadialGradient(0, 0, 0, 0, 0, radius);
  for (const [at, color] of stops) fill.addColorStop(at, color);
  ctx.fillStyle = fill;
  ctx.fillRect(-radius, -radius, radius * 2, radius * 2);
}

const burst = (warm: boolean) => (ctx: CanvasRenderingContext2D) => {
  glow(ctx, 128, [
    [0, warm ? 'rgba(255,214,120,0.95)' : 'rgba(170,225,255,0.9)'],
    [0.35, warm ? 'rgba(255,140,40,0.55)' : 'rgba(70,150,255,0.45)'],
    [1, 'rgba(255,120,30,0)'],
  ]);
  ctx.fillStyle = warm ? '#ff9a2e' : '#6cc4ff';
  star(ctx, 10, 124, 34);
  ctx.fillStyle = warm ? '#ffe27a' : '#cfeeff';
  star(ctx, 10, 92, 28);
  ctx.fillStyle = '#ffffff';
  star(ctx, 10, 58, 22);
};

const ring = (ctx: CanvasRenderingContext2D) => {
  glow(ctx, 128, [
    [0, 'rgba(200,240,255,0.0)'],
    [0.55, 'rgba(150,215,255,0.15)'],
    [0.74, 'rgba(235,250,255,0.95)'],
    [0.82, 'rgba(110,190,255,0.6)'],
    [1, 'rgba(80,160,255,0)'],
  ]);
};

/** What a fighter throws: its glow and its body. */
const THROWN: Record<FighterProjectileKind, { glow: string; body: string }> = {
  energyBlast: { glow: '56,190,255', body: '#a8f6ff' },
  fireball: { glow: '255,96,30', body: '#ffca55' },
  frostShard: { glow: '120,200,255', body: '#d8fbff' },
  arcBolt: { glow: '130,110,255', body: '#ffefa0' },
  spiritOrb: { glow: '170,110,240', body: '#ecdcff' },
};

const thrown = (kind: FighterProjectileKind) => (ctx: CanvasRenderingContext2D) => {
  const { glow: outer, body } = THROWN[kind];
  glow(ctx, 128, [
    [0, `rgba(${outer},1)`],
    [0.42, `rgba(${outer},0.62)`],
    [1, `rgba(${outer},0)`],
  ]);
  ctx.fillStyle = body;
  if (kind === 'frostShard') {
    // A long crystal pointing the way it flies.
    ctx.beginPath();
    ctx.moveTo(112, 0);
    ctx.lineTo(10, -34);
    ctx.lineTo(-74, 0);
    ctx.lineTo(10, 34);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(100, 0);
    ctx.lineTo(10, -14);
    ctx.lineTo(-50, 0);
    ctx.closePath();
    ctx.fill();
    return;
  }
  if (kind === 'arcBolt') star(ctx, 7, 74, 30);
  else {
    ctx.beginPath();
    ctx.arc(0, 0, 46, 0, Math.PI * 2);
    ctx.fill();
  }
  glow(ctx, 40, [
    [0, 'rgba(255,255,255,1)'],
    [0.6, 'rgba(255,255,255,0.8)'],
    [1, 'rgba(255,255,255,0)'],
  ]);
};

const puff = (ctx: CanvasRenderingContext2D) =>
  glow(ctx, 128, [
    [0, 'rgba(226,205,190,0.75)'],
    [0.5, 'rgba(206,182,170,0.4)'],
    [1, 'rgba(200,175,165,0)'],
  ]);

export class FightEffects {
  private live: FightEffect[] = [];
  private pictures = {
    spark: picture(256, burst(true)),
    guard: picture(256, burst(false)),
    ring: picture(256, ring),
    puff: picture(256, puff),
  };

  private balls: Partial<Record<FighterProjectileKind, HTMLCanvasElement>> = {};

  clear(): void {
    this.live = [];
  }

  private ball(kind: FighterProjectileKind): HTMLCanvasElement {
    return (this.balls[kind] ??= picture(256, thrown(kind)));
  }

  /** Something in the air between the two, with a short tail behind it. */
  drawThrown(
    ctx: CanvasRenderingContext2D,
    kind: FighterProjectileKind,
    { x, y, way, age }: { x: number; y: number; way: number; age: number },
  ): void {
    const image = this.ball(kind);
    const beat = 1 + Math.sin(age * 38) * 0.06;
    ctx.save();
    ctx.translate(Math.round(x), Math.round(y));
    if (way < 0) ctx.scale(-1, 1);
    for (let n = 3; n > 0; n--) {
      const size = (118 - n * 22) * beat;
      ctx.globalAlpha = 0.5 - n * 0.11;
      const drift = Math.sin(age * 24 + n * 1.7) * 5;
      ctx.drawImage(image, -n * 30 - size / 2, drift - size / 2, size, size);
    }
    ctx.globalAlpha = 1;
    const size = 128 * beat;
    if (kind === 'arcBolt') ctx.rotate(age * 14);
    ctx.drawImage(image, -size / 2, -size / 2, size, size);
    ctx.restore();
  }

  /** The same, growing in the hand of whoever is about to throw it. */
  drawGathering(
    ctx: CanvasRenderingContext2D,
    kind: FighterProjectileKind,
    x: number,
    y: number,
    part: number,
  ): void {
    const size = 30 + 80 * part;
    ctx.save();
    ctx.globalAlpha = 0.35 + 0.65 * part;
    ctx.drawImage(this.ball(kind), Math.round(x - size / 2), Math.round(y - size / 2), size, size);
    ctx.restore();
  }

  add(kind: FightEffectKind, x: number, y: number, size = 1): void {
    this.live.push({ kind, x, y, t: 0, lasts: LASTS[kind], turn: (x * 7.3 + y) % 6.28, size });
  }

  step(dt: number): void {
    for (const e of this.live) e.t += dt;
    this.live = this.live.filter((e) => e.t < e.lasts);
  }

  /** `ctx` is in screen pixels, moved to the arena's place. */
  draw(ctx: CanvasRenderingContext2D, layer: 'ground' | 'front'): void {
    for (const e of this.live) {
      if ((e.kind === 'dust') !== (layer === 'ground')) continue;
      const part = e.t / e.lasts;
      const out = 1 - (1 - part) ** 3;
      const image = {
        spark: this.pictures.spark,
        heavySpark: this.pictures.spark,
        guard: this.pictures.guard,
        parry: this.pictures.ring,
        dust: this.pictures.puff,
      }[e.kind];
      const across =
        e.size *
        {
          spark: 70 + 80 * out,
          heavySpark: 110 + 130 * out,
          guard: 46 + 54 * out,
          parry: 60 + 220 * out,
          dust: 50 + 130 * out,
        }[e.kind];
      ctx.save();
      ctx.globalAlpha = Math.min(1, (1 - part) * (e.kind === 'dust' ? 0.8 : 1.7));
      ctx.translate(e.x, e.y);
      if (e.kind === 'dust')
        ctx.drawImage(image, -across / 2, -across * 0.2, across, across * 0.32);
      else {
        ctx.rotate(e.turn);
        ctx.drawImage(image, -across / 2, -across / 2, across, across);
      }
      ctx.restore();
    }
  }
}

// Painted games draw particles as soft fading dots at their exact position;
// every other game keeps hard squares on the pixel grid.
import { describe, expect, it } from 'vitest';
import { ParticleSystem, softParticleRadius } from '../src/particles';
import type { Renderer } from '../src/renderer';

function renderer() {
  const calls: string[] = [];
  const ctx = {
    globalAlpha: 1,
    fillStyle: '',
    beginPath: () => calls.push('beginPath'),
    arc: (x: number, y: number, radius: number) => calls.push(`arc ${x} ${y} ${radius}`),
    fill: () => calls.push('fill'),
  };
  const r = {
    ctx,
    rect: (x: number, y: number, w: number, h: number) => calls.push(`rect ${x} ${y} ${w} ${h}`),
  } as unknown as Renderer;
  return { r, ctx, calls };
}

describe('particles', () => {
  it('are hard squares unless the game asks for soft ones', () => {
    const particles = new ParticleSystem();
    particles.burst(10, 20, 1, { speed: 0, gravity: 0, size: 2 });
    const { r, calls } = renderer();
    particles.render(r, 0, 0);
    expect(calls).toEqual(['rect 9 19 2 2']);
  });

  it('are round dots at their exact position when soft, leaving the alpha as it was', () => {
    const particles = new ParticleSystem();
    particles.soft = true;
    particles.burst(10.25, 20.5, 1, { speed: 0, gravity: 0, size: 2 });
    const { r, ctx, calls } = renderer();
    particles.render(r, 4, 0);
    expect(calls).toEqual(['beginPath', `arc 6.25 20.5 ${softParticleRadius(2, 1)}`, 'fill']);
    expect(ctx.globalAlpha).toBe(1);
  });

  it('shrink as they fade', () => {
    expect(softParticleRadius(2, 1)).toBeGreaterThan(softParticleRadius(2, 0.2));
    expect(softParticleRadius(1, 0)).toBeGreaterThan(0);
  });
});

// A game's screens outside play get their frame, colours and backdrop from
// its seed. Every colour scheme must stay readable on any game's palette.
import { describe, expect, it } from 'vitest';
import { contrastRatio, makeUiTheme } from '../src/theme';
import { UI_FRAMES, UI_PATTERNS, UI_SCHEMES, uiKitFor } from '../src/ui-kit';
import { familyBackdrop, familyPanel } from '../src/presentation';
import type { Renderer } from '../src/renderer';

const PALETTES = [
  // The stock palette, a warm snow game, a green-on-black one, and a pale one.
  [
    '#000000',
    '#1a1c2c',
    '#29366f',
    '#3b5dc9',
    '#41a6f6',
    '#38b764',
    '#a7f070',
    '#ffcd75',
    '#b13e53',
    '#ef7d57',
    '#5d275d',
    '#e04040',
    '#ffa300',
    '#ffd75e',
    '#94b0c2',
    '#f4f4f4',
  ],
  [
    '#000000',
    '#14101f',
    '#1b2140',
    '#2c3a66',
    '#46648f',
    '#c2491d',
    '#ef7d24',
    '#ffb54a',
    '#2f6f5f',
    '#55a284',
    '#a87c3e',
    '#e04a3a',
    '#ff8f5a',
    '#ffd23e',
    '#ffe8ad',
    '#fff8ea',
  ],
  [
    '#000000',
    '#0c0e0d',
    '#171a1c',
    '#333a38',
    '#5a655e',
    '#2ee08a',
    '#1f9d63',
    '#a8f5cf',
    '#4a6db5',
    '#7a97d8',
    '#263256',
    '#d43a2a',
    '#ff9e3a',
    '#ffcf3e',
    '#c4ccc0',
    '#eef2ea',
  ],
  [
    '#202020',
    '#6b5d7a',
    '#c9b8d8',
    '#e0d4ea',
    '#f0e8f6',
    '#f6c1d0',
    '#f9d9a8',
    '#fff3c4',
    '#b8e0d2',
    '#d6f0e6',
    '#d8c7a8',
    '#f0a0a0',
    '#ffd0a0',
    '#fff0a0',
    '#f4f0f8',
    '#ffffff',
  ],
];

describe("a game's kit", () => {
  it('is fixed by the seed and drawn from the lists', () => {
    expect(uiKitFor(2074268101)).toEqual(uiKitFor(2074268101));
    for (const seed of [0, 1, 2, 50958167, 2074268101, -7, 2 ** 31, Number.NaN]) {
      const kit = uiKitFor(seed);
      expect(UI_FRAMES).toContain(kit.frame);
      expect(UI_SCHEMES).toContain(kit.scheme);
      expect(UI_PATTERNS).toContain(kit.pattern);
    }
  });

  it('spreads games over every frame, scheme and pattern', () => {
    const frames = new Map<string, number>();
    const schemes = new Map<string, number>();
    const patterns = new Map<string, number>();
    const whole = new Set<string>();
    for (let seed = 1; seed <= 3000; seed++) {
      const kit = uiKitFor(seed * 7919);
      frames.set(kit.frame, (frames.get(kit.frame) ?? 0) + 1);
      schemes.set(kit.scheme, (schemes.get(kit.scheme) ?? 0) + 1);
      patterns.set(kit.pattern, (patterns.get(kit.pattern) ?? 0) + 1);
      whole.add(`${kit.frame}/${kit.scheme}/${kit.pattern}`);
    }
    // Each choice gets a fair share (within a third of even), and most of the
    // 378 combinations turn up.
    for (const [counts, size] of [
      [frames, UI_FRAMES.length],
      [schemes, UI_SCHEMES.length],
      [patterns, UI_PATTERNS.length],
    ] as const) {
      expect(counts.size).toBe(size);
      for (const n of counts.values()) {
        expect(n).toBeGreaterThan((3000 / size) * 0.67);
        expect(n).toBeLessThan((3000 / size) * 1.33);
      }
    }
    expect(whole.size).toBeGreaterThan(350);
  });
});

describe.each(UI_SCHEMES)('the %s scheme', (scheme) => {
  it.each(PALETTES.map((p, i) => [i, p] as const))('reads on palette %i', (_i, palette) => {
    const t = makeUiTheme(palette, 'arcade', scheme);
    expect(contrastRatio(t.text, t.panelBg)).toBeGreaterThanOrEqual(7);
    expect(contrastRatio(t.heading, t.panelBg)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(t.dim, t.panelBg)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(t.bossName, t.panelBg)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(t.cursor, t.panelBg)).toBeGreaterThanOrEqual(3);
    expect(contrastRatio(t.panelBorder, t.panelBg)).toBeGreaterThanOrEqual(2.5);
    expect(contrastRatio(t.screenText, t.screenBg)).toBeGreaterThanOrEqual(4.5);
    // The header band is the panel, a little see-through.
    expect(t.hudBand).toMatch(/^#[0-9a-f]{8}$/);
  });

  it('is the same for every family', () => {
    expect(makeUiTheme(PALETTES[1]!, 'storybook', scheme)).toEqual(
      makeUiTheme(PALETTES[1]!, 'tech', scheme),
    );
  });
});

describe('the family looks without a kit', () => {
  it('keeps the colours games had before', () => {
    const arcade = makeUiTheme(PALETTES[1]!, 'arcade');
    expect(arcade.heading).toBe('#ffd23e');
    expect(arcade.panelBg).toBe('rgb(14,17,32)');
    expect(arcade.hudBand).toBe('#05070eef');
    expect(makeUiTheme(PALETTES[1]!, 'storybook').panelBg).toBe('#f3e4bf');
  });
});

describe.each(UI_FRAMES)('the %s frame', (frame) => {
  function recorder() {
    const rects: { x: number; y: number; w: number; h: number }[] = [];
    const rect = (x: number, y: number, w: number, h: number) => rects.push({ x, y, w, h });
    const r = {
      presentationFamily: 'arcade',
      uiKit: { frame, scheme: 'night', pattern: 'plain' },
      theme: makeUiTheme(PALETTES[0]!, 'arcade', 'night'),
      clear() {},
      rect,
      frame(x: number, y: number, w: number, h: number, _c: string, t = 1) {
        rect(x, y, w, t);
        rect(x, y + h - t, w, t);
        rect(x, y, t, h);
        rect(x + w - t, y, t, h);
      },
    } as unknown as Renderer;
    return { r, rects };
  }

  it('stays close around its panel, large or small', () => {
    for (const [x, y, w, h] of [
      [24, 32, 464, 234],
      [5, 4, 155, 38],
    ] as const) {
      const { r, rects } = recorder();
      familyPanel(r, x, y, w, h);
      expect(rects.length).toBeGreaterThan(1);
      for (const q of rects) {
        expect(q.w).toBeGreaterThan(0);
        expect(q.h).toBeGreaterThan(0);
        expect(q.x).toBeGreaterThanOrEqual(x - 3);
        expect(q.y).toBeGreaterThanOrEqual(y - 3);
        expect(q.x + q.w).toBeLessThanOrEqual(x + w + 5);
        expect(q.y + q.h).toBeLessThanOrEqual(y + h + 5);
      }
    }
  });
});

describe.each(UI_PATTERNS)('the %s backdrop', (pattern) => {
  it('is cheap to draw', () => {
    let rects = 0;
    const r = {
      presentationFamily: 'arcade',
      uiKit: { frame: 'double', scheme: 'night', pattern },
      theme: makeUiTheme(PALETTES[0]!, 'arcade', 'night'),
      clear() {},
      rect() {
        rects++;
      },
      frame() {
        rects += 4;
      },
    } as unknown as Renderer;
    familyBackdrop(r);
    // A weak device draws these every frame of every card.
    expect(rects).toBeLessThanOrEqual(300);
  });
});

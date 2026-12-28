// The player's portraits in a painted V2 game: which are cut, which is painted,
// and what is shown when one of them cannot be.
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { UnusablePaintingError } from '../src/assets/shooter2-raster';
import { bustOrNone, ownPortraits, sadPrompt } from '../src/pipeline/own-portraits';
import type { PaintAsk, PaintKit } from '../src/pipeline/painting';

const square = (background: string) =>
  sharp({ create: { width: 300, height: 300, channels: 3, background } })
    .png()
    .toBuffer();
const kitWith = async (paint: (ask: PaintAsk) => Promise<Buffer>, photo = true) => {
  const asked: PaintAsk[] = [];
  const kit = {
    world: null,
    version: 'test',
    model: 'test',
    ...(photo ? { photo: await square('#7b4d34') } : {}),
    paint: (ask: PaintAsk) => {
      asked.push(ask);
      return paint(ask);
    },
    cache: { getOrCompute: (_: string, make: () => Promise<unknown>) => make() },
    rethrow: () => {},
    note: () => {},
  } as unknown as PaintKit;
  return { kit, asked };
};
const about = { role: 'game-sad', lost: 'the game' };

describe('the player’s own portraits', () => {
  it('are the cut, and one repaint of it for the defeat', async () => {
    const bust = await square('#806040');
    const { kit, asked } = await kitWith(() => square('#846444'));
    const portrait = ownPortraits(kit, about, async () => bust);
    expect(await sharp((await portrait('calm'))!).metadata()).toMatchObject({ width: 128 });
    expect(asked).toEqual([]);
    const sad = await sharp((await portrait('sad'))!).stats();
    expect(sad.channels[0]!.mean).toBeCloseTo(0x84, 0);
    expect(asked).toHaveLength(1);
    expect(asked[0]).toMatchObject({ role: 'game-sad', prompt: sadPrompt('the game') });
    expect(asked[0]!.image).toBe(bust);
    // Danny wants it loud and funny, on somebody who is still the player.
    expect(asked[0]!.prompt).toMatch(/lost the game .*streams of tears/);
    expect(asked[0]!.prompt).toContain('the same drawing of the same person');
  });

  it('are both the cut when the repaint fails, or shows somebody else', async () => {
    const bust = await square('#806040');
    for (const paint of [() => square('#c0a080'), () => Promise.reject(new Error('refused'))]) {
      const { kit, asked } = await kitWith(paint);
      const portrait = ownPortraits(
        kit,
        { ...about, finish: async (cut) => cut },
        async () => bust,
      );
      expect(await portrait('sad')).toBe(bust);
      expect(asked.map(({ role }) => role)).toEqual(['game-sad', 'game-sad-try2']);
    }
  });

  it('are none without a photo, or when the sheet shows no head and shoulders', async () => {
    const without = await kitWith(() => square('#806040'), false);
    const portrait = ownPortraits(without.kit, about, () => square('#806040'));
    expect([await portrait('calm'), await portrait('sad')]).toEqual([null, null]);
    const { kit, asked } = await kitWith(() => square('#806040'));
    const none = ownPortraits(kit, about, () =>
      bustOrNone(Promise.reject(new UnusablePaintingError('nobody there'))),
    );
    expect([await none('calm'), await none('sad')]).toEqual([null, null]);
    expect([...without.asked, ...asked]).toEqual([]);
    // Anything else that goes wrong is not taken for a bad sheet.
    await expect(bustOrNone(Promise.reject(new Error('disk full')))).rejects.toThrow('disk full');
  });
});

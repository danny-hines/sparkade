import { describe, expect, it } from 'vitest';
import type { Fighter2Art } from '../src';
import { sheetList, withSheetList } from '../src';

const letters = (text: string) => [...text].map((letter) => letter.charCodeAt(0));
/** A WebP file with one part in it, of an odd size: those are padded. */
const webp = () => {
  const part = [...letters('VP8X'), 3, 0, 0, 0, 1, 2, 3, 0];
  return new Uint8Array([
    ...letters('RIFF'),
    ...[4 + part.length, 0, 0, 0],
    ...letters('WEBP'),
    ...part,
  ]);
};
const art = (name = 'idle0') =>
  ({
    frames: { [name]: { sx: 1, sy: 1, w: 9, h: 9, x: 0, y: -9, tip: { x: 9, y: 4 } } },
    moves: { idle: { frames: [name], beatS: 0.2 } },
    face: { x: 1, y: 20, size: 96 },
    mix: { body: 'lean' },
  }) as unknown as Fighter2Art;

describe('a fighter’s sheet that says what is where in it', () => {
  it('gives back the list it was given, behind the same picture', () => {
    for (const name of ['idle0', 'a', 'ab', 'é']) {
      const sheet = withSheetList(webp(), art(name));
      expect(sheetList(sheet)).toEqual(art(name));
      expect(sheet.length % 2).toBe(0);
      // The size in the file's head covers all of it, and the picture is as it was.
      expect(new DataView(sheet.buffer).getUint32(4, true)).toBe(sheet.length - 8);
      expect([...sheet.subarray(8, webp().length)]).toEqual([...webp().subarray(8)]);
    }
  });

  it('reads it from the middle of a larger piece of memory', () => {
    const sheet = withSheetList(webp(), art());
    const around = new Uint8Array(sheet.length + 7);
    around.set(sheet, 5);
    expect(sheetList(around.subarray(5, 5 + sheet.length))).toEqual(art());
  });

  it('has none for a sheet without one, one cut short, or something else', () => {
    expect(sheetList(webp())).toBeNull();
    expect(sheetList(withSheetList(webp(), art()).subarray(0, 60))).toBeNull();
    expect(sheetList(withSheetList(webp(), {} as Fighter2Art))).toBeNull();
    expect(sheetList(new Uint8Array(letters('<html>not a picture</html>')))).toBeNull();
    expect(() => withSheetList(new Uint8Array(30), art())).toThrow(/WebP/);
  });
});

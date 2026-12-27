// A painted fighter's sheet says itself what is where in it: its list of
// frames rides in the WebP file, after the picture. So a build screen can show
// a fighter as soon as its sheet is there, and a sheet that is painted again
// never meets the list of the one before. Picture readers skip the part they do
// not know. The game itself reads the one list of all its art
// (`Fighter2ArtManifest`).
import type { Fighter2Art } from './fighter2';

/** The name of the part of the file, four letters as the format wants. */
const PART = 'spkF';

const word = (bytes: Uint8Array, at: number): string =>
  String.fromCharCode(...bytes.subarray(at, at + 4));
const sizeAt = (bytes: Uint8Array, at: number): number =>
  new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(at, true);
const isWebp = (bytes: Uint8Array): boolean =>
  bytes.length > 12 && word(bytes, 0) === 'RIFF' && word(bytes, 8) === 'WEBP';

/** Each part of the file: its name, and where what is in it begins and ends. */
function* parts(bytes: Uint8Array): Generator<{ name: string; from: number; to: number }> {
  for (let at = 12; at + 8 <= bytes.length;) {
    const size = sizeAt(bytes, at + 4);
    yield { name: word(bytes, at), from: at + 8, to: at + 8 + size };
    at += 8 + size + (size % 2);
  }
}

/** The same picture with its list in it. */
export function withSheetList(webp: Uint8Array, art: Fighter2Art): Uint8Array {
  if (!isWebp(webp)) throw new Error('A fighter’s sheet must be a WebP picture');
  const list = new TextEncoder().encode(JSON.stringify(art));
  const whole = new Uint8Array(webp.length + 8 + list.length + (list.length % 2));
  whole.set(webp);
  whole.set(
    [...PART].map((letter) => letter.charCodeAt(0)),
    webp.length,
  );
  const view = new DataView(whole.buffer);
  view.setUint32(webp.length + 4, list.length, true);
  whole.set(list, webp.length + 8);
  view.setUint32(4, whole.length - 8, true);
  return whole;
}

/** The list a sheet carries, or null: one made before they did has none. */
export function sheetList(webp: Uint8Array): Fighter2Art | null {
  if (!isWebp(webp)) return null;
  for (const { name, from, to } of parts(webp)) {
    if (name !== PART || to > webp.length) continue;
    try {
      const art = JSON.parse(new TextDecoder().decode(webp.subarray(from, to))) as Fighter2Art;
      return art && art.frames && art.moves && art.face ? art : null;
    } catch {
      return null;
    }
  }
  return null;
}

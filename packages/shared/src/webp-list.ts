// A painted picture that says itself what is where in it: a list (JSON) rides in
// the WebP file, in a part of its own after the picture. So a build screen can
// use a picture as soon as it is there, and one that is painted again never meets
// the list of the one before. Picture readers skip the part they do not know.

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

/** The same picture with a list in it. `part`: the name of its part of the file,
 * four letters as the format wants. */
export function withList(webp: Uint8Array, part: string, about: unknown): Uint8Array {
  if (!isWebp(webp)) throw new Error('A picture with a list must be a WebP picture');
  const list = new TextEncoder().encode(JSON.stringify(about));
  const whole = new Uint8Array(webp.length + 8 + list.length + (list.length % 2));
  whole.set(webp);
  whole.set(
    [...part].map((letter) => letter.charCodeAt(0)),
    webp.length,
  );
  const view = new DataView(whole.buffer);
  view.setUint32(webp.length + 4, list.length, true);
  whole.set(list, webp.length + 8);
  view.setUint32(4, whole.length - 8, true);
  return whole;
}

/** The list a picture carries, or null: what is in the file is not checked. */
export function listIn(webp: Uint8Array, part: string): unknown {
  if (!isWebp(webp)) return null;
  for (const { name, from, to } of parts(webp)) {
    if (name !== part || to > webp.length) continue;
    try {
      return JSON.parse(new TextDecoder().decode(webp.subarray(from, to))) as unknown;
    } catch {
      return null;
    }
  }
  return null;
}

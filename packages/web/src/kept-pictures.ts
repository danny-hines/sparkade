// The pictures of a stored game that may still be in the making. Its loader
// asks for all of them each time something new was stored; the ones it has by
// the same address, which names their content, are not loaded again.
import { GENERATED_GAME_ASSET_FILES, type GeneratedGameAssetRole } from '@sparkade/shared';
import type { AssetFileName } from './api';
import { loadPicture } from './load-picture';

export type UrlFor = (filename: AssetFileName) => string;

export const addressOf = (urlFor: UrlFor, role: GeneratedGameAssetRole): string =>
  urlFor(GENERATED_GAME_ASSET_FILES[role]);

/** The file a stored game's pictures are read by. */
export async function loadArtList<List extends { version: number }>(
  urlFor: UrlFor,
  role: GeneratedGameAssetRole,
): Promise<List> {
  const response = await fetch(addressOf(urlFor, role));
  if (!response.ok) throw new Error(`the list of its art: HTTP ${response.status}`);
  const about = (await response.json()) as List;
  if (about.version !== 1) throw new Error('its art is of a later version');
  return about;
}

export class KeptPictures {
  private kept = new Map<string, { url: string; image: Promise<HTMLImageElement> }>();

  load(urlFor: UrlFor, role: GeneratedGameAssetRole): Promise<HTMLImageElement> {
    const url = addressOf(urlFor, role);
    const had = this.kept.get(role);
    if (had?.url === url) return had.image;
    const image = loadPicture(url);
    const entry = { url, image };
    this.kept.set(role, entry);
    // One that did not arrive is asked for again the next time.
    image.catch(() => {
      if (this.kept.get(role) === entry) this.kept.delete(role);
    });
    return image;
  }
}

export const samePictures = (a: readonly unknown[], b: readonly unknown[]): boolean =>
  a.length === b.length && a.every((image, n) => image === b[n]);

interface Place {
  pieces: readonly { image: unknown }[];
  painted?: number;
}
/** Whether a place looks as it did, piece by piece. */
export const samePlace = (had: Place | undefined, now: Place): boolean =>
  !!had &&
  had.painted === now.painted &&
  samePictures(
    had.pieces.map(({ image }) => image),
    now.pieces.map(({ image }) => image),
  );

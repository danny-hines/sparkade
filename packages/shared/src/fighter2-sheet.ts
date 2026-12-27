// A painted fighter's sheet carries its own list of frames (./webp-list.ts), so
// the gym can show a fighter as soon as its sheet is there. The game itself reads
// the one list of all its art (`Fighter2ArtManifest`).
import type { Fighter2Art } from './fighter2';
import { listIn, withList } from './webp-list';

const PART = 'spkF';

/** The same picture with its list in it. */
export const withSheetList = (webp: Uint8Array, art: Fighter2Art): Uint8Array =>
  withList(webp, PART, art);

/** The list a sheet carries, or null: one made before they did has none. */
export function sheetList(webp: Uint8Array): Fighter2Art | null {
  const art = listIn(webp, PART) as Fighter2Art | null;
  return art && art.frames && art.moves && art.face ? art : null;
}

// The pictures of an adventure2 game carry what is where in them
// (./webp-list.ts), so that its waiting room can show each as soon as it is
// painted. The game itself reads the one list of all its art
// (`Adventure2ArtManifest`), which is stored last.
import type { Adventure2ArtManifest, Adventure2Sheet } from './types';
import { listIn, withList } from './webp-list';

const PART = 'spkA';

export interface Adventure2PictureList {
  /** Of a figure's sheet. */
  sheet?: Adventure2Sheet;
  /** Of the things that stand about. */
  props?: Adventure2ArtManifest['props'];
  /** Of the waiting room's own rooms in this game's look: which rooms were
   * painted (`testDungeonKey`), the light of each world and its name. */
  room?: { key: string; glow: readonly [string, string]; names: readonly string[] };
}

export const withAdventure2List = (webp: Uint8Array, list: Adventure2PictureList): Uint8Array =>
  withList(webp, PART, list);

/** What a picture says of itself; nothing when it was made before they did. */
export const adventure2List = (webp: Uint8Array): Adventure2PictureList =>
  (listIn(webp, PART) as Adventure2PictureList | null) ?? {};

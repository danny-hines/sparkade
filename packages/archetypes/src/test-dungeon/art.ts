// The test dungeon's own painted art, which ships with the shell: the workshop's
// robot, its scrap robots, what stands about, the floor of the four rooms (and of
// their blueprint), and the cloth over the guardian.
import type { Adventure2Art } from '../adventure2/look';

export type Picture = CanvasImageSource & { width: number; height: number };

export interface TestDungeonArt extends Adventure2Art {
  cloth: Picture;
  /** The paintings of its floors were let go of once the rooms were laid out:
   * another dungeon has to load them again. */
  floorsGone?(): void;
}

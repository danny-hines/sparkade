// The test track's own painted art, which ships with the shell (made by
// scripts/track-art.mts).
import type { SceneArt } from '../racing2/scene';

type Box = readonly [x: number, y: number, w: number, h: number];
export interface TestTrackArt extends SceneArt {
  /** Parts of the workshop that signs and doors are built of, on one sheet. */
  signs: CanvasImageSource;
  parts: Record<'doors' | 'beam' | 'post', Box>;
}

/** Cells of the sheet of toys. */
export const TOYS = { duck: 0, crate: 1, spring: 2, nut: 3, cog: 5 } as const;

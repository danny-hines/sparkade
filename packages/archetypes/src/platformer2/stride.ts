// How much ground one run cycle covers, read from the run row of a character
// sheet. The run plays by distance travelled, one full cycle (two strides)
// per `runCycle` sheet pixels, so it has to match what the art itself shows:
// while a foot is on the ground it sweeps backwards under the body, and the
// ground has to move by exactly that much between two frames or the foot
// slides. Measured once, before play; never during it.
import type { HeroManifest } from './manifest';

/** Ground per run cycle for a sheet that has not been measured, in standing
 * heights. The median of the library's bodies (2.1 to 2.7; ninja-01 2.69,
 * mannequin-01 2.28), so an unmeasured body is close rather than exact. */
export const DEFAULT_RUN_CYCLE_HEIGHTS = 2.25;

/** A frame's lowest pixel counts as on the ground within this many sheet
 * pixels (at scale 1) of the baseline; flight frames sit 5 or more above. */
const GROUND_TOLERANCE = 4;
/** Rows above a frame's lowest pixel that make up its contact patch. */
const CONTACT_ROWS = 2;
const OPAQUE = 128;

/** RGBA pixels of a sheet region, as `ImageData` holds them. */
export interface SheetPixels {
  width: number;
  height: number;
  data: ArrayLike<number>;
}

/**
 * Ground covered by one run cycle, in sheet pixels at scale 1, from the run
 * row's pixels (`pixels` is that one row of cells at `scale`). For every pair
 * of neighbouring frames that both touch the ground it finds how far the
 * planted foot moved back (the smallest backward move between their contact
 * patches, so a foot is matched with itself); the median of those moves is
 * the ground per frame. Null when no pair of frames shares a planted foot.
 */
export function runCycleFromPixels(
  pixels: SheetPixels,
  manifest: HeroManifest,
  scale: number,
): number | null {
  const run = manifest.animations.run;
  if (!run) return null;
  const cellW = manifest.frame.width * scale;
  const cellH = Math.min(manifest.frame.height * scale, pixels.height);
  const baseline = (manifest.frame.baseline + 1) * scale - 1;
  const opaque = (x: number, y: number) =>
    (pixels.data[(y * pixels.width + x) * 4 + 3] ?? 0) >= OPAQUE;
  const frames = Array.from({ length: run.frames }, (_, f) => {
    const x0 = f * cellW;
    let low = -1;
    for (let y = cellH - 1; y >= 0 && low < 0; y--)
      for (let x = 0; x < cellW && x0 + x < pixels.width; x++)
        if (opaque(x0 + x, y)) {
          low = y;
          break;
        }
    if (low < 0 || baseline - low > GROUND_TOLERANCE * scale) return null;
    // Contact patch: runs of opaque columns in the bottom rows, by their middles.
    const patches: number[] = [];
    let start = -1;
    let last = -1;
    for (let x = 0; x < cellW && x0 + x < pixels.width; x++) {
      let hit = false;
      for (let y = Math.max(0, low - CONTACT_ROWS * scale); y <= low && !hit; y++)
        hit = opaque(x0 + x, y);
      if (!hit) continue;
      if (start >= 0 && x - last > 2 * scale) {
        patches.push((start + last) / 2);
        start = x;
      } else if (start < 0) start = x;
      last = x;
    }
    if (start >= 0) patches.push((start + last) / 2);
    return patches;
  });
  const moves: number[] = [];
  frames.forEach((here, f) => {
    const next = frames[(f + 1) % frames.length];
    if (!here || !next) return;
    let best = Infinity;
    for (const a of here)
      for (const b of next) if (a - b > 0 && a - b <= cellW / 2) best = Math.min(best, a - b);
    if (best < Infinity) moves.push(best);
  });
  if (!moves.length) return null;
  moves.sort((a, b) => a - b);
  const perFrame = moves[Math.floor(moves.length / 2)]!;
  return (perFrame * run.frames) / scale;
}

/** Measure a loaded sheet's run cycle: draws its run row once into a scratch
 * canvas and reads it back. For loading only, never per frame. Null when
 * there is no canvas to read with or nothing could be measured. */
export function measureHeroRunCycle(
  sheet: CanvasImageSource,
  manifest: HeroManifest,
  scale: number,
): number | null {
  const run = manifest.animations.run;
  if (!run || typeof document === 'undefined') return null;
  try {
    const width = run.frames * manifest.frame.width * scale;
    const height = manifest.frame.height * scale;
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;
    ctx.drawImage(sheet, 0, run.row * height, width, height, 0, 0, width, height);
    return runCycleFromPixels(ctx.getImageData(0, 0, width, height), manifest, scale);
  } catch {
    return null;
  }
}

/** Ground per run cycle in sheet pixels at scale 1: the manifest's measured
 * value, else a measurement of the sheet, else the library default. */
export function heroRunCycle(manifest: HeroManifest, measured?: number | null): number {
  return manifest.runCycle ?? measured ?? DEFAULT_RUN_CYCLE_HEIGHTS * manifest.standingHeight;
}

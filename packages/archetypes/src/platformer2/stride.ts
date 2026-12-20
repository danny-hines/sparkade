// How much ground one run cycle covers, read from the run row of a character
// sheet. The run plays by distance travelled, one full cycle (two strides)
// per `runCycle` sheet pixels, so it has to match what the art itself shows:
// while a foot is on the ground it sweeps backwards under the body, and the
// ground has to move by exactly that much between two frames or the foot
// slides. Measured once, before play; never during it.
//
// The same one-time read also gives, per run frame, where the planted foot is
// and how low the feet reach (`HeroFoot`), so a capture can record where the
// foot meets the ground in the world without reading pixels during play.
import type { HeroAnimation, HeroFoot, HeroManifest } from './manifest';
import { isRunCycle } from './animation';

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

/** One frame of a row as the measurement sees it, in pixels at `scale`. */
interface FrameContact {
  /** Lowest opaque row in the cell, -1 for an empty cell. */
  low: number;
  /** Middles of the contact patches (runs of opaque columns in the bottom
   * rows), left to right; empty unless the frame is on the ground. */
  patches: number[];
}

/** Read every frame of one row of cells (`pixels` is that row at `scale`). */
function readFrames(
  pixels: SheetPixels,
  manifest: HeroManifest,
  scale: number,
  frames: number,
): FrameContact[] {
  const cellW = manifest.frame.width * scale;
  const cellH = Math.min(manifest.frame.height * scale, pixels.height);
  const baseline = (manifest.frame.baseline + 1) * scale - 1;
  const opaque = (x: number, y: number) =>
    (pixels.data[(y * pixels.width + x) * 4 + 3] ?? 0) >= OPAQUE;
  return Array.from({ length: frames }, (_, f) => {
    const x0 = f * cellW;
    let low = -1;
    for (let y = cellH - 1; y >= 0 && low < 0; y--)
      for (let x = 0; x < cellW && x0 + x < pixels.width; x++)
        if (opaque(x0 + x, y)) {
          low = y;
          break;
        }
    if (low < 0 || baseline - low > GROUND_TOLERANCE * scale) return { low, patches: [] };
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
    return { low, patches };
  });
}

/** The planted foot carried from one frame to the next: the pair of contact
 * patches with the smallest backward move (so a foot is matched with itself),
 * as indexes into `here` and `next`; null when no patch moved back by up to
 * half a cell. */
function matchFoot(
  here: readonly number[],
  next: readonly number[],
  cellW: number,
): { from: number; to: number; move: number } | null {
  let best: { from: number; to: number; move: number } | null = null;
  here.forEach((a, from) =>
    next.forEach((b, to) => {
      const move = a - b;
      if (move > 0 && move <= cellW / 2 && (!best || move < best.move)) best = { from, to, move };
    }),
  );
  return best;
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
  const frames = readFrames(pixels, manifest, scale, run.frames);
  const moves: number[] = [];
  frames.forEach((here, f) => {
    const next = frames[(f + 1) % frames.length]!;
    const match = matchFoot(here.patches, next.patches, cellW);
    if (match) moves.push(match.move);
  });
  if (!moves.length) return null;
  moves.sort((a, b) => a - b);
  const perFrame = moves[Math.floor(moves.length / 2)]!;
  return (perFrame * run.frames) / scale;
}

/**
 * Per frame of a run-cycle row (`pixels` is that one row of cells at
 * `scale`), the planted foot and the lowest foot row, in sheet pixels at
 * scale 1 (see HeroFoot). The planted foot is, of a frame's contact patches,
 * the one carried on from the previous frame; else the one carried into the
 * next; else the rearmost. A frame off the ground has none. Null when the
 * manifest has no such animation.
 */
export function runFeetFromPixels(
  pixels: SheetPixels,
  manifest: HeroManifest,
  scale: number,
  animation: HeroAnimation = 'run',
): HeroFoot[] | null {
  const spec = manifest.animations[animation];
  if (!spec) return null;
  const cellW = manifest.frame.width * scale;
  const frames = readFrames(pixels, manifest, scale, spec.frames);
  const n = frames.length;
  return frames.map((here, f) => {
    const from = matchFoot(frames[(f - 1 + n) % n]!.patches, here.patches, cellW);
    const into = matchFoot(here.patches, frames[(f + 1) % n]!.patches, cellW);
    const patch = from ? here.patches[from.to] : into ? here.patches[into.from] : here.patches[0];
    // A patch middle is a pixel index; its centre is half a pixel on. The
    // lowest row stays a row index, like `frame.baseline`.
    return {
      x: patch === undefined ? null : (patch + 0.5) / scale,
      y: here.low < 0 ? null : (here.low + 1) / scale - 1,
    };
  });
}

/** What one read of a loaded sheet's run-cycle rows gives (see measureHeroRun). */
export interface HeroRunMeasure {
  /** Ground per run cycle, sheet pixels at scale 1; null when not measured. */
  runCycle: number | null;
  /** Per run-cycle animation (run, run-shoot), its frames' feet. */
  feet: Partial<Record<HeroAnimation, HeroFoot[]>>;
}

/** Measure a loaded sheet's run-cycle rows: draws each (run, and run-shoot
 * when the manifest has it) once into a scratch canvas and reads it back. For
 * loading only, never per frame. Null when there is no canvas to read with. */
export function measureHeroRun(
  sheet: CanvasImageSource,
  manifest: HeroManifest,
  scale: number,
): HeroRunMeasure | null {
  if (typeof document === 'undefined') return null;
  try {
    const height = manifest.frame.height * scale;
    const canvas = document.createElement('canvas');
    const out: HeroRunMeasure = { runCycle: null, feet: {} };
    for (const [name, spec] of Object.entries(manifest.animations)) {
      const animation = name as HeroAnimation;
      if (!spec || !isRunCycle(animation)) continue;
      const width = spec.frames * manifest.frame.width * scale;
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) return null;
      ctx.clearRect(0, 0, width, height);
      ctx.drawImage(sheet, 0, spec.row * height, width, height, 0, 0, width, height);
      const pixels = ctx.getImageData(0, 0, width, height);
      if (animation === 'run') out.runCycle = runCycleFromPixels(pixels, manifest, scale);
      const feet = runFeetFromPixels(pixels, manifest, scale, animation);
      if (feet) out.feet[animation] = feet;
    }
    return out;
  } catch {
    return null;
  }
}

/** Ground per run cycle in sheet pixels at scale 1: the manifest's measured
 * value, else a measurement of the sheet, else the library default. */
export function heroRunCycle(manifest: HeroManifest, measured?: number | null): number {
  return manifest.runCycle ?? measured ?? DEFAULT_RUN_CYCLE_HEIGHTS * manifest.standingHeight;
}

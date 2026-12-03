#!/usr/bin/env tsx
// Body library lab: turns imported video clips of a headless side-view
// character into sprite sheets for the player body library. Nothing here
// feeds game generation yet.
//
// Each body is a folder of clips made from one still (see
// docs/library/player-bodies.md for the prompts and conventions):
//
//   data/experiments/body-library/inbox/<body-id>/{run,idle,jump,attack}.mp4
//
// Extra clips add states: run-shoot.mp4 is cut as a run cycle whose strides
// are matched to run.mp4, shoot.mp4 as a held stance, jump-shoot.mp4 as a jump
// (see kindOf).
//
//   npx tsx scripts/body-library-lab.mts                 # every body in the inbox
//   npx tsx scripts/body-library-lab.mts --body ninja-01 --height 116
//   npx tsx scripts/body-library-lab.mts --pick ninja-01:jump=20,26,31,37,44,52
//
// Per clip: extract frames, key the flat background (green by convention),
// track the marker-colored head ball (position and radius per frame), pick the
// frames (one run cycle found from the stride rhythm, a breathing loop from
// the idle tail, the active span of an action), then bring them to sprite
// scale on one canvas with one palette for the whole body. Palette entries are
// tagged by hue band (primary, secondary, skin, neutral) so the runtime can
// recolor a region by swapping its ramp. No model calls, except with --sam:
// the arm nearest the camera is then also written to sheet-front.png, a layer
// the runtime draws over the player's head.
//
// Options: --inbox DIR, --out DIR, --body a,b, --height N (standing height in
// sprite pixels, default 116), --colors N (palette size, default 28),
// --fps N (default 24), --pick body:anim=f,f,… (source frame numbers),
// --hold-frames N (frames in a held stance such as idle; default 1, a still),
// --idle-travel N (with more hold frames: head movement in the loop as a
// share of body height, default 0.01), --dump (per-frame measurements), --keep-frames, --sam (call
// Meta SAM for the arm masks of frames that have none stored; --max-calls N
// caps the calls, default 200), --review-only (rebuild review.html only). Writes <out>/<body>/{sheet.png,sheet@2x.png,body.json} and
// <out>/review.html. body.json carries `ok` and `redo` (clip name, or 'still',
// to the faults that only regenerating it can fix), so an agent making the
// clips can check its own work.
import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import sharp from 'sharp';

const VERSION = 'body-library-lab-v1';
const root = resolve(import.meta.dirname, '..');
const arg = (name: string): string | undefined => {
  const i = process.argv.indexOf(`--${name}`);
  return i < 0 ? undefined : process.argv[i + 1];
};
const flag = (name: string) => process.argv.includes(`--${name}`);
const base = join(root, 'data', 'experiments', 'body-library');
const inbox = resolve(arg('inbox') ?? join(base, 'inbox'));
const out = resolve(arg('out') ?? join(base, 'bodies'));
const HEIGHT = Number(arg('height') ?? 116);
const COLORS = Number(arg('colors') ?? 28);
const FPS = Number(arg('fps') ?? 24);
/** Frames in a held stance (idle, shoot, crouch). One by default: a still.
 * Video models do not hold a steady, subtle breath, and every extra frame is
 * one more for a character pipeline to redraw consistently. */
const HOLD_FRAMES = Math.max(1, Number(arg('hold-frames') ?? 1));
/** How far the head moves in an idle loop, as a share of the body's height. */
const IDLE_TRAVEL = Number(arg('idle-travel') ?? 0.01);
const only = arg('body')?.split(',');
/** Arm masks come from SAM. Stored responses are always used; --sam allows
 * paid calls for frames that have none yet. */
const SAM_LIVE = flag('sam');
const SAM_MAX_CALLS = Number(arg('max-calls') ?? 200);
const samDir = join(base, 'sam-cache');
const picks = new Map<string, number[]>();
process.argv.forEach((value, i) => {
  if (process.argv[i - 1] !== '--pick') return;
  const [target, frames] = value.split('=');
  if (target && frames) picks.set(target, frames.split(',').map(Number));
});

const ANIMATIONS = ['idle', 'run', 'jump', 'attack'] as const;
const PHASES: Record<string, number> = { run: 8, jump: 6, attack: 5 };
/** How a clip's frames are chosen and anchored, from its file name: a run
 * variant (run-shoot) is a cycle like the run, a held stance (shoot, crouch)
 * loops like the idle, a jump variant is cut like the jump. */
type Kind = 'cycle' | 'hold' | 'jump' | 'action';
function kindOf(name: string): Kind {
  if (/^(run|walk)/.test(name)) return 'cycle';
  if (/^jump/.test(name)) return 'jump';
  if (/^(idle|shoot|aim|crouch|block|wall-slide)/.test(name)) return 'hold';
  return 'action';
}
type Region = 'primary' | 'secondary' | 'skin' | 'neutral' | 'other';
type RGB = [number, number, number];
interface Raw {
  data: Buffer;
  width: number;
  height: number;
}
interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}
interface Marker {
  x: number;
  y: number;
  r: number;
  /** Share of the ball's disc with no marker pixels: something is in front. */
  hidden: number;
}
interface FrameInfo {
  index: number;
  box: Box;
  /** Center of the lower body's horizontal extent: over a stride or a stance
   * its median sits under the hips, whatever the arms are doing. */
  footX: number;
  stride: number;
  marker: Marker | null;
  sighting: MarkerSighting | null;
  feature: Float32Array;
  /** The lower body on a small grid that moves with the figure, laid out like
   * `feature`: compares which leg leads between two clips of one body. */
  legs: Float32Array;
  /** Forward-most point of the upper body other than the head: the fist at
   * full reach. */
  tip: { x: number; y: number } | null;
  /** Figure pixels on the outermost rows and columns of the frame, as a
   * share of the figure's shorter side: how much of it the frame cuts off. */
  edge: number;
}

// ---------------------------------------------------------------------------
// Keying

type KeyKind = 'green' | 'magenta';
interface Key {
  kind: KeyKind;
  strength: number;
  background: RGB;
}
const dominance = (kind: KeyKind, r: number, g: number, b: number): number =>
  kind === 'green' ? g - Math.max(r, b) : Math.min(r, b) - g;
const other = (kind: KeyKind): KeyKind => (kind === 'green' ? 'magenta' : 'green');
const MARKER_MIN = 50;

async function load(path: string): Promise<Raw> {
  const { data, info } = await sharp(path)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height };
}

/** The background is measured from the frame border: compressed video never
 * keeps the exact key color. */
function detectKey(frame: Raw): Key {
  const channel: number[][] = [[], [], []];
  const { width, height, data } = frame;
  for (let y = 0; y < height; y += 2)
    for (let x = 0; x < width; x += 2) {
      if (x >= 8 && y >= 8 && x < width - 8 && y < height - 8) continue;
      const p = (y * width + x) * 4;
      for (let k = 0; k < 3; k++) channel[k]!.push(data[p + k]!);
    }
  const median = (values: number[]) => values.sort((a, b) => a - b)[values.length >> 1]!;
  const background: RGB = [median(channel[0]!), median(channel[1]!), median(channel[2]!)];
  const green = dominance('green', ...background);
  const magenta = dominance('magenta', ...background);
  const kind: KeyKind = green >= magenta ? 'green' : 'magenta';
  const strength = Math.max(green, magenta);
  if (strength < 60)
    throw new Error(
      `background rgb(${background.join(',')}) is not a flat green (or magenta) key color`,
    );
  return { kind, strength, background };
}

/** Coverage and key-free color of one pixel. A difference key on the key
 * channel keeps the dark, key-tinted blur around the figure as dark outline
 * instead of a colored fringe. */
function keyAlpha(key: Key, r: number, g: number, b: number): number {
  const d = dominance(key.kind, r, g, b) / (key.strength * 0.85);
  return d <= 0 ? 1 : d >= 1 ? 0 : 1 - d;
}
function despill(key: Key, rgb: RGB): void {
  if (key.kind === 'green') rgb[1] = Math.min(rgb[1], Math.max(rgb[0], rgb[2]));
  else {
    const excess = Math.max(0, Math.min(rgb[0], rgb[2]) - rgb[1]);
    rgb[0] -= excess;
    rgb[2] -= excess;
  }
}

// ---------------------------------------------------------------------------
// Pass 1: measure every frame without keeping its pixels

const FEATURE_WIDTH = 160;
const LEG_COLUMNS = 24;
const LEG_ROWS = 16;

function analyze(frame: Raw, key: Key, index: number): FrameInfo | null {
  const { width, height, data } = frame;
  const cell = width / FEATURE_WIDTH;
  const rows = Math.max(1, Math.round(height / cell));
  const sums = new Float32Array(FEATURE_WIDTH * rows * 5);
  const solid = new Uint8Array(width * height);
  const markerKind = other(key.kind);
  const markerPixels: number[] = [];
  const box: Box = { left: width, top: height, right: -1, bottom: -1 };
  const rgb: RGB = [0, 0, 0];
  for (let y = 0; y < height; y++) {
    const fy = Math.min(rows - 1, Math.floor(y / cell));
    for (let x = 0; x < width; x++) {
      const p = y * width + x;
      const r = data[p * 4]!;
      const g = data[p * 4 + 1]!;
      const b = data[p * 4 + 2]!;
      const alpha = keyAlpha(key, r, g, b);
      const f = (fy * FEATURE_WIDTH + Math.min(FEATURE_WIDTH - 1, Math.floor(x / cell))) * 5;
      sums[f + 4]! += 1;
      if (alpha <= 0) continue;
      rgb[0] = r;
      rgb[1] = g;
      rgb[2] = b;
      despill(key, rgb);
      sums[f]! += alpha;
      sums[f + 1]! += alpha * rgb[0];
      sums[f + 2]! += alpha * rgb[1];
      sums[f + 3]! += alpha * rgb[2];
      if (alpha < 0.5) continue;
      solid[p] = 1;
      if (x < box.left) box.left = x;
      if (x > box.right) box.right = x;
      if (y < box.top) box.top = y;
      if (y > box.bottom) box.bottom = y;
      if (dominance(markerKind, r, g, b) > MARKER_MIN) markerPixels.push(p);
    }
  }
  if (box.right < 0) return null;
  const feature = new Float32Array(FEATURE_WIDTH * rows * 4);
  for (let i = 0; i < FEATURE_WIDTH * rows; i++) {
    const count = sums[i * 5 + 4]! || 1;
    const alpha = sums[i * 5]!;
    feature[i * 4] = alpha / count;
    for (let k = 1; k < 4; k++) feature[i * 4 + k] = alpha > 0 ? sums[i * 5 + k]! / alpha : 0;
  }
  // Lower-body extent: its width is the stride, its center the stance.
  const tall = box.bottom - box.top + 1;
  let strideLeft = width;
  let strideRight = -1;
  for (let y = Math.ceil(box.bottom - tall * 0.4); y <= box.bottom; y++)
    for (let x = box.left; x <= box.right; x++) {
      if (!solid[y * width + x]) continue;
      if (x < strideLeft) strideLeft = x;
      if (x > strideRight) strideRight = x;
    }
  const footX =
    strideRight < strideLeft ? (box.left + box.right) / 2 : (strideLeft + strideRight) / 2;
  // Legs grid: 1.2 body heights wide around the stance, the lower 45% tall.
  const legSums = new Float32Array(LEG_COLUMNS * LEG_ROWS * 5);
  const legLeft = footX - tall * 0.6;
  const legTop = box.bottom - tall * 0.45;
  const legCell = (tall * 1.2) / LEG_COLUMNS;
  const legRow = (tall * 0.45) / LEG_ROWS;
  for (let y = Math.max(0, Math.ceil(legTop)); y <= box.bottom; y++) {
    const gy = Math.min(LEG_ROWS - 1, Math.floor((y - legTop) / legRow));
    for (let x = Math.max(0, Math.ceil(legLeft)); x < Math.min(width, legLeft + tall * 1.2); x++) {
      const g =
        (gy * LEG_COLUMNS + Math.min(LEG_COLUMNS - 1, Math.floor((x - legLeft) / legCell))) * 5;
      legSums[g + 4]! += 1;
      const p = y * width + x;
      if (!solid[p]) continue;
      rgb[0] = data[p * 4]!;
      rgb[1] = data[p * 4 + 1]!;
      rgb[2] = data[p * 4 + 2]!;
      despill(key, rgb);
      legSums[g]! += 1;
      legSums[g + 1]! += rgb[0];
      legSums[g + 2]! += rgb[1];
      legSums[g + 3]! += rgb[2];
    }
  }
  const legs = new Float32Array(LEG_COLUMNS * LEG_ROWS * 4);
  for (let i = 0; i < LEG_COLUMNS * LEG_ROWS; i++) {
    const inside = legSums[i * 5]!;
    legs[i * 4] = inside / (legSums[i * 5 + 4]! || 1);
    for (let k = 1; k < 4; k++) legs[i * 4 + k] = inside ? legSums[i * 5 + k]! / inside : 0;
  }
  // Fist tip: the right-most upper-body pixels that are not the head ball.
  let tipX = -1;
  const upperBottom = box.bottom - tall * 0.45;
  const bodyPixel = (x: number, y: number) => {
    const p = y * width + x;
    return (
      solid[p] === 1 &&
      dominance(markerKind, data[p * 4]!, data[p * 4 + 1]!, data[p * 4 + 2]!) <= MARKER_MIN
    );
  };
  for (let x = box.right; x >= box.left && tipX < 0; x--)
    for (let y = box.top; y < upperBottom; y++)
      if (bodyPixel(x, y)) {
        tipX = x;
        break;
      }
  let tip: FrameInfo['tip'] = null;
  if (tipX >= 0) {
    let sum = 0;
    let count = 0;
    for (let x = Math.max(box.left, tipX - 2); x <= tipX; x++)
      for (let y = box.top; y < upperBottom; y++)
        if (bodyPixel(x, y)) {
          sum += y;
          count++;
        }
    tip = { x: tipX, y: sum / count };
  }
  return {
    index,
    box,
    footX,
    stride: strideRight < strideLeft ? 0 : strideRight - strideLeft + 1,
    marker: null,
    sighting: sightMarker(markerPixels, width),
    feature,
    legs,
    tip,
    edge: edgeContact(solid, width, height, box),
  };
}

function edgeContact(solid: Uint8Array, width: number, height: number, box: Box): number {
  let count = 0;
  for (let x = 0; x < width; x++) count += solid[x]! + solid[(height - 1) * width + x]!;
  for (let y = 0; y < height; y++) count += solid[y * width]! + solid[y * width + width - 1]!;
  return count / Math.min(box.right - box.left + 1, box.bottom - box.top + 1);
}

/** The head ball as seen in one frame: the marker-colored pixels' centroid,
 * count and extent, limited to one neighborhood so stray specks elsewhere on
 * the figure don't count. */
interface MarkerSighting {
  x: number;
  y: number;
  count: number;
  left: number;
  right: number;
  top: number;
  bottom: number;
}
function sightMarker(pixels: number[], width: number): MarkerSighting | null {
  if (pixels.length < 40) return null;
  let cx = 0;
  let cy = 0;
  for (const p of pixels) {
    cx += p % width;
    cy += Math.floor(p / width);
  }
  cx /= pixels.length;
  cy /= pixels.length;
  const reach = (Math.sqrt(pixels.length / Math.PI) * 1.8) ** 2;
  const seen = {
    x: 0,
    y: 0,
    count: 0,
    left: Infinity,
    right: -Infinity,
    top: Infinity,
    bottom: -Infinity,
  };
  for (const p of pixels) {
    const x = p % width;
    const y = Math.floor(p / width);
    if ((x - cx) ** 2 + (y - cy) ** 2 > reach) continue;
    seen.x += x;
    seen.y += y;
    seen.count++;
    seen.left = Math.min(seen.left, x);
    seen.right = Math.max(seen.right, x);
    seen.top = Math.min(seen.top, y);
    seen.bottom = Math.max(seen.bottom, y);
  }
  if (seen.count < 40) return null;
  seen.x /= seen.count;
  seen.y /= seen.count;
  return seen;
}

/** Resolve a clip's sightings into circles. The ball is one size for the
 * whole clip unless the generator reframes, so the clip's typical radius is
 * the reference. A hand in front of the ball shrinks its area but not its
 * longer side; motion smear stretches a side but not the area much. Each
 * frame takes the radius nearest the reference that its own area and extent
 * allow, and the center is placed so the visible part fits inside. */
function resolveMarkers(infos: FrameInfo[], sightings: Array<MarkerSighting | null>): void {
  const byArea = (seen: MarkerSighting) => Math.sqrt(seen.count / Math.PI);
  const typical = median(sightings.flatMap((seen) => (seen ? [byArea(seen)] : [])));
  infos.forEach((info, i) => {
    const seen = sightings[i];
    if (!seen) return;
    const area = byArea(seen);
    const extent = Math.max(seen.right - seen.left + 1, seen.bottom - seen.top + 1) / 2;
    const r = Math.max(Math.min(area, extent), Math.min(typical, Math.max(area, extent)));
    const fit = (center: number, low: number, high: number) =>
      high - low + 1 >= 2 * r
        ? (low + high) / 2
        : Math.max(high - r + 0.5, Math.min(low + r - 0.5, center));
    info.marker = {
      x: fit(seen.x, seen.left, seen.right),
      y: fit(seen.y, seen.top, seen.bottom),
      r,
      hidden: Math.max(0, 1 - seen.count / (Math.PI * r * r)),
    };
  });
}

/** Silhouette overlap times color agreement between two frames. */
function similarity(a: Float32Array, b: Float32Array): { overlap: number; score: number } {
  let low = 0;
  let high = 0;
  let diff = 0;
  let shared = 0;
  for (let i = 0; i < a.length; i += 4) {
    const x = a[i]!;
    const y = b[i]!;
    low += Math.min(x, y);
    high += Math.max(x, y);
    if (x > 0.5 && y > 0.5) {
      diff +=
        (Math.abs(a[i + 1]! - b[i + 1]!) +
          Math.abs(a[i + 2]! - b[i + 2]!) +
          Math.abs(a[i + 3]! - b[i + 3]!)) /
        765;
      shared++;
    }
  }
  const overlap = high ? low / high : 0;
  return { overlap, score: overlap * (shared ? 1 - diff / shared : 0) };
}

// ---------------------------------------------------------------------------
// Frame selection

interface Selection {
  frames: number[];
  /** Milliseconds each selected frame is shown at source speed. */
  durationMs: number;
  loop: boolean;
  seam?: number;
  notes: string[];
  /** Faults that only a new clip can fix. */
  faults?: string[];
  /** For a run variant: how closely its legs follow the run's, phase by phase. */
  match?: number;
  /** For a held stance: how far the head moves in the loop, as a share of the body's height. */
  travel?: number;
}
const even = (start: number, length: number, count: number): number[] =>
  Array.from({ length: count }, (_, k) => start + Math.round((k * length) / count));

/** One run cycle. The lower body's width peaks at every contact whichever leg
 * leads, so its rhythm gives the stride period without confusing a stride
 * with a full cycle; the cycle is two strides, closed on the best-matching
 * frame. */
function selectRun(infos: FrameInfo[], reference?: Float32Array[]): Selection {
  const n = infos.length;
  const notes: string[] = [];
  const faults: string[] = [];
  const widths = infos.map((info) => info.stride);
  const mean = widths.reduce((a, b) => a + b, 0) / n;
  const lo = Math.max(2, Math.round(0.15 * FPS));
  const hi = Math.min(Math.round(0.7 * FPS), Math.floor(n / 3));
  const correlation: number[] = [];
  for (let lag = 0; lag <= hi + 1; lag++) {
    let sum = 0;
    for (let i = 0; i + lag < n; i++) sum += (widths[i]! - mean) * (widths[i + lag]! - mean);
    correlation[lag] = sum / (n - lag);
  }
  let peak = 0;
  for (let lag = lo; lag <= hi; lag++) peak = Math.max(peak, correlation[lag]!);
  let stride = 0;
  for (let lag = lo; lag <= hi && !stride; lag++)
    if (
      correlation[lag]! >= peak * 0.7 &&
      correlation[lag]! >= correlation[lag - 1]! &&
      correlation[lag]! >= correlation[lag + 1]!
    )
      stride = lag;
  if (!stride) {
    stride = Math.round(0.33 * FPS);
    faults.push('no stride rhythm found, so no run cycle');
  }
  const nominal = stride * 2;
  const skip = Math.min(Math.round(0.4 * FPS), Math.max(0, n - nominal - 3));
  const widest = Math.max(...widths, 1);
  const loops: Array<{ value: number; start: number; length: number; seam: number }> = [];
  for (let start = skip; start + nominal - 2 < n; start++)
    for (let length = nominal - 2; length <= nominal + 2; length++) {
      if (length < 4 || start + length >= n) continue;
      const seam = similarity(infos[start]!.feature, infos[start + length]!.feature).score;
      loops.push({ value: seam + 0.05 * (widths[start]! / widest), start, length, seam });
    }
  let best = loops.reduce((a, b) => (b.value > a.value ? b : a), {
    value: -1,
    start: 0,
    length: nominal,
    seam: 0,
  });
  // A run variant starts on the same stride as the run itself, so the game can
  // switch between them mid-stride: among the loops that close about as well
  // as the best, take the one whose legs follow the run's phase by phase.
  let match: number | undefined;
  if (reference?.length && best.value >= 0) {
    const phases = reference.length;
    const follow = (loop: { start: number; length: number }, shift: number) => {
      let sum = 0;
      for (let k = 0; k < phases; k++) {
        const frame = infos[loop.start + Math.round((k * loop.length) / phases)]!;
        sum += similarity(frame.legs, reference[(k + shift) % phases]!).score;
      }
      return sum / phases;
    };
    const closest = Math.max(...loops.map((loop) => loop.seam));
    let top = -1;
    for (const loop of loops) {
      if (loop.seam < closest - 0.03) continue;
      const value = follow(loop, 0);
      if (value > top) [top, best] = [value, loop];
    }
    match = top;
    if (top - follow(best, phases >> 1) < 0.01)
      notes.push('legs look the same on either stride; could not tell which leg leads');
  }
  if (best.value < 0) {
    faults.push('too short for a full run cycle');
    return {
      frames: even(0, n, Math.min(8, n)),
      durationMs: 1000 / FPS,
      loop: true,
      notes,
      faults,
    };
  }
  if (best.seam < 0.85) faults.push(`run loop does not close (seam ${best.seam.toFixed(3)})`);
  const count = Math.min(PHASES.run!, best.length);
  return {
    frames: even(best.start, best.length, count),
    durationMs: (best.length / FPS / count) * 1000,
    loop: true,
    seam: best.seam,
    notes,
    faults,
    match,
  };
}

const motion = (infos: FrameInfo[]): number[] =>
  infos.map((info, i) => (i ? 1 - similarity(infos[i - 1]!.feature, info.feature).overlap : 0));

/** A held stance, from the part of the clip after the figure has stopped and
 * settled: by default one still frame. With more hold frames it is a loop.
 * Video models rarely give the amount of movement the prompt asks for, so
 * the amount is chosen here instead: the loop is the stretch whose head
 * travel is nearest `IDLE_TRAVEL`. A stretch that returns to its own start
 * is played straight through; otherwise part of a movement is played out and
 * back, which always closes and can be as small as wanted. */
function selectIdle(infos: FrameInfo[], mustBreathe = false): Selection {
  const n = infos.length;
  const notes: string[] = [];
  const energy = motion(infos);
  const threshold = Math.max(...energy) * 0.35;
  let moving = 0;
  energy.forEach((value, i) => {
    if (value > threshold) moving = i;
  });
  // Stopping ends with a bob or a lean that is too gentle to count as movement
  // above, and it is not part of the stance. The stance starts once the head
  // stays inside the range it keeps over the last 40% of the clip.
  const head = (i: number) => infos[i]!.marker;
  const tail = infos
    .slice(Math.floor(n * 0.6))
    .flatMap((info) => (info.marker ? [info.marker] : []));
  const tall = median(infos.map((info) => info.box.bottom - info.box.top));
  let settled = 0;
  if (tail.length) {
    const xs = tail.map((marker) => marker.x);
    const ys = tail.map((marker) => marker.y);
    const band = (values: number[]) => {
      const low = Math.min(...values);
      const high = Math.max(...values);
      const margin = (high - low) * 0.5 + tall * 0.005;
      return [low - margin, high + margin] as const;
    };
    const [x0, x1] = band(xs);
    const [y0, y1] = band(ys);
    for (let i = n - 1; i >= 0; i--) {
      const marker = head(i);
      if (marker && (marker.x < x0 || marker.x > x1 || marker.y < y0 || marker.y > y1)) {
        settled = i + 1;
        break;
      }
    }
  }
  const start = Math.max(
    0,
    Math.min(Math.max(moving + Math.round(0.3 * FPS), settled), n - Math.round(FPS)),
  );
  if (HOLD_FRAMES === 1) {
    // A still: the settled frame whose head is nearest where it rests.
    const settledFrames = infos.map((_, i) => i).filter((i) => i >= start && head(i));
    if (!settledFrames.length)
      return {
        frames: [n - 1],
        durationMs: 1000,
        loop: true,
        notes,
        faults: ['the figure never holds still'],
      };
    const restX = median(settledFrames.map((i) => head(i)!.x));
    const restY = median(settledFrames.map((i) => head(i)!.y));
    const distance = (i: number) => Math.hypot(head(i)!.x - restX, head(i)!.y - restY);
    const pick = settledFrames.reduce((a, b) => (distance(b) < distance(a) ? b : a));
    return { frames: [pick], durationMs: 1000, loop: true, seam: 1, travel: 0, notes };
  }
  const count = HOLD_FRAMES;
  const closeness = (travel: number) =>
    1 - Math.min(1, Math.abs(travel - IDLE_TRAVEL) / IDLE_TRAVEL);
  const between = (a: number, b: number) => {
    const from = head(a);
    const to = head(b);
    return from && to ? Math.hypot(to.x - from.x, to.y - from.y) / tall : 0;
  };
  interface Loop {
    value: number;
    a: number;
    length: number;
    travel: number;
    seam: number;
    back: boolean;
  }
  let best: Loop | undefined;
  const offer = (loop: Loop) => {
    if (!best || loop.value > best.value) best = loop;
  };
  const longest = Math.min(Math.round(3 * FPS), n - start - 1);
  for (let a = start; a < n - 1; a++) {
    let left = Infinity;
    let right = -Infinity;
    let top = Infinity;
    let bottom = -Infinity;
    for (let length = 0; length <= longest && a + length < n; length++) {
      const marker = head(a + length);
      if (marker) {
        left = Math.min(left, marker.x);
        right = Math.max(right, marker.x);
        top = Math.min(top, marker.y);
        bottom = Math.max(bottom, marker.y);
      }
      const reach = right >= left ? Math.hypot(right - left, bottom - top) / tall : 0;
      const alike = similarity(infos[a]!.feature, infos[a + length]!.feature).score;
      // Straight through: the stretch has to come back to where it began.
      if (length >= Math.round(0.8 * FPS) && alike >= 0.96)
        offer({
          value: closeness(reach) + 0.15 - 5 * (1 - alike),
          a,
          length,
          travel: reach,
          seam: alike,
          back: false,
        });
      // Out and back: one steady movement, with nothing else changing on the
      // way (hands opening, a turn), which the end frames would show.
      const travel = between(a, a + length);
      if (
        length >= Math.round(0.4 * FPS) &&
        length <= Math.round(1.5 * FPS) &&
        reach <= travel * 1.3 + 0.002
      )
        offer({
          value: closeness(travel) - 5 * (1 - alike),
          a,
          length,
          travel,
          seam: 1,
          back: true,
        });
    }
  }
  if (!best) {
    return {
      frames: [n - 1],
      durationMs: 1000,
      loop: true,
      notes,
      faults: ['the figure never holds still long enough for a loop'],
    };
  }
  const chosen: Loop = best;
  let frames: number[];
  if (chosen.back) {
    const half = Math.floor(count / 2);
    const forward = Array.from(
      { length: half + 1 },
      (_, k) => chosen.a + Math.round((k * chosen.length) / half),
    );
    frames = [...forward, ...forward.slice(1, -1).reverse()];
  } else frames = even(chosen.a, chosen.length, count);
  return {
    frames,
    // A small movement is a short stretch of the clip; at source speed it would
    // read as panting, so the loop is slowed to at least a breath's length.
    durationMs:
      Math.max(1500, (((chosen.back ? 2 : 1) * chosen.length) / FPS) * 1000) / frames.length,
    loop: true,
    seam: chosen.seam,
    travel: chosen.travel,
    notes,
    // Under 0.6% of the body's height is less than a sprite pixel.
    faults:
      mustBreathe && chosen.travel < 0.006 ? ['stands frozen: no visible breathing'] : undefined,
  };
}

/** The first real performance of an action in a clip. Clips start from the
 * running still, so the opening movement is the figure settling, and a long
 * clip may repeat the action. `measure` says how far a frame is into the
 * action (feet off the ground, arm reaching forward); the first burst of
 * movement that gets most of the way to the clip's peak is the one used. */
function firstBurst(infos: FrameInfo[], measure: (info: FrameInfo) => number): [number, number] {
  const energy = motion(infos);
  const threshold = Math.max(...energy) * 0.25;
  const gap = Math.round(0.4 * FPS);
  const bursts: Array<[number, number]> = [];
  energy.forEach((value, i) => {
    if (value <= threshold) return;
    const last = bursts[bursts.length - 1];
    if (last && i - last[1] <= gap) last[1] = i;
    else bursts.push([i, i]);
  });
  // The opening pose is mid-run with an arm out, so the settling burst would
  // read as a reach; it is only kept if nothing else moves.
  if (bursts.length > 1 && bursts[0]![0] <= Math.round(0.3 * FPS)) bursts.shift();
  const peaks = bursts.map(([from, to]) =>
    Math.max(...infos.slice(from, to + 1).map((info) => measure(info))),
  );
  const most = Math.max(...peaks, 0);
  const burst = bursts[peaks.findIndex((peak) => peak >= most * 0.6)] ?? [0, infos.length - 1];
  return [Math.max(0, burst[0] - 2), Math.min(infos.length - 1, burst[1] + 2)];
}
const reach = (infos: FrameInfo[]) => {
  const rest = median(infos.map((info) => info.box.right - info.footX));
  return (info: FrameInfo) => info.box.right - info.footX - rest;
};
const height = (infos: FrameInfo[]) => {
  const ground = Math.max(...infos.map((info) => info.box.bottom));
  return (info: FrameInfo) => ground - info.box.bottom;
};

/** Evenly spaced frames across the action. */
function selectAction(infos: FrameInfo[], count: number): Selection {
  const [first, last] = firstBurst(infos, reach(infos));
  const frames = Array.from({ length: count }, (_, k) =>
    Math.round(first + (k * (last - first)) / (count - 1)),
  );
  return {
    frames,
    durationMs: ((last - first) / FPS / count) * 1000,
    loop: false,
    notes: ['frames are evenly spaced over the first action; refine with --pick'],
  };
}

/** For a clip where one arm aims forward: which frames have it extended. The
 * fist tip's lead over the head, in body heights, is compared with the clip's
 * own extended value, so it works whatever the body's proportions. */
function aiming(infos: FrameInfo[]): (i: number) => boolean {
  const tall = median(infos.map((info) => info.box.bottom - info.box.top));
  const lead = infos.map((info) =>
    info.tip ? (info.tip.x - (info.marker?.x ?? info.footX)) / tall : 0,
  );
  const extended = percentile(lead, 0.8);
  return (i) => i >= 0 && i < lead.length && lead[i]! >= extended * 0.8;
}

/** A jump by the height of the feet: crouch, rise, top, fall, landing, stand.
 * Uses the first stretch off the ground that gets most of the way to the
 * clip's highest point, so a repeated jump later in the clip is ignored. */
function selectJump(infos: FrameInfo[], prefer?: (i: number) => boolean): Selection {
  const n = infos.length;
  const lift = height(infos);
  const tall = median(infos.map((info) => info.box.bottom - info.box.top));
  const airborne = infos.map((info) => lift(info) > tall * 0.05);
  const peak = Math.max(...infos.map((info) => lift(info)));
  // Every stretch off the ground that counts as a jump. The first one is used
  // unless the caller prefers some frames (an aiming arm held out), in which
  // case the jump with the largest share of those wins.
  const jumps: Array<{ from: number; to: number; share: number }> = [];
  for (let i = 0; i < n; i++) {
    if (!airborne[i]) continue;
    let end = i;
    while (end + 1 < n && airborne[end + 1]) end++;
    const best = Math.max(...infos.slice(i, end + 1).map((info) => lift(info)));
    if (end - i >= 3 && best >= peak * 0.6) {
      let liked = 0;
      for (let k = i; k <= end; k++) if (prefer?.(k)) liked++;
      jumps.push({ from: i, to: end, share: liked / (end - i + 1) });
    }
    i = end;
  }
  const chosen = jumps.reduce<(typeof jumps)[number] | undefined>(
    (a, b) => (!a || b.share > a.share + 0.1 ? b : a),
    undefined,
  );
  const takeoff = chosen ? chosen.from - 1 : -1;
  const landing = chosen ? chosen.to + 1 : -1;
  if (takeoff < 0 || landing >= n) return selectAction(infos, PHASES.jump!);
  const head = (i: number) => infos[i]!.box.top;
  const pick = (from: number, to: number, better: (a: number, b: number) => boolean) => {
    let best = Math.max(0, from);
    for (let i = best; i <= Math.min(to, n - 1); i++) if (better(i, best)) best = i;
    return best;
  };
  const top = pick(takeoff + 1, landing - 1, (a, b) => lift(infos[a]!) > lift(infos[b]!));
  let again = landing;
  while (again < n && !airborne[again]) again++;
  again = Math.min(again, landing + Math.round(1.5 * FPS));
  const frames = [
    pick(takeoff - Math.round(0.6 * FPS), takeoff, (a, b) => head(a) > head(b)),
    Math.round((takeoff + top) / 2),
    top,
    Math.round((top + landing) / 2),
    pick(landing, landing + Math.round(0.4 * FPS), (a, b) => head(a) > head(b)),
    // Standing again: the most upright frame before any repeat of the jump.
    pick(
      landing + Math.round(0.4 * FPS),
      again - Math.round(0.3 * FPS),
      (a, b) => head(a) < head(b),
    ),
  ];
  return {
    frames: frames.filter((frame, i) => frames.indexOf(frame) === i).sort((a, b) => a - b),
    durationMs: ((landing - takeoff) / FPS / 4) * 1000,
    loop: false,
    notes: ['frames chosen from the height of the feet; refine with --pick'],
  };
}

// ---------------------------------------------------------------------------
// Sprite space

interface Placed {
  /** Opaque RGB or -1, row-major on the body canvas. */
  pixels: Int32Array;
  /** 1 where the pixel also belongs to the layer drawn over the head. */
  front?: Uint8Array;
  width: number;
  height: number;
}
interface Cut {
  animation: string;
  source: number;
  info: FrameInfo;
  /** Native-pixel anchor: the column and row that land on the canvas origin. */
  anchorX: number;
  groundY: number;
  scale: number;
  lift: number;
  path: string;
  key: Key;
  /** Native-pixel mask of what is drawn over the head (the near arm). */
  front?: Uint8Array;
}

/** One frame keyed, with the head marker removed, resampled so the anchor
 * lands on a whole sprite pixel. Returns pixels relative to the anchor. */
async function cutFrame(cut: Cut, scale: number) {
  const frame = await load(cut.path);
  const { width, height, data } = frame;
  const pad = 4;
  const { box, marker } = cut.info;
  // Whole sprite pixels between the anchor and the crop's left/top edges.
  const kx = Math.ceil((cut.anchorX - box.left + pad) * scale);
  const ky = Math.ceil((cut.groundY - box.top + pad) * scale);
  const left = Math.round(cut.anchorX - kx / scale);
  const top = Math.round(cut.groundY - ky / scale);
  const cw = Math.min(width, box.right + pad + 1) - left;
  const ch = Math.min(height, box.bottom + pad + 1) - top;
  const crop = Buffer.alloc(cw * ch * 4);
  const markerKind = other(cut.key.kind);
  const clearReach = marker ? (marker.r * 1.8) ** 2 : 0;
  const rgb: RGB = [0, 0, 0];
  const cleared = new Uint8Array(cw * ch);
  for (let y = 0; y < ch; y++)
    for (let x = 0; x < cw; x++) {
      const sx = left + x;
      const sy = top + y;
      if (sx < 0 || sy < 0 || sx >= width || sy >= height) continue;
      const p = (sy * width + sx) * 4;
      rgb[0] = data[p]!;
      rgb[1] = data[p + 1]!;
      rgb[2] = data[p + 2]!;
      const alpha = keyAlpha(cut.key, rgb[0], rgb[1], rgb[2]);
      if (alpha <= 0) continue;
      if (
        marker &&
        dominance(markerKind, rgb[0], rgb[1], rgb[2]) > MARKER_MIN &&
        (sx - marker.x) ** 2 + (sy - marker.y) ** 2 <= clearReach
      ) {
        cleared[y * cw + x] = 1;
        continue;
      }
      despill(cut.key, rgb);
      const q = (y * cw + x) * 4;
      crop[q] = rgb[0];
      crop[q + 1] = rgb[1];
      crop[q + 2] = rgb[2];
      crop[q + 3] = Math.round(alpha * 255);
    }
  // The ball's rim blends into the background; clear a thin ring around it.
  if (marker) {
    const ring = 3;
    for (let y = 0; y < ch; y++)
      for (let x = 0; x < cw; x++) {
        if (!cleared[y * cw + x]) continue;
        for (let dy = -ring; dy <= ring; dy++)
          for (let dx = -ring; dx <= ring; dx++) {
            const nx = x + dx;
            const ny = y + dy;
            if (nx < 0 || ny < 0 || nx >= cw || ny >= ch) continue;
            crop[(ny * cw + nx) * 4 + 3] = 0;
          }
      }
  }
  const sw = Math.max(1, Math.round(cw * scale));
  const sh = Math.max(1, Math.round(ch * scale));
  const resized = await sharp(crop, { raw: { width: cw, height: ch, channels: 4 } })
    .resize(sw, sh, { fit: 'fill', kernel: 'lanczos3' })
    .raw()
    .toBuffer();
  let front: Buffer | undefined;
  if (cut.front) {
    const plane = Buffer.alloc(cw * ch);
    for (let y = 0; y < ch; y++)
      for (let x = 0; x < cw; x++) {
        const sx = left + x;
        const sy = top + y;
        if (sx < 0 || sy < 0 || sx >= width || sy >= height) continue;
        if (cut.front[sy * width + sx]) plane[y * cw + x] = 255;
      }
    front = await sharp(plane, { raw: { width: cw, height: ch, channels: 1 } })
      .resize(sw, sh, { fit: 'fill', kernel: 'cubic' })
      .extractChannel(0)
      .raw()
      .toBuffer();
  }
  return { data: resized, front, width: sw, height: sh, originX: -kx, originY: -ky };
}

function hsv([r, g, b]: RGB): [number, number, number] {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const delta = max - min;
  let h = 0;
  if (delta) {
    if (max === r) h = ((g - b) / delta) % 6;
    else if (max === g) h = (b - r) / delta + 2;
    else h = (r - g) / delta + 4;
    h = (h * 60 + 360) % 360;
  }
  return [h, max ? delta / max : 0, max / 255];
}
/** Whether the body being built shows bare skin (meta.json). Dark amber trim
 * and deep skin shadow are the same color, so hue alone cannot tell a body
 * with skin from one without; the body says which it is. */
let bodyHasSkin = false;
/** Hue bands follow the outfit convention in docs/library/player-bodies.md. */
function regionOf(rgb: RGB): Region {
  const [h, s, v] = hsv(rgb);
  // The cutoff clears the dark, slightly tinted outline video models draw.
  if (s < 0.22 || v < 0.2) return 'neutral';
  if (h >= 200 && h <= 275) return 'primary';
  if (!bodyHasSkin) return h >= 5 && h <= 75 ? 'secondary' : 'other';
  // With skin on the body, trim is the yellow side and the saturated ambers
  // of its shadows; skin is the duller orange side.
  if (h >= 38 && h <= 75 && s >= 0.4) return 'secondary';
  if (h >= 25 && h < 38 && s >= 0.65) return 'secondary';
  if (h >= 5 && h < 38) return 'skin';
  return 'other';
}

/** One palette for every frame of a body, so colors cannot flicker between
 * frames: k-means over a color histogram, seeded farthest-first. */
function buildPalette(frames: Array<{ data: Buffer }>, size: number): RGB[] {
  const bins = new Map<number, [number, number, number, number]>();
  for (const { data } of frames)
    for (let p = 0; p < data.length; p += 4) {
      if (data[p + 3]! < 128) continue;
      const id = ((data[p]! >> 3) << 10) | ((data[p + 1]! >> 3) << 5) | (data[p + 2]! >> 3);
      const bin = bins.get(id) ?? [0, 0, 0, 0];
      bin[0] += data[p]!;
      bin[1] += data[p + 1]!;
      bin[2] += data[p + 2]!;
      bin[3]++;
      bins.set(id, bin);
    }
  const points = [...bins.values()].map(([r, g, b, n]) => ({
    rgb: [r / n, g / n, b / n] as RGB,
    n,
  }));
  if (!points.length) return [[0, 0, 0]];
  const distance = (a: RGB, b: RGB) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
  const centers: RGB[] = [[...points.reduce((a, b) => (b.n > a.n ? b : a)).rgb] as RGB];
  const nearest = points.map((point) => distance(point.rgb, centers[0]!));
  while (centers.length < Math.min(size, points.length)) {
    let pick = 0;
    let value = -1;
    points.forEach((point, i) => {
      const score = nearest[i]! * Math.sqrt(point.n);
      if (score > value) [value, pick] = [score, i];
    });
    const center = [...points[pick]!.rgb] as RGB;
    centers.push(center);
    points.forEach((point, i) => {
      nearest[i] = Math.min(nearest[i]!, distance(point.rgb, center));
    });
  }
  for (let round = 0; round < 12; round++) {
    const sums = centers.map(() => [0, 0, 0, 0]);
    for (const point of points) {
      let pick = 0;
      let value = Infinity;
      centers.forEach((center, i) => {
        const d = distance(point.rgb, center);
        if (d < value) [value, pick] = [d, i];
      });
      const sum = sums[pick]!;
      for (let k = 0; k < 3; k++) sum[k]! += point.rgb[k]! * point.n;
      sum[3]! += point.n;
    }
    sums.forEach((sum, i) => {
      if (sum[3]) centers[i] = [sum[0]! / sum[3]!, sum[1]! / sum[3]!, sum[2]! / sum[3]!];
    });
  }
  const order: Region[] = ['primary', 'secondary', 'skin', 'neutral', 'other'];
  const luma = (c: RGB) => c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11;
  return centers
    .map((c) => c.map((v) => Math.round(v)) as RGB)
    .sort((a, b) => order.indexOf(regionOf(a)) - order.indexOf(regionOf(b)) || luma(a) - luma(b));
}

/** Snap a resampled frame to the palette on the body canvas, drop specks. */
function place(
  frame: {
    data: Buffer;
    front?: Buffer;
    width: number;
    height: number;
    originX: number;
    originY: number;
  },
  canvas: { width: number; height: number; anchorX: number; baseline: number },
  palette: RGB[],
  cache: Map<number, number>,
): Placed {
  const pixels = new Int32Array(canvas.width * canvas.height).fill(-1);
  const front = frame.front ? new Uint8Array(canvas.width * canvas.height) : undefined;
  for (let y = 0; y < frame.height; y++)
    for (let x = 0; x < frame.width; x++) {
      const p = (y * frame.width + x) * 4;
      if (frame.data[p + 3]! < 128) continue;
      const cx = canvas.anchorX + frame.originX + x;
      const cy = canvas.baseline + frame.originY + y;
      if (cx < 0 || cy < 0 || cx >= canvas.width || cy >= canvas.height) continue;
      const packed = (frame.data[p]! << 16) | (frame.data[p + 1]! << 8) | frame.data[p + 2]!;
      let index = cache.get(packed);
      if (index === undefined) {
        let value = Infinity;
        index = 0;
        palette.forEach((c, i) => {
          const d =
            (c[0] - frame.data[p]!) ** 2 +
            (c[1] - frame.data[p + 1]!) ** 2 +
            (c[2] - frame.data[p + 2]!) ** 2;
          if (d < value) [value, index] = [d, i];
        });
        cache.set(packed, index);
      }
      pixels[cy * canvas.width + cx] = index;
      if (front && frame.front![y * frame.width + x]! >= 128) front[cy * canvas.width + cx] = 1;
    }
  // Remove islands of fewer than four pixels (keying specks).
  const seen = new Uint8Array(pixels.length);
  for (let start = 0; start < pixels.length; start++) {
    if (pixels[start]! < 0 || seen[start]) continue;
    const island = [start];
    seen[start] = 1;
    for (let i = 0; i < island.length; i++) {
      const p = island[i]!;
      const x = p % canvas.width;
      const y = Math.floor(p / canvas.width);
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= canvas.width || ny >= canvas.height) continue;
          const q = ny * canvas.width + nx;
          if (pixels[q]! < 0 || seen[q]) continue;
          seen[q] = 1;
          island.push(q);
        }
    }
    if (island.length < 4) for (const p of island) pixels[p] = -1;
  }
  return { pixels, front, width: canvas.width, height: canvas.height };
}

/** The sheet, or with `frontOnly` the same sheet holding only the pixels that
 * are drawn over the head. */
async function sheetPng(rows: Placed[][], palette: RGB[], frontOnly = false): Promise<Buffer> {
  const cellW = rows[0]![0]!.width;
  const cellH = rows[0]![0]!.height;
  const columns = Math.max(...rows.map((row) => row.length));
  const data = Buffer.alloc(columns * cellW * rows.length * cellH * 4);
  rows.forEach((row, r) =>
    row.forEach((frame, c) => {
      for (let y = 0; y < cellH; y++)
        for (let x = 0; x < cellW; x++) {
          const index = frame.pixels[y * cellW + x]!;
          if (index < 0) continue;
          if (frontOnly && !frame.front?.[y * cellW + x]) continue;
          const q = ((r * cellH + y) * columns * cellW + c * cellW + x) * 4;
          const color = palette[index]!;
          data[q] = color[0];
          data[q + 1] = color[1];
          data[q + 2] = color[2];
          data[q + 3] = 255;
        }
    }),
  );
  return sharp(data, {
    raw: { width: columns * cellW, height: rows.length * cellH, channels: 4 },
  })
    .png()
    .toBuffer();
}

// ---------------------------------------------------------------------------
// Front layer

type SamRig = typeof import('../packages/server/src/assets/platformer-sam-rig');
let samTools: Promise<{ rig: SamRig; cache: InstanceType<SamRig['SamResponseCache']> }> | undefined;
function sam() {
  samTools ??= (async () => {
    const rig = await import('../packages/server/src/assets/platformer-sam-rig');
    let segment: import('../packages/server/src/assets/platformer-sam-rig').SegmentFn | undefined;
    if (SAM_LIVE) {
      if (existsSync(join(root, '.env'))) process.loadEnvFile(join(root, '.env'));
      const { MetaSamAdapter } = await import('../packages/server/src/providers/meta-sam');
      const { ConfigStore } = await import('../packages/server/src/storage/config');
      const data = resolve(process.env.SPARKADE_DATA ?? join(root, 'data'));
      const adapter = new MetaSamAdapter(new ConfigStore(data).get().imageGeneration);
      segment = (png, concept) => adapter.segmentImage(png, concept);
    }
    const cache = new rig.SamResponseCache({
      cacheDir: samDir,
      live: SAM_LIVE,
      segment,
      maxLiveCalls: SAM_MAX_CALLS,
      concurrency: 4,
      retryErrors: SAM_LIVE,
    });
    return { rig, cache };
  })();
  return samTools;
}

/** Marks, on each chosen frame, what the runtime draws over the player's
 * head. The head goes on top of the body, but the arm nearest the camera
 * passes in front of the face, chin and hair, so it is cut out with SAM
 * ("arm" and "hand" masks on the source frame) into a layer of its own. With
 * two arms in view the near one is the arm drawn over the torso; any limb the
 * clip shows in front of the head ball goes over the head as well. */
async function markFront(id: string, cuts: Cut[], warnings: string[]): Promise<void> {
  if (!SAM_LIVE && !existsSync(join(samDir, id))) return;
  const { rig, cache } = await sam();
  const done = new Map<string, Promise<Uint8Array | null | undefined>>();
  const one = async (cut: Cut): Promise<Uint8Array | null | undefined> => {
    const png = readFileSync(cut.path);
    const answers = await Promise.all(
      ['arm', 'hand'].map((concept) =>
        cache.get({
          game: id,
          frame: `${cut.animation}-${cut.source}`,
          concept,
          // The frame is sent as it is; these only name the stored response.
          input: { scale: 1, pad: 0, background: 'gray' },
          png,
        }),
      ),
    );
    if (answers.some((answer) => !answer || answer.error)) return undefined;
    const { width, height, data } = await load(cut.path);
    const markerKind = other(cut.key.kind);
    const body = new Uint8Array(width * height);
    for (let p = 0; p < body.length; p++) {
      const r = data[p * 4]!;
      const g = data[p * 4 + 1]!;
      const b = data[p * 4 + 2]!;
      if (keyAlpha(cut.key, r, g, b) > 0.5 && dominance(markerKind, r, g, b) <= MARKER_MIN)
        body[p] = 1;
    }
    const planes = answers.map((answer) =>
      answer!.masks
        .map((record) => {
          const mask = rig.decodeSamMask(record);
          const { left, top, right, bottom } = mask.bounds;
          const plane = new Uint8Array(width * height);
          let area = 0;
          for (let y = Math.max(0, Math.floor(top)); y < Math.min(height, bottom); y++)
            for (let x = Math.max(0, Math.floor(left)); x < Math.min(width, right); x++) {
              if (!body[y * width + x]) continue;
              const mx = Math.floor(((x + 0.5 - left) * mask.width) / (right - left));
              const my = Math.floor(((y + 0.5 - top) * mask.height) / (bottom - top));
              if (
                mask.raster[
                  Math.min(mask.height - 1, my) * mask.width + Math.min(mask.width - 1, mx)
                ]
              ) {
                plane[y * width + x] = 1;
                area++;
              }
            }
          return { plane, area };
        })
        .filter((part) => part.area >= 40),
    );
    const arms = planes[0]!;
    const hands = planes[1]!;
    const RING = [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
      [1, 1],
      [-1, 1],
      [1, -1],
      [-1, -1],
    ] as const;
    /** How many pixels of `a` lie within `reach` of `b`. */
    const touching = (a: Uint8Array, b: Uint8Array, reach: number) => {
      let count = 0;
      for (let p = 0; p < a.length; p++) {
        if (!a[p]) continue;
        const x = p % width;
        const y = (p - x) / width;
        let hit = b[p] === 1;
        for (let step = reach / 2; !hit && step <= reach; step += reach / 2)
          for (const [dx, dy] of RING) {
            const nx = Math.round(x + dx * step);
            const ny = Math.round(y + dy * step);
            if (nx >= 0 && ny >= 0 && nx < width && ny < height && b[ny * width + nx]) {
              hit = true;
              break;
            }
          }
        if (hit) count++;
      }
      return count;
    };
    // A hand belongs to the arm it touches; one with no arm in view stands alone.
    const loose: typeof hands = [];
    for (const hand of hands) {
      const reach = arms.map((arm) => touching(hand.plane, arm.plane, 8));
      const most = Math.max(0, ...reach);
      if (!most) {
        loose.push(hand);
        continue;
      }
      const arm = arms[reach.indexOf(most)]!;
      for (let p = 0; p < hand.plane.length; p++) if (hand.plane[p]) arm.plane[p] = 1;
    }
    /** Share of the ground just outside a limb's edge that is body: an arm
     * drawn over the torso is surrounded by it, one behind only meets it at
     * the shoulder. */
    const overBody = (plane: Uint8Array) => {
      let onBody = 0;
      let total = 0;
      for (let p = 0; p < plane.length; p++) {
        if (!plane[p]) continue;
        const x = p % width;
        const y = (p - x) / width;
        for (const [dx, dy] of RING) {
          const nx = x + dx * 6;
          const ny = y + dy * 6;
          if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
          const q = ny * width + nx;
          if (plane[q] || plane[(y + dy) * width + x + dx]) continue;
          total++;
          if (body[q]) onBody++;
        }
      }
      return total ? onBody / total : 0;
    };
    const marker = cut.info.marker;
    const inBall = (plane: Uint8Array) => {
      if (!marker) return 0;
      const reach = Math.max(1, marker.r - 4);
      let count = 0;
      for (
        let y = Math.max(0, Math.floor(marker.y - reach));
        y <= Math.min(height - 1, marker.y + reach);
        y++
      )
        for (
          let x = Math.max(0, Math.floor(marker.x - reach));
          x <= Math.min(width - 1, marker.x + reach);
          x++
        )
          if (plane[y * width + x] && (x - marker.x) ** 2 + (y - marker.y) ** 2 <= reach ** 2)
            count++;
      return count;
    };
    const chosen: Uint8Array[] = [];
    const tip = cut.animation.includes('shoot') ? cut.info.tip : null;
    if (arms.length) {
      let near = -1;
      if (tip) {
        // The aiming arm is the near one, and the fist tip is on it.
        const gap = arms.map((arm) => {
          let least = Infinity;
          for (let p = 0; p < arm.plane.length; p++) {
            if (!arm.plane[p]) continue;
            const x = p % width;
            least = Math.min(least, (x - tip.x) ** 2 + ((p - x) / width - tip.y) ** 2);
          }
          return least;
        });
        const least = Math.min(...gap);
        if (least <= 16 ** 2) near = gap.indexOf(least);
      }
      if (near < 0) {
        // A sliver of the far arm showing past the back is no candidate.
        const largest = Math.max(...arms.map((arm) => arm.area));
        const scores = arms.map((arm) => (arm.area >= largest * 0.5 ? overBody(arm.plane) : -1));
        near = scores.indexOf(Math.max(...scores));
      }
      chosen.push(arms[near]!.plane);
    }
    const crossing = marker ? Math.PI * marker.r ** 2 * 0.01 : Infinity;
    for (const part of [...arms, ...loose])
      if (!chosen.includes(part.plane) && inBall(part.plane) > crossing) chosen.push(part.plane);
    if (!chosen.length) return null;
    // SAM stops at the fill; the dark outline around the limb comes with it.
    const front = new Uint8Array(width * height);
    for (const plane of chosen) for (let p = 0; p < plane.length; p++) if (plane[p]) front[p] = 1;
    for (let pass = 0; pass < 3; pass++) {
      const grown = front.slice();
      for (let y = 1; y < height - 1; y++)
        for (let x = 1; x < width - 1; x++) {
          const p = y * width + x;
          if (front[p] || !body[p]) continue;
          if (front[p - 1] || front[p + 1] || front[p - width] || front[p + width]) grown[p] = 1;
        }
      front.set(grown);
    }
    return front;
  };
  let missing = 0;
  for (const cut of cuts) {
    const key = `${cut.animation}-${cut.source}`;
    if (!done.has(key)) done.set(key, one(cut));
  }
  for (const cut of cuts) {
    const front = await done.get(`${cut.animation}-${cut.source}`)!;
    if (front === undefined) missing++;
    else if (front) cut.front = front;
  }
  if (missing)
    warnings.push(
      `front layer: ${missing} frames have no arm masks stored; run with --sam to fetch them`,
    );
}

// ---------------------------------------------------------------------------
// One body

const median = (values: number[]): number =>
  [...values].sort((a, b) => a - b)[values.length >> 1] ?? 0;
const percentile = (values: number[], q: number): number =>
  [...values].sort((a, b) => a - b)[Math.min(values.length - 1, Math.floor(values.length * q))] ??
  0;

function extractFrames(video: string, dir: string): string[] {
  mkdirSync(dir, { recursive: true });
  execFileSync('ffmpeg', [
    '-v',
    'error',
    '-y',
    '-i',
    video,
    '-vf',
    `fps=${FPS}`,
    '-start_number',
    '0',
    join(dir, '%04d.png'),
  ]);
  return readdirSync(dir)
    .filter((name) => name.endsWith('.png'))
    .sort()
    .map((name) => join(dir, name));
}

async function buildBody(id: string) {
  const dir = join(inbox, id);
  const meta: { skin?: boolean } = existsSync(join(dir, 'meta.json'))
    ? JSON.parse(readFileSync(join(dir, 'meta.json'), 'utf8'))
    : {};
  bodyHasSkin = meta.skin === true;
  const clips = readdirSync(dir)
    .filter((name) => /\.(mp4|mov|webm)$/i.test(name))
    .map((name) => ({ name: name.replace(/\.[^.]+$/, '').toLowerCase(), path: join(dir, name) }))
    .sort(
      (a, b) =>
        ((ANIMATIONS.indexOf(a.name as never) + 99) % 99) -
          ((ANIMATIONS.indexOf(b.name as never) + 99) % 99) || a.name.localeCompare(b.name),
    );
  if (!clips.length) return null;
  const clipFiles = new Map(clips.map((clip) => [clip.name, clip.path.slice(dir.length + 1)]));
  const work = flag('keep-frames')
    ? join(out, id, 'frames')
    : mkdtempSync(join(tmpdir(), `body-library-${id}-`));
  const warnings: string[] = [];
  // Clip name (or 'still') to the faults that only regenerating it can fix.
  const redo: Record<string, string[]> = {};
  const fail = (clip: string, message: string) => {
    warnings.push(`${clip}: ${message}`);
    (redo[clip] ??= []).push(message);
  };
  let runLegs: Float32Array[] | undefined;
  const measured: Array<{
    name: string;
    key: Key;
    infos: FrameInfo[];
    paths: string[];
    height: number;
    selection: Selection;
  }> = [];
  for (const clip of clips) {
    const paths = extractFrames(clip.path, join(work, clip.name));
    if (!paths.length) continue;
    const first = await load(paths[0]!);
    const key = detectKey(first);
    const infos: FrameInfo[] = [];
    for (let i = 0; i < paths.length; i++) {
      const info = analyze(i ? await load(paths[i]!) : first, key, i);
      if (info) infos.push(info);
    }
    if (infos.length < 2) {
      fail(clip.name, 'no figure found on a flat key background');
      continue;
    }
    resolveMarkers(
      infos,
      infos.map((info) => info.sighting),
    );
    const picked = picks.get(`${id}:${clip.name}`);
    const kind = kindOf(clip.name);
    const aims = clip.name.includes('shoot') ? aiming(infos) : undefined;
    let selection: Selection;
    if (picked)
      selection = {
        frames: picked.map((frame) => infos.findIndex((info) => info.index === frame)),
        durationMs: 1000 / 12,
        loop: kind === 'cycle' || kind === 'hold',
        notes: ['frames picked by hand'],
      };
    else if (kind === 'cycle')
      selection = selectRun(infos, clip.name === 'run' ? undefined : runLegs);
    else if (kind === 'hold') selection = selectIdle(infos, clip.name === 'idle');
    else if (kind === 'jump') selection = selectJump(infos, aims);
    else selection = selectAction(infos, PHASES[clip.name] ?? 5);
    selection.frames = selection.frames.filter((i) => i >= 0 && i < infos.length);
    if (aims) {
      // Video models let the aiming arm drop for a frame or two (this one swaps
      // arms each stride). A neighboring frame with the arm out is used instead,
      // as long as the frames stay in order.
      let moved = 0;
      if (!picked)
        selection.frames = selection.frames.map((frame, k, all) => {
          if (aims(frame)) return frame;
          for (const step of [1, -1, 2, -2]) {
            const near = frame + step;
            if (aims(near) && near > (all[k - 1] ?? -1) && near < (all[k + 1] ?? infos.length)) {
              moved++;
              return near;
            }
          }
          return frame;
        });
      const dropped = selection.frames.filter((frame) => !aims(frame)).length;
      if (moved)
        warnings.push(`${clip.name}: ${moved} frames shifted to keep the aiming arm extended`);
      if (dropped) fail(clip.name, `the aiming arm is not extended in ${dropped} frames`);
    }
    if (clip.name === 'run') runLegs = selection.frames.map((i) => infos[i]!.legs);
    else if (kind === 'cycle' && !runLegs && !picked)
      warnings.push(`${clip.name}: no run clip to match strides against`);
    for (const note of selection.notes) warnings.push(`${clip.name}: ${note}`);
    for (const fault of selection.faults ?? []) fail(clip.name, fault);
    const chosen = selection.frames.map((i) => infos[i]!);
    // A sole grazing the bottom row costs under a sprite pixel; a wide contact
    // means part of the figure is missing.
    const contact = Math.max(...chosen.map((info) => info.edge));
    if (contact > 0.3) fail(clip.name, 'the frame edge cuts off part of the figure');
    else if (contact > 0) warnings.push(`${clip.name}: figure grazes the frame edge`);
    const radii = chosen.flatMap((info) => (info.marker ? [info.marker.r] : []));
    if (!radii.length) fail(clip.name, 'no head marker found');
    else {
      if (radii.length < chosen.length)
        fail(clip.name, `head marker missing in ${chosen.length - radii.length} frames`);
      // Loops must hold the head size; an action may change it a little as
      // the generator reframes, and each frame carries its own radius.
      const spread = (Math.max(...radii) - Math.min(...radii)) / median(radii);
      const looping = kind === 'cycle' || kind === 'hold';
      if (spread > (looping ? 0.15 : 0.3))
        fail(clip.name, `head marker size varies ${(spread * 100).toFixed(0)}%`);
      else if (spread > 0.15)
        warnings.push(`${clip.name}: head marker size varies ${(spread * 100).toFixed(0)}%`);
      const covered = chosen.filter((info) => (info.marker?.hidden ?? 0) > 0.2).length;
      if (covered)
        warnings.push(`${clip.name}: something covers part of the head in ${covered} frames`);
    }
    if (flag('dump')) {
      // Per-frame measurements for tuning: every frame, not only the chosen ones.
      mkdirSync(join(out, id), { recursive: true });
      writeFileSync(
        join(out, id, `frames-${clip.name}.json`),
        JSON.stringify(
          infos.map(({ index, box, footX, stride, marker, tip, edge }) => ({
            index,
            box,
            footX,
            stride,
            marker,
            tip,
            edge,
          })),
        ),
      );
    }
    measured.push({ name: clip.name, key, infos, paths, height: first.height, selection });
  }
  if (!measured.length) return null;

  // One scale for the body: standing height as a share of the frame, from the
  // idle loop when there is one.
  const idle = measured.find((clip) => clip.name === 'idle');
  const reference = idle ?? measured[0]!;
  const tall = reference.selection.frames.map((i) => {
    const { box } = reference.infos[i]!;
    return (box.bottom - box.top + 1) / reference.height;
  });
  const standing = idle ? median(tall) : percentile(tall, 0.95);
  if (!idle) warnings.push('no idle clip; standing height taken from the tallest frames');

  const cuts: Cut[] = [];
  for (const clip of measured) {
    const chosen = clip.selection.frames.map((i) => clip.infos[i]!);
    const scale = HEIGHT / (standing * clip.height);
    // Looping clips center on the stance over the loop. An action keeps the
    // column of its opening pose, so its frames don't slide as limbs move.
    const kind = kindOf(clip.name);
    const anchorX =
      kind === 'cycle' || kind === 'hold'
        ? median(chosen.map((info) => info.footX))
        : chosen[0]!.footX;
    const ground =
      kind === 'cycle'
        ? percentile(
            chosen.map((info) => info.box.bottom),
            0.98,
          )
        : kind === 'hold'
          ? median(chosen.map((info) => info.box.bottom))
          : chosen[0]!.box.bottom;
    for (const info of chosen) {
      // A jump is stored feet-on-baseline with its lift recorded: the game's
      // own physics moves the sprite.
      const feet = kind === 'jump';
      cuts.push({
        animation: clip.name,
        source: info.index,
        info,
        anchorX,
        groundY: (feet ? info.box.bottom : ground) + 1,
        scale,
        lift: feet ? Math.max(0, ground - info.box.bottom) * scale : 0,
        path: clip.paths[info.index]!,
        key: clip.key,
      });
    }
  }

  await markFront(id, cuts, warnings);

  type Canvas = { width: number; height: number; anchorX: number; baseline: number };
  const render = async (factor: number, fixed?: { canvas: Canvas; colors: RGB[] }) => {
    const frames = [];
    for (const cut of cuts) frames.push(await cutFrame(cut, cut.scale * factor));
    let halfWidth = 0;
    let up = 0;
    let down = 0;
    for (const frame of frames) {
      halfWidth = Math.max(halfWidth, -frame.originX, frame.originX + frame.width);
      up = Math.max(up, -frame.originY);
      down = Math.max(down, frame.originY + frame.height);
    }
    // Symmetric about the anchor so a mirrored (left-facing) frame needs no offset.
    const canvas = fixed?.canvas ?? {
      width: halfWidth * 2,
      height: up + Math.max(0, down),
      anchorX: halfWidth,
      baseline: up,
    };
    const colors = fixed?.colors ?? buildPalette(frames, COLORS);
    const cache = new Map<number, number>();
    const placed = frames.map((frame) => place(frame, canvas, colors, cache));
    return { canvas, colors, placed };
  };
  const one = await render(1);
  // The double-density sheet is exactly twice the canvas, so one descriptor serves both.
  const two = await render(2, {
    colors: one.colors,
    canvas: {
      width: one.canvas.width * 2,
      height: one.canvas.height * 2,
      anchorX: one.canvas.anchorX * 2,
      baseline: one.canvas.baseline * 2,
    },
  });

  const rowsOf = (placed: Placed[]) =>
    measured.map((clip) => placed.filter((_, i) => cuts[i]!.animation === clip.name));
  mkdirSync(join(out, id), { recursive: true });
  writeFileSync(join(out, id, 'sheet.png'), await sheetPng(rowsOf(one.placed), one.colors));
  writeFileSync(join(out, id, 'sheet@2x.png'), await sheetPng(rowsOf(two.placed), one.colors));
  const layered = cuts.some((cut) => cut.front);
  const frontFiles = ['sheet-front.png', 'sheet-front@2x.png'] as const;
  if (layered) {
    writeFileSync(
      join(out, id, frontFiles[0]),
      await sheetPng(rowsOf(one.placed), one.colors, true),
    );
    writeFileSync(
      join(out, id, frontFiles[1]),
      await sheetPng(rowsOf(two.placed), one.colors, true),
    );
  } else for (const name of frontFiles) rmSync(join(out, id, name), { force: true });

  const usage = new Array<number>(one.colors.length).fill(0);
  for (const frame of one.placed) for (const index of frame.pixels) if (index >= 0) usage[index]!++;
  const total = usage.reduce((a, b) => a + b, 0) || 1;
  const share = (region: Region) =>
    usage.reduce((sum, n, i) => sum + (regionOf(one.colors[i]!) === region ? n : 0), 0) / total;
  if (share('other') > 0.05)
    fail(
      'still',
      `${(share('other') * 100).toFixed(0)}% of pixels are outside the blue/yellow/skin/neutral bands`,
    );

  const round = (value: number) => Math.round(value * 100) / 100;
  const animations = Object.fromEntries(
    measured.map((clip, row) => {
      const frames = cuts
        .filter((cut) => cut.animation === clip.name)
        .map((cut, column) => ({
          column,
          sourceFrame: cut.source,
          lift: round(cut.lift),
          // Whether sheet-front has pixels for this frame.
          front: !!cut.front,
          // The source-frame pixel that lands on the canvas anchor (anchorX,
          // baseline), and sprite pixels per source pixel: enough to carry
          // anything drawn on the source frame onto this sprite frame.
          native: { x: round(cut.anchorX), y: round(cut.groundY), scale: cut.scale },
          head: cut.info.marker
            ? {
                x: round(one.canvas.anchorX + (cut.info.marker.x - cut.anchorX) * cut.scale),
                y: round(one.canvas.baseline + (cut.info.marker.y - cut.groundY) * cut.scale),
                r: round(cut.info.marker.r * cut.scale),
              }
            : null,
          // Where a shot leaves the hand, or a strike lands.
          tip:
            cut.info.tip && (clip.name.includes('shoot') || kindOf(clip.name) === 'action')
              ? {
                  x: round(one.canvas.anchorX + (cut.info.tip.x - cut.anchorX) * cut.scale),
                  y: round(one.canvas.baseline + (cut.info.tip.y - cut.groundY) * cut.scale),
                }
              : null,
        }));
      return [
        clip.name,
        {
          row,
          file: clipFiles.get(clip.name),
          kind: kindOf(clip.name),
          strideMatch:
            clip.selection.match === undefined
              ? null
              : Math.round(clip.selection.match * 1000) / 1000,
          loop: clip.selection.loop,
          frameMs: Math.round(clip.selection.durationMs),
          seam:
            clip.selection.seam === undefined
              ? null
              : Math.round(clip.selection.seam * 1000) / 1000,
          headTravel:
            clip.selection.travel === undefined
              ? null
              : Math.round(clip.selection.travel * 1000) / 1000,
          sourceFrames: clip.infos.length,
          key: clip.key.kind,
          frames,
        },
      ];
    }),
  );
  const body = {
    version: VERSION,
    id,
    standingHeight: HEIGHT,
    canvas: one.canvas,
    scales: { 'sheet.png': 1, 'sheet@2x.png': 2 },
    // Same layout as the sheets, holding only what is drawn over the head.
    // The sheets keep those pixels too, so a runtime may ignore this layer.
    front: layered ? { 'sheet-front.png': 1, 'sheet-front@2x.png': 2 } : null,
    facing: 'right',
    palette: one.colors.map((rgb, i) => ({
      rgb,
      region: regionOf(rgb),
      share: round((usage[i]! / total) * 100),
    })),
    regions: Object.fromEntries(
      (['primary', 'secondary', 'skin', 'neutral', 'other'] as Region[]).map((region) => [
        region,
        round(share(region) * 100),
      ]),
    ),
    animations,
    ok: Object.keys(redo).length === 0,
    redo,
    warnings,
    skin: bodyHasSkin,
    still: existsSync(join(dir, 'still.png')),
  };
  writeFileSync(join(out, id, 'body.json'), JSON.stringify(body, null, 2));
  if (!flag('keep-frames')) rmSync(work, { recursive: true, force: true });
  return body;
}

// ---------------------------------------------------------------------------
// Review page

function reviewHtml(
  bodies: Array<{
    body: Record<string, unknown>;
    sheet: string;
    sheet2: string;
    front: string | null;
    front2: string | null;
    heads: Array<{ name: string; over: 'body' | 'none'; sheet: string; sheet2: string }>;
  }>,
): string {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Body library review</title>
<style>
  :root { color-scheme: dark; }
  body { margin: 0; font: 14px/1.4 system-ui, sans-serif; background: #15171c; color: #dfe3ea; }
  header { position: sticky; top: 0; z-index: 2; display: flex; flex-wrap: wrap; gap: 14px 22px; align-items: center;
    padding: 12px 20px; background: #1d2027; border-bottom: 1px solid #2c313b; }
  header label { display: flex; gap: 6px; align-items: center; white-space: nowrap; }
  main { padding: 20px; display: grid; gap: 28px; }
  section { border: 1px solid #2c313b; border-radius: 8px; padding: 16px; background: #1a1d23; }
  h2 { margin: 0 0 4px; font-size: 16px; }
  .meta { color: #98a1b3; margin-bottom: 10px; }
  .warn { color: #f0b35a; margin: 2px 0; }
  .row { display: flex; flex-wrap: wrap; gap: 18px; align-items: flex-end; margin-top: 12px; }
  figure { margin: 0; }
  figcaption { color: #98a1b3; font-size: 12px; margin-top: 4px; }
  canvas { image-rendering: pixelated; border-radius: 4px; display: block; }
  .swatches { display: flex; flex-wrap: wrap; gap: 2px; margin-top: 10px; }
  .swatches span { width: 16px; height: 16px; display: inline-block; border-radius: 2px; }
  .swatches b { font-weight: 500; color: #98a1b3; font-size: 12px; margin: 0 6px 0 10px; }
</style></head><body>
<header>
  <label>Zoom <select id="zoom"><option>2</option><option selected>3</option><option>4</option><option>6</option></select></label>
  <label>Speed <select id="speed"><option value="1">1×</option><option value="0.5">½×</option><option value="0.25">¼×</option></select></label>
  <label>Sheet <select id="density"><option value="1">1×</option><option value="2">2×</option></select></label>
  <label><input type="checkbox" id="recolor"> Recolor</label>
  <label>Primary <input type="range" id="primary" min="0" max="359" value="350"></label>
  <label>Secondary <input type="range" id="secondary" min="0" max="359" value="170"></label>
  <label>Skin <select id="skin"><option value="">as is</option><option value="#f1c9a5">light</option><option value="#c98e62">tan</option><option value="#8a5a3c">brown</option><option value="#4f3323">deep</option></select></label>
  <label>Head <select id="head"><option value="face">placeholder</option><option value="ring">anchors</option><option value="none">none</option><option value="image">uploaded</option></select></label>
  <label>Head image <input type="file" id="headFile" accept="image/*"></label>
  <label>Head size <input type="range" id="headSize" min="80" max="160" value="110"></label>
  <label><input type="checkbox" id="armOver" checked> Near arm over head</label>
  <label>Backdrop <select id="backdrop"><option value="#3a4252">slate</option><option value="#8fb8d8">sky</option><option value="#0c0d10">black</option><option value="#e9e4d6">paper</option></select></label>
</header>
<main id="main"></main>
<script>
const BODIES = ${JSON.stringify(bodies)};
const $ = (id) => document.getElementById(id);
const controls = ['zoom','speed','density','recolor','primary','secondary','skin','head','headSize','armOver','backdrop'];
let headImage = null;
$('headFile').addEventListener('change', (event) => {
  const file = event.target.files[0];
  if (!file) return;
  const image = new Image();
  image.onload = () => { headImage = image; $('head').value = 'image'; rebuild(); };
  image.src = URL.createObjectURL(file);
});
function hsl(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2, d = max - min;
  let h = 0;
  if (d) { h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4; h = (h * 60 + 360) % 360; }
  return [h, d ? d / (1 - Math.abs(2 * l - 1)) : 0, l];
}
function rgb(h, s, l) {
  const c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs(((h / 60) % 2) - 1)), m = l - c / 2;
  const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  return [r, g, b].map((v) => Math.round((v + m) * 255));
}
function recolored(palette) {
  if (!$('recolor').checked && !$('skin').value) return palette.map((entry) => entry.rgb);
  const skin = $('skin').value ? hsl(...$('skin').value.match(/\\w\\w/g).map((v) => parseInt(v, 16))) : null;
  const skinTop = Math.max(...palette.filter((e) => e.region === 'skin').map((e) => hsl(...e.rgb)[2]), 0.01);
  return palette.map((entry) => {
    const [h, s, l] = hsl(...entry.rgb);
    if ($('recolor').checked && entry.region === 'primary') return rgb(+$('primary').value, s, l);
    if ($('recolor').checked && entry.region === 'secondary') return rgb(+$('secondary').value, s, l);
    if (skin && entry.region === 'skin') return rgb(skin[0], skin[1], Math.min(0.95, skin[2] * (l / skinTop)));
    return entry.rgb;
  });
}
function recolorSheet(image, palette) {
  const canvas = document.createElement('canvas');
  canvas.width = image.naturalWidth; canvas.height = image.naturalHeight;
  const context = canvas.getContext('2d');
  context.drawImage(image, 0, 0);
  const next = recolored(palette);
  const lookup = new Map(palette.map((entry, i) => [(entry.rgb[0] << 16) | (entry.rgb[1] << 8) | entry.rgb[2], next[i]]));
  const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
  for (let p = 0; p < pixels.data.length; p += 4) {
    if (!pixels.data[p + 3]) continue;
    const to = lookup.get((pixels.data[p] << 16) | (pixels.data[p + 1] << 8) | pixels.data[p + 2]);
    if (to) { pixels.data[p] = to[0]; pixels.data[p + 1] = to[1]; pixels.data[p + 2] = to[2]; }
  }
  context.putImageData(pixels, 0, 0);
  return canvas;
}
function drawHead(context, head, density, tip) {
  const mode = $('head').value;
  if (mode.startsWith('made:')) return;
  if (mode === 'ring' && tip) { context.fillStyle = '#00e5ff'; context.fillRect(Math.round(tip.x * density) - 1, Math.round(tip.y * density) - 1, 3, 3); }
  if (!head || mode === 'none') return;
  const x = head.x * density, y = head.y * density, r = head.r * density * (+$('headSize').value / 100);
  if (mode === 'ring') { context.strokeStyle = '#ff00ff'; context.lineWidth = 1; context.beginPath(); context.arc(x, y, head.r * density, 0, 7); context.stroke(); return; }
  if (mode === 'image' && headImage) {
    const scale = (r * 2) / Math.max(headImage.width, headImage.height);
    context.imageSmoothingEnabled = false;
    context.drawImage(headImage, Math.round(x - (headImage.width * scale) / 2), Math.round(y - (headImage.height * scale) / 2), headImage.width * scale, headImage.height * scale);
    return;
  }
  const skin = $('skin').value || '#e3b48c';
  context.fillStyle = '#20150f'; context.beginPath(); context.arc(x, y, r + 1, 0, 7); context.fill();
  context.fillStyle = skin; context.beginPath(); context.arc(x, y, r, 0, 7); context.fill();
  context.fillStyle = '#3b2616'; context.beginPath(); context.arc(x - r * 0.12, y - r * 0.18, r * 0.98, Math.PI * 0.95, Math.PI * 1.9); context.lineTo(x - r * 0.1, y - r * 0.2); context.fill();
  context.fillStyle = '#20150f'; context.fillRect(Math.round(x + r * 0.45), Math.round(y - r * 0.1), Math.max(1, Math.round(r * 0.14)), Math.max(1, Math.round(r * 0.26)));
}
for (const name of [...new Set(BODIES.flatMap((entry) => entry.heads.map((head) => head.name)))]) {
  const option = document.createElement('option');
  option.value = 'made:' + name; option.textContent = 'made: ' + name;
  $('head').append(option);
}
let players = [];
function rebuild() {
  const main = $('main');
  main.textContent = '';
  players = [];
  const zoom = +$('zoom').value, density = +$('density').value;
  for (const { body, sheet, sheet2, front, front2, heads } of BODIES) {
    const section = document.createElement('section');
    const title = document.createElement('h2'); title.textContent = body.id; section.append(title);
    const meta = document.createElement('div'); meta.className = 'meta';
    meta.textContent = 'canvas ' + body.canvas.width + '×' + body.canvas.height + ', standing ' + body.standingHeight + ' px, ' + body.palette.length + ' colors, regions: ' + Object.entries(body.regions).map(([k, v]) => k + ' ' + v + '%').join(', ');
    section.append(meta);
    for (const warning of body.warnings) { const line = document.createElement('div'); line.className = 'warn'; line.textContent = '⚠ ' + warning; section.append(line); }
    if (Object.keys(body.redo || {}).length) { const line = document.createElement('div'); line.className = 'warn'; line.textContent = 'Regenerate: ' + Object.keys(body.redo).join(', '); section.append(line); }
    const row = document.createElement('div'); row.className = 'row'; section.append(row);
    const image = new Image();
    // A character made for this body by scripts/character-lab.mts is a sheet
    // of its own. A head is drawn over the body and already leaves out
    // whatever passes in front of it, so the near-arm layer is not drawn with
    // it; a redrawn figure replaces the body altogether.
    const made = heads.find((entry) => 'made:' + entry.name === $('head').value);
    const headImage2 = made ? new Image() : null;
    const overImage = front && !made ? new Image() : null;
    let waiting = 1 + (overImage ? 1 : 0) + (headImage2 ? 1 : 0);
    const ready = () => {
      if (--waiting) return;
      const whole = made && made.over === 'none';
      const source = whole ? headImage2 : recolorSheet(image, body.palette);
      const over = whole ? null : made ? headImage2 : overImage && $('armOver').checked ? recolorSheet(overImage, body.palette) : null;
      const cw = body.canvas.width * density, ch = body.canvas.height * density;
      for (const [name, animation] of Object.entries(body.animations)) {
        const figure = document.createElement('figure');
        const canvas = document.createElement('canvas');
        canvas.width = cw; canvas.height = ch;
        canvas.style.width = (cw * zoom) / density + 'px'; canvas.style.height = (ch * zoom) / density + 'px';
        const caption = document.createElement('figcaption');
        caption.textContent = name + ': ' + animation.frames.length + ' frames, ' + animation.frameMs + ' ms each' + (animation.seam ? ', seam ' + animation.seam : '') + (animation.strideMatch ? ', stride match ' + animation.strideMatch : '');
        figure.append(canvas, caption); row.append(figure);
        players.push({ canvas, source, over, animation, cw, ch, density });
        const strip = document.createElement('figure');
        const all = document.createElement('canvas');
        all.width = cw * animation.frames.length; all.height = ch;
        all.style.width = (all.width * Math.max(1, zoom - 1)) / density + 'px'; all.style.height = (ch * Math.max(1, zoom - 1)) / density + 'px';
        const context = all.getContext('2d');
        context.fillStyle = $('backdrop').value; context.fillRect(0, 0, all.width, all.height);
        animation.frames.forEach((frame, i) => {
          context.drawImage(source, frame.column * cw, animation.row * ch, cw, ch, i * cw, 0, cw, ch);
          context.save(); context.translate(i * cw, 0); drawHead(context, frame.head, density, frame.tip); context.restore();
          if (over) context.drawImage(over, frame.column * cw, animation.row * ch, cw, ch, i * cw, 0, cw, ch);
        });
        const stripCaption = document.createElement('figcaption');
        stripCaption.textContent = 'source frames ' + animation.frames.map((f) => f.sourceFrame).join(', ');
        strip.append(all, stripCaption); row.append(strip);
      }
    };
    image.onload = ready;
    image.src = density === 2 ? sheet2 : sheet;
    if (overImage) { overImage.onload = ready; overImage.src = density === 2 ? front2 : front; }
    if (headImage2) { headImage2.onload = ready; headImage2.src = density === 2 ? made.sheet2 : made.sheet; }
    const swatches = document.createElement('div'); swatches.className = 'swatches';
    let last = '';
    for (const entry of body.palette) {
      if (entry.region !== last) { const label = document.createElement('b'); label.textContent = entry.region; swatches.append(label); last = entry.region; }
      const chip = document.createElement('span'); chip.style.background = 'rgb(' + entry.rgb.join(',') + ')'; chip.title = entry.share + '%'; swatches.append(chip);
    }
    section.append(swatches);
    main.append(section);
  }
}
function tick(now) {
  const speed = +$('speed').value;
  for (const player of players) {
    const { animation, canvas, source, over, cw, ch, density } = player;
    const count = animation.frames.length;
    const step = Math.floor((now * speed) / animation.frameMs);
    const frame = animation.frames[animation.loop ? step % count : Math.min(count - 1, step % (count + 6))];
    const context = canvas.getContext('2d');
    context.fillStyle = $('backdrop').value; context.fillRect(0, 0, cw, ch);
    context.drawImage(source, frame.column * cw, animation.row * ch, cw, ch, 0, 0, cw, ch);
    drawHead(context, frame.head, density, frame.tip);
    if (over) context.drawImage(over, frame.column * cw, animation.row * ch, cw, ch, 0, 0, cw, ch);
  }
  requestAnimationFrame(tick);
}
for (const id of controls) $(id).addEventListener('input', rebuild);
rebuild();
requestAnimationFrame(tick);
</script></body></html>`;
}

// ---------------------------------------------------------------------------

if (!existsSync(inbox)) {
  mkdirSync(inbox, { recursive: true });
  console.log(`Created ${inbox}. Add one folder per body; see docs/library/player-bodies.md.`);
  process.exit(0);
}
const ids = readdirSync(inbox)
  .filter((name) => statSync(join(inbox, name)).isDirectory())
  .filter((name) => !only || only.includes(name))
  .sort();
if (!ids.length) {
  console.log(`No body folders in ${inbox}. See docs/library/player-bodies.md.`);
  process.exit(0);
}
// --review-only rebuilds the page from what is already built.
for (const id of flag('review-only') ? [] : ids) {
  const started = Date.now();
  try {
    const body = await buildBody(id);
    if (!body) {
      console.log(`${id}: no clips`);
      continue;
    }
    const parts = Object.entries(body.animations).map(
      ([name, animation]) =>
        `${name} ${animation.frames.length}f${animation.seam ? ` seam ${animation.seam}` : ''}`,
    );
    console.log(
      `${id}: ${parts.join(', ')}; canvas ${body.canvas.width}×${body.canvas.height}; ${((Date.now() - started) / 1000).toFixed(1)} s`,
    );
    for (const warning of body.warnings) console.log(`  ! ${warning}`);
    const again = Object.keys(body.redo);
    console.log(again.length ? `  regenerate: ${again.join(', ')}` : '  ok');
  } catch (error) {
    console.log(`${id}: failed: ${error instanceof Error ? error.message : String(error)}`);
  }
}
// The page covers every built body, not only the ones rebuilt in this run.
const built = existsSync(out)
  ? readdirSync(out)
      .filter((name) => existsSync(join(out, name, 'body.json')))
      .sort()
  : [];
const dataUrl = (path: string) => `data:image/png;base64,${readFileSync(path).toString('base64')}`;
writeFileSync(
  join(out, 'review.html'),
  reviewHtml(
    built.map((name) => ({
      body: JSON.parse(readFileSync(join(out, name, 'body.json'), 'utf8')),
      sheet: dataUrl(join(out, name, 'sheet.png')),
      sheet2: dataUrl(join(out, name, 'sheet@2x.png')),
      front: existsSync(join(out, name, 'sheet-front.png'))
        ? dataUrl(join(out, name, 'sheet-front.png'))
        : null,
      front2: existsSync(join(out, name, 'sheet-front@2x.png'))
        ? dataUrl(join(out, name, 'sheet-front@2x.png'))
        : null,
      heads: existsSync(join(out, name, 'characters'))
        ? readdirSync(join(out, name, 'characters')).flatMap((pipeline) =>
            readdirSync(join(out, name, 'characters', pipeline))
              .map((player) => join(out, name, 'characters', pipeline, player))
              .filter((folder) => existsSync(join(folder, 'character.json')))
              .sort()
              .map((folder) => {
                const made = JSON.parse(readFileSync(join(folder, 'character.json'), 'utf8')) as {
                  name: string;
                  pipeline: string;
                  over: 'body' | 'none';
                };
                return {
                  name: `${made.name} (${made.pipeline})`,
                  over: made.over,
                  sheet: dataUrl(join(folder, 'sheet.png')),
                  sheet2: dataUrl(join(folder, 'sheet@2x.png')),
                };
              }),
          )
        : [],
    })),
  ),
);
if (samTools) {
  const { usage } = (await samTools).cache;
  console.log(
    `SAM: ${usage.liveCalls} calls (about $${usage.estimatedCostUsd.toFixed(2)}), ${usage.cacheHits + usage.dedupedHits} stored responses reused${usage.failedCalls ? `, ${usage.failedCalls} failed` : ''}`,
  );
}
console.log(`Review: ${join(out, 'review.html')}`);

// The work shared by every character pipeline: a library body's frames
// (magenta ball heads and all) are laid out eight to a board, one animation
// per board where it fits, with the head reference in the corner, and the
// image-edit model redraws the board. The run cycle goes first; a crop of its
// result is added to the other boards as a second reference so every board
// draws the same character. Each result is checked (head present, facing
// forward, sized like the others, pose intact) and tried again when it fails.
// What is kept is carried onto the sprite canvas through the frame mapping in
// body.json.
//
// No network or file access: the caller passes the body, the reference image
// and the two paid calls (an image edit and a face segmentation), and gets
// buffers and data back. Moved here from scripts/character-lab.mts, which now
// calls it; with a photo and the body's source frames it sends the same boards
// and prompts as before.
import { createHash } from 'node:crypto';
import sharp, { type OverlayOptions, type Region } from 'sharp';
import { heroLayerPaths, heroManifestFromBody } from '@sparkade/archetypes';
import type {
  AttemptReport,
  BodyFrame,
  BodyJson,
  BodyLayers,
  BoardReport,
  BorrowedHead,
  CharacterJson,
  CharacterPipeline,
  CharacterPipelineDeps,
  CharacterPipelineInput,
  CharacterResult,
  FaceMask,
  FrameReport,
  HeroManifest,
  ScaledSheet,
  ToneRecord,
} from './types';
import {
  DEFAULT_HEAD_FINISH,
  NO_HEAD_FINISH,
  bodyOutlineColour,
  finishHeadLayer,
  headPalette,
  type HeadFinish,
} from './head-finish';
import {
  drawnHeadTones,
  labDistance,
  labMedian,
  photoTones,
  photoWords,
  shiftHeadTones,
  type HeadParts,
  type HeadTones,
  type Lab,
  type PhotoTones,
} from './head-tones';

export type PipelineDefinition = Omit<CharacterPipeline, 'run'>;

// Experiment only (scripts/platformer2-hero-lab.mts): SPARKADE_LAB_BOARD=
// "<width>x<height>,<columns>x<rows>" tries another board size and grid, e.g.
// "3072x2048,8x4" for 32 frames on one board. Unset everywhere else.
const LAB_BOARD = /^(\d+)x(\d+),(\d+)x(\d+)$/.exec(process.env.SPARKADE_LAB_BOARD ?? '');
export const BOARD_WIDTH = LAB_BOARD ? Number(LAB_BOARD[1]) : 1536;
export const BOARD_HEIGHT = LAB_BOARD ? Number(LAB_BOARD[2]) : 1024;
const W = BOARD_WIDTH;
const H = BOARD_HEIGHT;
const PANEL = 256;
const COLUMNS = LAB_BOARD ? Number(LAB_BOARD[3]) : 4;
const ROWS = LAB_BOARD ? Number(LAB_BOARD[4]) : 2;
const PER_BOARD = COLUMNS * ROWS;
const CELL_W = (W - PANEL) / COLUMNS;
const CELL_H = H / ROWS;
/** A face's area as a share of the head ball's area: the size every head is
 * brought to, whatever size the model drew it on that board. */
const FACE_SHARE = 0.6;
/** How far a frame's head anchor may be from the body's typical head size
 * before its head is carried at the typical size instead (HeadFinish.sameSize). */
const SAME_SIZE_SLACK = 0.15;
/** Tone check (input.photoLikeness): the first board is at fault when its
 * heads' lit hair tone is this far (OKLab) from the photo's lit hair tone.
 * Set on six stored live runs of 2026-12-04 (two photos, three bodies): the
 * three heads a blind judge called too dark, too pale and yellow, or too
 * yellow measured 0.042-0.054 from their photo, two other runs 0.044 and
 * 0.055; the one closest run 0.011, and the lab's short-hair sheet the judge
 * preferred 0.032. */
export const HAIR_TONE_LIMIT = 0.042;
/** ...or whose skin is this far from the photo's: drawn skin is lighter than
 * a photo's (0.01-0.07 on those runs, none of it criticised), so only a gross
 * miss counts. */
export const SKIN_TONE_LIMIT = 0.09;
/** ...or whose hair or skin is this far from the first board's: the boards
 * are edited separately and should draw one head (they differed by at most
 * 0.01 on those runs). */
export const BOARD_TONE_LIMIT = 0.04;
/** Boards' hair and skin are moved onto one tone when this far apart
 * (OKLab), and no further than TONE_MATCH_MAX. */
export const TONE_MATCH_MIN = 0.01;
export const TONE_MATCH_MAX = 0.1;
/** The hair tone the boards are moved onto is the first board's, brought to
 * within this distance of the photo's lit hair tone (the lab sheet the judge
 * preferred measured 0.032 from it, the heads it called off 0.042-0.054)... */
export const HAIR_PULL_SLACK = 0.02;
/** ...by at most this much: a photo farther off than that is taken for a
 * failed measure and the first board's tone is kept. */
export const HAIR_PULL_MAX = 0.08;
/** Green behind frames cut from a body sheet. */
const SHEET_GREEN = { r: 0, g: 255, b: 0 };
const MAGENTA = '#ff00ff';

interface Raw {
  data: Buffer;
  width: number;
  height: number;
}
const load = async (input: Buffer, size?: [number, number]): Promise<Raw> => {
  let image = sharp(input).removeAlpha();
  if (size) image = image.resize(size[0], size[1], { fit: 'fill', kernel: 'lanczos3' });
  const { data, info } = await image.raw().toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height };
};
export const isGreen = (d: Buffer, p: number) => d[p + 1]! - Math.max(d[p]!, d[p + 2]!) > 40;
export const isBall = (d: Buffer, p: number) => Math.min(d[p]!, d[p + 2]!) - d[p + 1]! > 50;
/** The ball's own colour and little else: how a ball the model left on a
 * redrawn figure is told from pink clothes. `isBall` takes a rose-pink shirt
 * for the ball (a gardener's shoulder beside the head, in a crouched jump),
 * which called 24 good frames unusable and cost a live game its hero. */
export const isBallColour = (d: Buffer, p: number) =>
  d[p]! > 170 && d[p + 2]! > 170 && d[p + 1]! < 90;
/** A returned board's background, for a figure redrawn whole: 1 where the
 * pixel is the green screen. `isGreen` also takes mint and sage cloth (green
 * 45 above red and blue, against the screen's 220 or more): a gardener's
 * apron came back full of holes, and a punch frame lost its legs where the
 * apron was cut from under the body. So the screen is only strong green,
 * plus the weaker green within two pixels of it, which is the blend the
 * model draws along a figure's edge. */
const SCREEN_GREEN = 150;
const screens = new WeakMap<Raw, Uint8Array>();
function screenOf(board: Raw): Uint8Array {
  const held = screens.get(board);
  if (held) return held;
  const { data, width, height } = board;
  const screen = new Uint8Array(width * height);
  for (let i = 0; i < screen.length; i++) {
    const p = i * 3;
    if (data[p + 1]! - Math.max(data[p]!, data[p + 2]!) > SCREEN_GREEN) screen[i] = 1;
  }
  for (let round = 0; round < 2; round++) {
    const edge: number[] = [];
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++) {
        const i = y * width + x;
        if (screen[i] || !isGreen(data, i * 3)) continue;
        if (
          (x > 0 && screen[i - 1]) ||
          (x < width - 1 && screen[i + 1]) ||
          (y > 0 && screen[i - width]) ||
          (y < height - 1 && screen[i + width])
        )
          edge.push(i);
      }
    for (const i of edge) screen[i] = 1;
  }
  screens.set(board, screen);
  return screen;
}
const median = (values: number[]) => [...values].sort((a, b) => a - b)[values.length >> 1] ?? 0;
const difference = (a: Buffer, p: number, b: Buffer, q: number) =>
  Math.abs(a[p]! - b[q]!) + Math.abs(a[p + 1]! - b[q + 1]!) + Math.abs(a[p + 2]! - b[q + 2]!);
const round = (value: number) => Math.round(value * 1000) / 1000;

/** Sheet file name for a scale, as the library names them. */
export const sheetFile = (scale: number) => (scale === 1 ? 'sheet.png' : `sheet@${scale}x.png`);

// ---------------------------------------------------------------------------
// Inputs

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const bad = (message: string): never => {
  throw new TypeError(`Character pipeline: ${message}`);
};

function checkBody(value: unknown): BodyJson {
  if (!isRecord(value)) return bad('body.json is not an object');
  const canvas = isRecord(value.canvas) ? value.canvas : bad('body.json has no canvas');
  for (const key of ['width', 'height', 'anchorX', 'baseline'])
    if (typeof canvas[key] !== 'number') bad(`body.json canvas.${key} is not a number`);
  const animations = isRecord(value.animations)
    ? value.animations
    : bad('body.json has no animations');
  for (const [name, entry] of Object.entries(animations)) {
    if (!isRecord(entry) || !Array.isArray(entry.frames) || typeof entry.row !== 'number')
      bad(`body.json animation ${name} has no row or frames`);
  }
  return value as unknown as BodyJson;
}

// ---------------------------------------------------------------------------
// Source frames

interface Frame {
  animation: string;
  source: number;
  /** Head ball in source-frame pixels. */
  ball: { x: number; y: number; r: number };
  image: Buffer;
  /** Figure bounds in source-frame pixels. */
  box: { left: number; top: number; right: number; bottom: number };
  /** The source-frame-to-canvas mapping for a sheet column showing this frame. */
  nativeFor(column: BodyFrame): BodyFrame['native'];
}

async function figureBox(image: Buffer): Promise<Frame['box']> {
  const { data, width, height } = await load(image);
  const box = { left: width, top: height, right: -1, bottom: -1 };
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      if (isGreen(data, (y * width + x) * 3)) continue;
      if (x < box.left) box.left = x;
      if (x > box.right) box.right = x;
      if (y < box.top) box.top = y;
      if (y > box.bottom) box.bottom = y;
    }
  return box;
}

/** One frame per (animation, source frame) with a head, in body.json order. */
function wantedFrames(body: BodyJson): { animation: string; column: BodyFrame }[] {
  const out: { animation: string; column: BodyFrame }[] = [];
  for (const [animation, entry] of Object.entries(body.animations)) {
    const wanted = [...new Set(entry.frames.map((frame) => frame.sourceFrame))].sort(
      (a, b) => a - b,
    );
    for (const source of wanted) {
      const column = entry.frames.find((candidate) => candidate.sourceFrame === source)!;
      if (column.head) out.push({ animation, column });
    }
  }
  return out;
}

type Keep = NonNullable<CharacterPipelineDeps['keep']>;
const sha256 = (bytes: Buffer): string => createHash('sha256').update(bytes).digest('hex');

async function framesFromSource(
  body: BodyJson,
  sourceFrame: (animation: string, source: number) => Buffer,
  keep: Keep,
): Promise<Frame[]> {
  const frames: Omit<Frame, 'box'>[] = [];
  for (const { animation, column } of wantedFrames(body)) {
    const image = sourceFrame(animation, column.sourceFrame);
    if (!Buffer.isBuffer(image) || !image.length)
      bad(`no source frame for ${animation} ${column.sourceFrame}`);
    const { native } = column;
    const head = column.head!;
    frames.push({
      animation,
      source: column.sourceFrame,
      ball: {
        x: native.x + (head.x - body.canvas.anchorX) / native.scale,
        y: native.y + (head.y - body.canvas.baseline) / native.scale,
        r: head.r / native.scale,
      },
      image,
      nativeFor: (other) => other.native,
    });
  }
  const boxes = await keep(
    JSON.stringify(['frame-bounds', ...frames.map(({ image }) => sha256(image))]),
    async () => {
      const found: Frame['box'][] = [];
      for (const { image } of frames) found.push(await figureBox(image));
      return found;
    },
  );
  return frames.map((frame, i) => ({ ...frame, box: boxes[i]! }));
}

/** Frames cut from the body sheet at its largest scale, on green with a margin,
 * with a magenta ball painted at the head between the body and its near arm
 * (the library sheets have the ball removed). */
async function framesFromSheet(
  body: BodyJson,
  layers: Partial<Record<number, BodyLayers>>,
): Promise<Frame[]> {
  const scale = Math.max(
    ...Object.keys(layers)
      .map(Number)
      .filter((s) => layers[s]?.sheet),
  );
  if (!Number.isFinite(scale) || scale <= 0) bad('body has neither source frames nor sheet layers');
  const layer = layers[scale]!;
  const { canvas } = body;
  const cw = canvas.width * scale;
  const ch = canvas.height * scale;
  const pad = Math.round(Math.max(cw, ch) * 0.25);
  const meta = await sharp(layer.sheet).metadata();
  const frames: Frame[] = [];
  for (const { animation, column } of wantedFrames(body)) {
    const row = body.animations[animation]!.row;
    const rect = { left: column.column * cw, top: row * ch, width: cw, height: ch };
    if (rect.left + cw > meta.width! || rect.top + ch > meta.height!)
      bad(`sheet at scale ${scale} is too small for ${animation} column ${column.column}`);
    const head = column.head!;
    const ball = { x: pad + head.x * scale, y: pad + head.y * scale, r: head.r * scale };
    const size = { width: cw + pad * 2, height: ch + pad * 2 };
    const svg = Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="${size.width}" height="${size.height}"><circle cx="${ball.x}" cy="${ball.y}" r="${ball.r}" fill="${MAGENTA}"/></svg>`,
    );
    const cut = (sheet: Buffer) => sharp(sheet).extract(rect).png().toBuffer();
    const image = await sharp({ create: { ...size, channels: 3, background: SHEET_GREEN } })
      .composite([
        { input: await cut(layer.sheet), left: pad, top: pad },
        { input: svg, left: 0, top: 0 },
        ...(layer.front ? [{ input: await cut(layer.front), left: pad, top: pad }] : []),
      ])
      .removeAlpha()
      .png()
      .toBuffer();
    const own = column.native;
    frames.push({
      animation,
      source: column.sourceFrame,
      ball,
      image,
      box: await figureBox(image),
      // Frame pixel u is canvas (u - pad) / scale for this column; another
      // column showing the same source frame maps through its own native.
      nativeFor: (other) => ({
        scale: other.native.scale / (scale * own.scale),
        x: pad + scale * (canvas.anchorX + (other.native.x - own.x) * own.scale),
        y: pad + scale * (canvas.baseline + (other.native.y - own.y) * own.scale),
      }),
    });
  }
  return frames;
}

// ---------------------------------------------------------------------------
// Boards

interface Cell {
  frame: Frame;
  /** Where the frame's crop sits on the board, and its source-frame origin. */
  x: number;
  y: number;
  w: number;
  h: number;
  left: number;
  top: number;
  scale: number;
  ball: { x: number; y: number; r: number };
}
interface Board {
  index: number;
  label: string;
  cells: Cell[];
  /** What is laid on the board: a part of a frame, and where it goes. */
  pieces: { image: Buffer; from: Region; x: number; y: number; w: number; h: number }[];
}

interface Harvest {
  cell: Cell;
  /** RGBA at board size, opaque only where the head is. */
  rgba: Buffer;
  bounds: { left: number; top: number; right: number; bottom: number } | null;
  shift: [number, number];
  /** Mean color error of the body after lining the result up (0 to 765). */
  fit: number;
  /** Above this `fit` the body does not line up (FIT_LIMIT, or relativeFitLimit). */
  fitLimit: number;
  /** head-edit with `fit` over FIT_LIMIT: neck misalignment in ball radii (neckOffset). */
  neckOff: number | null;
  /** Silhouette overlap with the template below the head, after lining up (0 to 1). */
  overlap: number;
  /** A redrawn figure's pixels on the last two rows of its window, under its
   * own cell: it runs on below the frame (drawn too large or too low). */
  cutOff: number;
  /** Share of body pixels away from the head that the model repainted. */
  bodyChanged: number;
  /** Head pixels as a share of the ball's area. */
  size: number;
  ballLeft: number;
  /** How far the face sits ahead of the middle of the head, in ball radii;
   * negative when the head was drawn facing backwards. Null with no face found. */
  facing: number | null;
  /** Face area as a share of the ball's area: the head's drawn scale. */
  face: number | null;
  /** Resize applied to the head, about the base of the neck, to even out its board. */
  rescale: number;
  /** Where the figure's color sits below the head: shares by gray level and hue. */
  colors: Float32Array;
  /** Share of the figure in colors the first board does not have. */
  outfit: number;
  /** Share of the template's body that came back as it was sent. */
  undressed: number;
  /** The face found for this head (output-image pixels), if any. */
  faceMask: FaceMask | null;
  /** The head's hair and skin as drawn (head-tones.ts), once measured. */
  tones: HeadTones | null;
}

/** A redressed character has no untouched body to fall back on, so its outfit
 * has to be checked instead. How much of each color shows changes with the
 * pose (a crouch hides the trousers), so shares are not compared. What a pose
 * cannot do is add a color: the measure is how much of a frame is in colors
 * the first board does not have at all, which is what trim leaking in from
 * the template or an added accessory looks like. */
const COLOR_BINS = 16;
function colorBin(r: number, g: number, b: number): number {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const delta = max - min;
  if (max < 40 || delta / Math.max(1, max) < 0.2) return Math.min(3, Math.floor(max / 64));
  const hue =
    max === r ? ((g - b) / delta + 6) % 6 : max === g ? (b - r) / delta + 2 : (r - g) / delta + 4;
  return 4 + (Math.floor(hue * 2) % 12);
}
/** The other way to fail: the model adds the head and leaves the template's
 * body as it was, all of it or only the darker far arm and leg. Its colors
 * are often ones the outfit has too (gray, white), so this is measured against
 * what was sent, pixel by pixel. On the mannequin a dressed frame measures up
 * to 0.2 in a white and gray outfit and under 0.1 in a colored one; far limbs
 * left bare measure 0.27 and up. */
const UNDRESSED_LIMIT = 0.25;

/** "Body does not line up" is a fault of a head-edit frame only when its head
 * would land this far (in ball radii) off the neck it was drawn on: about one
 * sprite pixel at 1x on the library bodies (ball radius 8.4-8.8 px there).
 * Measured on 16 stored live runs (2026-12-04, about 560 frames): frames the
 * whole-body measure flagged on pirate-01 lined up at the neck within 0.45 px
 * (unflagged frames up to 1.2 px); two ninja-02 frames 1.0-1.3 px off had a
 * body moved past the edge of the shift search, which now follows it. */
export const NECK_LIMIT = 0.12;

/** How far the neck and shoulders under a frame's head line up from the
 * body's shift `best`, in ball radii (searched within 0.4 radii of it; at the
 * edge of that, it is at least that far). Null when there is too little body
 * under the head to tell. */
function neckOffset(
  input: Raw,
  output: Raw,
  cell: Cell,
  best: { dx: number; dy: number },
): number | null {
  const { x: hx, y: hy, r } = cell.ball;
  const pixels: number[] = [];
  for (let y = Math.round(hy + 1.2 * r); y < Math.min(H, hy + 3.2 * r); y += 2)
    for (let x = Math.max(0, Math.round(hx - 2.2 * r)); x < Math.min(W, hx + 2.2 * r); x += 2) {
      const p = (y * W + x) * 3;
      if (isGreen(input.data, p) || isBall(input.data, p)) continue;
      if ((x - hx) ** 2 + (y - hy) ** 2 < (1.15 * r) ** 2) continue;
      pixels.push(x, y);
    }
  if (pixels.length < 2 * 40) return null;
  const score = (dx: number, dy: number) => {
    let sum = 0;
    for (let i = 0; i < pixels.length; i += 2) {
      const x = pixels[i]!;
      const y = pixels[i + 1]!;
      const q =
        (Math.min(H - 1, Math.max(0, y + dy)) * W + Math.min(W - 1, Math.max(0, x + dx))) * 3;
      // Capped, so hair lying over a shoulder does not decide it.
      sum += Math.min(200, difference(input.data, (y * W + x) * 3, output.data, q));
    }
    return sum;
  };
  const reach = Math.max(2, Math.ceil(r * 0.4));
  let found = { dx: best.dx, dy: best.dy, value: score(best.dx, best.dy) };
  for (let dy = best.dy - reach; dy <= best.dy + reach; dy++)
    for (let dx = best.dx - reach; dx <= best.dx + reach; dx++) {
      const value = score(dx, dy);
      if (value < found.value) found = { dx, dy, value };
    }
  return Math.hypot(found.dx - best.dx, found.dy - best.dy) / r;
}

/** What a cell's checks look at. `background`: the returned board's
 * background at a byte offset. `neck`: the row the body begins at. `outline`:
 * how well the figure below the head matches the one sent, moved by so much. */
function lookAt(input: Raw, output: Raw, cell: Cell, whole: boolean) {
  const screen = whole ? screenOf(output) : null;
  const background = (q: number) => (screen ? !!screen[q / 3] : isGreen(output.data, q));
  const { x: hx, y: hy, r } = cell.ball;
  const nearHead = (x: number, y: number) => (x - hx) ** 2 + (y - hy) ** 2 < (r * 1.7) ** 2;
  const neck = Math.round(hy + r * 1.6);
  /** Whether the figure sent is at each of the places `outline` looks at: asked
   * for hundreds of moves of the other one. */
  let sent: boolean[] | null = null;
  const outline = (dx: number, dy: number) => {
    let both = 0;
    let either = 0;
    const [top, bottom] = [Math.max(cell.y, neck), Math.min(H, cell.y + cell.h + 12)];
    const [left, right] = [Math.max(0, cell.x - 24), Math.min(W, cell.x + cell.w + 24)];
    if (!sent) {
      sent = [];
      for (let y = top; y < bottom; y += 2)
        for (let x = left; x < right; x += 2) sent.push(!isGreen(input.data, (y * W + x) * 3));
    }
    let at = 0;
    for (let y = top; y < bottom; y += 2)
      for (let x = left; x < right; x += 2) {
        const mine = sent[at++]!;
        const ox = Math.min(W - 1, Math.max(0, x + dx));
        const oy = Math.min(H - 1, Math.max(0, y + dy));
        const theirs = !background((oy * W + ox) * 3);
        if (mine && theirs) both++;
        if (mine || theirs) either++;
      }
    return either ? both / either : 0;
  };
  return { background, nearHead, neck, outline };
}

interface Shift {
  dx: number;
  dy: number;
  /** How badly it still fits there. */
  value: number;
}

/** How far the model moved a cell's figure from where it was sent. */
function lineUp(input: Raw, output: Raw, cell: Cell, whole: boolean): Shift {
  const { nearHead, outline } = lookAt(input, output, cell, whole);
  // The model redraws the whole board, a few pixels off. Line its body up with
  // the one sent, judged away from the head: by color when the body is meant
  // to stay as it is, by outline when it is being redressed.
  const score = (dx: number, dy: number) => {
    if (whole) return (1 - outline(dx, dy)) * 100;
    let sum = 0;
    let n = 0;
    for (let y = cell.y; y < cell.y + cell.h; y += 2)
      for (let x = cell.x; x < cell.x + cell.w; x += 2) {
        const p = (y * W + x) * 3;
        if (isGreen(input.data, p) || isBall(input.data, p) || nearHead(x, y)) continue;
        const ox = x + dx;
        const oy = y + dy;
        if (ox < 0 || oy < 0 || ox >= W || oy >= H) continue;
        sum += difference(input.data, p, output.data, (oy * W + ox) * 3);
        n++;
      }
    return n ? sum / n : Infinity;
  };
  let best: Shift = { dx: 0, dy: 0, value: Infinity };
  const search = (cx: number, cy: number, reach: number, step: number) => {
    for (let dy = cy - reach; dy <= cy + reach; dy += step)
      for (let dx = cx - reach; dx <= cx + reach; dx += step) {
        const value = score(dx, dy);
        if (value < best.value) best = { dx, dy, value };
      }
  };
  search(0, 0, 18, 3);
  // A figure the model moved further than that (ninja-02's boards come back
  // up to 24 pixels off) is followed out past the edge of the first search,
  // rather than lined up at the edge and its head carried a pixel off the neck.
  for (
    let more = 0;
    more < 3 && Math.max(Math.abs(best.dx), Math.abs(best.dy)) >= 18 + more * 12;
    more++
  )
    search(best.dx, best.dy, 12, 3);
  search(best.dx, best.dy, 2, 1);
  return best;
}

function harvest(input: Raw, output: Raw, cell: Cell, whole: boolean, best: Shift): Harvest {
  const { background, nearHead, neck, outline } = lookAt(input, output, cell, whole);
  const { x: hx, y: hy, r } = cell.ball;
  // Long hair streams well clear of the figure, so the window is generous.
  const x0 = Math.max(PANEL, Math.floor(Math.min(cell.x, hx - r * 6)));
  const y0 = Math.max(0, Math.floor(Math.min(cell.y, hy - r * 3)));
  const x1 = Math.min(W, Math.ceil(Math.max(cell.x + cell.w, hx + r * 6)));
  const y1 = Math.min(H, cell.y + cell.h + 6);
  const at = (x: number, y: number) =>
    (Math.min(H - 1, Math.max(0, y + best.dy)) * W + Math.min(W - 1, Math.max(0, x + best.dx))) * 3;
  // A body that does not line up as a whole (the model redrew a boot or an
  // arm) may still have its neck where the head is carried to: the neck and
  // shoulders just under the head are lined up on their own, near the body's
  // shift. How far apart the two are is how far the head lands off its neck.
  const neckOff = !whole && best.value > FIT_LIMIT ? neckOffset(input, output, cell, best) : null;

  let template = 0;
  let untouched = 0;
  if (whole)
    for (let y = Math.max(cell.y, neck); y < cell.y + cell.h; y += 2)
      for (let x = cell.x; x < cell.x + cell.w; x += 2) {
        const p = (y * W + x) * 3;
        if (isGreen(input.data, p) || isBall(input.data, p)) continue;
        template++;
        if (difference(input.data, p, output.data, at(x, y)) < 60) untouched++;
      }

  const cw = x1 - x0;
  const ch = y1 - y0;
  // New pixels: drawn where the board had background or ball, or clearly
  // unlike the body underneath (hair over a shoulder).
  const open = new Uint8Array(cw * ch);
  const repainted = new Uint8Array(cw * ch);
  let bodyPixels = 0;
  let bodyChanged = 0;
  let ballLeft = 0;
  for (let y = y0; y < y1; y++)
    for (let x = x0; x < x1; x++) {
      const p = (y * W + x) * 3;
      const q = at(x, y);
      const k = (y - y0) * cw + (x - x0);
      if ((whole ? isBallColour : isBall)(output.data, q) && nearHead(x, y)) ballLeft++;
      if (background(q)) continue;
      // Redressed: the whole figure is new.
      if (whole || isGreen(input.data, p) || isBall(input.data, p)) open[k] = 1;
      else if (x >= cell.x && x < cell.x + cell.w && y >= cell.y && y < cell.y + cell.h) {
        // Only this frame's own body: the window reaches into its neighbours,
        // which the model moved by a different amount.
        bodyPixels++;
        if (difference(input.data, p, output.data, q) > 110) {
          repainted[k] = 1;
        }
      }
    }
  // A body redrawn a pixel off shows up as thin lines along its outlines.
  // Only repainted areas at least a few pixels thick count as new.
  const solid = new Uint8Array(cw * ch);
  for (let y = 2; y < ch - 2; y++)
    for (let x = 2; x < cw - 2; x++) {
      let all = true;
      for (let dy = -2; all && dy <= 2; dy++)
        for (let dx = -2; dx <= 2; dx++)
          if (!repainted[(y + dy) * cw + x + dx] && !open[(y + dy) * cw + x + dx]) {
            all = false;
            break;
          }
      if (all) solid[y * cw + x] = 1;
    }
  const fresh = new Uint8Array(cw * ch);
  for (let y = 0; y < ch; y++)
    for (let x = 0; x < cw; x++) {
      const k = y * cw + x;
      if (open[k]) fresh[k] = 1;
      else if (repainted[k]) {
        for (let dy = -2; !fresh[k] && dy <= 2; dy++)
          for (let dx = -2; dx <= 2; dx++) {
            const nx = x + dx;
            const ny = y + dy;
            if (nx >= 0 && ny >= 0 && nx < cw && ny < ch && solid[ny * cw + nx]) {
              fresh[k] = 1;
              break;
            }
          }
      }
    }
  // The head is the patch that grows from where the ball was.
  const keep = new Uint8Array(cw * ch);
  const queue: number[] = [];
  for (let y = y0; y < y1; y++)
    for (let x = x0; x < x1; x++) {
      const k = (y - y0) * cw + (x - x0);
      if (fresh[k] && (x - hx) ** 2 + (y - hy) ** 2 < (r * 0.8) ** 2) {
        keep[k] = 1;
        queue.push(k);
      }
    }
  for (let i = 0; i < queue.length; i++) {
    const k = queue[i]!;
    const x = k % cw;
    const y = (k - x) / cw;
    for (const [dx, dy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ] as const) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= cw || ny >= ch) continue;
      const n = ny * cw + nx;
      if (!fresh[n] || keep[n]) continue;
      keep[n] = 1;
      queue.push(n);
    }
  }
  // What the model repainted and the head does not account for: hair lying
  // over the body is kept above, anything else is a change to the body.
  for (let k = 0; k < repainted.length; k++) if (repainted[k] && !keep[k]) bodyChanged++;
  const rgba = Buffer.alloc(W * H * 4);
  const bounds = { left: W, top: H, right: -1, bottom: -1 };
  let count = 0;
  let atHead = 0;
  let cutOff = 0;
  const colors = new Float32Array(COLOR_BINS);
  let clothed = 0;
  for (let y = y0; y < y1; y++)
    for (let x = x0; x < x1; x++) {
      if (!keep[(y - y0) * cw + (x - x0)]) continue;
      const q = at(x, y);
      const p = (y * W + x) * 4;
      rgba[p] = output.data[q]!;
      rgba[p + 1] = output.data[q + 1]!;
      rgba[p + 2] = output.data[q + 2]!;
      rgba[p + 3] = 255;
      count++;
      if (whole && y >= y1 - 2 && x >= cell.x && x < cell.x + cell.w) cutOff++;
      if ((x - hx) ** 2 + (y - hy) ** 2 < (r * 1.3) ** 2) atHead++;
      if (y > neck) {
        colors[colorBin(output.data[q]!, output.data[q + 1]!, output.data[q + 2]!)]!++;
        clothed++;
      }
      if (x < bounds.left) bounds.left = x;
      if (x > bounds.right) bounds.right = x;
      if (y < bounds.top) bounds.top = y;
      if (y > bounds.bottom) bounds.bottom = y;
    }
  // The model blends the head's outline into the green background; those
  // blended pixels are kept with the head and would show as a green fringe.
  // At the head's edge, green above the other two channels is the
  // background's: it is taken out (eyes and anything else green inside the
  // head are left alone).
  if (!whole)
    for (let y = y0; y < y1; y++)
      for (let x = x0; x < x1; x++) {
        const k = (y - y0) * cw + (x - x0);
        if (!keep[k]) continue;
        let edge = false;
        for (let dy = -2; !edge && dy <= 2; dy++)
          for (let dx = -2; dx <= 2; dx++) {
            const nx = x - x0 + dx;
            const ny = y - y0 + dy;
            if (nx < 0 || ny < 0 || nx >= cw || ny >= ch || !keep[ny * cw + nx]) {
              edge = true;
              break;
            }
          }
        if (!edge) continue;
        const p = (y * W + x) * 4;
        const most = Math.max(rgba[p]!, rgba[p + 2]!);
        if (rgba[p + 1]! > most) rgba[p + 1] = most;
      }
  return {
    cell,
    rgba,
    bounds: count ? bounds : null,
    shift: [best.dx, best.dy],
    fit: whole ? 0 : best.value,
    fitLimit: FIT_LIMIT,
    neckOff,
    overlap: outline(best.dx, best.dy),
    cutOff,
    bodyChanged: !whole && bodyPixels ? bodyChanged / bodyPixels : 0,
    size: (whole ? atHead : count) / (Math.PI * r * r),
    ballLeft,
    facing: null,
    face: null,
    rescale: 1,
    colors: colors.map((value) => value / Math.max(1, clothed)),
    outfit: 0,
    undressed: template ? untouched / template : 0,
    faceMask: null,
    tones: null,
  };
}

// ---------------------------------------------------------------------------
// Carrying a head to the sprite canvas

const sinc = (x: number) => (x === 0 ? 1 : Math.sin(Math.PI * x) / (Math.PI * x));
const KERNELS = {
  box: { reach: 0.5, weight: (x: number) => (Math.abs(x) <= 0.5 ? 1 : 0) },
  lanczos2: { reach: 2, weight: (x: number) => (Math.abs(x) < 2 ? sinc(x) * sinc(x / 2) : 0) },
  lanczos3: { reach: 3, weight: (x: number) => (Math.abs(x) < 3 ? sinc(x) * sinc(x / 3) : 0) },
};
export type HeadKernel = keyof typeof KERNELS;

/** The color of one sprite pixel of a head: the head's board pixels around
 * (x, y), `span` board pixels to a sprite pixel. Filtered the way the body's
 * own sheets were made from its clips (Lanczos, as sharp resizes them) so a
 * small face keeps the contrast of its eyes, brows and jaw instead of being
 * averaged flat. Only head pixels count, so an edge of the head is not tinted
 * by the background beyond it, and each channel stays within what the head
 * pixels under the sprite pixel hold, so the filter adds no halo or fringe
 * colour. */
export function headColor(
  rgba: Buffer,
  x: number,
  y: number,
  span: number,
  width = W,
  height = H,
  kernel: HeadKernel = 'lanczos3',
): [number, number, number] {
  const { reach, weight } = KERNELS[kernel];
  // Never narrower than a board pixel: an enlarged head is interpolated.
  const scale = Math.max(1, span);
  const radius = reach * scale;
  const sums = [0, 0, 0];
  let total = 0;
  let full = 0;
  // The head pixels under the sprite pixel itself: their mean, and the range
  // the filtered colour is kept within.
  const mean = [0, 0, 0];
  const low = [255, 255, 255];
  const high = [0, 0, 0];
  let under = 0;
  const reachUnder = scale / 2 + 0.5;
  const y0 = Math.max(0, Math.floor(y - radius));
  const y1 = Math.min(height, Math.ceil(y + radius));
  const x0 = Math.max(0, Math.floor(x - radius));
  const x1 = Math.min(width, Math.ceil(x + radius));
  // The same for every row, and most of the work.
  const across: number[] = [];
  for (let bx = x0; bx < x1; bx++) across.push(weight((bx + 0.5 - x) / scale));
  for (let by = y0; by < y1; by++) {
    const wy = weight((by + 0.5 - y) / scale);
    for (let bx = x0; bx < x1; bx++) {
      const p = (by * width + bx) * 4;
      const w = wy * across[bx - x0]!;
      full += w;
      if (!rgba[p + 3]) continue;
      for (let c = 0; c < 3; c++) sums[c]! += rgba[p + c]! * w;
      total += w;
      if (Math.abs(bx + 0.5 - x) <= reachUnder && Math.abs(by + 0.5 - y) <= reachUnder) {
        for (let c = 0; c < 3; c++) {
          const value = rgba[p + c]!;
          mean[c]! += value;
          if (value < low[c]!) low[c] = value;
          if (value > high[c]!) high[c] = value;
        }
        under++;
      }
    }
  }
  if (!under) return [0, 0, 0];
  // Too little of the kernel's weight on head pixels to trust: plain mean.
  const trusted = total > 0.35 * full;
  return [0, 1, 2].map((c) =>
    Math.round(
      trusted ? Math.min(high[c]!, Math.max(low[c]!, sums[c]! / total)) : mean[c]! / under,
    ),
  ) as [number, number, number];
}

/** A board's heads against the photo and the first board (see HAIR_TONE_LIMIT). */
interface ToneCheck {
  hair: Lab | null;
  skin: Lab | null;
  hairToPhoto: number | null;
  skinToPhoto: number | null;
  hairToFirst: number | null;
  skinToFirst: number | null;
  /** The largest distance over its limit (above 1: at fault). */
  score: number;
  faults: string[];
}

/** The lit hair tone and the skin of a board's heads (medians over its frames). */
function boardTones(kept: readonly Harvest[]): { hair: Lab | null; skin: Lab | null } {
  const tones = kept.flatMap((h) => (h.tones ? [h.tones] : []));
  return {
    hair: labMedian(tones.flatMap((t) => (t.hairLight ? [t.hairLight] : []))),
    skin: labMedian(tones.flatMap((t) => (t.skin ? [t.skin] : []))),
  };
}

function toneCheck(
  kept: readonly Harvest[],
  photo: PhotoTones | null,
  first: { hair: Lab | null; skin: Lab | null } | null,
): ToneCheck {
  const { hair, skin } = boardTones(kept);
  const gap = (a: Lab | null, b: Lab | null) => (a && b ? labDistance(a, b) : null);
  const check = {
    hairToPhoto: gap(hair, photo?.hairLight ?? null),
    skinToPhoto: gap(skin, photo?.skin ?? null),
    hairToFirst: gap(hair, first?.hair ?? null),
    skinToFirst: gap(skin, first?.skin ?? null),
  };
  const faults: string[] = [];
  let score = 0;
  const limit = (value: number | null, max: number, fault: string) => {
    if (value === null) return;
    score = Math.max(score, value / max);
    if (value > max) faults.push(`${fault} (${value.toFixed(3)})`);
  };
  limit(check.hairToPhoto, HAIR_TONE_LIMIT, "hair tone far from the photo's");
  limit(check.skinToPhoto, SKIN_TONE_LIMIT, "skin tone far from the photo's");
  limit(check.hairToFirst, BOARD_TONE_LIMIT, "hair tone unlike the first board's");
  limit(check.skinToFirst, BOARD_TONE_LIMIT, "skin tone unlike the first board's");
  return { hair, skin, ...check, score, faults };
}

const NO_HEAD = 'no head drawn';
/** A redrawn figure whose outline shares less than this with the template's
 * was not drawn on the template: in another pose, at another size or in
 * another place. On the pirate case (2026-12-08) frames that followed the
 * template measured 0.54-0.86; a board the model redrew as larger plain
 * running figures, losing the outstretched arm, measured 0.35-0.47. */
export const REPOSED_LIMIT = 0.45;
const REPOSED = 'drawn in a different pose or size than the template';
/** This many pixels of a redrawn figure on the bottom edge of its window: its
 * feet are below the frame and would be cut off on the sprite. */
const CUT_OFF_LIMIT = 12;
const CUT_OFF = 'runs on below its frame (drawn too large or too low)';
const MAGENTA_LEFT = 'magenta left';

// ---------------------------------------------------------------------------
// Body fit, relative to the body

/** Mean colour error (`Harvest.fit`) above which a frame's body does not line
 * up with the one sent. Set on bodies like ninja-02, pirate-01 and brawler-02. */
export const FIT_LIMIT = 70;
/** `fitDetail` of the bodies FIT_LIMIT was set on: ninja-02's boards measure
 * 29-31 (pirate-01 20, brawler-02 38, astronaut-01 72). */
export const FIT_DETAIL_REFERENCE = 30;

/** How much a body's own colours change from one pixel to the next (mean of
 * the colour difference to the right and below), over the pixels `fit` is
 * measured on. A redrawn body is never quite pixel-exact, and the error that
 * leaves grows with this: the white-suited astronaut-01, all hard dark lines
 * on white, scores 55-60 on good frames where ninja-02 scores 20-35, and its
 * detail is 72 against 30. Measured on the board as sent, so no paid call. */
function fitDetail(sent: Raw, cell: Cell): number {
  const { x: hx, y: hy, r } = cell.ball;
  let sum = 0;
  let n = 0;
  for (let y = cell.y; y < Math.min(H - 1, cell.y + cell.h); y += 2)
    for (let x = cell.x; x < Math.min(W - 1, cell.x + cell.w); x += 2) {
      const p = (y * W + x) * 3;
      if (isGreen(sent.data, p) || isBall(sent.data, p)) continue;
      if ((x - hx) ** 2 + (y - hy) ** 2 < (r * 1.7) ** 2) continue;
      sum +=
        (difference(sent.data, p, sent.data, p + 3) +
          difference(sent.data, p, sent.data, p + W * 3)) /
        2;
      n++;
    }
  return n ? sum / n : 0;
}

/** The body-fit limit for a board whose cells' median `fitDetail` is `detail`:
 * FIT_LIMIT scaled by how much more detail the body has than the bodies it
 * was set on, never below FIT_LIMIT. A body is then flagged at the same share
 * of its own detail as ninja-02 is. */
export function relativeFitLimit(detail: number): number {
  return FIT_LIMIT * Math.max(1, detail / FIT_DETAIL_REFERENCE);
}

// ---------------------------------------------------------------------------
// Faces

/** Half the side of the window around a head that is segmented, in ball radii. */
const FACE_WINDOW = 2.6;
/** The largest head window, in board pixels. */
const FACE_WINDOW_MAX = 400;
/** Space between windows in a face mosaic, and its widest row. */
const MOSAIC_GAP = 8;
const MOSAIC_ROW = 1536;
/** SAM's largest input side (providers/meta-sam.ts). */
const MOSAIC_MAX = 4096;

interface Rect {
  left: number;
  top: number;
  width: number;
  height: number;
}
/** A window of one source image placed in a mosaic at (x, y). */
export interface MosaicPiece {
  key: string;
  src: Rect;
  x: number;
  y: number;
}

/** The window around each frame's head, where the ball was (after lining up). */
function faceWindows(kept: readonly Harvest[]): Rect[] {
  return kept.map((h) => {
    const { x, y, r } = h.cell.ball;
    const half = Math.min(FACE_WINDOW_MAX / 2, r * FACE_WINDOW);
    const cx = x + h.shift[0];
    const cy = y + h.shift[1];
    const left = Math.max(0, Math.floor(cx - half));
    const top = Math.max(0, Math.floor(cy - half));
    return {
      left,
      top,
      width: Math.max(1, Math.min(W, Math.ceil(cx + half)) - left),
      height: Math.max(1, Math.min(H, Math.ceil(cy + half)) - top),
    };
  });
}

/** One image holding windows cut from several images at full size, in rows
 * on the background colour, for a single face segmentation. `pieces` says
 * where each window came from. */
export async function faceMosaic(
  sources: readonly {
    key: string;
    image: { data: Buffer; width: number; height: number };
    windows: readonly Rect[];
  }[],
  background: { r: number; g: number; b: number },
): Promise<{ png: Buffer; pieces: MosaicPiece[]; width: number; height: number }> {
  const pieces: MosaicPiece[] = [];
  const layers: OverlayOptions[] = [];
  let x = MOSAIC_GAP;
  let y = MOSAIC_GAP;
  let rowHeight = 0;
  let width = 0;
  for (const source of sources)
    for (const src of source.windows) {
      if (x > MOSAIC_GAP && x + src.width + MOSAIC_GAP > MOSAIC_ROW) {
        x = MOSAIC_GAP;
        y += rowHeight + MOSAIC_GAP;
        rowHeight = 0;
      }
      pieces.push({ key: source.key, src, x, y });
      layers.push({
        input: await sharp(source.image.data, {
          raw: { width: source.image.width, height: source.image.height, channels: 3 },
        })
          .extract(src)
          .png()
          .toBuffer(),
        left: x,
        top: y,
      });
      x += src.width + MOSAIC_GAP;
      width = Math.max(width, x);
      rowHeight = Math.max(rowHeight, src.height);
    }
  const height = y + rowHeight + MOSAIC_GAP;
  width = Math.max(width, MOSAIC_GAP * 2 + 1);
  if (width > MOSAIC_MAX || height > MOSAIC_MAX)
    throw new Error(`face mosaic is ${width}x${height}, larger than ${MOSAIC_MAX} a side`);
  const png = await sharp({ create: { width, height, channels: 3, background } })
    .composite(layers)
    .removeAlpha()
    .png()
    .toBuffer();
  return { png, pieces, width, height };
}

/** A mask's middle (raster-weighted) and area, in the coordinates of its bounds. */
function maskCentre(mask: FaceMask): { x: number; y: number; area: number } {
  const { left, top, right, bottom } = mask.bounds;
  let sx = 0;
  let sy = 0;
  let n = 0;
  for (let y = 0; y < mask.height; y++)
    for (let x = 0; x < mask.width; x++)
      if (mask.raster[y * mask.width + x]) {
        sx += x;
        sy += y;
        n++;
      }
  return {
    x: left + ((sx / Math.max(1, n) + 0.5) * (right - left)) / mask.width,
    y: top + ((sy / Math.max(1, n) + 0.5) * (bottom - top)) / mask.height,
    area: (n * (right - left) * (bottom - top)) / (mask.width * mask.height),
  };
}

/** The masks found in a mosaic, moved back to their source images: each goes
 * to the window its middle falls in (one in a gap is dropped). Every source
 * key is in the map, with no masks when none fell in its windows. */
export function masksForSources(
  masks: readonly FaceMask[],
  pieces: readonly MosaicPiece[],
): Map<string, FaceMask[]> {
  const out = new Map<string, FaceMask[]>(pieces.map((piece) => [piece.key, []]));
  for (const mask of masks) {
    const { x, y } = maskCentre(mask);
    const piece = pieces.find(
      (p) => x >= p.x && x < p.x + p.src.width && y >= p.y && y < p.y + p.src.height,
    );
    if (!piece) continue;
    const dx = piece.src.left - piece.x;
    const dy = piece.src.top - piece.y;
    out.get(piece.key)!.push({
      ...mask,
      bounds: {
        left: mask.bounds.left + dx,
        top: mask.bounds.top + dy,
        right: mask.bounds.right + dx,
        bottom: mask.bounds.bottom + dy,
      },
    });
  }
  return out;
}

/** A head's tones for character.json, rounded. */
function toneRecord(t: HeadTones): ToneRecord {
  const lab = (v: readonly number[] | null) => (v ? v.map(round) : null);
  return {
    hair: lab(t.hair),
    hairLight: lab(t.hairLight),
    skin: lab(t.skin),
    jaw: t.jaw === null ? null : round(t.jaw),
    hairArea: round(t.hairArea),
    hairFront: round(t.hairFront),
    hairDown: round(t.hairDown),
    hairBack: round(t.hairBack),
    hairUp: round(t.hairUp),
  };
}

/** Whether (x, y), in the mask's image pixels, is inside the mask. */
export function inMask(mask: FaceMask, x: number, y: number): boolean {
  const { left, top, right, bottom } = mask.bounds;
  if (x < left || y < top || x >= right || y >= bottom) return false;
  const mx = Math.floor(((x - left) * mask.width) / (right - left));
  const my = Math.floor(((y - top) * mask.height) / (bottom - top));
  return !!mask.raster[my * mask.width + mx];
}

/** A harvested head's tones as the model drew them (board pixels); `parts`
 * collects the pixels counted as hair and skin. */
function rawTones(h: Harvest, parts?: HeadParts): HeadTones | null {
  if (!h.bounds) return null;
  const mask = h.faceMask;
  const centre = mask ? maskCentre(mask) : null;
  return drawnHeadTones(
    { data: h.rgba, width: W, height: H },
    h.bounds,
    // The face mask is in the edited image's pixels, the head in the board's.
    centre ? { x: centre.x - h.shift[0], y: centre.y - h.shift[1] } : null,
    h.cell.ball,
    Math.max(1, Math.round(h.cell.ball.r * 0.08)),
    parts,
    mask
      ? {
          left: mask.bounds.left - h.shift[0],
          top: mask.bounds.top - h.shift[1],
          right: mask.bounds.right - h.shift[0],
          bottom: mask.bounds.bottom - h.shift[1],
        }
      : undefined,
  );
}

/** Each frame's facing and face size from the faces found on its board. */
function applyFaces(kept: readonly Harvest[], masks: readonly FaceMask[] | null): void {
  const faces = (masks ?? []).map((mask, index) => ({ ...maskCentre(mask), index }));
  for (const h of kept) {
    const { x, y, r } = h.cell.ball;
    const cx = x + h.shift[0];
    const cy = y + h.shift[1];
    const near = faces
      .map((face) => ({ face, gap: Math.hypot(face.x - cx, face.y - cy) }))
      .filter((entry) => entry.gap < r * 1.8)
      .sort((a, b) => a.gap - b.gap)[0];
    h.facing = near ? (near.face.x - cx) / r : null;
    h.face = near ? near.face.area / (Math.PI * r * r) : null;
    h.faceMask = near ? masks![near.face.index]! : null;
  }
}

// ---------------------------------------------------------------------------
// Borrowed heads

/** At most this share of a hero's frames may carry a borrowed head; past it
 * the sheet is not usable. A quarter: on today's bodies (34-35 frames with a
 * head) up to 8 frames, e.g. one whole 6-frame animation borrowed from a
 * sibling on its board, or a stray frame in each of several animations. */
export const BORROW_SHARE = 0.25;

/** A frame of the finished hero, for choosing heads to borrow. */
export interface RepairFrame {
  animation: string;
  /** Source frame number (frame order within the animation). */
  frame: number;
  board: number;
  /** Why its own head cannot be used (empty: it can). */
  hard: readonly string[];
  /** Its head was drawn facing backwards: never lent. */
  backwards?: boolean;
}

/** Which frame lends its head to each frame with no usable head of its own:
 * the nearest usable frame of the same animation (in frame order, the earlier
 * of two as near), else the nearest on the same board, else the nearest on
 * the run board (board 0). An animation with no usable head at all borrows
 * only from its own board. Returns the donor's index for each frame that
 * needs one, or why the frames cannot all be given a head (too many, or no
 * donor), in which case none is borrowed. */
export function chooseHeadDonors(
  frames: readonly RepairFrame[],
  share = BORROW_SHARE,
  /** Lend only within an animation (a whole figure is a pose, not just a head). */
  sameAnimationOnly = false,
): { donors: Map<number, number>; refused: string | null } {
  const donors = new Map<number, number>();
  const needy = frames.flatMap((f, i) => (f.hard.length ? [i] : []));
  if (!needy.length) return { donors, refused: null };
  const limit = Math.floor(frames.length * share);
  if (needy.length > limit)
    return {
      donors,
      refused: `${needy.length} of ${frames.length} frames have no usable head, more than the ${limit} that may borrow one`,
    };
  const lenders = frames.flatMap((f, i) => (!f.hard.length && !f.backwards ? [i] : []));
  for (const i of needy) {
    const f = frames[i]!;
    const nearest = (pool: number[], by: (j: number) => number) =>
      pool.sort((a, b) => by(a) - by(b) || frames[a]!.frame - frames[b]!.frame || a - b)[0];
    const wholeAnimation = frames.every((g) => g.animation !== f.animation || g.hard.length);
    const own = nearest(
      lenders.filter((j) => frames[j]!.animation === f.animation),
      (j) => Math.abs(frames[j]!.frame - f.frame),
    );
    const donor = sameAnimationOnly
      ? own
      : (own ??
        nearest(
          lenders.filter((j) => frames[j]!.board === f.board),
          (j) => Math.abs(j - i),
        ) ??
        (wholeAnimation
          ? undefined
          : nearest(
              lenders.filter((j) => frames[j]!.board === 0),
              (j) => Math.abs(frames[j]!.frame - f.frame),
            )));
    if (donor === undefined)
      return {
        donors: new Map(),
        refused: `${f.animation} frame ${f.frame} has no usable head and no frame to borrow one from`,
      };
    donors.set(i, donor);
  }
  return { donors, refused: null };
}

/** Takes the ball's magenta out of a cut-out head (alpha 0): a sliver the
 * model left at the neck is no part of the head, and nothing under it on the
 * body sheet is magenta. Only near-pure ball colour, inside the ball (`ball`,
 * board pixels, as sent), so a pink fringe or hair band is left alone.
 * Returns how many pixels were taken out. */
export function clearBallPixels(
  rgba: Buffer,
  ball: { x: number; y: number; r: number },
  width = W,
): number {
  let cleared = 0;
  const reach = ball.r * 1.1;
  const height = rgba.length / 4 / width;
  for (let y = Math.max(0, Math.floor(ball.y - reach)); y < Math.min(height, ball.y + reach); y++)
    for (
      let x = Math.max(0, Math.floor(ball.x - reach));
      x < Math.min(width, ball.x + reach);
      x++
    ) {
      if ((x - ball.x) ** 2 + (y - ball.y) ** 2 > reach ** 2) continue;
      const p = (y * width + x) * 4;
      if (rgba[p + 3] && isBallColour(rgba, p)) {
        rgba[p + 3] = 0;
        cleared++;
      }
    }
  return cleared;
}

// ---------------------------------------------------------------------------
// The step

export async function runCharacterPipeline(
  pipeline: PipelineDefinition,
  input: CharacterPipelineInput,
  deps: CharacterPipelineDeps,
): Promise<CharacterResult> {
  const started = Date.now();
  const body = checkBody(input.body.json);
  const givenId = input.body.id ?? body.id;
  const bodyId: string =
    typeof givenId === 'string' && givenId ? givenId : bad('body id is missing');
  if (!Buffer.isBuffer(input.head?.image) || !input.head.image.length)
    bad('head reference image is missing');
  if (input.head.kind !== 'photo' && input.head.kind !== 'picture')
    bad('head reference kind must be "photo" or "picture"');
  if (!input.name) bad('character name is missing');
  if (typeof deps?.edit !== 'function' || typeof deps.segment !== 'function')
    bad('edit and segment functions are required');
  const keep: Keep = deps.keep ?? ((_key, make) => make());
  const whole = pipeline.keeps === 'figure';
  const character = (input.character ?? '').trim();
  if (whole && !character) bad(`${pipeline.id} needs a character description`);
  const colorsWanted = input.colors ?? pipeline.colors;
  const outfitLimit = input.outfitLimit ?? 0.1;
  /** Tries per board before the best one is kept. */
  const tries = Math.max(1, Math.floor(input.tries ?? 3));
  const scales = [...new Set(input.scales ?? [1, 2])].sort((a, b) => a - b);
  if (!scales.length || scales.some((s) => !Number.isInteger(s) || s <= 0))
    bad('scales must be positive integers');

  const frames = input.body.sourceFrame
    ? await framesFromSource(body, input.body.sourceFrame, keep)
    : await framesFromSheet(body, input.body.layers ?? {});
  if (!frames.length) bad(`${bodyId} has no frames with a head anchor`);
  /** How many pixels across a head is on the game's sprite at scale 1. */
  const headPixels = 2 * median(wantedFrames(body).map(({ column }) => column.head!.r));
  // Likeness (input.photoLikeness): the photo measured locally (no call), for
  // words in the prompt and the tone check.
  const likeness = !whole && input.photoLikeness === true && input.head.kind === 'photo';
  const photoMeasured = likeness ? await photoTones(input.head.image) : null;
  const likenessWords = likeness ? photoWords(photoMeasured) : undefined;

  // Paid calls: each label is asked once per run, and every answer is kept.
  let editCalls = 0;
  let segmentCalls = 0;
  const answers = new Map<string, Promise<unknown>>();
  const once = <T>(label: string, call: () => Promise<T>): Promise<T> => {
    let answer = answers.get(label) as Promise<T> | undefined;
    if (!answer) {
      answer = call();
      answers.set(label, answer);
      // A failed call may be asked again.
      answer.catch(() => answers.delete(label));
    }
    return answer;
  };

  // ---- Boards
  const background = await (async () => {
    const { data } = await load(frames[0]!.image);
    return { r: data[0]!, g: data[1]!, b: data[2]! };
  })();
  // The run cycle goes first: its heads are in clean profile, and one of them
  // becomes the reference the other boards are told to match.
  const ordered = [
    ...frames.filter((frame) => frame.animation === 'run'),
    ...frames.filter((frame) => frame.animation !== 'run'),
  ];
  // An animation stays on one board where it fits, so its frames are drawn
  // together and its head cannot change part-way through. Short ones share a
  // board; the run cycle keeps the first to itself.
  const groups: Frame[][] = [];
  const animationOrder = [...new Set(ordered.map((frame) => frame.animation))];
  const framesOf = (animation: string) => ordered.filter((f) => f.animation === animation).length;
  // A redrawn figure: single standing frames (idle, shoot) go after the
  // animations, so they end a board instead of standing in its first cell
  // beside the reference figures, where the model has left one out as if it
  // were part of the reference.
  if (whole) animationOrder.sort((a, b) => Number(framesOf(a) === 1) - Number(framesOf(b) === 1));
  for (const animation of animationOrder) {
    const mine = ordered.filter((frame) => frame.animation === animation);
    const room = groups.find(
      (group) => group[0]!.animation !== 'run' && group.length + mine.length <= PER_BOARD,
    );
    if (room) room.push(...mine);
    else for (let i = 0; i < mine.length; i += PER_BOARD) groups.push(mine.slice(i, i + PER_BOARD));
  }
  // pipeline.fillBoards: a board's empty cells repeat its frames from the
  // first on, so the model is sent a full grid (see `bestCopies`).
  const filled = (group: Frame[]): Frame[] =>
    pipeline.fillBoards && group.length < PER_BOARD
      ? Array.from({ length: PER_BOARD }, (_, i) => group[i % group.length]!)
      : group;
  const boards: Board[] = [];
  const labelsUsed = new Map<string, number>();
  for (const unfilled of groups) {
    const group = filled(unfilled);
    const margin = 6;
    const pad = 14;
    const scale = Math.min(
      ...group.map((f) => (CELL_W - pad * 2) / (f.box.right - f.box.left + 1 + margin * 2)),
      ...group.map((f) => (CELL_H - pad * 2) / (f.box.bottom - f.box.top + 1 + margin * 2)),
    );
    let label = `${pipeline.labelPrefix}:${[...new Set(group.map((f) => f.animation))].join('+')}`;
    const seen = labelsUsed.get(label) ?? 0;
    labelsUsed.set(label, seen + 1);
    if (seen) label += `#${seen + 1}`;
    const board: Board = { index: boards.length, label, cells: [], pieces: [] };
    for (const [i, frame] of group.entries()) {
      const meta = await sharp(frame.image).metadata();
      const left = Math.max(0, frame.box.left - margin);
      const top = Math.max(0, frame.box.top - margin);
      const width = Math.min(meta.width!, frame.box.right + margin + 1) - left;
      const height = Math.min(meta.height!, frame.box.bottom + margin + 1) - top;
      const w = Math.round(width * scale);
      const h = Math.round(height * scale);
      const x = Math.round(PANEL + (i % COLUMNS) * CELL_W + (CELL_W - w) / 2);
      const y = Math.round(Math.floor(i / COLUMNS) * CELL_H + CELL_H - pad - h);
      board.pieces.push({ image: frame.image, from: { left, top, width, height }, x, y, w, h });
      board.cells.push({
        frame,
        x,
        y,
        w,
        h,
        left,
        top,
        scale: w / width,
        ball: {
          x: x + (frame.ball.x - left) * (w / width),
          y: y + (frame.ball.y - top) * (h / height),
          r: frame.ball.r * (w / width),
        },
      });
    }
    boards.push(board);
  }

  let photo: Promise<Buffer> | undefined;
  const layerOf = async ({ image, from, x, y, w, h }: Board['pieces'][number]) => {
    // The clip's green is not quite the board's. Left as it is, each frame
    // sits in a faint rectangle, and the model cuts long hair off at its edge.
    const piece = await sharp(image)
      .extract(from)
      .resize(w, h, { fit: 'fill', kernel: 'lanczos3' })
      .removeAlpha()
      .raw()
      .toBuffer();
    for (let p = 0; p < piece.length; p += 3)
      if (isGreen(piece, p)) {
        piece[p] = background.r;
        piece[p + 1] = background.g;
        piece[p + 2] = background.b;
      }
    const layer = sharp(piece, { raw: { width: w, height: h, channels: 3 } }).png();
    return { input: await layer.toBuffer(), left: x, top: y };
  };
  const boardPng = (board: Board, reference?: Buffer) =>
    keep(
      JSON.stringify([
        'board',
        background,
        sha256(input.head.image),
        reference ? sha256(reference) : null,
        ...board.pieces.map(({ image, ...place }) => [sha256(image), place]),
      ]),
      async () => {
        photo ??= sharp(input.head.image)
          .rotate()
          .resize(PANEL - 16, 340, { fit: 'cover', position: 'attention' })
          .png()
          .toBuffer();
        const layers: OverlayOptions[] = [];
        for (const piece of board.pieces) layers.push(await layerOf(piece));
        return sharp({ create: { width: W, height: H, channels: 3, background } })
          .composite([
            ...layers,
            { input: await photo, left: 8, top: 8 },
            ...(reference ? [{ input: reference, left: 8, top: 364 }] : []),
          ])
          .png()
          .toBuffer();
      },
    );

  // ---- Checks
  let outfitReference: Float32Array | null = null;
  /** The first board's hair and skin, once it is settled (the tone check). */
  let toneReference: { hair: Lab | null; skin: Lab | null } | null = null;
  const outfitGap = (colors: Float32Array): number =>
    outfitReference
      ? colors.reduce((sum, value, i) => sum + (outfitReference![i]! < 0.01 ? value : 0), 0)
      : 0;
  const faults = (h: Harvest): string[] => [
    ...(h.size < 0.6 ? [NO_HEAD] : []),
    ...(h.ballLeft > 40 ? [MAGENTA_LEFT] : []),
    // For a head drawn over the library body, the body's own pixels are never
    // used: a redrawn boot or arm matters only when the head lands off the neck.
    ...(h.fit > h.fitLimit && (h.neckOff === null || h.neckOff > NECK_LIMIT)
      ? ['body does not line up']
      : []),
    ...(whole && h.overlap < REPOSED_LIMIT
      ? [REPOSED]
      : whole && h.overlap < 0.75
        ? ['pose does not match the template']
        : []),
    ...(whole && h.cutOff >= CUT_OFF_LIMIT ? [CUT_OFF] : []),
    ...(whole && h.outfit > outfitLimit ? ['colors the first board does not have'] : []),
    ...(whole && h.undressed > UNDRESSED_LIMIT ? ['template left undressed'] : []),
    ...(h.facing !== null && h.facing < -0.12 ? ['head faces backwards'] : []),
  ];
  /** A missing head or magenta left: the frame's own head cannot be used. */
  const hardFaults = (h: Harvest): string[] => [
    ...(h.size < 0.6 ? [NO_HEAD] : []),
    ...(h.ballLeft > 40 ? [MAGENTA_LEFT] : []),
  ];
  /** input.retryOn 'failures': what a board is tried again for. */
  const failuresOnly = input.retryOn === 'failures';
  const backwards = (h: Harvest) => h.facing !== null && h.facing < -0.12;
  /** A frame that cannot be used as drawn. */
  const cannotUse = (h: Harvest) =>
    !!hardFaults(h).length ||
    backwards(h) ||
    (whole && (h.overlap < REPOSED_LIMIT || h.cutOff >= CUT_OFF_LIMIT));
  const failed = (kept: readonly Harvest[]) => kept.filter((h) => cannotUse(h)).length;
  /** One harvest per frame: of a frame drawn in several cells
   * (pipeline.fillBoards), the copy that can be used, then the one with the
   * fewest faults, then the one nearest the template's pose. */
  const bestCopies = (all: Harvest[]): Harvest[] => {
    const best = new Map<Frame, Harvest>();
    const rank = (h: Harvest) => [Number(cannotUse(h)), faults(h).length, -h.overlap];
    for (const h of all) {
      const held = best.get(h.cell.frame);
      if (!held) {
        best.set(h.cell.frame, h);
        continue;
      }
      const [a, b] = [rank(h), rank(held)];
      const at = a.findIndex((value, i) => value !== b[i]);
      if (at >= 0 && a[at]! < b[at]!) best.set(h.cell.frame, h);
    }
    return [...best.values()];
  };
  /** Most of a board's frames without a usable head: the board cannot be used
   * and is retried before anything else. Fewer are given a head borrowed from
   * another frame (no call; see `borrowHeads`), so they ask for no retry. */
  const unusable = (kept: readonly Harvest[]) =>
    kept.filter((h) => hardFaults(h).length).length * 2 > kept.length;

  // ---- Paid calls and how they are spent
  /** Most paid calls (edits and segmentations) the step makes; see `scheduled`. */
  const budget =
    input.budget === undefined ? Infinity : Math.max(0, Math.floor(Number(input.budget) || 0));
  /** Most image edits the step makes (first tries are always made). */
  const editBudget =
    input.editBudget === undefined
      ? Infinity
      : Math.max(0, Math.floor(Number(input.editBudget) || 0));
  const tileFaces = input.tileFaces === true;
  /** The step's calls in rounds (input.budget or input.tileFaces given): the
   * first board, then the first tries of the others together, then retries
   * worst board first while the budget covers them. Otherwise every board
   * retries on its own as soon as it is flagged (the lab's behaviour). */
  const scheduled = input.budget !== undefined || tileFaces;
  /** Calls sent to `edit` and `segment`, as the budget counts them. */
  let spent = 0;
  const retries = { wanted: 0, made: 0, skippedForBudget: 0 };

  interface Chosen {
    output: Raw;
    kept: Harvest[];
    bad: number;
    /** `bad` without the frames whose only fault is a missing or magenta head
     * on a board that is not unusable: they are repaired, not retried. A
     * board is retried for this at 1 and over. */
    wants: number;
    /** With retryOn 'failures': frames that cannot be used as drawn (else 0). */
    failures: number;
    /** The tone check (input.photoLikeness), else null. */
    tone: ToneCheck | null;
    off: number;
    png: Buffer;
    attempt: number;
  }
  interface BoardState {
    board: Board;
    /** The board sent, PNG and decoded. */
    image: Buffer;
    sent: Raw;
    prompt: string;
    /** Body-fit limit for this board's frames (see fitLimitFor). */
    fitLimit: number;
    attempts: AttemptReport[];
    chosen?: Chosen;
    /** Tries asked for so far. */
    tried: number;
    /** No more tries: the caller answered a retry with an earlier answer. */
    done: boolean;
    /** Face answers by edit, so an answer given again is not segmented again. */
    seen: Map<string, { masks: readonly FaceMask[] | null; error?: string }>;
    /** The buffers `edit` returned for this board. */
    answers: Set<Buffer>;
  }
  interface Pending {
    state: BoardState;
    attempt: number;
    label: string;
    png: Buffer;
    hash: string;
    output: Raw;
    kept: Harvest[];
    /** An image this board already had (its faces are known). */
    repeat: boolean;
    masks: readonly FaceMask[] | null;
    segmentError?: string;
  }

  /** The body-fit limit for a board: FIT_LIMIT, raised for a body with more
   * fine detail than the bodies it was set on (input.relativeFit). */
  const fitLimitFor = (sent: Raw, board: Board): number =>
    input.relativeFit && !whole
      ? relativeFitLimit(median(board.cells.map((cell) => fitDetail(sent, cell))))
      : FIT_LIMIT;

  async function prepare(board: Board, reference?: Buffer): Promise<BoardState> {
    const image = await boardPng(board, reference);
    const sent = await load(image);
    return {
      board,
      image,
      sent,
      prompt: pipeline.prompt(
        board.cells.length,
        !!reference,
        character,
        input.head,
        headPixels,
        likenessWords,
        [...new Set(board.cells.map((cell) => cell.frame.animation))],
        input.style,
      ),
      fitLimit: fitLimitFor(sent, board),
      attempts: [],
      tried: 0,
      done: false,
      seen: new Map(),
      answers: new Set(),
    };
  }

  async function editTry(state: BoardState, attempt: number): Promise<Pending> {
    const { board } = state;
    const label = `${board.label}/try-${attempt}`;
    const png = await once(label, () => {
      editCalls++;
      spent++;
      return deps.edit({
        label,
        image: state.image,
        prompt: state.prompt,
        width: W,
        height: H,
        board: board.index,
        attempt,
      });
    });
    const hash = sha256(png);
    const output = await load(png, [W, H]);
    const shifts = await keep(
      JSON.stringify([
        'line-up',
        whole,
        sha256(state.image),
        hash,
        board.cells.map(({ x, y, w, h, ball }) => [x, y, w, h, ball]),
      ]),
      async () => board.cells.map((cell) => lineUp(state.sent, output, cell, whole)),
    );
    const kept = board.cells.map((cell, i) => harvest(state.sent, output, cell, whole, shifts[i]!));
    for (const h of kept) h.fitLimit = state.fitLimit;
    // The very buffer this board was given before: the caller's time limit
    // answered the retry with the board's last answer, so it is not tried
    // again. Any image the board already had keeps its faces (no call).
    if (scheduled && attempt > 0 && state.answers.has(png)) state.done = true;
    state.answers.add(png);
    const earlier = scheduled && attempt > 0 ? state.seen.get(hash) : undefined;
    return {
      state,
      attempt,
      label,
      png: Buffer.from(png),
      hash,
      output,
      kept,
      repeat: !!earlier,
      masks: earlier?.masks ?? null,
      ...(earlier?.error ? { segmentError: earlier.error } : {}),
    };
  }

  const pngOf = (raw: Raw) =>
    sharp(raw.data, { raw: { width: raw.width, height: raw.height, channels: 3 } })
      .png()
      .toBuffer();
  async function segmentOnce(
    label: string,
    image: Buffer,
    board: number,
    attempt: number,
  ): Promise<{ masks: readonly FaceMask[] | null; error?: string }> {
    try {
      const masks = await once(label, () => {
        segmentCalls++;
        spent++;
        return deps.segment({ label, image, concept: 'face', board, attempt });
      });
      return { masks };
    } catch (caught) {
      // The edit already answered; keep it and go on without the face check.
      return { masks: null, error: caught instanceof Error ? caught.message : String(caught) };
    }
  }

  // The model sometimes turns a head to face backwards, mostly when a fist is
  // raised beside it. Segmentation finds the face in each result; the face of
  // a right-facing head sits ahead of where the ball's middle was. The face's
  // area is also the head's drawn size, which each board is evened out by.
  // With input.tileFaces, the heads of every board in a round (a window
  // around each, cut from the edit at full size) are segmented in one call.
  async function segmentItems(items: Pending[]): Promise<void> {
    if (!tileFaces) {
      await Promise.all(
        items.map(async (item) => {
          const answer = await segmentOnce(
            `${item.label}/face`,
            await pngOf(item.output),
            item.state.board.index,
            item.attempt,
          );
          item.masks = answer.masks;
          if (answer.error) item.segmentError = answer.error;
        }),
      );
      return;
    }
    const keyOf = (item: Pending) => `${item.state.board.index}.${item.attempt}`;
    const mosaic = await faceMosaic(
      items.map((item) => ({
        key: keyOf(item),
        image: item.output,
        windows: faceWindows(item.kept),
      })),
      background,
    );
    const label =
      items.length === 1
        ? `${items[0]!.label}/face`
        : `${pipeline.labelPrefix}:faces/${items.map(keyOf).join('+')}/face`;
    const answer = await segmentOnce(
      label,
      mosaic.png,
      items[0]!.state.board.index,
      items[0]!.attempt,
    );
    const byKey = answer.masks ? masksForSources(answer.masks, mosaic.pieces) : null;
    for (const item of items) {
      item.masks = byKey ? (byKey.get(keyOf(item)) ?? []) : null;
      if (answer.error) item.segmentError = answer.error;
    }
  }

  /** Scores a try and keeps it when it is the board's best so far (`choose`:
   * 'best'), always ('pin': it was already chosen without its faces), or never
   * ('never': it lost before its faces were found and is only reported). */
  function settle(item: Pending, choose: 'best' | 'pin' | 'never' = 'best'): number {
    const { state } = item;
    applyFaces(item.kept, item.masks);
    for (const h of item.kept) {
      h.outfit = outfitGap(h.colors);
      if (!whole) h.tones = rawTones(h);
    }
    const kept = bestCopies(item.kept);
    // Each board comes back with its own idea of how big a head is. One far
    // from the target is tried again; what is left is evened out when the
    // head is carried to the sheet.
    const drawn = median(kept.flatMap((h) => (h.face === null ? [] : [h.face])));
    const off = drawn ? Math.max(drawn / FACE_SHARE, FACE_SHARE / drawn) : 1;
    // (A head that is part of a whole redrawn figure cannot be resized alone.)
    for (const h of kept)
      h.rescale = drawn && !whole ? Math.min(1.4, Math.max(0.7, Math.sqrt(FACE_SHARE / drawn))) : 1;
    // Frames at fault, then how bare they are: of two tries that fail every
    // frame, the half-dressed one is the better.
    // With the photo measured: the first board's hair and skin against the
    // photo's; every other board's against the first board's (they copy its
    // heads, so a retry cannot bring them nearer the photo than it is). A
    // miss counts like one frame at fault, plus how far over (so of two tries
    // that miss, the closer is kept).
    const isFirst = state.board.index === 0;
    const tone = likeness
      ? toneCheck(kept, isFirst ? photoMeasured : null, isFirst ? null : toneReference)
      : null;
    const badness =
      kept.filter((h) => faults(h).length).length +
      (off > 1.7 ? kept.length : 0) +
      kept.reduce((sum, h) => sum + h.undressed, 0) / Math.max(1, kept.length) +
      (tone && tone.score > 1 ? 1 + Math.min(0.9, tone.score - 1) : 0);
    state.attempts.push({
      attempt: item.attempt,
      label: item.label,
      bad: round(badness),
      flagged: kept.flatMap((h) => {
        const found = faults(h);
        if (off > 1.7) found.push('heads on this board drawn far from the target size');
        return found.length
          ? [
              {
                animation: h.cell.frame.animation,
                sourceFrame: h.cell.frame.source,
                faults: found,
              },
            ]
          : [];
      }),
      ...(item.segmentError ? { segmentError: item.segmentError } : {}),
      ...(tone
        ? {
            tone: {
              hair: tone.hair ? tone.hair.map(round) : null,
              skin: tone.skin ? tone.skin.map(round) : null,
              hairToPhoto: tone.hairToPhoto === null ? null : round(tone.hairToPhoto),
              skinToPhoto: tone.skinToPhoto === null ? null : round(tone.skinToPhoto),
              hairToFirst: tone.hairToFirst === null ? null : round(tone.hairToFirst),
              skinToFirst: tone.skinToFirst === null ? null : round(tone.skinToFirst),
              faults: tone.faults,
            },
          }
        : {}),
    });
    if (!item.repeat)
      state.seen.set(item.hash, {
        masks: item.masks,
        ...(item.segmentError ? { error: item.segmentError } : {}),
      });
    const repairable = unusable(kept)
      ? 0
      : kept.filter((h) => {
          const found = faults(h);
          return found.length && found.length === hardFaults(h).length;
        }).length;
    // With retryOn 'failures' the try with the fewest unusable frames wins,
    // and the board asks for another try only for those.
    const failures = failuresOnly ? failed(kept) : 0;
    const better =
      !state.chosen ||
      (failuresOnly && failures !== state.chosen.failures
        ? failures < state.chosen.failures
        : badness < state.chosen.bad);
    if (choose === 'pin' || (choose === 'best' && better))
      state.chosen = {
        output: item.output,
        kept,
        bad: badness,
        failures,
        wants: failuresOnly ? failures : badness - repairable,
        tone,
        off,
        png: item.png,
        attempt: item.attempt,
      };
    return badness;
  }

  const reports = new Map<number, BoardReport>();
  function finishBoard(state: BoardState): void {
    const { board } = state;
    const chosen = state.chosen!;
    const report: BoardReport = {
      index: board.index,
      label: board.label,
      animations: [...new Set(board.cells.map((cell) => cell.frame.animation))],
      frames: [...new Set(board.cells.map((cell) => cell.frame))].map((frame) => ({
        animation: frame.animation,
        sourceFrame: frame.source,
      })),
      tries: state.attempts.length,
      chosen: chosen.attempt,
      // A retry whose faces were found a round later is settled out of order.
      attempts: [...state.attempts].sort((x, y) => x.attempt - y.attempt),
      input: state.image,
      output: chosen.png,
    };
    reports.set(board.index, report);
    deps.onBoard?.(report);
  }

  /** One board on its own: more tries when a frame came back with a fault. */
  async function runAlone(state: BoardState): Promise<void> {
    for (let attempt = 0; attempt < tries; attempt++) {
      if (attempt > 0) {
        retries.wanted++;
        retries.made++;
      }
      state.tried++;
      const item = await editTry(state, attempt);
      await segmentItems([item]);
      const bad = settle(item);
      if (failuresOnly ? state.chosen!.failures === 0 : bad < 1) break;
    }
    finishBoard(state);
  }

  /** One try of each board given, at once; their faces segmented together. */
  async function tryRound(states: BoardState[]): Promise<void> {
    const items = await Promise.all(states.map((state) => editTry(state, state.tried++)));
    const fresh = items.filter((item) => !item.repeat);
    if (fresh.length) await segmentItems(fresh);
    for (const item of items) settle(item);
  }
  /** Paid calls a round of k retries takes: k edits and their segmentation. */
  const roundCost = (k: number) => k + (tileFaces ? 1 : k);

  /** The first board's hard faults and tone miss, measured without its faces
   * (the faces of a retry riding with the next round are not found yet): the
   * same measure for every try compared. */
  const withoutFaces = (kept: readonly Harvest[]): { score: number; toneMiss: boolean } => {
    const hard = kept.filter((h) => hardFaults(h).length).length;
    if (!likeness) return { score: hard, toneMiss: false };
    const plain = kept.map((h) => ({ ...h, faceMask: null }));
    for (const h of plain) h.tones = rawTones(h);
    const tone = toneCheck(plain, photoMeasured, null);
    const toneMiss = tone.score > 1;
    return { score: hard + (toneMiss ? 1 + Math.min(0.9, tone.score - 1) : 0), toneMiss };
  };
  const firstState = await prepare(boards[0]!);
  /** A retry of the first board chosen before its faces were found: they are
   * found with the next round's (no call of its own). */
  let riding: Pending | null = null;
  const others = boards.length - 1;
  if (scheduled) {
    // The first tries of the other boards are always made; a retry of the
    // first board is made now only when it cannot be used or (with the photo
    // measured) its heads' tones are far from the photo's, since its heads
    // become the reference every other board copies, and only while the
    // budget still covers those first tries after it. A tone retry must also
    // leave one retry round for a later board that comes back unusable.
    // With tiled faces the retry costs its edit alone: it is chosen or not on
    // what needs no faces (missing heads, magenta, tones measured without the
    // face), and its faces are found in the next round's segmentation.
    const reserve = others ? roundCost(others) : 0;
    const laterRound = others ? roundCost(1) : 0;
    const ride = tileFaces && !whole && others > 0;
    await tryRound([firstState]);
    const lost: Pending[] = [];
    let best = withoutFaces(firstState.chosen!.kept);
    for (;;) {
      // (retryOn 'failures': any frame of the first board that cannot be
      // used, since every other board is told to match it.)
      const hard = failuresOnly
        ? firstState.chosen!.failures > 0
        : unusable(firstState.chosen!.kept);
      const soft = riding ? best.toneMiss : (firstState.chosen!.tone?.score ?? 0) > 1;
      if (!(hard || soft) || firstState.done || firstState.tried >= tries) break;
      if (spent + (ride ? 1 : roundCost(1)) + reserve + (hard ? 0 : laterRound) > budget) break;
      if (editCalls + 1 + others > editBudget) break;
      retries.wanted++;
      retries.made++;
      if (!ride) {
        await tryRound([firstState]);
        continue;
      }
      const item = await editTry(firstState, firstState.tried++);
      if (item.repeat) {
        // An answer the board had before (the time limit's): nothing new.
        firstState.done = true;
        break;
      }
      const score = withoutFaces(item.kept);
      if (score.score < best.score) {
        if (riding) lost.push(riding);
        riding = item;
        best = score;
        firstState.chosen = {
          output: item.output,
          kept: item.kept,
          bad: score.score,
          failures: 0,
          wants: score.score,
          tone: null,
          off: 1,
          png: item.png,
          attempt: item.attempt,
        };
      } else lost.push(item);
      if (firstState.done) break;
    }
    // Tries that lost before their faces were found are reported, never kept.
    for (const item of lost) settle(item, 'never');
  } else await runAlone(firstState);
  const first = firstState.chosen!;
  if (likeness && !riding) toneReference = boardTones(first.kept);
  if (whole) {
    let reference: Float32Array = new Float32Array(COLOR_BINS).map((_, i) =>
      median(first.kept.map((h) => h.colors[i]!)),
    );
    const total = reference.reduce((sum, value) => sum + value, 0) || 1;
    reference = reference.map((value) => value / total);
    outfitReference = reference;
    for (const h of first.kept) h.outfit = outfitGap(h.colors);
  }
  // The reference: head and shoulders from the first board, taken from the
  // frame whose face is most clearly turned the right way.
  const clearest = (pool: Harvest[]) => pool.sort((a, b) => (b.facing ?? 0) - (a.facing ?? 0))[0];
  const lead =
    clearest(first.kept.filter((h) => !faults(h).length)) ??
    clearest(first.kept.filter((h) => !hardFaults(h).length && !backwards(h))) ??
    first.kept[0]!;
  const { x: lx, y: ly, r: lr } = lead.cell.ball;
  // For a redressed character the whole figure is the reference.
  const crop = whole
    ? {
        left: Math.max(0, lead.cell.x + lead.shift[0] - 20),
        top: Math.max(0, Math.round(Math.min(lead.cell.y, ly - lr * 2) + lead.shift[1])),
        width: lead.cell.w + 40,
        height: Math.round(lead.cell.y + lead.cell.h + 8 - Math.min(lead.cell.y, ly - lr * 2)),
      }
    : {
        left: Math.max(0, Math.round(lx + lead.shift[0] - lr * 2.4)),
        top: Math.max(0, Math.round(ly + lead.shift[1] - lr * 1.9)),
        width: Math.round(lr * 4.8),
        height: Math.round(lr * 5),
      };
  crop.width = Math.min(crop.width, W - crop.left);
  crop.height = Math.min(crop.height, H - crop.top);
  const reference = await sharp(first.output.data, { raw: { width: W, height: H, channels: 3 } })
    .extract(crop)
    .resize(PANEL - 16, whole ? 420 : 250, { fit: 'contain', background })
    .png()
    .toBuffer();
  const restStates = await Promise.all(boards.slice(1).map((board) => prepare(board, reference)));
  const states = [firstState, ...restStates];
  if (scheduled) {
    if (restStates.length) {
      // As tryRound, with the first board's riding retry segmented in the
      // same call, and settled (kept as chosen) before the others are scored
      // against its tones.
      const items = await Promise.all(restStates.map((state) => editTry(state, state.tried++)));
      const fresh = [...(riding ? [riding] : []), ...items.filter((item) => !item.repeat)];
      if (fresh.length) await segmentItems(fresh);
      if (riding) {
        settle(riding, 'pin');
        if (likeness) toneReference = boardTones(firstState.chosen!.kept);
      }
      for (const item of items) settle(item);
    }
    // Retries, worst board first (one that cannot be used, then the most
    // frames at fault), as many in a round as the budget still covers with
    // their segmentation. A board the budget cannot retry keeps its best try;
    // if that cannot be used, the step's sheet is not usable either.
    const passed = new Set<BoardState>();
    for (;;) {
      const wanted = states
        .filter(
          (state) =>
            !passed.has(state) && !state.done && state.tried < tries && state.chosen!.wants >= 1,
        )
        .sort(
          (a, b) =>
            Number(unusable(b.chosen!.kept)) - Number(unusable(a.chosen!.kept)) ||
            b.chosen!.wants - a.chosen!.wants ||
            a.board.index - b.board.index,
        );
      if (!wanted.length) break;
      let fit = 0;
      while (
        fit < wanted.length &&
        spent + roundCost(fit + 1) <= budget &&
        editCalls + fit + 1 <= editBudget
      )
        fit++;
      const picked = wanted.slice(0, fit);
      for (const state of wanted.slice(fit)) passed.add(state);
      retries.wanted += wanted.length;
      retries.skippedForBudget += wanted.length - fit;
      retries.made += fit;
      if (!picked.length) break;
      await tryRound(picked);
    }
    for (const state of states) finishBoard(state);
  } else await Promise.all(restStates.map((state) => runAlone(state)));
  const chosenBoards = states.map((state) => state.chosen!);
  const harvests = chosenBoards.flatMap((result) => result.kept);

  // ---- One head across the boards, near the photo (input.photoLikeness)
  // Each board after the first is edited on its own, with a crop of the
  // first board's result as its reference, and can come back a shade off;
  // and the first board itself draws the hair a little darker, paler or more
  // yellow from one run to the next, which a retry can only redraw (when the
  // budget and the time limit allow one). With no call: every board's hair
  // ramp is moved onto one hair tone, the first board's brought to within
  // HAIR_PULL_SLACK of the photo's lit hair tone (by at most HAIR_PULL_MAX),
  // and every later board's skin ramp onto the first board's skin. A ramp
  // moves as a whole, so its shading is kept. A gap past TONE_MATCH_MAX is
  // left alone: not a shade of drift but a different drawing, or a failed
  // measure.
  const toneShifts: NonNullable<CharacterJson['likeness']>['toneShifts'] = [];
  let hairPull = 0;
  if (likeness && toneReference) {
    const size = (v: Lab | null) => (v ? Math.hypot(v[0], v[1], v[2]) : 0);
    const minus = (a: Lab, b: Lab): Lab => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
    const towards = (to: Lab | null, from: Lab | null): Lab | null => {
      if (!to || !from) return null;
      const delta = minus(to, from);
      return size(delta) >= TONE_MATCH_MIN && size(delta) <= TONE_MATCH_MAX ? delta : null;
    };
    // The hair tone every board is brought to.
    let hairTarget = toneReference.hair;
    const lit = photoMeasured?.hairLight ?? null;
    if (hairTarget && lit) {
      const gap = labDistance(hairTarget, lit);
      if (gap > HAIR_PULL_SLACK && gap - HAIR_PULL_SLACK <= HAIR_PULL_MAX) {
        const keep = HAIR_PULL_SLACK / gap;
        const from = hairTarget;
        hairTarget = [0, 1, 2].map((k) => lit[k]! + (from[k]! - lit[k]!) * keep) as Lab;
        hairPull = labDistance(from, hairTarget);
      }
    }
    states.forEach((state, index) => {
      const own = boardTones(state.chosen!.kept);
      const shift = {
        hair: towards(hairTarget, own.hair),
        skin: index === 0 ? null : towards(toneReference!.skin, own.skin),
      };
      if (!shift.hair && !shift.skin) return;
      for (const h of state.chosen!.kept) {
        const parts: HeadParts = { hair: [], skin: [] };
        if (rawTones(h, parts)) shiftHeadTones({ data: h.rgba, width: W, height: H }, parts, shift);
      }
      toneShifts.push({
        board: state.board.label,
        hair: shift.hair ? round(size(shift.hair)) : null,
        skin: shift.skin ? round(size(shift.skin)) : null,
      });
    });
  }

  // ---- Frames with no usable head borrow one (no call)
  // The boards are settled: a frame whose kept head is missing or still shows
  // the ball takes the head of the nearest usable frame (chooseHeadDonors),
  // within BORROW_SHARE of the frames; past that, or with no donor, nothing
  // is borrowed and the sheet is not usable. Every head loses any magenta
  // the model left (the library sheet under it has none), so a sliver below
  // the limit never reaches the sheet either.
  if (!whole) for (const h of harvests) clearBallPixels(h.rgba, h.cell.ball);
  const borrowedFrom = new Map<Harvest, Harvest>();
  const borrowedHeads: BorrowedHead[] = [];
  let borrowRefused: string | null = null;
  // A redrawn figure with no head (the model left the frame out, or drew
  // nothing usable) is given the whole figure of the nearest usable frame of
  // its own animation: the pose is held one frame longer. An animation with
  // no usable frame cannot be repaired, and the sheet is not usable.
  {
    const repair = chooseHeadDonors(
      chosenBoards.flatMap((result, board) =>
        result.kept.map((h) => ({
          animation: h.cell.frame.animation,
          frame: h.cell.frame.source,
          board,
          hard: hardFaults(h),
          backwards: h.facing !== null && h.facing < -0.12,
        })),
      ),
      BORROW_SHARE,
      whole,
    );
    borrowRefused = repair.refused;
    for (const [i, j] of repair.donors) {
      const h = harvests[i]!;
      const d = harvests[j]!;
      borrowedFrom.set(h, d);
      borrowedHeads.push({
        animation: h.cell.frame.animation,
        frame: h.cell.frame.source,
        fromAnimation: d.cell.frame.animation,
        fromFrame: d.cell.frame.source,
        why: hardFaults(h).join(', '),
      });
    }
  }
  /** Which way an animation's frames face: its own `facing` in body.json,
   * else the body's (every library body today faces right in every one). */
  const facingOf = (animation: string): string => {
    const own = (body.animations[animation] as { facing?: unknown } | undefined)?.facing;
    const all = (body as { facing?: unknown }).facing;
    return typeof own === 'string' ? own : typeof all === 'string' ? all : 'right';
  };
  /** The sheet column a harvested head was drawn for (its own frame). */
  const sheetFrameOf = (h: Harvest): BodyFrame =>
    body.animations[h.cell.frame.animation]!.frames.find(
      (f) => f.sourceFrame === h.cell.frame.source,
    )!;

  // ---- Character sheets
  const { canvas } = body;
  const columns = Math.max(...Object.values(body.animations).map((entry) => entry.frames.length));
  const rows = Math.max(
    Object.keys(body.animations).length,
    ...Object.values(body.animations).map((entry) => entry.row + 1),
  );
  /** The heads carried onto the sprite canvas at one scale, as raw RGBA. */
  // Finishing (head-finish.ts): heads drawn over a body are brought to the
  // body's pixel art; a redrawn figure is left as the model drew it.
  const finish: HeadFinish = whole
    ? NO_HEAD_FINISH
    : { ...DEFAULT_HEAD_FINISH, ...(input.finish ?? {}) };
  /** One head size for the whole body: a frame whose head anchor is far from
   * the body's typical head (the mannequin-01 bodies' shoot frame is 11.8 px
   * against 8.3-8.7 elsewhere) has its head carried at the typical size. */
  const sizeFor = (frame: BodyFrame): number => {
    if (!finish.sameSize || !frame.head?.r) return 1;
    const ratio = headPixels / 2 / frame.head.r;
    return Math.abs(ratio - 1) > SAME_SIZE_SLACK ? ratio : 1;
  };
  /** Also marks which sprite pixels are face (`face`, 1 where the board
   * pixel a sprite pixel is taken from is inside the head's face mask). */
  function headLayer(density: number): { data: Buffer; face: Uint8Array } {
    const cw = canvas.width * density;
    const ch = canvas.height * density;
    const data = Buffer.alloc(columns * cw * rows * ch * 4);
    const faceAt = new Uint8Array(columns * cw * rows * ch);
    for (const [animation, entry] of Object.entries(body.animations))
      for (const frame of entry.frames) {
        const own = harvests.find(
          (h) => h.cell.frame.animation === animation && h.cell.frame.source === frame.sourceFrame,
        );
        // A frame with no usable head of its own carries its donor's
        // (borrowHeads): drawn as on the donor's own frame, then moved onto
        // this frame's neck, scaled to this frame's head size and mirrored
        // when the two animations face different ways.
        const donor = own ? borrowedFrom.get(own) : undefined;
        const found = donor ?? own;
        if (!found?.bounds) continue;
        const { cell, rgba, bounds, faceMask } = found;
        const drawnOn = donor ? sheetFrameOf(donor) : frame;
        const evened = sizeFor(drawnOn);
        const rescale = found.rescale * evened;
        const native = cell.frame.nativeFor(drawnOn);
        // This frame's canvas (scale 1) -> the canvas of the frame the head was drawn on.
        const neckOf = (f: BodyFrame) => ({ x: f.head!.x, y: f.head!.y + f.head!.r * 0.9 });
        // (A whole borrowed figure is drawn exactly as on its own frame.)
        const moved = donor && !whole;
        const to = neckOf(moved ? frame : drawnOn);
        const from = moved ? neckOf(drawnOn) : to;
        const k = moved
          ? (frame.head!.r * sizeFor(frame)) / (drawnOn.head!.r * sizeFor(drawnOn))
          : 1;
        const mirror =
          moved && facingOf(animation) !== facingOf(donor.cell.frame.animation) ? -1 : 1;
        const back = (x: number, y: number) => ({
          x: from.x + (mirror * (x - to.x)) / k,
          y: from.y + (y - to.y) / k,
        });
        const forth = (x: number, y: number) => ({
          x: to.x + mirror * k * (x - from.x),
          y: to.y + k * (y - from.y),
        });
        // The head is resized about the base of the neck, so it stays attached;
        // brought to the body's typical size, about the bottom of the neck as
        // drawn, which is where it meets the body.
        const pivotX = cell.ball.x;
        const pivotY = evened === 1 ? cell.ball.y + cell.ball.r * 0.9 : bounds.bottom + 1;
        const grown = {
          left: pivotX + (bounds.left - pivotX) * rescale,
          right: pivotX + (bounds.right + 1 - pivotX) * rescale,
          top: pivotY + (bounds.top - pivotY) * rescale,
          bottom: pivotY + (bounds.bottom + 1 - pivotY) * rescale,
        };
        // Board pixel -> source-frame pixel -> sprite canvas pixel (of the
        // frame drawn on, at scale 1).
        const toCanvasX = (bx: number) =>
          canvas.anchorX + (cell.left + (bx - cell.x) / cell.scale - native.x) * native.scale;
        const toCanvasY = (by: number) =>
          canvas.baseline + (cell.top + (by - cell.y) / cell.scale - native.y) * native.scale;
        const perPixel = (density * native.scale * k) / cell.scale;
        const corners = [
          forth(toCanvasX(grown.left), toCanvasY(grown.top)),
          forth(toCanvasX(grown.right), toCanvasY(grown.bottom)),
        ];
        const fromX = Math.max(0, Math.floor(density * Math.min(corners[0]!.x, corners[1]!.x)));
        const toX = Math.min(cw - 1, Math.ceil(density * Math.max(corners[0]!.x, corners[1]!.x)));
        const fromY = Math.max(0, Math.floor(density * Math.min(corners[0]!.y, corners[1]!.y)));
        const toY = Math.min(ch - 1, Math.ceil(density * Math.max(corners[0]!.y, corners[1]!.y)));
        for (let cy = fromY; cy <= toY; cy++)
          for (let cx = fromX; cx <= toX; cx++) {
            // Box filter over the board pixels this sprite pixel covers (its
            // left edge is its right edge when mirrored).
            const u = back((cx + (mirror < 0 ? 1 : 0)) / density, cy / density);
            const ux =
              cell.x + ((u.x - canvas.anchorX) / native.scale + native.x - cell.left) * cell.scale;
            const uy =
              cell.y + ((u.y - canvas.baseline) / native.scale + native.y - cell.top) * cell.scale;
            const bx0 = pivotX + (ux - pivotX) / rescale;
            const by0 = pivotY + (uy - pivotY) / rescale;
            const span = 1 / perPixel / rescale;
            // Whether the sprite pixel is part of the head: the share of the
            // board pixels it covers that are head.
            let covered = 0;
            let total = 0;
            for (let by = Math.floor(by0); by < by0 + span; by++)
              for (let bx = Math.floor(bx0); bx < bx0 + span; bx++) {
                total++;
                if (bx < 0 || by < 0 || bx >= W || by >= H) continue;
                if (rgba[(by * W + bx) * 4 + 3]) covered++;
              }
            if (!total || covered / total < 0.5) continue;
            const color = headColor(rgba, bx0 + span / 2, by0 + span / 2, span);
            const at = (entry.row * ch + cy) * columns * cw + frame.column * cw + cx;
            const q = at * 4;
            data[q] = color[0];
            data[q + 1] = color[1];
            data[q + 2] = color[2];
            data[q + 3] = 255;
            if (
              faceMask &&
              inMask(faceMask, bx0 + span / 2 + found.shift[0], by0 + span / 2 + found.shift[1])
            )
              faceAt[at] = 1;
          }
      }
    return { data, face: faceAt };
  }
  const layers = scales.map((scale) => {
    const { data, face } = headLayer(scale);
    return {
      scale,
      face,
      image: { data, width: columns * canvas.width * scale, height: rows * canvas.height * scale },
    };
  });
  if (finish.hardAlpha || finish.palette > 0 || finish.outline) {
    // One palette for every frame and scale, from the scale the game draws.
    const palette = finish.palette > 0 ? headPalette([layers[0]!.image], finish.palette) : [];
    for (const { scale, image } of layers) {
      const bodyLayer = input.body.layers?.[scale];
      const flat = bodyLayer?.sheet
        ? await sharp(bodyLayer.sheet)
            .ensureAlpha()
            .composite(bodyLayer.front ? [{ input: bodyLayer.front, left: 0, top: 0 }] : [])
            .raw()
            .toBuffer({ resolveWithObject: true })
        : null;
      const bodyImage = flat
        ? { data: flat.data, width: flat.info.width, height: flat.info.height }
        : null;
      // The body's own outline colour; with no body sheet, the darkest head tone.
      const outline = (bodyImage && bodyOutlineColour(bodyImage)) ?? palette[0] ?? null;
      finishHeadLayer(image, finish, palette, outline, bodyImage);
    }
  }
  // The finished heads' tones at the scale the game draws, one per frame.
  const finishedTones = new Map<string, HeadTones>();
  if (!whole) {
    const { scale: density, image, face } = layers[0]!;
    const cw = canvas.width * density;
    const ch = canvas.height * density;
    for (const [animation, entry] of Object.entries(body.animations))
      for (const frame of entry.frames) {
        const id = `${animation}/${frame.sourceFrame}`;
        if (finishedTones.has(id) || !frame.head) continue;
        const left = frame.column * cw;
        const top = entry.row * ch;
        let sx = 0;
        let sy = 0;
        let count = 0;
        const box = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity };
        for (let y = top; y < top + ch; y++)
          for (let x = left; x < left + cw; x++)
            if (face[y * image.width + x]) {
              sx += x;
              sy += y;
              count++;
              box.left = Math.min(box.left, x);
              box.top = Math.min(box.top, y);
              box.right = Math.max(box.right, x);
              box.bottom = Math.max(box.bottom, y);
            }
        const tones = drawnHeadTones(
          image,
          { left, top, right: left + cw - 1, bottom: top + ch - 1 },
          count ? { x: sx / count, y: sy / count } : null,
          {
            x: left + frame.head.x * density,
            y: top + frame.head.y * density,
            r: frame.head.r * density,
          },
          1,
          undefined,
          count ? box : undefined,
        );
        finishedTones.set(id, tones);
      }
  }
  const sheets: ScaledSheet[] = [];
  for (const { scale, image } of layers)
    sheets.push({
      scale,
      png: await sharp(image.data, {
        raw: { width: image.width, height: image.height, channels: 4 },
      })
        .png({ palette: true, colours: colorsWanted, dither: 0 })
        .toBuffer(),
    });

  // ---- Warnings and report
  // Frame-to-frame drift to look for: a face drawn larger or smaller than its
  // neighbours in the same animation, or hair that changes length (the head
  // patch grows or shrinks while the face does not).
  const warnings: string[] = [];
  for (const animation of Object.keys(body.animations)) {
    const mine = harvests.filter((h) => h.cell.frame.animation === animation);
    const typicalFace = median(mine.flatMap((h) => (h.face === null ? [] : [h.face])));
    const typicalSize = median(mine.map((h) => h.size));
    for (const h of mine) {
      const notes = faults(h);
      if (h.face !== null && typicalFace && Math.abs(h.face - typicalFace) / typicalFace > 0.35)
        notes.push(`face is ${(h.face / typicalFace).toFixed(1)}x the size of its neighbours`);
      if (!whole && typicalSize && (h.size / typicalSize > 1.8 || h.size / typicalSize < 0.55))
        notes.push(`hair is ${(h.size / typicalSize).toFixed(1)}x the size of its neighbours`);
      if (h.bodyChanged > 0.12) notes.push('the model repainted the body (discarded)');
      if (h.rescale <= 0.7 || h.rescale >= 1.4)
        notes.push('head drawn far from the target size; only partly evened out');
      for (const note of notes) warnings.push(`${animation} frame ${h.cell.frame.source}: ${note}`);
    }
  }

  const boardReports = boards.map((board) => reports.get(board.index)!);
  const frameReports: FrameReport[] = chosenBoards.flatMap((result, index) =>
    result.kept.map((h) => {
      const found = faults(h);
      return {
        animation: h.cell.frame.animation,
        sourceFrame: h.cell.frame.source,
        board: index,
        faults: found,
        noHead: found.includes(NO_HEAD),
        magenta: found.includes(MAGENTA_LEFT),
        ...(borrowedFrom.has(h)
          ? {
              borrowedFrom: {
                animation: borrowedFrom.get(h)!.cell.frame.animation,
                sourceFrame: borrowedFrom.get(h)!.cell.frame.source,
              },
            }
          : {}),
      };
    }),
  );
  const reasons: string[] = [];
  chosenBoards.forEach((result, index) => {
    if (result.bad < 1) return;
    const label = boards[index]!.label;
    if (result.tone?.faults.length) reasons.push(`${label}: ${result.tone.faults.join(', ')}`);
    if (result.off > 1.7)
      reasons.push(
        `${label}: heads drawn far from the target size after ${states[index]!.attempts.length} tr${states[index]!.attempts.length === 1 ? 'y' : 'ies'}`,
      );
    for (const h of result.kept) {
      const found = faults(h);
      const donor = borrowedFrom.get(h);
      if (found.length)
        reasons.push(
          `${h.cell.frame.animation} frame ${h.cell.frame.source}: ${found.join(', ')}${donor ? ` (head borrowed from ${donor.cell.frame.animation} frame ${donor.cell.frame.source})` : ''}`,
        );
    }
  });
  if (borrowRefused) reasons.push(`no heads borrowed: ${borrowRefused}`);

  const usage = deps.usage?.() ?? {
    imageCalls: editCalls,
    segmentCalls,
    costUsd: 0,
  };
  const characterJson: CharacterJson = {
    version: 'character-lab-v1',
    body: bodyId,
    name: input.name,
    pipeline: pipeline.id,
    // 'body': drawn over the body's own sheet. 'none': this is the whole sprite.
    over: whole ? 'none' : 'body',
    character: character || null,
    model: input.model,
    boards: boards.length,
    calls: usage.imageCalls,
    samCalls: usage.segmentCalls,
    costUsd: round(usage.costUsd),
    seconds: round((Date.now() - started) / 1000),
    scales: Object.fromEntries(scales.map((scale) => [sheetFile(scale), scale])),
    warnings,
    ...(likeness
      ? { likeness: { words: likenessWords ?? {}, hairPull: round(hairPull), toneShifts } }
      : {}),
    ...(borrowedHeads.length ? { borrowedHeads } : {}),
    frames: harvests.map((h) => ({
      animation: h.cell.frame.animation,
      sourceFrame: h.cell.frame.source,
      shift: h.shift,
      fit: round(h.fit),
      overlap: round(h.overlap),
      outfit: round(h.outfit),
      undressed: round(h.undressed),
      bodyChanged: round(h.bodyChanged),
      size: round(h.size),
      facing: h.facing === null ? null : round(h.facing),
      face: h.face === null ? null : round(h.face),
      rescale: round(h.rescale),
      ...(input.relativeFit ? { fitLimit: round(h.fitLimit) } : {}),
      ...(h.neckOff !== null ? { neckOff: round(h.neckOff) } : {}),
      ...(h.tones ? { tones: toneRecord(h.tones) } : {}),
      ...(finishedTones.has(`${h.cell.frame.animation}/${h.cell.frame.source}`)
        ? {
            finishedTones: toneRecord(
              finishedTones.get(`${h.cell.frame.animation}/${h.cell.frame.source}`)!,
            ),
          }
        : {}),
    })),
  };

  const hero = input.body.layers
    ? await flattenHeroSheets({
        body: input.body.json,
        layers: input.body.layers,
        characterJson,
        characterSheets: sheets,
      })
    : undefined;

  return {
    ok: reasons.length === 0,
    // A frame with no usable head of its own counts when it borrowed one.
    usable: !frameReports.some((frame) => (frame.noHead || frame.magenta) && !frame.borrowedFrom),
    reasons,
    pipeline: pipeline.id,
    sheets,
    characterJson,
    boards: boardReports,
    frames: frameReports,
    paidCalls: { edits: editCalls, segmentations: segmentCalls, counted: spent },
    retries: { ...retries },
    ...(hero ? { hero } : {}),
    borrowedHeads,
  };
}

// ---------------------------------------------------------------------------
// Flattening

/** One flat hero sheet per scale (body, character and near-arm layers drawn
 * in the order `heroLayerPaths` gives) and the manifest that goes with it.
 * Only scales present in the body, the character and `layers` are made;
 * returns undefined when there are none. */
export async function flattenHeroSheets(options: {
  body: unknown;
  layers: Partial<Record<number, BodyLayers>>;
  characterJson: CharacterJson | Record<string, unknown>;
  characterSheets: ScaledSheet[];
}): Promise<{ manifest: HeroManifest; sheets: ScaledSheet[] } | undefined> {
  const { body, layers, characterJson, characterSheets } = options;
  const full = heroManifestFromBody(body, characterJson);
  const available = full.scales.filter(
    (scale) => layers[scale]?.sheet && characterSheets.some((sheet) => sheet.scale === scale),
  );
  if (!available.length) return undefined;
  const manifest = heroManifestFromBody(body, {
    ...characterJson,
    scales: Object.fromEntries(available.map((scale) => [sheetFile(scale), scale])),
  });
  const characterPath = 'character';
  const sheets: ScaledSheet[] = [];
  for (const scale of available) {
    const layer = layers[scale]!;
    const own = characterSheets.find((sheet) => sheet.scale === scale)!.png;
    const buffers = heroLayerPaths(body, scale, { path: characterPath, json: characterJson }).map(
      (path) => {
        if (path.startsWith(`characters/${characterPath}/`)) return own;
        if (path.includes('-front')) {
          if (!layer.front) bad(`body lists a near-arm layer at scale ${scale} that was not given`);
          return layer.front!;
        }
        return layer.sheet;
      },
    );
    const [bottom, ...above] = buffers;
    const png = await sharp(bottom!)
      .ensureAlpha()
      .composite(above.map((input) => ({ input, left: 0, top: 0 })))
      .png()
      .toBuffer();
    sheets.push({ scale, png });
  }
  return { manifest, sheets };
}

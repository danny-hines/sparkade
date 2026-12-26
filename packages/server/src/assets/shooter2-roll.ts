// A V2 vertical shooter's ship rolling: nine frames, level to upside down, all
// from one painting of the ship seen from straight above.
//
// 1. `rollGuide` cuts the ship out, makes it exactly symmetrical (its left half
//    mirrored) and gives it a rough solid shape: a round hull, round engine
//    pods, thin wings. That solid is turned about its long axis and drawn from
//    above at nine angles. The other half of a roll, and a roll the other way,
//    are these mirrored.
// 2. An image model paints over that board (pipeline/shooter2-prompts.ts).
// 3. `cutRollSheet` holds every painted frame against its guide's outline, and
//    `packRoll` lines the best sheet's frames up with their guides.
import sharp from 'sharp';
import {
  UnusablePaintingError,
  asWebp,
  boundsOf,
  cutFromGreen,
  lopsided,
  shapesOf,
} from './shooter2-raster';
import type { Raster } from './shooter2-raster';

const ANGLES = [0, 22.5, 45, 67.5, 90, 112.5, 135, 157.5, 180] as const;
export const ROLL_FRAME_COUNT = ANGLES.length;
/** The board: five poses over four, each in a cell this large. */
const CW = 512;
const CH = 768;
const COLS = 5;
export const ROLL_BOARD = { width: CW * COLS, height: CH * 2 } as const;
const SHIP_HEIGHT = 570;
const WIDEST = 452;
/** The hull's radius, as a part of the wingspan. */
const HULL = 0.075;
/** How tall the packed ship stands, in canvas pixels, at the size it is painted. */
const DRAWN_HEIGHT = 104;

export interface RollGuide {
  /** What the painter paints over (PNG). */
  board: Buffer;
  /** Each frame's outline, CW by CH, 1 inside. */
  outlines: Uint8Array[];
}

/** A painted ship, or why it cannot be one. The painting is asked for level
 * and symmetrical; one that is not would tilt or bend as it rolls. */
export async function cutShip(painting: Buffer): Promise<Raster> {
  const cut = await cutFromGreen(painting);
  const shapes = shapesOf(cut, 100, 2000);
  if (!shapes.length) throw new UnusablePaintingError('there is no ship in the picture');
  const largest = Math.max(...shapes.map(({ pixels }) => pixels.length));
  if (shapes.filter(({ pixels }) => pixels.length > largest * 0.2).length > 1)
    throw new UnusablePaintingError('there is more than one ship in the picture');
  const box = boundsOf(cut, 100)!;
  const w = box.right - box.left;
  const h = box.bottom - box.top;
  if (w < cut.w * 0.25 || h < cut.h * 0.25)
    throw new UnusablePaintingError('the ship is too small in its picture');
  if (w > h * 1.35) throw new UnusablePaintingError('the ship is much wider than it is long');
  const data = await sharp(cut.data, { raw: { width: cut.w, height: cut.h, channels: 4 } })
    .extract({ left: box.left, top: box.top, width: w, height: h })
    .raw()
    .toBuffer();
  const ship = { data, w, h };
  if (lopsided(ship) > 0.16) throw new UnusablePaintingError('the ship is not symmetrical');
  return ship;
}

/** The ship cut out alone, on nothing (PNG): what other paintings of it, and
 * the game's cover, are shown. */
export const shipPicture = ({ data, w, h }: Raster): Promise<Buffer> =>
  sharp(data, { raw: { width: w, height: h, channels: 4 } })
    .png()
    .toBuffer();

/** The ship as it stands in the hangar of the building screen, on nothing
 * (WebP). */
export const standingShip = ({ data, w, h }: Raster): Promise<Buffer> =>
  sharp(data, { raw: { width: w, height: h, channels: 4 } })
    .resize({ width: 440, height: 480, fit: 'inside', withoutEnlargement: true })
    .webp({ quality: 88, alphaQuality: 90 })
    .toBuffer();

export async function rollGuide(cut: Raster): Promise<RollGuide> {
  const sized = await sharp(cut.data, { raw: { width: cut.w, height: cut.h, channels: 4 } })
    .resize({ height: SHIP_HEIGHT, width: WIDEST, fit: 'inside' })
    .raw()
    .toBuffer({ resolveWithObject: true });
  // Mirror the left half over the right.
  const half = Math.floor(sized.info.width / 2);
  const W = half * 2;
  const H = sized.info.height;
  const ship = Buffer.alloc(W * H * 4);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < half; x++) {
      const from = (y * sized.info.width + x) * 4;
      sized.data.copy(ship, (y * W + x) * 4, from, from + 4);
      sized.data.copy(ship, (y * W + W - 1 - x) * 4, from, from + 4);
    }
  // The outline's own pixels hold a trace of the green, so the solid stops two
  // pixels short of them.
  const inside = new Uint8Array(W * H);
  for (let y = 2; y < H - 2; y++)
    for (let x = 2; x < W - 2; x++) {
      let on = 1;
      for (let dy = -2; dy <= 2 && on; dy++)
        for (let dx = -2; dx <= 2; dx++) if (ship[((y + dy) * W + x + dx) * 4 + 3]! < 200) on = 0;
      inside[y * W + x] = on;
    }
  const solid = (x: number, y: number) => inside[y * W + x] === 1;

  const hull = HULL * W;
  const podAt = findPods(W, H, half, hull, solid);
  const belly = bellyTones(ship, W, H);
  const radius = hullRadius(H, half, hull, solid);

  const distance = W * 2.4; // the camera's height over the ship: the raised wing looks larger
  const draw = (deg: number): Buffer => {
    const picture = Buffer.alloc(CW * CH * 4);
    const near = new Float32Array(CW * CH).fill(-1e9);
    const c = Math.cos((deg * Math.PI) / 180);
    const s = Math.sin((deg * Math.PI) / 180);
    const top = (CH - H) / 2;
    const plot = (
      dx: number,
      y: number,
      z: number,
      nx: number,
      nz: number,
      from: number,
      under: boolean,
    ) => {
      const up = -dx * s + z * c;
      const scale = distance / (distance - up);
      const X = Math.round(CW / 2 + (dx * c + z * s) * scale);
      const Y = Math.round(CH / 2 + (top + y - CH / 2) * scale);
      const lift = Math.max(-1, Math.min(1, up / (W * 0.4)));
      const light =
        (0.55 + 0.45 * Math.max(0, -nx * s + nz * c)) * (1 + 0.22 * lift) * (under ? 0.8 : 1);
      for (let oy = 0; oy < 2; oy++)
        for (let ox = 0; ox < 2; ox++) {
          const px = X + ox;
          const py = Y + oy;
          if (px < 0 || py < 0 || px >= CW || py >= CH) continue;
          const p = py * CW + px;
          if (up <= near[p]!) continue;
          near[p] = up;
          for (let q = 0; q < 3; q++)
            picture[p * 4 + q] = Math.min(255, (under ? belly[y]![q]! : ship[from + q]!) * light);
          picture[p * 4 + 3] = 255;
        }
    };
    for (let y = 0; y < H; y++) {
      const R = radius[y]!;
      for (let x = 0; x < W; x++) {
        if (!solid(x, y)) continue;
        const from = (y * W + x) * 4;
        const dx = x + 0.5 - half;
        const pod = podAt.get(y * W + Math.min(x, W - 1 - x));
        let r = 0;
        let off = dx;
        if (Math.abs(dx) < R) r = R;
        else if (pod) {
          r = (pod.to - pod.from) / 2;
          off = Math.abs(half - (pod.from + pod.to) / 2 - Math.abs(dx));
        }
        const bulge = r > 0 && Math.abs(off) < r ? Math.sqrt(r * r - off * off) : 0;
        const thick = Math.max(W * 0.011, bulge * 0.9);
        const round = bulge > W * 0.011;
        for (let z = -thick; z <= thick; z += 0.9) {
          const nx = round ? (pod && Math.abs(dx) >= R ? (dx > 0 ? off : -off) : dx) / r : 0;
          const nz = round ? z / (r * 0.9) : z > 0 ? 1 : -1;
          const l = Math.hypot(nx, nz) || 1;
          // A wing's edge is plain dark plating, not its trim stretched thin.
          const wall = !round && Math.abs(z) < thick - 0.9;
          plot(dx, y, z, nx / l, wall ? 0 : nz / l, from, z < 0 || wall);
        }
      }
    }
    return picture;
  };

  const frames = ANGLES.map(draw);
  const board = await sharp({
    create: { ...ROLL_BOARD, channels: 3, background: '#00ff00' },
  })
    .composite(
      frames.map((input, n) => ({
        input,
        raw: { width: CW, height: CH, channels: 4 as const },
        left: (n % COLS) * CW,
        top: Math.floor(n / COLS) * CH,
      })),
    )
    .png()
    .toBuffer();
  return {
    board,
    outlines: frames.map((frame) =>
      Uint8Array.from({ length: CW * CH }, (_, p) => (frame[p * 4 + 3]! > 128 ? 1 : 0)),
    ),
  };
}

type Run = { y: number; from: number; to: number; pod: boolean };

/** The engine pods: runs of a row beside the hull that are narrow and stack
 * straight down for a good way. By pixel, on the left half. */
function findPods(
  W: number,
  H: number,
  half: number,
  hull: number,
  solid: (x: number, y: number) => boolean,
): Map<number, Run> {
  const runs: Run[] = [];
  for (let y = 0; y < H; y++) {
    let from = -1;
    for (let x = 0; x <= half; x++) {
      const on = x < half - hull * 0.9 && solid(x, y);
      if (on && from < 0) from = x;
      if (!on && from >= 0) {
        runs.push({ y, from, to: x, pod: false });
        from = -1;
      }
    }
  }
  for (const run of runs) {
    const r = (run.to - run.from) / 2;
    if (r > hull * 1.6 || r < hull * 0.35) continue;
    const mid = (run.from + run.to) / 2;
    const stacked = runs.filter(
      (other) =>
        Math.abs(other.y - run.y) < hull * 1.6 &&
        (other.to - other.from) / 2 < hull * 1.6 &&
        Math.abs((other.from + other.to) / 2 - mid) < hull * 0.35,
    ).length;
    run.pod = stacked > hull * 1.7;
  }
  return new Map(
    runs
      .filter((run) => run.pod)
      .flatMap((run) =>
        Array.from({ length: run.to - run.from }, (_, i) => [run.y * W + run.from + i, run]),
      ),
  );
}

/** The plain colour of the ship's underside, by row: its middling tones,
 * smoothed along its length. */
function bellyTones(ship: Buffer, W: number, H: number): number[][] {
  const belly: number[][] = [];
  for (let y = 0; y < H; y++) {
    const tones: number[][] = [];
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4;
      const light = ship[i]! + ship[i + 1]! + ship[i + 2]!;
      if (ship[i + 3]! > 128 && light > 170)
        tones.push([light, ship[i]!, ship[i + 1]!, ship[i + 2]!]);
    }
    tones.sort((a, b) => a[0]! - b[0]!);
    belly.push(
      (tones[Math.floor(tones.length * 0.45)] ?? belly.at(-1) ?? [110, 110, 110]).slice(-3),
    );
  }
  for (let pass = 0; pass < 400; pass++)
    for (let y = 1; y < H - 1; y++)
      for (let q = 0; q < 3; q++)
        belly[y]![q] = (belly[y - 1]![q]! + belly[y]![q]! * 2 + belly[y + 1]![q]!) / 4;
  return belly;
}

/** The hull's radius along the ship: up to the first gap beside the centre,
 * never wider than the hull, and tapering no faster than a hull does (a row
 * where a strut joins the pods is not a wide hull). Behind its widest point it
 * only narrows, and its lines run smoothly: any step here would bend the
 * ship's long lines in the rolled frames. */
function hullRadius(
  H: number,
  half: number,
  hull: number,
  solid: (x: number, y: number) => boolean,
): number[] {
  const radius = Array.from({ length: H }, (_, y) => {
    let r = 0;
    while (r < half && solid(half - 1 - r, y)) r++;
    return Math.min(hull, r);
  });
  for (let y = 1; y < H; y++) radius[y] = Math.min(radius[y]!, radius[y - 1]! + 0.5);
  for (let y = H - 2; y >= 0; y--) radius[y] = Math.min(radius[y]!, radius[y + 1]! + 0.5);
  const widest = radius.reduce(
    (best, r, y) => (r >= radius[best]! && y > H * 0.3 && y < H * 0.65 ? y : best),
    Math.floor(H * 0.45),
  );
  for (let y = widest + 1; y < H; y++) radius[y] = Math.min(radius[y]!, radius[y - 1]!);
  for (let pass = 0; pass < 60; pass++)
    for (let y = 1; y < H - 1; y++)
      radius[y] = (radius[y - 1]! + radius[y]! * 2 + radius[y + 1]!) / 4;
  return radius;
}

interface Fit {
  score: number;
  dx: number;
  dy: number;
  mirror: boolean;
}
export interface RollSheet {
  frames: { data: Buffer; fit: Fit }[];
  /** How well the worst frame fits its guide, 0 to 1. */
  worst: number;
  mirrored: number;
}

/** How well a painted outline fits its guide (shared over covered), at the
 * small shift where it fits best. */
function fitTo(mask: Uint8Array, guide: Uint8Array, mirror: boolean): Fit {
  const at = (dx: number, dy: number, step: number) => {
    let both = 0;
    let any = 0;
    for (let y = 0; y < CH; y += step)
      for (let x = 0; x < CW; x += step) {
        const px = mirror ? CW - 1 - x + dx : x - dx;
        const py = y - dy;
        const a = px >= 0 && py >= 0 && px < CW && py < CH ? mask[py * CW + px]! : 0;
        const b = guide[y * CW + x]!;
        if (a && b) both++;
        if (a || b) any++;
      }
    return any ? both / any : 0;
  };
  let rough = { score: 0, dx: 0, dy: 0 };
  for (let dy = -24; dy <= 24; dy += 6)
    for (let dx = -48; dx <= 48; dx += 6) {
      const score = at(dx, dy, 6);
      if (score > rough.score) rough = { score, dx, dy };
    }
  let best = { ...rough, score: 0 };
  for (let dy = rough.dy - 5; dy <= rough.dy + 5; dy++)
    for (let dx = rough.dx - 5; dx <= rough.dx + 5; dx++) {
      const score = at(dx, dy, 4);
      if (score > best.score) best = { score, dx, dy };
    }
  return { ...best, mirror };
}

/** The nine ships of a painted sheet, each held against its guide as painted
 * and mirrored (a painter sometimes draws the ship leaning the other way: the
 * mirror image is then the right frame). */
export async function cutRollSheet(painting: Buffer, guide: RollGuide): Promise<RollSheet> {
  const sheet = await cutFromGreen(painting);
  if (sheet.w !== ROLL_BOARD.width || sheet.h !== ROLL_BOARD.height)
    throw new UnusablePaintingError(`the roll sheet is ${sheet.w}x${sheet.h}`);
  const cells = guide.outlines.map(() => ({
    data: Buffer.alloc(CW * CH * 4),
    mask: new Uint8Array(CW * CH),
    pixels: 0,
  }));
  for (const shape of shapesOf(sheet, 100, 400)) {
    const col = Math.min(COLS - 1, Math.floor(shape.x / CW));
    const row = Math.min(1, Math.floor(shape.y / CH));
    const cell = cells[row * COLS + col];
    if (!cell) continue;
    for (const p of shape.pixels) {
      const x = (p % sheet.w) - col * CW;
      const y = Math.floor(p / sheet.w) - row * CH;
      if (x < 0 || y < 0 || x >= CW || y >= CH) continue;
      sheet.data.copy(cell.data, (y * CW + x) * 4, p * 4, p * 4 + 4);
      cell.mask[y * CW + x] = 1;
      cell.pixels++;
    }
  }
  if (cells.some(({ pixels }) => pixels < 2000))
    throw new UnusablePaintingError('a frame of the roll is missing');
  const frames = cells.map(({ data, mask }, n) => {
    const plain = fitTo(mask, guide.outlines[n]!, false);
    // Level and upside-down frames are symmetrical: never mirrored.
    if (n % (ROLL_FRAME_COUNT - 1) === 0) return { data, fit: plain };
    const mirrored = fitTo(mask, guide.outlines[n]!, true);
    return { data, fit: mirrored.score > plain.score + 0.02 ? mirrored : plain };
  });
  return {
    frames,
    worst: Math.min(...frames.map(({ fit }) => fit.score)),
    mirrored: frames.filter(({ fit }) => fit.mirror).length,
  };
}

/** Below this a frame is not the pose it stands for. */
export const ROLL_FIT = 0.55;

/** The better of the sheets that were painted: of those whose every frame is
 * the pose it stands for, the one with the fewest mirrored, then the one whose
 * worst frame fits best. Null for none. */
export function bestRollSheet<T extends Pick<RollSheet, 'worst' | 'mirrored'>>(
  sheets: readonly T[],
): T | null {
  const cost = (sheet: T) => sheet.mirrored + (sheet.worst < ROLL_FIT ? 9 : 0);
  return [...sheets].sort((a, b) => cost(a) - cost(b) || b.worst - a.worst)[0] ?? null;
}

/** The frames in one row, each lined up with its guide (WebP). */
export async function packRoll(
  sheet: RollSheet,
  guide: RollGuide,
): Promise<{ webp: Buffer; frameWidth: number; frameHeight: number }> {
  const level = guide.outlines[0]!;
  const rows = Array.from({ length: CH }, (_, y) => y).filter((y) =>
    level.subarray(y * CW, y * CW + CW).includes(1),
  );
  const scale = DRAWN_HEIGHT / (rows.at(-1)! - rows[0]! + 1);
  const w = Math.round((CW * scale) / 2) * 2;
  const h = Math.round((CH * scale) / 2) * 2;
  const strip = Buffer.alloc(w * ROLL_FRAME_COUNT * h * 4);
  await Promise.all(
    sheet.frames.map(async ({ data, fit: { mirror, dx, dy } }, n) => {
      const placed = Buffer.alloc(CW * CH * 4);
      for (let y = 0; y < CH; y++)
        for (let x = 0; x < CW; x++) {
          const px = mirror ? CW - 1 - x + dx : x - dx;
          const py = y - dy;
          if (px < 0 || py < 0 || px >= CW || py >= CH) continue;
          data.copy(placed, (y * CW + x) * 4, (py * CW + px) * 4, (py * CW + px) * 4 + 4);
        }
      const small = await sharp(placed, { raw: { width: CW, height: CH, channels: 4 } })
        .resize(w, h, { fit: 'fill', kernel: 'lanczos3' })
        .raw()
        .toBuffer();
      for (let y = 0; y < h; y++)
        small.copy(strip, (y * w * ROLL_FRAME_COUNT + n * w) * 4, y * w * 4, (y + 1) * w * 4);
    }),
  );
  const webp = await asWebp({ data: strip, w: w * ROLL_FRAME_COUNT, h });
  return { webp, frameWidth: w, frameHeight: h };
}

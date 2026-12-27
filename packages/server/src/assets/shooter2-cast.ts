// A V2 vertical shooter's enemies, pickups, shots, blasts and boss, cut out of
// their painted sheets and packed as the game loads them.
//
// Two of a kind is enough to know what a sheet must hold: every cell filled,
// each craft symmetrical. A sheet that is not can be painted again; what still
// cannot be had is stood in for (a fleet by the first one, an effect by a drawn
// one), so one bad picture never costs the game.
import sharp from 'sharp';
import type { Shooter2ArtManifest } from '@sparkade/shared';
import {
  UnusablePaintingError,
  asWebp,
  boundsOf,
  cutCells,
  cutFromGreen,
  drawn,
  lightFromBlack,
  lopsided,
  packAtlas,
  type Box,
  type Raster,
} from './shooter2-raster';

/** Canvas pixels to a world unit. */
const SCALE = 2;
/** Drawn sizes in world units, before the game's own craft size: the side of a
 * square as large as the box around the craft, so a wide one and a long one of
 * the same kind come out equally big. */
const CRAFT = {
  popcorn: 33,
  weaver: 37,
  tank: 53,
  turret: 46,
  kamikaze: 39,
  pod: 34,
  minelayer: 48,
  lancer: 50,
} as const;
export type Shooter2Craft = keyof typeof CRAFT;
export const BASE_FIVE = ['popcorn', 'weaver', 'tank', 'turret', 'kamikaze'] as const;
export type Shooter2Newcomer = 'minelayer' | 'lancer';
const PICKUPS = { spread: 26, rapid: 26, shield: 26, bomb: 26, missile: 11 } as const;
const GLOWS = { bolt: 9, drop: 12, wave: 46, shot: 18, heavy: 28, flame: 13 } as const;
const BLAST = 84;
const BLAST_FRAMES = 8;
const BOSS_W = 218;
const MINE = 25;
/** Lightning runs the whole height of the screen and a little past it. */
const STRIKE_H = 316;
const WISP_W = 180;
const ATLAS_WIDTH = 1024;

/** The size each sheet is painted at. */
export const SHEET_SIZES = {
  fleet: { width: 2304, height: 1536 },
  pickups: { width: 1536, height: 1024 },
  glows: { width: 1536, height: 1024 },
  blast: { width: 2048, height: 1024 },
  mine: { width: 1024, height: 1024 },
  lightning: { width: 1536, height: 2048 },
  wisps: { width: 2048, height: 1536 },
  boss: { width: 2048, height: 1280 },
} as const;
export type Shooter2Sheet = keyof typeof SHEET_SIZES;

export type CastPictures = Record<string, Raster>;

const filled = (cells: (Raster | null)[], names: readonly string[], what: string): Raster[] =>
  names.map((name, n) => {
    const cell = cells[n];
    if (!cell) throw new UnusablePaintingError(`${what} has no ${name}`);
    return cell;
  });

/** A sheet of six craft: the usual five, then `sixth`. A later level's five
 * are kept under its name (`level2/tank`) and stand in for the usual ones. */
export async function cutFleet(
  painting: Buffer,
  sixth: Shooter2Craft,
  level?: 'level2' | 'level3',
  /** Seen from the side, nothing is the same on both sides of its middle. */
  { symmetrical = true }: { symmetrical?: boolean } = {},
): Promise<CastPictures> {
  const names = [...BASE_FIVE, sixth] as Shooter2Craft[];
  const sheet = await cutFromGreen(painting);
  const cells = filled(cutCells(sheet, 3, 2, { solid: 100, least: 200 }), names, 'the fleet');
  const pictures: CastPictures = {};
  for (const [n, craft] of names.entries()) {
    const cell = cells[n]!;
    if (cell.w < sheet.w * 0.05 || cell.h < sheet.h * 0.05)
      throw new UnusablePaintingError(`the ${craft} is only a speck`);
    if (cell.w > sheet.w * 0.45 || cell.h > sheet.h * 0.65)
      throw new UnusablePaintingError(`the ${craft} runs into its neighbours`);
    if (symmetrical && lopsided(cell) > 0.3)
      throw new UnusablePaintingError(`the ${craft} is not symmetrical`);
    const wide = Math.sqrt(cell.w / cell.h);
    pictures[level && n < BASE_FIVE.length ? `${level}/${craft}` : craft] = await drawn(
      cell,
      CRAFT[craft] * wide * SCALE,
    );
  }
  return pictures;
}

const cutSix =
  (
    sizes: Readonly<Record<string, number>>,
    solid: number,
    open: (picture: Buffer) => Promise<Raster>,
  ) =>
  async (painting: Buffer): Promise<CastPictures> => {
    const names = Object.keys(sizes);
    const cells = filled(
      cutCells(await open(painting), 3, 2, { solid, least: 200 }),
      names,
      'the sheet',
    );
    return Object.fromEntries(
      await Promise.all(
        names.map(async (name, n) => [name, await drawn(cells[n]!, sizes[name]! * SCALE)] as const),
      ),
    );
  };
export const cutPickups = cutSix(PICKUPS, 100, cutFromGreen);
export const cutGlows = cutSix(GLOWS, 24, lightFromBlack);

/** A blast keeps its cells whole, so it grows and breaks up around one middle. */
export async function cutBlast(painting: Buffer): Promise<CastPictures> {
  const sheet = await lightFromBlack(painting);
  const side = Math.floor(sheet.w / 4);
  const tall = Math.floor(sheet.h / 2);
  const pictures: CastPictures = {};
  for (let n = 0; n < BLAST_FRAMES; n++) {
    const left = (n % 4) * side;
    const top = Math.floor(n / 4) * tall;
    pictures[`blast${n}`] = await drawn(sheet, BLAST * SCALE, {
      left,
      top,
      right: left + side,
      bottom: top + tall,
    });
  }
  // A fireball in the third frame, next to nothing in the last.
  const solid = (raster: Raster) => {
    let sum = 0;
    for (let p = 3; p < raster.data.length; p += 4) sum += raster.data[p]!;
    return sum / (raster.w * raster.h * 255);
  };
  if (solid(pictures.blast2!) < 0.08 || solid(pictures.blast7!) > solid(pictures.blast2!))
    throw new UnusablePaintingError('the frames are not an explosion');
  return pictures;
}

export async function cutMine(painting: Buffer): Promise<CastPictures> {
  const sheet = await cutFromGreen(painting);
  const [mine] = cutCells(sheet, 1, 1, { solid: 100, least: 2000 });
  if (!mine) throw new UnusablePaintingError('there is no mine in the picture');
  if (Math.abs(mine.w / mine.h - 1) > 0.25)
    throw new UnusablePaintingError('the mine is not round');
  return { mine: await drawn(mine, MINE * SCALE) };
}

export async function cutLightning(painting: Buffer): Promise<CastPictures> {
  const sheet = await lightFromBlack(painting);
  const bolts = cutCells(sheet, 3, 1, { solid: 24, least: 4000, wholeHeight: true });
  const pictures: CastPictures = {};
  for (const [n, bolt] of filled(
    bolts,
    ['first bolt', 'second bolt', 'third bolt'],
    'the sheet',
  ).entries()) {
    if (bolt.w > sheet.w * 0.45) throw new UnusablePaintingError('the bolts run into each other');
    pictures[`strike${n}`] = await drawn(bolt, (bolt.w * STRIKE_H * SCALE) / bolt.h);
  }
  return pictures;
}

export async function cutWisps(painting: Buffer): Promise<CastPictures> {
  const sheet = await lightFromBlack(painting);
  const half = Math.floor(sheet.h / 2);
  const pictures: CastPictures = {};
  for (const n of [0, 1]) {
    const box = { left: 0, top: n * half, right: sheet.w, bottom: (n + 1) * half };
    // Soft all through, so half the pixels do.
    pictures[`wisp${n}`] = await drawn(sheet, WISP_W * SCALE, box);
  }
  return pictures;
}

/** The strongest colour in a glow, as bright as it gets. */
function lightOf({ data }: Raster): string {
  const sum = [0, 0, 0];
  for (let p = 0; p < data.length; p += 4) {
    const top = Math.max(data[p]!, data[p + 1]!, data[p + 2]!);
    const strong = top - Math.min(data[p]!, data[p + 1]!, data[p + 2]!);
    for (let c = 0; c < 3; c++) sum[c]! += data[p + c]! * strong * (data[p + 3]! / 255);
  }
  const top = Math.max(...sum);
  if (!top) return '#ffffff';
  const hex = (v: number) =>
    Math.round((v / top) * 255)
      .toString(16)
      .padStart(2, '0');
  return `#${sum.map(hex).join('')}`;
}

export async function packCast(
  pictures: CastPictures,
): Promise<{ webp: Buffer; cast: Shooter2ArtManifest['cast'] }> {
  const { webp, frames } = await packAtlas(pictures, ATLAS_WIDTH);
  return {
    webp,
    cast: { frames, glow: { enemy: lightOf(pictures.shot!), player: lightOf(pictures.drop!) } },
  };
}

/** The whole boss, checked: one great ship, symmetrical when seen from above. */
export async function cutBoss(
  painting: Buffer,
  { symmetrical = true }: { symmetrical?: boolean } = {},
): Promise<Raster> {
  const sheet = await cutFromGreen(painting);
  const box = boundsOf(sheet, 100);
  if (!box) throw new UnusablePaintingError('there is no flagship in the picture');
  const w = box.right - box.left;
  const h = box.bottom - box.top;
  if (w < sheet.w * 0.55) throw new UnusablePaintingError('the flagship is too small');
  if (h > w) throw new UnusablePaintingError('the flagship is longer than it is wide');
  const alone = await sharp(sheet.data, { raw: { width: sheet.w, height: sheet.h, channels: 4 } })
    .extract({ left: box.left, top: box.top, width: w, height: h })
    .raw()
    .toBuffer();
  if (symmetrical && lopsided({ data: alone, w, h }) > 0.2)
    throw new UnusablePaintingError('the flagship is not symmetrical');
  return sheet;
}

/** A painting over the whole boss: usable when it is still that ship, in the
 * same place. */
export async function cutWreck(painting: Buffer, whole: Raster): Promise<Raster> {
  const sheet = await cutFromGreen(painting);
  if (sheet.w !== whole.w || sheet.h !== whole.h)
    throw new UnusablePaintingError('the wreck is painted at another size');
  let both = 0;
  let any = 0;
  for (let p = 3; p < sheet.data.length; p += 16) {
    const a = sheet.data[p]! > 100;
    const b = whole.data[p]! > 100;
    if (a && b) both++;
    if (a || b) any++;
  }
  if (!any || both / any < 0.6) throw new UnusablePaintingError('the wreck is not the same ship');
  return sheet;
}

/** The brightest, strongest-coloured round patch of a boss, its power core, of
 * those whose middle `may` be it. */
function coreOf(whole: Raster, may: { x: [number, number]; y: [number, number] }) {
  const r = Math.round(whole.w * 0.03);
  let best = -1;
  let core = { x: whole.w / 2, y: Math.round(whole.h / 2) };
  const step = may.x[0] === may.x[1] ? 1 : 2;
  for (let cy = Math.max(r, may.y[0]); cy < Math.min(whole.h - r, may.y[1]); cy += step)
    for (let cx = Math.max(r, may.x[0]); cx <= Math.min(whole.w - r - 1, may.x[1]); cx += step) {
      let sum = 0;
      for (let dy = -r; dy <= r; dy++)
        for (let dx = -r; dx <= r; dx++) {
          const p = ((cy + dy) * whole.w + cx + dx) * 4;
          if (whole.data[p + 3]! < 100) continue;
          const [a, b, c] = [whole.data[p]!, whole.data[p + 1]!, whole.data[p + 2]!];
          sum += Math.max(a, b, c) * 2 - Math.min(a, b, c);
        }
      if (sum > best) {
        best = sum;
        core = { x: cx, y: cy };
      }
    }
  return core;
}

/** The size of a boss seen from the side: as wide as the screen allows beside
 * the player, and no taller than leaves room above and below it. */
const SIDE_BOSS = { w: 212, h: 150 } as const;

/** The stages of a boss seen from the side, whole first, in one common box. */
export async function packSideBoss(
  stages: readonly Raster[],
): Promise<{ webps: Buffer[]; boss: Shooter2ArtManifest['boss'] }> {
  const boxes = stages.map((stage) => boundsOf(stage, 100)!);
  const box: Box = {
    left: Math.min(...boxes.map((b) => b.left)),
    right: Math.max(...boxes.map((b) => b.right)),
    top: Math.min(...boxes.map((b) => b.top)),
    bottom: Math.max(...boxes.map((b) => b.bottom)),
  };
  const shape = (box.right - box.left) / (box.bottom - box.top);
  const wide = Math.min(SIDE_BOSS.w, SIDE_BOSS.h * shape) * SCALE;
  const small = await Promise.all(stages.map((stage) => drawn(stage, wide, box)));
  const whole = small[0]!;
  const part = (size: number, from: number, to: number): [number, number] => [
    Math.round(size * from),
    Math.round(size * to),
  ];
  return {
    webps: await Promise.all(small.map(asWebp)),
    boss: {
      w: whole.w,
      h: whole.h,
      core: coreOf(whole, { x: part(whole.w, 0.1, 0.72), y: part(whole.h, 0.2, 0.8) }),
      stages: stages.length,
    },
  };
}

/** The boss's stages, whole first, cut to one common box about the painting's
 * middle line, with its power core found on that line. */
export async function packBoss(
  stages: readonly Raster[],
): Promise<{ webps: Buffer[]; boss: Shooter2ArtManifest['boss'] }> {
  const middle = stages[0]!.w / 2;
  const boxes = stages.map((stage) => boundsOf(stage, 100)!);
  const side = Math.max(...boxes.map((box) => Math.max(middle - box.left, box.right - middle)));
  const box: Box = {
    left: Math.max(0, Math.floor(middle - side)),
    right: Math.min(stages[0]!.w, Math.ceil(middle + side)),
    top: Math.min(...boxes.map((b) => b.top)),
    bottom: Math.max(...boxes.map((b) => b.bottom)),
  };
  const small = await Promise.all(stages.map((stage) => drawn(stage, BOSS_W * SCALE, box)));
  const [whole] = small as [Raster];
  const middleX = whole.w / 2;
  const core = coreOf(whole, { x: [middleX, middleX], y: [0, whole.h] });
  return {
    webps: await Promise.all(small.map(asWebp)),
    boss: { w: whole.w, h: whole.h, core, stages: stages.length },
  };
}

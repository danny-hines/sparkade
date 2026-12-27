// The player's ship in a V2 horizontal shooter: one painted picture in profile,
// nose to the right, tilted a little by the game as it climbs and dives.
import { flatCopy } from '../shooter/cast';
import { STRIP_SCALE } from './strip';

/** How long a ship of size 1 is, in world units. */
export const SIDE_SHIP_LENGTH = 63;
/** The most a ship may take of the caves' height, whatever its shape. */
export const SIDE_SHIP_TALLEST = 30;

export interface SideShip {
  image: CanvasImageSource;
  /** Of the picture, in pixels. */
  width: number;
  height: number;
}
interface Point {
  x: number;
  y: number;
}

/** What the picture's own outline says of it, in parts of its width and height
 * from its middle: points of its hull that must stay clear of rock, where its
 * shots leave it and where its flame does. */
export interface ShipOutline {
  hull: Point[];
  nose: Point;
  stern: Point;
}

const OPAQUE = 110;

export function shipOutline(rgba: Uint8ClampedArray, width: number, height: number): ShipOutline {
  /** Top and bottom of what is painted in a column, or null. */
  const span = (x: number): [number, number] | null => {
    let top = -1;
    let bottom = -1;
    for (let y = 0; y < height; y++) {
      if (rgba[(y * width + x) * 4 + 3]! < OPAQUE) continue;
      if (top < 0) top = y;
      bottom = y;
    }
    return top < 0 ? null : [top, bottom];
  };
  const spans = Array.from({ length: width }, (_, x) => span(x));
  const first = Math.max(
    0,
    spans.findIndex((s) => s !== null),
  );
  let last = width - 1;
  while (last > first && !spans[last]) last--;
  const part = (x: number, y: number): Point => ({
    x: (x + 0.5) / width - 0.5,
    y: (y + 0.5) / height - 0.5,
  });
  const hull: Point[] = [];
  // The body, not the fins: a little inside the outline, and at each place no
  // further out than its neighbours are on both sides.
  const places = [0.06, 0.2, 0.36, 0.52, 0.68, 0.84, 0.95];
  const near = Math.max(1, Math.round(width * 0.09));
  for (const place of places) {
    const x = Math.round(first + (last - first) * place);
    const around = [x - near, x, x + near]
      .map((at) => spans[Math.max(first, Math.min(last, at))])
      .filter((s): s is [number, number] => s !== null);
    if (!around.length) continue;
    const top = Math.max(...around.map((s) => s[0]));
    const bottom = Math.min(...around.map((s) => s[1]));
    if (bottom <= top) hull.push(part(x, (top + bottom) / 2));
    else {
      const inset = (bottom - top) * 0.14;
      hull.push(part(x, top + inset), part(x, bottom - inset));
    }
  }
  const tip = spans.slice(Math.max(first, last - Math.max(1, Math.round(width * 0.04))), last + 1);
  const seen = tip.filter((s): s is [number, number] => s !== null);
  const noseY = seen.reduce((sum, s) => sum + (s[0] + s[1]) / 2, 0) / Math.max(1, seen.length);
  return {
    hull,
    nose: part(last, seen.length ? noseY : height / 2),
    stern: part(...sternOf(rgba, width, height)),
  };
}

/** Where the body ends at the back. A tail fin often reaches further back than
 * the engines do, so this is not the picture's own left edge: the body is
 * around its longest rows, and ends where those begin. */
function sternOf(rgba: Uint8ClampedArray, width: number, height: number): [number, number] {
  const rows = Array.from({ length: height }, (_, y) => {
    let first = -1;
    let count = 0;
    for (let x = 0; x < width; x++) {
      if (rgba[(y * width + x) * 4 + 3]! < OPAQUE) continue;
      if (first < 0) first = x;
      count++;
    }
    return { y, first, count };
  });
  const longest = Math.max(...rows.map((row) => row.count));
  if (longest <= 0) return [0, height / 2];
  const body = rows.filter((row) => row.count >= longest * 0.86);
  const firsts = body.map((row) => row.first).sort((a, b) => a - b);
  return [
    firsts[Math.floor(firsts.length / 4)]!,
    body.reduce((sum, row) => sum + row.y, 0) / body.length,
  ];
}

export class PlayerShip {
  /** Drawn size in world units. */
  readonly w: number;
  readonly h: number;
  readonly hull: readonly Point[];
  readonly nose: Point;
  readonly stern: Point;
  /** What a shot must touch: the hull along its middle. */
  readonly hurt: { w: number; h: number };
  private picture: HTMLCanvasElement;
  private white: HTMLCanvasElement;
  private light: HTMLCanvasElement;

  constructor(ship: SideShip, size: number, glow: string) {
    const long = SIDE_SHIP_LENGTH * size;
    const fit = Math.min(1, (SIDE_SHIP_TALLEST * size) / ((long * ship.height) / ship.width));
    const w = Math.round((long * fit * STRIP_SCALE) / 2) * 2;
    const h = Math.max(2, Math.round((w * ship.height) / ship.width / 2) * 2);
    this.w = w / STRIP_SCALE;
    this.h = h / STRIP_SCALE;
    this.picture = document.createElement('canvas');
    this.picture.width = w;
    this.picture.height = h;
    const ctx = this.picture.getContext('2d')!;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(ship.image, 0, 0, w, h);
    this.white = flatCopy(this.picture, w, h, 1, '#ffffff');
    this.light = flatCopy(this.picture, w, h, 1, glow);
    const outline = shipOutline(ctx.getImageData(0, 0, w, h).data, w, h);
    const units = ({ x, y }: Point): Point => ({ x: x * this.w, y: y * this.h });
    this.hull = outline.hull.map(units);
    this.nose = units(outline.nose);
    this.stern = units(outline.stern);
    this.hurt = { w: this.w * 0.52, h: Math.max(6, this.h * 0.34) };
  }

  /** `look` is the picture itself, all white (a hit) or its shield's light. */
  draw(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    tilt: number,
    look: 'ship' | 'white' | 'light' = 'ship',
    grow = 1,
  ): void {
    const image = look === 'ship' ? this.picture : look === 'white' ? this.white : this.light;
    const round = (v: number) => Math.round(v * STRIP_SCALE) / STRIP_SCALE;
    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.translate(round(x), round(y));
    if (tilt) ctx.rotate(tilt);
    if (grow !== 1) ctx.scale(grow, grow);
    ctx.drawImage(image, -this.w / 2, -this.h / 2, this.w, this.h);
    ctx.restore();
  }
}

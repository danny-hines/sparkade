// What stands along the test track and tells of the game: boards beside it, and
// at the end the workshop's doors across it, with race 1 behind them. Both are
// built of the workshop's own beams, posts and doors.
import { drawText, textWidth, wrapText } from '@sparkade/engine';
import type { Land } from '../racing2/land';
import type { Place } from '../racing2/mesh';
import type { Prop } from '../racing2/parts';
import type { TestTrackArt } from './art';
import type { RaceMap } from './course';
import type { Thing, TrackScene } from './scene';

const canvasOf = (width: number, height: number) => {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const g = canvas.getContext('2d')!;
  g.imageSmoothingQuality = 'high';
  return { canvas, g };
};
const part = (
  g: CanvasRenderingContext2D,
  { signs, parts }: TestTrackArt,
  name: keyof TestTrackArt['parts'],
  x: number,
  y: number,
  w: number,
  h: number,
) => {
  const [sx, sy, sw, sh] = parts[name];
  g.drawImage(signs, sx, sy, sw, sh, x, y, w, h);
};
/** Letters with a dark shadow, their middle at `x`. */
const say = (
  g: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  scale: number,
  color: string,
) => {
  drawText(g, text, x + scale * 0.6, y + scale * 0.6, '#02060f', { scale, align: 'center' });
  drawText(g, text, x, y, color, { scale, align: 'center' });
};

// ------------------------------------------------------- boards beside the track

/** The lit part of a board, which is all that differs between them. */
const FACE = { w: 940, h: 372 };
const BOARD = { w: 1024, h: 768 };
const SIZE = { w: 18, h: 13.5 };
/** Its feet are this far below the track, where the land is. */
const SUNK = 2.9;
/** Hung over the track, only its face with the beams is there, this large and
 * this high up. */
const HUNG = { w: 10.4, h: 5.2, y: 5.1, part: 512 / 768 } as const;
const BLUE = '#7fb4ff';
const GOLD = '#ffd45e';

export type Draw = (g: CanvasRenderingContext2D, w: number, h: number) => void;

const largest = (text: string, room: number, most: number): number => {
  let scale = most;
  while (scale > 2 && textWidth(text, scale) > room) scale--;
  return scale;
};
/** A name in one or two lines, as large as fits. */
function named(
  g: CanvasRenderingContext2D,
  name: string,
  x: number,
  y: number,
  w: number,
  most: number,
) {
  const words = name.toUpperCase();
  for (let scale = most; scale >= 3; scale--) {
    const lines = wrapText(words, Math.floor(w / scale));
    if (lines.length > 2 || lines.some((line) => textWidth(line, scale) > w)) continue;
    lines.forEach((line, n) =>
      say(g, line, x, y + (n - (lines.length - 1) / 2) * scale * 10 - scale * 4, scale, GOLD),
    );
    return;
  }
  say(g, words.slice(0, Math.floor(w / 24)), x, y - 12, 3, GOLD);
}
export function drawMap(
  g: CanvasRenderingContext2D,
  map: RaceMap,
  x: number,
  y: number,
  half: number,
  line: number,
  color: string,
): void {
  g.beginPath();
  for (const [px, py] of map) g.lineTo(x + px * half, y + py * half);
  g.closePath();
  g.lineJoin = 'round';
  g.lineWidth = line;
  g.strokeStyle = color;
  g.stroke();
}

export const FACES = {
  title:
    (title: string): Draw =>
    (g, w, h) => {
      say(g, 'NOW MAKING', w / 2, 46, 5, BLUE);
      named(g, title, w / 2, h * 0.6, w - 90, 11);
    },
  rivals:
    (rivals: readonly { name: string; color: string }[]): Draw =>
    (g, w) => {
      say(g, 'YOUR RIVALS', w / 2, 24, 5, BLUE);
      rivals.slice(0, 4).forEach(({ name, color }, n) => {
        const y = 92 + n * 66;
        g.fillStyle = '#ffffff';
        g.fillRect(100, y - 4, 52, 48);
        g.fillStyle = color;
        g.fillRect(104, y, 44, 40);
        const words = name.toUpperCase();
        drawText(g, words, 186, y + 2, '#ffffff', { scale: largest(words, w - 230, 5) });
      });
    },
  race:
    (level: number, name: string, map: RaceMap | null): Draw =>
    (g, w, h) => {
      const x = map ? w * 0.64 : w / 2;
      say(g, `RACE ${level}`, x, 62, 6, BLUE);
      named(g, name, x, h * 0.6, map ? w * 0.6 : w - 90, 8);
      if (map) drawMap(g, map, w * 0.18, h / 2, 118, 14, '#ffffff');
    },
  picture:
    (picture: CanvasImageSource, wide: number, tall: number, words: string, up = 0.5): Draw =>
    (g, w, h) => {
      const k = Math.max(w / wide, h / tall);
      g.drawImage(picture, (w - wide * k) / 2, (h - tall * k) * up, wide * k, tall * k);
      g.fillStyle = 'rgba(4,10,24,0.62)';
      g.fillRect(0, h - 66, w, 66);
      const text = words.toUpperCase();
      const scale = largest(text, w - 40, 5);
      say(g, text, w / 2, h - 33 - scale * 4, scale, '#ffffff');
    },
};

/** A board with its frame, drawn once: 1024 x 512 dots for 4 by 3. */
export function boardPicture(art: TestTrackArt, draw: Draw): HTMLCanvasElement {
  const { canvas, g } = canvasOf(1024, 512);
  g.scale(1, 512 / BOARD.h);
  const [x, y] = [(BOARD.w - FACE.w) / 2, 62];
  for (const left of [96, BOARD.w - 96 - 168]) part(g, art, 'post', left, 470, 168, 298);
  g.save();
  g.beginPath();
  g.rect(x, y, FACE.w, FACE.h);
  g.clip();
  g.fillStyle = '#07132b';
  g.fillRect(x, y, FACE.w, FACE.h);
  g.translate(x, y);
  draw(g, FACE.w, FACE.h);
  g.restore();
  g.fillStyle = '#1c2f6d';
  for (const left of [8, BOARD.w - 48]) g.fillRect(left, y - 10, 40, FACE.h + 20);
  part(g, art, 'beam', 0, 0, BOARD.w, 86);
  part(g, art, 'beam', 0, y + FACE.h - 20, BOARD.w, 86);
  return canvas;
}

export class Board implements Thing {
  /** How far it has come up out of the ground, 0 to 1. */
  up = 0;
  private middle: Place;
  private corners: Parameters<TrackScene['quad']>[1];
  constructor(
    readonly s: number,
    readonly picture: WebGLTexture,
    private land: Land,
    /** How far from the middle of the track its middle is. Between walls there
     * is no room beside it: it comes down from the ceiling (`null`). */
    private x: number | null,
  ) {
    const { w, h } = x === null ? HUNG : SIZE;
    const [a, b] = [-w / 2, w / 2].map((at) => land.at(s, (x ?? 0) + at, 0)) as [Place, Place];
    const y = Math.min(a.y, b.y) + (x === null ? HUNG.y : -SUNK);
    this.middle = { x: (a.x + b.x) / 2, y, z: (a.z + b.z) / 2 };
    this.corners = [
      [a.x, y, a.z],
      [b.x, y, b.z],
      [a.x, y + h, a.z],
      [b.x, y + h, b.z],
    ];
  }
  at(): Place {
    return this.middle;
  }
  draw(scene: TrackScene): void {
    const hung = this.x === null;
    const low = (1 - this.up) * (hung ? HUNG.h + 2 : -SIZE.h);
    const [a, b, c, d] = this.corners;
    const at = ([x, y, z]: typeof a) => [x, y + low, z] as const;
    scene.quad(
      this.picture,
      [at(a), at(b), at(c), at(d)],
      [0.001, 0.002, 0.999, hung ? HUNG.part : 0.998],
    );
  }
  /** Whether a thing would stand in front of it, seen on the way to it. */
  hides(prop: Prop): boolean {
    if (this.x === null) return false;
    for (let k = 0; k < 12; k++) {
      const p = this.land.at(this.s + 6 - k * 5.5, this.x * (k > 6 ? 0.85 : 1), 0);
      if (Math.hypot(p.x - prop.x, p.z - prop.z) < 10 + prop.size / 2) return true;
    }
    return false;
  }
}
/** Where a board stands on a track this wide. */
export const beside = (half: number): number => half + 10.5;

// --------------------------------------------------------- the doors at the end

/** The frame, in its own dots, and the opening in it. */
const GATE = { w: 740, h: 900 };
const GAP = { x: 74, y: 226, w: 592, h: 674 };

/** The frame round the doors, with the light of race 1 in it. */
export function gatePicture(art: TestTrackArt): HTMLCanvasElement {
  const { canvas, g } = canvasOf(512, 1024);
  g.scale(512 / GATE.w, 1024 / GATE.h);
  const light = g.createLinearGradient(0, GAP.y, 0, GATE.h);
  light.addColorStop(0, '#ffe9a8');
  light.addColorStop(0.6, '#fff8dd');
  light.addColorStop(1, '#ffd977');
  g.fillStyle = light;
  g.fillRect(GAP.x - 4, GAP.y - 10, GAP.w + 8, GAP.h + 10);
  for (const x of [0, GATE.w - 84]) for (const y of [180, 540]) part(g, art, 'post', x, y, 84, 362);
  g.fillStyle = '#07132b';
  g.fillRect(24, 40, GATE.w - 48, 160);
  say(g, 'RACE 1', GATE.w / 2, 78, 11, GOLD);
  part(g, art, 'beam', 0, 0, GATE.w, 62);
  part(g, art, 'beam', 0, 176, GATE.w, 62);
  return canvas;
}
/** The two leaves, side by side. */
export function doorsPicture(art: TestTrackArt): HTMLCanvasElement {
  const { canvas, g } = canvasOf(512, 512);
  part(g, art, 'doors', 0, 0, 512, 512);
  return canvas;
}

export class Gate {
  /** 0 shut, 1 wide open: the leaves swing towards the player. */
  open = 0;
  private place: Place;
  private f: { fx: number; fz: number; rx: number; rz: number };
  private k: number;
  readonly things: readonly Thing[];

  constructor(
    readonly s: number,
    land: Land,
    half: number,
    gate: WebGLTexture,
    doors: WebGLTexture,
  ) {
    const wide = 2 * (half + 3.2);
    this.k = wide / GATE.w;
    this.place = land.at(s, 0, -0.35);
    this.f = land.frame(s);
    const { k } = this;
    const [low, high] = [0, GATE.h * k];
    const frame: Thing = {
      at: () => this.place,
      draw: (scene) => {
        scene.quad(
          gate,
          [
            this.corner(-wide / 2, 0, low),
            this.corner(wide / 2, 0, low),
            this.corner(-wide / 2, 0, high),
            this.corner(wide / 2, 0, high),
          ],
          [0.002, 0.001, 0.998, 0.999],
        );
        scene.pool(s - 34, 34, half, this.open * 0.55);
      },
    };
    const leaf = (side: -1 | 1): Thing => {
      const long = (GAP.w / 2) * k;
      const hinge = side * long;
      const end = () => {
        const a = this.open * 1.9;
        return [hinge - side * Math.cos(a) * long, -Math.sin(a) * long - 0.05] as const;
      };
      return {
        at: () => {
          const [x, z] = end();
          const [px, py, pz] = this.corner((hinge + x) / 2, z / 2 - 0.1, 0);
          return { x: px, y: py, z: pz };
        },
        draw: (scene) => {
          const [x, z] = end();
          const top = GAP.h * k;
          const lit = 1 - this.open * 0.25;
          const [a, b] = [
            [hinge, -0.05],
            [x, z],
          ] as const;
          const [l, r] = side < 0 ? [a, b] : [b, a];
          scene.quad(
            doors,
            [
              this.corner(l[0], l[1], low),
              this.corner(r[0], r[1], low),
              this.corner(l[0], l[1], top),
              this.corner(r[0], r[1], top),
            ],
            side < 0 ? [0.002, 0.002, 0.5, 0.998] : [0.5, 0.002, 0.998, 0.998],
            [lit, lit, lit, 1],
          );
        },
      };
    };
    this.things = [frame, leaf(-1), leaf(1)];
  }
  /** Whether a thing would stand in the way of the doors, or stick out of them. */
  hides({ x, z, size }: Prop): boolean {
    const { place, f } = this;
    const [dx, dz] = [x - place.x, z - place.z];
    const along = dx * f.fx + dz * f.fz;
    const across = Math.abs(dx * f.rx + dz * f.rz);
    return along > -60 && along < 14 && across < (GATE.w * this.k) / 2 + size / 2 + 1;
  }
  /** A place by the gate: across the track, along it, and above it. */
  private corner(x: number, along: number, up: number): [number, number, number] {
    const { place, f } = this;
    return [place.x + f.rx * x + f.fx * along, place.y + up, place.z + f.rz * x + f.fz * along];
  }
}

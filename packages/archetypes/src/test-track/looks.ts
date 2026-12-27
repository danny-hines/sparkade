// The small pictures of the status display: what each billboard over the little
// road shows, and the picture beside each line of news. They are cut out of the
// game's own paintings as those come in, and kept small, so that the paintings
// can be let go of.
import { drawText } from '@sparkade/engine';
import type { Racing2Sheet } from '@sparkade/shared';
import { drawMap } from './boards';
import type { RaceMap } from './course';
import type { Stop } from './state';

/** Sizes on the screen, in its 512 x 300 units. */
export const STOP = { w: 40, h: 23 };
export const ROW = { w: 24, h: 13 };
const COLORS = ['#ffb84a', '#5a93ff', '#3fa86a', '#f2f0e6', '#ff4fe8'];

type Size = { width: number; height: number };
/** A small picture that can be drawn. */
export type Kept = CanvasImageSource & Size;
type Box = readonly [x: number, y: number, w: number, h: number];
/** A part of a picture, and the size it is kept at. */
export interface Cut {
  from: Box;
  size: readonly [width: number, height: number];
}
export type LookName =
  | 'road'
  | 'ground'
  | 'props'
  | 'sky1'
  | 'sky2'
  | 'sky3'
  | 'racer'
  | 'intro'
  | 'victory'
  | 'defeat'
  | 'boss';

const canvasOf = (w: number, h: number, scale = 2) => {
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(w * scale);
  canvas.height = Math.round(h * scale);
  const g = canvas.getContext('2d')!;
  g.imageSmoothingQuality = 'high';
  g.scale(scale, scale);
  return { canvas, g };
};
/** The part of a picture this wide for its height. */
function band({ width, height }: Size, wide: number, from: Box): Box {
  const [x, y, w] = [from[0] * width, from[1] * height, from[2] * width];
  return [x, y, w, Math.min(height - y, w / wide)];
}
/** What is kept of each painting, as shares of it: left, top and width. */
const KEPT: Record<Exclude<LookName, 'racer'>, Box> = {
  road: [0, 0.1, 1, 0],
  ground: [0, 0, 0.8, 0],
  props: [0, 0, 0.5, 0],
  sky1: [0.15, 0.22, 0.33, 0],
  sky2: [0.15, 0.22, 0.33, 0],
  sky3: [0.15, 0.22, 0.33, 0],
  intro: [0.12, 0, 0.68, 0],
  victory: [0.12, 0, 0.68, 0],
  defeat: [0.12, 0, 0.68, 0],
  boss: [0.12, 0, 0.68, 0],
};

/** What to cut out of one of the game's paintings for the status display. The
 * shell does it: on a Pi a painting drawn on a canvas stays in graphics memory. */
export function lookCut(name: Exclude<LookName, 'racer'>, picture: Size): Cut {
  const props = name === 'props';
  const wide = props ? 2 : STOP.w / STOP.h;
  return {
    from: band(picture, wide, KEPT[name]),
    size: props ? [96, 48] : [92, Math.round(92 / wide)],
  };
}
/** The player's racer from straight behind, on the sheet of all five. */
export function racerCut(sheet: Racing2Sheet, picture: Size): Cut | null {
  const block = sheet.racers[0]?.blocks[0];
  if (!block) return null;
  const upright = Math.max(0, block.hangs.indexOf(0));
  const cut = block.cuts?.[upright * block.turns.length * block.frames];
  const k = picture.width / sheet.size[0];
  const [x, y, w, h] = cut ?? [...block.from, ...block.cell];
  return { from: [x * k, y * k, w * k, h * k], size: [80, Math.round((80 * h) / w)] };
}

const note = (g: CanvasRenderingContext2D, x: number, y: number, k = 1) => {
  g.fillStyle = '#ffd3f2';
  for (const [dx, dy, w, h] of [
    [-5, -7, 2, 12],
    [4, -7, 2, 12],
    [-5, -8, 11, 3],
    [-9, 3, 6, 4],
    [0, 3, 6, 4],
  ] as const)
    g.fillRect(x + dx * k, y + dy * k, w * k, h * k);
};
const flags = (g: CanvasRenderingContext2D, x: number, y: number, k: number) => {
  for (let n = -1; n <= 1; n++) {
    g.fillStyle = '#ffffff';
    g.fillRect(x + n * 9 * k - 3 * k, y - 7 * k, 1.4 * k, 14 * k);
    g.fillRect(x + n * 9 * k - 2 * k, y - 7 * k, 6 * k, 5 * k);
  }
};

export class Looks {
  /** The game's colour, and everyone's on the little map, the player's first. */
  accent = COLORS[0]!;
  colors: readonly string[] = COLORS;
  title = '';
  map: RaceMap | null = null;
  private kept = new Map<LookName, Kept>();
  private made = new Map<string, HTMLCanvasElement>();

  /** One of them, cut out as `lookCut` says. */
  keep(name: LookName, picture: Kept): void {
    this.kept.set(name, picture);
    this.made.clear();
  }
  has(name: LookName): boolean {
    return this.kept.has(name);
  }
  /** Something the pictures are made of has changed. */
  renew(): void {
    this.made.clear();
  }

  private all(g: CanvasRenderingContext2D, name: LookName, w: number, h: number): boolean {
    const picture = this.kept.get(name);
    if (picture) g.drawImage(picture, 0, 0, w, h);
    return !!picture;
  }
  private racer(g: CanvasRenderingContext2D, x: number, foot: number, w: number): void {
    const picture = this.kept.get('racer');
    if (!picture) return;
    // Someone on foot is tall: they fit by their height.
    const k = Math.min(w / picture.width, (foot - 1) / picture.height);
    const [pw, ph] = [picture.width * k, picture.height * k];
    g.drawImage(picture, x - pw / 2, foot - ph, pw, ph);
  }
  private heads(g: CanvasRenderingContext2D, w: number, h: number): void {
    const k = h / STOP.h;
    g.strokeStyle = '#cfe0ff';
    g.lineWidth = 0.8 * k;
    this.colors.slice(1, 5).forEach((color, n) => {
      const x = (w / STOP.w) * (6.5 + n * 9);
      g.fillStyle = color;
      for (const body of [false, true]) {
        g.beginPath();
        if (body) g.ellipse(x, 23 * k, 4.4 * k, 8 * k, 0, Math.PI, 0);
        else g.arc(x, 9 * k, 3.6 * k, 0, 7);
        g.fill();
        g.stroke();
      }
    });
  }

  private cached(key: string, w: number, h: number, draw: (g: CanvasRenderingContext2D) => void) {
    let canvas = this.made.get(key);
    if (!canvas) {
      const made = canvasOf(w, h);
      draw(made.g);
      canvas = made.canvas;
      this.made.set(key, canvas);
    }
    return canvas;
  }

  stop(stop: Stop): HTMLCanvasElement {
    const { w, h } = STOP;
    return this.cached(`stop ${stop}`, w, h, (g) => this.draw(g, stop, w, h));
  }
  /** `look`: one of the kept paintings, or what a billboard shows, or a tick. */
  row(look: LookName | Stop | 'tick'): HTMLCanvasElement {
    const { w, h } = ROW;
    return this.cached(`row ${look}`, w, h, (g) => {
      if (this.kept.has(look as LookName)) {
        if (look === 'props') {
          g.fillStyle = '#7a8f6a';
          g.fillRect(0, 0, w, h);
          g.drawImage(this.kept.get('props')!, 0, 0.5, w, w / 2);
        } else this.all(g, look as LookName, w, h);
      } else this.draw(g, look as Stop | 'tick', w, h);
    });
  }

  private draw(g: CanvasRenderingContext2D, what: Stop | 'tick', w: number, h: number): void {
    const plain = (color: string) => {
      g.fillStyle = color;
      g.fillRect(0, 0, w, h);
    };
    const k = h / STOP.h;
    switch (what) {
      case 'name': {
        plain('#3a2a10');
        const initials = this.title
          .toUpperCase()
          .split(/[^A-Z0-9]+/)
          .filter(Boolean)
          .map((word) => word[0])
          .slice(0, 4)
          .join('');
        drawText(g, initials || '!', w / 2 + 0.5, h / 2 - 3.5, this.accent, { align: 'center' });
        return;
      }
      case 'courses':
        plain('#173a2a');
        if (this.map) drawMap(g, this.map, w / 2, h / 2, 8.6 * k, 2.4 * k, '#ffffff');
        else flags(g, w / 2, h / 2, k);
        return;
      case 'rivals':
        plain('#1d2747');
        this.heads(g, w, h);
        return;
      case 'music':
        plain('#4a1f4d');
        note(g, w / 2, h / 2, k);
        return;
      case 'track':
        if (!this.all(g, 'road', w, h)) plain('#6a4a30');
        return;
      case 'world':
        if (!this.all(g, 'sky1', w, h)) plain('#5a80a8');
        if (this.kept.has('ground')) g.drawImage(this.kept.get('ground')!, 0, h * 0.7, w, h * 0.3);
        if (this.kept.has('props'))
          g.drawImage(this.kept.get('props')!, 0, h * 0.14, w, Math.min(h * 0.86, w / 2));
        return;
      case 'racers':
        if (!this.all(g, 'sky1', w, h)) plain('#5a80a8');
        g.fillStyle = 'rgba(40,28,24,0.75)';
        g.fillRect(0, h * 0.76, w, h * 0.24);
        this.racer(g, w / 2, h, w * 0.64);
        return;
      case 'story':
        if (!this.all(g, 'intro', w, h)) plain('#5a4070');
        return;
      case 'tick':
        plain('#143222');
        g.strokeStyle = '#6df09a';
        g.lineWidth = 2;
        g.beginPath();
        g.moveTo(w * 0.3, h * 0.5);
        g.lineTo(w * 0.44, h * 0.77);
        g.lineTo(w * 0.71, h * 0.23);
        g.stroke();
    }
  }
}

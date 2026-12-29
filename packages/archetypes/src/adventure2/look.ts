// The pictures of an adventure2 game, made ready to draw: every figure cut to
// the size it is shown at, every room's ground laid out once. Whatever could
// not be painted is drawn plainly in its place, so any of it may be missing.
import {
  DISPLAY_SCALE,
  ADVENTURE2_AREA_COLS,
  ADVENTURE2_COLS as COLS,
  ADVENTURE2_ROWS as ROWS,
  type Adventure2Figure,
  type Adventure2Prop,
  type Adventure2Room,
  type Adventure2Sheet,
  type Adventure2World,
} from '@sparkade/shared';
import { ROOM_H, ROOM_W, T, doorTiles, tileAt, tileId } from './tiles';

type Picture = CanvasImageSource & { width: number; height: number };
export interface Adventure2Art {
  glow: readonly [string, string];
  figures: Partial<Record<Adventure2Figure, Adventure2Sheet & { image: Picture }>>;
  props: Partial<
    Record<Adventure2Prop, { image: Picture; x: number; y: number; w: number; h: number }>
  >;
  /** Of each area, in each of its worlds: all of its rooms in one picture. */
  grounds: readonly (readonly (Picture | null)[])[];
}
export const NO_ART: Adventure2Art = {
  glow: ['#f2c879', '#7fd4ff'],
  figures: {},
  props: {},
  grounds: [],
};

/** Canvas pixels to a world unit. */
const S = DISPLAY_SCALE;

/** A guardian's head and shoulders in its first frame, where it comes toward the
 * viewer: a square in world units about a place beside its foot. Every guardian
 * is painted over the same mannequins, so every one has its head there. */
const GUARDIAN_FACE = { right: 4, up: 25, side: 36 } as const;
/** What is behind it on a card, which draws a portrait this many units wide. */
const FACE_BACK = '#3a2140';
const PORTRAIT = 64;

/** The plain rooms' colours. */
export const PLAIN = [
  {
    floor: '#b9b6ae',
    line: '#aeaba3',
    top: '#8b8880',
    lip: '#a19e95',
    face: '#5f5c56',
    drop: '#24221f',
    ledge: '#7d7a72',
  },
  {
    floor: '#4d566b',
    line: '#475063',
    top: '#7f8bab',
    lip: '#97a3c2',
    face: '#2f3648',
    drop: '#0e1119',
    ledge: '#373f52',
  },
] as const;

function surface(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(w));
  canvas.height = Math.max(1, Math.round(h));
  const x = canvas.getContext('2d')!;
  x.imageSmoothingEnabled = true;
  x.imageSmoothingQuality = 'high';
  return [canvas, x];
}

/** A picture at the size it is drawn at: itself when it is so already. */
function sized(image: Picture, w: number, h: number): HTMLCanvasElement {
  if ('getContext' in image && image.width === w && image.height === h)
    return image as HTMLCanvasElement;
  const [canvas, x] = surface(w, h);
  x.drawImage(image, 0, 0, w, h);
  return canvas;
}

interface Figure extends Adventure2Sheet {
  sheet: HTMLCanvasElement;
  /** All white, for the moment it is hit. */
  white: HTMLCanvasElement;
}

export class Look {
  readonly glow: readonly [string, string];
  private figures: Partial<Record<Adventure2Figure, Figure>> = {};
  private props: Partial<
    Record<Adventure2Prop, { canvas: HTMLCanvasElement; w: number; h: number }>
  > = {};
  readonly grounds: Grounds;
  /** What it was made of, whatever is added to that later. */
  private art: Adventure2Art;

  /** `before`: a look this one takes over whatever they have in common from. */
  constructor(art: Adventure2Art, before?: Look, grounds?: Grounds) {
    this.art = { ...art, figures: { ...art.figures }, props: { ...art.props } };
    this.glow = art.glow;
    this.grounds = grounds ?? before?.grounds ?? new Grounds(art.grounds);
    for (const [key, figure] of Object.entries(art.figures)) {
      const name = key as Adventure2Figure;
      if (before && before.art.figures[name] === figure) {
        this.figures[name] = before.figures[name]!;
        continue;
      }
      const [w, h] = [figure.columns * figure.cell[0] * S, figure.rows * figure.cell[1] * S];
      const sheet = sized(figure.image, w, h);
      const [white, y] = surface(w, h);
      y.drawImage(sheet, 0, 0);
      y.globalCompositeOperation = 'source-in';
      y.fillStyle = '#fff';
      y.fillRect(0, 0, w, h);
      this.figures[name] = { ...figure, sheet, white };
    }
    const wide: Record<Adventure2Prop, number> = {
      pool: 24,
      stone: 18,
      tool: 13,
      shard: 13,
      shield: 17,
      post: 17,
      ring: 13,
    };
    for (const [key, cut] of Object.entries(art.props)) {
      const name = key as Adventure2Prop;
      if (before && before.art.props[name] === cut) {
        this.props[name] = before.props[name]!;
        continue;
      }
      const w = Math.min(wide[name], ((name === 'post' ? 27 : 22) * cut.w) / cut.h);
      const h = (w * cut.h) / cut.w;
      const [canvas, x] = surface(w * S, h * S);
      x.drawImage(cut.image, cut.x, cut.y, cut.w, cut.h, 0, 0, canvas.width, canvas.height);
      this.props[name] = { canvas, w, h };
    }
  }

  /** The same with some of it in other pictures. A figure that is `undefined` is
   * taken out. */
  with(
    { figures, props, glow }: Partial<Pick<Adventure2Art, 'figures' | 'props' | 'glow'>>,
    grounds?: Grounds,
  ): Look {
    const { art } = this;
    const worn = Object.entries({ ...art.figures, ...figures }).filter(([, figure]) => figure);
    return new Look(
      {
        ...art,
        glow: glow ?? art.glow,
        figures: Object.fromEntries(worn),
        props: { ...art.props, ...props },
      },
      this,
      grounds,
    );
  }

  /** This look with whatever is in `art` by now: a game that is played while it
   * is painted has a record that fills up (`adventure2.openEarly`). `area`: the
   * one the hero is in. What gives way must not be drawn with any more. */
  upTo(art: Adventure2Art, area: number): Look {
    this.grounds.take(art.grounds, area);
    const same = <T extends object>(had: T, now: T) =>
      Object.keys(now).every((key) => had[key as keyof T] === now[key as keyof T]);
    if (same(this.art.figures, art.figures) && same(this.art.props, art.props)) return this;
    const next = new Look(art, this);
    this.leaveTo(next);
    return next;
  }

  /** Gives back the memory of whatever `next`, made from this one, does without. */
  leaveTo(next: Look): void {
    const kept = new Set(Object.values(next.figures).map(({ sheet }) => sheet));
    for (const { sheet, white } of Object.values(this.figures))
      if (!kept.has(sheet)) sheet.width = sheet.height = white.width = white.height = 0;
    if (next.grounds !== this.grounds) this.grounds.close();
  }

  figure(name: Adventure2Figure): Adventure2Sheet | undefined {
    return this.figures[name];
  }

  /** The guardian's face for a card on which it speaks; null when there is no
   * picture of it. Made at the size it is shown at: a card draws without
   * smoothing, which would leave a smaller face in blocks. */
  guardianFace(): HTMLCanvasElement | null {
    const { guardian } = this.art.figures;
    if (!guardian) return null;
    const { right, up, side } = GUARDIAN_FACE;
    // The painting itself, which is larger than the sheet it is played with.
    const k = guardian.image.width / (guardian.columns * guardian.cell[0]);
    const [footX, footY] = guardian.foot;
    const [left, top] = [footX + right - side / 2, footY - up - side / 2];
    const [canvas, x] = surface(PORTRAIT * S, PORTRAIT * S);
    x.fillStyle = FACE_BACK;
    x.fillRect(0, 0, canvas.width, canvas.height);
    const from = [left * k, top * k, side * k, side * k] as const;
    x.drawImage(guardian.image, ...from, 0, 0, canvas.width, canvas.height);
    return canvas;
  }

  /** Draws a frame with its feet at a place; false when there is no picture. */
  frame(
    x: CanvasRenderingContext2D,
    name: Adventure2Figure,
    n: number,
    footX: number,
    footY: number,
    flip = false,
    white = false,
  ): boolean {
    const figure = this.figures[name];
    if (!figure) return false;
    const [w, h] = figure.cell;
    const from = [(n % figure.columns) * w * S, Math.floor(n / figure.columns) * h * S] as const;
    x.save();
    x.translate(Math.round(footX * S) / S, Math.round(footY * S) / S);
    if (flip) x.scale(-1, 1);
    const [left, top] = figure.foot;
    x.drawImage(white ? figure.white : figure.sheet, ...from, w * S, h * S, -left, -top, w, h);
    x.restore();
    return true;
  }

  /** Draws a thing standing on a place; false when there is no picture. */
  prop(x: CanvasRenderingContext2D, name: Adventure2Prop, midX: number, footY: number): boolean {
    const prop = this.props[name];
    if (!prop) return false;
    const left = Math.round((midX - prop.w / 2) * S) / S;
    x.drawImage(prop.canvas, left, Math.round((footY - prop.h) * S) / S, prop.w, prop.h);
    return true;
  }

  /** The same, turned about its middle, which lies on the place; as large as `k`
   * says, and `narrow` of its width when it is seen from the side. */
  turned(
    x: CanvasRenderingContext2D,
    name: Adventure2Prop,
    a: number,
    b: number,
    turn: number,
    k: number,
    narrow = 1,
  ): boolean {
    const prop = this.props[name];
    if (!prop) return false;
    const [w, h] = [prop.w * k * narrow, prop.h * k];
    x.save();
    x.translate(a, b);
    x.rotate(turn);
    x.imageSmoothingEnabled = true;
    x.drawImage(prop.canvas, -w / 2, -h / 2, w, h);
    x.restore();
    return true;
  }

  ground(area: number, ix: number, room: Adventure2Room, w: Adventure2World): HTMLCanvasElement {
    return this.grounds.of(area, ix, room, w);
  }
}

/** The floors, walls and drops of an area's rooms, each room laid out once. */
export class Grounds {
  /** A canvas a room and world, used again for the next area's. */
  private spare: HTMLCanvasElement[] = [];
  private rooms = new Map<string, HTMLCanvasElement>();

  constructor(private paintings: Adventure2Art['grounds']) {
    this.paintings = [...paintings];
  }

  /** There may be other paintings by now: the rooms of `area`, which the hero is
   * in, are laid out again if its own are. */
  take(paintings: Adventure2Art['grounds'], area: number): void {
    if (this.paintings[area] !== paintings[area]) this.leaveArea();
    this.paintings = [...paintings];
  }

  /** Forgets the rooms of the area left behind. */
  leaveArea(): void {
    this.spare.push(...this.rooms.values());
    this.rooms.clear();
  }

  /** Lays out the next of an area's rooms that is not yet: true once they all
   * are, and the paintings are not needed any more. */
  layNext(area: number, rooms: readonly Adventure2Room[]): boolean {
    for (const [ix, room] of rooms.entries())
      for (const w of room.worlds.keys()) {
        if (this.rooms.has(`${ix}:${w}`)) continue;
        this.of(area, ix, room, w as Adventure2World);
        return false;
      }
    return true;
  }

  /** Gives the memory back; nothing is drawn from it after. */
  close(): void {
    this.leaveArea();
    for (const canvas of this.spare) canvas.width = canvas.height = 0;
    this.spare = [];
  }

  of(area: number, ix: number, room: Adventure2Room, w: Adventure2World): HTMLCanvasElement {
    const key = `${ix}:${w}`;
    const made = this.rooms.get(key);
    if (made) return made;
    const canvas = this.spare.pop() ?? surface(ROOM_W * S, ROOM_H * S)[0];
    this.rooms.set(key, canvas);
    const x = canvas.getContext('2d')!;
    x.setTransform(S, 0, 0, S, 0, 0);
    x.imageSmoothingEnabled = true;
    x.imageSmoothingQuality = 'high';
    this.paint(x, area, room, w);
    if (room.worlds.length > 1) farSide(x, room, w, (y) => this.paint(y, area, room, w ? 0 : 1));
    return canvas;
  }

  /** A room's ground in one world, painted or plain. */
  private paint(
    x: CanvasRenderingContext2D,
    area: number,
    room: Adventure2Room,
    w: Adventure2World,
  ): void {
    const painting = this.paintings[area]?.[w];
    if (!painting) {
      plainGround(x, room, w);
      return;
    }
    const [col, row] = room.cell;
    const k = painting.width / (ADVENTURE2_AREA_COLS * ROOM_W);
    const from = [col * ROOM_W * k, row * ROOM_H * k, ROOM_W * k, ROOM_H * k] as const;
    x.drawImage(painting, ...from, 0, 0, ROOM_W, ROOM_H);
  }
}

/** A room nobody painted: floor, walls with a face, drops with a ledge. */
export function plainGround(
  x: CanvasRenderingContext2D,
  room: Adventure2Room,
  w: Adventure2World,
): void {
  const plain = PLAIN[w];
  const at = (tx: number, ty: number) => tileAt(room, w, tx, ty);
  const box = (colour: string, a: number, b: number, c: number, d: number) => {
    x.fillStyle = colour;
    x.fillRect(a, b, c, d);
  };
  box(plain.floor, 0, 0, ROOM_W, ROOM_H);
  for (let n = 0; n <= COLS; n += 2) box(plain.line, n * T, 0, 0.6, ROOM_H);
  for (let n = 0; n <= ROWS; n += 2) box(plain.line, 0, n * T, ROOM_W, 0.6);
  for (let ty = 0; ty < ROWS; ty++)
    for (let tx = 0; tx < COLS; tx++) {
      const [px, py] = [tx * T, ty * T];
      const tile = at(tx, ty);
      if (tile === '.' && at(tx, ty - 1) === '#') box('#0003', px, py, T, 4);
      if (tile === '~') {
        box(plain.drop, px, py, T, T);
        if (at(tx, ty - 1) === '~') continue;
        box(plain.ledge, px, py, T, 9);
        box('#0004', px, py + 6, T, 3);
      }
      if (tile !== '#') continue;
      box(plain.top, px, py, T, T);
      if (ty === ROWS - 1 || at(tx, ty + 1) === '#') continue;
      box(plain.face, px, py + 4, T, 12);
      box(plain.lip, px, py + 3, T, 1.5);
    }
}

/** How much of the other world shows through this one, by what is here and what
 * is there: a wall there is a shadow on this floor, ground there is a pale place
 * over this drop, and a wall that is open there is a little thin. Ground to
 * stand on hardly shows a drop, so that it looks as solid as it is. */
const SHOWS: Readonly<Record<string, number>> = {
  '.#': 0.34,
  '.~': 0.08,
  '~.': 0.24,
  '~#': 0.14,
  '#.': 0.26,
  '#~': 0.2,
};
/** Points of the mask to a tile: few, so that its edges are soft. */
const GRAIN = 4;

/** Where the two worlds differ, the other one shows faintly through this one,
 * in its own paint. `far` draws the other world's ground. */
function farSide(
  x: CanvasRenderingContext2D,
  room: Adventure2Room,
  w: Adventure2World,
  far: (x: CanvasRenderingContext2D) => void,
): void {
  const there: Adventure2World = w ? 0 : 1;
  const [mask, m] = surface(COLS * GRAIN, ROWS * GRAIN);
  // A way out never looks walled up.
  const ways = new Set(room.doors.flatMap(doorTiles).map(({ x, y }) => tileId(x, y)));
  let any = false;
  for (let ty = 0; ty < ROWS; ty++)
    for (let tx = 0; tx < COLS; tx++) {
      const shows = SHOWS[tileAt(room, w, tx, ty) + tileAt(room, there, tx, ty)];
      if (!shows || (w === 0 && ways.has(tileId(tx, ty)))) continue;
      any = true;
      m.globalAlpha = shows;
      m.fillRect(tx * GRAIN, ty * GRAIN, GRAIN, GRAIN);
    }
  if (!any) return;
  const [ghost, g] = surface(ROOM_W * S, ROOM_H * S);
  g.drawImage(mask, 0, 0, ghost.width, ghost.height);
  g.globalCompositeOperation = 'source-in';
  g.scale(S, S);
  far(g);
  x.drawImage(ghost, 0, 0, ROOM_W, ROOM_H);
}

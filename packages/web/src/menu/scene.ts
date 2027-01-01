// Draws the machine, its button and the robot, on a canvas that lies over the
// rest of the page: the backdrop, the camera, the waiting room the player
// dives into and most of the words are the page's own (menu.css).
//
// A Pi 3 is slow at many drawing calls, not at large ones: words are drawn
// once into pictures of their own, and nothing here draws letter by letter.
import { drawGear, makeGear, type Gear } from '@sparkade/engine';
import { LIKENESS_OVAL } from '@sparkade/shared';
import { PARTS, TYPE_ORDER, type MenuArt, type PartName } from './art';
import { quoted, wrapWords } from './lines';
import { START_ROW, TIMES, readingTime, type MakingState } from './making';
import { kindOf } from './types';

export const WIDTH = 1024;
export const HEIGHT = 600;
/** The floor the machine stands on. */
const FLOOR = 454;
/** The machine's own screen. The camera's picture lies under it. */
export const SCREEN = { x: 592, y: 169, w: 360, h: 203 } as const;
const MACHINE = { x: 480, y: 66 } as const;
const MIDDLE = 773;
const SIGN_Y = 102;
const PLATE_Y = 414;
const CHUTE = { x: 491, y: 202 } as const;
const BUTTON_X = 122;
/** Where the robot waits, beside the button, and how high the button is. */
const WAIT_X = 250;
const ON_BUTTON = 74;
/** How much larger than the whole picture the camera is shown: the face is
 * what matters. Also in menu.css. */
export const EYE_ZOOM = 1.3;

/** One turn of the opening's show: an idea, and the game it became. */
export interface Show {
  id: string;
  /** What to read, in lines. */
  lines: string[];
  title: string;
  sign: string;
  /** The cover, finished last; coarse ones before it. */
  cover: ImageBitmap[];
}

export const SHOW = { type: 2.1, fly: 2.5, work: 3.1, done: 5.1, name: 5.6, all: 9.4 } as const;

export interface SceneInput {
  /** The game being made; null: the show. */
  making: MakingState | null;
  show: Show | null;
  /** When the show's turn began. */
  showAt: number;
  /** When the robot last left the button because the player went back. */
  leftAt: number;
  /** How loud the player is, 0 to 1. */
  level: number;
  /** Little motion: no shaking, no words in the air. */
  calm: boolean;
}

const clamp = (value: number) => Math.max(0, Math.min(1, value));
const ease = (value: number) => value * value * (3 - 2 * value);
const noise = (seed: number) => {
  const value = Math.sin(seed * 127.1) * 43758.5;
  return value - Math.floor(value);
};
const canvasOf = (width: number, height: number) => {
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(width);
  canvas.height = Math.ceil(height);
  return { canvas, ctx: canvas.getContext('2d')! };
};

/** Draw a frame of any size from the small plate: its corners as they are. */
function frame(plate: HTMLCanvasElement, width: number, height: number): HTMLCanvasElement {
  const { canvas, ctx } = canvasOf(width, height);
  const c = 14;
  const xs = [0, c, plate.width - c];
  const ys = [0, c, plate.height - c];
  const ws = [c, plate.width - 2 * c, c];
  const hs = [c, plate.height - 2 * c, c];
  const X = [0, c, width - c];
  const Y = [0, c, height - c];
  const W = [c, width - 2 * c, c];
  const H = [c, height - 2 * c, c];
  for (let i = 0; i < 3; i++)
    for (let j = 0; j < 3; j++)
      if (i !== 1 || j !== 1)
        ctx.drawImage(plate, xs[i]!, ys[j]!, ws[i]!, hs[j]!, X[i]!, Y[j]!, W[i]!, H[j]!);
  return canvas;
}

interface Written {
  picture: HTMLCanvasElement;
  /** Room for the edge, around the letters. */
  pad: number;
  width: number;
}

const COLORS = ['#ffd75e', '#ff9a2a', '#ffffff', '#35e0ff'];
const FACE = 118;
const COG_TEETH = 8;
/** As many lines as the plate holds. */
const HEARD_LINES = 6;

export class Scene {
  private readonly written = new Map<string, Written>();
  private readonly glow: HTMLCanvasElement;
  private readonly bars: HTMLCanvasElement;
  private readonly faceFrame: HTMLCanvasElement;
  private readonly cog: Gear;
  /** The last second of the player's voice, for the wave. */
  private readonly voice: number[] = [];
  private ctx: CanvasRenderingContext2D;

  constructor(
    canvas: HTMLCanvasElement,
    private readonly art: MenuArt,
  ) {
    this.ctx = canvas.getContext('2d')!;
    this.glow = canvasOf(260, 260).canvas;
    const g = this.glow.getContext('2d')!;
    const light = g.createRadialGradient(130, 130, 10, 130, 130, 130);
    light.addColorStop(0, 'rgba(255,90,50,.5)');
    light.addColorStop(1, 'rgba(255,90,50,0)');
    g.fillStyle = light;
    g.fillRect(0, 0, 260, 260);
    // One bar of the wave at its loudest; a quieter one is its middle.
    this.bars = canvasOf(8, 198).canvas;
    const b = this.bars.getContext('2d')!;
    for (let i = 0; i < 11; i++) {
      b.fillStyle = i > 7 ? '#ff6a3c' : i > 4 ? '#ffd75e' : '#35e0ff';
      b.fillRect(0, 99 + i * 9 + 1, 8, 7);
      b.fillRect(0, 99 - (i + 1) * 9 + 1, 8, 7);
    }
    this.faceFrame = frame(art.plate, FACE + 18, FACE + 18);
    // Larger than it is shown: it is turned a second time as it is drawn.
    this.cog = makeGear(art.parts, PARTS.cog, COG_TEETH, PARTS.cog.w * 1.5);
  }

  // ---- small pieces

  private write(text: string, size: number, fill: string, edge = 0, edgeColor = '#05060f') {
    const key = `${size}${fill}${edge}${text}`;
    let made = this.written.get(key);
    if (!made) {
      const pad = Math.ceil(edge / 2) + 1;
      const { canvas, ctx } = canvasOf(text.length * size + pad * 2, size + pad * 2);
      ctx.font = `${size}px 'Press Start 2P'`;
      ctx.textBaseline = 'top';
      if (edge) {
        ctx.lineJoin = 'round';
        ctx.lineWidth = edge;
        ctx.strokeStyle = edgeColor;
        ctx.strokeText(text, pad, pad);
      }
      ctx.fillStyle = fill;
      ctx.fillText(text, pad, pad);
      made = { picture: canvas, pad, width: text.length * size };
      if (this.written.size > 90) this.written.delete(this.written.keys().next().value!);
      this.written.set(key, made);
    }
    return made;
  }

  private centred(text: string, x: number, y: number, size: number, fill: string, edge = 0, k = 1) {
    if (!text) return;
    const { picture, pad, width } = this.write(text, size, fill, edge);
    const w = picture.width * k;
    const h = picture.height * k;
    this.ctx.drawImage(
      picture,
      Math.round(x - (width / 2 + pad) * k),
      Math.round(y - (size / 2 + pad) * k),
      w,
      h,
    );
  }

  private part(name: PartName, x: number, y: number, w?: number, h?: number) {
    const p = PARTS[name];
    this.ctx.drawImage(this.art.parts, p.x, p.y, p.w, p.h, x, y, w ?? p.w, h ?? p.h);
  }

  private robot(x: number, up: number, frameNo: number, size: number, shadow = false) {
    const { ctx } = this;
    if (shadow) {
      ctx.fillStyle = 'rgba(0,0,8,.5)';
      ctx.beginPath();
      ctx.ellipse(x, FLOOR + 14, 34, 6, 0, 0, 7);
      ctx.fill();
    }
    const p = PARTS.robot;
    ctx.save();
    ctx.translate(x, FLOOR + 16 - up);
    ctx.scale(size, Math.abs(size));
    ctx.drawImage(this.art.parts, p.x + frameNo * p.w, p.y, p.w, p.h, -87, -132, p.w, p.h);
    ctx.restore();
  }

  private burst(since: number) {
    if (since < 0 || since > 1.3) return;
    const { ctx } = this;
    for (let i = 0; i < 26; i++) {
      const p = since / (0.6 + noise(i) * 0.7);
      if (p >= 1) continue;
      const angle = noise(i + 50) * 6.283;
      const far = p * (140 + noise(i + 90) * 150);
      const size = 3 + Math.floor(noise(i + 9) * 4);
      ctx.globalAlpha = 1 - p;
      ctx.fillStyle = COLORS[i % 4]!;
      ctx.fillRect(
        Math.round(SCREEN.x + SCREEN.w / 2 + Math.cos(angle) * far * 1.3),
        Math.round(SCREEN.y + SCREEN.h / 2 + Math.sin(angle) * far * 0.8),
        size,
        size,
      );
    }
    ctx.globalAlpha = 1;
  }

  // ---- what the machine's screen shows, in the machine's own place

  private blueprint(t: number, busy: boolean, cog = true) {
    this.part('blueprint', SCREEN.x, SCREEN.y);
    if (!cog) return;
    drawGear(
      this.ctx,
      this.cog,
      SCREEN.x + SCREEN.w / 2,
      SCREEN.y + SCREEN.h / 2,
      PARTS.cog.w,
      busy ? t * 5 : t * 0.4,
    );
  }

  private shutters(open: number) {
    if (open >= 1) return;
    const { ctx } = this;
    const p = PARTS.shutters;
    const half = p.w / 2;
    // Only the part that has not slid away.
    const left = Math.round(half * (1 - open));
    if (left <= 0) return;
    ctx.drawImage(this.art.parts, p.x + half - left, p.y, left, p.h, SCREEN.x, SCREEN.y, left, p.h);
    ctx.drawImage(
      this.art.parts,
      p.x + half,
      p.y,
      left,
      p.h,
      SCREEN.x + SCREEN.w - left,
      SCREEN.y,
      left,
      p.h,
    );
  }

  private wave(level: number) {
    const { ctx, voice } = this;
    voice.unshift(level);
    voice.length = Math.min(voice.length, 60);
    ctx.fillStyle = '#0a1330';
    ctx.fillRect(SCREEN.x, SCREEN.y, SCREEN.w, SCREEN.h);
    const count = 27;
    const wide = SCREEN.w / count;
    for (let i = 0; i < count; i++) {
      const off = Math.abs(i - 13);
      const heard = voice[off] ?? 0;
      const blocks = 1 + Math.round(heard * (1 - (off / 13) * 0.6) * 10);
      const h = blocks * 18;
      ctx.drawImage(
        this.bars,
        0,
        99 - h / 2,
        8,
        h,
        Math.round(SCREEN.x + i * wide + 3),
        Math.round(SCREEN.y + SCREEN.h / 2 - h / 2),
        8,
        h,
      );
    }
  }

  private oval(color: string) {
    const { ctx } = this;
    const side = SCREEN.h * EYE_ZOOM;
    ctx.setLineDash([9, 6]);
    ctx.lineWidth = 3;
    ctx.strokeStyle = color;
    ctx.beginPath();
    ctx.ellipse(
      SCREEN.x + SCREEN.w / 2 + (LIKENESS_OVAL.cx - 0.5) * side,
      SCREEN.y + SCREEN.h / 2 + (LIKENESS_OVAL.cy - 0.5) * side,
      LIKENESS_OVAL.rx * side,
      LIKENESS_OVAL.ry * side,
      0,
      0,
      7,
    );
    ctx.stroke();
    ctx.setLineDash([]);
  }

  /** The player, on the way to being a hero. */
  private card(m: MakingState, t: number) {
    const { ctx } = this;
    const { draft } = m;
    if (draft.type) {
      const i = TYPE_ORDER.indexOf(draft.type);
      const { w, h } = SCREEN;
      ctx.drawImage(
        this.art.types,
        (i % 3) * 360,
        Math.floor(i / 3) * 203,
        w,
        h,
        SCREEN.x,
        SCREEN.y,
        w,
        h,
      );
      ctx.fillStyle = 'rgba(4,6,20,.42)';
      ctx.fillRect(SCREEN.x, SCREEN.y, w, h);
    } else this.blueprint(t, false, false);
    // A new photo shrinks from what the mirror showed into its frame.
    const small = ease(clamp((t - m.snappedAt - 0.55) / 0.4));
    const large = SCREEN.h * EYE_ZOOM;
    const size = large + (FACE - large) * small;
    const x = SCREEN.x + SCREEN.w / 2 - size / 2;
    const y = SCREEN.y + (SCREEN.h - large) / 2 + (28 - (SCREEN.h - large) / 2) * small;
    if (draft.photo?.face) {
      if (small < 1) {
        ctx.globalAlpha = 1 - small;
        ctx.fillStyle = '#0d111d';
        ctx.fillRect(SCREEN.x, SCREEN.y, SCREEN.w, SCREEN.h);
        ctx.globalAlpha = 1;
      }
      ctx.drawImage(draft.photo.face, x, y, size, size);
    } else {
      ctx.fillStyle = '#0a1330';
      ctx.fillRect(x, y, size, size);
      this.centred('?', x + size / 2 + 3, y + size / 2, 56, '#ffd75e');
    }
    if (small < 1) return;
    ctx.drawImage(this.faceFrame, Math.round(x - 9), Math.round(y - 9));
    const name = draft.heroName ? draft.heroName.toUpperCase().slice(0, 21) : '';
    this.centred(
      name || (draft.photo ? 'STARRING YOU' : 'A NEW HERO'),
      SCREEN.x + SCREEN.w / 2,
      SCREEN.y + SCREEN.h - 25,
      16,
      '#fffaf0',
      6,
    );
  }

  private cover(show: Show, since: number) {
    const { ctx } = this;
    const last = show.cover.length - 1;
    const at = Math.min(last, Math.floor(clamp(since / 0.95) * (last + 1)));
    const picture = show.cover[at];
    if (picture) {
      ctx.imageSmoothingEnabled = at === last;
      ctx.drawImage(picture, SCREEN.x, SCREEN.y, SCREEN.w, SCREEN.h);
      ctx.imageSmoothingEnabled = true;
    }
    this.flash(since, 0.35, '255,240,200');
  }

  private flash(since: number, long: number, color: string) {
    const light = since < 0 ? 0 : clamp(1 - since / long);
    if (!light) return;
    this.ctx.fillStyle = `rgba(${color},${light * 0.95})`;
    this.ctx.fillRect(SCREEN.x, SCREEN.y, SCREEN.w, SCREEN.h);
  }

  /** The machine around its screen. `inside` draws the screen. */
  private machine(face: {
    sign?: string;
    pop?: number;
    plate?: string;
    lit: number;
    shake?: number;
    /** What lies under the canvas shows through: the camera, or the room, and
     * then this much more above and below. */
    clear?: boolean;
    more?: number;
    inside(): void;
  }) {
    const { ctx } = this;
    const shake = face.shake ?? 0;
    ctx.save();
    if (shake) ctx.translate(shake, 0);
    ctx.drawImage(this.art.machine, MACHINE.x, MACHINE.y);
    const more = face.more ?? 0;
    if (face.clear) ctx.clearRect(SCREEN.x, SCREEN.y - more, SCREEN.w, SCREEN.h + 2 * more);
    ctx.save();
    ctx.beginPath();
    ctx.rect(SCREEN.x, SCREEN.y, SCREEN.w, SCREEN.h);
    ctx.clip();
    face.inside();
    ctx.restore();
    for (let i = 0; i < Math.min(9, face.lit); i++)
      this.part('lamp', Math.round(596 + i * 41.36), 134);
    if (face.sign) {
      const size = [20, 16, 14].find((px) => face.sign!.length * px <= 400) ?? 12;
      this.centred(face.sign.slice(0, 33), MIDDLE, SIGN_Y, size, '#fffaf0', 6, face.pop);
    }
    if (face.plate) this.centred(face.plate, MIDDLE, PLATE_Y, 12, '#ffd75e');
    ctx.restore();
  }

  /** Words appear, stay a while, then fly into the machine. */
  private reading(
    lines: readonly string[],
    x: number,
    y: number,
    since: number,
    typing: number,
    flyAt: number,
    calm: boolean,
  ) {
    const { ctx } = this;
    const size = 14;
    const high = 23;
    const total = lines.reduce((sum, line) => sum + line.length, 0);
    const typed = clamp(since / typing) * total;
    ctx.globalAlpha = 1 - 0.55 * clamp((since - flyAt) / 0.5);
    let before = 0;
    lines.forEach((line, i) => {
      const count = Math.min(line.length, Math.floor(typed - before));
      if (count > 0) {
        const { picture, pad } = this.write(line, size, '#eef1ff');
        const w = count * size + pad;
        ctx.drawImage(
          picture,
          0,
          0,
          w,
          picture.height,
          x - pad,
          y + i * high - pad,
          w,
          picture.height,
        );
      }
      if (typed < total && typed >= before && typed < before + line.length) {
        ctx.fillStyle = '#ffd75e';
        ctx.fillRect(x + Math.max(0, count) * size + 2, y + i * high - 1, size - 4, size + 2);
      }
      before += line.length;
    });
    ctx.globalAlpha = 1;
    if (calm || since < flyAt) return;
    before = 0;
    lines.forEach((line, i) => {
      for (const word of line.matchAll(/\S+/g)) {
        const at = before + word.index;
        const go = clamp((since - flyAt - (at / total) * 0.45) / 0.5);
        if (go <= 0 || go >= 1) continue;
        const e = go * go;
        const k = 1 - e * 0.65;
        const { picture } = this.write(word[0], size, '#ffd75e');
        const x0 = x + word.index * size;
        const y0 = y + i * high;
        ctx.drawImage(
          picture,
          x0 + (CHUTE.x - x0) * e,
          y0 + (CHUTE.y - y0) * e - Math.sin(e * Math.PI) * 26 * (noise(at) - 0.3),
          picture.width * k,
          picture.height * k,
        );
      }
      before += line.length;
    });
  }

  // ---- a whole frame

  draw(t: number, input: SceneInput): void {
    const { ctx } = this;
    ctx.clearRect(0, 0, WIDTH, HEIGHT);
    ctx.imageSmoothingEnabled = true;
    const m = input.making;
    const since = m ? Math.max(0, t - m.at) : 0;
    const shaking = input.calm ? 0 : Math.round(Math.sin(t * 50));
    if (m) this.making(t, m, since, input, shaking);
    else this.show(t, input, shaking);
    this.button(t, m, since, input);
  }

  private show(t: number, { show, showAt, calm }: SceneInput, shaking: number) {
    if (!show) return this.machine({ lit: 0, inside: () => this.blueprint(t, false) });
    const a = Math.max(0, t - showAt);
    const work = a > SHOW.work && a < SHOW.done;
    const done = a >= SHOW.done;
    this.machine({
      shake: work ? shaking : 0,
      lit: done ? 9 : work ? Math.ceil(((a - SHOW.work) / (SHOW.done - SHOW.work)) * 9) : 0,
      sign: a > SHOW.name ? show.title.toUpperCase() : '',
      pop: calm ? 1 : 1 + 0.25 * clamp(1 - (a - SHOW.name) / 0.18),
      plate: done ? show.sign : '',
      inside: () => (done ? this.cover(show, a - SHOW.done) : this.blueprint(t, work)),
    });
    this.reading(show.lines, 52, 136, a, SHOW.type, SHOW.fly, calm);
    if (done && !calm) this.burst(a - SHOW.done);
  }

  private making(t: number, m: MakingState, a: number, input: SceneInput, shaking: number) {
    const { calm } = input;
    switch (m.step) {
      case 'listen': {
        const on = m.openAt !== null && a > TIMES.jump;
        const left = Math.max(0, 45 - Math.floor(on ? t - m.openAt! : 0));
        return this.machine({
          sign: on ? 'LISTENING' : '',
          plate: on ? `0:${String(left).padStart(2, '0')}` : '',
          lit: on ? Math.round(input.level * 9) : 0,
          inside: () => (on ? this.wave(input.level) : this.blueprint(t, false)),
        });
      }
      case 'hear': {
        const thinking = m.heard === null || t < m.heardAt;
        const b = t - m.heardAt;
        const fly = TIMES.type + readingTime(m.heard ?? '');
        const gulp = !thinking && b > fly;
        this.machine({
          sign: thinking ? 'HMM...' : 'GOT IT',
          lit: gulp
            ? Math.ceil(((b - fly) / TIMES.fly) * 3)
            : thinking
              ? (Math.floor(t * 3) % 9) + 1
              : 0,
          shake: gulp ? shaking : 0,
          inside: () => this.blueprint(t, thinking || gulp),
        });
        if (!thinking) this.reading(heardLines(m), 52, 136, b, TIMES.type, fly, calm);
        return;
      }
      case 'photo':
        return this.machine({ sign: "WHO'S THE HERO?", lit: 3, inside: () => this.shutters(0) });
      case 'camera':
      case 'count': {
        const counting = m.step === 'count';
        const open = counting ? 1 : m.openAt === null ? 0 : ease(clamp((t - m.openAt) / 0.45));
        const left = 3 - Math.floor(a / TIMES.tick);
        this.machine({
          sign: counting ? 'SMILE!' : 'LOOK IN HERE',
          lit: counting ? 9 - 3 * Math.max(0, left) : 3,
          clear: open > 0,
          inside: () => {
            if (open > 0) this.oval(counting ? '#ffd75e' : 'rgba(255,255,255,.8)');
            // Rattling while the camera wakes up.
            this.shutters(open || (calm ? 0 : Math.abs(Math.sin(a * 18)) * 0.05));
            if (counting && left > 0)
              this.centred(
                String(left),
                SCREEN.x + SCREEN.w - 46,
                SCREEN.y + SCREEN.h / 2,
                56,
                '#ffd75e',
                10,
                1 - ((a % TIMES.tick) / TIMES.tick) * 0.25,
              );
          },
        });
        return;
      }
      case 'oops':
        return this.machine({
          lit: 0,
          inside: () => {
            if (m.trouble === 'camera') return this.shutters(0);
            this.ctx.fillStyle = '#0a1330';
            this.ctx.fillRect(SCREEN.x, SCREEN.y, SCREEN.w, SCREEN.h);
            this.centred('?', SCREEN.x + SCREEN.w / 2 + 4, SCREEN.y + SCREEN.h / 2, 72, '#ffd75e');
          },
        });
      case 'ready':
        return this.machine({
          sign: 'YOUR GAME',
          plate: m.draft.type ? kindOf(m.draft.type).sign : 'ANY TYPE',
          lit: 6,
          inside: () => {
            this.card(m, t);
            this.flash(t - m.snappedAt, 0.4, '255,255,255');
          },
        });
      default: {
        // Started: it works until the server has answered, then shows the room.
        const run = clamp((a - TIMES.jump) / 1.3);
        const since = m.doneAt === null ? -1 : t - m.doneAt;
        const done = m.step === 'dive' || since >= 0;
        this.machine({
          sign: 'YOUR GAME',
          plate: 'STARTING',
          lit: done ? 9 : run < 1 ? 6 + Math.ceil(run * 3) : 1 + (Math.floor(t * 6) % 9),
          shake: run > 0 && !done ? shaking * 2 : 0,
          clear: done && m.room !== null,
          // The whole room by the time it fills the screen (screen.tsx).
          more: m.step === 'dive' ? 4 * clamp(a * 5) : 0,
          inside: () => {
            if (!done) return run > 0 ? this.blueprint(t, true) : this.card(m, t);
            if (m.room === null) this.blueprint(t, true);
            this.flash(since, 0.35, '255,240,200');
          },
        });
        if (m.step === 'start' && !calm) this.burst(since);
      }
    }
  }

  /** The button, and the one who presses it. */
  private button(t: number, m: MakingState | null, a: number, { leftAt, level }: SceneInput) {
    const { ctx } = this;
    const step = m?.step;
    const press = step === 'listen' || step === 'start';
    const down = step === 'dive' || (press && a > TIMES.jump);
    const asks =
      !m ||
      step === 'photo' ||
      step === 'camera' ||
      step === 'oops' ||
      (step === 'ready' && m.row === START_ROW);
    if (asks) {
      ctx.globalAlpha = 0.4 + 0.6 * (0.5 + 0.5 * Math.sin(t * 3.4));
      ctx.drawImage(this.glow, BUTTON_X - 130, FLOOR - 190);
      ctx.globalAlpha = 1;
    }
    const p = PARTS[down ? 'buttonDown' : 'buttonUp'];
    this.part(down ? 'buttonDown' : 'buttonUp', BUTTON_X - p.w / 2, FLOOR + 18 - p.h);

    const hop = (h: number) => 1 + Math.min(5, Math.floor(h * 6));
    if (press && a < TIMES.jump + 0.05) {
      const h = clamp(a / (TIMES.jump + 0.05));
      const x = WAIT_X - (WAIT_X - BUTTON_X) * h;
      return this.robot(x, Math.sin(h * Math.PI) * 80 + h * ON_BUTTON, hop(h), -1);
    }
    if (step === 'listen') return this.robot(BUTTON_X, ON_BUTTON + Math.round(level * 3), 0, 1);
    if (step === 'start') {
      // Off the button and into the room on the machine's screen.
      const h = m!.doneAt === null ? 0 : clamp((t - m!.doneAt - 0.15) / 0.75);
      if (h >= 1) return;
      const x = BUTTON_X + (MIDDLE - BUTTON_X) * h;
      const up = ON_BUTTON * (1 - h) + 150 * h + Math.sin(h * Math.PI) * 130;
      return this.robot(x, up, h ? hop(h) : 0, 1 - 0.55 * h * h);
    }
    if (step === 'dive') return;
    const h = clamp((t - Math.max(leftAt, m?.flungAt ?? -99)) / 0.55);
    if (h >= 1) return this.robot(WAIT_X, 0, 0, 1, true);
    const x = BUTTON_X + (WAIT_X - BUTTON_X) * h;
    this.robot(x, ON_BUTTON * (1 - h) + Math.sin(h * Math.PI) * 90, hop(h), 1);
  }
}

const wrapped = new WeakMap<MakingState, { heard: string; lines: string[] }>();
/** What was heard, as the plate shows it. */
export function heardLines(m: MakingState): string[] {
  const heard = m.heard ?? '';
  const known = wrapped.get(m);
  if (known?.heard === heard) return known.lines;
  const lines =
    m.field === 'name' ? wrapWords(heard, 28, 2) : wrapWords(quoted(heard), 28, HEARD_LINES);
  wrapped.set(m, { heard, lines });
  return lines;
}

// Flies a ship by itself, for the attract mode and the library's previews:
// one bot for the vertical and the horizontal shooters, old and painted. It
// lines up with what it can shoot, fetches what floats by, keeps to the way
// through the rock, and steers off anything about to hit it.
import type { HeldButtons } from '@sparkade/engine';

const STEP = 1 / 60;
const THINK_EVERY = 3;
/** How far ahead it looks, and in how many looks. */
const AHEAD = 1;
const LOOKS = 12;
/** The rock ahead, seen in cells this large. */
const COL = 16;
const ROW = 12;
const COLUMNS = 20;
const SHOT_SPEED = 340;

export interface FlierThing {
  x: number;
  y: number;
  vx: number;
  vy: number;
  w: number;
  h: number;
  /** A beam or a strike to come: when it hurts, in seconds from now. */
  from?: number;
  until?: number;
}

/** What the bot sees of the game: what a player sees, in numbers. Everything
 * is in the world's units, places are middles. */
export interface FlierView {
  /** The way its shots go. */
  fires: 'up' | 'right';
  x: number;
  y: number;
  /** The part of the ship that can be hit. */
  w: number;
  h: number;
  speed: number;
  /** How fast the world carries it along to the right by itself. */
  drift: number;
  bounds: { left: number; top: number; right: number; bottom: number };
  safe: boolean;
  /** What hurts, and what can be shot. */
  threats: readonly FlierThing[];
  targets: readonly FlierThing[];
  loot: readonly FlierThing[];
  /** Whether the ship would touch rock with its middle there. */
  rock?: (x: number, y: number) => boolean;
  /** What holding X does; 'charge' keeps the guns silent, 'both' does not. */
  arm: 'charge' | 'both' | 'lock' | 'switch';
  fast: boolean;
  bombs: number;
  rolls: boolean;
}

export class FlierPilot {
  private t = 0;
  private frame = 0;
  private ax = 0;
  private ay = 0;
  private rockAhead = new Map<number, Uint8Array>();
  private rockOf: FlierView['rock'];
  private worst = 0;
  private bombT = 0;
  private roll: { way: number; step: number } | null = null;
  private rollT = 0;
  private before = { A: false, B: false };

  think(view: FlierView): HeldButtons {
    this.t += STEP;
    this.bombT = Math.max(0, this.bombT - STEP);
    this.rollT = Math.max(0, this.rollT - STEP);
    if (this.frame++ % THINK_EVERY === 0) this.steer(view);
    const held: HeldButtons = { Y: true };
    if (this.ax) held[this.ax < 0 ? 'LEFT' : 'RIGHT'] = true;
    if (this.ay) held[this.ay < 0 ? 'UP' : 'DOWN'] = true;

    if (view.targets.length) {
      const cycle = this.t % (view.arm === 'both' ? 1.1 : 3.6);
      held.X =
        view.arm === 'switch'
          ? this.t % 6 < 0.1
          : cycle < (view.arm === 'lock' ? 1.4 : view.arm === 'charge' ? 0.95 : 1);
    }
    held.A = !view.fast && !this.before.A;
    held.B = this.worst > 200 && view.bombs > 0 && this.bombT === 0 && !this.before.B;
    if (held.B) this.bombT = 4;
    this.before = { A: !!held.A, B: !!held.B };

    // Two taps roll it out from under what it cannot get clear of.
    if (view.rolls && !this.roll && this.worst > 120 && this.rollT === 0) {
      const { left, right } = view.bounds;
      this.roll = { way: view.x < (left + right) / 2 ? 1 : -1, step: 0 };
      this.rollT = 2.5;
    }
    if (this.roll) {
      held.LEFT = held.RIGHT = false;
      const { step, way } = this.roll;
      if (step === 2 || step === 3 || step >= 6) held[way < 0 ? 'LEFT' : 'RIGHT'] = true;
      if (this.roll.step++ >= 10) this.roll = null;
    }
    return held;
  }

  private steer(view: FlierView): void {
    const want = this.place(view);
    const reach = AHEAD * view.speed;
    const threats = view.threats.filter((one) => {
      const { drift } = view;
      const wide = one.w / 2 + view.w / 2 + 6 + reach + Math.abs(one.vx - drift) * AHEAD;
      const high = one.h / 2 + view.h / 2 + 6 + reach + Math.abs(one.vy) * AHEAD;
      return Math.abs(one.x - view.x) < wide && Math.abs(one.y - view.y) < high;
    });
    let best = { ax: 0, ay: 0 };
    let least = Infinity;
    let harm = 0;
    for (const seconds of [0.25, 0.7])
      for (let ax = -1; ax <= 1; ax++)
        for (let ay = -1; ay <= 1; ay++) {
          if (seconds > 0.25 && !ax && !ay) continue;
          const tried = this.tryOut(view, threats, want, ax, ay, seconds);
          const cost = tried.cost - (ax === this.ax && ay === this.ay ? 2 : 0);
          if (cost >= least) continue;
          least = cost;
          harm = tried.harm;
          best = { ax, ay };
        }
    this.ax = best.ax;
    this.ay = best.ay;
    this.worst = view.safe ? 0 : harm;
  }

  /** What it comes to, to go one way for a while and then hold still. */
  private tryOut(
    view: FlierView,
    threats: readonly FlierThing[],
    want: { x: number; y: number; pull: number },
    ax: number,
    ay: number,
    seconds: number,
  ): { cost: number; harm: number } {
    const { bounds, drift } = view;
    const speed = view.speed * (ax && ay ? 0.7071 : 1);
    const dt = AHEAD / LOOKS;
    let { x, y } = view;
    let harm = 0;
    let cost = 0;
    for (let n = 1; n <= LOOKS; n++) {
      const t = n * dt;
      const go = t <= seconds + dt / 2 ? speed * dt : 0;
      const shift = drift * t;
      const nx = Math.min(
        bounds.right + shift,
        Math.max(bounds.left + shift, x + drift * dt + ax * go),
      );
      const ny = Math.min(bounds.bottom, Math.max(bounds.top, y + ay * go));
      if (view.rock?.(nx, ny)) {
        // Rock stops it; at the back of the screen it is crushed.
        cost += 3;
        if (view.rock(nx, y)) {
          if (x < bounds.left + shift + 2) harm = Math.max(harm, 260 * (1.2 - t));
          else cost += 8;
        } else x = nx;
        if (!view.rock(x, ny)) y = ny;
      } else {
        x = nx;
        y = ny;
      }
      if (view.safe && t < 0.4) continue;
      for (const one of threats) {
        if (t < (one.from ?? 0) - dt || t > (one.until ?? AHEAD)) continue;
        const dx = Math.abs(one.x + one.vx * t - x) - (one.w + view.w) / 2;
        const dy = Math.abs(one.y + one.vy * t - y) - (one.h + view.h) / 2;
        if (dx < 2 && dy < 2) harm = Math.max(harm, 260 * (1.2 - t));
        else if (dx < 7 && dy < 7) cost += 6 * (1.2 - t);
      }
    }
    const shift = drift * AHEAD;
    const offX = Math.abs(want.x + shift - x);
    const offY = Math.abs(want.y - y);
    cost += view.fires === 'up' ? offX * want.pull + offY * 0.25 : offY * want.pull + offX * 0.25;
    return { cost: cost + harm, harm };
  }

  /** Where it would like to be now. */
  private place(view: FlierView): { x: number; y: number; pull: number } {
    const { bounds } = view;
    const up = view.fires === 'up';
    const width = bounds.right - bounds.left;
    const height = bounds.bottom - bounds.top;
    // With nothing to shoot it swings to and fro in the middle.
    const idle = Math.sin(this.t * 0.8) * 0.2;
    const place = up
      ? { x: bounds.left + width * (0.5 + idle), y: bounds.bottom - height * 0.12, pull: 0.5 }
      : { x: bounds.left + width * 0.2, y: bounds.top + height * (0.5 + idle), pull: 0.5 };

    let least = Infinity;
    for (const one of view.targets) {
      const ahead = up ? view.y - one.y : one.x - view.x;
      if (ahead < 12 || ahead > 480) continue;
      const lead = ahead / SHOT_SPEED;
      const at = up ? one.x + one.vx * lead : one.y + one.vy * lead;
      const aside = Math.abs(at - (up ? view.x : view.y));
      const worth = aside + ahead * 0.25;
      if (worth >= least) continue;
      least = worth;
      if (up) place.x = at;
      else place.y = at;
    }
    let nearest = 200;
    for (const one of view.loot) {
      const far = Math.hypot(one.x - view.x, one.y - view.y);
      if (far >= nearest) continue;
      nearest = far;
      const t = Math.min(1, far / (view.speed + 40));
      place.x = one.x + (one.vx - view.drift) * t;
      place.y = one.y + one.vy * t;
      place.pull = 0.7;
    }
    if (view.rock) this.keepToTheWay(view, place);
    return place;
  }

  /** Moves a wanted height to one from which the rock lets it on. */
  private keepToTheWay(view: FlierView, place: { y: number; pull: number }): void {
    if (this.rockOf !== view.rock) {
      this.rockOf = view.rock;
      this.rockAhead.clear();
    }
    const rows = Math.ceil((view.bounds.bottom + ROW) / ROW);
    const first = Math.floor(view.x / COL);
    const shut = (column: number): Uint8Array => {
      let cells = this.rockAhead.get(column);
      if (!cells) {
        cells = Uint8Array.from({ length: rows }, (_, row) => {
          const y = (row + 0.5) * ROW;
          return y < view.bounds.top ||
            y > view.bounds.bottom ||
            view.rock!((column + 0.5) * COL, y)
            ? 1
            : 0;
        });
        this.rockAhead.set(column, cells);
        this.rockAhead.delete(column - COLUMNS * 2);
      }
      return cells;
    };
    // From the far end back: how much climbing and diving is left from each cell.
    const NONE = 1e6;
    let left = new Float32Array(rows);
    let here = left;
    for (let column = first + COLUMNS; column >= first + 1; column--) {
      const cells = shut(column);
      here = new Float32Array(rows);
      for (let row = 0; row < rows; row++)
        here[row] = cells[row]
          ? NONE
          : Math.min(left[row]!, (left[row - 1] ?? NONE) + 0.7, (left[row + 1] ?? NONE) + 0.7);
      for (let row = 1; row < rows; row++)
        if (!cells[row]) here[row] = Math.min(here[row]!, here[row - 1]! + 1);
      for (let row = rows - 2; row >= 0; row--)
        if (!cells[row]) here[row] = Math.min(here[row]!, here[row + 1]! + 1);
      left = here;
    }
    const now = Math.max(0, Math.min(rows - 1, Math.floor(view.y / ROW)));
    let best = now;
    let least = Infinity;
    for (let row = 0; row < rows; row++) {
      if (here[row]! >= NONE) continue;
      const cost =
        here[row]! * 10 + Math.abs((row + 0.5) * ROW - place.y) * 0.35 + Math.abs(row - now) * 3;
      if (cost < least) [best, least] = [row, cost];
    }
    if (least === Infinity) return;
    const y = (best + 0.5) * ROW;
    if (Math.abs(place.y - y) > ROW / 2) place.y = y;
    // Rock right ahead: getting out of its way comes before anything else.
    if (here[now]! >= NONE || here[now]! > least / 10 + 3) place.pull = 1.6;
  }
}

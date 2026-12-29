// Plays a hook's game by its real rules, as ./pilot.ts plays one of two worlds.
import type { Adventure2Room } from '@sparkade/shared';
import { EIGHT, findHookWay, type HookQuestion, type HookStep } from './hook-solve';
import type { HookSim } from './hook-sim';
import { Pilot, STILL, sign, withoutBars } from './pilot';
import type { Foe, Guardian, SimInput } from './sim';
import type { Question } from './solve';
import { T, at, cell, isRim } from './tiles';

/** Hooks things from no further than this, to be on the safe side. */
const SURE = 124;

export class HookPilot extends Pilot {
  private steps: HookStep[] = [];
  private thrown = false;
  /** What the steps are for, in a fight, and till when they hold: whoever they
   * lead to is on the move too. */
  private errand = { why: '', till: 0, vain: false };
  private resets = 0;
  /** The side it steps to from a charge, and when it last did. */
  private dodge = { side: 1, at: -9 };

  constructor(
    override readonly sim: HookSim,
    opts: { treasures?: boolean } = {},
  ) {
    super(sim, opts);
  }

  override input(): SimInput {
    const { sim } = this;
    if (`${sim.area}:${sim.ix}` !== this.lastRoom || sim.hero.fallen > 0 || sim.hero.knock > 0) {
      this.steps = [];
      this.thrown = false;
    }
    if (sim.zip || sim.line || sim.hauling) return STILL;
    return super.input();
  }

  // ---- getting about

  private look(to: HookQuestion['to']): HookStep[] | null {
    const { sim } = this;
    const { hero } = sim;
    const barred = sim.room.bars === 'plates' || sim.room.bars === 'rings' || !sim.open();
    const room: Adventure2Room = barred ? sim.room : withoutBars(sim.room);
    return (
      findHookWay(room, {
        tool: sim.hasTool,
        to,
        from: {
          x: cell(hero.x),
          y: cell(hero.y),
          stones: sim.stones,
          filled: [...sim.filled],
          pulled: sim.pulled,
        },
      })?.steps ?? null
    );
  }

  protected override goOn(to: Question['to']): SimInput {
    const input = this.follow(to);
    if (input) return input;
    // A crate in the wrong place: set the room right, as a player would.
    if (++this.resets > 6) throw new Error(`no way on in room ${this.lastRoom}`);
    this.sim.reset();
    return STILL;
  }

  /** The next thing to do on the way somewhere, or null when there is none. */
  private follow(to: HookQuestion['to']): SimInput | null {
    const { sim } = this;
    const p = sim.hero;
    const here = `${Math.round(p.x)},${Math.round(p.y)}`;
    this.stuck = here === this.was ? this.stuck + 1 : 0;
    this.was = here;
    if (this.stuck > 90) {
      this.steps = [];
      this.stuck = 0;
    }
    if (!this.steps.length) {
      const way = this.look(to);
      if (!way) return null;
      this.steps = way;
      this.thrown = false;
      // From the middle of the tile, as the way was found.
      if (way[0]?.do !== 'walk')
        this.steps.unshift({ do: 'walk', x: cell(p.x), y: cell(p.y), w: 0 });
      this.straighten(this.steps);
    }
    // On to the next step at once: a stop at every tile would start the walk anew.
    for (let step = this.steps[0]; step; step = this.steps[0]) {
      const input = this.carryOut(step);
      if (input) return input;
      this.straighten(this.steps);
    }
    return STILL;
  }

  /** What a step takes, or null when it is done. */
  private carryOut(step: HookStep): SimInput | null {
    const p = this.sim.hero;
    if (step.do === 'hook') {
      if (this.thrown) {
        this.thrown = false;
        this.steps.shift();
        const landed = cell(p.x) === step.x && cell(p.y) === step.y;
        if (!landed) this.steps = [];
        else if (step.kind === 'post') this.steps.unshift({ ...step, do: 'walk', w: 0 });
        return STILL;
      }
      this.thrown = true;
      return { ...STILL, x: step.dx, y: step.dy, tool: true };
    }
    if (this.astray(step)) {
      this.steps = [];
      return STILL;
    }
    // Standing still in the middle of the tile, before a throw.
    const throws = this.steps[1]?.do === 'hook';
    const input = this.walkTo(step, throws);
    if (input) return input;
    // On ice it waits there till it stands; elsewhere it does at once.
    if (throws && this.sim.slick && Math.hypot(p.vx, p.vy) > 5) return STILL;
    this.steps.shift();
    return null;
  }

  // ---- fighting

  /** Whoever cannot come near, and keeps no bars down, is left alone. */
  protected override nearest(): { foe: Foe; d: number } | null {
    const { sim } = this;
    const near = super.nearest();
    if (!near || sim.room.bars === 'foes' || near.d < (this.busy ? 48 : 30)) return near;
    return sim.clear(0, sim.hero, near.foe, 'hero', 6) ? near : null;
  }

  /** The way to throw that catches it from here, if any does. */
  private aimAt(what: Foe | Guardian): { x: number; y: number } | null {
    for (const [x, y] of EIGHT) if (this.sim.target(x, y)?.what === what) return { x, y };
    return null;
  }

  protected override fight(foe: Foe, d: number): SimInput {
    const { sim } = this;
    const p = sim.hero;
    const [dx, dy] = [foe.x - p.x, foe.y - p.y];
    const still = foe.kind === 'archer';
    const back = still ? null : this.backOff(foe, d);
    if (back) return back;
    const straight = sim.clear(0, p, foe, 'hero', 6);
    if (sim.hasTool && foe.stun <= 0 && d > 26 && d < SURE) {
      // Whoever carries a shield or stands across a drop; now and then another.
      const best = foe.shielded || still || !straight || Math.floor(sim.time * 7) % 23 === 0;
      const aim = best ? this.aimAt(foe) : null;
      if (aim) return { ...STILL, ...aim, tool: true };
    }
    if (d < 30) return { ...STILL, ...this.towards(dx, dy), hit: p.again <= 0 };
    if (straight && !still) return { ...STILL, ...this.towards(dx, dy) };
    // To somewhere it can be hooked from.
    return (
      this.wayTo(`hook ${foe.kind}`, (x, y) => {
        const far = Math.hypot(foe.x - x, foe.y - y);
        return far > 28 && far < SURE - 12 && sim.clear(0, { x, y }, foe, 'thrown', 2);
      }) ?? STILL
    );
  }

  /** On the way to the nearest place that will do, given in world units. */
  private wayTo(why: string, any: (x: number, y: number) => boolean): SimInput | null {
    const { time } = this.sim;
    if (this.errand.why !== why || time > this.errand.till) {
      this.steps = [];
      this.errand = { why, till: time + 1.2, vain: false };
    }
    // Looking all over for a place there is not takes long: not every frame.
    if (this.errand.vain) return null;
    const input = this.follow({ any: (x, y) => !isRim(x, y) && any(at(x), at(y)) });
    this.errand.vain = !input;
    return input;
  }

  protected override fightGuardian(): SimInput {
    const { sim } = this;
    const b = sim.guardian!;
    const p = sim.hero;
    const [dx, dy] = [b.x - p.x, b.y - p.y];
    const d = Math.hypot(dx, dy);
    if (b.state !== 'reel') {
      const near = this.nearest();
      if (near && near.d < 34 && b.state !== 'charge') return this.fight(near.foe, near.d);
    }
    if (b.state === 'aim' || b.state === 'charge') {
      if (b.state === 'aim' && b.t < b.need - 0.24) return STILL;
      return this.stepAside(b);
    }
    if (b.state === 'dragged') return STILL;
    if (b.state !== 'reel') return this.lure(b, d);
    if (b.hp <= 0) return this.dragIn(b);
    if (b.bare) {
      if (d >= 34) return this.near(b);
      return { ...STILL, ...(d < 14 ? {} : this.towards(dx, dy)), hit: p.again <= 0 };
    }
    if (d > 26 && d < SURE) {
      const aim = this.aimAt(b);
      if (aim) return { ...STILL, ...aim, tool: true };
    }
    return this.near(b);
  }

  /** Where it sees the hero, so that it charges. */
  protected override liking(x: number, y: number): number {
    return this.sim.clear(0, this.sim.guardian!, { x, y }, 'foe', 6) ? 40 : 0;
  }

  /** Whether a charge at whoever stands there ends at a drop, soon after. */
  private brink(b: Guardian, x: number, y: number): boolean {
    const { sim } = this;
    const d = Math.hypot(x - b.x, y - b.y) || 1;
    const [c, s] = [(x - b.x) / d, (y - b.y) / d];
    for (let far = d; far < d + 90; far += 6) {
      const [px, py] = [b.x + c * far, b.y + s * far];
      if (sim.free(0, px, py, b.r, 'guardian')) continue;
      const side = b.r * 0.9;
      return [-side, 0, side].some((k) =>
        sim.isDrop(0, cell(px + c * side - s * k), cell(py + s * side + c * k)),
      );
    }
    return false;
  }

  /** Keeps its distance, but in its sight; and once it is worn out, with a drop
   * behind, for it to stop at. */
  private lure(b: Guardian, d: number): SimInput {
    const { hero } = this.sim;
    const seen = (x: number, y: number) => !!this.liking(x, y) && Math.hypot(x - b.x, y - b.y) > 80;
    const last = b.hp <= 0;
    if (last && d > 70 && this.liking(hero.x, hero.y) && this.brink(b, hero.x, hero.y))
      return STILL;
    const input = last && this.wayTo('brink', (x, y) => seen(x, y) && this.brink(b, x, y));
    if (input) return input;
    if (this.liking(hero.x, hero.y)) return d < 95 ? this.away() : STILL;
    return this.wayTo('lure', seen) ?? this.away();
  }

  private near(b: Guardian): SimInput {
    const { sim } = this;
    const p = sim.hero;
    if (sim.clear(0, p, b, 'hero', 6)) return { ...STILL, ...this.towards(b.x - p.x, b.y - p.y) };
    return this.wayTo('near', (x, y) => Math.hypot(x - b.x, y - b.y) < 2.4 * T) ?? this.away();
  }

  private stepAside(b: Guardian): SimInput {
    const { sim } = this;
    const p = sim.hero;
    const [s, c] = [Math.sin(b.aim), Math.cos(b.aim)];
    const way = (k: number) => ({ x: sign(s * k, 0.4), y: sign(-c * k, 0.4) });
    const free = (k: number, far: number) =>
      sim.free(0, p.x + way(k).x * far, p.y + way(k).y * far, 6, 'hero');
    // The side it is on, if there is room: made up its mind, it stays with that.
    if (sim.time - this.dodge.at > 0.1) {
      const side = s * (p.x - b.x) - c * (p.y - b.y) > 0 ? 1 : -1;
      this.dodge.side = free(side, 14) ? side : -side;
    }
    this.dodge.at = sim.time;
    return free(this.dodge.side, 3) ? { ...STILL, ...way(this.dodge.side) } : STILL;
  }

  /** From across a drop, one pull and it is in it. */
  private dragIn(b: Guardian): SimInput {
    const { sim } = this;
    const over = (x: number, y: number) => {
      const d = Math.hypot(x - b.x, y - b.y);
      // Not past the middle of the way: it is only pulled up to the hero.
      for (let far = 8; far < Math.min(d - 34, 170); far += 5) {
        const k = far / d;
        if (sim.isDrop(0, cell(b.x + (x - b.x) * k), cell(b.y + (y - b.y) * k))) return true;
      }
      return false;
    };
    const p = sim.hero;
    const d = Math.hypot(b.x - p.x, b.y - p.y);
    if (d < SURE && over(p.x, p.y)) {
      const aim = this.aimAt(b);
      if (aim) return { ...STILL, ...aim, tool: true };
    }
    // Nowhere now: it has to be led to a better place.
    const good = (x: number, y: number) =>
      Math.hypot(x - b.x, y - b.y) < SURE - 8 && sim.clear(0, { x, y }, b, 'thrown') && over(x, y);
    return this.wayTo('drag', good) ?? this.away();
  }
}

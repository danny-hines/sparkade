// A room of adventure2 as it is seen and heard: the scene (./scene.ts) with what
// happens in the rules (./sim.ts) shown and sounded, the view that slides from
// room to room, the other world that spreads over this one, and the flashes and
// fades over it all. The game (./game.ts) and its waiting room
// (../test-dungeon/dungeon.ts) both play in it.
import type { Adventure2Room, Adventure2Weapon } from '@sparkade/shared';
import type { BossDeath, EngineContext } from '@sparkade/engine';
import { HookSim } from './hook-sim';
import type { Look } from './look';
import { Scene, type SceneColours } from './scene';
import { other, type Adventure2Sim, type SimEvent } from './sim';
import { ADVENTURE2_SOUNDS, soundFor } from './sounds';
import { BREATH_S, ROOM_H, ROOM_W } from './tiles';

/** Of the strip above the room. */
export const TOP = 22;
export const BOTTOM = TOP + ROOM_H;
/** Seconds the view takes from room to room, and a crossing to spread. */
const SLIDE_S = 0.4;
const WIPE_S = 0.3;
const FADE_S = 0.35;

/** `text` in at most two lines, one when `width` letters are enough. */
export function twoLines(text: string, width: number): string[] {
  if (text.length <= width) return [text];
  const middle = text.length / 2;
  const breaks = [...text.matchAll(/ /g)].map((m) => m.index);
  const at = breaks.sort((a, b) => Math.abs(a - middle) - Math.abs(b - middle))[0];
  return at === undefined ? [text] : [text.slice(0, at), text.slice(at + 1)];
}

/** What stands in one of the rooms beside what the rules know of, its feet `y`
 * down. */
export interface Stander {
  ix: number;
  y: number;
  draw(x: CanvasRenderingContext2D): void;
}

export class RoomView {
  readonly scene: Scene;
  /** The guardian goes down. */
  death: BossDeath | null = null;
  /** White over the room, 0 to 1; it fades by itself. */
  flash = 0;
  standers: readonly Stander[] = [];
  private hook: HookSim | null;
  /** The room the view slides away from, and which way. */
  private slide: { t: number; from: number; room: Adventure2Room; dx: number; dy: number } | null =
    null;
  private fade = 0;
  private wipe: { t: number; x: number; y: number } | null = null;

  constructor(
    private engine: EngineContext,
    private sim: Adventure2Sim,
    private worn: Look,
    colours: SceneColours,
    weapon: Adventure2Weapon,
  ) {
    this.scene = new Scene(engine.renderer.ctx, worn, colours, weapon);
    this.hook = sim instanceof HookSim ? sim : null;
    engine.particles.soft = true;
    engine.camera.snap(0, -TOP);
    void engine.sfx.add?.(ADVENTURE2_SOUNDS);
  }

  /** What everything is drawn with. */
  get look(): Look {
    return this.worn;
  }
  wear(look: Look): void {
    this.worn = this.scene.look = look;
  }

  get sliding(): boolean {
    return !!this.slide;
  }
  /** Something is on its way over the whole room. */
  get turning(): boolean {
    return !!(this.slide || this.wipe || this.fade);
  }

  /** Nothing left over from the room before. */
  settle(): void {
    this.slide = null;
    this.wipe = null;
    this.scene.clear();
    this.engine.particles.clear?.();
  }

  /** The room comes back out of the dark. */
  fadeIn(): void {
    this.fade = FADE_S;
  }

  /** Into another of an area's rooms: the view slides with the hero through a
   * door, and fades when a pool led there. True when it slides. */
  moveOn(from: number, rooms: readonly Adventure2Room[]): boolean {
    this.settle();
    const { sim } = this;
    const room = rooms[from]!;
    const [dx, dy] = [sim.room.cell[0] - room.cell[0], sim.room.cell[1] - room.cell[1]];
    if (room.doors.some((door) => door.to === sim.ix) && !room.back)
      this.slide = { t: 0, from, room, dx, dy };
    else this.fadeIn();
    return !!this.slide;
  }

  tick(dt: number): void {
    this.scene.tick(dt);
    this.fade = Math.max(0, this.fade - dt);
    this.flash = Math.max(0, this.flash - dt * 3);
    if (this.wipe && (this.wipe.t += dt) > WIPE_S) this.wipe = null;
  }

  /** Slides on; true once it is there. */
  slideOn(dt: number): boolean {
    if (this.slide && (this.slide.t += dt) >= SLIDE_S) this.slide = null;
    return !this.slide;
  }

  burst(x: number, y: number, n: number, color: string, speed = 90, life = 0.4): void {
    this.engine.particles.burst(x, y, n, { color, speed, life, gravity: 0, size: 2.2 });
  }

  /** Shows and sounds what happened in the rules. */
  happened(e: SimEvent): void {
    const { scene, engine, sim } = this;
    const { x, y } = e;
    const { glow } = this.worn;
    const here = e.w === sim.w;
    const name = soundFor(e.type);
    if (name && (here || e.type === 'slam')) engine.sfx.play(name);
    switch (e.type) {
      case 'wound':
        this.burst(x, y, e.big ? 16 : 9, '#ffffff', 130, 0.25);
        engine.shake(90, e.big ? 4 : 2);
        break;
      case 'clang':
        this.burst(x, y, 7, '#ffe9a8', 120, 0.2);
        break;
      case 'bat':
        scene.ring(x, y, 14, '#ffffff', 0.2);
        break;
      case 'down':
      case 'fall':
        if (e.type === 'fall') scene.sink(x, y, 7, '#5b3a3a');
        else this.burst(x, y, 18, glow[e.w], 120, 0.5);
        scene.ring(x, y, 22, '#ffffff');
        break;
      case 'hurt':
      case 'gasp':
        this.burst(x, y, 12, '#ff8a6a', 130, 0.35);
        engine.shake(160, 4);
        break;
      case 'dead':
        this.burst(x, y, 26, '#ffd0a0', 150, 0.7);
        engine.shake(300, 5);
        break;
      case 'cross':
        this.wipe = { t: 0, x, y };
        break;
      case 'deny':
        scene.ring(x, y, 14, '#ff6a5a', 0.25);
        break;
      case 'push':
        this.burst(x, y + 6, 5, '#d8d4c8', 40, 0.3);
        break;
      case 'bite':
      case 'clink':
        this.burst(x, y - 6, 5, '#ffe9a8', 90, 0.18);
        break;
      case 'land':
        this.burst(sim.hero.x, sim.hero.y + 5, 7, '#d8d4c8', 60, 0.3);
        break;
      case 'ring':
        scene.ring(x, y, 22, '#ffe9a8', 0.4);
        engine.shake(90, 2);
        break;
      case 'strip':
        if (!e.big) scene.lose(x, y, sim.hero);
        this.burst(x, y - 8, e.big ? 22 : 10, '#dfe6f2', 150, 0.45);
        engine.shake(120, e.big ? 4 : 2);
        break;
      case 'crash':
        this.burst(x, y - 6, 18, '#d8d4c8', 140, 0.5);
        engine.shake(320, 6);
        break;
      case 'fill':
        this.burst(x, y, 16, '#c9c5ba', 80, 0.5);
        engine.shake(140, 3);
        break;
      case 'bars':
        this.flash = 0.35;
        break;
      case 'item':
        scene.ring(x, y, 44, glow[sim.w], 0.7);
        this.burst(x, y, 20, '#ffffff', 110, 0.6);
        break;
      case 'heart':
        this.burst(x, y, 9, '#ff6f91', 70);
        break;
      case 'gem':
        this.burst(x, y - 4, 10, '#ffd75e', 90);
        scene.ring(x, y - 4, 16, '#fff3b8', 0.25);
        break;
      case 'pop':
        this.burst(x, y, 4, '#ff9b7a', 50, 0.2);
        break;
      case 'slam':
        engine.shake(here ? 380 : 160, here ? 7 : 3);
        if (here) for (const r of [60, 140, 260]) scene.ring(x, y, r, '#ff6a5a', 0.5);
        break;
      case 'bossCross':
      case 'phase':
      case 'call':
        scene.ring(x, y, 50, '#c58bff', 0.5);
        break;
      default:
    }
  }

  /** Runs `draw` with the room's own corner at 0, 0 and nothing outside it. */
  within(draw: (x: CanvasRenderingContext2D) => void): void {
    const { ctx } = this.engine.renderer;
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, TOP, ROOM_W, ROOM_H);
    ctx.clip();
    ctx.translate(0, TOP);
    draw(ctx);
    ctx.restore();
  }

  render(): void {
    this.within((x) => {
      this.room(x);
      this.veils(x);
    });
  }

  /** The room, everything in it, and what flies over it. */
  room(ctx: CanvasRenderingContext2D): void {
    const { sim, scene, slide, wipe, hook, death } = this;
    scene.extras = this.standers.filter(({ ix }) => ix === sim.ix);
    if (slide) {
      const u = slide.t / SLIDE_S;
      const k = u * u * (3 - 2 * u);
      ctx.save();
      ctx.translate(-slide.dx * ROOM_W * k, -slide.dy * ROOM_H * k);
      const left = this.worn.ground(sim.area, slide.from, slide.room, 0);
      ctx.drawImage(left, 0, 0, ROOM_W, ROOM_H);
      for (const { ix, draw } of this.standers) if (ix === slide.from) draw(ctx);
      ctx.translate(slide.dx * ROOM_W, slide.dy * ROOM_H);
      scene.draw(sim, 0, true, null);
      ctx.restore();
    } else if (wipe) {
      const r = 20 + (wipe.t / WIPE_S) ** 1.6 * 560;
      scene.draw(sim, other(sim.w), false, null);
      ctx.save();
      ctx.beginPath();
      ctx.arc(wipe.x, wipe.y, r, 0, Math.PI * 2);
      ctx.clip();
      scene.draw(sim, sim.w, true, death);
      ctx.restore();
      ctx.strokeStyle = this.worn.glow[sim.w];
      ctx.lineWidth = 4;
      ctx.globalAlpha = 1 - wipe.t / WIPE_S;
      ctx.beginPath();
      ctx.arc(wipe.x, wipe.y, r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = 1;
    } else scene.draw(sim, sim.w, true, death);
    if (!slide) scene.effects();
    if (hook) scene.air(hook, slide ? 0 : 1);
    death?.draw(ctx, 0, 0, { hot: '#ff9b4a', core: '#fff3cf' }, 260);
  }

  /** The flash, the dark and the want of air over it. */
  veils(ctx: CanvasRenderingContext2D): void {
    const { sim } = this;
    const veil = (colour: string, alpha: number) => {
      if (alpha <= 0) return;
      ctx.globalAlpha = Math.min(1, alpha);
      ctx.fillStyle = colour;
      ctx.fillRect(0, 0, ROOM_W, ROOM_H);
      ctx.globalAlpha = 1;
    };
    veil('#ffffff', Math.max(this.flash, this.death?.flash ?? 0));
    veil('#000000', this.fade / FADE_S);
    if (sim.law === 'breath' && sim.w === 1) veil('#0a1030', 0.5 - sim.air / (BREATH_S * 0.6));
  }
}

// The hangar: what a player does while their painted shooter is being made.
// On the left monitor they fly a practice ship; behind it robot arms work on a
// bare frame until the player's own ship, just painted, takes its place; the
// right monitor shows what has been made. When the game can be played the
// doors open and the ship leaves through them. What happens is in ./state;
// this file draws it and sounds it.
//
// The shell makes one `Hangar`, boots a GameHost with its `spec` and
// `archetype`, and calls `state` as pieces of the game arrive. Launching calls
// `onEnter`: the shell then starts the real game.
//
// A vertical shooter's ship stands on the pad nose up and is seen from above; a
// horizontal one's lies across it and is seen from the side (`view`). That
// decides how both are drawn, on the pad and on the monitor.
//
// Drawn from the back: the bay, the doors and the sky, the ship, the arms, the
// desk with its monitors. Nothing changes its place in that order.
import {
  drawText,
  textWidth,
  wrapText,
  type ArchetypeRuntime,
  type EngineContext,
  type GameInstance,
  type HudState,
  type InputSnapshot,
} from '@sparkade/engine';
import {
  INTERNAL_HEIGHT,
  INTERNAL_WIDTH,
  type ControlLabel,
  type ShooterSpec,
} from '@sparkade/shared';
import { softGlow, type RoomPicture } from '../loading-room/art';
import { drawRollFrame, type ShooterRollSheet } from '../shooter/flight';
import type { RobotArm } from './arms';
import {
  HANGAR_PX,
  blueprint,
  hullOf,
  jetFlame,
  monitorGlass,
  practiceSheet,
  sideShip,
  standingShip,
  type ArmPartName,
  type HangarArt,
  type SideHangarArt,
  type SideShipPictures,
} from './art';
import { BAY, DOORS, LAUNCH, NEWS, PAD, SIDE_BAY, SIM, SIM_SHIP_H } from './layout';
import { sideFlight } from './side';
import { BUMP_S, TARGETS } from './sim';
import { hangarSpec } from './spec';
import {
  CHANGE,
  DOORS_OPENING_S,
  HangarState,
  LIFTOFF,
  flightAway,
  type HangarCue,
  type HangarNews,
  type HangarView,
} from './state';

const ACCENT = '#3fd0c9';
/** The hangar opens from a closed circle. It stays closed for the first
 * frames, which are slow: every picture is drawn for the first time. */
const FIRST_FRAMES = 3;
const OPEN_S = 0.6;
const MOST_SPARKS = 46;

const CONTROLS: Record<HangarView, ControlLabel[]> = {
  above: [
    { button: 'LEFT', label: 'Fly' },
    { button: 'RIGHT', label: 'Fly' },
    { button: 'Y', label: 'Fire' },
  ],
  side: [
    { button: 'UP', label: 'Fly' },
    { button: 'DOWN', label: 'Fly' },
    { button: 'Y', label: 'Fire' },
  ],
};

export interface Hangar {
  readonly spec: ShooterSpec;
  readonly archetype: ArchetypeRuntime;
  /** Report what has been made here; the hangar shows it in its own time. */
  readonly state: HangarState;
  /** The player's ship, painted: it takes the frame's place. One seen from the
   * side takes the practice ship's too: it has no other flight pictures. */
  showShip(picture: RoomPicture): void;
  /** Its flight pictures: it takes the practice ship's place on the monitor. */
  flyShip(roll: ShooterRollSheet): void;
}

export type HangarOptions = {
  onEnter(): void;
  /** What SELECT opens, if the shell has something to open. */
  select?: { label: string; open(): void };
} & ({ view?: 'above'; art: HangarArt } | { view: 'side'; art: SideHangarArt });

/** The player's own ship, as far as it is here. */
interface OwnShip {
  standing: RoomPicture | null;
  roll: ShooterRollSheet | null;
  side: SideShipPictures | null;
}

export function createHangar(options: HangarOptions): Hangar {
  const view = options.view ?? 'above';
  const bay = view === 'side' ? SIDE_BAY : BAY;
  const state = new HangarState(hullOf(options.art.frame, bay), Math.random, view);
  const own: OwnShip = { standing: null, roll: null, side: null };
  const showShip = (picture: RoomPicture): void => {
    if (view === 'side') {
      own.side = sideShip(picture);
      own.standing = own.side.standing;
      state.flyShip();
    } else own.standing = standingShip(picture);
    state.showShip(hullOf(own.standing, bay));
  };
  return {
    spec: hangarSpec(),
    state,
    archetype: {
      id: 'hangar',
      version: '1',
      controlHelp: options.select
        ? [...CONTROLS[view], { button: 'SELECT', label: options.select.label }]
        : CONTROLS[view],
      create: (engine) => new HangarGame(engine, options, state, own),
    },
    showShip,
    flyShip(roll) {
      if (view === 'side') return;
      const { sheet, level } = practiceSheet(roll);
      own.roll = sheet;
      // A build that never sent the ship by itself: its level frame is the
      // same ship, only smaller.
      if (!own.standing) showShip(level);
      state.flyShip();
    },
  };
}

const ease = (value: number): number => {
  const t = Math.max(0, Math.min(1, value));
  return t * t * (3 - 2 * t);
};

interface Spark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  t: number;
  life: number;
}
interface Puff {
  x: number;
  y: number;
  vx: number;
  t: number;
  size: number;
}

class HangarGame implements GameInstance {
  readonly result = null;
  private readonly art: HangarArt | SideHangarArt;
  private readonly glass = monitorGlass();
  private readonly flame = jetFlame();
  private readonly plan: HTMLCanvasElement;
  private readonly newsPage = document.createElement('canvas');
  private newsKey = '';
  private readonly sparks: Spark[] = [];
  private readonly puffs: Puff[] = [];
  private frames = 0;
  private openT = 0;
  private left = false;

  constructor(
    private readonly engine: EngineContext,
    private readonly options: HangarOptions,
    private readonly state: HangarState,
    private readonly own: OwnShip,
  ) {
    this.art = options.art;
    this.plan = blueprint(options.art.frame, ACCENT);
    this.newsPage.width = NEWS.w * HANGAR_PX;
    this.newsPage.height = NEWS.h * HANGAR_PX;
  }

  get hud(): HudState {
    const { score } = this.state.sim;
    return { score, lives: 0, health: 0, maxHealth: 0, keys: 0, bombs: 0 };
  }
  private get accent(): string {
    return this.state.accent ?? ACCENT;
  }

  start(): void {
    this.engine.music.playSong('theme');
  }

  restart(): void {
    this.state.sim.clear();
    this.state.sim.score = 0;
  }

  dispose(): void {
    this.engine.music.stopSong();
  }

  update(dt: number, input: InputSnapshot): void {
    if (this.frames < FIRST_FRAMES) return;
    this.openT += dt;
    const { select } = this.options;
    if (select && input.SELECT.pressed && this.state.launch === 'waiting') {
      select.open();
      return;
    }
    for (const cue of this.state.step(dt, input)) this.play(cue);
    this.stepSparks(dt);
  }

  private play(cue: HangarCue): void {
    const { sfx, music } = this.engine;
    if (cue.from === 'sim') {
      // A small machine's speaker, under the music.
      const sound = {
        shot: ['shoot', 0.28],
        hit: ['uiMove', 0.4],
        pop: ['hit', 0.55],
        star: ['pickup', 0.8],
        bump: ['hurt', 0.5],
        roll: ['jump', 0.6],
        dodge: ['pickup', 0.6],
      } as const;
      const [event, gain] = sound[cue.kind];
      sfx.play(event, { gain });
      return;
    }
    switch (cue.kind) {
      case 'news':
        sfx.play('uiMove', { gain: 0.5 });
        break;
      case 'gather':
        sfx.play('uiSelect');
        break;
      case 'changed':
      case 'ownShip':
        sfx.play('powerup');
        break;
      case 'doors':
        sfx.play('win');
        this.engine.shake(260, 1.5);
        break;
      case 'ignite':
        sfx.play('uiSelect');
        music.stopSong();
        if (this.state.ship === 'whole') this.engine.shake(LIFTOFF.away * 1000, 2);
        break;
      case 'away':
        sfx.play('jump');
        this.engine.shake(300, 3);
        break;
      case 'gone':
        if (!this.left) {
          this.left = true;
          this.options.onEnter();
        }
        break;
    }
  }

  // ------------------------------------------------------------ sparks, smoke

  /** A weld crackles: on for a moment, off for a shorter one. */
  private arcing(arm: RobotArm): boolean {
    const { t } = this.state;
    return arm.welding && Math.sin(t * 23 + arm.mast.x) + Math.sin(t * 37) > -0.9;
  }

  private stepSparks(dt: number): void {
    const { state, sparks, puffs } = this;
    for (const arm of state.arms) {
      if (!this.arcing(arm) || sparks.length >= MOST_SPARKS) continue;
      const { tip } = arm.pose();
      for (let n = 0; n < 2; n++)
        sparks.push({
          x: tip.x,
          y: tip.y,
          vx: (Math.random() - 0.5) * 110 - arm.mast.side * 25,
          vy: -20 - Math.random() * 70,
          t: 0,
          life: 0.3 + Math.random() * 0.5,
        });
    }
    for (const spark of sparks) {
      spark.t += dt;
      spark.vy += 230 * dt;
      spark.x += spark.vx * dt;
      spark.y += spark.vy * dt;
      // They bounce once off the floor and go out.
      if (spark.y > PAD.y + 4 && spark.vy > 0) {
        spark.vy *= -0.35;
        spark.life = Math.min(spark.life, spark.t + 0.15);
      }
    }
    for (let at = sparks.length - 1; at >= 0; at--)
      if (sparks[at]!.t >= sparks[at]!.life) sparks.splice(at, 1);

    if (state.launch === 'launching' && state.ship === 'whole' && state.launchT < LIFTOFF.away)
      if (puffs.length < 16 && Math.random() < 0.4)
        puffs.push({
          x: PAD.x + (Math.random() - 0.5) * (state.view === 'side' ? 130 : 40),
          y: PAD.y,
          vx: (Math.random() - 0.5) * 130,
          t: 0,
          size: 30 + Math.random() * 30,
        });
    for (const puff of puffs) {
      puff.t += dt;
      puff.x += puff.vx * dt;
      puff.vx *= 1 - dt * 1.5;
    }
    while (puffs[0] && puffs[0].t > 1.6) puffs.shift();
  }

  // ------------------------------------------------------------------- drawing

  render(): void {
    this.frames++;
    const { ctx } = this.engine.renderer;
    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(this.art.bay.image, 0, 0, INTERNAL_WIDTH, INTERNAL_HEIGHT);
    this.drawDoors(ctx);
    if (this.state.view === 'side') this.drawSideShip(ctx);
    else this.drawShip(ctx);
    for (const arm of this.state.arms) this.drawArm(ctx, arm);
    this.drawSparks(ctx);
    const { image, top, height } = this.art.desk;
    ctx.drawImage(image, 0, top, INTERNAL_WIDTH, height / HANGAR_PX);
    this.drawButton(ctx);
    this.drawSim(ctx);
    this.drawNews(ctx);
    this.drawCurtain(ctx);
    ctx.restore();
  }

  private glow(
    ctx: CanvasRenderingContext2D,
    color: string,
    x: number,
    y: number,
    size: number,
    alpha: number,
  ): void {
    if (alpha <= 0.01) return;
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = Math.min(1, alpha);
    ctx.drawImage(softGlow(color), x - size / 2, y - size / 2, size, size);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  }

  /** The painted doors slide into the walls and the morning is behind them. */
  private drawDoors(ctx: CanvasRenderingContext2D): void {
    const { doors, doorsT } = this.state;
    if (doors === 'shut') return;
    const open = doors === 'open' ? 1 : ease(doorsT / DOORS_OPENING_S);
    const { x, y, w, h } = DOORS;
    const half = (w / 2) * (1 - open);
    const gap = w - half * 2;
    if (gap > 0) {
      const { sky } = this.art;
      const k = sky.width / w;
      ctx.drawImage(sky.image, half * k, 0, gap * k, sky.height, x + half, y, gap, h);
    }
    if (half > 0.3) {
      const { image } = this.art.bay;
      const px = HANGAR_PX;
      const mid = x + w / 2;
      ctx.drawImage(image, (mid - half) * px, y * px, half * px, h * px, x, y, half, h);
      ctx.drawImage(image, mid * px, y * px, half * px, h * px, x + w - half, y, half, h);
      // Their edges are dark against the light.
      ctx.fillStyle = '#0b1222';
      ctx.fillRect(x + half - 1.5, y, 1.5, h);
      ctx.fillRect(x + w - half, y, 1.5, h);
    }
    // Morning light on the floor and the masts.
    this.glow(ctx, '#ff9e5a', PAD.x, PAD.y + 6, 250, 0.4 * open);
    this.glow(ctx, '#8a6cff', PAD.x, y + 40, 300, 0.2 * open);
  }

  private drawShip(ctx: CanvasRenderingContext2D): void {
    const { state, own } = this;
    const { frame } = this.art;
    const { built, launch, launchT } = state;
    const ship = own.standing;
    const whole = state.ship === 'whole' && ship !== null;
    const flown = whole && launch !== 'waiting' ? launchT : 0;

    // Its shadow on the pad fades as it leaves.
    const shade = 1 - ease(flown / (LIFTOFF.away + 0.3));
    if (shade > 0) {
      ctx.fillStyle = `rgba(4, 8, 18, ${0.5 * shade})`;
      ctx.beginPath();
      ctx.ellipse(PAD.x, PAD.y - 2, 40, 6, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    const stand = (picture: RoomPicture, from = 0, to = 1): void => {
      // The part of it between two heights, counted from its foot up.
      const { image, width, height } = picture;
      const [w, h] = [width / HANGAR_PX, height / HANGAR_PX];
      const top = Math.round(height * (1 - to));
      const rows = Math.round(height * (1 - from)) - top;
      if (rows <= 0) return;
      ctx.drawImage(
        image,
        0,
        top,
        width,
        rows,
        Math.round((BAY.x - w / 2) * HANGAR_PX) / HANGAR_PX,
        BAY.foot - h + top / HANGAR_PX,
        w,
        rows / HANGAR_PX,
      );
    };
    const at = (picture: RoomPicture, y: number) =>
      Math.max(0, Math.min(1, ((BAY.foot - y) * HANGAR_PX) / picture.height));

    if (!whole) {
      if (built <= 0 || !ship) stand(frame);
      else {
        const y = state.seamY;
        stand(frame, at(frame, y), 1);
        stand(ship, 0, at(ship, y));
        if (state.ship === 'changing' && state.shipT < CHANGE.done) {
          this.glow(ctx, '#ffd9a0', BAY.x, y, 110, 0.5);
          this.glow(ctx, '#ffffff', BAY.x, y, 46, 0.6);
        } else {
          // The last weld: light runs over the whole ship.
          const shine = 1 - (state.shipT - CHANGE.done) / (CHANGE.end - CHANGE.done);
          this.glow(ctx, '#ffffff', BAY.x, (BAY.foot + y) / 2, 330, shine);
        }
      }
      return;
    }
    if (launch === 'waiting') {
      stand(ship);
      return;
    }
    // Off through the doors.
    const [w, h] = [ship.width / HANGAR_PX, ship.height / HANGAR_PX];
    const { x, y, scale } = flightAway(launchT, h);
    const power = ease(launchT / 0.5);
    const flicker = 0.85 + Math.random() * 0.3;
    const long = (46 + 34 * ease((launchT - 0.7) / 0.6)) * power * flicker * scale;
    const foot = y + (h / 2 - 5) * scale;
    this.glow(ctx, '#ffb050', x, foot, 150 * scale + 20, 0.75 * power);
    if (launchT < LIFTOFF.close) {
      const wide = 30 * scale * (0.7 + 0.3 * power);
      ctx.globalCompositeOperation = 'lighter';
      ctx.drawImage(this.flame, x - wide / 2, foot, wide, Math.max(1, long));
      ctx.globalCompositeOperation = 'source-over';
      ctx.drawImage(ship.image, x - (w * scale) / 2, y - (h * scale) / 2, w * scale, h * scale);
    }
    this.drawPuffs(ctx);
  }

  /** The ship across the pad, nose right: the bare frame, the change from its
   * two ends to its middle, and the whole ship afloat until it leaves. */
  private drawSideShip(ctx: CanvasRenderingContext2D): void {
    const { state, own } = this;
    const { frame } = this.art;
    const { launch, launchT, hover } = state;
    const ship = own.side?.standing;
    const whole = state.ship === 'whole' && ship !== undefined;
    const flown = whole && launch !== 'waiting' ? launchT : 0;

    // It leaves a shadow on the pad, wider and fainter the higher it floats,
    // and stands on light once it does.
    const afloat = hover / SIDE_BAY.hover;
    const stays = 1 - ease(flown / (LIFTOFF.away + 0.2));
    if (stays > 0) {
      ctx.fillStyle = `rgba(4, 8, 18, ${(0.62 - 0.22 * afloat) * stays})`;
      ctx.beginPath();
      ctx.ellipse(PAD.x, PAD.y - 1, 66 + afloat * 8, 6, 0, 0, Math.PI * 2);
      ctx.fill();
      if (afloat > 0) {
        const beat = 0.9 + 0.1 * Math.sin(state.t * 5);
        this.pool(ctx, this.accent, PAD.x, PAD.y - 3, 190, 34, 0.55 * afloat * stays * beat);
        this.pool(ctx, '#ffffff', PAD.x, PAD.y - 3, 96, 14, 0.3 * afloat * stays * beat);
      }
    }

    /** The part of a picture between two places along it, from its middle. */
    const lie = (picture: RoomPicture, from: number, to: number): void => {
      const { image, width, height } = picture;
      const [w, h] = [width / HANGAR_PX, height / HANGAR_PX];
      const left = Math.max(0, Math.round((from + w / 2) * HANGAR_PX));
      const right = Math.min(width, Math.round((to + w / 2) * HANGAR_PX));
      if (right <= left) return;
      const x = Math.round((SIDE_BAY.x - w / 2) * HANGAR_PX) / HANGAR_PX;
      const cols = right - left;
      const y = SIDE_BAY.foot - h - hover;
      ctx.drawImage(image, left, 0, cols, height, x + left / HANGAR_PX, y, cols / HANGAR_PX, h);
    };
    if (!whole) {
      const out = state.built > 0 && ship ? state.seamOut : Infinity;
      if (!ship || out === Infinity) {
        lie(frame, -Infinity, Infinity);
        return;
      }
      lie(frame, -out, out);
      lie(ship, -Infinity, -out);
      lie(ship, out, Infinity);
      if (state.shipT < CHANGE.done)
        for (const arm of state.arms) {
          // Light runs down the seam from the torch to the pad.
          const { tip } = arm.pose();
          const x = SIDE_BAY.x - arm.mast.side * out;
          const tall = Math.max(24, SIDE_BAY.foot - tip.y + 16);
          this.pool(ctx, '#ffd9a0', x, tip.y + tall / 2 - 10, 34, tall * 1.5, 0.75);
          this.glow(ctx, '#ffffff', x, tip.y + 2, 40, 0.6);
        }
      else {
        // They have met: light runs over the whole ship as it lifts.
        const shine = 1 - (state.shipT - CHANGE.done) / (CHANGE.end - CHANGE.done);
        const y = SIDE_BAY.foot - hover - ship.height / HANGAR_PX / 2;
        this.pool(ctx, '#ffffff', SIDE_BAY.x, y, 420, 190, shine);
      }
      return;
    }
    if (launch === 'waiting') {
      lie(ship, -Infinity, Infinity);
      return;
    }
    const [w, h] = [ship.width / HANGAR_PX, ship.height / HANGAR_PX];
    const { x, y, scale, outside, thrust } = sideFlight(launchT, h);
    ctx.save();
    if (outside) {
      ctx.beginPath();
      ctx.rect(DOORS.x, DOORS.y, DOORS.w, DOORS.h);
      ctx.clip();
    }
    if (launchT < LIFTOFF.close) {
      const { stern } = own.side!;
      const from = { x: x + stern.x * w * scale + 4 * scale, y: y + stern.y * h * scale };
      const long = 114 * thrust * (0.85 + Math.random() * 0.3) * scale;
      const wide = Math.max(9, h * 0.34) * scale * (0.6 + 0.4 * Math.min(1, thrust * 2));
      this.glow(ctx, '#ffb050', from.x - 4, from.y, (36 + 74 * thrust) * scale, thrust * 2);
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.translate(from.x, from.y);
      ctx.rotate(Math.PI / 2);
      ctx.drawImage(this.flame, -wide / 2, 0, wide, Math.max(1, long));
      ctx.restore();
      ctx.drawImage(ship.image, x - (w * scale) / 2, y - (h * scale) / 2, w * scale, h * scale);
    }
    ctx.restore();
    this.drawPuffs(ctx);
  }

  /** A soft light that is wider than it is tall, or the other way round. */
  private pool(
    ctx: CanvasRenderingContext2D,
    color: string,
    x: number,
    y: number,
    w: number,
    h: number,
    alpha: number,
  ): void {
    if (alpha <= 0.01) return;
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = Math.min(1, alpha);
    ctx.drawImage(softGlow(color), x - w / 2, y - h / 2, w, h);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  }

  private drawPuffs(ctx: CanvasRenderingContext2D): void {
    for (const puff of this.puffs) {
      const size = puff.size * (1 + puff.t * 1.6);
      ctx.globalAlpha = 0.5 * (1 - puff.t / 1.6);
      ctx.drawImage(softGlow('#b9c6d8'), puff.x - size / 2, puff.y - size / 2, size, size);
    }
    ctx.globalAlpha = 1;
  }

  private drawArm(ctx: CanvasRenderingContext2D, arm: RobotArm): void {
    const { side } = arm.mast;
    const { shoulder, elbow, wrist, tip, upper, fore, torch } = arm.pose();
    const part = (name: ArmPartName, x: number, y: number, turn: number): void => {
      const { image, width, height, joint } = this.art.arm[name];
      const k = 1 / (HANGAR_PX * 2);
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(side, 1);
      ctx.rotate(turn);
      ctx.drawImage(image, -joint.x * k, -joint.y * k, width * k, height * k);
      ctx.restore();
    };
    part('carriage', shoulder.x, shoulder.y, 0);
    part('torch', wrist.x, wrist.y, torch);
    part('fore', elbow.x, elbow.y, fore);
    part('upper', shoulder.x, shoulder.y, upper);
    if (!this.arcing(arm)) return;
    const flicker = Math.random();
    this.glow(ctx, '#7fb8ff', tip.x, tip.y, 74 + flicker * 26, 0.42);
    this.glow(ctx, '#ffffff', tip.x, tip.y, 15 + flicker * 11, 1);
  }

  private drawSparks(ctx: CanvasRenderingContext2D): void {
    for (const { x, y, vx, vy, t, life } of this.sparks) {
      const old = t / life;
      ctx.fillStyle = old < 0.3 ? '#fff6d8' : old < 0.7 ? '#ffc850' : '#ff7a2c';
      // A short streak along its way.
      ctx.fillRect(x, y, 1, 1);
      ctx.fillRect(x - vx * 0.012, y - vy * 0.012, 1, 1);
    }
  }

  private drawButton(ctx: CanvasRenderingContext2D): void {
    const { armed, launch, t } = this.state;
    if (!armed && launch === 'waiting') return;
    const beat = launch === 'waiting' ? 0.5 + 0.5 * Math.sin(t * 6) : 1;
    this.glow(ctx, '#ff4a30', LAUNCH.x, LAUNCH.y, 70, 0.35 + 0.5 * beat);
    this.glow(ctx, '#ffd0b0', LAUNCH.x, LAUNCH.y, 22, 0.3 + 0.5 * beat);
  }

  // ------------------------------------------------------------- the monitors

  private onGlass(
    ctx: CanvasRenderingContext2D,
    { x, y, w, h, r }: typeof SIM | typeof NEWS,
    draw: () => void,
  ): void {
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, r);
    ctx.clip();
    ctx.translate(x, y);
    draw();
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.drawImage(this.glass, 0, 0, w, h);
    ctx.restore();
  }

  private drawSim(ctx: CanvasRenderingContext2D): void {
    const { sim, flying, flyingT, launch } = this.state;
    const { range, targets, trainer } = this.art;
    this.onGlass(ctx, SIM, () => {
      if (sim.sideways) {
        const wide = range.width / HANGAR_PX;
        const along = Math.round(((sim.t * 26) % wide) * HANGAR_PX) / HANGAR_PX;
        ctx.drawImage(range.image, -along, 0, wide, SIM.h);
        if (wide - along < SIM.w) ctx.drawImage(range.image, wide - along, 0, wide, SIM.h);
      } else {
        const tall = range.height / HANGAR_PX;
        const down = Math.round(((sim.t * 30) % tall) * HANGAR_PX) / HANGAR_PX;
        ctx.drawImage(range.image, 0, down - tall, SIM.w, tall);
        if (down < SIM.h) ctx.drawImage(range.image, 0, down, SIM.w, tall);
      }

      for (const target of sim.targets) {
        const { image, width, height } = targets[target.kind];
        const [w, h] = [width / HANGAR_PX, height / HANGAR_PX];
        const { x, y } = sim.onGlass(target);
        ctx.save();
        ctx.translate(x, y);
        if (target.kind === 'rock') ctx.rotate(target.t * 1.3 + target.phase);
        else if (target.kind === 'star')
          ctx.scale(0.35 + 0.65 * Math.abs(Math.cos(target.t * 3)), 1);
        else if (target.kind !== 'guard')
          ctx.rotate(Math.sin(target.t * 1.9 + target.phase) * 0.12);
        ctx.drawImage(image, -w / 2, -h / 2, w, h);
        if (target.hitT < 0.08) {
          ctx.globalCompositeOperation = 'lighter';
          ctx.drawImage(image, -w / 2, -h / 2, w, h);
        }
        ctx.restore();
        if (target.kind === 'guard' && target.hp < TARGETS.guard.hp) {
          ctx.fillStyle = '#0b1a22';
          ctx.fillRect(x - 11, y - 18, 22, 2.5);
          ctx.fillStyle = '#ffcf3e';
          ctx.fillRect(x - 11, y - 18, (22 * target.hp) / TARGETS.guard.hp, 2.5);
        }
      }

      if (sim.sideways) {
        const shots = sim.shots.map((shot) => sim.onGlass(shot));
        ctx.fillStyle = this.accent;
        for (const { x, y } of shots) ctx.fillRect(x - 5, y - 1, 10, 2);
        ctx.fillStyle = '#ffffff';
        for (const { x, y } of shots) ctx.fillRect(x - 1, y - 0.5, 6, 1);
      } else {
        ctx.fillStyle = this.accent;
        for (const { x, y } of sim.shots) ctx.fillRect(x - 1, y - 4, 2, 8);
        ctx.fillStyle = '#ffffff';
        for (const { x, y } of sim.shots) ctx.fillRect(x - 0.5, y - 4, 1, 5);
      }

      const own = flying === 'own' && this.own.roll;
      const blink = sim.bumpT < BUMP_S && Math.floor(sim.bumpT * 14) % 2 === 0;
      const flown = !blink && launch === 'waiting';
      if (flown && !('frameWidth' in trainer))
        this.flySideShip(ctx, (flying === 'own' && this.own.side?.small) || trainer);
      else if (flown && 'frameWidth' in trainer) {
        const { flight, x, y } = sim;
        const long = 7 + Math.random() * 4;
        ctx.globalCompositeOperation = 'lighter';
        ctx.drawImage(this.flame, x - 3, y + SIM_SHIP_H / 2 - 2.5, 6, long);
        ctx.globalCompositeOperation = 'source-over';
        const shade = ctx.globalAlpha;
        // Its shadow on the water, so it stands clear of it.
        ctx.globalAlpha = 0.3;
        ctx.fillStyle = '#00100f';
        ctx.beginPath();
        ctx.ellipse(x + 5, y + 7, 5, 9, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = shade;
        drawRollFrame(ctx, own || trainer, flight.degrees, x, y, HANGAR_PX);
      }
      for (const pop of sim.pops) {
        const k = pop.t / 0.7;
        const { x, y } = sim.onGlass(pop);
        if (pop.size && k < 0.6) {
          this.glow(ctx, '#ffb050', x, y, pop.size * (1 + k * 2.4), 1 - k * 1.6);
          this.glow(ctx, '#ffffff', x, y, pop.size * (0.7 + k), 0.9 - k * 1.8);
        }
        if (pop.points)
          drawText(ctx, String(pop.points), Math.min(x, SIM.w - 14), y - 4 - k * 12, '#ffcf3e', {
            align: 'center',
          });
      }
      if (flying === 'own' && flyingT < 0.5) {
        ctx.fillStyle = `rgba(255, 255, 255, ${1 - flyingT / 0.5})`;
        ctx.fillRect(0, 0, SIM.w, SIM.h);
      }

      const hint =
        this.state.launch !== 'waiting'
          ? null
          : !sim.learned.move
            ? '(D-PAD) FLY'
            : !sim.learned.fire
              ? 'HOLD (Y) FIRE'
              : !sim.learned.roll
                ? 'TAP TAP: ROLL'
                : flying === 'own' && flyingT < 5
                  ? 'YOUR SHIP!'
                  : null;
      drawText(ctx, String(sim.score).padStart(5, '0'), SIM.w - 7, 6, '#d8f7f2', {
        align: 'right',
      });
      if (hint) {
        const words = this.engine.renderer.relabel(hint);
        const w = textWidth(words) + 8;
        ctx.fillStyle = 'rgba(4, 18, 22, 0.75)';
        ctx.fillRect(Math.round((SIM.w - w) / 2), SIM.h - 15, w, 12);
        drawText(ctx, words, SIM.w / 2, SIM.h - 13, '#ffcf3e', { align: 'center' });
      }
    });
  }

  /** The practice ship from the side: it noses up as it climbs. */
  private flySideShip(ctx: CanvasRenderingContext2D, ship: RoomPicture): void {
    const { sim } = this.state;
    const { x, y } = sim.onGlass(sim);
    const [w, h] = [ship.width / HANGAR_PX, ship.height / HANGAR_PX];
    const stern = this.state.flying === 'own' ? (this.own.side?.stern.y ?? 0) : 0;
    const long = 8 + Math.random() * 5;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(sim.tilt);
    ctx.globalCompositeOperation = 'lighter';
    ctx.save();
    ctx.translate(-w / 2 + 2, stern * h);
    ctx.rotate(Math.PI / 2);
    ctx.drawImage(this.flame, -3, 0, 6, long);
    ctx.restore();
    ctx.globalCompositeOperation = 'source-over';
    ctx.drawImage(ship.image, -w / 2, -h / 2, w, h);
    ctx.restore();
  }

  private drawNews(ctx: CanvasRenderingContext2D): void {
    const { t, newsT, news } = this.state;
    this.writeNews();
    this.onGlass(ctx, NEWS, () => {
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(this.newsPage, 0, 0, NEWS.w, NEWS.h);
      ctx.imageSmoothingEnabled = true;
      // A bright line runs down a page that has just come in.
      const wipe = news ? newsT / 0.35 : 1;
      if (wipe < 1) {
        ctx.fillStyle = '#06161c';
        ctx.fillRect(0, NEWS.h * wipe, NEWS.w, NEWS.h);
        ctx.fillStyle = this.accent;
        ctx.fillRect(0, NEWS.h * wipe - 1, NEWS.w, 2);
      }
      if (!this.state.ready && Math.floor(t * 2.5) % 2) {
        ctx.fillStyle = '#6ff3ea';
        ctx.fillRect(NEWS.w - 14, NEWS.h - 13, 6, 7);
      }
    });
  }

  /** The right monitor's page, written again only when it changes: every
   * letter is a picture of its own, too many for a Pi 3 to draw each time. */
  private writeNews(): void {
    const { state } = this;
    const { status, title, news, madeCount, ready, buildS } = state;
    const clock = `${Math.floor(buildS / 60)}:${String(Math.floor(buildS % 60)).padStart(2, '0')}`;
    const key = [status, title, news?.id, madeCount, clock, this.accent].join('|');
    if (key === this.newsKey) return;
    this.newsKey = key;
    const ctx = this.newsPage.getContext('2d')!;
    ctx.setTransform(HANGAR_PX, 0, 0, HANGAR_PX, 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = '#06161c';
    ctx.fillRect(0, 0, NEWS.w, NEWS.h);

    const wide = NEWS.w - 12;
    const names = wrapText(title ?? 'NEW SHIP', wide).slice(0, 2);
    names.forEach((line, n) =>
      drawText(ctx, line, NEWS.w / 2, 7 + n * 10, title ? '#ffffff' : '#8fb4c4', {
        align: 'center',
      }),
    );
    let y = 9 + names.length * 10;
    ctx.fillStyle = this.accent;
    ctx.fillRect(6, y, wide, 1);
    y += 5;

    const foot = NEWS.h - 14;
    const lines = wrapText(status, wide).slice(0, 3);
    const wordsY = foot - 4 - lines.length * 10;
    const piece = news ?? {
      id: '',
      label: 'Blueprint',
      picture: this.plan,
      width: this.plan.width,
      height: this.plan.height,
    };
    this.drawPiece(ctx, piece, 6, y, wide, wordsY - 6 - y);
    lines.forEach((line, n) =>
      drawText(
        ctx,
        n === lines.length - 1 ? line.replace(/[,;:]$/, '') : line,
        6,
        wordsY + n * 10,
        ready ? '#5fe08a' : '#6ff3ea',
      ),
    );
    drawText(ctx, `${madeCount} MADE`, 6, foot + 1, '#8fb4c4');
    drawText(ctx, clock, NEWS.w - 20, foot + 1, '#8fb4c4', { align: 'right' });
  }

  private drawPiece(
    ctx: CanvasRenderingContext2D,
    { picture, width, height, label }: HangarNews,
    x: number,
    y: number,
    w: number,
    h: number,
  ): void {
    const words = wrapText(label, w)[0] ?? '';
    drawText(ctx, words, x + w / 2, y + h - 8, '#ffcf3e', { align: 'center' });
    const room = h - 12;
    if (!picture) {
      // Nothing to look at: a tick says it is done.
      ctx.strokeStyle = '#5fe08a';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(x + w / 2 - 13, y + room / 2);
      ctx.lineTo(x + w / 2 - 4, y + room / 2 + 9);
      ctx.lineTo(x + w / 2 + 14, y + room / 2 - 11);
      ctx.stroke();
      return;
    }
    const fit = Math.min(w / width, room / height);
    const [pw, ph] = [width * fit, height * fit];
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(picture, x + (w - pw) / 2, y + (room - ph) / 2, pw, ph);
    ctx.imageSmoothingEnabled = false;
  }

  // ---------------------------------------------------------- over everything

  /** The circle the hangar opens from, and closes to on the ship. */
  private drawCurtain(ctx: CanvasRenderingContext2D): void {
    const { launch, launchT } = this.state;
    let open = 1;
    let y = 150;
    if (launch !== 'waiting') {
      open =
        launch === 'gone' ? 0 : 1 - ease((launchT - LIFTOFF.close) / (LIFTOFF.end - LIFTOFF.close));
      y = DOORS.y + (this.state.view === 'side' ? 96 : 74);
    } else if (this.openT < OPEN_S) open = ease(this.openT / OPEN_S);
    if (open >= 1) return;
    ctx.fillStyle = '#000000';
    ctx.beginPath();
    ctx.rect(0, 0, INTERNAL_WIDTH, INTERNAL_HEIGHT);
    if (open > 0) ctx.arc(DOORS.x + DOORS.w / 2, y, open * 330, 0, Math.PI * 2, true);
    ctx.fill();
  }

  /** The corner hint, and the big news when there is some. */
  renderHud(): void {
    const { state } = this;
    if (this.openT < OPEN_S || state.launch !== 'waiting') return;
    const r = this.engine.renderer;
    const { select } = this.options;
    if (select) {
      const hint = `(SELECT) ${select.label.toUpperCase()}`;
      const w = r.textWidth(r.relabel(hint)) + 12;
      r.rect(0, 0, w, 15, 'rgba(8, 12, 24, 0.8)');
      r.text(hint, 6, 4, '#b9c6d8');
    }
    const { ship, shipT, doors, title } = state;
    if (doors !== 'shut') {
      this.banner(title ? `${title} IS READY` : 'YOUR GAME IS READY');
      if (state.armed) this.buttonWords();
    } else if ((ship === 'changing' && shipT >= CHANGE.done) || (ship === 'whole' && shipT < 2.4))
      this.banner('YOUR SHIP IS HERE');
  }

  /** One line, above the nose of the tallest ship. */
  private banner(headline: string): void {
    const r = this.engine.renderer;
    const widest = INTERNAL_WIDTH - 24;
    // A very long title gives way to the news itself.
    const words = r.textWidth(headline) + 28 > widest ? 'YOUR GAME IS READY' : headline;
    const w = Math.max(r.textWidth(words), 120) + 28;
    const x = (INTERNAL_WIDTH - w) / 2;
    r.rect(x, 17, w, 20, 'rgba(8, 12, 24, 0.94)');
    r.rect(x, 17, w, 2, this.accent);
    r.text(words, INTERNAL_WIDTH / 2, 24, '#ffffff', { align: 'center' });
  }

  /** What the lit button is for, on either side of it. */
  private buttonWords(): void {
    if (Math.floor(this.state.t * 2.5) % 5 === 4) return;
    const r = this.engine.renderer;
    const { x, y, r: radius } = LAUNCH;
    const from = r.relabel('PRESS (A)');
    for (const [words, side] of [
      [from, -1],
      ['TO LAUNCH', 1],
    ] as const) {
      const w = r.textWidth(words) + 10;
      const left = side < 0 ? x - radius - 8 - w : x + radius + 8;
      r.rect(left, y - 8, w, 15, 'rgba(8, 12, 24, 0.8)');
      r.text(words, left + 5, y - 4, '#ffcf3e');
    }
  }
}

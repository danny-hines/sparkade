// The gym as it is drawn: the painted fight's own fighters, camera and sparks
// (fighter2/painted-fight.ts) in front of a wall with things on it. Robots fall
// out of the pipes and burst into scrap, the light changes the player, the
// monitor fills in, and the gate rolls up on the real first arena.
import type { EngineContext } from '@sparkade/engine';
import { DISPLAY_SCALE, INTERNAL_HEIGHT, INTERNAL_WIDTH } from '@sparkade/shared';
import { FLOOR_Y, type Actor } from '../fighter/game';
import type { FighterScene, FighterSide } from '../fighter/look';
import { newMotion } from '../fighter2/frames';
import {
  ALONG,
  BACK_PACE,
  outlined,
  PaintedFight,
  SPREAD,
  STAGE,
  UP,
  type PaintedArena,
  type PaintedFighter,
} from '../fighter2/painted-fight';
import { softGlow } from '../loading-room/art';
import { letGo, RobotCopy, type GymArt, type GymRobot, type ScrapPiece } from './art';
import { CHUTE, CHUTES, GATE, GYM_WALL, MONITOR } from './layout';
import { FightCard } from './monitor';
import { DOWN, sinceBurst, type RobotName, type SparringGame } from './sparring';
import { CHANGE, GATE_OPENING_S, LEAVE, type GymCue, type GymState } from './state';

const W = INTERNAL_WIDTH * DISPLAY_SCALE;
const H = INTERNAL_HEIGHT * DISPLAY_SCALE;
const FIRST_FRAMES = 3;
const OPEN_S = 0.6;
const GOLD = '#ffd75e';
const INK = '#140a1e';
const EMBER = '#ff8a2e';
const LIGHT = '#fff2c4';
/** How far below the feet the light on the player fades out. */
const BEAM_FOOT = 40;
/** How far a fighter on the way out goes up the picture, to the foot of the
 * gate, and how much smaller that makes them. */
const DEEP = { up: 62, smaller: 0.16 } as const;
const SCRAP_LASTS_S = 2.3;
/** The camera leans no farther from the player than this: they stay in sight. */
const LEAN = 330;

/** The player's own fighter and their first arena, as far as they are here. */
export interface OwnFighter {
  fighter: PaintedFighter | null;
  /** The first arena as it is seen through the gate, as large as its opening. */
  arena: CanvasImageSource | null;
}

interface FlyingScrap {
  sheet: HTMLCanvasElement;
  piece: ScrapPiece;
  x: number;
  y: number;
  vx: number;
  vy: number;
  turn: number;
  spin: number;
  /** Where it comes to rest, a little before or behind the fighters' feet. */
  floor: number;
  t: number;
}
interface Smoke {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  t: number;
  lasts: number;
}

const ease = (value: number): number => {
  const t = Math.max(0, Math.min(1, value));
  return t * t * (3 - 2 * t);
};

export class GymLook extends PaintedFight {
  private game!: SparringGame;
  private readonly robotCopy: RobotCopy;
  private readonly monitor: FightCard;
  private robot: GymRobot;
  private frames = 0;
  private openT = 0;
  private playerGone = false;
  private scrap: FlyingScrap[] = [];
  private smoke: Smoke[] = [];
  /** How much the camera watches the robot too, 0 to 1. */
  private watching = 0;
  /** How much it leans toward the gate once that opens, 0 to 1. */
  private leaning = 0;
  private flash = 0;
  private blastT = 9;
  private blastX = 0;
  /** The pipe the robot comes out of. */
  private pipe = -1;
  /** Large words: beside the player, or along the floor. */
  private banner: { lines: string[]; t: number; lasts: number } | null = null;
  private practised = 0;

  constructor(
    engine: EngineContext,
    private readonly gymArt: GymArt,
    private readonly gym: GymState,
    private readonly own: OwnFighter,
    private readonly options: { select?: { label: string } },
  ) {
    const arena: PaintedArena = { ...GYM_WALL, image: gymArt.wall.image };
    // The robots are drawn from the copy made of each; the first is set when it
    // takes the floor.
    super(engine, {
      player: { ...gymArt.player },
      bouts: [{ fighter: { ...gymArt.player }, arena }],
      ...(gymArt.sounds ? { sounds: gymArt.sounds } : {}),
    });
    this.robot = gymArt.robots.boxer;
    this.robotCopy = new RobotCopy(gymArt.robots);
    this.monitor = new FightCard(gym, faceOf(gymArt.player));
  }

  join(game: SparringGame): void {
    this.game = game;
  }

  /** The room's first frames are slow, everything is drawn for the first
   * time: nothing moves until they are over. */
  get open(): boolean {
    return this.frames >= FIRST_FRAMES;
  }

  /** The player's fighter as they are now, when they came while the robot is
   * already gone: a finished sheet in place of the first one. */
  refreshFighter(): void {
    if (this.gym.fighter === 'own' || sinceBurst(this.gym) >= 0) this.wear();
  }

  private wear(): void {
    if (this.own.fighter) this.art.player = this.own.fighter;
  }

  /** The gym is over: nothing is drawn after this. */
  close(): void {
    letGo(this.robotCopy.sheet);
    if (this.own.fighter) letGo(this.own.fighter.sheet);
  }

  // ------------------------------------------------------- what the rules say

  prepareRobot(name: RobotName, turn: number): void {
    this.robotCopy.prepare(this.gymArt.robots[name], turn);
  }

  takeRobot(): boolean {
    const robot = this.robotCopy.take();
    if (!robot) return false;
    this.robot = robot;
    const { sheet } = this.robotCopy;
    const { frames, moves, face } = robot;
    this.art.bouts[0]!.fighter = {
      sheet,
      frames,
      moves,
      face: { image: sheet, ...face },
      voice: 'robot',
    };
    this.motion.o = newMotion();
    this.shown.o = { frame: 'air1', before: 'air1', age: 1 };
    this.lit.o = 0;
    return true;
  }

  dropping(x: number): void {
    const at = this.alongRobot(x);
    const left = this.wallLeft();
    const off = (chute: number) => Math.abs(chute + left + this.cam() - W / 2 - at);
    this.pipe = CHUTES.reduce((best, chute, n) => (off(chute) < off(CHUTES[best]!) ? n : best), 0);
    if (this.sounds) this.sounds.blow('clang', { gain: 0.3, rate: 0.7 });
    else this.engine.sfx.play('uiMove', { gain: 0.6 });
  }

  landed(): void {
    if (this.sounds) {
      this.sounds.blow('fall', { gain: 0.9 });
      this.sounds.blow('clang', { gain: 0.45, rate: 0.8 });
    } else this.engine.sfx.play('fall', { gain: 0.8 });
    this.shakeBy(7, 0.25);
    const x = this.alongRobot(this.game.robotX);
    for (const off of [-80, 80]) this.effects.add('dust', x + off, 0, 0.9);
  }

  burst(o: Readonly<Actor>): void {
    const x = this.alongRobot(o.x);
    const y = Math.min(0, (o.y - FLOOR_Y) * UP) - 130;
    const { sheet, pieces } = this.robotCopy.scrapOf(this.robot);
    const away = Math.sign(o.x - this.game.playerX) || 1;
    pieces.forEach((piece, n) => {
      const side = n % 2 ? 1 : -1;
      this.scrap.push({
        sheet,
        piece,
        x: x + side * 18,
        y: y + (n - 2) * 26,
        vx: away * (90 + Math.random() * 190) + side * (60 + Math.random() * 170),
        vy: -430 - Math.random() * 420,
        turn: Math.random() * 6,
        spin: side * (3 + Math.random() * 8),
        floor: -14 + n * 9,
        t: 0,
      });
    });
    for (let n = 0; n < 6; n++)
      this.smoke.push({
        x: x + (Math.random() - 0.5) * 120,
        y: y + (Math.random() - 0.5) * 150,
        vx: (Math.random() - 0.5) * 130,
        vy: -30 - Math.random() * 70,
        size: 90 + Math.random() * 90,
        t: -n * 0.03,
        lasts: 0.8 + Math.random() * 0.5,
      });
    this.effects.add('heavySpark', x, y, 1.9);
    this.effects.add('spark', x - 60, y + 50, 1.6);
    this.effects.add('spark', x + 55, y - 45, 1.5);
    this.blastT = 0;
    this.blastX = x;
    this.shakeBy(13, 0.4);
    if (this.sounds) this.sounds.blow('scrap');
    else {
      this.engine.sfx.play('die');
      this.engine.sfx.play('heavyHit', { gain: 0.8 });
    }
  }

  /** Nobody is out for good here: the robot bursts right after, and the player
   * is up again in a moment. */
  protected override beaten(side: FighterSide): void {
    if (side === 'o') this.cry('o', 'ko', { gain: 0.8 });
    else this.cry('p', 'pain');
  }

  cue(cue: GymCue): void {
    const { sounds } = this;
    const { sfx, music } = this.engine;
    switch (cue) {
      case 'news':
        // A picture drops into the monitor: a knock, no beep.
        if (sounds) sounds.blow('land', { gain: 0.9, rate: 1.35 });
        else sfx.play('uiMove', { gain: 0.5 });
        break;
      case 'gather':
        if (sounds) sounds.blow('throw');
        else sfx.play('uiSelect');
        break;
      case 'burst': {
        this.wear();
        const x = this.game.playerX * ALONG;
        for (const size of [2.2, 3.6]) this.effects.add('parry', x, -150, size);
        this.effects.add('heavySpark', x, -150, 1.8);
        for (const off of [-150, 0, 150]) this.effects.add('dust', x + off, 0, 1.6);
        this.flash = 1;
        this.shakeBy(15, 0.5);
        if (sounds) sounds.blow('blast');
        else {
          sfx.play('powerup');
          sfx.play('heavyHit');
        }
        break;
      }
      case 'stand':
        this.cry('p', 'shout', { gain: 0.9 });
        this.say(["That's", 'you!'], 1.9);
        break;
      case 'gate':
        if (sounds) sounds.blow('gong');
        else sfx.play('win');
        this.shakeBy(4, GATE_OPENING_S);
        this.say(['The gate is open'], 2.2);
        break;
      case 'leaving':
        this.banner = null;
        if (sounds) sounds.blow('swingHeavy');
        else sfx.play('uiSelect');
        break;
      case 'through':
        music.stopSong();
        if (sounds) sounds.blow('throw');
        else sfx.play('powerup');
        break;
    }
  }

  private say(lines: string[], lasts: number): void {
    this.banner = { lines, t: 0, lasts };
  }

  // ------------------------------------------------------------------- where

  private cam(): number {
    return this.camera ?? ((STAGE.min + STAGE.max) / 2) * ALONG;
  }
  /** Where on the screen the wall begins. */
  private wallLeft(): number {
    const off = this.cam() - ((STAGE.min + STAGE.max) / 2) * ALONG;
    return W / 2 - GYM_WALL.width / 2 - off * BACK_PACE;
  }

  /** Under each pipe: where in the rules' stage a robot has to land. */
  chutes(): number[] {
    return CHUTES.map((chute) => this.under(chute)).filter((x) => x !== null);
  }
  /** Under the one that rattles, as the camera stands now. */
  underPipe(): number {
    return this.under(CHUTES[this.pipe]!) ?? this.game.robotX;
  }
  private under(chute: number): number | null {
    const { playerX } = this.game;
    const at = chute + this.wallLeft() + this.cam() - W / 2;
    // It is drawn that much farther from the player than the rules have it.
    const side = Math.sign(at - playerX * ALONG) || 1;
    const x = (at - side * SPREAD) / ALONG;
    return Math.sign(x - playerX) === side ? x : null;
  }

  /** The place in the stage where the player is right in the gate. */
  gateX(): number {
    const at = GATE.x + GATE.w / 2 + this.wallLeft() + this.cam() - W / 2;
    return Math.max(STAGE.min, Math.min(STAGE.max, at / ALONG));
  }

  private alongRobot(x: number): number {
    const gap = x - this.game.playerX;
    return x * ALONG + Math.sign(gap) * SPREAD * Math.min(1, Math.abs(gap) / 20);
  }

  /** The player is where the rules have them; what room the painted bodies
   * need, the robot gives. So the player never slides when one comes or goes. */
  protected override along(x: number, { p, o }: FighterScene): number {
    if (this.game.robot === 'away') return x * ALONG;
    const gap = o.x - p.x;
    if (gap === 0) return x * ALONG;
    const share = Math.max(0, Math.min(1, (x - p.x) / gap));
    return x * ALONG + share * (this.alongRobot(o.x) - o.x * ALONG);
  }

  protected override watched(scene: FighterScene): number {
    const me = scene.p.x * ALONG;
    const gate = Math.max(-LEAN, Math.min(LEAN, (this.gateX() * ALONG - me) / 2));
    return me + ((this.alongRobot(scene.o.x) - me) / 2) * this.watching + gate * this.leaning;
  }

  protected override shows(side: FighterSide): boolean {
    return side === 'p' ? this.gym.leave !== 'gone' : this.game.robot !== 'away';
  }

  protected override frameInstead(side: FighterSide, name: string): string {
    const { game, gym } = this;
    if (side === 'o') {
      if (game.robot === 'beaten') return game.robotT < 0.13 ? 'fall1' : 'fall2';
      return game.robot === 'fighting' && game.robotT < 0.16 && name.startsWith('idle')
        ? 'crouch1'
        : name;
    }
    if (game.downT > DOWN.lies) {
      const up = (game.downT - DOWN.lies) / (DOWN.up - DOWN.lies);
      return `fall${Math.max(0, 5 - Math.floor(up * 6))}`;
    }
    const since = sinceBurst(gym);
    if (gym.fighter !== 'changing' || since < 0) return name;
    if (gym.fighterT < CHANGE.stand) return 'crouch1';
    const { win } = this.art.player.moves;
    const at = Math.floor((gym.fighterT - CHANGE.stand) / win.beatS);
    return win.frames[Math.min(win.frames.length - 1, at)]!;
  }

  // -------------------------------------------------------------------- step

  override step(dt: number, scene: FighterScene): void {
    if (!this.open) return;
    const { game, gym } = this;
    this.openT += dt;
    if (gym.leave !== 'waiting') this.motion.p.walk = (this.motion.p.walk + dt * 1.15) % 1;
    super.step(dt, scene);
    if (scene.p.state !== 'ko') this.fell = false;
    const both = game.company && gym.leave === 'waiting' ? 1 : 0;
    this.watching += (both - this.watching) * Math.min(1, dt * (both ? 6 : 2.5));
    const lean = gym.gate !== 'shut' && !game.company ? 1 : 0;
    this.leaning += (lean - this.leaning) * Math.min(1, dt * 3);
    this.flash = Math.max(0, this.flash - dt * 3.2);
    this.blastT += dt;
    if (game.beaten === 0) this.practised += dt;
    if (this.banner && (this.banner.t += dt) > this.banner.lasts) this.banner = null;
    this.stepScrap(dt);
    if (game.robot === 'away') this.robotCopy.begin();
    if (gym.fighter === 'own' && !this.playerGone) {
      this.playerGone = true;
      this.gymArt.playerGone();
    }
  }

  private stepScrap(dt: number): void {
    for (const piece of this.scrap) {
      piece.t += dt;
      piece.vy += 1500 * dt;
      piece.x += piece.vx * dt;
      piece.y += piece.vy * dt;
      piece.turn += piece.spin * dt;
      const rest = piece.floor - Math.min(piece.piece.w, piece.piece.h) * 0.38;
      if (piece.y > rest && piece.vy > 0) {
        piece.y = rest;
        const bounced = piece.vy > 160;
        piece.vy = bounced ? piece.vy * -0.38 : 0;
        piece.vx *= bounced ? 0.6 : 0.9;
        piece.spin *= bounced ? 0.5 : 0.8;
      }
    }
    this.scrap = this.scrap.filter(({ t }) => t < SCRAP_LASTS_S);
    for (const puff of this.smoke) {
      puff.t += dt;
      if (puff.t < 0) continue;
      puff.x += puff.vx * dt;
      puff.y += puff.vy * dt;
      puff.vx *= 1 - dt * 1.6;
    }
    this.smoke = this.smoke.filter(({ t, lasts }) => t < lasts);
  }

  // -------------------------------------------------------------------- draw

  override draw(scene: FighterScene): void {
    this.frames++;
    super.draw(scene);
    this.drawCurtain();
  }

  private glow(
    ctx: CanvasRenderingContext2D,
    color: string,
    x: number,
    y: number,
    w: number,
    alpha: number,
    h = w,
  ): void {
    if (alpha <= 0.01) return;
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = Math.min(1, alpha);
    ctx.drawImage(softGlow(color), Math.round(x - w / 2), Math.round(y - h / 2), w, h);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  }

  protected override drawOnWall(ctx: CanvasRenderingContext2D, left: number, top: number): void {
    const { gym, game } = this;
    ctx.save();
    ctx.translate(left, top);
    if (left + MONITOR.x < W && left + MONITOR.x + MONITOR.w > 0) {
      ctx.drawImage(this.monitor.draw(), MONITOR.x, MONITOR.y);
      // The picture jumps when something new comes in.
      if (gym.newsT < 0.18 && gym.t > 1) {
        ctx.globalAlpha = 0.45 * (1 - gym.newsT / 0.18);
        ctx.fillStyle = '#d8f0ff';
        ctx.fillRect(MONITOR.x, MONITOR.y, MONITOR.w, MONITOR.h);
        ctx.globalAlpha = 1;
      }
    }
    this.drawGate(ctx);
    if (game.robot === 'dropping' && this.pipe >= 0) {
      const beat = 0.6 + 0.4 * Math.sin(game.robotT * 40);
      const out = Math.max(0, 1 - Math.max(0, game.robotT - 0.6) / 0.35);
      this.glow(ctx, EMBER, CHUTES[this.pipe]!, CHUTE.bottom + 6, 270, beat * out, 130);
    }
    ctx.restore();
  }

  /** The painted shutter goes up into the wall, and the first arena is there. */
  private drawGate(ctx: CanvasRenderingContext2D): void {
    const { gate, gateT, t } = this.gym;
    if (gate === 'shut') return;
    const { x, y, w, h, lamp } = GATE;
    const up = Math.round(h * (gate === 'open' ? 1 : ease(gateT / GATE_OPENING_S)));
    if (up <= 0) return;
    if (this.own.arena) ctx.drawImage(this.own.arena, 0, h - up, w, up, x, y + h - up, w, up);
    else {
      ctx.fillStyle = '#ffdf9e';
      ctx.fillRect(x, y + h - up, w, up);
    }
    if (up < h) ctx.drawImage(this.gymArt.wall.image, x, y + up, w, h - up, x, y, w, h - up);
    // Its own shadow on what is behind it, and the day it lets in.
    ctx.fillStyle = 'rgba(12, 8, 24, 0.35)';
    ctx.fillRect(x, y + h - up, w, Math.min(up, 10));
    const beat = gate === 'open' ? 0.75 + 0.25 * Math.sin(t * 5) : 1;
    this.glow(ctx, '#5dff8a', lamp.x, lamp.y, 120, 0.9 * beat);
    this.glow(ctx, LIGHT, x + w / 2, y + h, w * 1.7, 0.34 * (up / h), 150);
  }

  protected override drawFighter(
    ctx: CanvasRenderingContext2D,
    side: FighterSide,
    scene: FighterScene,
  ): void {
    const { gym } = this;
    if (side === 'o') {
      super.drawFighter(ctx, side, scene);
      return;
    }
    if (gym.leave !== 'waiting') {
      const deep = ease(gym.leaveT / LEAVE.end);
      const { x } = this.spot(side, scene);
      const size = 1 - DEEP.smaller * deep;
      ctx.save();
      ctx.translate(x, -DEEP.up * deep);
      ctx.scale(size, size);
      ctx.translate(-x, 0);
      super.drawFighter(ctx, side, scene);
      ctx.restore();
      return;
    }
    const since = sinceBurst(gym);
    if (gym.fighter !== 'changing' || since > 0.45) {
      super.drawFighter(ctx, side, scene);
      return;
    }
    // Light falls on the robot until there is only light; what comes out of
    // it is the player's own fighter.
    const { x, y } = this.spot(side, scene);
    const gathered = ease(gym.fighterT / CHANGE.burst);
    const left = since < 0 ? gathered : 1 - since / 0.45;
    const wide = 150 + 260 * left + Math.sin(gym.t * 31) * 10;
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = 0.9 * left;
    ctx.drawImage(softBeam(), Math.round(x - wide / 2), -H, wide, H + BEAM_FOOT);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    this.glow(ctx, LIGHT, x, 0, wide * 1.3, 0.8 * left, 70);
    this.glow(ctx, LIGHT, x, -140, 240 + 260 * left, 0.8 * left);
    ctx.save();
    ctx.translate(x, y - (since < 0 ? Math.round(24 * gathered) : 0));
    if (scene.p.facing === -1) ctx.scale(-1, 1);
    const white = since < 0 ? 0.1 + 0.9 * gathered * gathered : 1 - since / 0.45;
    this.copyLit(ctx, side, this.shown.p.frame, Math.max(0, Math.min(1, white)));
    ctx.restore();
  }

  protected override drawOver(ctx: CanvasRenderingContext2D, scene: FighterScene): void {
    const { gym } = this;
    if (this.blastT < 0.35)
      this.glow(ctx, EMBER, this.blastX, -130, 620, 0.9 * (1 - this.blastT / 0.35));
    for (const { sheet, piece, x, y, turn, t } of this.scrap) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, Math.min(1, (SCRAP_LASTS_S - t) / 0.4));
      ctx.translate(Math.round(x), Math.round(y));
      ctx.rotate(turn);
      const { w, h } = piece;
      ctx.drawImage(sheet, piece.x, piece.y, w, h, -w / 2, -h / 2, w, h);
      ctx.restore();
    }
    for (const { x, y, size, t, lasts } of this.smoke) {
      if (t < 0) continue;
      const wide = size * (0.6 + 0.9 * (t / lasts));
      ctx.globalAlpha = 0.55 * (1 - t / lasts);
      ctx.drawImage(softGlow('#4a4254'), x - wide / 2, y - wide / 2, wide, wide);
    }
    ctx.globalAlpha = 1;
    // Sparks climb the light while it gathers.
    if (gym.fighter === 'changing' && gym.fighterT < CHANGE.burst) {
      const x = scene.p.x * ALONG;
      for (let n = 0; n < 14; n++) {
        const part = (gym.t * (0.9 + (n % 5) * 0.16) + n * 0.37) % 1;
        const across = Math.sin(n * 2.4 + gym.t * 3) * (110 - 70 * part);
        this.glow(ctx, LIGHT, x + across, -part * 380, 26, ease(gym.fighterT * 2) * (1 - part));
      }
    }
    if (this.flash > 0) {
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalAlpha = Math.min(1, this.flash);
      ctx.fillStyle = '#fffbe8';
      ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
      ctx.restore();
    }
  }

  /** The circle the gym opens from, and closes to in the gate. */
  private drawCurtain(): void {
    const { ctx } = this.engine.renderer;
    const { leave, leaveT } = this.gym;
    let open = ease(this.openT / OPEN_S);
    let x = INTERNAL_WIDTH / 2;
    let y = 170;
    if (leave !== 'waiting') {
      open = leave === 'gone' ? 0 : 1 - ease((leaveT - LEAVE.close) / (LEAVE.end - LEAVE.close));
      x = (this.wallLeft() + GATE.x + GATE.w / 2) / DISPLAY_SCALE;
      y = 190;
    }
    if (open >= 1) return;
    ctx.fillStyle = '#000000';
    ctx.beginPath();
    ctx.rect(0, 0, INTERNAL_WIDTH, INTERNAL_HEIGHT);
    if (open > 0) ctx.arc(x, y, open * 400, 0, Math.PI * 2, true);
    ctx.fill();
  }

  override drawHud(scene: FighterScene): void {
    const { gym, game } = this;
    if (this.openT < OPEN_S || gym.leave !== 'waiting') return;
    const r = this.engine.renderer;
    this.drawBar(r, 'p', scene.p);
    outlined(r, `ROBOTS ${game.beaten}`, 36, 20, GOLD, {});
    if (game.robot === 'fighting' || game.robot === 'beaten') this.drawBar(r, 'o', scene.o);
    const { select } = this.options;
    if (select)
      outlined(r, r.relabel(`(SELECT) ${select.label}`), INTERNAL_WIDTH - 36, 20, '#d8cbe0', {
        align: 'right',
      });
    if (this.practised < 14 && game.beaten === 0 && gym.fighter === 'robot')
      outlined(
        r,
        r.relabel('(Y) PUNCH  (X) KICK  (L) BLOCK'),
        INTERNAL_WIDTH / 2,
        INTERNAL_HEIGHT - 13,
        '#f4f4f4',
        { align: 'center' },
      );
    this.drawWay(r);
    if (this.banner) this.drawWords(r, this.banner, scene);
  }

  /** Never over the fighter it is about. */
  private drawWords(
    r: EngineContext['renderer'],
    { lines, t }: { lines: string[]; t: number },
    scene: FighterScene,
  ): void {
    const scale = 3 + (t < 0.05 ? 2 : t < 0.1 ? 1 : 0);
    if (lines.length === 1) {
      outlined(r, lines[0]!, INTERNAL_WIDTH / 2, INTERNAL_HEIGHT - 19, GOLD, {
        align: 'center',
        scale: 2,
      });
      return;
    }
    const at = (this.spot('p', scene).x - this.cam() + W / 2) / DISPLAY_SCALE;
    const right = at < INTERNAL_WIDTH / 2 + 1;
    lines.forEach((line, n) =>
      outlined(r, line, at + (right ? 40 : -40), 153 + n * 10 * scale, GOLD, {
        align: right ? 'left' : 'right',
        scale,
      }),
    );
  }

  /** A face and how much its owner still takes, in the corner on its side. */
  private drawBar(r: EngineContext['renderer'], side: FighterSide, a: Readonly<Actor>): void {
    const right = side === 'o';
    const x = (left: number, w: number) => (right ? INTERNAL_WIDTH - left - w : left);
    const { face } = right ? this.art.bouts[0]!.fighter : this.art.player;
    r.rect(x(5, 28), 5, 28, 28, INK);
    r.rect(x(6, 26), 6, 26, 26, right ? '#5b2333' : '#1f4a5c');
    if (face) {
      const { ctx } = r;
      ctx.save();
      ctx.imageSmoothingEnabled = true;
      ctx.translate(x(7, 25), 7);
      // The two look at each other.
      if (right) ctx.transform(-1, 0, 0, 1, 25, 0);
      ctx.drawImage(face.image, face.x, face.y, face.size, face.size, 0, 0, 25, 25);
      ctx.restore();
    }
    r.frame(x(6, 26), 6, 26, 26, '#f4e9d2');
    bar(r.ctx, x(35, right ? 72 : 96), 6, right ? 72 : 96, 9, a.hp / a.maxHp, right);
  }

  /** The way out: an arrow at the edge of the screen while the gate is out of
   * reach, and over the gate once it is near. */
  private drawWay(r: EngineContext['renderer']): void {
    const { gate, t } = this.gym;
    if (gate !== 'open') return;
    const hop = Math.round(Math.abs(Math.sin(t * 4)) * 5);
    const x = (this.wallLeft() + GATE.x + GATE.w / 2) / DISPLAY_SCALE;
    if (x > INTERNAL_WIDTH - 60) {
      outlined(r, 'GO >', INTERNAL_WIDTH - 10 - hop, 176, GOLD, { align: 'right', scale: 3 });
      return;
    }
    outlined(r, 'ENTER >', x + hop - 2, 120, GOLD, { align: 'center', scale: 2 });
  }
}

let beam: HTMLCanvasElement | null = null;

/** A shaft of light: brightest along its middle and toward the floor, and
 * nowhere an edge. */
function softBeam(): HTMLCanvasElement {
  if (beam) return beam;
  beam = document.createElement('canvas');
  beam.width = 128;
  beam.height = 256;
  const ctx = beam.getContext('2d')!;
  const down = ctx.createLinearGradient(0, 0, 0, 256);
  for (const [at, alpha] of [
    [0, '30'],
    [0.5, '78'],
    [0.86, 'e0'],
    [1, '00'],
  ] as const)
    down.addColorStop(at, `${LIGHT}${alpha}`);
  ctx.fillStyle = down;
  ctx.fillRect(0, 0, 128, 256);
  ctx.globalCompositeOperation = 'destination-in';
  const across = ctx.createLinearGradient(0, 0, 128, 0);
  for (let n = 0; n <= 16; n++) {
    const off = n / 8 - 1;
    across.addColorStop(
      n / 16,
      `rgba(0, 0, 0, ${(Math.cos((off * Math.PI) / 2) ** 3).toFixed(3)})`,
    );
  }
  ctx.fillStyle = across;
  ctx.fillRect(0, 0, 128, 256);
  return beam;
}

/** A health bar like the fight's own, only smaller. */
function bar(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  share: number,
  fromRight = false,
): void {
  const left = Math.max(0, Math.min(1, share));
  const at = Math.round(x);
  const top = Math.round(y);
  ctx.fillStyle = INK;
  ctx.fillRect(at, top, w, h);
  ctx.fillStyle = '#f4e9d2';
  ctx.fillRect(at + 1, top + 1, w - 2, h - 2);
  ctx.fillStyle = '#3b1530';
  ctx.fillRect(at + 2, top + 2, w - 4, h - 4);
  ctx.fillStyle = left <= 0.3 ? '#ff9a3a' : '#ffcf3a';
  const full = Math.ceil((w - 4) * left);
  ctx.fillRect(fromRight ? at + w - 2 - full : at + 2, top + 2, full, h - 4);
}

/** A fighter's face as a picture of its own. */
export function faceOf({ face }: PaintedFighter): HTMLCanvasElement | null {
  if (!face) return null;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = face.size;
  canvas
    .getContext('2d')!
    .drawImage(face.image, face.x, face.y, face.size, face.size, 0, 0, face.size, face.size);
  return canvas;
}

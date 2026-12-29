// The painted fight: two painted fighters in a wide arena, drawn over the
// fighter's own rules (fighter/game.ts). Everything here is in screen pixels
// (1024 across), the size the sheets are cut at, so a frame is copied as it is.
import {
  DISPLAY_SCALE,
  INTERNAL_HEIGHT,
  INTERNAL_WIDTH,
  type FighterVoice,
} from '@sparkade/shared';
import type { EngineContext, RecordedTrackName } from '@sparkade/engine';
import { FLOOR_Y, type Actor } from '../fighter/game';
import type { FighterHit, FighterLook, FighterScene, FighterSide } from '../fighter/look';
import { FightEffects } from './effects';
import { FightSounds, type SoundOptions, type FightCry, type FightSoundBank } from './sounds';
import {
  FALL_LANDS_S,
  frameOf,
  newMotion,
  stepMotion,
  type FighterFrame,
  type FighterMotion,
  type FighterMoves,
} from './frames';

/** A frame drawn larger or smaller than it is in the sheet, where it is `sw` by
 * `sh`; without those it is drawn as it is. */
export type SizedFrame = FighterFrame & { sw?: number; sh?: number };

export interface PaintedFighter {
  sheet: CanvasImageSource;
  frames: Readonly<Record<string, SizedFrame>>;
  moves: FighterMoves;
  /** A square head and shoulders, see-through around it, for the bars. */
  face: { image: CanvasImageSource; x: number; y: number; size: number } | null;
  /** Whose grunts and shouts it has. A robot also rings when it is struck. */
  voice?: FighterVoice;
  /** How much larger it is drawn than it was painted (./stature.ts). */
  size?: number;
}

export interface PaintedArena {
  image: CanvasImageSource;
  width: number;
  height: number;
  /** The picture's row where the floor begins, and the row the fighters'
   * feet stand on. */
  floorTop: number;
  feet: number;
}

export interface PaintedFightArt {
  player: PaintedFighter;
  /** Who waits in each bout, and where; the last one is the boss. A game with
   * more bouts than these meets the last again. */
  bouts: readonly { fighter: PaintedFighter; arena: PaintedArena }[];
  /** The bout to begin with, for trying a later one. */
  startAt?: number;
  /** Recorded blows and voices; without them the synthesizer plays. */
  sounds?: FightSoundBank;
}

const W = INTERNAL_WIDTH * DISPLAY_SCALE;
const H = INTERNAL_HEIGHT * DISPLAY_SCALE;
/** Screen pixels for one of the rules' units, along the floor and upward. The
 * painted fighters are about 280 pixels tall where the rules' are 80 units. */
export const ALONG = 3;
export const UP = 2.4;
/** The painted fighters are also deeper than the rules' slim ones: they stand
 * this much farther apart than the rules have them, so two who are chest to
 * chest in the rules touch and do not stand in each other. */
export const SPREAD = 150;
/** The most a fighter steps into a blow that falls short of the body it hits,
 * and leans back from one that would go through it. */
const LUNGE = 55;
const LEAN = 80;
/** A blow meets a standing body no higher than this share of its height: a
 * large fighter's fist lands in a small one's face, never above it. */
const HIGHEST_HIT = 0.88;
export const STAGE = { min: 26, max: 514, startGap: 150, maxGap: 220 } as const;
/** How far past a fighter in the corner the arena still shows. */
const CORNER = 140;
/** What is behind the floor goes by at this much of the fighters' pace. */
export const BACK_PACE = 0.72;
const GHOST_S = 0.055;
const SIDES = ['p', 'o'] as const;
const TRACKS = [
  'level1',
  'level2',
  'level3',
  'boss',
] as const satisfies readonly RecordedTrackName[];

const GOLD = '#ffd75e';
const INK = '#140a1e';
/** What is behind an opponent's see-through face. */
const FOE_BACK = '#5b2333';
/** A story card draws its portrait in this many screen pixels. */
const PORTRAIT = 64 * DISPLAY_SCALE;

export class PaintedFight implements FighterLook {
  readonly stage = STAGE;
  readonly roundEndS = 3;

  protected effects = new FightEffects();
  protected motion!: Record<FighterSide, FighterMotion>;
  protected shown!: Record<FighterSide, { frame: string; before: string; age: number }>;
  /** How far a fighter leans back from a blow longer than the gap, or steps
   * into a shorter one (below zero). */
  private fit!: Record<FighterSide, number>;
  private lastX: Record<FighterSide, number> | null = null;
  protected camera: number | null = null;
  private rise = 0;
  private shake = { t: 0, lasts: 1, size: 0 };
  private front: FighterSide = 'p';
  protected fell = false;
  private bar!: Record<FighterSide, { late: number; wait: number }>;
  private combo: Record<FighterSide, { hits: number; t: number }> = {
    p: { hits: 0, t: 9 },
    o: { hits: 0, t: 9 },
  };
  private scratch = document.createElement('canvas');
  private shadow = softShadow();
  /** Pictures left in which a fighter who was just hit flashes. */
  protected lit: Record<FighterSide, number> = { p: 0, o: 0 };
  private last: FighterScene | null = null;
  private bout = 0;
  protected sounds: FightSounds | null;
  /** What was called out last, and whether the end of the round was. */
  private called = { words: '', end: false };

  constructor(
    protected engine: EngineContext,
    protected art: PaintedFightArt,
  ) {
    this.scratch.width = this.scratch.height = 640;
    this.sounds = art.sounds ? new FightSounds(engine, art.sounds) : null;
    this.reset();
  }

  get recorded(): boolean {
    return !!this.sounds;
  }

  reset(): void {
    this.motion = { p: newMotion(), o: newMotion(0.4) };
    this.shown = {
      p: { frame: 'idle0', before: 'idle0', age: 1 },
      o: { frame: 'idle0', before: 'idle0', age: 1 },
    };
    this.fit = { p: 0, o: 0 };
    this.lastX = null;
    this.camera = null;
    this.rise = 0;
    this.shake.t = this.shake.lasts;
    this.fell = false;
    this.bar = { p: { late: 1, wait: 0 }, o: { late: 1, wait: 0 } };
    this.combo.p.t = this.combo.o.t = 9;
    this.effects.clear();
    this.called = { words: '', end: false };
  }

  get startAt(): number {
    return this.art.startAt ?? 0;
  }

  private get here() {
    return this.boutAt(this.bout);
  }

  private boutAt(bout: number) {
    const { bouts } = this.art;
    return bouts[Math.min(bout, bouts.length - 1)]!;
  }

  private fighter(side: FighterSide): PaintedFighter {
    return side === 'p' ? this.art.player : this.here.fighter;
  }

  track(bout: number): RecordedTrackName {
    return TRACKS[Math.min(bout, TRACKS.length - 1)]!;
  }

  faceOf(bout: number): CanvasImageSource | null {
    const { face } = this.boutAt(bout).fighter;
    return face && portraitOf(face);
  }

  pace(scene: FighterScene): number {
    const knockedOut = scene.p.state === 'ko' || scene.o.state === 'ko';
    return scene.roundPhase === 'over' && knockedOut && scene.phaseT < 0.22 ? 0.35 : 1;
  }

  // -------------------------------------------------------------- where

  /** What the camera keeps in the middle, in pixels along the arena. */
  protected watched({ p, o }: FighterScene): number {
    return ((p.x + o.x) / 2) * ALONG;
  }

  /** Whether that fighter is there to be seen. */
  protected shows(_side: FighterSide): boolean {
    return true;
  }

  /** The frame a fighter shows in place of the one its moves say. */
  protected frameInstead(_side: FighterSide, name: string): string {
    return name;
  }

  /** `SPREAD` for these two: larger bodies need more room. */
  private get spread(): number {
    const size = (side: FighterSide) => this.fighter(side).size ?? 1;
    return (SPREAD * (size('p') + size('o'))) / 2;
  }

  /** The highest a blow meets this fighter, from the floor under it. */
  private reachable(side: FighterSide): number {
    return this.frame(side, 'idle0').y * HIGHEST_HIT;
  }

  /** Where a place in the rules' stage is along the arena. */
  protected along(x: number, scene: FighterScene): number {
    const middle = (scene.p.x + scene.o.x) / 2;
    const half = Math.abs(scene.o.x - scene.p.x) / 2;
    const off = x - middle;
    const spread = (this.spread / 2) * Math.min(1, half / 10);
    const share = half > 0 ? Math.min(1, Math.abs(off) / half) : 0;
    return x * ALONG + Math.sign(off) * spread * share;
  }

  protected cameraFor(scene: FighterScene): number {
    const middle = this.watched(scene);
    const edge = this.spread / 2 + CORNER - W / 2;
    return Math.max(STAGE.min * ALONG - edge, Math.min(STAGE.max * ALONG + edge, middle));
  }

  protected frame(side: FighterSide, name: string): SizedFrame {
    const { frames } = this.fighter(side);
    return frames[name] ?? frames['idle0']!;
  }

  // --------------------------------------------------------------- step

  step(dt: number, scene: FighterScene): void {
    this.last = scene;
    this.bout = scene.bout;
    const at = { p: this.along(scene.p.x, scene), o: this.along(scene.o.x, scene) };
    const before = this.lastX ?? at;
    const overT = scene.roundPhase === 'over' ? scene.phaseT : -1;
    for (const side of SIDES) {
      const a = scene[side];
      const { moves } = this.fighter(side);
      const m = this.motion[side];
      const wasUp = m.airborne;
      stepMotion(m, a, moves, dt, (at[side] - before[side]) * a.facing, overT, won(scene, side));
      if (wasUp && !m.airborne && a.state !== 'ko') {
        this.effects.add('dust', at[side], 0, 0.8);
        this.sounds?.blow('land');
      }
      const name = this.frameInstead(side, frameOf(m, a, moves, scene.moveOf(a)));
      const shown = this.shown[side];
      shown.age += dt;
      if (name !== shown.frame) {
        shown.before = shown.frame;
        shown.frame = name;
        shown.age = 0;
      }
      if (a.moveSerial !== m.serial) {
        m.serial = a.moveSerial;
        this.front = side;
        this.strikes(side, scene);
      }
      const want = this.overreach(side, scene, at);
      this.fit[side] += (want - this.fit[side]) * Math.min(1, dt * (want === 0 ? 12 : 40));
      const bar = this.bar[side];
      const left = Math.max(0, a.hp / a.maxHp);
      bar.wait = Math.max(0, bar.wait - dt);
      if (bar.wait === 0) bar.late = Math.max(left, bar.late - dt * 0.7);
      this.combo[side].t += dt;
      if (a.state === 'ko' && !this.fell && m.kind === 'ko' && m.t > FALL_LANDS_S - 0.08) {
        this.fell = true;
        if (this.sounds) this.sounds.blow('fall');
        else this.engine.sfx.play('fall');
        this.shakeBy(9, 0.3);
        for (const off of [-110, 0, 110]) this.effects.add('dust', at[side] + off, 0, 1.4);
      }
    }
    this.lastX = at;
    this.calls(scene);
    this.effects.step(dt);
    this.shake.t += dt;
    const target = this.cameraFor(scene);
    this.camera =
      this.camera === null ? target : this.camera + (target - this.camera) * Math.min(1, dt * 9);
    const highest = Math.max(FLOOR_Y - scene.p.y, FLOOR_Y - scene.o.y) * UP;
    const rise = Math.min(this.here.arena.feet - (H - 48), Math.max(0, highest - 90) * 0.3);
    this.rise += (rise - this.rise) * Math.min(1, dt * 8);
  }

  /** How far this fighter's fist or foot goes past the front of the other. */
  protected overreach(side: FighterSide, scene: FighterScene, at: Record<FighterSide, number>) {
    if (this.motion[side].kind !== 'attack' || this.motion[side].airborne) return 0;
    const f = this.frame(side, this.shown[side].frame);
    const foe = this.frame(side === 'p' ? 'o' : 'p', 'idle0');
    const gap = Math.abs(at.p - at.o) - (foe.x + foe.w) * 0.55;
    const facing =
      Math.sign(scene[side === 'p' ? 'o' : 'p'].x - scene[side].x) === scene[side].facing;
    if (!facing) return 0;
    const over = f.x + f.w - gap - 10;
    if (over >= 0) return Math.min(LEAN, over);
    // Only a blow that is out and near: nobody steps after a far opponent.
    return this.striking(side, scene[side]) && over > -LUNGE * 1.4 ? Math.max(-LUNGE, over) : 0;
  }

  /** Whether the frame shown is the one in which a blow is out. */
  private striking(side: FighterSide, a: Readonly<Actor>): boolean {
    const blow = a.move && this.fighter(side).moves.attacks[a.move];
    return !!blow && blow.active.some(([name]) => name === this.shown[side].frame);
  }

  protected shakeBy(size: number, lasts: number): void {
    if (this.shake.t < this.shake.lasts && this.shake.size > size) return;
    this.shake = { t: 0, lasts, size: size * this.engine.renderer.juice };
  }

  // -------------------------------------------------------------- sounds

  protected cry(side: FighterSide, cry: FightCry, options: SoundOptions = {}): void {
    const { voice } = this.fighter(side);
    // Nobody fights their own echo.
    const echo = side === 'o' && voice === this.fighter('p').voice;
    this.sounds?.cry(side, voice, cry, { ...options, ...(echo ? { rate: 0.91 } : {}) });
  }

  /** How readily that side cries out. A robot lets its plates do the talking. */
  private talks(side: FighterSide): number {
    return this.fighter(side).voice === 'robot' ? 0.4 : side === 'o' ? 0.8 : 1;
  }

  /** A blow leaves: the air it cuts, just before it is out, and now and then
   * the breath behind it. Someone who grunts at every punch is tiresome. */
  private strikes(side: FighterSide, scene: FighterScene): void {
    const a = scene[side];
    const { sounds } = this;
    if (!sounds || !a.move) return;
    if (a.move === 'pulse') {
      sounds.blow('throw');
      this.cry(side, 'shout', { gain: 0.9 });
      return;
    }
    const kick = a.move.includes('ick');
    const after = Math.max(0, (scene.moveOf(a)?.startup ?? 0) - 0.05);
    sounds.blow(kick ? 'swingHeavy' : 'swing', { after, gain: kick ? 0.8 : 1 });
    if (a.chain >= 2 && Math.random() < 0.6) this.cry(side, 'shout', { gain: 0.8 });
    else if (Math.random() < (kick ? 0.6 : 0.4) * this.talks(side)) this.cry(side, 'effort');
  }

  /** What the referee and the crowd's drums have to say. */
  private calls(scene: FighterScene): void {
    const { sounds } = this;
    if (scene.banner === 'FIGHT!' && this.called.words !== 'FIGHT!') sounds?.blow('gong');
    this.called.words = scene.banner;
    if (scene.roundPhase !== 'over' || this.called.end) return;
    this.called.end = true;
    const winner = won(scene, 'p') ? 'p' : 'o';
    sounds?.blow(winner === 'p' ? 'victory' : 'defeat', { after: 0.75, gain: 0.8 });
    this.cry(winner, 'won', { after: 1.5 });
  }

  /** A bout is announced: the same gong, deeper and farther off. */
  opening(): void {
    this.sounds?.blow('gong', { rate: 0.72, gain: 0.7 });
  }

  ending(won: boolean): void {
    this.sounds?.blow(won ? 'victory' : 'defeat');
    if (won) this.cry('p', 'won', { after: 0.9 });
  }

  /** How a blow that was not blocked sounds on the one it hits. */
  private lands(hit: FighterHit, other: FighterSide, heavy: boolean): void {
    const { sounds } = this;
    if (!sounds) return;
    sounds.blow(hit.move === 'pulse' ? 'blast' : heavy ? 'hitHeavy' : 'hit');
    if (this.fighter(other).voice === 'robot') sounds.blow('clang', { gain: heavy ? 1 : 0.7 });
    if (hit.ko) this.beaten(other);
    else if (Math.random() < (heavy ? 1 : 0.45) * this.talks(other)) this.cry(other, 'pain');
  }

  /** The blow that ends it. */
  protected beaten(side: FighterSide): void {
    this.sounds?.blow('ko');
    this.cry(side, 'ko', { after: 0.08 });
  }

  hit(hit: FighterHit): void {
    const scene = this.last;
    if (!scene) return;
    const side = hit.by;
    const other = side === 'p' ? 'o' : 'p';
    const a = scene[side];
    const heavy = hit.ko || hit.damage >= 9 || hit.chain >= 3;
    // The spark is where the painted fist is, on the near side of the body.
    const mine = this.along(a.x, scene);
    const theirs = this.along(scene[other].x, scene);
    const blow = this.fighter(side).moves.attacks[hit.move]?.active[0]?.[0];
    const f = blow ? this.frame(side, blow) : null;
    let x = this.along(hit.x, scene);
    let y = (hit.y - FLOOR_Y) * UP;
    if (f) {
      x = mine + a.facing * Math.min(f.tip.x + LUNGE, Math.abs(theirs - mine) - 44);
      y = Math.max(
        (a.y - FLOOR_Y) * UP + f.tip.y,
        (scene[other].y - FLOOR_Y) * UP + this.reachable(other),
      );
    } else if (hit.move === 'pulse') {
      x = theirs + Math.sign(mine - theirs) * 40;
      y = this.thrownAt(side);
    }
    if (hit.guarded) {
      this.effects.add('guard', x, y);
      if (this.sounds) this.sounds.blow('block');
      else this.engine.sfx.play('guard');
      this.shakeBy(2, 0.1);
      return;
    }
    this.motion[other].t = 0;
    this.motion[other].floored = hit.knockdown;
    this.lit[other] = 3;
    this.effects.add(heavy ? 'heavySpark' : 'spark', x, y);
    this.shakeBy(hit.ko ? 14 : heavy ? 8 : 4, hit.ko ? 0.45 : 0.2);
    this.engine.hitStop(hit.ko ? 190 : heavy ? 105 : 70);
    if (this.sounds) this.lands(hit, other, heavy);
    else if (heavy) this.engine.sfx.play('heavyHit');
    this.bar[other].wait = 0.45;
    if (hit.chain >= 2) this.combo[side] = { hits: hit.chain, t: 0 };
  }

  parry(side: FighterSide): void {
    const scene = this.last;
    if (!scene) return;
    this.effects.add('parry', this.along(scene[side].x, scene) + scene[side].facing * 60, -190);
    this.sounds?.blow('parry');
    this.engine.hitStop(120);
  }

  // --------------------------------------------------------------- draw

  draw(scene: FighterScene): void {
    this.bout = scene.bout;
    const ctx = this.engine.renderer.ctx;
    ctx.save();
    ctx.scale(1 / DISPLAY_SCALE, 1 / DISPLAY_SCALE);
    ctx.imageSmoothingEnabled = true;
    const camera = this.camera ?? this.cameraFor(scene);
    const shaking = scene.fighting
      ? Math.max(0, 1 - this.shake.t / this.shake.lasts) * this.shake.size
      : 0;
    const jolt = {
      x: Math.round(Math.sin(this.shake.t * 95) * shaking),
      y: Math.round(Math.cos(this.shake.t * 71) * shaking * 0.6),
    };
    this.drawArena(ctx, camera - jolt.x, jolt.y);
    if (scene.fighting) {
      // From here 0, 0 is the start of the arena, on the floor line.
      ctx.translate(Math.round(W / 2 - camera) + jolt.x, Math.round(H - 48 + this.rise) + jolt.y);
      const order = (this.front === 'p' ? (['o', 'p'] as const) : (['p', 'o'] as const)).filter(
        (side) => this.shows(side),
      );
      for (const side of order) this.drawShadow(ctx, side, scene);
      this.effects.draw(ctx, 'ground');
      for (const side of order) this.drawFighter(ctx, side, scene);
      this.drawThrown(ctx, scene);
      this.effects.draw(ctx, 'front');
      this.drawOver(ctx, scene);
    }
    ctx.restore();
  }

  /** Something of its own on the back wall, behind the floor. `ctx` is in
   * screen pixels; the arena's picture begins at `left`, `top`. */
  protected drawOnWall(_ctx: CanvasRenderingContext2D, _left: number, _top: number): void {}

  /** Something of its own in front of the fighters. 0, 0 is the start of the
   * arena, on the floor line. */
  protected drawOver(_ctx: CanvasRenderingContext2D, _scene: FighterScene): void {}

  /** How high above the floor a fighter throws: at the fist of its punch, where
   * it meets the other, and always clear of a crouching head. */
  private thrownAt(side: FighterSide): number {
    const blow = this.fighter(side).moves.attacks.punchHigh?.active[0]?.[0];
    const fist = blow ? this.frame(side, blow).tip.y : -220;
    return Math.min(-212, Math.max(fist, this.reachable(side === 'p' ? 'o' : 'p')));
  }

  private drawThrown(ctx: CanvasRenderingContext2D, scene: FighterScene): void {
    for (const pulse of scene.pulses) {
      const side = pulse.owner === scene.p ? 'p' : 'o';
      this.effects.drawThrown(ctx, pulse.owner.projectile.kind, {
        x: this.along(pulse.x, scene),
        y: this.thrownAt(side),
        way: Math.sign(pulse.vx),
        age: 2.5 - pulse.life,
      });
    }
    for (const side of SIDES) {
      const a = scene[side];
      const move = scene.moveOf(a);
      if (a.move !== 'pulse' || !move || a.moveT >= move.startup) continue;
      const { x } = this.spot(side, scene);
      this.effects.drawGathering(
        ctx,
        a.projectile.kind,
        x + a.facing * 74 * (this.fighter(side).size ?? 1),
        this.thrownAt(side) + 24,
        a.moveT / move.startup,
      );
    }
  }

  /** What is behind the floor passes slower than the fighters; the floor
   * slants from its pace at the back to the fighters' own at their feet. */
  private drawArena(ctx: CanvasRenderingContext2D, camera: number, dy: number): void {
    const { image, width, height, floorTop, feet } = this.here.arena;
    const off = camera - ((STAGE.min + STAGE.max) / 2) * ALONG;
    const top = Math.round(H - 48 + this.rise) - feet + dy;
    const left = Math.round(W / 2 - width / 2 - off * BACK_PACE);
    const from = Math.max(0, -left);
    ctx.fillStyle = INK;
    if (dy) ctx.fillRect(0, 0, W, H);
    ctx.drawImage(image, from, 0, W, floorTop, from + left, top, W, floorTop);
    this.drawOnWall(ctx, left, top);
    ctx.save();
    ctx.translate(left, top + floorTop);
    ctx.transform(1, 0, (-off * (1 - BACK_PACE)) / (feet - floorTop), 1, 0, 0);
    ctx.drawImage(image, 0, floorTop, width, height - floorTop, 0, 0, width, height - floorTop);
    ctx.restore();
  }

  protected spot(side: FighterSide, scene: FighterScene): { x: number; y: number } {
    const a = scene[side];
    const x = this.along(a.x, scene) - a.facing * this.fit[side];
    return {
      x: Math.round(x + this.intoView(side, a, x, scene)),
      y: Math.round((a.y - FLOOR_Y) * UP),
    };
  }

  /** How far a body falling in a corner slides in, to lie wholly on screen. */
  private intoView(side: FighterSide, a: Readonly<Actor>, x: number, scene: FighterScene): number {
    const m = this.motion[side];
    if (m.kind !== 'ko') return 0;
    const f = this.frame(side, 'fall5');
    const left = a.facing > 0 ? x + f.x : x - f.x - f.w;
    const view = this.cameraFor(scene) - W / 2 + 12;
    const over = Math.max(0, view - left) - Math.max(0, left + f.w - (view + W - 24));
    return over * Math.min(1, m.t / FALL_LANDS_S);
  }

  private drawShadow(ctx: CanvasRenderingContext2D, side: FighterSide, scene: FighterScene): void {
    const a = scene[side];
    const { x, y } = this.spot(side, scene);
    const f = this.frame(side, this.shown[side].frame);
    const wide = Math.max(150, Math.min(400, f.w * 1.05)) * Math.max(0.6, 1 + y / 700);
    const middle = x + a.facing * Math.max(-60, Math.min(60, f.x + f.w / 2));
    ctx.globalAlpha = Math.max(0.35, 1 + y / 420);
    ctx.drawImage(this.shadow, middle - wide / 2, -15, wide, 34);
    ctx.globalAlpha = 1;
  }

  protected drawFighter(
    ctx: CanvasRenderingContext2D,
    side: FighterSide,
    scene: FighterScene,
  ): void {
    const a = scene[side];
    const { x, y } = this.spot(side, scene);
    const shown = this.shown[side];
    ctx.save();
    ctx.translate(x, y);
    if (a.facing === -1) ctx.scale(-1, 1);
    // The pose before stays a moment behind a blow, which reads as speed.
    if (this.striking(side, a) && shown.age < GHOST_S) {
      ctx.globalAlpha = 0.38 * (1 - shown.age / GHOST_S);
      this.copy(ctx, side, shown.before);
      ctx.globalAlpha = 1;
    }
    // Counted in pictures: time stands still while a blow lands.
    if (this.lit[side] > 0) this.copyLit(ctx, side, shown.frame, 0.16 * this.lit[side]--);
    else this.copy(ctx, side, shown.frame);
    ctx.restore();
  }

  private copy(ctx: CanvasRenderingContext2D, side: FighterSide, name: string): void {
    const f = this.frame(side, name);
    const { sw = f.w, sh = f.h } = f;
    ctx.drawImage(this.fighter(side).sheet, f.sx, f.sy, sw, sh, f.x, f.y, f.w, f.h);
  }

  protected copyLit(ctx: CanvasRenderingContext2D, side: FighterSide, name: string, white: number) {
    const f = this.frame(side, name);
    const { sw = f.w, sh = f.h } = f;
    const lit = this.scratch.getContext('2d')!;
    lit.globalCompositeOperation = 'source-over';
    lit.globalAlpha = 1;
    lit.clearRect(0, 0, sw, sh);
    lit.drawImage(this.fighter(side).sheet, f.sx, f.sy, sw, sh, 0, 0, sw, sh);
    lit.globalCompositeOperation = 'source-atop';
    lit.globalAlpha = white;
    lit.fillStyle = '#fff6e0';
    lit.fillRect(0, 0, sw, sh);
    ctx.drawImage(this.scratch, 0, 0, sw, sh, f.x, f.y, f.w, f.h);
  }

  // ---------------------------------------------------------------- bars

  drawHud(scene: FighterScene): void {
    this.bout = scene.bout;
    const r = this.engine.renderer;
    const wide = 172;
    for (const side of SIDES) {
      const right = side === 'o';
      const x = (left: number, w: number) => (right ? INTERNAL_WIDTH - left - w : left);
      const a: Readonly<Actor> = scene[side];
      // the face
      r.rect(x(5, 36), 5, 36, 36, INK);
      r.rect(x(6, 34), 6, 34, 34, right ? FOE_BACK : '#1f4a5c');
      const { face } = this.fighter(side);
      if (face) {
        r.ctx.save();
        r.ctx.imageSmoothingEnabled = true;
        r.ctx.drawImage(face.image, face.x, face.y, face.size, face.size, x(7, 32), 8, 32, 32);
        r.ctx.restore();
      }
      r.frame(x(6, 34), 6, 34, 34, '#f4e9d2');
      // the bar empties toward the face
      const left = Math.max(0, a.hp / a.maxHp);
      const late = this.bar[side].late;
      r.rect(x(42, wide), 8, wide, 13, INK);
      r.frame(x(43, wide - 2), 9, wide - 2, 11, '#f4e9d2');
      const inner = wide - 6;
      const part = (share: number) => Math.ceil(inner * share);
      r.rect(x(45, inner), 11, inner, 7, '#3b1530');
      r.rect(x(45, part(late)), 11, part(late), 7, '#e8412c');
      const low = left <= 0.3 && Math.floor(scene.timer * 4) % 2 === 0;
      r.rect(x(45, part(left)), 11, part(left), 7, low ? '#ff9a3a' : '#ffcf3a');
      r.rect(x(45, part(left)), 11, part(left), 2, low ? '#ffc98a' : '#fff0a0');
      outlined(r, scene.names[side], right ? INTERNAL_WIDTH - 44 : 44, 25, '#f4f4f4', {
        align: right ? 'right' : 'left',
      });
      for (let i = 0; i < scene.winsNeeded; i++) {
        const at = x(42 + wide - 9 - i * 11, 9);
        r.rect(at, 24, 9, 9, INK);
        r.rect(at + 1, 25, 7, 7, '#f4e9d2');
        r.rect(at + 2, 26, 5, 5, i < scene.wins[side] ? GOLD : '#3b1530');
        if (i < scene.wins[side]) r.rect(at + 2, 26, 2, 2, '#ffffff');
      }
      // The player's own way of fighting asks for buttons; how the opponent
      // fights was said before the bout.
      if (scene.status[side] && (!right || a.feedbackT > 0) && !/ HIT$/.test(scene.status[side]))
        outlined(r, scene.status[side], right ? INTERNAL_WIDTH - 6 : 6, 45, '#ffd75e', {
          align: right ? 'right' : 'left',
        });
      const { hits, t } = this.combo[side];
      if (t < 1.1) {
        const grow = t < 0.08 ? 3 : 2;
        const slide = t > 0.9 ? Math.round((t - 0.9) * -300) : 0;
        outlined(r, `${hits} HITS`, right ? INTERNAL_WIDTH - 10 - slide : 10 + slide, 58, GOLD, {
          align: right ? 'right' : 'left',
          scale: grow,
        });
      }
    }
    outlined(
      r,
      String(Math.ceil(scene.timer)).padStart(2, '0'),
      INTERNAL_WIDTH / 2,
      7,
      scene.timer < 10 ? '#ff8a5c' : '#f4f4f4',
      { align: 'center', scale: 2 },
    );
    outlined(
      r,
      `CREDITS ${Math.max(0, scene.lives)}`,
      INTERNAL_WIDTH / 2,
      INTERNAL_HEIGHT - 12,
      '#d8cbe0',
      { align: 'center' },
    );
    this.drawBanner(scene);
  }

  private drawBanner(scene: FighterScene): void {
    const r = this.engine.renderer;
    let words = scene.banner;
    if (!words) return;
    let t = scene.phaseT;
    if (words === 'FIGHT!') t -= 0.9;
    // The winner's name goes above the raised fist.
    let y = 104;
    if (scene.roundPhase === 'over' && scene.phaseT > 1.25) {
      y = 60;
      t = scene.phaseT - 1.25;
      words = `${scene.names[won(scene, 'p') ? 'p' : 'o']} WINS`;
    }
    const big = words === 'FIGHT!' || words.startsWith('K.O');
    const scale = (big ? 5 : 3) + (t < 0.05 ? 2 : t < 0.1 ? 1 : 0);
    outlined(r, words, INTERNAL_WIDTH / 2, y - scale * 4, big ? GOLD : '#f4f4f4', {
      align: 'center',
      scale,
    });
  }
}

/** Whether that side won the round that is over. */
function won(scene: FighterScene, side: FighterSide): boolean {
  if (scene.p.hp <= 0) return side === 'o' && scene.o.hp > 0;
  if (scene.o.hp <= 0) return side === 'p';
  return scene.p.hp >= scene.o.hp === (side === 'p');
}

export function outlined(
  r: EngineContext['renderer'],
  words: string,
  x: number,
  y: number,
  color: string,
  opts: { align?: 'left' | 'right' | 'center'; scale?: number },
): void {
  const by = Math.max(1, Math.floor((opts.scale ?? 1) / 2));
  for (const [dx, dy] of [
    [-by, 0],
    [by, 0],
    [0, -by],
    [0, by],
    [by, by * 2],
    [0, by * 2],
  ] as const)
    r.text(words, x + dx, y + dy, INK, opts);
  r.text(words, x, y, color, opts);
}

/** An opponent's face at the size a story card shows it: the card itself draws
 * without smoothing, which would leave a smaller face in blocks. */
function portraitOf(face: NonNullable<PaintedFighter['face']>): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = PORTRAIT;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = FOE_BACK;
  ctx.fillRect(0, 0, PORTRAIT, PORTRAIT);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(face.image, face.x, face.y, face.size, face.size, 0, 0, PORTRAIT, PORTRAIT);
  return canvas;
}

function softShadow(): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  ctx.scale(1, 0.25);
  const fill = ctx.createRadialGradient(128, 128, 0, 128, 128, 128);
  fill.addColorStop(0, 'rgba(18,8,26,0.62)');
  fill.addColorStop(0.55, 'rgba(18,8,26,0.45)');
  fill.addColorStop(1, 'rgba(18,8,26,0)');
  ctx.fillStyle = fill;
  ctx.fillRect(0, 0, 256, 256);
  return canvas;
}

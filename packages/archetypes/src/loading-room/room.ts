// The loading room: a playable platformer level that shows a game being made.
// It runs on the shared platformer (same walk, same jumps as the game that is
// coming), with a robot for a hero until the player's own is ready. What
// happens is in ./state; this file draws it, sounds it, and hands the player
// from one to the other.
//
// The shell makes one `LoadingRoom`, boots a GameHost with its `spec` and
// `archetype`, and calls `state` as pieces of the game arrive. Walking through
// the open door calls `onEnter`: the shell then starts the real game.
import {
  drawGear,
  makeGear,
  type ArchetypeRuntime,
  type EngineContext,
  type GameInstance,
  type Gear,
  type InputSnapshot,
  type LikenessAssets,
} from '@sparkade/engine';
import {
  INTERNAL_HEIGHT,
  INTERNAL_WIDTH,
  type ControlLabel,
  type PlatformerSpec,
} from '@sparkade/shared';
import {
  createPlatformerGame,
  type PlatformerHeroRenderer,
  type PlatformerHeroState,
} from '../platformer/game';
import { MOVING_PLATFORM_BODY } from '../platformer/geometry';
import type { HeroCharacter } from '../platformer2/manifest';
import { createSheetHeroRenderer } from '../platformer2/renderer';
import {
  ROOM_ART_SCALE,
  risingLight,
  softGlow,
  type RoomArt,
  type RoomPlate,
  type RoomProp,
} from './art';
import {
  BELT_LEFT,
  BELT_RIGHT,
  BELT_Y,
  BUTTON,
  COGS,
  COG_TEETH,
  CRATES,
  DOOR,
  FLOOR_Y,
  LAMPS,
  MACHINE,
  NOZZLE,
  PIPE_MOUTH,
  ROOM_BOLTS,
  ROOM_H,
  ROOM_W,
  SCREEN,
  TANK,
  loadingRoomSpec,
} from './layout';
import {
  DOOR_OPENING_S,
  ENTER_S,
  LoadingRoomState,
  SWAP,
  beltPhase,
  SUCK_TURN,
  pipePoint,
  pipeScale,
  pipeTurn,
  storedFade,
  storedPose,
  type MovingPiece,
  type RoomCue,
  type RoomPiece,
} from './state';

const VIEW_W = INTERNAL_WIDTH / 2;
const VIEW_H = INTERNAL_HEIGHT / 2;
const ACCENT = '#3fd0c9';
/** The room opens from a closed circle around the robot. It stays closed for
 * the first frames, which are slow: every picture is drawn for the first time. */
const FIRST_FRAMES = 3;
const OPEN_S = 0.6;

const CONTROLS: ControlLabel[] = [
  { button: 'LEFT', label: 'Move' },
  { button: 'RIGHT', label: 'Move' },
  { button: 'DOWN', label: 'Drop down' },
  { button: 'A', label: 'Jump' },
  { button: 'Y', label: 'Run' },
];

export interface LoadingRoom {
  readonly spec: PlatformerSpec;
  readonly archetype: ArchetypeRuntime;
  /** Painted pickups and springs, for the GameHost that boots the room. */
  readonly likeness: LikenessAssets;
  /** Report what has been made here; the room shows it in its own time. */
  readonly state: LoadingRoomState;
  /** The player's hero, loaded: the robot is replaced as soon as it stands. */
  showHero(character: HeroCharacter, name?: string | null): void;
}

export interface LoadingRoomOptions {
  art: RoomArt;
  onEnter(): void;
  /** What SELECT opens, if the shell has something to open: its list of the
   * build, for one. The hint stays in a corner of the room. */
  select?: { label: string; open(): void };
}

export function createLoadingRoom(options: LoadingRoomOptions): LoadingRoom {
  const state = new LoadingRoomState();
  let character: HeroCharacter | null = null;
  return {
    spec: loadingRoomSpec(),
    likeness: {
      platformerProps: {
        collectible: options.art.props.nut.image,
        spring: options.art.props.pad.image,
      },
    } as unknown as LikenessAssets,
    state,
    archetype: {
      id: 'loading-room',
      version: '1',
      controlHelp: options.select
        ? [...CONTROLS, { button: 'SELECT', label: options.select.label }]
        : CONTROLS,
      create: (engine, spec) =>
        new LoadingRoomGame(engine, spec as PlatformerSpec, options, state, () => character),
    },
    showHero(next, name = null) {
      character = next;
      state.callHero(name);
    },
  };
}

/** A piece of the robot, thrown when the hero bursts out of it. */
interface Scrap {
  x: number;
  y: number;
  vx: number;
  vy: number;
  turn: number;
  spin: number;
  prop: RoomProp;
  /** Height it is drawn at. */
  h: number;
  t: number;
}

const idle = (input: InputSnapshot): InputSnapshot => {
  const quiet = {} as InputSnapshot;
  for (const button of Object.keys(input) as (keyof InputSnapshot)[])
    quiet[button] = { held: false, pressed: false, released: false };
  return quiet;
};

const ease = (value: number): number => {
  const t = Math.max(0, Math.min(1, value));
  return t * t * (3 - 2 * t);
};

class LoadingRoomGame implements GameInstance {
  readonly result = null;
  private readonly inner: GameInstance;
  private readonly robot: PlatformerHeroRenderer;
  private hero: PlatformerHeroRenderer | null = null;
  private heroFor: HeroCharacter | null = null;
  private player: PlatformerHeroState | null = null;
  private scraps: Scrap[] = [];
  private left = false;
  private frames = 0;
  private openT = 0;
  private readonly art: RoomArt;
  private cog: Gear | null = null;

  constructor(
    private readonly engine: EngineContext,
    spec: PlatformerSpec,
    private readonly options: LoadingRoomOptions,
    private readonly state: LoadingRoomState,
    private readonly character: () => HeroCharacter | null,
  ) {
    const art = (this.art = options.art);
    this.robot = createSheetHeroRenderer(art.robot);
    this.inner = createPlatformerGame(engine, spec, {
      hero: {
        step: (player, dt) => {
          this.player = player;
          this.shown().step(player, dt);
        },
        draw: (ctx, player, camX, camY) => this.drawPlayer(ctx, player, camX, camY),
      },
      room: {
        drawBehind: (ctx, camX, camY) => this.drawBehind(ctx, camX, camY),
        drawFront: (ctx, camX, camY) => this.drawFront(ctx, camX, camY),
        drawPlatform: (ctx, x, y) => {
          const { w } = MOVING_PLATFORM_BODY;
          const { width, height } = art.props.lift;
          this.drawProp(ctx, 'lift', x, y, w, (w * height) / width);
        },
      },
    });
  }

  get hud() {
    return this.inner.hud;
  }
  get worldZoom() {
    return this.inner.worldZoom;
  }

  start(): void {
    this.inner.start();
    // No story and no stage card: the first is empty, the second is the room's.
    this.engine.cards.skip();
    this.engine.cards.skip();
    this.engine.particles.soft = true;
  }

  restart(): void {
    this.inner.restart();
  }

  render(): void {
    this.inner.render();
    this.frames++;
  }

  dispose(): void {
    this.inner.dispose();
  }

  update(dt: number, input: InputSnapshot): void {
    // Never on the way out: the door has already been walked through.
    const { door } = this.state;
    if (input.SELECT.pressed && door !== 'entering' && door !== 'entered')
      this.options.select?.open();
    this.inner.update(dt, this.state.holdsPlayer ? idle(input) : input);
    if (!this.player) return;
    if (this.frames >= FIRST_FRAMES) this.openT += dt;
    const { feetX, feetY, onGround } = this.player;
    for (const cue of this.state.step(dt, { x: feetX, feetY, onGround })) this.play(cue);
    this.scraps = this.scraps.filter((scrap) => {
      scrap.t += dt;
      scrap.vy += 420 * dt;
      scrap.x += scrap.vx * dt;
      scrap.y += scrap.vy * dt;
      scrap.turn += scrap.spin * dt;
      if (scrap.y > FLOOR_Y - 2 && scrap.vy > 0) {
        scrap.y = FLOOR_Y - 2;
        scrap.vy *= -0.4;
        scrap.vx *= 0.6;
        scrap.spin *= 0.5;
      }
      return scrap.t < 2.6;
    });
  }

  /** The renderer to drive: the hero's from the burst on, before it the robot's. */
  private shown(): PlatformerHeroRenderer {
    if (!this.state.showsHero) return this.robot;
    const character = this.character();
    if (character && character !== this.heroFor) {
      this.hero = createSheetHeroRenderer(character);
      this.heroFor = character;
    }
    return this.hero ?? this.robot;
  }

  private get accent(): string {
    return this.state.accent ?? ACCENT;
  }

  // ------------------------------------------------------------ sound, sparks

  private play(cue: RoomCue): void {
    const { sfx, particles } = this.engine;
    const near = Math.abs(cue.x - (this.player?.feetX ?? 0)) < VIEW_W * 0.75;
    switch (cue.kind) {
      case 'spit':
        if (near) sfx.play('shoot', { gain: 0.35 });
        particles.burst(cue.x, cue.y, 6, { color: '#b9c6d8', speed: 34, gravity: -30, life: 0.7 });
        break;
      case 'bump':
        sfx.play('uiMove');
        particles.burst(cue.x, cue.y, 5, { color: '#ffcf3e', speed: 50, gravity: 60, life: 0.4 });
        break;
      case 'suck':
        if (near) sfx.play('uiBack', { gain: 0.6 });
        break;
      case 'stored':
        if (near) sfx.play('pickup', { gain: 0.5 });
        particles.burst(cue.x, cue.y, 8, { color: this.accent, speed: 46, gravity: 0, life: 0.6 });
        break;
      case 'clunk':
        if (near) sfx.play('hit', { gain: 0.4 });
        particles.burst(cue.x, cue.y, 5, { color: '#b9c6d8', speed: 40, life: 0.4 });
        break;
      case 'button':
        sfx.play('uiSelect');
        this.engine.shake(160, 1.5);
        particles.burst(MACHINE.x + MACHINE.w - 20, MACHINE.y, 12, {
          color: '#b9c6d8',
          speed: 50,
          gravity: -40,
          life: 0.9,
          angle: -Math.PI / 2,
          spread: 1,
        });
        break;
      case 'swapStart':
        sfx.play('powerup');
        break;
      case 'swapBurst':
        sfx.play('die');
        this.engine.shake(320, 5);
        particles.burst(cue.x, cue.y, 36, { color: '#ffffff', speed: 150, gravity: 60, life: 0.8 });
        particles.burst(cue.x, cue.y, 24, { color: this.accent, speed: 110, gravity: 0, life: 1 });
        this.throwScraps(cue.x, cue.y);
        break;
      case 'swapLand':
        sfx.play('win');
        this.engine.shake(180, 3);
        for (const angle of [0, Math.PI])
          particles.burst(cue.x, cue.y - 1, 10, {
            color: '#d9e2ee',
            speed: 95,
            gravity: 20,
            life: 0.5,
            angle,
            spread: 0.5,
          });
        break;
      case 'doorOpen':
        sfx.play('win');
        this.engine.shake(260, 2);
        break;
      case 'enter':
        sfx.play('powerup');
        break;
      case 'entered':
        if (this.left) break;
        this.left = true;
        this.options.onEnter();
        break;
    }
  }

  private throwScraps(x: number, y: number): void {
    const pieces: [RoomProp, number][] = [
      ['scrapHead', 9],
      ['scrapChest', 9],
      ['scrapArm', 11],
      ['scrapThigh', 11],
      ['scrapBoot', 6.5],
      ['scrapShoulder', 6],
      ['scrapMiddle', 6.5],
      ['scrapCog', 5],
      ['scrapBoot', 6.5],
      ['scrapArm', 11],
    ];
    this.scraps = pieces.map(([prop, h], index) => {
      const side = index % 2 ? 1 : -1;
      return {
        x,
        y: y + (index - 5) * 2,
        vx: side * (36 + index * 11),
        vy: -150 - ((index * 37) % 80),
        turn: 0,
        spin: side * (3 + (index % 5)),
        prop,
        h,
        t: 0,
      };
    });
  }

  // ----------------------------------------------------------------- drawing

  private drawPlayer(
    ctx: CanvasRenderingContext2D,
    player: PlatformerHeroState,
    camX: number,
    camY: number,
  ): void {
    const { hero, heroT, door, doorT } = this.state;
    let rise = 0;
    let shake = 0;
    if (hero === 'changing') {
      // Lifted into the light, then dropped as someone else.
      rise = heroT < SWAP.burst ? ease(heroT / 0.7) * 16 : 16;
      if (heroT >= SWAP.burst)
        rise *= 1 - Math.min(1, (heroT - SWAP.burst) / (SWAP.land - SWAP.burst)) ** 2;
      if (heroT < SWAP.burst) shake = Math.sin(heroT * 70) * ease((heroT - 0.3) / 0.8) * 1.6;
    }
    const pose =
      rise > 0.5
        ? {
            ...player,
            feetX: player.feetX + shake,
            feetY: player.feetY - rise,
            onGround: false,
            vy: 20,
          }
        : player;
    if (door === 'entering' || door === 'entered') {
      ctx.save();
      ctx.globalAlpha *= 1 - ease(doorT / (ENTER_S * 0.6));
      this.shown().draw(ctx, pose, camX, camY);
      ctx.restore();
      if (door === 'entered') return;
    } else this.shown().draw(ctx, pose, camX, camY);
  }

  private text(
    text: string,
    x: number,
    y: number,
    color: string,
    align: 'left' | 'center' = 'center',
  ): void {
    this.engine.renderer.text(text, x, y, color, { align, scale: 0.5 });
  }

  /** A prop, smoothed: it is painted finer than it is shown. */
  private drawProp(
    ctx: CanvasRenderingContext2D,
    prop: RoomProp,
    x: number,
    y: number,
    w: number,
    h: number,
  ): void {
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(this.art.props[prop].image, x, y, w, h);
    ctx.imageSmoothingEnabled = false;
  }

  private glow(
    ctx: CanvasRenderingContext2D,
    color: string,
    x: number,
    y: number,
    size: number,
    alpha: number,
  ): void {
    ctx.save();
    ctx.globalAlpha *= alpha;
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(softGlow(color), x - size / 2, y - size / 2, size, size);
    ctx.restore();
  }

  /** The part of a plate the view shows, one picture pixel to a screen one. */
  private drawPlate(
    ctx: CanvasRenderingContext2D,
    plate: RoomPlate,
    fromX: number,
    fromY: number,
  ): void {
    const w = VIEW_W * ROOM_ART_SCALE;
    const h = VIEW_H * ROOM_ART_SCALE;
    const x = Math.max(0, Math.min(plate.width - w, Math.round(fromX * ROOM_ART_SCALE)));
    const y = Math.max(0, Math.min(plate.height - h, Math.round(fromY * ROOM_ART_SCALE)));
    this.drawPlatePart(ctx, plate, x, y, w, h, 0, 0);
  }

  /** A box of a plate (its own pixels) with its corner at (toX, toY). */
  private drawPlatePart(
    ctx: CanvasRenderingContext2D,
    plate: RoomPlate,
    x: number,
    y: number,
    w: number,
    h: number,
    toX: number,
    toY: number,
  ): void {
    const k = ROOM_ART_SCALE;
    for (const strip of plate.strips) {
      const from = Math.max(x, strip.x);
      const shown = Math.min(x + w, strip.x + strip.w) - from;
      if (shown <= 0) continue;
      const at = toX + (from - x) / k;
      ctx.drawImage(strip.image, from - strip.x, y, shown, h, at, toY, shown / k, h / k);
    }
  }

  private drawBehind(ctx: CanvasRenderingContext2D, camX: number, camY: number): void {
    const { hall, room, glass } = this.art;
    const snap = (value: number) => Math.round(value * ROOM_ART_SCALE) / ROOM_ART_SCALE;
    const cx = snap(camX);
    const cy = snap(camY);
    // The far wall crosses its own width while the view crosses the room's.
    const spare = (size: number, view: number) => size / ROOM_ART_SCALE - view;
    this.drawPlate(
      ctx,
      hall,
      (cx * spare(hall.width, VIEW_W)) / (ROOM_W - VIEW_W),
      (cy * spare(hall.height, VIEW_H)) / (ROOM_H - VIEW_H),
    );
    this.drawPlate(ctx, room, cx, cy);
    ctx.save();
    ctx.translate(-cx, -cy);
    const sees = (x: number, w: number) => x + w > cx && x < cx + VIEW_W;
    if (sees(MACHINE.x, MACHINE.w + 30)) this.drawMachine(ctx);
    if (sees(BUTTON.x - 10, 20)) this.drawButton(ctx);
    this.drawBelt(ctx, cx);
    const tank = sees(TANK.x - 6, TANK.w + 12);
    if (tank) this.drawTank(ctx);
    if (tank) {
      // What floats behind the pipe, the pipe's end, then what is inside it.
      this.drawStored(ctx, false);
      this.drawProp(ctx, 'nozzle', NOZZLE.x, NOZZLE.y, NOZZLE.w, NOZZLE.h);
    }
    for (const piece of this.state.moving) if (sees(piece.x - 40, 200)) this.drawMoving(ctx, piece);
    const w = glass.width / ROOM_ART_SCALE;
    if (sees(glass.x, w))
      ctx.drawImage(glass.image, glass.x, glass.y, w, glass.height / ROOM_ART_SCALE);
    if (tank) {
      this.drawStored(ctx, true);
      this.drawDoor(ctx);
    }
    ctx.restore();

    // The room goes dark around the change.
    const { hero, heroT } = this.state;
    if (hero === 'changing') {
      const dark = heroT < SWAP.land ? ease(heroT / 0.45) : 1 - ease((heroT - SWAP.land) / 0.25);
      ctx.fillStyle = `rgba(4, 7, 16, ${0.72 * dark})`;
      ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    }
  }

  private drawMachine(ctx: CanvasRenderingContext2D): void {
    const { t, status, lastLabel, sinceSpit, door } = this.state;
    const busy = sinceSpit < 0.5;
    const { image, width, height } = this.art.props.cog;
    this.cog ??= makeGear(image, { x: 0, y: 0, w: width, h: height }, COG_TEETH, width);
    for (const { x, y, size, speed } of COGS) drawGear(ctx, this.cog, x, y, size, t * speed);
    // The crates stand in front of the last cog.
    const { x, y, w, h } = CRATES;
    const k = ROOM_ART_SCALE;
    this.drawPlatePart(ctx, this.art.room, x * k, y * k, w * k, h * k, x, y);
    // The lamps are painted lit: the others are dimmed as the light runs on.
    for (let lamp = 0; lamp < LAMPS.count; lamp++) {
      const x = LAMPS.x + lamp * LAMPS.gap;
      const lit = busy || Math.floor(t * 5) % LAMPS.count === lamp;
      if (lit) this.glow(ctx, '#ffb648', x, LAMPS.y, 22, busy ? 0.75 : 0.55);
      else {
        ctx.fillStyle = 'rgba(16, 12, 20, 0.62)';
        ctx.beginPath();
        ctx.arc(x, LAMPS.y, 2.9, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    // Light in the chute as a piece leaves.
    if (busy) this.glow(ctx, '#ffb648', 190, 82, 46, (1 - sinceSpit / 0.5) * 0.9);

    this.glow(ctx, ACCENT, SCREEN.x + SCREEN.w / 2, SCREEN.y + SCREEN.h / 2, 110, 0.1);
    // With the door open the banner over this screen has the news.
    const words = door === 'shut' ? status : '';
    const lines = this.engine.renderer.wrapText(words, SCREEN.w - 8, 0.5).slice(0, 3);
    lines.forEach((line, index) =>
      this.text(line, SCREEN.x + 4, SCREEN.y + 5 + index * 7, '#6ff3ea', 'left'),
    );
    if (lastLabel)
      this.text(`> ${lastLabel}`, SCREEN.x + 4, SCREEN.y + SCREEN.h - 9, '#ffcf3e', 'left');
  }

  private drawButton(ctx: CanvasRenderingContext2D): void {
    const prop = this.state.buttonDown ? 'buttonDown' : 'button';
    const { width, height } = this.art.props[prop];
    const h = (BUTTON.w * height) / width;
    this.drawProp(ctx, prop, BUTTON.x - BUTTON.w / 2, FLOOR_Y + 1 - h, BUTTON.w, h);
  }

  /** Ribs on the painted belt, moving with what it carries. */
  private drawBelt(ctx: CanvasRenderingContext2D, camX: number): void {
    const phase = beltPhase(this.state.t);
    const from = Math.max(BELT_LEFT, Math.floor((camX - BELT_LEFT) / 16) * 16 + BELT_LEFT);
    const to = Math.min(BELT_RIGHT - 8, camX + VIEW_W + 16);
    ctx.fillStyle = '#7f9ccb';
    for (let x = from + phase; x < to; x += 16)
      if (x > BELT_LEFT + 6) ctx.fillRect(x, BELT_Y, 5, 0.5);
    ctx.fillStyle = '#0a1020';
    for (let x = from + phase; x < to; x += 16)
      if (x > BELT_LEFT + 6) ctx.fillRect(x, BELT_Y + 0.5, 5, 1.5);
  }

  private drawMoving(ctx: CanvasRenderingContext2D, piece: MovingPiece): void {
    if (piece.phase === 'pipe') {
      const distance = this.state.pipeDistance(piece);
      const at = pipePoint(distance);
      this.drawPiece(ctx, piece, at.x, at.y, pipeScale(piece, distance), pipeTurn(distance));
      return;
    }
    const y = BELT_Y - piece.lift - piece.h / 2;
    if (piece.phase === 'suck') {
      const k = this.state.suckProgress(piece);
      const scale = 1 - (1 - pipeScale(piece)) * k;
      this.drawPiece(ctx, piece, piece.x, y + (PIPE_MOUTH.y - y) * k * k, scale, k * SUCK_TURN);
      return;
    }
    // Out of the chute it is as small as the opening, then its own size.
    const born = piece.phase === 'belt' ? 0.35 + 0.65 * ease(piece.t / 0.35) : 1;
    this.drawPiece(ctx, piece, piece.x, y, born, piece.phase === 'fall' ? piece.t * 5 : 0);
    if (piece.labelT > 0) this.text(piece.label, piece.x, y - piece.h / 2 - 8, '#f1f5fb');
  }

  /** One piece, centred on (x, y). */
  private drawPiece(
    ctx: CanvasRenderingContext2D,
    piece: RoomPiece & { w: number; h: number },
    x: number,
    y: number,
    scale: number,
    turn = 0,
  ): void {
    const { w, h } = piece;
    ctx.save();
    ctx.translate(x, y);
    if (turn) ctx.rotate(turn);
    if (scale !== 1) ctx.scale(scale, scale);
    if (piece.picture) {
      if (piece.look === 'picture') {
        ctx.fillStyle = '#1a1420';
        ctx.fillRect(-w / 2 - 1.75, -h / 2 - 1.75, w + 3.5, h + 3.5);
        ctx.fillStyle = '#e9b65c';
        ctx.fillRect(-w / 2 - 1.25, -h / 2 - 1.25, w + 2.5, h + 2.5);
      }
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(piece.picture, -w / 2, -h / 2, w, h);
      ctx.imageSmoothingEnabled = false;
    } else {
      // A test part, a record, or a plan (also for a picture that could not
      // be loaded), at its own shape inside the piece's box.
      const prop: RoomProp =
        piece.look === 'part' ? (piece.part ?? 'cog') : piece.look === 'record' ? 'record' : 'plan';
      const { width, height } = this.art.props[prop];
      const fit = Math.min(w / width, h / height);
      this.drawProp(ctx, prop, (-width * fit) / 2, h / 2 - height * fit, width * fit, height * fit);
    }
    ctx.restore();
  }

  private drawTank(ctx: CanvasRenderingContext2D): void {
    const { t, level: fill, ready } = this.state;
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(TANK.x, TANK.y, TANK.w, TANK.h, TANK.r);
    ctx.clip();
    const level = TANK.y + TANK.h - (TANK.h - 8) * fill;
    const surface = level + Math.sin(t * 1.7) * 1.2;
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(risingLight(this.accent), TANK.x, surface, TANK.w, TANK.y + TANK.h - surface);
    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = this.accent;
    ctx.globalAlpha = 0.7;
    ctx.fillRect(TANK.x, surface - 0.4, TANK.w, 0.8);
    ctx.globalAlpha = 0.35 + 0.15 * Math.sin(t * 2.2) + (ready ? 0.3 : 0);
    const glow = softGlow(this.accent);
    const size = 90 + 70 * fill;
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(glow, TANK.x + TANK.w / 2 - size / 2, TANK.y + TANK.h / 2 - size / 2, size, size);
    ctx.imageSmoothingEnabled = false;
    ctx.globalAlpha = 1;
    ctx.restore();
  }

  /** The pieces in the tank that are in front of the pipe, or those behind. */
  private drawStored(ctx: CanvasRenderingContext2D, inFront: boolean): void {
    const { t, stored } = this.state;
    if (!stored.some((piece) => piece.inFront === inFront)) return;
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(TANK.x, TANK.y, TANK.w, TANK.h, TANK.r);
    ctx.clip();
    for (const piece of stored) {
      if (piece.inFront !== inFront) continue;
      const { x, y, scale, turn } = storedPose(piece, t);
      ctx.globalAlpha = storedFade(piece, t);
      this.drawPiece(ctx, piece, x, y, scale, turn);
    }
    ctx.restore();
  }

  private drawDoor(ctx: CanvasRenderingContext2D): void {
    const { door, doorT, title, t } = this.state;
    const open = door === 'shut' ? 0 : door === 'opening' ? ease(doorT / DOOR_OPENING_S) : 1;
    const { y, w, h } = DOOR;
    const x = DOOR.x - w / 2;
    // All of it stays inside the painted doorway.
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, DOOR.r);
    ctx.clip();
    if (open > 0) {
      ctx.fillStyle = this.accent;
      ctx.fillRect(x, y, w, h);
      this.glow(ctx, '#ffffff', DOOR.x, y + h * 0.55, 74 + 5 * Math.sin(t * 4), 1);
      // Bright motes drifting out of the game.
      ctx.fillStyle = '#ffffff';
      for (let mote = 0; mote < 5; mote++) {
        const life = (t * 0.5 + mote * 0.37) % 1;
        ctx.globalAlpha = Math.sin(life * Math.PI) * 0.9;
        ctx.fillRect(x + 4 + ((mote * 11) % (w - 8)), y + h * (1 - life), 1, 1);
      }
      ctx.globalAlpha = 1;
    }
    // Its two leaves slide apart into the wall.
    const half = (w / 2) * (1 - open);
    if (half > 0.2) {
      const { image, width, height } = this.art.props.door;
      const shown = (width / 2) * (1 - open);
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(image, width / 2 - shown, 0, shown, height, x, y, half, h);
      ctx.drawImage(image, width / 2, 0, shown, height, x + w - half, y, half, h);
    }
    ctx.restore();
    if (open > 0)
      this.glow(ctx, this.accent, DOOR.x, y + h / 2, 130, open * (0.5 + 0.1 * Math.sin(t * 4)));
    // The lamps beside it are painted red and lit.
    for (const lamp of DOOR.lamps) {
      if (open >= 1) {
        this.drawProp(ctx, 'lampGreen', lamp - 5.6, DOOR.lampY - 5.6, 11.2, 11.2);
        this.glow(ctx, '#5fe08a', lamp, DOOR.lampY, 26, 0.5);
      } else if (Math.floor(t * 2) % 2) this.glow(ctx, '#ff5a3a', lamp, DOOR.lampY, 24, 0.55);
      else {
        ctx.fillStyle = 'rgba(16, 12, 20, 0.6)';
        ctx.beginPath();
        ctx.arc(lamp, DOOR.lampY, 3.2, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    // A dark brass-edged nameplate, over the beam's rivets.
    const name = title ?? 'NOT READY YET';
    const plate = Math.min(TANK.w, this.engine.renderer.textWidth(name, 0.5) + 10);
    ctx.fillStyle = '#c08a3c';
    ctx.fillRect(DOOR.x - plate / 2 - 0.5, TANK.beam - 2.5, plate + 1, 8.5);
    ctx.fillStyle = '#0d1626';
    ctx.fillRect(DOOR.x - plate / 2, TANK.beam - 2, plate, 7.5);
    this.text(name, DOOR.x, TANK.beam, title ? '#f1f5fb' : '#b9c6d8');
  }

  private drawFront(ctx: CanvasRenderingContext2D, camX: number, camY: number): void {
    const { hero, heroT, door, doorT } = this.state;
    for (const scrap of this.scraps) {
      ctx.save();
      ctx.globalAlpha = Math.min(1, (2.6 - scrap.t) * 2);
      ctx.translate(scrap.x - camX, scrap.y - camY);
      ctx.rotate(scrap.turn);
      const { width, height } = this.art.props[scrap.prop];
      const w = (scrap.h * width) / height;
      this.drawProp(ctx, scrap.prop, -w / 2, -scrap.h / 2, w, scrap.h);
      ctx.restore();
    }
    if (hero === 'changing' && this.player) {
      const x = this.player.feetX - camX;
      const y = this.player.feetY - camY;
      const beam = ease(heroT / 0.4) * (1 - ease((heroT - SWAP.land) / 0.25));
      const width = 13 + Math.sin(heroT * 22) * 1.2 + ease((heroT - 0.6) / 0.5) * 8;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (const [spread, alpha] of [
        [1, 0.16],
        [0.6, 0.18],
      ] as const) {
        ctx.globalAlpha = alpha * beam;
        ctx.fillStyle = this.accent;
        ctx.beginPath();
        ctx.moveTo(x - width * spread * 0.6, 0);
        ctx.lineTo(x + width * spread * 0.6, 0);
        ctx.lineTo(x + width * spread * 1.4, y);
        ctx.lineTo(x - width * spread * 1.4, y);
        ctx.fill();
      }
      ctx.restore();
      // White at the burst, and a ring running out from the landing.
      const flash = Math.max(
        0,
        1 - Math.abs(heroT - SWAP.burst) / (heroT < SWAP.burst ? 0.12 : 0.4),
      );
      if (flash > 0) {
        ctx.fillStyle = `rgba(255, 255, 255, ${flash})`;
        ctx.fillRect(0, 0, VIEW_W, VIEW_H);
      }
      const ring = (heroT - SWAP.burst) / 0.5;
      if (ring > 0 && ring < 1) {
        ctx.save();
        ctx.globalAlpha = 1 - ring;
        ctx.strokeStyle = this.accent;
        ctx.lineWidth = 5 * (1 - ring) + 0.5;
        ctx.beginPath();
        ctx.arc(x, y - 18, 12 + ring * 80, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
    }
    if (door === 'entering' || door === 'entered') {
      // The room closes to a circle on the door.
      const k = door === 'entered' ? 1 : ease(doorT / ENTER_S);
      this.drawCircleView(ctx, DOOR.x - camX, FLOOR_Y - DOOR.h / 2 - camY, 1 - k);
    } else if (this.openT < OPEN_S) {
      const { feetX, feetY } = this.player ?? { feetX: camX, feetY: camY };
      this.drawCircleView(ctx, feetX - camX, feetY - 14 - camY, ease(this.openT / OPEN_S));
    }
  }

  /** Black but for a circle: `open` 0 is all black, 1 shows the whole view. */
  private drawCircleView(ctx: CanvasRenderingContext2D, x: number, y: number, open: number): void {
    ctx.fillStyle = '#000000';
    ctx.beginPath();
    ctx.rect(0, 0, VIEW_W, VIEW_H);
    if (open > 0) ctx.arc(x, y, open * ROOM_W * 0.3, 0, Math.PI * 2, true);
    ctx.fill();
  }

  /** The strip along the top, and the big news when there is some. */
  renderHud(): void {
    const r = this.engine.renderer;
    const { t, status, storedCount, ready, title, hero, heroT, heroName, door } = this.state;
    if (door === 'entering' || door === 'entered' || this.openT < OPEN_S) return;
    r.rect(0, 0, INTERNAL_WIDTH, 17, 'rgba(8, 12, 24, 0.92)');
    const clock = `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
    const right = `BOLTS ${this.hud.collectibles ?? 0}/${ROOM_BOLTS}   PIECES ${storedCount}   ${clock}`;
    r.text(right, INTERNAL_WIDTH - 8, 5, '#b9c6d8', { align: 'right' });
    const room = Math.floor((INTERNAL_WIDTH - 24 - r.textWidth(right)) / 8);
    const line = ready ? 'READY TO PLAY' : status;
    const [fits = ''] = r.wrapText(line, room * 8);
    r.text(fits.replace(/[,;:]$/, ''), 8, 5, ready ? '#5fe08a' : '#6ff3ea');

    const { select } = this.options;
    if (select) {
      const hint = `(SELECT) ${select.label.toUpperCase()}`;
      const w = r.textWidth(hint) + 12;
      r.rect(0, INTERNAL_HEIGHT - 14, w, 14, 'rgba(8, 12, 24, 0.8)');
      r.text(hint, 6, INTERNAL_HEIGHT - 11, '#b9c6d8');
    }

    const revealing =
      (hero === 'changing' && heroT > SWAP.burst + 0.25) || (hero === 'hero' && heroT < 2.6);
    if (revealing && !(ready && door !== 'shut')) {
      this.banner(heroName ? `${heroName} IS HERE` : 'YOUR HERO IS HERE', null);
    } else if (ready && door !== 'shut') {
      const away = DOOR.x - (this.player?.feetX ?? 0);
      const arrow = Math.floor(t * 3) % 2 ? '>' : ' ';
      const way =
        Math.abs(away) < 90
          ? 'WALK THROUGH THE DOOR'
          : away > 0
            ? `THE DOOR IS OPEN ${arrow}${arrow}`
            : `${arrow}${arrow} THE DOOR IS OPEN`;
      this.banner(title ? `${title} IS READY` : 'YOUR GAME IS READY', way);
    }
  }

  private banner(headline: string, line: string | null): void {
    const r = this.engine.renderer;
    const w = Math.min(
      INTERNAL_WIDTH - 24,
      Math.max(r.textWidth(headline), line ? r.textWidth(line) : 0) + 28,
    );
    const x = (INTERNAL_WIDTH - w) / 2;
    // Solid: it lies over the machine's own screen, whose words must not show through.
    r.rect(x, 26, w, line ? 34 : 20, 'rgb(8, 12, 24)');
    r.rect(x, 26, w, 2, this.accent);
    r.text(headline, INTERNAL_WIDTH / 2, 33, '#ffffff', { align: 'center' });
    if (line) r.text(line, INTERNAL_WIDTH / 2, 47, '#ffcf3e', { align: 'center' });
  }
}

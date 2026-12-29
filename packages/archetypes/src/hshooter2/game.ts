// V2 horizontal shooter: the first one's flight, weapons and boss
// (../hshooter/game.ts), in painted caves. The cave's paint is its rock
// (./cave.ts): the ship slides along it, shots stop at it, guns stand on it and
// hang from it, and what flies finds its way through it. Enemies, shots, blasts
// and the boss that breaks up are the V2 vertical shooter's cast
// (../shooter/cast.ts), painted from the side.
//
// Everything lives in world units with the cave's start at x = 0; the screen's
// left edge is at `scrollX`, which only ever moves on.
import type {
  EngineContext,
  GameInstance,
  GameResult,
  HeldButtons,
  HudState,
  InputSnapshot,
} from '@sparkade/engine';
import {
  DISPLAY_SCALE,
  FEEL,
  INTERNAL_HEIGHT,
  INTERNAL_WIDTH,
  difficultyScale,
  type CaveRock,
  type CraftSizes,
  type DifficultyScale,
  type HShooter2Spec,
  type HShooterStage,
  type ShooterBossPattern,
  type ShooterPath,
  type ShooterPickupType,
  type StageFoe,
  type StageWave,
  type WeatherKind,
} from '@sparkade/shared';
import { hshooterFormationOffsets } from '../hshooter/encounters';
import {
  hshooterBossAttackCadenceS,
  hshooterBossTelegraphDurationS,
  hshooterBossTelegraphProgress,
  hshooterEnemyTravelRotation,
} from '../hshooter/game';
import {
  HSHOOTER_PLAYER_SPEED_HIGH as SPEED_HIGH,
  HSHOOTER_PLAYER_SPEED_LOW as SPEED_LOW,
} from '../hshooter/traversal';
import { BonusWaves } from '../shooter/bonus';
import { FlierPilot, type FlierThing } from '../shooter/pilot';
import { ShooterCast, bossFace, bossStage, resizeCast, type ShooterCastArt } from '../shooter/cast';
import {
  LANCE,
  MINE_BLAST,
  MINE_FUSE_S,
  MINE_RING,
  MineField,
  STRIKE_HALF,
  STRIKE_S,
  STRIKE_WARN_S,
  StrikeField,
  craftSizes,
  lanceStep,
  type Mine,
} from '../shooter/stages';
import { CaveWalls, type CaveGap, type CaveSide } from './cave';
import { PlayerShip, type SideShip } from './ship';
import { STRIP_BLEED, STRIP_SCALE, bareBands, drawStrip, type SideStrip } from './strip';

const W = INTERNAL_WIDTH;
const H = INTERNAL_HEIGHT;
const LEVELS = ['level1', 'level2', 'level3'] as const;
type Place = (typeof LEVELS)[number] | 'boss';

type Cave = SideStrip & { rock: CaveRock };

/** The painted half of the game. How it plays is in its spec. A game that is
 * played while the rest of it is painted (`hshooter2.openEarly`) shares these
 * records with whoever loads it: a boss that changed is fought from the start of
 * its fight on, the cave of a level is flown through as soon as it can be. */
export interface HShooter2Art {
  ship: SideShip;
  cast: ShooterCastArt;
  /** The caves flown through; the boss's comes round again. */
  caves: Readonly<Record<Place, Cave>>;
  /** What lies far behind them; a place with none is dark there. */
  backdrops: Readonly<Partial<Record<Place, SideStrip>>>;
  /** Trials: the level to begin at, 0 the first, the number of levels the boss. */
  startAt?: number;
}

/** A story card draws its portrait in this many screen pixels. */
const CARD_PORTRAIT = 64 * DISPLAY_SCALE;
/** How far across its portrait a boss's core is: its head, before it, shows too. */
const BOSS_FACE = 0.8;

// The first game's numbers.
const FIRE_RATE = 8;
const RAPID_RATE = 12;
const PLAYER_SHOT_SPEED = 340;
const MAX_NORMAL_SHOTS = 6;
const CHARGE_TIME = 0.8;
const CHARGE_SHOT_SPEED = 320;
const CHARGE_DMG = 4;
const ENEMY_SHOT_SPEED = 110;
const BOSS_SHOT_SPEED = 90;
const START_BOMBS = 2;
const MAX_BOMBS = 4;
const BOMB_DMG = 3;
const POD_FIRE_INTERVAL = 1.6;
const BOSS_ENTRANCE_S = 2;
const KAMIKAZE_TRIGGER_SX = W - 150;

// The V2 vertical shooter's.
const BOSS_HP = 2.2;
const BOSS_ARMOUR = 1 / 3;
const BOSS_DEFEAT_S = 3.4;
const BOSS_BURST_S = 0.16;
const BOSS_FINALE_S = 1.1;
const MINE_DMG = 6;
const STRIKE_DMG = 8;
const LAYER_DROP_S = 0.95;
const LAYER_SPEED = 78;
const MINE_SHOT_SPEED = 78;
const LANCER_SPEED = 95;
const LANCER_NEAR = 58;
const LANCER_TURN_S = 1.3;

/** Half the height of the boss's front, around its core, where a shot does its
 * full damage: the rest of it is armour. */
const BOSS_HEART = 26;
const BOSS_SWAY = 40;
/** How fast the chamber goes by during the fight. */
const BOSS_SCROLL = 38;
/** How fast mines sink in a cave. */
const MINE_SINK = 7;
/** Seconds after its last wave's time that a level ends whatever is left. */
const LEVEL_WAITS_S = 12;
const LEAVE_S = 1.15;
/** How far past the screen's right edge the cave must stay as it is: craft come
 * in from there, by the rock there is. */
const SEES_AHEAD = 160;
/** The least of a cave's height a gun leaves free beside it. */
const GUN_ROOM = 96;

const APPROACH = 0;
const HOLD = 1;
const LEAVE = 2;
const HOMING = 3;
/** A lancer in its place, following or firing. */
const LANCING = 4;

interface Foe {
  active: boolean;
  id: number;
  type: StageFoe;
  path: ShooterPath;
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** Where in the way through it flies, 0 at the roof and 1 at the floor. */
  lane: number;
  t: number;
  hp: number;
  fireRate: number;
  fireT: number;
  state: number;
  holdAt: number;
  holdT: number;
  phase: number;
  mul: number;
  flashT: number;
  chargeSeq: number;
  tilt: number;
  workT: number;
  /** A gun's: what it is fixed to, and how the rock slopes there. */
  side: CaveSide;
  slope: number;
}
interface Shot {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  dmg: number;
  pierce: boolean;
  seq: number;
  t: number;
}
interface Pick {
  active: boolean;
  type: ShooterPickupType;
  x: number;
  y: number;
  t: number;
}
interface Pod {
  alive: boolean;
  hp: number;
  ox: number;
  oy: number;
  fireT: number;
  flashT: number;
  chargeSeq: number;
}
interface Boss {
  active: boolean;
  x: number;
  y: number;
  t: number;
  hp: number;
  maxHp: number;
  phaseIx: number;
  entranceT: number;
  fireT: number;
  burstLeft: number;
  burstT: number;
  spiral: number;
  flashT: number;
  chargeSeq: number;
  warned: boolean;
  aim: number;
  targetX: number;
  targetY: number;
  gapY: number;
}

const clamp = (v: number, low: number, high: number) => (v < low ? low : v > high ? high : v);
const overlap = (
  ax: number,
  ay: number,
  aw: number,
  ah: number,
  bx: number,
  by: number,
  bw: number,
  bh: number,
) => Math.abs(ax - bx) * 2 < aw + bw && Math.abs(ay - by) * 2 < ah + bh;
/** How white a painted thing is `left` seconds before its hit flash ends. */
const hitWhite = (left: number) => clamp(left / 0.1, 0, 1) * 0.7;
/** Marks for the way through a row of shots, white on black to be seen before
 * any scenery. Drawn once: a Pi's graphics chip is slow at many short lines. */
function wayMarks(): { edge: HTMLCanvasElement; arrow: HTMLCanvasElement } {
  const mark = (w: number, h: number, trace: (ctx: CanvasRenderingContext2D) => void) => {
    const canvas = document.createElement('canvas');
    canvas.width = w * DISPLAY_SCALE;
    canvas.height = h * DISPLAY_SCALE;
    const ctx = canvas.getContext('2d')!;
    ctx.scale(DISPLAY_SCALE, DISPLAY_SCALE);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const [colour, width] of [
      ['rgba(10, 16, 32, 0.45)', 4],
      ['#ffffff', 1.5],
    ] as const) {
      ctx.strokeStyle = colour;
      ctx.lineWidth = width;
      ctx.beginPath();
      trace(ctx);
      ctx.stroke();
    }
    return canvas;
  };
  return {
    edge: mark(W, 6, (ctx) => {
      for (let x = 6; x < W - 8; x += 14) {
        ctx.moveTo(x, 3);
        ctx.lineTo(x + 6, 3);
      }
    }),
    arrow: mark(18, 18, (ctx) => {
      ctx.moveTo(6, 3);
      ctx.lineTo(12, 9);
      ctx.lineTo(6, 15);
    }),
  };
}
/** What a level's story card says. Writers often start it with the level's
 * name, which already stands above it. */
function levelIntro(spec: HShooter2Spec, ix: number): string {
  const said = spec.story.levelIntros[ix] ?? '...';
  const { name } = spec.levels[ix]!;
  if (!said.toLowerCase().startsWith(`${name.toLowerCase()}:`)) return said;
  return said.slice(name.length + 1).trim() || said;
}
const pool = <T>(size: number, make: () => T): T[] => Array.from({ length: size }, make);
const shot = (): Shot => ({
  active: false,
  x: 0,
  y: 0,
  vx: 0,
  vy: 0,
  dmg: 1,
  pierce: false,
  seq: 0,
  t: 0,
});
/** The cast's shots are painted pointing up. */
const ALONG = Math.PI / 2;

export function createHShooter2Game(
  engine: EngineContext,
  spec: HShooter2Spec,
  art: HShooter2Art,
  estimateS: number,
): GameInstance {
  return new HShooter2Game(engine, spec, art, estimateS);
}

class HShooter2Game implements GameInstance {
  hud: HudState = { score: 0, lives: 3, health: 3, maxHealth: 3, keys: 0, bombs: START_BOMBS };
  result: GameResult | null = null;
  weather: WeatherKind | undefined;

  private phase: 'cards' | 'play' | 'leaving' = 'cards';
  private levelIndex = 0;
  private stage: HShooterStage | null = null;
  private place: Place = 'level1';
  private cave!: Cave;
  private walls!: CaveWalls;
  private bare!: (x: number, w: number) => CaveGap | null;
  /** Each cave's walls, for as long as the cave itself is there: one that was
   * painted further since goes, pictures and all. */
  private caves = new WeakMap<Cave, CaveWalls>();
  private scrollX = STRIP_BLEED;
  private clock = 0;
  private lastWaveT = 0;
  private waveFired: boolean[] = [];
  private pickupFired: boolean[] = [];
  private leaveT = 0;
  /** Flown until the next level is there. */
  private bonus: BonusWaves | null = null;

  private foes: Foe[] = pool(24, () => ({
    active: false,
    id: 0,
    type: 'popcorn' as StageFoe,
    path: 'dive' as ShooterPath,
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    lane: 0.5,
    t: 0,
    hp: 1,
    fireRate: 0,
    fireT: 0,
    state: APPROACH,
    holdAt: 0,
    holdT: 0,
    phase: 0,
    mul: 1,
    flashT: 0,
    chargeSeq: 0,
    tilt: 0,
    workT: 0,
    side: 'floor' as CaveSide,
    slope: 0,
  }));
  private pshots = pool(8, shot);
  private eshots = pool(48, shot);
  private picks: Pick[] = pool(8, () => ({
    active: false,
    type: 'spread' as ShooterPickupType,
    x: 0,
    y: 0,
    t: 0,
  }));
  private mines = new MineField(MINE_SINK);
  private strikes: StrikeField | null = null;
  private serial = 0;

  // The player, by its middle, in world units.
  private px = 60;
  private py = H / 2;
  private vx = 0;
  private vy = 0;
  private tilt = 0;
  private fast = false;
  private fireCd = 0;
  private chargeT = 0;
  private chargeReady = false;
  private chargeSeq = 0;
  private invulnT = 0;
  private hitT = 0;
  private spread = false;
  private rapid = false;
  private shieldUp = false;
  private trailT = 0;
  private scrapeT = 0;

  private boss: Boss | null = null;
  private pods: Pod[] = [];
  private defeatT = 0;
  private burstT = 0;
  private bursts = 0;
  private finale = false;

  private animT = 0;
  private playT = 0;
  private bombFlashT = 0;
  private litT = 0;
  private quakeT = 0;
  private quakeS = 1;
  private quakeSize = 0;

  private wayMarks = wayMarks();
  private ship: PlayerShip;
  private cast: ShooterCast;
  /** The boss `cast` was made with. */
  private bossFrom: ShooterCastArt['boss'];
  private sizes: CraftSizes;
  private diff: DifficultyScale;

  constructor(
    private engine: EngineContext,
    private spec: HShooter2Spec,
    private art: HShooter2Art,
    private estimateS: number,
  ) {
    this.diff = difficultyScale(spec.difficulty);
    this.sizes = craftSizes(spec.flight.sizes);
    this.ship = new PlayerShip(art.ship, this.sizes.ship, art.cast.glow.player);
    this.bossFrom = art.cast.boss;
    this.cast = this.newestCast();
    engine.particles.soft = true;
    this.enterPlace('level1');
  }

  /** The cast with the boss as it is painted now. */
  private newestCast(): ShooterCast {
    const { cast } = this.art;
    this.bossFrom = cast.boss;
    return new ShooterCast(resizeCast({ ...cast }, this.sizes.enemies), DISPLAY_SCALE);
  }

  // ------------------------------------------------------------------- flow

  start(): void {
    this.engine.cards.show(
      this.spec.story.intro.map((line) => ({
        title: this.spec.meta.title,
        lines: [line],
        portrait: this.engine.portrait,
        artRole: 'intro' as const,
      })),
      () => this.enterLevel(this.art.startAt ?? 0),
    );
  }

  restart(): void {
    this.endBonus();
    if (this.isBoss()) this.enterBoss(false);
    else this.loadLevel(this.levelIndex);
    this.phase = 'play';
    this.hud.health = this.hud.maxHealth;
  }

  private bot: FlierPilot | null = null;
  private readonly inRock = (x: number, y: number): boolean => this.touches(x, y);

  /** Plays the game by itself (see `GameInstance.pilot`). */
  pilot(): HeldButtons {
    if (this.phase !== 'play') return {};
    this.bot ??= new FlierPilot();
    const threats: FlierThing[] = [];
    const targets: FlierThing[] = [];
    const right = this.scrollX + W;
    const drift = this.scroll();
    for (const s of this.eshots) {
      if (!s.active) continue;
      const reach = s.dmg > 1 ? 10 : 7;
      threats.push({ x: s.x, y: s.y, vx: s.vx, vy: s.vy, w: reach, h: reach });
    }
    for (const e of this.foes) {
      if (!e.active || e.x > right + 20) continue;
      const foe = { x: e.x, y: e.y, vx: e.vx, vy: e.vy, ...this.cast.hit(e.type) };
      threats.push(foe);
      if (e.x < right) targets.push(foe);
      if (e.type !== 'lancer' || e.state !== LANCING) continue;
      const { step, part } = lanceStep(e.workT);
      if (step !== 'warn' && step !== 'fire') continue;
      threats.push({
        x: e.x - W / 2,
        y: e.y,
        vx: drift,
        vy: 0,
        w: W,
        h: LANCE.half * 2,
        from: step === 'warn' ? (1 - part) * LANCE.warn : 0,
      });
    }
    for (const m of this.mines.mines) {
      if (!m.active || m.x > right) continue;
      const mine = { x: m.x, y: m.y, vx: 0, vy: 0, w: 26, h: 26 };
      threats.push(mine);
      targets.push(mine);
    }
    for (const s of this.strikes?.strikes ?? [])
      threats.push({
        x: s.x + this.scrollX,
        y: H / 2,
        vx: 0,
        vy: 0,
        w: STRIKE_HALF * 2,
        h: H,
        from: STRIKE_WARN_S - s.t,
        until: STRIKE_WARN_S - s.t + 0.1,
      });
    const b = this.boss;
    if (b?.active) {
      const boss = { x: b.x, y: b.y, vx: 0, vy: 0, w: 120, h: 90 };
      threats.push(boss);
      targets.push(boss);
    }
    return this.bot.think({
      fires: 'right',
      x: this.px,
      y: this.py,
      w: this.ship.hurt.w,
      h: this.ship.hurt.h,
      speed: this.fast ? SPEED_HIGH : SPEED_LOW,
      drift,
      bounds: {
        left: this.scrollX + this.ship.w / 2 + 6,
        top: 26 + this.ship.h / 2,
        right: this.scrollX + W * 0.6,
        bottom: H - 8 - this.ship.h / 2,
      },
      safe: this.bonus !== null || this.invulnT > 0,
      threats,
      targets,
      loot: this.picks
        .filter((p) => p.active && p.x < right)
        .map((p) => ({ x: p.x, y: p.y, vx: 0, vy: 0, w: 12, h: 12 })),
      rock: this.inRock,
      arm: 'both',
      fast: this.fast,
      bombs: this.hud.bombs,
      rolls: false,
    });
  }

  dispose(): void {
    this.engine.music.stopSong();
  }

  private isBoss(): boolean {
    return this.levelIndex >= LEVELS.length;
  }

  private enterPlace(place: Place): void {
    this.place = place;
    this.takeCave(this.art.caves[place]);
    this.cast.fleet = place === 'boss' ? '' : place;
  }

  private takeCave(cave: Cave): void {
    let walls = this.caves.get(cave);
    if (!walls) this.caves.set(cave, (walls = new CaveWalls(cave.rock, this.place === 'boss')));
    this.cave = cave;
    this.walls = walls;
    this.bare = bareBands(walls);
  }

  /** More of the level's cave was painted while it is flown through: it takes the
   * place of this one if the player has not come to where they differ. */
  private takeMore(): void {
    const { cave } = this;
    const next = this.art.caves[this.place];
    if (next === cave || !cave.painted || next.width !== cave.width) return;
    if ((this.scrollX + W + SEES_AHEAD) * STRIP_SCALE < cave.painted) this.takeCave(next);
  }

  private enterLevel(ix: number): void {
    this.levelIndex = ix;
    if (this.isBoss()) {
      this.enterBoss(true);
      return;
    }
    this.engine.music.playJingle('levelIntro');
    this.engine.cards.show(
      [
        {
          title: this.spec.levels[ix]!.name,
          lines: [levelIntro(this.spec, ix)],
          portrait: this.engine.portrait,
        },
      ],
      () => {
        this.loadLevel(ix);
        this.engine.music.playSong(this.spec.levels[ix]!.musicSong, LEVELS[ix]);
        this.phase = 'play';
      },
    );
  }

  private loadLevel(ix: number): void {
    const role = LEVELS[ix]!;
    const stage = this.spec.flight.stages[role];
    this.stage = stage;
    this.enterPlace(role);
    this.weather = stage.weather;
    this.strikes = stage.strikes
      ? new StrikeField(stage.strikes, stage.durationS, () => this.engine.rng.next())
      : null;
    this.clock = 0;
    this.lastWaveT = 0;
    this.scrollX = this.scrollAt(0);
    this.waveFired = stage.waves.map(() => false);
    this.pickupFired = stage.pickups.map(() => false);
    this.clearPools();
    this.boss = null;
    this.pods = [];
    this.hud.boss = undefined;
    this.spawnPlayer();
    this.engine.camera.snap(this.scrollX, 0);
  }

  /** Where the screen's left edge is, `clock` seconds into the level: a cave
   * stops when its end comes into view. */
  private scrollAt(clock: number): number {
    const last = this.walls.width - W - STRIP_BLEED;
    return Math.min(last, STRIP_BLEED + clock * (this.stage?.scroll ?? 0));
  }

  /** World units the screen moves a second now. */
  private scroll(): number {
    if (this.isBoss()) return BOSS_SCROLL;
    return this.scrollAt(this.clock + 0.05) > this.scrollX + 0.01 ? this.stage!.scroll : 0;
  }

  private enterBoss(withCard: boolean): void {
    this.levelIndex = LEVELS.length;
    const build = () => {
      this.buildBoss();
      this.engine.music.playSong('boss');
      this.phase = 'play';
    };
    if (!withCard) {
      build();
      return;
    }
    this.engine.cards.show(
      [
        {
          title: this.spec.boss.name,
          lines: [this.spec.story.bossIntro],
          // The boss speaks on its own card, so it is what is seen beside the words.
          portrait: bossFace(this.art.cast.boss, CARD_PORTRAIT, BOSS_FACE),
          artRole: 'boss',
        },
      ],
      build,
    );
  }

  private buildBoss(): void {
    this.stage = null;
    this.strikes = null;
    this.weather = this.spec.flight.bossWeather;
    if (this.art.cast.boss !== this.bossFrom) this.cast = this.newestCast();
    this.enterPlace('boss');
    this.scrollX = STRIP_BLEED;
    this.clearPools();
    this.spawnPlayer();
    const b = this.spec.boss;
    const hp = Math.round(b.hp * BOSS_HP);
    this.boss = {
      active: true,
      x: this.scrollX + W + this.cast.boss.w / 2 + 12,
      y: H / 2,
      t: 0,
      hp,
      maxHp: hp,
      phaseIx: 0,
      entranceT: 0,
      fireT: 0,
      burstLeft: 0,
      burstT: 0,
      spiral: 0,
      flashT: 0,
      chargeSeq: 0,
      warned: false,
      aim: Math.PI,
      targetX: this.px,
      targetY: this.py,
      gapY: H / 2 - 30,
    };
    this.defeatT = 0;
    this.pods = Array.from({ length: b.pods }, (_, n): Pod => {
      const side = n % 2 === 0 ? -1 : 1;
      const rank = Math.floor(n / 2);
      return {
        alive: true,
        hp: b.podHp,
        // Before its bow, above and below the core.
        ox: -this.cast.boss.w / 2 - 8 + rank * 24,
        oy: side * (this.cast.boss.h * 0.34 + rank * 26),
        fireT: n * 0.4,
        flashT: 0,
        chargeSeq: 0,
      };
    });
    this.hud.boss = { hp, maxHp: hp, name: b.name };
    this.engine.camera.snap(this.scrollX, 0);
  }

  private clearPools(): void {
    for (const list of [this.foes, this.pshots, this.eshots, this.picks])
      for (const one of list) one.active = false;
    this.mines.clear();
    this.strikes?.clear();
    this.litT = 0;
    this.cast.clearBlasts();
  }

  private spawnPlayer(): void {
    this.px = this.scrollX + 84;
    this.py = this.middleAt(this.px, H / 2);
    this.vx = 0;
    this.vy = 0;
    this.tilt = 0;
    this.fireCd = 0;
    this.chargeT = 0;
    this.chargeReady = false;
    this.invulnT = 0;
  }

  /** The middle of the open air at x, the stretch nearest to y. */
  private middleAt(x: number, y: number): number {
    const way = this.walls.wayAround(x, y, this.ship.w * 0.7, this.ship.w * 0.7);
    return way ? (way.top + way.bottom) / 2 : y;
  }

  private endLevel(): void {
    this.hud.score += this.spec.scoring.events.levelClear;
    this.engine.sfx.play('win');
    this.engine.music.stopSong();
    for (const s of this.eshots) s.active = false;
    this.phase = 'leaving';
    this.leaveT = 0;
  }

  /** The level is won: the ship flies on out of the picture by itself. */
  private updateLeaving(dt: number): void {
    this.leaveT += dt;
    const way = this.walls.wayAround(this.px + 30, this.py, 20, 70);
    if (way) this.py += clamp((way.top + way.bottom) / 2 - this.py, -120 * dt, 120 * dt);
    this.px += (this.scroll() + 60 + this.leaveT * 640) * dt;
    this.scrollX = Math.min(this.scrollX + this.scroll() * dt, this.scrollAt(Infinity));
    this.engine.camera.snap(this.scrollX, 0);
    this.trail(dt, true);
    if (this.leaveT < LEAVE_S) return;
    const next = this.levelIndex + 1;
    const coming = this.engine.lateArt?.prepareLevel(next);
    if (coming) this.startBonus(next, coming);
    else {
      this.phase = 'cards';
      this.enterLevel(next);
    }
  }

  /** The next level is not there yet: this one's cave once more, with waves to
   * shoot at until it is. */
  private startBonus(next: number, coming: Promise<void>): void {
    this.bonus = new BonusWaves(next, coming, this.hud.bombs);
    this.strikes = null;
    this.flyAgain(this.bonus);
    this.phase = 'play';
    const ix = this.levelIndex;
    this.engine.music.playSong(this.spec.levels[ix]!.musicSong, LEVELS[ix]);
  }

  private flyAgain(bonus: BonusWaves): void {
    this.enterPlace(this.place);
    this.clock = 0;
    this.scrollX = this.scrollAt(0);
    this.clearPools();
    this.spawnPlayer();
    this.engine.camera.snap(this.scrollX, 0);
    bonus.again();
  }

  private updateBonus(dt: number, bonus: BonusWaves): void {
    if (this.clock > this.stage!.durationS) this.flyAgain(bonus);
    const wave = bonus.step(dt);
    if (wave) this.spawnWave(wave);
    if (!bonus.done) return;
    this.endBonus();
    this.engine.music.stopSong();
    this.phase = 'cards';
    this.enterLevel(bonus.next);
  }

  private endBonus(): void {
    if (!this.bonus) return;
    this.hud.bombs = this.bonus.bombs;
    this.bonus = null;
  }

  /** The host does not count these waves as play. */
  get waitingForArt(): boolean {
    return this.bonus !== null;
  }

  // ----------------------------------------------------------------- update

  update(dt: number, input: InputSnapshot): void {
    if (this.phase === 'cards') return;
    if (!this.bonus) this.playT += dt;
    this.animT += dt;
    this.cast.step(dt);
    this.bombFlashT = Math.max(0, this.bombFlashT - dt);
    this.quakeT = Math.max(0, this.quakeT - dt);
    this.litT = Math.max(0, this.litT - dt * 2.6);
    if (this.phase === 'leaving') {
      this.updateLeaving(dt);
      return;
    }
    if (this.defeatT > 0) {
      this.scrollX += BOSS_SCROLL * dt;
      this.px += BOSS_SCROLL * dt;
      if (this.boss) this.boss.x += BOSS_SCROLL * dt;
      this.engine.camera.snap(this.scrollX, 0);
      this.updateBossDefeat(dt);
      return;
    }
    const before = this.scrollX;
    if (this.isBoss()) this.scrollX += BOSS_SCROLL * dt;
    else {
      this.clock += dt;
      this.scrollX = this.scrollAt(this.clock);
      this.takeMore();
    }
    this.engine.camera.snap(this.scrollX, 0);
    const steps = [
      () => this.updatePlayer(dt, input, this.scrollX - before),
      () => {
        if (this.bonus) this.updateBonus(dt, this.bonus);
        else if (!this.isBoss()) this.updateTimeline();
      },
      () => this.updateFoes(dt),
      () => this.stage && this.updateHazards(dt),
      () => this.boss && this.updateBoss(dt),
      () => this.updatePlayerShots(dt),
      () => this.updateEnemyShots(dt),
      () => this.updatePicks(dt),
      () => !this.isBoss() && !this.bonus && this.checkLevelEnd(),
    ];
    // Any of them may end the game or the level.
    for (const step of steps) {
      step();
      if (this.phase !== 'play') return;
    }
  }

  /** Shakes the painted world behind a steady score bar. */
  private quake(ms: number, strength: number): void {
    if (strength < this.quakeSize * (this.quakeT / this.quakeS)) return;
    this.quakeS = ms / 1000;
    this.quakeT = this.quakeS;
    this.quakeSize = strength * this.engine.renderer.juice;
  }

  // ----------------------------------------------------------------- player

  private touches(x: number, y: number): boolean {
    return this.ship.hull.some((at) => this.walls.solidAt(x + at.x, y + at.y));
  }

  private updatePlayer(dt: number, input: InputSnapshot, carry: number): void {
    const ax = (input.LEFT.held ? -1 : 0) + (input.RIGHT.held ? 1 : 0);
    const ay = (input.UP.held ? -1 : 0) + (input.DOWN.held ? 1 : 0);
    const speed = (this.fast ? SPEED_HIGH : SPEED_LOW) * (ax !== 0 && ay !== 0 ? 0.7071 : 1);
    const quick = 1 - Math.exp(-dt * 14);
    this.vx += (ax * speed - this.vx) * quick;
    this.vy += (ay * speed - this.vy) * quick;
    this.fly(dt, carry);
    this.tilt += (clamp(this.vy / SPEED_HIGH, -1, 1) * 0.16 - this.tilt) * (1 - Math.exp(-dt * 9));
    if (this.phase !== 'play') return;
    this.trail(dt, this.fast);

    if (input.A.pressed) {
      this.fast = !this.fast;
      this.engine.sfx.play('jump');
    }
    this.fireCd = Math.max(0, this.fireCd - dt);
    if (input.Y.held && this.fireCd <= 0) this.fire();
    if (input.X.held) {
      this.chargeT += dt;
      if (this.chargeT >= CHARGE_TIME && !this.chargeReady) {
        this.chargeReady = true;
        this.engine.sfx.play('powerup');
      }
    } else if (this.chargeT > 0) {
      if (this.chargeReady) this.fireCharge();
      this.chargeT = 0;
      this.chargeReady = false;
    }
    if (input.B.pressed && this.hud.bombs > 0) this.bomb();
    this.invulnT = Math.max(0, this.invulnT - dt);
    this.hitT = Math.max(0, this.hitT - dt);
  }

  /** Moves the ship, `carry` of it with the screen. It slides along rock, is
   * pushed out of what comes toward it, and is hurt only when it is caught
   * between the rock and the screen's edge. */
  private fly(dt: number, carry: number): void {
    const back = this.scrollX + this.ship.w / 2 + 5;
    const front = this.scrollX + W - this.ship.w / 2 - 5;
    const top = 6 + this.ship.h / 2;
    const y = clamp(this.py + this.vy * dt, top, H - top);
    const x = clamp(this.px + carry + this.vx * dt, back, front);
    let scraped = false;
    if (!this.touches(this.px, y)) this.py = y;
    else {
      this.vy *= -0.2;
      scraped = true;
    }
    if (!this.touches(x, this.py)) this.px = x;
    else {
      scraped = true;
      // Up or down a slope it is flown against, if that is what it is.
      const slide = [2, -2, 4, -4, 6, -6].find((d) => !this.touches(x, this.py + d));
      if (slide === undefined) this.vx = Math.min(0, this.vx);
      else {
        this.px = x;
        this.py += Math.sign(slide) * Math.min(Math.abs(slide), 190 * dt);
      }
    }
    for (let n = 0; n < 14 && this.touches(this.px, this.py); n++) {
      scraped = true;
      const way = [6, -6, 14, -14].find((d) => !this.touches(this.px, this.py + d));
      if (way === undefined) this.px -= 2;
      else this.py += Math.sign(way);
    }
    if (scraped) this.scrape(dt);
    if (this.px < back && !this.touches(back, this.py)) this.px = back;
    if (this.px >= back - 12) return;
    // Caught. A hit, and out into the open.
    this.px = back;
    this.py = this.middleAt(back, this.py);
    this.vx = 0;
    this.vy = 0;
    if (this.bonus || this.invulnT > 0) return;
    this.quake(220, 3);
    this.hurt(1);
    if (this.phase === 'play') this.invulnT = Math.max(this.invulnT, 1.6);
  }

  /** Grit off the rock, where the hull touches it. */
  private scrape(dt: number): void {
    this.scrapeT += dt;
    if (this.scrapeT < 0.05) return;
    this.scrapeT = 0;
    const { hull } = this.ship;
    const near = hull.find((at) => this.walls.hits(this.px + at.x, this.py + at.y, 8, 8)) ?? {
      x: 0,
      y: this.ship.h / 2,
    };
    this.engine.particles.burst(this.px + near.x, this.py + near.y, 2, {
      color: '#ffe2b0',
      speed: 70,
      life: 0.25,
      gravity: 120,
      angle: Math.PI,
      spread: 1.6,
    });
  }

  private at(point: { x: number; y: number }): { x: number; y: number } {
    const cos = Math.cos(this.tilt);
    const sin = Math.sin(this.tilt);
    return {
      x: this.px + point.x * cos - point.y * sin,
      y: this.py + point.x * sin + point.y * cos,
    };
  }

  private trail(dt: number, hard: boolean): void {
    this.trailT += dt;
    if (this.trailT < (hard ? 0.035 : 0.065)) return;
    this.trailT = 0;
    const { x, y } = this.at(this.ship.stern);
    this.engine.particles.burst(x - 4, y, 1, {
      color: this.cast.art.glow.player,
      speed: hard ? 60 : 38,
      life: hard ? 0.34 : 0.24,
      gravity: 0,
      size: 2,
      angle: Math.PI,
      spread: 0.45,
    });
  }

  private fire(): void {
    const { x, y } = this.at(this.ship.nose);
    if (!this.fireShot(x, y, PLAYER_SHOT_SPEED, 0)) return;
    if (this.spread) {
      this.fireShot(x - 2, y - 4, PLAYER_SHOT_SPEED * 0.92, -70);
      this.fireShot(x - 2, y + 4, PLAYER_SHOT_SPEED * 0.92, 70);
    }
    this.fireCd = 1 / (this.rapid ? RAPID_RATE : FIRE_RATE);
    this.engine.sfx.play('shoot');
  }

  private fireCharge(): void {
    const { x, y } = this.at(this.ship.nose);
    this.chargeSeq++;
    if (!this.claimShot(x, y, CHARGE_SHOT_SPEED, 0, CHARGE_DMG, this.chargeSeq)) return;
    this.engine.sfx.play('shoot');
    this.quake(80, 1);
    this.engine.particles.burst(x, y, 12, {
      color: this.cast.art.glow.player,
      speed: 95,
      life: 0.4,
      gravity: 0,
      angle: 0,
      spread: 1.1,
    });
  }

  private bomb(): void {
    this.hud.bombs--;
    this.bombFlashT = 0.45;
    for (const s of this.eshots) {
      if (!s.active) continue;
      s.active = false;
      this.fizz(s.x, s.y);
    }
    for (const e of this.foes) if (e.active) this.wound(e, BOMB_DMG);
    for (const mine of this.mines.mines) if (mine.active) this.mines.hit(mine, BOMB_DMG);
    const b = this.boss;
    if (b?.active && b.entranceT >= BOSS_ENTRANCE_S) {
      b.hp -= BOMB_DMG;
      b.flashT = 0.15;
      this.hud.score += this.spec.scoring.events.bossHit;
      for (const pod of this.pods) {
        if (!pod.alive) continue;
        pod.hp -= BOMB_DMG;
        pod.flashT = 0.15;
        if (pod.hp <= 0) this.killPod(pod, b);
      }
    }
    this.engine.sfx.play('hit');
    this.quake(400, 5);
    this.engine.hitStop(60);
  }

  // --------------------------------------------------------------- timeline

  private updateTimeline(): void {
    const stage = this.stage!;
    stage.waves.forEach((wave, n) => {
      if (this.waveFired[n] || this.clock < wave.t) return;
      this.waveFired[n] = true;
      this.lastWaveT = Math.max(this.lastWaveT, wave.t);
      this.spawnWave(wave);
    });
    stage.pickups.forEach((pickup, n) => {
      if (this.pickupFired[n] || this.clock < pickup.t) return;
      this.pickupFired[n] = true;
      const free = this.picks.find((p) => !p.active);
      if (!free) return;
      const x = this.scrollX + W + 14;
      const y = this.middleAt(x, H / 2);
      Object.assign(free, { active: true, type: pickup.type, x, y, t: 0 });
    });
  }

  /** The heights between which a craft `h` tall can fly at x, seeing `ahead`
   * units of cave coming. */
  private wayFor(x: number, y: number, h: number, ahead = 46): { top: number; bottom: number } {
    const way = this.walls.wayAround(x, y, ahead, 16) ?? { top: 30, bottom: H - 30 };
    const edge = Math.min(h / 2 + 5, (way.bottom - way.top) / 2);
    return { top: way.top + edge, bottom: way.bottom - edge };
  }

  private spawnWave(wave: StageWave): void {
    const { rng } = this.engine;
    if (!this.cast.has(wave.enemyType)) return;
    if (wave.enemyType === 'turret') {
      this.spawnGuns(wave);
      return;
    }
    const { w, h } = this.cast.size(wave.enemyType);
    const pace = this.stage!.pace;
    const special = wave.enemyType === 'minelayer' || wave.enemyType === 'lancer';
    const start = this.scrollX + W + w / 2 + 6;
    const down = rng.chance(0.5);
    const base =
      wave.path === 'sweep'
        ? down
          ? 0.1
          : 0.9
        : wave.path === 'sine'
          ? 0.5
          : rng.range(0.25, 0.75);
    const offsets = hshooterFormationOffsets(wave);
    const tall = offsets.length
      ? Math.max(...offsets.map((o) => o.y)) - Math.min(...offsets.map((o) => o.y))
      : 0;
    const wideBy = Math.max(1, (w + 8) / 34);
    const tallBy = Math.max(1, (h + 6) / 28);
    const way = this.wayFor(start, H / 2, h);
    const room = Math.max(1, way.bottom - way.top);
    // A formation taller than the cave flies in two ranks.
    const ranks = tall * tallBy > room;
    offsets.forEach(({ index, x: ox, y: oy }) => {
      const e = this.foes.find((f) => !f.active);
      if (!e) return;
      const x = start + ox * wideBy + (ranks && index % 2 ? w + 10 : 0);
      const squeeze = ranks ? room / (tall * tallBy) : 1;
      const lane = clamp(base + (oy * tallBy * squeeze) / room, 0, 1);
      Object.assign(e, {
        active: true,
        id: ++this.serial,
        type: wave.enemyType,
        path: wave.path,
        x,
        y: way.top + lane * room,
        vx: 0,
        vy: 0,
        lane,
        t: 0,
        hp: Math.max(1, Math.round(wave.hp * this.diff.hp)),
        fireRate: special ? 0 : wave.fireRate * this.diff.fire,
        fireT: -rng.range(0, 0.8),
        state: APPROACH,
        holdAt: wave.path === 'hold' ? W * 0.66 + rng.range(-24, 24) : -Infinity,
        holdT: 0,
        phase: rng.range(0, Math.PI * 2),
        mul: pace * (wave.enemyType === 'popcorn' ? 1.2 : wave.enemyType === 'tank' ? 0.6 : 1),
        flashT: 0,
        chargeSeq: 0,
        tilt: 0,
        workT: wave.enemyType === 'minelayer' ? LAYER_DROP_S * 0.4 : -index * LANCER_TURN_S,
      } satisfies Partial<Foe>);
      if (special) {
        // Each has a height of its own, whatever the formation says.
        e.lane = wave.count > 1 ? (index % 2 ? 0.75 : 0.25) : 0.4;
        e.x = start + (e.type === 'minelayer' ? index * 70 : 0);
        e.y = way.top + e.lane * room;
      }
    });
  }

  /** Guns come fixed to the cave, on its floor and its roof by turns. */
  private spawnGuns(wave: StageWave): void {
    const { rng } = this.engine;
    const { w, h } = this.cast.size('turret');
    const first: CaveSide = rng.chance(0.5) ? 'floor' : 'roof';
    const other = (side: CaveSide): CaveSide => (side === 'floor' ? 'roof' : 'floor');
    const start = this.scrollX + W + w / 2 + 30;
    for (let n = 0; n < Math.min(6, wave.count); n++) {
      const x = start + Math.floor(n / 2) * (w + 54) + (n % 2) * (w * 0.6);
      const side = n % 2 ? other(first) : first;
      const reach = 24;
      const spot =
        [side, other(side)]
          .map((at) => ({ side: at, ...this.walls.standing(x, at, w * 0.8, GUN_ROOM, reach)! }))
          .find((at) => at.y !== undefined && !this.gunNear(at.x, at.side, w)) ?? null;
      const e = this.foes.find((f) => !f.active);
      if (!spot || !e) continue;
      // Set into the rock by a part of its height, which the rock then hides.
      const sunk = h * 0.3;
      Object.assign(e, {
        active: true,
        id: ++this.serial,
        type: 'turret',
        path: 'hold',
        x: spot.x,
        y: spot.side === 'floor' ? spot.y - h / 2 + sunk : spot.y + h / 2 - sunk,
        vx: 0,
        vy: 0,
        t: 0,
        hp: Math.max(1, Math.round(wave.hp * this.diff.hp)),
        fireRate: wave.fireRate * this.diff.fire,
        fireT: -rng.range(0, 0.8),
        state: HOLD,
        holdT: 0,
        flashT: 0,
        chargeSeq: 0,
        tilt: 0,
        side: spot.side,
        slope: spot.slope,
      } satisfies Partial<Foe>);
    }
  }

  private gunNear(x: number, side: CaveSide, w: number): boolean {
    return this.foes.some(
      (e) => e.active && e.type === 'turret' && e.side === side && Math.abs(e.x - x) < w + 4,
    );
  }

  // ---------------------------------------------------------------- enemies

  private updateFoes(dt: number): void {
    const { hurt } = this.ship;
    for (const e of this.foes) {
      if (!e.active) continue;
      e.t += dt;
      e.flashT = Math.max(0, e.flashT - dt);
      if (e.type === 'turret') this.updateGun(e, dt);
      else if (e.type === 'lancer') this.flyLancer(e, dt);
      else this.flyFoe(e, dt);
      if (this.phase !== 'play') return;
      if (!e.active) continue;
      const { w, h } = this.cast.size(e.type);
      if (e.x < this.scrollX - w / 2 - 12 || e.x > this.scrollX + W * 2.2) {
        e.active = false;
        continue;
      }
      const body = this.cast.hit(e.type);
      if (!overlap(e.x, e.y, body.w, body.h, this.px, this.py, hurt.w, hurt.h)) continue;
      if (this.bonus) this.killFoe(e);
      if (this.bonus || this.invulnT > 0) continue;
      this.hurt(1);
      if (e.type === 'popcorn' || e.type === 'weaver' || e.type === 'kamikaze') {
        e.active = false;
        this.cast.blast(e.x, e.y, Math.sqrt(w * h) * 1.4, 0, 5, e.type);
      }
      if (this.phase !== 'play') return;
    }
  }

  /** On through the cave from right to left, each in its own lane between the
   * roof and the floor, which its path moves it across. */
  private flyFoe(e: Foe, dt: number): void {
    const sx = e.x - this.scrollX;
    const { h } = this.cast.size(e.type);
    const carried = this.scroll();
    if (e.type === 'kamikaze' && e.state === APPROACH && sx < KAMIKAZE_TRIGGER_SX) {
      e.state = HOMING;
      e.vx = -90 * e.mul;
    }
    if (e.state === HOMING) {
      this.flyAtPlayer(e, dt);
      return;
    }
    let lane = e.lane;
    let speed = 70;
    if (e.path === 'sweep') {
      const part = clamp((e.t - 0.5) / 2.6, 0, 1);
      lane += (1 - 2 * e.lane) * part * part * (3 - 2 * part);
      speed = 60;
    } else if (e.path === 'sine') {
      lane = 0.5 + (e.lane - 0.5) * 0.4 + 0.36 * Math.sin(e.t * 2.1 + e.phase);
      speed = 52;
    }
    if (e.type === 'weaver') lane += 0.14 * Math.sin(e.t * 5 + e.phase);
    if (e.type === 'minelayer') {
      lane += 0.18 * Math.sin(e.t * 1.7);
      speed = LAYER_SPEED - 20;
      this.layMines(e, dt);
    }
    if (e.state === APPROACH && sx <= e.holdAt) {
      e.state = HOLD;
      e.holdT = 0;
    }
    if (e.state === HOLD) {
      e.holdT += dt;
      if (e.holdT >= 4) e.state = LEAVE;
      e.vx += (carried - e.vx) * Math.min(1, dt * 6);
    } else {
      const go = e.state === LEAVE ? -110 * e.mul : -speed * e.mul;
      e.vx += (go - e.vx) * Math.min(1, dt * (e.t < 0.1 ? 60 : 4));
    }
    e.x += e.vx * dt;
    const way = this.wayFor(e.x, e.y, h);
    const want = way.top + clamp(lane, 0, 1) * (way.bottom - way.top);
    const most = 150 * Math.max(1, e.mul);
    e.vy += (clamp((want - e.y) * 6, -most, most) - e.vy) * Math.min(1, dt * 10);
    e.y += e.vy * dt;
    // Its lane may still be cut off by a corner it could not turn in time.
    if (this.walls.solidAt(e.x, e.y + h * 0.3)) e.y -= 90 * dt;
    if (this.walls.solidAt(e.x, e.y - h * 0.3)) e.y += 90 * dt;
    e.tilt += (clamp(-e.vy / 150, -1, 1) * 0.3 - e.tilt) * Math.min(1, dt * 8);
    this.foeFires(e, dt, e.path === 'hold' && e.state !== HOLD);
  }

  /** Straight at the player, and into the rock if that is in the way. */
  private flyAtPlayer(e: Foe, dt: number): void {
    const dx = this.px - e.x;
    const dy = this.py - e.y;
    const far = Math.max(1, Math.hypot(dx, dy));
    e.vx += (dx / far) * 260 * dt;
    e.vy += (dy / far) * 260 * dt;
    const speed = Math.hypot(e.vx, e.vy);
    const most = 215 * e.mul;
    if (speed > most) {
      e.vx *= most / speed;
      e.vy *= most / speed;
    }
    e.x += (e.vx + this.scroll() * 0.5) * dt;
    e.y += e.vy * dt;
    const { w, h } = this.cast.hit(e.type);
    if (e.t > 0.3 && this.walls.hits(e.x, e.y, w * 0.5, h * 0.5)) {
      e.active = false;
      this.cast.blast(e.x, e.y, 60, 0, 5, e.type);
      this.engine.sfx.play('hit');
    }
  }

  private foeFires(e: Foe, dt: number, waits: boolean): void {
    if (e.fireRate <= 0 || waits) return;
    const sx = e.x - this.scrollX;
    // Not from behind the player, nor from the very edge of the screen.
    if (sx < 14 || sx > W - 10 || e.x < this.px - 20) return;
    e.fireT += dt;
    const every = 1 / e.fireRate;
    if (e.fireT < every) return;
    e.fireT -= every;
    const from = this.foeMuzzle(e);
    this.fireAimed(
      from.x,
      from.y,
      ENEMY_SHOT_SPEED * this.stage!.pace,
      e.type === 'tank' ? 2 : 1,
      e.type === 'turret' ? this.stage!.volley : 1,
    );
    this.engine.sfx.play('shoot');
  }

  /** Craft fire ahead of them; a gun, out into the cave. */
  private foeMuzzle(e: Foe): { x: number; y: number } {
    const { w, h } = this.cast.size(e.type);
    if (e.type !== 'turret') return { x: e.x - w / 2 + 3, y: e.y };
    return { x: e.x - w * 0.14, y: e.y + (e.side === 'floor' ? -1 : 1) * h * 0.34 };
  }

  private updateGun(e: Foe, dt: number): void {
    this.foeFires(e, dt, false);
  }

  private layMines(e: Foe, dt: number): void {
    e.workT += dt;
    if (e.workT < LAYER_DROP_S) return;
    e.workT -= LAYER_DROP_S;
    const sx = e.x - this.scrollX;
    if (sx < 40 || sx > W - 16) return;
    this.mines.drop(e.x + 8, e.y + 4);
    this.engine.sfx.play('uiMove');
  }

  /** In at the right, then rounds of follow, warn and fire, then away. Its
   * beam goes no further than the rock in front of it. */
  private flyLancer(e: Foe, dt: number): void {
    const { w, h } = this.cast.size('lancer');
    const place = this.scrollX + W - w / 2 - 8;
    const way = this.wayFor(e.x, e.y, h, 24);
    e.x += this.scroll() * dt;
    if (e.state === APPROACH) {
      e.x -= 90 * e.mul * dt;
      const want = way.top + e.lane * (way.bottom - way.top);
      e.y += clamp(want - e.y, -60 * dt, 60 * dt);
      if (e.x <= place) e.state = LANCING;
      return;
    }
    if (e.state === LEAVE) {
      e.vx += 200 * dt;
      e.x += e.vx * dt;
      return;
    }
    // Two share the cave, one above the other, however low it gets.
    let { top, bottom } = way;
    const other = this.foes.find(
      (f) => f !== e && f.active && f.type === 'lancer' && f.state === LANCING,
    );
    if (other) {
      const apart = Math.min(LANCER_NEAR, bottom - top);
      const above = e.lane === other.lane ? e.id < other.id : e.lane < other.lane;
      if (above) bottom = Math.max(top, Math.min(bottom - apart, other.y - apart));
      else top = Math.min(bottom, Math.max(top + apart, other.y + apart));
    }
    const before = lanceStep(e.workT).step;
    e.workT += dt;
    const { step } = lanceStep(e.workT);
    if (step === 'done') {
      e.state = LEAVE;
      e.vx = 20;
      return;
    }
    e.x = place;
    if (step === 'follow') {
      const most = LANCER_SPEED * e.mul * dt;
      e.vy = clamp(clamp(this.py, top, bottom) - e.y, -most, most);
      e.y += e.vy;
      return;
    }
    // Held at its height while it fires, unless the cave comes at it.
    e.y += clamp(clamp(e.y, top, bottom) - e.y, -120 * dt, 120 * dt);
    if (step !== 'fire') return;
    if (before !== 'fire') {
      this.engine.sfx.play('hit');
      this.quake(200, 1.6);
    }
    const from = e.x - w * 0.34;
    const end = from - this.walls.clearLeft(from, e.y, W);
    if (this.px < e.x && this.px + this.ship.w / 2 > end) {
      const reach = LANCE.half + this.ship.hurt.h / 2;
      if (Math.abs(this.py - e.y) < reach) this.hurt(1);
    }
    for (const mine of this.mines.mines)
      if (mine.active && mine.x < e.x && mine.x > end && Math.abs(mine.y - e.y) < 16)
        this.mines.hit(mine, 9);
  }

  private wound(e: Foe, damage: number): void {
    e.hp -= damage;
    e.flashT = 0.1;
    if (e.hp <= 0) this.killFoe(e);
  }

  private killFoe(e: Foe): void {
    e.active = false;
    if (this.bonus) this.bonus.count++;
    else this.hud.score += this.spec.scoring.events.enemyKill;
    this.engine.sfx.play('hit');
    const heavy = !['popcorn', 'weaver', 'kamikaze'].includes(e.type);
    const { w, h } = this.cast.size(e.type);
    const size = Math.sqrt(w * h);
    this.cast.blast(e.x, e.y, size * (heavy ? 1.7 : 1.45), 0, heavy ? 8 : 5, e.type);
    if (e.type === 'tank') {
      this.cast.blast(e.x - 14, e.y + 10, size, 0.09);
      this.cast.blast(e.x + 15, e.y - 8, size, 0.16);
      this.engine.hitStop(30);
    }
    if (heavy) this.quake(130, 2);
  }

  // ---------------------------------------------------------------- hazards

  /** Mines, and what bursts between the floor and the roof. */
  private updateHazards(dt: number): void {
    const { hurt } = this.ship;
    for (const mine of this.mines.step(dt, this.px, this.py, H)) {
      this.breakMine(mine);
      if (this.phase !== 'play') return;
    }
    for (const mine of this.mines.mines) {
      if (!mine.active) continue;
      if (mine.x < this.scrollX - 20) {
        mine.active = false;
        continue;
      }
      // They sink until the rock holds them.
      if (this.walls.solidAt(mine.x, mine.y + 11)) mine.y -= MINE_SINK * dt * 2;
      if (this.invulnT > 0) continue;
      if (!overlap(mine.x, mine.y, 16, 16, this.px, this.py, hurt.w, hurt.h)) continue;
      mine.active = false;
      this.cast.blast(mine.x, mine.y, 70, 0, 5, 'mine');
      this.hurt(1);
      if (this.phase !== 'play') return;
    }
    if (!this.strikes) return;
    // Marked in the cave, so the mark moves with it across the screen.
    const drift = this.scroll();
    for (const strike of this.strikes.strikes) strike.x -= drift * dt;
    const at = this.px - this.scrollX + drift * STRIKE_WARN_S;
    for (const strike of this.strikes.step(dt, this.clock, at, W)) {
      const x = strike.x + this.scrollX;
      this.litT = 1;
      this.engine.sfx.play('hit');
      this.quake(260, 3);
      for (const e of this.foes) {
        if (!e.active || e.x > this.scrollX + W) continue;
        if (Math.abs(e.x - x) < STRIKE_HALF + this.cast.hit(e.type).w / 2)
          this.wound(e, STRIKE_DMG);
      }
      for (const mine of this.mines.mines)
        if (mine.active && Math.abs(mine.x - x) < STRIKE_HALF + 10) this.mines.hit(mine, 9);
      if (Math.abs(this.px - x) < STRIKE_HALF - 2 + hurt.w / 2) this.hurt(1);
      if (this.phase !== 'play') return;
    }
  }

  /** A mine goes off: one that was shot takes what is near it along, one that
   * was left alone throws a ring of shots. */
  private breakMine(mine: Mine): void {
    this.cast.blast(mine.x, mine.y, mine.shot ? MINE_BLAST * 2 : 60, 0, 5, 'mine');
    this.engine.sfx.play('hit');
    if (!mine.shot) {
      const speed = MINE_SHOT_SPEED * this.stage!.pace;
      for (let n = 0; n < MINE_RING; n++) {
        const angle = ((n + 0.5) / MINE_RING) * Math.PI * 2;
        this.fireEnemy(mine.x, mine.y, Math.cos(angle) * speed, Math.sin(angle) * speed, 1);
      }
      return;
    }
    this.quake(120, 1.6);
    this.mines.chain(mine.x, mine.y);
    for (const s of this.eshots)
      if (s.active && Math.hypot(s.x - mine.x, s.y - mine.y) < MINE_BLAST) s.active = false;
    for (const e of this.foes)
      if (
        e.active &&
        Math.hypot(e.x - mine.x, e.y - mine.y) < MINE_BLAST + this.cast.hit(e.type).w / 2
      )
        this.wound(e, MINE_DMG);
  }

  // ------------------------------------------------------------------- boss

  private touchesBoss(b: Boss, x: number, y: number, w: number, h: number): boolean {
    return [-h / 2, 0, h / 2].some((dy) =>
      [-w / 2, w / 2].some((dx) => this.cast.solid.at(x + dx - b.x, y + dy - b.y)),
    );
  }

  /** Where the boss fires from: its core, but for the rows, which its whole
   * bow sends out. */
  private bossMuzzle(b: Boss): { x: number; y: number } {
    const { core, w } = this.cast.boss;
    const pattern = this.spec.boss.phases[b.phaseIx]?.pattern;
    return { x: pattern === 'walls' ? b.x - w / 2 + 12 : b.x + core.x, y: b.y + core.y };
  }

  private warn(b: Boss, pattern: ShooterBossPattern, cadenceS: number, warnS: number): void {
    if (b.warned || b.burstLeft > 0 || b.fireT < cadenceS - warnS) return;
    b.warned = true;
    b.targetX = this.px - this.scrollX;
    b.targetY = this.py;
    const from = this.bossMuzzle(b);
    b.aim =
      pattern === 'spiral'
        ? this.spiralAngle(b.spiral + 1)
        : Math.atan2(this.py - from.y, this.px - from.x);
    if (pattern === 'walls') b.gapY = this.engine.rng.range(40, H - 104);
  }

  /** A spray that sweeps up and down before the boss: the first game's turns
   * full circle, half of it at the wall behind. */
  private spiralAngle(n: number): number {
    return Math.PI + Math.sin(n * 0.42) * 1.2;
  }

  private attacked(b: Boss, cadenceS: number): void {
    b.fireT = Math.max(0, b.fireT - cadenceS);
    b.warned = false;
    this.engine.sfx.play('shoot');
  }

  private updateBoss(dt: number): void {
    const b = this.boss!;
    if (!b.active) return;
    const { w, h } = this.cast.boss;
    const stand = this.scrollX + W - w * 0.47;
    b.t += dt;
    b.flashT = Math.max(0, b.flashT - dt);
    this.hud.boss = { hp: Math.max(0, b.hp), maxHp: b.maxHp, name: this.spec.boss.name };
    if (b.entranceT < BOSS_ENTRANCE_S) {
      b.entranceT = Math.min(BOSS_ENTRANCE_S, b.entranceT + dt);
      const left = (1 - b.entranceT / BOSS_ENTRANCE_S) ** 3;
      b.x = stand + left * (w + 24);
      b.y = H / 2 + 8;
      return;
    }
    b.x = stand + Math.sin(b.t * 0.6) * 5;
    b.y = H / 2 + 8 + Math.sin(b.t * 0.9 - 1.8) * clamp((H - 74 - h) / 2, 8, BOSS_SWAY);

    const { phases } = this.spec.boss;
    const phaseIx = Math.min(phases.length - 1, Math.floor((1 - b.hp / b.maxHp) * phases.length));
    if (phaseIx !== b.phaseIx) {
      b.phaseIx = phaseIx;
      b.fireT = 0;
      b.burstLeft = 0;
      b.warned = false;
      this.quake(300, 4);
      this.breakBoss(b);
    }
    this.bossAttacks(b, dt);
    for (const pod of this.pods) {
      if (!pod.alive) continue;
      pod.flashT = Math.max(0, pod.flashT - dt);
      pod.fireT += dt;
      if (pod.fireT < POD_FIRE_INTERVAL) continue;
      pod.fireT -= POD_FIRE_INTERVAL;
      this.fireAimed(b.x + pod.ox - 10, b.y + pod.oy, ENEMY_SHOT_SPEED, 1);
    }
    const { hurt } = this.ship;
    if (this.invulnT <= 0 && this.touchesBoss(b, this.px, this.py, hurt.w, hurt.h)) {
      this.hurt(1);
      if (this.phase !== 'play') return;
    }
    if (b.hp <= 0) this.defeatBoss(b);
  }

  private bossAttacks(b: Boss, dt: number): void {
    const phase = this.spec.boss.phases[b.phaseIx]!;
    const cadenceS = hshooterBossAttackCadenceS(phase.pattern, phase.fireIntervalMs);
    const speed = BOSS_SHOT_SPEED * phase.bulletSpeed;
    const from = this.bossMuzzle(b);
    const send = (angle: number, quick = 1) =>
      this.fireEnemy(
        from.x,
        from.y,
        Math.cos(angle) * speed * quick,
        Math.sin(angle) * speed * quick,
        1,
      );
    b.fireT += dt;
    this.warn(
      b,
      phase.pattern,
      cadenceS,
      hshooterBossTelegraphDurationS(phase.pattern, phase.fireIntervalMs),
    );
    if (phase.pattern === 'aimed' && b.burstLeft > 0) {
      b.burstT += dt;
      if (b.burstT < 0.09) return;
      b.burstT -= 0.09;
      b.burstLeft--;
      send(Math.atan2(b.targetY - from.y, b.targetX + this.scrollX - from.x), 1.15);
      return;
    }
    if (b.fireT < cadenceS) return;
    switch (phase.pattern) {
      case 'fan': {
        const count = 5 + this.engine.rng.int(0, 2);
        for (let n = 0; n < count; n++) send(b.aim + ((n - (count - 1) / 2) * Math.PI) / 12);
        break;
      }
      case 'spiral':
        b.spiral++;
        send(this.spiralAngle(b.spiral));
        break;
      case 'walls':
        for (let y = 34; y < H - 24; y += 24)
          if (y <= b.gapY || y >= b.gapY + 64) this.fireEnemy(from.x, y, -speed, 0, 1);
        break;
      case 'aimed':
        b.burstLeft = 3;
        b.burstT = 0.09;
        break;
    }
    this.attacked(b, cadenceS);
  }

  /** Blasts run along it, under which the next, more broken picture takes over. */
  private breakBoss(b: Boss): void {
    const { w, h } = this.cast.boss;
    for (let n = 0; n < 9; n++)
      this.cast.blast(
        b.x + (-0.42 + n * 0.1) * w,
        b.y + this.engine.rng.range(-0.3, 0.3) * h,
        this.engine.rng.range(60, 100),
        n * 0.05,
        n % 3 === 0 ? 5 : 0,
      );
    this.engine.hitStop(70);
    this.engine.sfx.play('hit');
  }

  private killPod(pod: Pod, b: Boss): void {
    pod.alive = false;
    this.cast.blast(b.x + pod.ox, b.y + pod.oy, 70, 0, 7, 'pod');
    this.hud.score += this.spec.scoring.events.bossHit;
    this.engine.sfx.play('hit');
    this.quake(150, 2);
  }

  private defeatBoss(b: Boss): void {
    b.active = false;
    b.warned = false;
    this.hud.boss = undefined;
    this.hud.score += this.spec.scoring.events.levelClear;
    this.defeatT = BOSS_DEFEAT_S;
    this.burstT = 0;
    this.bursts = 0;
    this.finale = false;
    for (const list of [this.pshots, this.eshots]) for (const s of list) s.active = false;
    for (const pod of this.pods) pod.alive = false;
    this.breakBoss(b);
    this.quake(260, 4);
    this.engine.hitStop(80);
    this.engine.music.stopSong();
  }

  private updateBossDefeat(dt: number): void {
    const b = this.boss;
    if (!b) return;
    const { w, h } = this.cast.boss;
    const { rng } = this.engine;
    this.defeatT = Math.max(0, this.defeatT - dt);
    // It goes down by the bow as it burns.
    if (this.defeatT > BOSS_FINALE_S) b.y += (4 + (BOSS_DEFEAT_S - this.defeatT) * 7) * dt;
    this.burstT += dt;
    while (this.burstT >= BOSS_BURST_S && this.defeatT > BOSS_FINALE_S) {
      this.burstT -= BOSS_BURST_S;
      const wide = ++this.bursts % 3 === 0;
      this.cast.blast(
        b.x + rng.range(-0.42, 0.42) * w,
        b.y + rng.range(-0.34, 0.34) * h,
        wide ? 120 : 74,
        0,
        wide ? 5 : 2,
      );
      if (!wide) continue;
      this.quake(130, 3);
      this.engine.sfx.play('hit');
    }
    if (!this.finale && this.defeatT <= BOSS_FINALE_S) {
      this.finale = true;
      this.cast.blast(b.x, b.y, 300, 0, 16);
      this.cast.blast(b.x - w * 0.3, b.y + 8, 170, 0.06, 7);
      this.cast.blast(b.x + w * 0.3, b.y - 4, 170, 0.1, 7);
      this.quake(650, 7);
      this.engine.hitStop(100);
      this.engine.sfx.play('hit');
    }
    if (this.defeatT > 0) return;
    this.phase = 'cards';
    this.engine.cards.show(
      this.spec.story.victory.map((line) => ({
        lines: [line],
        portrait: this.engine.portrait,
        artRole: 'victory' as const,
      })),
      () => {
        this.result = {
          outcome: 'won',
          score: this.hud.score,
          timeBonusSeconds: Math.max(0, Math.round(this.estimateS * 1.35 - this.playT)),
        };
      },
    );
  }

  // ------------------------------------------------------------------ shots

  private claimShot(x: number, y: number, vx: number, vy: number, dmg: number, seq = 0): boolean {
    const free = this.pshots.find((p) => !p.active);
    if (!free) return false;
    const moving = vx + this.scroll();
    Object.assign(free, { active: true, x, y, vx: moving, vy, dmg, pierce: seq > 0, seq, t: 0 });
    return true;
  }

  private fireShot(x: number, y: number, vx: number, vy: number): boolean {
    if (this.pshots.filter((p) => p.active && !p.pierce).length >= MAX_NORMAL_SHOTS) return false;
    return this.claimShot(x, y, vx, vy, 1);
  }

  /** At a speed on the screen: the cave's own is added to it. */
  private fireEnemy(x: number, y: number, vx: number, vy: number, dmg: number): void {
    const free = this.eshots.find((s) => !s.active);
    if (free) Object.assign(free, { active: true, x, y, vx: vx + this.scroll(), vy, dmg, t: 0 });
  }

  private fireAimed(x: number, y: number, speed: number, dmg: number, volley = 1): void {
    const aim = Math.atan2(this.py - y, this.px - x);
    for (let n = 0; n < volley; n++) {
      // The rest of a volley goes to both sides of the one that is aimed.
      const angle = aim + Math.ceil(n / 2) * (n % 2 ? 0.3 : -0.3);
      this.fireEnemy(x, y, Math.cos(angle) * speed, Math.sin(angle) * speed, dmg);
    }
  }

  private fizz(x: number, y: number, colour = this.cast.art.glow.enemy): void {
    this.engine.particles.burst(x, y, 3, {
      color: colour,
      speed: 46,
      life: 0.22,
      gravity: 0,
      size: 2,
    });
  }

  private updatePlayerShots(dt: number): void {
    const { player } = this.cast.art.glow;
    for (const p of this.pshots) {
      if (!p.active) continue;
      p.t += dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      const w = p.pierce ? 18 : 12;
      const h = p.pierce ? 14 : 6;
      if (this.walls.solidAt(p.x + w / 2, p.y)) {
        p.active = false;
        this.cast.spark(p.x + w / 2, p.y);
        this.fizz(p.x, p.y, '#ffe2b0');
        continue;
      }
      if (p.x > this.scrollX + W + 16 || p.y < -16 || p.y > H + 16) {
        p.active = false;
        continue;
      }
      for (const e of this.foes) {
        if (!e.active || (p.pierce && e.chargeSeq === p.seq)) continue;
        const body = this.cast.hit(e.type);
        // Not before it has come onto the screen.
        if (e.x - this.scrollX > W + 6) continue;
        if (!overlap(p.x, p.y, w, h, e.x, e.y, body.w, body.h)) continue;
        if (p.pierce) e.chargeSeq = p.seq;
        else p.active = false;
        this.wound(e, p.dmg);
        if (e.active) this.engine.sfx.play('hit');
        if (p.pierce) this.engine.hitStop(18);
        else break;
      }
      for (const mine of this.mines.mines) {
        if (!p.active) break;
        if (!mine.active || !overlap(p.x, p.y, w, h, mine.x, mine.y, 20, 20)) continue;
        this.mines.hit(mine, p.dmg);
        if (!p.pierce) p.active = false;
        this.engine.sfx.play('hit');
      }
      if (p.active) this.shootBoss(p, w, h, player);
    }
  }

  private shootBoss(p: Shot, w: number, h: number, colour: string): void {
    const b = this.boss;
    if (!b?.active || b.entranceT < BOSS_ENTRANCE_S) return;
    const podSize = this.cast.hit('pod');
    for (const pod of this.pods) {
      if (!pod.alive || (p.pierce && pod.chargeSeq === p.seq)) continue;
      if (!overlap(p.x, p.y, w, h, b.x + pod.ox, b.y + pod.oy, podSize.w, podSize.h)) continue;
      pod.hp -= p.dmg;
      pod.flashT = 0.1;
      if (p.pierce) pod.chargeSeq = p.seq;
      else p.active = false;
      if (pod.hp <= 0) this.killPod(pod, b);
      else this.engine.sfx.play('hit');
      if (!p.active) return;
    }
    if ((p.pierce && b.chargeSeq === p.seq) || !this.touchesBoss(b, p.x, p.y, w, h)) return;
    const armoured = Math.abs(p.y - b.y - this.cast.boss.core.y) > BOSS_HEART;
    b.hp -= p.dmg * (armoured ? BOSS_ARMOUR : 1);
    if (!armoured) {
      b.flashT = 0.08;
      this.cast.spark(p.x + 6, p.y);
    }
    this.hud.score += this.spec.scoring.events.bossHit;
    this.engine.sfx.play('hit');
    this.engine.particles.burst(p.x, p.y, armoured ? 2 : 5, {
      color: colour,
      speed: 70,
      life: 0.3,
      gravity: 0,
    });
    if (p.pierce) b.chargeSeq = p.seq;
    else p.active = false;
  }

  private updateEnemyShots(dt: number): void {
    const { hurt } = this.ship;
    for (const s of this.eshots) {
      if (!s.active) continue;
      s.t += dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      const sx = s.x - this.scrollX;
      if (sx < -16 || sx > W + 40 || s.y < -16 || s.y > H + 16) {
        s.active = false;
        continue;
      }
      // A gun's own rock does not stop its shots as they leave it.
      if (s.t > 0.12 && this.walls.solidAt(s.x, s.y)) {
        s.active = false;
        this.fizz(s.x, s.y);
        continue;
      }
      const reach = s.dmg > 1 ? 10 : 7;
      if (this.invulnT > 0 || !overlap(s.x, s.y, reach, reach, this.px, this.py, hurt.w, hurt.h))
        continue;
      s.active = false;
      this.hurt(s.dmg);
      if (this.phase !== 'play') return;
    }
  }

  // ---------------------------------------------------------------- pickups

  private updatePicks(dt: number): void {
    for (const p of this.picks) {
      if (!p.active) continue;
      p.t += dt;
      p.x += (this.scroll() - 72) * dt;
      if (p.x < this.scrollX - 16) {
        p.active = false;
        continue;
      }
      const way = this.wayFor(p.x, p.y, 24, 40);
      const middle = (way.top + way.bottom) / 2;
      const want = middle + Math.sin(p.t * 1.6) * Math.min(26, (way.bottom - way.top) / 2);
      p.y += clamp((want - p.y) * 4, -110, 110) * dt;
      if (!overlap(p.x, p.y, 22, 22, this.px, this.py, this.ship.w * 0.7, this.ship.h)) continue;
      p.active = false;
      this.hud.score += this.spec.scoring.events.pickup;
      this.engine.sfx.play(p.type === 'bomb' ? 'pickup' : 'powerup');
      if (p.type === 'spread') this.spread = true;
      else if (p.type === 'rapid') this.rapid = true;
      else if (p.type === 'shield') this.shieldUp = true;
      else this.hud.bombs = Math.min(MAX_BOMBS, (this.hud.bombs ?? 0) + 1);
      this.engine.particles.burst(p.x, p.y, 10, {
        color: this.cast.art.glow.player,
        speed: 60,
        life: 0.4,
        gravity: 0,
      });
    }
  }

  // ---------------------------------------------------------- damage and end

  private hurt(damage: number): void {
    if (this.bonus || this.invulnT > 0) return;
    this.hitT = 0.35;
    if (this.shieldUp) {
      this.shieldUp = false;
      this.invulnT = 0.8;
      this.engine.sfx.play('hit');
      this.engine.particles.burst(this.px, this.py, 12, {
        color: this.cast.art.glow.player,
        speed: 80,
        life: 0.4,
        gravity: 0,
      });
      return;
    }
    this.hud.health -= damage;
    this.invulnT = FEEL.invulnMs / 1000;
    this.engine.sfx.play('hurt');
    this.cast.blast(this.px + 8, this.py, 44);
    this.quake(FEEL.screenShakeMs, 3);
    this.engine.hitStop(FEEL.hitStopMs);
    if (this.hud.health <= 0) this.die();
  }

  private die(): void {
    this.hud.lives--;
    this.engine.sfx.play('die');
    for (const list of [this.pshots, this.eshots]) for (const s of list) s.active = false;
    if (this.hud.lives < 0) {
      this.phase = 'cards';
      this.hud.boss = undefined;
      this.engine.music.stopSong();
      this.engine.cards.show(
        this.spec.story.defeat.map((line) => ({
          lines: [line],
          portrait: this.engine.portraitDefeat,
          artRole: 'defeat' as const,
        })),
        () => {
          this.result = { outcome: 'lost', score: this.hud.score, timeBonusSeconds: 0 };
        },
      );
      return;
    }
    this.hud.health = this.hud.maxHealth;
    if (this.boss) {
      this.boss.fireT = 0;
      this.boss.burstLeft = 0;
      this.boss.warned = false;
    } else {
      // Back to where the last wave came, cave and all.
      this.clearPools();
      this.clock = this.lastWaveT;
      this.scrollX = this.scrollAt(this.clock);
      this.engine.camera.snap(this.scrollX, 0);
      this.stage!.waves.forEach((wave, n) => {
        if (wave.t >= this.lastWaveT) this.waveFired[n] = false;
      });
    }
    this.spawnPlayer();
    this.cast.blast(this.px, this.py, 90);
    this.invulnT = 2;
  }

  private checkLevelEnd(): void {
    const over = this.clock - this.stage!.durationS;
    if (over <= 0) return;
    const left =
      this.foes.some((e) => e.active && e.type !== 'turret') || this.eshots.some((s) => s.active);
    if (!left || over > LEVEL_WAITS_S) this.endLevel();
  }

  // ----------------------------------------------------------------- render

  render(): void {
    const r = this.engine.renderer;
    const { ctx } = r;
    r.clear('#05080d');
    if (this.quakeT > 0) {
      const reach = Math.min(7, this.quakeSize * (this.quakeT / this.quakeS));
      const step = (v: number) => Math.round(v * DISPLAY_SCALE) / DISPLAY_SCALE;
      ctx.translate(
        step(Math.sin(this.animT * 97) * reach * 0.6),
        step(Math.cos(this.animT * 83) * reach),
      );
    }
    const cam = Math.round(this.scrollX * DISPLAY_SCALE) / DISPLAY_SCALE;
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    this.drawBackdrop(ctx);
    if (this.litT > 0) this.drawLit(ctx);
    ctx.restore();
    this.drawHaze(ctx);
    ctx.save();
    ctx.translate(-cam, 0);
    this.drawStrikes(ctx);
    // Behind the rock they are set into.
    for (const e of this.foes) if (e.active && e.type === 'turret') this.drawGun(ctx, e);
    ctx.restore();
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    drawStrip(ctx, this.cave, cam, W, { loops: this.isBoss(), bare: this.bare });
    ctx.restore();
    ctx.save();
    ctx.translate(-cam, 0);
    this.drawWorld(ctx);
    if (this.phase !== 'cards' || this.hud.lives >= 0) this.drawPlayer(ctx);
    ctx.restore();
    this.bonus?.draw(r, LEVELS.length);
  }

  /** The far view goes by at a pace that shows all of it once a level; under
   * the boss fight it runs on into its own mirror image and back. */
  private drawBackdrop(ctx: CanvasRenderingContext2D): void {
    const far = this.art.backdrops[this.place];
    if (!far) return;
    const long = far.width / 2;
    if (this.isBoss()) {
      drawStrip(ctx, far, this.scrollX * 0.22, W, { loops: true });
      return;
    }
    const part = clamp(this.scrollX / Math.max(1, this.walls.width - W), 0, 1);
    const spare = Math.max(0, long - W - STRIP_BLEED * 2);
    const from = STRIP_BLEED + part * spare;
    drawStrip(ctx, far, from, W);
  }

  /** Thin mist blown past between the far view and the cave. */
  private drawHaze(ctx: CanvasRenderingContext2D): void {
    const strength = this.stage?.cloud ?? 0;
    if (!strength || !this.cast.has('wisp0')) return;
    const { w } = this.cast.size('wisp0');
    const flown = this.scrollX * 0.6 + this.animT * 12;
    const span = W + w * 5;
    ctx.save();
    for (let n = 0; n < 4; n++) {
      const gone = flown + (n * span) / 4;
      const lap = Math.floor(gone / span);
      const grow = 2 + ((n * 7 + lap * 3) % 5) * 0.3;
      const y = 60 + (((n * 197 + lap * 131) % 100) / 100) * (H - 120);
      ctx.globalAlpha = strength * (0.6 + ((n + lap) % 3) * 0.12);
      this.cast.draw(ctx, `wisp${(n + lap) % 2}`, W + w * 2.5 - (gone % span), y, 0, grow, grow);
    }
    ctx.restore();
  }

  /** Lightning lights up what lies behind the cave, which stands dark before
   * it. Light added to the view: a blend that looks at what is under it, such as
   * soft light, takes a Pi 3 a tenth of a second a frame. */
  private drawLit(ctx: CanvasRenderingContext2D): void {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = this.litT * 0.8;
    if (this.art.backdrops[this.place]) this.drawBackdrop(ctx);
    else {
      ctx.fillStyle = '#4a6480';
      ctx.fillRect(-STRIP_BLEED, -STRIP_BLEED, W + STRIP_BLEED * 2, H + STRIP_BLEED * 2);
    }
    ctx.restore();
  }

  private ring(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    radius: number,
    colour: string,
    width: number,
    alpha: number,
  ): void {
    ctx.save();
    ctx.strokeStyle = colour;
    ctx.lineWidth = width;
    ctx.globalAlpha = clamp(alpha, 0, 1);
    ctx.beginPath();
    ctx.arc(x, y, Math.max(1, radius), 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  /** Marked between floor and roof, then the burst. The rock, drawn over it,
   * is where it comes from and where it ends. */
  private drawStrikes(ctx: CanvasRenderingContext2D): void {
    for (const strike of this.strikes?.strikes ?? []) {
      const x = strike.x + this.scrollX;
      if (!strike.struck) {
        const part = strike.t / STRIKE_WARN_S;
        const beat = (Math.sin(strike.t * (10 + part * 26)) + 1) / 2;
        ctx.save();
        ctx.fillStyle = this.cast.art.glow.enemy;
        ctx.globalAlpha = 0.1 + part * 0.12 + beat * 0.08;
        ctx.fillRect(x - STRIKE_HALF, -STRIP_BLEED, STRIKE_HALF * 2, H + STRIP_BLEED * 2);
        ctx.globalAlpha = 0.35 + part * 0.45;
        for (const side of [-1, 1])
          ctx.fillRect(
            x + side * STRIKE_HALF * (1.6 - part * 0.6) - 0.5,
            -STRIP_BLEED,
            1,
            H + STRIP_BLEED * 2,
          );
        ctx.restore();
        continue;
      }
      const left = 1 - (strike.t - STRIKE_WARN_S) / STRIKE_S;
      const look = (strike.look + (left > 0.6 ? 0 : 1)) % 3;
      if (!this.cast.has(`strike${look}`)) continue;
      ctx.save();
      ctx.globalAlpha = left > 0.55 ? 1 : Math.max(0, left / 0.55);
      this.cast.draw(ctx, `strike${look}`, x, H / 2, 0, strike.look % 2 ? 1 : -1, 1.05);
      ctx.restore();
    }
  }

  private drawGun(ctx: CanvasRenderingContext2D, e: Foe): void {
    const up = e.side === 'floor';
    this.cast.draw(ctx, 'turret', e.x, e.y, e.slope, 1, up ? 1 : -1, hitWhite(e.flashT));
    this.drawFoeWarning(ctx, e);
  }

  /** A light at its muzzle before it fires. */
  private drawFoeWarning(ctx: CanvasRenderingContext2D, e: Foe): void {
    if (e.fireRate <= 0 || (e.type !== 'turret' && e.path === 'hold' && e.state !== HOLD)) return;
    const every = 1 / e.fireRate;
    const warnS = Math.min(0.26, every * 0.4);
    const part = clamp((e.fireT - (every - warnS)) / Math.max(0.01, warnS), 0, 1);
    if (part <= 0) return;
    const { x, y } = this.foeMuzzle(e);
    this.cast.glow(ctx, 'enemy', x, y, 5 + part * 12, 0.3 + part * 0.7);
  }

  /** Everything painted in front of the cave but the player. */
  private drawWorld(ctx: CanvasRenderingContext2D): void {
    const { cast } = this;
    this.drawMines(ctx);
    for (const p of this.picks) {
      if (!p.active) continue;
      cast.glow(ctx, 'player', p.x, p.y, 24 * (1 + Math.sin(p.t * 5) * 0.05), 0.4);
      cast.draw(ctx, p.type, p.x, p.y);
    }
    for (const p of this.pshots) {
      if (!p.active) continue;
      if (p.pierce) {
        cast.glow(ctx, 'player', p.x - 6, p.y, 26, 0.6);
        cast.draw(ctx, 'wave', p.x, p.y, ALONG);
      } else {
        const turn = Math.atan2(p.vy, p.vx - this.scroll()) + ALONG;
        cast.draw(ctx, p.vy !== 0 ? 'drop' : 'bolt', p.x, p.y, turn);
      }
    }
    for (const e of this.foes) {
      if (!e.active || e.type === 'turret') continue;
      if (e.type === 'lancer') this.drawLance(ctx, e);
      const turn =
        e.state === HOMING ? hshooterEnemyTravelRotation(e.vx - this.scroll() * 0.5, e.vy) : e.tilt;
      cast.draw(ctx, e.type, e.x, e.y, turn, 1, 1, hitWhite(e.flashT));
      this.drawFoeWarning(ctx, e);
    }
    this.drawBoss(ctx);
    cast.drawBlasts(ctx);
    for (const s of this.eshots) {
      if (!s.active) continue;
      const beat = 1 + Math.sin(s.t * 22) * 0.07;
      cast.draw(ctx, s.dmg > 1 ? 'heavy' : 'shot', s.x, s.y, 0, beat, beat);
    }
  }

  private drawMines(ctx: CanvasRenderingContext2D): void {
    const { cast } = this;
    for (const mine of this.mines.mines) {
      if (!mine.active) continue;
      const lit = mine.fuse !== Infinity && !mine.shot;
      const part = lit ? 1 - mine.fuse / MINE_FUSE_S : 0;
      const beat = (Math.sin(mine.t * (lit ? 34 : 4)) + 1) / 2;
      const { x, y } = mine;
      cast.glow(ctx, 'enemy', x, y, 20 + part * 14, (lit ? 0.6 : 0.45) + beat * (lit ? 0.4 : 0.2));
      const white = mine.flashT > 0 ? hitWhite(mine.flashT) : beat * part * 0.7;
      // A pale rim: a mine is dark, and so is a cave.
      ctx.save();
      ctx.globalAlpha = 0.55;
      cast.draw(ctx, 'mine', x, y, mine.t * 0.6, 1.13, 1.13, 1);
      ctx.restore();
      cast.draw(ctx, 'mine', x, y, mine.t * 0.6, 1, 1, white);
      if (lit) this.ring(ctx, x, y, 30 - part * 14, '#ffe4f4', 1.5, 0.4 + part * 0.5);
    }
  }

  /** A lancer's thin line as it warns, then its beam, as far as the rock. */
  private drawLance(ctx: CanvasRenderingContext2D, e: Foe): void {
    if (e.state !== LANCING) return;
    const { step, part } = lanceStep(e.workT);
    if (step === 'rest' || step === 'done') return;
    const { cast } = this;
    const colour = cast.art.glow.enemy;
    const from = e.x - cast.size('lancer').w * 0.34;
    const long = this.walls.clearLeft(from, e.y, from - this.scrollX + STRIP_BLEED);
    ctx.save();
    ctx.fillStyle = colour;
    if (step !== 'fire') {
      const beat = (Math.sin(this.animT * 40) + 1) / 2;
      const warns = step === 'warn';
      ctx.globalAlpha = warns ? 0.45 + beat * 0.4 : 0.12 + part * 0.2;
      ctx.fillRect(from - long, e.y - (warns ? 1 : 0.5), long, warns ? 2 : 1);
      ctx.restore();
      if (warns) cast.glow(ctx, 'enemy', from + 6, e.y, 8 + part * 16, 0.5 + part * 0.5);
      return;
    }
    // Opens at once, holds, and thins out over its last third.
    const wide = Math.min(1, part * 9, (1 - part) * 3);
    const beat = 1 + Math.sin(this.animT * 70) * 0.08;
    for (const [half, fill, alpha] of [
      [LANCE.half * 2.1, colour, 0.22],
      [LANCE.half * 1.35, colour, 0.55],
      [LANCE.half * 0.62, '#fff2fa', 0.95],
    ] as const) {
      const h = half * wide * beat;
      ctx.globalAlpha = alpha;
      ctx.fillStyle = fill;
      ctx.fillRect(from - long, e.y - h, long + 6, h * 2);
    }
    ctx.restore();
    cast.glow(ctx, 'enemy', from + 4, e.y, 22 * wide, 1);
    // Where it eats into the rock.
    if (from - long > this.scrollX) {
      const flare = 24 + Math.sin(this.animT * 53) * 4;
      cast.glow(ctx, 'enemy', from - long, e.y, flare * wide, 1);
    }
  }

  private drawBoss(ctx: CanvasRenderingContext2D): void {
    const b = this.boss;
    if (!b || !(b.active || this.defeatT > BOSS_FINALE_S - 0.12)) return;
    const { cast } = this;
    const { phases } = this.spec.boss;
    const pictures = cast.art.boss.stages.length;
    const stage = b.active ? bossStage(b.phaseIx, phases.length, pictures) : pictures - 1;
    const dying = b.active ? 0 : 1 - this.defeatT / BOSS_DEFEAT_S;
    const { core } = cast.boss;
    ctx.save();
    if (dying > 0) {
      ctx.translate(b.x, b.y);
      ctx.rotate(-dying * 0.16);
      ctx.translate(-b.x, -b.y);
    }
    cast.drawBoss(ctx, stage, b.x, b.y, b.active && b.flashT > 0 ? 0.22 : 0);
    if (b.active) {
      const beat = (Math.sin(this.animT * 4) + 1) / 2;
      cast.glow(ctx, 'enemy', b.x + core.x, b.y + core.y, 16 + beat * 4, 0.4);
    }
    ctx.restore();
    if (!b.active) return;
    if (b.entranceT >= BOSS_ENTRANCE_S) this.drawBossWarning(ctx, b);
    for (const pod of this.pods) {
      if (!pod.alive) continue;
      const x = b.x + pod.ox;
      const y = b.y + pod.oy;
      cast.draw(ctx, 'pod', x, y, 0, 1, 1, hitWhite(pod.flashT));
      const part = clamp((pod.fireT - (POD_FIRE_INTERVAL - 0.28)) / 0.28, 0, 1);
      if (part > 0) cast.glow(ctx, 'enemy', x - 10, y, 8 + part * 14, part);
    }
  }

  private drawBossWarning(ctx: CanvasRenderingContext2D, b: Boss): void {
    const phase = this.spec.boss.phases[b.phaseIx];
    if (!b.warned || !phase) return;
    const part = hshooterBossTelegraphProgress(b.fireT, phase.pattern, phase.fireIntervalMs);
    if (part <= 0) return;
    const { x, y } = this.bossMuzzle(b);
    const colour = this.cast.art.glow.enemy;
    const alpha = 0.45 + part * 0.5;
    const line = (angle: number, long: number, width: number) => {
      ctx.save();
      ctx.strokeStyle = colour;
      ctx.lineWidth = width;
      ctx.globalAlpha = alpha;
      ctx.setLineDash([6, 5]);
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + Math.cos(angle) * long, y + Math.sin(angle) * long);
      ctx.stroke();
      ctx.restore();
    };
    if (phase.pattern === 'walls') {
      this.drawWayThrough(ctx, this.scrollX, x, b.gapY, b.gapY + 64, part);
    } else this.cast.glow(ctx, 'enemy', x, y, 8 + part * 22, alpha);
    if (phase.pattern === 'fan')
      for (const off of [-Math.PI / 6, 0, Math.PI / 6]) line(b.aim + off, 170, off === 0 ? 2 : 1);
    if (phase.pattern === 'spiral') line(b.aim, 40, 2);
    if (phase.pattern === 'aimed') {
      const at = { x: b.targetX + this.scrollX, y: b.targetY };
      line(Math.atan2(at.y - y, at.x - x), Math.hypot(at.x - x, at.y - y), 1);
      this.ring(ctx, at.x, at.y, 20 - part * 8, colour, 1.5, alpha);
    }
  }

  /** Where the row of shots that is coming leaves a way through: its upper and
   * lower edge, and arrows that run along between them. */
  private drawWayThrough(
    ctx: CanvasRenderingContext2D,
    left: number,
    right: number,
    top: number,
    bottom: number,
    part: number,
  ): void {
    const { edge, arrow } = this.wayMarks;
    const long = Math.min(edge.width, Math.round((right - left) * DISPLAY_SCALE));
    if (long <= 0) return;
    const tall = edge.height / DISPLAY_SCALE;
    const side = arrow.width / DISPLAY_SCALE;
    const run = (this.animT * 60) % 44;
    ctx.save();
    ctx.globalAlpha = 0.35 + part * 0.65;
    for (const y of [top, bottom])
      ctx.drawImage(edge, 0, 0, long, edge.height, left, y - tall / 2, long / DISPLAY_SCALE, tall);
    for (let n = 0; n < 3; n++)
      ctx.drawImage(arrow, left + 150 + n * 44 + run, (top + bottom - side) / 2, side, side);
    ctx.restore();
  }

  private drawPlayer(ctx: CanvasRenderingContext2D): void {
    const { cast, ship } = this;
    const bob = Math.sin(this.animT * 2.1) * 0.7;
    const y = this.py + bob;
    if (this.invulnT <= 0 || Math.floor(this.animT * 12) % 2 === 0) {
      const hard = this.fast || this.phase === 'leaving';
      const stern = this.at(ship.stern);
      const flame = cast.size('flame');
      const beat = (Math.sin(this.animT * (hard ? 34 : 24)) + 1) * 0.5;
      const long = (hard ? 0.95 : 0.66) + beat * 0.2;
      // As thick as the ship is, whatever size it is drawn.
      const thick = (ship.h * 0.42) / flame.w;
      cast.draw(
        ctx,
        'flame',
        stern.x + 3 - (flame.h * long * thick) / 2,
        stern.y + bob,
        ALONG + this.tilt,
        thick,
        long * thick,
      );
      if (this.shieldUp) {
        const breath = (Math.sin(this.animT * 4.5) + 1) / 2;
        cast.glow(ctx, 'player', this.px, y, ship.w * 0.6 + breath * 4, 0.45);
        for (const [grow, alpha] of [
          [1.24 + breath * 0.04, 0.22],
          [1.15 + breath * 0.02, 0.4],
          [1.07, 0.85],
        ] as const) {
          ctx.save();
          ctx.globalAlpha = alpha;
          ship.draw(ctx, this.px, y, this.tilt, 'light', grow);
          ctx.restore();
        }
      }
      ship.draw(ctx, this.px, y, this.tilt);
      if (this.hitT > 0) {
        ctx.save();
        ctx.globalAlpha = (this.hitT / 0.35) * 0.7;
        ship.draw(ctx, this.px, y, this.tilt, 'white');
        ctx.restore();
      }
      if (this.chargeT > 0.15) {
        const nose = this.at(ship.nose);
        const part = Math.min(1, this.chargeT / CHARGE_TIME);
        const beats = this.chargeReady ? Math.sin(this.animT * 24) * 3 : 0;
        cast.glow(ctx, 'player', nose.x + 2, nose.y + bob, 6 + part * 18 + beats, 0.95);
      }
    }
    if (this.bombFlashT <= 0) return;
    const part = 1 - this.bombFlashT / 0.45;
    const radius = 18 + part * Math.hypot(W, H);
    this.ring(ctx, this.px, this.py, radius, '#ffffff', part < 0.2 ? 6 : 3, 0.9 * (1 - part));
    ctx.fillStyle = `rgba(255, 255, 255, ${Math.max(0, 0.16 - part * 0.16)})`;
    ctx.fillRect(this.scrollX - STRIP_BLEED, 0, W + STRIP_BLEED * 2, H);
  }
}

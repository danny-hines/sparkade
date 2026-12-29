// V2 vertical shooter cast: the painted enemies, pickups, shots, blasts and
// boss, and how they are drawn. Craft lean into their turns and throw a shadow
// on the ground far below, so they stand clear of a painted world.
import { ROLL_FRAMES, type ShooterRollSheet } from './flight';
import type { ShooterFlyover } from './flyover';

export interface CastFrame {
  x: number;
  y: number;
  w: number;
  h: number;
}

export const CAST_CRAFT = ['popcorn', 'weaver', 'tank', 'turret', 'kamikaze', 'pod'] as const;
/** What later levels bring (see stages.ts); a cast may do without them. */
export const CAST_LATER = ['minelayer', 'lancer', 'mine'] as const;
export const CAST_THINGS = [
  ...CAST_CRAFT,
  'spread',
  'rapid',
  'shield',
  'bomb',
  'missile',
  'bolt',
  'drop',
  'wave',
  'shot',
  'heavy',
  'flame',
] as const;
/** What a shard can be a piece of. */
export type CastWreck = (typeof CAST_CRAFT)[number] | (typeof CAST_LATER)[number] | 'boss';
export type CastThing = (typeof CAST_THINGS)[number] | (typeof CAST_LATER)[number];
const BLAST_FRAMES = 8;

export interface ShooterCastArt {
  /** One picture holding every frame; frames are in its pixels, drawn at
   * `scale` pixels to a world unit. A frame called `level2/tank` stands in for
   * `tank` in that level. */
  atlas: CanvasImageSource & { width: number; height: number };
  frames: Readonly<Record<string, CastFrame>>;
  /** The light of enemy shots and of the player's. */
  glow: { enemy: string; player: string };
  boss: {
    /** Whole first, then more and more broken; all of one size and place. */
    stages: readonly CanvasImageSource[];
    w: number;
    h: number;
    core: { x: number; y: number };
  };
  /** Flown over for as long as the boss fight lasts: its end meets its start.
   * Without it the fight keeps the game's backdrop. */
  bossGround?: ShooterFlyover;
}

/** What is behind a boss's see-through picture on a card. */
const BOSS_BACK = '#2a1230';

/** The boss's core and what is round it, `size` pixels wide and high: its face on
 * the card where it speaks. `across`: how far across that square the core is;
 * a boss seen from the side has its head before it. */
export function bossFace(
  { core, w, h, stages }: ShooterCastArt['boss'],
  size: number,
  across = 0.5,
): HTMLCanvasElement {
  const side = Math.min(w, h) * 0.8;
  const from = (at: number, whole: number, share: number) =>
    Math.min(Math.max(at - side * share, 0), whole - side);
  const [made, ctx] = canvas(size, size);
  ctx.fillStyle = BOSS_BACK;
  ctx.fillRect(0, 0, size, size);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  const at = [from(core.x, w, across), from(core.y, h, 0.5)] as const;
  ctx.drawImage(stages[0]!, ...at, side, side, 0, 0, size, size);
  return made;
}

/** The boss picture for the phase it is in, of `phases`. */
export function bossStage(phase: number, phases: number, stages: number): number {
  if (phases <= 1 || stages <= 1) return 0;
  return Math.min(stages - 1, Math.round((phase / (phases - 1)) * (stages - 1)));
}

/** How far to spread a formation made for 32-unit craft so these ones, `w` by
 * `h` units, do not overlap; never wider than `room`. */
export function castFormationSpread(
  w: number,
  h: number,
  width: number,
  room: number,
): { x: number; y: number } {
  const x = Math.max(1, (w + 8) / 32);
  return {
    x: width > 0 ? Math.max(1, Math.min(x, room / width)) : x,
    y: Math.max(1, (h + 8) / 36),
  };
}

/** A picture's solid parts as a coarse grid, for hits that follow its outline. */
export class SolidGrid {
  constructor(
    private cells: Uint8Array,
    readonly cols: number,
    readonly rows: number,
    /** World units to a cell. */
    readonly cell: number,
  ) {}

  /** Whether the point, in units from the picture's middle, is on the picture. */
  at(dx: number, dy: number): boolean {
    const col = Math.floor(dx / this.cell + this.cols / 2);
    const row = Math.floor(dy / this.cell + this.rows / 2);
    if (col < 0 || row < 0 || col >= this.cols || row >= this.rows) return false;
    return this.cells[row * this.cols + col] === 1;
  }

  static fromAlpha(rgba: Uint8ClampedArray, cols: number, rows: number, cell: number): SolidGrid {
    return new SolidGrid(
      Uint8Array.from({ length: cols * rows }, (_, n) => (rgba[n * 4 + 3]! > 110 ? 1 : 0)),
      cols,
      rows,
      cell,
    );
  }
}

interface Blast {
  t: number;
  life: number;
  x: number;
  y: number;
  size: number;
  turn: number;
  /** Pieces of `of` still to fly out of it. */
  bits: number;
  of: CastWreck;
}

/** A piece of a broken craft, tumbling down and away. */
interface Shard {
  t: number;
  life: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  turn: number;
  spin: number;
  size: number;
  row: number;
  col: number;
}

interface Spark {
  t: number;
  x: number;
  y: number;
}
/** Seconds into a blast that the pieces fly. */
const BITS_AT = 0.05;
const MAX_SHARDS = 40;
/** Pieces cut from each craft, and the pixels one is kept at. */
const SHARD_CUTS = 4;
const SHARD_PX = 40;
const SPARK_S = 0.12;

/** Whether a frame is a craft (or a mine), and so drawn at the game's own size. */
const isCraft = (name: string) =>
  name.includes('/') || [...CAST_CRAFT, ...CAST_LATER].some((craft) => craft === name);

/** The cast with its craft drawn `size` times as large. Shots, pickups, blasts
 * and the boss stay as they are. */
export function resizeCast(art: ShooterCastArt, size: number): ShooterCastArt {
  if (size === 1) return art;
  // Enlarged craft would run into their neighbours: they get a row of their own.
  const names = Object.keys(art.frames).filter(isCraft);
  const { width } = art.atlas;
  const frames: Record<string, CastFrame> = { ...art.frames };
  let x = 2;
  let y = art.atlas.height + 2;
  let row = 0;
  for (const name of names) {
    const from = art.frames[name]!;
    const w = Math.max(2, Math.round((from.w * size) / 2) * 2);
    const h = Math.max(2, Math.round((from.h * size) / 2) * 2);
    if (x + w + 2 > width) {
      x = 2;
      y += row + 2;
      row = 0;
    }
    frames[name] = { x, y, w, h };
    x += w + 2;
    row = Math.max(row, h);
  }
  const [atlas, ctx] = canvas(width, y + row + 2);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(art.atlas, 0, 0);
  for (const name of names) {
    const from = art.frames[name]!;
    const to = frames[name]!;
    ctx.drawImage(art.atlas, from.x, from.y, from.w, from.h, to.x, to.y, to.w, to.h);
    ctx.clearRect(from.x, from.y, from.w, from.h);
  }
  return { ...art, atlas, frames };
}

/** The ship's sheet drawn `size` times as large. */
export function resizeRoll(sheet: ShooterRollSheet, size: number): ShooterRollSheet {
  if (size === 1) return sheet;
  const w = Math.round((sheet.frameWidth * size) / 2) * 2;
  const h = Math.round((sheet.frameHeight * size) / 2) * 2;
  const [image, ctx] = canvas(w * ROLL_FRAMES, h);
  ctx.imageSmoothingQuality = 'high';
  for (let n = 0; n < ROLL_FRAMES; n++)
    ctx.drawImage(
      sheet.image,
      n * sheet.frameWidth,
      0,
      sheet.frameWidth,
      sheet.frameHeight,
      n * w,
      0,
      w,
      h,
    );
  return { image, frameWidth: w, frameHeight: h };
}

function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const made = document.createElement('canvas');
  made.width = Math.max(1, Math.round(w));
  made.height = Math.max(1, Math.round(h));
  const ctx = made.getContext('2d');
  if (!ctx) throw new Error('No canvas for the shooter cast');
  ctx.imageSmoothingEnabled = true;
  return [made, ctx];
}

/** `image` in one flat colour, `shrink` times smaller. */
export function flatCopy(
  image: CanvasImageSource,
  w: number,
  h: number,
  shrink: number,
  colour: string,
): HTMLCanvasElement {
  const [made, ctx] = canvas(w / shrink, h / shrink);
  ctx.drawImage(image, 0, 0, made.width, made.height);
  ctx.globalCompositeOperation = 'source-in';
  ctx.fillStyle = colour;
  ctx.fillRect(0, 0, made.width, made.height);
  return made;
}

function glowPicture(colour: string): HTMLCanvasElement {
  const [made, ctx] = canvas(64, 64);
  const fade = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  fade.addColorStop(0, '#ffffff');
  fade.addColorStop(0.22, colour);
  fade.addColorStop(1, `${colour}00`);
  ctx.fillStyle = fade;
  ctx.fillRect(0, 0, 64, 64);
  return made;
}

/** Where a shadow falls from a craft at the enemies' height. */
export const SHADOW = { dx: 13, dy: 20, alpha: 0.38, size: 0.82, shrink: 6 } as const;

export class ShooterCast {
  private shadows: HTMLCanvasElement;
  private whites: HTMLCanvasElement;
  private bossShadow: HTMLCanvasElement;
  private bossWhites: HTMLCanvasElement[];
  private glows: { enemy: HTMLCanvasElement; player: HTMLCanvasElement };
  private blasts: Blast[] = [];
  private sparks: Spark[] = [];
  private shards: Shard[] = [];
  private shardSheet: HTMLCanvasElement;
  private dice = 1;
  /** The level whose own craft are flying, if it has any. */
  fleet = '';
  private wrecks: string[];
  readonly solid: SolidGrid;
  /** The boss in world units; the core is measured from its middle. */
  readonly boss: { w: number; h: number; core: { x: number; y: number } };

  constructor(
    readonly art: ShooterCastArt,
    private scale: number,
  ) {
    for (const name of CAST_THINGS)
      if (!art.frames[name]) throw new Error(`The shooter cast has no ${name}`);
    const { atlas, boss } = art;
    this.shadows = flatCopy(atlas, atlas.width, atlas.height, SHADOW.shrink, '#01050c');
    this.whites = flatCopy(atlas, atlas.width, atlas.height, 1, '#ffffff');
    this.bossShadow = flatCopy(boss.stages[0]!, boss.w, boss.h, SHADOW.shrink * 1.5, '#01050c');
    this.bossWhites = boss.stages.map((stage) => flatCopy(stage, boss.w, boss.h, 2, '#ffffff'));
    this.wrecks = Object.keys(art.frames).filter(isCraft);
    this.shardSheet = this.cutShards();
    this.glows = { enemy: glowPicture(art.glow.enemy), player: glowPicture(art.glow.player) };
    this.boss = {
      w: boss.w / scale,
      h: boss.h / scale,
      core: { x: (boss.core.x - boss.w / 2) / scale, y: (boss.core.y - boss.h / 2) / scale },
    };
    const cell = 6;
    const cols = Math.round(this.boss.w / cell);
    const rows = Math.round(this.boss.h / cell);
    const [, ctx] = canvas(cols, rows);
    ctx.drawImage(boss.stages[0]!, 0, 0, cols, rows);
    this.solid = SolidGrid.fromAlpha(ctx.getImageData(0, 0, cols, rows).data, cols, rows, cell);
  }

  /** Rough-edged pieces of every craft, a row each, the boss last. */
  private cutShards(): HTMLCanvasElement {
    const [made, ctx] = canvas(SHARD_CUTS * SHARD_PX, (this.wrecks.length + 1) * SHARD_PX);
    const { atlas, frames, boss } = this.art;
    const last = boss.stages[boss.stages.length - 1]!;
    const cut = (row: number, image: CanvasImageSource, f: CastFrame, share: number) => {
      const side = Math.min(f.w, f.h) * share;
      for (let col = 0; col < SHARD_CUTS; col++) {
        const cx = f.x + f.w / 2 + (col % 2 ? 1 : -1) * f.w * 0.16;
        const cy = f.y + f.h / 2 + (col < 2 ? -1 : 1) * f.h * 0.16;
        const left = col * SHARD_PX;
        const top = row * SHARD_PX;
        ctx.save();
        ctx.beginPath();
        for (let k = 0; k < 5; k++) {
          const angle = ((k + col * 0.37) / 5) * Math.PI * 2;
          const reach = SHARD_PX * (0.28 + 0.2 * this.random());
          const x = left + SHARD_PX / 2 + Math.cos(angle) * reach;
          const y = top + SHARD_PX / 2 + Math.sin(angle) * reach;
          if (k) ctx.lineTo(x, y);
          else ctx.moveTo(x, y);
        }
        ctx.closePath();
        ctx.clip();
        ctx.drawImage(
          image,
          cx - side / 2,
          cy - side / 2,
          side,
          side,
          left,
          top,
          SHARD_PX,
          SHARD_PX,
        );
        ctx.restore();
      }
    };
    for (const [row, name] of this.wrecks.entries()) cut(row, atlas, frames[name]!, 0.5);
    cut(this.wrecks.length, last, { x: 0, y: 0, w: boss.w, h: boss.h }, 0.2);
    return made;
  }

  /** Looks only: the game's own dice are left alone. */
  private random(): number {
    this.dice = (this.dice * 16807) % 2147483647;
    return this.dice / 2147483647;
  }

  private shed({ x, y, size, bits, of }: Blast): void {
    const craft = of === 'boss' ? -1 : this.wrecks.indexOf(this.key(of));
    const row = craft < 0 ? this.wrecks.length : craft;
    const large = of === 'boss' ? 32 : Math.min(this.size(of).w, this.size(of).h) * 0.6;
    for (let n = 0; n < bits; n++) {
      if (this.shards.length >= MAX_SHARDS) this.shards.shift();
      const angle = ((n + this.random()) / bits) * Math.PI * 2;
      const speed = 40 + this.random() * 60 + size * 0.35;
      this.shards.push({
        t: 0,
        life: 0.55 + this.random() * 0.45,
        x: x + Math.cos(angle) * size * 0.12,
        y: y + Math.sin(angle) * size * 0.12,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed + 20,
        turn: angle,
        spin: (this.random() - 0.5) * 16,
        size: large * (0.7 + this.random() * 0.7),
        row,
        col: n % SHARD_CUTS,
      });
    }
  }

  /** Whether this game was painted a thing that not every game has. */
  has(name: string): boolean {
    return this.art.frames[this.key(name)] !== undefined;
  }

  private key(name: string): string {
    const own = `${this.fleet}/${name}`;
    return this.art.frames[own] ? own : name;
  }

  /** Drawn size in world units. */
  size(name: string): { w: number; h: number } {
    const frame = this.art.frames[this.key(name)]!;
    return { w: frame.w / this.scale, h: frame.h / this.scale };
  }

  /** What a shot must touch: the body, not the wing tips. */
  hit(name: string): { w: number; h: number } {
    const { w, h } = this.size(name);
    return { w: w * 0.66, h: h * 0.66 };
  }

  /** Draws a thing centred on (x, y), turned by `turn` radians, its width and
   * height multiplied by `wide` and `tall`; `white` (0 to 1) is a hit's flash. */
  draw(
    ctx: CanvasRenderingContext2D,
    name: string,
    x: number,
    y: number,
    turn = 0,
    wide = 1,
    tall = 1,
    white = 0,
  ): void {
    const frame = this.art.frames[this.key(name)]!;
    const w = frame.w / this.scale;
    const h = frame.h / this.scale;
    const still = turn === 0 && wide === 1 && tall === 1;
    const px = Math.round(x * this.scale) / this.scale;
    const py = Math.round(y * this.scale) / this.scale;
    ctx.save();
    ctx.imageSmoothingEnabled = !still;
    ctx.translate(px, py);
    if (turn) ctx.rotate(turn);
    if (wide !== 1 || tall !== 1) ctx.scale(wide, tall);
    ctx.drawImage(this.art.atlas, frame.x, frame.y, frame.w, frame.h, -w / 2, -h / 2, w, h);
    if (white > 0) {
      ctx.globalAlpha *= white;
      ctx.drawImage(this.whites, frame.x, frame.y, frame.w, frame.h, -w / 2, -h / 2, w, h);
    }
    ctx.restore();
  }

  shadow(ctx: CanvasRenderingContext2D, name: CastThing, x: number, y: number, turn = 0): void {
    const { x: fx, y: fy, w: fw, h: fh } = this.art.frames[this.key(name)]!;
    const w = (fw / this.scale) * SHADOW.size;
    const h = (fh / this.scale) * SHADOW.size;
    const s = SHADOW.shrink;
    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.globalAlpha *= SHADOW.alpha;
    ctx.translate(x + SHADOW.dx, y + SHADOW.dy);
    if (turn) ctx.rotate(turn);
    ctx.drawImage(this.shadows, fx / s, fy / s, fw / s, fh / s, -w / 2, -h / 2, w, h);
    ctx.restore();
  }

  glow(
    ctx: CanvasRenderingContext2D,
    side: 'enemy' | 'player',
    x: number,
    y: number,
    radius: number,
    alpha: number,
  ): void {
    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.globalAlpha *= Math.max(0, Math.min(1, alpha));
    ctx.drawImage(this.glows[side], x - radius, y - radius, radius * 2, radius * 2);
    ctx.restore();
  }

  drawBossShadow(ctx: CanvasRenderingContext2D, x: number, y: number, alpha = 1): void {
    const w = this.boss.w * 0.9;
    const h = this.boss.h * 0.9;
    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.globalAlpha *= SHADOW.alpha * alpha;
    ctx.drawImage(this.bossShadow, x + 20 - w / 2, y + 30 - h / 2, w, h);
    ctx.restore();
  }

  /** Draws the boss in its context's own turn and size, centred on (x, y). */
  drawBoss(
    ctx: CanvasRenderingContext2D,
    stage: number,
    x: number,
    y: number,
    white: number,
  ): void {
    const { w, h } = this.boss;
    const px = Math.round(x * this.scale) / this.scale - w / 2;
    const py = Math.round(y * this.scale) / this.scale - h / 2;
    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(this.art.boss.stages[stage]!, px, py, w, h);
    if (white > 0) {
      ctx.globalAlpha *= white;
      ctx.drawImage(this.bossWhites[stage]!, px, py, w, h);
    }
    ctx.restore();
  }

  /** A blast `size` units wide, `delay` seconds from now, that throws `bits`
   * pieces of the thing that broke. */
  blast(x: number, y: number, size: number, delay = 0, bits = 0, of: CastWreck = 'boss'): void {
    if (this.blasts.length >= 32) this.blasts.shift();
    this.blasts.push({
      t: -delay,
      life: 0.34 + size / 420,
      x,
      y,
      size,
      // The same eight pictures, turned, so blasts side by side differ.
      turn: ((x * 7 + y * 13) % 6.28) * (size > 60 ? 1 : 0.5),
      bits,
      of,
    });
  }

  /** A shot lands on something too big to flash. */
  spark(x: number, y: number): void {
    if (this.sparks.length >= 12) this.sparks.shift();
    this.sparks.push({ t: 0, x, y });
  }

  clearBlasts(): void {
    this.blasts.length = 0;
    this.sparks.length = 0;
    this.shards.length = 0;
  }

  step(dt: number): void {
    let kept = 0;
    for (const blast of this.blasts) {
      blast.t += dt;
      if (blast.bits > 0 && blast.t >= BITS_AT) {
        this.shed(blast);
        blast.bits = 0;
      }
      if (blast.t < blast.life) this.blasts[kept++] = blast;
    }
    this.blasts.length = kept;
    for (const shard of this.shards) {
      shard.t += dt;
      shard.x += shard.vx * dt;
      shard.y += shard.vy * dt;
      shard.vx *= 1 - dt * 1.2;
      shard.vy *= 1 - dt * 1.2;
    }
    this.shards = this.shards.filter((shard) => shard.t < shard.life);
    for (const spark of this.sparks) spark.t += dt;
    this.sparks = this.sparks.filter((spark) => spark.t < SPARK_S);
  }

  drawBlasts(ctx: CanvasRenderingContext2D): void {
    for (const shard of this.shards) {
      const left = 1 - shard.t / shard.life;
      // Smaller as it falls toward the ground.
      const size = shard.size * (0.45 + left * 0.55);
      ctx.save();
      ctx.imageSmoothingEnabled = true;
      ctx.globalAlpha *= Math.min(1, left * 3);
      ctx.translate(shard.x, shard.y);
      ctx.rotate(shard.turn + shard.spin * shard.t);
      ctx.drawImage(
        this.shardSheet,
        shard.col * SHARD_PX,
        shard.row * SHARD_PX,
        SHARD_PX,
        SHARD_PX,
        -size / 2,
        -size / 2,
        size,
        size,
      );
      ctx.restore();
    }
    for (const { t, x, y } of this.sparks)
      this.glow(ctx, 'player', x, y, 9 + (t / SPARK_S) * 9, 1 - t / SPARK_S);
    const drawn = this.art.frames['blast0'];
    if (!drawn) return;
    for (const blast of this.blasts) {
      if (blast.t < 0) continue;
      const at = blast.t / blast.life;
      const frame = Math.min(BLAST_FRAMES - 1, Math.floor(at ** 0.8 * BLAST_FRAMES));
      const size = blast.size / (drawn.w / this.scale);
      this.draw(ctx, `blast${frame}`, blast.x, blast.y, blast.turn, size, size);
    }
  }
}

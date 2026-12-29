// The level once more with coins all along the way, for a player who is through
// with it before the next one is painted (`platformer2.openEarly`). The coins lie
// where this player went, so each can be got to, whatever the level asks for:
// jumps, climbs, springs. Nobody is about, nothing hurts and nothing is scored,
// so whoever plays the finished game later has missed nothing the scores count.
import { drawText, type Renderer } from '@sparkade/engine';
import { TILE_SIZE } from '@sparkade/shared';

const GOLD = '#ffd23f';
/** How long it is said that the next level is ready, before that begins. */
const SAID_S = 2.2;
/** The level comes back out of white this fast when it is run again. */
const VEIL_S = 0.7;
/** One coin to a square of the way with sides of so many tiles. */
const APART = 2;

export interface Spot {
  /** In tiles. */
  x: number;
  y: number;
}

/** The way a player went through a level, as spots a little apart. A jump counts
 * once they have landed: one into a pit leads nowhere. */
export class Trail {
  private readonly seen = new Map<string, Spot>();
  private jump: Spot[] = [];
  /** Where they last stood on ground of the level's own. */
  safe: Spot | null = null;

  /** `x`, `y`: the middle of the player, in pixels. `stands`: the tile their feet
   * are in, when there is ground under it. */
  step(x: number, y: number, onGround: boolean, stands: Spot | null): void {
    const spot = { x: Math.floor(x / TILE_SIZE), y: Math.floor(y / TILE_SIZE) };
    const last = this.jump[this.jump.length - 1];
    if (last?.x !== spot.x || last.y !== spot.y) this.jump.push(spot);
    if (!onGround) return;
    for (const { x, y } of this.jump) {
      const square = `${Math.floor(x / APART)},${Math.floor(y / APART)}`;
      if (!this.seen.has(square)) this.seen.set(square, { x, y });
    }
    this.jump = [];
    if (stands) this.safe = stands;
  }

  /** The player is somewhere else all at once. */
  lost(): void {
    this.jump = [];
  }

  get spots(): Spot[] {
    return [...this.seen.values()];
  }
}

export class BonusRun {
  /** How many were taken. */
  count = 0;
  private ready = false;
  private readyT = 0;
  private veilT = VEIL_S;

  /** `next`: the level that is waited for, and `coming` settles when it is there
   * or is given up on. `spots`: where the coins are, every time it is run. */
  constructor(
    readonly next: number,
    coming: Promise<void>,
    readonly spots: readonly Spot[],
  ) {
    const ready = () => void (this.ready = true);
    coming.then(ready, ready);
  }

  /** The level is run from its start once more. */
  again(): void {
    this.veilT = VEIL_S;
  }

  step(dt: number): void {
    this.veilT = Math.max(0, this.veilT - dt);
    if (this.ready) this.readyT += dt;
  }

  /** The next level is there, and the player has been told. */
  get done(): boolean {
    return this.readyT > SAID_S;
  }

  /** `levels`: how many there are before the boss. `scale`: of the letters, for
   * a view of `w` by `h` that is drawn enlarged. */
  draw(
    renderer: Pick<Renderer, 'ctx' | 'textWidth'>,
    levels: number,
    { w, h, scale }: { w: number; h: number; scale: number },
  ): void {
    const { ctx } = renderer;
    if (this.veilT > 0) {
      ctx.save();
      ctx.globalAlpha = (this.veilT / VEIL_S) ** 1.5;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, w, h);
      ctx.restore();
    }
    const say = (text: string, y: number, color: string, size: number) => {
      const at = { scale: size * scale, align: 'center' } as const;
      drawText(ctx, text, w / 2 + size * scale, (y + size) * scale, '#120a20', at);
      drawText(ctx, text, w / 2, y * scale, color, at);
    };
    const next = this.next < levels ? `LEVEL ${this.next + 1}` : 'THE BOSS';
    if (this.ready) {
      const said = `${next} IS READY`;
      ctx.save();
      ctx.fillStyle = 'rgba(8,10,24,0.72)';
      ctx.fillRect(0, 104 * scale, w, 46 * scale);
      ctx.restore();
      say(said, 116, GOLD, renderer.textWidth(said, 3 * scale) > w - 32 * scale ? 2 : 3);
      return;
    }
    // Below the strip with the score. What there is to take looks different in
    // every game, so it is not called coins.
    say('BONUS RUN', 52, GOLD, 2);
    say(`${next} IS STILL BEING PAINTED`, 72, '#ffffff', 1);
    say(`${this.count} PICKED UP`, 86, GOLD, 1);
  }
}

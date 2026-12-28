// Waves for the pleasure of it, for a player who is through with a level before
// the next one is made (`shooter2.openEarly`, `hshooter2.openEarly`): the place
// they have just flown, once more, with the level's own craft, which do not
// shoot. Nothing can be lost and nothing is scored, so whoever plays the
// finished game later has missed nothing the scores count. Both V2 shooters fly
// them (./game.ts, ../hshooter2/game.ts).
import { drawText, type Renderer } from '@sparkade/engine';
import { INTERNAL_HEIGHT, INTERNAL_WIDTH } from '@sparkade/shared';
import type { StageWave } from './stages';

const W = INTERNAL_WIDTH;
const H = INTERNAL_HEIGHT;
const GOLD = '#ffd23f';

/** Seconds until the first formation, and from one to the next. */
const FIRST_S = 1.2;
const EVERY_S = 2.9;
/** How long it is said that the next level is ready, before that begins. */
const SAID_S = 2.2;
/** The place comes back out of white this fast when it is flown again. */
const VEIL_S = 0.7;

const FORMATIONS = [
  { enemyType: 'popcorn', count: 6, formation: 'vee', path: 'dive' },
  { enemyType: 'weaver', count: 5, formation: 'arc', path: 'sine' },
  { enemyType: 'popcorn', count: 5, formation: 'line', path: 'sweep' },
  { enemyType: 'tank', count: 1, formation: 'line', path: 'dive' },
  { enemyType: 'popcorn', count: 6, formation: 'arc', path: 'sine' },
  { enemyType: 'weaver', count: 6, formation: 'column', path: 'dive' },
] as const satisfies readonly Partial<StageWave>[];
const TOUGH = 3;

export class BonusWaves {
  /** How many were shot down. */
  count = 0;
  private ready = false;
  private readyT = 0;
  private wait = FIRST_S;
  private sent = 0;
  private veilT = VEIL_S;

  /** `next`: the level that is waited for, and `coming` settles when it is there
   * or is given up on. `bombs`: how many the player had, to be given back. */
  constructor(
    readonly next: number,
    coming: Promise<void>,
    readonly bombs: number,
  ) {
    const ready = () => void (this.ready = true);
    coming.then(ready, ready);
  }

  /** The place is flown from its start once more. */
  again(): void {
    this.veilT = VEIL_S;
  }

  /** The formation that comes now, if one does. */
  step(dt: number): StageWave | null {
    this.veilT = Math.max(0, this.veilT - dt);
    if (this.ready) {
      this.readyT += dt;
      return null;
    }
    this.wait -= dt;
    if (this.wait > 0) return null;
    this.wait += EVERY_S;
    const wave = FORMATIONS[this.sent++ % FORMATIONS.length]!;
    return { t: 0, hp: wave.enemyType === 'tank' ? TOUGH : 1, fireRate: 0, ...wave };
  }

  /** The next level is there, and the player has been told. */
  get done(): boolean {
    return this.readyT > SAID_S;
  }

  /** `levels`: how many there are before the boss. */
  draw(renderer: Pick<Renderer, 'ctx' | 'textWidth'>, levels: number): void {
    const { ctx } = renderer;
    if (this.veilT > 0) {
      ctx.save();
      ctx.globalAlpha = (this.veilT / VEIL_S) ** 1.5;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(-8, -8, W + 16, H + 16);
      ctx.restore();
    }
    const say = (text: string, y: number, color: string, scale: number) => {
      const at = { scale, align: 'center' } as const;
      drawText(ctx, text, W / 2 + scale, y + scale, '#120a20', at);
      drawText(ctx, text, W / 2, y, color, at);
    };
    const next = this.next < levels ? `LEVEL ${this.next + 1}` : 'THE BOSS';
    if (this.ready) {
      const said = `${next} IS READY`;
      ctx.save();
      ctx.fillStyle = 'rgba(8,10,24,0.72)';
      ctx.fillRect(-8, 104, W + 16, 46);
      ctx.restore();
      say(said, 116, GOLD, renderer.textWidth(said, 3) > W - 32 ? 2 : 3);
      return;
    }
    say('BONUS WAVES', 40, GOLD, 2);
    say(`${next} IS STILL BEING PAINTED`, 60, '#ffffff', 1);
    say(`${this.count} SHOT DOWN`, 74, GOLD, 1);
  }
}

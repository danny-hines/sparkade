// The monitor on the gym's wall: the tournament's fight card, filled in as the
// game is made. It is drawn into a page of its own, again only when something
// on it changes.
import { drawText, textWidth } from '@sparkade/engine';
import { MONITOR } from './layout';
import { CARD_SLOTS, type CardSlot, type GymState } from './state';

/** Canvas pixels per unit: the letters are as large as the rest of the game's. */
const PX = 2;
const W = MONITOR.w / PX;
const H = MONITOR.h / PX;
const SLOT = { x: 6, y: 15, step: 54.5, w: 50, h: 42 } as const;
/** The size a slot's arena is kept at. */
export const SLOT_ARENA = { w: SLOT.w * PX, h: SLOT.h * PX } as const;
const TAGS: Record<CardSlot, string> = {
  you: 'YOU',
  bout1: '1',
  bout2: '2',
  bout3: '3',
  boss: 'BOSS',
};
const ACCENT = '#ffb347';

/** As much of it as fits; the letters have no curly quotes and no ellipsis. */
const cut = (text: string, width: number): string => {
  const most = Math.floor(width / 8);
  const plain = text.replace(/[’‘]/g, "'").replace(/…/g, '...');
  return plain.length <= most ? plain : `${plain.slice(0, most - 2).trimEnd()}..`;
};
const clock = (seconds: number): string =>
  `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;

/** What the card says of the slot it points at. */
export function slotLine(state: GymState, slot: CardSlot): string {
  if (state.line) return state.line;
  if (slot === 'you') return state.themself ? "That's you!" : 'Your fighter: on the way';
  const { name } = state.card[slot];
  const bout = slot === 'boss' ? 'Final' : `Bout ${slot.slice(-1)}`;
  return name ? `${bout}: ${name}` : `${bout}: to be announced`;
}

export class FightCard {
  readonly page = document.createElement('canvas');
  private key = '';

  constructor(
    private readonly state: GymState,
    /** The robot the player is until their fighter is ready. */
    private readonly robot: CanvasImageSource | null,
  ) {
    this.page.width = MONITOR.w;
    this.page.height = MONITOR.h;
  }

  /** The page as it is now. */
  draw(): HTMLCanvasElement {
    const { state } = this;
    const key = [state.edition, state.pointed, state.themself, Math.floor(state.buildS)].join();
    if (key !== this.key) {
      this.key = key;
      this.redraw();
    }
    return this.page;
  }

  private redraw(): void {
    const { state } = this;
    const ctx = this.page.getContext('2d')!;
    const accent = state.accent ?? ACCENT;
    ctx.save();
    ctx.scale(PX, PX);
    ctx.fillStyle = '#0a1122';
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#16213c';
    ctx.fillRect(0, 0, W, 12);
    const time = clock(state.buildS);
    ctx.imageSmoothingEnabled = false;
    drawText(ctx, cut(state.title ?? "Today's fight card", W - textWidth(time) - 18), 6, 2, accent);
    drawText(ctx, time, W - 6, 2, '#8fa3c8', { align: 'right' });
    if (state.news) this.drawNews(ctx);
    else CARD_SLOTS.forEach((slot, n) => this.drawSlot(ctx, slot, SLOT.x + n * SLOT.step));
    ctx.imageSmoothingEnabled = false;
    drawText(ctx, cut(slotLine(state, state.pointed), W - 8), W / 2, 61, '#fff0c0', {
      align: 'center',
    });
    drawText(ctx, cut(state.status, W - 8), W / 2, 73, state.ready ? '#8df08a' : '#8fa3c8', {
      align: 'center',
    });
    // The lines of an old screen.
    ctx.fillStyle = 'rgba(0, 0, 0, 0.16)';
    for (let y = 0; y < H; y += 2) ctx.fillRect(0, y, W, 0.5);
    ctx.restore();
  }

  private drawNews(ctx: CanvasRenderingContext2D): void {
    const { picture, width, height } = this.state.news!;
    if (!picture) return;
    const h = SLOT.h + 2;
    const w = Math.min(W - 12, (h * width) / height);
    ctx.fillStyle = '#f4e9d2';
    ctx.fillRect((W - w) / 2 - 1, SLOT.y - 2, w + 2, h + 2);
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(picture, (W - w) / 2, SLOT.y - 1, w, h);
  }

  private drawSlot(ctx: CanvasRenderingContext2D, slot: CardSlot, x: number): void {
    const { state } = this;
    const { arena, face, name } = state.card[slot];
    const { y, w, h } = SLOT;
    const pointed = state.pointed === slot;
    ctx.fillStyle = pointed ? '#ffd75e' : '#34466c';
    ctx.fillRect(x - 1, y - 1, w + 2, h + 2);
    ctx.fillStyle = '#18233f';
    ctx.fillRect(x, y, w, h);
    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, w, h);
    ctx.clip();
    ctx.imageSmoothingEnabled = true;
    if (arena) ctx.drawImage(arena, x, y, w, h);
    const shown = slot === 'you' && !state.themself ? this.robot : face;
    if (shown) ctx.drawImage(shown, x + (w - 38) / 2, y + h - 38, 38, 38);
    else this.drawStranger(ctx, x + w / 2, y + h, !!name);
    ctx.restore();
    ctx.imageSmoothingEnabled = false;
    const tag = TAGS[slot];
    ctx.fillStyle = 'rgba(8, 12, 24, 0.78)';
    ctx.fillRect(x, y, textWidth(tag) + 4, 10);
    drawText(ctx, tag, x + 2, y + 1, pointed ? '#ffd75e' : '#c9d6f0');
  }

  /** Nobody has seen this one yet: head and shoulders in the dark. */
  private drawStranger(
    ctx: CanvasRenderingContext2D,
    x: number,
    bottom: number,
    named: boolean,
  ): void {
    ctx.fillStyle = named ? '#070b16' : '#0f1730';
    ctx.beginPath();
    ctx.ellipse(x, bottom - 21, 8.5, 10, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(x, bottom, 18, 12, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.imageSmoothingEnabled = false;
    drawText(ctx, '?', x, bottom - 25, named ? '#ffd75e' : '#4a5f8c', { align: 'center' });
  }
}

// The two strips of the test dungeon. Above the room: the name of the game and a
// map of it, with a room for each part, which fill as they are finished; a new
// one is shown large first. Under it: what is being made now, and what can be
// done where the player stands.
import type { Renderer } from '@sparkade/engine';
import {
  INTERNAL_HEIGHT as H,
  INTERNAL_WIDTH as W,
  type Adventure2Idea,
  type Adventure2World,
} from '@sparkade/shared';
import { BOTTOM, TOP, twoLines } from '../adventure2/view';
import { DROP, HALL, STORE, YARD } from './rooms';
import { CARD, PIECES, type DungeonState } from './state';

const BACK = '#0b1224';
const BRASS = '#c08a3e';
const DARK = '#2a3a63';
const HOLLOW = '#060a16';
const DIM = '#7286b0';
const TEXT = '#e8eefb';
const HOT = '#ffc25e';

/** What a finished piece is shown in, in canvas pixels: large, at two a unit. */
export const CARD_PICTURE = { w: 200, h: 124 } as const;
const LARGE = { x: 400, y: TOP + 12, w: 100, h: 62 } as const;
/** Letters of the game's name to a line. */
const NAME_WIDTH = 20;

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}
const cell = (n: number): Box => ({ x: 176 + n * 32, y: 3, w: 26, h: 16 });
const clamp = (v: number) => Math.max(0, Math.min(1, v));

export function drawMap(r: Renderer, state: DungeonState): void {
  const { ctx } = r;
  const { t } = state;
  r.rect(0, 0, W, TOP, BACK);
  r.rect(0, TOP - 1, W, 1, BRASS);
  const name = twoLines(state.title ?? 'A new adventure', NAME_WIDTH);
  name.forEach((line, n) =>
    r.text(
      line.slice(0, NAME_WIDTH),
      8,
      name.length > 1 ? 2 + n * 10 : 7,
      state.title ? (state.accent ?? HOT) : DIM,
    ),
  );
  const smooth = ctx.imageSmoothingEnabled;
  ctx.imageSmoothingEnabled = true;
  PIECES.forEach((piece, n) => {
    const { x, y, w, h } = cell(n);
    const there = state.settled(piece);
    const picture = state.pieces[piece]?.picture;
    if (n) r.rect(x - 6, y + 6, 6, 4, there ? BRASS : DARK);
    r.rect(x, y, w, h, there ? BRASS : DARK);
    r.rect(x + 1, y + 1, w - 2, h - 2, HOLLOW);
    if (!there) r.text('?', x + w / 2, y + 4, '#3e5288', { align: 'center' });
    else if (picture) ctx.drawImage(picture, x + 1, y + 1, w - 2, h - 2);
  });
  // The gate at the end of the map.
  const gate = cell(PIECES.length);
  const open = state.gateAt !== null;
  r.rect(gate.x - 6, gate.y + 6, 6, 4, open ? BRASS : DARK);
  r.rect(gate.x, gate.y, 20, 16, open ? BRASS : DARK);
  r.rect(gate.x + 3, gate.y + 3, 14, 13, open && t % 1 < 0.6 ? '#fff1c4' : open ? HOT : HOLLOW);
  if (!open) for (const at of [6, 10, 14]) r.rect(gate.x + at - 1, gate.y + 3, 1, 13, DARK);
  ctx.imageSmoothingEnabled = smooth;
}

/** The newest piece: large, with its name, and then on its way to the map. */
export function drawCard(r: Renderer, state: DungeonState): void {
  const { ctx } = r;
  const smooth = ctx.imageSmoothingEnabled;
  ctx.imageSmoothingEnabled = true;
  PIECES.forEach((piece, n) => {
    const { at = null, picture = null } = state.pieces[piece] ?? {};
    const age = at === null ? -1 : state.t - at;
    if (age < 0 || state.settled(piece)) return;
    const to = cell(n);
    const goes = clamp((age - CARD.shows) / CARD.goes) ** 2;
    const grows = 1 - (1 - clamp(age / 0.18)) ** 2;
    const between = (key: keyof Box) => LARGE[key] + (to[key] - LARGE[key]) * goes;
    const [w, h] = [between('w') * grows, between('h') * grows];
    const [x, y] = [between('x') + (between('w') - w) / 2, between('y')];
    r.rect(x - 2, y - 2, w + 4, h + 4, BRASS);
    r.rect(x, y, w, h, '#10182e');
    if (picture) ctx.drawImage(picture, x, y, w, h);
    if (goes || grows < 1) return;
    const name = state.nameOf(piece).slice(0, 28);
    const plate = Math.max(LARGE.w, name.length * 8 + 8);
    const right = LARGE.x + LARGE.w;
    r.rect(right - plate - 2, y + h, plate + 4, 15, BRASS);
    r.rect(right - plate, y + h, plate, 13, BACK);
    r.text(name, right - plate / 2, y + h + 3, TEXT, { align: 'center' });
  });
  ctx.imageSmoothingEnabled = smooth;
}

export interface Where {
  idea: Adventure2Idea;
  ix: number;
  w: Adventure2World;
  /** The names of the worlds: the workshop's, then the game's. */
  names: readonly string[];
  /** The pit of the store is filled. */
  crossed: boolean;
}

/** What can be done here, in a line of at most this many letters. */
export const HINT_WIDTH = 62;
const inShort = (name: string) => (name.length > 18 ? `${name.slice(0, 16)}..` : name);

export function hintFor(state: DungeonState, { idea, ix, w, names, crossed }: Where): string {
  if (state.gateAt !== null && ix !== HALL)
    return 'The gate is in the hall. It is never more than two doors away.';
  if (state.offered('guardian') && !state.has('guardian') && ix !== HALL)
    return 'Something moves under the cloth in the hall. Go and see!';
  if (idea === 'worlds') {
    const there = inShort(names[1]!);
    if (w) return `(A) takes you back to ${inShort(names[0]!)}.`;
    if (ix === HALL) return `(A) crosses to ${there}, where there is a bridge.`;
    if (ix === DROP) return `No way over? There is one in ${there}: (A)`;
    if (ix === YARD) return `(B) strikes. Some are only in ${there}: (A)`;
    return `A cog lies in there. Cross where the drop begins: (A)`;
  }
  if (ix === HALL) return 'Face a post and press (A): the hook pulls you over to it.';
  if (ix === DROP) return 'Hook yourself from post to post: (A). Is that a cog up there?';
  if (ix === YARD) return 'Hook them off their feet: (A). Then strike: (B)';
  if (ix === STORE && !crossed)
    return 'Hook a crate, and it fills the drop. (X) sets the room right.';
  return '(X) sets the room right.';
}

export function drawWords(
  r: Renderer,
  state: DungeonState,
  hint: string,
  note: string | null,
): void {
  r.rect(0, BOTTOM, W, H - BOTTOM, BACK);
  r.rect(0, BOTTOM, W, 1, BRASS);
  const open = state.gateAt !== null;
  const dots = open ? '' : '.'.repeat(1 + (Math.floor(state.t * 2) % 3));
  const doing = state.doing.slice(0, 48);
  // Set by its longest, so that the dots do not move it.
  const left = Math.round((W - (doing.length + (open ? 0 : 3)) * 8) / 2);
  r.text(doing + dots, left, BOTTOM + 3, open ? HOT : TEXT);
  const whole = Math.floor(state.buildS);
  const clock = `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
  r.text(clock, W - 6, BOTTOM + 3, DIM, { align: 'right' });
  r.text(note ?? hint, W / 2, BOTTOM + 13, note ? HOT : DIM, { align: 'center' });
}

// The status display at the top of the test track: a little road to race 1 with
// a billboard for each part of the game, a kart that drives from one to the next
// as they are finished, what is being made now, and what just came in.
import { drawText } from '@sparkade/engine';
import { INTERNAL_WIDTH as W } from '@sparkade/shared';
import type { Looks, LookName } from './looks';
import { ROW, STOP } from './looks';
import { NEWS_ROWS, NEWS_S, STOPS, type Stop, type TrackState } from './state';

const LEFT = 30;
const GAP = 50;
const ROAD = 43;
const stopX = (n: number) => LEFT + n * GAP + STOP.w / 2;
const FLAG = stopX(STOPS.length) + 4;
/** Where the little kart waits before anything is finished. */
const START = 14;
const CYAN = '#6ff3ea';
const GREEN = '#6df09a';

const ease = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

export const lit = (
  g: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  color: string,
  scale = 1,
  align: 'left' | 'center' | 'right' = 'left',
): void => {
  drawText(g, text, x + scale, y + scale, '#0a0a1c', { scale, align });
  drawText(g, text, x, y, color, { scale, align });
};

/** A line on a dark plate of its own, its middle at `x`: it is read over a track
 * and whoever drives on it. */
export const plated = (
  g: CanvasRenderingContext2D,
  lines: readonly (readonly [text: string, color: string])[],
  x: number,
  y: number,
): void => {
  const w = Math.max(...lines.map(([text]) => text.length)) * 8 + 16;
  g.fillStyle = 'rgba(6,10,26,0.72)';
  g.fillRect(Math.round(x - w / 2), y - 4, w, lines.length * 12 + 4);
  lines.forEach(([text, color], n) => lit(g, text, x, y + n * 12, color, 1, 'center'));
};

/** How far along the little road the kart is: it dashes to each billboard as it
 * lights up, and then creeps towards the next one. */
export function kartAt(state: Pick<TrackState, 't' | 'made' | 'doorAt'>): number {
  const { t, made, doorAt } = state;
  const stops: { x: number; at: number }[] = made.map(({ at }, n) => ({ x: stopX(n), at }));
  if (doorAt !== null) stops.push({ x: FLAG, at: doorAt });
  let from = START;
  let x = START;
  stops.unshift({ x: START, at: 0 });
  stops.forEach((stop, n) => {
    const until = Math.min(t, stops[n + 1]?.at ?? Infinity);
    const arrive = n ? ease((until - stop.at) / 0.6) : 1;
    const next = stop.x === FLAG ? FLAG : stopX(n);
    const creep = 1 - Math.exp(-Math.max(0, until - stop.at - 0.6) / 11);
    x = from + (stop.x - from) * arrive + (next - stop.x) * 0.72 * creep;
    from = x;
  });
  return x;
}

export function drawStatus(
  g: CanvasRenderingContext2D,
  state: TrackState,
  looks: Looks,
  look: (id: string) => LookName | Stop | 'tick',
): void {
  const { t, made, title } = state;
  const ready = state.doorAt !== null;
  const smooth = g.imageSmoothingEnabled;
  g.imageSmoothingEnabled = true;
  const band = g.createLinearGradient(0, 0, 0, 62);
  band.addColorStop(0, 'rgba(6,10,26,0.78)');
  band.addColorStop(0.8, 'rgba(6,10,26,0.62)');
  band.addColorStop(1, 'rgba(6,10,26,0)');
  g.fillStyle = band;
  g.fillRect(0, 0, W, 62);
  const name = (title ?? 'Your new game').toUpperCase();
  lit(
    g,
    name.length > 52 ? `${name.slice(0, 50)}..` : name,
    12,
    5,
    title ? looks.accent : '#8fa3c8',
  );
  const whole = Math.floor(state.buildS);
  const clock = `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
  lit(g, clock, W - 12, 5, '#ffffff', 1, 'right');

  // The road, with a red and white edge.
  g.fillStyle = '#23263a';
  g.fillRect(0, ROAD, W, 11);
  for (const [color, from] of [
    ['#d2483e', 0],
    ['#e8ecf6', 8],
  ] as const) {
    g.fillStyle = color;
    for (let x = from; x < W; x += 16) {
      g.fillRect(x, ROAD - 1, 8, 1);
      g.fillRect(x, ROAD + 11, 8, 1);
    }
  }
  g.fillStyle = '#8a90a8';
  for (let x = 4; x < W; x += 16) g.fillRect(x, ROAD + 5, 7, 1);

  for (let n = 0; n < STOPS.length; n++) {
    const x = stopX(n);
    const done = made[n];
    const age = done ? t - done.at : 0;
    const pop = done ? 1 + 0.45 * Math.sin(Math.PI * Math.min(1, age / 0.45)) : 1;
    const [w, h] = [STOP.w * pop, STOP.h * pop];
    g.fillStyle = '#3c4a6e';
    g.fillRect(x - 10, 38, 2, 5);
    g.fillRect(x + 8, 38, 2, 5);
    const [left, top] = [x - w / 2, 39 - h];
    g.fillStyle = done ? '#f4e9d2' : '#3c4a6e';
    g.fillRect(left - 1, top - 1, w + 2, h + 2);
    if (done) {
      g.drawImage(looks.stop(done.stop), left, top, w, h);
      if (age < 0.5) {
        g.fillStyle = `rgba(255,255,255,${1 - age / 0.5})`;
        g.fillRect(left, top, w, h);
      }
    } else {
      g.fillStyle = '#111830';
      g.fillRect(left, top, w, h);
      drawText(g, '?', x, 24, '#53648f', { align: 'center' });
    }
  }

  // The finish, lit when race 1 is ready.
  g.fillStyle = ready ? '#ffffff' : '#7d88a8';
  g.fillRect(FLAG - 12, 14, 2, 41);
  g.fillRect(FLAG + 12, 14, 2, 41);
  for (let i = 0; i < 6; i++)
    for (let j = 0; j < 3; j++) {
      g.fillStyle = (i + j) % 2 ? '#0c1020' : ready ? '#ffffff' : '#9aa4c0';
      g.fillRect(FLAG - 11 + i * 4, 15 + j * 4, 4, 4);
    }
  drawKart(g, Math.round(kartAt(state) * 2) / 2, t, state.changedAt !== null ? looks.accent : null);

  // What is being made now.
  const words = state.doing.toUpperCase().slice(0, 40);
  const color = ready ? GREEN : CYAN;
  g.fillStyle = 'rgba(6,10,26,0.72)';
  g.fillRect(8, 60, 18 + words.length * 8, 14);
  if (ready || Math.floor(t * 2.5) % 2) {
    g.fillStyle = color;
    g.fillRect(12, 64, 5, 7);
  }
  lit(g, words, 22, 64, color);

  // What just came in, the newest at the top.
  let y = 78;
  state.news.forEach((piece, n) => {
    const age = t - piece.at;
    const come = ease(age / 0.25);
    if (n < NEWS_ROWS) {
      const label = piece.label.toUpperCase();
      g.globalAlpha = Math.max(0, Math.min(come, (NEWS_S - age) / 0.6));
      const x = 12 - (1 - come) * 30;
      g.fillStyle = 'rgba(6,10,26,0.62)';
      g.fillRect(x - 1, y - 1, ROW.w + 10 + label.length * 8, ROW.h + 2);
      g.drawImage(looks.row(look(piece.id)), x, y, ROW.w, ROW.h);
      drawText(g, label, x + ROW.w + 5, y + 3, '#ffffff');
      g.globalAlpha = 1;
    }
    y += 17 * come;
  });
  g.imageSmoothingEnabled = smooth;
}

/** The kart from the side. `own`: the player's colour, once they are in it. */
function drawKart(g: CanvasRenderingContext2D, x: number, t: number, own: string | null): void {
  const y = ROAD;
  const box = (color: string, dx: number, dy: number, w: number, h: number) => {
    g.fillStyle = color;
    g.fillRect(x + dx, y + dy, w, h);
  };
  box('#0c0e18', -9, -1, 18, 9);
  box(own ?? '#3f74d8', -8, 0, 16, 4);
  box(own ?? '#3f74d8', 5, 1, 5, 3);
  box(own ? '#7a4a2c' : '#f1e6cf', -4, -6, 6, 6);
  box(own ? '#f4e2b8' : '#5fe6f0', 0, -4, 3, 2);
  const turn = Math.floor(t * 12) % 2;
  for (const wheel of [-7, 4]) {
    box('#08090f', wheel, 3, 6, 6);
    box('#b9c0d4', wheel + 2 - turn, 5 - turn, 2, 2);
    box('#b9c0d4', wheel + 2 + turn, 5 + turn, 2, 2);
  }
}

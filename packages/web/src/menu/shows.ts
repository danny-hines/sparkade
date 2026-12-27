// The opening's show: real games of this cabinet, each from the words it was
// made from. One is on, and the next one's pictures are made ready behind it.
import type { GameListItem } from '@sparkade/shared';
import { api } from '../api';
import { quoted, wrapWords } from './lines';
import { SHOW, type Show } from './scene';
import { gameKind } from './types';

const MOST = 14;
/** Letters across, and lines down, the plate. */
const ACROSS = 28;
const DOWN = 7;
const COARSE = [48, 30, 18, 10, 5, 3];

/** The games worth showing, newest first. A cabinet that has made nothing yet
 * shows its built-in games by what they are. */
export function showable(games: readonly GameListItem[]): GameListItem[] {
  const whole = games.filter((game) => game.status === 'ready' && game.cover?.hasKeyArt);
  const told = whole.filter(
    // Not "A platformer game", and nothing cut short.
    ({ idea }) => idea && idea.length >= 24 && wrapWords(quoted(idea), ACROSS).length <= DOWN,
  );
  return (
    told.length >= 3 ? told : [...told, ...whole.filter((game) => !told.includes(game))]
  ).slice(0, MOST);
}

export const showWords = (game: GameListItem): string =>
  game.idea ? quoted(game.idea) : game.tagline;

async function load(game: GameListItem): Promise<Show> {
  const response = await fetch(api.coverUrl(game));
  if (!response.ok) throw new Error(`Cover could not be loaded (HTTP ${response.status})`);
  const blob = await response.blob();
  const cover = await Promise.all(
    [...COARSE.map((step) => 480 / step), 360].map((width) =>
      createImageBitmap(blob, {
        resizeWidth: Math.round(width),
        resizeHeight: Math.round((width * 203) / 360),
        resizeQuality: width === 360 ? 'high' : 'low',
      }),
    ),
  );
  return {
    id: game.id,
    lines: wrapWords(showWords(game), ACROSS, DOWN),
    title: game.title,
    sign: gameKind(game)?.sign ?? '',
    cover,
  };
}
const letGo = (show: Show | null) => show?.cover.forEach((picture) => picture.close());

export class Shows {
  current: Show | null = null;
  startedAt = 0;
  private games: GameListItem[] = [];
  private at = -1;
  private next: Promise<Show | null> | null = null;
  private ready: Show | null = null;
  private off = false;

  /** `changed`: another game is on. */
  constructor(private readonly changed: () => void) {}

  setGames(games: readonly GameListItem[]): void {
    const now = showable(games);
    if (now.map((game) => game.id).join() === this.games.map((game) => game.id).join()) return;
    this.games = now;
    this.at = Math.min(this.at, now.length - 1);
    this.prepare();
  }

  /** Whether the turn is over, or there is none. */
  over(t: number): boolean {
    return !this.current || t - this.startedAt >= SHOW.all;
  }

  /** This game now, in place of the next one, from the start of its turn.
   * False when its cover would not load. */
  async put(game: GameListItem): Promise<boolean> {
    const show = await load(game).catch(() => null);
    if (!show || this.off) {
      letGo(show);
      return false;
    }
    if (this.current !== this.ready) letGo(this.current);
    this.current = show;
    this.startedAt = performance.now() / 1000;
    this.changed();
    return true;
  }

  /** How long this turn has gone on; with `working`, the machine works on and
   * does not finish the game yet. */
  since(t: number, working: boolean): number {
    if (working) this.startedAt = Math.max(this.startedAt, t - SHOW.done + 0.05);
    return t - this.startedAt;
  }

  /** From the start of a turn, after the menu showed something else. */
  restart(t: number): void {
    this.startedAt = t;
  }

  tick(t: number): void {
    if (!this.over(t)) return;
    if (!this.ready) return this.prepare();
    if (this.current?.id !== this.ready.id) letGo(this.current);
    this.current = this.ready;
    this.ready = null;
    this.startedAt = t;
    this.changed();
    this.prepare();
  }

  private prepare(): void {
    if (this.next || this.ready || this.off || this.games.length === 0) return;
    this.at = (this.at + 1) % this.games.length;
    const game = this.games[this.at]!;
    // One game only: it stays.
    if (this.current?.id === game.id && this.games.length === 1) {
      this.ready = this.current;
      return;
    }
    this.next = load(game).catch(() => null);
    void this.next.then((show) => {
      this.next = null;
      if (this.off) return letGo(show);
      // A cover that would not load is passed over, not asked for each frame.
      if (show) this.ready = show;
      else setTimeout(() => this.prepare(), 2000);
    });
  }

  dispose(): void {
    this.off = true;
    letGo(this.current);
    if (this.ready !== this.current) letGo(this.ready);
    this.current = this.ready = null;
  }
}

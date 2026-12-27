// What happens on the test track, with no drawing and no sound. A robot drives a
// toy track until the game's own track, land and racers are painted; each takes
// the place of the toys in turn, always in this order and never two at once,
// whatever order they were finished in. When the game can be played a door
// stands across the track. The room (./room.ts) says what is here to be shown;
// this decides when it is.

/** What a billboard over the little road shows once it is finished. */
export const STOPS = [
  'name',
  'courses',
  'rivals',
  'track',
  'music',
  'world',
  'racers',
  'story',
] as const;
export type Stop = (typeof STOPS)[number];
/** What takes the toys' place, in this order. */
export const CHANGES = ['track', 'land', 'racers'] as const;
export type Change = (typeof CHANGES)[number];

/** The toys are there for at least this long: a player who comes in late still
 * sees them turn into the game. */
const TOYS_SHOW_S = 4;
/** How long each change takes, and how long after it the next may start. */
export const SPREAD_S = { track: 2, land: 2.6 } as const;
/** The light round the robot grows for this long, and fades for that long. */
export const BURST = { grow: 0.7, fade: 0.8 } as const;
/** From the change of racers to when the rivals catch up. */
const RIVALS_AFTER_S = 1.3;
const REST_S: Record<Change, number> = { track: 2.6, land: 3.6, racers: 2.4 };
/** What is not here this long after the game can be played is not waited for:
 * the player can go in, whatever went wrong. */
const PATIENCE_S = 7;
/** From the door appearing to its leaves swinging, and how long they take. */
export const DOOR = { waits: 0.9, opens: 1.6 } as const;
/** How long a line of news stays, and how many stand under each other. */
export const NEWS_S = 5.5;
export const NEWS_ROWS = 4;
/** At least this long between two boards beside the track. */
const BOARD_GAP_S = 6;

export interface TrackNews {
  /** One piece is told once, however often it is announced. */
  id: string;
  label: string;
}
export type TrackCue =
  | Change
  /** The robot has become the player's racer. */
  | 'changed'
  /** The rivals are here. */
  | 'joined'
  | 'door'
  | 'opens';

/** What is still being made, in the words of the line under the road. */
export interface Work {
  /** The pieces it counts, and how many there will be of each. */
  what: string;
  done: boolean;
}

export class TrackState {
  t = 0;
  title: string | null = null;
  accent: string | null = null;
  /** Seconds the build has taken; it stops when the game is ready. */
  buildS = 0;
  /** What the billboards show, in the order it was finished, and since when. */
  readonly made: { stop: Stop; at: number }[] = [];
  /** When each change began, by `t`. */
  readonly began: Partial<Record<Change, number>> = {};
  /** The robot has become the player's racer, and since when. */
  changedAt: number | null = null;
  joined = false;
  doorAt: number | null = null;
  gone = false;
  readonly news: (TrackNews & { at: number })[] = [];

  private status = 'Dreaming up your game';
  private readonly ready = new Set<Change>();
  private readonly told = new Set<string>();
  private playable = false;
  private playableAt = 0;
  private works: Work[] = [];
  private boardAt = -Infinity;
  private opened = false;

  setGame(game: { title?: string | null; accent?: string | null }): void {
    if (game.title) this.title = game.title;
    if (game.accent) this.accent = game.accent;
  }
  setStatus(status: string): void {
    if (status) this.status = status;
  }
  /** The build had taken this long already: the player may have come in late, or
   * been looking at the list. */
  setBuildTime(seconds: number): void {
    if (!this.playable) this.buildS = Math.max(this.buildS, seconds);
  }
  /** What is being painted now; the line goes through what is not done yet. */
  setWorks(works: readonly Work[]): void {
    this.works = [...works];
  }

  /** Something is finished: its billboard lights up. */
  finish(stop: Stop): void {
    if (!this.has(stop)) this.made.push({ stop, at: this.t });
  }
  has(stop: Stop): boolean {
    return this.made.some((one) => one.stop === stop);
  }

  /** A line of news. `past`: finished before the player came in, so it is none. */
  tell(piece: TrackNews, past = false): boolean {
    if (this.told.has(piece.id)) return false;
    this.told.add(piece.id);
    if (past) return false;
    this.news.unshift({ ...piece, at: this.t });
    this.news.length = Math.min(this.news.length, NEWS_ROWS + 1);
    return true;
  }
  /** The player looked away for a while: what came meanwhile is no news. */
  catchUp(): void {
    this.news.length = 0;
  }

  /** The pictures and the land of a change are on the graphics chip. */
  offer(change: Change): void {
    this.ready.add(change);
  }
  /** The game can be played. */
  open(): void {
    if (this.playable) return;
    this.playable = true;
    this.playableAt = this.t;
  }
  get isPlayable(): boolean {
    return this.playable;
  }

  /** Whether another board may be put up now; asking takes the place. */
  takeBoard(): boolean {
    if (this.doorAt !== null || this.t < this.boardAt + BOARD_GAP_S) return false;
    this.boardAt = this.t;
    return true;
  }

  /** The line under the little road. */
  get doing(): string {
    if (this.doorAt !== null) return 'Race 1 is ready';
    const left = this.works.filter(({ done }) => !done);
    if (this.works.length)
      return left.length ? left[Math.floor(this.buildS / 3.4) % left.length]!.what : 'Last checks';
    return this.status;
  }

  /** Seconds since a change began, or null before it. */
  since(change: Change): number | null {
    const at = this.began[change];
    return at === undefined ? null : this.t - at;
  }
  /** How far the doors stand open, 0 to 1. */
  get doorOpen(): number {
    return this.doorAt === null
      ? 0
      : Math.max(0, Math.min(1, (this.t - this.doorAt - DOOR.waits) / DOOR.opens));
  }

  step(dt: number): TrackCue[] {
    const cues: TrackCue[] = [];
    this.t += dt;
    if (!this.playable) this.buildS += dt;
    while (this.news.length && this.t - this.news.at(-1)!.at > NEWS_S) this.news.pop();
    const next = CHANGES.find((change) => this.began[change] === undefined);
    const last = [...CHANGES].reverse().find((change) => this.began[change] !== undefined);
    const free = last ? this.t >= this.began[last]! + REST_S[last] : this.t >= TOYS_SHOW_S;
    const late = this.playable && this.t > Math.max(this.playableAt, this.lastBegan) + PATIENCE_S;
    if (free && next && this.ready.has(next) && this.doorAt === null) {
      this.began[next] = this.t;
      cues.push(next);
    } else if (this.doorAt === null && this.playable && free && (!next || late)) {
      this.doorAt = this.t;
      cues.push('door');
    }
    const changing = this.since('racers');
    if (changing !== null && this.changedAt === null && changing >= BURST.grow) {
      this.changedAt = this.t;
      cues.push('changed');
    }
    if (!this.joined && this.changedAt !== null && this.t >= this.changedAt + RIVALS_AFTER_S) {
      this.joined = true;
      cues.push('joined');
    }
    if (!this.opened && this.doorOpen > 0) {
      this.opened = true;
      cues.push('opens');
    }
    return cues;
  }
  private get lastBegan(): number {
    return Math.max(0, ...Object.values(this.began));
  }

  /** The player drove through the door. */
  leave(): boolean {
    if (this.gone) return false;
    return (this.gone = true);
  }
}

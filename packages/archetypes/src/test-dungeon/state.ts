// What happens in the test dungeon, with no drawing and no sound. A robot tries
// the rules of the game that is being made in four rooms of the workshop; what is
// painted for that game takes the workshop's place piece by piece, never two at
// once. When the game can be played the gate of the hall opens. The dungeon
// (./dungeon.ts) says what is here to be shown and where the player is; this
// decides when it is.

/** What the map in the strip has a room for, in the order it is worked on. */
export const PIECES = [
  'gear',
  'area1',
  'area2',
  'area3',
  'story',
  'cover',
  'guardian',
  'foes',
  'hero',
] as const;
export type Piece = (typeof PIECES)[number];
const NAMES: Record<Piece, string> = {
  gear: 'The gear',
  area1: 'Area 1',
  area2: 'Area 2',
  area3: 'Area 3',
  story: 'The story',
  cover: 'The cover',
  guardian: 'The guardian',
  foes: 'The foes',
  hero: 'Your hero',
};
const WORKS: Record<Piece, string> = {
  gear: 'Painting the gear',
  area1: 'Painting area 1',
  area2: 'Painting area 2',
  area3: 'Painting area 3',
  story: 'Painting the story',
  cover: 'Painting the cover',
  guardian: 'Painting the guardian',
  foes: 'Painting the foes',
  hero: 'Painting your hero',
};

/** What takes the workshop's place. Of those that are here the first goes first;
 * the guardian waits until the player is there to see it. */
export const CHANGES = ['gear', 'rooms', 'hero', 'guardian', 'foe1', 'foe2'] as const;
export type Change = (typeof CHANGES)[number];
export type DungeonCue = Change | 'changed' | 'gate' | 'card';

/** The workshop is there for at least this long: a player who comes in late
 * still sees it turn into the game. */
const WORKSHOP_SHOWS_S = 3;
/** Seconds a change takes to spread from the hero. */
export const SPREAD_S = { gear: 0.8, rooms: 1.1, foe1: 0.8, foe2: 0.8 } as const;
/** The light over the robot grows for this long, and fades for that long. */
export const BEAM = { grow: 0.9, fade: 0.7 } as const;
/** From the start of a change to when the next may begin. */
const REST_S: Record<Change, number> = {
  gear: 2.2,
  rooms: 3,
  hero: 3,
  guardian: 2.4,
  foe1: 2.2,
  foe2: 2.2,
};
/** The same once the game waits to be played. */
const HURRY_S = 1.7;
/** What is not here this long after the game can be played is not waited for. */
const PATIENCE_S = 5;
/** A finished piece is shown large for this long, then goes to its room on the
 * map in that long; the next one waits for the first of the two. */
export const CARD = { shows: 1.1, goes: 0.45 } as const;
const WORK_S = 3.4;

export interface PieceShown {
  /** When its card came, by `t`; null for one that never had a card. */
  at: number | null;
  picture: CanvasImageSource | null;
}

export class DungeonState {
  t = 0;
  title: string | null = null;
  accent: string | null = null;
  /** Seconds the build has taken; it stops when the game is ready. */
  buildS = 0;
  readonly pieces: Partial<Record<Piece, PieceShown>> = {};
  /** When each change began, by `t`. */
  readonly began: Partial<Record<Change, number>> = {};
  /** The robot is the player's hero now. */
  changed = false;
  gateAt: number | null = null;
  leftAt: number | null = null;

  private status = 'Dreaming up your game';
  private painting = false;
  private readonly areas: (string | undefined)[] = [];
  private readonly ready = new Set<Change>();
  private playableAt: number | null = null;
  private freeAt = WORKSHOP_SHOWS_S;
  private cardAt = 0;

  setGame(game: { title?: string | null; accent?: string | null }): void {
    if (game.title) this.title = game.title;
    if (game.accent) this.accent = game.accent;
  }
  setAreas(names: readonly string[]): void {
    names.slice(0, 3).forEach((name, n) => (this.areas[n] = name));
  }
  setStatus(status: string): void {
    if (status) this.status = status;
  }
  /** Its pictures are being painted now. */
  setPainting(): void {
    this.painting = true;
  }
  /** The build had taken this long already: the player may have come in late, or
   * been looking at the list. */
  setBuildTime(seconds: number): void {
    if (this.playableAt === null) this.buildS = Math.max(this.buildS, seconds);
  }

  /** A piece is finished. `past`: before the player came in, so without a card. */
  arrive(piece: Piece, picture: CanvasImageSource | null, past = false): void {
    if (this.pieces[piece]) return;
    let at: number | null = null;
    if (!past) {
      // From the next step on, which tells of it.
      at = Math.max(this.t + 0.001, this.cardAt);
      this.cardAt = at + CARD.shows;
    }
    this.pieces[piece] = { at, picture };
  }
  nameOf(piece: Piece): string {
    const area = /^area(\d)$/.exec(piece);
    return (area && this.areas[Number(area[1]) - 1]) || NAMES[piece];
  }
  /** Whether a piece has reached its room on the map. */
  settled(piece: Piece): boolean {
    const shown = this.pieces[piece];
    return !!shown && (shown.at === null || this.t >= shown.at + CARD.shows + CARD.goes);
  }
  /** The player looked away for a while: what came meanwhile needs no card. */
  catchUp(): void {
    for (const shown of Object.values(this.pieces)) shown.at = null;
    this.cardAt = this.t;
  }

  /** What a change needs is here. */
  offer(change: Change): void {
    this.ready.add(change);
  }
  offered(change: Change): boolean {
    return this.ready.has(change);
  }
  has(change: Change): boolean {
    return this.began[change] !== undefined;
  }
  /** Seconds since a change began, or null before it. */
  since(change: Change): number | null {
    const at = this.began[change];
    return at === undefined ? null : this.t - at;
  }

  /** The game can be played. */
  open(): void {
    this.playableAt ??= this.t;
  }

  /** What is being made now. */
  get doing(): string {
    if (this.gateAt !== null) return 'Your game is ready!';
    if (!this.painting) return this.status;
    const left = PIECES.filter((piece) => !this.pieces[piece] && !this.waits(piece));
    return left.length
      ? WORKS[left[Math.floor(this.buildS / WORK_S) % left.length]!]
      : 'Last checks';
  }
  /** Painted, and waiting to step in: no longer being worked on. */
  private waits(piece: Piece): boolean {
    return (piece === 'hero' || piece === 'guardian') && this.ready.has(piece);
  }

  /** `calm`: the robot stands or walks, and nothing else is going on. */
  step(dt: number, { calm, inHall }: { calm: boolean; inHall: boolean }): DungeonCue[] {
    const cues: DungeonCue[] = [];
    this.t += dt;
    if (this.playableAt === null) this.buildS += dt;
    if (this.leftAt !== null) return cues;
    for (const { at } of Object.values(this.pieces))
      if (at !== null && at > this.t - dt && at <= this.t) cues.push('card');
    const beam = this.since('hero');
    if (beam !== null && !this.changed && beam >= BEAM.grow) {
      this.changed = true;
      cues.push('changed');
    }
    if (this.t < this.freeAt) return cues;
    const waiting = CHANGES.filter((change) => this.ready.has(change) && !this.has(change));
    const next = waiting.find((change) => change !== 'guardian' || inHall);
    if (next && calm) {
      this.began[next] = this.t;
      this.freeAt = this.t + (this.playableAt === null ? REST_S[next] : HURRY_S);
      cues.push(next);
    } else if (this.gateAt === null && this.playableAt !== null) {
      // The guardian may stay under its cloth, but nobody goes in as a robot
      // whose hero is only a moment away.
      const all = this.changed && !waiting.some((change) => change !== 'guardian');
      if (!all && this.t < this.playableAt + PATIENCE_S) return cues;
      this.gateAt = this.t;
      cues.push('gate');
    }
    return cues;
  }

  /** The player went through the gate. */
  leave(): boolean {
    if (this.leftAt !== null) return false;
    this.leftAt = this.t;
    return true;
  }
}

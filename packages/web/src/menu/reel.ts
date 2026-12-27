// The attract mode: with nobody there, the opening's machine makes one game
// after another, and each is then played, by its own bot, for half a minute.
// A turn begins like any of the opening's show: an idea is read out and goes
// into the machine. While it works the game loads; its cover comes up, the
// machine's screen grows until it is all there is, and the game is on.
//
// This is only the course of it. The screen (screen.tsx) draws the machine,
// and gives it what it plays with.
import type { GameListItem } from '@sparkade/shared';
import { TIMES } from './making';
import { SHOW } from './scene';
import { playsItself } from '../demo-pilot';
import { gameKind } from './types';

export const REEL = {
  /** Nobody there for this long: it begins. In seconds, as all of these. */
  idle: 30,
  /** How long the cover is there before the machine's screen opens. */
  look: SHOW.name + 1.3,
  dive: TIMES.dive,
  play: 30,
  /** What is on goes to black, and the machine comes out of it. */
  out: 0.35,
  /** A game that is not there after this long is left out. */
  patience: 20,
  /** A bot that gets no further is given at least this long. */
  least: 8,
  /** A new game has its first pictures drawn out of sight, and a slow cabinet
   * is then given up to this long to be done with them: the dive is smooth. */
  settle: 4,
} as const;

/** `idea`: the machine is on, as the opening shows it. From `dive` on, the
 * attract mode has the whole screen. */
export type ReelStep = 'off' | 'idea' | 'dive' | 'play' | 'out';

/** Games in an order of chance, in rounds: each has every kind once, and never
 * begins with the one just seen. A game comes again after all of its kind. */
export class Shuffle {
  private seen = new Set<string>();
  /** The kinds this round has had. */
  private had: string[] = [];

  constructor(private readonly random: () => number = Math.random) {}

  next(games: readonly GameListItem[]): GameListItem | null {
    const kinds = new Map<string, GameListItem[]>();
    for (const game of games) {
      const kind = gameKind(game)?.id;
      if (kind) kinds.set(kind, [...(kinds.get(kind) ?? []), game]);
    }
    const left = () => [...kinds.keys()].filter((kind) => !this.had.includes(kind));
    const last = this.had.at(-1);
    if (!left().length) this.had = [];
    const kind = this.oneOf(left().filter((one) => one !== last || kinds.size === 1));
    if (!kind) return null;
    const all = kinds.get(kind)!;
    let fresh = all.filter((game) => !this.seen.has(game.id));
    if (!fresh.length) {
      for (const game of all) this.seen.delete(game.id);
      fresh = all;
    }
    const game = this.oneOf(fresh)!;
    this.seen.add(game.id);
    this.had.push(kind);
    return game;
  }

  private oneOf<T>(list: readonly T[]): T | undefined {
    return list[Math.min(list.length - 1, Math.floor(this.random() * list.length))];
  }
}

/** The games it can show: finished, with a cover for the machine's screen, and
 * of a type that plays itself. */
export const playable = (games: readonly GameListItem[]): GameListItem[] =>
  games.filter(
    (game) => game.status === 'ready' && game.cover?.hasKeyArt && playsItself(game.archetype),
  );

/** A game that plays itself, built and waiting. */
export interface ReelGame {
  start(): void;
  /** Stands still, and goes on. */
  hold(held: boolean): void;
  /** Its bot gets no further. */
  readonly stuck: boolean;
  dispose(): void;
}

export interface ReelDeps<Loaded> {
  now(): number;
  /** Seconds since anyone was there. */
  idle(): number;
  games(): readonly GameListItem[];
  /** Puts a game on the machine, from its idea on; until then what was there
   * stays. False when it cannot. */
  show(game: GameListItem): Promise<boolean>;
  /** How long the machine has been at this game. With `working` it does not
   * finish it yet. */
  shown(t: number, working: boolean): number;
  load(game: GameListItem): Promise<Loaded | null>;
  /** Slow, and nothing moves meanwhile. Throws for a game it cannot play. */
  build(loaded: Loaded): ReelGame;
  changed(): void;
}

export class Reel<Loaded> {
  step: ReelStep = 'off';
  /** When this step began. */
  at = 0;
  /** The game that is on, or is about to be. */
  game: GameListItem | null = null;
  private playing: ReelGame | null = null;
  private loaded: Loaded | 'failed' | null = null;
  private turn = 0;
  /** The pictures drawn since the game was built, and how many of them came
   * one right after the other. */
  private drawn = 0;
  private smooth = 0;
  private last = 0;
  private readonly shuffle: Shuffle;
  /** Games this cabinet could not play by itself. */
  private readonly left = new Set<string>();

  constructor(
    private readonly deps: ReelDeps<Loaded>,
    random?: () => number,
  ) {
    this.shuffle = new Shuffle(random);
  }

  /** Whether it has the whole screen. */
  get covers(): boolean {
    return this.step === 'dive' || this.step === 'play' || this.step === 'out';
  }

  /** `free`: the opening is on, and at the end of a turn of its show. */
  tick(t: number, free: boolean): void {
    const { deps } = this;
    const since = t - this.at;
    switch (this.step) {
      case 'off':
        if (this.game && deps.idle() < REEL.idle) this.drop();
        else if (!this.game && free && deps.idle() >= REEL.idle) this.next();
        return;
      case 'idea':
        return this.idea(t);
      case 'dive':
        if (since < REEL.dive) return;
        this.playing!.hold(false);
        return this.to('play');
      case 'play':
        if (since >= REEL.play || (this.playing!.stuck && since >= REEL.least)) this.to('out');
        return;
      case 'out':
        if (since < REEL.out || !this.playing) return;
        this.drop();
        this.next();
    }
  }

  /** Somebody is there: what is on goes, at once. */
  stop(): void {
    this.drop();
    if (this.step !== 'off') this.to('off');
  }

  private drop(): void {
    this.turn++;
    this.playing?.dispose();
    this.playing = null;
    this.loaded = null;
    this.game = null;
  }

  private to(step: ReelStep): void {
    this.step = step;
    this.at = this.deps.now();
    this.deps.changed();
  }

  /** The next game: on the machine as soon as its cover is there, and loaded
   * from then on. */
  private next(): void {
    const { deps } = this;
    const game = this.shuffle.next(deps.games().filter(({ id }) => !this.left.has(id)));
    if (!game) return this.stop();
    const turn = ++this.turn;
    this.game = game;
    this.loaded = null;
    const fail = () => {
      if (turn !== this.turn) return;
      this.left.add(game.id);
      // Its show goes on to the end, if it has one.
      if (this.step === 'idea') this.loaded = 'failed';
      else this.next();
    };
    void deps
      .show(game)
      .then(async (shown) => {
        if (turn !== this.turn) return;
        if (!shown) return fail();
        this.to('idea');
        const loaded = await deps.load(game);
        if (turn !== this.turn) return;
        if (loaded) this.loaded = loaded;
        else fail();
      })
      .catch(fail);
  }

  private idea(t: number): void {
    const { deps, loaded, game } = this;
    // The menu is still the player's: whatever is pressed does what the opening
    // says, and the machine only goes on with its show.
    if (deps.idle() < REEL.idle) return this.stop();
    if (this.playing) return this.settle(t);
    const late = !loaded && t - this.at > REEL.patience;
    const shown = deps.shown(t, !loaded && !late);
    if (late) {
      this.left.add(game!.id);
      this.turn++;
      this.loaded = 'failed';
    } else if (loaded === 'failed') {
      if (shown >= SHOW.all) this.next();
    } else if (loaded && shown >= REEL.look) {
      try {
        this.playing = deps.build(loaded);
        this.playing.start();
        this.drawn = this.smooth = 0;
        this.last = deps.now();
      } catch {
        this.playing?.dispose();
        this.playing = null;
        this.left.add(game!.id);
        this.loaded = 'failed';
      }
    }
  }

  /** Its first pictures, behind the cover: they are slow to come. */
  private settle(t: number): void {
    const since = t - this.last;
    this.last = t;
    this.drawn++;
    if (this.drawn === 3) this.playing!.hold(true);
    if (this.drawn <= 3) return;
    this.smooth = since < 0.06 ? this.smooth + 1 : 0;
    const waited = this.deps.shown(t, false) - REEL.look;
    if (this.smooth >= 5 || waited > REEL.settle) this.to('dive');
  }
}

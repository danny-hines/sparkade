// Making a game at the machine: say the idea, look into the camera, press
// start. This file is what happens and when; scene.ts and making-words.tsx
// show it. It knows no browser: the microphone, camera and server are given.
import {
  GENERATION,
  type ArchetypeId,
  type LogicalButton,
  type PublicGameLink,
} from '@sparkade/shared';
import type { RoomKind } from '../loading-room/feed';
import { GAME_KINDS, kindInWords } from './types';

export interface Photo {
  /** What the server gets. */
  blob: Blob;
  /** The same picture, small, for the machine's screen. */
  face: CanvasImageSource | null;
}

export interface Draft {
  idea: string;
  heroName: string;
  /** Null: a surprise. */
  type: ArchetypeId | null;
  photo: Photo | null;
  /** The kind a surprise turned out to be. Kept, with the key, so that
   * starting again after a failure asks for the same game: the server knows
   * the key and does not make a second one. */
  dealt: ArchetypeId | null;
  key: string;
}

export type Step =
  /** The microphone is on. */
  | 'listen'
  /** Working out what was said, then showing it. */
  | 'hear'
  /** Do you want to be in it? The camera is off. */
  | 'photo'
  | 'camera'
  | 'count'
  | 'oops'
  /** Everything there is, all of it changeable. */
  | 'ready'
  /** The ticket is in the machine. */
  | 'start'
  /** Into the waiting room. */
  | 'dive';
export type Field = 'idea' | 'name';
export type Trouble = 'mic' | 'quiet' | 'lost' | 'camera';

/** The ticket's rows; the last one starts the game. */
export const ROWS = ['name', 'type', 'idea', 'photo', 'start'] as const;
export const START_ROW = ROWS.indexOf('start');

export interface Made {
  jobId: string;
  gameId: string;
  publicGame?: PublicGameLink;
}

export interface MakingState {
  step: Step;
  /** When the step began. All times are seconds on one clock. */
  at: number;
  field: Field;
  /** The step was opened from the ticket, and goes back to it. */
  fromTicket: boolean;
  /** The microphone or camera is running, since when. */
  openAt: number | null;
  /** What was heard, and when it starts to show. */
  heard: string | null;
  heardAt: number;
  /** What this step waited for is on the screen: the words, or the room. */
  shown: boolean;
  trouble: Trouble | null;
  /** The words are being typed instead of said. */
  typing: boolean;
  row: number;
  draft: Draft;
  /** Why the game did not start. */
  error: string;
  made: Made | null;
  room: RoomKind | null;
  /** The machine is done and shows the room. */
  doneAt: number | null;
  // For the picture only.
  snappedAt: number;
  turnedAt: number;
  /** The robot leaves the button. */
  flungAt: number;
}

export interface MakingDeps {
  now(): number;
  ears: {
    open(): Promise<void>;
    /** Stops, and gives the recording: null when there was no sound at all. */
    close(): Promise<Blob | null>;
    drop(): void;
  };
  eye: {
    /** False skips the question. */
    exists: boolean;
    open(): Promise<void>;
    snap(): Promise<Photo | null>;
    close(): void;
  };
  transcribe(sound: Blob, field: Field): Promise<string>;
  create(draft: Draft, type: ArchetypeId): Promise<Made>;
  /** The waiting room of a job, if it has one. Answers within about a second. */
  roomOf(made: Made): Promise<RoomKind | null>;
  /** This kind may be made next: get its waiting room ready. */
  prepare(type: ArchetypeId): void;
  surprise(): ArchetypeId;
  online(): boolean;
  sound(kind: 'move' | 'select' | 'back' | 'error' | 'success'): void;
  changed(): void;
  /** The player went back out of the first step. */
  leave(): void;
  openWifi(): void;
  arrive(made: Made, room: RoomKind | null): void;
}

/** Seconds. */
export const TIMES = {
  /** The robot jumps on the button before the machine listens. */
  jump: 0.45,
  think: 0.9,
  type: 1.25,
  fly: 0.95,
  tick: 0.8,
  /** The machine works at least this long. */
  work: 1.8,
  leap: 0.95,
  dive: 0.95,
} as const;

/** How long the words stay before they go into the machine: long enough to
 * read them. */
export const readingTime = (words: string): number =>
  Math.min(2.6, 0.85 + Math.max(0, words.length - 30) * 0.009);

export const newDraft = (more: Partial<Draft> = {}): Draft => ({
  idea: '',
  heroName: '',
  type: null,
  photo: null,
  dealt: null,
  key: `ik-${Date.now()}-${Math.random().toString(36).slice(2)}`,
  ...more,
});

const LONGEST = { idea: 1200, name: 48 } as const;

export class Making {
  readonly state: MakingState;
  /** Goes up with every step, so an answer that comes late is known as one. */
  private turn = 0;
  private counted = 0;

  constructor(
    private readonly deps: MakingDeps,
    draft: Draft = newDraft(),
    /** Where to begin, and in how many seconds (the machine is still coming
     * into view). */
    { at = 'listen', after = 0 }: { at?: 'listen' | 'photo' | 'ready'; after?: number } = {},
  ) {
    this.state = {
      step: 'listen',
      at: deps.now(),
      field: 'idea',
      fromTicket: false,
      openAt: null,
      heard: null,
      heardAt: 0,
      shown: false,
      trouble: null,
      typing: false,
      row: START_ROW,
      draft,
      error: '',
      made: null,
      room: null,
      doneAt: null,
      snappedAt: -99,
      turnedAt: -99,
      flungAt: -99,
    };
    if (at === 'listen') this.listen('idea', false);
    else if (at === 'photo') this.onward();
    else this.toTicket();
    this.state.at += after;
  }

  /** Ends everything: nothing that was asked for is answered any more. */
  dispose(): void {
    this.turn++;
    this.deps.ears.drop();
    this.deps.eye.close();
  }

  // ---- steps

  private to(step: Step, more: Partial<MakingState> = {}): number {
    const { state } = this;
    if (state.step === 'listen' && step !== 'hear') this.deps.ears.drop();
    if (
      (state.step === 'camera' && step !== 'count') ||
      (state.step === 'count' && step !== 'count')
    )
      this.deps.eye.close();
    if (state.step === 'listen' && step !== 'listen') state.flungAt = this.deps.now();
    Object.assign(
      state,
      { step, at: this.deps.now(), openAt: null, shown: false, typing: false },
      more,
    );
    this.deps.changed();
    return ++this.turn;
  }

  private listen(field: Field, fromTicket: boolean): void {
    const turn = this.to('listen', { field, fromTicket, heard: null, trouble: null });
    this.deps.ears.open().then(
      () => {
        if (turn !== this.turn) return;
        this.state.openAt = this.deps.now();
        this.deps.changed();
      },
      () => turn === this.turn && this.oops('mic'),
    );
  }

  private async hear(): Promise<void> {
    const { field } = this.state;
    const turn = this.to('hear', { heard: null });
    let trouble: Trouble = 'lost';
    try {
      const sound = await this.deps.ears.close();
      if (turn !== this.turn) return;
      const words = sound ? (await this.deps.transcribe(sound, field)).trim() : '';
      if (turn !== this.turn) return;
      if (words) {
        this.state.heard = words.slice(0, LONGEST[field]);
        this.state.heardAt = Math.max(this.deps.now(), this.state.at + TIMES.think);
        return;
      }
      trouble = 'quiet';
    } catch {
      if (turn !== this.turn) return;
    }
    this.oops(trouble);
  }

  private oops(trouble: Trouble): void {
    this.deps.sound('error');
    this.to('oops', { trouble });
  }

  private look(fromTicket: boolean): void {
    const turn = this.to('camera', { fromTicket, trouble: null });
    this.deps.eye.open().then(
      () => {
        if (turn !== this.turn) return;
        this.state.openAt = this.deps.now();
        this.deps.changed();
      },
      () => turn === this.turn && this.oops('camera'),
    );
  }

  private async snap(): Promise<void> {
    const { turn } = this;
    const photo = await this.deps.eye.snap().catch(() => null);
    if (turn !== this.turn) return;
    if (!photo) return this.oops('camera');
    this.deps.sound('success');
    this.state.draft.photo = photo;
    this.toTicket({ snappedAt: this.deps.now() });
  }

  /** After the words: the photo, once; then the ticket. */
  private onward(): void {
    if (this.state.fromTicket || !this.deps.eye.exists) this.toTicket();
    else this.to('photo');
  }

  private toTicket(more: Partial<MakingState> = {}): void {
    this.to('ready', { row: START_ROW, fromTicket: false, trouble: null, error: '', ...more });
    this.deal();
  }

  /** The kind that will be made, settled early so that its waiting room can
   * be got ready while the player looks at the ticket. */
  private deal(): ArchetypeId {
    const { draft } = this.state;
    const type = draft.type ?? (draft.dealt ??= this.deps.surprise());
    this.deps.prepare(type);
    return type;
  }

  private keep(field: Field, words: string): void {
    const { draft } = this.state;
    if (field === 'name') draft.heroName = words;
    else {
      draft.idea = words;
      // Said in so many words, it is not a surprise any more.
      draft.type = kindInWords(words) ?? draft.type;
    }
  }

  /** The player is typing: stop listening, and stay. */
  hush(): void {
    if (this.state.step !== 'listen' && this.state.step !== 'oops') return;
    this.turn++;
    this.deps.ears.drop();
    this.state.openAt = null;
    this.state.typing = true;
    this.deps.changed();
  }

  /** They typed nothing after all. */
  listenAgain(): void {
    if (!this.state.typing) return;
    this.state.typing = false;
    if (this.state.step === 'listen') this.listen(this.state.field, this.state.fromTicket);
    else this.deps.changed();
  }

  /** The words were typed on a keyboard instead. */
  typed(words: string): void {
    const clean = words.trim().slice(0, LONGEST[this.state.field]);
    if (!clean || !['listen', 'oops'].includes(this.state.step)) return;
    this.deps.sound('success');
    this.keep(this.state.field, clean);
    this.onward();
  }

  private start(): void {
    if (!this.deps.online()) {
      this.deps.sound('error');
      return;
    }
    const type = this.deal();
    this.deps.sound('select');
    const turn = this.to('start', { error: '', made: null, room: null, doneAt: null });
    void (async () => {
      try {
        const made = await this.deps.create(this.state.draft, type);
        const room = await this.deps.roomOf(made).catch(() => null);
        if (turn !== this.turn) return;
        Object.assign(this.state, { made, room });
        this.state.doneAt = Math.max(this.deps.now(), this.state.at + TIMES.work);
      } catch (error) {
        if (turn !== this.turn) return;
        this.deps.sound('error');
        this.toTicket({
          error:
            error instanceof Error && error.message
              ? error.message
              : 'Check the connection and try again.',
        });
      }
    })();
  }

  // ---- time

  /** Called every frame. */
  tick(): void {
    const { state } = this;
    const now = this.deps.now();
    const since = now - state.at;
    switch (state.step) {
      case 'listen':
        if (state.openAt !== null && now - state.openAt >= GENERATION.maxRecordingSeconds)
          void this.hear();
        return;
      case 'hear':
        if (state.heard === null || now < state.heardAt) return;
        this.reveal();
        if (now >= state.heardAt + TIMES.type + readingTime(state.heard) + TIMES.fly) {
          this.keep(state.field, state.heard);
          this.onward();
        }
        return;
      case 'count': {
        const ticks = Math.floor(since / TIMES.tick);
        if (ticks > this.counted) {
          this.counted = ticks;
          if (ticks === 3) void this.snap();
          else if (ticks < 3) {
            this.deps.sound('move');
            this.deps.changed();
          }
        }
        return;
      }
      case 'start':
        if (state.doneAt === null || now < state.doneAt) return;
        this.reveal();
        if (now >= state.doneAt + TIMES.leap) this.to('dive');
        return;
      case 'dive':
        if (since >= TIMES.dive && state.made) {
          this.turn++;
          const { made, room } = state;
          state.made = null;
          this.deps.arrive(made, room);
        }
        return;
      default:
    }
  }

  private reveal(): void {
    if (this.state.shown) return;
    this.state.shown = true;
    this.deps.sound('success');
    this.deps.changed();
  }

  // ---- buttons

  press(button: LogicalButton): void {
    const { state } = this;
    const { sound } = this.deps;
    const A = button === 'A' || button === 'START';
    const back = button === 'B';
    const other = button === 'X';
    switch (state.step) {
      case 'listen':
        if (A) {
          if (state.openAt === null || this.deps.now() - state.at < TIMES.jump) return;
          sound('select');
          void this.hear();
        } else if (other) {
          // On with what it was told before, or with nothing.
          sound('select');
          this.onward();
        } else if (back) this.back();
        return;
      case 'hear':
        if (other || back) {
          sound('select');
          this.listen(state.field, state.fromTicket);
        } else if (A && state.heard !== null) {
          const typed = state.heardAt + TIMES.type + readingTime(state.heard);
          state.heardAt -= Math.max(0, typed - this.deps.now());
        }
        return;
      case 'photo':
        if (A) {
          sound('select');
          this.look(false);
        } else if (other) {
          // With the photo there is, if there is one.
          sound('select');
          this.toTicket();
        } else if (back) {
          sound('back');
          this.listen('idea', false);
        }
        return;
      case 'camera':
        if (A && state.openAt !== null) {
          this.counted = 0;
          sound('move');
          this.to('count');
        } else if (other) {
          sound('select');
          this.toTicket();
        } else if (back) this.back();
        return;
      case 'count':
        if (back) {
          sound('back');
          this.look(state.fromTicket);
        }
        return;
      case 'oops':
        this.pressOops(A, other, back);
        return;
      case 'ready':
        this.pressTicket(button);
        return;
      default: // the machine is at it
    }
  }

  private back(): void {
    const { state } = this;
    this.deps.sound('back');
    if (state.fromTicket) this.toTicket();
    else if (state.step === 'camera' || state.trouble === 'camera')
      this.to('photo', { trouble: null });
    else {
      this.dispose();
      this.deps.leave();
    }
  }

  private pressOops(A: boolean, other: boolean, back: boolean): void {
    const { state } = this;
    if (back) return this.back();
    if (!A && !other) return;
    this.deps.sound('select');
    if (state.trouble === 'camera') {
      if (other) return this.look(state.fromTicket);
      return this.toTicket();
    }
    // Nobody can be heard: go on without. Otherwise try once more.
    const again = state.trouble === 'mic' ? other : A;
    if (again) return this.listen(state.field, state.fromTicket);
    this.onward();
  }

  private forget(what: Field | 'type' | 'photo'): boolean {
    const { draft } = this.state;
    const had =
      what === 'name'
        ? draft.heroName
        : what === 'idea'
          ? draft.idea
          : what === 'type'
            ? draft.type
            : draft.photo;
    if (what === 'name') draft.heroName = '';
    if (what === 'idea') draft.idea = '';
    if (what === 'type') draft.type = null;
    if (what === 'photo') draft.photo = null;
    return !!had;
  }

  /** Go to a row of the ticket, as a finger does; `use` presses it too. */
  point(row: number, use = false): void {
    if (this.state.step !== 'ready') return;
    this.state.row = Math.max(0, Math.min(START_ROW, row));
    if (use) this.pressTicket('A');
    else this.deps.changed();
  }

  private pressTicket(button: LogicalButton): void {
    const { state } = this;
    const { sound, changed } = this.deps;
    const row = ROWS[state.row]!;
    if (button === 'UP' || button === 'DOWN') {
      const next = Math.max(0, Math.min(START_ROW, state.row + (button === 'UP' ? -1 : 1)));
      if (next === state.row) return;
      state.row = next;
      sound('move');
      changed();
      return;
    }
    if (button === 'START' || (button === 'A' && row === 'start')) return this.start();
    if (button === 'B') {
      sound('back');
      if (this.deps.eye.exists) this.to('photo', { error: '' });
      else this.listen('idea', false);
      return;
    }
    if (row === 'type' && (button === 'A' || button === 'LEFT' || button === 'RIGHT')) {
      const kinds = [null, ...GAME_KINDS.map((kind) => kind.id)];
      const step = button === 'LEFT' ? kinds.length - 1 : 1;
      state.draft.type = kinds[(kinds.indexOf(state.draft.type) + step) % kinds.length]!;
      state.turnedAt = this.deps.now();
      sound('move');
      this.deal();
      changed();
      return;
    }
    if (button === 'A') {
      if (row === 'photo' && !this.deps.eye.exists) return sound('error');
      sound('select');
      if (row === 'name') this.listen('name', true);
      else if (row === 'idea') this.listen('idea', true);
      else if (row === 'photo') this.look(true);
      return;
    }
    if (button === 'X') {
      if (row === 'start') {
        if (!this.deps.online()) this.deps.openWifi();
      } else if (this.forget(row)) {
        sound('back');
        if (row === 'type') this.deal();
        changed();
      }
    }
  }
}

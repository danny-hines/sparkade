// What happens in the gym around the sparring, with no drawing and no sound:
// the monitor's fight card fills as the game is made, the player's robot
// becomes their own fighter once that is painted, and the gate opens when the
// game can be played. The shell says what has been made (`addNews`, `setSlot`,
// `callFighter`, `openGate`); the gym decides when it is shown.

/** The bouts of the tournament on the card, the player first. */
export const CARD_SLOTS = ['you', 'bout1', 'bout2', 'bout3', 'boss'] as const;
export type CardSlot = (typeof CARD_SLOTS)[number];

/** A player who comes in late still meets the robot first. */
const ROBOT_SHOWS_S = 3;
/** How long the change waits for the player to be standing before it starts
 * anyway. */
const PATIENCE_S = 1.5;
/** The change, in seconds from its start: light gathers, it bursts, the
 * fighter stands there and shows themself, and the player has them. */
export const CHANGE = { burst: 1.05, stand: 1.3, early: 1.7, free: 2.5 } as const;
export const GATE_OPENING_S = 1.7;
/** Through the gate: up to it, into its light, and black. */
export const LEAVE = { light: 0.55, close: 0.75, end: 1.3 } as const;
/** How long the monitor stays on a finished picture, and on each slot of the
 * card between them. */
const NEWS_S = 2.4;
const SLOT_S = 2.6;

export interface GymNews {
  /** One piece is shown once, however often it is announced. */
  id: string;
  label: string;
  /** Null for a piece that is not a picture (music). */
  picture: CanvasImageSource | null;
  width: number;
  height: number;
  /** The slot of the card it belongs to: it is shown there, not over it. */
  slot?: CardSlot;
}

export interface CardEntry {
  name: string | null;
  arena: CanvasImageSource | null;
  face: CanvasImageSource | null;
}

export type GymCue =
  'news' | 'gather' | 'burst' | 'stand' | 'free' | 'gate' | 'leaving' | 'through' | 'gone';

/** Where the player is, as far as the gym has to know. */
export interface GymPlayer {
  /** On both feet, and not in the middle of anything. */
  standing: boolean;
  /** At the gate, on the way in. */
  entering: boolean;
  /** A button was pressed just now. */
  pressed: boolean;
}

export class GymState {
  t = 0;
  title: string | null = null;
  accent: string | null = null;
  status = 'Warming up';
  readonly card: Record<CardSlot, CardEntry> = Object.fromEntries(
    CARD_SLOTS.map((slot) => [slot, { name: null, arena: null, face: null }]),
  ) as Record<CardSlot, CardEntry>;
  /** Counts what changes on the monitor, so it is only drawn again then. */
  edition = 0;

  fighter: 'robot' | 'called' | 'changing' | 'own' = 'robot';
  fighterT = 0;
  gate: 'shut' | 'opening' | 'open' = 'shut';
  gateT = 0;
  leave: 'waiting' | 'leaving' | 'gone' = 'waiting';
  leaveT = 0;

  /** A finished picture over the card, while there is one. */
  news: GymNews | null = null;
  newsT = 0;
  /** The slot the card points at, and what it says of it. */
  pointed: CardSlot = 'you';
  pointedT = 0;
  line: string | null = null;
  /** Seconds the build has taken; it stops when the game is ready. */
  buildS = 0;

  private gateAsked = false;
  private allDone = false;
  private readonly seen = new Set<string>();
  private readonly waiting: GymNews[] = [];

  /** The game can be played: no more robots. */
  get ready(): boolean {
    return this.gateAsked;
  }
  /** The robot is gone and the player's own fighter stands there. */
  get themself(): boolean {
    return this.fighter === 'own' || (this.fighter === 'changing' && this.fighterT >= CHANGE.burst);
  }
  /** The player has no say while their robot changes or they walk out. */
  get held(): boolean {
    return this.fighter === 'changing' || this.leave !== 'waiting';
  }

  setStatus(status: string): void {
    if (!status || this.gateAsked || status === this.status) return;
    this.status = status;
    this.edition++;
  }

  /** The build had taken this long already: the player may have come in late,
   * or been looking at the list. */
  setBuildTime(seconds: number): void {
    if (!this.gateAsked) this.buildS = Math.max(this.buildS, seconds);
  }

  setGame(game: { title?: string | null; accent?: string | null }): void {
    if (game.title) this.title = game.title;
    if (game.accent) this.accent = game.accent;
    this.edition++;
  }

  setSlot(slot: CardSlot, entry: Partial<CardEntry>): void {
    Object.assign(this.card[slot], entry);
    this.edition++;
  }

  /** A finished piece of the game. `past`: made before the player came in, so
   * it is not news. */
  addNews(piece: GymNews, past = false): void {
    if (this.seen.has(piece.id)) return;
    this.seen.add(piece.id);
    if (!past) this.waiting.push(piece);
  }

  /** The player's own fighter is painted: it takes the robot's place. */
  callFighter(): void {
    if (this.fighter !== 'robot') return;
    this.fighter = 'called';
    this.fighterT = 0;
  }

  /** The game can be played. `finishing`: its later bouts are still being
   * made; called again without it once they are done. */
  openGate({ finishing = false }: { finishing?: boolean } = {}): void {
    this.gateAsked = true;
    this.allDone ||= !finishing;
    this.status = this.allDone ? 'The gate is open' : 'Bout 1 is ready';
    this.edition++;
  }

  /** The player looked away for a while: only the last news is still news. */
  catchUp(keep = 2): void {
    this.waiting.splice(0, Math.max(0, this.waiting.length - keep));
  }

  step(dt: number, player: GymPlayer): GymCue[] {
    this.t += dt;
    if (!this.gateAsked) this.buildS += dt;
    const cues: GymCue[] = [];
    this.stepFighter(dt, player, cues);
    this.stepGate(dt, cues);
    this.stepLeave(dt, player, cues);
    this.stepMonitor(dt, cues);
    return cues;
  }

  private stepFighter(dt: number, player: GymPlayer, cues: GymCue[]): void {
    const before = this.fighterT;
    this.fighterT += dt;
    if (this.fighter === 'called') {
      if (this.t < ROBOT_SHOWS_S || this.leave !== 'waiting') return;
      if (!player.standing && this.fighterT < PATIENCE_S) return;
      this.fighter = 'changing';
      this.fighterT = 0;
      cues.push('gather');
      return;
    }
    if (this.fighter !== 'changing') return;
    const passed = (at: number) => before < at && this.fighterT >= at;
    if (passed(CHANGE.burst)) {
      cues.push('burst');
      // The card shows them at the same moment.
      this.news = null;
      this.newsT = 0;
      this.line = null;
      this.pointed = 'you';
      this.pointedT = 0;
      this.edition++;
    }
    if (passed(CHANGE.stand)) cues.push('stand');
    // Whoever wants to fight on need not watch the whole pose.
    if (this.fighterT >= CHANGE.free || (this.fighterT >= CHANGE.early && player.pressed)) {
      this.fighter = 'own';
      this.fighterT = 0;
      cues.push('free');
    }
  }

  private stepGate(dt: number, cues: GymCue[]): void {
    this.gateT += dt;
    if (this.gate === 'shut') {
      // Not in the middle of the change: the player would miss one of them.
      if (!this.gateAsked || this.fighter === 'called' || this.fighter === 'changing') return;
      this.gate = 'opening';
      this.gateT = 0;
      cues.push('gate');
    } else if (this.gate === 'opening' && this.gateT >= GATE_OPENING_S) this.gate = 'open';
  }

  private stepLeave(dt: number, player: GymPlayer, cues: GymCue[]): void {
    if (this.leave === 'waiting') {
      if (this.gate !== 'open' || !player.entering || this.fighter === 'changing') return;
      this.leave = 'leaving';
      this.leaveT = 0;
      cues.push('leaving');
      return;
    }
    if (this.leave === 'gone') return;
    const before = this.leaveT;
    this.leaveT += dt;
    if (before < LEAVE.light && this.leaveT >= LEAVE.light) cues.push('through');
    if (this.leaveT >= LEAVE.end) {
      this.leave = 'gone';
      cues.push('gone');
    }
  }

  private stepMonitor(dt: number, cues: GymCue[]): void {
    this.newsT += dt;
    this.pointedT += dt;
    // This moment is the fighter's: what comes in now is shown after it.
    if (this.fighter === 'changing') return;
    const next = this.waiting[0];
    if (next && this.newsT >= (this.news ? NEWS_S : 0.6)) {
      this.waiting.shift();
      this.news = next.picture && !next.slot ? next : null;
      this.newsT = 0;
      this.line = next.label;
      this.pointedT = 0;
      if (next.slot) this.pointed = next.slot;
      this.edition++;
      cues.push('news');
    } else if (this.news && this.newsT >= NEWS_S) {
      this.news = null;
      this.line = null;
      this.pointedT = SLOT_S;
      this.edition++;
    }
    if (this.news || this.pointedT < SLOT_S) return;
    // On to the next one there is something to say of.
    const at = CARD_SLOTS.indexOf(this.pointed);
    for (let step = 1; step <= CARD_SLOTS.length; step++) {
      const slot = CARD_SLOTS[(at + step) % CARD_SLOTS.length]!;
      if (!this.card[slot].name && slot !== 'you') continue;
      if (slot !== this.pointed || this.line) this.edition++;
      this.pointed = slot;
      break;
    }
    this.pointedT = 0;
    this.line = null;
  }
}

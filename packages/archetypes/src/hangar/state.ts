// What happens in the hangar, with no drawing and no sound: the robot arms
// work on a bare frame until the player's own ship takes its place, the left
// monitor lets the player practise, the right one shows what has been made,
// and the doors open when the game can be played. The shell says what has been
// made (`showShip`, `flyShip`, `addNews`, `openDoors`); the hangar decides
// when it is shown.
import type { InputSnapshot } from '@sparkade/engine';
import { RobotArm, type Point } from './arms';
import { BAY, DOORS } from './layout';
import { HangarSim, type SimCue } from './sim';

/** The bare frame stands there for at least this long: a player who comes in
 * late still sees the change. */
const FRAME_SHOWS_S = 4;
/** The change, in seconds from its start: the arms gather at the foot of the
 * hull, weld their way up it, and the ship stands there. */
export const CHANGE = { gather: 0.7, done: 3.5, end: 4.3 } as const;
export const DOORS_OPENING_S = 1.6;
/** The launch: engines, away through the doors, and black. */
export const LIFTOFF = { away: 1.1, close: 2.25, end: 2.8 } as const;
/** How long after the doors begin to open the launch button works: a player
 * who is hammering buttons should see what happened first. */
const ARMED_S = 0.8;
/** How long the right monitor stays on one piece: a new one, and one it has
 * shown before. */
const NEWS_S = 2.4;
const AGAIN_S = 4.5;

export interface HangarNews {
  /** One piece is shown once, however often it is announced. */
  id: string;
  label: string;
  /** Null for a piece that is not a picture (the design, music). */
  picture: CanvasImageSource | null;
  width: number;
  height: number;
}

/** A ship, or the frame of one, as it stands on the pad: places on it to weld
 * at, and its highest point, in the world. */
export interface HangarHull {
  spots: readonly Point[];
  top: number;
}

export type HangarCue =
  | { from: 'sim'; kind: SimCue }
  | {
      from: 'hangar';
      kind: 'gather' | 'changed' | 'ownShip' | 'doors' | 'ignite' | 'away' | 'gone' | 'news';
    };

export class HangarState {
  t = 0;
  title: string | null = null;
  accent: string | null = null;
  status = 'Warming up';
  readonly sim: HangarSim;
  readonly arms: readonly [RobotArm, RobotArm];

  ship: 'frame' | 'called' | 'changing' | 'whole' = 'frame';
  shipT = 0;
  /** Whose ship is on the practice monitor, and for how long. */
  flying: 'trainer' | 'own' = 'trainer';
  flyingT = 0;
  doors: 'shut' | 'opening' | 'open' = 'shut';
  doorsT = 0;
  launch: 'waiting' | 'launching' | 'gone' = 'waiting';
  launchT = 0;

  news: HangarNews | null = null;
  newsT = 0;
  madeCount = 0;
  /** Seconds the build has taken; it stops when the game is ready. */
  buildS = 0;

  private hull: HangarHull;
  private nextHull: HangarHull | null = null;
  private ownShip = false;
  private doorsAsked = false;
  private allDone = false;
  /** How far out from the middle the seam is, eased. */
  private seamHalf = 0;
  private readonly seen = new Set<string>();
  private readonly waiting: HangarNews[] = [];
  private readonly shown: HangarNews[] = [];
  private again = 0;

  constructor(frame: HangarHull, random: () => number = Math.random) {
    this.hull = frame;
    this.sim = new HangarSim(random);
    this.arms = [new RobotArm(0, random), new RobotArm(1, random)];
  }

  get ready(): boolean {
    return this.doorsAsked;
  }
  /** The launch button is lit, and works. */
  get armed(): boolean {
    return (
      this.launch === 'waiting' &&
      (this.doors === 'open' || (this.doors === 'opening' && this.doorsT > ARMED_S))
    );
  }

  setStatus(status: string): void {
    if (status && !this.doorsAsked) this.status = status;
  }

  /** The build had taken this long already: the player may have come in late,
   * or been looking at the list. */
  setBuildTime(seconds: number): void {
    if (!this.doorsAsked) this.buildS = Math.max(this.buildS, seconds);
  }

  setGame(game: { title?: string | null; accent?: string | null }): void {
    if (game.title) this.title = game.title;
    if (game.accent) this.accent = game.accent;
  }

  /** A finished piece of the game. `past`: made before the player came in, so
   * it is not news, but it is shown between the news. */
  addNews(piece: HangarNews, past = false): void {
    if (this.seen.has(piece.id)) return;
    this.seen.add(piece.id);
    this.madeCount++;
    if (!past) this.waiting.push(piece);
    else if (piece.picture) this.shown.push(piece);
  }

  /** The player's own ship, painted: it takes the frame's place. */
  showShip(hull: HangarHull): void {
    if (this.ship !== 'frame') return;
    this.nextHull = hull;
    this.ship = 'called';
    this.shipT = 0;
  }

  /** Its flight pictures are here: it takes the trainer's place, once it
   * stands in the hangar. */
  flyShip(): void {
    this.ownShip = true;
  }

  /** The game can be played. `finishing`: its later levels are still being
   * made; called again without it once they are done. */
  openDoors({ finishing = false }: { finishing?: boolean } = {}): void {
    this.doorsAsked = true;
    this.allDone ||= !finishing;
    this.status = this.allDone ? 'All systems go' : 'Level 1 is ready';
  }

  /** The player looked away for a while: only the last news is still news. */
  catchUp(keep = 2): void {
    const old = this.waiting.splice(0, Math.max(0, this.waiting.length - keep));
    this.shown.push(...old.filter(({ picture }) => picture));
  }

  /** How much of the hull is the real ship, from its foot up: 0 to 1. */
  get built(): number {
    if (this.ship === 'whole') return 1;
    if (this.ship !== 'changing') return 0;
    return Math.max(0, Math.min(1, (this.shipT - CHANGE.gather) / (CHANGE.done - CHANGE.gather)));
  }

  /** Where the seam between the frame and the ship is now. */
  get seamY(): number {
    const top = Math.min(this.hull.top, this.nextHull?.top ?? BAY.foot);
    return BAY.foot - (BAY.foot - top) * this.built;
  }

  step(dt: number, input: InputSnapshot): HangarCue[] {
    this.t += dt;
    if (!this.doorsAsked) this.buildS += dt;
    const cues: HangarCue[] = [];
    const say = (kind: Extract<HangarCue, { from: 'hangar' }>['kind']) =>
      cues.push({ from: 'hangar', kind });
    this.stepLaunch(dt, input, say);
    if (this.launch === 'waiting')
      for (const kind of this.sim.step(dt, input)) cues.push({ from: 'sim', kind });
    this.stepShip(dt, say);
    this.stepDoors(dt, say);
    this.stepArms(dt);
    this.stepNews(dt, say);
    return cues;
  }

  private stepShip(dt: number, say: (kind: 'gather' | 'changed' | 'ownShip') => void): void {
    this.shipT += dt;
    this.flyingT += dt;
    if (this.ship === 'called' && this.t >= FRAME_SHOWS_S && this.launch === 'waiting') {
      this.ship = 'changing';
      this.shipT = 0;
      this.seamHalf = 0;
      say('gather');
    } else if (this.ship === 'changing' && this.shipT >= CHANGE.end) {
      this.ship = 'whole';
      this.shipT = 0;
      this.hull = this.nextHull!;
    } else if (
      this.ship === 'changing' &&
      this.shipT >= CHANGE.done &&
      this.shipT - dt < CHANGE.done
    )
      say('changed');
    if (this.ownShip && this.flying === 'trainer' && this.ship === 'whole' && this.shipT > 0.8) {
      this.flying = 'own';
      this.flyingT = 0;
      this.sim.clear();
      say('ownShip');
    }
  }

  private stepDoors(dt: number, say: (kind: 'doors') => void): void {
    this.doorsT += dt;
    if (this.doors === 'shut') {
      // Not in the middle of the change: the player would miss one of them.
      if (!this.doorsAsked || this.ship === 'called' || this.ship === 'changing') return;
      this.doors = 'opening';
      this.doorsT = 0;
      say('doors');
    } else if (this.doors === 'opening' && this.doorsT >= DOORS_OPENING_S) this.doors = 'open';
  }

  private stepLaunch(
    dt: number,
    input: InputSnapshot,
    say: (kind: 'ignite' | 'away' | 'gone') => void,
  ): void {
    if (this.launch === 'waiting') {
      if (!this.armed || !input.A.pressed) return;
      this.launch = 'launching';
      // With no ship to see off (its picture did not load) it goes straight
      // to black.
      this.launchT = this.ship === 'whole' ? 0 : LIFTOFF.close;
      say('ignite');
      return;
    }
    if (this.launch === 'gone') return;
    const before = this.launchT;
    this.launchT += dt;
    if (before < LIFTOFF.away && this.launchT >= LIFTOFF.away) say('away');
    if (this.launchT >= LIFTOFF.end) {
      this.launch = 'gone';
      say('gone');
    }
  }

  private stepArms(dt: number): void {
    if (this.launch !== 'waiting') {
      for (const arm of this.arms) arm.fold(dt);
      return;
    }
    if (this.ship === 'changing' && this.shipT < CHANGE.done) {
      const y = this.seamY;
      // Both hulls count: the frame may be wider here than the ship.
      const goal = Math.max(halfAt(this.hull, y), halfAt(this.nextHull!, y));
      this.seamHalf += (goal - this.seamHalf) * Math.min(1, dt * 7);
      const k = Math.min(1, this.shipT / CHANGE.gather);
      for (const arm of this.arms) arm.seam(y, this.seamHalf, k * k * (3 - 2 * k));
      return;
    }
    for (const arm of this.arms) arm.step(dt, this.hull.spots);
  }

  private stepNews(dt: number, say: (kind: 'news') => void): void {
    this.newsT += dt;
    const next = this.waiting[0];
    if (next && (!this.news || this.newsT >= NEWS_S)) {
      this.waiting.shift();
      this.news = next;
      this.newsT = 0;
      if (next.picture) this.shown.push(next);
      say('news');
    } else if (!next && this.shown.length > 1 && this.newsT >= AGAIN_S) {
      this.again = (this.again + 1) % this.shown.length;
      if (this.shown[this.again] === this.news) this.again = (this.again + 1) % this.shown.length;
      this.news = this.shown[this.again]!;
      this.newsT = 0;
    } else if (!this.news && this.shown.length) this.news = this.shown[0]!;
  }
}

/** How far a hull reaches from its middle at one height. */
export function halfAt({ spots }: HangarHull, y: number): number {
  let half = 6;
  for (const spot of spots)
    if (Math.abs(spot.y - y) < 6) half = Math.max(half, Math.abs(spot.x - BAY.x));
  return half;
}

/** The ship on its way out: where its middle is, and how large it is drawn.
 * It lifts off the pad, then goes away from us through the open doors. */
export function flightAway(launchT: number, hullHeight: number): Point & { scale: number } {
  const stand = BAY.foot - hullHeight / 2;
  const lift = Math.min(1, launchT / LIFTOFF.away);
  const away = Math.max(0, Math.min(1, (launchT - LIFTOFF.away) / (LIFTOFF.close - LIFTOFF.away)));
  const far = away * away * (3 - 2 * away);
  const goal = { x: DOORS.x + DOORS.w / 2, y: DOORS.y + 74 };
  const y = stand - lift * lift * 8;
  return { x: BAY.x + (goal.x - BAY.x) * far, y: y + (goal.y - y) * far, scale: 1 - 0.95 * far };
}

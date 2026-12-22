// What happens in the loading room, with no drawing and no sound: pieces of
// the game ride the belt into the tank, the robot is replaced by the player's
// hero, and the door opens. The shell says what has been made (`addPiece`,
// `callHero`, `openDoor`); the room decides when it is shown.
import {
  BELT_RIGHT,
  BELT_SPEED,
  BELT_Y,
  BUTTON,
  DOOR,
  FLOOR_Y,
  NOZZLE,
  OUTLET,
  PIPE_MOUTH,
  PIPE_PATH,
  TANK,
} from './layout';

/** How a piece is drawn: a cut-out sprite, a framed picture, a record for
 * music, a paper plan, or a test part the machine made to warm up. */
export type RoomPieceLook = 'sprite' | 'picture' | 'record' | 'plan' | 'part';

export interface RoomPiece {
  /** One piece is shown once, however often it is announced. */
  id: string;
  label: string;
  look: RoomPieceLook;
  picture?: CanvasImageSource | null;
  /** Which test part it is, when it is one. */
  part?: RoomPart;
  /** The picture's own proportions. */
  width?: number;
  height?: number;
  /** World units along a sprite's longer side; a tile when it is not said. */
  size?: number;
}

/** The size a piece is shown at on the belt: a sprite about as large as it is
 * in the game, next to a hero 28 units tall. */
export function roomPieceSize(piece: Pick<RoomPiece, 'look' | 'width' | 'height' | 'size'>): {
  w: number;
  h: number;
} {
  if (piece.look === 'record') return { w: 16, h: 16 };
  if (piece.look === 'plan') return { w: 21, h: 17.5 };
  if (piece.look === 'part') return { w: 14, h: 14 };
  const side = piece.size ?? 16;
  const box = piece.look === 'sprite' ? { w: side, h: side } : { w: 40, h: 22 };
  const width = Math.max(1, piece.width ?? 1);
  const height = Math.max(1, piece.height ?? 1);
  const scale = Math.min(box.w / width, box.h / height);
  // A level painted as one long strip would be a sliver: it is cropped to at
  // most a wide frame by whoever makes the picture, and never thinner here.
  const least = piece.look === 'sprite' ? 4 : 10;
  return { w: Math.max(least, width * scale), h: Math.max(least, height * scale) };
}

export interface MovingPiece extends RoomPiece {
  w: number;
  h: number;
  /** Middle of the piece, and its height above the belt. */
  x: number;
  lift: number;
  vy: number;
  phase: 'belt' | 'suck' | 'pipe' | 'fall';
  /** Seconds in this phase. */
  t: number;
  /** Seconds left of showing the label after the player bumped it. */
  labelT: number;
}

/** A piece that has come out of the pipe, floating in the tank. */
export interface StoredPiece extends RoomPiece {
  w: number;
  h: number;
  /** When it came out, and how many came before it. */
  at: number;
  order: number;
  /** Its own place on its ring, kept for as long as it is shown. */
  spot: number;
  /** It comes out in front of the pipe, and stays there until it has drifted
   * clear: only then may it pass behind. It never changes sides while the two
   * touch, which would look like passing through. */
  inFront: boolean;
  /** When it began to fade, to make room for newer ones. */
  fadesFrom: number | null;
}

export interface RoomPlayer {
  /** Middle of the body, and the feet. */
  x: number;
  feetY: number;
  onGround: boolean;
}

export type RoomCueKind =
  | 'spit'
  | 'bump'
  | 'suck'
  | 'stored'
  | 'clunk'
  | 'button'
  | 'swapStart'
  | 'swapBurst'
  | 'swapLand'
  | 'doorOpen'
  | 'enter'
  | 'entered';
/** Something that happened this step, for sound and sparks. */
export interface RoomCue {
  kind: RoomCueKind;
  x: number;
  y: number;
}

/** The change from robot to hero, in seconds from its start: the light comes
 * down, the robot bursts, the hero lands, the player has control again. */
export const SWAP = { burst: 1.15, land: 1.7, free: 1.95 } as const;
/** How long a hero waits for the robot to be standing before it starts anyway. */
const SWAP_PATIENCE_S = 1.5;
/** A player who comes in after the hero was made still meets the robot first. */
const ROBOT_SHOWS_S = 1.5;
export const DOOR_OPENING_S = 1.1;
export const ENTER_S = 0.8;

const GRAVITY = 420;
const SUCK_S = 0.4;
const PIPE_SPEED = 170;
/** The machine never spits faster than this, so each piece can be seen. */
const SPIT_GAP_S = 0.75;
const PART_EVERY_S = 3.6;
const FIRST_PART_S = 1.2;
/** About as many pieces as a game has; the tank is only full when it is ready. */
const USUAL_PIECES = 30;
const NEARLY_FULL = 0.92;
/** The tank shows this many; earlier pieces fade out. */
export const TANK_SHOWS = 12;

/** Each test part, by the picture it is drawn with. */
const PARTS = [
  ['cog', 'TEST GEAR'],
  ['duck', 'TEST DUCK'],
  ['spring', 'TEST SPRING'],
  ['cube', 'TEST CUBE'],
] as const;
export type RoomPart = (typeof PARTS)[number][0];

const PIPE_LENGTH = PIPE_PATH.reduce((sum, point, index) => {
  const from = PIPE_PATH[index - 1];
  return from ? sum + Math.hypot(point.x - from.x, point.y - from.y) : 0;
}, 0);

/** The point `distance` along the pipe. */
export function pipePoint(distance: number): { x: number; y: number } {
  let left = Math.max(0, distance);
  for (let index = 1; index < PIPE_PATH.length; index++) {
    const from = PIPE_PATH[index - 1]!;
    const to = PIPE_PATH[index]!;
    const length = Math.hypot(to.x - from.x, to.y - from.y);
    if (left <= length)
      return {
        x: from.x + ((to.x - from.x) * left) / length,
        y: from.y + ((to.y - from.y) * left) / length,
      };
    left -= length;
  }
  return { ...PIPE_PATH[PIPE_PATH.length - 1]! };
}

export class LoadingRoomState {
  /** Seconds since the room opened. */
  t = 0;
  /** Made, and still inside the machine. */
  readonly waiting: RoomPiece[] = [];
  readonly moving: MovingPiece[] = [];
  /** In the tank, oldest first. */
  readonly stored: StoredPiece[] = [];
  storedCount = 0;
  /** How full the tank is drawn, following `fill`. */
  level = 0;
  /** What the machine's screen says it is doing. */
  status = 'STARTING THE MACHINE';
  /** The piece the machine made last. */
  lastLabel = '';
  /** Seconds since the machine last spat something out. */
  sinceSpit = 99;
  title: string | null = null;
  /** The game's own accent colour, once its design is known. */
  accent: string | null = null;

  hero: 'robot' | 'called' | 'changing' | 'hero' = 'robot';
  heroT = 0;
  heroName: string | null = null;

  door: 'shut' | 'opening' | 'open' | 'entering' | 'entered' = 'shut';
  doorT = 0;
  private doorAsked = false;
  /** Every last piece is made. The door may open before that. */
  private allDone = false;

  buttonDown = false;

  private readonly seen = new Set<string>();
  private partT = PART_EVERY_S - FIRST_PART_S;
  private parts = 0;

  /** The player has no control: the change is playing, or they are leaving. */
  get holdsPlayer(): boolean {
    return (
      (this.hero === 'changing' && this.heroT < SWAP.free) ||
      this.door === 'entering' ||
      this.door === 'entered'
    );
  }

  /** The hero is on screen, and not the robot. */
  get showsHero(): boolean {
    return this.hero === 'hero' || (this.hero === 'changing' && this.heroT >= SWAP.burst);
  }

  /** How full the tank looks, 0 to 1. */
  get fill(): number {
    if (this.allDone && this.door !== 'shut') return 1;
    return Math.min(NEARLY_FULL, this.storedCount / USUAL_PIECES);
  }

  get ready(): boolean {
    return this.doorAsked;
  }

  /** What is being made now. Not once the game can be played: that is the
   * news then. */
  setStatus(status: string): void {
    if (status && !this.doorAsked) this.status = status;
  }

  setGame(game: { title?: string | null; accent?: string | null }): void {
    if (game.title) this.title = game.title;
    if (game.accent) this.accent = game.accent;
  }

  /** A finished piece of the game. False when it has been here before. */
  addPiece(piece: RoomPiece): boolean {
    if (this.seen.has(piece.id)) return false;
    this.seen.add(piece.id);
    // Real work goes ahead of test parts that are still inside the machine.
    for (let index = this.waiting.length - 1; index >= 0; index--)
      if (this.waiting[index]!.look === 'part') this.waiting.splice(index, 1);
    this.waiting.push(piece);
    return true;
  }

  /** A piece made before the player came in: it is in the tank already. */
  addStored(piece: RoomPiece): boolean {
    if (this.seen.has(piece.id)) return false;
    this.seen.add(piece.id);
    this.putAway(piece);
    return true;
  }

  /** A piece made so long ago that newer ones have taken its place in the
   * tank: only counted. */
  countStored(id: string): void {
    if (this.seen.has(id)) return;
    this.seen.add(id);
    this.storedCount++;
  }

  /** The player looked away while the room stood still: what piled up inside
   * the machine goes to the tank, and only the newest `keep` ride the belt. */
  catchUp(keep = 3): void {
    const behind = this.waiting.length - keep;
    if (behind <= 0) return;
    for (const piece of this.waiting.splice(0, behind))
      if (piece.look !== 'part') this.putAway(piece);
  }

  private putAway(piece: RoomPiece): void {
    const stored: StoredPiece = {
      ...piece,
      ...roomPieceSize(piece),
      at: this.t - SETTLE_S,
      order: this.storedCount++,
      spot: 0,
      inFront: false,
      fadesFrom: null,
    };
    this.stored.push({ ...stored, spot: emptiestSpot(stored, this.stored) });
  }

  /** The player's hero is ready to be shown. */
  callHero(name: string | null = null): void {
    if (this.hero !== 'robot') return;
    this.hero = 'called';
    this.heroT = 0;
    this.heroName = name;
  }

  /** The game can be played: open the door, after a hero that is still
   * changing. Pieces left on the belt do not hold it up. `finishing`: its
   * first level can, and the machine works on; called again when it is done. */
  openDoor({ finishing = false }: { finishing?: boolean } = {}): void {
    this.doorAsked = true;
    this.allDone ||= !finishing;
    this.status = this.allDone ? 'ALL DONE' : 'LEVEL 1 READY';
  }

  private addPart(): void {
    const [part, label] = PARTS[this.parts % PARTS.length]!;
    this.waiting.push({ id: `part-${this.parts++}`, label, look: 'part', part });
  }

  step(dt: number, player: RoomPlayer): RoomCue[] {
    this.t += dt;
    const cues: RoomCue[] = [];
    this.stepMachine(dt, cues);
    this.stepPieces(dt, player, cues);
    this.stepTank(dt);
    this.stepButton(player, cues);
    this.stepHero(dt, player, cues);
    this.stepDoor(dt, player, cues);
    return cues;
  }

  private stepMachine(dt: number, cues: RoomCue[]): void {
    this.sinceSpit += dt;
    // With nothing real to show the machine turns out test parts, so the belt
    // is never empty for long.
    if (this.waiting.length > 0) this.partT = 0;
    else if (!this.allDone) {
      this.partT += dt;
      if (this.partT >= PART_EVERY_S) this.addPart();
    }
    const next = this.waiting[0];
    if (!next || this.sinceSpit < SPIT_GAP_S) return;
    const size = roomPieceSize(next);
    const last = this.moving[this.moving.length - 1];
    // Room for it: the piece before has ridden clear of the outlet.
    if (last?.phase === 'belt' && last.x - last.w / 2 < OUTLET.x + size.w / 2 + 5) return;
    this.waiting.shift();
    this.sinceSpit = 0;
    this.lastLabel = next.label;
    this.moving.push({
      ...next,
      ...size,
      x: OUTLET.x,
      lift: Math.max(0, BELT_Y - OUTLET.y - size.h / 2),
      vy: 30,
      phase: 'belt',
      t: 0,
      labelT: 0,
    });
    cues.push({ kind: 'spit', x: OUTLET.x, y: OUTLET.y });
  }

  private stepPieces(dt: number, player: RoomPlayer, cues: RoomCue[]): void {
    for (const piece of this.moving) {
      piece.t += dt;
      piece.labelT = Math.max(0, piece.labelT - dt);
      if (piece.phase === 'belt') {
        piece.x += BELT_SPEED * dt;
        piece.vy -= GRAVITY * dt;
        piece.lift += piece.vy * dt;
        if (piece.lift <= 0) {
          piece.lift = 0;
          piece.vy = piece.vy < -60 ? -piece.vy * 0.3 : 0;
        }
        const top = BELT_Y - piece.lift - piece.h;
        const touches =
          Math.abs(player.x - piece.x) < piece.w / 2 + 5 &&
          player.feetY > top + 2 &&
          player.feetY - 28 < BELT_Y - piece.lift;
        if (touches && piece.lift === 0 && piece.labelT < 1.2) {
          piece.vy = 105;
          // One label at a time: neighbours on the belt would cover each other.
          for (const other of this.moving) other.labelT = 0;
          piece.labelT = 2;
          cues.push({ kind: 'bump', x: piece.x, y: top });
        }
        if (piece.look === 'part') {
          // The pipe does not want test parts: they roll off the end.
          if (piece.x > BELT_RIGHT + 4) this.phase(piece, 'fall');
        } else if (piece.x >= PIPE_MOUTH.x) {
          this.phase(piece, 'suck');
          cues.push({ kind: 'suck', x: PIPE_MOUTH.x, y: PIPE_MOUTH.y });
        }
      } else if (piece.phase === 'fall') {
        piece.x += BELT_SPEED * 0.6 * dt;
        piece.vy -= GRAVITY * dt;
        piece.lift += piece.vy * dt;
      } else if (piece.phase === 'suck' && piece.t >= SUCK_S) this.phase(piece, 'pipe');
    }
    for (let index = this.moving.length - 1; index >= 0; index--) {
      const piece = this.moving[index]!;
      if (piece.phase === 'fall' && piece.lift <= BELT_Y - FLOOR_Y) {
        cues.push({ kind: 'clunk', x: piece.x, y: FLOOR_Y });
        this.moving.splice(index, 1);
      } else if (piece.phase === 'pipe' && piece.t * PIPE_SPEED >= PIPE_LENGTH) {
        this.moving.splice(index, 1);
        const order = this.storedCount++;
        const arrived = { ...piece, at: this.t, order, spot: 0, inFront: true, fadesFrom: null };
        this.stored.push({ ...arrived, spot: emptiestSpot(arrived, this.stored) });
        const end = pipePoint(PIPE_LENGTH);
        cues.push({ kind: 'stored', ...end });
      }
    }
  }

  private stepTank(dt: number): void {
    // A new piece raises the glow; it does not make it jump.
    this.level += (this.fill - this.level) * Math.min(1, dt * 1.6);
    for (const piece of this.stored) {
      if (!piece.inFront || this.t - piece.at < SETTLE_S) continue;
      if (clearOfPipe(storedPose(piece, this.t))) piece.inFront = false;
    }
    const staying = this.stored.filter((piece) => piece.fadesFrom === null);
    for (const piece of staying.slice(0, Math.max(0, staying.length - TANK_SHOWS)))
      piece.fadesFrom = this.t;
    while (this.stored[0] && storedFade(this.stored[0], this.t) <= 0) this.stored.shift();
  }

  private phase(piece: MovingPiece, phase: MovingPiece['phase']): void {
    piece.phase = phase;
    piece.t = 0;
  }

  /** How far a piece in the pipe has gone, and one being sucked up (0 to 1). */
  pipeDistance(piece: MovingPiece): number {
    return piece.phase === 'pipe' ? piece.t * PIPE_SPEED : 0;
  }
  suckProgress(piece: MovingPiece): number {
    return piece.phase === 'suck' ? Math.min(1, piece.t / SUCK_S) : 0;
  }

  /** The big red button makes the machine cough up a test part. */
  private stepButton(player: RoomPlayer, cues: RoomCue[]): void {
    const down =
      player.onGround &&
      Math.abs(player.x - BUTTON.x) < BUTTON.w / 2 + 3 &&
      Math.abs(player.feetY - FLOOR_Y) < 6;
    if (down && !this.buttonDown) {
      if (this.waiting.length < 2) this.addPart();
      cues.push({ kind: 'button', x: BUTTON.x, y: FLOOR_Y });
    }
    this.buttonDown = down;
  }

  private stepHero(dt: number, player: RoomPlayer, cues: RoomCue[]): void {
    if (this.hero === 'robot') return;
    const before = this.heroT;
    this.heroT += dt;
    if (this.hero === 'hero') return;
    if (this.hero === 'called') {
      if (this.t < ROBOT_SHOWS_S) return;
      if (!player.onGround && this.heroT < SWAP_PATIENCE_S) return;
      this.hero = 'changing';
      this.heroT = 0;
      cues.push({ kind: 'swapStart', x: player.x, y: player.feetY });
      return;
    }
    const passed = (at: number) => before < at && this.heroT >= at;
    if (passed(SWAP.burst)) cues.push({ kind: 'swapBurst', x: player.x, y: player.feetY - 20 });
    if (passed(SWAP.land)) cues.push({ kind: 'swapLand', x: player.x, y: player.feetY });
    if (this.heroT >= SWAP.free) {
      this.hero = 'hero';
      this.heroT = 0;
    }
  }

  private stepDoor(dt: number, player: RoomPlayer, cues: RoomCue[]): void {
    this.doorT += dt;
    if (this.door === 'shut') {
      if (!this.doorAsked || this.hero === 'called' || this.hero === 'changing') return;
      this.door = 'opening';
      this.doorT = 0;
      cues.push({ kind: 'doorOpen', x: DOOR.x, y: FLOOR_Y - DOOR.h / 2 });
    } else if (this.door === 'opening') {
      if (this.doorT < DOOR_OPENING_S) return;
      this.door = 'open';
      this.doorT = 0;
    } else if (this.door === 'open') {
      const inside =
        player.onGround && Math.abs(player.x - DOOR.x) < 8 && Math.abs(player.feetY - FLOOR_Y) < 6;
      if (!inside) return;
      this.door = 'entering';
      this.doorT = 0;
      cues.push({ kind: 'enter', x: DOOR.x, y: FLOOR_Y });
    } else if (this.door === 'entering' && this.doorT >= ENTER_S) {
      this.door = 'entered';
      this.doorT = 0;
      cues.push({ kind: 'entered', x: DOOR.x, y: FLOOR_Y });
    }
  }
}

/** Where the belt's marks are drawn: it moves with what it carries. */
export const beltPhase = (t: number): number => (t * BELT_SPEED) % 16;

/** How wide a piece may be inside the pipe, at its opening, and in the tank. */
const IN_PIPE = 15;
const AT_OPENING = 12;
const IN_TANK = 25;
const fit = (piece: { w: number; h: number }, size: number) =>
  Math.min(1, size / Math.max(piece.w, piece.h));

/** How large a piece is drawn in the pipe: it narrows for the open end, so it
 * comes out through the hole and not through the rim. */
export function pipeScale(piece: { w: number; h: number }, distance = 0): number {
  const near = Math.max(0, Math.min(1, 1 - (PIPE_LENGTH - distance) / 18));
  return fit(piece, IN_PIPE + (AT_OPENING - IN_PIPE) * near);
}

/** One turn on the way through, so it comes out upright. */
export const pipeTurn = (distance: number): number =>
  SUCK_TURN + (Math.PI * 2 - SUCK_TURN) * Math.min(1, distance / PIPE_LENGTH);
/** How far a piece has turned when it reaches the mouth. */
export const SUCK_TURN = 0.5;

/** How long a piece takes from the opening to its place in the tank. */
const SETTLE_S = 1.1;
const FADE_S = 0.9;

export const storedFade = (piece: Pick<StoredPiece, 'fadesFrom'>, t: number): number =>
  piece.fadesFrom === null ? 1 : Math.max(0, 1 - (t - piece.fadesFrom) / FADE_S);

/** Whether a piece drawn there does not touch the end of the pipe. */
export function clearOfPipe({ x, y, reach }: { x: number; y: number; reach: number }): boolean {
  const dx = Math.max(NOZZLE.x - x, 0, x - NOZZLE.x - NOZZLE.w);
  const dy = Math.max(NOZZLE.y - y, 0, y - NOZZLE.y - NOZZLE.h);
  return Math.hypot(dx, dy) > reach;
}

const ringOf = (order: number) => (order % 2 ? 0.62 : 1);
const ringSpeed = (order: number) => 0.32 / ringOf(order);

/** A place for a new piece: where it settles clear of the pipe, as far as can
 * be from the pieces on the same ring, which all turn together. */
function emptiestSpot(piece: StoredPiece, others: readonly StoredPiece[]): number {
  const settled = piece.at + SETTLE_S;
  const ring = others.filter(
    (other) => other.fadesFrom === null && other.order % 2 === piece.order % 2,
  );
  let best = { spot: 0, room: -1 };
  for (let step = 0; step < 48; step++) {
    const spot = (step / 48) * Math.PI * 2 - settled * ringSpeed(piece.order);
    if (!clearOfPipe(storedPose({ ...piece, spot }, settled))) continue;
    // 0 on top of another piece, 2 straight across from all of them.
    const room = Math.min(2, ...ring.map((other) => 1 - Math.cos(spot - other.spot)));
    if (room > best.room + 1e-9) best = { spot, room };
  }
  return best.spot;
}

/** Where a piece in the tank is: out of the opening the way the pipe points,
 * then slowly round the middle. `reach` is as far as it is drawn from there. */
export function storedPose(
  piece: Pick<StoredPiece, 'w' | 'h' | 'at' | 'order' | 'spot'>,
  t: number,
): { x: number; y: number; scale: number; turn: number; reach: number } {
  const { order } = piece;
  const ring = ringOf(order);
  const angle = piece.spot + t * ringSpeed(order);
  const x = TANK.x + TANK.w / 2 + Math.cos(angle) * 52 * ring;
  const y = TANK.y + TANK.h / 2 + Math.sin(angle) * 33 * ring + Math.sin(t * 1.4 + order) * 2;
  const k = Math.max(0, Math.min(1, (t - piece.at) / SETTLE_S));
  const go = 1 - (1 - k) ** 2;
  const out = pipePoint(PIPE_LENGTH);
  const via = { x: out.x + 32, y: out.y + 29 };
  const bend = (from: number, by: number, to: number) =>
    from * (1 - go) ** 2 + 2 * by * go * (1 - go) + to * go * go;
  const small = fit(piece, AT_OPENING);
  const scale = small + (fit(piece, IN_TANK) - small) * go;
  return {
    x: bend(out.x, via.x, x),
    y: bend(out.y, via.y, y),
    scale,
    turn: Math.sin(t * 0.8 + order) * 0.12 * go,
    // Half its diagonal, with a picture's frame.
    reach: (Math.hypot(piece.w + 3.5, piece.h + 3.5) / 2) * scale,
  };
}

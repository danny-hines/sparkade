// The sparring: the fighter's own rules and controls (fighter/game.ts) with no
// rounds, no clock and no way to lose. One weak robot at a time drops in,
// bursts when it is beaten, and the next one comes. A player who is knocked
// down gets up again.
import type { EngineContext, InputSnapshot } from '@sparkade/engine';
import { LOGICAL_BUTTONS } from '@sparkade/shared';
import { FighterGame, FLOOR_Y, type Actor, type MoveId } from '../fighter/game';
import type { GymLook } from './look';
import { gymFighter, gymSpec, PLAYER_HP } from './spec';
import { CHANGE, type GymState } from './state';

export const ROBOTS = ['boxer', 'dancer', 'sumo'] as const;
export type RobotName = (typeof ROBOTS)[number];

/** A robot's own way: how much it takes, how fast it is, and its blows, each
 * with how often it strikes it. */
interface RobotStyle {
  hp: number;
  speed: number;
  heavy?: boolean;
  eager: number;
  blows: readonly (readonly [MoveId, number])[];
}
const STYLES: Record<RobotName, RobotStyle> = {
  boxer: {
    hp: 23,
    speed: 1.12,
    eager: 0.62,
    blows: [
      ['punchLow', 0.55],
      ['punchHigh', 0.45],
    ],
  },
  dancer: {
    hp: 26,
    speed: 1,
    eager: 0.55,
    blows: [
      ['kickLow', 0.55],
      ['kickHigh', 0.3],
      ['punchHigh', 0.15],
    ],
  },
  sumo: {
    hp: 40,
    speed: 0.85,
    heavy: true,
    eager: 0.5,
    blows: [
      ['punchHigh', 0.5],
      ['kickHigh', 0.3],
      ['kickLow', 0.2],
    ],
  },
};

/** How far a robot's colours are turned, by its turn to come: its own first. */
const TURNS: Record<RobotName, readonly number[]> = {
  boxer: [0, 215, 130],
  dancer: [0, 75, 250],
  sumo: [0, 170, 285],
};

/** A robot's stay, in seconds: its pipe rattles, it falls; beaten, it flies
 * for a moment and bursts; and the floor is the player's for a while. */
export const VISIT = { warn: 0.5, burst: 0.27, gap: 1.2, first: 1.1 } as const;
/** How high above the floor it leaves the pipe, and how fast. */
const DROP = { from: 236, speed: 140 } as const;
/** A robot keeps this much farther from the ends of the stage than the player:
 * the painted ones stand that much wider. */
const ROOM = 25;
/** The nearest and farthest from the player a robot lands. */
const LANDS = { near: 62, best: 105, far: 200 } as const;
/** Down, then up again. */
export const DOWN = { lies: 1.25, up: 1.75 } as const;
const HEALS_PER_S = 70;
/** A robot goes easy on somebody who only watches. */
const WATCHING_S = 7;
/** From here on the player stands in the gate. */
export const GATE_X = 468;

export class SparringGame extends FighterGame {
  robot: 'away' | 'dropping' | 'fighting' | 'beaten' = 'away';
  robotT = 0;
  who: RobotName = 'boxer';
  beaten = 0;
  /** Seconds the player has been down, or -1. */
  downT = -1;

  private cast: RobotName[] = [...ROBOTS];
  private readonly turns: Record<RobotName, number> = { boxer: 0, dancer: 0, sumo: 0 };
  private wait: number = VISIT.first;
  private sinceInput = 0;
  private left = false;

  constructor(
    engine: EngineContext,
    private readonly gym: GymState,
    private readonly room: GymLook,
    private readonly options: {
      onEnter(): void;
      select?: { open(): void };
    },
  ) {
    super(engine, gymSpec(), room);
    room.join(this);
    this.phase = 'fight';
    this.roundPhase = 'fight';
    this.p = this.makeActor(gymFighter('You', PLAYER_HP), false, 0, 0);
    this.p.x = (this.stageMin + this.stageMax) / 2;
    this.callNext();
  }

  override start(): void {
    this.engine.music.playSong('theme');
  }

  /** From the pause menu: a fresh start against a fresh robot. */
  override restart(): void {
    if (this.gym.held) return;
    this.beaten = 0;
    this.downT = -1;
    this.p.hp = PLAYER_HP;
    if (this.p.state === 'ko') this.p.state = 'idle';
  }

  get playerX(): number {
    return this.p.x;
  }
  get robotX(): number {
    return this.o.x;
  }

  /** Whether a robot is on the floor, or on its way to it. */
  get company(): boolean {
    return this.robot === 'dropping' || this.robot === 'fighting';
  }

  private callNext(): void {
    if (!this.cast.length) {
      // The same three again, never the same one twice running.
      const others = ROBOTS.filter((name) => name !== this.who);
      if (this.engine.rng.chance(0.5)) others.reverse();
      this.cast = [others[0]!, this.who, others[1]!];
    }
    const next = this.cast.shift()!;
    const turns = TURNS[next];
    this.room.prepareRobot(next, turns[this.turns[next]++ % turns.length]!);
    this.who = next;
  }

  // ------------------------------------------------------------------- step

  protected override simulate(dt: number, input: InputSnapshot): void {
    if (!this.room.open) return;
    this.phaseT += dt;
    const { p, gym } = this;
    if (this.options.select && input.SELECT.pressed && gym.leave === 'waiting') {
      this.options.select.open();
      return;
    }
    const pressed = LOGICAL_BUTTONS.some((button) => input[button].pressed);
    this.sinceInput = pressed || p.state === 'walk' ? 0 : this.sinceInput + dt;
    const standing = p.y >= FLOOR_Y - 0.5 && p.state !== 'ko' && p.state !== 'attack';
    const cues = gym.step(dt, {
      standing,
      pressed,
      entering: standing && p.state === 'walk' && input.RIGHT.held && p.x >= GATE_X,
    });
    for (const cue of cues) {
      if (cue === 'gather') this.settle();
      // The light takes the robot with it; and once the gate opens, none may
      // stand in the way.
      if ((cue === 'burst' || cue === 'gate') && this.company) this.burst();
      if (cue === 'gone' && !this.left) {
        this.left = true;
        this.options.onEnter();
      }
      this.room.cue(cue);
    }
    this.stepRobot(dt);
    if (gym.leave !== 'waiting') {
      this.walkOut(dt);
      return;
    }
    this.stepPlayer(dt, input);
    if (this.robot === 'fighting') {
      this.o.aggression = this.sinceInput > WATCHING_S ? 0.05 : STYLES[this.who].eager;
      if (p.state === 'ko' || gym.held) this.stand(this.o, dt);
      else this.aiControl(this.o, p, dt);
      this.stepActor(this.o, dt);
      this.resolveHits(p, this.o);
      this.resolveHits(this.o, p);
      this.bodyPush();
      this.keepInView();
      this.o.x = this.within(this.o.x);
      if (this.o.state === 'ko') this.enter('beaten');
      if (p.hp <= 0 && this.downT < 0) this.downT = 0;
    }
  }

  private enter(robot: SparringGame['robot']): void {
    this.robot = robot;
    this.robotT = 0;
  }

  /** The player's own part of a step. */
  private stepPlayer(dt: number, input: InputSnapshot): void {
    const { p } = this;
    if (this.robot === 'fighting' && !this.gym.held) this.faceOff();
    else if (p.state === 'walk' && Math.abs(p.vx) > 1) p.facing = p.vx > 0 ? 1 : -1;
    this.tickKit(p, dt);
    if (this.downT >= 0) {
      this.downT += dt;
      if (this.downT >= DOWN.up) {
        this.downT = -1;
        p.state = 'idle';
        p.stunT = 0;
        p.escapeT = 0.9;
      } else if (this.downT > DOWN.lies) p.hp = PLAYER_HP;
    } else if (this.gym.held) {
      this.stand(p, dt);
      p.escapeT = 0.3;
    } else this.control(p, dt, input);
    if (this.robot !== 'fighting' && p.state !== 'ko')
      p.hp = Math.min(PLAYER_HP, p.hp + HEALS_PER_S * dt);
    this.stepActor(p, dt);
  }

  /** Standing still, whatever it was doing. */
  private stand(a: Actor, dt: number): void {
    this.tickKit(a, dt);
    if (a.state === 'ko') return;
    a.block = a.crouch = false;
    a.move = null;
    a.vx = 0;
    a.stunT = 0;
    a.state = a.y < FLOOR_Y - 0.5 ? 'jump' : 'idle';
  }

  /** The change begins: the player is on their feet for it. */
  private settle(): void {
    const { p } = this;
    this.downT = -1;
    p.hp = PLAYER_HP;
    p.state = 'idle';
    p.y = FLOOR_Y;
    p.vy = 0;
    p.bufferedMove = null;
  }

  private stepRobot(dt: number): void {
    this.robotT += dt;
    const { o } = this;
    if (this.robot === 'away') {
      if (this.gym.ready || this.gym.fighter === 'changing' || this.gym.leave !== 'waiting') return;
      if (this.robotT < this.wait || !this.room.takeRobot()) return;
      this.sendRobot();
    } else if (this.robot === 'dropping') {
      if (this.robotT < VISIT.warn) return;
      if (o.vy === 0) {
        // The camera has turned to the pipe since: straight down from there.
        o.x = this.within(this.room.underPipe());
        o.vy = DROP.speed;
      }
      this.stepActor(o, dt);
      if (o.y < FLOOR_Y - 0.5) return;
      o.state = 'idle';
      o.aiRecoveryT = 0.55;
      this.enter('fighting');
      this.room.landed();
    } else if (this.robot === 'beaten') {
      this.stepActor(o, dt);
      if (this.robotT >= VISIT.burst) this.burst();
    }
  }

  private sendRobot(): void {
    const style = STYLES[this.who];
    this.o = this.makeActor(
      gymFighter('Robot', style.hp, {
        build: style.heavy ? 'heavy' : 'balanced',
        speedScale: style.speed,
        powerScale: 0.85,
      }),
      true,
      style.eager,
      1,
    );
    this.o.x = this.landing();
    this.o.y = FLOOR_Y - DROP.from;
    this.o.state = 'jump';
    this.o.facing = this.o.x > this.p.x ? -1 : 1;
    this.enter('dropping');
    this.room.dropping(this.o.x);
  }

  /** Under one of the pipes in the ceiling, neither on the player nor far. */
  private landing(): number {
    const off = (x: number) => Math.abs(Math.abs(x - this.p.x) - LANDS.best);
    const under = this.room
      .chutes()
      .filter((x) => x === this.within(x))
      .filter((x) => Math.abs(x - this.p.x) >= LANDS.near && Math.abs(x - this.p.x) <= LANDS.far)
      .sort((a, b) => off(a) - off(b));
    if (under.length) return under[0]!;
    const side = this.p.x > (this.stageMin + this.stageMax) / 2 ? -1 : 1;
    return this.within(this.p.x + side * LANDS.best);
  }

  /** As far to a side as a robot may be. */
  private within(x: number): number {
    return Math.max(this.stageMin + ROOM, Math.min(this.stageMax - ROOM, x));
  }

  private burst(): void {
    this.beaten++;
    this.room.burst(this.o);
    // Gone, not lying there.
    this.o.state = 'idle';
    this.enter('away');
    this.wait = VISIT.gap;
    this.callNext();
  }

  /** Through the gate: to its middle, however far that still is. */
  private walkOut(dt: number): void {
    const { p } = this;
    const goal = this.room.gateX();
    const far = goal - p.x;
    this.stand(p, dt);
    p.escapeT = 1;
    p.facing = Math.abs(far) < 3 ? 1 : far > 0 ? 1 : -1;
    p.state = 'walk';
    p.vx = Math.sign(far) * Math.min(90, Math.abs(far) * 6);
    this.stepActor(p, dt);
  }

  protected override aiMove(_a: Actor, roll: number): MoveId {
    let left = roll;
    const { blows } = STYLES[this.who];
    for (const [move, share] of blows) if ((left -= share) < 0) return move;
    return blows[0]![0];
  }
}

/** How much of the change is behind the player: 0 before the light bursts. */
export const sinceBurst = (gym: GymState): number =>
  gym.fighter === 'changing' ? gym.fighterT - CHANGE.burst : gym.fighter === 'own' ? 9 : -9;

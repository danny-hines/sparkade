// The test track: what a player does while their racing game is being made. The
// workshop's robot drives a kart round a toy track on the workshop's floor. As
// the game's own track, land and racers are painted they take the toys' place
// under and around it, without the drive ever stopping, and when the game can
// be played it goes in through a door across the track.
//
// What happens when is in ./state; the 3D picture is ./scene; the drive is the
// real race's own (../racing2/race.ts). This file ties them together, sounds
// them, and is given the pieces by the shell as they arrive. Going through the
// door calls `onEnter`: the shell then starts the real game, from its beginning.
import {
  type ArchetypeRuntime,
  type EngineContext,
  type GameInstance,
  type HudState,
  type InputSnapshot,
} from '@sparkade/engine';
import {
  INTERNAL_HEIGHT as H,
  INTERNAL_WIDTH as W,
  type ControlLabel,
  type LogicalButton,
  type Racing2Beast,
  type Racing2Ride,
  type RacingSpec,
} from '@sparkade/shared';
import { RaceEngineAudio } from '../racing/rival-audio';
import { PLAYER_INDEX } from '../racing/simulation';
import type { Course } from '../racing2/course';
import { CreatureSound } from '../racing2/creature-sound';
import { SOUNDS, VOICES, soundOf } from '../racing2/game';
import { buildLand, type Land, type LaidLand } from '../racing2/land';
import { LEAPS_ON, Race } from '../racing2/race';
import type { SkyArt } from '../racing2/scene';
import type { CraftSheet } from '../racing2/sheet';
import type { TestTrackArt } from './art';
import { Board, Gate, beside, boardPicture, doorsPicture, gatePicture, type Draw } from './boards';
import { roomCourse, roomLay, roomSetting, type LandAsk } from './course';
import { floorLay } from './floor';
import { Looks, type LookName } from './looks';
import { PASSED, TrackScene, type Thing } from './scene';
import { Skittles } from './skittles';
import { testTrackSpec } from './spec';
import { BURST, SPREAD_S, TrackState, type Stop, type TrackCue } from './state';
import { drawStatus, lit, plated } from './status';

type Picture = TexImageSource;
/** What the game's track is laid as. */
export type TrackAsk = Omit<LandAsk, 'what'>;
/** Pictures of the land, with what is known of its first sky. */
export interface RoomLand {
  laid: LaidLand;
  sky: Picture;
  about: Omit<SkyArt, 'sky'> & { wide?: number };
  ground: Picture;
  rock: Picture;
  inner: Picture;
  props: Picture;
  water?: Picture;
  /** The walls of its towers, for a city in the air. */
  towers?: Picture;
}
export interface RoomRacers {
  sheet: CraftSheet;
  craft: Picture;
  wheels?: Picture;
  /** As in `Racing2ArtManifest`. */
  depths?: Picture;
  beasts?: readonly Racing2Beast[];
}

export interface TestTrackOptions {
  art: TestTrackArt;
  /** Drove through the door. Called once. */
  onEnter(): void;
  /** What SELECT does, with the word for it in the corner. */
  select?: { label: string; open(): void };
  /** The graphics chip was taken away: the track cannot be shown any more. */
  onLost?(): void;
  /** The size of the 3D picture; left out, the screen's. */
  width?: number;
}

export interface TestTrack {
  spec: RacingSpec;
  archetype: ArchetypeRuntime;
  state: TrackState;
  looks: Looks;
  /** The pieces of the game. Each may be let go of once `then` says so. */
  layTrack(ask: TrackAsk, laid: LaidLand, road: Picture): void;
  layLand(ask: TrackAsk, land: RoomLand): void;
  dress(racers: RoomRacers): void;
  /** Runs once all that was handed over before it is on the graphics chip. */
  then(done: () => void): void;
  /** A board beside the track, put up when there is room for one. */
  board(face: Draw): void;
  /** The music of the game's first race, as a sound file. */
  record(file: ArrayBuffer): void;
  /** How large a sheet of sprites may be against how it was painted: a Pi 3 has
   * room for half. */
  readonly sheetScale: number;
  /** For checks: the drive, once it is running. */
  readonly drive: Race | null;
}

/** The first frames take long on a slow machine, and the engine would make up
 * for them all at once. */
const FIRST_FRAMES = 3;
/** The status display is drawn in every so many frames, as a race's own numbers
 * are (../racing2/game.ts). */
const HUD_EVERY = 3;
/** Not steered for this long, whoever is there is kept on the track. */
const GUIDED_S = 0.9;
/** The robot drives by itself when nobody has touched anything for this long. */
const ALONE_S = 3;
const DRIVING = ['LEFT', 'RIGHT', 'UP', 'DOWN', 'A', 'B', 'Y', 'L', 'R'] as const;
/** The door is this far ahead when it appears. */
const DOOR_AHEAD = 330;
/** With nobody driving, the robot waits this far in front of it. */
const DOOR_WAITS = 42;
/** The light of the door fills the screen between these two gaps to it. */
const WHITE = [19, 4] as const;
/** Boards go up this far ahead, where the track is straightest. */
const BOARD_AHEAD = [170, 270] as const;
const BOARD_UP_S = 0.7;
/** How far the front of the track and of the land gets before it has passed
 * everything that can be seen through the haze. */
const REACH = { track: 560, land: 640 } as const;
/** The sky rises from behind the land, later than it; where there is no land to
 * rise from behind, at once. */
const SKY = { waits: 1.5, open: 0.35, rises: 1.5 } as const;
/** How far behind the rivals wait unseen, and how they catch up. */
const PARKED = 72;
const CATCH_UP = { from: 24, by: 15, for: 3.4 } as const;

const spreadAt = (k: number, to: number) => {
  const t = Math.max(0, Math.min(1, k));
  return to * t * t * (1.6 - 0.6 * t);
};
const ease = (k: number) => {
  const t = Math.max(0, Math.min(1, k));
  return t * t * (3 - 2 * t);
};
const lapTime = (t: number) => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}`;

/** Which small picture stands beside a line of news, by its id. */
const LOOK_OF: Record<string, LookName | Stop> = {
  title: 'name',
  racer: 'racers',
  courses: 'courses',
  rivals: 'rivals',
  notes: 'music',
  music: 'music',
};
const PICTURES = new Set<string>([
  'road',
  'ground',
  'props',
  'sky1',
  'sky2',
  'sky3',
  'intro',
  'victory',
  'defeat',
  'boss',
] satisfies LookName[]);
/** What the buttons do, and what going through the doors is called. */
const WORDS: Record<Racing2Ride, { move: string; go: string; hold: string; boost: string }> = {
  hover: { move: 'DRIVE', go: 'GO', hold: 'SLIDE', boost: 'BOOST' },
  kart: { move: 'DRIVE', go: 'GO', hold: 'SLIDE', boost: 'BOOST' },
  moto: { move: 'RIDE', go: 'GO', hold: 'LEAN', boost: 'BOOST' },
  jetski: { move: 'RIDE', go: 'GO', hold: 'DIG IN', boost: 'BOOST' },
  runner: { move: 'RUN', go: 'RUN', hold: 'JUMP', boost: 'SPRINT' },
  plane: { move: 'FLY', go: 'GO', hold: 'BANK', boost: 'BOOST' },
  mount: { move: 'RIDE', go: 'GO', hold: 'LEAP', boost: 'GALLOP' },
  swimmer: { move: 'SWIM', go: 'GO', hold: 'DIVE', boost: 'BURST' },
};
const lookOf = (id: string): LookName | Stop | 'tick' =>
  LOOK_OF[id] ?? (PICTURES.has(id) ? (id as LookName) : 'tick');

export function createTestTrack(options: TestTrackOptions): TestTrack {
  const spec = testTrackSpec();
  const state = new TrackState();
  const looks = new Looks();
  let game: TestTrackGame | null = null;
  /** What came before the room was running. */
  let early: Array<(game: TestTrackGame) => void> = [];
  const tell = (what: (game: TestTrackGame) => void) => {
    if (game) what(game);
    else early.push(what);
  };
  return {
    spec,
    state,
    looks,
    get drive() {
      return game?.race ?? null;
    },
    get sheetScale() {
      return game?.scene.sheetScale ?? 1;
    },
    archetype: {
      id: 'racing',
      version: 'test-track',
      ownCanvas: true,
      painted: true,
      controlHelp: [
        { button: 'LEFT', label: 'STEER LEFT' },
        { button: 'RIGHT', label: 'STEER RIGHT' },
        { button: 'B', label: 'ACCEL' },
        { button: 'Y', label: 'BRAKE' },
        { button: 'A', label: 'BOOST' },
        { button: 'L', label: 'SLIDE' },
      ] satisfies ControlLabel[],
      create(engine) {
        game = new TestTrackGame(engine, options, state, looks);
        for (const what of early) what(game);
        early = [];
        return game;
      },
    },
    layTrack: (...piece) => tell((g) => g.layTrack(...piece)),
    layLand: (...piece) => tell((g) => g.layLand(...piece)),
    dress: (racers) => tell((g) => g.dress(racers)),
    then: (done) => tell((g) => g.scene.then(done)),
    board: (face) => tell((g) => g.faces.push(face)),
    record: (file) => tell((g) => g.record(file)),
  };
}

class TestTrackGame implements GameInstance {
  readonly result = null;
  readonly race: Race;
  readonly scene: TrackScene;
  /** Boards that wait for their turn. */
  readonly faces: Draw[] = [];
  private readonly course: Course;
  private readonly motors = new RaceEngineAudio();
  /** Once the player's racer is an animal: its sound, and which it is. */
  private creature: CreatureSound | null = null;
  private beasts: readonly Racing2Beast[] | undefined;
  private skittles: Skittles | null;
  private boards: { board: Board; at: number }[] = [];
  private gate: Gate | null = null;
  /** The game's kind, and its land, first only the track of it. */
  private ask: TrackAsk | null = null;
  private track: Land | null = null;
  private land: Land | null = null;
  private frames = 0;
  private standing = 0;
  private fresh = true;
  private lostSaid = false;
  /** Seconds since anything was pressed, and whether anything ever was. */
  private still = 0;
  private straight = 0;
  private touched = false;
  private catching = 0;
  private lap: { time: number; best: boolean; at: number } | null = null;
  private best: number | null = null;
  private knocked = -Infinity;
  /** Race 1's music is in, and is playing. */
  private recorded = false;
  private playing: 'own' | 'game' | null = null;

  constructor(
    private readonly engine: EngineContext,
    private readonly options: TestTrackOptions,
    private readonly state: TrackState,
    private readonly looks: Looks,
  ) {
    const { art, width } = options;
    this.course = roomCourse();
    const land = buildLand(this.course, floorLay());
    this.scene = new TrackScene(
      land,
      art,
      ...(width ? ([width, Math.round((width * H) / W)] as const) : []),
    );
    this.race = new Race(art, {
      seed: 21,
      level: 0,
      ride: 'kart',
      place: 'land',
      autopilot: true,
      practice: { course: this.course, land, scene: this.scene },
    });
    this.race.alone = true;
    const me = this.me;
    me.s = 6;
    me.x = 0;
    me.speed = 34;
    this.park();
    this.skittles = new Skittles(land, this.race.length, this.scene, (at) => {
      const { x, z, track } = this.scene.front;
      return track > 0 ? (Math.hypot(at.x - x, at.z - z) - track) / 9 : 1;
    });
    this.scene.things.add(this.burst());
    this.motors.setProfile(VOICES.kart, undefined, 'hover', null);
    this.motors.attach(engine.audio);
  }

  get worldCanvas(): HTMLCanvasElement {
    return this.scene.canvas;
  }
  get hud(): HudState {
    return { score: 0, lives: 0, health: 0, maxHealth: 0, keys: 0, bombs: 0 };
  }
  private get me() {
    return this.race.race.racers[PLAYER_INDEX]!;
  }

  start(): void {
    this.play('own');
  }
  restart(): void {}
  setPaused(paused: boolean): void {
    if (paused) this.hush();
  }
  private hush(): void {
    this.motors.stop();
    this.creature?.stop();
  }
  dispose(): void {
    this.hush();
    this.engine.music.stopSong();
    this.scene.dispose();
  }

  private play(whose: 'own' | 'game'): void {
    if (this.playing === whose) return;
    this.playing = whose;
    if (whose === 'game') this.engine.music.playSong('theme', 'level1');
    else this.engine.music.playSong('theme');
  }

  // -------------------------------------------------- the pieces, as they arrive

  layTrack(ask: TrackAsk, laid: LaidLand, road: Picture): void {
    const { scene, state } = this;
    this.ask = ask;
    this.track = buildLand(this.course, roomLay(ask), laid);
    scene.follow(this.track, ask.liquid);
    scene.wear('road', road);
    scene.then(() => state.offer('track'));
  }
  layLand(ask: TrackAsk, land: RoomLand): void {
    const { scene, state } = this;
    const { about } = land;
    const own = buildLand(this.course, roomLay(ask), land.laid);
    scene.follow(own, ask.liquid);
    scene.wear('sky', land.sky, about.wraps);
    for (const name of ['ground', 'rock', 'inner', 'props', 'water', 'towers'] as const) {
      const picture = land[name];
      if (picture) scene.wear(name, picture);
    }
    scene.describe(about);
    scene.then(() => {
      this.ask = ask;
      this.land = own;
      state.offer('land');
    });
  }
  dress({ sheet, craft, wheels, depths, beasts }: RoomRacers): void {
    this.beasts = beasts;
    this.scene.dress(sheet, craft, wheels, depths);
    this.scene.then(() => this.state.offer('racers'));
  }
  record(file: ArrayBuffer): void {
    const { audio, music } = this.engine;
    audio
      .context()
      .decodeAudioData(file)
      .then((buffer) => {
        if (this.state.gone) return;
        music.setRecordedTrack('level1', buffer);
        this.recorded = true;
      })
      // The room's own tune goes on.
      .catch(() => {});
  }

  // ----------------------------------------------------------------- each step

  update(dt: number, input: InputSnapshot): void {
    const { state, scene, race, engine } = this;
    if (this.frames < FIRST_FRAMES || state.gone) return;
    if (scene.lost) {
      if (!this.lostSaid) {
        this.lostSaid = true;
        this.hush();
        this.options.onLost?.();
      }
      return;
    }
    if (this.options.select && input.SELECT.pressed) {
      this.hush();
      this.options.select.open();
      return;
    }
    race.update(dt, this.hands(dt, input));
    this.follow(dt);
    for (const cue of race.cues) {
      if (cue === 'lap') this.lapped();
      if (cue === 'place' && race.alone) continue;
      if (this.creature && CreatureSound.has(cue)) continue;
      const [event, gain] = SOUNDS[cue];
      engine.sfx.play(event, { gain });
    }
    for (const cue of state.step(dt)) this.on(cue);
    this.spread();
    if (this.skittles?.step(dt, this.me, race.land, 1.75) && state.t - this.knocked > 0.12) {
      this.knocked = state.t;
      engine.sfx.play('hit', { gain: 0.7 });
    }
    this.putUp();
    if (this.gate) this.goIn(this.gate);
    // Its own music belongs to its own land.
    if (this.recorded && state.began.land !== undefined && !state.gone) this.play('game');
    if (!state.gone) this.sound();
  }

  /** What is pressed: by the player, or by the robot when nobody is there. */
  private hands(dt: number, input: InputSnapshot): InputSnapshot {
    const { race } = this;
    if (DRIVING.some((button) => input[button].held)) {
      this.touched = true;
      this.still = 0;
    } else this.still += dt;
    this.straight = input.LEFT.held || input.RIGHT.held ? 0 : this.straight + dt;
    race.guided = this.straight > GUIDED_S;
    const nobody = !this.touched || this.still > ALONE_S;
    race.autopilot = nobody;
    if (!nobody || !this.gate) return input;
    // It does not go in by itself: it stops at the door and waits.
    const room = this.gate.s - this.me.s - DOOR_WAITS;
    const { speed } = this.me;
    const most = Math.sqrt(2 * 16 * Math.max(0, room));
    if (speed < most - 6 && room > 60) return input;
    race.autopilot = false;
    const press = (held: boolean) => ({ held, pressed: false, released: false });
    const across = this.me.x;
    return {
      ...input,
      B: press(speed < most - 3 && room > 4),
      Y: press(speed > most && speed > 1.5),
      LEFT: press(across > 1 && speed > 6),
      RIGHT: press(across < -1 && speed > 6),
    };
  }

  /** Where the rivals are: out of sight behind, catching up, or racing; and
   * past the door, where nobody sees them any more. */
  private follow(dt: number): void {
    const { race, gate } = this;
    const { racers } = race.race;
    if (race.alone) return this.park();
    this.catching = Math.max(0, this.catching - dt);
    racers.forEach((r, i) => {
      if (i === PLAYER_INDEX) return;
      if (this.catching && r.s < this.me.s + 12 - i * 5)
        r.speed = Math.max(r.speed, this.me.speed + CATCH_UP.by);
      if (gate && r.s > gate.s + 5) {
        r.s = gate.s + 5;
        r.speed = 0;
      }
    });
  }
  private park(): void {
    this.race.race.racers.forEach((r, i) => {
      if (i === PLAYER_INDEX) return;
      r.s = this.me.s - PARKED - i * 9;
      r.speed = this.me.speed;
    });
  }

  private lapped(): void {
    const time = this.me.lapTimes.at(-1)!;
    // The first one started on the way.
    const best = this.best !== null && time < this.best;
    this.best = Math.min(this.best ?? Infinity, time);
    this.lap = { time, best, at: this.state.t };
  }

  private on(cue: TrackCue): void {
    const { engine, scene, race, ask } = this;
    const { sfx } = engine;
    switch (cue) {
      case 'track':
      case 'land': {
        const { x, z } = race.land.at(this.me.s + 6, 0, 0);
        Object.assign(scene.front, { x, z });
        race.onto(cue === 'track' ? this.track! : this.land!, roomSetting(ask!));
        if (cue === 'land') {
          scene.spread();
          this.uncover();
        }
        sfx.play('powerup', { gain: 0.8 });
        break;
      }
      case 'racers':
        sfx.play('uiSelect');
        break;
      case 'changed': {
        const { ride } = ask!;
        scene.change();
        race.onto(race.land, roomSetting(ask!), ride);
        this.motors.setProfile(
          VOICES[ride],
          undefined,
          ride === 'jetski' ? 'jetski' : 'hover',
          ride === 'runner'
            ? {
                label: '',
                handling: 'direct',
                surface: 'ground',
                rider: 'onFoot',
                propulsion: 'human',
              }
            : null,
        );
        this.creature = soundOf(ride, this.beasts);
        this.creature?.attach(engine.audio);
        if (this.creature) this.motors.stop();
        this.sparks();
        sfx.play('win', { gain: 0.8 });
        break;
      }
      case 'joined':
        race.alone = false;
        this.catching = CATCH_UP.for;
        race.race.racers.forEach((r, i) => {
          if (i === PLAYER_INDEX) return;
          r.s = this.me.s - CATCH_UP.from - i * 7;
          r.x = (i % 2 ? -1 : 1) * race.land.deck * 0.45;
          r.speed = this.me.speed + CATCH_UP.by;
        });
        break;
      case 'door':
        this.build();
        sfx.play('pickup');
        break;
      case 'opens':
        sfx.play('win');
        break;
    }
  }

  /** The fronts of the new track and the new land move on. */
  private spread(): void {
    const { state, scene, race } = this;
    const { front } = scene;
    const track = state.since('track');
    if (track !== null) {
      const k = track / SPREAD_S.track;
      front.track = k < 1 ? Math.max(0.01, spreadAt(k, REACH.track)) : PASSED;
      if (k >= 1 && this.skittles) {
        this.skittles.clear();
        this.skittles = null;
      }
    }
    const land = state.since('land');
    if (land === null || front.land >= PASSED) return;
    front.land = Math.max(0.01, spreadAt(land / SPREAD_S.land, REACH.land));
    const risen = (land - (race.land.whole ? SKY.open : SKY.waits)) / SKY.rises;
    front.rise = risen < 0 ? -200 : -40 + 145 * ease(risen);
    if (land < Math.max(SPREAD_S.land, SKY.waits + SKY.rises)) return;
    front.land = PASSED;
    scene.settle();
    this.uncover();
  }

  // ------------------------------------------------------- what stands there

  /** One board at a time goes up ahead, and is taken down once it is passed. */
  private putUp(): void {
    const { boards, scene, state } = this;
    for (const one of boards) one.board.up = ease((state.t - one.at) / BOARD_UP_S);
    const first = boards[0];
    if (first && first.board.s < this.me.s - 12) {
      boards.shift();
      scene.things.delete(first.board);
      scene.drop(first.board.picture);
      this.uncover();
    }
    if (!this.faces.length || boards.length > 1 || !state.takeBoard()) return;
    const picture = boardPicture(this.options.art, this.faces.shift()!);
    scene.then(() => {
      if (this.gate) return;
      const board = new Board(
        this.straightest(...BOARD_AHEAD),
        scene.picture(picture),
        this.race.land,
        this.ask?.place === 'ship' && state.since('land') !== null
          ? null
          : beside(this.race.land.deck),
      );
      boards.push({ board, at: this.state.t });
      scene.things.add(board);
      this.uncover();
    });
  }

  /** The place between two distances ahead where the track bends least. */
  private straightest(from: number, to: number): number {
    const { track } = this.course;
    let [at, least] = [this.me.s + from, Infinity];
    for (let ahead = from; ahead <= to; ahead += 10) {
      const s = this.me.s + ahead;
      const bend = [-50, -25, 0].reduce((sum, k) => sum + Math.abs(track.curvatureAt(s + k)), 0);
      if (bend < least) [at, least] = [s, bend];
    }
    return at;
  }

  /** Scenery in the way of a board or the door is left out. */
  private uncover(): void {
    const { scene, boards, gate } = this;
    scene.hidden.clear();
    if (!boards.length && !gate) return;
    for (const prop of scene.props)
      if (boards.some(({ board }) => board.hides(prop)) || gate?.hides(prop))
        scene.hidden.add(prop);
  }

  private build(): void {
    const { scene, race, options } = this;
    const s = this.straightest(DOOR_AHEAD, DOOR_AHEAD + 70);
    this.gate = new Gate(
      s,
      race.land,
      race.land.deck,
      scene.picture(gatePicture(options.art)),
      scene.picture(doorsPicture(options.art)),
    );
    for (const thing of this.gate.things) scene.things.add(thing);
    race.clear(s - 70, s + 20);
    this.uncover();
  }

  private goIn(gate: Gate): void {
    const { state, engine, options } = this;
    gate.open = ease(state.doorOpen);
    if (gate.s - this.me.s > 2 || !state.leave()) return;
    this.hush();
    engine.music.stopSong();
    engine.sfx.play('uiSelect');
    options.onEnter();
  }

  /** The light in which the robot becomes the player's racer. */
  private burst(): Thing {
    const at = () => {
      const { s, x } = this.me;
      return this.race.land.at(s - 0.6, x, 1.1);
    };
    return {
      at,
      draw: (scene) => {
        const t = this.state.since('racers');
        if (t === null || t > BURST.grow + BURST.fade) return;
        const k = t < BURST.grow ? ease(t / BURST.grow) : 1 - (t - BURST.grow) / BURST.fade;
        scene.light(at(), 3 + k * 9, [k * 1.5, k * 1.25, k * 0.75]);
        scene.light(at(), 1.5 + k * 4, [k * 1.6, k * 1.6, k * 1.5]);
      },
    };
  }
  private sparks(): void {
    const { s, x, speed } = this.me;
    for (let n = 0; n < 40; n++) {
      const a = (n / 40) * Math.PI * 2;
      this.race.effects.puff(s, x, 0.4, speed, {
        cell: 'spark',
        from: [Math.cos(a), 0.6 + Math.sin(a) * 0.8, 0],
        go: [Math.cos(a) * 9, 4 + Math.sin(a) * 6, 1],
        size: 0.8,
        life: 0.7,
        color: [2, 1.6, 0.8],
        alpha: 1,
        fall: 9,
        glow: true,
        loose: 0.6,
      });
    }
  }

  private sound(): void {
    const { race } = this;
    if (this.creature) return this.creature.update(race);
    const { racers } = race.race;
    const body = race.bodies[PLAYER_INDEX]!;
    const k = 80 / (race.way?.top ?? 80);
    this.motors.update(
      {
        speed: this.me.speed * k,
        throttle: race.driving,
        boosting: this.me.boostT > 0 || body.turbo > 0,
        drifting: this.me.drifting,
      },
      racers.map(({ s, x, speed, finished }, i) => ({
        s,
        x,
        speed: speed * k,
        finished: finished || (race.alone && i !== PLAYER_INDEX),
      })),
      PLAYER_INDEX,
      race.length,
    );
  }

  // ------------------------------------------------------------------- drawing

  private get white(): number {
    const gap = this.gate ? this.gate.s - this.me.s : Infinity;
    return Math.max(0, Math.min(1, (WHITE[0] - gap) / (WHITE[0] - WHITE[1])));
  }

  render(): void {
    this.frames++;
    // One piece of the game goes to the graphics chip in every other frame.
    if (this.frames > FIRST_FRAMES && this.frames % 2) this.scene.send();
    this.fresh = --this.standing <= 0 || this.white > 0;
    if (this.fresh) {
      this.standing = HUD_EVERY;
      this.engine.renderer.clearThrough();
    }
    this.race.render();
  }

  renderHud(): void {
    if (!this.fresh) return;
    const { state, looks, race, engine, options } = this;
    const { renderer } = engine;
    const { ctx } = renderer;
    drawStatus(ctx, state, looks, lookOf);
    race.drawDash(ctx);
    if (options.select)
      lit(ctx, `(SELECT) ${options.select.label.toUpperCase()}`, W - 12, 64, '#c3cbe6', 1, 'right');
    if (this.best !== null) lit(ctx, `BEST ${lapTime(this.best)}`, 13, H - 46, '#ffd45e');
    if (this.lap && state.t - this.lap.at < 3) {
      const { time, best } = this.lap;
      lit(ctx, `LAP ${lapTime(time)}`, W - 12, 80, '#ffffff', 2, 'right');
      if (best) lit(ctx, 'NEW BEST!', W - 12, 100, '#ffd45e', 1, 'right');
    }
    const b = (button: LogicalButton) => renderer.button(button);
    const nobody = race.autopilot || !this.touched;
    const ride = (state.changedAt !== null && this.ask?.ride) || 'kart';
    const { move, go, hold, boost } = WORDS[ride];
    if (this.gate) {
      if (state.t % 1 < 0.7 || !nobody)
        plated(
          ctx,
          [[nobody ? `HOLD ${b('B')} TO ${move} IN` : `${move} THROUGH THE DOORS`, '#ffffff']],
          W / 2,
          H - 16,
        );
    } else if (nobody || state.t < 5)
      plated(
        ctx,
        [
          [`${move} WHILE YOUR GAME IS MADE`, '#ffffff'],
          [`${b('B')} ${go}   ${b('A')} ${boost}   ${b(LEAPS_ON[ride] ?? 'L')} ${hold}`, '#ffd45e'],
        ],
        W / 2,
        H - 26,
      );
    const { white } = this;
    if (!white) return;
    ctx.fillStyle = `rgba(255,250,232,${white})`;
    ctx.fillRect(0, 0, W, H);
  }
}

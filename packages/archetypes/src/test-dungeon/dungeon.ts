// The test dungeon: the waiting room of a painted adventure, playable while the
// game is being made. A robot walks four rooms of the workshop by the adventure's
// own rules (../adventure2/sim.ts, ../adventure2/hook-sim.ts), where nobody is
// worn down; ./state.ts decides when what is painted takes the workshop's place,
// and this shows it.
//
// It runs in the ordinary GameHost, so it has the shell's controls, volumes and
// pause menu, but it is no archetype of a game: it is not in the archetype
// registry, nothing generates it, and its spec is never stored or linted.
import type {
  ArchetypeRuntime,
  EngineContext,
  GameInstance,
  HudState,
  InputSnapshot,
} from '@sparkade/engine';
import type {
  Adventure2Figure,
  Adventure2Idea,
  Adventure2Sheet,
  AdventureSpec,
  ControlLabel,
} from '@sparkade/shared';
import { HookSim } from '../adventure2/hook-sim';
import { Grounds, Look, type Adventure2Art } from '../adventure2/look';
import { Adventure2Sim, type SimEvent, type SimInput } from '../adventure2/sim';
import { ROOM_H, ROOM_W, T } from '../adventure2/tiles';
import { RoomView } from '../adventure2/view';
import type { Picture, TestDungeonArt } from './art';
import { HALL, STATUE, STORE, YARD, packOf, testDungeonRooms } from './rooms';
import { testDungeonSpec } from './spec';
import { BEAM, DungeonState, SPREAD_S, type DungeonCue } from './state';
import { drawCard, drawMap, drawWords, hintFor } from './status';

const STILL: SimInput = { x: 0, y: 0, hit: false, tool: false };
const LIGHT = '#ffc25e';
/** The first frames take long on a slow machine, and the engine would make up
 * for them all at once. */
const FIRST_FRAMES = 3;
/** More scrap robots come this long after the last one is down. */
const PACK_AGAIN_S = 1.6;
/** Seconds until all is white behind the gate. */
const WHITE_S = 0.55;
/** How long the cloth takes to fly off the guardian. */
const CLOTH_S = 1.1;
const CLOTH_H = 66;

const controls = (idea: Adventure2Idea): ControlLabel[] => [
  { button: 'LEFT', label: 'Walk' },
  { button: 'RIGHT', label: 'Walk' },
  { button: 'UP', label: 'Walk' },
  { button: 'DOWN', label: 'Walk' },
  { button: 'A', label: idea === 'hook' ? 'Throw the hook' : 'Cross over' },
  { button: 'B', label: 'Strike' },
  { button: 'X', label: 'Set the room right' },
];

/** The dungeon's own rooms in the game's look: of the one world, or of both. */
export interface PaintedRooms {
  paintings: readonly Picture[];
  glow: readonly [string, string];
  names: readonly string[];
  /** They are laid out: nothing is drawn from the paintings any more. */
  done(): void;
}

export interface TestDungeon {
  readonly spec: AdventureSpec;
  readonly archetype: ArchetypeRuntime;
  /** Report what has been made here; the dungeon shows it in its own time. */
  readonly state: DungeonState;
  showGear(props: Adventure2Art['props']): void;
  showRooms(rooms: PaintedRooms): void;
  /** `card`: how it is shown on the map, once the hero or the guardian has
   * stepped in. */
  showFigure(
    name: Adventure2Figure,
    sheet: Adventure2Sheet & { image: Picture },
    card?: CanvasImageSource | null,
  ): void;
  /** A piece of the game's music. */
  record(file: ArrayBuffer): void;
  /** Gives the memory back that the game needs next. Nothing is drawn after. */
  close(): void;
}

export interface TestDungeonOptions {
  art: TestDungeonArt;
  idea: Adventure2Idea;
  onEnter(): void;
  /** What SELECT opens, if the shell has something to open. */
  select?: { label: string; open(): void };
}

export function createTestDungeon(options: TestDungeonOptions): TestDungeon {
  const state = new DungeonState();
  let game: DungeonGame | null = null;
  const early: ((game: DungeonGame) => void)[] = [];
  /** What comes before the room runs waits for it. */
  const tell = (what: (game: DungeonGame) => void) => {
    if (game) what(game);
    else early.push(what);
  };
  return {
    spec: testDungeonSpec(),
    state,
    archetype: {
      id: 'test-dungeon',
      version: '1',
      painted: true,
      controlHelp: options.select
        ? [...controls(options.idea), { button: 'SELECT', label: options.select.label }]
        : controls(options.idea),
      create: (engine) => {
        const made = new DungeonGame(engine, state, options);
        game = made;
        for (const what of early.splice(0)) what(made);
        return made;
      },
    },
    showGear: (props) => tell((g) => g.showGear(props)),
    showRooms: (rooms) => tell((g) => g.showRooms(rooms)),
    showFigure: (name, sheet, card) => tell((g) => g.showFigure(name, sheet, card)),
    record: (file) => tell((g) => g.record(file)),
    close: () => game?.close(),
  };
}

export class DungeonGame implements GameInstance {
  readonly hud: HudState = { score: 0, lives: 0, health: 0, maxHealth: 0, keys: 0, bombs: 0 };
  readonly result = null;
  readonly sim: Adventure2Sim;
  readonly view: RoomView;
  private readonly rooms;
  /** Painted for the game, and not shown yet, or only now. */
  private gear: Adventure2Art['props'] = {};
  private figures: Adventure2Art['figures'] = {};
  private readonly cards: Partial<Record<Adventure2Figure, CanvasImageSource | null>> = {};
  private painted: PaintedRooms | null = null;
  private grounds: Grounds | null = null;
  /** The look that gives way, and how far the new one has spread. */
  private old: { look: Look; t: number; long: number; x: number; y: number } | null = null;
  private late = false;
  private unveiled: number | null = null;
  private names: readonly string[] = ['the workshop', 'the blueprint'];
  private note: { text: string; t: number } | null = null;
  private empty = 0;
  private frames = 0;
  private laid = false;
  private entered = false;
  private playing: 'own' | 'game' | null = null;
  private recorded = false;
  private closed = false;

  constructor(
    private readonly engine: EngineContext,
    private readonly state: DungeonState,
    private readonly options: TestDungeonOptions,
  ) {
    const { idea, art } = options;
    this.rooms = testDungeonRooms(idea);
    const setup = {
      areas: [this.rooms],
      law: 'calm',
      temper: 'guards',
      seed: 5,
      practice: { gate: () => state.gateAt !== null },
    } as const;
    this.sim = idea === 'hook' ? new HookSim(setup) : new Adventure2Sim(setup);
    this.sim.hasTool = true;
    this.view = new RoomView(
      engine,
      this.sim,
      new Look(art),
      { hero: '#ff9a4a', foe: '#2f8f92', good: '#7fdc7c', gold: LIGHT },
      'hammer',
    );
    this.view.standers = [{ ix: HALL, y: STATUE.y * T, draw: (x) => this.statue(x) }];
  }

  // ------------------------------------------------------------------- flow

  start(): void {
    this.play('own');
  }
  /** The pause menu's: the room set right. */
  restart(): void {
    this.setRight();
  }
  dispose(): void {
    this.engine.music.stopSong();
    this.close();
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.painted?.done();
    this.view.look.grounds.close();
    this.grounds?.close();
  }

  private play(whose: 'own' | 'game'): void {
    if (this.playing === whose) return;
    this.playing = whose;
    if (whose === 'game') this.engine.music.playSong('theme', 'level1');
    else this.engine.music.playSong('theme');
  }

  // -------------------------------------------------- the pieces, as they arrive

  showGear(props: Adventure2Art['props']): void {
    this.gear = props;
    this.state.offer('gear');
  }

  showRooms(painted: PaintedRooms): void {
    this.painted?.done();
    this.painted = painted;
    this.grounds = new Grounds([painted.paintings]);
  }

  showFigure(
    name: Adventure2Figure,
    sheet: Adventure2Sheet & { image: Picture },
    card: CanvasImageSource | null = null,
  ): void {
    this.cards[name] = card;
    this.figures = { ...this.figures, [name]: sheet };
    const { heroWalk, heroAct } = this.figures;
    if (name === 'guardian' || name === 'foe1' || name === 'foe2') this.state.offer(name);
    else if (heroWalk && heroAct) this.state.offer('hero');
    // The hero stepped in already, and this belongs to them.
    if (name === 'heroHook' && this.state.changed) this.late = true;
  }

  record(file: ArrayBuffer): void {
    const { audio, music } = this.engine;
    audio
      .context()
      .decodeAudioData(file)
      .then((buffer) => {
        if (this.closed) return;
        music.setRecordedTrack('level1', buffer);
        this.recorded = true;
      })
      // The workshop's own tune goes on.
      .catch(() => {});
  }

  // ----------------------------------------------------------------- each step

  update(dt: number, input: InputSnapshot): void {
    const { state, sim, view } = this;
    if (this.frames < FIRST_FRAMES || this.closed) return;
    if (state.leftAt !== null) {
      state.t += dt;
      if (state.t - state.leftAt > WHITE_S && !this.entered) {
        this.entered = true;
        this.options.onEnter();
      }
      return;
    }
    if (this.options.select && input.SELECT.pressed) {
      this.options.select.open();
      return;
    }
    view.tick(dt);
    if (this.note && (this.note.t -= dt) < 0) this.note = null;
    if (this.old && (this.old.t += dt) >= this.old.long) this.spread();
    if (this.late && !this.old) {
      this.late = false;
      this.wear({ figures: { heroHook: this.figures.heroHook } });
    }
    for (const cue of state.step(dt, { calm: this.calm, inHall: this.inHall })) this.on(cue);
    if (this.recorded && state.has('rooms')) this.play('game');
    if (view.sliding) {
      view.slideOn(dt);
      return;
    }
    const held = state.has('hero') && !state.changed;
    if (input.X.pressed && !held) {
      this.setRight();
      this.engine.sfx.play('uiBack');
      return;
    }
    const was = sim.ix;
    // Nothing touches whoever stands in the beam.
    if (held) sim.hero.safe = 0.2;
    sim.step(dt, held ? STILL : keys(input));
    const { events } = sim;
    sim.events = [];
    for (const event of events) this.happened(event);
    if (sim.leftArea) this.leave();
    else if (sim.ix !== was) {
      this.spread();
      this.note = null;
      view.moveOn(was, this.rooms);
    } else this.refill(dt);
  }

  /** The robot stands or walks, and nothing else is going on. */
  private get calm(): boolean {
    const { sim, view, old } = this;
    const { hero } = sim;
    const flying = sim instanceof HookSim && !!(sim.line || sim.zip);
    if (old || view.sliding || view.turning || flying) return false;
    return !(hero.swing || hero.knock > 0 || sim.freeze > 0);
  }

  /** In the hall, where the guardian is seen from everywhere. */
  private get inHall(): boolean {
    return this.sim.ix === HALL;
  }

  private setRight(): void {
    this.spread();
    this.sim.reset();
    this.view.settle();
    this.view.fadeIn();
    this.note = null;
    this.empty = 0;
  }

  /** Another load of scrap robots, some seconds after the last one. */
  private refill(dt: number): void {
    const { sim } = this;
    if (sim.ix !== YARD || sim.foes.length) {
      this.empty = 0;
      return;
    }
    if ((this.empty += dt) < PACK_AGAIN_S) return;
    this.empty = 0;
    for (const foe of this.rooms[YARD]!.foes) sim.bring(foe);
  }

  private leave(): void {
    if (!this.state.leave()) return;
    this.spread();
    this.engine.sfx.play('win');
    this.engine.music.stopSong();
  }

  // ------------------------------------------------------------ what happens

  private on(cue: DungeonCue): void {
    const { state, sim, view, engine, figures } = this;
    const { x, y } = sim.hero;
    switch (cue) {
      case 'card':
        engine.sfx.play('pickup', { gain: 0.5 });
        break;
      case 'gear':
        this.wear({ props: this.gear }, SPREAD_S.gear);
        break;
      case 'rooms': {
        const { glow, names } = this.painted!;
        if (names.length > 1) this.names = names;
        this.wear({ glow }, SPREAD_S.rooms, this.grounds!);
        this.grounds = null;
        break;
      }
      case 'foe1':
        this.wear({ figures: { foe1: figures.foe1 } }, SPREAD_S.foe1);
        break;
      case 'foe2':
        this.wear({ figures: { foe2: figures.foe2 } }, SPREAD_S.foe2);
        // Its throwers come with the next load.
        this.rooms[YARD]!.foes = [...packOf(this.options.idea, true)];
        break;
      case 'guardian':
        this.unveiled = state.t;
        state.arrive('guardian', this.cards.guardian ?? null);
        this.wear({ figures: { guardian: figures.guardian } });
        view.scene.ring(STATUE.x * T, STATUE.y * T - 20, 60, LIGHT, 0.6);
        engine.sfx.play('powerup');
        this.say('There it is. It will be waiting for you at the end.');
        break;
      case 'hero':
        engine.sfx.play('powerup', { gain: 0.6 });
        break;
      case 'changed':
        // A hero without a throw of their own keeps none of the robot's.
        this.wear({
          figures: {
            heroWalk: figures.heroWalk,
            heroAct: figures.heroAct,
            heroHook: figures.heroHook,
          },
        });
        state.arrive('hero', this.cards.heroWalk ?? null);
        view.flash = 0.7;
        view.burst(x, y - 12, 40, '#ffe9b0', 170, 0.8);
        for (const r of [30, 70, 130]) view.scene.ring(x, y - 8, r, LIGHT, 0.7);
        engine.shake(200, 3);
        engine.sfx.play('win', { gain: 0.8 });
        this.say('That is you now!');
        break;
      case 'gate':
        // Under its cloth to the end: it is on the map all the same.
        if (figures.guardian) state.arrive('guardian', this.cards.guardian ?? null, true);
        view.flash = 0.6;
        engine.shake(400, 4);
        engine.sfx.play('adventure2:bars');
        engine.sfx.play('powerup');
        if (sim.ix === HALL)
          for (const r of [40, 90, 170]) view.scene.ring(ROOM_W / 2, 10, r, '#fff1c4', 0.8);
    }
  }

  private happened(event: SimEvent): void {
    // The gate has its own moment, wherever the player is.
    if (event.type === 'bars') return;
    this.view.happened(event);
    if (event.type !== 'item') return;
    const { shards, shardsWanted } = this.sim;
    if (shards < shardsWanted) {
      this.say('One found! There is one more in these rooms.');
      return;
    }
    this.view.flash = 0.4;
    for (const r of [50, 90, 150]) this.view.scene.ring(event.x, event.y, r, LIGHT, 0.8);
    this.engine.sfx.play('win', { gain: 0.8 });
    this.say('That is both of them. You are ready for the real one!');
  }

  private say(text: string): void {
    this.note = { text, t: 4 };
  }

  // -------------------------------------------------------------- how it looks

  /** Puts something of the game in the workshop's place: at once, or spreading
   * from the hero for `long` seconds. */
  private wear(change: Parameters<Look['with']>[0], long = 0, grounds?: Grounds): void {
    this.spread();
    const before = this.view.look;
    const next = before.with(change, grounds);
    this.view.wear(next);
    const { x, y } = this.sim.hero;
    this.old = { look: before, t: 0, long, x, y };
    if (!long) {
      this.spread();
      return;
    }
    this.engine.sfx.play('adventure2:cross');
  }

  /** The new look is everywhere: the old one's memory goes. */
  private spread(): void {
    if (!this.old) return;
    this.old.look.leaveTo(this.view.look);
    this.old = null;
  }

  render(): void {
    this.frames++;
    if (this.closed) return;
    const { view, old } = this;
    this.layOut();
    view.within((x) => {
      if (old) {
        const next = view.look;
        const u = old.t / old.long;
        const r = 14 + u ** 1.5 * 600;
        view.wear(old.look);
        view.room(x);
        view.wear(next);
        x.save();
        x.beginPath();
        x.arc(old.x, old.y, r, 0, Math.PI * 2);
        x.clip();
        view.room(x);
        x.restore();
        x.strokeStyle = '#ffd98a';
        x.lineWidth = 5;
        x.globalAlpha = 0.9 * (1 - u);
        x.beginPath();
        x.arc(old.x, old.y, r, 0, Math.PI * 2);
        x.stroke();
        x.globalAlpha = 1;
      } else view.room(x);
      this.lights(x);
      view.veils(x);
    });
  }

  /** One room a frame is laid out: the workshop's, then the game's. */
  private layOut(): void {
    if (!this.laid) {
      this.laid = this.view.look.grounds.layNext(0, this.rooms);
      if (this.laid) this.options.art.floorsGone?.();
      return;
    }
    if (!this.grounds || this.state.offered('rooms') || !this.grounds.layNext(0, this.rooms))
      return;
    this.painted!.done();
    this.state.offer('rooms');
  }

  /** The beam the hero changes in, and the light from the open gate. */
  private lights(x: CanvasRenderingContext2D): void {
    const { state, sim } = this;
    const beam = state.since('hero');
    if (beam !== null && beam < BEAM.grow + BEAM.fade) {
      const { hero } = sim;
      const strong = beam < BEAM.grow ? beam / BEAM.grow : 1 - (beam - BEAM.grow) / BEAM.fade;
      const light = x.createLinearGradient(hero.x - 26, 0, hero.x + 26, 0);
      light.addColorStop(0, 'rgba(255,214,130,0)');
      light.addColorStop(0.5, `rgba(255,240,200,${0.85 * strong})`);
      light.addColorStop(1, 'rgba(255,214,130,0)');
      x.fillStyle = light;
      x.fillRect(hero.x - 26, 0, 52, hero.y + 8);
    }
    if (state.gateAt !== null && sim.ix === HALL && !this.view.sliding) {
      const light = x.createRadialGradient(ROOM_W / 2, 4, 4, ROOM_W / 2, 4, 90);
      light.addColorStop(0, 'rgba(255,241,196,0.85)');
      light.addColorStop(1, 'rgba(255,214,130,0)');
      x.globalAlpha = 0.75 + 0.2 * Math.sin(state.t * 5);
      x.fillStyle = light;
      x.fillRect(ROOM_W / 2 - 96, 0, 192, 90);
      x.globalAlpha = 1;
    }
    if (state.leftAt !== null) {
      x.globalAlpha = Math.min(1, (state.t - state.leftAt) / (WHITE_S * 0.8));
      x.fillStyle = '#fff6dc';
      x.fillRect(0, 0, ROOM_W, ROOM_H);
      x.globalAlpha = 1;
    }
  }

  /** What is under the cloth, on its block in the hall. */
  private statue(x: CanvasRenderingContext2D): void {
    const { look } = this.view;
    const [foot, y] = [STATUE.x * T, STATUE.y * T];
    if (this.unveiled !== null) {
      const sheet = look.figure('guardian');
      const frames = sheet ? sheet.columns * sheet.rows : 0;
      look.frame(x, 'guardian', frames < 12 ? 0 : 11, foot, y);
    }
    const u = this.unveiled === null ? 0 : (this.state.t - this.unveiled) / CLOTH_S;
    if (u >= 1) return;
    const { cloth } = this.options.art;
    const w = (CLOTH_H * cloth.width) / cloth.height;
    // The picture for it is here: it cannot keep still.
    const stir =
      this.unveiled === null && this.state.offered('guardian')
        ? Math.sin(this.state.t * 22) * Math.max(0, Math.sin(this.state.t * 2.2)) * 1.4
        : 0;
    x.globalAlpha = 1 - u;
    x.drawImage(cloth, foot - w / 2 + stir, y - CLOTH_H - u * 46, w, CLOTH_H);
    x.globalAlpha = 1;
  }

  renderHud(): void {
    const { state, sim, engine, options } = this;
    const { renderer } = engine;
    drawMap(renderer, state);
    drawCard(renderer, state);
    if (options.select && !this.view.sliding) {
      const text = `(SELECT) ${options.select.label}`;
      // On a plate of its own: the rooms may be painted as light as snow.
      renderer.rect(4, 263, text.length * 8 + 7, 15, '#0b1224');
      renderer.text(text, 8, 267, '#aebbe0');
    }
    const hint = hintFor(state, {
      idea: options.idea,
      ix: sim.ix,
      w: sim.w,
      names: this.names,
      crossed: sim.ix === STORE && sim.filled.size > 0,
    });
    drawWords(renderer, state, hint, this.note?.text ?? null);
  }
}

const keys = (input: InputSnapshot): SimInput => ({
  x: Number(input.RIGHT.held) - Number(input.LEFT.held),
  y: Number(input.DOWN.held) - Number(input.UP.held),
  hit: input.B.pressed,
  tool: input.A.pressed || input.Y.pressed,
});

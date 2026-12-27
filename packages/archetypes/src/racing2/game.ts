// The V2 racer as a game: a cup of three races in one place, raced by the same
// five racers, each race on a course of its own under a sky of its own. The cup
// keeps V1's rules (points, standings, story cards, scores); what is raced is
// race.ts. The 3D picture is on a canvas of its own under the game's, which
// holds only what is drawn over it.
import {
  drawText,
  type EngineContext,
  type GameInstance,
  type GameResult,
  type HudState,
  type InputSnapshot,
  type RecordedTrackName,
} from '@sparkade/engine';
import {
  INTERNAL_HEIGHT as H,
  INTERNAL_WIDTH as W,
  RACING2_RACES,
  type ControlLabel,
  type Racing2Race,
  type Racing2Ride,
  type Racing2Spec,
  type RacingEngineProfile,
} from '@sparkade/shared';
import { RaceEngineAudio } from '../racing/rival-audio';
import {
  classifyRace,
  createCup,
  CUP_POINTS,
  cupComplete,
  cupStandings,
  PLAYER_INDEX,
  RACER_COUNT,
  recordRaceResult,
  restartCup,
  type ClassifiedEntry,
} from '../racing/simulation';
import { COLORS, Race, RIVAL_SCALES, type Cue } from './race';
import type { SceneArt, SkyArt } from './scene';
import type { SettingId } from './settings';

/** A game's painted world and racers, ready to draw. */
export interface Racing2Art extends Omit<SceneArt, keyof SkyArt> {
  ride: Racing2Ride;
  place: SettingId;
  races: Record<Racing2Race, SkyArt & { seed: number }>;
  /** Each racer's colour on the little map, the player's first. */
  colors?: readonly string[];
  /** Opens at a later race, for trying it out: 0 is the first. */
  startAt?: number;
  /** The size of the 3D picture; left out, the screen's. */
  width?: number;
}

const HARD: Record<Racing2Ride, string> = {
  hover: 'DRIFT',
  kart: 'SLIDE, LET GO FOR A PUSH',
  moto: 'LEAN FURTHER',
  jetski: 'DIG IN TO TURN',
  runner: 'JUMP',
};
export const racing2Controls = (ride: Racing2Ride): ControlLabel[] => [
  { button: 'LEFT', label: 'STEER LEFT' },
  { button: 'RIGHT', label: 'STEER RIGHT' },
  { button: 'B', label: ride === 'runner' ? 'RUN' : 'ACCEL' },
  { button: 'Y', label: 'BRAKE' },
  { button: 'A', label: ride === 'runner' ? 'HOLD TO SPRINT' : 'BOOST' },
  { button: 'L', label: HARD[ride] },
];

/** What each ride sounds like, where the design has no say: V1's engine voices,
 * and the noise of moving for what has no engine. */
export const VOICES: Record<Racing2Ride, RacingEngineProfile | null> = {
  hover: null,
  kart: { family: 'combustion', tone: 0.6, pitch: 5 },
  moto: { family: 'combustion', tone: 0.8, pitch: -1 },
  jetski: { family: 'combustion', tone: 0.45, pitch: 2 },
  runner: null,
};
export const SOUNDS: Record<Cue, readonly [event: string, gain: number]> = {
  count: ['uiMove', 1],
  go: ['uiSelect', 1.2],
  lap: ['pickup', 1],
  last: ['powerup', 1],
  boost: ['powerup', 0.6],
  push: ['powerup', 0.45],
  jump: ['jump', 0.6],
  splash: ['hit', 0.35],
  hit: ['hurt', 0.8],
  scrape: ['hit', 0.7],
  place: ['uiMove', 0.8],
};
/** How fast the rivals are by the game's difficulty. */
const PACE = { chill: 0.955, standard: 1, spicy: 1.012 } as const;
const ORDINAL = ['1ST', '2ND', '3RD', '4TH', '5TH'];
const GOLD = '#ffd45e';
const CYAN = '#5ef0ff';

const clock = (t: number): string =>
  `${Math.floor(t / 60)}:${(t % 60).toFixed(2).padStart(5, '0')}`;

/** Each rival's pace: the design's order of them, at the paces the courses were
 * tuned with. */
export function rivalScales(
  spec: Pick<Racing2Spec, 'levels' | 'difficulty'>,
  level: number,
): number[] {
  const { rivals } = spec.levels[level]!;
  const order = rivals
    .map((_, i) => i)
    .sort((a, b) => rivals[b]!.topScale - rivals[a]!.topScale || a - b);
  const pace = PACE[spec.difficulty as keyof typeof PACE] ?? 1;
  return rivals.map((_, i) => RIVAL_SCALES[order.indexOf(i)]! * pace);
}

/** The numbers over a race are drawn in every so many frames. */
const HUD_EVERY = 3;

type Phase = 'title' | 'race' | 'results' | 'standings' | 'over';

export class Racing2Game implements GameInstance {
  private race: Race;
  private cup = createCup();
  private phase: Phase = 'title';
  private t = 0;
  private table: ClassifiedEntry[] = [];
  private elapsed = 0;
  /** `elapsed` when this race began: running it again goes back to it. */
  private from = 0;
  private motors = new RaceEngineAudio();
  private last = false;
  private paused = false;
  /** Frames the numbers over the race still stand for, and whether they are
   * drawn in this one. */
  private standing = 0;
  private fresh = true;

  constructor(
    private engine: EngineContext,
    private spec: Racing2Spec,
    private art: Racing2Art,
  ) {
    this.cup.raceIndex = art.startAt ?? 0;
    this.race = this.load();
    const voice = VOICES[art.ride] ?? spec.identity?.sound.engine ?? null;
    this.motors.setProfile(
      voice,
      undefined,
      art.ride === 'jetski' ? 'jetski' : 'hover',
      art.ride === 'runner'
        ? { label: '', handling: 'direct', surface: 'ground', rider: 'onFoot', propulsion: 'human' }
        : null,
    );
    this.motors.attach(engine.audio);
  }

  /** The graphics chip was taken away: the game cannot be shown any more. */
  get lost(): boolean {
    return this.race.scene.lost;
  }
  get worldCanvas(): HTMLCanvasElement {
    return this.race.scene.canvas;
  }
  private get level(): 0 | 1 | 2 {
    return Math.min(
      2,
      this.phase === 'results' || this.phase === 'standings' || this.phase === 'over'
        ? this.cup.history.length + (this.art.startAt ?? 0) - 1
        : this.cup.raceIndex,
    ) as 0 | 1 | 2;
  }

  private load(): Race {
    const { art, spec, engine } = this;
    const level = this.cup.raceIndex as 0 | 1 | 2;
    const { seed, ...sky } = art.races[RACING2_RACES[level]!];
    return new Race(
      { ...art, ...sky },
      {
        seed,
        level,
        ride: art.ride,
        place: art.place,
        autopilot: engine.attract ?? false,
        scales: rivalScales(spec, level),
        ...(art.colors ? { colors: art.colors } : {}),
        ...(art.width ? { width: art.width, height: Math.round((art.width * H) / W) } : {}),
        ...(this.race ? { after: this.race } : {}),
      },
    );
  }

  start(): void {
    const { spec, engine } = this;
    engine.cards.show([
      {
        title: spec.meta.title,
        lines: spec.story.intro,
        artRole: 'intro',
        portrait: engine.portrait,
      },
    ]);
    this.play();
  }

  /** The song of this race, or, on the last lap of the cup, the finale's. */
  private play(): void {
    const { music } = this.engine;
    const song = this.spec.levels[this.level]!.musicSong;
    if (this.last) music.playSong(this.spec.music.songs.boss ? 'boss' : song, 'boss');
    else music.playSong(song, RACING2_RACES[this.level] as RecordedTrackName);
  }

  private enter(phase: Phase): void {
    this.phase = phase;
    this.t = 0;
    if (phase !== 'race') this.motors.stop();
  }

  update(dt: number, input: InputSnapshot): void {
    const { engine, race } = this;
    const { attract } = engine;
    this.t += dt;
    if (this.phase !== 'race') {
      race.idle(dt);
      // START belongs to the host.
      const on = this.t > 0.25 && (input.A.pressed || (this.phase === 'title' && input.B.pressed));
      if (on || (attract && this.t > (this.phase === 'title' ? 1.5 : 3))) this.next();
      return;
    }
    this.elapsed += dt;
    race.update(dt, input);
    for (const cue of race.cues) {
      const [event, gain] = SOUNDS[cue];
      engine.sfx.play(event, { gain });
      if (cue === 'last' && this.level === 2) {
        this.last = true;
        this.play();
      }
    }
    if (race.race.over) return this.finish();
    if (race.race.countdown > 0) return;
    const me = race.race.racers[PLAYER_INDEX]!;
    // The engine voices know V1's hover racers: tell them how fast this is of
    // what its own ride can do.
    const k = 80 / (race.way?.top ?? 80);
    this.motors.update(
      {
        speed: me.speed * k,
        throttle: race.driving,
        boosting: me.boostT > 0 || race.bodies[PLAYER_INDEX]!.turbo > 0,
        drifting: me.drifting,
      },
      race.race.racers.map(({ s, x, speed, finished }) => ({ s, x, speed: speed * k, finished })),
      PLAYER_INDEX,
      race.length,
    );
  }

  private finish(): void {
    const { race } = this.race;
    if (!race.racers[PLAYER_INDEX]!.finished) race.dnf[PLAYER_INDEX] = true;
    this.table = classifyRace(race);
    recordRaceResult(this.cup, this.table);
    this.cup.raceIndex += this.art.startAt ?? 0;
    this.engine.sfx.play(this.table[0]!.index === PLAYER_INDEX ? 'powerup' : 'uiBack');
    this.enter('results');
  }

  private get done(): boolean {
    return this.cup.raceIndex >= 3;
  }

  /** What the A button does outside a race. */
  private next(): void {
    const { engine, spec } = this;
    if (this.phase === 'title') {
      engine.sfx.play('uiSelect');
      this.enter('race');
      return;
    }
    if (this.phase === 'results') {
      engine.sfx.play('uiSelect');
      if (this.done) return this.enter('standings');
      this.from = this.elapsed;
      this.race = this.load();
      this.enter('title');
      const level = this.cup.raceIndex;
      const finale = level === 2;
      const { name, title, titleQuote } = spec.boss;
      const named = title.toLowerCase().includes(name.toLowerCase());
      const who = named ? title : `${name}, ${title}`;
      engine.cards.show([
        {
          title: spec.levels[level]!.name,
          lines: [
            spec.story.levelIntros[level] ?? '',
            ...(finale ? [spec.story.bossIntro, titleQuote ? `${who}: "${titleQuote}"` : who] : []),
          ],
          artRole: finale ? 'boss' : 'intro',
          stage: { index: level + 1, total: 3 },
          portrait: engine.portrait,
        },
      ]);
      this.play();
      return;
    }
    if (this.phase === 'standings') {
      const won = cupStandings(this.cup)[0] === PLAYER_INDEX;
      this.enter('over');
      engine.cards.show([
        {
          title: spec.meta.title,
          lines: won ? spec.story.victory : spec.story.defeat,
          artRole: won ? 'victory' : 'defeat',
          portrait: won ? engine.portrait : engine.portraitDefeat,
        },
      ]);
    }
  }

  restart(): void {
    this.motors.stop();
    if (this.phase === 'standings' || this.phase === 'over') {
      restartCup(this.cup);
      this.elapsed = this.from = 0;
    } else if (this.phase === 'results') {
      // That race again: take back what it gave.
      for (const { index, place } of this.cup.history.pop() ?? []) {
        this.cup.points[index]! -= CUP_POINTS[place - 1] ?? 0;
        if (place === 1) this.cup.wins[index]!--;
      }
      this.cup.raceIndex--;
    }
    this.elapsed = this.from;
    this.last = false;
    this.race = this.load();
    this.enter('title');
    this.play();
  }

  setPaused(paused: boolean): void {
    this.paused = paused;
    if (paused) this.motors.stop();
  }

  render(): void {
    // Nothing else is drawn over a race that is being run, so its numbers and
    // little map may stand for a few frames: putting them on the screen anew
    // every frame cost a Pi 3 six frames a second.
    const steady = this.phase === 'race' && !this.paused && !this.engine.cards.active;
    this.fresh = !steady || --this.standing <= 0;
    if (this.fresh) {
      this.standing = steady ? HUD_EVERY : 0;
      this.engine.renderer.clearThrough();
    }
    // Flies along the course ahead until the race starts, and once it is run.
    if (this.phase === 'race') this.race.render();
    else this.race.render(this.t + (this.phase === 'title' ? 0 : 0.5));
  }

  private say(
    text: string,
    x: number,
    y: number,
    color: string,
    scale = 1,
    align: 'left' | 'right' | 'center' = 'left',
  ): void {
    const { ctx } = this.engine.renderer;
    drawText(ctx, text, x + scale, y + scale, '#120a20', { scale, align });
    drawText(ctx, text, x, y, color, { scale, align });
  }
  private prompt(what: string, y: number): void {
    if (this.t % 1 > 0.65) return;
    this.say(`PRESS ${this.engine.renderer.button('A')} ${what}`, W / 2, y, '#ffffff', 1, 'center');
  }
  private band(y: number, h: number): void {
    const { ctx } = this.engine.renderer;
    ctx.fillStyle = 'rgba(14,8,30,0.72)';
    ctx.fillRect(0, y, W, h);
    ctx.fillStyle = this.engine.renderer.theme.accent;
    ctx.fillRect(0, y, W, 2);
    ctx.fillRect(0, y + h - 2, W, 2);
  }
  /** The largest letters a line fits the screen in. */
  private fits(text: string, most: number): number {
    let scale = most;
    while (scale > 1 && this.engine.renderer.textWidth(text, scale) > W - 32) scale--;
    return scale;
  }

  private name(index: number): string {
    return index === PLAYER_INDEX
      ? 'YOU'
      : (this.spec.levels[this.level]!.rivals[index - 1]?.name ?? `R${index}`)
          .toUpperCase()
          .slice(0, 16);
  }

  renderHud(): void {
    if (!this.fresh) return;
    const { engine, spec, cup } = this;
    if (engine.cards.active) return;
    const level = spec.levels[this.level]!;
    if (this.phase === 'race') return this.race.drawHud(engine.renderer.ctx);
    if (this.phase === 'title') {
      const name = level.name.toUpperCase();
      const scale = this.fits(name, 4);
      this.band(188, 74);
      this.say(
        this.level === 2 ? 'FINAL RACE' : `RACE ${this.level + 1} OF 3`,
        W / 2,
        197,
        CYAN,
        1,
        'center',
      );
      this.say(name, W / 2, 211 + (4 - scale) * 3, '#ffffff', scale, 'center');
      this.prompt('TO RACE', 247);
      return;
    }
    const standings = this.phase === 'standings' || this.phase === 'over';
    const order = standings ? cupStandings(cup) : this.table.map((e) => e.index);
    const place = order.indexOf(PLAYER_INDEX) + 1;
    const heading = standings
      ? place === 1
        ? 'CUP CHAMPION!'
        : `${ORDINAL[place - 1]} IN THE CUP`
      : `${ORDINAL[place - 1]} PLACE`;
    this.band(48, 196);
    this.say(heading, W / 2, 60, place === 1 ? GOLD : '#ffffff', 4, 'center');
    order.forEach((index, row) => {
      const y = 106 + row * 20;
      const mine = index === PLAYER_INDEX;
      const { ctx } = engine.renderer;
      if (mine) {
        ctx.fillStyle = 'rgba(255,255,255,0.13)';
        ctx.fillRect(64, y - 5, W - 128, 18);
      }
      // A light edge: a racer's own colour can be as dark as the band.
      ctx.fillStyle = '#cfc6e8';
      ctx.fillRect(73, y - 2, 11, 11);
      ctx.fillStyle = (this.art.colors ?? COLORS)[index] ?? '#ffffff';
      ctx.fillRect(74, y - 1, 9, 9);
      const color = mine ? CYAN : '#ffffff';
      this.say(`${row + 1}`, 94, y, color);
      this.say(this.name(index), 112, y, color);
      const { time, dnf } = this.table.find((e) => e.index === index) ?? { time: null, dnf: false };
      if (!standings) {
        this.say(
          time === null ? (dnf ? 'OUT OF TIME' : '') : clock(time),
          330,
          y,
          color,
          1,
          'right',
        );
        this.say(`+${CUP_POINTS[row] ?? 0}`, 380, y, GOLD, 1, 'right');
      }
      this.say(`${cup.points[index] ?? 0} PTS`, 438, y, color, 1, 'right');
    });
    if (this.phase !== 'over')
      this.prompt(
        standings ? 'TO GO ON' : this.done ? 'FOR THE CUP RESULT' : 'FOR THE NEXT RACE',
        222,
      );
  }

  get hud(): HudState {
    const me = this.race.race.racers[PLAYER_INDEX]!;
    const running = this.phase === 'race' || this.phase === 'title';
    return {
      // V1's score: the cup counts most, then the race being run.
      score:
        (this.cup.points[PLAYER_INDEX] ?? 0) * 1000 +
        (running
          ? (RACER_COUNT - this.race.place) * 100 +
            me.lap * 40 +
            Math.floor((this.race.course.track.wrap(me.s) / this.race.length) * 10)
          : 0),
      lives: 1,
      health: Math.round(me.boost * 100),
      maxHealth: 100,
      keys: 0,
      bombs: 0,
    };
  }

  get result(): GameResult | null {
    if (this.phase !== 'over' || this.engine.cards.active) return null;
    const won = cupStandings(this.cup)[0] === PLAYER_INDEX;
    return {
      outcome: won ? 'won' : 'lost',
      score: this.hud.score,
      timeBonusSeconds: won ? Math.max(0, Math.round(900 - this.elapsed)) : 0,
    };
  }

  /** Whether every race of the cup has been run. */
  get complete(): boolean {
    return cupComplete(this.cup);
  }

  dispose(): void {
    this.motors.stop();
    this.engine.music.stopSong();
    this.race.scene.dispose();
  }
}

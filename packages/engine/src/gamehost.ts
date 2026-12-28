// GameHost: wires renderer/input/audio/sprites into an archetype instance and
// owns everything a game must never be able to break: pause, the guaranteed
// hold-START escape, the debug overlay, and the game-over → initials →
// leaderboard flow.
import {
  ESCAPE_HOLD_MS,
  FEEL,
  INTERNAL_HEIGHT,
  INTERNAL_WIDTH,
  gamePresentationFamily,
  presentationSfx,
  type ButtonLabels,
  type ControlLabel,
  isPlatformerFamily,
  isShooterFamily,
  type RuntimeGameSpec,
  type WeatherKind,
} from '@sparkade/shared';
import { AudioSys } from './audio/audio';
import { ChiptunePlayer, type RecordedTrackName } from './audio/music';
import { SfxSynth } from './audio/sfx';
import type { InputBroker } from './input';
import { GameLoop } from './loop';
import {
  HowToPlayCard,
  InitialsEntry,
  LeaderboardView,
  PauseOverlay,
  ScoreTally,
  type LeaderboardRow,
} from './overlays';
import { ParticleSystem } from './particles';
import { makeWeather, type Weather } from './weather';
import { WorldCanvas } from './world-canvas';
import { Camera, Renderer } from './renderer';
import { makeUiTheme } from './theme';
import { uiKitFor } from './ui-kit';
import { Rng } from './rng';
import { SpriteStore } from './sprites';
import { StoryCards } from './storycard';
import { Hud } from './hud';
import type { GameInstance, HeldButtons, LateArt, LikenessAssets, RacingArtBundle } from './types';

/** Lighting mood → a translucent color wash over the scene. undefined = untinted. */
const LIGHTING_TINTS: Record<string, { color: string; alpha: number } | undefined> = {
  none: undefined,
  dawn: { color: '#ff9e7a', alpha: 0.16 },
  dusk: { color: '#ff7330', alpha: 0.24 },
  night: { color: '#0c1836', alpha: 0.42 },
  gloom: { color: '#26331f', alpha: 0.32 },
};

/** Everything an archetype needs to run a game. */
export interface EngineContext {
  renderer: Renderer;
  input: InputBroker;
  audio: AudioSys;
  music: ChiptunePlayer;
  sfx: SfxSynth;
  sprites: SpriteStore;
  particles: ParticleSystem;
  rng: Rng;
  camera: Camera;
  cards: StoryCards;
  hud: Hud;
  portrait: CanvasImageSource | null;
  /** Emotionally appropriate photo-conditioned portrait for defeat cards. */
  portraitDefeat: CanvasImageSource | null;
  /** Likeness-independent generated H-scroll player vehicle. */
  hshooterPlayerCraft: CanvasImageSource | null;
  /** Image-generated H-scroll finale boss. */
  hshooterBoss: CanvasImageSource | null;
  /** Required atomic image-generated H-scroll enemy cast. */
  hshooterEnemyAtlas: CanvasImageSource | null;
  /** Likeness-independent generated vertical-shooter player vehicle. */
  shooterPlayerCraft: CanvasImageSource | null;
  shooterBoss: CanvasImageSource | null;
  shooterEnemyAtlas: CanvasImageSource | null;
  /** Complete image-generated roster, ordered player → three rungs → boss. */
  fighterAtlases: readonly CanvasImageSource[] | null;
  /** Two stacked generated Fighter arena plates: reusable ladder, then boss. */
  fighterArenaAtlas: CanvasImageSource | null;
  /** Prevents new server-treated arenas from receiving the legacy treatment twice. */
  fighterArenaPresentationBaked: boolean;
  /** Image-generated high-density platformer poses, when complete. */
  platformerPoses: Readonly<Record<string, CanvasImageSource>> | null;
  /** Run in-betweens computed on the device; may resolve after play starts. */
  platformerRunInbetweens: Promise<Readonly<Record<string, CanvasImageSource>> | null> | null;
  /** Image-generated platformer finale boss, when available. */
  platformerBoss: CanvasImageSource | null;
  /** Image-generated platformer enemies, independently available by behavior role. */
  platformerEnemies: Readonly<Record<string, CanvasImageSource>> | null;
  /** Image-generated platformer pickups and projectiles, independently available by role. */
  platformerProps: Readonly<Record<string, CanvasImageSource>> | null;
  /** Image-generated platformer stage plates, independently available by stage. */
  platformerBackdrops: Readonly<Record<string, CanvasImageSource>> | null;
  /** Image-generated H-scroll stage plates, independently available by stage. */
  hshooterBackdrops: Readonly<Record<string, CanvasImageSource>> | null;
  shooterBackdrops: Readonly<Record<string, CanvasImageSource>> | null;
  /** Image-generated Adventure entrance, ordinary, deep, and finale room surfaces. */
  adventureRoomPlates: CanvasImageSource | null;
  /** Complete image-generated Adventure player set, keyed by direction and motion. */
  adventurePlayerPoses: Readonly<Record<string, CanvasImageSource>> | null;
  /** Image-generated Adventure finale boss. */
  adventureBoss: CanvasImageSource | null;
  /** Required generated Adventure enemy cast atlas. */
  adventureEnemyAtlas: CanvasImageSource | null;
  /** Required generated Adventure gameplay-object atlas. */
  adventureObjectAtlas: CanvasImageSource | null;
  /** Complete ten-file racing art pack, when the loader activated one. */
  racingArt: RacingArtBundle | null;
  spec: RuntimeGameSpec;
  /** True when the host runs as a self-playing library demo — archetypes can
   *  read this to drive themselves (e.g. the fighter runs both sides on AI). */
  attract?: boolean;
  /** Present only for a game whose later art is still being made. */
  lateArt?: LateArt;
  shake(ms?: number, magnitude?: number): void;
  hitStop(ms?: number): void;
}

export interface ArchetypeRuntime {
  id: string;
  version: string;
  controlHelp: ControlLabel[];
  controlHelpFor?(spec: RuntimeGameSpec): ControlLabel[];
  create(engine: EngineContext, spec: RuntimeGameSpec): GameInstance;
  /** Its world is painted, not pixel art: the weather over it is painted too. */
  painted?: boolean;
  /** Its games show their world on a canvas of their own (`GameInstance.worldCanvas`). */
  ownCanvas?: boolean;
}

export interface GameHostCallbacks {
  onQuit(): void;
  onVolumesChanged(v: { musicVol: number; sfxVol: number; uiVol: number }): void;
  /** Top-10 at launch (shell fetched it). */
  initialScores: LeaderboardRow[];
  /** Persist a score; resolves to the updated top-10. */
  submitScore(initials: string, score: number): Promise<LeaderboardRow[]>;
}

type HostState = 'howto' | 'game' | 'paused' | 'tally' | 'initials' | 'board';

export class GameHost {
  private renderer: Renderer;
  private under: WorldCanvas | null;
  private audio: AudioSys;
  private music: ChiptunePlayer;
  private sfx: SfxSynth;
  private loop: GameLoop;
  private engineCtx: EngineContext;
  private instance: GameInstance;
  private pause: PauseOverlay;
  /** Read-only input context for accessible host controls, including paused menus. */
  get menuInputActive(): boolean {
    return this.state !== 'game' || this.engineCtx.cards.active;
  }

  private state: HostState = 'howto';
  private howto: HowToPlayCard;
  private tally: ScoreTally | null = null;
  private initials: InitialsEntry | null = null;
  private board: LeaderboardView | null = null;
  private scores: LeaderboardRow[];
  private startHeldMs = 0;
  private selectStartLatch = false;
  private debug = false;
  private hitStopMs = 0;
  private playT = 0;
  private disposed = false;
  private weather!: Weather;
  private weatherKind!: WeatherKind;
  private lightTint: { color: string; alpha: number } | null = null;

  constructor(
    private opts: {
      canvas: HTMLCanvasElement;
      spec: RuntimeGameSpec;
      archetype: ArchetypeRuntime;
      input: InputBroker;
      likeness: LikenessAssets | null;
      volumes: { musicVol: number; sfxVol: number; uiVol: number };
      callbacks: GameHostCallbacks;
      /** Library demo: skip the how-to card, self-play, and loop forever
       *  instead of showing the score/initials flow. */
      attract?: boolean;
      /** Library demos may reveal their music alongside a visual crossfade. */
      attractMusicFadeInMs?: number;
      /** No sound at all, and none made ready. */
      silent?: boolean;
      /** Button names shown in prompts; omitted = gamepad names (A/B/X/Y). */
      buttonLabels?: ButtonLabels;
      /** A game whose later art is still being made (see `LateArt`). */
      lateArt?: LateArt;
      /** Recorded music loops (audio file bytes) by track: `boss` replaces the
       * boss song, `level` every other song. Omitted = the spec's notes. */
      recordedMusic?: Readonly<Partial<Record<RecordedTrackName, ArrayBuffer>>>;
    },
  ) {
    this.renderer = new Renderer(opts.canvas, opts.archetype.ownCanvas);
    this.under = opts.archetype.ownCanvas ? new WorldCanvas(opts.canvas) : null;
    const family = gamePresentationFamily(opts.spec);
    this.renderer.presentationFamily = family;
    // A game with a presentation family gets its own frame, colours and
    // backdrop from its seed.
    const kit = family ? uiKitFor(opts.spec.seed) : undefined;
    this.renderer.uiKit = kit;
    this.renderer.theme = makeUiTheme(opts.spec.palette, family, kit?.scheme);
    this.renderer.buttonLabels = opts.buttonLabels ?? {};
    this.audio = new AudioSys(opts.silent);
    const fadeAttractMusic = !!opts.attract && (opts.attractMusicFadeInMs ?? 0) > 0;
    this.audio.setVolumes({
      ...opts.volumes,
      ...(fadeAttractMusic ? { musicVol: 0 } : {}),
    });
    this.music = new ChiptunePlayer(this.audio, opts.spec.music);
    this.adoptMusic(opts.recordedMusic ?? {});
    const rng = new Rng(opts.spec.seed);
    this.sfx = new SfxSynth(
      this.audio,
      { ...opts.spec.sfx, ...presentationSfx(family) },
      rng.fork(7),
    );
    this.sfx.bake();
    const sprites = new SpriteStore(
      opts.spec,
      opts.likeness
        ? {
            head12: opts.likeness.head12,
            head16: opts.likeness.head16,
            head12Side: opts.likeness.head12Side,
            head12Back: opts.likeness.head12Back,
            head16Side: opts.likeness.head16Side,
            head16Back: opts.likeness.head16Back,
          }
        : null,
    );
    this.scores = [...opts.callbacks.initialScores];

    this.engineCtx = {
      renderer: this.renderer,
      input: opts.input,
      audio: this.audio,
      music: this.music,
      sfx: this.sfx,
      sprites,
      particles: new ParticleSystem(),
      rng,
      camera: new Camera(),
      cards: new StoryCards(
        {
          intro: opts.likeness?.storyIntro,
          boss: opts.likeness?.storyBoss,
          victory: opts.likeness?.storyVictory,
          defeat: opts.likeness?.storyDefeat,
        },
        family,
        family ? () => this.sfx.play('uiSelect') : undefined,
      ),
      hud: new Hud(opts.spec.palette),
      portrait: opts.likeness?.portrait ?? null,
      portraitDefeat: opts.likeness?.portraitDefeat ?? opts.likeness?.portrait ?? null,
      hshooterPlayerCraft: opts.likeness?.hshooterPlayerCraft ?? null,
      hshooterBoss: opts.likeness?.hshooterBoss ?? null,
      hshooterEnemyAtlas: opts.likeness?.hshooterEnemyAtlas ?? null,
      shooterPlayerCraft: opts.likeness?.shooterPlayerCraft ?? null,
      shooterBoss: opts.likeness?.shooterBoss ?? null,
      shooterEnemyAtlas: opts.likeness?.shooterEnemyAtlas ?? null,
      fighterAtlases: opts.likeness?.fighterAtlases ?? null,
      fighterArenaAtlas: opts.likeness?.fighterArenaAtlas ?? null,
      fighterArenaPresentationBaked: opts.likeness?.fighterArenaPresentationBaked ?? false,
      platformerPoses: opts.likeness?.platformerPoses ?? null,
      platformerRunInbetweens: opts.likeness?.platformerRunInbetweens ?? null,
      platformerBoss: opts.likeness?.platformerBoss ?? null,
      platformerEnemies: opts.likeness?.platformerEnemies ?? null,
      platformerProps: opts.likeness?.platformerProps ?? null,
      platformerBackdrops: opts.likeness?.platformerBackdrops ?? null,
      hshooterBackdrops: opts.likeness?.hshooterBackdrops ?? null,
      shooterBackdrops: opts.likeness?.shooterBackdrops ?? null,
      adventureRoomPlates: opts.likeness?.adventureRoomPlates ?? null,
      adventurePlayerPoses: opts.likeness?.adventurePlayerPoses ?? null,
      adventureBoss: opts.likeness?.adventureBoss ?? null,
      adventureEnemyAtlas: opts.likeness?.adventureEnemyAtlas ?? null,
      adventureObjectAtlas: opts.likeness?.adventureObjectAtlas ?? null,
      racingArt: opts.likeness?.racingArt ?? null,
      spec: opts.spec,
      attract: !!opts.attract,
      ...(opts.lateArt ? { lateArt: opts.lateArt } : {}),
      shake: (ms = FEEL.screenShakeMs, magnitude = 3) => this.renderer.shake(ms, magnitude),
      hitStop: (ms = FEEL.hitStopMs) => {
        this.hitStopMs = Math.max(this.hitStopMs, ms);
      },
    };

    const controlHelp = opts.archetype.controlHelpFor?.(opts.spec) ?? opts.archetype.controlHelp;
    this.pause = new PauseOverlay({
      controlHelp,
      getVolumes: () => this.audio.getVolumes(),
      setVolumes: (v) => {
        this.audio.setVolumes(v);
        opts.callbacks.onVolumesChanged(v);
      },
      uiBlip: (k) =>
        this.sfx.play(k === 'move' ? 'uiMove' : k === 'select' ? 'uiSelect' : 'uiBack'),
    });

    this.howto = new HowToPlayCard(
      opts.spec.meta.title,
      controlHelp,
      family,
      !!family ||
        (opts.spec.archetype === 'adventure' && !!opts.spec.adventureStyle) ||
        (opts.spec.archetype === 'fighter' && !!opts.spec.fighterStyle),
    );
    this.setWeather(opts.spec.weather ?? 'none');
    this.renderer.juice = Math.max(0, Math.min(1.5, opts.spec.juice ?? 1));
    this.lightTint = LIGHTING_TINTS[opts.spec.lighting ?? 'none'] ?? null;
    this.instance = opts.archetype.create(this.engineCtx, opts.spec);
    this.loop = new GameLoop({ update: (dt) => this.update(dt), render: () => this.render() });
  }

  private setWeather(kind: WeatherKind): void {
    const { spec, archetype } = this.opts;
    this.weatherKind = kind;
    this.weather = makeWeather(
      kind,
      spec.palette,
      spec.seed,
      // platformer2's world is painted, at four canvas pixels a unit.
      archetype.painted || spec.archetype === 'platformer2' ? 'painted' : 'pixel',
    );
  }

  /** Swap prompt button names mid-game, e.g. when a web player switches input. */
  setButtonLabels(labels: ButtonLabels): void {
    this.renderer.buttonLabels = labels;
  }

  start(): void {
    this.opts.input.swallow();
    if (this.opts.attract) {
      // No how-to card in a library demo — jump straight into self-play.
      this.state = 'game';
      this.instance.start();
      if ((this.opts.attractMusicFadeInMs ?? 0) > 0) {
        this.audio.fadeMusicTo(this.opts.volumes.musicVol, this.opts.attractMusicFadeInMs!);
      }
    }
    this.loop.start();
  }

  /** Stand still, last frame and all, while something of the shell's covers the
   * game and has the buttons; then go on from there. No time passes. */
  setHeld(held: boolean): void {
    if (this.disposed) return;
    if (held) this.loop.stop();
    else this.loop.start();
    this.startHeldMs = 0;
  }

  /** What the game's own bot holds down now (see `GameInstance.pilot`);
   * undefined for a game without one. */
  pilot(): HeldButtons | null | undefined {
    return this.instance.pilot && (this.engineCtx.cards.active ? {} : this.instance.pilot());
  }

  private update(dt: number): void {
    if (this.opts.attract && this.state === 'game' && this.hitStopMs > 0) {
      // Before the bot is asked: it is asked once for each step the game takes.
      this.hitStopMs -= dt * 1000;
      return;
    }
    const input = this.opts.input.poll();
    this.audio.resume(); // autoplay fallback: resume on any tick after first gesture

    // Guaranteed shell escape: hold START ~2s anywhere in-game.
    // Pausing/advancing swallows START until release, but must not reset a
    // continuous physical hold of the cabinet's guaranteed escape button.
    if (this.opts.input.physicallyHeld('START')) this.startHeldMs += dt * 1000;
    else this.startHeldMs = 0;
    if (this.startHeldMs >= ESCAPE_HOLD_MS) {
      this.quit();
      return;
    }

    // Debug overlay toggle: SELECT+START held together.
    if (input.SELECT.held && input.START.held) {
      if (!this.selectStartLatch) {
        this.debug = !this.debug;
        this.selectStartLatch = true;
      }
    } else {
      this.selectStartLatch = false;
    }

    // FPS-based particle degradation.
    if (this.loop.fps < 42) this.engineCtx.particles.setBudgetScale(0.25);
    else if (this.loop.fps < 52) this.engineCtx.particles.setBudgetScale(0.5);
    else if (this.loop.fps > 57) this.engineCtx.particles.setBudgetScale(1);

    switch (this.state) {
      case 'howto': {
        this.howto.update(dt, input);
        if (this.howto.done) {
          this.state = 'game';
          this.opts.input.swallow();
          this.instance.start();
        }
        break;
      }
      case 'game': {
        if (this.engineCtx.cards.active) {
          if (this.opts.attract) {
            this.engineCtx.cards.skip(); // demos never sit on intro text
          } else {
            this.engineCtx.cards.update(dt, input);
            break;
          }
        }
        if (input.START.pressed) {
          this.state = 'paused';
          this.pause.reset();
          this.opts.input.swallow();
          this.instance.setPaused?.(true);
          this.sfx.play('uiSelect');
          break;
        }
        if (this.hitStopMs > 0) {
          this.hitStopMs -= dt * 1000;
          break; // freeze frames: no update, still renders
        }
        if (!this.instance.waitingForArt) this.playT += dt;
        this.instance.update(dt, input);
        this.engineCtx.particles.update(dt);
        if (this.instance.weather && this.instance.weather !== this.weatherKind)
          this.setWeather(this.instance.weather);
        this.weather.update(dt);
        const result = this.instance.result;
        if (result) {
          if (this.opts.attract) {
            this.playAgain(); // loop the demo forever; never show the score flow
            break;
          }
          this.music.stopSong();
          if (!this.instance.soundEnding?.(result.outcome)) {
            this.music.playJingle(result.outcome === 'won' ? 'victory' : 'gameover');
            this.sfx.play(result.outcome === 'won' ? 'win' : 'lose');
          }
          this.tally = new ScoreTally(
            result.score,
            result.timeBonusSeconds,
            this.opts.spec.scoring.timeBonusPerSecond,
            result.outcome === 'won',
            this.playT,
          );
          this.state = 'tally';
          this.opts.input.swallow();
        }
        break;
      }
      case 'paused': {
        const action = this.pause.update(input);
        if (action === 'resume') {
          this.state = 'game';
          this.opts.input.swallow();
          this.instance.setPaused?.(false);
        } else if (action === 'restart') {
          this.instance.restart();
          this.instance.setPaused?.(false);
          this.state = 'game';
          this.opts.input.swallow();
        } else if (action === 'quit') {
          this.quit();
        }
        break;
      }
      case 'tally': {
        this.tally!.update(dt, input);
        if (this.tally!.done) {
          const total = this.tally!.total;
          const qualifies =
            total > 0 && (this.scores.length < 10 || total > (this.scores[9]?.score ?? 0));
          if (qualifies) {
            this.initials = new InitialsEntry((k) =>
              this.sfx.play(k === 'move' ? 'uiMove' : k === 'select' ? 'uiSelect' : 'uiBack'),
            );
            this.state = 'initials';
          } else {
            this.openBoard(-1);
          }
          this.opts.input.swallow();
        }
        break;
      }
      case 'initials': {
        this.initials!.update(dt, input);
        if (this.initials!.done) {
          const initials = this.initials!.initials;
          const total = this.tally!.total;
          this.state = 'board'; // optimistic; board content updates when submit resolves
          this.openBoard(this.predictRank(total));
          void this.opts.callbacks.submitScore(initials, total).then((rows) => {
            if (this.disposed) return;
            this.scores = rows;
            const idx = rows.findIndex((r) => r.initials === initials && r.score === total);
            this.openBoard(idx);
          });
          this.opts.input.swallow();
        }
        break;
      }
      case 'board': {
        this.board!.update(input);
        if (this.board!.action === 'again') {
          this.playAgain();
        } else if (this.board!.action === 'exit') {
          this.quit();
        }
        break;
      }
    }
  }

  private predictRank(total: number): number {
    let rank = this.scores.findIndex((r) => total > r.score);
    if (rank === -1) rank = this.scores.length;
    return rank < 10 ? rank : -1;
  }

  private openBoard(highlight: number): void {
    this.board = new LeaderboardView([...this.scores], highlight, (k) =>
      this.sfx.play(k === 'move' ? 'uiMove' : k === 'select' ? 'uiSelect' : 'uiBack'),
    );
    this.state = 'board';
  }

  /**
   * Put art that arrived after the game started into the engine context: the
   * platformer's backgrounds, enemies, props and boss, the story pictures and
   * the portraits. Only what `likeness` holds replaces what is there, so a
   * piece that is still missing keeps its stand-in. The running game sees
   * the new art when it next re-reads the context (a level start).
   */
  adoptArt(likeness: LikenessAssets | null): void {
    if (!likeness) return;
    const ctx = this.engineCtx;
    ctx.cards.setArt({
      intro: likeness.storyIntro,
      boss: likeness.storyBoss,
      victory: likeness.storyVictory,
      defeat: likeness.storyDefeat,
    });
    if (likeness.portrait) ctx.portrait = likeness.portrait;
    if (likeness.portraitDefeat ?? likeness.portrait)
      ctx.portraitDefeat = likeness.portraitDefeat ?? likeness.portrait ?? null;
    if (likeness.platformerBoss) ctx.platformerBoss = likeness.platformerBoss;
    if (likeness.platformerEnemies)
      ctx.platformerEnemies = { ...ctx.platformerEnemies, ...likeness.platformerEnemies };
    if (likeness.platformerProps)
      ctx.platformerProps = { ...ctx.platformerProps, ...likeness.platformerProps };
    if (likeness.platformerBackdrops)
      ctx.platformerBackdrops = { ...ctx.platformerBackdrops, ...likeness.platformerBackdrops };
  }

  /** Take recorded music (audio file bytes) in place of the notes it stands for,
   * at the start or, for a game still being made, when it is recorded. */
  adoptMusic(tracks: Readonly<Partial<Record<RecordedTrackName, ArrayBuffer>>>): void {
    for (const [track, bytes] of Object.entries(tracks)) {
      if (!bytes || this.opts.silent) continue;
      // decodeAudioData detaches its input; the caller keeps its own copy.
      void this.audio
        .context()
        .decodeAudioData(bytes.slice(0))
        .then((buffer) => {
          if (!this.disposed) this.music.setRecordedTrack(track as RecordedTrackName, buffer);
        })
        .catch(() => {
          /* an undecodable track leaves that song playing from its notes */
        });
    }
  }

  private playAgain(): void {
    this.instance.dispose();
    this.engineCtx.particles.clear();
    this.engineCtx.cards.show([]);
    this.music.stopSong();
    this.instance = this.opts.archetype.create(this.engineCtx, this.opts.spec);
    this.tally = null;
    this.initials = null;
    this.board = null;
    this.playT = 0;
    this.state = 'game';
    this.opts.input.swallow();
    this.instance.start();
  }

  private render(): void {
    const r = this.renderer;
    this.under?.show(this.instance.worldCanvas ?? null);
    switch (this.state) {
      case 'howto':
        this.howto.render(r);
        break;
      case 'game':
      case 'paused':
        // Render the world directly through its integer camera transform. This
        // preserves native detail in higher-density sprite sources while the
        // HUD and overlays below remain fixed at 512x300.
        r.beginWorld(this.instance.worldZoom);
        this.instance.render();
        // Lighting wash tints the scene for mood; drawn under weather + HUD so
        // particles and chrome stay crisp and legible.
        if (this.lightTint) {
          r.ctx.save();
          r.ctx.globalAlpha = this.lightTint.alpha;
          r.ctx.fillStyle = this.lightTint.color;
          r.ctx.fillRect(0, 0, INTERNAL_WIDTH, INTERNAL_HEIGHT);
          r.ctx.restore();
        }
        // Ambient weather sits over the scene but under gameplay particles (so
        // hit sparks stay crisp) and the HUD/story cards (always legible).
        this.weather.draw(
          r.ctx,
          this.engineCtx.camera.x,
          this.engineCtx.camera.y,
          this.instance.worldZoom?.scale ?? 1,
        );
        this.engineCtx.particles.render(r, this.engineCtx.camera.x, this.engineCtx.camera.y);
        r.endWorld();
        // Games with their own overlay pass draw it here, after world
        // effects; everyone else keeps the generic hearts/lives HUD.
        if (this.instance.renderHud) {
          this.instance.renderHud();
        } else {
          this.engineCtx.hud.render(r, this.instance.hud, {
            elapsedSeconds: this.playT,
            showKeys: this.opts.spec.archetype === 'adventure',
            showBombs:
              isShooterFamily(this.opts.spec.archetype) || this.opts.spec.archetype === 'hshooter',
            showCollectibles: isPlatformerFamily(this.opts.spec.archetype),
            showAbilities: isPlatformerFamily(this.opts.spec.archetype),
            healthIcon: isPlatformerFamily(this.opts.spec.archetype)
              ? this.engineCtx.platformerProps?.health
              : null,
            collectibleIcon: isPlatformerFamily(this.opts.spec.archetype)
              ? this.engineCtx.platformerProps?.collectible
              : null,
            abilityIcons: isPlatformerFamily(this.opts.spec.archetype)
              ? {
                  doubleJump:
                    this.engineCtx.platformerProps?.powerupDoubleJump ??
                    this.engineCtx.platformerProps?.powerup,
                  projectile:
                    this.engineCtx.platformerProps?.powerupProjectile ??
                    this.engineCtx.platformerProps?.powerup,
                  shield:
                    this.engineCtx.platformerProps?.powerupShield ??
                    this.engineCtx.platformerProps?.powerup,
                }
              : undefined,
          });
        }
        if (this.engineCtx.cards.active) this.engineCtx.cards.render(r);
        if (this.state === 'paused') this.pause.render(r);
        break;
      case 'tally':
        this.tally!.render(r);
        break;
      case 'initials':
        this.initials!.render(r, this.tally!.total);
        break;
      case 'board':
        this.board!.render(r);
        break;
    }

    // Hold-START escape progress.
    if (this.startHeldMs > 600) {
      const t = Math.min(1, this.startHeldMs / ESCAPE_HOLD_MS);
      r.rect(INTERNAL_WIDTH / 2 - 60, INTERNAL_HEIGHT - 22, 120, 12, '#10122b');
      r.rect(INTERNAL_WIDTH / 2 - 58, INTERNAL_HEIGHT - 20, Math.round(116 * t), 8, '#ffa300');
      r.text('HOLD TO EXIT', INTERNAL_WIDTH / 2, INTERNAL_HEIGHT - 36, '#f4f4f4', {
        align: 'center',
      });
    }

    if (this.debug) {
      r.rect(2, INTERNAL_HEIGHT - 14, 190, 12, 'rgba(0,0,0,0.7)');
      r.text(
        `FPS ${this.loop.fps.toFixed(0)} PART ${this.engineCtx.particles.alive} VOX ${this.audio.voicesInUse()}`,
        4,
        INTERNAL_HEIGHT - 12,
        '#a7f070',
      );
    }

    r.present();
  }

  private quit(): void {
    const cb = this.opts.callbacks.onQuit;
    this.dispose();
    cb();
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.loop.stop();
    this.instance.dispose();
    this.under?.show(null);
    this.music.dispose();
    this.audio.dispose();
  }
}

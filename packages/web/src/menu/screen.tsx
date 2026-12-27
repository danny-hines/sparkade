// The menu: a machine that turns ideas into games, and under it the games it
// made. It is one screen for three names of the shell's (app.tsx): `attract`
// while nobody is there, `home`, and `wizard` while a game is being made.
// They look the same on purpose: whatever button wakes the cabinet does what
// it says on the screen.
import { useEffect, useRef, useState } from 'preact/hooks';
import type { ComponentChildren } from 'preact';
import type { ArchetypeId, GameListItem, KioskDisplayCopy, LogicalButton } from '@sparkade/shared';
import { api, type SettingsPayload } from '../api';
import type { Screen } from '../app';
import { buildCreationPrompt } from '../creation-brief';
import { KioskTitle } from '../kiosk-title';
import { roomKind, type RoomKind } from '../loading-room/feed';
import { prepareWaitingRoom } from '../loading-room/prepare';
import { loadSelfPlay, type SelfPlayGame } from '../self-play';
import { HighScoresModal } from '../screens/high-scores';
import { isStandalonePortal } from '../portal-runtime';
import { shellInput } from '../shell-input';
import { pickSurpriseArchetype } from '../surprise';
import { normalizeTranscribedHeroName } from '../transcription';
import { loadMenuArt, roomStill } from './art';
import { Ears } from './ears';
import { Eye } from './eye';
import { DeleteModal, GamePanel, actionsFor, type ActionKey } from './game-actions';
import { Library, SETTINGS_FILTER, inFilter, FILTERS } from './library';
import { Making, TIMES, newDraft, type Draft, type Made } from './making';
import { Key, MakingWords, Prompt } from './making-words';
import { forgetPlayer, placeFor, remembered, type Place } from './place';
import { REEL, Reel, playable } from './reel';
import { ReelStage, reelGame } from './reel-stage';
import { HEIGHT, SCREEN, Scene, WIDTH } from './scene';
import { Shows, showWords } from './shows';
import { GAME_KINDS, gameKind, kindOf } from './types';
import './menu.css';

export interface MenuScreenProps {
  go: (screen: Screen) => void;
  screen: 'attract' | 'home' | 'wizard';
  /** The game the visit is about. */
  gameId?: string;
  displayCopy: KioskDisplayCopy;
  settings: SettingsPayload | null;
}

const seconds = () => performance.now() / 1000;
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
/** How long the machine works on for the first sign of a waiting room. */
const ROOM_WAIT_MS = 1200;
/** How long the machine takes to come into view (menu.css). */
const RISE = 0.4;

async function roomOfJob({ jobId }: Made): Promise<RoomKind | null> {
  const until = Date.now() + ROOM_WAIT_MS;
  for (;;) {
    const { events } = await api.getGenerationFeed(jobId);
    const kind = roomKind(events);
    if (kind || Date.now() >= until) return kind;
    await wait(150);
  }
}

/** The dive: the machine's screen grows until the room on it is all there is. */
function dive(progress: number): string {
  if (progress <= 0) return '';
  const eased = progress * progress * (3 - 2 * progress);
  const width = SCREEN.w * Math.exp(Math.log(WIDTH / SCREEN.w) * eased);
  const scale = width / SCREEN.w;
  const gone = (width - SCREEN.w) / (WIDTH - SCREEN.w);
  const y = SCREEN.y - 4;
  return `translate(${SCREEN.x * (1 - gone) - SCREEN.x * scale}px, ${
    y * (1 - gone) - y * scale
  }px) scale(${scale})`;
}

export function MenuScreen(props: MenuScreenProps): ComponentChildren {
  const { go, screen, gameId, displayCopy, settings } = props;
  const [games, setGames] = useState<GameListItem[]>(remembered.games);
  const [place, setPlace] = useState<Place>(() =>
    screen === 'home' ? placeFor(gameId) : { ...remembered.place, zone: 'make' },
  );
  const [cabinet, setCabinet] = useState(true);
  const wifi = cabinet || isStandalonePortal();
  const [online, setOnline] = useState(navigator.onLine);
  const [estimate, setEstimate] = useState<{ label: string; busy: boolean } | null>(null);
  const [over, setOver] = useState<'panel' | 'scores' | 'delete' | null>(null);
  const [publishing, setPublishing] = useState<ReadonlySet<string>>(new Set());
  const [notPublished, setNotPublished] = useState<ReadonlySet<string>>(new Set());
  const [showing, setShowing] = useState<string | null>(null);
  const [, redraw] = useState(0);

  const machine = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const roomCanvas = useRef<HTMLCanvasElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const making = useRef<Making | null>(null);
  const leftAt = useRef(-99);
  const stage = useRef<HTMLDivElement>(null);
  const reel = useRef<Reel<SelfPlayGame> | null>(null);
  /** The cabinet's microphone and camera, and the show, for as long as this is on. */
  const devices = useRef<{ ears: Ears; eye: Eye; shows: Shows } | null>(null);
  const microphone = useRef<string>();
  const camera = useRef<string>();
  microphone.current = settings?.devices.micId;
  camera.current = settings?.devices.cameraId;
  devices.current ??= {
    ears: new Ears(() => microphone.current),
    eye: new Eye(
      () => camera.current,
      () => video.current,
    ),
    shows: new Shows(() => setShowing(devices.current!.shows.current?.id ?? null)),
  };
  const { ears, eye, shows } = devices.current;

  const row = inFilter(games, place.filter);
  const lastIndex = useRef(0);
  const found = row.findIndex((game) => game.id === place.gameId);
  // A deleted game's neighbour takes its place.
  const index = found >= 0 ? found : Math.max(0, Math.min(lastIndex.current, row.length - 1));
  lastIndex.current = index;
  const game = row[index] ?? null;
  const open = place.zone !== 'make';
  const actions = actionsFor(game, !!game && publishing.has(game.id));

  const latest = useRef({ screen, place, row, index, game, online, wifi, go, actions });
  latest.current = { screen, place, row, index, game, online, wifi, go, actions };

  // ---- making a game

  const drawRoom = async (kind: RoomKind) => {
    const still = await roomStill(kind);
    roomCanvas.current?.getContext('2d')?.drawImage(still, 0, 0, WIDTH, HEIGHT);
  };

  const make = (draft?: Draft, at: 'listen' | 'photo' | 'ready' = 'listen') => {
    making.current?.dispose();
    const after = latest.current.place.zone === 'make' ? 0 : RISE;
    setOver(null);
    setPlace((now) => ({ ...now, zone: 'make' }));
    if (latest.current.screen !== 'wizard') go({ name: 'wizard' });
    making.current = new Making(
      {
        now: seconds,
        ears: {
          open: () => ears.open(),
          close: () => ears.close(),
          drop: () => ears.drop(),
        },
        eye,
        transcribe: async (sound, field) => {
          const heard = await api.transcribe(sound);
          return field === 'name' ? normalizeTranscribedHeroName(heard) : heard;
        },
        create: (made, type) =>
          api.createGame({
            promptText: buildCreationPrompt({
              heroName: made.heroName,
              archetypeLabel: kindOf(type).label,
              details: made.idea,
            }),
            sourceKind: 'voice',
            requestedArchetype: type,
            ...(made.heroName ? { heroName: made.heroName } : {}),
            ...(made.idea ? { details: made.idea } : {}),
            ...(made.photo ? { photo: made.photo.blob } : {}),
            idempotencyKey: made.key,
          }),
        roomOf: async (made) => {
          const kind = await roomOfJob(made);
          if (kind) await drawRoom(kind);
          return kind;
        },
        prepare: (type: ArchetypeId) => {
          const { room } = kindOf(type);
          if (!room) return;
          prepareWaitingRoom(room);
          roomStill(room).catch(() => {});
        },
        surprise: () => pickSurpriseArchetype(),
        online: () => latest.current.online,
        sound: (kind) => shellInput.blip(kind),
        changed: () => {
          shellInput.pokeActivity();
          redraw((count) => count + 1);
        },
        leave: () => {
          making.current = null;
          remembered.draft = null;
          leftAt.current = seconds();
          shows.restart(seconds() + RISE);
          go({ name: 'home' });
        },
        openWifi: () => {
          if (latest.current.wifi)
            go({ name: 'settings', tab: 'wifi', returnTo: { name: 'wizard' } });
        },
        arrive: (made, room) => {
          making.current = null;
          remembered.draft = null;
          go({ name: 'generation', ...made, arrival: room ?? 'list' });
        },
      },
      draft,
      { at, after },
    );
    redraw((count) => count + 1);
  };

  const makeOneLike = async (one: GameListItem | null) => {
    const type = (one ? gameKind(one) : GAME_KINDS[latest.current.place.filter - 1])?.id ?? null;
    let idea = one?.idea ?? '';
    if (one && idea.endsWith('…'))
      idea = await api
        .getGame(one.id)
        .then(({ meta }) => meta?.creationBrief?.details?.trim() || idea)
        .catch(() => idea);
    make(newDraft({ idea, type }), idea ? 'photo' : 'listen');
  };

  // ---- the attract mode

  reel.current ??= new Reel<SelfPlayGame>({
    now: seconds,
    idle: () => (Date.now() - shellInput.lastInputAt) / 1000,
    games: () => playable(remembered.games),
    show: (one) => shows.put(one),
    shown: (t, working) => shows.since(t, working),
    load: (one) => loadSelfPlay(one.id, { music: false }),
    build: (loaded) => reelGame(stage.current!, loaded),
    changed: () => {
      // It is on: nobody is at the menu, whatever the last one left it as.
      if (reel.current?.covers && latest.current.screen === 'home') go({ name: 'attract' });
      redraw((count) => count + 1);
    },
  });
  /** The opening is on, and nothing is under way on it. */
  const openingRef = useRef(false);
  openingRef.current = !open && !over && !making.current && screen !== 'wizard';

  // ---- the shell's names for this screen

  const shown = useRef<string | null>(null);
  useEffect(() => {
    const before = shown.current;
    shown.current = screen;
    if (screen === 'attract') {
      making.current?.dispose();
      making.current = null;
      forgetPlayer();
      lastIndex.current = 0;
      setOver(null);
      setPlace(remembered.place);
      if (before && !reel.current?.game) shows.restart(seconds() + RISE);
    } else if (screen === 'wizard' && !making.current) {
      // Back from the settings, or from the controls.
      const { draft } = remembered;
      if (draft) make(draft, 'ready');
      else make();
    }
  }, [screen]);
  useEffect(() => {
    if (screen === 'home' && gameId && shown.current) setPlace(placeFor(gameId));
  }, [gameId]);
  useEffect(() => {
    if (screen !== 'attract') remembered.place = { ...place, gameId: game?.id ?? place.gameId };
  }, [screen, place, game?.id]);

  useEffect(
    () => () => {
      // Something was begun, and this is not its end.
      if (making.current) remembered.draft = making.current.state.draft;
      making.current?.dispose();
      making.current = null;
      reel.current?.stop();
      reel.current = null;
      shows.dispose();
      devices.current = null;
    },
    [],
  );

  // ---- what there is

  const load = useRef(() => {});
  load.current = () => {
    // The list is large, and a game is being played.
    if (reel.current?.covers) return;
    void api.listGames().then(
      (list) => {
        remembered.games = list;
        setGames(list);
        const status = new Map(list.map((one) => [one.id, one.publication?.status]));
        setPublishing((now) => {
          const next = new Set([...now].filter((id) => status.get(id) === 'publishing'));
          return next.size === now.size ? now : next;
        });
        setNotPublished((now) => {
          const next = new Set([...now].filter((id) => status.get(id) !== 'published'));
          return next.size === now.size ? now : next;
        });
      },
      () => {},
    );
  };
  useEffect(() => {
    load.current();
    // The list is large: the show can wait for a new game, the library less.
    const timer = setInterval(() => load.current(), open ? 4_000 : 30_000);
    return () => clearInterval(timer);
  }, [open]);
  useEffect(() => shows.setGames(games), [games]);

  useEffect(() => {
    void api
      .systemInfo()
      .then((info) => setCabinet(info.isPi))
      .catch(() => {});
    const update = () => setOnline(navigator.onLine);
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => {
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
    };
  }, []);

  const state = making.current?.state ?? null;
  const priced = state?.step === 'ready' ? (state.draft.type ?? 'any') : null;
  const withPhoto = !!state?.draft.photo;
  useEffect(() => {
    if (!priced) return;
    let live = true;
    void api
      .estimate({ photo: withPhoto, ...(priced === 'any' ? {} : { archetype: priced }) })
      .then((found) => live && setEstimate(found))
      .catch(() => live && setEstimate(null));
    return () => {
      live = false;
    };
  }, [priced, withPhoto]);

  // ---- the picture

  const drawing = useRef(true);
  drawing.current = !open;
  useEffect(() => {
    let frame = 0;
    let scene: Scene | null = null;
    let gone = false;
    let hiddenAt = 0;
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const tick = () => {
      frame = requestAnimationFrame(tick);
      const t = seconds();
      const now = making.current;
      now?.tick();
      const { current: turn } = reel;
      if (turn && !calm) {
        if (openingRef.current) turn.tick(t, !!scene && !hiddenAt && shows.over(t));
        else turn.stop();
      }
      // Its game has the whole screen, or is about to.
      if (turn?.step === 'play' || turn?.step === 'out') return;
      // Out of sight, once it has moved away.
      if (drawing.current) hiddenAt = 0;
      else if (!hiddenAt) hiddenAt = t;
      if (!scene || (hiddenAt && t - hiddenAt > RISE)) return;
      if (!now && !hiddenAt && !turn?.game) shows.tick(t);
      const { current } = making;
      scene.draw(t, {
        making: current?.state ?? null,
        show: shows.current,
        showAt: shows.startedAt,
        leftAt: leftAt.current,
        level: ears.level(),
        calm,
      });
      const step = current?.state.step;
      if (machine.current)
        machine.current.style.transform =
          step === 'dive'
            ? dive(Math.min(1, (t - current!.state.at) / TIMES.dive))
            : turn?.step === 'dive'
              ? dive(Math.min(1, (t - turn.at) / REEL.dive))
              : '';
    };
    void loadMenuArt().then(
      (art) => {
        if (gone || !canvas.current) return;
        scene = new Scene(canvas.current, art);
        shows.restart(seconds());
      },
      (cause: unknown) => console.warn('[menu] the machine could not be drawn', cause),
    );
    frame = requestAnimationFrame(tick);
    return () => {
      gone = true;
      cancelAnimationFrame(frame);
    };
  }, []);

  // ---- buttons

  const act = (key: ActionKey) => {
    const one = latest.current.game;
    if (!one) return;
    switch (key) {
      case 'play':
        shellInput.blip('select');
        return go({ name: 'play', id: one.id });
      case 'scores':
        shellInput.blip('select');
        return setOver('scores');
      case 'delete':
        shellInput.blip('select');
        return setOver('delete');
      case 'progress':
        shellInput.blip('select');
        return void api
          .getGame(one.id)
          .then(({ job, publicGame }) => {
            if (job) go({ name: 'generation', jobId: job.id, gameId: one.id, publicGame });
          })
          .catch(() => shellInput.blip('error'));
      case 'retry':
        shellInput.blip('select');
        return void api
          .retryGame(one.id)
          .then(({ jobId, publicGame }) =>
            go({ name: 'generation', jobId, gameId: one.id, publicGame }),
          )
          .catch(() => shellInput.blip('error'));
      case 'share':
        if (one.publication?.status !== 'published') return;
        shellInput.blip('select');
        return go({ name: 'share', id: one.id, title: one.title, link: one.publication.link });
      case 'publish': {
        shellInput.blip('select');
        const without = (now: ReadonlySet<string>) =>
          new Set([...now].filter((id) => id !== one.id));
        setPublishing((now) => new Set(now).add(one.id));
        setNotPublished(without);
        return void api.publishGame(one.id).then(
          ({ publication }) => {
            setGames((now) => now.map((g) => (g.id === one.id ? { ...g, publication } : g)));
            if (publication.status !== 'publishing') setPublishing(without);
          },
          () => {
            setPublishing(without);
            setNotPublished((now) => new Set(now).add(one.id));
            shellInput.blip('error');
          },
        );
      }
      default:
    }
  };

  const toGame = (at: number) => {
    const one = latest.current.row[at];
    if (one) setPlace((now) => ({ ...now, zone: 'row', gameId: one.id }));
  };
  const toFilter = (filter: number, zone: Place['zone'] = 'filters') => {
    // The settings are not a kind of game: the row stays as it is.
    lastIndex.current = 0;
    setPlace((now) => ({
      zone,
      filter,
      gameId: filter === SETTINGS_FILTER || now.filter === SETTINGS_FILTER ? now.gameId : null,
    }));
  };
  const toMachine = () => {
    shows.restart(seconds() + RISE);
    setPlace((now) => ({ ...now, zone: 'make' }));
  };

  const press = (button: LogicalButton) => {
    const now = latest.current;
    const { place: at, row: list } = now;
    if (now.screen === 'attract') go({ name: 'home' });
    if (making.current) {
      // A on the stick, with the words typed: leaving the field takes them.
      if (making.current.state.typing && (button === 'A' || button === 'START'))
        return (document.activeElement as HTMLElement | null)?.blur();
      return making.current.press(button);
    }
    if (button === 'START') {
      shellInput.blip('select');
      return make();
    }
    if (button === 'SELECT') {
      shellInput.blip('select');
      return go({ name: 'settings' });
    }
    if (at.zone === 'make') {
      if (button === 'A') {
        shellInput.blip('select');
        make();
      } else if (button === 'DOWN') {
        shellInput.blip('move');
        setPlace((was) => ({ ...was, zone: 'row' }));
      }
      return;
    }
    if (at.zone === 'row') {
      const step = { LEFT: -1, RIGHT: 1, L: -5, R: 5 }[button as 'LEFT' | 'RIGHT' | 'L' | 'R'];
      if (step) {
        const next = Math.max(0, Math.min(list.length - 1, now.index + step));
        if (next === now.index || !list.length) return;
        shellInput.blip('move');
        toGame(next);
      } else if (button === 'UP') {
        shellInput.blip('move');
        toMachine();
      } else if (button === 'DOWN') {
        shellInput.blip('move');
        setPlace((was) => ({ ...was, zone: 'filters' }));
      } else if (button === 'A') {
        const first = now.actions[0]?.key;
        if (first && first !== 'delete') act(first);
        else if (now.game) {
          shellInput.blip('select');
          setOver('panel');
        }
      } else if (button === 'X' && now.game) {
        shellInput.blip('select');
        setOver('panel');
      } else if (button === 'Y') {
        shellInput.blip('select');
        void makeOneLike(now.game);
      } else if (button === 'B') {
        shellInput.blip('back');
        if (at.filter) toFilter(0, 'row');
        else toMachine();
      }
      return;
    }
    if (button === 'LEFT' || button === 'RIGHT') {
      const count = FILTERS.length;
      shellInput.blip('move');
      toFilter((at.filter + (button === 'LEFT' ? count - 1 : 1)) % count);
    } else if (button === 'A' && at.filter === SETTINGS_FILTER) {
      shellInput.blip('select');
      go({ name: 'settings' });
    } else if (button === 'A' || button === 'UP' || button === 'B') {
      shellInput.blip(button === 'B' ? 'back' : 'move');
      if (at.filter === SETTINGS_FILTER) toFilter(0, 'row');
      else setPlace((was) => ({ ...was, zone: 'row' }));
    }
  };
  const pressRef = useRef(press);
  pressRef.current = press;
  useEffect(() => shellInput.pushHandler((button) => pressRef.current(button)), []);

  /** A finger on something is the button it stands for. */
  const tap = (button: LogicalButton) => () => {
    shellInput.pokeActivity();
    shellInput.audio.resume();
    press(button);
  };

  const shownGame = games.find((one) => one.id === showing);
  const { covers: covered, step: reelStep, game: reelOf } = reel.current;
  const { title, tagline } = displayCopy;
  return (
    <div
      class={`screen menu ${open ? 'library' : 'machine'} ${
        state ? `making at-${state.step}` : covered ? 'making at-dive' : ''
      }`}
      onPointerDown={() => shellInput.pokeActivity()}
      onInput={() => shellInput.pokeActivity()}
    >
      <div class="menu-machine" ref={machine} aria-hidden={open}>
        <div class="menu-behind" />
        <div class="menu-hole">
          <canvas ref={roomCanvas} class="menu-room" width={WIDTH} height={HEIGHT} />
          <video ref={video} class="menu-eye" muted playsInline />
        </div>
        {state ? (
          <MakingWords
            state={state}
            hasCamera={eye.exists}
            online={online}
            keyboard={!cabinet}
            wifi={wifi}
            estimate={estimate}
            onTyping={() => making.current?.hush()}
            onTyped={(words) => making.current?.typed(words)}
            onNotTyped={() => making.current?.listenAgain()}
            onRow={(at) => making.current?.point(at, true)}
          />
        ) : (
          <div class="menu-words opening">
            <h1>WHAT SHOULD WE MAKE?</h1>
            <div class="menu-plate" style={{ height: 190 }}>
              <p class="menu-unseen">{shownGame ? showWords(shownGame) : ''}</p>
            </div>
            <Prompt>TO MAKE YOURS</Prompt>
            <p class="menu-tagline" data-long={tagline.length > 50}>
              {tagline}
            </p>
            {online ? null : <p class="menu-offline">NO INTERNET</p>}
          </div>
        )}
        <canvas ref={canvas} class="menu-scene" width={WIDTH} height={HEIGHT} />
        <button
          type="button"
          tabIndex={-1}
          class="menu-big-button"
          aria-label={state ? 'A' : 'Make a game'}
          onClick={tap('A')}
        />
      </div>
      <div class="menu-title" data-long={title.length > 24}>
        <KioskTitle title={title} />
      </div>
      {state || covered || !games.length ? null : (
        <button
          type="button"
          tabIndex={-1}
          class="menu-down"
          aria-hidden={open}
          onClick={tap('DOWN')}
        >
          ▼{' '}
          {games.length === 1
            ? "PLAY THE ONE WE'VE MADE"
            : `PLAY ONE OF THE ${games.length} WE'VE MADE`}
        </button>
      )}
      {state || covered ? null : (
        <button
          type="button"
          tabIndex={-1}
          class="menu-settings"
          aria-hidden={open}
          onClick={tap('SELECT')}
        >
          <Key k="SELECT">SETTINGS</Key>
        </button>
      )}
      <Library
        games={row}
        total={games.length}
        index={index}
        filter={place.filter}
        zone={place.zone}
        covered={over !== null}
        onTile={(at) => {
          shellInput.audio.resume();
          if (open && at === index) return press('A');
          shellInput.blip('move');
          toGame(at);
        }}
        onFilter={(filter) => {
          shellInput.blip('move');
          toFilter(filter, filter === SETTINGS_FILTER ? 'filters' : 'row');
          if (filter === SETTINGS_FILTER) go({ name: 'settings' });
        }}
        onMake={tap('START')}
      />

      <ReelStage
        stage={stage}
        step={reelStep}
        title={reelOf?.title ?? ''}
        onInput={() => {
          shellInput.pokeActivity();
          reel.current?.stop();
        }}
      />

      {over && game ? (
        <GamePanel
          key={game.id}
          game={game}
          actions={actions}
          publishFailed={game.publication?.status === 'failed' || notPublished.has(game.id)}
          onAction={act}
          onClose={() => setOver(null)}
        />
      ) : null}
      {over === 'scores' && game ? (
        <HighScoresModal
          key={game.id}
          gameId={game.id}
          title={game.title}
          onClose={() => setOver('panel')}
        />
      ) : null}
      {over === 'delete' && game && !game.golden ? (
        <DeleteModal
          title={game.title}
          published={game.publication?.status === 'published'}
          onCancel={() => setOver('panel')}
          onConfirmed={() =>
            void api.deleteGame(game.id).then(
              () => {
                shellInput.blip('success');
                setOver(null);
                setGames((now) => now.filter((one) => one.id !== game.id));
                load.current();
              },
              () => {
                shellInput.blip('error');
                setOver('panel');
              },
            )
          }
        />
      ) : null}
    </div>
  );
}

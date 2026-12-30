// Dev-only waiting rooms (http://localhost:5173/?dev=loading-room&game=<id>):
// plays the room while a finished V2 game's own build events arrive again at
// their real pace, then goes into that game. A platformer2 game has the
// workshop, a shooter2 or hshooter2 game the hangar, a fighter2 game the gym, a
// racing2 game the test track, an adventure2 game the test dungeon. No generation,
// no paid calls.
// `&speed=4` runs the build faster, `&from=60` starts that many seconds in,
// `&mute=1` is silent, `&go=1` starts without waiting for a key or click.
// DEV-gated in app.tsx (stripped from production).
import { useEffect, useRef, useState } from 'preact/hooks';
import type { ComponentChildren } from 'preact';
import {
  GameHost,
  InputBroker,
  type ArchetypeRuntime,
  type LikenessAssets,
} from '@sparkade/engine';
import {
  GENERATED_GAME_ASSET_FILES,
  RACING2_ART_ROLE,
  type Adventure2Spec,
  type GenerationFeedEvent,
  type Racing2ArtManifest,
  type Racing2Plan,
  type RacingSpec,
  type RuntimeGameSpec,
} from '@sparkade/shared';
import { api, type AssetFileName } from '../api';
import type { RoomKind } from '../loading-room/feed';
import { importRoom } from '../loading-room/prepare';
import { createFeedReplay } from '../loading-room/replay';
import type { RoomFeed } from '../loading-room/stage';
import { loadPlayableGame, type PlayableGame } from '../playable-game';

const ROOMS: Partial<Record<string, RoomKind>> = {
  platformer2: 'workshop',
  shooter2: 'hangar',
  hshooter2: 'side-hangar',
  fighter2: 'gym',
  racing2: 'test-track',
  adventure2: 'test-dungeon',
};
const KEYS: Record<RoomKind, string> = {
  workshop:
    'Arrows move · X or Z jumps · hold A to run · down drops through a shelf · Enter pauses',
  hangar: 'Arrows fly · hold S to fire · tap left or right twice to roll · X launches',
  'side-hangar': 'Arrows fly · hold S to fire · X launches',
  gym: 'Arrows walk, jump, crouch · S high punch · Z low punch · A high kick · X low kick · Q or W block · right through the gate',
  'test-track':
    'Arrows steer · hold Z to drive · X boosts · Q slides · up leaps or down dives on an animal · S brakes',
  'test-dungeon': 'Arrows walk · Z strikes · X uses the tool · S sets the room right',
};

/** A racing game built before its server sent what the test track is laid with:
 * the same notes, at the moments that build knew them. */
async function withRacingNotes(
  events: readonly GenerationFeedEvent[],
  spec: RuntimeGameSpec,
  gameId: string,
): Promise<readonly GenerationFeedEvent[]> {
  if (events.some(({ payload }) => payload?.racing2)) return events;
  const response = await fetch(
    api.assetUrl(gameId, GENERATED_GAME_ASSET_FILES[RACING2_ART_ROLE] as AssetFileName),
  );
  const { ride, place, colors, races } = (await response.json()) as Racing2ArtManifest;
  const { level1, level2, level3 } = races;
  const note = (
    id: number,
    message: string,
    payload: Record<string, unknown>,
    after?: GenerationFeedEvent,
    late = 0,
  ): GenerationFeedEvent[] =>
    after
      ? [
          {
            ...after,
            id,
            kind: 'progress',
            stage: 'writing-spec',
            message,
            payload,
            at: new Date(Date.parse(after.at) + late * 1000).toISOString(),
          },
        ]
      : [];
  const role = (name: string) => events.find(({ payload }) => payload?.role === name);
  const plan: Racing2Plan = {
    ride,
    place,
    colors,
    seeds: { level1: level1.seed, level2: level2.seed, level3: level3.seed },
    standIns: place === 'land' ? { inner: 'rock' } : {},
    recorded: !!role('racing2MusicLevel1'),
  };
  const { rivals } = (spec as RacingSpec).levels[0]!;
  return [
    ...events,
    ...note(
      -1,
      'Racing against four rivals',
      { rivals: rivals.map(({ name }) => name) },
      events.find(({ payload }) => payload?.unitsDone === 1),
    ),
    ...note(
      -2,
      'Five racers and their world are chosen',
      { racing2: plan },
      role('racing2Bits'),
      -1,
    ),
    ...note(-3, 'The light of race 1 is set', { racing2Sky: level1.sky }, role('racing2SkyLevel1')),
  ];
}

/** An adventure built before its server said which of the two kinds it makes. */
function withIdea(
  events: readonly GenerationFeedEvent[],
  spec: RuntimeGameSpec,
): readonly GenerationFeedEvent[] {
  if (events.some(({ payload }) => payload?.idea)) return events;
  // The first of them all had two worlds, before there was another idea.
  const idea = (spec as Partial<Adventure2Spec>).quest?.idea ?? 'worlds';
  return events.map((event, n) => (n ? event : { ...event, payload: { ...event.payload, idea } }));
}

type LabWindow = Window & { sparkadeRoom?: { room: unknown; host: GameHost } };

export function LoadingRoomLabScreen(): ComponentChildren {
  const ref = useRef<HTMLCanvasElement>(null);
  const [error, setError] = useState('');
  const [note, setNote] = useState('Loading…');
  const [kind, setKind] = useState<RoomKind>('workshop');

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return undefined;
    const params = new URLSearchParams(location.search);
    const speed = Math.max(0.1, Number(params.get('speed')) || 1);
    const from = Math.max(0, Number(params.get('from')) || 0);
    const volumes =
      params.get('mute') === '1'
        ? { musicVol: 0, sfxVol: 0, uiVol: 0 }
        : { musicVol: 0.7, sfxVol: 0.8, uiVol: 0.4 };
    const input = new InputBroker();
    input.attach(window);
    let disposed = false;
    let host: GameHost | null = null;
    let feed: RoomFeed | null = null;
    let timer: ReturnType<typeof setInterval> | null = null;
    let pressed = () => {};
    const firstPress = new Promise<void>((resolve) => (pressed = resolve));
    window.addEventListener('keydown', pressed, { once: true });
    window.addEventListener('pointerdown', pressed, { once: true });
    const fail = (cause: unknown) => {
      if (!disposed) setError(cause instanceof Error ? cause.message : String(cause));
    };
    const boot = (
      spec: RuntimeGameSpec,
      archetype: ArchetypeRuntime,
      game: { likeness?: LikenessAssets | null; recordedMusic?: PlayableGame['recordedMusic'] },
      attract: boolean,
    ): GameHost => {
      const made = new GameHost({
        canvas,
        spec,
        archetype,
        input,
        likeness: game.likeness ?? null,
        recordedMusic: game.recordedMusic,
        attract,
        volumes,
        callbacks: {
          onQuit: () => location.reload(),
          onVolumesChanged: () => {},
          initialScores: [],
          submitScore: async () => [],
        },
      });
      made.start();
      return made;
    };

    void (async () => {
      const gameId = params.get('game');
      if (!gameId) throw new Error('Add &game=<id> of a finished V2 game.');
      const detail = await api.getGame(gameId);
      const spec = detail.spec as RuntimeGameSpec | null;
      const which = spec ? ROOMS[spec.archetype] : undefined;
      if (!spec || !which || !detail.job)
        throw new Error(
          'A waiting room replays a finished platformer2, shooter2, hshooter2, fighter2, racing2 or adventure2 game.',
        );
      setKind(which);
      const { events: told } = await api.getGenerationFeed(detail.job.id);
      const events =
        which === 'test-track'
          ? await withRacingNotes(told, spec, gameId)
          : which === 'test-dungeon'
            ? withIdea(told, spec)
            : told;
      const replay = createFeedReplay(events);
      let game: Promise<PlayableGame> | null = null;
      const loadGame = () => (game ??= loadPlayableGame(gameId));

      const { openRoom } = await importRoom(which);
      const room = await openRoom({
        gameId,
        events,
        assetUrl: (filename) => api.assetUrl(gameId, filename as AssetFileName),
        onEnter: () => {
          setNote('Loading the game…');
          loadGame()
            .then((loaded) => {
              if (disposed) return;
              feed?.dispose();
              if (timer) clearInterval(timer);
              host?.dispose();
              host = boot(loaded.spec, loaded.archetype, loaded, false);
              setNote(`${loaded.spec.meta.title} · the real game`);
            })
            .catch(fail);
        },
      });
      if (params.get('go') !== '1') {
        // Also what lets the page make sound.
        setNote('Click here or press any key to start');
        await firstPress;
      }
      if (disposed) return;
      host = boot(room.spec, room.archetype, { likeness: room.likeness ?? null }, true);
      (window as LabWindow).sparkadeRoom = { room: room.room, host };
      feed = room.feed;
      const { state } = room.room as { state: { t: number } };
      let came = false;
      // The room's own clock, so a pause or a hidden page holds the build too.
      timer = setInterval(() => {
        const seconds = from + state.t * speed;
        const due = replay.due(seconds);
        // What is there when the player comes in late is not news.
        feed?.accept(due, { past: from > 0 && !came });
        came = true;
        if (due.some((event) => event.kind === 'complete')) {
          feed?.gameReady();
          void loadGame().catch(fail);
        }
        setNote(
          `${spec.meta.title} · its real build, ${Math.min(seconds, replay.length).toFixed(0)} of ` +
            `${replay.length.toFixed(0)} s${speed === 1 ? '' : ` at ${speed}x`}`,
        );
      }, 100);
    })().catch(fail);

    return () => {
      disposed = true;
      feed?.dispose();
      if (timer) clearInterval(timer);
      host?.dispose();
      window.removeEventListener('keydown', pressed);
      window.removeEventListener('pointerdown', pressed);
      delete (window as LabWindow).sparkadeRoom;
      input.detach(window);
    };
  }, []);

  return (
    // The shell clips every page to 1024x600 except the ones with this class.
    <div
      class="playtest-screen"
      style="display:flex;flex-direction:column;align-items:center;width:100vw;min-height:100dvh;justify-content:center;background:#000"
    >
      <div style="color:#aab3d5;font:12px monospace;padding-bottom:6px">{note}</div>
      {error ? (
        <div style="color:#ff6170;font:20px monospace">{error}</div>
      ) : (
        <canvas
          ref={ref}
          tabIndex={0}
          style="image-rendering:pixelated;width:min(1024px,100vw,calc((100dvh - 44px) * 1.706667));height:auto;aspect-ratio:1024/600"
        />
      )}
      <div style="color:#6f7aa5;font:12px monospace;padding-top:6px">{KEYS[kind]}</div>
    </div>
  );
}

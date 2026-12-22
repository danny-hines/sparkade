// Dev-only loading room (http://localhost:5173/?dev=loading-room&game=<id>):
// plays the room while a finished platformer2 game's own build events arrive
// again at their real pace, then walks into that game. No generation, no paid
// calls. `&speed=4` runs the build faster, `&from=60` starts that many seconds
// in, `&mute=1` is silent, `&go=1` starts without waiting for a key or click.
// DEV-gated in app.tsx (stripped from production).
import { useEffect, useRef, useState } from 'preact/hooks';
import type { ComponentChildren } from 'preact';
import {
  GameHost,
  InputBroker,
  type ArchetypeRuntime,
  type LikenessAssets,
} from '@sparkade/engine';
import { createLoadingRoom, type LoadingRoom } from '@sparkade/archetypes';
import type { Platformer2Spec, RuntimeGameSpec } from '@sparkade/shared';
import { api, type AssetFileName } from '../api';
import { loadLikenessAssets } from '../likeness-assets';
import { loadRecordedMusic, type RecordedMusic } from '../recorded-music';
import { storedPlatformer2 } from '../stored-platformer2';
import { loadRoomArt } from '../loading-room/art';
import { createLoadingRoomFeed, type LoadingRoomFeed } from '../loading-room/controller';
import { createFeedReplay } from '../loading-room/replay';

interface LoadedGame {
  spec: Platformer2Spec;
  archetype: ArchetypeRuntime;
  likeness: LikenessAssets | null;
  recordedMusic: RecordedMusic;
}

type LabWindow = Window & { sparkadeRoom?: { room: LoadingRoom; host: GameHost } };

export function LoadingRoomLabScreen(): ComponentChildren {
  const ref = useRef<HTMLCanvasElement>(null);
  const [error, setError] = useState('');
  const [note, setNote] = useState('Loading…');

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
    let feed: LoadingRoomFeed | null = null;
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
      game: Partial<LoadedGame>,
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
      if (!gameId) throw new Error('Add &game=<id> of a finished platformer2 game.');
      const detail = await api.getGame(gameId);
      const spec = detail.spec as RuntimeGameSpec | null;
      if (spec?.archetype !== 'platformer2' || !detail.job)
        throw new Error('The loading room replays a finished platformer2 game.');
      const { events } = await api.getGenerationFeed(detail.job.id);
      const replay = createFeedReplay(events);
      const url = (filename: string) => api.assetUrl(gameId, filename as AssetFileName);

      let game: Promise<LoadedGame> | null = null;
      const loadGame = () =>
        (game ??= (async () => {
          const [likeness, recordedMusic, stored] = await Promise.all([
            loadLikenessAssets(gameId, detail.assets),
            loadRecordedMusic(gameId, detail.assets),
            storedPlatformer2(gameId, spec, undefined, detail.assets),
          ]);
          return { spec, archetype: stored.archetype, likeness, recordedMusic };
        })());

      const room = createLoadingRoom({
        art: await loadRoomArt(),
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
      const { loadStoredPlatformer2Hero } = await import('../platformer2-hero');
      if (params.get('go') !== '1') {
        // Also what lets the page make sound.
        setNote('Click here or press any key to start');
        await firstPress;
      }
      if (disposed) return;
      host = boot(room.spec, room.archetype, { likeness: room.likeness }, true);
      (window as LabWindow).sparkadeRoom = { room, host };
      feed = createLoadingRoomFeed({
        room,
        assetUrl: url,
        loadHero: () => loadStoredPlatformer2Hero(gameId, room.spec as unknown as Platformer2Spec),
      });
      // The room's own clock, so a pause or a hidden page holds the build too.
      timer = setInterval(() => {
        const seconds = from + room.state.t * speed;
        const due = replay.due(seconds);
        feed?.accept(due);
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
      <div style="color:#6f7aa5;font:12px monospace;padding-top:6px">
        Arrows move · X or Z jumps · hold A to run · down drops through a shelf · Enter pauses
      </div>
    </div>
  );
}

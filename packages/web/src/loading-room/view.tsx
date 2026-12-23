// The loading room on the building screen: a playable lab, for as long as a
// painted platformer is being made. It boots the room, feeds it the job's own
// events, and hands over to the play screen when the player walks through the
// door. The building screen decides when it is there and keeps its list.
import { useEffect, useRef, useState } from 'preact/hooks';
import type { ComponentChildren } from 'preact';
import { GameHost } from '@sparkade/engine';
import { createLoadingRoom, type LoadingRoom } from '@sparkade/archetypes';
import type { GenerationFeedEvent, Platformer2Spec } from '@sparkade/shared';
import { api, type SettingsPayload } from '../api';
import { forgetPreparedGame, prepareGame } from '../playable-game';
import { shellInput } from '../shell-input';
import { loadRoomArt, releaseRoomArt } from './art';
import { createLoadingRoomFeed, type LoadingRoomFeed } from './controller';

const loadHeroCode = () => import('../platformer2-hero');

/** Everything the room waits for before it opens (./prepare.ts). */
export async function prepareRoom(): Promise<void> {
  await Promise.all([loadRoomArt(), loadHeroCode()]);
  await shellInput.uiSfx.bakeInBackground();
}

export { releaseRoomArt as releaseRoom };

type RoomWindow = Window & { sparkadeRoom?: { room: LoadingRoom; host: GameHost } };

export default function LoadingRoomView(props: {
  jobId: string;
  gameId: string;
  events: readonly GenerationFeedEvent[];
  /** The game can be played: `finishing` while its later levels are still
   * being made. */
  ready: false | 'finishing' | 'done';
  /** The building list covers the room, and has the buttons. */
  covered: boolean;
  /** What SELECT shows, for the hint in the corner. */
  listLabel: string;
  settings: SettingsPayload | null;
  onSettingsChanged: () => void;
  onList: () => void;
  onLeave: () => void;
  onEnter: () => void;
  /** The room cannot be shown: its art did not load. */
  onUnavailable: () => void;
}): ComponentChildren {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const latest = useRef(props);
  latest.current = props;
  const [open, setOpen] = useState<{ host: GameHost; room: LoadingRoom; feed: LoadingRoomFeed }>();
  const wasCovered = useRef(false);
  const fed = useRef(false);

  useEffect(() => {
    const { jobId, gameId } = props;
    let disposed = false;
    let host: GameHost | null = null;
    let feed: LoadingRoomFeed | null = null;
    let entered = false;

    void (async () => {
      const [art, { loadStoredPlatformer2Hero }] = await Promise.all([
        loadRoomArt(),
        loadHeroCode(),
      ]);
      if (disposed || !canvasRef.current) return;
      const room = createLoadingRoom({
        art,
        onEnter: () => {
          entered = true;
          latest.current.onEnter();
        },
        select: { label: latest.current.listLabel, open: () => latest.current.onList() },
      });
      shellInput.setSuspended(true);
      shellInput.setRemapHoldEnabled(false);
      host = new GameHost({
        canvas: canvasRef.current,
        spec: room.spec,
        archetype: room.archetype,
        input: shellInput.broker,
        likeness: room.likeness,
        // No how-to card, no score: the room starts at once and has no end.
        attract: true,
        volumes: latest.current.settings?.audio ?? { musicVol: 0.7, sfxVol: 0.8, uiVol: 0.4 },
        callbacks: {
          onQuit: () => latest.current.onLeave(),
          onVolumesChanged: (audio) =>
            void api.saveSettings({ audio }).then(() => latest.current.onSettingsChanged()),
          initialScores: [],
          submitScore: async () => [],
        },
      });
      feed = createLoadingRoomFeed({
        room,
        assetUrl: (filename) => api.jobAssetUrl(jobId, filename),
        loadHero: async () => {
          const hero = await loadStoredPlatformer2Hero(
            gameId,
            room.spec as unknown as Platformer2Spec,
            (filename) => api.jobAssetUrl(jobId, filename),
          );
          // Unpacked now: an <img> would be at the change, in front of the player.
          return { ...hero, sheet: await createImageBitmap(await hero.sheet) };
        },
      });
      host.start();
      // Development builds only: the running room, for checks in the console.
      if (import.meta.env.DEV) (window as RoomWindow).sparkadeRoom = { room, host };
      setOpen({ host, room, feed });
    })().catch((cause: unknown) => {
      console.warn('[loading-room] the room could not open', cause);
      if (!disposed) latest.current.onUnavailable();
    });

    return () => {
      disposed = true;
      feed?.dispose();
      host?.dispose();
      if (import.meta.env.DEV) delete (window as RoomWindow).sparkadeRoom;
      shellInput.setSuspended(false);
      if (!entered) forgetPreparedGame(gameId);
    };
  }, [props.jobId, props.gameId]);

  useEffect(() => {
    if (!open) return;
    // What is there when the room opens was made before the player came in.
    open.feed.accept(props.events, { past: !fed.current });
    fed.current = true;
  }, [open, props.events]);

  useEffect(() => {
    if (!open || !props.ready) return;
    open.feed.gameReady({ finishing: props.ready === 'finishing' });
    // Once: a game made ready before it is finished is kept up to date while
    // it is played (late-art.ts).
    prepareGame(props.gameId);
  }, [open, props.ready, props.gameId]);

  useEffect(() => {
    if (!open || props.covered === wasCovered.current) return;
    wasCovered.current = props.covered;
    if (!props.covered) open.room.state.catchUp();
    shellInput.swallow();
    shellInput.setSuspended(!props.covered);
    open.host.setHeld(props.covered);
  }, [open, props.covered]);

  return (
    // Without the play screen's class while covered: the shell sizes the whole
    // page by it.
    <div
      class={props.covered ? 'screen' : 'screen play-screen'}
      style={props.covered ? 'display:none' : undefined}
    >
      <canvas ref={canvasRef} width={1024} height={600} />
    </div>
  );
}

// A waiting room on the building screen, whichever it is: boots the room,
// feeds it the job's own events, and hands over to the play screen when the
// player goes into the game. The building screen decides when it is there and
// keeps its list. The rooms themselves are ./view.tsx (the workshop, for a
// painted platformer), ../hangar/view.tsx (for a painted shooter),
// ../gym/view.tsx (for a painted fighter), ../test-track/view.tsx (for a painted
// racer) and ../test-dungeon/view.tsx (for a painted adventure).
import { useEffect, useRef, useState } from 'preact/hooks';
import type { ComponentChildren } from 'preact';
import { GameHost, type ArchetypeRuntime, type LikenessAssets } from '@sparkade/engine';
import type { GenerationFeedEvent, RuntimeGameSpec } from '@sparkade/shared';
import { api, type SettingsPayload } from '../api';
import { forgetPreparedGame, prepareGame } from '../playable-game';
import { shellInput } from '../shell-input';

/** What a room does with its job's events. Give it every event as it arrives;
 * repeats are ignored. */
export interface RoomFeed {
  /** `past`: these happened before the player came in. */
  accept(events: readonly GenerationFeedEvent[], options?: { past?: boolean }): void;
  /** The game can be played. `finishing`: its later levels are still being
   * made; said again without it once they are done. */
  gameReady(options?: { finishing?: boolean }): void;
  dispose(): void;
}

/** A room with its art loaded, ready to boot. */
export interface OpenRoom {
  /** The room itself, for checks in a development build's console. */
  room: unknown;
  spec: RuntimeGameSpec;
  archetype: ArchetypeRuntime;
  likeness?: LikenessAssets;
  /** The player looked at the list for a while: do not show it all again. */
  catchUp(): void;
  feed: RoomFeed;
}

export interface OpenRoomOptions {
  gameId: string;
  /** What has happened so far; the feed is given it too. */
  events: readonly GenerationFeedEvent[];
  /** A finished file's address. */
  assetUrl(filename: string): string;
  onEnter(): void;
  select?: { label: string; open(): void };
}

export interface RoomViewProps {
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
  /** The room is running: it opens now. */
  onOpen?: () => void;
}

type RoomWindow = Window & { sparkadeRoom?: { room: unknown; host: GameHost } };

export function RoomStage(
  props: RoomViewProps & { openRoom(options: OpenRoomOptions): Promise<OpenRoom> },
): ComponentChildren {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const latest = useRef(props);
  latest.current = props;
  const [open, setOpen] = useState<{ host: GameHost; room: OpenRoom }>();
  const wasCovered = useRef(false);
  const fed = useRef(false);

  useEffect(() => {
    const { jobId, gameId } = props;
    let disposed = false;
    let host: GameHost | null = null;
    let room: OpenRoom | null = null;
    let entered = false;

    void (async () => {
      const made = await props.openRoom({
        gameId,
        events: latest.current.events,
        assetUrl: (filename) => api.jobAssetUrl(jobId, filename),
        onEnter: () => {
          entered = true;
          latest.current.onEnter();
        },
        select: { label: latest.current.listLabel, open: () => latest.current.onList() },
      });
      if (disposed || !canvasRef.current) {
        made.feed.dispose();
        return;
      }
      room = made;
      shellInput.setSuspended(true);
      shellInput.setRemapHoldEnabled(false);
      host = new GameHost({
        canvas: canvasRef.current,
        spec: made.spec,
        archetype: made.archetype,
        input: shellInput.broker,
        likeness: made.likeness ?? null,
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
      host.start();
      // Development builds only: the running room, for checks in the console.
      if (import.meta.env.DEV) (window as RoomWindow).sparkadeRoom = { room: made.room, host };
      setOpen({ host, room: made });
      latest.current.onOpen?.();
    })().catch((cause: unknown) => {
      console.warn('[loading-room] the room could not open', cause);
      if (!disposed) latest.current.onUnavailable();
    });

    return () => {
      disposed = true;
      room?.feed.dispose();
      host?.dispose();
      if (import.meta.env.DEV) delete (window as RoomWindow).sparkadeRoom;
      shellInput.setSuspended(false);
      if (!entered) forgetPreparedGame(gameId);
    };
  }, [props.jobId, props.gameId]);

  useEffect(() => {
    if (!open) return;
    // What is there when the room opens was made before the player came in.
    open.room.feed.accept(props.events, { past: !fed.current });
    fed.current = true;
  }, [open, props.events]);

  useEffect(() => {
    if (!open || !props.ready) return;
    open.room.feed.gameReady({ finishing: props.ready === 'finishing' });
    // Once: a game made ready before it is finished is kept up to date while
    // it is played (late-art.ts).
    prepareGame(props.gameId);
  }, [open, props.ready, props.gameId]);

  useEffect(() => {
    if (!open || props.covered === wasCovered.current) return;
    wasCovered.current = props.covered;
    if (!props.covered) open.room.catchUp();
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

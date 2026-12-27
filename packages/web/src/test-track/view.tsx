// The test track: the waiting room of a painted racing game. The workshop's
// robot drives a toy track until the game's own track, land and racers take its
// place.
import type { ComponentChildren } from 'preact';
import { createTestTrack } from '@sparkade/archetypes';
import {
  RoomStage,
  type OpenRoom,
  type OpenRoomOptions,
  type RoomViewProps,
} from '../loading-room/stage';
import { shellInput } from '../shell-input';
import { loadTrackArt, releaseTrackArt } from './art';
import { createTrackFeed } from './controller';
import { landMaker } from './land';

/** Everything the track waits for before it opens (../loading-room/prepare.ts). */
export async function prepareRoom(): Promise<void> {
  await loadTrackArt();
  await shellInput.uiSfx.bakeInBackground();
}

export { releaseTrackArt as releaseRoom };

export async function openRoom({
  assetUrl,
  onEnter,
  select,
}: Omit<OpenRoomOptions, 'gameId'>): Promise<OpenRoom> {
  const art = await loadTrackArt();
  const room = createTestTrack({
    art,
    onEnter,
    ...(select ? { select, onLost: () => select.open() } : {}),
  });
  return {
    room,
    spec: room.spec,
    archetype: room.archetype,
    catchUp: () => room.state.catchUp(),
    feed: createTrackFeed({ room, assetUrl, maker: landMaker() }),
  };
}

export default function TestTrackView(props: RoomViewProps): ComponentChildren {
  return <RoomStage {...props} openRoom={openRoom} />;
}

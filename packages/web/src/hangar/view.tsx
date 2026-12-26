// The hangar: the waiting room of a painted vertical shooter. A practice
// flight, while robot arms build the player's own ship behind it.
import type { ComponentChildren } from 'preact';
import { createHangar } from '@sparkade/archetypes';
import {
  RoomStage,
  type OpenRoom,
  type OpenRoomOptions,
  type RoomViewProps,
} from '../loading-room/stage';
import { shellInput } from '../shell-input';
import { loadHangarArt, releaseHangarArt } from './art';
import { createHangarFeed } from './controller';

/** Everything the hangar waits for before it opens (../loading-room/prepare.ts). */
export async function prepareRoom(): Promise<void> {
  await loadHangarArt();
  await shellInput.uiSfx.bakeInBackground();
}

export { releaseHangarArt as releaseRoom };

export async function openRoom({
  assetUrl,
  onEnter,
  select,
}: Omit<OpenRoomOptions, 'gameId'>): Promise<OpenRoom> {
  const room = createHangar({
    art: await loadHangarArt(),
    onEnter,
    ...(select ? { select } : {}),
  });
  return {
    room,
    spec: room.spec,
    archetype: room.archetype,
    catchUp: () => room.state.catchUp(),
    feed: createHangarFeed({ room, assetUrl }),
  };
}

export default function HangarView(props: RoomViewProps): ComponentChildren {
  return <RoomStage {...props} openRoom={openRoom} />;
}
